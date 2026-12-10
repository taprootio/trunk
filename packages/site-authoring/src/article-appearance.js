// Generated from shared/article-appearance.ts by scripts/sync-field-validation.mjs. Do not edit.
import contract from "./article-appearance.json" with { type: "json" };
export const ARTICLE_APPEARANCE_FIELDS = Object.keys(contract);
export { contract as ARTICLE_APPEARANCE_CONTRACT };
export const DEFAULT_READING_MEDIA_WIDTH = contract.readingMediaWidth.defaultValue;
export function isReadingLayoutField(field) {
    return field === "readingWidth" || field === "readingMediaWidth";
}
export function isArticleAppearanceValue(field, value) {
    if (typeof value !== "string")
        return false;
    if (value === "")
        return true;
    const rule = contract[field];
    if ("values" in rule)
        return rule.values.includes(value);
    return isNumericAppearanceValue(rule, value);
}
function isNumericAppearanceValue(rule, value) {
    const fraction = rule.decimalPlaces ? `(?:\\.[0-9]{1,${rule.decimalPlaces}})?` : "";
    // Match the whole string, including when a newline is present at the end. A leading minus is allowed for a
    // field whose range goes below zero, and "-0" is refused so one value has one spelling.
    if (!new RegExp(`^-?(?:0|[1-9][0-9]*)${fraction}(?![\\s\\S])`, "u").test(value))
        return false;
    const number = Number(value);
    if (value.startsWith("-") && number === 0)
        return false;
    return number >= rule.min && number <= rule.max
        && (rule.step === undefined || Number.isInteger((number - rule.min) / rule.step));
}
/** The stored spelling. Empty clears the reading width or inherits the default media width. */
export function normalizeReadingLayoutValue(field, value) {
    if (!isArticleAppearanceValue(field, value) || value === "")
        return "";
    if (field === "readingWidth")
        return String(Number(value));
    return value === DEFAULT_READING_MEDIA_WIDTH ? "" : value;
}
