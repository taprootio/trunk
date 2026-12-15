// Generated from shared/cta-decoration-paint.ts by scripts/sync-field-validation.mjs. Do not edit.
import { COMPACT_PANEL_MAX } from "./compact-panel.js";
import registry from "./free-form-section-registry.json" with { type: "json" };
import { imageDescriptionIssues } from "./image-description-validation.js";
export const CTA_ART_IMAGE_KEYS = ["image", "darkImage", "compactImage", "compactDarkImage"];
export const CTA_ART_COMPACT_MAX = COMPACT_PANEL_MAX;
export const CTA_ART_LAYER_CLASS = "cta-art";
const sectionFields = registry.section.attrs.decoration.fields;
const { image, opacity, sizeMode: _sectionSizeMode, ...placementFields } = sectionFields;
export const CTA_DECORATION_FIELDS = {
    image,
    darkImage: { ...image, required: false },
    compactImage: { ...image, required: false },
    compactDarkImage: { ...image, required: false },
    ...placementFields,
    opacity: { ...opacity, default: undefined },
    paint: { type: "enum", values: ["mask", "original"], default: "mask" },
    artScrim: { type: "number", minimum: 0, maximum: 1, default: 0.65 },
    scrimEnabled: { type: "boolean" },
    hideAtCompact: { type: "boolean", default: false },
};
export const CTA_ART_OPACITY = { mask: opacity.default, original: 0.55 };
export const CTA_ART_GUIDANCE = "Artwork is decorative and sits inside the border, under the copy and button. The scrim uses the panel's effective background to mute artwork evenly across the full panel. Turn it on or lower the artwork opacity if the copy or button is hard to read.";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
function isRecord(value) {
    if (value === null || typeof value !== "object")
        return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === null || prototype === Object.prototype;
}
function hasOwn(value, key) {
    return Object.prototype.hasOwnProperty.call(value, key);
}
function pointer(value) {
    return value.replaceAll("~", "~0").replaceAll("/", "~1");
}
export function isSafeRootRelativeOrHttpsUrl(value) {
    if (typeof value !== "string" || value === "" || /[\u0000-\u0020\u007f\\]/u.test(value))
        return false;
    if (value.startsWith("/"))
        return !value.startsWith("//");
    if (!/^https:\/\//iu.test(value))
        return false;
    try {
        const url = new URL(value);
        return url.protocol === "https:" && url.hostname !== "" && url.username === "" && url.password === "";
    }
    catch {
        return false;
    }
}
export { isSafeRootRelativeOrHttpsUrl as isSafeDecorationUrl };
function reportUnknown(value, keys, path, report) {
    for (const key of Object.keys(value)) {
        if (!keys.includes(key)) {
            report({ path: `${path}/${pointer(key)}`, expected: "be a supported field", kind: "unknown" });
        }
    }
}
function validateImage(value, path, report, acceptDelivery) {
    if (!isRecord(value)) {
        report({ path, expected: "be a site-owned processed image", kind: "imageKeys" });
        return;
    }
    reportUnknown(value, [...image.requiredKeys, ...image.optionalKeys], path, report);
    for (const key of image.requiredKeys) {
        if (!hasOwn(value, key)) {
            report({ path: `${path}/${key}`, expected: "be included in the processed image", kind: "imageKeys" });
        }
    }
    const imageId = value.imageId;
    if (typeof imageId !== "string" || !uuid.test(imageId)) {
        report({ path: `${path}/imageId`, expected: "be a canonical lowercase image UUID" });
    }
    const placeholder = !acceptDelivery && value.src === "" && Array.isArray(value.urls) && value.urls.length === 0;
    const acceptedUrl = (url) => isSafeRootRelativeOrHttpsUrl(url)
        && (!acceptDelivery || (typeof imageId === "string" && acceptDelivery(url, imageId)));
    const expectedUrl = acceptDelivery
        ? "be a rewritten, signed WebP delivery URL for this site and image"
        : "be a safe HTTPS or root-relative delivery URL";
    if (!placeholder && !acceptedUrl(value.src))
        report({ path: `${path}/src`, expected: expectedUrl });
    if (!placeholder) {
        const { minItems, maxItems, fields } = image.urls;
        if (!Array.isArray(value.urls) || value.urls.length < minItems || value.urls.length > maxItems) {
            report({ path: `${path}/urls`, expected: `have ${minItems} through ${maxItems} responsive candidates` });
        }
        else {
            for (const [index, candidate] of value.urls.entries()) {
                const candidatePath = `${path}/urls/${index}`;
                if (!isRecord(candidate)) {
                    report({ path: candidatePath, expected: "be a responsive image URL object" });
                    continue;
                }
                reportUnknown(candidate, Object.keys(fields), candidatePath, report);
                if (typeof candidate.minWidth !== "number" || !Number.isInteger(candidate.minWidth)
                    || candidate.minWidth < fields.minWidth.minimum) {
                    report({ path: `${candidatePath}/minWidth`, expected: "be a positive integer" });
                }
                if (!acceptedUrl(candidate.url))
                    report({ path: `${candidatePath}/url`, expected: expectedUrl });
                if (candidate.type !== undefined && candidate.type !== "image/webp") {
                    report({ path: `${candidatePath}/type`, expected: "be image/webp" });
                }
            }
            if (image.srcMustMatchUrls && !value.urls.some((candidate) => isRecord(candidate) && candidate.url === value.src)) {
                report({ path: `${path}/src`, expected: "match a responsive candidate URL" });
            }
        }
    }
    for (const field of ["width", "height"]) {
        const dimension = value[field];
        if (hasOwn(value, field) && (typeof dimension !== "number" || !Number.isInteger(dimension) || dimension < 1)) {
            report({ path: `${path}/${field}`, expected: "be a positive integer" });
        }
    }
    if (hasOwn(value, "alt") && typeof value.alt !== "string") {
        report({ path: `${path}/alt`, expected: "be text" });
    }
    for (const issue of imageDescriptionIssues(value)) {
        report({ path: `${path}/${issue.field}`, expected: issue.expected });
    }
}
/** Without a delivery callback, authored empty URL placeholders and safe preview URLs are valid. */
export function normalizeCtaDecoration(value, path = "/decoration", acceptDelivery) {
    const issues = [];
    const report = (issue) => {
        if (issues.length < 200)
            issues.push(issue);
    };
    if (value === undefined)
        return { issues };
    if (!isRecord(value)) {
        report({ path, expected: "be a CTA artwork object" });
        return { issues };
    }
    reportUnknown(value, Object.keys(CTA_DECORATION_FIELDS), path, report);
    const images = normalizeDecorationImages(value, path, report, acceptDelivery);
    const hasInlineSize = hasOwn(value, "inlineSizePercent");
    const hasBlockSize = hasOwn(value, "blockSizePercent");
    const tiling = value.repeat === "repeat";
    if ((hasInlineSize && hasBlockSize) || (tiling && (hasInlineSize || hasBlockSize))) {
        report({
            path: `${path}/${hasBlockSize ? "blockSizePercent" : "inlineSizePercent"}`,
            expected: tiling ? "be omitted for a natural-size repeat tile" : "be omitted when inlineSizePercent is set",
        });
    }
    const paint = value.paint === "original" ? "original" : CTA_DECORATION_FIELDS.paint.default;
    const normalized = { ...images };
    for (const [name, definition] of Object.entries(CTA_DECORATION_FIELDS)) {
        if (definition.type === "processed-image")
            continue;
        const sent = hasOwn(value, name);
        const entry = value[name];
        if (!sent) {
            const fallback = name === "opacity"
                ? CTA_ART_OPACITY[paint]
                : name === "inlineSizePercent" && (tiling || hasBlockSize)
                    ? undefined
                    : "default" in definition
                        ? definition.default
                        : undefined;
            if (fallback !== undefined)
                normalized[name] = fallback;
            continue;
        }
        const fieldPath = `${path}/${name}`;
        if ("values" in definition && definition.type === "enum") {
            if (typeof entry !== "string" || !definition.values.includes(entry)) {
                report({ path: fieldPath, expected: `be one of ${definition.values.join(", ")}` });
            }
        }
        else if (definition.type === "boolean") {
            if (typeof entry !== "boolean")
                report({ path: fieldPath, expected: "be true or false" });
        }
        else if ("minimum" in definition && "maximum" in definition) {
            const integer = definition.type === "integer";
            if (typeof entry !== "number" || !Number.isFinite(entry) || (integer && !Number.isInteger(entry))
                || entry < definition.minimum || entry > definition.maximum) {
                report({
                    path: fieldPath,
                    expected: `be ${integer ? "an integer" : "a finite number"} from ${definition.minimum} through ${definition.maximum}`,
                });
            }
        }
        normalized[name] = entry;
    }
    return issues.length > 0 ? { issues } : { decoration: normalized, issues };
}
function normalizeDecorationImages(value, path, report, acceptDelivery) {
    const images = {};
    for (const name of CTA_ART_IMAGE_KEYS) {
        if (name !== "image" && !hasOwn(value, name))
            continue;
        validateImage(value[name], `${path}/${name}`, report, acceptDelivery);
        images[name] = value[name];
    }
    return images;
}
export function decorationPosition(anchor, inlineOffset, blockOffset) {
    const bases = {
        "top-start": [0, 0],
        "top-end": [100, 0],
        "bottom-start": [0, 100],
        "bottom-end": [100, 100],
    };
    const [inline, block] = bases[anchor] ?? [50, 50];
    const axis = (base, offset) => offset === 0 ? `${base}%` : `calc(${base}% ${offset < 0 ? "-" : "+"} ${Math.abs(offset)}%)`;
    return `${axis(inline, inlineOffset)} ${axis(block, blockOffset)}`;
}
export function escapeCssString(value) {
    return value.replace(/(["\\])/gu, "\\$1").replace(/[\u0000-\u001f\u007f]/gu, (character) => `\\${character.codePointAt(0)?.toString(16)} `);
}
function largestUrl(image) {
    return image.urls.reduce((largest, candidate) => !largest || candidate.minWidth > largest.minWidth ? candidate : largest, undefined)?.url ?? image.src;
}
/** Use the authored legacy strength when it is present. */
export function effectiveCtaArtScrim(decoration) {
    if (decoration.scrimEnabled === false)
        return 0;
    const fallback = CTA_DECORATION_FIELDS.artScrim.default;
    const strength = decoration.artScrim ?? fallback;
    return decoration.scrimEnabled === true && strength === 0 ? fallback : strength;
}
const artworkVariables = {
    image: "light",
    darkImage: "dark",
    compactImage: "compact-light",
    compactDarkImage: "compact-dark",
};
function ctaImageStyles(decoration) {
    return CTA_ART_IMAGE_KEYS.flatMap((key) => {
        const image = decoration[key];
        return image?.src ? [`--taproot-cta-art-${artworkVariables[key]}: url("${escapeCssString(largestUrl(image))}")`] : [];
    });
}
/** Builds the shared inline style and host attributes used in SSR and editor preview. */
export function ctaDecorationPaint(value) {
    const { decoration } = normalizeCtaDecoration(value);
    if (!decoration?.image.src)
        return undefined;
    const { anchor, inlineOffsetPercent, blockOffsetPercent, repeat, blockSizePercent, inlineSizePercent } = decoration;
    const dark = [decoration.darkImage, decoration.compactDarkImage].some(image => image?.src);
    const scrim = effectiveCtaArtScrim(decoration);
    return {
        attributes: {
            "data-cta-art": decoration.paint,
            ...(scrim > 0 ? { "data-cta-art-scrim": "" } : {}),
            ...(dark ? { "data-cta-art-dark": "" } : {}),
            ...(decoration.hideAtCompact ? { "data-cta-art-hide-compact": "" } : {}),
        },
        styles: [
            ...ctaImageStyles(decoration),
            `--taproot-cta-art-tint: var(${sectionFields.tint.tokenByValue[decoration.tint]})`,
            `--taproot-cta-art-position: ${decorationPosition(anchor, inlineOffsetPercent, blockOffsetPercent)}`,
            `--taproot-cta-art-size: ${repeat === "repeat"
                ? "auto"
                : blockSizePercent !== undefined
                    ? `auto ${blockSizePercent}%`
                    : `${inlineSizePercent}% auto`}`,
            `--taproot-cta-art-repeat: ${repeat ?? "no-repeat"}`,
            `--taproot-cta-art-opacity: ${decoration.opacity}`,
            `--taproot-cta-art-scrim: ${scrim}`,
        ],
    };
}
/** Root scheme stays independent of the colors selected by a nested context. */
export function buildCtaArtworkSchemeCss() {
    const light = "--taproot-cta-art-light-display:block;--taproot-cta-art-dark-display:none";
    const dark = "--taproot-cta-art-light-display:none;--taproot-cta-art-dark-display:block";
    return `esp-root{${light}}`
        + `esp-root[scheme=dark],esp-root[default-scheme=dark]:not([scheme]){${dark}}`
        + `@media(prefers-color-scheme:dark){esp-root[default-scheme=system]:not([scheme]){${dark}}}`;
}
export const CTA_ART_LAYERS = `<div class="${CTA_ART_LAYER_CLASS}" aria-hidden="true"><div class="cta-art__light"></div><div class="cta-art__dark"></div></div>`;
/** Paints the same clipped layers before and after the CTA upgrades. */
export function ctaArtworkLayerCss(host, panel = "") {
    const layer = (attribute) => `${host(attribute)} ${panel}.${CTA_ART_LAYER_CLASS}`;
    return `
    ${layer("[data-cta-art]")} {
      display: block;
      position: absolute;
      inset: 0;
      border-radius: max(0px, calc(var(--esp-size-border-radius, 0px) - var(--taproot-cta-art-effective-border, var(--taproot-cta-art-border, 0px))));
      overflow: clip;
      pointer-events: none;
    }
    ${layer("[data-cta-art]")} > * {
      position: absolute;
      inset: 0;
      opacity: var(--taproot-cta-art-opacity);
      background-position: var(--taproot-cta-art-position);
      background-size: var(--taproot-cta-art-size);
      background-repeat: var(--taproot-cta-art-repeat);
      mask-position: var(--taproot-cta-art-position);
      mask-size: var(--taproot-cta-art-size);
      mask-repeat: var(--taproot-cta-art-repeat);
    }
    .cta-art::after {
      position: absolute;
      inset: 0;
      background: var(--esp-color-background);
      opacity: var(--taproot-cta-art-scrim);
    }
    ${layer("[data-cta-art-scrim]")}::after { content: ""; }
    ${layer("[data-cta-art]")} > .cta-art__light { --_cta-art-image: var(--taproot-cta-art-light); }
    ${layer("[data-cta-art]")} > .cta-art__dark { display: none; }
    ${layer("[data-cta-art-dark]")} > .cta-art__light {
      display: var(--taproot-cta-art-light-display, block);
    }
    ${layer("[data-cta-art-dark]")} > .cta-art__dark {
      --_cta-art-image: var(--taproot-cta-art-dark, var(--taproot-cta-art-light));
      display: var(--taproot-cta-art-dark-display, none);
    }
    ${layer("[data-cta-art=\"original\"]")} > * { background-image: var(--_cta-art-image); }
    ${layer("[data-cta-art=\"mask\"]")} > * {
      background-color: var(--taproot-cta-art-tint);
      mask-image: var(--_cta-art-image);
    }
    @media (max-width: ${CTA_ART_COMPACT_MAX}) {
      ${layer("[data-cta-art]")} > .cta-art__light {
        --_cta-art-image: var(--taproot-cta-art-compact-light, var(--taproot-cta-art-light));
      }
      ${layer("[data-cta-art-dark]")} > .cta-art__dark {
        --_cta-art-image: var(--taproot-cta-art-compact-dark, var(--taproot-cta-art-compact-light, var(--taproot-cta-art-dark, var(--taproot-cta-art-light))));
      }
    }
    @container taproot-cta (max-width: ${CTA_ART_COMPACT_MAX}) {
      ${layer("[data-cta-art-hide-compact]")} { display: none; }
    }
  `;
}
export const CTA_ART_FALLBACK_CSS = `
  taproot-cta:not(:defined)[data-cta-art] {
    display: block;
    position: relative;
    container: taproot-cta / inline-size;
    min-block-size: var(--esp-size-huge);
    background: var(--esp-color-background);
    border: var(--taproot-cta-art-border, 0) solid var(--esp-color-border);
    border-radius: var(--esp-size-border-radius);
    isolation: isolate;
  }
  taproot-cta:not(:defined) > .cta-art { z-index: -1; }
  taproot-cta:defined > .cta-art { display: none; }
  @media (max-width: ${CTA_ART_COMPACT_MAX}) {
    taproot-cta:not(:defined)[data-compact-panel-border] {
      --taproot-cta-art-effective-border: var(--taproot-compact-panel-border);
      border: var(--taproot-compact-panel-border) solid var(--esp-color-border);
      border-radius: var(--esp-size-border-radius);
    }
  }
  ${ctaArtworkLayerCss((attribute) => `taproot-cta:not(:defined)${attribute}`, "> ")}
`;
