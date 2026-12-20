// Generated from shared/design-resolver.ts by scripts/sync-field-validation.mjs. Do not edit.
import { extractFamily, normalizeFontFaceWeight } from "@taprootio/espalier/shared/font-helpers";
import { fontFaceRequestKey } from "@taprootio/espalier/shared/font-plan";
import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME, encodeTheme, mergeTheme, validateThemePair, } from "@taprootio/espalier/shared/theme";
import { checked, fail } from "./design-checks.js";
import { DESIGN_PATHS, DESIGN_SCHEMES, } from "./design-seed.js";
import { readDesignOperation, readDesignSnapshot } from "./design-validation.js";
const GENERIC_FAMILIES = new Set(["system-ui", "serif", "sans-serif", "monospace"]);
const FONT_FIELDS = [
    ["fontBody", "fontWeightBody"],
    ["fontHeadings", "fontWeightHeadings"],
];
function themeLeaves(scheme) {
    const { surface, raised1, border } = scheme.contexts.feature.lightness;
    return {
        seedColor: scheme.seedColor,
        lightness: { surface: scheme.lightness.surface },
        contexts: { feature: { lightness: { surface, raised1, border } } },
        fontBody: scheme.fontBody,
        fontHeadings: scheme.fontHeadings,
        fontWeightBody: scheme.fontWeightBody,
        fontWeightHeadings: scheme.fontWeightHeadings,
        borderRadius: scheme.borderRadius,
        typeRatio: scheme.typeRatio,
        spaceRatio: scheme.spaceRatio,
    };
}
/** A mounted sample keeps its generated settings outside the design's owned leaves. */
export function projectDesignThemes(presentation, bases = { light: DEFAULT_LIGHT_THEME, dark: DEFAULT_DARK_THEME }) {
    return {
        light: mergeTheme(bases.light, themeLeaves(presentation.light)),
        dark: mergeTheme(bases.dark, themeLeaves(presentation.dark)),
    };
}
function isObject(value) {
    return value !== null && typeof value === "object";
}
function ownValue(value, key) {
    return isObject(value) && Object.prototype.hasOwnProperty.call(value, key) ? value[key] : undefined;
}
export function readPath(presentation, path) {
    return path.split(".").reduce(ownValue, presentation);
}
function writePath(presentation, path, value) {
    const segments = path.split(".");
    const key = segments.pop();
    const parent = segments.reduce(ownValue, presentation);
    if (!isObject(parent) || !Object.prototype.hasOwnProperty.call(parent, key))
        fail(path, "Unknown design write path.");
    parent[key] = structuredClone(value);
}
export function sameValue(left, right) {
    if (left === right)
        return true;
    if (!isObject(left) || !isObject(right) || Array.isArray(left) !== Array.isArray(right))
        return false;
    if (Array.isArray(left) && Array.isArray(right) && left.length !== right.length)
        return false;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length
        && keys.every(key => Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key]));
}
function requireReference(items, id, field) {
    const item = items.find(entry => entry.id === id);
    if (!item)
        fail(field, "Unknown design reference.", "unresolved");
    return item;
}
function applyOperation(seed, before, operation) {
    const after = structuredClone(before);
    return checked(after, () => {
        if (operation.kind === "edition") {
            const edition = requireReference(seed.editions, operation.editionId, "editionId");
            after.editionId = edition.id;
            after.presentation = structuredClone(edition.presentation);
            return;
        }
        const edition = requireReference(seed.editions, before.editionId, "design.editionId");
        const adjustment = requireReference(edition.adjustments, operation.adjustmentId, "adjustmentId");
        const choice = operation.kind === "choice"
            ? requireReference(adjustment.choices, operation.choiceId, "choiceId")
            : undefined;
        for (const path of adjustment.writes) {
            const value = choice === undefined ? readPath(edition.presentation, path) : ownValue(choice.values, path);
            writePath(after.presentation, path, value);
        }
    });
}
function fontDiagnostics(scheme, theme, fontFaces) {
    return FONT_FIELDS.flatMap(([familyField, weightField]) => {
        const stack = theme[familyField];
        if (GENERIC_FAMILIES.has(stack))
            return [];
        const family = extractFamily(stack);
        const weight = normalizeFontFaceWeight(theme[weightField]);
        if (weight !== null && fontFaces.has(fontFaceRequestKey(family, weight, "normal")))
            return [];
        return [{
                field: `${scheme}.${familyField}`,
                code: "unresolved",
                message: `Provide a local normal face for ${family} at weight ${theme[weightField]}.`,
            }];
    });
}
function surfaceField(scheme, surface, root) {
    return surface === root ? scheme : `${scheme}.contexts.${surface}`;
}
function surfaceDiagnostics(scheme, theme, root, reports = []) {
    const reported = new Set(reports.map(report => report.surface));
    const missing = [root, ...Object.keys(theme.contexts)].filter(surface => !reported.has(surface));
    const diagnostics = missing.map(surface => ({
        field: surfaceField(scheme, surface, root),
        code: "unsupported",
        message: "Espalier did not report contrast for this surface.",
    }));
    for (const report of reports) {
        for (const lint of report.lints) {
            diagnostics.push({
                field: surfaceField(scheme, report.surface, root),
                code: "contrast",
                message: `${lint.id} — ${lint.message}`,
            });
        }
    }
    return diagnostics;
}
function fitDiagnostics(themes, fit) {
    try {
        const reports = fit.themeFitReportSuite(themes.light, themes.dark);
        return DESIGN_SCHEMES.flatMap(scheme => surfaceDiagnostics(scheme, themes[scheme], fit.ROOT_SURFACE, reports[scheme]));
    }
    catch {
        return [{
                field: "presentation",
                code: "unsupported",
                message: "Espalier could not check contrast for this design.",
            }];
    }
}
function certifyDesign(presentation, resources) {
    const themes = projectDesignThemes(presentation);
    const pair = validateThemePair(encodeTheme(themes.light), encodeTheme(themes.dark));
    if (!pair.valid) {
        return pair.errors.map(message => ({ field: "presentation", code: "invalid", message }));
    }
    return [
        ...DESIGN_SCHEMES.flatMap(scheme => fontDiagnostics(scheme, themes[scheme], resources.fontFaces)),
        ...fitDiagnostics(themes, resources.fit),
    ];
}
export function resolveDesign(seed, before, operation, resources) {
    const baseline = readDesignSnapshot(before, seed);
    if (!baseline.ok)
        return baseline;
    const requested = readDesignOperation(operation, seed, before.editionId);
    if (!requested.ok)
        return requested;
    const proposed = applyOperation(seed, before, requested.value);
    if (!proposed.ok)
        return proposed;
    const after = readDesignSnapshot(proposed.value, seed);
    if (!after.ok)
        return after;
    const differs = (path) => !sameValue(readPath(before.presentation, path), readPath(after.value.presentation, path));
    const protectedPaths = requested.value.protectedPaths?.filter(differs) ?? [];
    if (protectedPaths.length > 0) {
        return {
            ok: false,
            diagnostics: protectedPaths.map(field => ({
                field, code: "protected", message: "This operation would change a protected design field.",
            })),
        };
    }
    const diagnostics = certifyDesign(after.value.presentation, resources);
    if (diagnostics.length > 0)
        return { ok: false, diagnostics };
    return { ok: true, value: { before: structuredClone(before), after: after.value, changed: DESIGN_PATHS.filter(differs) } };
}
