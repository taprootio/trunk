// Generated from shared/media-presentation.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * The one owner of how an image, a video and a video embed are sized and
 * bordered: the site-default option lists and normalizers, the per-block
 * override grammar, and the CSS values built from them.
 *
 * Images, the Video block and the Video embed block read the same two site
 * settings (max height, border width) and take the same two optional per-block
 * overrides, so they share these functions and the custom properties they set.
 *
 * It is pure and dependency-free. The generator, the editor and the
 * site-authoring CLI cannot all import this file, so
 * `node scripts/sync-field-validation.mjs` writes their copies; edit only this
 * file and re-run it. The API mirrors the site-setting ranges in
 * `SiteSettings.cs`.
 */
/** The "no explicit choice" sentinel stored in place of an override. */
export const TIPTAP_SITE_DEFAULT = "site-default";
export const DEFAULT_TIPTAP_IMAGE_MAX_HEIGHT_VH = 60;
export const TIPTAP_IMAGE_MAX_HEIGHT_OPTIONS = [45, 60, 75, 90];
// Mirrors TiptapImageBorder in the API's SiteSettings.cs. 2px matches
// esp-image's built-in border so untouched sites keep their current look.
export const TIPTAP_IMAGE_BORDER_WIDTH_MIN = 0;
export const TIPTAP_IMAGE_BORDER_WIDTH_MAX = 20;
export const DEFAULT_TIPTAP_IMAGE_BORDER_WIDTH_PX = 2;
/** The custom property every sized media block reads its max height from. */
export const MEDIA_MAX_HEIGHT_PROPERTY = "--taproot-article-image-max-height";
/** The custom property every bordered media block reads its border from. */
export const MEDIA_BORDER_PROPERTY = "--esp-image-border";
/**
 * The custom property a card grid or an image row holds its images' whole frame in.
 * The images read it as their `border` shorthand, not through `--esp-image-border`,
 * because the page shell sets that one on each free-form image and would win (TR01421).
 */
export const MEDIA_FRAME_PROPERTY = "--taproot-media-border";
/**
 * The frame's width alone, set beside the frame. A framed image is `content-box` so its aspect ratio and its
 * raster stay whole inside the frame, and a row caps its width with twice this width added (TR01421).
 */
export const MEDIA_FRAME_WIDTH_PROPERTY = "--taproot-media-border-width";
/** The space a frame takes from an image's `inline-size` and `block-size`, in the image's own units. */
// Clamped at zero: a negative calc() width draws no border, so it must not widen the image either.
export const MEDIA_FRAME_INSET = `calc(2 * max(0px, var(${MEDIA_FRAME_WIDTH_PROPERTY}, 0px)))`;
/** The declaration card and row images use: the host's frame, or none when it sets none. */
export const MEDIA_FRAME_DECLARATION = `border: var(${MEDIA_FRAME_PROPERTY}, none)`;
/** A number, or text read as one (a cleared field reads as 0); anything else is not a number. */
function optionNumber(value) {
    if (typeof value === "number")
        return value;
    return typeof value === "string" ? Number(value) : Number.NaN;
}
function isMaxHeightOption(value) {
    return TIPTAP_IMAGE_MAX_HEIGHT_OPTIONS.includes(optionNumber(value));
}
/** The site max height (in vh) for any stored value; anything outside the options is the default. */
export function normalizeImageMaxHeight(value) {
    return isMaxHeightOption(value)
        ? optionNumber(value)
        : DEFAULT_TIPTAP_IMAGE_MAX_HEIGHT_VH;
}
/** An explicit per-image max height choice, or null for the site default, the sentinel or an invalid value. */
export function explicitImageMaxHeight(value) {
    if (value === TIPTAP_SITE_DEFAULT || value === undefined || value === null)
        return null;
    return isMaxHeightOption(value) ? optionNumber(value) : null;
}
/** The site border width in pixels for any stored value; anything outside the range is the default. */
export function normalizeImageBorderWidthPx(value) {
    const parsed = optionNumber(value);
    if (!Number.isFinite(parsed))
        return DEFAULT_TIPTAP_IMAGE_BORDER_WIDTH_PX;
    const width = Math.trunc(parsed);
    return width >= TIPTAP_IMAGE_BORDER_WIDTH_MIN && width <= TIPTAP_IMAGE_BORDER_WIDTH_MAX
        ? width
        : DEFAULT_TIPTAP_IMAGE_BORDER_WIDTH_PX;
}
const CSS_LENGTH_UNITS = "px|em|rem|ch|ex|vw|vh|svh|lvh|dvh|svw|lvw|dvw|vmin|vmax|%";
const CSS_LENGTH_RE = new RegExp(`^\\d+(?:\\.\\d+)?(?:${CSS_LENGTH_UNITS})$`, "i");
const CSS_VAR_RE = /^var\(--[a-z0-9-]+\)$/i;
const CSS_CALC_TERM = `(?:\\d+(?:\\.\\d+)?(?:${CSS_LENGTH_UNITS})|\\d+(?:\\.\\d+)?|var\\(--[a-z0-9-]+\\))`;
const CSS_CALC_RE = new RegExp(`^calc\\(\\s*${CSS_CALC_TERM}(?:\\s*[+\\-*/]\\s*${CSS_CALC_TERM})*\\s*\\)$`, "i");
/**
 * Validate a user-supplied CSS length for per-block presentation overrides
 * (max height, border width). These values are emitted into inline styles on
 * published pages, so anything outside this strict grammar is rejected:
 * unitless `0`, a non-negative length, `var(--token)`, `calc(...)` of those
 * terms, and — when `allowNone` is set — the `none` keyword (max-height).
 * Returns the trimmed value, or null when invalid or set to the site default.
 * `percent: false` refuses a percentage anywhere in the value, `calc()` included.
 */
export function normalizeCssLengthOverride(value, options) {
    if (typeof value !== "string")
        return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed === TIPTAP_SITE_DEFAULT)
        return null;
    if (trimmed === "0")
        return trimmed;
    if (options?.allowNone && trimmed.toLowerCase() === "none")
        return "none";
    if (options?.percent === false && trimmed.includes("%"))
        return null;
    if (CSS_LENGTH_RE.test(trimmed))
        return trimmed;
    if (CSS_VAR_RE.test(trimmed))
        return trimmed;
    if (CSS_CALC_RE.test(trimmed))
        return trimmed;
    return null;
}
/**
 * The validated max height override of a block (a CSS length or "none"), or null for the site default.
 * A bare percentage reads as that share of the screen height, the unit of the site default: a page body
 * has no set height, so `max-height: 50%` would not cap the image at all. A percentage inside `calc()`
 * cannot be read that way, so it is refused (TR01434).
 */
export function normalizeMaxHeightOverride(value) {
    const length = normalizeCssLengthOverride(value, { allowNone: true });
    if (length === null)
        return null;
    const percent = /^(\d+(?:\.\d+)?)%$/.exec(length);
    if (percent)
        return `${percent[1]}vh`;
    return length.includes("%") ? null : length;
}
/** The validated border width override of a block (a CSS length), or null for the site default. */
export function normalizeBorderWidthOverride(value) {
    return normalizeCssLengthOverride(value);
}
/**
 * The validated `mediaBorderWidth` of a hero, call to action, card grid or image row, or null for the default.
 * A percentage is refused: `border-width` takes none, and the frame inset in a `calc()` would size by the
 * image's own width instead of the border. Image and video `borderWidth` keep the older grammar (TR01421).
 */
export function normalizeFrameWidthOverride(value) {
    return normalizeCssLengthOverride(value, { percent: false });
}
/**
 * The frame color: a theme's `--esp-image-border-color` (Espalier 7.15.0), else the border color the frame
 * always used. Video frames reset the property in the page shell so they keep the border color (TR01475).
 */
export const IMAGE_FRAME_COLOR = "var(--esp-image-border-color, var(--esp-color-border))";
/** CSS value for the border hook given a width; zero collapses to none. */
export function imageBorderValue(width) {
    return /^0(?:\.0+)?(?:[a-z%]+)?$/i.test(width) ? "none" : `${width} solid ${IMAGE_FRAME_COLOR}`;
}
/** The site-default border as CSS, from the stored pixel width. */
export function siteDefaultBorderValue(widthPx) {
    return imageBorderValue(`${normalizeImageBorderWidthPx(widthPx)}px`);
}
/**
 * The inline custom-property declarations that carry a block's overrides.
 * Only an explicit, valid override is emitted, so an absent one keeps
 * following the site default.
 */
export function mediaOverrideStyleParts(overrides) {
    const parts = [];
    const maxHeight = normalizeMaxHeightOverride(overrides.maxHeight);
    const borderWidth = normalizeBorderWidthOverride(overrides.borderWidth);
    // A unitless zero would make the video frame's width calc invalid; 0px means the same to an image.
    if (maxHeight)
        parts.push(`${MEDIA_MAX_HEIGHT_PROPERTY}: ${maxHeight === "0" ? "0px" : maxHeight}`);
    if (borderWidth)
        parts.push(`${MEDIA_BORDER_PROPERTY}: ${imageBorderValue(borderWidth)}`);
    return parts;
}
/** The host declaration that frames every image of a card grid or image row; empty leaves them unframed. */
export function mediaFrameStyleParts(width) {
    const borderWidth = normalizeFrameWidthOverride(width);
    return borderWidth
        ? [
            `${MEDIA_FRAME_PROPERTY}: ${imageBorderValue(borderWidth)}`,
            `${MEDIA_FRAME_WIDTH_PROPERTY}: ${imageBorderValue(borderWidth) === "none" ? "0px" : borderWidth}`,
        ]
        : [];
}
