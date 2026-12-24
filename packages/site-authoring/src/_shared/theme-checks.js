// Generated from shared/theme-checks.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * The checks a site theme must pass before it is stored, and the projection of a stored theme to the complete theme a
 * site renders. `taproot-site theme push` and the app's Advanced settings dialog run the same ones, because the API
 * does not look inside a theme (TR01580). Findings are plain data; each caller words them.
 */
import { bestAvailableWeight } from "@taprootio/espalier/shared/font-helpers";
import { compileFontPlan } from "@taprootio/espalier/shared/font-plan";
import { buildTaprootDarkTheme, buildTaprootLightTheme, DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME, encodeTheme, layerThemes, LIGHTNESS_KEYS, mergePartials, mergeTheme, parseTheme, SEMANTIC_COLOR_NAMES, validateComponentProperties, validateThemePair, VARIANT_COLOR_SOURCES, } from "@taprootio/espalier/shared/theme";
const didYouMean = (nearest) => nearest === undefined ? "" : ` Did you mean '${nearest}'?`;
/** Plain sentences for every finding. The CLI replaces the ones where it can name a command or a file. */
export const THEME_WORDING = Object.freeze({
    not_object: ({ path }) => `${path} must be a JSON object.`,
    missing: ({ scheme, path }) => `${scheme}Theme is missing '${path}'.`,
    collection_too_large: ({ path, maximum }) => `${path} may contain at most ${maximum} entries.`,
    anchor_slots_too_many: ({ path, maximum }) => `${path} entries may define at most ${maximum} slots besides color.`,
    name_too_long: ({ path, maximum }) => `${path} names may contain at most ${maximum} characters.`,
    anchor_name_too_long: ({ path, maximum }) => `${path} names and slot names may contain at most ${maximum} characters.`,
    unknown_field: ({ path, nearest }) => `Unknown theme field '${path}'.${didYouMean(nearest)}`,
    stylesheets: ({ scheme }) => `${scheme}Theme.stylesheets must be [].`,
    encoding_failed: () => "The theme contains text that cannot be stored.",
    unknown_property: ({ property, nearest }) => `Unknown component property '${property}'.${didYouMean(nearest)}`,
    rejected: ({ reason }) => `Espalier rejected the theme: ${reason}`,
    font_stack: ({ path, reason }) => `${path ?? "A font field"} is not a font stack a published page can carry: ${reason}`,
    font_weight: ({ misses }) => misses.map(({ field, family, requested, weightField, available, nearest }) => nearest === undefined
        ? `${field}: "${family}" has no upright face. Choose another family.`
        : `${field}: "${family}" has no face at ${requested === null ? "that weight" : `weight ${requested}`}. `
            + `Set ${weightField} to ${nearest} (it offers ${available.join(", ")}).`).join(" "),
});
export function wordThemeFinding(finding, wording) {
    const word = wording[finding.detail.kind];
    return word(finding.detail);
}
function fieldEditDistance(field, candidate) {
    let beforePrevious = [];
    let previous = Array.from({ length: candidate.length + 1 }, (_, index) => index);
    for (let i = 1; i <= field.length; i += 1) {
        const current = [i];
        for (let j = 1; j <= candidate.length; j += 1) {
            current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + Number(field[i - 1] !== candidate[j - 1]));
            if (i > 1 && j > 1 && field[i - 1] === candidate[j - 2] && field[i - 2] === candidate[j - 1]) {
                current[j] = Math.min(current[j], beforePrevious[j - 2] + 1);
            }
        }
        beforePrevious = previous;
        previous = current;
    }
    return previous[candidate.length];
}
/** The one known name close enough to be what the author meant. A tie suggests nothing. */
export function closeFieldMatch(key, names) {
    let nearest;
    let bestDistance = key.length < 8 ? 2 : 3;
    for (const name of names) {
        if (Math.abs(key.length - name.length) > bestDistance)
            continue;
        const distance = fieldEditDistance(key, name);
        if (distance === bestDistance)
            nearest = undefined;
        if (distance >= bestDistance)
            continue;
        nearest = name;
        bestDistance = distance;
    }
    return nearest;
}
export const MAXIMUM_THEME_OPEN_MAP_ENTRIES = 128;
export const MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS = 64;
// Kept in the same order as DefaultSiteTheme.RequiredProperties. This is the
// storage doctrine rather than every optional Espalier property: a site theme
// may add optional surfaces, but it may not omit one of the groups whose
// absence makes the app, preview, and generator resolve differently.
export const REQUIRED_THEME_PROPERTIES = Object.freeze([
    "seedColor",
    "angles",
    "chroma",
    "lightness",
    "semanticHues",
    "semanticMappings",
    "variantChroma",
    "intents",
    "tones",
    "anchors",
    "roles",
    "contexts",
    "dataRamps",
    "dataPalette",
    "borderRadius",
    "rootFontSize",
    "typeRatio",
    "spaceRatio",
    "viewportMin",
    "viewportMax",
    "stylesheets",
    "pageBackgroundImage",
    "pageBackgroundImageOpacity",
    "fontBody",
    "fontHeadings",
    "fontBrand",
    "fontMonospace",
    "fontMenu",
    "fontWeightBody",
    "fontWeightHeadings",
    "fontWeightBrand",
    "fontWeightMonospace",
    "fontWeightMenu",
]);
export const OPTIONAL_THEME_FIELDS = Object.freeze([
    "explicitMappingTokens",
    "pageBackgroundImageSize",
    "pageBackgroundImageBlendMode",
    "boxBackgroundImage",
    "boxBackgroundImageOpacity",
    "vellumOpacity",
    "vellumBackgroundImage",
    "vellumBackgroundImageOpacity",
    "typeRatioMin",
    "componentProperties",
    "contrastTargets",
]);
export const THEME_FIELD_NAMES = Object.freeze([
    ...REQUIRED_THEME_PROPERTIES,
    ...OPTIONAL_THEME_FIELDS,
]);
const REQUIRED_ANGLE_LEAVES = Object.freeze([
    "analogous",
    "complementary",
    "splitComplementary",
    "triadic",
]);
const REQUIRED_SEMANTIC_HUE_LEAVES = Object.freeze(["danger", "success", "warning", "info"]);
const REQUIRED_DATA_PALETTE_LEAVES = Object.freeze([
    "series1",
    "series2",
    "series3",
    "series4",
    "series5",
    "series6",
    "series7",
    "series8",
]);
// Fixed-shape descendants are part of completeness too. Espalier validation
// accepts these objects sparsely because it also validates page-level deltas;
// a stored agent-authored site theme has the stricter frozen-value contract.
export const REQUIRED_THEME_PATHS = Object.freeze([
    ...REQUIRED_ANGLE_LEAVES.map((leaf) => `angles.${leaf}`),
    ...SEMANTIC_COLOR_NAMES.flatMap((color) => [`chroma.${color}.min`, `chroma.${color}.max`]),
    ...LIGHTNESS_KEYS.map((leaf) => `lightness.${leaf}`),
    ...REQUIRED_SEMANTIC_HUE_LEAVES.map((leaf) => `semanticHues.${leaf}`),
    ...REQUIRED_DATA_PALETTE_LEAVES.map((leaf) => `dataPalette.${leaf}`),
]);
function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}
function has(value, key) {
    return Object.prototype.hasOwnProperty.call(value, key);
}
function hasThemePath(theme, path) {
    let current = theme;
    for (const segment of path.split(".")) {
        if (!isPlainObject(current) || !has(current, segment))
            return false;
        current = current[segment];
    }
    return true;
}
/** Collect absent contract keys without treating present invalid values as omissions. */
export function missingThemeFields(theme, scheme) {
    if (!isPlainObject(theme))
        return [];
    const fields = REQUIRED_THEME_PROPERTIES
        .filter((property) => !has(theme, property))
        .map((property) => `${scheme}Theme.${property}`);
    for (const path of REQUIRED_THEME_PATHS) {
        const segments = path.split(".");
        // A missing root property is already listed. A present null, array, or
        // scalar remains a value-validation fault, not a request for a newer key.
        if (!has(theme, segments[0]))
            continue;
        let current = theme;
        for (const segment of segments) {
            if (!isPlainObject(current))
                break;
            if (!has(current, segment)) {
                fields.push(`${scheme}Theme.${path}`);
                break;
            }
            current = current[segment];
        }
    }
    return fields;
}
function refusal(code, field, detail) {
    return { code, field, detail };
}
function tooLarge(path) {
    return refusal("theme.collection_too_large", path, {
        kind: "collection_too_large", path, maximum: MAXIMUM_THEME_OPEN_MAP_ENTRIES,
    });
}
function isLongName(name) {
    return [...name].length > MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS;
}
function anchorFinding(anchors, path) {
    const entries = Object.values(anchors).filter(isPlainObject);
    if (Object.keys(anchors).some(isLongName)
        || entries.some((anchor) => Object.keys(anchor).some((key) => key !== "color" && isLongName(key)))) {
        return refusal("theme.collection_key_too_long", path, {
            kind: "anchor_name_too_long", path, maximum: MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS,
        });
    }
    if (entries.some((anchor) => Object.keys(anchor).filter((key) => key !== "color").length > MAXIMUM_THEME_OPEN_MAP_ENTRIES)) {
        return refusal("theme.collection_too_large", path, {
            kind: "anchor_slots_too_many", path, maximum: MAXIMUM_THEME_OPEN_MAP_ENTRIES,
        });
    }
    return undefined;
}
function openMapFinding(theme, scheme) {
    for (const property of ["anchors", "contexts", "dataRamps"]) {
        const collection = theme[property];
        if (!isPlainObject(collection))
            continue;
        const path = `${scheme}Theme.${property}`;
        if (Object.keys(collection).length > MAXIMUM_THEME_OPEN_MAP_ENTRIES)
            return tooLarge(path);
        if (property !== "anchors")
            continue;
        const finding = anchorFinding(collection, path);
        if (finding)
            return finding;
    }
    return undefined;
}
function toneMapFinding(tones, path) {
    if (!isPlainObject(tones))
        return refusal("theme.document_invalid", path, { kind: "not_object", path });
    if (Object.keys(tones).length > MAXIMUM_THEME_OPEN_MAP_ENTRIES)
        return tooLarge(path);
    if (Object.keys(tones).some(isLongName)) {
        return refusal("theme.collection_key_too_long", path, {
            kind: "name_too_long", path, maximum: MAXIMUM_THEME_OPEN_MAP_KEY_SCALARS,
        });
    }
    return undefined;
}
function toneMapsFinding(theme, scheme) {
    const root = toneMapFinding(theme.tones, `${scheme}Theme.tones`);
    if (root || !isPlainObject(theme.contexts))
        return root;
    for (const [contextName, context] of Object.entries(theme.contexts)) {
        if (!isPlainObject(context) || !has(context, "tones"))
            continue;
        const finding = toneMapFinding(context.tones, `${scheme}Theme.contexts.${contextName}.tones`);
        if (finding)
            return finding;
    }
    return undefined;
}
function incomplete(scheme, path) {
    return refusal("theme.incomplete", `${scheme}Theme.${path}`, { kind: "missing", scheme, path });
}
function completenessFinding(theme, scheme) {
    const root = `${scheme}Theme`;
    if (!isPlainObject(theme))
        return refusal("theme.document_invalid", root, { kind: "not_object", path: root });
    const absent = REQUIRED_THEME_PROPERTIES.find((property) => !has(theme, property));
    if (absent !== undefined)
        return incomplete(scheme, absent);
    for (const property of ["semanticMappings", "variantChroma", "tones"]) {
        const path = `${root}.${property}`;
        if (!isPlainObject(theme[property]))
            return refusal("theme.document_invalid", path, { kind: "not_object", path });
    }
    const bounded = openMapFinding(theme, scheme) ?? toneMapsFinding(theme, scheme);
    if (bounded)
        return bounded;
    const missing = REQUIRED_THEME_PATHS.find((path) => !hasThemePath(theme, path));
    return missing === undefined ? undefined : incomplete(scheme, missing);
}
function unknownNames(object, names, parent) {
    if (!isPlainObject(object))
        return [];
    return Object.keys(object).filter((name) => !names.includes(name)).map((name) => {
        const nearest = closeFieldMatch(name, names);
        const path = `${parent}.${name}`;
        return {
            code: "theme.field_unknown",
            field: path,
            alternatives: nearest === undefined ? undefined : [nearest],
            detail: { kind: "unknown_field", path, nearest },
            value: object[name],
        };
    });
}
function unknownFieldFinding(theme, scheme) {
    const finding = unknownNames(theme, THEME_FIELD_NAMES, `${scheme}Theme`)[0];
    if (finding === undefined)
        return undefined;
    const { value: _value, ...rest } = finding;
    return rest;
}
const CHROMA_RANGE = Object.freeze(["min", "max"]);
/** The groups, in a theme and in its contexts, where Espalier ignores a name it does not know. */
const NESTED_THEME_FIELDS = Object
    .freeze({
    angles: { names: REQUIRED_ANGLE_LEAVES },
    semanticHues: { names: REQUIRED_SEMANTIC_HUE_LEAVES },
    chroma: { names: SEMANTIC_COLOR_NAMES, leaves: CHROMA_RANGE },
    variantChroma: { names: VARIANT_COLOR_SOURCES },
    semanticMappings: { names: SEMANTIC_COLOR_NAMES, leaves: ["source", "lightness"] },
});
const DATA_RAMP_FIELDS = Object.freeze({
    sequential: ["type", "source", "steps", "lightnessStart", "lightnessEnd"],
    diverging: ["type", "start", "end", "neutral", "steps"],
});
const entriesOf = (value) => isPlainObject(value) ? Object.entries(value) : [];
function unknownGroupNames(owner, parent) {
    if (!isPlainObject(owner))
        return [];
    return Object.entries(NESTED_THEME_FIELDS).flatMap(([group, { names, leaves }]) => {
        const path = `${parent}.${group}`;
        const inside = leaves
            ? entriesOf(owner[group]).flatMap(([name, entry]) => unknownNames(entry, leaves, `${path}.${name}`))
            : [];
        return [...unknownNames(owner[group], names, path), ...inside];
    });
}
/**
 * Every misspelled name inside a theme's groups. Not part of `checkThemePair`, because a stored theme may already hold
 * one; the dialog refuses only those an edit adds or changes (TR01580).
 */
export function unknownNestedThemeFields(theme, scheme) {
    if (!isPlainObject(theme))
        return [];
    const root = `${scheme}Theme`;
    return [
        ...unknownGroupNames(theme, root),
        ...entriesOf(theme.contexts).flatMap(([name, context]) => unknownGroupNames(context, `${root}.contexts.${name}`)),
        ...entriesOf(theme.dataRamps).flatMap(([name, ramp]) => unknownNames(ramp, DATA_RAMP_FIELDS[ramp?.type] ?? [], `${root}.dataRamps.${name}`)),
    ];
}
function stylesheetFinding(theme, scheme) {
    // Espalier keeps this array in its complete theme document, but an external
    // stylesheet is mutable code outside the frozen authoring-preview inventory.
    // Agent themes use roles, contexts, anchors, and the font-family fields; they
    // must not add a second styling channel that the preview CSP cannot reproduce.
    if (!Array.isArray(theme.stylesheets) || theme.stylesheets.length === 0)
        return undefined;
    return refusal("theme.stylesheets_unsupported", `${scheme}Theme.stylesheets`, { kind: "stylesheets", scheme });
}
/** Espalier's complete default theme for each scheme: the base every stored theme is rendered over. */
export const SCHEME_DEFAULTS = Object.freeze({ light: DEFAULT_LIGHT_THEME, dark: DEFAULT_DARK_THEME });
/**
 * The tokens a stored theme's `explicitMappingTokens` marker claims, or
 * undefined when the document has no usable marker at all.
 *
 * Espalier accepts a marker all-or-nothing: one entry that is not a semantic
 * token name, one duplicate, or one name with no matching `semanticMappings`
 * entry and it ignores the whole marker, falling back to treating every stored
 * mapping as a pin. Reading a malformed marker leniently here — keeping the
 * entries that happen to parse — would make this CLI describe and project a
 * theme that renders differently from what Espalier actually resolves, which
 * is the one thing the projection must never do.
 */
export function serializedMarkerTokens(theme) {
    const tokens = theme?.explicitMappingTokens;
    if (!Array.isArray(tokens))
        return undefined;
    const names = SEMANTIC_COLOR_NAMES;
    if (tokens.some((token) => typeof token !== "string" || !names.includes(token)))
        return undefined;
    const unique = new Set(tokens);
    if (unique.size !== tokens.length)
        return undefined;
    if (unique.size > 0) {
        if (!isPlainObject(theme.semanticMappings))
            return undefined;
        for (const token of unique) {
            if (!has(theme.semanticMappings, token))
                return undefined;
        }
    }
    return unique;
}
/**
 * Which of a stored theme's `semanticMappings` its author actually pinned: the
 * marker's tokens, or — for a document that carries no usable marker — all of
 * them, since a marker-less document predates the contract and every mapping
 * in it is still a pin.
 */
export function authoredMappingTokens(theme) {
    if (!isPlainObject(theme) || !isPlainObject(theme.semanticMappings))
        return new Set();
    return serializedMarkerTokens(theme) ?? new Set(Object.keys(theme.semanticMappings));
}
const THEME_REFUSED = "theme.validation_failed";
function ordinaryRefusalField(message) {
    return /^\s*(?:light|dark):\s*Every entry in ([A-Za-z0-9_.-]+)/u.exec(message)?.[1]
        ?? /^\s*(?:light|dark):\s*([A-Za-z0-9_.-]+)/u.exec(message)?.[1]
        ?? (/^\s*contexts\b/u.test(message) ? "contexts" : undefined);
}
function componentFinding(finding, reason, tokenManifest) {
    const { scheme, context, property, code } = finding;
    const field = [`${scheme}Theme`];
    if (context !== null)
        field.push("contexts", context);
    field.push("componentProperties");
    if (property !== null)
        field.push(property);
    // Espalier suggests the nearest settable name even for unrelated inputs.
    const unknownProperty = code === "unknown" && property !== null;
    const nearest = unknownProperty
        ? closeFieldMatch(property.slice("--esp-".length), tokenManifest.tokens
            .filter((entry) => entry.settable === true)
            .map(({ name }) => name.slice("--esp-".length)))
        : undefined;
    const fullName = nearest === undefined ? undefined : "--esp-" + nearest;
    return {
        code: THEME_REFUSED,
        field: field.join("."),
        alternatives: fullName === undefined ? undefined : [fullName],
        detail: unknownProperty ? { kind: "unknown_property", property, nearest: fullName } : { kind: "rejected", reason },
    };
}
function rejected(reason, field) {
    return { code: THEME_REFUSED, field, detail: { kind: "rejected", reason } };
}
/** Every problem Espalier reports, ordinary errors first (TR01419). */
function rejectionFindings(errors, components, tokenManifest) {
    const ordinaryCount = Math.max(0, errors.length - components.length);
    const findings = [
        ...errors.slice(0, ordinaryCount).map((message) => rejected(message, ordinaryRefusalField(message))),
        ...components.map((finding, index) => componentFinding(finding, errors[ordinaryCount + index] ?? "The theme pair is invalid.", tokenManifest)),
    ];
    return findings.length > 0 ? findings : [rejected("The theme pair is invalid.")];
}
/** Every refusal for a complete light and dark pair, and the encoded pair when there is none. */
export function checkThemePair(lightTheme, darkTheme, { tokenManifest }) {
    const refused = (...findings) => ({ ok: false, findings });
    const shape = completenessFinding(lightTheme, "light")
        ?? completenessFinding(darkTheme, "dark")
        ?? unknownFieldFinding(lightTheme, "light")
        ?? unknownFieldFinding(darkTheme, "dark");
    if (shape)
        return refused(shape);
    let light;
    let dark;
    try {
        light = encodeTheme(lightTheme);
        dark = encodeTheme(darkTheme);
    }
    catch (error) {
        return refused({ code: "theme.encoding_failed", cause: error, detail: { kind: "encoding_failed" } });
    }
    const stylesheets = () => stylesheetFinding(lightTheme, "light")
        ?? stylesheetFinding(darkTheme, "dark");
    const result = validateThemePair(light, dark);
    if (!result.valid) {
        // Espalier appends one error per component finding after its ordinary errors (TR01419).
        const components = validateComponentProperties(light, dark);
        // An external stylesheet is refused before a theme whose only errors are component findings.
        const stylesheet = components.length >= result.errors.length ? stylesheets() : undefined;
        return stylesheet ? refused(stylesheet) : refused(...rejectionFindings(result.errors, components, tokenManifest));
    }
    const stylesheet = stylesheets();
    return stylesheet ? refused(stylesheet) : { ok: true, light, dark, warnings: result.warnings };
}
const FONT_SLOTS = Object.freeze({
    body: { family: "fontBody", weight: "fontWeightBody", defaultWeight: 400 },
    headings: { family: "fontHeadings", weight: "fontWeightHeadings", defaultWeight: 700 },
    brand: { family: "fontBrand", weight: "fontWeightBrand", defaultWeight: 700 },
    menu: { family: "fontMenu", weight: "fontWeightMenu", defaultWeight: 700 },
    monospace: { family: "fontMonospace", weight: "fontWeightMonospace", defaultWeight: 400 },
});
function uprightWeights(catalog, family) {
    return Object.keys(catalog.profiles?.[family] ?? {})
        .filter((weight) => /^\d+$/u.test(weight))
        .sort((left, right) => Number(left) - Number(right));
}
/** The font field whose stack Espalier cannot embed, found one field at a time. */
function invalidFontStack(themes, catalog) {
    for (const scheme of ["light", "dark"]) {
        for (const { family } of Object.values(FONT_SLOTS)) {
            const value = themes[scheme][family];
            if (typeof value !== "string" || value === "")
                continue;
            try {
                compileFontPlan({ lightTheme: { ...DEFAULT_LIGHT_THEME, fontBody: value }, darkTheme: DEFAULT_DARK_THEME, catalog });
            }
            catch (error) {
                return { field: `${scheme}Theme.${family}`, reason: error?.message ?? String(error) };
            }
        }
    }
    return undefined;
}
/**
 * The refusal a publish would hit, checked the way the generator checks it:
 * both themes merged over the defaults, compiled into a font plan against the
 * same catalog. A font field whose catalog family has no face at that field's
 * weight fails the plan; each such field is named with the nearest weight the
 * family has. A font stack Espalier cannot embed is refused by name too.
 */
export function findFontRefusal(encodedLight, encodedDark, catalog) {
    const themes = {
        light: mergeTheme(DEFAULT_LIGHT_THEME, parseTheme(encodedLight) ?? {}),
        dark: mergeTheme(DEFAULT_DARK_THEME, parseTheme(encodedDark) ?? {}),
    };
    let plan;
    try {
        plan = compileFontPlan({ lightTheme: themes.light, darkTheme: themes.dark, catalog });
    }
    catch (error) {
        const invalid = invalidFontStack(themes, catalog);
        return {
            code: "theme.font_stack_invalid",
            field: invalid?.field,
            cause: error,
            detail: {
                kind: "font_stack",
                path: invalid?.field,
                reason: invalid?.reason ?? error?.message ?? String(error),
            },
        };
    }
    if (plan.missingProfiles.length === 0)
        return undefined;
    // Espalier groups a missing face's schemes and slots independently, so each
    // scheme is compiled on its own (beside the other's defaults, which request
    // no catalog face) to know exactly which fields fail.
    const misses = ["light", "dark"].flatMap((scheme) => {
        const single = compileFontPlan({
            lightTheme: scheme === "light" ? themes.light : DEFAULT_LIGHT_THEME,
            darkTheme: scheme === "dark" ? themes.dark : DEFAULT_DARK_THEME,
            catalog,
        });
        return single.missingProfiles.flatMap((miss) => miss.slots.flatMap((name) => {
            const slot = FONT_SLOTS[name];
            if (slot === undefined)
                return [];
            const available = uprightWeights(catalog, miss.family);
            return [{
                    field: `${scheme}Theme.${slot.weight}`,
                    family: miss.family,
                    requested: miss.weight,
                    weightField: slot.weight,
                    available,
                    nearest: available.length === 0
                        ? undefined
                        : bestAvailableWeight(String(miss.weight ?? slot.defaultWeight), available),
                }];
        }));
    });
    return {
        code: "theme.font_weight_unavailable",
        field: misses[0]?.field,
        detail: { kind: "font_weight", misses },
    };
}
// ---------------------------------------------------------------------------
// Pulled themes
// ---------------------------------------------------------------------------
// Espalier's defaults carry no page background at all, but a stored theme must have both keys. No image is
// the rendered truth, and the opacity of an absent image is neutral; these are the values pull has always
// written there, so a pulled theme does not change.
const NO_IMAGE_BACKGROUND_OPACITY = Object.freeze({ light: 0.5, dark: 0.55 });
/**
 * Taproot's own theme, which a site shows until it stores one (TR01580). An edit must start from it: any stored theme
 * replaces it completely.
 */
export function houseTheme(scheme) {
    const theme = parseTheme(scheme === "dark" ? buildTaprootDarkTheme("") : buildTaprootLightTheme(""));
    return { ...theme, pageBackgroundImage: "" };
}
/** The complete theme a consumer layers a stored theme onto: Espalier's scheme defaults, with no page background. */
export function effectiveThemeBase(scheme) {
    return {
        ...SCHEME_DEFAULTS[scheme],
        pageBackgroundImage: "",
        pageBackgroundImageOpacity: NO_IMAGE_BACKGROUND_OPACITY[scheme],
    };
}
/**
 * Project one stored scheme theme to the complete theme a consumer actually
 * renders (TR00775).
 *
 * Taproot stores what was written. A site whose theme was seeded or written
 * before a key existed keeps a sparse document, and every consumer — the
 * app's preview, the generator, the published runtime — resolves it the same
 * way for every theme: as stored, over Espalier's scheme defaults alone. No
 * renderer layers the Taproot house theme under a stored theme any more
 * (TR00879), whoever manages it. (The site editor keeps a house reference
 * layer for its own inheritance display; it is inert for a complete theme and
 * is not what the site publishes.) `pull` writes exactly that effective theme,
 * so a fresh workspace validates and a designer edits every group with its
 * authoritative value instead of reconstructing it.
 *
 * Semantic mappings are the one group that is *not* filled from defaults.
 * Espalier compiles them from `roles` at merge time, and since 4.18.0 the
 * serialized `explicitMappingTokens` marker decides which stored mappings
 * pin their token: an entry the marker does not claim is a cached value the
 * resolver recompiles. So the projection keeps exactly the claimed mappings
 * and drops the rest. Writing an unclaimed one back would pin a role-derived
 * token and make the roles inert for it from then on — the failure a complete
 * seeded theme used to exhibit for every token at once. A document carrying no
 * usable marker predates that contract, and every mapping in it is still a
 * pin, so all of them survive. `theme push` then stores pins only, and
 * `theme push`'s own warnings report any mapping the marker leaves inert.
 *
 * Layering alone is not rendering parity: `mergeTheme` also lets an
 * unpinned type-role ink inherit a customized `text` mapping, and lets a
 * `chroma.text` override flow into the type-role chroma bands the document
 * did not set. Filling those groups from the defaults, or dropping a
 * cached mapping that was holding a token at its default, would change
 * what the site renders. So the projection is reconciled against Espalier
 * itself: the stored theme is resolved exactly the way its consumers resolve
 * it, the projected document is resolved the same way, and every difference
 * is written back as the rendered value (a mapping pin, a chroma band). The
 * result validates, keeps the author's pins, and renders what the site
 * rendered before the pull.
 */
export function projectPulledTheme(stored, scheme) {
    const source = isPlainObject(stored) ? stored : {};
    const base = effectiveThemeBase(scheme);
    // A page shows a stored background without an opacity at full strength (TR01580).
    if (source.pageBackgroundImage)
        base.pageBackgroundImageOpacity = 1;
    const { semanticMappings: _baseMappings, ...layerable } = base;
    // The marker is set on the base so mergePartials treats every stored
    // mapping as authored; the pin filter below then decides which survive.
    const merged = mergePartials({ ...layerable, semanticMappings: {}, explicitMappingTokens: [] }, source);
    const authored = authoredMappingTokens(source);
    const pins = {};
    if (isPlainObject(source.semanticMappings)) {
        for (const [token, mapping] of Object.entries(source.semanticMappings)) {
            if (authored.has(token))
                pins[token] = mapping;
        }
    }
    return reconcileWithRendering({ ...merged, semanticMappings: pins, explicitMappingTokens: Object.keys(pins) }, source, scheme, authored);
}
/** What a consumer renders for a stored theme: the partial it layers, resolved over Espalier's defaults. */
function renderedTheme(stored, scheme) {
    return mergeTheme(SCHEME_DEFAULTS[scheme], parseTheme(layerThemes(encodeTheme(stored))) ?? {});
}
function canonicalJson(value) {
    if (Array.isArray(value))
        return JSON.stringify(value.map((entry) => JSON.parse(canonicalJson(entry))));
    if (value === null || typeof value !== "object")
        return JSON.stringify(value);
    return JSON.stringify(Object.fromEntries(Object.keys(value).sort().map((key) => [key, JSON.parse(canonicalJson(value[key]))])));
}
/**
 * Bring the projected document to rendering parity with the stored theme.
 * Two passes suffice: a mapping pin can change what a companion token
 * inherits, so the comparison runs again after the first corrections.
 *
 * One deliberate exception, and it is the whole point of the pins-only
 * document: a token its author never pinned is role-derived, so writing the
 * value it happens to resolve to today would pin it and make the roles inert
 * for it from then on — the defect Espalier 4.18.0 fixed. Those tokens stay
 * out of the projection and keep recompiling. Every other difference between
 * the projection and the stored theme's rendering is written back.
 */
function reconcileWithRendering(projected, stored, scheme, authored) {
    const defaults = SCHEME_DEFAULTS[scheme];
    let rendered;
    try {
        rendered = renderedTheme(stored, scheme);
    }
    catch {
        // An invalid stored theme cannot be rendered for comparison; validation
        // reports it, and the layered projection is the best available document.
        return projected;
    }
    let current = projected;
    for (let pass = 0; pass < 2; pass += 1) {
        let candidate;
        try {
            candidate = mergeTheme(defaults, current);
        }
        catch {
            return current;
        }
        let changed = false;
        for (const key of Object.keys(rendered)) {
            if (key === "explicitMappingTokens")
                continue;
            if (canonicalJson(rendered[key]) === canonicalJson(candidate[key]))
                continue;
            changed = true;
            if (key === "semanticMappings") {
                const pins = { ...current.semanticMappings };
                for (const [token, mapping] of Object.entries(rendered.semanticMappings)) {
                    if (canonicalJson(mapping) === canonicalJson(candidate.semanticMappings[token]))
                        continue;
                    if (!authored.has(token))
                        continue;
                    pins[token] = structuredClone(mapping);
                }
                current = { ...current, semanticMappings: pins, explicitMappingTokens: Object.keys(pins) };
            }
            else {
                current = { ...current, [key]: structuredClone(rendered[key]) };
            }
        }
        if (!changed)
            break;
    }
    return current;
}
