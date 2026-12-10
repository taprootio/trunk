// Generated from shared/place-taxonomy.ts by scripts/sync-field-validation.mjs. Do not edit.
import { AUTHORED_TAG_SLUG } from "./authored-tag-names.js";
export const PLACE_TAXONOMY_FIELD = "placeTaxonomy";
const MAX_LENGTH = 64 * 1024;
const MAX_SLUG_LENGTH = 100;
const RESOURCE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const EMPTY_ID = "00000000-0000-0000-0000-000000000000";
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined;
const isSlug = (value) => value.length <= MAX_SLUG_LENGTH && value === value.trim() && AUTHORED_TAG_SLUG.test(value);
const isResourceId = (value) => typeof value === "string" && value.length === 36 && value !== EMPTY_ID && RESOURCE_ID.test(value);
/** Accepts a workspace object or stored JSON text and drops empty categories and explicit false. */
export function parsePlaceTaxonomy(value) {
    if (value === "" || value === undefined)
        return {};
    if (typeof value === "string") {
        if (value.length > MAX_LENGTH)
            return undefined;
        try {
            value = JSON.parse(value);
        }
        catch {
            return undefined;
        }
    }
    const input = record(value);
    if (input === undefined)
        return undefined;
    return normalizeCategories(input);
}
const CATEGORY_KEYS = new Set(["destination", "hideCategory", "tags"]);
function normalizeCategories(input) {
    const categories = {};
    for (const name of Object.keys(input).sort()) {
        if (!isSlug(name))
            return undefined;
        const normalized = normalizeCategory(input[name]);
        if (normalized === undefined)
            return undefined;
        if (Object.keys(normalized).length > 0)
            categories[name] = normalized;
    }
    return JSON.stringify(categories).length <= MAX_LENGTH ? categories : undefined;
}
function normalizeCategory(value) {
    const category = record(value);
    if (category === undefined || Object.keys(category).some(key => !CATEGORY_KEYS.has(key)))
        return undefined;
    const { destination, hideCategory, tags } = category;
    if (destination !== undefined && !isResourceId(destination))
        return undefined;
    if (hideCategory !== undefined && typeof hideCategory !== "boolean")
        return undefined;
    const bindings = normalizeTagBindings(tags);
    if (bindings === undefined)
        return undefined;
    return normalizedCategory(destination, hideCategory, bindings);
}
function normalizedCategory(destination, hideCategory, bindings) {
    return {
        ...(destination === undefined ? {} : { destination }),
        ...(hideCategory ? { hideCategory: true } : {}),
        ...(Object.keys(bindings).length > 0 ? { tags: bindings } : {}),
    };
}
function normalizeTagBindings(value) {
    if (value === undefined)
        return {};
    const tags = record(value);
    if (tags === undefined)
        return undefined;
    const bindings = {};
    for (const tag of Object.keys(tags).sort()) {
        const target = tags[tag];
        if (!isSlug(tag) || !isResourceId(target))
            return undefined;
        bindings[tag] = target;
    }
    return bindings;
}
