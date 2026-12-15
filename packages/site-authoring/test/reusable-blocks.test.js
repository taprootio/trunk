import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { ApiError } from "../src/transport.js";
import { getDeploySelection, saveSitePresentation } from "../src/api.js";
import {
  checkReusableWorkspaceTargets,
  projectReusableBlocks,
  readReusablePresentation,
  readReusableWorkspace,
  requireKnownReusableFormPresentation,
  requireRetainedReusableContexts,
  REUSABLE_BLOCKS_FILE,
  resolveReusableWorkspace,
  reusableBlockChanges,
  reusableFormPresentationChanged,
  reusableWorkspaceReport,
} from "../src/reusable-blocks.js";

import { assessReusablePlacements } from "../src/reusable-placements.js";
import { loadThemeEngines } from "../src/theme-resolve.js";
import budget from "./fixtures/reusable-block-budget.json" with { type: "json" };

const ARCHIVED_ID = "0b5c6f7e-0000-4000-8000-000000000001";
const ACTIVE_ID = "0b5c6f7e-0000-4000-8000-000000000002";
const evidence = {
  forms: [
    { key: "old", formId: ARCHIVED_ID, archived: true, compactEligible: false },
    { key: "active", formId: ACTIVE_ID, archived: false, compactEligible: true },
  ],
  formReferences: { signup: { formId: ARCHIVED_ID, layout: "compact" } },
};

test("reusable authoring rejects text the site cannot store and accepts Unicode pairs", async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), "taproot-reusable-text-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  await mkdir(join(workspace, "settings"));
  const cta = { key: "visit", name: "Visit ☀️", type: "cta", data: { heading: "Welcome 👋" } };
  const read = async (row) => {
    await writeFile(join(workspace, REUSABLE_BLOCKS_FILE), JSON.stringify({ blocks: [row] }));
    return readReusableWorkspace(workspace, { style: { lightTheme: {}, darkTheme: {} } });
  };
  assert.equal((await read(cta))[0].cta.data.heading, "Welcome 👋");
  for (const character of ["\u0000", "\ud800"]) {
    await assert.rejects(() => read({ ...cta, name: character }), {
      code: "theme.reusable_blocks_invalid", field: "settings/reusable-blocks.json:/blocks/0/name",
    });
    await assert.rejects(() => read({ ...cta, data: { heading: character } }), {
      code: "theme.reusable_blocks_invalid", field: "settings/reusable-blocks.json:/blocks/0/data",
    });
  }
});

test("reusable blocks use the API's UTF-8 budget at the payload and list limits", () => {
  for (const { borderWidth, artScrim, payloadBytes, eightBlocksBytes } of budget.vectors) {
    const row = (index, padding) => ({
      key: "row-" + index, name: budget.name, field: "/blocks/" + index,
      cta: { data: {
        heading: budget.heading + "x".repeat(padding), borderWidth,
        decoration: { image: { imageId: budget.imageId }, artScrim },
      } },
    });
    const payloadPadding = 16 * 1024 - payloadBytes;
    assert.equal(resolveReusableWorkspace([row(0, payloadPadding)]).length, 1);
    assert.throws(() => resolveReusableWorkspace([row(0, payloadPadding + 1)]), /16 KiB/u);
    const listPadding = 128 * 1024 - eightBlocksBytes;
    const rows = Array.from({ length: 8 }, (_, i) => row(i, Math.floor(listPadding / 8) + Number(i < listPadding % 8)));
    assert.equal(resolveReusableWorkspace(rows).length, 8);
    rows.at(-1).cta.data.heading += "x";
    assert.throws(() => resolveReusableWorkspace(rows), /128 KiB/u);
  }
});

test("reusable Form authoring preserves archived references and allows repointing to an active eligible form", () => {
  const block = { key: "signup", name: "Renamed signup", field: "/blocks/0", form: { formKey: "old", layout: "compact" } };
  assert.deepEqual(resolveReusableWorkspace([block], evidence), [
    { key: "signup", name: "Renamed signup", form: { formId: ARCHIVED_ID, layout: "compact" } },
  ]);
  assert.throws(() => resolveReusableWorkspace([{ ...block, key: "copy" }], evidence), /Choose an active form/u);
  assert.deepEqual(resolveReusableWorkspace([{ ...block, form: { ...block.form, formKey: "active" } }], evidence), [
    { key: "signup", name: "Renamed signup", form: { formId: ACTIVE_ID, layout: "compact" } },
  ]);
  assert.equal(resolveReusableWorkspace(undefined, evidence), undefined);
  assert.deepEqual(resolveReusableWorkspace([], evidence), []);
});

test("reusable Forms preserve newsletter copy through settings and use its fine print for path checks", async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), "taproot-reusable-newsletter-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  await mkdir(join(workspace, "settings"));
  const copy = { heading: "News for the garden 🌱", introduction: "Once a month.",
    finePrint: { text: "Change your mind any time.", linkLabel: "Privacy", linkUrl: "/privacy" }, context: "newsletter", width: "reading" };
  const style = { lightTheme: { contexts: { newsletter: {} } }, darkTheme: { contexts: { newsletter: {} } } };
  const stored = [{ key: "signup", name: "News signup", form: { formId: ACTIVE_ID, layout: "compact", ...copy } }];
  const presentation = readReusablePresentation({ reusableBlockDefinitions: { blocks: stored } });
  const document = projectReusableBlocks(presentation.blocks, evidence.forms);
  assert.deepEqual(document.blocks[0].data, { formKey: "active", layout: "compact", ...copy });
  const file = join(workspace, REUSABLE_BLOCKS_FILE);
  await writeFile(file, JSON.stringify(document));
  const read = async () => await readReusableWorkspace(workspace, { style });
  const workspaceBlocks = await read();
  assert.deepEqual(resolveReusableWorkspace(workspaceBlocks, evidence), stored);
  const manifest = { pages: [] };
  assert.deepEqual(checkReusableWorkspaceTargets(workspaceBlocks, manifest).workspace.unresolvedLinks.items,
    [{ key: "signup", path: "/privacy", type: "form" }]);
  assert.equal(checkReusableWorkspaceTargets(workspaceBlocks, manifest, [{ pagePath: "privacy" }]).workspace.links, "checked");
  const placement = { type: "componentBlock", attrs: {
    componentType: "form", componentData: JSON.stringify({ reusableKey: "signup", width: "content" }),
  } };
  const page = { file: "pages/news.md", pagePath: "news", document: { type: "doc", content: [placement] } };
  const checked = assessReusablePlacements([page], { workspaceDefinitions: workspaceBlocks, manifest });
  assert.deepEqual(JSON.parse(checked.checkedPages[0].document.content[0].attrs.componentData), { layout: "compact", ...copy, width: "content" });
  assert.deepEqual(JSON.parse(placement.attrs.componentData), { reusableKey: "signup", width: "content" });

  const previous = { signup: stored[0].form };
  const layoutOnly = [{ ...stored[0], form: { ...stored[0].form, layout: undefined } }];
  assert.equal(reusableFormPresentationChanged(layoutOnly, stored), false);
  assert.equal(reusableFormPresentationChanged([], stored), true);
  assert.throws(() => requireKnownReusableFormPresentation([], stored, evidence.formReferences), /pull --settings-only/u);
  requireKnownReusableFormPresentation([], stored, previous);
  assert.throws(() => requireRetainedReusableContexts(stored, { lightTheme: {}, darkTheme: {} }), /reusable Form.*removed context/u);

  document.blocks[0].data.finePrint.linkUrl = "//example.test/privacy";
  await writeFile(file, JSON.stringify(document));
  await assert.rejects(read, {
    code: "theme.reusable_blocks_invalid", field: "settings/reusable-blocks.json:/blocks/0/data/finePrint/linkUrl",
  });
});

test("reusable CTA path checks use the workspace candidate and leave selected-release evidence unavailable", () => {
  const manifest = { pages: [], pagesTruncated: false };
  const block = { key: "read", field: "/blocks/0", cta: { data: { buttonText: "Read it", buttonUrl: "/guide/#intro" } } };
  const asset = { ...block, key: "download", cta: { data: { buttonUrl: "/downloads/menu.pdf" } } };
  const unresolved = checkReusableWorkspaceTargets([block, asset], manifest);
  assert.equal(unresolved.workspace.links, "unresolved");
  assert.deepEqual(unresolved.workspace.unresolvedLinks.items, [{ key: "read", path: "/guide" }]);
  assert.equal(unresolved.workspace.unresolvedLinks.count, 1);
  const result = checkReusableWorkspaceTargets([block, asset], manifest, [{ pagePath: "Guide" }]);
  assert.deepEqual(result.workspace, { scope: "workspace", links: "checked" });
  assert.equal(result.selectedRelease.status, "unavailable");
  assert.equal(checkReusableWorkspaceTargets([block], { ...manifest, pagesTruncated: true }).workspace.links, "unavailable");
  const tracked = { ...block, cta: { data: {}, pageResourceId: ACTIVE_ID } };
  assert.throws(() => checkReusableWorkspaceTargets([tracked], manifest), {
    code: "theme.reusable_blocks_invalid", field: "settings/reusable-blocks.json:/blocks/0/data/pageResourceId",
  });
  assert.equal(checkReusableWorkspaceTargets([tracked], { ...manifest, pagesTruncated: true }).workspace.links, "unavailable");
});

test("deployment selection includes a publishing-settings group with only reusable block labels", async () => {
  const client = { request: async () => ({
    settingsChanges: [{
      settingsType: "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES",
      reusableBlockChanges: [{ key: "signup", name: "Signup", change: "added" }],
    }],
  }) };
  const result = await getDeploySelection(client, ACTIVE_ID);
  assert.deepEqual(result.selectedSettingsTypes, ["SETTING_TYPE_SITE_PUBLISHING_PREFERENCES"]);
});

test("a plain reusable CTA checks named workspace context contrast without using it for the selected release", async () => {
  const key = "open-house";
  const blocks = [{ key, field: "/blocks/0", cta: { data: { heading: "Open house", context: "event" } } }];
  const workspaceTheme = { lightTheme: {}, darkTheme: {} };
  const targets = checkReusableWorkspaceTargets(blocks, { pages: [] });
  const { color } = await loadThemeEngines();
  const paint = (headings) => ({
    surface: "event", componentProperties: [],
    tokens: [{ token: "background", resolved: "#ffffff" }, { token: "headings", resolved: headings }],
  });
  const loadEngines = async () => ({
    color,
    fit: { themeFitReportSuite: () => ({ light: [paint("#bbbbbb")], dark: [paint("#000000")] }) },
  });

  const report = await reusableWorkspaceReport(blocks, workspaceTheme, targets, () => {}, loadEngines);
  assert.deepEqual(report.workspace.findings.items.map(({ code, key: block, scheme, context }) => [code, block, scheme, context]),
    [["cta.workspace_contrast_below_aa", key, "light", "event"]]);
  assert.equal(report.selectedRelease.status, "unavailable");
});

test("reusable CTA source and comparison omit signed delivery without dropping assigned image metadata", () => {
  const record = {
    imageId: ACTIVE_ID, alt: "A visitor", width: 800, height: 600,
  };
  const presentation = (ticket) => ({ reusableBlockDefinitions: {
    blocks: [{ key: "visit", name: "Visit", cta: { data: {
      mediaImage: { ...record, src: `https://images.example.test/a?ticket=${ticket}`, urls: [
        { minWidth: 400, url: `https://images.example.test/b?ticket=${ticket}` },
      ] },
    } } }],
  } });
  const first = readReusablePresentation(presentation("first"));
  const next = readReusablePresentation(presentation("next"));
  assert.deepEqual(projectReusableBlocks(first.blocks).blocks[0].data, { mediaImage: record });
  assert.deepEqual(reusableBlockChanges(next.blocks, first.blocks), { added: [], edited: [], removed: [] });
});

test("app-shaped CTA image hydration does not enter the workspace source or a pending comparison", () => {
  const appImage = {
    imageId: ACTIVE_ID, width: 820, height: 600, src: "/expires", urls: [],
    descriptionMode: "inherit", alt: "Shared description", defaultDescription: "Shared description", descriptionRevision: 1,
  };
  const before = readReusablePresentation({ reusableBlockDefinitions: { blocks: [{
    key: "welcome", name: "Welcome", cta: { data: {
      mediaImage: appImage, decoration: { image: { ...appImage, descriptionMode: "custom", alt: "Water lilies" } },
    } },
  }] } });
  const authorImage = { imageId: ACTIVE_ID, width: 820, height: 600, descriptionMode: "inherit" };
  assert.deepEqual(projectReusableBlocks(before.blocks).blocks[0].data, {
    mediaImage: authorImage, decoration: { image: { ...authorImage, descriptionMode: "custom", alt: "Water lilies" } },
  });
  assert.throws(() => requireRetainedReusableContexts([{
    ...before.blocks[0], cta: { data: { context: "removed" } },
  }], { lightTheme: {}, darkTheme: {} }), /still uses the removed context/u);
});

test("a reusable key keeps its block type in an online presentation comparison", () => {
  const key = "read";
  const name = "Read more";
  const before = { key, name, cta: { data: { heading: "Read more" } } };
  const after = { key, name, form: { formId: ACTIVE_ID } };
  assert.throws(() => reusableBlockChanges([after], [before]), (error) =>
    error.field === "settings/reusable-blocks.json:/blocks" && /new key/u.test(error.message));
});

test("a reusable block save uses the structured route even when clearing, with no older fallback", async () => {
  const requested = [];
  for (const httpStatus of [404, 405, 501]) {
    const client = { replaceablePost: async (path, { body }) => {
      requested.push([path, body]);
      throw new ApiError(httpStatus, {});
    } };
    await assert.rejects(saveSitePresentation(client, ACTIVE_ID, { reusableBlockDefinitions: { blocks: [] } }),
      (error) => error.httpStatus === httpStatus);
    assert.deepEqual(requested.pop(), [
      `v1/sites/${ACTIVE_ID}/structured-presentation`,
      { siteId: ACTIVE_ID, reusableBlockDefinitions: { blocks: [] } },
    ]);
    assert.equal(requested.length, 0);
  }
  const client = { replaceablePost: async (path) => {
    assert.equal(path, `v1/sites/${ACTIVE_ID}/presentation`);
    return { applied: false, presentation: { siteId: ACTIVE_ID, revision: "b".repeat(64) } };
  } };
  assert.equal((await saveSitePresentation(client, ACTIVE_ID, {})).applied, false);
});


test("reusable sections round trip one ordinary section and only accept matching child references", async t => {
  const workspace = await mkdtemp(join(tmpdir(), "taproot-reusable-section-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  await mkdir(join(workspace, "settings"));
  const child = { type: "componentBlock", attrs: {
    componentType: "form", componentData: JSON.stringify({ reusableKey: "signup", width: "47.50" }),
  } };
  const direct = { type: "componentBlock", attrs: {
    componentType: "form", componentData: JSON.stringify({ formKey: "active", width: "47.25" }),
  } };
  const section = { key: "signup-band", name: "Signup band", type: "section", data: {
    type: "section", attrs: { borderBlockStartWidth: 6 }, content: [child, direct],
  } };
  const form = { key: "signup", name: "Signup", type: "form", data: { formKey: "active" } };
  const path = join(workspace, REUSABLE_BLOCKS_FILE);
  const style = { lightTheme: {}, darkTheme: {} };
  await writeFile(path, JSON.stringify({ blocks: [section, form] }));
  const authored = await readReusableWorkspace(workspace, { style });
  const resolved = resolveReusableWorkspace(authored, evidence);
  const canonicalChild = { ...child, attrs: { ...child.attrs, componentData: JSON.stringify({ reusableKey: "signup", width: "47.5" }) } };
  assert.deepEqual(projectReusableBlocks(resolved, evidence.forms), {
    blocks: [form, { ...section, data: { ...section.data, content: [canonicalChild, direct] } }],
  });
  assert.throws(() => resolveReusableWorkspace(authored.slice(0, 1), evidence), {
    code: "theme.reusable_blocks_invalid",
  });
  await writeFile(path, JSON.stringify({ blocks: [
    { ...section, data: { ...section.data, content: [{ ...child, attrs: {
      componentType: "section", componentData: JSON.stringify({ reusableKey: section.key }),
    } }] } }, form,
  ] }));
  await assert.rejects(readReusableWorkspace(workspace, { style }), { code: "theme.reusable_blocks_invalid" });
});
