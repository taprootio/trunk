// Generated from shared/breadcrumb-separators.ts by scripts/sync-field-validation.mjs. Do not edit.
export const BREADCRUMB_SEPARATOR_STYLES = ["arrow-filled", "chevron", "line-arrow", "slash", "none"];
export const BREADCRUMB_SEPARATOR_DEFAULT = BREADCRUMB_SEPARATOR_STYLES[0];
export const BREADCRUMB_TRAIL_ENDS = ["arrow-down-filled", "same", "none"];
export const BREADCRUMB_TRAIL_END_DEFAULT = BREADCRUMB_TRAIL_ENDS[0];
export const BREADCRUMB_WIDTHS = ["well", "reading"];
export const BREADCRUMB_WIDTH_DEFAULT = BREADCRUMB_WIDTHS[0];
export const BREADCRUMB_ALIGNMENTS = ["start", "center", "end"];
export const BREADCRUMB_ALIGNMENT_DEFAULT = BREADCRUMB_ALIGNMENTS[0];
export function normalizeBreadcrumbWidth(value) {
    return BREADCRUMB_WIDTHS.find(option => option === value) ?? BREADCRUMB_WIDTH_DEFAULT;
}
export function normalizeBreadcrumbAlignment(value) {
    return BREADCRUMB_ALIGNMENTS.find(option => option === value) ?? BREADCRUMB_ALIGNMENT_DEFAULT;
}
export function normalizeBreadcrumbSeparator(value) {
    return BREADCRUMB_SEPARATOR_STYLES.find(option => option === value) ?? BREADCRUMB_SEPARATOR_DEFAULT;
}
export function normalizeBreadcrumbTrailEnd(value) {
    return BREADCRUMB_TRAIL_ENDS.find(option => option === value) ?? BREADCRUMB_TRAIL_END_DEFAULT;
}
