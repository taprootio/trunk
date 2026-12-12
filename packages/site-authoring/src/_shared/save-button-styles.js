// Generated from shared/save-button-styles.ts by scripts/sync-field-validation.mjs. Do not edit.
/** How a place review's Save button looks (TR01473). The API's `PlaceReviewValues` agrees. */
export const SAVE_BUTTON_STYLES = ["filled", "outline"];
export const DEFAULT_SAVE_BUTTON_STYLE = SAVE_BUTTON_STYLES[0];
export function normalizeSaveButtonStyle(value) {
    return SAVE_BUTTON_STYLES.find(option => option === value) ?? DEFAULT_SAVE_BUTTON_STYLE;
}
