import {
  describePaintDerivation,
  ROLE_DERIVED_INK,
  ROLE_DERIVED_SURFACE,
  ROLE_TOKEN_PLAN,
  SEMANTIC_COLOR_NAMES,
  semanticToCSS,
} from "@taprootio/espalier/shared/theme";

import { BADGE_FOCUS_RING, getEspalierTokenManifest, supportsBadgeFocusRing } from "./espalier-shared.js";
import templateTokenReach from "./_shared/template-token-reach.json" with { type: "json" };

const DERIVATIONS = new Map();
for (const [role, slots] of Object.entries(ROLE_TOKEN_PLAN)) {
  for (const [slot, mappings] of Object.entries(slots)) {
    const key = `${role}.${slot}`;
    const derived = ROLE_DERIVED_INK.has(key) || ROLE_DERIVED_SURFACE.has(key);
    for (const [name, stop] of mappings) {
      DERIVATIONS.set(name, Object.freeze({ role, slot, defaultStop: derived ? "derived per scheme" : stop }));
    }
  }
}

const STATUS_NOTE = "Status color outside the role plan.";
const BORDER_PAINT_NOTES = [
  {
    token: "--esp-color-border",
    component: "esp-header",
    part: "header",
    state: "default",
    label: "header border value",
    folder: "header",
    text: "The header bottom hairline uses 1px of the context's border token, or the theme's "
      + "--esp-header-border-bottom-width.",
  },
  {
    token: "--esp-color-border",
    component: "esp-footer",
    part: "footer",
    state: "default",
    label: "footer border block start",
    folder: "footer",
    text: "The footer top hairline uses 1px of the context's border token.",
  },
  {
    token: "--esp-color-border",
    component: "esp-root",
    part: "blockquote",
    state: "default",
    label: "quote border-inline-start",
    folder: "shared",
    text: "--esp-blockquote-bar-color overrides the quote bar.",
  },
  {
    token: "--esp-color-border",
    component: "esp-root",
    part: "quote-mark",
    state: "default",
    label: "quote mark background",
    folder: "shared",
    text: "--esp-blockquote-glyph-color overrides the quote glyph. When unset, the glyph follows the bar.",
  },
];
// A form field's row repeats on layer2 to layer4: the layer is chosen by the surface the field sits on.
const FORM_FIELD_LAYER_NOTE = {
  token: "--esp-color-layer-N",
  component: "esp-input",
  part: "dynamic",
  state: "ordinary",
  label: "field surface layer fill",
  folder: "input",
  text: "A form field paints one layer above the surface it sits on: a field on a layer1 surface paints layer2, "
    + "on layer2 paints layer3, and on layer3 paints layer4.",
};
const formFieldLayerNote = (level) => ({ ...FORM_FIELD_LAYER_NOTE, token: `--esp-color-layer-${level}` });
const COMPONENT_PAINT_NOTES = {
  layer2: [formFieldLayerNote(2)],
  layer3: [formFieldLayerNote(3)],
  layer4: [formFieldLayerNote(4)],
  border: BORDER_PAINT_NOTES,
  headings: [1, 2, 3, 4].map((level) => ({
    token: "--esp-color-headings",
    component: "esp-root",
    part: `h${level}`,
    state: "default",
    label: `h${level} ink`,
    folder: "root",
    text: `--esp-heading-${level}-color overrides native h${level} ink.`,
  })),
};

// An alias is optional in a component paint. The owning token is the entry's key.
const COMPONENT_FIELDS = ["component", "part", "state", "label", "folder", "alias"];
const TEMPLATE_FIELDS = ["file", "markup", "part", "label"];
const TEMPLATE_PAINT = -1;
const CATALOG_FIELDS = [...new Set([...COMPONENT_FIELDS, ...TEMPLATE_FIELDS, "topics"])];
const PAGE_FIELDS = ["token", ...TEMPLATE_FIELDS, "topics"];

let manifestPaintsByCssName;

function getComponentPaints(name) {
  if (manifestPaintsByCssName === undefined) {
    manifestPaintsByCssName = new Map(getEspalierTokenManifest().tokens.map(({ name, paints }) => [name, paints]));
  }
  return manifestPaintsByCssName.get(semanticToCSS(name));
}

/** The components whose paint rows name this semantic token, in manifest order. */
export function getPaintingComponents(name) {
  return [...new Set((getComponentPaints(name) ?? []).map(({ component }) => component).filter(Boolean))];
}

export function getTokenDerivation(name) {
  return DERIVATIONS.get(name) ?? null;
}

function installedTemplatePaints() {
  return supportsBadgeFocusRing() ? templateTokenReach
    : templateTokenReach.filter(({ token, part }) => token !== BADGE_FOCUS_RING && part !== BADGE_FOCUS_RING);
}

export function getPageTokenReach(type) {
  return structuredClone(installedTemplatePaints().filter(({ topics }) => topics.includes(type)));
}

function paintNotesFor(name, paints) {
  const notes = [];
  for (const { text, ...identity } of COMPONENT_PAINT_NOTES[name] ?? []) {
    const paintIndex = paints.findIndex((paint) =>
      Object.entries(identity).every(([field, value]) => paint[field] === value)
    );
    if (paintIndex === -1) {
      throw new Error(`The installed Espalier manifest is missing the ${name} paint "${identity.label}".`);
    }
    notes.push({ paintIndex, text });
  }
  return notes;
}

function createCatalog(fields) {
  const dictionary = Object.fromEntries(fields.map((field) => [field, []]));
  const indexes = Object.fromEntries(fields.map((field) => [field, new Map()]));
  function intern(field, value) {
    const key = Array.isArray(value) ? JSON.stringify(value) : value;
    const index = indexes[field].get(key);
    if (index !== undefined) return index;
    const items = dictionary[field];
    indexes[field].set(key, items.length);
    items.push(value);
    return items.length - 1;
  }
  return { dictionary, intern };
}

export function encodePageTokenReach(paints) {
  const { dictionary, intern } = createCatalog(PAGE_FIELDS);
  const rows = paints.map((paint) => PAGE_FIELDS.map((field) => intern(field, paint[field])));
  return { dictionary, rows };
}

export function decodePageTokenReach({ dictionary, rows }) {
  return rows.map((row) => Object.fromEntries(
    PAGE_FIELDS.map((field, index) => [field, dictionary[field][row[index]]]),
  ));
}

/** Intern paint fields in first-use order and keep the release's paint row order. */
export function buildTokenPaintCatalog(names = SEMANTIC_COLOR_NAMES) {
  const { dictionary: paintCatalog, intern } = createCatalog(CATALOG_FIELDS);
  const templateRows = installedTemplatePaints();

  const tokens = Object.fromEntries([...names].map((name) => {
    const cssName = semanticToCSS(name);
    const componentRows = getComponentPaints(name);
    const componentPaints = componentRows.map((paint) =>
      COMPONENT_FIELDS.filter((field) => Object.hasOwn(paint, field)).map((field) => intern(field, paint[field]))
    );
    const templatePaints = [];
    for (const paint of templateRows) {
      if (paint.token !== cssName) continue;
      templatePaints.push([
        TEMPLATE_PAINT,
        ...TEMPLATE_FIELDS.map((field) => intern(field, paint[field])),
        ...paint.topics.map((topic) => intern("topics", topic)),
      ]);
    }
    const derivation = getTokenDerivation(name);
    const entry = {
      derivation,
      paints: [...componentPaints, ...templatePaints],
      ...(derivation === null ? { note: STATUS_NOTE } : {}),
    };
    const paintNotes = paintNotesFor(name, componentRows);
    if (paintNotes.length > 0) entry.paintNotes = paintNotes;
    return [name, entry];
  }));
  return { tokens, paintCatalog };
}

export function decodeTokenPaint(catalog, name, [first, ...rest]) {
  const token = semanticToCSS(name);
  if (first === TEMPLATE_PAINT) {
    const fields = TEMPLATE_FIELDS.map((field, index) => [field, catalog[field][rest[index]]]);
    return {
      token,
      ...Object.fromEntries(fields),
      topics: rest.slice(TEMPLATE_FIELDS.length).map((index) => catalog.topics[index]),
    };
  }
  const row = [first, ...rest];
  return {
    token,
    ...Object.fromEntries(row.map((index, fieldIndex) => {
      const field = COMPONENT_FIELDS[fieldIndex];
      return [field, catalog[field][index]];
    })),
  };
}

export function formatTokenPaints(tokens, paintCatalog) {
  const groups = new Map();
  for (const [name, entry] of Object.entries(tokens)) {
    const notes = new Map(entry.paintNotes?.map(({ paintIndex, text }) => [paintIndex, text]));
    for (const [index, row] of entry.paints.entries()) {
      const paint = decodeTokenPaint(paintCatalog, name, row);
      const group = paint.component ?? paint.file;
      if (!groups.has(group)) groups.set(group, []);
      const lines = groups.get(group);
      const details = [paint.markup, paint.part, paint.state, paint.alias].filter(Boolean).join(", ");
      lines.push(`    ${name} — ${paint.label} (${details})`);
      if (notes.has(index)) lines.push(`      ${notes.get(index)}`);
    }
  }
  return [...groups].flatMap(([group, lines]) => [`  ${group}`, ...lines]);
}

export function describeChromeToken(name, role) {
  const paints = getComponentPaints(name) ?? [];
  const folders = role === "header" ? ["menu", "header"] : ["footer"];
  const labels = new Set(folders.flatMap((folder) =>
    paints.filter((paint) => paint.folder === folder).map(({ label }) => label)
  ));
  return labels.size === 0 ? name : `${name} (${[...labels].slice(0, 4).join(", ")})`;
}

/**
 * A ground named in a chrome finding. A ground the paint compiler derives is not a token, so it is explained in
 * Espalier's own words with the color that was measured (TR01485 F8); any other ground reads as a token does.
 */
export function describeChromeGround(name, role, groundColor) {
  const explanation = describePaintDerivation(name);
  if (explanation === undefined) return describeChromeToken(name, role);
  const measured = groundColor === undefined ? "" : ` measured as ${groundColor}`;
  return `${name}${measured} (${explanation.replace(/\.$/u, "")})`;
}
