import definitions from "@taprootio/espalier/css/fonts/font-definitions.json" with { type: "json" };

import { CLI_BINARY_NAME, FONT_WEIGHT_DEFAULTS_RULE } from "./constants.js";
import { formatFixedValues } from "./styling-fixed-values.js";

/**
 * `help fonts` (TR01188): the font families a published site can load, read
 * from the catalog Espalier ships with the CLI. A theme's font fields name a
 * family from it; the generator fetches that family's faces at publish time.
 *
 * The whole catalog is larger than one result may be, so the topic lists the
 * categories and `help fonts <category>` lists one category's families.
 */

/** A catalog variant is `regular`, `italic`, or a weight with an optional `italic`. */
function variantWeight(variant) {
  return variant === "regular" || variant === "italic" ? 400 : Number.parseInt(variant, 10);
}

// Only upright weights: a publish loads one upright face per font field (and the body family's bold
// face), and the browser slants them for italics.
const FAMILIES = Object.freeze(definitions.map((definition) => {
  // A family whose catalog entry lists the optical-size axis is requested over its whole range (TR01476).
  const opticalSize = definition.axes?.find(({ tag }) => tag === "opsz");
  return Object.freeze({
    family: definition.family,
    category: definition.category,
    weights: Object.freeze(definition.variants.filter((variant) => !variant.endsWith("italic")).map(variantWeight)),
    ...(opticalSize === undefined ? {} : { opticalSize: Object.freeze({ min: opticalSize.min, max: opticalSize.max }) }),
  });
}));

export const FONT_CATEGORIES = Object.freeze([...new Set(FAMILIES.map((entry) => entry.category))]);

const DETAILS = Object.freeze([
  "Set fontBody, fontHeadings, fontBrand, fontMonospace or fontMenu in settings/taproot-styles.json to a CSS "
  + "font-family list that starts with a family from this catalog, spelled exactly as listed (the match is "
  + "case-sensitive), such as \"Inter, sans-serif\". Finish with a CSS generic family: sans-serif, serif or "
  + "monospace, or cursive for a handwriting family. A first family that is not listed is not loaded: the page "
  + "falls back to the rest of the list, so a misspelled name publishes quietly in a fallback font.",
  "Each font field's weight (fontWeightBody and the others) must be one of that family's weights; normal means 400 "
  + "and bold 700. Any other weight, or lighter or bolder, would fail the publish for a catalog family, so validate "
  + `and theme push refuse it and name the nearest weight the family has. ${FONT_WEIGHT_DEFAULTS_RULE} `
  + "Brand also inherits the headings family.",
  "A family with a single upright face fails at any other weight. Young Serif lists only regular (400), so "
  + "headings set in it fail at the default 700 until fontWeightHeadings is normal, and a brand that inherits it "
  + "needs fontWeightBrand set to normal too; set each failing field and only those. A single-face family whose "
  + "face is not 400 takes that weight instead of normal: Buda has only 300, so its failing field is set to 300. "
  + "validate and theme push name each failing field and the value to set.",
  "A publish loads one upright face per font field and serves it from the site itself; visitors never contact a "
  + "font service. It also declares a bold companion for the body family when the family has a heavier upright face "
  + "(700 for a 400 body when the family has 700; otherwise the heavier face the browser would pick, such as 800 for Coda); a family with only a regular face, such as ABeeZee, still renders synthesized bold. "
  + "That face adds no preload of its own, though headings or another font field that selects the same face "
  + "can still preload it. Italic text is the browser slanting "
  + "these faces. A family with no weights offers only italics and cannot be used.",
  "A family marked optical size in this catalog has a variable optical-size (opsz) axis, which a publish loads "
  + "over its whole range so the browser draws large text with finer detail and small text with sturdier forms. "
  + "That face is a larger file than the static face of the same weight, which costs first-load bytes on a page "
  + "that uses it. The browser applies the axis by itself (font-optical-sizing stays auto); the theme has no field "
  + "to choose an optical size. A family without the mark loads as before.",
]);

const FIXED_VALUES = Object.freeze([Object.freeze({
  name: "fonts.requestedAxes",
  value: "ital,wght@0,<weight>",
  where: "Publish requests only ital (at 0, the upright face) and wght (at the font field's configured weight), "
    + "and the same two axes for the body family's bold companion face, where the family has one. A family marked "
    + "optical size in this catalog is requested with fonts.requestedAxesOpticalSize instead. Publish never requests "
    + "SOFT, WONK, wdth or slnt.",
  source: "Taproot publish font requests",
}), Object.freeze({
  name: "fonts.requestedAxesOpticalSize",
  value: "ital,opsz,wght@0,<min>..<max>,<weight>",
  where: "For a family marked optical size, publish also requests opsz over the family's whole range, <min>..<max> "
    + "as listed for it by help fonts, so large text uses the optical-size master and the browser picks the size "
    + "from the text size. The same applies to the body family's bold companion face.",
  source: "Taproot publish font requests",
})]);

/** The catalog's categories, or one category's families. */
export function getFontCatalogReference(category) {
  const base = {
    title: "Font catalog",
    summary: "The font families a published site can load, by category, with the weights each offers.",
    usage: `${CLI_BINARY_NAME} help fonts [category] [--json]`,
    details: DETAILS,
    fixedValues: FIXED_VALUES,
  };
  if (category === undefined) {
    return Object.freeze({
      ...base,
      familyCount: FAMILIES.length,
      categories: Object.freeze(FONT_CATEGORIES.map((name) => Object.freeze({
        category: name,
        familyCount: FAMILIES.filter((entry) => entry.category === name).length,
        helpCommand: `${CLI_BINARY_NAME} help fonts ${name}`,
      }))),
    });
  }
  if (!FONT_CATEGORIES.includes(category)) return undefined;
  const families = FAMILIES.filter((entry) => entry.category === category)
    .map(({ family, weights, opticalSize }) =>
      Object.freeze({ family, weights, ...(opticalSize === undefined ? {} : { opticalSize }) }));
  return Object.freeze({ ...base, category, familyCount: families.length, families: Object.freeze(families) });
}

export function formatFontCatalog(reference) {
  const header = `${reference.title}\n${reference.summary}\n\nUsage: ${reference.usage}\n\n${
    reference.details.map((detail) => `- ${detail}`).join("\n")
  }${formatFixedValues(reference.fixedValues)}\n`;
  if (reference.families === undefined) {
    return `${header}${reference.familyCount} families:\n${
      reference.categories.map((entry) =>
        `  ${entry.category.padEnd(14)}${String(entry.familyCount).padStart(4)}  ${entry.helpCommand}`
      ).join("\n")
    }\n\nAdd --json for stable machine-readable output.\n`;
  }
  const width = Math.max(...reference.families.map(({ family }) => family.length)) + 2;
  return `${header}${reference.familyCount} ${reference.category} families and their weights:\n${
    reference.families.map(({ family, weights, opticalSize }) =>
      `  ${family.padEnd(width)}${weights.length > 0 ? weights.join(" ") : "none (italic only; cannot be used)"}${
        opticalSize === undefined ? "" : `  [optical size ${opticalSize.min}..${opticalSize.max}]`
      }`
    ).join("\n")
  }\n\nAdd --json for the same list as stable machine-readable output.\n`;
}
