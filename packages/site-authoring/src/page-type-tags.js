// Generated from shared/page-type-tags.ts by scripts/sync-field-validation.mjs. Do not edit.
/** The reserved tag for each page type, including legacy free-form assignments. */
export const PAGE_TYPE_TAGS = Object.freeze([
    { name: "Article", slug: "article" },
    { name: "Album", slug: "album" },
    { name: "Recipe", slug: "recipe" },
    { name: "Place Review", slug: "place-review" },
    { name: "Free Form", slug: "free-form" },
]);
const systemNames = new Set(PAGE_TYPE_TAGS.map(({ name }) => name.toLowerCase()));
export const SYSTEM_PAGE_TYPE_TAG_SLUGS = Object.freeze(PAGE_TYPE_TAGS.map(({ slug }) => slug));
const systemSlugs = new Set(SYSTEM_PAGE_TYPE_TAG_SLUGS);
/** A legacy site can have a reserved name and a different slug, or the reverse. */
export function isSystemPageTypeTag(name, slug) {
    return systemNames.has(name.toLowerCase()) || systemSlugs.has(slug.toLowerCase());
}
