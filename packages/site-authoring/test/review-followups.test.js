import assert from "node:assert/strict";
import { mkdir, readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { describeSkippedLinks } from "../src/chrome-input.js";
import { markdownToProseMirror, validateDocument } from "../src/content/index.js";
import { SiteAuthoringError } from "../src/errors.js";
import { appendAll, omittedAreas, omittedFileCodes, omittedProblemDigest, problemTotal, problemsError, problemsOf, withFullProblems } from "../src/problems.js";
import { validateAndEncodeThemePair } from "../src/theme-validation.js";
import { pageContextUsage } from "../src/verbs/validate.js";
import {
  contextUsageSettings,
  createContextUsageCounter,
  projectContextUsage,
  readWorkspaceContextUsage,
} from "../src/workspace-context-usage.js";

test("a skipped link's page path is made terminal-safe in the summary", () => {
  const text = describeSkippedLinks({
    count: 1,
    items: [{ label: "About", reason: "draft", location: "header", path: "/a\u009b31m‮gnp.html" }],
  });
  assert.doesNotMatch(text, /[\u0080-\u009f‪-‮]/u);
  assert.match(text, /\/a31mgnp\.html/u);
});

test("context counting survives a document nested deeper than the call stack", () => {
  let doc = { type: "section", attrs: { context: "band" }, content: [] };
  for (let depth = 0; depth < 200_000; depth += 1) doc = { type: "blockquote", content: [doc] };
  const counter = createContextUsageCounter({ contexts: new Set(["band"]) });
  counter.add({ type: "doc", content: [doc] }, "deep.md");
  assert.equal(counter.result().get("band").sections, 1);
});

test("context usage finds a Markdown page added after pull, without a manifest entry", async () => {
  const workspaceDir = await mkdtemp(path.join(tmpdir(), "usage-"));
  try {
    await mkdir(path.join(workspaceDir, "pages"));
    await writeFile(
      path.join(workspaceDir, "pages", "new.md"),
      '---\ntitle: New\npath: new\n---\n\n:::section {"context":"band"}\nHello\n:::\n',
    );
    // The real content pipeline: a stub that returns `{ valid: true }` is refused for lacking `errors`.
    const { usage } = await readWorkspaceContextUsage({
      workspaceDir,
      siteId: "0198a3f2-7c4e-7a10-9b2d-3f6e5d4c3b2a",
      manifest: { pages: [] },
      mediaManifest: { media: {} },
      content: { markdownToProseMirror, validateDocument },
      contexts: new Set(["band"]),
      themeContexts: ["band"],
    });
    assert.equal(usage?.get("band")?.sections, 1);
    assert.deepEqual(usage.get("band").usedIn.items, [{ file: "pages/new.md", kind: "section", position: 1 }]);
  } finally {
    await rm(workspaceDir, { recursive: true, force: true });
  }
});

test("a merged refusal keeps each source's omitted problem count", () => {
  const capped = new SiteAuthoringError("theme.refused", "capped").withProblems(
    Array.from({ length: 5_003 }, () => ({ code: "theme.refused", message: "x" })),
  );
  assert.equal(capped.problems.length, 5_000);
  const page = new SiteAuthoringError("pages.title_missing", "no title", { field: "title" });
  const merged = problemsError([...problemsOf(capped, { area: "presentation" }), ...problemsOf(page, { area: "pages" })], "Check");
  assert.equal(merged.problemCount, 5_004);
  assert.match(merged.message, /5004 problems/u);
});

test("a single theme refusal still lists itself in error.problems", async () => {
  const defaults = JSON.parse(await readFile(new URL("./fixtures/default-site-theme.json", import.meta.url), "utf8"));
  const broken = { ...defaults.light.theme, seedColor: "not a color" };
  let error;
  try {
    validateAndEncodeThemePair(broken, defaults.dark.theme);
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof SiteAuthoringError, String(error));
  assert.equal(error.code, "theme.validation_failed");
  assert.deepEqual(error.problems.map((problem) => problem.code), ["theme.validation_failed"]);
});

test("the reader counts against the theme it is given, not the styles file on disk", async () => {
  const workspaceDir = await mkdtemp(path.join(tmpdir(), "usage-"));
  try {
    await mkdir(path.join(workspaceDir, "pages"));
    await writeFile(
      path.join(workspaceDir, "pages", "new.md"),
      '---\ntitle: New\npath: new\n---\n\n:::section {"context":"candidate-only"}\nHello\n:::\n',
    );
    const read = async (themeContexts) => await readWorkspaceContextUsage({
      workspaceDir,
      siteId: "0198a3f2-7c4e-7a10-9b2d-3f6e5d4c3b2a",
      manifest: { pages: [] },
      mediaManifest: { media: {} },
      content: { markdownToProseMirror, validateDocument },
      contexts: new Set(["candidate-only"]),
      themeContexts,
    });
    // No styles file exists on disk, so a disk reread could never know this context.
    assert.equal((await read(["candidate-only", "unwarned-context"])).usage.get("candidate-only").sections, 1);
    const refused = await read(["unwarned-context"]);
    assert.equal(refused.usage, undefined);
    assert.deepEqual(refused.skipped.items, [{ file: "pages/new.md", code: "content.section_context_unknown" }]);
  } finally {
    await rm(workspaceDir, { recursive: true, force: true });
  }
});

test("context usage projects complete, partial and unavailable workspace inventories", async (testContext) => {
  const workspaceDir = await mkdtemp(path.join(tmpdir(), "usage-evidence-"));
  testContext.after(() => rm(workspaceDir, { recursive: true, force: true }));
  const pagesDir = path.join(workspaceDir, "pages");
  await mkdir(pagesDir);
  const contexts = new Set(["band", "empty"]);
  const header = { context: "band" };
  const footerSettings = { enabled: false, context: "band" };
  const listingCardContext = "band";
  const settings = contextUsageSettings({ header, publishing: { footerSettings, listingCardContext } }, contexts);
  const read = async () => {
    const scan = await readWorkspaceContextUsage({
      workspaceDir,
      siteId: "0198a3f2-7c4e-7a10-9b2d-3f6e5d4c3b2a",
      manifest: { pages: [] },
      mediaManifest: { media: {} },
      content: { markdownToProseMirror, validateDocument },
      contexts,
      themeContexts: [...contexts],
      header,
      footerSettings,
      listingCardContext,
    });
    return projectContextUsage({ scope: "workspace", contexts, settings, ...scan, reason: scan.unavailable?.code });
  };

  const complete = await read();
  assert.deepEqual(complete, {
    scope: "workspace",
    status: "complete",
    contexts: [
      { context: "band", usedBy: { header: true, footer: false, listingCards: true, placeCard: false, placeVerdict: false, saveButton: false, folders: 0, sections: 0, ctas: 0 } },
      { context: "empty", usedBy: { header: false, footer: false, listingCards: false, placeCard: false, placeVerdict: false, saveButton: false, folders: 0, sections: 0, ctas: 0 } },
    ],
    omitted: 0,
  });

  await writeFile(path.join(pagesDir, "good.md"),
    '---\ntitle: Good\npath: good\n---\n\n:::section {"context":"band"}\nHello\n:::\n');
  await writeFile(path.join(pagesDir, "bad.pm.json"), "{");
  const partial = await read();
  assert.deepEqual(partial, {
    ...complete,
    status: "partial",
    contexts: [
      { context: "band", usedBy: { ...complete.contexts[0].usedBy, sections: 1 } },
      complete.contexts[1],
    ],
  });

  await writeFile(path.join(pagesDir, "Unsafe Name.md"), "# An invalid file name");
  const unavailable = await read();
  assert.deepEqual(unavailable, {
    ...complete,
    status: "unavailable",
    reason: "workspace.name_unsupported",
    contexts: complete.contexts.map(({ context, usedBy }) =>
      ({ context, usedBy: { ...usedBy, folders: null, sections: null, ctas: null } })),
  });
});

for (const { label, header, publishing, expected } of [
  {
    label: "absent settings groups",
    expected: { header: null, footer: null, listingCards: null, placeCard: null, placeVerdict: null, saveButton: null },
  },
  {
    label: "verified fields with default values",
    header: {},
    publishing: { footerSettings: {} },
    expected: { header: false, footer: false, listingCards: false, placeCard: false, placeVerdict: false, saveButton: false },
  },
  {
    label: "malformed context and footer flag alongside a valid listing context",
    header: { context: 4 },
    publishing: { footerSettings: { enabled: "true", context: "band" }, listingCardContext: "band" },
    expected: { header: null, footer: null, listingCards: true, placeCard: false, placeVerdict: false, saveButton: false },
  },
  {
    label: "an undeclared listing context and malformed footer context alongside a valid header",
    header: { context: "band" },
    publishing: { footerSettings: { enabled: true, context: null }, listingCardContext: "undeclared" },
    expected: { header: true, footer: null, listingCards: null, placeCard: false, placeVerdict: false, saveButton: false },
  },
]) {
  test(`context usage resolves ${label} independently`, () => {
    const contexts = new Set(["band"]);
    const settings = contextUsageSettings({ header, publishing }, contexts);
    const report = projectContextUsage({ scope: "site", contexts, settings });
    assert.deepEqual(report.contexts[0].usedBy, { ...expected, folders: null, sections: null, ctas: null });
  });
}

test("validate lists every page with a pages-area problem, with path conflicts naming both claimants", () => {
  const page = (file) => ({ file, document: { type: "doc", content: [{ type: "section", attrs: { context: "band" }, content: [] }] } });
  const checked = {
    presentation: { header: undefined, themes: { warnings: ['light: contexts.band: Status colors "danger" and "warning" are hard to distinguish under normal vision (distance 0.02 < 0.045); retune.'] } },
    pages: { planned: [page("pages/ok.md"), page("pages/form.md")], conflictedFiles: ["pages/a.md", "pages/b.md"] },
  };
  const problems = [
    // An untracked source's fixture problem comes first, then the conflict is attached to the later claimant only.
    { area: "pages", file: "pages/b.md", code: "fixture.page_untracked", message: "x" },
    { area: "pages", file: "pages/b.md", code: "pages.path_conflict", message: "x" },
    { area: "pages", file: "pages/form.md", code: "pages.form_unknown", message: "x" },
    { area: "presentation", file: "settings/taproot-styles.json", code: "theme.validation_failed", message: "x" },
  ];
  const { usage, skipped } = pageContextUsage(checked, problems);
  assert.deepEqual(skipped.items, [
    { file: "pages/b.md", code: "pages.path_conflict" },
    { file: "pages/form.md", code: "pages.form_unknown" },
    { file: "pages/a.md", code: "pages.path_conflict" },
  ]);
  assert.deepEqual(usage.get("band").usedIn.items, [{ file: "pages/ok.md", kind: "section", position: 1 }]);
  // A failed page walk leaves no planning result; its fileless problem is the usage-unavailable reason.
  const walk = pageContextUsage({ ...checked, pages: undefined }, [{ area: "pages", code: "workspace.name_unsupported", field: "pages/Hero Draft.md", message: "x" }]);
  assert.deepEqual(walk.unavailable, { code: "workspace.name_unsupported", field: "pages/Hero Draft.md" });
  assert.equal(walk.usage, undefined);
});

test("appendAll stops keeping rows at the cap but still counts every problem and each file's first code", () => {
  const large = Array.from({ length: 1_000_000 }, (_, index) => ({ code: index < 5_001 ? "a.first" : "b.later", file: index < 5_001 ? "a.md" : "b.md", field: `f${index}` }));
  assert.throws(() => [].push(...large), RangeError, "the spread form this replaces fails at this size");
  const merged = appendAll([], large);
  assert.equal(merged.length, 5_000, "the retained rows stop at the cap");
  assert.equal(problemTotal(merged), 1_000_000, "every problem is still counted");
  assert.deepEqual(omittedProblemDigest(merged), [["b.md", "b.later"]], "a file with a retained row is not recorded");
  const refusal = problemsError(merged, "Check");
  assert.equal(refusal.problemCount, 1_000_000);
  assert.equal(refusal.problems.length, 5_000);
});

test("the full count includes a source's own omissions, in a stale-plan refusal too", () => {
  const capped = new SiteAuthoringError("content.attr_invalid", "capped").withProblems(
    Array.from({ length: 5_001 }, () => ({ code: "content.attr_invalid", message: "x" })),
  );
  const list = appendAll([], problemsOf(capped, { area: "pages", file: "a.md" }));
  assert.equal(list.length, 5_000);
  assert.equal(problemTotal(list), 5_001);
  const stale = withFullProblems(new SiteAuthoringError("apply.plan_stale", "stale"), list);
  assert.equal(stale.problemCount, 5_001);
});

test("a source is counted once however many of its rows the cap dropped, and its errors are not held", () => {
  const capped = new SiteAuthoringError("content.attr_invalid", "capped").withProblems(
    Array.from({ length: 5_000 }, () => ({ code: "content.attr_invalid", message: "x" })),
  );
  capped.problemCount = 7_000;
  const list = appendAll([], Array.from({ length: 5_000 }, () => ({ code: "other", file: "z.md" })));
  appendAll(list, problemsOf(capped, { area: "pages", file: "a.md" }));
  assert.equal(list.length, 5_000);
  // 5,000 kept, 5,000 dropped here, and 2,000 the source dropped itself.
  assert.equal(problemTotal(list), 12_000);
  const carried = appendAll([], list);
  assert.equal(problemTotal(carried), 12_000);
});

test("validate still lists a page whose every problem fell past the cap", () => {
  const page = (file) => ({ file, document: { type: "doc", content: [{ type: "section", attrs: { context: "band" }, content: [] }] } });
  const checked = {
    presentation: { header: undefined, themes: { warnings: ['light: contexts.band: Status colors "danger" and "warning" are hard to distinguish under normal vision (distance 0.02 < 0.045); retune.'] } },
    pages: { planned: [page("pages/ok.md"), page("pages/late.md"), page("pages/early.md")], conflictedFiles: [] },
  };
  const problems = [];
  appendAll(problems, [
    ...Array.from({ length: 5_000 }, () => ({ area: "pages", file: "pages/early.md", code: "pages.form_unknown", message: "x" })),
    { area: "pages", file: "pages/early.md", code: "pages.form_unknown", message: "x" },
    { area: "pages", file: "pages/late.md", code: "pages.document_invalid", message: "x" },
  ]);
  assert.deepEqual(omittedFileCodes(problems).map((entry) => entry.file), ["pages/late.md"]);
  const { usage, skipped } = pageContextUsage(checked, problems);
  assert.deepEqual(skipped.items, [
    { file: "pages/early.md", code: "pages.form_unknown" },
    { file: "pages/late.md", code: "pages.document_invalid" },
  ]);
  assert.equal(skipped.total, 2);
  assert.deepEqual(usage.get("band").usedIn.items, [{ file: "pages/ok.md", kind: "section", position: 1 }]);
});

test("the areas of dropped rows are remembered, and carry over when one list is appended to another", () => {
  const full = appendAll([], Array.from({ length: 5_000 }, () => ({ area: "media", file: "media/a.png", code: "media.bad" })));
  appendAll(full, [{ area: "pages", file: "pages/late.md", code: "pages.document_invalid" }]);
  assert.deepEqual([...omittedAreas(full)], ["pages"], "a dropped row's area is kept though its file is not");
  assert.equal(problemTotal(full), 5_001);
  const carried = appendAll([], full);
  assert.deepEqual([...omittedAreas(carried)], ["pages"]);
});
