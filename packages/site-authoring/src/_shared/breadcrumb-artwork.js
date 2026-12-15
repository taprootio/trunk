// Generated from shared/breadcrumb-artwork.ts by scripts/sync-field-validation.mjs. Do not edit.
// The breadcrumb marks hold bare SVG geometry that Espalier draws.
export const BREADCRUMB_ARTWORK_FIELDS = ["breadcrumbSeparatorArtwork", "breadcrumbTrailEndArtwork"];
// These slots hold one artwork use (TR01479); artwork.ts owns that shape.
export const ARTWORK_USE_FIELDS = ["cornerArtwork", "horizontalRuleArtwork", "placeVerdictArtwork"];
export const ARTWORK_FIELDS = [...BREADCRUMB_ARTWORK_FIELDS, ...ARTWORK_USE_FIELDS];
export const BREADCRUMB_ARTWORK_MAX_BYTES = 8192;
const MAX_PATHS = 16;
const MAX_PATH_LENGTH = 1024;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const PAINT = /^(?:none|currentColor|#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6})$/u;
const PATH_DATA = /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE.,+\- ]*$/u;
const NUMBER = "[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)";
const VIEW_BOX = new RegExp("^" + Array(4).fill(NUMBER).join(" ") + "$", "u");
const STROKE_WIDTH = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/u;
const XML_SPACE = /[ \t\r\n]+/gu;
const PATH_SEGMENT = /([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/gu;
const PATH_NUMBER = new RegExp(NUMBER + "(?:[eE][+-]?[0-9]+)?", "gu");
const COMMAND_ARGUMENTS = {
    m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0,
};
function object(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value
        : undefined;
}
function parseViewBox(value) {
    if (typeof value !== "string" || !VIEW_BOX.test(value))
        return undefined;
    const coordinates = value.split(" ").map(Number);
    return coordinates.every(coordinate => Math.abs(coordinate) <= 32768) &&
        coordinates[2] > 0 && coordinates[3] > 0 ? value : undefined;
}
function isPathData(value) {
    if (!PATH_DATA.test(value))
        return false;
    for (const [, rawCommand, rawArguments] of value.matchAll(PATH_SEGMENT)) {
        const command = rawCommand.toLowerCase();
        const parameters = rawArguments;
        const required = COMMAND_ARGUMENTS[command];
        let count = 0;
        let end = 0;
        for (const argument of parameters.matchAll(PATH_NUMBER)) {
            const gap = parameters.slice(end, argument.index).trim();
            if (gap !== "" && (count === 0 || gap !== ","))
                return false;
            const number = Number(argument[0]);
            if (Math.abs(number) > 32768 || !Number.isFinite(number))
                return false;
            if (command === "a") {
                const position = count % required;
                if (position < 2 && number < 0)
                    return false;
                if ((position === 3 || position === 4) && argument[0] !== "0" && argument[0] !== "1")
                    return false;
            }
            count += 1;
            end = argument.index + argument[0].length;
        }
        if (parameters.slice(end).trim() !== "" ||
            (required === 0 ? count !== 0 : count < required || count % required !== 0))
            return false;
    }
    return true;
}
function pathProblem(path) {
    if (path.d.length > MAX_PATH_LENGTH)
        return "has path data longer than " + MAX_PATH_LENGTH + " characters";
    if (!isPathData(path.d))
        return "has invalid d path data";
    for (const attribute of ["fill", "stroke"]) {
        const paint = path[attribute];
        if (!PAINT.test(paint)) {
            const expectation = "Use none, currentColor, #RGB or #RRGGBB";
            return /^[A-Za-z]{1,30}$/u.test(paint)
                ? "uses the unsupported named color '" + paint + "' in " + attribute + ". " + expectation
                : "has an invalid " + attribute + " paint. " + expectation;
        }
    }
    if (!STROKE_WIDTH.test(path.strokeWidth) || Number(path.strokeWidth) > 64) {
        return "needs a numeric stroke-width from 0 through 64";
    }
    if (!["butt", "round", "square"].includes(path.strokeLinecap))
        return "has an invalid stroke-linecap";
    if (!["miter", "round", "bevel"].includes(path.strokeLinejoin))
        return "has an invalid stroke-linejoin";
    if (!["nonzero", "evenodd"].includes(path.fillRule))
        return "has an invalid fill-rule";
    return undefined;
}
function parsePath(value) {
    const path = object(value);
    if (path === undefined || Object.keys(path).length !== 7)
        return undefined;
    const { d, fill, stroke, strokeWidth, strokeLinecap, strokeLinejoin, fillRule } = path;
    if (typeof d !== "string" || typeof fill !== "string" || typeof stroke !== "string" ||
        typeof strokeWidth !== "string" || typeof strokeLinecap !== "string" ||
        typeof strokeLinejoin !== "string" || typeof fillRule !== "string")
        return undefined;
    const artworkPath = { d, fill, stroke, strokeWidth, strokeLinecap, strokeLinejoin, fillRule };
    return pathProblem(artworkPath) === undefined ? artworkPath : undefined;
}
function fitsArtworkLimit(artwork) {
    return JSON.stringify(artwork).length <= BREADCRUMB_ARTWORK_MAX_BYTES;
}
/** Revalidate the stored geometry independently of the write path before rendering it. */
export function parseBreadcrumbArtwork(value) {
    const artwork = object(value);
    if (artwork === undefined || Object.keys(artwork).length !== 2)
        return undefined;
    const { paths } = artwork;
    const viewBox = parseViewBox(artwork.viewBox);
    if (viewBox === undefined || !Array.isArray(paths) || paths.length < 1 || paths.length > MAX_PATHS)
        return undefined;
    const parsed = paths.map(parsePath);
    if (parsed.some(path => path === undefined))
        return undefined;
    const result = { viewBox, paths: parsed };
    return fitsArtworkLimit(result) ? result : undefined;
}
export function decodeBreadcrumbArtwork(value) {
    if (typeof value !== "string" || value.length > BREADCRUMB_ARTWORK_MAX_BYTES || value === "")
        return undefined;
    try {
        return parseBreadcrumbArtwork(JSON.parse(value));
    }
    catch {
        return undefined;
    }
}
const PAINT_ATTRIBUTES = new Set(["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "fill-rule"]);
const ROOT_ATTRIBUTES = new Set([...PAINT_ATTRIBUTES, "viewBox", "xmlns", "width", "height"]);
const PATH_ATTRIBUTES = new Set([...PAINT_ATTRIBUTES, "d"]);
function parseAttributes(input, allowed) {
    const attributes = Object.create(null);
    const attribute = /[ \t\r\n]+([A-Za-z][A-Za-z0-9-]*)[ \t\r\n]*=[ \t\r\n]*(?:"([^"]*)"|'([^']*)')/uy;
    while (input.slice(attribute.lastIndex).trim() !== "") {
        const match = attribute.exec(input);
        if (match === null)
            return "has a malformed attribute";
        const key = match[1];
        if (!allowed.has(key))
            return "has an unsupported '" + key + "' attribute";
        if (Object.prototype.hasOwnProperty.call(attributes, key))
            return "repeats the '" + key + "' attribute";
        attributes[key] = match[2] ?? match[3];
    }
    return attributes;
}
function modePaint(paint, themed) {
    return themed && PAINT.test(paint) && paint !== "none" ? "currentColor" : paint;
}
/** Accept only SVG geometry and paint. No original markup reaches the site. */
export function importBreadcrumbSvg(source, themed) {
    if (source.length > BREADCRUMB_ARTWORK_MAX_BYTES) {
        return { reason: "exceeds " + BREADCRUMB_ARTWORK_MAX_BYTES + " bytes" };
    }
    if (/[^\u0009\u000a\u000d\u0020-\u007e]/u.test(source)) {
        return { reason: "contains non-ASCII or unsupported control characters" };
    }
    const trimmed = source.trim();
    if (trimmed.startsWith("<?xml"))
        return { reason: "contains an XML declaration" };
    if (trimmed.startsWith("<!DOCTYPE"))
        return { reason: "contains a DOCTYPE declaration" };
    const root = /^<svg([ \t\r\n][^<>]*)?>([\s\S]*)<\/svg>$/u.exec(trimmed);
    if (root === null)
        return { reason: "needs a single <svg> root with a closing tag" };
    const attributes = parseAttributes(root[1] ?? "", ROOT_ATTRIBUTES);
    if (typeof attributes === "string")
        return { reason: "'<svg>' " + attributes };
    if (attributes.xmlns !== undefined && attributes.xmlns !== SVG_NAMESPACE) {
        return { reason: "uses an invalid SVG namespace" };
    }
    for (const dimension of ["width", "height"]) {
        const value = attributes[dimension];
        if (value !== undefined && (!STROKE_WIDTH.test(value) || Number(value) <= 0 || Number(value) > 32768)) {
            return { reason: "needs a positive numeric " + dimension + " up to 32768" };
        }
    }
    const viewBox = attributes.viewBox?.trim().replaceAll(XML_SPACE, " ");
    if (viewBox === undefined)
        return { reason: "is missing its viewBox" };
    if (parseViewBox(viewBox) === undefined) {
        return { reason: "needs a viewBox with four numbers within ±32768 and positive dimensions" };
    }
    const paths = [];
    let remaining = root[2].trim();
    while (remaining !== "") {
        const element = /^<path([ \t\r\n][^<>]*?)(?:\/>|>[ \t\r\n]*<\/path>)/u.exec(remaining);
        if (element === null) {
            const name = /^<([A-Za-z][A-Za-z0-9-]*)/u.exec(remaining)?.[1];
            if (name !== undefined && name !== "path") {
                return { reason: "contains a <" + name + "> element. Use direct <path> elements" };
            }
            return { reason: "needs well-formed, empty <path> elements directly inside <svg>" };
        }
        if (paths.length === MAX_PATHS) {
            return { reason: "contains at least " + (MAX_PATHS + 1) + " paths, limit " + MAX_PATHS };
        }
        const path = parseAttributes(element[1], PATH_ATTRIBUTES);
        const label = "path " + (paths.length + 1) + " ";
        if (typeof path === "string")
            return { reason: label + path };
        if (path.d === undefined)
            return { reason: label + "is missing its d attribute" };
        const parsed = {
            d: path.d.trim().replaceAll(XML_SPACE, " "),
            fill: modePaint(path.fill ?? attributes.fill ?? "#000", themed),
            stroke: modePaint(path.stroke ?? attributes.stroke ?? "none", themed),
            strokeWidth: path["stroke-width"] ?? attributes["stroke-width"] ?? "1",
            strokeLinecap: path["stroke-linecap"] ?? attributes["stroke-linecap"] ?? "butt",
            strokeLinejoin: path["stroke-linejoin"] ?? attributes["stroke-linejoin"] ?? "miter",
            fillRule: path["fill-rule"] ?? attributes["fill-rule"] ?? "nonzero",
        };
        const problem = pathProblem(parsed);
        if (problem !== undefined)
            return { reason: label + problem };
        paths.push(parsed);
        remaining = remaining.slice(element[0].length).trimStart();
    }
    if (paths.length === 0)
        return { reason: "requires at least one <path>" };
    const artwork = { viewBox, paths };
    return fitsArtworkLimit(artwork)
        ? { artwork }
        : { reason: "exceeds " + BREADCRUMB_ARTWORK_MAX_BYTES + " bytes after normalization" };
}
/** Draws geometry the caller already holds, so a stored library entry is not stringified and decoded again. */
export function artworkMarkup(artwork, mirrorRtl) {
    const paths = artwork.paths.map(path => '<path d="' + path.d + '" fill="' + path.fill + '" stroke="' + path.stroke +
        '" stroke-width="' + path.strokeWidth + '" stroke-linecap="' + path.strokeLinecap +
        '" stroke-linejoin="' + path.strokeLinejoin + '" fill-rule="' + path.fillRule + '"/>').join("");
    return '<svg xmlns="' + SVG_NAMESPACE + '" viewBox="' + artwork.viewBox +
        '" aria-hidden="true" focusable="false"' + (mirrorRtl ? " data-mirror-rtl" : "") + ">" + paths + "</svg>";
}
export function renderBreadcrumbArtwork(value, mirrorRtl) {
    const artwork = decodeBreadcrumbArtwork(value);
    return artwork === undefined ? undefined : artworkMarkup(artwork, mirrorRtl);
}
/** The geometry's aspect ratio (width over height), for sizing a box that holds it. */
export function artworkGeometryAspectRatio(artwork) {
    const [, , width, height] = artwork.viewBox.split(" ").map(Number);
    return width / height;
}
