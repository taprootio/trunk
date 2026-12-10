// Generated from shared/latest-posts-settings.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * The Latest Posts component's settings rules, shared by the generator's
 * renderer and the editor's form and preview so all three agree on what a
 * stored value means.
 *
 * This file is the canonical source. The generator and the UX editor each keep
 * an identical copy (see `shared/css-validation.ts` for why the generator
 * cannot import from `shared/` directly); a parity test keeps them in step.
 */
export const LATEST_POSTS_MAX_COUNT = 12;
/** How a card answers a pointer or keyboard focus; grow is the look cards have always had (TR01434). */
export const LATEST_POSTS_INTERACTIONS = ["grow", "lift", "press", "none"];
/** Where a card's title sits: over its image, or in the card body below it (TR01483). Overlay is the look cards have always had. */
export const LISTING_CARD_LAYOUTS = ["overlay", "below"];
export const LISTING_CARD_LAYOUT_DEFAULT = LISTING_CARD_LAYOUTS[0];
/** The shape of a card's image: the theme's own corners, square corners, or an arch (TR01483). */
export const LISTING_CARD_IMAGE_SHAPES = ["theme", "square", "arch"];
export const LISTING_CARD_IMAGE_SHAPE_DEFAULT = LISTING_CARD_IMAGE_SHAPES[0];
/** The widest border the site listing card default accepts; the API's `ListingCardValues.MaxBorderWidth` agrees (TR01438). */
export const LISTING_CARD_BORDER_WIDTH_MAX = 20;
export const LATEST_POSTS_DEFAULTS = Object.freeze({
    count: 6,
    columns: 3,
    // Cards are bordered unless an author sets 0 (TR00930).
    borderWidth: 1,
    bannerScheme: "auto",
    interaction: "grow",
});
const COLUMN_CHOICES = new Set([1, 2, 3, 4]);
const BANNER_SCHEMES = new Set(["auto", "light", "dark"]);
function finiteNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
export function latestPostsCount(value) {
    if (value === "all")
        return value;
    const count = finiteNumber(value);
    return count === undefined
        ? LATEST_POSTS_DEFAULTS.count
        : Math.min(Math.max(Math.round(count), 1), LATEST_POSTS_MAX_COUNT);
}
/** Grid columns. A single post spans the full width whatever was saved. */
export function latestPostsColumns(value, count) {
    if (count === 1)
        return 1;
    return COLUMN_CHOICES.has(value) ? value : LATEST_POSTS_DEFAULTS.columns;
}
/** `fallback` is the site's listing card default for a list that leaves the width out (TR01438). */
export function latestPostsBorderWidth(value, fallback = LATEST_POSTS_DEFAULTS.borderWidth) {
    // Only an absent option follows the site; a stored value that cannot be read keeps today's default.
    if (value === undefined)
        return fallback;
    const width = finiteNumber(value);
    return width === undefined || width < 0 ? LATEST_POSTS_DEFAULTS.borderWidth : Math.round(width);
}
/** `auto` follows the page scheme. */
export function latestPostsBannerScheme(value) {
    return BANNER_SCHEMES.has(value)
        ? value
        : LATEST_POSTS_DEFAULTS.bannerScheme;
}
/** `fallback` is the site's listing card default for a list that leaves the interaction out (TR01438). */
export function latestPostsInteraction(value, fallback = LATEST_POSTS_DEFAULTS.interaction) {
    if (value === undefined)
        return fallback;
    return LATEST_POSTS_INTERACTIONS.includes(value)
        ? value
        : LATEST_POSTS_DEFAULTS.interaction;
}
/** An unknown or empty layout is the overlay look cards have always had. */
export function listingCardLayout(value) {
    return LISTING_CARD_LAYOUTS.includes(value)
        ? value
        : LISTING_CARD_LAYOUT_DEFAULT;
}
/** An unknown or empty shape follows the theme. */
export function listingCardImageShape(value) {
    return LISTING_CARD_IMAGE_SHAPES.includes(value)
        ? value
        : LISTING_CARD_IMAGE_SHAPE_DEFAULT;
}
/** The site's border width is a whole number of pixels within its limit, else the default; a list's own override keeps its looser rule. */
function listingCardBorderWidth(value) {
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= LISTING_CARD_BORDER_WIDTH_MAX
        ? value
        : LATEST_POSTS_DEFAULTS.borderWidth;
}
/** Unset preferences give the look cards had before the site setting existed. */
export function resolveListingCardDefaults(preferences) {
    return {
        interaction: latestPostsInteraction(preferences?.listingCardInteraction),
        borderWidth: listingCardBorderWidth(preferences?.listingCardBorderWidth),
        context: typeof preferences?.listingCardContext === "string" ? preferences.listingCardContext : "",
        layout: listingCardLayout(preferences?.listingCardLayout),
        imageShape: listingCardImageShape(preferences?.listingCardImageShape),
    };
}
