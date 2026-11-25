// Generated from shared/recipe-page-options.ts by scripts/sync-field-validation.mjs. Do not edit.
export const RECIPE_JUMP_CONTROLS = ["none", "link", "button"];
export const DEFAULT_RECIPE_JUMP_CONTROL = RECIPE_JUMP_CONTROLS[0];
export const RECIPE_TAGS_ICONS = ["info", "tags", "category", "none"];
export const DEFAULT_RECIPE_TAGS_ICON = RECIPE_TAGS_ICONS[0];
export const RECIPE_TAGS_CONTENT = ["tags", "metadata", "both"];
export const DEFAULT_RECIPE_TAGS_CONTENT = RECIPE_TAGS_CONTENT[0];
export function normalizeRecipeTagsContent(value) {
    return RECIPE_TAGS_CONTENT.find(option => option === value) ?? DEFAULT_RECIPE_TAGS_CONTENT;
}
export function isRecipeJumpControl(value) {
    return RECIPE_JUMP_CONTROLS.some(option => option === value);
}
export function isRecipeTagsIcon(value) {
    return RECIPE_TAGS_ICONS.some(option => option === value);
}
export function normalizeRecipeJumpControl(value) {
    return isRecipeJumpControl(value) ? value : DEFAULT_RECIPE_JUMP_CONTROL;
}
export function normalizeRecipeTagsIcon(value) {
    return isRecipeTagsIcon(value) ? value : DEFAULT_RECIPE_TAGS_ICON;
}
