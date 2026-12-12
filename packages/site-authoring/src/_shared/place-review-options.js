// Generated from shared/place-review-options.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * What a place review's card holds and where its verdict sits (TR01482). The API's `PlaceReviewValues` agrees.
 * `address` leaves the facts below the card. `summary` and `split` fold them in.
 */
export const PLACE_CARD_LAYOUTS = ["address", "summary", "split"];
export const DEFAULT_PLACE_CARD_LAYOUT = PLACE_CARD_LAYOUTS[0];
export const PLACE_CARD_WIDTHS = ["fit", "full"];
export const DEFAULT_PLACE_CARD_WIDTH = PLACE_CARD_WIDTHS[0];
/** `top` is above the review, `card` is the card's last row, `end` is after the review. */
export const PLACE_VERDICT_POSITIONS = ["top", "card", "end"];
export const DEFAULT_PLACE_VERDICT_POSITION = PLACE_VERDICT_POSITIONS[0];
export const PLACE_VERDICT_ALIGNMENTS = ["start", "center", "end"];
export const DEFAULT_PLACE_VERDICT_ALIGNMENT = PLACE_VERDICT_ALIGNMENTS[0];
export const PLACE_VERDICT_LABELS = ["start", "center", "end", "hidden"];
export const DEFAULT_PLACE_VERDICT_LABEL = PLACE_VERDICT_LABELS[0];
/** How a place review's Save button sits in the byline. */
export const SAVE_BUTTON_ALIGNMENTS = ["inline", "end"];
export const DEFAULT_SAVE_BUTTON_ALIGNMENT = SAVE_BUTTON_ALIGNMENTS[0];
export function normalizePlaceCardLayout(value) {
    return PLACE_CARD_LAYOUTS.find(option => option === value) ?? DEFAULT_PLACE_CARD_LAYOUT;
}
export function normalizePlaceCardWidth(value) {
    return PLACE_CARD_WIDTHS.find(option => option === value) ?? DEFAULT_PLACE_CARD_WIDTH;
}
export function normalizePlaceVerdictPosition(value) {
    return PLACE_VERDICT_POSITIONS.find(option => option === value) ?? DEFAULT_PLACE_VERDICT_POSITION;
}
export function normalizePlaceVerdictAlignment(value) {
    return PLACE_VERDICT_ALIGNMENTS.find(option => option === value) ?? DEFAULT_PLACE_VERDICT_ALIGNMENT;
}
export function normalizePlaceVerdictLabel(value) {
    return PLACE_VERDICT_LABELS.find(option => option === value) ?? DEFAULT_PLACE_VERDICT_LABEL;
}
export function normalizeSaveButtonAlignment(value) {
    return SAVE_BUTTON_ALIGNMENTS.find(option => option === value) ?? DEFAULT_SAVE_BUTTON_ALIGNMENT;
}
