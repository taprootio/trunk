import assert from "node:assert/strict";
import { access, chmod, link, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  describePaintDerivation,
  encodeTheme,
  SEMANTIC_COLOR_NAMES,
  semanticToCSS,
  TOKEN_PAIRINGS,
} from "@taprootio/espalier/shared/theme";

import { CAPABILITY_CONTENT, CAPABILITY_DESIGN } from "../src/capabilities.js";
import { decodeChromeGround, decodeChromePair } from "../src/chrome-output.js";
import { runCli, VERB_CAPABILITIES, VERB_SURFACES } from "../src/cli.js";
import { BADGE_FOCUS_RING, getSettableComponentProperties, loadEspalierShared, supportsBadgeFocusRing } from "../src/espalier-shared.js";
import { LIMITS, SURFACE_DOCS_PRESENTATION, SURFACE_STANDARD } from "../src/constants.js";
import { footerImageIds } from "../src/footer-contract.js";
import { withinByteBudget } from "../src/problems.js";
import { TEXT_USED_IN } from "../src/status-warning-paints.js";
import { contrastFlag, formatThemeResolve, loadThemeEngines, resolveThemePair } from "../src/theme-resolve.js";
import { decodeTokenPaint } from "../src/token-reach.js";
import { themeResolve, withFittedContextUsage } from "../src/verbs/theme-resolve.js";
import { readWorkspaceContextUsage } from "../src/workspace-context-usage.js";
import defaultSiteTheme from "./fixtures/default-site-theme.json" with { type: "json" };

const EXAMPLE = new URL("../examples/riverbend-wellness/", import.meta.url);
const EXAMPLE_STYLES = new URL("settings/taproot-styles.json", EXAMPLE);
const TOKEN = "tr_live_site_key_that_must_never_be_logged";
const HEX = /^#[0-9a-f]{6}$/u;
const hasFittedFooter = getSettableComponentProperties().some(({ name }) =>
  name === "--esp-breadcrumb-separator-stroke-width");

function sink() {
  let text = "";
  return { write: (chunk) => void (text += chunk), read: () => text };
}

/** The shipped example's styles document, as a pulled workspace holds it, with the theme edited by `edit`. */
async function workspace(testContext, edit = () => {}) {
  const document = JSON.parse(await readFile(EXAMPLE_STYLES, "utf8"));
  edit(document.settings);
  const root = await mkdtemp(path.join(os.tmpdir(), "taproot-site-theme-resolve-"));
  testContext.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, "site", "settings"), { recursive: true });
  await writeFile(path.join(root, "site", "settings", "taproot-styles.json"), `${JSON.stringify(document)}\n`);
  await writeFile(
    path.join(root, "taproot-site.json"),
    `${JSON.stringify({ configVersion: 1, siteId: document.entityId, workspaceDir: "site" })}\n`,
  );
  return { root, siteId: document.entityId, settings: document.settings };
}

/** Runs the real CLI with no credential and a network that fails the test if it is touched. */
async function run(site, arguments_, { environment = {}, fetch, handlers } = {}) {
  const stdout = sink();
  const stderr = sink();
  const calls = [];
  const exitCode = await runCli({
    arguments_,
    cwd: site.root,
    environment: { HOME: site.root, XDG_CONFIG_HOME: path.join(site.root, "config"), ...environment },
    stdout,
    stderr,
    ...(handlers === undefined ? {} : { handlers }),
    fetch: async (url, init) => {
      calls.push(String(url));
      if (fetch === undefined) throw new Error(`unexpected network request to ${url}`);
      return await fetch(url, init);
    },
  });
  return { exitCode, stdout: stdout.read(), stderr: stderr.read(), calls };
}

async function resolveJson(site, extra = [], options) {
  const result = await run(site, ["theme", "resolve", "--json", ...extra], options);
  return { ...result, json: JSON.parse(result.stdout) };
}

async function chromeWorkspace(site, { header = {}, publishing = {}, footer = {} } = {}) {
  const [headerDocument, publishingDocument, manifest, media, navigation] = await Promise.all([
    "settings/site-header.json",
    "settings/site-publishing-preferences.json",
    "manifest.fixture.json",
    ".taproot-site-media.json",
    "nav.json",
  ].map(async (file) => JSON.parse(await readFile(new URL(file, EXAMPLE), "utf8"))));
  headerDocument.entityId = site.siteId;
  publishingDocument.entityId = site.siteId;
  for (const artifact of [manifest, media, navigation]) artifact.siteId = site.siteId;
  Object.assign(headerDocument.settings, header);
  Object.assign(publishingDocument.settings, publishing);
  Object.assign(publishingDocument.settings.footerSettings, footer);
  manifest.footer = { imageIds: [...footerImageIds(publishingDocument.settings.footerSettings)] };
  manifest.pages = manifest.pages.map((page) => ({ ...page, status: "PAGE_STATUS_PUBLISHED" }));
  for (const [file, document] of [
    ["settings/site-header.json", headerDocument],
    ["settings/site-publishing-preferences.json", publishingDocument],
    [".taproot-site-manifest.json", manifest],
    [".taproot-site-media.json", media],
    ["nav.json", navigation],
  ]) {
    await writeFile(path.join(site.root, "site", file), JSON.stringify(document));
  }
  return {
    headerSettings: headerDocument.settings,
    sitePublishingPreferences: publishingDocument.settings,
    navItems: navigation.navItems,
    pages: manifest.pages,
  };
}

function chromePairs(result, scheme, role) {
  return result.chrome[scheme]?.find((surface) => surface.role === role)?.pairs.map((row) =>
    decodeChromePair(result.chromeCatalog, row)) ?? [];
}

function surfaceFor(json, scheme, context = null) {
  return json.schemes.find((entry) => entry.scheme === scheme).surfaces.find((surface) => surface.context === context);
}

test("reports the badge ring against surrounding surfaces in both schemes and named contexts", async (context) => {
  const hasFocusRing = supportsBadgeFocusRing();
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    if (!hasFocusRing) return;
    for (const theme of [lightTheme, darkTheme]) {
      theme.componentProperties = { [BADGE_FOCUS_RING]: "--esp-color-background" };
      theme.contexts.raised.componentProperties = { [BADGE_FOCUS_RING]: "--esp-color-layer-1" };
    }
  });
  await chromeWorkspace(site, { publishing: {
    pageTagBadges: "page-and-cards",
    tagDestinations: { soups: "11111111-1111-4111-8111-111111111111" },
    recipeTagsBarBackground: "--esp-color-layer-3",
    recipeTagsBarColor: "--esp-color-layer-3",
  } });
  for (const scheme of ["light", "dark"]) {
    const root = await resolveJson(site, ["--scheme", scheme]);
    assert.equal(root.exitCode, 0, root.stdout + root.stderr);
    const pairs = surfaceFor(root.json, scheme).badgePaint;
    assert.deepEqual(pairs.filter(pair => pair.kind === "ring").map(pair => pair.background),
      hasFocusRing ? ["page", "card", "card-hover", "recipe-tag-bar"] : []);
    if (hasFocusRing) assert.equal(pairs.find(pair => pair.background === "page").ratio, 1);
    assert.ok(pairs.every(pair => pair.required === 3));
    assert.equal(pairs.find(pair => pair.element === "recipe-tag-icon").ratio, 1);
    assert.ok(root.json.flags.items.some(flag => flag.code === "theme.recipe_tag_icon_contrast" && flag.scheme === scheme));

    const raised = await resolveJson(site, ["--scheme", scheme, "--context", "raised"]);
    assert.equal(raised.exitCode, 0, raised.stdout + raised.stderr);
    if (hasFocusRing) assert.equal(surfaceFor(raised.json, scheme, "raised").badgePaint.find(pair => pair.background === "card").ratio, 1);
    assert.ok(raised.json.flags.items.some(flag => flag.code === "theme.recipe_tag_icon_contrast" && flag.message.includes("in context 'raised'")));
    assert.equal(raised.json.flags.items.some(flag => flag.token === BADGE_FOCUS_RING
      && flag.context === "raised" && flag.background === "card"), hasFocusRing);
  }
});

test("an incomplete recipe paint edit keeps the rest of the chrome report", async (context) => {
  const site = await workspace(context);
  await chromeWorkspace(site, { header: { brandText: "Main" }, publishing: {
    recipeTagsBarBackground: 5,
    recipeTagsBarColor: { token: "text" },
  } });
  const { exitCode, json, stderr } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0, stderr);
  assert.equal(json.chromeUnavailable, undefined);
  assert.ok(chromePairs(json, "light", "header").some(row => row.element === "brand-text"));
  assert.ok(!surfaceFor(json, "light").badgePaint?.some(row => row.element === "recipe-tag-icon"));
});

function pinPeachFooterLink({ lightTheme, darkTheme }, surface = "inverted") {
  lightTheme.anchors.peach = "#E8926B";
  const footer = structuredClone(lightTheme.contexts[surface]);
  footer.semanticMappings = { ...footer.semanticMappings, link: { source: "anchor:peach", lightness: "accent" } };
  lightTheme.contexts.footer = footer;
  darkTheme.contexts.footer = structuredClone(darkTheme.contexts[surface]);
  return footer;
}

const PEACH_FOOTER_SCOPE = ["--scheme", "light", "--context", "footer"];

function footerLink(result) {
  return surfaceFor(result, "light", "footer").tokens.find((token) => token.token === "link");
}

test("resolves the shipped example theme in both schemes without a credential or the network", async (context) => {
  const site = await workspace(context);
  const { exitCode, json, calls, stdout } = await resolveJson(site);
  assert.equal(exitCode, 0);
  assert.equal(json.ok, true);
  assert.equal(json.verb, "theme resolve");
  assert.equal(json.source, "workspace");
  assert.deepEqual(calls, []);
  assert.deepEqual(json.schemes.map((entry) => entry.scheme), ["light", "dark"]);
  assert.equal(json.omittedSurfaces, undefined);
  assert.ok(Buffer.byteLength(stdout) < LIMITS.githubOutputBytes);

  for (const { scheme, surfaces } of json.schemes) {
    const declared = Object.keys(site.settings[`${scheme}Theme`].contexts).sort();
    assert.deepEqual(surfaces.map((surface) => surface.context).filter((name) => name !== null).sort(), declared);
    assert.equal(surfaces[0].context, null, "the root page comes first");
    for (const surface of surfaces) {
      assert.deepEqual([...surface.tokens.map((token) => token.token)].sort(), [...SEMANTIC_COLOR_NAMES].sort());
      for (const token of surface.tokens) {
        assert.match(token.value, /^oklch\(/u);
        assert.match(token.hex, HEX);
        assert.ok(["compiled", "pinned", "inherited_pin"].includes(token.origin), token.origin);
      }
      assert.deepEqual(surface.pairs.map((pair) => pair.token), Object.keys(TOKEN_PAIRINGS));
      for (const pair of surface.pairs) {
        assert.ok(pair.ratio >= 1 && pair.ratio <= 21, `${pair.token} ratio ${pair.ratio}`);
        assert.ok([3, 4.5].includes(pair.required));
        assert.equal(typeof pair.aa, "boolean");
        assert.equal(typeof pair.apcaMet, "boolean");
      }
    }
  }
  assert.deepEqual(json.flags, { items: [], count: 0 });
  assert.equal(json.contrast.belowAa, 0);

  // The example pins actionBackground to its ember-deep tone in both schemes; the rest compiles from roles.
  const root = surfaceFor(json, "light");
  const action = root.tokens.find((token) => token.token === "actionBackground");
  assert.equal(action.origin, "pinned");
  assert.equal(action.source, "anchor:ember");
  assert.equal(action.hex, "#905200");
  assert.deepEqual(root.pinned, ["actionBackground"]);
  assert.equal(root.tokens.find((token) => token.token === "text").origin, "compiled");
  // A context carries the root's pin and says so.
  const inverted = surfaceFor(json, "light", "inverted");
  assert.equal(inverted.tokens.find((token) => token.token === "actionBackground").origin, "inherited_pin");
  // Black on white is 21:1; a body text pair on the example's paper canvas is far above AA.
  assert.ok(root.pairs.find((pair) => pair.token === "text").ratio > 7);
});

test("resolves theme and chrome without reading a referenced breadcrumb artwork file", async (context) => {
  const site = await workspace(context, (settings) => {
    settings.breadcrumbSeparatorArtwork = { file: "settings/missing.svg", color: "theme" };
    settings.breadcrumbTrailEndArtwork = { file: "settings/also-missing.svg", color: "original" };
  });
  await chromeWorkspace(site);
  const { exitCode, stderr, json, calls } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0, stderr);
  assert.equal(json.schemes[0].scheme, "light");
  assert.ok(json.chrome.light.some((entry) => entry.role === "header"));
  assert.deepEqual(calls, []);
});

test("resolves theme and chrome without reading or judging the artwork library and its uses", async (context) => {
  const site = await workspace(context, (settings) => {
    settings.artworkLibrary = { paper: { file: "artwork/missing.png" } };
    settings.cornerArtwork = { art: "not-in-the-library", fill: "--esp-color-border" };
    settings.placeVerdictArtwork = { items: [{ art: "paper", context: "not-declared" }], size: 2 };
  });
  await chromeWorkspace(site);
  const { exitCode, stderr, json, calls } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0, stderr);
  assert.ok(json.chrome.light.some((entry) => entry.role === "header"));
  assert.deepEqual(calls, []);
});

test("prints a readable table by default and the JSON contract with --json", async (context) => {
  const site = await workspace(context);
  const table = await run(site, ["theme", "resolve", "--scheme", "dark", "--context", "inverted"]);
  assert.equal(table.exitCode, 0);
  assert.match(table.stdout, /^Compiled colors from the workspace theme\./u);
  assert.match(table.stdout, /dark · context inverted/u);
  assert.match(table.stdout, /actionBackground\s+oklch\(.+#[0-9a-f]{6}\s+inherited pin: anchor:ember @ tone:ember-light/u);
  assert.match(table.stdout, /All 13 pairs meet WCAG AA\./u);
  assert.throws(() => JSON.parse(table.stdout));

  const { json } = await resolveJson(site, ["--scheme", "dark", "--context", "inverted"]);
  assert.deepEqual(json.schemes.map((entry) => [entry.scheme, entry.surfaces.map((surface) => surface.context)]), [
    ["dark", ["inverted"]],
  ]);
});

test("resolves both schemes of the shipped default site theme inside the output bound", async (context) => {
  const site = await workspace(context, (settings) => {
    settings.lightTheme = defaultSiteTheme.light.theme;
    settings.darkTheme = defaultSiteTheme.dark.theme;
  });
  const { exitCode, stdout, json } = await resolveJson(site);
  assert.equal(exitCode, 0, stdout.slice(0, 300));
  assert.ok(Buffer.byteLength(stdout) < LIMITS.githubOutputBytes);
  assert.equal(json.omittedSurfaces, undefined);
  assert.deepEqual(json.schemes.map(({ scheme, surfaces }) => [scheme, surfaces.map(({ context }) => context)]), [
    ["light", [null]],
    ["dark", [null]],
  ]);
});

test("shows paints for a pinned border while structure still drives an unpinned shadow", async (context) => {
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.roles.structure = "anchor:root";
    lightTheme.semanticMappings = { border: { source: "anchor:ember", lightness: "border" } };
    lightTheme.explicitMappingTokens = ["border"];
  });
  const scope = ["--scheme", "light", "--context", "raised"];
  const { exitCode, json, stderr } = await resolveJson(site, scope);
  assert.equal(exitCode, 0, stderr);
  const { tokens } = surfaceFor(json, "light", "raised");
  const [border, shadow] = ["border", "shadow"].map((name) => tokens.find(({ token }) => token === name));
  assert.deepEqual([border.derivesFrom.role, shadow.derivesFrom.role], ["structure", "structure"]);
  assert.deepEqual([border.origin, shadow.origin], ["inherited_pin", "compiled"]);
  assert.equal(json.tokens.shadow, undefined);

  const { paints, paintNotes } = json.tokens.border;
  const rows = paints.map((row) => decodeTokenPaint(json.paintCatalog, "border", row));
  for (const label of ["quote border-inline-start", "quote mark background", "recipe tag badge border"]) {
    assert.ok(rows.some((row) => row.label === label), label);
  }
  const hairlines = paintNotes.filter(({ text }) => text.includes("hairline"));
  assert.deepEqual(hairlines.map(({ paintIndex }) => rows[paintIndex].label),
    ["header border value", "footer border block start"]);
  assert.match(hairlines[0].text, /header bottom hairline uses 1px/u);
  assert.match(hairlines[1].text, /footer top hairline uses 1px/u);

  const human = await run(site, ["theme", "resolve", ...scope]);
  assert.equal(human.exitCode, 0, human.stderr);
  const selected = human.stdout.split("What selected tokens paint")[1];
  assert.match(selected, /border — recipe tag badge border/u);
  assert.doesNotMatch(selected, /shadow —/u);
});

test("resolve exposes the heading and quote overrides next to pinned semantic paints", async (context) => {
  const site = await workspace(context, ({ lightTheme }) => {
    for (const [token, lightness] of [["border", "border"], ["headings", "ink"]]) {
      lightTheme.semanticMappings[token] = { source: "anchor:root", lightness };
      lightTheme.explicitMappingTokens.push(token);
    }
  });
  const scope = ["--scheme", "light", "--context", "raised"];
  const { exitCode, stdout, json } = await resolveJson(site, scope);
  assert.equal(exitCode, 0, stdout.slice(0, 300));
  assert.ok(Buffer.byteLength(stdout) < LIMITS.githubOutputBytes);
  const expected = {
    border: ["--esp-blockquote-bar-color", "--esp-blockquote-glyph-color"],
    headings: [1, 2, 3, 4].map((level) => `--esp-heading-${level}-color`),
  };
  const text = await run(site, ["theme", "resolve", ...scope]);
  assert.equal(text.exitCode, 0, text.stderr);
  for (const [name, properties] of Object.entries(expected)) {
    for (const property of properties) {
      const note = json.tokens[name].paintNotes.find(({ text }) => text.includes(property));
      assert.ok(note, property);
      assert.ok(text.stdout.includes(note.text));
    }
  }
});

test("explains the peach footer link adjustment against its semantic background", async (context) => {
  const site = await workspace(context, pinPeachFooterLink);
  await chromeWorkspace(site, { footer: { context: "footer" } });
  const { exitCode, json, stderr } = await resolveJson(site, PEACH_FOOTER_SCOPE);
  assert.equal(exitCode, 0, stderr);
  const link = footerLink(json);
  assert.equal(link.origin, "pinned");
  assert.equal(link.source, "anchor:peach");
  assert.equal(link.lightness, "accent");
  assert.equal(link.adjusted, true);
  assert.deepEqual(Object.keys(link).slice(-2), ["adjusted", "contrast"]);
  const { requested, resolved, against, againstColor, targetLc, requestedLc, resolvedLc, reference, deltaE, passingStop } = link.contrast;
  assert.match(requested, /^oklch\(0\.5 /u);
  assert.equal(resolved, link.value);
  assert.equal(against, "background");
  assert.equal(againstColor, surfaceFor(json, "light", "footer").tokens.find((token) => token.token === against).value);
  assert.equal(targetLc, 75);
  assert.ok(Math.abs(requestedLc - 23.4447208376) < 1e-8);
  assert.ok(resolvedLc >= targetLc);
  assert.equal(reference, "peach");
  assert.ok(deltaE > 0);
  assert.deepEqual(passingStop, { stop: "text", lightness: 0.94 });
  const painted = chromePairs(json, "light", "footer").find(({ element, state }) => element === "footer-link" && state === "rest");
  assert.deepEqual([painted.foreground, painted.background], [hasFittedFooter ? "footer-link-ink" : "link", "layer2"]);
  if (hasFittedFooter) {
    const surface = surfaceFor(json, "light", "footer");
    const ink = surface.footerInks.find(({ token }) => token === "link");
    assert.equal(ink.requested, requested);
    assert.equal(ink.against, "layer2");
    assert.equal(ink.againstColor, surface.tokens.find(({ token }) => token === "layer2").value);
    assert.ok(ink.requestedLc < ink.targetLc);
    assert.ok(ink.resolvedLc >= ink.targetLc);
    assert.equal(ink.passingStop.stop, "text");
  }

  const human = await run(site, ["theme", "resolve", ...PEACH_FOOTER_SCOPE]);
  assert.equal(human.exitCode, 0, human.stderr);
  assert.match(human.stdout, /link requested L 0\.5 reaches Lc 23\.4 against footer background\. Target Lc 75\. Renders at L 0\.85\. Pin lightness `text` to pass without a lift\./u);
  assert.match(human.stdout, hasFittedFooter
    ? /footer link requested L .* against footer layer2\./u
    : /The site-chrome table shows resting footer links on layer2\./u);
});

test("links the footer explanation to its exact long context before abbreviating the chrome card", async (context) => {
  const prefix = `footer-${"x".repeat(128)}`;
  const footer = `${prefix}-a`;
  const other = `${prefix}-b`;
  const site = await workspace(context, (settings) => {
    pinPeachFooterLink(settings);
    for (const theme of [settings.lightTheme, settings.darkTheme]) {
      theme.contexts = { [footer]: theme.contexts.footer, [other]: structuredClone(theme.contexts.footer) };
    }
  });
  await chromeWorkspace(site, { footer: { context: footer } });
  const { exitCode, json, stdout } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0, stdout.slice(0, 300));
  const card = json.chrome.light.find(({ role }) => role === "footer");
  assert.equal(card.contextTruncated, true);
  assert.equal(card.contextLength, footer.length);
  if (hasFittedFooter) {
    assert.ok(surfaceFor(json, "light", footer).footerInks.some(ink => ink.against === "layer2"));
    assert.equal(surfaceFor(json, "light", other).footerInks, undefined);
  } else {
    assert.equal(surfaceFor(json, "light", footer).footerLinkOnLayer2, true);
    assert.equal(surfaceFor(json, "light", other).footerLinkOnLayer2, undefined);
  }

  const text = await run(site, ["theme", "resolve", "--scheme", "light", "--context", footer]);
  assert.equal(text.exitCode, 0, text.stderr);
  assert.match(text.stdout, hasFittedFooter
    ? /footer link requested L .* against .* layer2\./u
    : /The site-chrome table shows resting footer links on layer2\./u);
});

test("skips a nearer tone whose unrounded Lc falls short and suggests a pin that stays unadjusted", async (context) => {
  const almost = "tone:almost";
  const withStop = (stop) => (settings) => {
    const footer = pinPeachFooterLink(settings);
    footer.tones = { ...footer.tones, almost: 0.84137 };
    footer.semanticMappings.link.lightness = stop;
  };
  const chosen = await resolveJson(await workspace(context, withStop("accent")), PEACH_FOOTER_SCOPE);
  assert.equal(chosen.exitCode, 0, chosen.stderr);
  const { passingStop, targetLc } = footerLink(chosen.json).contrast;
  assert.deepEqual(passingStop, { stop: "text", lightness: 0.94 });

  const rounded = await resolveJson(await workspace(context, withStop(almost)), PEACH_FOOTER_SCOPE);
  assert.equal(rounded.exitCode, 0, rounded.stderr);
  const { requestedLc } = footerLink(rounded.json).contrast;
  assert.ok(requestedLc < targetLc);
  assert.equal(Number(requestedLc.toFixed(1)), targetLc);

  const repaired = await resolveJson(await workspace(context, withStop(passingStop.stop)), PEACH_FOOTER_SCOPE);
  assert.equal(repaired.exitCode, 0, repaired.stderr);
  const link = footerLink(repaired.json);
  assert.equal(link.lightness, passingStop.stop);
  assert.match(link.value, /^oklch\(0\.94 /u);
  assert.equal(link.adjusted, undefined);
  assert.equal(link.contrast, undefined);
});

test("uses the rendered numeric lightness as a starting point when no named stop passes", async (context) => {
  const site = await workspace(context, (settings) => {
    const footer = pinPeachFooterLink(settings);
    footer.lightness = Object.fromEntries(Object.keys(settings.lightTheme.lightness).map((name) => [name, 0.5]));
    footer.tones = { start: 0.2 };
    footer.semanticMappings.background = { source: "primary", lightness: "tone:start" };
  });
  const { exitCode, json, stderr } = await resolveJson(site, PEACH_FOOTER_SCOPE);
  assert.equal(exitCode, 0, stderr);
  const { passingStop, resolved, resolvedLc, targetLc } = footerLink(json).contrast;
  assert.equal(passingStop, null);
  assert.ok(resolvedLc >= targetLc);

  const human = await run(site, ["theme", "resolve", ...PEACH_FOOTER_SCOPE]);
  assert.equal(human.exitCode, 0, human.stderr);
  const linkHint = human.stdout.split("\n").find((line) => line.startsWith("  link requested L "));
  const [renderedLightness] = resolved.slice("oklch(".length).split(" ");
  assert.ok(linkHint?.includes(`Try a custom tone at L ${renderedLightness}`), linkHint);
});

test("reports no passing stop when the footer background cannot carry the target", async (context) => {
  const site = await workspace(context, (settings) => {
    const footer = pinPeachFooterLink(settings, "raised");
    footer.lightness = { surface: 0.55 };
  });
  const { exitCode, json, stderr } = await resolveJson(site, PEACH_FOOTER_SCOPE);
  assert.equal(exitCode, 0, stderr);
  assert.equal(footerLink(json).contrast.passingStop, null);
  const human = await run(site, ["theme", "resolve", ...PEACH_FOOTER_SCOPE]);
  assert.equal(human.exitCode, 0, human.stderr);
  assert.match(human.stdout, /link requested L [^\n]+No named stop passes\./u);
});

test("skips an unadjusted stop whose emitted colors fall short of the APCA target", async (context) => {
  const withStop = (stop) => (settings) => {
    const footer = pinPeachFooterLink(settings);
    settings.lightTheme.anchors.peach = "#E8946B";
    footer.tones = { ...footer.tones, near: 0.8414290604088455 };
    footer.semanticMappings.link.lightness = stop;
  };
  const near = await resolveJson(await workspace(context, withStop("tone:near")), PEACH_FOOTER_SCOPE);
  assert.equal(near.exitCode, 0, near.stdout.slice(0, 300));
  assert.equal(footerLink(near.json).adjusted, undefined);
  assert.equal(surfaceFor(near.json, "light", "footer").pairs.find(({ token }) => token === "link").apcaMet, false);
  const chosen = await resolveJson(await workspace(context, withStop("accent")), PEACH_FOOTER_SCOPE);
  assert.equal(chosen.exitCode, 0, chosen.stdout.slice(0, 300));
  assert.deepEqual(footerLink(chosen.json).contrast.passingStop, { stop: "text", lightness: 0.94 });
});

test("reports an emitted APCA shortfall even when the released fit report rounds to the target", async (context) => {
  const site = await workspace(context, (settings) => {
    const footer = pinPeachFooterLink(settings, "raised");
    footer.lightness = { surface: 0.833911 };
  });
  const { exitCode, json, stderr } = await resolveJson(site, PEACH_FOOTER_SCOPE);
  assert.equal(exitCode, 0, stderr);
  const { resolvedLc, targetLc } = footerLink(json).contrast;
  assert.ok(Math.abs(resolvedLc - 74.9821561791872) < 1e-8);
  assert.ok(resolvedLc < targetLc);
  assert.equal(Number(resolvedLc.toFixed(1)), targetLc);
  const human = await run(site, ["theme", "resolve", ...PEACH_FOOTER_SCOPE]);
  assert.equal(human.exitCode, 0, human.stderr);
  assert.match(human.stdout, /link requested L [^\n]+Rendered contrast still falls short at Lc 74\.9\./u);
});

test("fits neutral badge text to a background-only component property", async context => {
  const fill = "--esp-badge-background";
  const ink = "--esp-badge-color";
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.anchors = { ...lightTheme.anchors, charcoal: "oklch(0.16 0 0)" };
    lightTheme.tones = { ...lightTheme.tones, ground: 0.16 };
    lightTheme.componentProperties = { [fill]: { source: "anchor:charcoal", lightness: "tone:ground" } };
  });
  const { exitCode, json, stderr } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0, stderr);
  const rows = surfaceFor(json, "light").componentProperties;
  const background = rows.find(row => row.name === fill);
  const text = rows.find(row => row.name === ink);
  assert.equal(background.resolved, "oklch(0.16 0 0)");
  assert.equal(text.authored, null);
  assert.equal(text.targetLc, 75);
  assert.equal(text.adjusted, true);
  assert.equal(text.apca.against, fill);
  assert.equal(text.apca.againstColor, background.resolved);
  assert.ok(text.apca.toLc >= 75);
});

test("reports the released component-property rows for the root and context in both schemes", async (context) => {
  const separator = "--esp-breadcrumb-separator-color";
  const logo = "--esp-header-brand-logo-max-width";
  const hoverGround = "--esp-breadcrumb-hover-background";
  const hoverInk = "--esp-breadcrumb-hover-color";
  const color = { source: "analogous-left", lightness: "border" };
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    for (const theme of [lightTheme, darkTheme]) {
      theme.componentProperties = {
        [separator]: color,
        [logo]: "20rem",
        [hoverGround]: "--esp-color-link-hover",
      };
      theme.contexts = { header: { componentProperties: { [logo]: "16rem" } } };
    }
  });
  const { exitCode, json } = await resolveJson(site);
  assert.equal(exitCode, 0);
  assert.equal(json.omittedSurfaces, undefined);

  const { fit } = await loadThemeEngines();
  const suite = fit.themeFitReportSuite(site.settings.lightTheme, site.settings.darkTheme);
  for (const scheme of ["light", "dark"]) {
    for (const zone of [null, "header"]) {
      const surface = surfaceFor(json, scheme, zone);
      const expected = suite[scheme].find((report) => report.surface === (zone ?? fit.ROOT_SURFACE));
      assert.deepEqual(surface.componentProperties, expected.componentProperties);
      const rows = new Map(surface.componentProperties.map((row) => [row.name, row]));
      const width = zone === "header" ? "16rem" : "20rem";
      assert.equal(rows.get(logo).authored, width);
      assert.equal(rows.get(logo).resolved, width);
      assert.equal(rows.get(logo).overridesRoot, zone === "header");
      assert.deepEqual(rows.get(separator).authored, color);
      assert.match(rows.get(separator).resolved, /^oklch\(/u);
      assert.equal(rows.get(separator).overridesRoot, false);
      assert.equal(rows.get(hoverInk).authored, null);
      assert.equal(rows.get(hoverInk).adjusted, true);
      assert.equal(rows.get(hoverInk).apca.against, hoverGround);
      assert.equal(rows.get(hoverInk).apca.againstColor, rows.get(hoverGround).resolved);
      assert.ok(rows.get(hoverInk).apca.toLc > rows.get(hoverInk).apca.fromLc);
    }
  }

  const text = await run(site, ["theme", "resolve", "--scheme", "light", "--context", "header"]);
  assert.equal(text.exitCode, 0, text.stderr);
  assert.match(text.stdout, /^Component properties$/mu);
  assert.match(text.stdout, /--esp-header-brand-logo-max-width\n    Authored "16rem" → resolved 16rem\. Root override yes\./u);
  assert.match(text.stdout, /--esp-breadcrumb-separator-color\n    Authored \{"source":"analogous-left","lightness":"border"\} → resolved oklch\(.+\)\. Root override no\./u);
  assert.match(text.stdout, /--esp-breadcrumb-hover-color\n    Authored null → resolved oklch\(.+\)\. Root override no\.\n    Lc \d+(?:\.\d+)? → \d+(?:\.\d+)? \(target 75\) on --esp-breadcrumb-hover-background \(oklch\(.+\)\), adjusted$/mu);
});

// TR01437: an outline fill and its derived hover print the label ink fitted to them, as the JSON traces it.
test("prints the label ink fitted to an outline fill and its derived hover", async (context) => {
  const fill = "--esp-button-outline-background";
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    for (const theme of [lightTheme, darkTheme]) theme.componentProperties = { [fill]: "--esp-color-link" };
  });
  const { json } = await resolveJson(site);
  const rows = new Map(surfaceFor(json, "light", null).componentProperties.map((row) => [row.name, row]));
  const hover = "--esp-button-outline-hover-background";
  assert.equal(rows.get(hover).authored, null);
  for (const name of [fill, hover]) assert.ok(rows.get(name).ink, `${name} carries its fitted label ink`);

  const text = await run(site, ["theme", "resolve", "--scheme", "light"]);
  assert.equal(text.exitCode, 0, text.stderr);
  for (const name of [fill, hover]) {
    const ink = rows.get(name).ink;
    assert.match(
      text.stdout,
      new RegExp(`${name}\\n    Authored .+\\n    Label ink Lc [\\d.]+ → [\\d.]+ \\(target ${ink.targetLc}\\) on this fill `
        + `\\(${ink.againstColor.replace(/[()]/gu, "\\$&")}\\), WCAG [\\d.]+:1, (?:unchanged|fitted) to oklch\\(`, "u"),
    );
  }
});

test("flags pairs under WCAG AA with stable codes and the field to edit, and still exits 0", async (context) => {
  // Pinning the canvas to a mid-tone leaves the enforcer one direction to walk, which ends at black on 4.48:1.
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.tones = { ...lightTheme.tones, "mid-band": 0.55 };
    lightTheme.semanticMappings.background = { source: "primary", lightness: "tone:mid-band" };
    lightTheme.explicitMappingTokens = [...lightTheme.explicitMappingTokens, "background"];
  });
  const { exitCode, json } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0);
  assert.equal(json.ok, true);
  assert.ok(json.contrast.belowAa > 0);
  assert.equal(json.flags.count, json.contrast.belowAa);

  const rootFlags = json.flags.items.filter((flag) => flag.context === null);
  assert.ok(rootFlags.length > 0);
  for (const flag of json.flags.items) {
    assert.equal(flag.code, "theme.contrast_text_below_aa");
    assert.equal(flag.area, "presentation");
    assert.equal(flag.file, "settings/taproot-styles.json");
    assert.equal(flag.required, 4.5);
    assert.ok(flag.ratio < 4.5);
    assert.equal(flag.field, flag.context === null ? "lightTheme" : `lightTheme.contexts.${flag.context}`);
  }
  assert.ok(rootFlags.some((flag) => flag.token === "text" && flag.background === "background" && flag.ratio === 4.48));
  // Headings are large text: 4.48:1 clears their 3:1, so they are not flagged.
  const root = surfaceFor(json, "light");
  assert.equal(root.pairs.find((pair) => pair.token === "headings").aa, true);
  assert.equal(root.pairs.find((pair) => pair.token === "text").aa, false);

  const table = await run(site, ["theme", "resolve", "--scheme", "light", "--context", "raised"]);
  assert.match(table.stdout, /text\s+background\s+4\.48:1\s+4\.5:1\s+Lc [\d.]+\/75\s+BELOW AA/u);
  assert.match(table.stdout, /pairs are below WCAG AA \(flags: theme\.contrast_text_below_aa\)/u);
});

test("the terminal report explains a lowered chrome row after the flag cap cut its flag (TR01485 F6)", async (context) => {
  // Many mid-tone zones fill the flag budget with semantic findings, which come before the chrome ones.
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    lightTheme.tones = { ...lightTheme.tones, "mid-band": 0.55 };
    lightTheme.semanticMappings.background = { source: "primary", lightness: "tone:mid-band" };
    lightTheme.explicitMappingTokens = [...lightTheme.explicitMappingTokens, "background"];
    for (let index = 0; index < 40; index += 1) {
      lightTheme.contexts[`zone-${index}`] = {};
      darkTheme.contexts[`zone-${index}`] = {};
    }
  });
  const pair = { element: "brand-text", foreground: "headings", background: "layer2", state: "rest", kind: "text", required: 4.5, ratio: 4 };
  const loadFit = async () => ({
    ROOT_SURFACE: "root",
    themeFitReportSuite: () => ({
      light: [{ surface: "root", tokens: [{ token: "headings", apca: { against: "layer2", targetLc: 60, targetFrom: "theme" } }], componentProperties: [] }],
      dark: [],
      paint: { light: [{ role: "header", context: null, pairs: [pair] }], dark: [] },
    }),
  });
  const handlers = { "theme resolve": (invocation) => themeResolve(invocation, { loadFit }) };
  const { json } = await resolveJson(site, [], { handlers });
  assert.equal(json.flags.truncated, true);
  assert.ok(!json.flags.items.some(({ role }) => role === "header"), "the chrome flag is past the cap");
  const text = await run(site, ["theme", "resolve"], { handlers });
  assert.equal(text.exitCode, 0, text.stderr);
  assert.match(text.stdout, /^ {2}brand-text\/rest: Its target was lowered by the theme \(Lc 60\) but never below WCAG AA 4\.50:1\.$/mu);
});

test("a pair under AA says when its APCA target was lowered, and names no lowering when it was not (TR01485 F6)", async (context) => {
  // Espalier keeps a lowered pair at or above AA wherever AA is reachable, so a lowered pair under AA is built from the
  // report's own shape, as the table test further down does. The unlowered pair goes through the real engine.
  const pair = { token: "typeCaption", background: "background", ratio: 4.2, required: 4.5, aa: false, apcaLc: 60.4, apcaTarget: 60, apcaMet: true };
  const base = "typeCaption on background is 4.2:1; needs 4.5:1.";
  assert.equal(contrastFlag(pair, "light", null).message, base);
  assert.equal(
    contrastFlag({ ...pair, targetFrom: "theme" }, "light", null).message,
    `${base} Its target was lowered by the theme (Lc 60) but never below WCAG AA 4.5:1.`,
  );
  assert.equal(
    contrastFlag({ ...pair, targetFrom: "context" }, "light", "raised").message,
    `${base} Its target was lowered by the context (Lc 60) but never below WCAG AA 4.5:1.`,
  );
  // A large-text pair names its own 3:1 floor, not the text one.
  assert.match(
    contrastFlag({ ...pair, token: "headings", ratio: 2.8, required: 3, targetFrom: "theme" }, "light", null).message,
    /never below WCAG AA 3:1\.$/u,
  );

  const table = (pairs) => formatThemeResolve({
    source: "workspace",
    schemes: [{ scheme: "light", surfaces: [{ context: null, tokens: [], pairs, componentProperties: [] }] }],
    contrast: { pairs: pairs.length, belowAa: pairs.length },
    flags: { items: [] },
  }).split("\n");
  const [lowered] = table([{ ...pair, targetFrom: "theme" }]).filter((line) => line.includes("typeCaption"));
  assert.match(lowered, /Lc 60\.4\/60\s+BELOW AA\. Its target was lowered by the theme \(Lc 60\) but never below WCAG AA 4\.5:1\.$/u);
  const [plain] = table([{ ...pair, apcaTarget: 75, apcaMet: false }]).filter((line) => line.includes("typeCaption"));
  assert.match(plain, /Lc 60\.4\/75\s+BELOW AA$/u);

  // The same mid-tone canvas as the flag test above: the real flag carries no lowering when nothing lowered its target.
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.tones = { ...lightTheme.tones, "mid-band": 0.55 };
    lightTheme.semanticMappings.background = { source: "primary", lightness: "tone:mid-band" };
    lightTheme.explicitMappingTokens = [...lightTheme.explicitMappingTokens, "background"];
  });
  const { json } = await resolveJson(site, ["--scheme", "light"]);
  const flag = json.flags.items.find(({ context: flagged, token, background }) => flagged === null && token === "text" && background === "background");
  assert.match(flag.message, /^text on background is [\d.]+:1; needs 4\.5:1\.$/u);
});

// A header whose control border is the ink's own color reads worse under the ring than the fill does, so the ring
// is measured on the border: the one case where the ground is neither a token nor the fill.
const BORDER_GROUND_PROPERTIES = Object.freeze({
  "--esp-header-button-background": "--esp-color-layer-2",
  "--esp-header-button-color": "--esp-color-text",
  "--esp-header-button-border-color": "--esp-color-text",
  "--esp-header-button-border-width": "0.125rem",
});

/** The color Espalier reports for a ground that is `resolved`, serialized the way a measured ground is. */
async function measuredColor(resolved) {
  const { formatPaintColor, parsePaintColor } = await loadEspalierShared("paint-color.js");
  return formatPaintColor(parsePaintColor(resolved));
}

/** Every row of the card whose ground is a derivation, decoded with its measured color. */
function groundRows(json, scheme, role = "header") {
  const card = json.chrome[scheme].find((entry) => entry.role === role);
  return Object.keys(card.grounds ?? {}).map((index) => ({
    color: decodeChromeGround(json.chromeCatalog, card, index).color,
    ...decodeChromePair(json.chromeCatalog, card.pairs[index]),
  }));
}

const tokenResolved = (json, scheme, cssName) =>
  surfaceFor(json, scheme).tokens.find(({ token }) => semanticToCSS(token) === cssName).value;

test("a header ring ground is explained in Espalier's words with the color measured on it, in JSON and text (TR01485 F8)", async (context) => {
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    for (const theme of [lightTheme, darkTheme]) theme.componentProperties = { ...BORDER_GROUND_PROPERTIES };
  });
  await chromeWorkspace(site);
  const { exitCode, json, stderr } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0, stderr);

  // The row tuple is unchanged; the measured colors sit on a sparse map beside it.
  const header = json.chrome.light.find(({ role }) => role === "header");
  assert.ok(header.pairs.every((row) => row.length === 3));
  const ringRows = groundRows(json, "light").filter(({ background }) => background.startsWith("header-button-ring-ground"));
  assert.ok(ringRows.length > 0, "the header's control rings are measured on a derived ground");
  assert.ok(Object.keys(header.grounds).length < header.pairs.length, "rows without a derivation are absent");

  // The border carries the ink's color, which is not the fill's, so that is the color measured.
  const border = await measuredColor(tokenResolved(json, "light", "--esp-color-text"));
  const fill = await measuredColor(tokenResolved(json, "light", "--esp-color-layer-2"));
  assert.notEqual(border, fill);
  assert.ok(ringRows.every(({ color }) => color === border), JSON.stringify(ringRows.map(({ color }) => color)));

  // Each derivation is explained once, in the words Espalier gives it, not words the CLI wrote.
  for (const id of new Set(ringRows.map(({ background }) => background))) {
    assert.equal(json.chromeCatalog.derivations[id], describePaintDerivation(id));
  }

  const text = await run(site, ["theme", "resolve", "--scheme", "light"]);
  assert.equal(text.exitCode, 0, text.stderr);
  assert.match(text.stdout, /Grounds measured/u);
  for (const id of new Set(ringRows.map(({ background }) => background))) {
    assert.ok(text.stdout.includes(`${id}: ${describePaintDerivation(id)}`), id);
  }
  assert.ok(text.stdout.includes(`measured on ${border}`), border);
});

test("a plain header control and its full-screen drawer close control show their grounds, and one derivation differs by scheme (TR01485 F8)", async (context) => {
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    for (const theme of [lightTheme, darkTheme]) {
      theme.componentProperties = {
        "--esp-header-button-style": "plain",
      };
    }
  });
  await chromeWorkspace(site, { header: { navDrawerStyle: "full-screen" } });
  const { exitCode, json, stderr } = await resolveJson(site);
  assert.equal(exitCode, 0, stderr);

  for (const scheme of ["light", "dark"]) {
    const rows = groundRows(json, scheme);
    const bar = rows.find(({ background }) => background === "header-plain-ground");
    const drawer = rows.find(({ background }) => background === "header-plain-ground-drawer");
    assert.ok(bar !== undefined && drawer !== undefined, `${scheme}: plain bar and drawer rows are measured`);
    // The drawer's close control sits on layer 1 here, and the bar on layer 2.
    assert.equal(drawer.color, await measuredColor(tokenResolved(json, scheme, "--esp-color-layer-1")));
    assert.equal(bar.color, await measuredColor(tokenResolved(json, scheme, "--esp-color-layer-2")));
  }
  // One derivation, two schemes, two colors, and one shared explanation.
  const lightBar = groundRows(json, "light").find(({ background }) => background === "header-plain-ground").color;
  const darkBar = groundRows(json, "dark").find(({ background }) => background === "header-plain-ground").color;
  assert.notEqual(lightBar, darkBar);
  assert.equal(json.chromeCatalog.derivations["header-plain-ground-drawer"], describePaintDerivation("header-plain-ground-drawer"));
  assert.equal(Object.keys(json.chromeCatalog.derivations).filter((id) => id === "header-plain-ground").length, 1);

  const text = await run(site, ["theme", "resolve", "--scheme", "dark"]);
  assert.ok(text.stdout.includes(`header-plain-ground-drawer: ${describePaintDerivation("header-plain-ground-drawer")}`));
  const darkDrawer = groundRows(json, "dark").find(({ background }) => background === "header-plain-ground-drawer");
  assert.ok(text.stdout.includes(`measured on ${darkDrawer.color}`));
});

test("header search paint follows the shared style in the selected context", async (context) => {
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    lightTheme.contexts.frame = { componentProperties: {
      "--esp-header-button-style": "plain",
      "--esp-header-plain-icon-color": "--esp-color-headings",
    } };
    darkTheme.contexts.frame = { componentProperties: { "--esp-header-button-style": "button" } };
  });
  const header = { context: "frame" };
  const searchRows = (json, scheme) => chromePairs(json, scheme, "header").filter(({ element }) => element === "search-button");

  await chromeWorkspace(site, { header, publishing: { allowSearch: true } });
  const active = await resolveJson(site);
  assert.equal(active.exitCode, 0, active.stdout);
  const plain = searchRows(active.json, "light");
  assert.ok(plain.some(({ kind, state }) => kind === "graphic" && state === "rest"));
  assert.ok(plain.some(({ kind, state }) => kind === "graphic" && state === "hover"));
  assert.ok(plain.some(({ kind, state }) => kind === "ring" && state === "focus"));
  assert.ok(plain.every(({ background, required, ratio }) => background === "header-plain-ground" && required === 3 && ratio >= 3));
  const button = searchRows(active.json, "dark");
  assert.ok(button.some(({ kind, state }) => kind === "graphic" && state === "rest"));
  assert.ok(button.every(({ background }) => background !== "header-plain-ground"));

  await chromeWorkspace(site, { header, publishing: { allowSearch: false } });
  const inactive = await resolveJson(site);
  assert.equal(inactive.exitCode, 0, inactive.stdout);
  for (const scheme of ["light", "dark"]) assert.deepEqual(searchRows(inactive.json, scheme), []);
});

test("legacy WCAG ratios preserve clamping, display precision, and AA decisions for gamut-edge colors", async (context) => {
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.anchors.saturated = "oklch(0.5 0.25 35)";
    lightTheme.tones.edge = 0.5;
    lightTheme.semanticMappings.background = { source: "anchor:saturated", lightness: "tone:edge" };
    lightTheme.explicitMappingTokens = [...lightTheme.explicitMappingTokens, "background"];
  });
  const { exitCode, json } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0);
  const { color } = await loadThemeEngines();
  const surface = surfaceFor(json, "light");
  let gamutEdge = false;
  const luminance = new Map(surface.tokens.map(({ token, value }) => {
    const { r, g, b } = color.oklchToSRGB(color.gamutMapToSRGB(color.parseCssColor(value)));
    gamutEdge ||= [r, g, b].some((channel) => channel < 0 || channel > 1);
    const linear = (channel) => color.gammaToLinear(Math.max(0, Math.min(1, channel)));
    return [token, 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)];
  }));
  assert.equal(gamutEdge, true, "the fixture must exercise the legacy clamp");
  for (const { token, background, required, ratio, aa } of surface.pairs) {
    const [lighter, darker] = [luminance.get(token), luminance.get(background)].sort((a, b) => b - a);
    const raw = (lighter + 0.05) / (darker + 0.05);
    assert.equal(ratio, Math.floor(raw * 100 + 1e-9) / 100, token);
    assert.equal(aa, raw >= required, token);
  }
});

test("narrowing never skips validation of the whole pair", async (context) => {
  const site = await workspace(context, ({ darkTheme }) => {
    delete darkTheme.roles;
  });
  const { exitCode, json } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 1);
  assert.equal(json.ok, false);
  // The code and the full path list theme push and validate give a stale workspace.
  assert.equal(json.error.code, "theme.settings_missing");
  assert.equal(json.error.field, "darkTheme.roles");
  assert.deepEqual(json.error.details.map((detail) => detail.field), ["darkTheme.roles"]);
});

test("an unknown context lists the declared ones; a bad scheme is a usage fault", async (context) => {
  const site = await workspace(context);
  const unknown = await resolveJson(site, ["--context", "nope"]);
  assert.equal(unknown.exitCode, 1);
  assert.equal(unknown.json.error.code, "theme.context_unknown");
  assert.deepEqual(unknown.json.error.alternatives, ["inverted", "raised", "subtle"]);

  const scheme = await run(site, ["theme", "resolve", "--scheme", "sepia"]);
  assert.equal(scheme.exitCode, 2);
  assert.equal(JSON.parse(scheme.stdout).error.code, "theme.scheme_invalid");
  const twice = await run(site, ["theme", "resolve", "--scheme", "dark", "--scheme", "light"]);
  assert.equal(JSON.parse(twice.stdout).error.code, "cli.duplicate_option");
});

test("a workspace that was never pulled is refused, and the network stays untouched", async (context) => {
  const site = await workspace(context);
  await rm(path.join(site.root, "site", "settings"), { recursive: true });
  const { exitCode, json, calls } = await resolveJson(site);
  assert.equal(exitCode, 1);
  assert.equal(json.error.code, "theme.settings_missing");
  assert.deepEqual(calls, []);
});

test("keeps complete surfaces with component properties inside the result bound", async (context) => {
  const componentProperties = {
    "--esp-breadcrumb-separator-color": "--esp-color-border",
    "--esp-footer-heading-size": "medium",
    "--esp-header-brand-logo-max-width": "20rem",
  };
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    for (const theme of [lightTheme, darkTheme]) {
      theme.componentProperties = componentProperties;
      for (let index = 0; index < 40; index += 1) {
        theme.contexts[`zone-${String(index).padStart(2, "0")}`] = structuredClone(theme.contexts.subtle);
      }
    }
  });
  const { exitCode, stdout, json } = await resolveJson(site);
  assert.equal(exitCode, 0);
  assert.ok(Buffer.byteLength(stdout, "utf8") < LIMITS.githubOutputBytes);
  assert.ok(json.omittedSurfaces.count > 0);
  const shown = json.schemes.flatMap(({ scheme, surfaces }) => surfaces.map((surface) => {
    assert.equal(surface.tokens.length, SEMANTIC_COLOR_NAMES.length);
    assert.equal(surface.pairs.length, Object.keys(TOKEN_PAIRINGS).length);
    assert.deepEqual(
      Object.fromEntries(surface.componentProperties.map((row) => [row.name, row.authored])),
      componentProperties,
    );
    return `${scheme}/${surface.context}`;
  }));
  assert.ok(shown.length > 0);
  assert.equal(json.omittedSurfaces.count + shown.length, 2 * 44);
  for (const omitted of json.omittedSurfaces.items) assert.ok(!shown.includes(`${omitted.scheme}/${omitted.context}`));
  assert.equal(json.contexts.count, 43);
  // Narrowing to one context gets the surface back.
  const narrowed = await resolveJson(site, ["--scheme", "dark", "--context", "zone-39"]);
  assert.equal(narrowed.json.omittedSurfaces, undefined);
  const surface = surfaceFor(narrowed.json, "dark", "zone-39");
  assert.deepEqual(
    Object.fromEntries(surface.componentProperties.map((row) => [row.name, row.authored])),
    componentProperties,
  );
});

test("text resolve keeps a long component value without expanding the other rows", async (context) => {
  const longWidth = `20.${"0".repeat(5_000)}rem`;
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.contexts.raised.componentProperties = {
      "--esp-header-brand-logo-max-width": longWidth,
      "--esp-breadcrumb-separator-size": "1rem",
      "--esp-footer-heading-size": "normal",
      "--esp-footer-link-decoration": "underline",
      "--esp-footer-link-underline-offset": ".1em",
      "--esp-footer-link-underline-thickness": "auto",
      "--esp-heading-1-color": "--esp-color-headings",
    };
  });
  const { exitCode, stdout, stderr } = await run(site, ["theme", "resolve", "--scheme", "light", "--context", "raised"]);
  assert.equal(exitCode, 0, stderr);
  assert.ok(stdout.includes(`Authored "${longWidth}" → resolved ${longWidth}.`));
  assert.ok(stdout.includes('Authored "1rem" → resolved 1rem.'));
  assert.ok(Buffer.byteLength(stdout, "utf8") < LIMITS.githubOutputBytes);
});

test("an oversized component property does not hide other scheme surfaces", async (context) => {
  const longNames = ["a", "b"].map((middle) => `a${"x".repeat(6_500)}${middle}${"y".repeat(50)}`);
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    lightTheme.componentProperties = {
      "--esp-header-brand-logo-max-width": `20.${"0".repeat(35_000)}rem`,
    };
    for (const name of [...longNames, "root"]) {
      lightTheme.contexts[name] = {};
      darkTheme.contexts[name] = {};
    }
  });
  const { exitCode, stdout, json } = await resolveJson(site);
  assert.equal(exitCode, 0);
  assert.ok(Buffer.byteLength(stdout, "utf8") < LIMITS.githubOutputBytes);
  assert.ok(surfaceFor(json, "dark", "raised"));
  assert.equal(json.omittedSurfaces.oversizedCount, 1 + Object.keys(site.settings.lightTheme.contexts).length);
  assert.ok(json.omittedSurfaces.items.some(({ scheme, context, reason }) =>
    scheme === "light" && context === null && reason === "surface_too_large"));
  const lightOmissions = json.omittedSurfaces.items.filter(({ scheme }) => scheme === "light");
  for (const position of [1, 2]) {
    assert.ok(lightOmissions.some(({ context, reason }) =>
      context?.endsWith(`…${"y".repeat(40)} [context ${position}]`) && reason === "surface_too_large"));
  }
  assert.ok(lightOmissions.some(({ context }) => context === "raised"));
  const text = await run(site, ["theme", "resolve"]);
  assert.equal(text.exitCode, 0, text.stderr);
  const { count, oversizedCount } = json.omittedSurfaces;
  assert.ok(text.stdout.includes(`Omitted surfaces (${count} total, ${oversizedCount} too large under the narrowest selectors)`));
  assert.match(text.stdout, /^  light · page \(root\) \[too large under the narrowest selectors\]$/mu);
  assert.match(text.stdout, /^  light · context root \[too large under the narrowest selectors\]$/mu);

  const narrowed = await resolveJson(site, ["--scheme", "light", "--context", "raised"]);
  assert.equal(narrowed.exitCode, 1);
  assert.equal(narrowed.json.error.code, "theme.resolve_surface_too_large");
  assert.equal(narrowed.json.error.field, "lightTheme.contexts.raised");
});

test("a surface omitted from a busy report fits after narrowing", async (context) => {
  const width = `20.${"0".repeat(15_000)}rem`;
  const property = "--esp-header-brand-logo-max-width";
  const selected = `zone-1-${"x".repeat(128)}`;
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    lightTheme.tones = { ...lightTheme.tones, "mid-band": 0.55 };
    lightTheme.semanticMappings.background = { source: "primary", lightness: "tone:mid-band" };
    lightTheme.explicitMappingTokens = [...lightTheme.explicitMappingTokens, "background"];
    lightTheme.componentProperties = { [property]: width };
    for (let index = 0; index < 32; index += 1) {
      const name = index === 1 ? selected : `zone-${index}`;
      lightTheme.contexts[name] = {};
      darkTheme.contexts[name] = {};
    }
  });
  const full = await resolveJson(site);
  assert.equal(full.exitCode, 0);
  assert.equal(full.json.flags.truncated, true);
  assert.ok(full.json.omittedSurfaces.items.some(({ scheme, context, reason }) =>
    scheme === "light" && context === selected && reason === undefined));
  assert.equal(full.json.omittedSurfaces.oversizedCount, undefined);
  const narrower = await resolveJson(site, ["--scheme", "light", "--context", selected]);
  assert.equal(narrower.exitCode, 0, narrower.stderr);
  assert.equal(narrower.json.omittedSurfaces, undefined);
  const surface = surfaceFor(narrower.json, "light", selected);
  assert.equal(surface.componentProperties.find(({ name }) => name === property).authored, width);
});

for (const scope of ["raised", null]) {
  test(`classifies an oversized ${scope ?? "root"} surface using the chrome its retry keeps`, async (context) => {
    const property = "--esp-header-brand-logo-max-width";
    const width = `20.${"0".repeat(28_000)}rem`;
    const site = await workspace(context, ({ lightTheme }) => {
      if (scope === null) {
        lightTheme.componentProperties = { [property]: width };
        for (const zone of Object.values(lightTheme.contexts)) zone.componentProperties = { [property]: "16rem" };
      } else {
        lightTheme.contexts[scope].componentProperties = { [property]: width };
      }
    });
    const selectors = scope === null ? ["--scheme", "light"] : ["--scheme", "light", "--context", scope];
    const withoutChrome = await resolveJson(site, selectors);
    assert.equal(withoutChrome.exitCode, 0, withoutChrome.stdout);
    assert.ok(surfaceFor(withoutChrome.json, "light", scope));
    await chromeWorkspace(site, { header: { context: "raised" }, footer: { context: "raised" } });
    const broad = await resolveJson(site);
    assert.equal(broad.exitCode, 0, broad.stdout);
    assert.ok(broad.json.chrome.light.some(({ context }) => context === "raised"));
    assert.ok(broad.json.omittedSurfaces.items.some(({ scheme, context, reason }) =>
      scheme === "light" && context === scope && reason === "surface_too_large"), JSON.stringify(broad.json.omittedSurfaces));
    const selected = await resolveJson(site, selectors);
    if (scope === null) {
      assert.equal(selected.exitCode, 0, selected.stdout);
      assert.ok(selected.json.chrome.light.some(({ context }) => context === "raised"));
      assert.ok(selected.json.omittedSurfaces.items.some(({ context, reason }) =>
        context === null && reason === "surface_too_large"));
    } else {
      assert.equal(selected.exitCode, 1, selected.stdout.slice(0, 300));
      assert.equal(selected.json.error.code, "theme.resolve_surface_too_large");
      assert.equal(selected.json.error.field, "lightTheme.contexts.raised");
    }
  });
}

test("keeps a near-limit root using the real aggregate omissions for individually fitting contexts", async (context) => {
  const property = "--esp-header-brand-logo-max-width";
  const width = `20.${"0".repeat(26_000)}rem`;
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    lightTheme.componentProperties = { [property]: width };
    lightTheme.contexts = {};
    darkTheme.contexts = {};
    for (let index = 0; index < 128; index += 1) {
      const name = `z${String(index).padStart(3, "0")}`;
      lightTheme.contexts[name] = { componentProperties: { [property]: "16rem" } };
      darkTheme.contexts[name] = {};
    }
  });
  const narrowed = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(narrowed.exitCode, 0, narrowed.stdout.slice(0, 300));
  assert.ok(Buffer.byteLength(narrowed.stdout) < LIMITS.githubOutputBytes);
  const root = surfaceFor(narrowed.json, "light");
  assert.equal(root.componentProperties.find(({ name }) => name === property).authored, width);
  assert.equal(narrowed.json.omittedSurfaces.count, 128);
  assert.equal(narrowed.json.omittedSurfaces.oversizedCount, undefined);
  assert.ok(narrowed.json.omittedSurfaces.items.every(({ context, reason }) => context !== null && reason === undefined));
  const selected = await resolveJson(site, ["--scheme", "light", "--context", "z127"]);
  assert.equal(selected.exitCode, 0, selected.stdout.slice(0, 300));
  assert.equal(surfaceFor(selected.json, "light", "z127").componentProperties.find(({ name }) => name === property).authored, "16rem");
});

test("a theme at the context limit with long names and many flags still fits the output bound", async (context) => {
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    lightTheme.tones = { ...lightTheme.tones, "mid-band": 0.55 };
    lightTheme.semanticMappings.background = { source: "primary", lightness: "tone:mid-band" };
    lightTheme.explicitMappingTokens = [...lightTheme.explicitMappingTokens, "background"];
    for (const theme of [lightTheme, darkTheme]) {
      theme.semanticMappings = Object.fromEntries(SEMANTIC_COLOR_NAMES.map((name) =>
        [name, theme.semanticMappings[name] ?? { source: "anchor:root", lightness: "text" }]
      ));
      theme.explicitMappingTokens = [...SEMANTIC_COLOR_NAMES];
      theme.contexts = {};
      for (let index = 0; index < 128; index += 1) {
        theme.contexts[`z${String(index).padStart(3, "0")}-${"x".repeat(55)}`] = { canvas: "primary" };
      }
    }
  });
  let json;
  for (const extra of [["--json"], []]) {
    const { exitCode, stdout } = await run(site, ["theme", "resolve", ...extra]);
    assert.equal(exitCode, 0, stdout.slice(0, 300));
    assert.ok(Buffer.byteLength(stdout, "utf8") < LIMITS.githubOutputBytes);
    if (extra.length === 0) {
      assert.match(stdout, /Use --scheme dark to view the omitted dark root page\./u);
      assert.match(stdout, /A root retry keeps its scheme's named contexts and chrome\./u);
    } else {
      json = JSON.parse(stdout);
    }
  }
  assert.equal(json.omittedSurfaces.truncated, true);
  assert.ok(json.omittedSurfaces.items.every(({ scheme, context }) => scheme !== "dark" || context !== null));
  assert.deepEqual(json.omittedSurfaces.retryRootSchemes, ["dark"]);
  const dark = await resolveJson(site, ["--scheme", "dark"]);
  assert.equal(dark.exitCode, 0, dark.stdout.slice(0, 300));
  assert.equal(surfaceFor(dark.json, "dark").context, null);
  assert.equal(dark.json.omittedSurfaces.truncated, true);
  assert.ok(dark.json.omittedSurfaces.items.every(({ context }) => context !== null));
  assert.match(formatThemeResolve(dark.json), /Read full names under lightTheme\.contexts or darkTheme\.contexts in settings\/taproot-styles\.json\./u);
  assert.match(formatThemeResolve({ ...dark.json, source: "site" }),
    /Run taproot-site pull in a separate workspace for the same site to preserve local edits\./u);
  assert.equal(json.contexts.count, 128);
  assert.equal(json.contexts.truncated, true);
  assert.equal(json.flags.truncated, true);
  assert.ok(json.flags.count > json.flags.items.length);
  assert.ok(surfaceFor(json, "light").tokens.every(({ origin }) => origin === "pinned"));
  assert.ok(json.omittedTokens.length > 0);
  assert.equal(json.omittedTokensHelp, "taproot-site help tokens");
  assert.deepEqual([...Object.keys(json.tokens), ...json.omittedTokens].sort(), [...SEMANTIC_COLOR_NAMES].sort());
});

test("--context refuses an empty value, a control character, or another option", async (context) => {
  const site = await workspace(context);
  for (const value of [["--context", ""], ["--context", "line\nfeed"], ["--context", "--json"]]) {
    const { exitCode, stdout } = await run(site, ["theme", "resolve", ...value]);
    assert.equal(exitCode, 2);
    assert.equal(JSON.parse(stdout).error.code, "theme.context_invalid");
  }
});

test("the table goes to stdout and the JSON result to GITHUB_OUTPUT", async (context) => {
  const site = await workspace(context);
  const outputFile = path.join(site.root, "github-output");
  await writeFile(outputFile, "");
  const { exitCode, stdout } = await run(site, ["theme", "resolve", "--scheme", "light", "--context", "raised"], {
    environment: { GITHUB_OUTPUT: outputFile },
  });
  assert.equal(exitCode, 0);
  assert.match(stdout, /^Compiled colors/u);
  assert.match(await readFile(outputFile, "utf8"), /"verb":"theme resolve"/u);
});

test("--site reads the site's presentation with a credential and compiles the same colors", async (context) => {
  const site = await workspace(context);
  const presentation = {
    siteId: site.siteId,
    revision: "c".repeat(64),
    styleSettings: {
      lightTheme: encodeTheme(site.settings.lightTheme),
      darkTheme: encodeTheme(site.settings.darkTheme),
    },
  };
  const served = await resolveJson(site, ["--site"], {
    environment: { TAPROOT_SITE_KEY: TOKEN },
    fetch: async () => new Response(JSON.stringify(presentation), { headers: { "content-type": "application/json" } }),
  });
  assert.equal(served.exitCode, 0, served.stderr);
  assert.equal(served.json.source, "site");
  assert.equal(served.json.siteId, site.siteId);
  assert.equal(served.calls.length, 1);
  assert.match(served.calls[0], new RegExp(`/v1/sites/${site.siteId}/presentation$`, "u"));
  assert.doesNotMatch(`${served.stdout}${served.stderr}`, new RegExp(TOKEN, "u"));

  const offline = await resolveJson(site);
  assert.deepEqual(served.json.schemes, offline.json.schemes);
  assert.deepEqual(served.json.flags, offline.json.flags);

  const unsigned = await resolveJson(site, ["--site"]);
  assert.equal(unsigned.exitCode, 1);
  assert.equal(unsigned.json.ok, false);
  assert.deepEqual(unsigned.calls, []);
});

test("--site reports verified context settings without reading page sources", async (context) => {
  const site = await workspace(context);
  const presentation = {
    siteId: site.siteId,
    revision: "c".repeat(64),
    styleSettings: {
      lightTheme: encodeTheme(site.settings.lightTheme),
      darkTheme: encodeTheme(site.settings.darkTheme),
    },
    headerSettings: { context: "raised", headerHeightMultiplier: "invalid" },
    sitePublishingPreferences: {
      listingCardContext: "raised",
      footerSettings: { context: "raised", enabled: true, showBrand: "invalid" },
    },
  };
  const options = {
    environment: { TAPROOT_SITE_KEY: TOKEN },
    fetch: async () => new Response(JSON.stringify(presentation), { headers: { "content-type": "application/json" } }),
  };
  const selection = ["--site", "--scheme", "light", "--context", "raised"];
  const { exitCode, json, calls } = await resolveJson(site, selection, options);
  assert.equal(exitCode, 0, JSON.stringify(json));
  assert.equal(calls.length, 1);
  assert.deepEqual(json.contextUsage, {
    scope: "site",
    status: "unavailable",
    contexts: [{ context: "raised", usedBy: { header: true, footer: true, listingCards: true, placeCard: false, placeVerdict: false, saveButton: false, folders: null, sections: null, ctas: null } }],
    omitted: 0,
  });
  assert.equal(json.contextUsageSkipped, undefined);

  const text = await run(site, ["theme", "resolve", ...selection], options);
  assert.equal(text.exitCode, 0, text.stderr);
  assert.match(text.stdout, /Context usage \(site, page evidence unavailable\)\nPage sources were not read in site mode/u);
  assert.match(text.stdout, /raised: header yes, footer yes, listing cards yes, place card no, place verdict no, save button no, folders unknown, sections unknown, calls to action unknown/u);
});

test("indexed chrome shares identities across schemes, preserves provenance and decodes the text report", async (context) => {
  const site = await workspace(context, (settings) => {
    // Without a logo the header prints the brand text, and faint headings give it a failing pair.
    settings.lightLogoId = "";
    settings.darkLogoId = "";
    settings.lightTheme.tones["faint-heading"] = 0.552;
    settings.lightTheme.semanticMappings.headings = { source: "anchor:root", lightness: "tone:faint-heading" };
    settings.lightTheme.explicitMappingTokens.push("headings");
    for (const theme of [settings.lightTheme, settings.darkTheme]) {
      theme.contexts.charcoal = {};
      theme.contexts.header = {};
    }
  });
  await chromeWorkspace(site, {
    header: { context: "charcoal" },
    footer: { context: "charcoal" },
    publishing: { allowSearch: true, recipeTagsIcon: "none" },
  });
  const { json, exitCode, calls } = await resolveJson(site);
  assert.equal(exitCode, 0);
  assert.deepEqual(calls, []);
  assert.equal(json.chromeNavigationUnavailable, undefined);
  assert.ok(json.contexts.items.includes("header"));
  assert.deepEqual(json.chrome.light.map(({ role, context }) => [role, context]), [
    ["header", "charcoal"], ["footer", "charcoal"],
  ]);
  assert.ok(json.schemes.every((scheme) => !Object.hasOwn(scheme, "chrome")));
  const brand = chromePairs(json, "light", "header").find(({ element, state }) => element === "brand-text" && state === "rest");
  assert.equal(brand.foreground, "headings");
  assert.equal(brand.required, 4.5);
  assert.ok(brand.ratio < brand.required);
  assert.ok(chromePairs(json, "light", "header").some(({ element }) => element === "search-button"));
  const brandRow = json.chrome.light[0].pairs.find((row) => decodeChromePair(json.chromeCatalog, row).element === "brand-text");
  assert.ok(json.chrome.dark[0].pairs.some(([identity]) => identity === brandRow[0]));
  assert.ok(json.flags.items.some((flag) =>
    flag.field === "site-header.context" && flag.element === "brand-text" && flag.ratio === brand.ratio));

  const selected = await resolveJson(site, ["--scheme", "light", "--context", "charcoal"]);
  assert.deepEqual(Object.keys(selected.json.chrome), ["light"]);
  assert.equal(selected.json.contrast.pairs, Object.keys(TOKEN_PAIRINGS).length
    + selected.json.chrome.light.reduce((count, card) => count + card.pairs.length, 0));
  assert.equal(selected.json.flags.count, selected.json.contrast.belowAa);
  assert.ok(selected.json.flags.items.every(({ context, scheme }) => scheme === "light" && context === "charcoal"));
  const noChrome = await resolveJson(site, ["--context", "header"]);
  assert.deepEqual(noChrome.json.chrome, { light: [], dark: [] });
  assert.equal(noChrome.json.contrast.pairs, 2 * Object.keys(TOKEN_PAIRINGS).length);
  assert.deepEqual(noChrome.json.chromeCatalog.pairs, []);

  const human = await run(site, ["theme", "resolve", "--scheme", "light", "--context", "charcoal"]);
  assert.match(human.stdout, /light · header · context charcoal/u);
  assert.match(human.stdout, /brand-text\/rest\s+headings\s+layer2\s+\d\.\d\d:1\s+4\.50:1\s+BELOW AA/u);
  assert.match(formatThemeResolve({ ...selected.json, schemes: [] }), /brand-text\/rest.+BELOW AA/u);
});

test("huge selected names keep every indexed pair and the 24 KiB allowance inside the Actions bound", async (context) => {
  const longName = "z".repeat(20_000);
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    lightTheme.tones = { ...lightTheme.tones, "mid-band": 0.55 };
    lightTheme.semanticMappings.background = { source: "primary", lightness: "tone:mid-band" };
    lightTheme.explicitMappingTokens = [...lightTheme.explicitMappingTokens, "background"];
    for (const theme of [lightTheme, darkTheme]) {
      theme.contexts = { [longName]: {} };
      for (let index = 0; index < 127; index += 1) {
        theme.contexts[`z${String(index).padStart(3, "0")}-${"x".repeat(95)}`] = { canvas: "primary" };
      }
    }
  });
  await chromeWorkspace(site, {
    header: { context: longName, headerPosition: "fixed", headerHeightMultiplier: "3.0" },
    footer: { context: longName },
    publishing: { allowSearch: true, recipeTagsIcon: "none" },
  });
  const output = path.join(site.root, "outputs");
  await writeFile(output, "");
  const { exitCode, stdout, json } = await resolveJson(site, [], { environment: { GITHUB_OUTPUT: output } });
  assert.equal(exitCode, 0);
  assert.ok(Buffer.byteLength(stdout.trim(), "utf8") <= LIMITS.githubOutputBytes);
  assert.ok((await readFile(output, "utf8")).includes(stdout.trim()));
  assert.deepEqual(Object.keys(json.chrome), ["light", "dark"]);
  for (const entries of Object.values(json.chrome)) {
    assert.deepEqual(entries.map(({ role }) => role), ["header", "footer"]);
    for (const entry of entries) {
      assert.deepEqual(
        [entry.context, entry.contextTruncated, entry.contextLength],
        [longName.slice(0, 128), true, longName.length],
      );
      assert.ok(entry.pairs.length > 0);
      assert.ok(entry.pairs.every((row) => decodeChromePair(json.chromeCatalog, row).element.length > 0));
    }
  }
  const legacy = await resolveThemePair(site.settings.lightTheme, site.settings.darkTheme);
  const allSurfaces = legacy.schemes.flatMap(({ scheme, surfaces }) => surfaces.map((surface) => ({ scheme, surface })));
  const legacyFloor = withinByteBudget(allSurfaces, 24 * 1024);
  const shown = json.schemes.flatMap(({ scheme, surfaces }) => surfaces.map((surface) => ({ scheme, surface })));
  assert.ok(legacyFloor.length > 1);
  assert.deepEqual(shown.slice(0, legacyFloor.length), legacyFloor);
  const chromeCount = Object.values(json.chrome).flat().reduce((total, entry) => total + entry.pairs.length, 0);
  const retainedFlags = Object.entries(json.chrome).flatMap(([scheme, surfaces]) => surfaces.flatMap(({ role }) =>
    chromePairs(json, scheme, role))).filter(({ ratio, required }) => ratio < required);
  assert.equal(json.contrast.pairs, legacy.contrast.pairs + chromeCount);
  assert.equal(json.contrast.belowAa, legacy.contrast.belowAa + retainedFlags.length);
  assert.equal(json.contexts.truncated, true);
  assert.equal(json.flags.truncated, true);
  assert.equal(json.omittedSurfaces.truncated, true);
});

test("resolves the released disclosure, hover bar, and context-specific button shadow", async (context) => {
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    lightTheme.contexts["shadow-test"] = {};
    darkTheme.contexts["shadow-test"] = { lightness: { raised2: 0.28, shadow: 0.76 } };
  });
  const { navItems } = await chromeWorkspace(site, {
    header: { context: "shadow-test", showThemeToggle: false },
    publishing: { allowSearch: false },
  });
  const draft = navItems[0];
  const button = navItems.find(({ appearance }) => appearance === "NAV_ITEM_APPEARANCE_BUTTON");
  const manifestPath = path.join(site.root, "site", ".taproot-site-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.pages.find(({ resourceId }) => resourceId === draft.resourceId).status = "PAGE_STATUS_DRAFT";
  const group = {
    id: "a0000000-0000-4000-8000-0000000000e0", kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "More",
    children: [{
      id: "a0000000-0000-4000-8000-0000000000e1", kind: "NAV_ITEM_KIND_EXTERNAL_URL",
      title: "Guide", externalUrl: "https://example.test/guide",
    }],
  };
  await Promise.all([
    writeFile(manifestPath, JSON.stringify(manifest)),
    writeFile(path.join(site.root, "site", "nav.json"), JSON.stringify({ siteId: site.siteId, navItems: [draft, button, group] })),
  ]);

  const themed = await resolveJson(site, ["--scheme", "dark", "--context", "shadow-test"]);
  assert.equal(themed.exitCode, 0, themed.stderr);
  const painted = chromePairs(themed.json, "dark", "header");
  const restDisclosure = painted.find(({ element, state }) => element === "nav-group-disclosure" && state === "rest");
  assert.deepEqual([restDisclosure.foreground, restDisclosure.background, restDisclosure.required], ["text", "layer2", 3]);
  assert.ok(restDisclosure.ratio > 3);
  const hoverBar = painted.find(({ element }) => element === "nav-hover-indicator");
  assert.deepEqual(hoverBar, {
    element: "nav-hover-indicator", foreground: "nav-hover-indicator-ink", background: "layer2", state: "hover", kind: "graphic",
    ratio: 12.45, required: 3,
  });
  assert.ok(painted.some(({ element }) => element.startsWith("burger")));
  assert.ok(painted.every(({ element }) => !element.startsWith("search") && !element.startsWith("theme-toggle")));
  const shadow = (pairs) => pairs.find(({ element, kind, state }) => element === "nav-button" && kind === "ring" && state === "focus");
  assert.deepEqual(shadow(painted), {
    element: "nav-button", foreground: "button-focus-shadow", background: "layer2", state: "focus", kind: "ring",
    ratio: 2.44, required: 3,
  });
  const headerPath = path.join(site.root, "site", "settings", "site-header.json");
  const header = JSON.parse(await readFile(headerPath, "utf8"));
  header.settings.context = "";
  await writeFile(headerPath, JSON.stringify(header));

  const root = await resolveJson(site, ["--scheme", "dark"]);
  assert.equal(root.exitCode, 0, root.stderr);
  assert.equal(shadow(chromePairs(root.json, "dark", "header")).ratio, 3.39);
});

test("measures root chrome and applies the text threshold to visible footer group headings", async (context) => {
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.tones["group-heading"] = 0.552;
    lightTheme.semanticMappings.headings = { source: "anchor:root", lightness: "tone:group-heading" };
    lightTheme.explicitMappingTokens.push("headings");
  });
  await chromeWorkspace(site, { footer: { asideHeadingContent: { paragraphs: [] } } });
  const enabled = await resolveJson(site);
  assert.equal(enabled.exitCode, 0, enabled.stderr);
  for (const cards of Object.values(enabled.json.chrome)) {
    assert.deepEqual(cards.map(({ role, context: name }) => [role, name]), [["header", null], ["footer", null]]);
  }
  const heading = chromePairs(enabled.json, "light", "footer").find(({ element }) => element === "footer-heading");
  assert.deepEqual(heading, {
    element: "footer-heading", foreground: hasFittedFooter ? "footer-heading-ink" : "headings", background: "layer2",
    state: "rest", kind: "text", ratio: hasFittedFooter ? 4.33 : 3.5, required: 4.5,
  });
  assert.ok(enabled.json.flags.items.some(({ element, role, scheme, required }) =>
    element === heading.element && role === "footer" && scheme === "light" && required === 4.5));

  await chromeWorkspace(site, { header: { brandText: "" }, footer: { enabled: false, context: "raised" } });
  const disabled = await resolveJson(site);
  assert.equal(disabled.exitCode, 0, disabled.stderr);
  for (const scheme of ["light", "dark"]) {
    assert.deepEqual(disabled.json.chrome[scheme].map(({ role }) => role), ["header"]);
    assert.ok(chromePairs(disabled.json, scheme, "header").every(({ element }) => element !== "brand-text"));
  }
});

test("resolve keeps the base report when optional appearance or the chrome fit is unavailable", async (context) => {
  const site = await workspace(context);
  await chromeWorkspace(site, { header: { showThemeToggle: "invalid" }, publishing: { allowSearch: true } });
  const optional = await resolveJson(site);
  assert.equal(optional.exitCode, 0);
  assert.deepEqual(optional.json.chrome.light.map(({ role }) => role), ["footer"]);
  const handlers = {
    "theme resolve": (invocation) => themeResolve(invocation, { loadFit: async () => { throw new Error("unavailable"); } }),
  };
  const unavailable = await resolveJson(site, ["--scheme", "dark"], { handlers });
  assert.equal(unavailable.exitCode, 0);
  assert.equal(unavailable.json.chromeUnavailable, true);
  assert.deepEqual(unavailable.json.chrome, { dark: [] });
  assert.match(formatThemeResolve(unavailable.json), /theme report was unavailable/u);
  assert.match(formatThemeResolve(unavailable.json), /measured pairs/u);
});

test("resolve reports the page links it could not measure, in JSON and in text", async (context) => {
  const site = await workspace(context);
  const { navItems } = await chromeWorkspace(site);
  const manifestPath = path.join(site.root, "site", ".taproot-site-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const target = navItems.find((item) => item.kind === "NAV_ITEM_KIND_PAGE");
  manifest.pages.find((page) => page.resourceId === target.resourceId).status = "PAGE_STATUS_DRAFT";
  await writeFile(manifestPath, JSON.stringify(manifest));
  const result = await resolveJson(site);
  assert.equal(result.exitCode, 0, result.stderr);
  // The default theme's surfaces come close to the output bound, and how many fit depends on the installed
  // Espalier's report size, so the count is what this fixes. The bound's order (surfaces first, then rows) is
  // covered by the long-list test below (TR01420).
  assert.ok(result.json.skippedNavigationLinks.count >= 1);
  assert.match(formatThemeResolve(result.json), /page link\(s\) were not measured/u);
  const narrowed = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(narrowed.exitCode, 0, narrowed.stderr);
  assert.ok(narrowed.json.skippedNavigationLinks.items.some(({ reason }) => reason === "draft_page"));

  manifest.pages.find((page) => page.resourceId === target.resourceId).status = "PAGE_STATUS_APPROVED";
  await writeFile(manifestPath, JSON.stringify(manifest));
  const approved = await resolveJson(site);
  assert.equal(approved.json.skippedNavigationLinks, undefined);
});

test("resolve bounds a long skipped-link list within its report (TR01420)", async (context) => {
  const site = await workspace(context);
  const { navItems } = await chromeWorkspace(site);
  const manifestPath = path.join(site.root, "site", ".taproot-site-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const target = navItems.find((item) => item.kind === "NAV_ITEM_KIND_PAGE");
  const draft = manifest.pages.find((page) => page.resourceId === target.resourceId);
  draft.status = "PAGE_STATUS_DRAFT";
  draft.path = Array.from({ length: 8 }, (_, index) => `segment-${index}-${"x".repeat(20)}`).join("/");
  await writeFile(manifestPath, JSON.stringify(manifest));
  const navPath = path.join(site.root, "site", "nav.json");
  const navigation = JSON.parse(await readFile(navPath, "utf8"));
  const copies = Array.from({ length: 50 }, (_, index) => ({ ...target, id: `eeeeeeee-0000-4000-8000-${String(index).padStart(12, "0")}`, children: [] }));
  navigation.navItems = copies;
  await writeFile(navPath, JSON.stringify(navigation));
  // The two-scheme default report fills its bound with surfaces and token paints before any skipped row (TR01485 F8).
  const result = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(result.exitCode, 0, result.stderr);
  const skipped = result.json.skippedNavigationLinks;
  assert.ok(skipped.count >= 50);
  assert.equal(skipped.truncated, true);
  assert.ok(skipped.items.length > 0 && skipped.items.length < 50);
  assert.ok(Buffer.byteLength(JSON.stringify(skipped), "utf8") <= 8 * 1024);
});

test("resolve publishes a paints record and text line for a status-color warning", async (context) => {
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.intents = { danger: "oklch(0.6 0.2 25)", warning: "oklch(0.6 0.2 32)" };
  });
  const result = await resolveJson(site);
  assert.equal(result.exitCode, 0, result.stderr);
  const { statusWarningPaints } = result.json;
  assert.deepEqual(statusWarningPaints.map(({ family }) => family), ["danger", "warning"]);
  assert.ok(statusWarningPaints.every(({ paints }) => Array.isArray(paints)));
  assert.match(formatThemeResolve(result.json), /Status color warnings[\s\S]*Paints \(danger\)/u);
});

/** A workspace whose default theme collides with a gold action in two contexts, so each raises a context warning. */
async function collidingContextWorkspace(context, edit = () => {}) {
  const defaults = JSON.parse(await readFile(new URL("./fixtures/default-site-theme.json", import.meta.url), "utf8"));
  const colliding = (base) => ({
    ...structuredClone(base),
    semanticMappings: {},
    anchors: { brand: "#b83280", gold: "#e8a800" },
    roles: {
      canvas: "primary",
      ink: { color: "primary", heading: "anchor:brand" },
      accent: { color: "anchor:brand", text: "anchor:brand" },
      action: { color: "anchor:brand", ink: "primary" },
      structure: "primary",
    },
    contexts: Object.fromEntries(["highlight", "riso-pink"].map((name) =>
      [name, { canvas: "anchor:brand", ink: "primary", action: "anchor:gold" }])),
  });
  return await workspace(context, (settings) => {
    settings.lightTheme = colliding(defaults.light.theme);
    settings.darkTheme = colliding(defaults.dark.theme);
    edit(settings);
  });
}

/** Gives the chrome workspace's home page a manifest file, plus any further page sources and manifest rows. */
async function addPageSources(site, files, manifestPages = []) {
  const manifestPath = path.join(site.root, "site", ".taproot-site-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  Object.assign(manifest.pages[0], { file: "pages/index.pm.json", sourceFormat: "prosemirror" });
  manifest.pages.push(...manifestPages);
  await writeFile(manifestPath, JSON.stringify(manifest));
  await mkdir(path.join(site.root, "site", "pages"), { recursive: true });
  for (const [name, contents] of Object.entries(files)) {
    await writeFile(path.join(site.root, "site", "pages", name), typeof contents === "string" ? contents : JSON.stringify(contents));
  }
}

const sectionNamed = (context) => ({
  type: "section",
  attrs: context === undefined ? {} : { context },
  content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }],
});

test("resolve scans all selected contexts once and reports unwarned listing-card use in JSON and text", async (context) => {
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    lightTheme.contexts = { raised: {}, subtle: {} };
    darkTheme.contexts = { raised: {}, subtle: {} };
  });
  await chromeWorkspace(site, {
    header: { context: "raised" },
    publishing: { listingCardContext: "raised", recipeTagsIcon: [] },
    footer: { context: "subtle" },
  });
  const cta = {
    type: "componentBlock",
    attrs: { componentType: "cta", componentData: JSON.stringify({
      context: "raised", heading: "Details", buttonText: "Learn more", buttonUrl: "/details",
    }) },
  };
  const home = { type: "doc", content: [sectionNamed("raised"), cta] };
  await addPageSources(site, { "index.pm.json": home });
  const scans = [];
  const handlers = { "theme resolve": (invocation) => themeResolve(invocation, {
    readWorkspaceUsage: async (input) => {
      scans.push([...input.contexts].sort());
      return await readWorkspaceContextUsage(input);
    },
  }) };

  const raised = { header: true, footer: false, listingCards: true, placeCard: false, placeVerdict: false, saveButton: false, folders: 0, sections: 1, ctas: 1 };
  const subtle = { header: false, footer: true, listingCards: false, placeCard: false, placeVerdict: false, saveButton: false, folders: 0, sections: 0, ctas: 0 };
  for (const selection of [[], ["--context", "raised"]]) {
    const expected = selection.length === 0 ? { raised, subtle } : { raised };
    // One scheme leaves room in the bounded JSON for the usage rows.
    const result = await resolveJson(site, ["--scheme", "light", ...selection], { handlers });
    assert.equal(result.exitCode, 0, result.stderr);
    assert.ok(!result.json.statusWarningPaints?.some(({ warning }) => warning.includes("contexts.raised: ")));
    const { scope, status, contexts, omitted, narrowWith } = result.json.contextUsage;
    assert.deepEqual([scope, status, omitted, narrowWith], ["workspace", "complete", 0, undefined]);
    assert.deepEqual(Object.fromEntries(contexts.map(({ context, usedBy }) => [context, usedBy])), expected);
    const text = await run(site, ["theme", "resolve", "--scheme", "light", ...selection], { handlers });
    assert.equal(text.exitCode, 0, text.stderr);
    assert.match(text.stdout, /Context usage \(workspace, page evidence complete\)/u);
    assert.match(text.stdout, /raised: header yes, footer no, listing cards yes, place card no, place verdict no, save button no, folders 0, sections 1, calls to action 1/u);
    assert.equal(text.stdout.includes("subtle: header no, footer yes"), selection.length === 0);
    assert.doesNotMatch(text.stdout, /taproot-site theme resolve --context <name>/u);
  }
  assert.deepEqual(scans, [["raised", "subtle"], ["raised", "subtle"], ["raised"], ["raised"]]);

  await addPageSources(site, { "broken.pm.json": "{" });
  const partial = await resolveJson(site, ["--context", "raised"]);
  assert.equal(partial.exitCode, 0, partial.stderr);
  assert.equal(partial.json.contextUsage.status, "partial");
  assert.deepEqual(partial.json.contextUsage.contexts[0].usedBy, raised);
  assert.equal(partial.json.contextUsageSkipped, undefined);
  assert.doesNotMatch(partial.stderr, /Not counted:|Usage not counted:/u);
  const partialText = await run(site, ["theme", "resolve", "--context", "raised"]);
  assert.match(partialText.stdout, /Context usage \(workspace, page evidence partial\)/u);
  assert.doesNotMatch(partialText.stdout, /Not counted:/u);
});

for (const [kind, settingsOnly] of [
  ["Docs presentation", { authoringSurface: SURFACE_DOCS_PRESENTATION }],
  ["Standard settings-only", { settingsOnly: true }],
]) {
  test(`resolve keeps settings evidence without counting pages in a ${kind} workspace`, async (context) => {
    const site = await workspace(context);
    await chromeWorkspace(site, { header: { context: "raised" }, footer: { context: "raised" } });
    const manifestPath = path.join(site.root, "site", ".taproot-site-manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    Object.assign(manifest, settingsOnly);
    manifest.pages = [];
    await writeFile(manifestPath, JSON.stringify(manifest));
    const directory = path.join(site.root, "site", "pages");
    await mkdir(directory);
    await writeFile(path.join(directory, "leftover.pm.json"), JSON.stringify({ type: "doc", content: [sectionNamed("raised")] }));
    await writeFile(path.join(directory, "broken.pm.json"), "{");
    const readWorkspaceUsage = context.mock.fn();
    const result = await resolveJson(site, ["--context", "raised"], {
      handlers: { "theme resolve": (invocation) => themeResolve(invocation, { readWorkspaceUsage }) },
    });
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(readWorkspaceUsage.mock.callCount(), 0);
    assert.equal(result.json.contextUsage.status, "unavailable");
    assert.equal(result.json.contextUsage.reason, undefined);
    assert.deepEqual(result.json.contextUsage.contexts[0].usedBy, {
      header: true, footer: true, listingCards: false, placeCard: false, placeVerdict: false, saveButton: false, folders: null, sections: null, ctas: null,
    });
    assert.equal(result.json.contextUsageSkipped, undefined);
  });
}

for (const [unavailable, reason] of [
  ["the manifest is missing", "workspace.manifest_missing"],
  ["the page walk fails", "workspace.name_unsupported"],
  ["the reader throws unexpectedly", "site.failed"],
]) {
  test(`resolve keeps the settings context counts when ${unavailable}`, async (context) => {
    const site = await workspace(context);
    await chromeWorkspace(site, {
      header: { context: "raised" },
      publishing: { listingCardContext: "raised" },
      footer: { context: "raised" },
    });
    let reads = 0;
    if (reason === "workspace.manifest_missing") {
      await rm(path.join(site.root, "site", ".taproot-site-manifest.json"));
    } else if (reason === "workspace.name_unsupported") {
      await addPageSources(site, { "Unsafe Name.md": "# Not walked" });
    }
    const handlers = { "theme resolve": (invocation) => themeResolve(invocation, {
      readWorkspaceUsage: async (input) => {
        reads += 1;
        if (reason === "site.failed") throw new Error("scan failed unexpectedly");
        return await readWorkspaceContextUsage(input);
      },
    }) };
    const { exitCode, json, stderr } = await resolveJson(site, ["--scheme", "light", "--context", "raised"], { handlers });
    assert.equal(exitCode, 0, stderr);
    assert.equal(reads, reason === "workspace.manifest_missing" ? 0 : 1);
    assert.deepEqual(json.contextUsage, {
      scope: "workspace",
      status: "unavailable",
      reason,
      contexts: [{ context: "raised", usedBy: { header: true, footer: true, listingCards: true, placeCard: false, placeVerdict: false, saveButton: false, folders: null, sections: null, ctas: null } }],
      omitted: 0,
    });
    assert.equal(json.contextUsageSkipped, undefined);
    assert.doesNotMatch(stderr, /Not counted:|Usage not counted:/u);
  });
}

test("context usage fits after the surfaces and preserves a filtered row for text", async (context) => {
  const property = "--esp-header-brand-logo-max-width";
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.contexts.raised.componentProperties = { [property]: "20.0rem" };
  });
  const baseline = await resolveJson(site, ["--scheme", "light", "--context", "raised"]);
  assert.equal(baseline.exitCode, 0, baseline.stderr);
  const { contextUsage: report, ...base } = baseline.json;
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value), "utf8");
  const markerSize = bytes({ contextUsageOmitted: true }) - 1;
  const skeleton = { ...report, contexts: [], omitted: 1 };
  const skeletonSize = bytes({ contextUsage: skeleton }) - 1;
  for (const room of [skeletonSize, markerSize, markerSize - 1]) {
    const nearLimit = structuredClone(base);
    const width = surfaceFor(nearLimit, "light", "raised").componentProperties.find(({ name }) => name === property);
    width.authored += "0".repeat(LIMITS.githubOutputBytes - room - bytes(nearLimit));
    const progress = [];
    const fitted = withFittedContextUsage(nearLimit, report, "raised", (line) => progress.push(line));
    assert.deepEqual(fitted.schemes, nearLimit.schemes);
    assert.deepEqual(fitted.contextUsage, room === skeletonSize ? skeleton : undefined);
    assert.equal(fitted.contextUsageOmitted, room === markerSize ? true : undefined);
    assert.equal(progress.length, room < markerSize ? 1 : 0);
    assert.ok(bytes(fitted) <= LIMITS.githubOutputBytes);
    const text = formatThemeResolve(fitted);
    assert.match(text, /raised: header unknown, footer unknown, listing cards unknown, place card unknown, place verdict unknown, save button unknown, folders unknown, sections unknown, calls to action unknown/u);
    assert.match(text, /omitted from the JSON output/u);
    assert.doesNotMatch(text, /taproot-site theme resolve --context <name>/u);
  }
});

test("unfiltered context usage counts omitted rows and offers the matching context-only command", () => {
  const usedBy = { header: false, footer: false, listingCards: true, placeCard: false, placeVerdict: false, saveButton: false, folders: null, sections: null, ctas: null };
  const short = { context: "cards", usedBy };
  const report = {
    scope: "site",
    status: "unavailable",
    contexts: [{ context: "a".repeat(1_000), usedBy }, short],
    omitted: 0,
  };
  const narrowWith = "taproot-site theme resolve --site --context <name>";
  const expected = { ...report, contexts: [short], omitted: 1, narrowWith };
  const result = { schemes: [], contrast: { belowAa: 0, pairs: 0 }, flags: { items: [] }, padding: "" };
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value), "utf8");
  const nearLimit = (budgeted) => ({
    ...result,
    padding: "0".repeat(LIMITS.githubOutputBytes - bytes({ ...result, contextUsage: budgeted })),
  });
  const progress = (line) => assert.fail(line);
  const fitted = withFittedContextUsage(nearLimit(expected), report, undefined, progress);
  assert.deepEqual(fitted.contextUsage, expected);
  assert.equal(bytes(fitted), LIMITS.githubOutputBytes);
  assert.match(formatThemeResolve(fitted), /Use 'taproot-site theme resolve --site --context <name>'/u);

  const skeleton = { ...report, contexts: [], omitted: 2 };
  const withoutHint = withFittedContextUsage(nearLimit(skeleton), report, undefined, progress);
  assert.deepEqual(withoutHint.contextUsage, skeleton);
  assert.match(formatThemeResolve(withoutHint), /Use 'taproot-site theme resolve --site --context <name>'/u);
});

test("resolve says what uses a context-scoped warning only when the workspace has pages (TR01419)", async (context) => {
  const site = await collidingContextWorkspace(context);
  const withoutPages = await resolveJson(site);
  assert.equal(withoutPages.exitCode, 0, withoutPages.stderr);
  assert.ok(withoutPages.json.statusWarningPaints.length > 0);
  assert.ok(withoutPages.json.statusWarningPaints.every((record) => record.usedBy === undefined));

  await chromeWorkspace(site);
  await addPageSources(site, { "index.pm.json": { type: "doc", content: [sectionNamed("highlight"), sectionNamed("highlight")] } });

  const used = await resolveJson(site);
  assert.equal(used.exitCode, 0, used.stderr);
  const records = used.json.statusWarningPaints;
  assert.equal(records.find(({ warning }) => warning.includes("contexts.highlight: ")).usedBy.sections, 2);
  const unused = records.find(({ warning }) => warning.includes("contexts.riso-pink: "));
  assert.equal(unused.usedBy, null);
  assert.equal(unused.usedByNote, "no use found in this workspace");
  assert.match(formatThemeResolve(used.json), /Used by: 2 section/u);
});

test("a context used only by the place verdict counts as used in the inventory, the text and the warning (TR01473)", async (context) => {
  const site = await collidingContextWorkspace(context);
  await chromeWorkspace(site, { publishing: { placeVerdictContext: "highlight" } });
  await addPageSources(site, { "index.pm.json": { type: "doc", content: [sectionNamed()] } });
  const result = await resolveJson(site);
  assert.equal(result.exitCode, 0, result.stderr);
  const row = result.json.contextUsage.contexts.find(({ context: name }) => name === "highlight");
  assert.equal(row.usedBy.placeVerdict, true);
  assert.deepEqual(
    [row.usedBy.header, row.usedBy.footer, row.usedBy.listingCards, row.usedBy.placeCard, row.usedBy.saveButton],
    [false, false, false, false, false],
  );
  assert.match(formatThemeResolve(result.json), /highlight: header no, footer no, listing cards no, place card no, place verdict yes, save button no/u);
  const record = result.json.statusWarningPaints.find(({ warning }) => warning.includes("contexts.highlight: "));
  assert.equal(record.usedBy.placeVerdict, true);
});

test("a context warning keeps its raw footer use when an unrelated footer field is invalid", async (context) => {
  const site = await collidingContextWorkspace(context);
  await chromeWorkspace(site, { footer: { context: "highlight", showBrand: "invalid" } });
  await addPageSources(site, { "index.pm.json": { type: "doc", content: [sectionNamed("highlight")] } });
  const { exitCode, json, stderr } = await resolveJson(site, ["--scheme", "light", "--context", "highlight"]);
  assert.equal(exitCode, 0, stderr);
  assert.ok(json.chrome.light.every(({ role }) => role !== "footer"));
  assert.equal(json.contextUsage.contexts[0].usedBy.footer, true);
  assert.equal(json.statusWarningPaints.find(({ warning }) => warning.includes("contexts.highlight: ")).usedBy.footer, true);
});

test("resolve lists the pages and positions behind each count and the pages it could not count (TR01426)", async (context) => {
  const site = await collidingContextWorkspace(context);
  await chromeWorkspace(site);
  const badDecoration = { type: "doc", content: [{ type: "section", attrs: { decoration: { image: "x", repeat: "sideways" } }, content: [{ type: "paragraph" }] }] };
  await addPageSources(
    site,
    {
      "about.md": '---\ntitle: About\npath: about\n---\n\n:::section {"context":"highlight"}\nHi\n:::\n',
      "bad.pm.json": badDecoration,
      "index.pm.json": { type: "doc", content: [sectionNamed(), sectionNamed("highlight")] },
    },
    [{ file: "pages/bad.pm.json", title: "Bad", path: "bad", workspaceMode: "editable" }],
  );

  // One context's report leaves room for the new fields; a whole-theme report can fill its bound first.
  const selection = ["--scheme", "light", "--context", "highlight"];
  const result = await resolveJson(site, selection);
  assert.equal(result.exitCode, 0, result.stderr);
  const { json } = result;
  const highlight = json.statusWarningPaints.find(({ warning }) => warning.includes("contexts.highlight: "));
  assert.deepEqual(highlight.usedIn, {
    items: [
      { file: "pages/about.md", kind: "section", position: 1 },
      { file: "pages/index.pm.json", kind: "section", position: 2 },
    ],
    total: 2,
    truncated: false,
  });
  assert.deepEqual(json.contextUsageSkipped, {
    items: [{ file: "pages/bad.pm.json", code: "content.attr_invalid" }],
    total: 1,
    truncated: false,
  });
  const text = formatThemeResolve(json);
  assert.match(text, /Used by: 2 section\(s\): pages\/about\.md section 1, pages\/index\.pm\.json section 2/u);
  assert.match(text, /Not counted: 1 page source\(s\) skipped: pages\/bad\.pm\.json \(content\.attr_invalid\)/u);

  // The new fields take nothing from the surfaces or the token paints: the same workspace without pages is identical there.
  await rm(path.join(site.root, "site", "pages"), { recursive: true });
  const bare = await resolveJson(site, selection);
  for (const field of ["schemes", "tokens", "paintCatalog", "omittedTokens", "omittedSurfaces", "chrome", "flags"]) {
    assert.deepEqual(json[field], bare.json[field], field);
  }
  assert.ok(Buffer.byteLength(result.stdout, "utf8") <= LIMITS.githubOutputBytes);
});

test("a whole-theme report that fills its bound loses nothing to the usage fields and still reports the skipped total (TR01426)", async (context) => {
  const site = await collidingContextWorkspace(context, ({ lightTheme, darkTheme }) => {
    const width = `20.${"0".repeat(8_000)}rem`;
    for (const theme of [lightTheme, darkTheme]) {
      theme.componentProperties = { "--esp-header-brand-logo-max-width": width };
    }
  });
  await chromeWorkspace(site);
  const bad = { type: "doc", content: [{ type: "section", attrs: { decoration: { image: "x", repeat: "sideways" } }, content: [{ type: "paragraph" }] }] };
  await addPageSources(
    site,
    { "bad.pm.json": bad, "index.pm.json": { type: "doc", content: [sectionNamed("highlight")] } },
    [{ file: "pages/bad.pm.json", title: "Bad", path: "bad", workspaceMode: "editable" }],
  );
  const full = await resolveJson(site);
  assert.equal(full.exitCode, 0, full.stderr);
  const size = Buffer.byteLength(full.stdout, "utf8");
  assert.ok(size > LIMITS.githubOutputBytes - 2048 && size <= LIMITS.githubOutputBytes, `Report: ${size} bytes`);
  const highlight = full.json.statusWarningPaints.find(({ warning }) => warning.includes("contexts.highlight: "));
  assert.equal(highlight.usedBy.sections, 1);

  const omittedContext = full.json.omittedSurfaces.items.find(({ context }) => context === "highlight");
  assert.ok(omittedContext);
  assert.equal(omittedContext.reason, undefined);
  const narrowed = await resolveJson(site, ["--scheme", omittedContext.scheme, "--context", omittedContext.context]);
  assert.equal(narrowed.exitCode, 0, narrowed.stderr);
  assert.ok(surfaceFor(narrowed.json, omittedContext.scheme, omittedContext.context));
  assert.equal(narrowed.json.statusWarningPaints[0].usedBy.sections, 1);

  // The default text view names the pages even when the JSON had to shed the lists to fit.
  const shown = await run(site, ["theme", "resolve"]);
  assert.match(shown.stdout, /Used by: .*pages\/index\.pm\.json section 1/u);
  await rm(path.join(site.root, "site", "pages"), { recursive: true });
  const bare = await resolveJson(site);
  for (const field of ["schemes", "tokens", "paintCatalog", "omittedTokens", "omittedSurfaces", "chrome", "flags"]) {
    assert.deepEqual(full.json[field], bare.json[field], field);
  }
  // Either the JSON holds the skipped report, or it was cut for room and the progress text says so.
  const reported = full.json.contextUsageSkipped;
  assert.ok(reported !== undefined || /Not counted: 1 page source\(s\) skipped: pages\/bad\.pm\.json/u.test(full.stderr), full.stderr);
});

const LIVE_NAVIGATION_REVISION = "e".repeat(64);
const liveCases = [
  { name: "current content capability", surface: SURFACE_STANDARD, capabilities: [CAPABILITY_CONTENT], get: true, nav: true },
  { name: "a draft page whose path the site listing supplies", surface: SURFACE_STANDARD, capabilities: [CAPABILITY_CONTENT], get: true, nav: true, draft: true },
  { name: "design-only capability", surface: SURFACE_STANDARD, capabilities: [CAPABILITY_DESIGN] },
  { name: "Docs surface", surface: SURFACE_DOCS_PRESENTATION, capabilities: [CAPABILITY_CONTENT] },
  { name: "unknown direct-key grant", surface: SURFACE_STANDARD },
  { name: "failed optional read", surface: SURFACE_STANDARD, capabilities: [CAPABILITY_CONTENT], get: true, failure: true },
  { name: "malformed list", surface: SURFACE_STANDARD, capabilities: [CAPABILITY_CONTENT], get: true, answer: { navItems: {} } },
  { name: "missing revision", surface: SURFACE_STANDARD, capabilities: [CAPABILITY_CONTENT], get: true, answer: { revision: "" } },
  { name: "empty ProtoJSON tree", surface: SURFACE_STANDARD, capabilities: [CAPABILITY_CONTENT], get: true, empty: true },
];
for (const scenario of liveCases) {
  test(`site chrome navigation uses ${scenario.name} without widening the grant`, async (context) => {
    const site = await workspace(context, ({ lightTheme }) => {
      lightTheme.tones["ember-deep"] = 0.6;
    });
    const { headerSettings, sitePublishingPreferences, navItems, pages } = await chromeWorkspace(site);
    // TR01420: a draft's path comes from the live listing, since there is no manifest in site mode.
    const draftTarget = scenario.draft ? navItems.find((item) => item.kind === "NAV_ITEM_KIND_PAGE") : undefined;
    const draftPage = draftTarget && pages.find((page) => page.resourceId === draftTarget.resourceId);
    if (draftPage) draftPage.status = "PAGE_STATUS_DRAFT";
    await rm(path.join(site.root, "site"), { recursive: true });
    await rm(path.join(site.root, "taproot-site.json"));
    const presentation = {
      siteId: site.siteId,
      revision: "c".repeat(64),
      styleSettings: {
        ...site.settings,
        lightTheme: encodeTheme(site.settings.lightTheme),
        darkTheme: encodeTheme(site.settings.darkTheme),
      },
      headerSettings,
      sitePublishingPreferences,
    };
    const reads = [];
    const resolvedSession = {
      siteId: site.siteId,
      surface: scenario.surface,
      ...(scenario.capabilities === undefined ? {} : { exchanged: { capabilities: scenario.capabilities } }),
      onProgress: () => {},
      client: {
        async request(resource) {
          reads.push(resource);
          if (resource.endsWith("/presentation")) return presentation;
          if (resource.includes("/by_site/")) return { pages };
          if (scenario.failure) throw new Error("optional read failed");
          return {
            revision: LIVE_NAVIGATION_REVISION,
            ...(scenario.empty ? {} : { navItems }),
            ...scenario.answer,
          };
        },
      },
    };
    const handlers = { "theme resolve": (invocation) => {
      assert.deepEqual(invocation.capabilities, [CAPABILITY_DESIGN]);
      return themeResolve({ ...invocation, resolvedSession });
    } };
    const result = await resolveJson(site, ["--site"], { handlers });
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(result.json.source, "site");
    assert.deepEqual(reads, [
      `v1/sites/${site.siteId}/presentation`,
      ...(scenario.get ? [
        `v1/sites/${site.siteId}/navigation?environment=SITE_ENVIRONMENT_DRAFT`,
        `v1/pages/by_site/${site.siteId}?pageSize=100`,
      ] : []),
    ]);
    assert.equal(result.json.chromeNavigationUnavailable, scenario.nav || scenario.empty ? undefined : true);
    const button = chromePairs(result.json, "light", "header").filter(({ element }) => element === "nav-button");
    assert.equal(button.length > 0, scenario.nav === true);
    if (scenario.nav) {
      const rest = button.find(({ state }) => state === "rest");
      const hover = button.find(({ state }) => state === "hover");
      assert.ok(rest.ratio >= rest.required);
      assert.ok(hover.ratio < hover.required);
      assert.ok(result.json.flags.items.some(({ element, state, scheme }) =>
        element === "nav-button" && state === "hover" && scheme === "light"));
    }
    if (draftPage) {
      // Both schemes can fill the report with paints. Check the count there and the detailed path in one scheme.
      assert.ok(result.json.skippedNavigationLinks.count >= 1);
      const firstReads = reads.splice(0);
      const narrowed = await resolveJson(site, ["--site", "--scheme", "light"], { handlers });
      assert.equal(narrowed.exitCode, 0, narrowed.stderr);
      assert.deepEqual(reads, firstReads);
      const item = narrowed.json.skippedNavigationLinks.items.find(({ resourceId }) => resourceId === draftPage.resourceId);
      assert.deepEqual([item.reason, item.location, item.path], ["draft_page", "header", `/${draftPage.path}`]);
    }
    if (!scenario.nav && !scenario.empty) assert.match(formatThemeResolve(result.json), /Navigation contrast was not checked/u);
  });
}

test("the verb asks for what theme push reads and nothing else, and is listed in the help", async () => {
  assert.deepEqual(VERB_CAPABILITIES["theme resolve"], VERB_CAPABILITIES["theme push"]);
  assert.equal(VERB_SURFACES["theme resolve"], VERB_SURFACES["theme push"]);

  const overview = sink();
  assert.equal(await runCli({ arguments_: ["--help"], stdout: overview, stderr: sink() }), 0);
  assert.match(overview.read(), /^ {2}theme resolve +Show resolved theme colors and component properties/mu);

  const verbHelp = sink();
  assert.equal(await runCli({ arguments_: ["theme", "resolve", "--help"], stdout: verbHelp, stderr: sink() }), 0);
  for (const expected of [
    "--scheme <light|dark>",
    "--context <name>",
    "--out <file.json>",
    "cli.out_path_invalid",
    "outFile",
    "--site",
    "--json",
    "theme.contrast_text_below_aa",
    "theme.resolve_surface_too_large",
    "componentProperties",
    "omittedSurfaces",
    "omittedSurfaces.retryRootSchemes",
  ]) {
    assert.ok(verbHelp.read().includes(expected), expected);
  }

  const reference = sink();
  assert.equal(await runCli({ arguments_: ["help", "theme", "--json"], stdout: reference, stderr: sink() }), 0);
  assert.ok(
    JSON.parse(reference.read()).reference.workflow.some((step) => step.includes("taproot-site theme resolve")),
  );
  const walkthrough = sink();
  assert.equal(await runCli({ arguments_: ["help", "walkthrough", "--json"], stdout: walkthrough, stderr: sink() }), 0);
  assert.ok(walkthrough.read().includes("theme resolve"));
});

// Espalier 7.7.0 measures a solid outline instead of the glow ring once a theme sets this color.
const FOCUS_COLOR = "--esp-button-focus-color";
const FOOTER_HEADING_FILL = "--esp-footer-heading-background";

function buttonFocusPairs(json, scheme, role = "footer") {
  return chromePairs(json, scheme, role).filter(({ kind, state, element }) =>
    kind === "ring" && state.includes("focus") && element === "footer-action-button");
}

test("a themed button focus color replaces the glow ring with the outline pair", async (context) => {
  const plain = await workspace(context);
  await chromeWorkspace(plain, { footer: { context: "raised", asideCtaStyle: "button" } });
  const glow = await resolveJson(plain);
  const glowPairs = buttonFocusPairs(glow.json, "light");
  assert.ok(glowPairs.length > 0, "the default theme keeps the glow ring");

  const themed = await workspace(context, ({ lightTheme, darkTheme }) => {
    for (const theme of [lightTheme, darkTheme]) {
      theme.contexts.raised.componentProperties = { [FOCUS_COLOR]: "--esp-color-text" };
    }
  });
  await chromeWorkspace(themed, { footer: { context: "raised", asideCtaStyle: "button" } });
  const outline = await resolveJson(themed);
  assert.equal(outline.exitCode, 0, outline.stderr);
  const outlinePairs = buttonFocusPairs(outline.json, "light");
  assert.ok(outlinePairs.length > 0, "the outline is measured");
  assert.notDeepEqual(outlinePairs.map(({ foreground }) => foreground), glowPairs.map(({ foreground }) => foreground));
  assert.ok(!outlinePairs.some(({ foreground }) => foreground === "button-focus-shadow"), "no glow pair remains");
  assert.ok(glowPairs.every(({ foreground }) => foreground === "button-focus-shadow"));
});

test("a footer heading fill set in the footer context is measured on its fill", async (context) => {
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    for (const theme of [lightTheme, darkTheme]) {
      theme.contexts.raised.componentProperties = { [FOOTER_HEADING_FILL]: "--esp-color-layer-3" };
    }
  });
  await chromeWorkspace(site, { footer: { context: "raised" } });
  const { exitCode, json, stderr } = await resolveJson(site);
  assert.equal(exitCode, 0, stderr);
  const elements = chromePairs(json, "light", "footer").map(({ element }) => element);
  assert.ok(elements.includes("footer-heading-fill"));
  assert.ok(!elements.includes("footer-heading"));

  const plain = await workspace(context);
  await chromeWorkspace(plain, { footer: { context: "raised" } });
  const unset = chromePairs((await resolveJson(plain)).json, "light", "footer").map(({ element }) => element);
  assert.ok(unset.includes("footer-heading"));
  assert.ok(!unset.includes("footer-heading-fill"));
});

test("the text view puts back the usedIn lists the JSON result shed (TR01426)", async (context) => {
  const site = await collidingContextWorkspace(context);
  await chromeWorkspace(site);
  await addPageSources(site, { "index.pm.json": { type: "doc", content: [sectionNamed("highlight")] } }, []);
  const { json } = await resolveJson(site, ["--scheme", "light", "--context", "highlight"]);
  const lists = new Map();
  const shed = json.statusWarningPaints.map(({ usedIn, ...record }) => {
    if (usedIn !== undefined) lists.set(record.warning, usedIn);
    return record;
  });
  assert.ok(lists.size > 0);
  const result = { ...json, statusWarningPaints: shed };
  assert.doesNotMatch(formatThemeResolve(result), /pages\/index\.pm\.json/u);
  Object.defineProperty(result, TEXT_USED_IN, { value: lists });
  assert.match(formatThemeResolve(result), /Used by: .*pages\/index\.pm\.json section 1/u);
  assert.equal(JSON.stringify(result).includes("pages/index.pm.json"), false);
});

// Espalier 7.8.0 makes the footer heading color settable. The pair is measured with the theme's ink, so an ink equal
// to its backdrop reads 1.00:1 and a fallback to the fitted ink would not.
const FOOTER_HEADING_COLOR = "--esp-footer-heading-color";

test("a footer heading color is measured over the heading fill, else over the footer surface (TR01425)", async (context) => {
  const measure = async (properties) => {
    const site = await workspace(context, ({ lightTheme, darkTheme }) => {
      for (const theme of [lightTheme, darkTheme]) theme.componentProperties = properties;
    });
    await chromeWorkspace(site, { footer: {} });
    const { exitCode, json, stderr } = await resolveJson(site);
    assert.equal(exitCode, 0, stderr);
    const pairs = chromePairs(json, "light", "footer").filter(({ element }) => element.startsWith("footer-heading"));
    const warnings = json.flags.items.filter(({ element, scheme }) => element.startsWith("footer-heading") && scheme === "light");
    return { pairs, warnings };
  };

  const onSurface = await measure({ [FOOTER_HEADING_COLOR]: "--esp-color-layer-2" });
  assert.deepEqual(onSurface.pairs.map(({ element, background, ratio, required }) => [element, background, ratio, required]),
    [["footer-heading", "layer2", 1, 4.5]]);
  assert.deepEqual(onSurface.warnings.map(({ element, background, ratio, required }) => [element, background, ratio, required]),
    [["footer-heading", "layer2", 1, 4.5]]);

  const onFill = await measure({ [FOOTER_HEADING_COLOR]: "--esp-color-layer-3", [FOOTER_HEADING_FILL]: "--esp-color-layer-3" });
  assert.deepEqual(onFill.pairs.map(({ element, background, ratio, required }) => [element, background, ratio, required]),
    [["footer-heading-fill", "footer-heading-fill", 1, 4.5]]);
  assert.deepEqual(onFill.warnings.map(({ element, ratio }) => [element, ratio]), [["footer-heading-fill", 1]]);

  // The fill and the footer surface differ, so each ink fails only against the backdrop it is measured on, and
  // each measures differently from the fitted ink the report would fall back to without the heading color.
  const inkOfSurface = await measure({ [FOOTER_HEADING_COLOR]: "--esp-color-layer-2", [FOOTER_HEADING_FILL]: "--esp-color-layer-3" });
  const fittedOnFill = await measure({ [FOOTER_HEADING_FILL]: "--esp-color-layer-3" });
  assert.equal(inkOfSurface.pairs[0].element, "footer-heading-fill");
  assert.notEqual(inkOfSurface.pairs[0].ratio, 1);
  assert.notEqual(inkOfSurface.pairs[0].ratio, fittedOnFill.pairs[0].ratio);
  const inkOfFill = await measure({ [FOOTER_HEADING_COLOR]: "--esp-color-layer-3" });
  const defaultInk = await measure({});
  assert.equal(inkOfFill.pairs[0].element, "footer-heading");
  assert.notEqual(inkOfFill.pairs[0].ratio, 1);
  assert.notEqual(inkOfFill.pairs[0].ratio, defaultInk.pairs[0].ratio);

  const readable = await measure({ [FOOTER_HEADING_COLOR]: "--esp-color-text" });
  assert.ok(readable.pairs[0].ratio >= readable.pairs[0].required);
  assert.deepEqual(readable.warnings, []);
});

// --- theme resolve --out (TR01477) ---

/** The theme whose full report overflows the output bound: 32 contexts and one very long component value. */
async function busyThemeWorkspace(context) {
  const width = `20.${"0".repeat(15_000)}rem`;
  const site = await workspace(context, ({ lightTheme, darkTheme }) => {
    lightTheme.componentProperties = { "--esp-header-brand-logo-max-width": width };
    for (let index = 0; index < 32; index += 1) {
      lightTheme.contexts[`zone-${index}`] = {};
      darkTheme.contexts[`zone-${index}`] = {};
    }
  });
  await chromeWorkspace(site);
  return site;
}

async function readReport(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

test("--out writes the complete report while stdout stays bounded and names the file", async (context) => {
  const site = await busyThemeWorkspace(context);
  const plain = await resolveJson(site);
  assert.equal(plain.exitCode, 0, plain.stderr);
  assert.ok(plain.json.omittedSurfaces.count > 0, "the plain report must overflow for this test to mean anything");

  const file = path.join(site.root, "report.json");
  const withOut = await resolveJson(site, ["--out", "report.json"]);
  assert.equal(withOut.exitCode, 0, withOut.stderr);
  assert.ok(Buffer.byteLength(withOut.stdout, "utf8") <= LIMITS.githubOutputBytes);
  const saved = await readReport(file);
  assert.deepEqual(withOut.json.outFile, { path: await realpath(file), bytes: (await readFile(file)).length });

  const declared = ["light", "dark"].map((scheme) => [scheme, [null, ...Object.keys(site.settings[`${scheme}Theme`].contexts)]]);
  for (const [scheme, contexts] of declared) {
    const surfaces = saved.schemes.find((entry) => entry.scheme === scheme).surfaces;
    assert.deepEqual(surfaces.map((surface) => surface.context).sort(), [...contexts].sort(), scheme);
  }
  assert.equal(saved.omittedSurfaces, undefined);
  assert.equal(saved.omittedTokens, undefined);
  assert.ok(Object.keys(saved.tokens).length > 0, "token paints are in the file");
  assert.equal(saved.contextUsage.omitted, 0);
  assert.equal(saved.contextUsage.contexts.length, Object.keys(site.settings.lightTheme.contexts).length);
  assert.equal(saved.flags.truncated, undefined);
  assert.equal(saved.outFile, undefined);
});

test("--out prints the same bounded report plus outFile, and the file holds the whole report, when it all fits", async (context) => {
  const site = await workspace(context);
  await chromeWorkspace(site);
  const selection = ["--scheme", "light", "--context", "raised"];
  const plain = await resolveJson(site, selection);
  assert.equal(plain.exitCode, 0, plain.stderr);
  assert.equal(plain.json.omittedSurfaces, undefined);

  const withOut = await resolveJson(site, [...selection, "--out", "report.json"]);
  assert.equal(withOut.exitCode, 0, withOut.stderr);
  const { outFile, ...rest } = withOut.json;
  assert.deepEqual(rest, plain.json);
  assert.equal(typeof outFile.bytes, "number");
  assert.deepEqual(await readReport(path.join(site.root, "report.json")), plain.json);

  const plainText = await run(site, ["theme", "resolve", ...selection]);
  const textWithOut = await run(site, ["theme", "resolve", ...selection, "--out", "report.json"]);
  assert.equal(textWithOut.exitCode, 0, textWithOut.stderr);
  const named = textWithOut.stdout.split("\n").filter((line) => line.startsWith("Wrote the complete report"));
  assert.equal(named.length, 1);
  assert.ok(named[0].includes(outFile.path) && named[0].includes(`${outFile.bytes} bytes`), named[0]);
  assert.equal(textWithOut.stdout.split("\n").filter((line) => !line.startsWith("Wrote the complete report")).join("\n"), plainText.stdout);
});

test("--out lets a selection too large to print succeed with a compact summary that names the file", async (context) => {
  const property = "--esp-header-brand-logo-max-width";
  const width = `20.${"0".repeat(28_000)}rem`;
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.contexts.raised.componentProperties = { [property]: width };
  });
  await chromeWorkspace(site, { header: { context: "raised" }, footer: { context: "raised" } });
  const selection = ["--scheme", "light", "--context", "raised"];
  const refused = await resolveJson(site, selection);
  assert.equal(refused.exitCode, 1, refused.stdout.slice(0, 300));
  assert.equal(refused.json.error.code, "theme.resolve_surface_too_large");

  const json = await resolveJson(site, [...selection, "--out", "report.json"]);
  assert.equal(json.exitCode, 0, json.stdout.slice(0, 300));
  assert.ok(Buffer.byteLength(json.stdout, "utf8") <= LIMITS.githubOutputBytes);
  assert.deepEqual(json.json.schemes, []);
  assert.ok(json.json.omittedSurfaces.items.some(({ scheme, context, reason }) =>
    scheme === "light" && context === "raised" && reason === "surface_too_large"));
  assert.equal(json.json.outFile.path, await realpath(path.join(site.root, "report.json")));
  const saved = await readReport(path.join(site.root, "report.json"));
  assert.equal(surfaceFor(saved, "light", "raised").componentProperties.find(({ name }) => name === property).authored, width);
  assert.equal(saved.omittedSurfaces, undefined);

  const text = await run(site, ["theme", "resolve", ...selection, "--out", "report.json"]);
  assert.equal(text.exitCode, 0, text.stderr);
  assert.match(text.stdout, /^Wrote the complete report \(\d+ bytes\) to .*report\.json\.$/mu);
  assert.match(text.stdout, /^  light · context raised \[too large under the narrowest selectors\]$/mu);
});

/** A workspace with every kind of tracked JSON file the refusals guard, plus a sibling directory and links. */
async function trackedFilesWorkspace(context) {
  const site = await workspace(context);
  await chromeWorkspace(site);
  const workspaceDir = path.join(site.root, "site");
  await mkdir(path.join(workspaceDir, "forms"), { recursive: true });
  await writeFile(path.join(workspaceDir, "forms", "contact.json"), '{"form":"contact"}\n');
  await writeFile(path.join(workspaceDir, "redirects.json"), '{"entries":[]}\n');
  await writeFile(path.join(workspaceDir, "authors.json"), '{"authors":[]}\n');
  await mkdir(path.join(workspaceDir, "marketing"), { recursive: true });
  await writeFile(path.join(workspaceDir, "marketing", "campaigns.json"), '{"campaigns":[]}\n');
  await writeFile(path.join(workspaceDir, "marketing", "placements.json"), '{"placements":[]}\n');
  await mkdir(path.join(workspaceDir, "pages"), { recursive: true });
  await writeFile(path.join(workspaceDir, "pages", "index.pm.json"), '{"type":"doc","content":[]}\n');
  await mkdir(path.join(site.root, "directory.json"));
  await mkdir(path.join(site.root, "real"));
  await symlink(path.join(site.root, "real"), path.join(site.root, "linked"));
  await link(path.join(workspaceDir, ".taproot-site-manifest.json"), path.join(site.root, "manifest-alias.json"));
  return { ...site, workspaceDir };
}

async function snapshotFiles(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const snapshot = {};
  for (const entry of entries.filter((candidate) => candidate.isFile())) {
    const file = path.join(entry.parentPath, entry.name);
    snapshot[path.relative(root, file)] = await readFile(file, "utf8");
  }
  return snapshot;
}

const refusedOutPaths = [
  ["a directory", "directory.json"],
  ["a name that is not .json", "report.txt"],
  ["the pull manifest", "site/.taproot-site-manifest.json"],
  ["the media manifest", "site/.taproot-site-media.json"],
  ["the CLI config", "taproot-site.json"],
  ["a settings file", "site/settings/taproot-styles.json"],
  ["the navigation document", "site/nav.json"],
  ["the redirects document", "site/redirects.json"],
  ["the authors document", "site/authors.json"],
  ["the campaigns document", "site/marketing/campaigns.json"],
  ["the placements document", "site/marketing/placements.json"],
  ["an authored form", "site/forms/contact.json"],
  ["a page source", "site/pages/index.pm.json"],
  ["another name for a tracked file (a hard link)", "manifest-alias.json"],
  ["a path through a symlinked directory", "linked/report.json"],
  ["a directory that does not exist", "missing/report.json"],
];
for (const [name, target] of refusedOutPaths) {
  test(`--out refuses ${name} and writes nothing`, async (context) => {
    const site = await trackedFilesWorkspace(context);
    const before = await snapshotFiles(site.root);
    const result = await resolveJson(site, ["--out", target]);
    assert.equal(result.exitCode, 2, result.stdout.slice(0, 300));
    assert.equal(result.json.error.code, "cli.out_path_invalid");
    assert.deepEqual(await snapshotFiles(site.root), before);
  });
}

test("--out compares by file identity, so another spelling of a tracked file is refused", async (context) => {
  const site = await trackedFilesWorkspace(context);
  const manifest = path.join(site.workspaceDir, ".taproot-site-manifest.json");
  const shouted = path.join(site.workspaceDir, ".TAPROOT-SITE-MANIFEST.json");
  const caseInsensitive = await access(shouted).then(() => true, () => false);
  if (!caseInsensitive) {
    context.skip("This volume is case sensitive, so no other spelling names the same file.");
    return;
  }
  const before = await readFile(manifest, "utf8");
  const result = await resolveJson(site, ["--out", shouted]);
  assert.equal(result.exitCode, 2, result.stdout.slice(0, 300));
  assert.equal(result.json.error.code, "cli.out_path_invalid");
  assert.equal(await readFile(manifest, "utf8"), before);
});

test("--out saves the pages it could not read even when no status warning names a context", async (context) => {
  const site = await workspace(context);
  await chromeWorkspace(site);
  const badDecoration = { type: "doc", content: [{ type: "section", attrs: { decoration: { image: "x", repeat: "sideways" } }, content: [{ type: "paragraph" }] }] };
  await addPageSources(
    site,
    { "bad.pm.json": badDecoration },
    [{ file: "pages/bad.pm.json", title: "Bad", path: "bad", workspaceMode: "editable" }],
  );

  const result = await resolveJson(site, ["--out", "report.json"]);
  assert.equal(result.exitCode, 0, result.stderr);
  const saved = await readReport(path.join(site.root, "report.json"));
  assert.equal(saved.statusWarningPaints, undefined);
  assert.deepEqual(saved.contextUsageSkipped, {
    items: [{ file: "pages/bad.pm.json", code: "content.attr_invalid" }],
    total: 1,
    truncated: false,
  });
});

test("--out replaces an earlier report of its own and leaves no temporary file", async (context) => {
  const site = await workspace(context);
  const first = await resolveJson(site, ["--scheme", "light", "--context", "raised", "--out", "report.json"]);
  assert.equal(first.exitCode, 0, first.stderr);
  const second = await resolveJson(site, ["--scheme", "dark", "--context", "raised", "--out", "report.json"]);
  assert.equal(second.exitCode, 0, second.stderr);
  const saved = await readReport(path.join(site.root, "report.json"));
  assert.deepEqual(saved.schemes.map(({ scheme }) => scheme), ["dark"]);
  assert.deepEqual((await readdir(site.root)).filter((name) => name.endsWith(".tmp")), []);
});

test("--out validates its argument as a usage fault before reading anything", async (context) => {
  const site = await workspace(context);
  for (const [extra, code] of [
    [["--out"], "cli.out_path_invalid"],
    [["--out", "--json"], "cli.out_path_invalid"],
    [["--out", "report.txt"], "cli.out_path_invalid"],
    [["--out", "a.json", "--out", "b.json"], "cli.duplicate_option"],
  ]) {
    const result = await resolveJson(site, extra);
    assert.equal(result.exitCode, 2, JSON.stringify(extra));
    assert.equal(result.json.error.code, code, JSON.stringify(extra));
  }
  assert.deepEqual((await readdir(site.root)).filter((name) => name.endsWith(".json")), ["taproot-site.json"]);
});

test("--out reports a write failure without leaving a partial file", { skip: process.getuid?.() === 0 }, async (context) => {
  const site = await workspace(context);
  const locked = path.join(site.root, "locked");
  await mkdir(locked);
  await chmod(locked, 0o500);
  try {
    const result = await resolveJson(site, ["--out", "locked/report.json"]);
    assert.equal(result.exitCode, 1, result.stdout.slice(0, 300));
    assert.equal(result.json.error.code, "cli.out_unwritable");
    assert.deepEqual(await readdir(locked), []);
  } finally {
    await chmod(locked, 0o700);
  }
});

/** The listing a workspace report counts pages from: a home page of many `highlight` sections and many unreadable pages. */
async function crowdedUsageWorkspace(context, { sections, unreadable }) {
  const site = await collidingContextWorkspace(context);
  await chromeWorkspace(site);
  const bad = { type: "doc", content: [{ type: "section", attrs: { decoration: { image: "x", repeat: "sideways" } }, content: [{ type: "paragraph" }] }] };
  const badNames = Array.from({ length: unreadable }, (_, index) => `bad-${String(index).padStart(2, "0")}.pm.json`);
  await addPageSources(
    site,
    {
      "index.pm.json": { type: "doc", content: Array.from({ length: sections }, () => sectionNamed("highlight")) },
      ...Object.fromEntries(badNames.map((name) => [name, bad])),
    },
    badNames.map((name) => ({ file: `pages/${name}`, title: name, path: name.replace(".pm.json", ""), workspaceMode: "editable" })),
  );
  return site;
}

test("--out keeps the uses and skipped pages the printed report cuts at twenty", async (context) => {
  const site = await crowdedUsageWorkspace(context, { sections: 25, unreadable: 25 });
  const selection = ["--scheme", "light", "--context", "highlight"];
  const printed = await resolveJson(site, [...selection, "--out", "report.json"]);
  assert.equal(printed.exitCode, 0, printed.stderr);
  const plain = await resolveJson(site, selection);
  const { outFile: _file, ...bounded } = printed.json;
  assert.deepEqual(bounded, plain.json);

  const record = (json) => json.statusWarningPaints.find(({ warning }) => warning.includes("contexts.highlight: "));
  assert.equal(record(printed.json).usedIn.items.length, 20);
  assert.deepEqual([record(printed.json).usedIn.total, record(printed.json).usedIn.truncated], [25, true]);
  assert.equal(printed.json.contextUsageSkipped.items.length, 20);
  assert.deepEqual([printed.json.contextUsageSkipped.total, printed.json.contextUsageSkipped.truncated], [25, true]);

  const saved = await readReport(path.join(site.root, "report.json"));
  assert.equal(record(saved).usedIn.items.length, 25);
  assert.deepEqual([record(saved).usedIn.total, record(saved).usedIn.truncated], [25, false]);
  assert.deepEqual(record(saved).usedIn.items.map(({ position }) => position), Array.from({ length: 25 }, (_, index) => index + 1));
  assert.equal(saved.contextUsageSkipped.items.length, 25);
  assert.deepEqual([saved.contextUsageSkipped.total, saved.contextUsageSkipped.truncated], [25, false]);
});

test("--out keeps the status paint records the printed report cuts at twelve", async (context) => {
  const site = await collidingContextWorkspace(context, ({ lightTheme, darkTheme }) => {
    for (const theme of [lightTheme, darkTheme]) {
      for (let index = 0; index < 8; index += 1) {
        theme.contexts[`zone-${index}`] = { canvas: "anchor:brand", ink: "primary", action: "anchor:gold" };
      }
    }
  });
  await chromeWorkspace(site);
  const printed = await resolveJson(site, ["--out", "report.json"]);
  assert.equal(printed.exitCode, 0, printed.stderr);
  assert.ok(Buffer.byteLength(printed.stdout, "utf8") <= LIMITS.githubOutputBytes);
  assert.equal(printed.json.statusWarningPaints.length, 12);
  assert.equal(printed.json.statusWarningPaintsOmitted, 8);

  const saved = await readReport(path.join(site.root, "report.json"));
  assert.equal(saved.statusWarningPaints.length, 20);
  assert.equal(saved.statusWarningPaintsOmitted, undefined);
  assert.deepEqual(saved.statusWarningPaints.slice(0, 12).map(({ warning, family }) => [warning, family]),
    printed.json.statusWarningPaints.map(({ warning, family }) => [warning, family]));
});

test("--out keeps the skipped navigation links the printed report cuts at fifty", async (context) => {
  const site = await workspace(context);
  const { navItems } = await chromeWorkspace(site);
  const manifestPath = path.join(site.root, "site", ".taproot-site-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const target = navItems.find((item) => item.kind === "NAV_ITEM_KIND_PAGE");
  manifest.pages.find((page) => page.resourceId === target.resourceId).status = "PAGE_STATUS_DRAFT";
  await writeFile(manifestPath, JSON.stringify(manifest));
  const navPath = path.join(site.root, "site", "nav.json");
  const navigation = JSON.parse(await readFile(navPath, "utf8"));
  navigation.navItems = Array.from({ length: 60 }, (_, index) => ({
    ...target, id: `eeeeeeee-0000-4000-8000-${String(index).padStart(12, "0")}`, children: [],
  }));
  await writeFile(navPath, JSON.stringify(navigation));

  const printed = await resolveJson(site, ["--out", "report.json"]);
  assert.equal(printed.exitCode, 0, printed.stderr);
  assert.ok(printed.json.skippedNavigationLinks.count >= 60);
  assert.equal(printed.json.skippedNavigationLinks.truncated, true);
  assert.ok(printed.json.skippedNavigationLinks.items.length < 50);

  const saved = await readReport(path.join(site.root, "report.json"));
  assert.equal(saved.skippedNavigationLinks.items.length, saved.skippedNavigationLinks.count);
  assert.equal(saved.skippedNavigationLinks.truncated, undefined);
  assert.ok(saved.skippedNavigationLinks.count >= 60);
});

test("--out with --site writes the site's complete report and a refusal reads nothing from the site", async (context) => {
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.tones["ember-deep"] = 0.6;
  });
  const { headerSettings, sitePublishingPreferences } = await chromeWorkspace(site);
  const presentation = {
    siteId: site.siteId,
    revision: "c".repeat(64),
    styleSettings: {
      ...site.settings,
      lightTheme: encodeTheme(site.settings.lightTheme),
      darkTheme: encodeTheme(site.settings.darkTheme),
    },
    headerSettings,
    sitePublishingPreferences,
  };
  const reads = [];
  const handlers = { "theme resolve": (invocation) => themeResolve({
    ...invocation,
    resolvedSession: {
      siteId: site.siteId,
      surface: SURFACE_STANDARD,
      onProgress: () => {},
      client: { async request(resource) { reads.push(resource); return presentation; } },
    },
  }) };
  await mkdir(path.join(site.root, "directory.json"));
  const refused = await resolveJson(site, ["--site", "--out", "directory.json"], { handlers });
  assert.equal(refused.exitCode, 2, refused.stdout.slice(0, 300));
  assert.equal(refused.json.error.code, "cli.out_path_invalid");
  assert.deepEqual(reads, []);

  const written = await resolveJson(site, ["--site", "--out", "site-report.json"], { handlers });
  assert.equal(written.exitCode, 0, written.stderr);
  assert.equal(written.json.source, "site");
  const saved = await readReport(path.join(site.root, "site-report.json"));
  assert.equal(saved.source, "site");
  assert.equal(saved.omittedSurfaces, undefined);
  assert.ok(reads.length > 0);
});

// TR01476: a theme lowers a paired ink's APCA target, and the report measures against what the page was fitted to.
test("resolve reports a lowered contrast target against the declared Lc and says where it came from", async (context) => {
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.contrastTargets = { typeCaption: 60 };
    // A context that declares the table default takes the pair back to it.
    lightTheme.contexts.inverted.contrastTargets = { typeCaption: 90, link: 60 };
  });
  const { exitCode, json, stderr } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0, stderr);
  const pair = (context, token) => surfaceFor(json, "light", context).pairs.find((entry) => entry.token === token);

  const root = pair(null, "typeCaption");
  assert.equal(root.apcaTarget, 60);
  assert.equal(root.targetFrom, "theme");
  assert.equal(root.apcaMet, true);
  // The 4.5:1 floor of the pair's default tier still applies to a lowered target.
  assert.equal(root.required, 4.5);
  // Nothing declared: Espalier's default, and no targetFrom.
  const untouched = pair(null, "text");
  assert.equal(untouched.apcaTarget, 75);
  assert.equal("targetFrom" in untouched, false);
  // A context's declaration wins, and one equal to the default reports the default with no source.
  const reset = pair("inverted", "typeCaption");
  assert.equal(reset.apcaTarget, 90);
  assert.equal("targetFrom" in reset, false);
  const lowered = pair("inverted", "link");
  assert.equal(lowered.apcaTarget, 60);
  assert.equal(lowered.targetFrom, "context");
  assert.equal(json.contrast.belowApca, [...json.schemes.flatMap((entry) => entry.surfaces)]
    .flatMap((surface) => surface.pairs).filter((entry) => !entry.apcaMet).length);

  const text = await run(site, ["theme", "resolve", "--scheme", "light"]);
  assert.equal(text.exitCode, 0, text.stderr);
  assert.match(text.stdout, /typeCaption\s+background\s+\S+\s+4\.5:1\s+Lc \d+(?:\.\d)?\/60\s+ok \(target lowered by theme\)/u);
  assert.match(text.stdout, /link\s+background\s+\S+\s+4\.5:1\s+Lc \d+(?:\.\d)?\/60\s+ok \(target lowered by context\)/u);
});

test("resolve reports a lowered target a mid-tone surface still misses, while WCAG AA passes", async (context) => {
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.lightness.surface = 0.65;
    lightTheme.contrastTargets = { typeCaption: 60 };
  });
  const { exitCode, json, stderr } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0, stderr);
  const pair = surfaceFor(json, "light").pairs.find((entry) => entry.token === "typeCaption" && entry.background === "background");
  assert.equal(pair.aa, true);
  assert.equal(pair.apcaTarget, 60);
  assert.ok(pair.apcaLc < 60, `the fitted caption must miss the lowered target, got Lc ${pair.apcaLc}`);
  assert.equal(pair.apcaMet, false);
  assert.equal(pair.targetFrom, "theme");
  // belowApca counts each pair against its own effective target.
  assert.equal(json.contrast.belowApca, [...json.schemes.flatMap((entry) => entry.surfaces)]
    .flatMap((surface) => surface.pairs).filter((entry) => !entry.apcaMet).length);

  const text = await run(site, ["theme", "resolve", "--scheme", "light"]);
  assert.equal(text.exitCode, 0, text.stderr);
  assert.match(text.stdout, /typeCaption\s+background\s+\S+\s+\S+:1\s+Lc \d+(?:\.\d)?\/60\s+APCA below target \(target lowered by theme\)/u);
});

test("the text table says when WCAG passes and the APCA target is missed", () => {
  const pair = { token: "typeCaption", background: "background", ratio: 5, required: 4.5, aa: true, apcaLc: 58.2, apcaTarget: 60 };
  const result = {
    source: "workspace",
    schemes: [{ scheme: "light", surfaces: [{ context: null, tokens: [], pairs: [
      { ...pair, apcaMet: false, targetFrom: "theme" },
      { ...pair, token: "text", apcaTarget: 75, apcaMet: false },
      { ...pair, token: "link", apcaLc: 60.4, apcaMet: true, targetFrom: "context" },
    ], componentProperties: [] }] }],
    contrast: { pairs: 3, belowAa: 0 },
    flags: { items: [] },
  };
  const lines = formatThemeResolve(result).split("\n");
  assert.match(lines.find((line) => line.includes("typeCaption")), /Lc 58\.2\/60\s+APCA below target \(target lowered by theme\)$/u);
  assert.match(lines.find((line) => line.trimStart().startsWith("text ")), /Lc 58\.2\/75\s+APCA below target$/u);
  assert.match(lines.find((line) => line.trimStart().startsWith("link ")), /Lc 60\.4\/60\s+ok \(target lowered by context\)$/u);
});

test("a fitted footer ink carries the target the footer context lowered", { skip: !hasFittedFooter }, async (context) => {
  const site = await workspace(context, (settings) => {
    const footer = pinPeachFooterLink(settings);
    footer.contrastTargets = { link: 60 };
    // The footer's ink is also fitted for the dark scheme's own footer context.
  });
  await chromeWorkspace(site, { footer: { context: "footer" } });
  const { exitCode, json, stderr } = await resolveJson(site, PEACH_FOOTER_SCOPE);
  assert.equal(exitCode, 0, stderr);
  const ink = surfaceFor(json, "light", "footer").footerInks.find(({ token }) => token === "link");
  assert.equal(ink.targetLc, 60);
  assert.equal(ink.targetFrom, "context");
  const human = await run(site, ["theme", "resolve", ...PEACH_FOOTER_SCOPE]);
  assert.match(human.stdout, /footer link requested L .* Target Lc 60 \(lowered by context\)\./u);

  // A footer context that sets the root's lowered target back to the default reports no source.
  const reset = await workspace(context, (settings) => {
    settings.lightTheme.contrastTargets = { link: 60 };
    pinPeachFooterLink(settings).contrastTargets = { link: 75 };
  });
  await chromeWorkspace(reset, { footer: { context: "footer" } });
  const back = await resolveJson(reset, PEACH_FOOTER_SCOPE);
  assert.equal(back.exitCode, 0, back.stderr);
  const restored = surfaceFor(back.json, "light", "footer").footerInks.find(({ token }) => token === "link");
  assert.equal(restored.targetLc, 75);
  assert.equal("targetFrom" in restored, false);
});

test("the text report shows the label ink and every further ink fitted to a breadcrumb fill", async (context) => {
  const site = await workspace(context, ({ lightTheme }) => {
    lightTheme.componentProperties = { ...lightTheme.componentProperties, "--esp-breadcrumb-background": "--esp-color-layer-2" };
  });
  const { exitCode, json, stderr } = await resolveJson(site, ["--scheme", "light"]);
  assert.equal(exitCode, 0, stderr);
  const row = surfaceFor(json, "light").componentProperties.find(({ name }) => name === "--esp-breadcrumb-background");
  assert.ok(row.ink);
  assert.equal(row.inks.length, 1);
  const text = await run(site, ["theme", "resolve", "--scheme", "light"]);
  const lines = text.stdout.split("\n");
  const start = lines.findIndex((line) => line.trim() === "--esp-breadcrumb-background");
  const block = lines.slice(start, start + 6).join("\n");
  assert.match(block, /Label ink Lc [\d.]+ → [\d.]+ \(target 75\) on this fill/u);
  assert.match(block, /Ink breadcrumb-current-ink Lc [\d.]+ → [\d.]+ \(target 60\) on this fill/u);
  // A fill with a single ink prints exactly what it did before.
  const single = formatThemeResolve({ ...json, schemes: [{ scheme: "light", surfaces: [{
    ...surfaceFor(json, "light"),
    componentProperties: [{ ...row, inks: undefined }],
  }] }] });
  assert.equal((single.match(/Label ink /gu) ?? []).length, 1);
  assert.equal(single.includes("Ink breadcrumb-current-ink"), false);
});
