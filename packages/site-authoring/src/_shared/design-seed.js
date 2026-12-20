// Generated from shared/design-seed.ts by scripts/sync-field-validation.mjs. Do not edit.
export const DESIGN_VERSION = 1;
export const DESIGN_GEOMETRY = [
    "pageSheetMaxWidth", "pageSheetRadius", "pageSheetBlockInset", "pageSheetElevation", "readingWidth",
    "cornerArtworkSize", "cornerArtworkInset", "horizontalRuleArrangement", "horizontalRuleArtworkSize",
    "horizontalRuleLength",
];
export const DESIGN_SCHEMES = ["light", "dark"];
export const DESIGN_THEME_FIELDS = [
    "seedColor", "lightness.surface", "contexts.feature.lightness.surface", "contexts.feature.lightness.raised1",
    "contexts.feature.lightness.border", "fontBody", "fontHeadings", "fontWeightBody", "fontWeightHeadings",
    "borderRadius", "typeRatio", "spaceRatio", "canvas",
];
export const DESIGN_STYLE_FIELDS = [...DESIGN_GEOMETRY, "cornerArtwork", "horizontalRuleArtwork", "pageArtwork"];
export const DESIGN_GLOBAL_FIELDS = ["listingCardInteraction", "listingCardContext", "cta"];
export const DESIGN_PATHS = [
    ...DESIGN_SCHEMES.flatMap(scheme => DESIGN_THEME_FIELDS.map(field => `${scheme}.${field}`)),
    ...DESIGN_STYLE_FIELDS.map(field => `style.${field}`),
    ...DESIGN_GLOBAL_FIELDS,
];
