// Generated from shared/page-artwork.ts by scripts/sync-field-validation.mjs. Do not edit.
import { ARTWORK_USE_KEYS, artworkFootprint, decimal, parseArtworkUse, record, resolveArtworkUse, } from "./artwork.js";
import { CONTENT_WELL_MAX_REM } from "./content-inset.js";
// Page artwork layers (TR01480): library uses placed behind a Standard page. This file owns the setting's shape, its
// canonical text and the geometry both the generator and the CLI use to decide where an item can show. The C# mirror
// is Taproot.Domain/Styling/ArtworkBlock.PageLayers.cs, and both read shared/page-artwork-vectors.json.
export const PAGE_ARTWORK_FIELD = "pageArtwork";
export const PAGE_ARTWORK_MAX_ITEMS = 32;
const PAGE_ARTWORK_MAX_AUTHORED_ITEMS = PAGE_ARTWORK_MAX_ITEMS * 2;
export const PAGE_ARTWORK_MAX_BYTES = 32768;
export const PAGE_ARTWORK_ANCHORS = ["left", "right", "page", "margin-left", "margin-right"];
export const PAGE_ARTWORK_DEPTHS = ["back", "middle", "front"];
export const PAGE_ARTWORK_BANDS = ["margin", "behind"];
export const PAGE_ARTWORK_MOTION_AMPLITUDE = { parallax: 2, sway: 8 };
export const PAGE_ARTWORK_MOTION_MIN = 0.1;
/** The keys an item holds beyond its artwork use, in the order its canonical form writes them. */
export const PAGE_ARTWORK_PLACEMENT_KEYS = [
    "anchor", "x", "y", "width", "depth", "band", "showFrom", "repeat", "showUntil", "group", "overlap", "fade", "vary",
];
export const PAGE_ARTWORK_X_REM = { min: -50, max: 200 };
export const PAGE_ARTWORK_X_PERCENT = { min: 0, max: 100 };
export const PAGE_ARTWORK_Y_REM = { min: 0, max: 1000 };
export const PAGE_ARTWORK_WIDTH_REM = { min: 1, max: 120 };
export const PAGE_ARTWORK_SHOW_FROM_REM = { min: 20, max: 120 };
export const PAGE_ARTWORK_OVERLAP_MAX_REM = 12;
export const PAGE_ARTWORK_VARIATION_MAX = { width: 0.5, rotate: 45, y: 24, period: 0.5 };
const PAGE_ARTWORK_GROUP_NAME = /^[a-z][a-z0-9-]{0,31}$/u;
const PAGE_ARTWORK_SEED_MAX = 0xffffffff;
/** Espalier's compact breakpoint, in em: below it a default item is hidden. */
export const PAGE_ARTWORK_COMPACT_REM = 50;
/** A classic scrollbar, in rem at the browser's default 16px size; media queries ignore the theme's root size. */
export const PAGE_ARTWORK_SCROLLBAR_REM = 15 / 16;
const failure = (code, message) => ({ ok: false, code, message });
// An item's own opacity or blur replaces its depth's, so a stored `opacity: 1` must survive: a null default equals nothing.
const ITEM_SLOT = { allowContext: true, defaults: { opacity: null, blur: null } };
const USE_KEYS = new Set(ARTWORK_USE_KEYS);
const PLACEMENT_KEYS = new Set(PAGE_ARTWORK_PLACEMENT_KEYS);
const LEVEL_KEYS = new Set(["opacity", "blur", "motion"]);
const VARIATION_KEYS = Object.keys(PAGE_ARTWORK_VARIATION_MAX);
const quoted = (values) => values.map(value => `'${value}'`).join(", ");
const utf8Length = (text) => new TextEncoder().encode(text).length;
function definedFields(fields) {
    return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}
/** A string is the stored JSON text; anything else is a value the caller already parsed. */
function readJson(value) {
    if (typeof value !== "string")
        return { value };
    try {
        return { value: JSON.parse(value) };
    }
    catch {
        return undefined;
    }
}
function parseMotion(value) {
    const motion = record(value);
    const effect = motion?.effect;
    if (motion === undefined || (effect !== "parallax" && effect !== "sway") || Object.keys(motion).length !== 2)
        return null;
    const amplitude = decimal(motion.amplitude, PAGE_ARTWORK_MOTION_MIN, PAGE_ARTWORK_MOTION_AMPLITUDE[effect]);
    return amplitude === undefined ? null : { effect, amplitude };
}
function parseDepths(value) {
    const levels = record(value);
    if (levels === undefined) {
        return failure("depths_invalid", `pageArtwork.depths must be an object that names depth levels (${PAGE_ARTWORK_DEPTHS.join(", ")}).`);
    }
    const stray = Object.keys(levels).find(name => !PAGE_ARTWORK_DEPTHS.includes(name));
    if (stray !== undefined) {
        return failure("depth_name_invalid", `pageArtwork.depths has an unknown level '${stray}'. Use ${PAGE_ARTWORK_DEPTHS.join(", ")}.`);
    }
    const depths = {};
    for (const name of PAGE_ARTWORK_DEPTHS) {
        if (!Object.prototype.hasOwnProperty.call(levels, name))
            continue;
        const level = parseDepth(levels[name], `pageArtwork.depths.${name}`);
        if ("ok" in level)
            return level;
        if (Object.keys(level).length > 0)
            depths[name] = level;
    }
    return { ok: true, depths };
}
function parseDepth(value, label) {
    const level = record(value);
    const badKey = level === undefined ? undefined : Object.keys(level).find(key => !LEVEL_KEYS.has(key));
    if (level === undefined || badKey !== undefined) {
        return failure("depths_invalid", `${label} must be an object with only 'opacity', 'blur' and 'motion'.`);
    }
    const { motion: storedMotion, ...look } = level;
    // A level is a use of a placeholder name, so opacity and blur have one validator.
    const parsed = parseArtworkUse({ art: "depth", ...look });
    if (!parsed.ok)
        return failure(parsed.code, `${label}.${parsed.message}`);
    const motion = storedMotion === undefined || storedMotion === "none" ? undefined : parseMotion(storedMotion);
    if (motion === null) {
        return failure("motion_invalid", `${label}.motion must be 'none' or { effect, amplitude }: `
            + `parallax takes ${PAGE_ARTWORK_MOTION_MIN} to ${PAGE_ARTWORK_MOTION_AMPLITUDE.parallax} rem, `
            + `sway takes ${PAGE_ARTWORK_MOTION_MIN} to ${PAGE_ARTWORK_MOTION_AMPLITUDE.sway} degrees.`);
    }
    const { opacity, blur } = parsed.use;
    return definedFields({ opacity, blur, motion });
}
function numberKey(item, key, range, label, code, detail) {
    const parsed = decimal(item[key], range.min, range.max);
    return parsed ?? failure(code, `${label}.${key} must be a number from ${range.min} to ${range.max}${detail} with at most 4 decimals.`);
}
function parseItem(value, index) {
    const label = `pageArtwork.items[${index}]`;
    const input = record(value);
    if (input === undefined) {
        return failure("page_item_invalid", `${label} must be an object with 'art', 'anchor' and 'width'.`);
    }
    const stray = Object.keys(input).find(key => !USE_KEYS.has(key) && !PLACEMENT_KEYS.has(key));
    if (stray !== undefined) {
        return failure("page_item_unknown_key", `${label} has an unknown key '${stray}'. Use ${[...ARTWORK_USE_KEYS, ...PAGE_ARTWORK_PLACEMENT_KEYS].join(", ")}.`);
    }
    const parsed = parseArtworkUse(Object.fromEntries(Object.entries(input).filter(([key]) => USE_KEYS.has(key))), ITEM_SLOT);
    if (!parsed.ok)
        return failure(parsed.code, `${label}.${parsed.message}`);
    const position = parsePosition(input, label);
    if ("ok" in position)
        return position;
    const placement = parsePlacement(input, position, label);
    if ("ok" in placement)
        return placement;
    const visibility = parseVisibility(input, label);
    if ("ok" in visibility)
        return visibility;
    const { attached, ...layer } = placement;
    const extensions = parsePlacementExtensions(input, label, attached, visibility.repeat !== undefined, visibility.showFrom);
    if ("ok" in extensions)
        return extensions;
    return {
        ...definedFields({ repeat: visibility.repeat }),
        use: parsed.use,
        ...position,
        ...layer,
        ...definedFields({ showFrom: visibility.showFrom }),
        ...extensions,
    };
}
function floatingAnchor(anchor) {
    return anchor === "margin-left" || anchor === "margin-right";
}
function edgeAnchor(anchor) {
    return anchor === "left" || anchor === "right";
}
function parsePosition(input, label) {
    const { anchor } = input;
    if (!PAGE_ARTWORK_ANCHORS.includes(anchor)) {
        return failure("anchor_invalid", `${label}.anchor must be one of ${quoted(PAGE_ARTWORK_ANCHORS)}.`);
    }
    const x = parseHorizontalPosition(input, anchor, label);
    if (typeof x !== "number")
        return x;
    const y = input.y === undefined ? 0 : numberKey(input, "y", PAGE_ARTWORK_Y_REM, label, "y_invalid", " (rem from the top of the main content row)");
    if (typeof y !== "number")
        return y;
    const width = parseWidth(input.width);
    if (width === undefined) {
        return failure("width_invalid", `${label}.width must be a number or { min, max } from 1 to 120rem with at most 4 decimals, in ascending order.`);
    }
    return { anchor: anchor, x, y, ...width };
}
function parseHorizontalPosition(input, anchor, label) {
    if (input.x === undefined)
        return 0;
    if (anchor === "page")
        return numberKey(input, "x", PAGE_ARTWORK_X_PERCENT, label, "x_invalid", " (percent across the page)");
    if (floatingAnchor(anchor))
        return numberKey(input, "x", PAGE_ARTWORK_X_PERCENT, label, "x_invalid", " (percent of free margin)");
    return numberKey(input, "x", PAGE_ARTWORK_X_REM, label, "x_invalid", " (rem from the edge)");
}
function parsePlacement(input, position, label) {
    const depth = input.depth === undefined ? "back" : input.depth;
    if (!PAGE_ARTWORK_DEPTHS.includes(depth)) {
        return failure("depth_invalid", `${label}.depth must be one of ${quoted(PAGE_ARTWORK_DEPTHS)}.`);
    }
    const band = input.band === undefined ? "margin" : input.band;
    if (!PAGE_ARTWORK_BANDS.includes(band)) {
        return failure("band_invalid", `${label}.band must be one of ${quoted(PAGE_ARTWORK_BANDS)}.`);
    }
    return checkAnchoredWidth(position, depth, band, label);
}
function checkAnchoredWidth({ anchor, x, minWidth }, depth, band, label) {
    const floating = floatingAnchor(anchor);
    if (floating && band !== "margin")
        return failure("band_invalid", `${label}.band must be 'margin' for a floating anchor.`);
    const attached = band === "margin" && edgeAnchor(anchor) && x <= 0;
    if (minWidth !== undefined && !floating && !attached) {
        return failure("width_invalid", `${label}.width can vary only in a margin with a floating anchor or a left or right anchor at x <= 0.`);
    }
    return { depth, band, attached };
}
function parseVisibility(input, label) {
    const showFrom = input.showFrom === undefined
        ? undefined
        : numberKey(input, "showFrom", PAGE_ARTWORK_SHOW_FROM_REM, label, "show_from_invalid", " (em of viewport width)");
    if (typeof showFrom !== "number" && showFrom !== undefined)
        return showFrom;
    const repeat = input.repeat === undefined ? undefined : parseRepeat(input.repeat);
    if (input.repeat !== undefined && repeat === undefined) {
        return failure("page_repeat_invalid", `${label}.repeat needs a period from 2 to 200rem and an optional offset from 0 to 200rem.`);
    }
    return definedFields({ showFrom, repeat });
}
function parseWidth(value) {
    const fixed = decimal(value, PAGE_ARTWORK_WIDTH_REM.min, PAGE_ARTWORK_WIDTH_REM.max);
    if (fixed !== undefined)
        return { width: fixed };
    const input = record(value);
    if (input === undefined || Object.keys(input).length !== 2)
        return undefined;
    const minWidth = decimal(input.min, PAGE_ARTWORK_WIDTH_REM.min, PAGE_ARTWORK_WIDTH_REM.max);
    const width = decimal(input.max, PAGE_ARTWORK_WIDTH_REM.min, PAGE_ARTWORK_WIDTH_REM.max);
    return minWidth !== undefined && width !== undefined && minWidth <= width ? { minWidth, width } : undefined;
}
function parsePlacementExtensions(input, label, attached, repeats, showFrom) {
    const window = parseRevealWindow(input, label, showFrom);
    if ("ok" in window)
        return window;
    const { min, max } = PAGE_ARTWORK_SHOW_FROM_REM;
    const overlapNumber = parseOverlap(input.overlap);
    if (input.overlap !== undefined && (!attached || overlapNumber === undefined)) {
        return failure("overlap_invalid", `${label}.overlap needs { max } from 0 to ${PAGE_ARTWORK_OVERLAP_MAX_REM}rem and a left or right margin anchor at x <= 0.`);
    }
    const fade = parseFade(input.fade);
    if (input.fade !== undefined && fade === undefined) {
        return failure("fade_invalid", `${label}.fade needs increasing { from, to } viewport widths from ${min} to ${max}em.`);
    }
    const vary = parseVariation(input.vary, repeats);
    if (input.vary !== undefined && vary === undefined) {
        return failure("vary_invalid", `${label}.vary needs width or period from 0 to 0.5, rotate from 0 to 45 degrees, or y from 0 to 24rem. Period requires repeat.`);
    }
    return {
        ...window,
        ...definedFields({
            overlap: overlapNumber === undefined ? undefined : { max: overlapNumber },
            fade,
            vary: storedVariation(vary),
        }),
    };
}
function storedVariation(vary) {
    return vary && Object.keys(vary).length > 0 ? vary : undefined;
}
function parseRevealWindow(input, label, showFrom) {
    const { min, max } = PAGE_ARTWORK_SHOW_FROM_REM;
    const showUntil = decimal(input.showUntil, min, max);
    if (input.showUntil !== undefined && (showUntil === undefined || (showFrom !== undefined && showUntil <= showFrom))) {
        return failure("show_until_invalid", `${label}.showUntil must be a viewport width from ${min} to ${max}em, greater than showFrom when both are set.`);
    }
    const group = input.group;
    if (group !== undefined && (typeof group !== "string" || !PAGE_ARTWORK_GROUP_NAME.test(group))) {
        return failure("group_invalid", `${label}.group must start with a lowercase letter and use at most 32 lowercase letters, digits or hyphens.`);
    }
    return definedFields({ showUntil, group });
}
function parseOverlap(value) {
    const overlap = record(value);
    return overlap !== undefined && Object.keys(overlap).length === 1
        ? decimal(overlap.max, 0, PAGE_ARTWORK_OVERLAP_MAX_REM)
        : undefined;
}
function parseFade(value) {
    const fade = record(value);
    if (fade === undefined || Object.keys(fade).length !== 2)
        return undefined;
    const { min, max } = PAGE_ARTWORK_SHOW_FROM_REM;
    const from = decimal(fade.from, min, max);
    const to = decimal(fade.to, min, max);
    return from !== undefined && to !== undefined && from < to ? { from, to } : undefined;
}
function parseVariation(value, repeats) {
    const input = record(value);
    if (input === undefined)
        return undefined;
    const keys = Object.keys(input);
    if (keys.length === 0 || keys.some(key => !Object.prototype.hasOwnProperty.call(PAGE_ARTWORK_VARIATION_MAX, key)))
        return undefined;
    if (!repeats && Object.prototype.hasOwnProperty.call(input, "period"))
        return undefined;
    const variation = {};
    for (const key of VARIATION_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(input, key))
            continue;
        const amount = decimal(input[key], 0, PAGE_ARTWORK_VARIATION_MAX[key]);
        if (amount === undefined)
            return undefined;
        if (amount > 0)
            variation[key] = amount;
    }
    return variation;
}
function parseRepeat(value) {
    const input = record(value);
    if (input === undefined || Object.keys(input).some(key => key !== "period" && key !== "offset"))
        return undefined;
    const period = decimal(input.period, 2, 200);
    const offset = input.offset === undefined ? 0 : decimal(input.offset, 0, 200);
    if (period === undefined || offset === undefined)
        return undefined;
    return { period, ...(offset === 0 ? {} : { offset }) };
}
/** The item as stored: use keys in table order, then the placement keys, each default dropped. */
function canonicalItem(item) {
    return {
        ...item.use,
        ...definedFields({
            anchor: item.anchor,
            x: item.x === 0 ? undefined : item.x,
            y: item.y === 0 ? undefined : item.y,
            width: item.minWidth === undefined ? item.width : { min: item.minWidth, max: item.width },
            depth: item.depth === "back" ? undefined : item.depth,
            band: item.band === "margin" ? undefined : item.band,
            showFrom: item.showFrom,
            repeat: item.repeat,
            showUntil: item.showUntil,
            group: item.group,
            overlap: item.overlap,
            fade: item.fade,
            vary: item.vary,
        }),
    };
}
/**
 * Checks the page layers given as their stored JSON text or as a parsed object, and writes the canonical text:
 * depth levels in back, middle, front order with empty ones dropped, and each item in `canonicalItem` form. An empty
 * `items` list (with or without `depths`) is the empty string, the same value as an unset setting. `items` is always
 * required, so a `depths` block alone is refused rather than read as a clear. Whether `art` names a library entry
 * and whether `context` is declared are reference checks.
 */
export function parsePageArtwork(value) {
    if (value === "")
        return { ok: true, layers: { depths: {}, items: [] }, canonical: "" };
    const isWireValue = typeof value === "string";
    if (isWireValue && utf8Length(value) > PAGE_ARTWORK_MAX_BYTES) {
        return failure("page_too_large", `pageArtwork must be at most ${PAGE_ARTWORK_MAX_BYTES} bytes.`);
    }
    const source = readJson(value);
    const root = source === undefined ? undefined : record(source.value);
    if (root === undefined) {
        return failure("page_invalid", "pageArtwork must be a JSON object with an 'items' list, and optionally 'depths' and 'seed'.");
    }
    const parsed = parsePageRoot(root);
    if (!parsed.ok)
        return parsed;
    const items = parseLayerItems(parsed.items);
    if (!items.ok)
        return items;
    // The shape check bounds the nesting of inline workspace JSON before measuring its authored size.
    if (!isWireValue && utf8Length(JSON.stringify(root)) > PAGE_ARTWORK_MAX_BYTES) {
        return failure("page_too_large", `pageArtwork must be at most ${PAGE_ARTWORK_MAX_BYTES} bytes.`);
    }
    return canonicalPage(parsed.seed, parsed.depths, items.items);
}
const PAGE_ARTWORK_ROOT_KEYS = new Set(["depths", "items", "seed"]);
function validSeed(value) {
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= PAGE_ARTWORK_SEED_MAX;
}
function parsePageRoot(root) {
    const stray = Object.keys(root).find(key => !PAGE_ARTWORK_ROOT_KEYS.has(key));
    if (stray !== undefined) {
        return failure("page_unknown_key", `pageArtwork has an unknown key '${stray}'. Use seed, depths, items.`);
    }
    const { items } = root;
    if (!Array.isArray(items)) {
        return failure("page_invalid", "pageArtwork.items must be a list of artwork uses. Write { \"items\": [] } to clear every layer.");
    }
    if (items.length > PAGE_ARTWORK_MAX_AUTHORED_ITEMS) {
        return failure("page_too_many_items", `pageArtwork holds at most ${PAGE_ARTWORK_MAX_AUTHORED_ITEMS} authored items.`);
    }
    const seed = root.seed === undefined ? 0 : root.seed;
    if (!validSeed(seed)) {
        return failure("seed_invalid", `pageArtwork.seed must be a whole number from 0 to ${PAGE_ARTWORK_SEED_MAX}.`);
    }
    const depths = root.depths === undefined ? { ok: true, depths: {} } : parseDepths(root.depths);
    if (!depths.ok)
        return depths;
    return { ok: true, items, seed, depths: depths.depths };
}
function parseLayerItems(items) {
    const parsedItems = [];
    for (const [index, entry] of items.entries()) {
        const item = parseItem(entry, index);
        if ("ok" in item)
            return item;
        parsedItems.push(item);
    }
    for (const scheme of ["light", "dark"]) {
        const visible = parsedItems.filter(({ use }) => use.scheme === undefined || use.scheme === scheme).length;
        if (visible > PAGE_ARTWORK_MAX_ITEMS) {
            return failure("page_too_many_items", `pageArtwork holds at most ${PAGE_ARTWORK_MAX_ITEMS} items per color scheme. The ${scheme} scheme has ${visible}.`);
        }
    }
    return { ok: true, items: parsedItems };
}
function canonicalPage(seed, depths, parsedItems) {
    if (parsedItems.length === 0)
        return { ok: true, layers: { depths: {}, items: [] }, canonical: "" };
    const layers = { ...(seed === 0 ? {} : { seed }), depths, items: parsedItems };
    const hasDepths = Object.keys(layers.depths).length > 0;
    const canonical = JSON.stringify({
        ...(seed === 0 ? {} : { seed }),
        ...(hasDepths ? { depths: layers.depths } : {}),
        items: parsedItems.map(canonicalItem),
    });
    return utf8Length(canonical) > PAGE_ARTWORK_MAX_BYTES
        ? failure("page_too_large", `pageArtwork must be at most ${PAGE_ARTWORK_MAX_BYTES} bytes after normalization.`)
        : { ok: true, layers, canonical };
}
/** Each item's use under its settings key, for the reference check (`art` in the library, `context` declared). */
export function pageArtworkItemUses(layers) {
    return layers.items.map((item, index) => [`${PAGE_ARTWORK_FIELD}.items[${index}]`, item.use]);
}
/** The use an item draws: its depth level supplies the opacity and blur the item omits. */
export function resolvePageArtworkItem(item, depths) {
    const level = depths[item.depth];
    return resolveArtworkUse(item.use, {
        ...(level?.opacity === undefined ? {} : { opacity: level.opacity }),
        ...(level?.blur === undefined ? {} : { blur: level.blur }),
    });
}
/** The column the artwork margins clear, in rem. */
export function pageArtworkColumnRem(sheetMaxWidth, readingWidth) {
    const sheet = positiveWidth(sheetMaxWidth);
    const reading = positiveWidth(readingWidth);
    return reading === undefined
        ? sheet ?? CONTENT_WELL_MAX_REM
        : Math.min(reading, sheet ?? CONTENT_WELL_MAX_REM);
}
function positiveWidth(value) {
    const width = typeof value === "number" || typeof value === "string" ? Number(value) : Number.NaN;
    return Number.isFinite(width) && width > 0 ? width : undefined;
}
// The geometry below measures a layer of width L (rem), the inline size of the decoration wrapper.
const ROUND = 100;
const EPSILON = 1e-7;
/** The smallest multiple of 0.01 that is at least `value`. */
const roundUp = (value) => Number((Math.ceil(value * ROUND - EPSILON) / ROUND).toFixed(2));
/** The smallest multiple of 0.01 strictly above `value`. */
const roundAbove = (value) => Number(((Math.floor(value * ROUND + EPSILON) + 1) / ROUND).toFixed(2));
function boxHeightOf(width, aspect) {
    return width / (Number.isFinite(aspect) && aspect > 0 ? aspect : 1);
}
/**
 * Where an item can show. `use` is the resolved use (it carries the depth's blur and the rotation), so the
 * generator and the CLI warnings measure the same footprint. A `left` or `right` item's footprint is centered on the
 * unrotated box's center, `x + width/2` from the window edge; a `page` item's left edge is `x` percent of the layer.
 */
export function pageArtworkReach(use, placement, geometry) {
    const { anchor, x, width: w, band } = placement;
    const boxHeight = boxHeightOf(w, geometry.aspect);
    const footprint = artworkFootprint({ width: w, height: boxHeight, rotate: use.rotate, blur: use.blur });
    const W = footprint.width;
    const base = { footprint, boxHeight, noSafeDefault: false };
    const behind = band === "behind" ? PAGE_ARTWORK_COMPACT_REM : undefined;
    if (anchor !== "page") {
        const far = x + w / 2 + W / 2;
        const near = x + w / 2 - W / 2;
        if (far <= 0)
            return { ...base, offWindow: true, paintsFrom: 0 };
        return {
            ...base,
            offWindow: false,
            paintsFrom: Math.max(0, near),
            showFromDefault: behind ?? Math.max(PAGE_ARTWORK_COMPACT_REM, roundUp(geometry.column + 2 * Math.max(0, far))),
        };
    }
    return pageAnchorReach(x, w, geometry.column, base, behind);
}
function pageAnchorReach(x, w, column, base, behind) {
    const W = base.footprint.width;
    if (x >= 100 && w >= W)
        return { ...base, offWindow: true, paintsFrom: 0 };
    const paintsFrom = pagePaintEntry(x, w, W);
    if (behind !== undefined)
        return { ...base, offWindow: false, paintsFrom, showFromDefault: behind };
    // x < 50: the footprint's right edge clears the column. x > 50: its left edge does. At 50 the layer width drops out.
    const need = x < 50 ? column / 2 + w / 2 + W / 2 : column / 2 + W / 2 - w / 2;
    const slope = Math.abs(0.5 - x / 100);
    if (x === 50 && need > 0)
        return { ...base, offWindow: false, noSafeDefault: true, paintsFrom };
    const fit = need <= 0 ? 0 : roundUp(need / slope);
    const paint = paintsFrom > 0 ? roundAbove(paintsFrom) : 0;
    return { ...base, offWindow: false, paintsFrom, showFromDefault: Math.max(PAGE_ARTWORK_COMPACT_REM, fit, paint) };
}
function pagePaintEntry(x, width, footprintWidth) {
    return x >= 100 || width <= footprintWidth ? 0 : (width - footprintWidth) / (2 * (1 - x / 100));
}
/** Responsive width grows in the decoration layer, which can be narrower than the viewport by a scrollbar. */
export const PAGE_ARTWORK_GROWTH_FROM = 50;
export const PAGE_ARTWORK_GROWTH_TO = 90;
export const PAGE_ARTWORK_UNDER_TEXT_ALPHA = 0.12;
export function isAdaptivePageArtworkItem(item) {
    return item.minWidth !== undefined || item.overlap !== undefined || item.anchor.startsWith("margin-");
}
const bounded = (value, min, max) => Math.min(max, Math.max(min, value));
/** Stable per-item variation. Each field has its own salt so adding a field cannot move another one. */
export function resolvePageArtworkVariation(item, seed = 0, index) {
    const { vary, minWidth, width } = item;
    if (vary === undefined)
        return item;
    const jitter = (salt) => {
        let sample = Math.imul((seed | 0) ^ (index + 1), 0x9e3779b1) ^ salt;
        sample = Math.imul(sample ^ (sample >>> 16), 0x85ebca6b);
        sample = Math.imul(sample ^ (sample >>> 13), 0xc2b2ae35);
        return ((sample ^ (sample >>> 16)) >>> 0) / 0xffffffff * 2 - 1;
    };
    const scale = 1 + jitter(1) * (vary.width ?? 0);
    const variedWidth = bounded(width * scale, minWidth ?? PAGE_ARTWORK_WIDTH_REM.min, minWidth === undefined ? PAGE_ARTWORK_WIDTH_REM.max : width);
    const variedMin = minWidth === undefined ? undefined : bounded(minWidth * scale, minWidth, width);
    return {
        ...item,
        width: variedWidth,
        ...(variedMin === undefined ? {} : { minWidth: variedMin }),
        ...variedArtworkRotation(item.use, vary.rotate, jitter(2)),
        y: bounded(item.y + jitter(3) * (vary.y ?? 0), PAGE_ARTWORK_Y_REM.min, PAGE_ARTWORK_Y_REM.max),
        ...variedArtworkRepeat(item.repeat, vary.period, jitter(4)),
    };
}
function variedArtworkRotation(use, rotation, jitter) {
    if (rotation === undefined)
        return {};
    const angle = (use.rotate ?? 0) + jitter * rotation;
    return { use: { ...use, rotate: ((angle + 540) % 360) - 180 } };
}
function variedArtworkRepeat(repeat, variation, jitter) {
    if (repeat === undefined || variation === undefined)
        return {};
    return { repeat: { ...repeat, period: bounded(repeat.period * (1 + jitter * variation), 2, 200) } };
}
/** Minimum width that leaves room for the smallest drawing and its allowed reach into the column. */
export function pageArtworkAdaptiveReach(use, item, geometry) {
    const minWidth = item.minWidth ?? item.width;
    const footprint = pageArtworkReach(use, item, geometry).footprint;
    const widthFactor = footprint.width / item.width;
    const floating = item.anchor.startsWith("margin-");
    const needed = widthFactor * minWidth + (floating ? 0 : item.x - (item.overlap?.max ?? 0));
    const firstFit = roundUp(geometry.column + 2 * Math.max(0, needed));
    const widthToReachEdge = floating ? 0 : -item.x / widthFactor;
    let firstPaint = 0;
    if (widthToReachEdge >= item.width) {
        firstPaint = Number.POSITIVE_INFINITY;
    }
    else if (widthToReachEdge >= minWidth) {
        const progress = (widthToReachEdge - minWidth) / (item.width - minWidth);
        firstPaint = roundAbove(PAGE_ARTWORK_GROWTH_FROM + progress * (PAGE_ARTWORK_GROWTH_TO - PAGE_ARTWORK_GROWTH_FROM));
    }
    return { widthFactor, minWidth, threshold: Math.max(firstFit, firstPaint) };
}
export function pageArtworkReveal(item, reach, adaptive) {
    const fixedFit = defaultMarginFit(item, reach);
    const viewport = item.showFrom ?? (item.band === "behind" ? PAGE_ARTWORK_COMPACT_REM : undefined);
    const fit = adaptive?.threshold ?? fixedFit;
    const entry = adaptive === undefined ? fixedPaintEntry(item, reach) : undefined;
    return {
        viewport,
        layer: entry === undefined ? fit : Math.max(entry, fit ?? 0),
        wide: adaptive !== undefined || fixedFit !== undefined,
    };
}
function defaultMarginFit(item, reach) {
    return item.showFrom === undefined && item.band === "margin" ? reach.showFromDefault : undefined;
}
function fixedPaintEntry(item, reach) {
    return reach.paintsFrom > 0 && (item.showUntil !== undefined || item.group !== undefined)
        ? roundAbove(reach.paintsFrom)
        : undefined;
}
export function combinePageArtworkReveals(first, second) {
    const later = (left, right) => left === undefined ? right : right === undefined ? left : Math.max(left, right);
    return { viewport: later(first.viewport, second.viewport), layer: later(first.layer, second.layer), wide: first.wide || second.wide };
}
function estimateViewportStart(reveal, scrollbar) {
    return Math.max(reveal.viewport ?? 0, reveal.layer === undefined ? 0 : reveal.layer + scrollbar, reveal.wide ? roundAbove(PAGE_ARTWORK_COMPACT_REM) : 0);
}
const line = (slope, offset) => ({ slope, offset });
const at = ({ slope, offset }, layer) => slope * layer + offset;
/** The footprint's left and right edges as lines in the layer width. */
function footprintEdges(placement, boxWidth, W) {
    const { anchor, x } = placement;
    const centerFromEdge = x + boxWidth / 2;
    if (anchor === "left")
        return { left: line(0, centerFromEdge - W / 2), right: line(0, centerFromEdge + W / 2) };
    if (anchor === "right")
        return { left: line(1, -(centerFromEdge + W / 2)), right: line(1, -(centerFromEdge - W / 2)) };
    const left = line(x / 100, boxWidth / 2 - W / 2);
    return { left, right: line(left.slope, left.offset + W) };
}
/**
 * Whether an explicit `showFrom` can reveal a margin item over the content column. The visibility range is in
 * viewport width (a media query) while the paint and column ranges are in layer width, the viewport less the
 * scrollbar. The column is the well through 50em and the sheet's width above it. Touching edges do not overlap.
 */
export function pageArtworkOverlaps(use, placement, input) {
    const scrollbar = input.scrollbarRem ?? PAGE_ARTWORK_SCROLLBAR_REM;
    const reach = pageArtworkReach(use, placement, input);
    if (reach.offWindow)
        return false;
    const edges = footprintEdges(placement, placement.width, reach.footprint.width);
    const start = input.showFrom - scrollbar;
    const end = (input.showUntil ?? Number.POSITIVE_INFINITY) - scrollbar;
    if (end <= start)
        return false;
    const wellThrough = PAGE_ARTWORK_COMPACT_REM - scrollbar;
    // Conditions that must all be positive, for a column `columnLeft` to `columnRight`.
    const conditions = (columnLeft, columnRight) => [
        line(edges.right.slope - columnLeft.slope, edges.right.offset - columnLeft.offset),
        line(columnRight.slope - edges.left.slope, columnRight.offset - edges.left.offset),
        edges.right,
        line(1 - edges.left.slope, -edges.left.offset),
    ];
    const columnAt = (layer, cap) => {
        if (layer <= cap)
            return { left: line(0, 0), right: line(1, 0) };
        return { left: line(0.5, -cap / 2), right: line(0.5, cap / 2) };
    };
    const capAt = (viewport) => (viewport > PAGE_ARTWORK_COMPACT_REM ? input.column : CONTENT_WELL_MAX_REM);
    // The item is visible from `start` inclusive, so a single width there can overlap (800px with a sheet that is not yet on).
    if (positiveAtStart(start, columnAt(start, capAt(input.showFrom)), conditions))
        return true;
    const cuts = [...new Set([0, wellThrough, CONTENT_WELL_MAX_REM, input.column, start])].sort((a, b) => a - b);
    for (const [index, from] of cuts.entries()) {
        const to = cuts[index + 1] ?? Number.POSITIVE_INFINITY;
        const middle = Number.isFinite(to) ? (from + to) / 2 : from + 1;
        const column = columnAt(middle, capAt(middle + scrollbar));
        if (hasPositiveInterval(conditions(column.left, column.right), Math.max(from, start), Math.min(to, end)))
            return true;
    }
    return false;
}
function positiveAtStart(start, { left, right }, conditions) {
    return start > 0 && conditions(left, right).every(condition => at(condition, start) > EPSILON);
}
function hasPositiveInterval(conditions, low, high) {
    for (const { slope, offset } of conditions) {
        if (Math.abs(slope) < EPSILON) {
            if (offset <= EPSILON)
                high = Number.NEGATIVE_INFINITY;
        }
        else if (slope > 0) {
            low = Math.max(low, -offset / slope);
        }
        else {
            high = Math.min(high, -offset / slope);
        }
    }
    return high - low > EPSILON;
}
const rem = (value) => `${Number(value.toFixed(2))}rem`;
function warningLayers(layers, input, scrollbar) {
    const groups = new Map();
    const drawn = layers.items.map((authored, index) => {
        const item = resolvePageArtworkVariation(authored, layers.seed, index);
        const use = resolvePageArtworkItem(item, layers.depths);
        const geometry = { aspect: input.aspectOf(use.art), column: input.column };
        const reach = pageArtworkReach(use, item, geometry);
        const adaptive = isAdaptivePageArtworkItem(item) ? pageArtworkAdaptiveReach(use, item, geometry) : undefined;
        const eligible = adaptive === undefined
            ? !reach.offWindow && (item.showFrom !== undefined || !reach.noSafeDefault)
            : Number.isFinite(adaptive.threshold);
        const reveal = pageArtworkReveal(item, reach, adaptive);
        if (eligible && item.group !== undefined) {
            const previous = groups.get(item.group);
            groups.set(item.group, previous === undefined ? reveal : combinePageArtworkReveals(previous, reveal));
        }
        return { item, index, use, geometry, reach, adaptive, reveal, eligible };
    });
    return drawn.map(({ eligible, ...layer }) => {
        const reveal = eligible && layer.item.group !== undefined ? groups.get(layer.item.group) ?? layer.reveal : layer.reveal;
        return {
            ...layer,
            reveal,
            from: eligible ? estimateViewportStart(reveal, scrollbar) : Number.POSITIVE_INFINITY,
            until: layer.item.showUntil ?? Number.POSITIVE_INFINITY,
        };
    });
}
function requestedOverlap(layer, viewport, scrollbar) {
    const { item, adaptive, geometry } = layer;
    if (adaptive === undefined || item.overlap === undefined)
        return 0;
    const available = Math.max(0, viewport - scrollbar);
    const margin = Math.max(0, (available - geometry.column) / 2);
    const growth = bounded((available - PAGE_ARTWORK_GROWTH_FROM) / (PAGE_ARTWORK_GROWTH_TO - PAGE_ARTWORK_GROWTH_FROM), 0, 1);
    const desired = adaptive.minWidth + (item.width - adaptive.minWidth) * growth;
    return item.x + adaptive.widthFactor * desired - margin;
}
/** Sample the changes in visibility and the roots of each piecewise linear overlap calculation. */
function overlapWidths(layers, column, scrollbar) {
    const splits = [...new Set([20, column + scrollbar, PAGE_ARTWORK_GROWTH_FROM + scrollbar, PAGE_ARTWORK_GROWTH_TO + scrollbar])]
        .sort((a, b) => a - b);
    const cuts = new Set(splits);
    for (const layer of layers) {
        if (Number.isFinite(layer.from))
            cuts.add(layer.from);
        if (Number.isFinite(layer.until))
            cuts.add(layer.until);
        if (layer.adaptive === undefined && layer.reach.paintsFrom > 0)
            cuts.add(layer.reach.paintsFrom + scrollbar);
        addOverlapCrossings(layer, scrollbar, splits, cuts);
    }
    const sorted = [...cuts].sort((a, b) => a - b);
    return sorted.flatMap((width, index) => [width, (width + (sorted[index + 1] ?? width + 1)) / 2]);
}
function addOverlapCrossings(layer, scrollbar, splits, cuts) {
    const cap = layer.item.overlap?.max;
    if (cap === undefined)
        return;
    for (const [index, start] of splits.entries()) {
        const finish = splits[index + 1] ?? start + 1;
        const amount = requestedOverlap(layer, start, scrollbar);
        const slope = (requestedOverlap(layer, finish, scrollbar) - amount) / (finish - start);
        if (Math.abs(slope) < EPSILON)
            continue;
        for (const limit of [0, cap]) {
            const crossing = start + (limit - amount) / slope;
            if (crossing > start && (index === splits.length - 1 || crossing < finish))
                cuts.add(crossing);
        }
    }
}
function adaptiveOverlapWarnings(layers, input, scrollbar) {
    if (!layers.some(layer => layer.item.overlap !== undefined))
        return [];
    const warnings = [];
    const capped = new Set();
    let densityReported = false;
    for (const width of overlapWidths(layers, input.column, scrollbar)) {
        const visible = layers.filter(({ from, until, reach, adaptive }) => width >= from && width < until && (adaptive !== undefined || (!reach.offWindow && width - scrollbar > reach.paintsFrom)));
        const underText = visible.filter(layer => {
            const cap = layer.item.overlap?.max;
            if (cap === undefined)
                return false;
            const reach = requestedOverlap(layer, width, scrollbar);
            if (reach > cap + EPSILON && !capped.has(layer.index)) {
                warnings.push({
                    code: "appearance.page_artwork_overlap_capped",
                    index: layer.index,
                    message: `${PAGE_ARTWORK_FIELD}.items[${layer.index}] would reach more than ${rem(cap)} into the text near ${Number(width.toFixed(2))}em. The overlap cap limits the paint.`,
                });
                capped.add(layer.index);
            }
            return cap > 0 && reach > EPSILON;
        });
        if (densityReported)
            continue;
        for (const scheme of ["light", "dark"]) {
            const inScheme = ({ use }) => (use.scheme === undefined || use.scheme === scheme)
                && (typeof use.opacity === "number" ? use.opacity : use.opacity[scheme]) > 0;
            const overlapping = underText.filter(inScheme);
            const count = visible.filter(inScheme).length;
            if (overlapping.length * 3 > count) {
                warnings.push({
                    code: "appearance.page_artwork_overlap_density",
                    index: overlapping[0].index,
                    message: `${overlapping.length} of ${count} visible page artwork layers can reach under text in the ${scheme} scheme near ${Number(width.toFixed(2))}em. Keep overlap to a third of visible layers.`,
                });
                densityReported = true;
                break;
            }
        }
    }
    return warnings;
}
/** Non-blocking checks shared by validate and theme push. */
export function pageArtworkWarnings(layers, input) {
    const scrollbar = input.scrollbarRem ?? PAGE_ARTWORK_SCROLLBAR_REM;
    const drawn = warningLayers(layers, input, scrollbar);
    const warnings = drawn.flatMap(layer => {
        const label = `${PAGE_ARTWORK_FIELD}.items[${layer.index}]`;
        const warning = hiddenArtworkWarning(layer, label) ?? fixedOverlapWarning(layer, label, input.scrollbarRem);
        return warning === undefined ? [] : [warning];
    });
    const adaptive = adaptiveOverlapWarnings(drawn, input, scrollbar);
    if (scrollbar === 0 || !layers.items.some(item => item.overlap !== undefined))
        return [...warnings, ...adaptive];
    // A width window can fit on browsers with overlay scrollbars even when it misses with classic scrollbars.
    const key = ({ code, index }) => code === "appearance.page_artwork_overlap_density" ? code : `${code}:${index}`;
    const seen = new Set(adaptive.map(key));
    const overlay = adaptiveOverlapWarnings(warningLayers(layers, input, 0), input, 0);
    return [...warnings, ...adaptive, ...overlay.filter(warning => !seen.has(key(warning)))];
}
function hiddenArtworkWarning({ item, index, reach, adaptive, reveal, until }, label) {
    if (adaptive === undefined ? reach.offWindow : !Number.isFinite(adaptive.threshold)) {
        return {
            code: "appearance.page_artwork_never_shown",
            index,
            message: `${label} never paints: its whole footprint is outside the window. Move it inward, make it wider, or remove it.`,
        };
    }
    const earliest = estimateViewportStart(reveal, 0);
    if (item.showUntil !== undefined && earliest >= until) {
        return {
            code: "appearance.page_artwork_never_shown",
            index,
            message: `${label} may reach its ${item.showUntil}em cutoff before there is space to show it at the default font size. Raise showUntil or move the art closer to the window edge.`,
        };
    }
    return undefined;
}
function fixedOverlapWarning({ item, index, use, geometry, reach, adaptive, from }, label, scrollbarRem) {
    if (adaptive !== undefined || item.band === "behind")
        return undefined;
    if (reach.noSafeDefault && item.showFrom === undefined) {
        return {
            code: "appearance.page_artwork_never_shown",
            index,
            message: `${label} never shows by default: no page width puts it clear of the content column. Move it off the center or use band 'behind'.`,
        };
    }
    if (item.showFrom !== undefined && pageArtworkOverlaps(use, item, { ...geometry, showFrom: from, showUntil: item.showUntil, scrollbarRem: scrollbarRem })) {
        const guidance = reach.showFromDefault === undefined
            ? "No safe default exists for this placement. Move it off the center or use band 'behind'."
            : `Remove showFrom to use the default of ${rem(reach.showFromDefault)} of layer width.`;
        return {
            code: "appearance.page_artwork_overlaps_content",
            index,
            message: `${label} can overlap the content column when shown from ${from}em of viewport width. ${guidance}`,
        };
    }
    return undefined;
}
