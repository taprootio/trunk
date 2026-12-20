// Generated from shared/design-checks.ts by scripts/sync-field-validation.mjs. Do not edit.
import { ARTWORK_NAME } from "./artwork.js";
class DesignError extends Error {
    constructor(diagnostic) {
        super(diagnostic.message);
        this.diagnostic = diagnostic;
    }
}
export function fail(field, message, code = "invalid") {
    throw new DesignError({ field, code, message });
}
// A structural read stops at the first unusable field. Never hide programmer errors.
export function checked(value, check) {
    try {
        check();
        return { ok: true, value: value };
    }
    catch (error) {
        if (!(error instanceof DesignError))
            throw error;
        return { ok: false, diagnostics: [error.diagnostic] };
    }
}
export function record(value, field) {
    if (value === null || typeof value !== "object" || Array.isArray(value))
        fail(field, "Expected an object.");
    return value;
}
export function object(value, field, keys, optional = []) {
    const data = record(value, field);
    const child = (key) => field ? `${field}.${key}` : key;
    for (const key of Object.keys(data)) {
        if (!keys.includes(key) && !optional.includes(key))
            fail(child(key), "Unexpected field.");
    }
    for (const key of keys) {
        if (!optional.includes(key) && !Object.prototype.hasOwnProperty.call(data, key))
            fail(child(key), "Required field.");
    }
    return data;
}
export function list(value, field, minimum = 1) {
    if (!Array.isArray(value) || value.length < minimum)
        fail(field, minimum ? "Expected a nonempty list." : "Expected a list.");
    return value;
}
export function identifier(value, field) {
    if (typeof value !== "string" || !ARTWORK_NAME.test(value) || value === "constructor" || value === "prototype") {
        fail(field, "Use a lowercase name starting with a letter, up to 40 letters, digits and hyphens.");
    }
    return value;
}
export function unique(seen, key, field) {
    if (seen.has(key))
        fail(field, "Duplicate entry.", "duplicate");
    seen.add(key);
}
export function namedList(value, field, check, minimum = 1) {
    const seen = new Set();
    list(value, field, minimum).forEach((entry, index) => {
        const path = `${field}[${index}]`;
        const id = identifier(record(entry, path).id, `${path}.id`);
        unique(seen, id, `${path}.id`);
        check(entry, path);
    });
}
