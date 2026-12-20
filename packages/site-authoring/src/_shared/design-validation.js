// Generated from shared/design-validation.ts by scripts/sync-field-validation.mjs. Do not edit.
import { parseBreadcrumbArtwork } from "./breadcrumb-artwork.js";
import { checked, fail, identifier, list, namedList, object, record, unique } from "./design-checks.js";
import { checkDesignValue, checkPresentation, isProtectionPath } from "./design-presentation.js";
import { DESIGN_PATHS, DESIGN_VERSION, } from "./design-seed.js";
function checkVersion(value) {
    if (record(value, "version").version !== DESIGN_VERSION) {
        fail("version", "Unsupported design version. Keep the original and open it with a compatible version.", "version");
    }
}
function text(value, field) {
    if (typeof value !== "string" || !value.trim() || value.length > 240)
        fail(field, "Provide 1 to 240 characters.");
    if (/[<>\u0000-\u001f]|(?:[a-z][a-z0-9+.-]*:)?\/\/|(?:javascript|data):|url\s*\(/iu.test(value)) {
        fail(field, "Use plain text without markup, URLs or CSS.");
    }
}
function brief(value, field) {
    const groups = ["preserve", "variations", "examples"];
    const data = object(value, field, ["intent", ...groups]);
    text(data.intent, `${field}.intent`);
    for (const key of groups) {
        const path = `${field}.${key}`;
        const items = list(data[key], path);
        if (items.length > 5)
            fail(path, "Provide at most five entries.");
        items.forEach((entry, index) => text(entry, `${path}[${index}]`));
    }
}
function provenance(value, field) {
    const credits = ["creator", "source", "evidence"];
    const permissions = ["distribute", "modify", "export"];
    const data = object(value, field, [...credits, ...permissions, "notice"]);
    for (const key of credits)
        text(data[key], `${field}.${key}`);
    if (data.notice !== "")
        text(data.notice, `${field}.notice`);
    for (const key of permissions) {
        if (data[key] !== true)
            fail(`${field}.${key}`, "Explicit permission is required.");
    }
}
function asset(value, field, files) {
    const data = record(value, field);
    const keys = ["id", "provenance", "kind"];
    provenance(data.provenance, `${field}.provenance`);
    if (data.kind === "vector") {
        object(data, field, [...keys, "geometry"]);
        if (!parseBreadcrumbArtwork(data.geometry))
            fail(`${field}.geometry`, "Invalid vector geometry.");
        return;
    }
    if (data.kind !== "raster")
        fail(`${field}.kind`, "Expected vector or raster.");
    object(data, field, [...keys, "fileId", "width", "height"]);
    const file = identifier(data.fileId, `${field}.fileId`);
    unique(files, file, `${field}.fileId`);
    for (const key of ["width", "height"]) {
        const size = data[key];
        if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0)
            fail(`${field}.${key}`, "Expected a positive integer.");
    }
}
function checkScope(paths, scope, field) {
    const light = paths.filter(path => path.startsWith("light."));
    const dark = paths.filter(path => path.startsWith("dark."));
    const matches = {
        global: light.length + dark.length === 0,
        light: light.length === paths.length,
        dark: dark.length === paths.length,
        both: light.length * 2 === paths.length && light.every(path => dark.some(other => other === path.replace(/^light\./u, "dark."))),
    };
    if (typeof scope !== "string" || !Object.prototype.hasOwnProperty.call(matches, scope) || !matches[scope]) {
        fail(field, "Scope must match the declared write paths in each scheme.");
    }
}
function writePaths(value, field) {
    const seen = new Set();
    return list(value, field).map((entry, index) => {
        const path = DESIGN_PATHS.find(key => key === entry);
        const location = `${field}[${index}]`;
        if (!path)
            fail(location, "Unknown design write path.");
        unique(seen, path, location);
        return path;
    });
}
function adjustment(value, field, assets) {
    const data = object(value, field, ["id", "label", "scope", "writes", "choices"]);
    text(data.label, `${field}.label`);
    const writes = writePaths(data.writes, `${field}.writes`);
    checkScope(writes, data.scope, `${field}.scope`);
    namedList(data.choices, `${field}.choices`, (entry, path) => {
        const choice = object(entry, path, ["id", "label", "values"]);
        text(choice.label, `${path}.label`);
        const values = object(choice.values, `${path}.values`, writes);
        for (const key of writes)
            checkDesignValue(key, values[key], assets, `${path}.values.${key}`);
    });
}
function edition(value, field, assets) {
    const data = object(value, field, ["id", "label", "brief", "presentation", "adjustments"]);
    text(data.label, `${field}.label`);
    brief(data.brief, `${field}.brief`);
    checkPresentation(data.presentation, assets, `${field}.presentation`);
    namedList(data.adjustments, `${field}.adjustments`, (entry, path) => adjustment(entry, path, assets), 0);
}
export function readDesignSeed(value) {
    return checked(value, () => {
        checkVersion(value);
        const data = object(value, "", ["version", "id", "label", "provenance", "brief", "assets", "editions"]);
        identifier(data.id, "id");
        text(data.label, "label");
        provenance(data.provenance, "provenance");
        brief(data.brief, "brief");
        const files = new Set();
        namedList(data.assets, "assets", (entry, path) => asset(entry, path, files), 0);
        namedList(data.editions, "editions", (entry, path) => edition(entry, path, data.assets));
    });
}
function reference(entries, value, field) {
    const id = identifier(value, field);
    const entry = entries.find(item => item.id === id);
    if (!entry)
        fail(field, "Unknown design reference.", "unresolved");
    return entry;
}
function protection(value) {
    const seen = new Set();
    list(value, "protectedPaths", 0).forEach((path, index) => {
        const field = `protectedPaths[${index}]`;
        if (typeof path !== "string" || !isProtectionPath(path)) {
            fail(field, "Protect a known design field, slot member or parent.");
        }
        unique(seen, path, field);
    });
}
export function readDesignOperation(value, seed, editionId) {
    return checked(value, () => {
        const data = record(value, "operation");
        if (Object.prototype.hasOwnProperty.call(data, "protectedPaths"))
            protection(data.protectedPaths);
        if (data.kind === "edition") {
            object(value, "", ["kind", "editionId"], ["protectedPaths"]);
            reference(seed.editions, data.editionId, "editionId");
            return;
        }
        if (data.kind !== "choice" && data.kind !== "reset")
            fail("kind", "Unknown operation.");
        const keys = data.kind === "choice" ? ["kind", "adjustmentId", "choiceId"] : ["kind", "adjustmentId"];
        object(value, "", keys, ["protectedPaths"]);
        const current = reference(seed.editions, editionId, "editionId");
        const target = reference(current.adjustments, data.adjustmentId, "adjustmentId");
        if (data.kind === "choice")
            reference(target.choices, data.choiceId, "choiceId");
    });
}
function localFile(value, field, files) {
    if (!files.has(identifier(value, field)))
        fail(field, "The local file is missing. Choose it again or recover the original.", "unresolved");
}
function personal(value, files) {
    const data = object(value, "personal", ["name", "introduction", "logo", "photos"]);
    for (const key of ["name", "introduction"]) {
        if (typeof data[key] !== "string")
            fail(`personal.${key}`, "Expected text.");
    }
    if (data.logo !== null)
        localFile(data.logo, "personal.logo", files);
    const slots = new Set();
    list(data.photos, "personal.photos", 0).forEach((entry, index) => {
        const field = `personal.photos[${index}]`;
        const photo = object(entry, field, ["slot", "fileId"]);
        unique(slots, identifier(photo.slot, `${field}.slot`), `${field}.slot`);
        localFile(photo.fileId, `${field}.fileId`, files);
    });
}
function checkSnapshot(value, seed) {
    const design = object(value, "design", ["seedId", "editionId", "presentation"]);
    if (design.seedId !== seed.id)
        fail("design.seedId", "Missing design seed.", "unresolved");
    reference(seed.editions, design.editionId, "design.editionId");
    checkPresentation(design.presentation, seed.assets, "design.presentation");
}
export function readDesignSnapshot(value, seed) {
    return checked(value, () => checkSnapshot(value, seed));
}
export function readLocalDesign(value, seed, files) {
    return checked(value, () => {
        checkVersion(value);
        const data = object(value, "", ["version", "design", "personal"]);
        checkSnapshot(data.design, seed);
        personal(data.personal, files);
    });
}
