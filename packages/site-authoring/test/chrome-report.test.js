import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { buildChromeInput } from "../src/chrome-input.js";
import { indexChromePaint } from "../src/chrome-output.js";
import { CHROME_UNAVAILABLE_MESSAGE, completeChromeReport } from "../src/chrome-report.js";
import { projectFooterSettingsForWorkspace } from "../src/footer-contract.js";
import { formatThemeResolve } from "../src/theme-resolve.js";
import { validateAndEncodeThemePair } from "../src/theme-validation.js";

const EXAMPLE = new URL("../examples/riverbend-wellness/settings/taproot-styles.json", import.meta.url);
const FOOTER_LOGO_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_LOGO_ID = "22222222-2222-4222-8222-222222222222";
const HEADER_LAYER_2_REACH = "layer2 (group header hover background, group icon background, host hover background, host active background)";

async function reportInputs(header = {}, footer = {}) {
  const { settings: style } = JSON.parse(await readFile(EXAMPLE, "utf8"));
  return {
    themes: validateAndEncodeThemePair(style.lightTheme, style.darkTheme),
    appearance: {
      style,
      header: { brandText: "Taproot", ...header },
      publishing: { allowSearch: false },
    },
    resources: { footerSettings: projectFooterSettingsForWorkspace(footer), navigation: { navItems: [] } },
  };
}

test("measures configured alpha, opposite-scheme provenance, and the standalone action with the released catalog", async () => {
  const inputs = await reportInputs({ darkBrandColor: "#0000", context: "inverted" }, { context: "raised" });
  const unknown = await completeChromeReport(inputs);
  assert.equal(unknown.unavailable, false);
  assert.equal(unknown.navigationUnavailable, false);
  assert.equal(unknown.entries.light.length, 1);
  assert.equal(unknown.entries.dark.length, 1);
  for (const scheme of ["light", "dark"]) {
    const entry = unknown.entries[scheme][0];
    assert.equal(entry.context, "inverted");
    const brand = entry.pairs.find(({ element, state }) => element === "brand-text" && state === "rest");
    assert.equal(brand.foreground, "brand-color");
    assert.equal(brand.ratio, 1);
    assert.equal(brand.required, 4.5);
    const flag = unknown.flags.find(({ element, state, scheme: actual }) => element === "brand-text" && state === "rest" && actual === scheme);
    assert.equal(flag.field, "site-header.darkBrandColor");
    assert.equal(flag.file, "settings/site-header.json");
    assert.ok(flag.message.includes(`paints brand-color over ${HEADER_LAYER_2_REACH} at 1.00:1.`));
  }
  assert.deepEqual(await completeChromeReport({ ...inputs, nameReportEnabled: false }), unknown);
  const eligible = await completeChromeReport({ ...inputs, nameReportEnabled: true });
  for (const scheme of ["light", "dark"]) {
    const footer = eligible.entries[scheme].find(({ role }) => role === "footer");
    assert.equal(footer.context, null);
    assert.ok(footer.pairs.some(({ element }) => element === "footer-action-button"));
    assert.ok(footer.pairs.some(({ background, kind }) => background === "background" && kind === "ring"));
  }
  const standalone = eligible.flags.find(({ role, element, state }) =>
    role === "footer" && element === "footer-action-button" && state === "focus");
  assert.deepEqual([standalone.context, standalone.field, standalone.file, standalone.ratio, standalone.required], [
    null, "lightTheme", "settings/taproot-styles.json", 2.73, 3,
  ]);
});

test("omits unknown contexts and preserves independent broken delivery evidence", async () => {
  const inputs = await reportInputs({ context: "absent", showBrandText: false }, {
    enabled: true,
    showBrandText: false,
    light: { logoId: FOOTER_LOGO_ID },
    dark: { logoId: OTHER_LOGO_ID },
  });
  inputs.resources.presentation = { sitePublishingPreferences: { footerSettings: {
    light: { logoId: FOOTER_LOGO_ID, logoUrl: "https://images.example.test/site-logo.png" },
    dark: { logoId: OTHER_LOGO_ID },
  } } };
  const input = buildChromeInput(inputs);
  assert.deepEqual(input.paintSurfaces.map(({ role }) => role), ["footer"]);
  const [footer] = input.paintSurfaces;
  assert.ok(footer.features.light.flags.includes("brandLink"));
  assert.ok(!footer.features.dark.flags.includes("brandLink"));
  assert.equal(input.navigationUnavailable, false);
});

test("uses bound published page paths for navigation and footer links", async () => {
  const inputs = await reportInputs({}, {
    enabled: true,
    linkColumns: [{ id: FOOTER_LOGO_ID, groups: [{
      id: OTHER_LOGO_ID,
      heading: "Links",
      links: [{ id: "33333333-3333-4333-8333-333333333333", label: "Guide", pageResourceId: OTHER_LOGO_ID }],
    }] }],
  });
  inputs.resources.navigation.navItems = [
    { kind: "NAV_ITEM_KIND_PAGE", resourceId: FOOTER_LOGO_ID, children: [] },
    { kind: "NAV_ITEM_KIND_PAGE", resourceId: OTHER_LOGO_ID, children: [] },
  ];
  inputs.resources.manifest = { pages: [
    { pageId: FOOTER_LOGO_ID, resourceId: FOOTER_LOGO_ID, path: "", status: "PAGE_STATUS_PUBLISHED" },
    { pageId: OTHER_LOGO_ID, resourceId: OTHER_LOGO_ID, path: "guide", status: "PAGE_STATUS_DRAFT" },
  ] };
  const feature = (resources, role) => buildChromeInput({ ...inputs, resources })
    .paintSurfaces.find((surface) => surface.role === role).features.light;
  const header = feature(inputs.resources, "header");
  assert.deepEqual(header.navigation.map(({ anchor, canBeCurrent }) => [anchor, canBeCurrent]), [[true, true], [false, false]]);
  const footer = feature(inputs.resources, "footer");
  assert.ok(!footer.flags.includes("footerLinks"));
  assert.ok(!footer.flags.includes("footerHeadings"));
  inputs.resources.manifest.pages[1].status = "PAGE_STATUS_PUBLISHED";
  assert.ok(feature(inputs.resources, "footer").flags.includes("footerLinks"));

  const docs = { ...inputs.resources, settingsOnly: true };
  assert.deepEqual(feature(docs, "header").navigation, []);
  assert.ok(!feature(docs, "footer").flags.includes("footerLinks"));
});

test("an artwork context skips hypothetical badge paint and keeps explicitly assigned chrome checks", async () => {
  const inputs = await reportInputs({ context: "raised" });
  inputs.appearance.publishing.recipeTagsBarBackground = "#ffffff";
  inputs.appearance.publishing.recipeTagsBarColor = "#ffffff";
  const tokens = ["background", "layer1", "layer2", "link"].map(token => ({ token, resolved: "#ffffff" }));
  const root = { surface: "root", tokens, componentProperties: [] };
  const fit = await completeChromeReport(inputs, { loadFit: async () => ({
    ROOT_SURFACE: "root",
    themeFitReportSuite: (_light, _dark, options) => {
      assert.equal(options.paintSurfaces[0].context, "raised");
      return {
        light: [root, { ...root, surface: "raised", purpose: "artwork" }],
        dark: [],
        paint: {
          dark: [],
          light: [{
            role: "header",
            context: "raised",
            pairs: [{ element: "brand-text", foreground: "headings", background: "layer2", state: "rest",
              kind: "text", ratio: 2, required: 4.5 }],
          }],
        },
      };
    },
  }) });
  assert.equal(fit.unavailable, false);
  assert.deepEqual(fit.badges.light.map(({ context }) => context), [null]);
  assert.deepEqual(fit.flags.map(({ context, element }) => [context, element]), [
    ["raised", "brand-text"],
    [null, "recipe-tag-icon"],
  ]);
});

test("uses the raw threshold decision and produces one structured flag and bounded warning per failing pair", async () => {
  const inputs = await reportInputs({ context: "raised" });
  const measure = {
    element: "brand-text",
    foreground: "headings",
    background: "layer2",
    state: "rest",
    kind: "text",
    required: 4.5,
  };
  const result = await completeChromeReport(inputs, { loadFit: async () => ({
    themeFitReportSuite: (_light, _dark, options) => {
      assert.equal(options.paintSurfaces[0].context, "raised");
      return { paint: { dark: [], light: [{
        role: "header",
        context: "raised",
        pairs: [{ ...measure, ratio: 1 }, { ...measure, ratio: 4.4999 }, { ...measure, ratio: 4.5 }],
      }] } };
    },
  }) });
  assert.equal(result.unavailable, false);
  assert.deepEqual(result.contrast, { pairs: 3, belowAa: 2 });
  const paint = "headings (drawer brand ink, header brand resolved color, scroll transparent ink) over " + HEADER_LAYER_2_REACH;
  const guidance = "See taproot-site theme resolve.";
  assert.deepEqual(result.warnings, [
    `chrome: theme.contrast_text_below_aa; site-header.context; light header brand-text/rest; 1.00:1 < 4.50:1. ${paint}. ${guidance}`,
    `chrome: theme.contrast_text_below_aa; site-header.context; light header brand-text/rest; 4.49:1 < 4.50:1. ${paint}. ${guidance}`,
  ]);
  assert.deepEqual(result.flags[0], {
    code: "theme.contrast_text_below_aa",
    area: "presentation",
    file: "settings/site-header.json",
    field: "site-header.context",
    token: "headings",
    background: "layer2",
    scheme: "light",
    context: "raised",
    ratio: 1,
    required: 4.5,
    message: `header brand-text/rest paints ${paint} at 1.00:1. It needs 4.50:1. ${guidance}`,
    role: "header",
    element: "brand-text",
    state: "rest",
    kind: "text",
  });
});

test("the header focus ring is not measured against the hover bar it only touches (TR01411)", async () => {
  const inputs = await reportInputs();
  const { lightTheme, darkTheme } = inputs.appearance.style;
  lightTheme.tones = { ...lightTheme.tones, "link-test": 0.3, "hover-test": 0.304 };
  lightTheme.semanticMappings.link = { source: "anchor:root", lightness: "tone:link-test" };
  lightTheme.semanticMappings.headingsHover = { source: "anchor:root", lightness: "tone:hover-test" };
  lightTheme.explicitMappingTokens = [...new Set([...lightTheme.explicitMappingTokens, "link", "headingsHover"])];
  inputs.themes = validateAndEncodeThemePair(lightTheme, darkTheme);
  inputs.resources.navigation.navItems = [{ kind: "NAV_ITEM_KIND_PAGE", resourceId: FOOTER_LOGO_ID, children: [] }];
  inputs.resources.manifest = {
    pages: [{ pageId: FOOTER_LOGO_ID, resourceId: FOOTER_LOGO_ID, path: "guide", status: "PAGE_STATUS_PUBLISHED" }],
  };

  const result = await completeChromeReport(inputs);
  assert.equal(result.unavailable, false);
  // A link and a hover bar one tone apart used to fail at 1.01:1; the ring sits on the item, not the bar.
  assert.equal(
    result.flags.some(({ role, state, kind, background }) =>
      role === "header" && state === "hover-focus" && kind === "ring" && background === "headingsHover"
    ),
    false,
  );
  assert.ok(!result.warnings.some((warning) => warning.includes("hover-focus") && warning.includes("over headingsHover")));
});

test("a bad report input gives the same advisory result as a failed measurement", async () => {
  const inputs = await reportInputs();
  const brokenInput = {
    ...inputs,
    resources: { ...inputs.resources, get mediaManifest() { throw new Error("cannot inspect media"); } },
  };
  let loadsForBrokenInput = 0;
  for (const report of [
    completeChromeReport(brokenInput, { loadFit: async () => { loadsForBrokenInput += 1; } }),
    completeChromeReport(inputs, { loadFit: async () => ({ themeFitReportSuite() { throw new Error("cannot measure"); } }) }),
  ]) {
    const result = await report;
    assert.equal(result.unavailable, true);
    assert.deepEqual(result.entries, { light: [], dark: [] });
    assert.deepEqual(result.flags, []);
    assert.deepEqual(result.contrast, { pairs: 0, belowAa: 0 });
    assert.deepEqual(result.warnings, [CHROME_UNAVAILABLE_MESSAGE]);
  }
  assert.equal(loadsForBrokenInput, 0);
});

const PAGE_IDS = {
  approved: "aaaaaaaa-0000-4000-8000-000000000001",
  draft: "aaaaaaaa-0000-4000-8000-000000000002",
  missing: "aaaaaaaa-0000-4000-8000-000000000003",
  pathless: "aaaaaaaa-0000-4000-8000-000000000004",
};

function pageLinkInputs({ complete = true } = {}) {
  const navItem = (key, title) => ({
    id: `bbbbbbbb-0000-4000-8000-00000000000${key}`,
    kind: "NAV_ITEM_KIND_PAGE",
    title,
    resourceId: PAGE_IDS[title],
    children: [],
  });
  return {
    manifest: {
      pagesTruncated: !complete,
      pages: [
        { pageId: PAGE_IDS.approved, resourceId: PAGE_IDS.approved, path: "approved", status: "PAGE_STATUS_APPROVED" },
        { pageId: PAGE_IDS.draft, resourceId: PAGE_IDS.draft, path: "draft", status: "PAGE_STATUS_DRAFT" },
        { pageId: PAGE_IDS.pathless, resourceId: PAGE_IDS.pathless, path: "a/../b", status: "PAGE_STATUS_PUBLISHED" },
      ],
    },
    navigation: { navItems: ["approved", "draft", "missing", "pathless"].map((title, index) => navItem(index + 1, title)) },
  };
}

test("page links resolve as staging renders them and skipped links say why", async () => {
  const inputs = await reportInputs();
  const input = buildChromeInput({ ...inputs, resources: { ...inputs.resources, ...pageLinkInputs() } });
  assert.deepEqual(input.skippedNavigationLinks, {
    count: 3,
    items: [
      { label: "draft", reason: "draft_page", location: "header", resourceId: PAGE_IDS.draft, path: "/draft" },
      { label: "missing", reason: "missing_page", location: "header", resourceId: PAGE_IDS.missing, path: null },
      { label: "pathless", reason: "unknown_path", location: "header", resourceId: PAGE_IDS.pathless, path: null },
    ],
  });
  const incomplete = pageLinkInputs({ complete: false });
  const partial = buildChromeInput({ ...inputs, resources: { ...inputs.resources, ...incomplete } });
  assert.deepEqual(partial.skippedNavigationLinks.items.map(({ reason }) => reason), ["draft_page", "unknown_path", "unknown_path"]);
  const header = input.paintSurfaces.find(({ role }) => role === "header");
  const anchors = header.features.light.navigation.map(({ anchor }) => anchor);
  assert.deepEqual(anchors, [true, false, false, false]);
});

test("a footer page link to a draft page is skipped and a long list is bounded", async () => {
  const inputs = await reportInputs({}, {
    enabled: true,
    bottomLinks: [{ id: "cccccccc-0000-4000-8000-000000000001", label: "Drafty", pageResourceId: PAGE_IDS.draft }],
  });
  const { manifest } = pageLinkInputs();
  const input = buildChromeInput({ ...inputs, resources: { ...inputs.resources, manifest, navigation: { navItems: [] } } });
  assert.deepEqual(input.skippedNavigationLinks, {
    count: 1,
    items: [{ label: "Drafty", reason: "draft_page", location: "footer", resourceId: PAGE_IDS.draft, path: "/draft" }],
  });

  // TR01420: the header and footer copies of one draft page differ by location and both name its path.
  const navItems = [{ id: "bbbbbbbb-0000-4000-8000-000000000008", kind: "NAV_ITEM_KIND_PAGE", title: "Drafty", resourceId: PAGE_IDS.draft, children: [] }];
  const both = buildChromeInput({ ...inputs, resources: { ...inputs.resources, manifest, navigation: { navItems } } });
  assert.deepEqual(both.skippedNavigationLinks.items.map(({ location, path }) => [location, path]), [["header", "/draft"], ["footer", "/draft"]]);

  const many = Array.from({ length: 60 }, (_, index) => ({
    id: `dddddddd-0000-4000-8000-${String(index).padStart(12, "0")}`,
    kind: "NAV_ITEM_KIND_PAGE",
    title: `Draft ${index}`,
    resourceId: PAGE_IDS.draft,
    children: [],
  }));
  const bounded = buildChromeInput({ ...inputs, resources: { ...inputs.resources, manifest, navigation: { navItems: many } } });
  assert.equal(bounded.skippedNavigationLinks.count, 61);
  assert.equal(bounded.skippedNavigationLinks.items.length, 50);
  assert.equal(bounded.skippedNavigationLinks.truncated, true);
});

test("settings-only reports have nothing skipped", async () => {
  const inputs = await reportInputs();
  const input = buildChromeInput({ ...inputs, resources: { ...inputs.resources, settingsOnly: true } });
  assert.equal(input.skippedNavigationLinks, undefined);
});

test("an unavailable live page listing makes page targets unknown instead of linked", async () => {
  const inputs = await reportInputs();
  const { navigation } = pageLinkInputs();
  const input = buildChromeInput({ ...inputs, resources: { ...inputs.resources, source: "site", navigation } });
  assert.deepEqual(input.skippedNavigationLinks.items.map(({ reason }) => reason), Array(4).fill("unknown_path"));
  const header = input.paintSurfaces.find(({ role }) => role === "header");
  assert.deepEqual(header.features.light.navigation.map(({ anchor }) => anchor), [false, false, false, false]);
});

test("a footer link to an absent page is reported and does not discard the footer", async () => {
  const inputs = await reportInputs();
  inputs.resources = { manifest: pageLinkInputs().manifest, navigation: { navItems: [] } };
  inputs.appearance.publishing = { footerSettings: {
    enabled: true,
    bottomLinks: [{ id: "cccccccc-0000-4000-8000-000000000001", label: "Gone", pageResourceId: PAGE_IDS.missing }],
  } };
  const input = buildChromeInput(inputs);
  assert.deepEqual(input.skippedNavigationLinks.items, [
    { label: "Gone", reason: "missing_page", location: "footer", resourceId: PAGE_IDS.missing, path: null },
  ]);
});

test("skipped link labels are sanitized before they are reported", async () => {
  const inputs = await reportInputs();
  const { manifest } = pageLinkInputs();
  const navItems = [{ id: "bbbbbbbb-0000-4000-8000-000000000009", kind: "NAV_ITEM_KIND_PAGE", title: "Dra\u001b[31mft", resourceId: PAGE_IDS.draft, children: [] }];
  const input = buildChromeInput({ ...inputs, resources: { ...inputs.resources, manifest, navigation: { navItems } } });
  assert.ok(!input.skippedNavigationLinks.items[0].label.includes("\u001b"));
});

// The fit report lowers a text target per token and ground; a ring on the same ink and ground keeps its 3:1 floor.
function loweredTargetFit({ targetFrom }) {
  const text = { element: "brand-text", foreground: "headings", background: "layer2", state: "rest", kind: "text", required: 4.5, ratio: 4 };
  const ring = { element: "brand-link", foreground: "link", background: "layer2", state: "focus", kind: "ring", required: 3, ratio: 2 };
  const tokens = (name) => [
    { token: name, apca: { against: "layer2", targetLc: 60, ...(targetFrom === undefined ? {} : { targetFrom }) } },
    // Lowered too, on the very ink and ground the ring is measured on.
    { token: "link", apca: { against: "layer2", targetLc: 60, targetFrom: "theme" } },
  ];
  return async () => ({
    ROOT_SURFACE: "root",
    themeFitReportSuite: () => ({
      light: [{ surface: "raised", tokens: tokens("headings"), componentProperties: [] }],
      dark: [],
      paint: { dark: [], light: [{ role: "header", context: "raised", pairs: [text, ring] }] },
    }),
  });
}

test("a chrome text pair under AA names the target the theme lowered, and a ring on the same ink does not (TR01485)", async () => {
  const inputs = await reportInputs({ context: "raised" });
  const lowered = await completeChromeReport(inputs, { loadFit: loweredTargetFit({ targetFrom: "theme" }) });
  const text = lowered.flags.find(({ kind }) => kind === "text");
  const ring = lowered.flags.find(({ kind }) => kind === "ring");
  assert.ok(text.message.includes("It needs 4.50:1. Its target was lowered by the theme (Lc 60) but never below WCAG AA 4.50:1."), text.message);
  assert.ok(lowered.warnings.some((warning) => warning.includes("brand-text/rest") && warning.includes("Its target was lowered by the theme (Lc 60)")));
  // The ring answers to its own 3:1 floor, so no text target applies to it.
  assert.equal(ring.required, 3);
  assert.doesNotMatch(ring.message, /lowered/u);
  assert.ok(!lowered.warnings.some((warning) => warning.includes("brand-link/focus") && /lowered/u.test(warning)));

  // A context that lowered it names itself; an unlowered target leaves the message as it was.
  const byContext = await completeChromeReport(inputs, { loadFit: loweredTargetFit({ targetFrom: "context" }) });
  assert.ok(byContext.flags.find(({ kind }) => kind === "text").message.includes("lowered by the context (Lc 60)"));
  const unlowered = await completeChromeReport(inputs, { loadFit: loweredTargetFit({ targetFrom: undefined }) });
  assert.doesNotMatch(unlowered.flags.find(({ kind }) => kind === "text").message, /lowered/u);
});

test("the terminal report explains a lowered target beside its chrome row, and not beside the ring (TR01485 F6)", async () => {
  const inputs = await reportInputs({ context: "raised" });
  const textReport = async (targetFrom) => {
    const report = await completeChromeReport(inputs, { loadFit: loweredTargetFit({ targetFrom }) });
    const { chrome, chromeCatalog } = indexChromePaint({ light: report.entries.light, dark: report.entries.dark });
    return formatThemeResolve({
      source: "workspace",
      schemes: [],
      chrome,
      chromeCatalog,
      contrast: report.contrast,
      flags: { items: report.flags },
    });
  };
  const lowered = await textReport("theme");
  assert.match(lowered, /^ {2}brand-text\/rest: Its target was lowered by the theme \(Lc 60\) but never below WCAG AA 4\.50:1\.$/mu);
  assert.doesNotMatch(lowered, /brand-link\/focus: Its target/u);
  assert.match(await textReport("context"), /brand-text\/rest: Its target was lowered by the context \(Lc 60\)/u);
  assert.doesNotMatch(await textReport(undefined), /lowered/u);
});

test("a flagged header ground the paint compiler derives is explained with the color it was measured on (TR01485)", async () => {
  const inputs = await reportInputs({ context: "raised" });
  const ground = "color(srgb 0.12345678901234567 0.2 0.3 / 1)";
  const pair = { element: "theme-toggle", foreground: "link", background: "header-button-ring-ground", state: "focus", kind: "ring", required: 3, ratio: 1.5, groundColor: ground };
  const result = await completeChromeReport(inputs, { loadFit: async () => ({
    ROOT_SURFACE: "root",
    themeFitReportSuite: () => ({ paint: { dark: [], light: [{ role: "header", context: "raised", pairs: [pair] }] } }),
  }) });
  const [flag] = result.flags;
  assert.ok(flag.message.includes(`header-button-ring-ground measured as ${ground} (The ground a header control's focus ring is measured on`), flag.message);
  assert.ok(result.warnings[0].includes(ground));
});
