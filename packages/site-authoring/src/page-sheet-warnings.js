// The sheet's radius, inset and shadow shape a sheet that exists only while pageSheetMaxWidth is set (TR01475).
const SHEET_SHAPE_FIELDS = ["pageSheetRadius", "pageSheetBlockInset", "pageSheetElevation"];

/** Shape fields the page cannot show yet, in the order the catalog lists them. */
export function inertPageSheetFields(style) {
  const set = (name) => typeof style?.[name] === "string" && style[name] !== "";
  return set("pageSheetMaxWidth") ? [] : SHEET_SHAPE_FIELDS.filter(set);
}

/** A non-blocking note per inert field; the save still goes ahead. */
export function reportInertPageSheetFields(style, onProgress) {
  const fields = inertPageSheetFields(style);
  for (const field of fields) {
    onProgress(
      "Warning (appearance.page_sheet_inert): " + field + " does nothing until pageSheetMaxWidth is set in "
        + "settings/taproot-styles.json.",
    );
  }
  return fields;
}
