import assert from "node:assert/strict";
import test from "node:test";
import { plannedSurfaceWarnings } from "../src/surface-reference-warnings.js";
import cases from "./fixtures/_shared/surface-styles-vectors.json" with { type: "json" };
import { parseSurfaceStyles, resolveSurfaceStyle } from "../src/_shared/surface-styles.js";
import { requireArtworkReferences } from "../src/appearance-contract.js";
import { validateDocument } from "../src/content/validate-document.js";
import { getSettingsReference } from "../src/setting-reference.js";
import { pageAuthoringV3Values } from "../src/authoring-v3.js";

test("surface styles match the wire vectors and preserve false and zero", () => {
  for (const { input, canonical, invalid } of cases) {
    const parsed = parseSurfaceStyles(input);
    assert.equal(parsed.ok, !invalid, JSON.stringify(input));
    if (parsed.ok) {
      assert.equal(parsed.canonical, canonical);
      assert.deepEqual(parseSurfaceStyles(canonical), parsed);
    }
  }
});

test("surface warnings distinguish resolved forms in automatic sections", () => {
  const form = reusableKey => ({ type: "componentBlock", attrs: { componentType: "form", componentData: { reusableKey } } });
  const file = "pages/article.pm.json";
  const id = "b99fe331-86fc-4d6e-a99e-a6d7cf5dbef7";
  const warnings = formId => plannedSurfaceWarnings({
    manifest: { pages: [{ file }] }, pagesOnly: true, onProgress() {},
    presentation: {
      style: { surfaceStyles: {} }, articleEnd: { defaultCtaKey: "news", rules: [] },
      reusableBlocks: [
        { key: "first", form: { formId: id } }, { key: "last", form: { formId } },
        { key: "news", section: { type: "section", attrs: { surfaceStyle: "ghost" }, content: [form("last")] } },
      ],
    },
    pages: { planned: [{ file, document: { template: "article", data: { body: { type: "doc", content: [form("first")] } } } }] },
  });
  assert.equal(warnings(id), undefined);
  assert.equal(warnings("779f5d55-369b-4336-b83c-cfcd090384fe").items[0].code, "surface.style_unknown");
});

test("surface diagnostics distinguish reserved names and missing assignments", () => {
  for (const [input, field, hint] of [
    [{ styles: { none: {} } }, "styles.none", /reserved/u],
    [{ textures: { none: {} } }, "textures.none", /reserved/u],
    [{ defaults: { form: null } }, "defaults.form", /none.*inherit/u],
    [{ reusable: { newsletter: null } }, "reusable.newsletter", /none.*inherit/u],
  ]) {
    const parsed = parseSurfaceStyles(input);
    assert.equal(parsed.field, "surfaceStyles." + field);
    assert.match(parsed.message, hint);
  }
});

test("surface choices follow reusable keys and direct form identities independently of block order", () => {
  const block = data => ({ type: "componentBlock", attrs: { componentType: "form", componentData: JSON.stringify(data), surfaceStyle: "paper" } });
  const rows = (...forms) => pageAuthoringV3Values({ type: "doc", content: forms.map(block) });
  const a = { reusableKey: "first" };
  const b = { formKey: "newsletter" };
  assert.deepEqual(rows(a, b), rows(b, a));
  assert.notDeepEqual(rows(a), rows({ reusableKey: "second" }));
  assert.notDeepEqual(rows(b), rows({ formKey: "contact" }));
});

test("surface defaults, band, reusable definition and page merge individual edge fields", () => {
  const config = {
    styles: {
      plain: { radius: 4, border: { width: 2 }, bleed: { shadow: "none" } },
      lift: { shadow: "high", edgeToEdge: true },
      end: { radius: 6, bleed: { border: { style: "dashed" } } },
      key: { border: { style: "dotted" } },
      root: { radius: 0, bleed: { border: { width: 1 } } },
      override: { shadow: "none", edgeToEdge: false },
    },
    defaults: { section: "plain", raised: "lift", articleEnd: "end" },
    reusable: { newsletter: "key" },
  };
  const options = { articleEnd: true, reusableKey: "newsletter", definition: "root", choice: "override" };
  const resolve = extra => resolveSurfaceStyle(config, "raised", { ...options, ...extra });
  assert.deepEqual(resolve(), {
    radius: 0, shadow: "none", edgeToEdge: false, border: { width: 2, style: "dotted" },
    bleed: { shadow: "none", border: { style: "dashed", width: 1 } },
  });
  assert.equal(resolve({ choice: "none" }), undefined);
  assert.equal(resolve({ choice: "missing" }).shadow, "high");
  assert.deepEqual(resolve({ definition: "none" }), config.styles.override);
});

test("surface help example references site artwork and retained settings protect raster references", () => {
  const { example } = getSettingsReference().surfaceStyles;
  const library = { map: { imageId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } };
  const saved = { styleSettings: { artworkLibrary: JSON.stringify(library), surfaceStyles: JSON.stringify(example) } };
  assert.doesNotThrow(() => requireArtworkReferences({ surfaceStyles: example }, saved));
  assert.throws(() => requireArtworkReferences({ artworkLibrary: {} }, saved), {
    field: "taproot-styles.surfaceStyles.textures.contours.light.art",
    message: /contours\.light\.art.*map/u,
  });
  assert.doesNotThrow(() => requireArtworkReferences({ artworkLibrary: {}, surfaceStyles: {} }, saved));
});

test("surface choices on a columns row or region identify the unsupported attribute", () => {
  for (const region of [false, true]) {
    const column = () => ({ type: "column", content: [{ type: "paragraph", content: [{ type: "text", text: "Test" }] }] });
    const row = { type: "columns", content: [column(), column()] };
    const doc = { type: "doc", content: [{ type: "section", content: [row] }] };
    assert.deepEqual(validateDocument(doc).errors, []);
    (region ? row.content[1] : row).attrs = { surfaceStyle: "paper" };
    const [error] = validateDocument(doc).errors;
    assert.equal(error.path, "Body.content[0].content[0]" + (region ? ".content[1]" : "") + ".attrs.surfaceStyle");
    assert.match(error.message, /surfaceStyle/u);
  }
});

test("surface choices survive on sections and quotes and reject unsupported blocks", () => {
  const quote = { type: "blockquote", attrs: { surfaceStyle: "paper" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Quote" }] }] };
  const section = { type: "section", attrs: { surfaceStyle: "none" }, content: [quote] };
  const doc = { type: "doc", content: [section] };
  assert.deepEqual(validateDocument(doc).errors, []);
  assert.equal(pageAuthoringV3Values(doc).length, 2);
  delete quote.attrs.surfaceStyle;
  assert.equal(pageAuthoringV3Values(doc).length, 1);
  for (const block of [
    { ...quote, attrs: { surfaceStyle: "BAD" } },
    { type: "componentBlock", attrs: { componentType: "spacer", componentData: "{}", surfaceStyle: "paper" } },
  ]) {
    assert.ok(validateDocument({ type: "doc", content: [block] }).errors.some(error => error.path.endsWith("/surfaceStyle")));
  }
});
