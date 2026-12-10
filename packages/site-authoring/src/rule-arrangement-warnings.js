// A divider's arrangement, size and side-rule length shape the artwork in horizontalRuleArtwork, and the side-rule length
// only applies between two rules (TR01482). Each warning names the field that does nothing and what it waits for.

const RULE_ARRANGEMENT_FIELDS = ["horizontalRuleArrangement", "horizontalRuleArtworkSize", "horizontalRuleLength"];

const isSet = value => value !== undefined && value !== null && value !== "";

/**
 * The fields the divider cannot show, in the order the catalog lists them, each with what it waits for. `stored` is
 * the site's saved style: a field the workspace leaves out keeps the site's value, so a push judges the effective
 * styles, and offline `validate` passes no `stored` and judges the workspace alone.
 */
export function inertRuleArrangementFields(style, stored) {
  const effective = field => Object.hasOwn(style ?? {}, field) ? style[field] : stored?.[field];
  if (!isSet(effective("horizontalRuleArtwork"))) {
    return RULE_ARRANGEMENT_FIELDS.filter(field => isSet(effective(field)))
      .map(field => ({ field, waitsFor: "horizontalRuleArtwork is set" }));
  }
  return isSet(effective("horizontalRuleLength")) && effective("horizontalRuleArrangement") !== "between-rules"
    ? [{ field: "horizontalRuleLength", waitsFor: "horizontalRuleArrangement is between-rules" }]
    : [];
}

/** A non-blocking note per inert field; the save still goes ahead. */
export function reportInertRuleArrangement(style, onProgress, stored) {
  const inert = inertRuleArrangementFields(style, stored);
  for (const { field, waitsFor } of inert) {
    onProgress(
      `Warning (appearance.horizontal_rule_arrangement_inert): ${field} does nothing until ${waitsFor} in settings/taproot-styles.json.`,
    );
  }
  return inert.map(({ field }) => field);
}
