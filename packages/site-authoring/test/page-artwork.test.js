import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  APPEARANCE_SCALAR_FIELDS,
  appearanceScalarInput,
  buildAppearanceScalarOperations,
  requireArtworkReferences,
  validateAppearanceScalarGroup,
} from "../src/appearance-contract.js";
import { appearanceManifestEntry } from "../src/footer-workspace.js";
import {
  PAGE_ARTWORK_MAX_BYTES,
  PAGE_ARTWORK_MAX_ITEMS,
  pageArtworkReach,
  pageArtworkWarnings,
  parsePageArtwork,
  resolvePageArtworkItem,
} from "../src/_shared/page-artwork.js";
import { inertPageTextureFields, pageArtworkFindings } from "../src/page-artwork-warnings.js";
import {
  projectSettingsGroup,
  SETTINGS_GROUPS,
  SETTINGS_TYPE_BRAND,
  SETTINGS_TYPE_SITE_HEADER,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "../src/settings-catalog.js";

const vectors = JSON.parse(await readFile(new URL("./fixtures/_shared/page-artwork-vectors.json", import.meta.url), "utf8"));

const textOf = vector => vector.text ?? JSON.stringify(vector.input);
const IMAGE_ID = "11111111-1111-4111-8111-111111111111";
const SVG_ENTRY = {
  ornament: {
    svg: {
      viewBox: "0 0 20 10",
      paths: [{ d: "M0 0 L20 5 L0 10 Z", fill: "#ff0000", stroke: "none", strokeWidth: "0", strokeLinecap: "butt", strokeLinejoin: "miter", fillRule: "nonzero" }],
    },
  },
};
const item = (fields = {}) => ({ art: "ornament", anchor: "left", x: 1, width: 12, ...fields });
const THEMES = { lightTheme: { contexts: { inverted: {} } }, darkTheme: { contexts: { inverted: {} } } };

function generated({ kind, count = 0, groups = [{ count }], bytes = 0 }) {
  if (kind === "items") {
    return JSON.stringify({
      items: groups.flatMap(({ count: length, scheme }) =>
        Array.from({ length }, (_, index) => ({ art: "sprig", anchor: "left", x: index, width: 4, scheme }))),
    });
  }
  const clear = "{\"items\":[]}";
  return clear + " ".repeat(bytes - clear.length);
}

test("the CLI copy of the page artwork contract passes the shared vectors", () => {
  assert.equal(PAGE_ARTWORK_MAX_ITEMS, vectors.limits.items);
  assert.equal(PAGE_ARTWORK_MAX_BYTES, vectors.limits.bytes);
  for (const vector of vectors.accepted) {
    const result = parsePageArtwork(textOf(vector));
    assert.equal(result.ok && result.canonical, vector.canonical, vector.name);
    assert.equal(parsePageArtwork(vector.canonical).canonical, vector.canonical, `${vector.name} is a fixed point`);
  }
  for (const vector of vectors.refused) assert.equal(parsePageArtwork(textOf(vector)).code, vector.reason, vector.name);
  for (const spec of vectors.generatedAccepted) assert.equal(parsePageArtwork(generated(spec)).ok, true, spec.name);
  for (const spec of vectors.generatedRefused) assert.equal(parsePageArtwork(generated(spec)).code, spec.reason, spec.name);
});

test("the CLI copy computes the same defaults and warnings as the generator", () => {
  for (const vector of vectors.reach) {
    const layers = parsePageArtwork({ ...(vector.depths === undefined ? {} : { depths: vector.depths }), items: [vector.item] }).layers;
    const [parsed] = layers.items;
    const reach = pageArtworkReach(resolvePageArtworkItem(parsed, layers.depths), parsed, { aspect: vector.aspect, column: vector.column });
    assert.equal(reach.offWindow, vector.expected.offWindow, vector.name);
    assert.equal(reach.noSafeDefault, vector.expected.noSafeDefault, vector.name);
    assert.equal(reach.showFromDefault, vector.expected.showFromDefault, vector.name);
  }
  for (const { name, layers, column, aspects, expected } of vectors.warnings) {
    const found = pageArtworkWarnings(parsePageArtwork(layers).layers, { column, aspectOf: art => aspects[art] ?? 1 });
    assert.deepEqual(found.map(({ code, index }) => ({ code, index })), expected, name);
  }
});

function stylesWith(overrides) {
  const defaults = Object.fromEntries(
    APPEARANCE_SCALAR_FIELDS.filter(field => field.settingsType === SETTINGS_TYPE_TAPROOT_STYLES && !field.onlyIfPresent)
      .map(({ name, default: value }) => [name, value]),
  );
  return { ...defaults, ...overrides };
}

function appearanceDocuments(styleOverrides = {}) {
  const defaults = settingsType => Object.fromEntries(
    APPEARANCE_SCALAR_FIELDS.filter(field => field.settingsType === settingsType).map(field => [field.name, field.default]),
  );
  return {
    [SETTINGS_TYPE_TAPROOT_STYLES]: stylesWith(styleOverrides),
    [SETTINGS_TYPE_BRAND]: defaults(SETTINGS_TYPE_BRAND),
    [SETTINGS_TYPE_SITE_HEADER]: defaults(SETTINGS_TYPE_SITE_HEADER),
    [SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES]: defaults(SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES),
  };
}

const sentLayers = styleOverrides =>
  buildAppearanceScalarOperations(appearanceDocuments(styleOverrides), new Set())
    .find(operation => operation.setting === "pageArtwork");

test("page layers are sent only when the workspace carries them, as canonical text, and a clear is the empty string", () => {
  assert.equal(sentLayers({}), undefined);
  const layers = { depths: { front: {}, back: { blur: 0.5, opacity: 0.4 } }, items: [item({ x: 0, opacity: 1 })] };
  assert.equal(
    sentLayers({ pageArtwork: layers }).value,
    '{"depths":{"back":{"opacity":0.4,"blur":0.5}},"items":[{"art":"ornament","opacity":1,"anchor":"left","width":12}]}',
  );
  assert.equal(sentLayers({ pageArtwork: { items: [] } }).value, "");
  assert.equal(sentLayers({ pageArtwork: { depths: { back: { opacity: 0.2 } }, items: [] } }).value, "");
  assert.equal(sentLayers({ pageArtwork: "" }).value, "");
});

test("an empty items list and an unset value compare equal, and a failed parse is never a clear", () => {
  const definition = APPEARANCE_SCALAR_FIELDS.find(field => field.name === "pageArtwork");
  assert.equal(appearanceScalarInput(definition, { items: [] }), "");
  assert.equal(appearanceScalarInput(definition, undefined), "");
  assert.equal(appearanceScalarInput(definition, ""), "");
  const reordered = { items: [{ width: 12, anchor: "left", art: "ornament", x: 1 }] };
  assert.deepEqual(appearanceScalarInput(definition, reordered), { items: [{ art: "ornament", anchor: "left", x: 1, width: 12 }] });
  // A depths block with no items is refused, so it comes back as written for the shape check to name.
  const depthsOnly = { depths: { back: { opacity: 0.2 } } };
  assert.deepEqual(appearanceScalarInput(definition, depthsOnly), depthsOnly);
  assert.throws(
    () => buildAppearanceScalarOperations(appearanceDocuments({ pageArtwork: depthsOnly }), new Set()),
    error => error.code === "theme.artwork_invalid" && error.field === "taproot-styles.pageArtwork",
  );
});

test("a duplicate items key in serialized page artwork is refused before it can clear the layers", () => {
  const pageArtwork = `{"items":[${JSON.stringify(item())}],"items":[]}`;
  assert.throws(
    () => sentLayers({ pageArtwork }),
    error => error.code === "theme.artwork_invalid"
      && error.field === "taproot-styles.pageArtwork"
      && error.message.includes("cannot repeat a property"),
  );
});

test("a malformed layer is refused with the field named", () => {
  const validate = pageArtwork => validateAppearanceScalarGroup(SETTINGS_TYPE_TAPROOT_STYLES, stylesWith({ pageArtwork }), new Set());
  assert.doesNotThrow(() => validate({ items: [item()] }));
  for (const bad of [{ items: [item({ width: 0 })] }, { items: [item({ surprise: 1 })] }, { items: "x" }, "{"]) {
    assert.throws(validate.bind(undefined, bad), error => error.code === "theme.artwork_invalid" && error.field === "taproot-styles.pageArtwork");
  }
});

test("the operation builder names an invalid width even when the value nests deeply", () => {
  const width = JSON.parse("[".repeat(10_000) + "0" + "]".repeat(10_000));
  assert.throws(
    () => sentLayers({ pageArtwork: { items: [item({ width })] } }),
    error => error.code === "theme.artwork_invalid"
      && error.field === "taproot-styles.pageArtwork"
      && error.message.includes("pageArtwork.items[0].width"),
  );
});

test("each item's art and context are judged on what the site will hold, naming the item", () => {
  const style = { ...THEMES, artworkLibrary: SVG_ENTRY, pageArtwork: { items: [item(), item({ art: "gone", x: 20 }), item({ context: "charcoal", x: 40 })] } };
  assert.throws(() => requireArtworkReferences(style), error =>
    error.code === "theme.artwork_unknown"
      && error.problems.map(problem => `${problem.field}:${problem.code}`).join()
        === "taproot-styles.pageArtwork.items[1]:theme.artwork_unknown,taproot-styles.pageArtwork.items[2]:settings.context_unknown");
  // An omitted library keeps the site's, and an omitted layer is judged as the site holds it.
  const current = { styleSettings: { artworkLibrary: JSON.stringify(SVG_ENTRY) } };
  assert.doesNotThrow(() => requireArtworkReferences({ ...THEMES, pageArtwork: { items: [item()] } }, current));
  assert.throws(() => requireArtworkReferences({ ...THEMES, artworkLibrary: "" }, {
    styleSettings: { ...current.styleSettings, pageArtwork: JSON.stringify({ items: [item()] }) },
  }), { code: "theme.artwork_unknown" });
  // A layer that does not parse is the shape check's to report, not a second error here.
  assert.doesNotThrow(() => requireArtworkReferences({ ...THEMES, artworkLibrary: SVG_ENTRY, pageArtwork: { items: "x" } }));
});

test("the catalog reads stored layers as an object, and an older server projects nothing", () => {
  const styles = SETTINGS_GROUPS.find(group => group.settingsType === SETTINGS_TYPE_TAPROOT_STYLES);
  const none = projectSettingsGroup(styles, { styleSettings: {} });
  assert.ok(!Object.hasOwn(none, "pageArtwork"), "an omitted field stays absent");
  const stored = projectSettingsGroup(styles, {
    styleSettings: { pageArtwork: '{"depths":{"back":{"blur":0.5}},"items":[{"art":"ornament","anchor":"left","x":1,"width":12}]}' },
  });
  assert.deepEqual(stored.pageArtwork, { depths: { back: { blur: 0.5 } }, items: [{ art: "ornament", anchor: "left", x: 1, width: 12 }] });
  assert.equal(projectSettingsGroup(styles, { styleSettings: { pageArtwork: "" } }).pageArtwork, "");
  // What pull writes pushes back as the same text, so a round trip changes nothing.
  const pulled = stored.pageArtwork;
  assert.equal(sentLayers({ pageArtwork: pulled }).value, parsePageArtwork(pulled).canonical);
  // A value in a form this contract does not know passes through as stored, for validation to refuse.
  assert.equal(projectSettingsGroup(styles, { styleSettings: { pageArtwork: "{" } }).pageArtwork, "{");
});

test("pull records each library raster's pixel size, and only when there is one", () => {
  const documents = { [SETTINGS_TYPE_TAPROOT_STYLES]: { artworkLibrary: { paper: { imageId: IMAGE_ID } } } };
  assert.deepEqual(appearanceManifestEntry(documents, { [IMAGE_ID]: { width: 400, height: 200 } }), {
    imageIds: [IMAGE_ID],
    artworkImages: { [IMAGE_ID]: { width: 400, height: 200 } },
  });
  // No raster sizes leaves the manifest bytes as they were.
  assert.deepEqual(appearanceManifestEntry(documents), { imageIds: [IMAGE_ID] });
  assert.deepEqual(appearanceManifestEntry(documents, {}), { imageIds: [IMAGE_ID] });
});

function operations(pageArtwork, extra = {}) {
  return [
    { setting: "artworkLibrary", value: JSON.stringify({ paper: { imageId: IMAGE_ID }, ...SVG_ENTRY }) },
    { setting: "pageArtwork", value: parsePageArtwork(pageArtwork).canonical },
    ...Object.entries(extra).map(([setting, value]) => ({ setting, value })),
  ];
}
const codes = warnings => warnings.map(({ code }) => code);

test("the warnings measure a rotated raster at the size pull recorded, as the generator draws it", () => {
  // A 2:1 raster turned a quarter is 6 rem wide in a 12 rem box: it clears the column from 92 rem, not the 98 rem a
  // square would need, so showFrom 95 is clear only when the real size is known.
  const rotated = { items: [{ art: "paper", anchor: "left", x: 1, width: 12, rotate: 90, showFrom: 95 }] };
  const validated = { scalarOperations: operations(rotated), style: {} };
  const manifest = { appearance: { artworkImages: { [IMAGE_ID]: { width: 400, height: 200 } } } };
  assert.deepEqual(codes(pageArtworkFindings(validated, { manifest })), []);
  // An empty media manifest and no pulled size treat the raster as square, which overlaps.
  assert.deepEqual(codes(pageArtworkFindings(validated, { manifest: {}, mediaManifest: { media: {} } })), ["appearance.page_artwork_overlaps_content"]);
  // The site's own answer and an uploaded file are the other two sources.
  const current = { styleSettings: { artworkLibraryImages: [{ imageId: IMAGE_ID, width: 400, height: 200 }] } };
  assert.deepEqual(codes(pageArtworkFindings(validated, { current })), []);
  const uploaded = { media: { "artwork/paper.png": { imageId: IMAGE_ID, width: 400, height: 200 } } };
  assert.deepEqual(codes(pageArtworkFindings(validated, { mediaManifest: uploaded })), []);
});

test("the three warning codes fire, and the rotated counterpart of an overlap does not", () => {
  const find = (layers, more = {}, sources = {}) =>
    codes(pageArtworkFindings({ scalarOperations: operations(layers, more), style: {} }, sources));
  assert.deepEqual(find({ items: [item({ x: -40, width: 10 })] }), ["appearance.page_artwork_never_shown"]);
  assert.deepEqual(find({ items: [item({ showFrom: 60 })] }), ["appearance.page_artwork_overlaps_content"]);
  assert.deepEqual(find({ items: [item()] }), []);
  // The same showFrom clears the column once the drawing is turned onto its narrow side.
  const turned = { items: [{ art: "ornament", anchor: "left", x: 1, width: 12, rotate: 90, showFrom: 93 }] };
  const flat = { items: [{ art: "ornament", anchor: "left", x: 1, width: 12, showFrom: 93 }] };
  assert.deepEqual(find(turned), []);
  assert.deepEqual(find(flat), ["appearance.page_artwork_overlaps_content"]);
  // A sheet widens the column, and an item the site holds but the workspace omits is still judged.
  assert.deepEqual(find({ items: [item({ showFrom: 90 })] }, { pageSheetMaxWidth: "100" }), ["appearance.page_artwork_overlaps_content"]);
  const omitted = { scalarOperations: [], style: {} };
  const held = { styleSettings: { artworkLibrary: JSON.stringify(SVG_ENTRY), pageArtwork: JSON.stringify({ items: [item({ showFrom: 60 })] }) } };
  assert.deepEqual(codes(pageArtworkFindings(omitted, { current: held })), ["appearance.page_artwork_overlaps_content"]);
  assert.deepEqual(codes(pageArtworkFindings(omitted, {})), []);
});

test("artwork warnings use both widths on a site with reading and wider pages", () => {
  const reading = { templateType: "TEMPLATE_TYPE_ARTICLE" };
  const recipe = { templateType: "TEMPLATE_TYPE_RECIPE" };
  const validated = {
    scalarOperations: operations({ items: [item({ showFrom: 80 }), item({ showFrom: 60 })] }, { readingWidth: "40" }),
    style: {},
  };
  const findings = pages => pageArtworkFindings(validated, { manifest: { pages } });
  const readingOnly = findings([
    reading,
    { templateType: "TEMPLATE_TYPE_FREE_FORM" },
    { templateType: "TEMPLATE_TYPE_GENERATED" },
  ]);
  assert.deepEqual(readingOnly.map(({ code, index }) => [code, index]), [["appearance.page_artwork_overlaps_content", 1]]);
  const mixed = findings([reading, recipe]);
  assert.deepEqual(mixed.map(({ code, index }) => [code, index]), [
    ["appearance.page_artwork_overlaps_content", 0],
    ["appearance.page_artwork_overlaps_content", 1],
  ]);
  assert.match(mixed[0].message, /pages without the reading layout/u);
  assert.match(mixed[1].message, /default of 98rem/u);
});

test("keeps cap and density warnings for the same layer across reading and wider pages", () => {
  const validated = {
    scalarOperations: operations({ items: [item({ x: 0, width: { min: 9, max: 24 }, overlap: { max: 4 } })] }, { readingWidth: "47.5" }),
    style: {},
  };
  const warnings = pageArtworkFindings(validated, { manifest: { pages: [{ templateType: "TEMPLATE_TYPE_RECIPE" }] } });
  assert.deepEqual(warnings.map(({ code, index }) => [code, index]), [
    ["appearance.page_artwork_overlap_capped", 0],
    ["appearance.page_artwork_overlap_density", 0],
  ]);
});

test("the scrollbar converts at the browser's 16 px default, never at the theme's root size", () => {
  const layers = { items: [item({ showFrom: 98 })] };
  const withRoot = rootFontSize => ({
    scalarOperations: operations(layers),
    style: { lightTheme: { rootFontSize }, darkTheme: { rootFontSize } },
  });
  // 98 rem is 1568 px: the 15 px scrollbar leaves 97.06 rem of layer, so the item still meets the column.
  assert.deepEqual(codes(pageArtworkFindings(withRoot(16))), ["appearance.page_artwork_overlaps_content"]);
  assert.deepEqual(pageArtworkFindings(withRoot(12)), pageArtworkFindings(withRoot(16)));
});

test("a texture size or blend without a page image is inert, and a trimmed, cased none counts as no image", () => {
  const theme = fields => ({ pageBackgroundImage: "", ...fields });
  assert.deepEqual(inertPageTextureFields({ lightTheme: theme({ pageBackgroundImageSize: "12rem" }), darkTheme: theme({}) }), [
    { scheme: "light", field: "pageBackgroundImageSize" },
  ]);
  assert.deepEqual(
    inertPageTextureFields({
      lightTheme: theme({ pageBackgroundImage: " NoNe ", pageBackgroundImageBlendMode: "multiply" }),
      darkTheme: theme({ pageBackgroundImage: 'url("/a.webp")', pageBackgroundImageBlendMode: "screen", pageBackgroundImageSize: "6rem" }),
    }),
    [{ scheme: "light", field: "pageBackgroundImageBlendMode" }],
  );
  const found = pageArtworkFindings({ scalarOperations: [], style: { lightTheme: theme({ pageBackgroundImageSize: "12rem" }), darkTheme: theme({}) } });
  assert.deepEqual(codes(found), ["appearance.page_texture_inert"]);
  assert.match(found[0].message, /lightTheme\.pageBackgroundImageSize/u);
  assert.deepEqual(inertPageTextureFields({ lightTheme: "not an encoded theme", darkTheme: undefined }), []);
});
