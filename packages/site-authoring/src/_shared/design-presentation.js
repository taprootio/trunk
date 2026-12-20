// Generated from shared/design-presentation.ts by scripts/sync-field-validation.mjs. Do not edit.
import { isArticleAppearanceValue } from "./article-appearance.js";
import { ARTWORK_USE_KEYS, artworkFieldSlot, parseArtworkUse } from "./artwork.js";
import { CTA_DECORATION_FIELDS } from "./cta-decoration-paint.js";
import { fail, identifier, object } from "./design-checks.js";
import { DESIGN_GEOMETRY, DESIGN_PATHS } from "./design-seed.js";
import { LATEST_POSTS_INTERACTIONS } from "./latest-posts-settings.js";
import { PAGE_ARTWORK_DEPTHS, PAGE_ARTWORK_PLACEMENT_KEYS, PAGE_ARTWORK_VARIATION_MAX, parsePageArtwork, } from "./page-artwork.js";
function pattern(rule, message) {
    return (value, field) => {
        if (typeof value !== "string" || !rule.test(value))
            fail(field, message);
    };
}
function range(min, max, integer = false) {
    return (value, field) => {
        if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max
            || (integer && !Number.isInteger(value))) {
            fail(field, `Expected ${integer ? "a whole number" : "a number"} from ${min} to ${max}.`);
        }
    };
}
function oneOf(allowed) {
    return (value, field) => {
        if (typeof value !== "string" || !allowed.includes(value)) {
            fail(field, `Expected ${allowed.map(choice => JSON.stringify(choice)).join(", ")}.`);
        }
    };
}
function assetReference(value, field, assets, raster = false) {
    const id = identifier(value, field);
    const asset = assets.find(entry => entry.id === id);
    if (asset === undefined)
        fail(field, "Unknown catalogue asset.", "unresolved");
    if (raster && asset.kind !== "raster")
        fail(field, "Expected a raster asset.");
}
function useReferences(use, field, assets) {
    assetReference(use.art, `${field}.art`, assets);
    if (use.context !== undefined && use.context !== "feature") {
        fail(`${field}.context`, "Only the feature context belongs to this design.", "unresolved");
    }
}
const OPTIONAL_USE_KEYS = ARTWORK_USE_KEYS.filter(key => key !== "art");
const ARTWORK_FAILURE_KEYS = {
    art_invalid: "art",
    paint_invalid: "paint",
    fill_not_token: "fill",
    fill_invalid: "fill",
    context_invalid: "context",
    context_not_allowed: "context",
    opacity_invalid: "opacity",
    blur_invalid: "blur",
    flip_invalid: "flip",
    rotate_invalid: "rotate",
    scheme_invalid: "scheme",
};
function artworkUse(setting) {
    return (value, field, assets) => {
        if (value === null)
            return;
        const data = object(value, field, ["art"], OPTIONAL_USE_KEYS);
        const parsed = parseArtworkUse(data, artworkFieldSlot(setting));
        if (!parsed.ok) {
            const key = ARTWORK_FAILURE_KEYS[parsed.code];
            fail(key === undefined ? field : `${field}.${key}`, parsed.message);
        }
        useReferences(parsed.use, field, assets);
    };
}
function pageFailureField(problem, field) {
    if (problem.code === "page_too_many_items")
        return `${field}.items`;
    // The shared settings parser includes the relative location in its diagnostic text.
    const location = /^pageArtwork((?:\.[a-z][a-zA-Z]*|\[\d+\])*)(?: has an unknown (?:key|level) '([\s\S]*)'\.)?/u;
    const match = location.exec(problem.message);
    const suffix = match?.[1] ?? "";
    return match?.[2] === undefined ? `${field}${suffix}` : `${field}${suffix}.${match[2]}`;
}
function pageArtwork(value, field, assets) {
    const data = object(value, field, ["items"], ["seed", "depths"]);
    const parsed = parsePageArtwork(data);
    if (!parsed.ok)
        fail(pageFailureField(parsed, field), parsed.message);
    parsed.layers.items.forEach(({ use }, index) => useReferences(use, `${field}.items[${index}]`, assets));
}
const CTA_VISUAL_FIELDS = {
    anchor: CTA_DECORATION_FIELDS.anchor,
    paint: CTA_DECORATION_FIELDS.paint,
    opacity: CTA_DECORATION_FIELDS.opacity,
    inlineSizePercent: CTA_DECORATION_FIELDS.inlineSizePercent,
};
// The seed contract supplies one image per scheme at every viewport width.
const DESIGN_CTA_IMAGES = ["image", "darkImage"];
const CTA_KEYS = [...DESIGN_CTA_IMAGES, ...Object.keys(CTA_VISUAL_FIELDS)];
function cta(value, field, assets) {
    if (value === null)
        return;
    const data = object(value, field, CTA_KEYS);
    for (const key of DESIGN_CTA_IMAGES)
        assetReference(data[key], `${field}.${key}`, assets, true);
    for (const [key, rule] of Object.entries(CTA_VISUAL_FIELDS)) {
        const check = "values" in rule ? oneOf(rule.values) : range(rule.minimum, rule.maximum, rule.type === "integer");
        check(data[key], `${field}.${key}`, assets);
    }
}
const unit = range(0, 1);
const CANVAS_KEYS = ["assetId", "opacity"];
function canvas(value, field, assets) {
    if (value === null)
        return;
    const data = object(value, field, CANVAS_KEYS);
    assetReference(data.assetId, `${field}.assetId`, assets, true);
    unit(data.opacity, `${field}.opacity`, assets);
}
const fontFamily = pattern(/^(?:(["'])[\p{L}\p{N}][\p{L}\p{M}\p{N} -]*\1, *)?(?:system-ui|serif|sans-serif|monospace)(?![\s\S])/u, "Use a generic font family or a quoted family followed by a generic fallback.");
const fontWeight = pattern(/^[1-9]00(?![\s\S])/u, "Use a font weight string from 100 to 900 in steps of 100.");
function ratio(value, field) {
    if (typeof value !== "number" || !(value > 1 && value <= 2)) {
        fail(field, "Use a ratio greater than 1 and at most 2.");
    }
}
const themeChecks = {
    seedColor: pattern(/^#[0-9a-f]{6}(?![\s\S])/iu, "Use a six-digit hex color."),
    lightness: { surface: unit },
    contexts: { feature: { lightness: { surface: unit, raised1: unit, border: unit } } },
    fontBody: fontFamily,
    fontHeadings: fontFamily,
    fontWeightBody: fontWeight,
    fontWeightHeadings: fontWeight,
    borderRadius: range(0, 2),
    typeRatio: ratio,
    spaceRatio: ratio,
    canvas,
};
function geometry(setting) {
    return (value, field) => {
        if (!isArticleAppearanceValue(setting, value))
            fail(field, "Invalid article appearance value.");
    };
}
const geometryChecks = Object.fromEntries(DESIGN_GEOMETRY.map(key => [key, geometry(key)]));
const presentationChecks = {
    light: themeChecks,
    dark: themeChecks,
    style: {
        ...geometryChecks,
        cornerArtwork: artworkUse("cornerArtwork"),
        horizontalRuleArtwork: artworkUse("horizontalRuleArtwork"),
        pageArtwork,
    },
    listingCardInteraction: oneOf(["", ...LATEST_POSTS_INTERACTIONS]),
    listingCardContext: oneOf(["", "feature"]),
    cta,
};
function childField(field, key) {
    return field === "" ? key : `${field}.${key}`;
}
function checkGroup(value, group, assets, field) {
    const data = object(value, field, Object.keys(group));
    for (const [key, check] of Object.entries(group)) {
        const child = childField(field, key);
        if (typeof check === "function")
            check(data[key], child, assets);
        else
            checkGroup(data[key], check, assets, child);
    }
}
export function checkPresentation(value, assets, field) {
    checkGroup(value, presentationChecks, assets, field);
}
export function checkDesignValue(path, value, assets, field) {
    let check = presentationChecks;
    for (const key of path.split(".")) {
        if (typeof check === "function" || !Object.prototype.hasOwnProperty.call(check, key))
            fail(field, "Unknown design write path.");
        check = check[key];
    }
    if (typeof check !== "function")
        fail(field, "Expected a design leaf path.");
    check(value, field, assets);
}
// Protection can be narrower than the atomic slot being replaced.
const useMembers = [
    ...ARTWORK_USE_KEYS, "opacity.light", "opacity.dark", "fill.from", "fill.to", "fill.direction",
];
const itemMembers = new Set([
    ...useMembers, ...PAGE_ARTWORK_PLACEMENT_KEYS, "width.min", "width.max", "repeat.period", "repeat.offset",
    "fade.from", "fade.to", "overlap.max", ...Object.keys(PAGE_ARTWORK_VARIATION_MAX).map(key => `vary.${key}`),
]);
const depthMembers = ["opacity", "opacity.light", "opacity.dark", "blur", "motion", "motion.effect", "motion.amplitude"];
const protectedMembers = new Set([
    ...CTA_KEYS.map(key => `cta.${key}`),
    ...["light", "dark"].flatMap(scheme => CANVAS_KEYS.map(key => `${scheme}.canvas.${key}`)),
    ...useMembers.map(key => `style.cornerArtwork.${key}`),
    ...useMembers.filter(key => key !== "context").map(key => `style.horizontalRuleArtwork.${key}`),
    "style.pageArtwork.seed", "style.pageArtwork.items", "style.pageArtwork.depths",
    ...PAGE_ARTWORK_DEPTHS.flatMap(key => {
        const level = `style.pageArtwork.depths.${key}`;
        return [level, ...depthMembers.map(member => `${level}.${member}`)];
    }),
]);
export function isProtectionPath(path) {
    if (DESIGN_PATHS.some(key => key === path || key.startsWith(path + ".")))
        return true;
    if (protectedMembers.has(path))
        return true;
    const item = /^style\.pageArtwork\.items\.(?:0|[1-9]\d*)(?:\.(.+))?$/u.exec(path);
    return item !== null && (item[1] === undefined || itemMembers.has(item[1]));
}
