// Generated from shared/article-appearance.ts by scripts/sync-field-validation.mjs. Do not edit.
import contract from "./article-appearance.json" with { type: "json" };
export const ARTICLE_APPEARANCE_FIELDS = Object.keys(contract);
export { contract as ARTICLE_APPEARANCE_CONTRACT };
export function isArticleAppearanceValue(field, value) {
    if (typeof value !== "string")
        return false;
    if (value === "")
        return true;
    const rule = contract[field];
    if ("values" in rule)
        return rule.values.includes(value);
    const fraction = rule.decimalPlaces ? `(?:\\.[0-9]{1,${rule.decimalPlaces}})?` : "";
    // Match the whole string, including when a newline is present at the end.
    if (!new RegExp(`^(?:0|[1-9][0-9]*)${fraction}(?![\\s\\S])`, "u").test(value))
        return false;
    const number = Number(value);
    return number >= rule.min && number <= rule.max;
}
