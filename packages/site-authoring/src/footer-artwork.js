// Generated from shared/footer-artwork.ts by scripts/sync-field-validation.mjs. Do not edit.
import { ARTWORK_FOOTER_FIELD, artworkFieldSlot, checkArtworkReferences, parseArtworkUse, resolveArtworkUse, ARTWORK_USE_KEYS, } from "./artwork.js";
// Footer artwork (TR01481): up to four artwork layers raised out of the footer's top edge. A layer is an artwork use
// (TR01479's validator owns those keys) plus the footer's own `height`, `align` and `repeat`. The C# mirror is
// Taproot.Domain/Styling/FooterArtworkValues.cs, and both read shared/footer-artwork-vectors.json.
export const FOOTER_ARTWORK_FIELD = ARTWORK_FOOTER_FIELD;
export const FOOTER_ARTWORK_MAX_LAYERS = 4;
export const FOOTER_ARTWORK_ALIGNS = ["start", "center", "end"];
export const FOOTER_ARTWORK_REPEATS = ["x", "none"];
export const FOOTER_ARTWORK_WIDE_HEIGHT_REM = { min: 1, max: 20 };
export const FOOTER_ARTWORK_COMPACT_HEIGHT_REM = { min: 0, max: 12 };
/** The footer keys of a layer, after the use keys in canonical text. */
export const FOOTER_ARTWORK_LAYER_KEYS = ["height", "align", "repeat"];
const DECIMAL_PLACES = 4;
const KNOWN_LAYER_KEYS = new Set([...ARTWORK_USE_KEYS, ...FOOTER_ARTWORK_LAYER_KEYS]);
const failure = (code, message) => ({ ok: false, code, message });
const layerPath = (index) => `${FOOTER_ARTWORK_FIELD}[${index}]`;
function record(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value
        : undefined;
}
/** A number from `min` to `max` with at most four decimals; negative zero becomes zero. */
function decimal(value, min, max) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
        return undefined;
    return Number(value.toFixed(DECIMAL_PLACES)) === value ? value + 0 : undefined;
}
function parseHeight(value, index) {
    const path = `${layerPath(index)}.height`;
    const height = record(value);
    if (height === undefined) {
        return failure("height_invalid", `${path} must be an object: { "wide": 1 to 20 rem, "compact": 0 to 12 rem }.`);
    }
    const stray = Object.keys(height).find(key => key !== "wide" && key !== "compact");
    if (stray !== undefined)
        return failure("height_invalid", `${path} has an unknown key '${stray}'. Use wide and compact.`);
    if (height.wide === undefined)
        return failure("height_wide_invalid", `${path}.wide is required: the layer's height in rem, 1 to 20.`);
    const wide = decimal(height.wide, FOOTER_ARTWORK_WIDE_HEIGHT_REM.min, FOOTER_ARTWORK_WIDE_HEIGHT_REM.max);
    if (wide === undefined) {
        return failure("height_wide_invalid", `${path}.wide must be between 1 and 20 rem with at most ${DECIMAL_PLACES} decimals.`);
    }
    if (height.compact === undefined)
        return { ok: true, height: { wide } };
    const compact = decimal(height.compact, FOOTER_ARTWORK_COMPACT_HEIGHT_REM.min, FOOTER_ARTWORK_COMPACT_HEIGHT_REM.max);
    return compact === undefined
        ? failure("height_compact_invalid", `${path}.compact must be between 0 and 12 rem with at most ${DECIMAL_PLACES} decimals.`)
        : { ok: true, height: { wide, compact } };
}
function parseLayer(value, index) {
    const path = layerPath(index);
    const input = record(value);
    if (input === undefined)
        return failure("layer_invalid", `${path} must be an object with an 'art' name and a 'height'.`);
    const stray = Object.keys(input).find(key => !KNOWN_LAYER_KEYS.has(key));
    if (stray !== undefined) {
        return failure("use_unknown_key", `${path} has an unknown key '${stray}'. Use ${[...KNOWN_LAYER_KEYS].join(", ")}.`);
    }
    const useInput = Object.fromEntries(Object.entries(input).filter(([key]) => !FOOTER_ARTWORK_LAYER_KEYS.includes(key)));
    const use = parseArtworkUse(useInput, artworkFieldSlot(FOOTER_ARTWORK_FIELD));
    if (!use.ok)
        return failure(use.code, `${path}: ${use.message}`);
    const height = parseHeight(input.height, index);
    if (!height.ok)
        return height;
    return placeLayer(input, { ...use.use, height: height.height }, path);
}
function placeLayer(input, layer, path) {
    const { align, repeat } = input;
    if (align !== undefined && !FOOTER_ARTWORK_ALIGNS.includes(align)) {
        return failure("align_invalid", `${path}.align must be one of ${FOOTER_ARTWORK_ALIGNS.map(item => `'${item}'`).join(", ")}.`);
    }
    if (repeat !== undefined && !FOOTER_ARTWORK_REPEATS.includes(repeat)) {
        return failure("repeat_invalid", `${path}.repeat must be one of ${FOOTER_ARTWORK_REPEATS.map(item => `'${item}'`).join(", ")}.`);
    }
    if (align !== undefined && align !== "start")
        layer.align = align;
    if (repeat !== undefined && repeat !== "x")
        layer.repeat = repeat;
    return { ok: true, layer };
}
/**
 * Checks `footerArtwork`, given as its stored JSON text or as a parsed array, and writes its canonical text: layers
 * in order, each layer's keys in the use order then `height`, `align`, `repeat`, a key dropped when it equals its
 * default (`align: start`, `repeat: x`). No layers is the empty string. Whether `art` names a library entry and
 * whether `context` is declared are reference checks (`checkFooterArtworkReferences`).
 */
export function parseFooterArtwork(value) {
    if (value === undefined || value === "")
        return { ok: true, layers: [], canonical: "" };
    let parsed = value;
    if (typeof value === "string") {
        try {
            parsed = JSON.parse(value);
        }
        catch {
            return failure("footer_artwork_invalid", `${FOOTER_ARTWORK_FIELD} must be a JSON array of up to ${FOOTER_ARTWORK_MAX_LAYERS} layers.`);
        }
    }
    if (!Array.isArray(parsed)) {
        return failure("footer_artwork_invalid", `${FOOTER_ARTWORK_FIELD} must be a JSON array of up to ${FOOTER_ARTWORK_MAX_LAYERS} layers.`);
    }
    if (parsed.length > FOOTER_ARTWORK_MAX_LAYERS) {
        return failure("footer_artwork_too_many_layers", `${FOOTER_ARTWORK_FIELD} holds at most ${FOOTER_ARTWORK_MAX_LAYERS} layers.`);
    }
    const layers = [];
    for (const [index, item] of parsed.entries()) {
        const layer = parseLayer(item, index);
        if (!layer.ok)
            return layer;
        layers.push(layer.layer);
    }
    return { ok: true, layers, canonical: layers.length === 0 ? "" : JSON.stringify(layers) };
}
/** Fills what a layer omits: the compact height is the wide height capped at the compact maximum; align is start and repeat is x. */
export function resolveFooterLayer(layer) {
    const { height, align, repeat, ...use } = layer;
    return {
        use: resolveArtworkUse(use),
        wide: height.wide,
        compact: height.compact ?? Math.min(height.wide, FOOTER_ARTWORK_COMPACT_HEIGHT_REM.max),
        align: align ?? "start",
        repeat: repeat ?? "x",
    };
}
/** Each layer's use, keyed by its indexed field, with the footer keys removed so the shared reference check can read it. */
export function footerArtworkUses(layers) {
    return layers.map(({ height: _height, align: _align, repeat: _repeat, ...use }, index) => ({ field: layerPath(index), use }));
}
/**
 * A reference problem's field with the part that failed: `footerArtwork[1].art` for an unknown library name,
 * `footerArtwork[1].context` for an undeclared context. Any other fault names the layer.
 */
export function footerArtworkReferenceField(problem) {
    if (problem.code === "art_unknown")
        return `${problem.field}.art`;
    if (problem.code === "context_undeclared")
        return `${problem.field}.context`;
    return problem.field;
}
/** Where the library and the layers meet. An invalid value names no layers; its own parse reports it. */
export function checkFooterArtworkReferences(library, value, sharedContexts) {
    const parsed = parseFooterArtwork(value);
    const uses = parsed.ok ? Object.fromEntries(footerArtworkUses(parsed.layers).map(({ field, use }) => [field, use])) : {};
    return checkArtworkReferences(library, uses, sharedContexts)
        .map(problem => ({ ...problem, field: footerArtworkReferenceField(problem) }));
}
