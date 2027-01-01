import registry from "../../src/_shared/free-form-section-registry.json" with { type: "json" };
import { BUILT_IN_IMAGE_TEXTURES } from "@taprootio/espalier/shared/image-texture-registry";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import {
  canonicalizeComponentData,
  COMPONENT_SHAPES,
  COMPONENT_TYPES,
  expandComponentAuthoringShorthand,
  getComponentDefinition,
  getComponentPropertyReference,
  mapComponentImages,
} from "../../src/content/components.js";
import { markdownToProseMirror } from "../../src/content/markdown.js";
import { validateDocument } from "../../src/content/validate-document.js";
import {
  CONTENT_ERROR_CODES,
  CONTENT_LIMITS,
  MARK_TYPES,
  NODE_TYPES,
} from "../../src/content/vocabulary.js";
import { ARTWORK_COLOR_TOKENS, ARTWORK_USE_KEYS } from "../../src/_shared/artwork.js";
import {
  formatReferenceResult,
  getComponentReference,
  getDesignBlueprint,
  getPageTypeReference,
  getSectionsReference,
  getThemeReference,
  getWorkflowReference,
  listComponentTypeReferences,
  listDesignBlueprints,
  listPageTypeReferences,
  DESIGN_TYPES,
  PAGE_TYPES,
  REFERENCE_VERSION,
} from "../../src/reference-help.js";
import {
  FIXTURE_CONTRACT_VERSION,
  FIXTURE_MANIFEST_FILE_NAME,
  FIXTURE_REQUIRED_ROOT_FIELDS,
  shippedFixtureDirectory,
} from "../../src/fixture-contract.js";
import { SETTINGS_GROUPS } from "../../src/settings-catalog.js";
import { LIMITS, STAGING_REVIEW_SESSION_NOTE } from "../../src/constants.js";
import { getSettingsReference } from "../../src/setting-reference.js";
import { getTypedPageReference, LEGAL_PLATFORM_LINK_GUIDANCE } from "../../src/typed-page-reference.js";
import { MANIFEST_VERSION } from "../../src/workspace.js";
import { FREE_FORM_SECTION_REGISTRY } from "../../src/content/free-form-sections.js";

function componentDocument(componentType, data) {
  return {
    type: "doc",
    content: [{
      type: "componentBlock",
      attrs: { componentType, componentData: JSON.stringify(data) },
    }],
  };
}

test("the free-form and component indexes are derived from the executable registries", () => {
  assert.equal(REFERENCE_VERSION, 133);
  assert.deepEqual(PAGE_TYPES, ["free-form", "article", "recipe", "album", "place-review", "generated", "legal"]);
  assert.deepEqual(listPageTypeReferences().map((page) => page.type), PAGE_TYPES);

  const componentTypes = listComponentTypeReferences().map((component) => component.type);
  assert.deepEqual(componentTypes, COMPONENT_TYPES);
  assert.deepEqual(getPageTypeReference("free-form").components.map((component) => component.type), COMPONENT_TYPES);
  assert.equal(getPageTypeReference("poem"), undefined);
  assert.equal(getComponentReference("hero"), undefined);
});

test("redirect help distinguishes a folder move from the automatic page redirect", () => {
  const output = getWorkflowReference("redirects").details.join("\n");
  assert.match(output, /add the old folder redirect yourself/iu);
  assert.match(output, /staging previews the page's automatic redirect/iu);
  assert.match(output, /production promotion makes it live and records its path history/iu);
  assert.match(output, /redirects\.waitingForMove/u);
});

test("every design blueprint is structured, discoverable, and references executable authoring controls", () => {
  const summaries = listDesignBlueprints();
  assert.deepEqual(summaries.map((design) => design.type), DESIGN_TYPES);

  for (const type of DESIGN_TYPES) {
    const design = getDesignBlueprint(type);
    assert.equal(design.type, type);
    assert.ok(design.representativePages.length >= 4);
    assert.ok(design.recipes.length >= 2);
    assert.ok(design.accessibilityCautions.length >= 2);
    assert.match(design.integrationBoundaries, /does not|includes no|offers no/u);

    for (const recipe of design.recipes) {
      assert.ok(FREE_FORM_SECTION_REGISTRY.section.attrs.entrance.values.includes(recipe.section.entrance));
      assert.ok(
        FREE_FORM_SECTION_REGISTRY.section.attrs.entranceStagger.values.includes(recipe.section.entranceStagger),
      );
      for (const component of recipe.components) {
        const reference = getComponentReference(component.type);
        assert.ok(reference, `${type} references known component ${component.type}`);
        const propertyNames = new Set(reference.properties.map((property) => property.name));
        for (const propertyName of Object.keys(component.properties)) {
          assert.ok(propertyNames.has(propertyName), `${type}.${component.type}.${propertyName} is executable`);
        }
        assert.deepEqual(
          validateDocument(componentDocument(component.type, {
            ...reference.editorInitialData,
            ...component.properties,
          })).errors,
          [],
          `${type}.${component.type} recipe validates when applied to its editor defaults`,
        );
      }
    }

    const human = formatReferenceResult({ topic: "design", design });
    assert.match(human, /Site purpose:/u);
    assert.match(human, /Motion ceiling:/u);
    assert.match(human, /Accessibility cautions:/u);
  }
  assert.equal(getDesignBlueprint("award-winning-clone"), undefined);
});

test("CTA component and theme help describe the two schemes, repeat, compact breakpoint and readability scrim", () => {
  const artwork = getComponentReference("cta").properties.find((property) => property.name === "decoration");
  assert.equal(artwork.schema.additionalProperties, false);
  assert.match(artwork.schema.description, /Omit darkImage to use image in both schemes at wide widths/u);
  assert.match(artwork.schema.description, /Dark uses compactDarkImage, compactImage, darkImage, then image/u);
  assert.match(artwork.schema.description, /natural-size tile/u);
  assert.match(artwork.schema.properties.find((property) => property.name === "hideAtCompact").schema.description, /768px/u);
  assert.ok(getThemeReference().workflow.some((step) =>
    /scrim uses the panel's effective background.*full panel/u.test(step)));
  assert.match(artwork.schema.description, /scrimEnabled false.*true to mute the full panel/u);
  assert.match(artwork.schema.description, /legacy artScrim 0 is off.*Explicit true uses 0.65/u);
});

test("every component reference exposes its validator schema and validates its editor initial data and examples", async (context) => {
  for (const componentType of COMPONENT_TYPES) {
    await context.test(componentType, async () => {
      const definition = getComponentDefinition(componentType);
      const reference = getComponentReference(componentType);
      const properties = getComponentPropertyReference(componentType);

      assert.deepEqual(reference.properties, properties);
      assert.equal(reference.additionalProperties, false);
      assert.deepEqual(properties.map((property) => property.name), Object.keys(COMPONENT_SHAPES[componentType]));
      assert.equal(reference.componentDataMaxUtf8Bytes, CONTENT_LIMITS.componentDataBytes);
      assert.deepEqual(reference.editorInitialData, definition.defaultData);
      assert.deepEqual(reference.example, definition.example);
      assert.ok(reference.accessibility.length > 0);

      // A component whose required field names a library item (a video) starts
      // without one: the editor offers a choice instead of a placeholder, so its
      // initial data is incomplete in exactly that field and no other.
      const requiredWithoutDefault = Object.entries(COMPONENT_SHAPES[componentType])
        .filter(([name, spec]) => spec.required && !Object.hasOwn(definition.defaultData, name))
        .map(([name]) => `/content/0/attrs/componentData/${name}`);
      assert.deepEqual(
        validateDocument(componentDocument(componentType, reference.editorInitialData)).errors.map((error) => error.path),
        requiredWithoutDefault,
      );
      assert.deepEqual(validateDocument(componentDocument(componentType, reference.example)).errors, []);
      assert.deepEqual(
        validateDocument({ type: "doc", content: [reference.componentBlockExample] }).errors,
        [],
      );
      // The Markdown example names images by media path; each resolves to the
      // stored record with delivery URLs left for the server to fill.
      const requested = [];
      const converted = await markdownToProseMirror(reference.markdownExample, {
        resolveImage: async (mediaPath) => {
          requested.push(mediaPath);
          return LIBRARY_IMAGE;
        },
      });
      const stored = { ...LIBRARY_IMAGE, src: "", urls: [] };
      assert.deepEqual(converted.doc.content, [{
        type: "componentBlock",
        attrs: {
          componentType,
          componentData: canonicalizeComponentData(
            componentType,
            mapComponentImages(componentType, reference.example, (value) => (value === null ? null : stored)),
          ),
        },
      }]);
      assert.ok(requested.every((mediaPath) => mediaPath === "media/photo.webp"));
    });
  }
});

const LIBRARY_IMAGE = Object.freeze({
  imageId: "3f1c2b4a-5d6e-4f70-8a91-b2c3d4e5f607",
  src: "https://static.example.test/library.webp",
  urls: [{ minWidth: 640, url: "https://static.example.test/library.webp" }],
  width: 1200,
  height: 800,
  alt: "From the library",
});

test("the free-form reference exposes the production document vocabulary and authoring workflow", () => {
  const page = getPageTypeReference("free-form");
  assert.deepEqual(page.document.nodes, NODE_TYPES);
  assert.deepEqual(page.document.marks, MARK_TYPES);
  assert.deepEqual(page.workspace.formats.map((format) => format.extension), [".md", ".pm.json"]);
  assert.ok(page.workspace.formats.every((format) => Array.isArray(format.metadata)));
  const markdownFormat = page.workspace.formats.find((format) => format.extension === ".md");
  const proseMirrorFormat = page.workspace.formats.find((format) => format.extension === ".pm.json");
  assert.deepEqual(
    markdownFormat.metadata.map((field) => field.name),
    ["title", "path", "description", "author", "publishAt", "displayAuthor", "structuredDataPerson", "shareImage", "structuredData", "template"],
  );
  assert.deepEqual(proseMirrorFormat.metadata, []);
  assert.equal(
    proseMirrorFormat.metadataSource,
    "Read page metadata from .taproot-site-manifest.json at the workspace root. "
      + "publishAt, displayAuthor, structuredDataPerson: pages meta set <path> --publish-at/--display-author/--structured-data-person. "
      + "A share image is the manifest entry's shareImageId: pages meta set <path> --share-image <imageId>. "
      + "For JSON-LD overrides add structuredData to the ProseMirror root beside type and content. See 'taproot-site help structured-data'.",
  );
  const metadata = Object.fromEntries(markdownFormat.metadata.map((field) => [field.name, field]));
  assert.deepEqual(metadata.description, {
    name: "description",
    type: "string",
    requiredForNew: false,
    inheritedForTracked: true,
    defaultForNew: "",
  });
  assert.equal(page.layout, undefined);
  // TR01420: sections have their own topic, so the page reference no longer carries them.
  assert.equal(Object.hasOwn(page, "sections"), false);
  assert.equal(Object.hasOwn(page.document, "sectionNode"), false);
  assert.match(page.sectionsPointer, /help sections/u);
  const sections = getSectionsReference();
  assert.equal(sections.topLevelOnly, true);
  assert.deepEqual(sections.defaults, {
    context: null,
    contentPadding: "standard",
    surface: "none",
    borderBlockStartWidth: 0,
    entrance: "none",
    entranceStagger: "none",
    background: null,
    decoration: null,
  });
  assert.deepEqual(
    sections.node.attrs.map((attr) => attr.name),
    [...Object.keys(FREE_FORM_SECTION_REGISTRY.section.attrs), "surfaceStyle"],
  );
  assert.deepEqual(
    sections.placementMatrix.map((row) => [row.kind, row.type]),
    [
      ...Object.keys(FREE_FORM_SECTION_REGISTRY.rootNodes).map((type) => ["node", type]),
      ...Object.keys(FREE_FORM_SECTION_REGISTRY.components).map((type) => ["component", type]),
    ],
  );
  assert.equal(
    sections.placementMatrix.find((row) => row.type === "hero-section").rootPlacement,
    "flow",
  );
  assert.equal(sections.placementMatrix.find((row) => row.type === "paragraph").measure, "prose");
  assert.equal(sections.placementMatrix.find((row) => row.type === "table").measure, "wide");
  assert.equal(sections.placementMatrix.find((row) => row.type === "blockquote").measure, "wide");
  assert.equal(sections.placementMatrix.find((row) => row.type === "inlineFacts").measure, "wide");
  assert.equal(sections.background.additionalProperties, false);
  assert.deepEqual(
    sections.background.fields.map((field) => field.name),
    Object.keys(FREE_FORM_SECTION_REGISTRY.section.attrs.background.fields),
  );
  assert.deepEqual(sections.background.defaults, {
    portraitImage: null,
    focus: { x: 0.5, y: 0.5 },
    portraitFocus: null,
    scrimStrength: "medium",
  });
  assert.deepEqual(sections.background.scrimOpacityByValue, {
    none: 0,
    soft: 0.28,
    medium: 0.48,
    strong: 0.68,
  });
  assert.equal(sections.decoration.additionalProperties, false);
  assert.deepEqual(
    sections.decoration.fields.map((field) => field.name),
    Object.keys(FREE_FORM_SECTION_REGISTRY.section.attrs.decoration.fields),
  );
  assert.deepEqual(sections.decoration.tintTokens, {
    accent: "--esp-color-link",
    heading: "--esp-color-headings",
    text: "--esp-color-text",
    action: "--esp-color-action-background",
    border: "--esp-color-border",
  });
  const decorationImage = sections.decoration.fields.find((field) => field.name === "image");
  assert.deepEqual(decorationImage.requiredKeys, ["imageId", "src", "urls"]);
  assert.deepEqual(decorationImage.optionalKeys, [
    "width", "height", "alt", "descriptionMode", "defaultDescription", "descriptionRevision",
  ]);
  assert.deepEqual(decorationImage.responsiveUrls, {
    minItems: 1,
    maxItems: 5,
    itemAdditionalProperties: false,
    fields: [
      { name: "minWidth", type: "integer", required: true, minimum: 1 },
      { name: "url", type: "safe-delivery-url", required: true },
      { name: "type", type: "enum", required: false, values: ["image/webp"] },
    ],
  });
  assert.equal(decorationImage.srcMustMatchUrls, true);
  assert.deepEqual(
    Object.fromEntries(sections.decoration.fields.filter((field) => field.minimum !== undefined).map(
      (field) => [field.name, [field.minimum, field.maximum, field.default]],
    )),
    {
      inlineOffsetPercent: [-50, 50, 0],
      blockOffsetPercent: [-50, 50, 0],
      inlineSizePercent: [10, 100, 40],
      blockSizePercent: [10, 200, undefined],
      opacity: [0, 1, 0.12],
    },
  );
  assert.match(sections.decoration.maskGuidance, /transparent PNG or WebP/u);
  const repeat = sections.decoration.fields.find((field) => field.name === "repeat");
  assert.deepEqual([repeat.type, repeat.required, Object.hasOwn(repeat, "default")], ["enum", false, false]);
  assert.deepEqual(repeat.values, ["repeat", "repeat-x", "repeat-y"]);
  assert.match(sections.decoration.sizeGuidance, /"repeat" tiles both ways at its natural size/u);
  const mode = sections.decoration.fields.find((field) => field.name === "sizeMode");
  assert.deepEqual(mode.values, ["natural"]);
  assert.match(mode.help, /repeat/u);
  const border = sections.node.attrs.find((field) => field.name === "borderBlockStartWidth");
  assert.deepEqual([border.minimum, border.maximum, border.default], [0, 20, 0]);
  assert.match(border.help, /border/iu);
  assert.match(sections.decoration.sizeGuidance, /"repeat-x" and "repeat-y" tile along one axis/u);
  assert.match(sections.decoration.sizeGuidance, /sizeMode to "natural" with no percentage/u);
  assert.match(sections.decoration.opaqueWarning, /opaque rectangle/u);
  assert.match(sections.decoration.markdownExample, /"anchor":"top-end"/u);
  assert.equal(Object.hasOwn(page.document, "rawHtml"), false);
  assert.deepEqual(page.document.integrationFragmentNode, {
    type: "integrationFragment",
    note: "Adopted integration content: preserved or deleted, never authored.",
  });
  assert.equal(
    page.workspace.systemPages,
    "Home and 404 are ordinary editable pages. Taproot seeds both, so they are update-only and their paths are immutable.",
  );
  // TR00622: the one-source rule is a contract an agent authors against, so
  // its error codes and recovery are reference data rather than prose.
  const sourceRule = page.workspace.sourceRule;
  assert.deepEqual(sourceRule.manifestFields, ["file", "sourceFormat", "baseline"]);
  assert.equal(sourceRule.formatChangeError, "pages.path_conflict");
  assert.equal(sourceRule.conflictError, "pages.pull_conflict");
  assert.equal(sourceRule.renamedSourceError, "pages.source_conflict");
  assert.match(sourceRule.internalState, /^\.taproot-site-state\/pages\/<pageId>\.pm\.json/u);
  assert.match(sourceRule.rule, /exactly one authoritative editable source/u);
  assert.match(sourceRule.conflictRecovery, /push the local source|delete the local source/u);
  assert.match(sourceRule.pushSelection, /pages push with no\s+path is the command that reports every authored page/u);

  assert.deepEqual(
    page.workflow.map((step) => step.command),
    [
      "taproot-site pages push",
      "taproot-site approve [page-path...]",
      "taproot-site deploy --staging",
      "taproot-site health --staging",
      "taproot-site deploy --production",
    ],
  );
});

test("section substrate help exposes registry delivery readiness and executable examples", async () => {
  const sections = getSectionsReference();
  const backgroundImages = sections.background.fields.filter((field) => field.type === "processed-image");
  assert.deepEqual(backgroundImages.map((field) => field.name), ["image", "portraitImage"]);

  for (const field of backgroundImages) {
    assert.equal(field.responsiveUrls.minItems, 1);
    assert.equal(field.responsiveUrls.maxItems, 5);
    assert.equal(field.responsiveUrls.itemAdditionalProperties, false);
    assert.deepEqual(field.responsiveUrls.fields, [
      { name: "minWidth", type: "integer", required: true, minimum: 1 },
      { name: "url", type: "safe-delivery-url", required: true },
      { name: "type", type: "enum", required: false, values: ["image/webp"] },
    ]);
    assert.equal(field.srcMustMatchUrls, true);
  }

  for (const markdown of [sections.background.markdownExample, sections.decoration.markdownExample]) {
    const converted = await markdownToProseMirror(markdown, { resolveImage: async () => LIBRARY_IMAGE });
    assert.deepEqual(validateDocument(converted.doc).errors, []);
  }
});

test("table reference help is executable and documents every bound and correction", async () => {
  const page = getPageTypeReference("free-form");
  const tables = page.tables;
  assert.equal(page.document.tableNode, tables);
  assert.deepEqual(tables.nodeTypes, FREE_FORM_SECTION_REGISTRY.table.nodeTypes);
  assert.deepEqual(tables.placement, { root: true, section: true, column: true, measure: "wide" });
  assert.deepEqual(tables.limits, {
    captionScalars: { min: 1, max: 160, unit: "Unicode scalar values", nonWhitespace: true },
    dataRows: { min: 1, max: 100 },
    columns: { min: 2, max: 12, everyRowMatchesHeader: true },
    cellTextScalars: {
      max: 1000,
      unit: "Unicode scalar values across text descendants; marks and hard breaks add zero",
    },
  });
  assert.deepEqual(tables.structure, {
    headerRows: 1,
    headerCellType: "tableHeader",
    dataCellType: "tableCell",
    paragraphChildrenPerCell: 1,
    paragraphAttrsSupported: false,
    inlineNodes: ["text", "hardBreak"],
    marks: MARK_TYPES,
    headerMustContainNonWhitespace: true,
    spansSupported: false,
    unsupportedSpanAttrs: ["colspan", "rowspan", "colwidth"],
  });
  assert.equal(tables.markdown.captionSyntax, "Table: Caption text");
  assert.equal(
    tables.captionGuidance,
    "Use a caption when surrounding prose does not already name the table; omit it when an immediately preceding heading already names the table.",
  );
  assert.equal(tables.markdown.outerPipes, "optional");
  assert.equal(tables.markdown.literalPipeEscape, "\\|");
  assert.equal(tables.markdown.alignment, "rejected");
  assert.equal(tables.markdown.blankLineTerminates, true);
  assert.deepEqual(validateDocument({ type: "doc", content: [tables.examples.proseMirror] }).errors, []);

  for (const example of [tables.examples.rateTable, tables.examples.comparisonTable]) {
    const converted = await markdownToProseMirror(example, {
      resolveImage: async () => {
        throw new Error("table examples must not resolve image references");
      },
    });
    assert.equal(converted.doc.content[0].type, "table");
    assert.deepEqual(validateDocument(converted.doc).errors, []);
  }
  await assert.rejects(
    markdownToProseMirror(tables.examples.rejectedAlignment, {
      resolveImage: async () => {
        throw new Error("table examples must not resolve image references");
      },
    }),
    (error) => error.code === CONTENT_ERROR_CODES.markdownTableAlignment,
  );

  assert.deepEqual(
    tables.corrections.map((entry) => entry.code),
    [
      CONTENT_ERROR_CODES.childNotAllowed,
      CONTENT_ERROR_CODES.attrUnknown,
      CONTENT_ERROR_CODES.tableHeader,
      CONTENT_ERROR_CODES.tableShape,
      CONTENT_ERROR_CODES.tableRagged,
      CONTENT_ERROR_CODES.tableBounds,
      CONTENT_ERROR_CODES.tableCellContent,
      CONTENT_ERROR_CODES.tableSpan,
      CONTENT_ERROR_CODES.markdownTable,
      CONTENT_ERROR_CODES.markdownTableAlignment,
    ],
  );
  assert.ok(tables.corrections.every((entry) => entry.correction.length > 0));
});

test("inline-facts reference is executable and documents the canonical SHY row", async () => {
  const page = getPageTypeReference("free-form");
  const facts = page.inlineFacts;
  assert.equal(page.document.inlineFactsNode, facts);
  assert.equal(facts.nodeType, "inlineFacts");
  assert.deepEqual(facts.placement, { root: true, section: true, column: true, measure: "wide" });
  assert.equal(facts.attrs.items.minItems, 1);
  assert.equal(facts.attrs.items.maxItems, 6);
  assert.equal(facts.attrs.items.itemAdditionalProperties, false);
  assert.deepEqual(facts.attrs.items.itemFieldOrder, ["value", "label", "url"]);
  assert.match(facts.valuePolicy, /LF\/CRLF line breaks/u);
  assert.match(facts.valuePolicy, /literal <br> tags are rejected/u);
  assert.match(facts.urlPolicy, /refuse tel:\/\/ and mailto:\/\/ authority forms/u);
  assert.match(facts.urlPolicy, /non-protocol-relative/u);
  assert.match(facts.urlPolicy, /backslashes, and ASCII controls are rejected/u);
  assert.deepEqual(
    facts.attrs.items.fields.slice(0, 2).map((field) => ({
      name: field.name,
      required: field.required,
      default: field.default,
      minScalars: field.minScalars,
      maxScalars: field.maxScalars,
      nonWhitespace: field.nonWhitespace,
    })),
    [
      { name: "value", required: true, default: undefined, minScalars: 1, maxScalars: 120, nonWhitespace: true },
      { name: "label", required: false, default: null, minScalars: 1, maxScalars: 120, nonWhitespace: true },
    ],
  );
  assert.match(facts.labelPolicy, /^Optional non-whitespace plain text/u);
  assert.match(facts.labelPolicy, /Omit it when the value already names itself/u);
  assert.match(facts.labelPolicy, /An empty string is rejected/u);
  assert.deepEqual(validateDocument({ type: "doc", content: [facts.examples.proseMirror] }).errors, []);
  assert.ok(facts.examples.items.some((item) => item.url?.startsWith("tel:")));
  // The published example must itself demonstrate the standalone fact.
  assert.ok(facts.examples.items.some((item) => item.label === undefined));

  const converted = await markdownToProseMirror(facts.markdown.example, {
    resolveImage: async () => {
      throw new Error("inline-facts examples must not resolve image references");
    },
  });
  assert.deepEqual(converted.doc.content, [facts.examples.proseMirror]);

  const output = formatReferenceResult({ topic: "page", page });
  assert.match(output, /Inline facts:/u);
  assert.match(output, /1 through 6/u);
  assert.match(output, /maximum 120 Unicode scalar values/u);
  assert.match(output, /value +Required non-whitespace plain text/u);
  assert.match(output, /label +Optional non-whitespace plain text/u);
  assert.match(output, /tel: remains a native link/u);
  assert.match(output, /other schemes, backslashes, and ASCII controls are rejected/u);
  assert.match(output, /```inline-facts/u);
  assert.match(output, /\(555\) 013-7788/u);
});

test("plain-text page help reports full-bleed placement for every supported node and component", () => {
  const sections = getSectionsReference();
  const output = formatReferenceResult({ topic: "sections", sections });
  assert.match(output, /attrs\.surfaceStyle/u);
  assert.equal(sections.node.attrs.find(attr => attr.name === "surfaceStyle").availableIn, ".pm.json");
  assert.deepEqual(validateDocument({ type: "doc", content: [sections.pmJsonExample] }).errors, []);
  const placementLines = output.split("\n").filter((line) =>
    sections.placementMatrix.some((row) => line.trimStart().startsWith(`${row.kind}:${row.type}`))
  );

  assert.equal(placementLines.length, sections.placementMatrix.length);
  assert.ok(placementLines.every((line) => /full bleed (?:yes|no)/u.test(line)));
  assert.match(placementLines.find((line) => line.includes("component:hero-section")), /full bleed no/u);
  assert.match(placementLines.find((line) => line.includes("node:paragraph")), /full bleed no/u);
});

test("plain-text free-form help treats home and the 404 as editable system pages", () => {
  const output = formatReferenceResult({ topic: "page", page: getPageTypeReference("free-form") });

  assert.match(output, /System pages: Home and 404 are ordinary editable pages\./u);
  assert.doesNotMatch(output, /read-only|raw-html|Raw HTML/u);
  assert.match(output, /integrationFragment: Adopted integration content: preserved or deleted, never authored\./u);
  assert.match(output, /One source per page:/u);
  assert.match(output, /pages\.pull_conflict/u);
  assert.match(output, /pages\.source_conflict/u);
  assert.match(output, /never discovered as a page source/u);
});

test("plain-text sections help prints background defaults, focal bounds, scrim mapping, and both image paths", () => {
  const output = formatReferenceResult({ topic: "sections", sections: getSectionsReference() });

  assert.match(output, /Section photo background \(closed object\):/u);
  assert.match(output, /image\s+media path in Markdown; processed-image in \.pm\.json; required/u);
  assert.match(
    output,
    /portraitImage\s+media path \| null in Markdown; processed-image \| null in \.pm\.json; default null/u,
  );
  assert.match(output, /responsive candidates 1 through 5/u);
  assert.match(output, /minWidth positive integer/u);
  assert.match(output, /optional type "image\/webp"/u);
  assert.match(output, /src must match one candidate/u);
  assert.match(output, /focus[\s\S]+x[^\n]+bounds 0 through 1/u);
  assert.match(output, /portraitFocus[\s\S]+y[^\n]+bounds 0 through 1/u);
  assert.match(output, /scrimStrength[^\n]+"none" \| "soft" \| "medium" \| "strong"; default "medium"/u);
  assert.match(output, /none\s+0\n\s+soft\s+0\.28\n\s+medium\s+0\.48\n\s+strong\s+0\.68/u);
  assert.match(output, /Responsive background example:/u);
  assert.match(output, /"portraitImage"/u);
  assert.match(output, /"portraitFocus"/u);
});

test("plain-text sections help prints decoration bounds, tint mapping, and alpha-mask guidance", () => {
  const output = formatReferenceResult({ topic: "sections", sections: getSectionsReference() });

  assert.match(output, /Section decoration \(closed object\):/u);
  assert.match(output, /inlineOffsetPercent[^\n]+bounds -50 through 50/u);
  assert.match(output, /inlineSizePercent[^\n]+bounds 10 through 100/u);
  assert.match(output, /blockSizePercent[^\n]+optional; no default[^\n]+bounds 10 through 200/u);
  assert.doesNotMatch(output, /default undefined/u);
  assert.match(output, /Size guidance:[^\n]+blockSizePercent[^\n]+cannot be combined/u);
  assert.match(output, /repeat\s+"repeat" \| "repeat-x" \| "repeat-y"; optional; no default/u);
  assert.match(output, /Size guidance:[^\n]+"repeat-x" and "repeat-y" tile along one axis/u);
  assert.match(output, /opacity[^\n]+bounds 0 through 1/u);
  for (const [tint, token] of Object.entries(FREE_FORM_SECTION_REGISTRY.section.attrs.decoration.fields.tint.tokenByValue)) {
    assert.match(output, new RegExp(`${tint}\\s+${token}`, "u"));
  }
  assert.match(output, /Transparent-mask example:/u);
  assert.match(output, /Use a transparent PNG or WebP/u);
  assert.match(output, /opaque rectangle[^\n]+tinted rectangle/u);
});

test("plain-text free-form help is sufficient to author and repair tables", () => {
  const page = getPageTypeReference("free-form");
  const output = formatReferenceResult({ topic: "page", page });

  assert.match(output, /Semantic tables:/u);
  assert.match(output, /exactly 1 header row, then 1 through 100 data rows/u);
  assert.match(output, /columns\s+2 through 12/u);
  assert.match(output, /maximum 160 Unicode scalar values/u);
  assert.match(output, /caption guidance\s+Use a caption when surrounding prose does not already name the table/u);
  assert.match(output, /omit it when an immediately preceding heading already names the table/u);
  assert.match(output, /maximum 1000 text scalars/u);
  assert.match(output, /outer pipes optional/u);
  assert.match(output, /literal pipe as \\\|/u);
  assert.match(output, /colspan, rowspan, colwidth/u);
  assert.match(output, /alignment\s+rejected/u);
  assert.match(output, /blank line ends the table/u);
  assert.match(output, /Rate table example:\nTable: Drop-in rates/u);
  assert.match(output, /\[Book now\]\(\/classes\)/u);
  assert.match(output, /Save \$20 \\\| valid for 90 days/u);
  assert.match(output, /Comparison table example:/u);
  assert.match(output, /Rejected alignment example \(content\.markdown_table_alignment\):/u);
  assert.match(output, /Direct ProseMirror table example:/u);
  for (const correction of page.tables.corrections) {
    assert.ok(output.includes(correction.code));
    assert.ok(output.includes(correction.correction));
  }
});

test("the hero reference is the closed refined content contract with exact defaults", () => {
  const hero = getComponentReference("hero-section");
  assert.deepEqual(hero.properties.map((property) => property.name), [
    "overline",
    "title",
    "titleSize",
    "lead",
    "leadSize",
    "primaryAction",
    "primaryActionStyle",
    "secondaryAction",
    "secondaryActionStyle",
    "alignment",
    "media",
    "mediaArrangement",
    "mediaPosition",
    "mediaWidth",
    "mediaBorderWidth",
  ]);
  assert.deepEqual(
    hero.properties.filter((property) => property.required).map((property) => property.name),
    ["title"],
  );
  assert.deepEqual(hero.properties.find((property) => property.name === "secondaryAction").schema.type, [
    "object",
    "null",
  ]);
  assert.deepEqual(
    Object.fromEntries(hero.properties.map((property) => [property.name, property.whenOmitted])),
    {
      overline: { kind: "value", value: "" },
      title: { kind: "invalid" },
      titleSize: { kind: "value", value: "normal" },
      lead: { kind: "value", value: "" },
      leadSize: { kind: "value", value: "normal" },
      primaryAction: { kind: "value", value: null },
      primaryActionStyle: { kind: "unspecified" },
      secondaryAction: { kind: "value", value: null },
      secondaryActionStyle: { kind: "unspecified" },
      alignment: { kind: "value", value: "start" },
      media: { kind: "value", value: null },
      mediaArrangement: { kind: "value", value: "split" },
      mediaPosition: { kind: "value", value: "after" },
      mediaWidth: { kind: "value", value: "equal" },
      mediaBorderWidth: { kind: "unspecified" },
    },
  );
  const output = formatReferenceResult({ topic: "component", component: hero });
  assert.match(output, /title\s+string; required/u);
  // The title and lead type steps each name their compact step (TR01418).
  assert.deepEqual(hero.properties.find((property) => property.name === "titleSize").schema.enum, [
    "normal",
    "compact",
    "display",
  ]);
  assert.deepEqual(hero.properties.find((property) => property.name === "leadSize").schema.enum, ["normal", "compact"]);
  assert.match(output, /leadSize/u);
  assert.match(output, /compact\b.*normal type step/u);
  // One shared enum names each look; the default is marked on the option that renders it (TR01418).
  for (const name of ["primaryActionStyle", "secondaryActionStyle"]) {
    assert.deepEqual(hero.properties.find((property) => property.name === name).schema.enum, ["solid", "outline", "text"]);
  }
  const style = (name, value) =>
    hero.properties.find((property) => property.name === name).schema.valueDescriptions[value];
  assert.match(style("primaryActionStyle", "solid"), /default/u);
  assert.match(style("secondaryActionStyle", "outline"), /default/u);
  assert.doesNotMatch(style("secondaryActionStyle", "solid"), /default/u);
  const cta = getComponentReference("cta").properties.find((property) => property.name === "buttonStyle");
  assert.deepEqual(cta.schema.enum, ["solid", "outline", "text"]);
  assert.match(cta.schema.valueDescriptions.solid, /default/u);
  assert.match(output, /primaryAction\.url\s+string \(safe-url\); required/u);
  for (const legacy of ["backgroundImage", "overlayOpacity", "layout", "paddingTop"]) {
    assert.equal(output.includes(legacy), false);
  }
});

test("URL references name protocol-relative, native-action, backslash, and ASCII-control behavior", () => {
  const heroCta = getComponentReference("hero-section").properties
    .find((property) => property.name === "primaryAction").schema.properties
    .find((property) => property.name === "url");
  const featureUrl = getComponentReference("feature-grid").properties
    .find((property) => property.name === "items").schema.items.properties
    .find((property) => property.name === "url");
  for (const property of [heroCta, featureUrl]) {
    assert.match(property.schema.description, /does not begin with \/\//u);
    assert.match(property.schema.description, /Backslashes and ASCII control characters are rejected/u);
  }
  assert.match(heroCta.schema.description, /mailto, or tel/u);
});

test("every borderWidth says what it boxes, and the grids say their item text is plain", () => {
  // TR00706: a shared field name is a promise the field behaves the same way,
  // so each borderWidth names its own subject and the two grids agree.
  const boxed = {
    "feature-grid": /border around each item, as on a card grid; the grid itself is never framed/u,
    "card-grid": /border around each card; the grid itself is never framed/u,
    "cta": /border around the call-to-action panel/u,
    // TR00719: the testimonial was the rule's last exception; a carousel now
    // shows the visible slide's own box rather than a frame around the strip.
    "testimonial": /border around each quotation, as on a card grid; a carousel shows the visible slide's own box and is never framed/u,
  };
  for (const [componentType, expected] of Object.entries(boxed)) {
    const component = getComponentReference(componentType);
    const borderWidth = component.properties.find((property) => property.name === "borderWidth");
    assert.match(borderWidth.schema.description, expected);
    // The description reaches the printed help, not only the JSON schema.
    assert.match(formatReferenceResult({ topic: "component", component }), expected);
  }

  for (const [componentType, linkField] of [["feature-grid", "url"], ["card-grid", "linkUrl"]]) {
    const component = getComponentReference(componentType);
    const plainText = component.accessibility.find((note) => note.includes("plain text"));
    assert.ok(plainText, `${componentType} guidance must state that item text is plain text.`);
    assert.match(plainText, new RegExp(`${linkField} makes the whole (item|card) the link`, "u"));
    assert.match(plainText, /Put linked prose in a paragraph beside the grid/u);
    assert.match(formatReferenceResult({ topic: "component", component }), /Put linked prose in a paragraph/u);
  }
});

test("collection references distinguish editor seed rows from renderer omission behavior", () => {
  for (const [componentType, propertyName] of [
    ["feature-grid", "items"],
    ["testimonial", "items"],
    ["card-grid", "cards"],
  ]) {
    const property = getComponentReference(componentType).properties.find((item) => item.name === propertyName);
    assert.equal(property.editorInitial.kind, "value");
    assert.equal(property.editorInitial.value.length, 1);
    assert.deepEqual(property.whenOmitted, { kind: "value", value: [] });
  }
});

test("nested schema output retains required image keys, array bounds, and nullable objects", () => {
  const banner = getComponentReference("image-banner");
  const image = banner.properties.find((property) => property.name === "image").schema;
  assert.deepEqual(image.type, ["object", "null"]);
  assert.equal(image.additionalProperties, false);
  assert.deepEqual(
    image.properties.filter((property) => property.required).map((property) => property.name),
    ["imageId", "src", "urls"],
  );
  assert.equal(
    image.properties.find((property) => property.name === "urls").schema.maxItems,
    100,
  );
  const texture = banner.properties.find((property) => property.name === "texture").schema;
  assert.deepEqual(texture.builtInValues, [
    "none",
    "dots",
    "halftone",
    "paper",
    "grain",
    "grunge",
    "scanlines",
    "duotone",
  ]);
  // The literal above is the vocabulary agents see; this is what keeps it
  // Espalier's rather than ours (TR00630). A copied list would satisfy the
  // literal forever while drifting from the renderer that has to honour it.
  assert.deepEqual(texture.builtInValues, [...BUILT_IN_IMAGE_TEXTURES]);
  assert.deepEqual(texture.applicationRegistered, {
    accepted: true,
    requirement: "Register the texture with Espalier before rendering the page.",
  });
  assert.match(texture.description, /render with no texture until the application registers them/u);
  assert.equal(banner.example.texture, "paper");

  const output = formatReferenceResult({ topic: "component", component: banner });
  assert.match(output, /built-ins none, dots, halftone, paper, grain, grunge, scanlines, duotone/u);
  assert.match(output, /application-registered names accepted/u);

  const cropState = getComponentReference("card-grid").properties
    .find((property) => property.name === "cards").schema.items.properties
    .find((property) => property.name === "cropState");
  assert.deepEqual(cropState.schema.type, ["object", "null"]);
  assert.equal(cropState.schema.additionalProperties, false);
  assert.deepEqual(cropState.editorInitial, undefined);
});

test("every nested object schema explicitly rejects unlisted properties", () => {
  const assertClosed = (schema) => {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (types.includes("object")) assert.equal(schema.additionalProperties, false);
    if (schema.items) assertClosed(schema.items);
    for (const property of schema.properties ?? []) assertClosed(property.schema);
  };

  for (const componentType of COMPONENT_TYPES) {
    const reference = getComponentReference(componentType);
    assert.equal(reference.additionalProperties, false);
    for (const property of reference.properties) assertClosed(property.schema);
  }
});

test("the fixture reference is the shipped fixture's own manifest, not a restatement of it", async () => {
  const reference = getWorkflowReference("fixture");
  const directory = shippedFixtureDirectory();

  assert.equal(reference.fixtureDirectory, directory);
  // The example is the file `validate` reads, so a fixture edit cannot leave
  // `help fixture` describing the previous one.
  assert.deepEqual(
    reference.example,
    JSON.parse(await readFile(path.join(directory, FIXTURE_MANIFEST_FILE_NAME), "utf8")),
  );

  // Every derived claim is read from the constants the verb enforces.
  const details = reference.details.join("\n");
  assert.ok(details.includes(`manifestVersion must be ${MANIFEST_VERSION}`));
  assert.ok(details.includes(`fixture.contractVersion must be ${FIXTURE_CONTRACT_VERSION}`));
  assert.ok(details.includes(`settings binds all ${SETTINGS_GROUPS.length} authorable groups`));
  for (const group of SETTINGS_GROUPS) {
    assert.ok(details.includes(`${group.settingsType} to 'settings/${group.file}'`), group.settingsType);
  }
  for (const field of FIXTURE_REQUIRED_ROOT_FIELDS) {
    assert.ok(reference.example[field] !== undefined, `the example omits required field '${field}'`);
  }

  const human = formatReferenceResult({ topic: "workflow", reference });
  assert.ok(human.includes(`Shipped example: ${directory}`));
  assert.ok(human.includes(`Validate it: taproot-site validate "${directory}"`));
  assert.ok(human.includes(`\n\nExample:\n${JSON.stringify(reference.example, null, 2)}\n`));
});

test("a workflow reference without a shipped fixture renders exactly as it did", () => {
  const human = formatReferenceResult({ topic: "workflow", reference: getWorkflowReference("nav") });
  assert.ok(!human.includes("Shipped example:"));
  assert.match(human, /^Navigation workspace contract\n/u);
  assert.ok(human.includes("\n\nExample:\n"));
});

test("navigation help explains groups, placement and button appearance", () => {
  const human = formatReferenceResult({ topic: "workflow", reference: getWorkflowReference("nav") });

  assert.match(human, /Only GROUP_HEADER may carry children/u);
  assert.match(human, /NAV_ITEM_POSITION_HEADER_END/u);
  assert.match(human, /NAV_ITEM_POSITION_UNSPECIFIED and NAV_ITEM_POSITION_MENU/u);
  assert.match(human, /Only top-level PAGE or EXTERNAL_URL leaves/u);
  assert.match(human, /join the collapsed menu/u);
  assert.match(human, /NAV_ITEM_APPEARANCE_BUTTON/u);
  assert.match(human, /NAV_ITEM_APPEARANCE_UNSPECIFIED and NAV_ITEM_APPEARANCE_LINK/u);
  assert.match(human, /PAGE and EXTERNAL_URL leaves can use Button at any depth/u);
  assert.match(human, /GROUP_HEADER cannot use Button/u);
  assert.match(human, /navItems\[n\]\.appearance/u);
  assert.match(human, /current page stays noninteractive/u);
  assert.match(human, /Display as/u);
  assert.match(human, /may be empty/u);
  assert.match(human, /nav\.group_target_unexpected/u);
  assert.match(human, /Move the address into a child item/u);
  assert.match(human, /same-title first child/u);
  assert.match(human, /IDs stay stable across pulls/u);
  assert.ok(human.includes(`at most ${LIMITS.navigationItems} items`));
  assert.ok(human.includes(`nav.json is bounded to ${LIMITS.navigationWorkspaceBytes / (1024 * 1024)} MiB`));
  assert.ok(human.includes(`GET and PUT replies are bounded to ${LIMITS.navigationResponseBytes / (1024 * 1024)} MiB`));
  assert.equal(getWorkflowReference("nav").example.navItems[1].appearance, "NAV_ITEM_APPEARANCE_BUTTON");
});


test("artwork help names every use key, the color tokens and the refusal codes", () => {
  const reference = getWorkflowReference("artwork");
  const human = formatReferenceResult({ topic: "workflow", reference });

  for (const key of ARTWORK_USE_KEYS) assert.ok(human.includes(`${key}`), `the key ${key}`);
  for (const token of ARTWORK_COLOR_TOKENS) assert.ok(human.includes(token), `the token ${token}`);
  for (const code of ["theme.artwork_invalid", "theme.artwork_unknown", "theme.artwork_file_not_uploaded", "theme.artwork_file_invalid"]) {
    assert.ok(human.includes(code), code);
  }
  // The example is a valid library and uses that name its entries.
  assert.deepEqual(Object.keys(reference.example.artworkLibrary), ["ornament", "paper"]);
  assert.ok(Object.hasOwn(reference.example.artworkLibrary, reference.example.cornerArtwork.art));
});

test("artwork help states the page layer keys, the margin rule and how a layer clears", () => {
  const reference = getWorkflowReference("artwork");
  const human = formatReferenceResult({ topic: "workflow", reference });
  for (const key of ["pageArtwork", "items", "depths", "anchor", "showFrom", "band", "depth"]) {
    assert.ok(human.includes(key), `the key ${key}`);
  }
  for (const code of [
    "appearance.page_artwork_never_shown",
    "appearance.page_artwork_overlaps_content",
    "appearance.page_texture_inert",
  ]) {
    assert.ok(human.includes(code), code);
  }
  // The worked margin number, the clear, the compact breakpoint and the footer and header caveats.
  assert.ok(human.includes("72 + 2 x 13 = 98"));
  assert.ok(human.includes('{ "items": [] }'));
  assert.ok(human.includes("50 rem"));
  assert.match(human, /footer paints its own\s+surface/u);
  assert.match(human, /sticky or fixed header/u);
  assert.deepEqual(Object.keys(reference.example.pageArtwork), ["depths", "items"]);
});

test("WordPress import help preserves addressed parents as first destination children", () => {
  const human = formatReferenceResult({ topic: "workflow", reference: getWorkflowReference("import") });
  assert.match(human, /save its address in a same-title first leaf child with a fresh canonical UUID/u);
  assert.match(human, /change the parent to GROUP_HEADER and clear its address, then append the original children in order/u);
  assert.match(human, /nav push refuses it until the address is moved into a child item/u);
});

test("a fixture reference whose shipped file is unavailable still states the whole contract", () => {
  // What a `node_modules` pruner or an image-slimming step leaves behind: the
  // contract is complete without the example, so the topic drops the example
  // and the path it could not offer rather than failing. The pruned-install
  // test in package.test.js exercises the same degradation end to end.
  const { example, fixtureDirectory, ...pruned } = getWorkflowReference("fixture");
  assert.notEqual(example, undefined);
  assert.notEqual(fixtureDirectory, undefined);

  const human = formatReferenceResult({ topic: "workflow", reference: pruned });
  assert.match(human, /^Offline fixture manifest contract\n/u);
  assert.ok(!human.includes("Example:"));
  assert.ok(!human.includes("Shipped example:"));
  for (const detail of pruned.details) assert.ok(human.includes(`  - ${detail}`), detail);
});

test("the media upload help describes the ready-to-play flow with no encoding or state", () => {
  const text = JSON.stringify(getWorkflowReference("media"));

  assert.match(text, /media\.video_refused/u);
  assert.match(text, /durationMilliseconds/u);
  assert.doesNotMatch(text, /(?<!re-)encod/iu);
  assert.doesNotMatch(text, /waits for/iu);
  assert.doesNotMatch(text, /\bstate\b/iu);
  assert.doesNotMatch(text, /not ready/iu);
  assert.doesNotMatch(text, /5 GiB/u);
});

test("the video embed reference documents the link form and its link example expands to the stored pair", () => {
  const reference = getComponentReference("video-embed");
  const notes = reference.authoringNotes.join("\n");
  const printed = formatReferenceResult({ topic: "component", component: reference });

  assert.match(printed, /"url"/u);
  assert.match(notes, /\burl\b/u);
  assert.match(notes, /provider and videoId/u);
  assert.match(notes, /one-line refusal/u);
  const fence = reference.authoringMarkdownExample.split("\n")[1];
  const expanded = expandComponentAuthoringShorthand("video-embed", fence);
  assert.deepEqual(JSON.parse(expanded.source), {
    provider: "youtube",
    videoId: "dQw4w9WgXcQ",
    title: "A walk through the studio before your first class.",
  });
  assert.match(notes, /maxHeight and borderWidth/u);
  const videoNotes = getComponentReference("video").authoringNotes;
  assert.equal(videoNotes.length, 1);
  assert.match(videoNotes[0], /site's image max height and border/u);
});

test("the Taproot link guidance is one text shared by the legal and free-form topics, with a valid sample sentence", async () => {
  assert.deepEqual(getTypedPageReference("legal").platformLink, LEGAL_PLATFORM_LINK_GUIDANCE);
  const { legalAndPrivacyPages } = getPageTypeReference("free-form").document;
  assert.equal(legalAndPrivacyPages.rule, LEGAL_PLATFORM_LINK_GUIDANCE.rule);
  assert.equal(legalAndPrivacyPages.example, LEGAL_PLATFORM_LINK_GUIDANCE.example);

  const { doc } = await markdownToProseMirror(LEGAL_PLATFORM_LINK_GUIDANCE.example, { resolveImage: () => null });
  assert.deepEqual(validateDocument(doc).errors, []);
  const link = doc.content[0].content.find((node) => node.marks?.some((mark) => mark.type === "link"));
  assert.equal(link.marks.find((mark) => mark.type === "link").attrs.href, "https://www.taproot.io");
});

test("the preview topic tells a reader how long a staging review lasts, from the one shared text (TR01237)", () => {
  const details = getWorkflowReference("preview").details;
  assert.ok(details.some((line) => line.includes(STAGING_REVIEW_SESSION_NOTE)));
});

test("help settings lists the owner's analytics choices as read-only, because no push verb writes them", () => {
  const fields = getSettingsReference().groups.flatMap((group) => group.fields);
  for (const name of ["analyticsConsentPrompt", "googleAnalyticsMeasurementId"]) {
    assert.match(fields.find((entry) => entry.path === `settings.${name}`).write, /^read-only/u, name);
  }
});

test("the product-grid reference prints the registry's bounds, the button pair and the price-note rule (TR01323)", () => {
  const limits = registry.components["product-grid"].limits;
  const component = getComponentReference("product-grid");
  const items = component.properties.find((property) => property.name === "items");
  assert.equal(items.required, true);
  assert.equal(items.schema.minItems, 1);
  assert.equal(items.schema.maxItems, registry.components["product-grid"].maxItems);
  const byName = Object.fromEntries(items.schema.items.properties.map((property) => [property.name, property]));
  assert.equal(byName.title.required, true);
  assert.equal(byName.title.schema.maxLength, limits.title);
  assert.equal(byName.price.schema.maxLength, limits.price);
  assert.equal(byName.priceNote.schema.maxLength, limits.priceNote);
  assert.equal(byName.badge.schema.maxLength, limits.badge);
  assert.equal(byName.description.schema.maxLength, limits.description);
  assert.equal(byName.features.schema.maxItems, limits.features);
  assert.equal(byName.features.schema.items.maxLength, limits.feature);
  assert.equal(byName.buttonText.schema.maxLength, limits.buttonText);
  assert.match(byName.buttonText.schema.description, /cut off in narrow columns/u);
  assert.match(byName.priceNote.schema.description, /refused without a price/u);
  assert.equal(byName.image.required, false);
  assert.deepEqual(byName.image.schema.type, ["object", "null"]);
  const columns = component.properties.find((property) => property.name === "columns");
  assert.deepEqual(columns.schema.enum, [2, 3, 4]);
  const printed = formatReferenceResult({ topic: "component", component });
  assert.match(printed, /cut off in narrow columns/u);
  assert.match(printed, /items\[\]\.features/u);
});

test("the image-row reference prints its bounds, required image fields and heights in rem and px (TR01322)", () => {
  const component = getComponentReference("image-row");
  const items = component.properties.find((property) => property.name === "items");
  assert.equal(items.required, true);
  assert.equal(items.editorInitial.kind, "omitted");
  assert.deepEqual(items.whenOmitted, { kind: "invalid" });
  assert.equal(items.schema.minItems, 1);
  assert.equal(items.schema.maxItems, 12);
  const image = items.schema.items.properties.find((property) => property.name === "image").schema;
  assert.equal(image.type, "object");
  assert.equal(image.markdownType, "string");
  assert.match(image.description, /Alt text is required/u);
  assert.match(image.description, /unless descriptionMode is inherit; inherited text must resolve before deployment/u);
  const byName = Object.fromEntries(image.properties.map((property) => [property.name, property]));
  assert.equal(byName.alt.required, true);
  assert.equal(byName.alt.schema.minLength, 1);
  assert.equal(byName.width.required, true);
  assert.equal(byName.width.schema.minimum, 1);
  assert.equal(byName.height.schema.minimum, 1);
  const height = component.properties.find((property) => property.name === "height");
  assert.match(height.schema.description, /small 2\.5rem \(40px\), medium 4rem \(64px\), large 6rem \(96px\)/u);
  const align = component.properties.find((property) => property.name === "align");
  assert.match(align.schema.description, /start is the left edge and end the right edge/u);
  const printed = formatReferenceResult({ topic: "component", component });
  assert.match(printed, /40px/u);
  assert.match(printed, /never cropped; it is unframed unless you set mediaBorderWidth/u);
  assert.match(printed, /Width and height are required/u);
});

test("card grids and image rows frame their images with mediaBorderWidth and say it defaults to unframed (TR01421)", () => {
  for (const type of ["card-grid", "image-row"]) {
    const component = getComponentReference(type);
    const frame = component.properties.find((property) => property.name === "mediaBorderWidth");
    assert.deepEqual(frame.whenOmitted, { kind: "unspecified" });
    assert.match(frame.schema.description, /Leave it out to keep the images unframed/u);
    assert.match(frame.schema.description, /unlike hero and call-to-action images/u);
    assert.equal(typeof component.example.mediaBorderWidth, "string");
  }
  const grid = getComponentReference("card-grid");
  const border = grid.properties.find((property) => property.name === "borderWidth");
  assert.match(border.schema.description, /mediaBorderWidth frames the card images instead/u);
});

test("the card-grid reference prints the image options, their sizes in rem and px and when images are cropped (TR01326)", () => {
  const component = getComponentReference("card-grid");
  const names = component.properties.map((property) => property.name);
  assert.deepEqual(names.slice(names.indexOf("imageAspect"), names.indexOf("imageAspect") + 5), [
    "imageAspect",
    "imageFit",
    "imageHeight",
    "imageAlign",
    "imageSpacing",
  ]);
  const byName = Object.fromEntries(component.properties.map((property) => [property.name, property]));
  assert.deepEqual(byName.imageFit.schema.enum, ["cover", "contain"]);
  assert.deepEqual(byName.imageFit.whenOmitted, { kind: "value", value: "cover" });
  assert.deepEqual(byName.imageHeight.schema.enum, ["small", "medium", "large"]);
  assert.match(byName.imageHeight.schema.description, /small 2\.5rem \(40px\), medium 4rem \(64px\), large 6rem \(96px\)/u);
  assert.deepEqual(byName.imageAlign.schema.enum, ["start", "center", "end"]);
  assert.equal(byName.imageSpacing.schema.additionalProperties, false);
  assert.ok(byName.imageSpacing.schema.description);
  const sides = Object.fromEntries(byName.imageSpacing.schema.properties.map((property) => [property.name, property.schema]));
  assert.deepEqual(Object.keys(sides), ["top", "bottom", "start", "end"]);
  for (const side of Object.values(sides)) assert.deepEqual(side.enum, ["none", "small", "medium", "text"]);
  const notes = component.accessibility.join(" ");
  assert.match(notes, /small 2\.5rem \(40px\), medium 4rem \(64px\), large 6rem \(96px\) at a 16px root/u);
  assert.match(notes, /imageFit contain never crops/u);
  assert.match(notes, /cover.*cut to the fixed imageAspect/u);
  assert.match(notes, /wider than its card shrinks to fit/u);
  assert.match(notes, /imageHeight and imageAlign are refused with cover/u);
  assert.match(notes, /width and height, which media upload records/u);
  assert.match(notes, /saved crop shows that crop/u);
  const printed = formatReferenceResult({ topic: "component", component });
  assert.match(printed, /imageSpacing/u);
  assert.match(printed, /imageFit/u);
});

test("the feature-grid reference states its icon sizes and square crop (TR01322)", () => {
  const component = getComponentReference("feature-grid");
  const notes = component.accessibility.join(" ");
  assert.match(notes, /small 3rem \(48px\), medium 6rem \(96px\), large 10rem \(160px\), xlarge 16rem \(256px\)/u);
  assert.match(notes, /cropped to a square/u);
  assert.match(formatReferenceResult({ topic: "component", component }), /cropped to a square/u);
});

test("the social-links reference lists the platforms, the https-only address and the registry's bounds (TR01324)", () => {
  const entry = registry.components["social-links"];
  const component = getComponentReference("social-links");
  const items = component.properties.find((property) => property.name === "items");
  assert.equal(items.required, true);
  assert.equal(items.schema.minItems, 1);
  assert.equal(items.schema.maxItems, entry.maxItems);
  const byName = Object.fromEntries(items.schema.items.properties.map((property) => [property.name, property]));
  assert.equal(byName.platform.required, true);
  assert.deepEqual(byName.platform.schema.enum, [
    "instagram",
    "facebook",
    "yelp",
    "youtube",
    "tiktok",
    "linkedin",
    "x",
    "threads",
    "bluesky",
    "mastodon",
    "pinterest",
    "other",
  ]);
  assert.equal(byName.url.required, true);
  assert.equal(byName.url.schema.format, "https-url");
  assert.equal(byName.url.schema.maxLength, 2048);
  assert.match(byName.url.schema.description, /absolute https URL without credentials/u);
  assert.match(byName.url.schema.description, /accented or non-English letters are not supported/u);
  assert.equal(byName.label.required, false);
  assert.equal(byName.label.schema.maxLength, entry.limits.label);
  const size = component.properties.find((property) => property.name === "size");
  assert.deepEqual(size.schema.enum, ["small", "medium", "large"]);
  const align = component.properties.find((property) => property.name === "align");
  assert.deepEqual(align.schema.enum, ["start", "center", "end"]);
});


test("columns help is an executable free-form layout with registry-owned limits", async () => {
  const page = getPageTypeReference("free-form");
  assert.equal(page.columns.node, registry.columns);
  assert.equal(page.columns.region, registry.column);
  const { doc } = await markdownToProseMirror(page.columns.markdownSyntax, { resolveImage: async () => { throw new Error("No media in this example"); } });
  assert.deepEqual(validateDocument(doc).errors, []);
  assert.equal(doc.content[0].content[0].content.length, 2);
  const text = formatReferenceResult({ topic: "page", page });
  assert.match(text, /Columns inside sections/);
  assert.match(text, /:::endcolumns/);
});

test("free-form quote help preserves ordinary multi-paragraph Markdown attribution", async () => {
  const page = getPageTypeReference("free-form");
  const output = formatReferenceResult({ topic: "page", page });
  assert.match(output, /visible themed start border, padding and lead typography/u);
  assert.match(output, /separate final quoted paragraph/u);
  assert.match(output, /emphasis or a leading dash is optional/u);
  assert.match(output, /does not infer it from the last paragraph or the following paragraph/u);
  assert.match(output, /person's name does not belong in cite/u);
  const { doc } = await markdownToProseMirror(page.document.blockquotes.example, { resolveImage: async () => { throw new Error("No media in this example"); } });
  const quote = doc.content.find(node => node.type === "blockquote");
  assert.deepEqual(quote.content.map(node => node.content.map(text => text.text).join("")), [
    "Only the outside portion of the double-pane glass was broken, so that's what he fixed!",
    "Jeana Baca, Google review",
  ]);
  assert.match(output, /> Jeana Baca, Google review/u);
});

test("free-form quote help provides the closed metadata schema and executable Markdown and JSON examples", async () => {
  const page = getPageTypeReference("free-form");
  const reference = page.document.blockquotes;
  assert.deepEqual(reference.attrs.filter(attr => attr.name !== "surfaceStyle").map(({ name, ...definition }) => [name, definition]), Object.entries(registry.blockquote.attrs));
  const { doc } = await markdownToProseMirror(reference.metadataExample, { resolveImage: async () => { throw new Error("No media in this example"); } });
  assert.equal(reference.attrs.find(attr => attr.name === "surfaceStyle").availableIn, ".pm.json");
  const { surfaceStyle, ...caption } = reference.pmJsonExample.attrs;
  assert.equal(surfaceStyle, "paper");
  assert.deepEqual(doc.content, [{ ...reference.pmJsonExample, attrs: caption }]);
  assert.deepEqual(validateDocument({ type: "doc", content: [reference.pmJsonExample] }).errors, []);
  const output = formatReferenceResult({ topic: "page", page });
  assert.match(output, /:::blockquote /u);
  assert.match(output, /:::endblockquote/u);
  for (const attr of reference.attrs) {
    assert.ok(output.includes(`${attr.name}: ${attr.type} | null; optional; maximum ${attr.maxScalars}`));
  }
  assert.match(output, /tracked .md stays byte-identical/u);
  assert.match(output, /refuses a stale push/u);
  assert.match(output, /Fenced-code markers stay code/u);
  assert.match(output, /Unknown settings are refused at their attribute path/u);
});

test("site workflow help explains scroll-linked tall fixed headers and first-shrink logos", () => {
  const reference = getWorkflowReference("walkthrough");
  const output = formatReferenceResult({ topic: "workflow", reference });
  assert.match(output, /visible height follows scroll distance down to the minimum height/u);
  assert.match(output, /compact logo switches at the first actual shrink/u);
});

test("the design walkthrough explains independent article-end bands and owned artwork", () => {
  const output = formatReferenceResult({ topic: "workflow", reference: getWorkflowReference("walkthrough") });
  assert.match(output, /defaultBand beside defaultCtaKey or band on an individual rule/u);
  assert.match(output, /keep its placement inline, even when the default has a band/u);
  assert.match(output, /decoration\.image to a workspace media path/u);
});

test("the design walkthrough links the decoration guide and gives its save and review order", () => {
  const reference = getWorkflowReference("walkthrough");
  const recipe = reference.details.find(detail => detail.includes("Decorating a site with tinted artwork"));
  assert.match(recipe, /https:\/\/app\.taproot\.io\/help\/guides\/decorating-a-site\//u);
  assert.match(recipe, /https:\/\/docs\.taproot\.test\/help\/guides\/decorating-a-site\//u);
  assert.match(recipe, /validate, theme push --dry-run, footer push, theme push, preview page, then deploy --staging and staging review/u);
  assert.match(recipe, /help artwork/u);
});

test("help component lists the call-to-action context and the media border options (TR01413)", () => {
  const cta = getComponentReference("cta");
  const byName = Object.fromEntries(cta.properties.map((property) => [property.name, property]));
  assert.ok(byName.context);
  assert.match(byName.context.schema.description, /background and border/u);
  assert.match(byName.context.schema.description, /theme resolve/u);
  assert.ok(byName.mediaBorderWidth);
  assert.ok(getComponentReference("hero-section").properties.some((property) => property.name === "mediaBorderWidth"));
  assert.match(formatReferenceResult({ topic: "component", component: cta }), /mediaBorderWidth/u);
});

test("help component card-grid describes every interaction value (TR01414)", () => {
  const component = getComponentReference("card-grid");
  const interaction = component.properties.find((property) => property.name === "interaction");
  assert.deepEqual(interaction.schema.enum, ["none", "lift", "zoom", "caption-reveal", "press"]);
  assert.deepEqual(Object.keys(interaction.schema.valueDescriptions), interaction.schema.enum);
  const printed = formatReferenceResult({ topic: "component", component });
  assert.match(printed, /press: .*hard offsets/u);
  assert.doesNotMatch(printed, /\.; (lift|zoom|caption-reveal|press):/u);
  assert.match(printed, /lift: On hover or focus a card rises and casts a shadow \(none on editorial cards\); zoom:/u);
});
