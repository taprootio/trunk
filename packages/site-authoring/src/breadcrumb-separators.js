// Generated from shared/breadcrumb-separators.ts by scripts/sync-field-validation.mjs. Do not edit.
export const BREADCRUMB_SEPARATOR_STYLES = ["arrow-filled", "chevron", "line-arrow", "slash", "none"];
export const BREADCRUMB_SEPARATOR_DEFAULT = BREADCRUMB_SEPARATOR_STYLES[0];
export const BREADCRUMB_TRAIL_ENDS = ["arrow-down-filled", "same", "none"];
export const BREADCRUMB_TRAIL_END_DEFAULT = BREADCRUMB_TRAIL_ENDS[0];
export function normalizeBreadcrumbSeparator(value) {
    return BREADCRUMB_SEPARATOR_STYLES.find(option => option === value) ?? BREADCRUMB_SEPARATOR_DEFAULT;
}
export function normalizeBreadcrumbTrailEnd(value) {
    return BREADCRUMB_TRAIL_ENDS.find(option => option === value) ?? BREADCRUMB_TRAIL_END_DEFAULT;
}
