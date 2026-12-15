// Generated from shared/artwork.ts by scripts/sync-field-validation.mjs. Do not edit.
import { RECIPE_TAGS_BAR_COLOR_TOKENS } from "./brand-color.js";
import { BREADCRUMB_ARTWORK_MAX_BYTES, parseBreadcrumbArtwork } from "./breadcrumb-artwork.js";
// The artwork library and the artwork block (TR01479). A site names its images once, and every
// slot that draws artwork holds a "use" of one of them. This file owns both shapes. The C# mirror is
// Taproot.Domain/Styling/ArtworkBlock.cs, and both read shared/artwork-vectors.json.
export const ARTWORK_LIBRARY_FIELD = "artworkLibrary";
export const ARTWORK_FOOTER_FIELD = "footerArtwork";
export const ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME = 16;
export const ARTWORK_LIBRARY_MAX_ENTRIES = ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME * 2;
export const ARTWORK_LIBRARY_MAX_BYTES = 65536;
export const ARTWORK_SVG_MAX_BYTES = BREADCRUMB_ARTWORK_MAX_BYTES;
export const ARTWORK_NAME = /^[a-z][a-z0-9-]{0,39}$/u;
export const ARTWORK_COLOR_TOKENS = RECIPE_TAGS_BAR_COLOR_TOKENS;
export const ARTWORK_DIRECTIONS = ["to bottom", "to top", "to left", "to right"];
export const ARTWORK_FLIPS = ["none", "x", "y", "both"];
export const ARTWORK_PAINTS = ["mask", "original"];
export const ARTWORK_SCHEMES = ["light", "dark", "both"];
export const ARTWORK_BLUR_MAX_REM = 0.5;
export const ARTWORK_ROTATE_MAX_DEGREES = 180;
/** The keys of a use, in the order its canonical form writes them. */
export const ARTWORK_USE_KEYS = ["art", "paint", "fill", "context", "opacity", "blur", "flip", "rotate", "scheme"];
/** The place verdict holds one or two uses and a default size (TR01482). */
export const ARTWORK_VERDICT_FIELD = "placeVerdictArtwork";
export const VERDICT_ARTWORK_MAX_ITEMS = 2;
export const VERDICT_ARTWORK_MIN_SIZE = 1;
export const VERDICT_ARTWORK_MAX_SIZE = 6;
/** The divider is a void `hr`, which cannot hold a context host, so its use takes no context. */
export const ARTWORK_CONTEXTLESS_FIELDS = new Set(["horizontalRuleArtwork"]);
// The same name grammar as the theme contexts a use can name (theme-contexts.ts); whether a name is declared is a reference check.
const CONTEXT_NAME = /^[a-z][a-z0-9-]*$/u;
const IMAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
// Numbers are stored with at most four decimals, so every language writes the same canonical text.
const DECIMAL_PLACES = 4;
const KNOWN_USE_KEYS = new Set(ARTWORK_USE_KEYS);
/** What an omitted key means in the block itself. A slot can supply other defaults (see `ArtworkSlot`). */
export const ARTWORK_DEFAULTS = {
    paint: "mask",
    fill: "--esp-color-headings",
    opacity: 1,
    blur: 0,
    flip: "none",
    rotate: 0,
};
const failure = (code, message) => ({ ok: false, code, message });
export function record(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value
        : undefined;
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
function parseEntry(name, value) {
    const entry = record(value);
    const keys = entry === undefined ? [] : Object.keys(entry);
    const key = keys.length === 1 ? keys[0] : undefined;
    if (entry === undefined || (key !== "svg" && key !== "imageId")) {
        return failure("entry_invalid", `Library entry '${name}' must hold exactly one of 'svg' (geometry) or 'imageId'.`);
    }
    if (key === "imageId") {
        const { imageId } = entry;
        return typeof imageId === "string" && IMAGE_ID.test(imageId)
            ? { imageId }
            : failure("image_id_invalid", `Library entry '${name}' needs an imageId in the lowercase form Taproot returns.`);
    }
    return parseLibrarySvg(name, entry.svg);
}
function parseLibrarySvg(name, value) {
    if (String(JSON.stringify(value)).length > ARTWORK_SVG_MAX_BYTES) {
        return failure("svg_too_large", `Library entry '${name}' holds more than ${ARTWORK_SVG_MAX_BYTES} bytes of SVG geometry.`);
    }
    const svg = parseBreadcrumbArtwork(value);
    return svg === undefined
        ? failure("svg_invalid", `Library entry '${name}' needs SVG geometry with a viewBox and 1 to 16 paths. Import it from an .svg file.`)
        : { svg };
}
/**
 * Checks a library given as its stored JSON text or as a parsed object. The canonical text sorts names, fixes each
 * entry's key order and drops whitespace, so one library has one text. An empty library is the empty string.
 */
export function parseArtworkLibrary(value) {
    if (value === "")
        return { ok: true, library: {}, canonical: "" };
    const source = readJson(value);
    const root = source === undefined ? undefined : record(source.value);
    if (root === undefined) {
        return failure("library_invalid", "The artwork library must be a JSON object that maps each name to an image.");
    }
    const names = Object.keys(root).sort();
    if (names.length > ARTWORK_LIBRARY_MAX_ENTRIES) {
        return failure("library_too_many_entries", `The artwork library holds at most ${ARTWORK_LIBRARY_MAX_ENTRIES} images.`);
    }
    const library = {};
    for (const name of names) {
        if (!ARTWORK_NAME.test(name)) {
            return failure("entry_name_invalid", `Library name '${name}' must start with a lowercase letter and use only lowercase letters, digits and hyphens, up to 40 characters.`);
        }
        const entry = parseEntry(name, root[name]);
        if ("ok" in entry)
            return entry;
        library[name] = entry;
    }
    const canonical = names.length === 0 ? "" : JSON.stringify(library);
    return canonical.length > ARTWORK_LIBRARY_MAX_BYTES
        ? failure("library_too_large", `The artwork library must be at most ${ARTWORK_LIBRARY_MAX_BYTES} bytes after normalization.`)
        : { ok: true, library, canonical };
}
/** The site-owned image ids a library names, once each, in name order. An invalid library names none. */
export function artworkLibraryImageIds(library) {
    const parsed = parseArtworkLibrary(library ?? "");
    if (!parsed.ok)
        return [];
    return [...new Set(Object.values(parsed.library).flatMap(entry => "imageId" in entry ? [entry.imageId] : []))];
}
const accept = (value) => ({ ok: true, value });
/** A number from `min` to `max` with at most four decimals; negative zero becomes zero. */
export function decimal(value, min, max) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
        return undefined;
    return Number(value.toFixed(DECIMAL_PLACES)) === value ? value + 0 : undefined;
}
const choice = (code, key, allowed) => (value) => typeof value === "string" && allowed.includes(value)
    ? accept(value)
    : failure(code, `${key} must be one of ${allowed.map(item => `'${item}'`).join(", ")}.`);
const boundedNumber = (code, key, min, max) => (value) => {
    const parsed = decimal(value, min, max);
    return parsed === undefined
        ? failure(code, `${key} must be a number from ${min} to ${max} with at most ${DECIMAL_PLACES} decimals.`)
        : accept(parsed);
};
function fillNotAToken() {
    return failure("fill_not_token", `fill must be one of the color tokens (${[...ARTWORK_COLOR_TOKENS].join(", ")}). A hex or oklch color is not accepted: `
        + "use a token, or set 'context' to take a color the page palette lacks.");
}
function isGradientStop(value) {
    return Array.isArray(value) && value.length === 2 && typeof value[0] === "string";
}
function normalizePositionedFill(gradient) {
    const invalid = () => failure("fill_invalid", "fill must take two to four [token, percent] stops in order from 0 to 100 and a direction.");
    const { stops: source, direction } = gradient;
    if (Object.keys(gradient).length !== 2 || !ARTWORK_DIRECTIONS.includes(direction)
        || !Array.isArray(source) || source.length < 2 || source.length > 4) {
        return invalid();
    }
    const stops = [];
    let previous = 0;
    for (const stop of source) {
        if (!isGradientStop(stop))
            return invalid();
        const [token, value] = stop;
        const percent = decimal(value, previous, 100);
        if (percent === undefined)
            return invalid();
        if (!ARTWORK_COLOR_TOKENS.has(token))
            return fillNotAToken();
        stops.push([token, percent]);
        previous = percent;
    }
    return accept({ stops, direction });
}
function normalizeFill(value, slot) {
    if (typeof value === "string")
        return ARTWORK_COLOR_TOKENS.has(value) ? accept(value) : fillNotAToken();
    const gradient = record(value);
    if (gradient !== undefined && "stops" in gradient && slot.allowPositionedFill) {
        return normalizePositionedFill(gradient);
    }
    return normalizeGradient(gradient);
}
function normalizeGradient(gradient) {
    const shape = () => failure("fill_invalid", "fill must be a color token or { from, to, direction } with two tokens and a direction.");
    if (gradient === undefined || Object.keys(gradient).length !== 3)
        return shape();
    const { from, to, direction } = gradient;
    if (typeof from !== "string" || typeof to !== "string"
        || !ARTWORK_DIRECTIONS.includes(direction)) {
        return shape();
    }
    return ARTWORK_COLOR_TOKENS.has(from) && ARTWORK_COLOR_TOKENS.has(to) ? accept({ from, to, direction }) : fillNotAToken();
}
function normalizeOpacity(value) {
    const scalar = decimal(value, 0, 1);
    if (scalar !== undefined)
        return accept(scalar);
    const pair = record(value);
    const light = pair === undefined || Object.keys(pair).length !== 2 ? undefined : decimal(pair.light, 0, 1);
    const dark = pair === undefined ? undefined : decimal(pair.dark, 0, 1);
    return light === undefined || dark === undefined
        ? failure("opacity_invalid", "opacity must be a number from 0 to 1, or { light, dark } with both.")
        : accept({ light, dark });
}
const NORMALIZERS = {
    paint: choice("paint_invalid", "paint", ARTWORK_PAINTS),
    opacity: normalizeOpacity,
    blur: boundedNumber("blur_invalid", "blur", 0, ARTWORK_BLUR_MAX_REM),
    flip: choice("flip_invalid", "flip", ARTWORK_FLIPS),
    rotate: boundedNumber("rotate_invalid", "rotate", -ARTWORK_ROTATE_MAX_DEGREES, ARTWORK_ROTATE_MAX_DEGREES),
    scheme: choice("scheme_invalid", "scheme", ARTWORK_SCHEMES),
};
function normalizeContext(value, slot) {
    if (slot.allowContext === false) {
        return failure("context_not_allowed", "This slot takes no context: it is drawn without a host element.");
    }
    return typeof value === "string" && CONTEXT_NAME.test(value)
        ? accept(value)
        : failure("context_invalid", "context must name a theme context: lowercase letters, digits and hyphens, starting with a letter.");
}
function isSlotDefault(key, value, slot) {
    if (key === "scheme")
        return value === "both";
    const supplied = slot.defaults?.[key];
    return JSON.stringify(value) === JSON.stringify(supplied === undefined ? ARTWORK_DEFAULTS[key] : supplied);
}
/** The slot rules of a settings field, so a caller never repeats which one takes no context. */
export function artworkFieldSlot(field) {
    return {
        allowContext: !ARTWORK_CONTEXTLESS_FIELDS.has(field),
        allowPositionedFill: field === ARTWORK_FOOTER_FIELD || field.startsWith(`${ARTWORK_FOOTER_FIELD}[`),
    };
}
/**
 * Checks one use, given as its stored JSON text or as a parsed object, and writes its canonical text: keys in the
 * order of `ARTWORK_USE_KEYS`, a key dropped when it equals the default that would apply anyway. Whether `art` names
 * a library entry and whether `context` is declared are reference checks, because one setting sees only itself.
 */
export function parseArtworkUse(value, slot = {}) {
    const source = readJson(value);
    const input = source === undefined ? undefined : record(source.value);
    if (input === undefined)
        return failure("use_invalid", "An artwork use must be a JSON object with an 'art' name.");
    const stray = Object.keys(input).find(key => !KNOWN_USE_KEYS.has(key));
    if (stray !== undefined) {
        return failure("use_unknown_key", `Unknown artwork key '${stray}'. Use ${ARTWORK_USE_KEYS.join(", ")}.`);
    }
    const { art } = input;
    if (typeof art !== "string" || !ARTWORK_NAME.test(art)) {
        return failure("art_invalid", "art must name a library entry: lowercase letters, digits and hyphens, up to 40 characters.");
    }
    return normalizeUseFields(input, art, slot);
}
function normalizeUseFields(input, art, slot) {
    const use = { art };
    for (const key of ARTWORK_USE_KEYS) {
        if (key === "art" || input[key] === undefined)
            continue;
        const result = key === "context"
            ? normalizeContext(input[key], slot)
            : key === "fill"
                ? normalizeFill(input[key], slot)
                : NORMALIZERS[key](input[key]);
        if (!result.ok)
            return result;
        if (key === "context" || !isSlotDefault(key, result.value, slot))
            use[key] = result.value;
    }
    return { ok: true, use: use, canonical: JSON.stringify(use) };
}
/** Fills the keys a use omits, from the slot's defaults and then the block's. */
export function resolveArtworkUse(use, defaults = {}) {
    const { scheme } = use;
    const effective = (key) => use[key] ?? defaults[key] ?? ARTWORK_DEFAULTS[key];
    return {
        art: use.art,
        paint: effective("paint"),
        fill: effective("fill"),
        ...(use.context === undefined ? {} : { context: use.context }),
        opacity: effective("opacity"),
        blur: effective("blur"),
        flip: effective("flip"),
        rotate: effective("rotate"),
        ...(scheme === undefined || scheme === "both" ? {} : { scheme }),
    };
}
/**
 * Where the library and the uses meet. `uses` maps each settings field to its stored value (an empty or missing value
 * is unset); `sharedContexts` are the contexts both color schemes declare. A use that fails its own shape check is
 * reported with that code, and a broken library names nothing, so every use of it is unknown.
 * Validate the library capacity only with the complete effective set of uses. An unused entry counts in both schemes.
 */
export function checkArtworkReferences(library, uses, sharedContexts, validateLibraryCapacity = false) {
    const problems = [];
    const parsedLibrary = parseArtworkLibrary(library ?? "");
    if (!parsedLibrary.ok) {
        problems.push({ field: ARTWORK_LIBRARY_FIELD, code: parsedLibrary.code, message: parsedLibrary.message });
    }
    const names = new Set(parsedLibrary.ok ? Object.keys(parsedLibrary.library) : []);
    const contexts = new Set(sharedContexts);
    const enforceCapacity = validateLibraryCapacity && names.size > ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME;
    const namesByScheme = { light: new Set(), dark: new Set() };
    const checkUseReferences = (field, use) => {
        if (!names.has(use.art)) {
            problems.push({
                field,
                code: "art_unknown",
                message: `Artwork '${use.art}' is not in the artwork library.`,
            });
        }
        else if (enforceCapacity) {
            if (use.scheme !== "dark")
                namesByScheme.light.add(use.art);
            if (use.scheme !== "light")
                namesByScheme.dark.add(use.art);
        }
        const { context } = use;
        if (context !== undefined && !contexts.has(context)) {
            problems.push({
                field,
                code: "context_undeclared",
                message: `The context '${context}' must be declared in both theme schemes.`,
            });
        }
    };
    checkAuthoredUses(uses, checkUseReferences, problems);
    if (enforceCapacity)
        checkLibraryCapacity(names, namesByScheme, problems);
    return problems;
}
function checkLibraryCapacity(names, namesByScheme, problems) {
    const unused = [...names].filter(name => !namesByScheme.light.has(name) && !namesByScheme.dark.has(name)).length;
    for (const [scheme, visible] of Object.entries(namesByScheme)) {
        const count = unused + visible.size;
        if (count > ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME) {
            problems.push({
                field: ARTWORK_LIBRARY_FIELD,
                code: "library_too_many_entries",
                message: `The artwork library holds at most ${ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME} entries per color scheme, including unused entries. The ${scheme} scheme has ${count}.`,
            });
        }
    }
}
/** Names still required by a draft, including nested verdict artwork. */
export function usedArtworkNames(uses) {
    const names = new Set();
    checkAuthoredUses(uses, (_, use) => names.add(use.art), []);
    return names;
}
function checkAuthoredUses(uses, checkUseReferences, problems) {
    for (const [field, value] of Object.entries(uses)) {
        if (value === undefined || value === null || value === "")
            continue;
        if (field !== ARTWORK_VERDICT_FIELD) {
            const parsed = parseArtworkUse(value, artworkFieldSlot(field));
            if (parsed.ok)
                checkUseReferences(field, parsed.use);
            else
                problems.push({ field, code: parsed.code, message: parsed.message });
            continue;
        }
        // The verdict is a wrapper: every item is checked, and every problem is reported under the one field.
        const verdict = parseVerdictArtwork(value);
        if (!verdict.ok) {
            problems.push({ field, code: verdict.code, message: verdict.message });
            continue;
        }
        for (const item of verdict.verdict.items)
            checkUseReferences(field, item);
    }
}
// CSS blur(b) uses b as a Gaussian standard deviation, so three deviations cover the visible edge.
const BLUR_EXTENT = 3;
const FOOTPRINT_PRECISION = 1e6;
/**
 * An artwork's painted extent, for the margin band, the footer gap and the corner padding. Every length shares one
 * unit (rem). Rotation turns the box about its center, so the overhang is the same on both sides of an axis.
 */
export function artworkFootprint({ width, height, rotate = 0, blur = 0 }) {
    const radians = rotate * Math.PI / 180;
    const cos = Math.abs(Math.cos(radians));
    const sin = Math.abs(Math.sin(radians));
    const growth = 2 * BLUR_EXTENT * blur;
    const round = (length) => Math.round(length * FOOTPRINT_PRECISION) / FOOTPRINT_PRECISION;
    const painted = {
        width: round(width * cos + height * sin + growth),
        height: round(width * sin + height * cos + growth),
    };
    return {
        ...painted,
        overhangX: round(Math.max(0, (painted.width - width) / 2)),
        overhangY: round(Math.max(0, (painted.height - height) / 2)),
    };
}
const VERDICT_SHAPE = `${ARTWORK_VERDICT_FIELD} must be { "items": [use, use?], "size": rem }: one or two artwork uses and a size in rem from ${VERDICT_ARTWORK_MIN_SIZE} to ${VERDICT_ARTWORK_MAX_SIZE}.`;
function invalidVerdictSize(field) {
    return failure("verdict_size_invalid", `${field} must be a number from ${VERDICT_ARTWORK_MIN_SIZE} to ${VERDICT_ARTWORK_MAX_SIZE} rem with at most ${DECIMAL_PLACES} decimals.`);
}
/**
 * Writes `items` then `size`. Each item is a canonical use followed by its size when one was supplied.
 * Each item must be a JSON object, so a quoted use is refused here although `parseArtworkUse` takes one.
 */
export function parseVerdictArtwork(value) {
    const source = readJson(value);
    const root = source === undefined ? undefined : record(source.value);
    if (root === undefined)
        return failure("verdict_invalid", VERDICT_SHAPE);
    const stray = Object.keys(root).find(key => key !== "items" && key !== "size");
    if (stray !== undefined) {
        return failure("verdict_invalid", verdictKeyMessage(stray, root.art));
    }
    const { items: stored, size: storedSize } = root;
    if (!Array.isArray(stored) || stored.length < 1 || stored.length > VERDICT_ARTWORK_MAX_ITEMS) {
        return failure("verdict_items_invalid", `items must hold one or two artwork uses. ${VERDICT_SHAPE}`);
    }
    const items = [];
    const slot = artworkFieldSlot(ARTWORK_VERDICT_FIELD);
    const size = decimal(storedSize, VERDICT_ARTWORK_MIN_SIZE, VERDICT_ARTWORK_MAX_SIZE);
    for (const [index, item] of stored.entries()) {
        const parsed = parseVerdictItem(item, index, slot);
        if ("ok" in parsed)
            return parsed;
        items.push(parsed);
    }
    if (size === undefined)
        return invalidVerdictSize("size");
    return { ok: true, verdict: { items, size }, canonical: JSON.stringify({ items, size }) };
}
function verdictKeyMessage(key, art) {
    if (key !== "art")
        return `Unknown key '${key}'. ${VERDICT_SHAPE}`;
    const name = typeof art === "string" ? art : "name";
    return `${ARTWORK_VERDICT_FIELD} no longer takes one use. Wrap it: { "items": [{ "art": "${name}" }], "size": 2 }.`;
}
function parseVerdictItem(item, index, slot) {
    const input = record(item);
    if (input === undefined) {
        return failure("use_invalid", "Each item must be a JSON object with an 'art' name.");
    }
    const { size: storedItemSize, ...use } = input;
    const parsed = parseArtworkUse(use, slot);
    if (!parsed.ok)
        return parsed;
    const itemSize = decimal(storedItemSize, VERDICT_ARTWORK_MIN_SIZE, VERDICT_ARTWORK_MAX_SIZE);
    if (storedItemSize !== undefined && itemSize === undefined)
        return invalidVerdictSize(`items[${index}].size`);
    return itemSize === undefined ? parsed.use : { ...parsed.use, size: itemSize };
}
/** The uses a settings field holds. A verdict item's size belongs to the verdict layout, so omit it here. */
export function artworkUsesOf(field, value) {
    if (value === undefined || value === null || value === "")
        return [];
    if (field !== ARTWORK_VERDICT_FIELD)
        return [value];
    const parsed = parseVerdictArtwork(value);
    return parsed.ok ? parsed.verdict.items.map(({ size: _size, ...use }) => use) : [];
}
