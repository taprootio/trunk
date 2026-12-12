// Generated from shared/content-inset.ts by scripts/sync-field-validation.mjs. Do not edit.
import { buildTaprootLightTheme, DEFAULT_LIGHT_THEME, mergeTheme, parseTheme } from "@taprootio/espalier/shared/theme";
import { computeThemeProperties } from "@taprootio/espalier/shared/theme-properties";
export const CONTENT_INSET_OPTIONS = ["small", "small-to-normal", "normal", "normal-to-medium", "medium"];
export const DEFAULT_CONTENT_INSET = CONTENT_INSET_OPTIONS[1];
export const CONTENT_WELL_MAX_REM = 72;
export function normalizeContentInset(value) {
    return CONTENT_INSET_OPTIONS.find(option => option === value) ?? DEFAULT_CONTENT_INSET;
}
const builtInLight = mergeTheme(DEFAULT_LIGHT_THEME, parseTheme(buildTaprootLightTheme("")) ?? {});
const cachedScales = new Map();
function contentScales(lightTheme, viewportWidth) {
    const key = `${viewportWidth ?? ""}\0${lightTheme}`;
    const cached = cachedScales.get(key);
    if (cached)
        return cached;
    const resolved = lightTheme ? mergeTheme(DEFAULT_LIGHT_THEME, parseTheme(lightTheme) ?? {}) : builtInLight;
    const options = { viewportWidth };
    const properties = computeThemeProperties(resolved, "light", options);
    const effective = properties[`--esp-size-${DEFAULT_CONTENT_INSET}`]
        ? properties
        : computeThemeProperties(builtInLight, "light", options);
    const result = Object.fromEntries(CONTENT_INSET_OPTIONS.map(inset => [inset, effective[`--esp-size-${inset}`]]));
    if (cachedScales.size === 12) {
        const oldest = cachedScales.keys().next().value;
        if (oldest !== undefined)
            cachedScales.delete(oldest);
    }
    cachedScales.set(key, result);
    return result;
}
export function resolveContentInset(lightTheme, value, viewportWidth) {
    return contentScales(lightTheme, viewportWidth)[normalizeContentInset(value)];
}
const number = "[+-]?(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+)";
const atFixedWidth = new RegExp(`^clamp\\((${number})rem,\\s*(${number})rem\\s*\\+\\s*(${number})px,\\s*(${number})rem\\)$`, "u");
const remLength = new RegExp(`^(${number})rem$`, "u");
export function contentInsetPixels(lightTheme, value, viewportWidth) {
    const css = resolveContentInset(lightTheme, value, viewportWidth);
    const fixed = remLength.exec(css);
    if (fixed)
        return 16 * Number(fixed[1]);
    const clamp = atFixedWidth.exec(css);
    if (!clamp)
        throw new Error(`Unsupported Espalier inset length: ${css}`);
    const [minimum, intercept, pixels, maximum] = clamp.slice(1).map(Number);
    return Math.max(16 * minimum, Math.min(16 * maximum, 16 * intercept + pixels));
}
