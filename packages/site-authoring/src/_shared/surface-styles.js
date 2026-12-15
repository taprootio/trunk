// Generated from shared/surface-styles.ts by scripts/sync-field-validation.mjs. Do not edit.
import { ARTWORK_NAME, parseArtworkLibrary, record } from "./artwork.js";
export const SURFACE_MAP_LIMIT = 32;
export const SURFACE_STYLES_MAX_BYTES = 32768;
export const SURFACE_TYPES = ["form", "cta", "section", "raised", "elevated", "articleEnd", "card", "callout"];
export const SURFACE_COMPONENTS = ["form", "cta", "section", "latest-posts", "card-grid", "product-grid", "feature-grid"];
export const SURFACE_SIDES = ["top", "right", "bottom", "left"];
export const SURFACE_BORDERS = ["solid", "dashed", "dotted", "none"];
export const SURFACE_SHADOWS = ["none", "low", "high"];
export const SURFACE_BLENDS = ["normal", "multiply", "screen", "overlay"];
export const SURFACE_POSITIONS = ["center", ...SURFACE_SIDES, "top left", "top right", "bottom left", "bottom right"];
export function isSurfaceChoice(value) {
    return typeof value === "string" && ARTWORK_NAME.test(value);
}
export function supportsSurfaceStyle(node, component) {
    return node === "section" || node === "blockquote"
        || (node === "componentBlock" && SURFACE_COMPONENTS.some(type => type === component));
}
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
class InvalidSurface extends Error {
    constructor(field, message) {
        super(field + " " + message);
        this.field = field;
    }
}
function surfaceComponentData(value) {
    if (typeof value !== "string")
        return record(value);
    try {
        return record(JSON.parse(value));
    }
    catch {
        return undefined;
    }
}
function surfaceTarget(attrs) {
    if (!["cta", "form", "section"].includes(String(attrs.componentType)))
        return undefined;
    const data = surfaceComponentData(attrs.componentData);
    if (typeof data?.reusableKey === "string")
        return ["reusable", data.reusableKey];
    return attrs.componentType === "form" ? data?.formKey ?? data?.formId : undefined;
}
function nodeSurfaceChoice(node) {
    const attrs = record(node.attrs);
    if (!attrs || !isSurfaceChoice(attrs.surfaceStyle) || !supportsSurfaceStyle(node.type, attrs.componentType))
        return undefined;
    return JSON.stringify([node.type, attrs.componentType, attrs.surfaceStyle, surfaceTarget(attrs)]);
}
function* placementNodes(bodies) {
    const nodes = [...bodies];
    while (nodes.length) {
        const node = record(nodes.pop());
        if (!node)
            continue;
        if (Array.isArray(node.content))
            for (const child of node.content)
                nodes.push(child);
        yield node;
    }
}
export function* formPlacements(bodies) {
    for (const node of placementNodes(bodies)) {
        const attrs = record(node.attrs);
        if (attrs?.componentType !== "form")
            continue;
        const data = surfaceComponentData(attrs.componentData);
        if (data)
            yield data;
    }
}
export function surfacePlacementChoices(bodies) {
    const values = [];
    for (const node of placementNodes(bodies)) {
        const choice = nodeSurfaceChoice(node);
        if (choice)
            values.push(choice);
    }
    return values.sort();
}
function requiredObject(value, path) {
    if (!record(value))
        throw new InvalidSurface(path, "must be an object.");
    return value;
}
function shape(rules, required) {
    return (value, path) => {
        const fields = requiredObject(value, path);
        if (required && !own(fields, required))
            throw new InvalidSurface(path + "." + required, "is required.");
        return Object.fromEntries(Object.entries(fields).map(([key, input]) => {
            const field = path + "." + key;
            if (!own(rules, key))
                throw new InvalidSurface(field, "is not supported.");
            return [key, rules[key](input, field)];
        }));
    };
}
function choice(values) {
    return (value, path) => {
        if (typeof value !== "string" || !values.includes(value))
            throw new InvalidSurface(path, "must be one of " + values.join(", ") + ".");
        return value;
    };
}
function numeric(min, max, decimal = false) {
    return (value, path) => {
        const factor = decimal ? 10000 : 1;
        if (typeof value !== "number" || value < min || value > max || Math.round(value * factor) / factor !== value) {
            throw new InvalidSurface(path, "must be " + min + " to " + max + (decimal ? " with at most four decimal places." : " in whole pixels."));
        }
        return value || 0;
    };
}
const nameRule = (value, path) => {
    if (!isSurfaceChoice(value))
        throw new InvalidSurface(path, "must start with a lowercase letter and contain up to 40 lowercase letters, digits or hyphens.");
    return value;
};
const tile = shape({
    art: nameRule,
    opacity: numeric(0, 1, true),
    sizeRem: numeric(1, 128, true),
    position: choice(SURFACE_POSITIONS),
    blendMode: choice(SURFACE_BLENDS),
}, "art");
const texture = (value, path) => {
    const parsed = shape({ light: tile, dark: tile })(value, path);
    if (!parsed.light && !parsed.dark)
        throw new InvalidSurface(path, "needs a light or dark tile.");
    return parsed;
};
const edges = {
    radius: numeric(0, 128),
    shadow: choice(SURFACE_SHADOWS),
    border: shape({
        style: choice(SURFACE_BORDERS),
        width: numeric(0, 20),
        color(value, path) {
            if (value === "theme")
                return value;
            if (typeof value !== "string" || !/^#[a-f0-9]{6}$/iu.test(value))
                throw new InvalidSurface(path, "must be theme or a six-digit hex color.");
            return value.toLowerCase();
        },
        sides(value, path) {
            if (Array.isArray(value) && value.length) {
                const sorted = SURFACE_SIDES.filter(side => value.includes(side));
                if (sorted.length === value.length)
                    return sorted;
            }
            throw new InvalidSurface(path, "must list one or more distinct sides from top, right, bottom and left.");
        },
    }),
};
const style = shape({
    ...edges,
    texture: nameRule,
    bleed: shape(edges),
    edgeToEdge(value, path) {
        if (typeof value !== "boolean")
            throw new InvalidSurface(path, "must be true or false.");
        return value;
    },
});
function mapping(valid, rule) {
    return (value, path) => {
        const entries = Object.entries(requiredObject(value, path));
        if (entries.length > SURFACE_MAP_LIMIT)
            throw new InvalidSurface(path, `allows up to ${SURFACE_MAP_LIMIT} entries.`);
        return Object.fromEntries(entries.map(([key, item]) => {
            const field = path + "." + key;
            if (!valid(key, field))
                throw new InvalidSurface(field, "is not a supported name.");
            return [key, rule(item, field)];
        }));
    };
}
function named(key, field) {
    if (key === "none")
        throw new InvalidSurface(field, 'is invalid because "none" is reserved for opting out.');
    return isSurfaceChoice(key);
}
const assignment = (value, path) => {
    if (typeof value !== "string")
        throw new InvalidSurface(path, 'must be a style name or "none". Omit the key to inherit.');
    return nameRule(value, path);
};
const schema = shape({
    textures: mapping(named, texture),
    styles: mapping(named, style),
    defaults: mapping(key => SURFACE_TYPES.some(type => type === key), assignment),
    reusable: mapping(key => key.length <= 64 && /^[a-z0-9]+(-[a-z0-9]+)*$/u.test(key), assignment),
});
export function surfaceArtworkUses(value) {
    const uses = [];
    for (const [key, item] of Object.entries(value.textures ?? {})) {
        for (const scheme of ["light", "dark"]) {
            const tile = item[scheme];
            if (tile)
                uses.push(["surfaceStyles.textures." + key + "." + scheme, { art: tile.art, scheme }]);
        }
    }
    return uses;
}
function references(value, artworkLibrary) {
    for (const [key, item] of Object.entries(value.styles ?? {})) {
        if (item.texture && item.texture !== "none" && !own(value.textures ?? {}, item.texture)) {
            throw new InvalidSurface("surfaceStyles.styles." + key + ".texture", "must name a defined texture or none.");
        }
    }
    checkAssignments(value);
    if (artworkLibrary !== undefined)
        checkTiles(value, artworkLibrary);
}
function checkAssignments(value) {
    for (const map of ["defaults", "reusable"]) {
        for (const [key, name] of Object.entries(value[map] ?? {})) {
            if (name !== "none" && !own(value.styles ?? {}, name)) {
                throw new InvalidSurface("surfaceStyles." + map + "." + key, "must name a defined style or none.");
            }
        }
    }
}
function checkTiles(value, artworkLibrary) {
    const parsed = parseArtworkLibrary(artworkLibrary);
    if (!parsed.ok)
        throw new InvalidSurface("artworkLibrary", parsed.message);
    for (const [field, { art }] of surfaceArtworkUses(value)) {
        const entry = parsed.library[art];
        if (!own(parsed.library, art) || !entry) {
            throw new InvalidSurface(field + ".art", `names missing artwork '${art}'. Add a PNG or WebP to artworkLibrary or change the texture.`);
        }
        if ("svg" in entry) {
            throw new InvalidSurface(field + ".art", `uses SVG artwork '${art}'. Choose a PNG or WebP from artworkLibrary.`);
        }
    }
}
// JSON.stringify puts numeric reusable keys first, unlike the server's ordinal ordering.
function canonical(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value))
        return JSON.stringify(value);
    const fields = value;
    return "{" + Object.keys(fields).sort().map(key => JSON.stringify(key) + ":" + canonical(fields[key])).join(",") + "}";
}
export function parseSurfaceStyles(input, artworkLibrary) {
    try {
        const source = input === "" || input === undefined ? {} : typeof input === "string" ? JSON.parse(input) : input;
        const maps = schema(source, "surfaceStyles");
        const value = Object.fromEntries(Object.entries(maps).filter(([, map]) => Object.keys(map).length));
        references(value, artworkLibrary);
        const text = Object.keys(value).length ? canonical(value) : "";
        if (new TextEncoder().encode(text).length > SURFACE_STYLES_MAX_BYTES) {
            throw new InvalidSurface("surfaceStyles", `must fit in ${SURFACE_STYLES_MAX_BYTES / 1024} KiB.`);
        }
        return { ok: true, value, canonical: text };
    }
    catch (error) {
        if (error instanceof InvalidSurface)
            return { ok: false, field: error.field, message: error.message };
        if (!(error instanceof SyntaxError))
            throw error;
        return { ok: false, field: "surfaceStyles", message: "surfaceStyles must be valid JSON." };
    }
}
function mergeEdges(base, next) {
    return { ...base, ...next, ...(next.border ? { border: { ...base?.border, ...next.border } } : {}) };
}
function overlay(config, base, name) {
    if (name === "none")
        return undefined;
    if (!name || !config.styles || !own(config.styles, name))
        return base;
    const next = config.styles[name];
    return { ...mergeEdges(base, next), ...(next.bleed ? { bleed: mergeEdges(base?.bleed, next.bleed) } : {}) };
}
function reusableStyle(reusable, key) {
    return reusable && key && own(reusable, key) ? reusable[key] : undefined;
}
export function resolveSurfaceStyle(config, type, options = {}) {
    const { defaults, reusable } = config;
    const { articleEnd, reusableKey, definition, choice } = options;
    const section = type === "raised" || type === "elevated" || type === "articleEnd";
    const layers = [
        section ? defaults?.section : undefined,
        defaults?.[type],
        articleEnd ? defaults?.articleEnd : undefined,
        reusableStyle(reusable, reusableKey),
        definition,
        choice,
    ];
    return layers.reduce((base, name) => overlay(config, base, name), undefined);
}
