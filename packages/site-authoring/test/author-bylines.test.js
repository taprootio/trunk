import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runCli } from "../src/cli.js";
import { MANIFEST_VERSION } from "../src/workspace.js";

const SITE_ID = "aaaa1111-bbbb-4111-8111-cccc11111111";
const MEMBER_EMAIL = "owner@example.com";
const OWNER_NAME = "Avery Owner";
const ADDED = "avery";
const AUTOMATIC = "avery-owner";
const uuid = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json" },
});

async function prepareWorkspace(context) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "taproot-site-bylines-")));
  context.after(() => rm(root, { recursive: true, force: true }));
  const workspace = path.join(root, "site");
  const configHome = path.join(root, "state");
  const configDir = path.join(configHome, "taproot-site");
  await mkdir(path.join(workspace, "pages"), { recursive: true });
  await mkdir(configDir, { recursive: true });
  await writeFile(path.join(configDir, "settings.json"), JSON.stringify({
    schemaVersion: 1, apiBaseUrl: "https://app.taproot.test/api",
  }));
  await writeFile(path.join(root, "taproot-site.json"), JSON.stringify({
    configVersion: 1, siteId: SITE_ID, workspaceDir: "site",
  }));
  await writeFile(path.join(workspace, ".taproot-site-manifest.json"), JSON.stringify({
    manifestVersion: MANIFEST_VERSION, siteId: SITE_ID, pages: [], settings: [],
  }));

  return {
    root,
    environment: { TAPROOT_SITE_KEY: "tr_authors_test_fixture", XDG_CONFIG_HOME: configHome },
    readAuthors: async () => JSON.parse(await readFile(path.join(workspace, "authors.json"), "utf8")),
    writePage: async (slug, { author, displayAuthor } = {}) => {
      const fields = [`title: Page ${slug}`, `path: ${slug}`, "template: article"];
      if (author !== undefined) fields.push(`author: ${author}`);
      if (displayAuthor !== undefined) fields.push(`displayAuthor: "${displayAuthor}"`);
      await writeFile(path.join(workspace, "pages", `${slug}.md`), `---
${fields.join("\n")}
---

Article body.
`);
    },
  };
}

function authoringSite() {
  const authors = [
    { handle: ADDED, displayName: ` ${OWNER_NAME.toLowerCase()} ` },
    { handle: "unused", displayName: "Unused author" },
  ];
  const members = [{ displayName: OWNER_NAME, email: MEMBER_EMAIL }];
  const saved = new Map();
  const writes = [];
  let currentByline;

  const fetch = async (url, { method = "GET", body } = {}) => {
    const endpoint = new URL(url).pathname.replace(/^\/api/u, "");
    if (endpoint === `/v1/sites/${SITE_ID}/authors` && method === "GET") {
      return json({ authors, members });
    }
    if (endpoint === `/v1/sites/${SITE_ID}/authors` && method === "POST") {
      const { handle, displayName } = JSON.parse(body);
      const author = { handle, displayName, hasEmail: false };
      authors.push(author);
      return json(author);
    }
    if (endpoint === `/v1/pages/by_site/${SITE_ID}` && method === "GET") {
      return json({ pages: [...saved.values()] });
    }
    if (endpoint === "/v1/pages" && method === "POST") {
      const request = JSON.parse(body);
      writes.push(request);
      const usedMemberFallback = request.author === MEMBER_EMAIL && !request.displayAuthor;
      const created = usedMemberFallback && currentByline === undefined;
      if (created) {
        currentByline = AUTOMATIC;
        authors.push({ handle: AUTOMATIC, displayName: OWNER_NAME });
      }
      const handle = request.displayAuthor ?? (usedMemberFallback ? currentByline : "");
      const page = {
        pageId: uuid(saved.size + 1),
        resourceId: uuid(saved.size + 100),
        path: request.path,
        title: request.title,
        templateType: request.template.templateType,
        status: "PAGE_STATUS_DRAFT",
        hasDraft: true,
        bodyRevision: `v2:${"a".repeat(64)}`,
        authorRef: request.author,
        authorDisplayName: request.author === MEMBER_EMAIL ? OWNER_NAME : "",
        displayAuthor: handle,
      };
      saved.set(request.path, page);
      return json({ ...page, bylineResolution: { handle, usedMemberFallback, created } });
    }
    if (method === "DELETE" && endpoint.startsWith(`/v1/sites/${SITE_ID}/authors/`)) {
      const handle = endpoint.split("/").at(-1);
      if (handle === "unused") {
        authors.splice(authors.findIndex((author) => author.handle === handle), 1);
        return json({ handle });
      }
      const field = new Map([[ADDED, "AuthorLinked"], [AUTOMATIC, "AuthorInUse"]]).get(handle) ?? "HandleUnknown";
      return json({ code: 3, details: [{ fieldViolations: [{ field, description: field }] }] }, 400);
    }
    assert.fail(`Unexpected author fixture request: ${method} ${endpoint}`);
  };
  return { fetch, saved, writes, setOwnerByline: (handle) => { currentByline = handle; } };
}

async function invoke(workspace, site, ...args) {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli({
    arguments_: args,
    cwd: workspace.root,
    environment: workspace.environment,
    fetch: site.fetch,
    stdout: { write(chunk) { stdout += chunk; } },
    stderr: { write(chunk) { stderr += chunk; } },
  });
  return { exitCode, result: JSON.parse(stdout), progress: stderr };
}

test("push reports the actual owner fallback and its one creation, then records a new default without moving earlier credits", async (context) => {
  const workspace = await prepareWorkspace(context);
  const site = authoringSite();
  for (const path of ["one", "two", "three"]) await workspace.writePage(path, { author: MEMBER_EMAIL });

  const dryRun = await invoke(workspace, site, "pages", "push", "--dry-run");
  assert.equal(dryRun.exitCode, 0, dryRun.progress);
  assert.equal(site.writes.length, 0);
  await assert.rejects(workspace.readAuthors(), { code: "ENOENT" });

  const first = await invoke(workspace, site, "pages", "push");
  assert.equal(first.exitCode, 0, first.progress);
  assert.equal(first.result.pages.bylineFallbacks, 3);
  assert.equal(first.result.pages.bylinesCreated, 1);
  assert.equal(first.result.pages.items.length, 3);
  assert.ok(first.result.pages.items.every(({ bylineResolution }) => bylineResolution.handle === AUTOMATIC));
  assert.match(first.progress, /created the page owner's default author/u);
  assert.ok((await workspace.readAuthors()).authors.some((author) => author.handle === AUTOMATIC));

  const listing = await invoke(workspace, site, "authors", "list");
  assert.equal(listing.exitCode, 0, listing.progress);
  assert.deepEqual(listing.result.duplicateDisplayNames.items[0].handles, [ADDED, AUTOMATIC]);
  assert.match(listing.progress, /share a name: avery, avery-owner/u);

  site.setOwnerByline(ADDED);
  await workspace.writePage("four", { author: MEMBER_EMAIL });
  await workspace.writePage("override", { author: MEMBER_EMAIL, displayAuthor: AUTOMATIC });
  await workspace.writePage("authorless");
  const second = await invoke(workspace, site, "pages", "push", "four", "override", "authorless");
  assert.equal(second.exitCode, 0, second.progress);
  const results = new Map(second.result.pages.items.map((page) => [page.path.replace(/^\//u, ""), page.bylineResolution]));
  assert.deepEqual(results.get("four"), { handle: ADDED, usedMemberFallback: true, created: false });
  assert.deepEqual(results.get("override"), { handle: AUTOMATIC, usedMemberFallback: false, created: false });
  assert.deepEqual(results.get("authorless"), { handle: "", usedMemberFallback: false, created: false });
  assert.ok(!("author" in site.writes.find((request) => request.path === "authorless")));
  assert.equal(site.saved.get("one").displayAuthor, AUTOMATIC);
  assert.equal(site.writes.length, 6);
});

test("authors delete reports stable refusals and refreshes the cache after the unused author is deleted", async (context) => {
  const workspace = await prepareWorkspace(context);
  const site = authoringSite();
  const listed = await invoke(workspace, site, "authors", "list");
  assert.equal(listed.exitCode, 0, listed.progress);
  for (const [handle, code] of [[ADDED, "author_linked"], [AUTOMATIC, "author_in_use"], ["other-site", "handle_unknown"]]) {
    const refused = await invoke(workspace, site, "authors", "delete", handle);
    assert.equal(refused.exitCode, 1, refused.progress);
    assert.equal(refused.result.error.code, `authors.${code}`);
    assert.equal(refused.result.error.field, "handle");
  }
  assert.ok((await workspace.readAuthors()).authors.some((author) => author.handle === "unused"));

  const deleted = await invoke(workspace, site, "authors", "delete", "unused");
  assert.equal(deleted.exitCode, 0, deleted.progress);
  assert.equal(deleted.result.handle, "unused");
  assert.equal(deleted.result.authorsFile, "authors.json");
  assert.ok(!(await workspace.readAuthors()).authors.some((author) => author.handle === "unused"));
});

test("authors add reports a duplicate name and still creates the new handle", async (context) => {
  const workspace = await prepareWorkspace(context);
  const site = authoringSite();

  const added = await invoke(workspace, site, "authors", "add", "avery-pen", "--name", OWNER_NAME);

  assert.equal(added.exitCode, 0, added.progress);
  assert.equal(added.result.author.handle, "avery-pen");
  assert.deepEqual(added.result.duplicateDisplayNames.items[0].handles, [ADDED, "avery-pen"]);
  assert.match(added.progress, /share a name: avery, avery-pen/u);
  assert.ok((await workspace.readAuthors()).authors.some(({ handle }) => handle === "avery-pen"));
});

test("a new ProseMirror page stays editable between its first push and the next pull", async (context) => {
  const workspace = await prepareWorkspace(context);
  const site = authoringSite();
  const manifestFile = path.join(workspace.root, "site", ".taproot-site-manifest.json");
  const file = "pages/notes.pm.json";
  await writeFile(manifestFile, JSON.stringify({
    manifestVersion: MANIFEST_VERSION, siteId: SITE_ID, settings: [],
    pages: [{ path: "notes", file, sourceFormat: "prosemirror" }],
  }));
  await writeFile(path.join(workspace.root, "site", file), JSON.stringify({
    type: "doc", content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Notes" }] },
      { type: "paragraph", content: [{ type: "text", text: "An editable page." }] },
    ],
  }));

  const titled = await invoke(workspace, site, "pages", "meta", "set", "notes", "--title", "Notes");
  assert.equal(titled.exitCode, 0, titled.progress);
  const pushed = await invoke(workspace, site, "pages", "push", "notes");
  assert.equal(pushed.exitCode, 0, pushed.progress);
  const credited = await invoke(workspace, site, "pages", "meta", "set", "notes", "--author", ADDED);
  assert.equal(credited.exitCode, 0, credited.progress);

  const [entry] = JSON.parse(await readFile(manifestFile, "utf8")).pages;
  assert.equal(entry.workspaceMode, "editable");
  assert.equal(entry.author, ADDED);
  assert.equal(site.writes.length, 1);
});
