import assert from "node:assert/strict";
import test from "node:test";

import {
  FREE_FORM_SECTION_REGISTRY,
  freeFormRootPresentation,
  hasNamedFreeFormSectionContext,
  normalizeFreeFormSectionBackground,
  normalizeFreeFormSectionDecoration,
  sharedThemeContextNames,
  validateFreeFormSectionContexts,
} from "../../src/content/free-form-sections.js";
import { normalizeCtaDecoration } from "../../src/_shared/cta-decoration-paint.js";
import { markdownToProseMirror } from "../../src/content/markdown.js";
import { validateDocument } from "../../src/content/validate-document.js";
import { CONTENT_LIMITS } from "../../src/content/vocabulary.js";
import { declaredEncodedThemeContextNames, declaredThemeContextNames } from "../../src/_shared/theme-contexts.js";
import { TEMPLATE_FREE_FORM, wireTemplate, workspaceDocumentFromPage } from "../../src/typed-pages.js";
import { convertWorkspacePageSource } from "../../src/verbs/pages-push.js";
import { PAGE_SOURCE_FORMAT_PROSEMIRROR } from "../../src/workspace.js";
import contextVectors from "../fixtures/_shared/theme-context-vectors.json" with { type: "json" };

const IMAGE_ID = "3f1c2b4a-5d6e-4f70-8a91-b2c3d4e5f607";
const processedImage = (overrides = {}) => {
  const src = overrides.src ?? "https://cdn.example.test/starburst.webp";
  return {
    imageId: IMAGE_ID,
    src,
    urls: [{ minWidth: 640, url: src, type: "image/webp" }],
    width: 1200,
    height: 1200,
    alt: "",
    ...overrides,
  };
};

test("the registry classifies flow and root-band components declaratively", () => {
  assert.equal(freeFormRootPresentation({ type: "paragraph" }).measure, "prose");
  assert.equal(freeFormRootPresentation({ type: "horizontalRule" }).measure, "wide");
  assert.equal(
    freeFormRootPresentation({ type: "componentBlock", attrs: { componentType: "hero-section" } }).rootPlacement,
    "flow",
  );
  assert.equal(
    freeFormRootPresentation({ type: "componentBlock", attrs: { componentType: "card-grid" } }).rootPlacement,
    "flow",
  );
  assert.equal(freeFormRootPresentation({ type: "componentBlock", attrs: { componentType: "unknown" } }), undefined);
  assert.ok(Object.isFrozen(FREE_FORM_SECTION_REGISTRY));
  assert.ok(Object.isFrozen(FREE_FORM_SECTION_REGISTRY.section.attrs));
});

test("theme context alternatives are the sorted intersection of light and dark themes", () => {
  assert.deepEqual(
    sharedThemeContextNames(
      { contexts: { zebra: {}, inverted: {}, lightOnly: {} } },
      { contexts: { inverted: {}, zebra: {}, darkOnly: {} } },
    ),
    ["inverted", "zebra"],
  );
  assert.deepEqual(sharedThemeContextNames({}, { contexts: { inverted: {} } }), []);
});

test("decoration normalization preserves the processed-image delivery shape and applies registry defaults", () => {
  const result = normalizeFreeFormSectionDecoration({ image: processedImage() });

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.decoration, {
    image: processedImage(),
    anchor: "center",
    inlineOffsetPercent: 0,
    blockOffsetPercent: 0,
    inlineSizePercent: 40,
    opacity: 0.12,
    tint: "heading",
  });
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.decoration));
  assert.ok(Object.isFrozen(result.decoration.image));
  assert.ok(Object.isFrozen(result.decoration.image.urls));
});

test("decoration normalization keeps a height size without adding a width size", () => {
  const result = normalizeFreeFormSectionDecoration({ image: processedImage(), blockSizePercent: 115 });

  assert.deepEqual(result.errors, []);
  assert.equal(result.decoration.blockSizePercent, 115);
  assert.equal(Object.hasOwn(result.decoration, "inlineSizePercent"), false);
});

test("decoration normalization leaves a decoration with neither size at the width default only", () => {
  const { decoration } = normalizeFreeFormSectionDecoration({ image: processedImage() });

  assert.equal(decoration.inlineSizePercent, 40);
  assert.equal(Object.hasOwn(decoration, "blockSizePercent"), false);
});

test("decoration normalization fills no size for a tile and keeps repeat", () => {
  const result = normalizeFreeFormSectionDecoration({ image: processedImage(), repeat: "repeat" });

  assert.deepEqual(result.errors, []);
  assert.equal(result.decoration.repeat, "repeat");
  assert.equal(Object.hasOwn(result.decoration, "inlineSizePercent"), false);
  assert.equal(Object.hasOwn(result.decoration, "blockSizePercent"), false);
  assert.equal(result.decoration.anchor, "center");
});

test("decoration normalization leaves repeat absent unless an author sets it", () => {
  assert.equal(Object.hasOwn(normalizeFreeFormSectionDecoration({ image: processedImage() }).decoration, "repeat"), false);
  // A one-axis tile keeps its keyword and takes a size like any decoration (TR01421).
  for (const [repeat, size] of [["repeat-x", { blockSizePercent: 115 }], ["repeat-y", { inlineSizePercent: 40 }]]) {
    const axis = normalizeFreeFormSectionDecoration({ image: processedImage(), repeat, ...size });
    assert.deepEqual(axis.errors, []);
    assert.equal(axis.decoration.repeat, repeat);
  }
  // The earlier boolean is replaced by keywords, and the refusal names them.
  for (const repeat of [true, false]) {
    const refused = normalizeFreeFormSectionDecoration({ image: processedImage(), repeat });
    assert.deepEqual(refused.errors.map((error) => error.path), ["/attrs/decoration/repeat"]);
    assert.match(refused.errors[0].message, /"repeat", "repeat-x", "repeat-y"/u);
  }
});

test("natural section decoration keeps the tile's original sizing on each repeat axis", () => {
  for (const repeat of ["repeat", "repeat-x", "repeat-y"]) {
    const { decoration, errors } = normalizeFreeFormSectionDecoration({ image: processedImage(), repeat, sizeMode: "natural" });
    assert.deepEqual(errors, []);
    assert.equal(decoration.repeat, repeat);
    assert.equal(decoration.sizeMode, "natural");
    assert.equal(Object.hasOwn(decoration, "inlineSizePercent"), false);
    assert.equal(Object.hasOwn(decoration, "blockSizePercent"), false);
  }

  const legacy = normalizeFreeFormSectionDecoration({ image: processedImage(), repeat: "repeat-x" }).decoration;
  assert.equal(Object.hasOwn(legacy, "sizeMode"), false);
  assert.equal(legacy.inlineSizePercent, 40);
});

test("natural sizing refuses missing repeat, unknown modes and each percentage", () => {
  const cases = [
    [{ sizeMode: "natural" }, "sizeMode"],
    [{ sizeMode: "auto", repeat: "repeat-x" }, "sizeMode"],
    [{ sizeMode: null, repeat: "repeat-y" }, "sizeMode"],
    [{ sizeMode: "natural", repeat: "repeat-x", inlineSizePercent: 40 }, "inlineSizePercent"],
    [{ sizeMode: "natural", repeat: "repeat-y", blockSizePercent: 115 }, "blockSizePercent"],
  ];
  for (const [fields, invalid] of cases) {
    const result = normalizeFreeFormSectionDecoration({ image: processedImage(), ...fields });
    assert.equal(result.decoration, undefined);
    assert.deepEqual(result.errors.map((error) => [error.code, error.path]), [
      ["content.attr_invalid", `/attrs/decoration/${invalid}`],
    ]);
  }
});

test("natural section sizing does not join the CTA decoration vocabulary", () => {
  const art = { image: processedImage(), repeat: "repeat-x" };
  assert.deepEqual(normalizeCtaDecoration(art).issues, []);
  assert.deepEqual(normalizeCtaDecoration({ ...art, sizeMode: "natural" }).issues.map((issue) => issue.path), [
    "/decoration/sizeMode",
  ]);
});

const markdownSection = (attrs) => `:::section ${JSON.stringify(attrs)}\nBody\n:::`;

test("Markdown and raw .pm.json retain natural tiles, explicit border widths and omission", async () => {
  const tile = { width: 200, height: 1400, alt: "" };
  const attrs = [
    { borderBlockStartWidth: 0, decoration: { image: "media/graph-paper.webp", repeat: "repeat-x", sizeMode: "natural" } },
    { borderBlockStartWidth: 6 },
    {},
  ];
  const { doc } = await markdownToProseMirror(attrs.map(markdownSection).join("\n\n"), {
    resolveImage(reference) {
      assert.equal(reference, "media/graph-paper.webp");
      return { imageId: IMAGE_ID, ...tile };
    },
  });
  const [zero, six, omitted] = doc.content.map((section) => section.attrs);
  assert.equal(zero.borderBlockStartWidth, 0);
  assert.equal(six.borderBlockStartWidth, 6);
  assert.equal(Object.hasOwn(omitted, "borderBlockStartWidth"), false);
  assert.equal(zero.decoration.sizeMode, "natural");
  assert.equal(Object.hasOwn(zero.decoration, "inlineSizePercent"), false);
  assert.deepEqual(zero.decoration.image, { imageId: IMAGE_ID, src: "", urls: [], ...tile });

  const template = wireTemplate(doc);
  const pulled = workspaceDocumentFromPage({ template });
  const pushed = await convertWorkspacePageSource({
    source: {
      sourceFormat: PAGE_SOURCE_FORMAT_PROSEMIRROR,
      template: TEMPLATE_FREE_FORM,
      file: "pages/section.pm.json",
      text: JSON.stringify(pulled),
    },
  });
  assert.deepEqual(validateDocument(pushed).errors, []);
  assert.deepEqual(wireTemplate(pushed), template);
});

test("Markdown and raw ProseMirror reject invalid explicit top border widths", async () => {
  for (const borderBlockStartWidth of [-1, 1.5, 21, "6", null]) {
    const attrs = { borderBlockStartWidth };
    await assert.rejects(
      markdownToProseMirror(markdownSection(attrs), { resolveImage() {} }),
      { code: "content.attr_invalid", field: "/attrs/borderBlockStartWidth" },
    );

    const raw = { type: "doc", content: [{ type: "section", attrs, content: [{ type: "paragraph" }] }] };
    assert.ok(validateDocument(raw).errors.some(({ code, path }) =>
      code === "content.attr_invalid" && path === "/content/0/attrs/borderBlockStartWidth"
    ));
  }
});

test("decoration normalization refuses an authored size beside repeat, naming each size", () => {
  for (const size of [{ inlineSizePercent: 40 }, { blockSizePercent: 115 }]) {
    const [name] = Object.keys(size);
    const result = normalizeFreeFormSectionDecoration({ image: processedImage(), repeat: "repeat", ...size });

    assert.equal(result.decoration, undefined);
    assert.deepEqual(result.errors.map((error) => [error.code, error.path]), [
      ["content.attr_invalid", `/attrs/decoration/${name}`],
    ]);
  }
  const both = normalizeFreeFormSectionDecoration({
    image: processedImage(),
    repeat: "repeat",
    inlineSizePercent: 40,
    blockSizePercent: 115,
  });
  assert.deepEqual(both.errors.map((error) => error.path), [
    "/attrs/decoration/inlineSizePercent",
    "/attrs/decoration/blockSizePercent",
  ]);
});

test("decoration normalization reports one conflict when both sizes are set", () => {
  const result = normalizeFreeFormSectionDecoration({
    image: processedImage(),
    inlineSizePercent: 40,
    blockSizePercent: 115,
  });

  assert.equal(result.decoration, undefined);
  assert.deepEqual(result.errors.map((error) => [error.code, error.path]), [
    ["content.attr_invalid", "/attrs/decoration/blockSizePercent"],
  ]);
});

test("decoration normalization derives every enum, bound, and tint token from the registry", () => {
  const decoration = FREE_FORM_SECTION_REGISTRY.section.attrs.decoration;
  assert.equal(decoration.closed, true);
  assert.deepEqual(decoration.fields.anchor.values, [
    "top-start",
    "top-end",
    "bottom-start",
    "bottom-end",
    "center",
  ]);
  assert.deepEqual(
    Object.fromEntries(Object.entries(decoration.fields).filter(([, field]) => field.minimum !== undefined).map(
      ([name, field]) => [name, [field.minimum, field.maximum, field.default]],
    )),
    {
      inlineOffsetPercent: [-50, 50, 0],
      blockOffsetPercent: [-50, 50, 0],
      inlineSizePercent: [10, 100, 40],
      blockSizePercent: [10, 200, undefined],
      opacity: [0, 1, 0.12],
    },
  );
  assert.deepEqual(decoration.fields.tint.tokenByValue, {
    accent: "--esp-color-link",
    heading: "--esp-color-headings",
    text: "--esp-color-text",
    action: "--esp-color-action-background",
    border: "--esp-color-border",
  });
});

test("background normalization preserves both processed images and applies canonical defaults", () => {
  const portrait = processedImage({
    imageId: "9a8b7c6d-5e4f-4321-a098-76543210fedc",
    src: "https://cdn.example.test/portrait.webp",
  });
  const result = normalizeFreeFormSectionBackground({
    image: processedImage(),
    portraitImage: portrait,
    focus: { x: 0.6 },
    portraitFocus: { y: 0.25 },
  });

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.background, {
    image: processedImage(),
    portraitImage: portrait,
    focus: { x: 0.6, y: 0.5 },
    portraitFocus: { x: 0.5, y: 0.25 },
    scrimStrength: "medium",
  });
  assert.ok(Object.isFrozen(result.background));
  assert.ok(Object.isFrozen(result.background.image));
  assert.ok(Object.isFrozen(result.background.portraitImage));
  assert.ok(Object.isFrozen(result.background.focus));
  assert.ok(Object.isFrozen(result.background.portraitFocus));

  assert.deepEqual(normalizeFreeFormSectionBackground({ image: processedImage() }).background, {
    image: processedImage(),
    portraitImage: null,
    focus: { x: 0.5, y: 0.5 },
    portraitFocus: null,
    scrimStrength: "medium",
  });
});

test("background validation is closed and validates both image paths, both focal points, and scrim", async (context) => {
  const cases = [
    ["background scalar", "photo", "content.attr_invalid", "/attrs/background"],
    ["unknown field", { image: processedImage(), overlay: 0.5 }, "content.attr_unknown", "/attrs/background/overlay"],
    ["missing image", {}, "content.image_keys", "/attrs/background/image"],
    [
      "landscape delivery",
      { image: processedImage({ src: "http://cdn.example.test/photo.webp" }) },
      "content.attr_invalid",
      "/attrs/background/image/src",
    ],
    [
      "portrait delivery",
      { image: processedImage(), portraitImage: processedImage({ urls: [{ minWidth: 640, url: "//bad.test" }] }) },
      "content.attr_invalid",
      "/attrs/background/portraitImage/urls/0/url",
    ],
    [
      "candidate lower bound",
      { image: processedImage({ urls: [] }) },
      "content.attr_invalid",
      "/attrs/background/image/urls",
    ],
    [
      "candidate upper bound",
      { image: processedImage({
        urls: Array.from({ length: 6 }, (_, index) => ({
          minWidth: index + 1,
          url: "https://cdn.example.test/starburst.webp",
          type: "image/webp",
        })),
      }) },
      "content.attr_invalid",
      "/attrs/background/image/urls",
    ],
    [
      "candidate width",
      { image: processedImage({ urls: [{ minWidth: 640.5, url: "https://cdn.example.test/starburst.webp" }] }) },
      "content.attr_invalid",
      "/attrs/background/image/urls/0/minWidth",
    ],
    [
      "candidate type",
      { image: processedImage({ urls: [{ minWidth: 640, url: "https://cdn.example.test/starburst.webp", type: "image/png" }] }) },
      "content.attr_invalid",
      "/attrs/background/image/urls/0/type",
    ],
    [
      "primary candidate mismatch",
      { image: processedImage({ urls: [{ minWidth: 640, url: "https://cdn.example.test/other.webp" }] }) },
      "content.attr_invalid",
      "/attrs/background/image/src",
    ],
    ["focus x", { image: processedImage(), focus: { x: -0.1 } }, "content.attr_invalid", "/attrs/background/focus/x"],
    [
      "portrait focus y",
      { image: processedImage(), portraitFocus: { y: 1.1 } },
      "content.attr_invalid",
      "/attrs/background/portraitFocus/y",
    ],
    [
      "focus field",
      { image: processedImage(), focus: { x: 0.5, y: 0.5, z: 0 } },
      "content.attr_unknown",
      "/attrs/background/focus/z",
    ],
    [
      "scrim",
      { image: processedImage(), scrimStrength: "opaque" },
      "content.attr_invalid",
      "/attrs/background/scrimStrength",
    ],
  ];

  for (const [name, value, code, path] of cases) {
    await context.test(name, () => {
      const result = normalizeFreeFormSectionBackground(value);
      assert.equal(result.background, undefined);
      assert.ok(result.errors.some((error) => error.code === code && error.path === path), JSON.stringify(result.errors));
    });
  }
});

test("the registry is the source of truth for bounded section scrim opacity", () => {
  const scrim = FREE_FORM_SECTION_REGISTRY.section.attrs.background.fields.scrimStrength;
  assert.deepEqual(scrim.values, ["none", "soft", "medium", "strong"]);
  assert.equal(scrim.default, "medium");
  assert.deepEqual(scrim.opacityByValue, { none: 0, soft: 0.28, medium: 0.48, strong: 0.68 });
});

test("decoration validation reports closed-shape, range, type, and delivery failures at stable paths", async (context) => {
  const cases = [
    ["decoration scalar", "not-an-object", "content.attr_invalid", "/attrs/decoration"],
    ["unknown decoration field", { image: processedImage(), color: "red" }, "content.attr_unknown", "/attrs/decoration/color"],
    ["missing image", {}, "content.image_keys", "/attrs/decoration/image"],
    [
      "unknown image field",
      { image: processedImage({ svg: "<svg/>" }) },
      "content.attr_unknown",
      "/attrs/decoration/image/svg",
    ],
    [
      "missing delivery key",
      { image: { imageId: IMAGE_ID, src: "https://cdn.example.test/starburst.webp" } },
      "content.image_keys",
      "/attrs/decoration/image/urls",
    ],
    ["missing primary delivery", { image: processedImage({ src: "" }) }, "content.image_keys", "/attrs/decoration/image/src"],
    [
      "insecure primary delivery",
      { image: processedImage({ src: "http://cdn.example.test/starburst.webp" }) },
      "content.attr_invalid",
      "/attrs/decoration/image/src",
    ],
    [
      "protocol-relative responsive delivery",
      { image: processedImage({ urls: [{ minWidth: 640, url: "//evil.example/starburst.webp" }] }) },
      "content.attr_invalid",
      "/attrs/decoration/image/urls/0/url",
    ],
    [
      "responsive delivery key",
      { image: processedImage({ urls: [{ minWidth: 640, url: "/starburst.webp", css: "url(x)" }] }) },
      "content.attr_unknown",
      "/attrs/decoration/image/urls/0/css",
    ],
    [
      "responsive candidate count",
      { image: processedImage({ urls: [] }) },
      "content.attr_invalid",
      "/attrs/decoration/image/urls",
    ],
    [
      "primary candidate mismatch",
      { image: processedImage({ urls: [{ minWidth: 640, url: "/other.webp", type: "image/webp" }] }) },
      "content.attr_invalid",
      "/attrs/decoration/image/src",
    ],
    ["anchor", { image: processedImage(), anchor: "top" }, "content.attr_invalid", "/attrs/decoration/anchor"],
    [
      "offset range",
      { image: processedImage(), inlineOffsetPercent: -51 },
      "content.attr_invalid",
      "/attrs/decoration/inlineOffsetPercent",
    ],
    [
      "integer size",
      { image: processedImage(), inlineSizePercent: 10.5 },
      "content.attr_invalid",
      "/attrs/decoration/inlineSizePercent",
    ],
    [
      "height size range",
      { image: processedImage(), blockSizePercent: 201 },
      "content.attr_invalid",
      "/attrs/decoration/blockSizePercent",
    ],
    [
      "integer height size",
      { image: processedImage(), blockSizePercent: 115.5 },
      "content.attr_invalid",
      "/attrs/decoration/blockSizePercent",
    ],
    [
      "numeric height size",
      { image: processedImage(), blockSizePercent: "115" },
      "content.attr_invalid",
      "/attrs/decoration/blockSizePercent",
    ],
    [
      "one size at a time",
      { image: processedImage(), inlineSizePercent: 40, blockSizePercent: 115 },
      "content.attr_invalid",
      "/attrs/decoration/blockSizePercent",
    ],
    ["keyword repeat", { image: processedImage(), repeat: "yes" }, "content.attr_invalid", "/attrs/decoration/repeat"],
    ["finite opacity", { image: processedImage(), opacity: Number.NaN }, "content.attr_invalid", "/attrs/decoration/opacity"],
    ["semantic tint", { image: processedImage(), tint: "--esp-color-link" }, "content.attr_invalid", "/attrs/decoration/tint"],
  ];

  for (const [name, value, code, path] of cases) {
    await context.test(name, () => {
      const result = normalizeFreeFormSectionDecoration(value);
      assert.equal(result.decoration, undefined);
      assert.ok(result.errors.some((error) => error.code === code && error.path === path), JSON.stringify(result.errors));
    });
  }
});

test("named-context detection distinguishes root flow from a staged theme dependency", () => {
  assert.equal(hasNamedFreeFormSectionContext({
    type: "doc",
    content: [{ type: "paragraph" }, { type: "section", attrs: { context: null }, content: [] }],
  }), false);
  assert.equal(hasNamedFreeFormSectionContext({
    type: "doc",
    content: [{ type: "section", attrs: { context: "inverted" }, content: [{ type: "paragraph" }] }],
  }), true);
});

test("explicit context validation reports every invalid value with sorted alternatives", () => {
  const result = validateFreeFormSectionContexts({
    type: "doc",
    content: [
      { type: "section", attrs: { context: "zebra" }, content: [{ type: "paragraph" }] },
      { type: "section", content: [{ type: "paragraph" }] },
      { type: "section", attrs: { context: "missing" }, content: [{ type: "paragraph" }] },
    ],
  }, ["zebra", "alpha"]);

  assert.deepEqual(result.errors.map((error) => [error.code, error.path]), [[
    "content.section_context_unknown",
    "/content/2/attrs/context",
  ]]);
  assert.match(result.errors[0].message, /'missing'/u);
  assert.match(result.errors[0].message, /alpha, zebra/u);
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.errors));
});

test("context diagnostics stop traversing at the document error bound", () => {
  const bomb = {};
  Object.defineProperty(bomb, "type", {
    get() {
      throw new Error("validation traversed past the diagnostic bound");
    },
  });
  const sections = Array.from({ length: CONTENT_LIMITS.documentErrors }, (_, index) => ({
    type: "section",
    attrs: { context: `missing${index}` },
    content: [{ type: "paragraph" }],
  }));

  const result = validateFreeFormSectionContexts({ type: "doc", content: [...sections, bomb] }, []);

  assert.equal(result.errors.length, CONTENT_LIMITS.documentErrors);
});

test("a section image converted from a media path is accepted unfilled, and only as the exact pair", () => {
  const imageId = "3f1c2b4a-5d6e-4f70-8a91-b2c3d4e5f607";
  const url = "https://static.example.test/site/img/class-640.webp";
  const unfilled = { imageId, src: "", urls: [], width: 1920, height: 1080, alt: "" };
  const halfFilled = [
    { ...unfilled, urls: [{ minWidth: 640, url }] },
    { ...unfilled, src: url },
  ];

  assert.deepEqual(normalizeFreeFormSectionBackground({ image: unfilled, portraitImage: unfilled }).errors, []);
  assert.deepEqual(normalizeFreeFormSectionDecoration({ image: unfilled }).errors, []);
  for (const image of halfFilled) {
    assert.notDeepEqual(normalizeFreeFormSectionBackground({ image }).errors, []);
    assert.notDeepEqual(normalizeFreeFormSectionBackground({ image: unfilled, portraitImage: image }).errors, []);
    assert.notDeepEqual(normalizeFreeFormSectionDecoration({ image }).errors, []);
  }
});


test("all section image positions retain authored modes and valid readonly hydration until workspace projection", () => {
  const cases = [
    value => normalizeFreeFormSectionBackground({ image: value }),
    value => normalizeFreeFormSectionBackground({ image: processedImage(), portraitImage: value }),
    value => normalizeFreeFormSectionDecoration({ image: value }),
  ];
  const selected = [result => result.background?.image, result => result.background?.portraitImage, result => result.decoration?.image];
  const input = { ...processedImage(), alt: "Contextual text", descriptionMode: "custom",
    defaultDescription: "Library text", descriptionRevision: "8" };
  cases.forEach((normalize, index) => {
    const result = normalize(input);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(selected[index](result), input);
    const refused = normalize({ ...input, descriptionMode: "invalid" });
    assert.ok(refused.errors.some(error => error.path.endsWith("/descriptionMode") && error.code === "content.attr_invalid"));
  });
});



test("section and surface context names share the cross-runtime declaration vectors", async context => {
  for (const vector of contextVectors.vectors) {
    await context.test(vector.name, () => {
      const marked = vector.encoding === "utf8-bom" || vector.encoding === "ascii-bom";
      const encoded = vector.encoding === "invalid-base64" ? vector.json : Buffer.concat([
        ...(marked ? [Buffer.from([0xef, 0xbb, 0xbf])] : []),
        Buffer.from(vector.json, vector.encoding === "ascii" || vector.encoding === "ascii-bom" ? "ascii" : "utf8"),
      ]).toString("base64");
      assert.deepEqual(declaredEncodedThemeContextNames(encoded), vector.declared);
      let theme;
      try {
        theme = JSON.parse(vector.json);
      } catch {
        return;
      }
      const expected = vector.declaredObject
        ?? (vector.encoding === "ascii-bom" || vector.encoding === "utf8" ? ["charcoal"] : vector.declared);
      assert.deepEqual(declaredThemeContextNames(theme), expected);
      assert.deepEqual(sharedThemeContextNames(theme, theme), expected);
    });
  }
});

test("a call to action's context is checked like a section's (TR01413)", () => {
  const cta = (context) => ({
    type: "componentBlock",
    attrs: { componentType: "cta", componentData: JSON.stringify({ heading: "Go", context }) },
  });
  const document = { type: "doc", content: [cta("promo"), cta("lightOnly")] };

  assert.equal(hasNamedFreeFormSectionContext({ type: "doc", content: [cta(undefined)] }), false);
  assert.equal(hasNamedFreeFormSectionContext(document), true);
  const { errors } = validateFreeFormSectionContexts(document, ["promo"]);
  assert.deepEqual(errors.map((error) => [error.code, error.path]), [[
    "content.section_context_unknown",
    "/content/1/attrs/componentData",
  ]]);
  assert.match(errors[0].message, /'lightOnly'/u);
});
