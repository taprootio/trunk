import { FREE_FORM_SECTION_REGISTRY } from "../content/free-form-sections.js";
import { CONTENT_ERROR_CODES } from "../content/vocabulary.js";

function registryFieldReference(name, definition) {
  return Object.freeze({
    name,
    type: definition.type,
    required: definition.required,
    ...(Object.hasOwn(definition, "default") ? { default: definition.default } : {}),
    ...(definition.nullable === true ? { nullable: true } : {}),
    ...(definition.values ? { values: [...definition.values] } : {}),
    ...(definition.pattern ? { pattern: definition.pattern } : {}),
    ...(definition.maximumLength ? { maximumLength: definition.maximumLength } : {}),
    ...(definition.minimum !== undefined ? { minimum: definition.minimum } : {}),
    ...(definition.maximum !== undefined ? { maximum: definition.maximum } : {}),
    ...(definition.minItems !== undefined ? { minItems: definition.minItems } : {}),
    ...(definition.maxItems !== undefined ? { maxItems: definition.maxItems } : {}),
    ...(definition.minScalars !== undefined ? { minScalars: definition.minScalars } : {}),
    ...(definition.maxScalars !== undefined ? { maxScalars: definition.maxScalars } : {}),
    ...(definition.nonWhitespace === true ? { nonWhitespace: true } : {}),
    ...(definition.schemes ? { schemes: [...definition.schemes] } : {}),
    ...(definition.closed === true ? { additionalProperties: false } : {}),
    ...(definition.closedItems === true ? { itemAdditionalProperties: false } : {}),
    ...(definition.opacityByValue ? { opacityByValue: { ...definition.opacityByValue } } : {}),
    ...(definition.urls
      ? {
        responsiveUrls: Object.freeze({
          minItems: definition.urls.minItems,
          maxItems: definition.urls.maxItems,
          itemAdditionalProperties: !definition.urls.closedItems,
          fields: Object.freeze(
            Object.entries(definition.urls.fields).map(([fieldName, field]) =>
              registryFieldReference(fieldName, field)
            ),
          ),
        }),
      }
      : {}),
    ...(definition.srcMustMatchUrls === true ? { srcMustMatchUrls: true } : {}),
    ...(definition.fields
      ? {
        fields: Object.freeze(
          Object.entries(definition.fields).map(([fieldName, field]) =>
            Object.freeze({
              ...registryFieldReference(fieldName, field),
              ...(field.label === undefined ? {} : { label: field.label }),
              ...(field.help === undefined ? {} : { help: field.help }),
              ...(field.requiredKeys ? { requiredKeys: [...field.requiredKeys] } : {}),
              ...(field.optionalKeys ? { optionalKeys: [...field.optionalKeys] } : {}),
              ...(field.tokenByValue ? { tokenByValue: { ...field.tokenByValue } } : {}),
            })
          ),
        ),
      }
      : {}),
  });
}

function sectionAttributeReference() {
  return Object.entries(FREE_FORM_SECTION_REGISTRY.section.attrs).map(([name, definition]) =>
    Object.freeze({
      ...registryFieldReference(name, definition),
      label: definition.label,
      help: definition.help,
    })
  );
}

const SECTION_IMAGE_EXAMPLE = Object.freeze({
  imageId: "3f1c2b4a-5d6e-4f70-8a91-b2c3d4e5f607",
  src: "https://static.example.test/site/img/riverbend-class-1280.webp",
  urls: Object.freeze([
    Object.freeze({ minWidth: 640, url: "https://static.example.test/site/img/riverbend-class-640.webp" }),
    Object.freeze({ minWidth: 1280, url: "https://static.example.test/site/img/riverbend-class-1280.webp" }),
  ]),
  width: 1920,
  height: 1080,
  alt: "A welcoming hot yoga class at Riverbend Wellness",
});
const SECTION_PORTRAIT_IMAGE_EXAMPLE = Object.freeze({
  imageId: "9a8b7c6d-5e4f-4321-a098-76543210fedc",
  src: "https://static.example.test/site/img/riverbend-class-portrait-480.webp",
  urls: Object.freeze([
    Object.freeze({ minWidth: 480, url: "https://static.example.test/site/img/riverbend-class-portrait-480.webp" }),
  ]),
  width: 900,
  height: 1200,
  alt: "A welcoming hot yoga class at Riverbend Wellness",
});
const BACKGROUND_DEFINITION = FREE_FORM_SECTION_REGISTRY.section.attrs.background;
const BACKGROUND_EXAMPLE = Object.freeze({
  image: SECTION_IMAGE_EXAMPLE,
  portraitImage: SECTION_PORTRAIT_IMAGE_EXAMPLE,
  focus: Object.freeze({ x: 0.56, y: 0.42 }),
  portraitFocus: Object.freeze({ x: 0.5, y: 0.32 }),
  scrimStrength: "medium",
});

function backgroundReference() {
  return Object.freeze({
    additionalProperties: false,
    fields: sectionAttributeReference().find((attr) => attr.name === "background").fields,
    defaults: Object.freeze({
      portraitImage: BACKGROUND_DEFINITION.fields.portraitImage.default,
      focus: Object.freeze({ ...BACKGROUND_DEFINITION.fields.focus.default }),
      portraitFocus: BACKGROUND_DEFINITION.fields.portraitFocus.default,
      scrimStrength: BACKGROUND_DEFINITION.fields.scrimStrength.default,
    }),
    scrimOpacityByValue: Object.freeze({ ...BACKGROUND_DEFINITION.fields.scrimStrength.opacityByValue }),
    deliveryUrlPolicy:
      "In Markdown, give image and portraitImage as media paths recorded by media upload (such as \"media/photo.webp\"); pages push stores the image records. In a .pm.json document they are complete site-owned processed-image records: src and every urls[].url must be HTTPS or non-protocol-relative root-relative delivery URLs; credentials, whitespace, controls, and backslashes are rejected.",
    compactBehavior:
      "At the shared compact breakpoint, portraitImage and portraitFocus replace the landscape image and focus when supplied.",
    example: BACKGROUND_EXAMPLE,
    markdownExample: `:::section ${
      JSON.stringify({
        background: { ...BACKGROUND_EXAMPLE, image: "media/class.webp", portraitImage: "media/class-portrait.webp" },
      })
    }\n## Practice with us\n\nFind your next class.\n:::`,
  });
}

const DECORATION_DEFINITION = FREE_FORM_SECTION_REGISTRY.section.attrs.decoration;
const DECORATION_EXAMPLE = Object.freeze({
  image: Object.freeze({
    imageId: "3f1c2b4a-5d6e-4f70-8a91-b2c3d4e5f607",
    src: "https://static.example.test/site/img/starburst-640.webp",
    urls: Object.freeze([
      Object.freeze({ minWidth: 640, url: "https://static.example.test/site/img/starburst-640.webp" }),
    ]),
    width: 1200,
    height: 1200,
    alt: "",
  }),
  anchor: "top-end",
  inlineOffsetPercent: 18,
  blockOffsetPercent: -12,
  inlineSizePercent: 62,
  opacity: 0.09,
  tint: "heading",
});

function decorationReference() {
  return Object.freeze({
    additionalProperties: false,
    fields: sectionAttributeReference().find((attr) => attr.name === "decoration").fields,
    deliveryUrlPolicy:
      "As for the background images: a media path in Markdown (such as \"media/starburst.webp\"), the complete processed-image record in .pm.json, with the same delivery URL rules.",
    tintTokens: Object.freeze({ ...DECORATION_DEFINITION.fields.tint.tokenByValue }),
    example: DECORATION_EXAMPLE,
    markdownExample: `:::section ${
      JSON.stringify({ decoration: { ...DECORATION_EXAMPLE, image: "media/starburst.webp" } })
    }\n## Rooted in warmth\n\nMove with confidence.\n:::`,
    maskGuidance:
      "Use a transparent PNG or WebP whose alpha channel holds only the mark; the section context tints it in both schemes.",
    sizeGuidance:
      "Set inlineSizePercent to size the art by the section's width, or blockSizePercent by its height; the two cannot be combined. Or set repeat to tile a small seamless image: \"repeat\" tiles both ways at its natural size, with neither size; \"repeat-x\" and \"repeat-y\" tile along one axis. Use either percentage size or set sizeMode to \"natural\" with no percentage. Leave repeat out for no tiling.",
    opaqueWarning:
      "An opaque rectangle renders as a tinted rectangle, not a cut-out mark.",
  });
}

const INLINE_FACTS_DEFINITION = FREE_FORM_SECTION_REGISTRY.inlineFacts;
// The third fact carries no label on purpose: a phone number names itself, and
// the row is allowed to mix labelled and standalone facts.
const INLINE_FACT_ITEMS_EXAMPLE = Object.freeze([
  Object.freeze({ value: "4.9 ★", label: "Community rating" }),
  Object.freeze({
    value: "100 Riverside Way, Suite A",
    label: "Elm Harbor",
    url: "https://maps.example.test/?q=100%20Riverside%20Way%20Elm%20Harbor",
  }),
  Object.freeze({ value: "(555) 013-7788", url: "tel:+15550137788" }),
  Object.freeze({ value: "Open today until 8:30 PM", label: "Today's hours", url: "/classes" }),
]);

function inlineFactsReference() {
  const items = INLINE_FACTS_DEFINITION.attrs.items;
  const proseMirror = Object.freeze({
    type: INLINE_FACTS_DEFINITION.nodeType,
    attrs: Object.freeze({ items: INLINE_FACT_ITEMS_EXAMPLE }),
  });
  return Object.freeze({
    nodeType: INLINE_FACTS_DEFINITION.nodeType,
    label: INLINE_FACTS_DEFINITION.label,
    help: INLINE_FACTS_DEFINITION.help,
    additionalProperties: false,
    attrs: Object.freeze({
      items: Object.freeze({
        ...registryFieldReference("items", items),
        itemFieldOrder: Object.freeze(Object.keys(items.fields)),
      }),
    }),
    placement: Object.freeze({ ...INLINE_FACTS_DEFINITION.placement }),
    valuePolicy: `Required non-whitespace plain text; maximum ${items.fields.value.maxScalars} Unicode scalar values. `
      + "Unicode spaces, tabs, and LF/CRLF line breaks are allowed. Line breaks display on separate lines inside the value's link. Other C0/C1 controls, U+2028/U+2029, U+FEFF, and literal <br> tags are rejected.",
    labelPolicy: `Optional non-whitespace plain text; maximum ${items.fields.label.maxScalars} Unicode scalar values. `
      + "Omit it when the value already names itself, such as a rating, an address, or a phone number; a row may "
      + "mix labelled and standalone facts. An empty string is rejected, so omitting a label stays explicit. "
      + "Unicode spaces, tabs, and LF/CRLF line breaks are allowed; other C0/C1 controls, U+2028/U+2029, U+FEFF, and literal <br> tags are rejected. The label follows the value in reading order and is outside its link.",
    urlPolicy:
      "Optional safe HTTP(S), mailto, tel, non-protocol-relative root, fragment, query, or relative URL. Empty/whitespace-only values, other schemes, backslashes, and ASCII controls are rejected; tel: remains a native link. Contact URLs require a body and refuse tel:// and mailto:// authority forms or control characters, consistently with navigation and footer links. An absolute http(s) address on another site opens in a new tab with nothing to set; the site's own addresses and all other values keep the same tab.",
    markdown: Object.freeze({
      fence: INLINE_FACTS_DEFINITION.markdown.fence,
      body: INLINE_FACTS_DEFINITION.markdown.body,
      example: `\`\`\`${INLINE_FACTS_DEFINITION.markdown.fence}\n${
        JSON.stringify(INLINE_FACT_ITEMS_EXAMPLE, null, 2)
      }\n\`\`\``,
    }),
    examples: Object.freeze({ items: INLINE_FACT_ITEMS_EXAMPLE, proseMirror }),
  });
}

function placementMatrix() {
  const nodes = Object.entries(FREE_FORM_SECTION_REGISTRY.rootNodes).map(([type, definition]) => {
    const explicit = definition.placement === "explicit-band";
    return Object.freeze({
      kind: "node",
      type,
      label: definition.label,
      rootPlacement: definition.placement,
      fullBleed: explicit,
      contentPadding: explicit ? "standard by default; section may choose none" : "implicit: standard",
      well: explicit ? "shared site well by default; none removes the cap" : "shared site well",
      measure: type === FREE_FORM_SECTION_REGISTRY.section.nodeType ? "child-defined" : definition.measure,
    });
  });
  const components = Object.entries(FREE_FORM_SECTION_REGISTRY.components).map(([type, definition]) => {
    const rootBand = definition.rootPlacement === "root-band";
    return Object.freeze({
      kind: "component",
      type,
      label: definition.label,
      rootPlacement: definition.rootPlacement,
      fullBleed: rootBand,
      contentPadding: rootBand ? "component-owned" : "implicit: standard",
      well: rootBand ? "none at root" : "shared site well",
      measure: definition.measure,
    });
  });
  return Object.freeze([...nodes, ...components]);
}

const TABLE_DEFINITION = FREE_FORM_SECTION_REGISTRY.table;
const RATE_TABLE_EXAMPLE = "Table: Drop-in rates\n"
  + "| Plan | Rate | Details |\n"
  + "| --- | --- | --- |\n"
  + "| Single class | **$24** | [Book now](/classes) |\n"
  + "| Five-pack | $100 | Save $20 \\| valid for 90 days |";
const COMPARISON_TABLE_EXAMPLE = "Feature | Starter | Studio\n"
  + "--- | --- | ---\n"
  + "Classes | 4 / month | **Unlimited**\n"
  + "Support | [Email](/support) | Email \\| phone";
const ALIGNMENT_TABLE_EXAMPLE = "| Feature | Price |\n| :--- | ---: |\n| Class | $24 |";
const TABLE_JSON_EXAMPLE = Object.freeze({
  type: TABLE_DEFINITION.nodeTypes.table,
  attrs: Object.freeze({ caption: "Drop-in rates" }),
  content: Object.freeze([
    Object.freeze({
      type: TABLE_DEFINITION.nodeTypes.row,
      content: Object.freeze([
        Object.freeze({
          type: TABLE_DEFINITION.nodeTypes.header,
          content: Object.freeze([Object.freeze({
            type: "paragraph",
            content: Object.freeze([Object.freeze({ type: "text", text: "Plan" })]),
          })]),
        }),
        Object.freeze({
          type: TABLE_DEFINITION.nodeTypes.header,
          content: Object.freeze([Object.freeze({
            type: "paragraph",
            content: Object.freeze([Object.freeze({ type: "text", text: "Rate" })]),
          })]),
        }),
      ]),
    }),
    Object.freeze({
      type: TABLE_DEFINITION.nodeTypes.row,
      content: Object.freeze([
        Object.freeze({
          type: TABLE_DEFINITION.nodeTypes.cell,
          content: Object.freeze([Object.freeze({
            type: "paragraph",
            content: Object.freeze([Object.freeze({ type: "text", text: "Single class" })]),
          })]),
        }),
        Object.freeze({
          type: TABLE_DEFINITION.nodeTypes.cell,
          content: Object.freeze([Object.freeze({
            type: "paragraph",
            content: Object.freeze([Object.freeze({ type: "text", text: "$24" })]),
          })]),
        }),
      ]),
    }),
  ]),
});

function tableReference() {
  return Object.freeze({
    nodeTypes: Object.freeze({ ...TABLE_DEFINITION.nodeTypes }),
    attrs: Object.freeze({
      caption: Object.freeze({ ...TABLE_DEFINITION.attrs.caption }),
    }),
    structure: Object.freeze({
      headerRows: TABLE_DEFINITION.rows.header,
      headerCellType: TABLE_DEFINITION.nodeTypes.header,
      dataCellType: TABLE_DEFINITION.nodeTypes.cell,
      paragraphChildrenPerCell: TABLE_DEFINITION.cells.paragraphs,
      paragraphAttrsSupported: TABLE_DEFINITION.cells.paragraphAttrs,
      inlineNodes: Object.freeze([...TABLE_DEFINITION.cells.inlineNodes]),
      marks: Object.freeze([...TABLE_DEFINITION.cells.marks]),
      headerMustContainNonWhitespace: TABLE_DEFINITION.cells.headerNonWhitespace,
      spansSupported: TABLE_DEFINITION.cells.spans,
      unsupportedSpanAttrs: Object.freeze([...TABLE_DEFINITION.cells.spanAttrs]),
    }),
    limits: Object.freeze({
      captionScalars: Object.freeze({
        min: TABLE_DEFINITION.attrs.caption.minScalars,
        max: TABLE_DEFINITION.attrs.caption.maxScalars,
        unit: "Unicode scalar values",
        nonWhitespace: true,
      }),
      dataRows: Object.freeze({ min: TABLE_DEFINITION.rows.minData, max: TABLE_DEFINITION.rows.maxData }),
      columns: Object.freeze({
        min: TABLE_DEFINITION.columns.min,
        max: TABLE_DEFINITION.columns.max,
        everyRowMatchesHeader: !TABLE_DEFINITION.columns.ragged,
      }),
      cellTextScalars: Object.freeze({
        max: TABLE_DEFINITION.cells.maxTextScalars,
        unit: "Unicode scalar values across text descendants; marks and hard breaks add zero",
      }),
    }),
    placement: Object.freeze({ ...TABLE_DEFINITION.placement }),
    captionGuidance:
      "Use a caption when surrounding prose does not already name the table; omit it when an immediately preceding heading already names the table.",
    markdown: Object.freeze({
      captionSyntax: `${TABLE_DEFINITION.markdown.captionPrefix}Caption text`,
      captionMustImmediatelyPrecedeHeader: TABLE_DEFINITION.markdown.captionImmediate,
      outerPipes: TABLE_DEFINITION.markdown.outerPipes,
      literalPipeEscape: TABLE_DEFINITION.markdown.literalPipeEscape,
      delimiter:
        `one or more hyphens per column (minimum ${TABLE_DEFINITION.markdown.delimiterMinHyphens}); no other text`,
      alignment: TABLE_DEFINITION.markdown.alignment,
      blankLineTerminates: TABLE_DEFINITION.markdown.blankLineTerminates,
    }),
    examples: Object.freeze({
      rateTable: RATE_TABLE_EXAMPLE,
      comparisonTable: COMPARISON_TABLE_EXAMPLE,
      rejectedAlignment: ALIGNMENT_TABLE_EXAMPLE,
      proseMirror: TABLE_JSON_EXAMPLE,
    }),
    corrections: Object.freeze([
      Object.freeze({
        code: CONTENT_ERROR_CODES.childNotAllowed,
        correction:
          "Move a table to the document root or directly into a top-level section; cells contain a paragraph, never another block.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.attrUnknown,
        correction:
          "Keep only the optional caption attribute on table; tableRow, tableHeader, and tableCell have no attributes or appearance controls.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableHeader,
        correction:
          "Put exactly one tableRow first, use only tableHeader cells in it, and give every header non-whitespace text.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableShape,
        correction:
          "Use tableRow children, tableHeader only in the first row, tableCell after it, and keep tables at root or directly in a section.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableRagged,
        correction:
          "Add or remove cells so the delimiter and every data row have exactly the header row's column count.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableBounds,
        correction:
          `Use ${TABLE_DEFINITION.rows.minData}-${TABLE_DEFINITION.rows.maxData} data rows, ${TABLE_DEFINITION.columns.min}-${TABLE_DEFINITION.columns.max} columns, captions up to ${TABLE_DEFINITION.attrs.caption.maxScalars} scalars, and cells up to ${TABLE_DEFINITION.cells.maxTextScalars} text scalars.`,
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableCellContent,
        correction:
          "Give every tableHeader and tableCell exactly one paragraph containing only text, hardBreak, and the supported marks/links.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableSpan,
        correction: "Remove colspan, rowspan, and colwidth; express every column with one explicit cell in every row.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.markdownTable,
        correction:
          "Use a pipe header, a matching hyphen-only delimiter, at least one data row, and a blank line before the next block.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.markdownTableAlignment,
        correction: "Remove alignment colons from delimiter cells; alignment is not part of this contract.",
      }),
    ]),
  });
}

export const TABLE_REFERENCE = tableReference();
export const INLINE_FACTS_REFERENCE = inlineFactsReference();
const BACKGROUND_REFERENCE = backgroundReference();

export const SURFACE_STYLE_ATTRIBUTE = Object.freeze({
  name: "surfaceStyle", label: "Surface style", type: "string", default: null, optional: true,
  maxScalars: 40, availableIn: ".pm.json",
  help: "Only in .pm.json. Set attrs.surfaceStyle to a preset name or none. Omit it to inherit. Markdown inherits automatically. See help settings.",
});

export const SECTIONS_REFERENCE = Object.freeze({
  summary: "The :::section container for free-form pages: its fields, photo backgrounds, decorations, and where each block may sit.",
  node: Object.freeze({
    type: FREE_FORM_SECTION_REGISTRY.section.nodeType,
    label: FREE_FORM_SECTION_REGISTRY.section.label,
    help: FREE_FORM_SECTION_REGISTRY.section.help,
    minimumChildren: FREE_FORM_SECTION_REGISTRY.section.minimumChildren,
    additionalProperties: false,
    attrs: Object.freeze([...sectionAttributeReference(), SURFACE_STYLE_ATTRIBUTE]),
    content: "ordinary flow blocks or columns layouts; sections may not nest",
  }),
  pmJsonExample: Object.freeze({
    type: FREE_FORM_SECTION_REGISTRY.section.nodeType,
    attrs: Object.freeze({ surfaceStyle: "paper" }),
    content: Object.freeze([{ type: "paragraph", content: [{ type: "text", text: "Welcome." }] }]),
  }),
  markdownSyntax: ":::section {JSON object}\nordinary structured Markdown\n:::",
  example:
    ":::section {\"context\":\"inverted\",\"contentPadding\":\"standard\",\"surface\":\"none\"}\n## A real band\n\nOrdinary structured Markdown remains editable here.\n:::",
  topLevelOnly: true,
  defaults: Object.freeze(Object.fromEntries(
    Object.entries(FREE_FORM_SECTION_REGISTRY.section.attrs).map(([name, definition]) => [name, definition.default]),
  )),
  background: BACKGROUND_REFERENCE,
  decoration: decorationReference(),
  placementMatrix: placementMatrix(),
});
