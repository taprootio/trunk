// Generated from shared/page-tag-badge-modes.ts by scripts/sync-field-validation.mjs. Do not edit.
export const PAGE_TAG_BADGE_MODES = ["none", "page", "page-and-cards"];
export const DEFAULT_PAGE_TAG_BADGES = PAGE_TAG_BADGE_MODES[0];
export function normalizePageTagBadges(value) {
    return PAGE_TAG_BADGE_MODES.find(option => option === value) ?? DEFAULT_PAGE_TAG_BADGES;
}
