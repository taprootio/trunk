import {
  CONTACT_OR_WEB_URL_MAX_LENGTH,
  CONTACT_OR_WEB_URL_REQUIREMENT,
  isContactOrWebUrl,
} from "./contact-url.js";
import { isLegalPurposeReference } from "./_shared/footer-content.js";
import { hasControlCharacter, isCanonicalUuid, SiteAuthoringError } from "./errors.js";
import { LOGO_VARIANTS, resolveLogoVariant } from "./_shared/header-presentation.js";
import { parseFooterLogoScale, resolveFooterLogoScale } from "./_shared/footer-branding.js";
import {
  FOOTER_ALIGNMENT_LAYOUTS,
  FOOTER_POSITION_VALUES,
  FOOTER_TEXT_ALIGN_VALUES,
  normalizeFooterLogoBox,
  normalizeFooterResponsiveAlignment,
  normalizeFooterResponsiveInlineAlignment,
} from "./_shared/footer-alignment.js";
import { DEFAULT_FOOTER_CTA_STYLE, FOOTER_CTA_STYLES, resolveFooterCtaStyle } from "./_shared/footer-cta-styles.js";
import { isSocialLinkUrl, SOCIAL_LINK_URL_MAX_LENGTH, trimSocialLinkInput } from "./_shared/social-link-url.js";
import socialPlatforms from "./_shared/social-platforms.json" with { type: "json" };

export const FOOTER_LIMITS = Object.freeze({
  linkColumns: 6,
  brandSpanMax: 3,
  asideSpanMax: 2,
  columnSpanMax: 2,
  linkGroups: 12,
  groupsPerColumn: 6,
  linksPerGroup: 12,
  bottomLinks: 8,
  socialLinks: 12,
  richTextParagraphs: 12,
  richTextRuns: 200,
  groupHeadingLength: 80,
  asideHeadingLength: 120,
  asideBodyLength: 1_000,
  linkLabelLength: 120,
  bottomTextLength: 500,
  featureImageAltLength: 300,
  externalUrlLength: CONTACT_OR_WEB_URL_MAX_LENGTH,
  backgroundRepeatHeightMinimum: 64,
  backgroundRepeatHeightMaximum: 512,
  backgroundRepeatHeightStep: 16,
  backgroundRepeatHeightDefault: 160,
  additionalTopPaddingRemMaximum: 20,
});

export const FOOTER_BACKGROUND_PRESENTATIONS = Object.freeze([
  "FOOTER_BACKGROUND_PRESENTATION_TILE",
  "FOOTER_BACKGROUND_PRESENTATION_REPEAT_X",
  "FOOTER_BACKGROUND_PRESENTATION_COVER",
]);
export const FOOTER_FADE_MODES = Object.freeze([
  "FOOTER_FADE_MODE_NONE",
  "FOOTER_FADE_MODE_BOTTOM",
]);

// One ordered inventory drives the local closed-object checks, the request
// mapper (validation returns this exact shape), and reference help. The
// response-only delivery fields remain in the inventory as read-only so a
// future proto edit cannot quietly become authorable.
export const FOOTER_FIELD_INVENTORY = Object.freeze({
  FooterSettings: Object.freeze([
    "enabled",
    "showBrand",
    "asideCta",
    "bottomLinks",
    "light",
    "dark",
    "linkColumns",
    "asideHeadingContent",
    "asideBodyContent",
    "bottomContent",
    "featureImage",
    "showBrandText",
    "socialLinks",
    "brandSpan",
    "asideSpan",
    "brandSize",
    "logoScale",
    "alignment",
    "brandAlignment",
    "asideAlignment",
    "bottomAlignment",
    "logoBox",
    "context",
    "logoVariant",
    "asideCtaStyle",
    "brandHoverGrow",
  ]),
  FooterLinkColumn: Object.freeze(["id", "groups", "span", "alignment"]),
  FooterAlignment: Object.freeze(["horizontal", "vertical", "textAlign"]),
  FooterResponsiveAlignment: FOOTER_ALIGNMENT_LAYOUTS,
  FooterInlineAlignment: Object.freeze(["horizontal", "textAlign"]),
  FooterResponsiveInlineAlignment: FOOTER_ALIGNMENT_LAYOUTS,
  FooterLinkGroup: Object.freeze(["id", "heading", "links", "layout"]),
  FooterLink: Object.freeze(["id", "label", "pageResourceId", "externalUrl"]),
  FooterSocialLink: Object.freeze(["id", "platform", "url", "label"]),
  FooterRichText: Object.freeze(["paragraphs"]),
  FooterRichTextParagraph: Object.freeze(["runs"]),
  FooterRichTextRun: Object.freeze(["text", "bold", "italic", "underline", "link"]),
  FooterInlineLink: Object.freeze(["pageResourceId", "externalUrl"]),
  FooterSchemeSettings: Object.freeze([
    "backgroundImageId",
    "backgroundImageUrl",
    "backgroundImageOpacity",
    "backgroundPresentation",
    "backgroundFade",
    "backgroundRepeatHeightPx",
    "additionalTopPaddingRem",
    "logoId",
    "logoUrl",
  ]),
  FooterFeatureImageSettings: Object.freeze(["imageId", "imageUrl", "alt", "responsiveUrls"]),
  FooterFeatureResponsiveImageUrl: Object.freeze(["minWidth", "url"]),
});

/** The platform keys a footer social link may name, in the vocabulary's order; `other` is the Website link. */
export const SOCIAL_PLATFORM_KEYS = Object.freeze(socialPlatforms.platforms.map((platform) => platform.key));
export const OTHER_SOCIAL_PLATFORM = "other";
export const SOCIAL_LINK_URL_REQUIREMENT =
  `must be an absolute https URL without credentials, at most ${SOCIAL_LINK_URL_MAX_LENGTH} characters, `
  + "to a domain name of unaccented letters, digits and hyphens, like https://www.instagram.com/yourname";

export const FOOTER_READ_ONLY_FIELDS = Object.freeze([
  "light.logoUrl",
  "dark.logoUrl",
  "light.backgroundImageUrl",
  "dark.backgroundImageUrl",
  "featureImage.imageUrl",
  "featureImage.responsiveUrls",
]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fail(code, message, field) {
  throw new SiteAuthoringError(code, message, { field });
}

/** Refuse the retired model before closed-object errors obscure the migration recipe. */
export function refuseRetiredFooterColors(footer) {
  for (const schemeName of ["light", "dark"]) {
    const scheme = footer?.[schemeName];
    if (!isPlainObject(scheme)) continue;
    for (const name of ["backgroundColor", "textColor", "headingColor", "linkColor", "linkHoverColor"]) {
      if (!Object.hasOwn(scheme, name)) continue;
      const field = `footerSettings.${schemeName}.${name}`;
      fail(
        "appearance.retired_footer_color",
        `${field} is retired. Declare a context in both themes and set footerSettings.context; 'taproot-site help appearance' gives the color-to-context recipe.`,
        field,
      );
    }
  }
}

function object(value, path, { nullable = false } = {}) {
  if (nullable && (value === null || value === undefined)) return null;
  if (!isPlainObject(value)) fail("footer.document_invalid", `${path} must be a JSON object.`, path);
  return value;
}

function closed(value, type, path) {
  const allowed = FOOTER_FIELD_INVENTORY[type];
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      fail("footer.field_unknown", `${path}.${key} is not part of the closed footer contract.`, `${path}.${key}`);
    }
  }
}

function array(value, path, maximum) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail("footer.field_invalid", `${path} must be an array.`, path);
  if (value.length > maximum) {
    fail("footer.collection_too_large", `${path} may contain at most ${maximum} items.`, path);
  }
  return value;
}

function boolean(value, defaultValue, path) {
  if (value === undefined) return defaultValue;
  if (typeof value !== "boolean") fail("footer.field_invalid", `${path} must be true or false.`, path);
  return value;
}

function number(value, defaultValue, path, minimum, maximum) {
  if (value === undefined) return defaultValue;
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
    fail("footer.field_invalid", `${path} must be a finite number from ${minimum} through ${maximum}.`, path);
  }
  return value;
}

function span(value, maximum, path) {
  if (value === undefined) return 1;
  if (!Number.isInteger(value) || value < 1 || value > maximum) {
    fail("footer.field_invalid", `${path} must be a whole number from 1 through ${maximum}.`, path);
  }
  return value;
}

function choice(value, defaultValue, choices, path) {
  if (value === undefined) return defaultValue;
  if (typeof value !== "string" || !choices.includes(value)) {
    fail("footer.field_invalid", `${path} must be one of ${choices.join(", ")}.`, path);
  }
  return value;
}

function alignmentProfile(value, path, tolerateStoredValues, inlineOnly = false) {
  if (!tolerateStoredValues && value !== undefined && value !== null) {
    value = object(value, path);
    closed(value, inlineOnly ? "FooterResponsiveInlineAlignment" : "FooterResponsiveAlignment", path);
    for (const layout of FOOTER_ALIGNMENT_LAYOUTS) {
      const alignmentPath = `${path}.${layout}`;
      const alignment = value[layout];
      if (alignment === undefined || alignment === null) continue;
      object(alignment, alignmentPath);
      const type = inlineOnly ? "FooterInlineAlignment" : "FooterAlignment";
      closed(alignment, type, alignmentPath);
      for (const axis of FOOTER_FIELD_INVENTORY[type]) {
        choice(alignment[axis], "", ["", ...(axis === "textAlign" ? FOOTER_TEXT_ALIGN_VALUES : FOOTER_POSITION_VALUES)], `${alignmentPath}.${axis}`);
      }
    }
  }
  return inlineOnly ? normalizeFooterResponsiveInlineAlignment(value) : normalizeFooterResponsiveAlignment(value);
}

function authoredAlignment(owner, key, path, tolerateStoredValues, inlineOnly = false) {
  const alignment = alignmentProfile(owner[key], `${path}.${key}`, tolerateStoredValues, inlineOnly);
  return alignment === undefined ? {} : { [key]: alignment };
}

function isDotNetWhiteSpace(character) {
  const codePoint = character.codePointAt(0);
  return (codePoint >= 0x0009 && codePoint <= 0x000d)
    || codePoint === 0x0020
    || codePoint === 0x0085
    || codePoint === 0x00a0
    || codePoint === 0x1680
    || (codePoint >= 0x2000 && codePoint <= 0x200a)
    || codePoint === 0x2028
    || codePoint === 0x2029
    || codePoint === 0x202f
    || codePoint === 0x205f
    || codePoint === 0x3000;
}

function normalizeSingleLineLikeServer(value) {
  let result = "";
  let pendingSpace = false;
  for (const character of value) {
    if (isDotNetWhiteSpace(character)) {
      pendingSpace = result.length > 0;
      continue;
    }
    if (pendingSpace) result += " ";
    pendingSpace = false;
    result += character;
  }
  return result;
}

function trimLikeServer(value) {
  let start = 0;
  let end = value.length;
  while (start < end && isDotNetWhiteSpace(value[start])) start += 1;
  while (end > start && isDotNetWhiteSpace(value[end - 1])) end -= 1;
  return value.slice(start, end);
}

function normalizedSingleLine(value, maximum, path, { required = false, tolerateStoredValues = false } = {}) {
  if (value === undefined) value = "";
  if (typeof value !== "string" || value.length > maximum) {
    fail("footer.text_invalid", `${path} must be a bounded plain-text string of at most ${maximum} characters.`, path);
  }
  const normalized = normalizeSingleLineLikeServer(value);
  if (!tolerateStoredValues && hasControlCharacter(normalized)) {
    fail("footer.text_invalid", `${path} must be a bounded plain-text string of at most ${maximum} characters.`, path);
  }
  if (required && normalized.length === 0) fail("footer.text_required", `${path} is required.`, path);
  return normalized;
}

function stableId(value, path, seen, label) {
  if (!isCanonicalUuid(value)) {
    fail("footer.id_invalid", `${path} must be a canonical lowercase ${label} UUID.`, path);
  }
  if (seen.has(value)) fail("footer.id_duplicate", `${path} duplicates another ${label} UUID.`, path);
  seen.add(value);
  return value;
}

// A `tel:` or `mailto:` target is returned exactly as authored: the number's
// punctuation and the address's plus-tag are content, and `URL.toString()`
// re-encodes both. Only the whitespace the server would strip is removed.
function safeExternalUrl(value, path, tolerateStoredValues) {
  if (typeof value !== "string") {
    fail("footer.url_invalid", `${path} ${CONTACT_OR_WEB_URL_REQUIREMENT}.`, path);
  }
  const normalized = trimLikeServer(value);
  if (tolerateStoredValues) return normalized;
  if (!isLegalPurposeReference(normalized) && !isContactOrWebUrl(normalized, FOOTER_LIMITS.externalUrlLength)) {
    fail("footer.url_invalid", `${path} ${CONTACT_OR_WEB_URL_REQUIREMENT}.`, path);
  }
  return normalized;
}

function target(value, path, knownPageResourceIds, tolerateStoredValues) {
  const hasPage = Object.hasOwn(value, "pageResourceId");
  const hasExternal = Object.hasOwn(value, "externalUrl");
  if (hasPage === hasExternal) {
    fail(
      "footer.target_invalid",
      `${path} must contain exactly one of pageResourceId or externalUrl.`,
      path,
    );
  }
  if (hasPage) {
    if (!isCanonicalUuid(value.pageResourceId)) {
      fail("footer.id_invalid", `${path}.pageResourceId must be a canonical lowercase UUID.`, `${path}.pageResourceId`);
    }
    if (knownPageResourceIds && !knownPageResourceIds.has(value.pageResourceId)) {
      fail(
        "footer.page_reference_unknown",
        `${path}.pageResourceId must identify a page tracked by the pull manifest that the site still holds.`,
        `${path}.pageResourceId`,
      );
    }
    return { pageResourceId: value.pageResourceId };
  }
  return { externalUrl: safeExternalUrl(value.externalUrl, `${path}.externalUrl`, tolerateStoredValues) };
}

function inlineLink(value, path, knownPageResourceIds, tolerateStoredValues) {
  if (value === undefined || value === null) return undefined;
  value = object(value, path);
  closed(value, "FooterInlineLink", path);
  return target(value, path, knownPageResourceIds, tolerateStoredValues);
}

function richText(value, path, maximumLength, maximumParagraphs, knownPageResourceIds, tolerateStoredValues) {
  if (value === undefined || value === null) return { paragraphs: [] };
  value = object(value, path);
  closed(value, "FooterRichText", path);
  const paragraphs = array(value.paragraphs, `${path}.paragraphs`, maximumParagraphs);
  let totalLength = 0;
  let totalRuns = 0;
  const normalizedParagraphs = paragraphs.map((paragraph, paragraphIndex) => {
    const paragraphPath = `${path}.paragraphs[${paragraphIndex}]`;
    paragraph = object(paragraph, paragraphPath);
    closed(paragraph, "FooterRichTextParagraph", paragraphPath);
    const runs = array(paragraph.runs, `${paragraphPath}.runs`, FOOTER_LIMITS.richTextRuns);
    const normalizedRuns = [];
    for (let runIndex = 0; runIndex < runs.length; runIndex += 1) {
      const runPath = `${paragraphPath}.runs[${runIndex}]`;
      const run = object(runs[runIndex], runPath);
      closed(run, "FooterRichTextRun", runPath);
      if (
        typeof run.text !== "string"
        || (!tolerateStoredValues && hasControlCharacter(run.text.replace(/[\n\r\t]/gu, "")))
      ) {
        fail("footer.text_invalid", `${runPath}.text must be plain text.`, `${runPath}.text`);
      }
      const text = run.text.replace(/\r\n/gu, "\n").replace(/\r/gu, "\n");
      if (text.length === 0) continue;
      totalLength += text.length;
      totalRuns += 1;
      // A style flag that is off is left out, so a run carries only what it sets and a hand-written
      // file matches what pull writes (TR01232).
      normalizedRuns.push({
        text,
        ...(boolean(run.bold, false, `${runPath}.bold`) ? { bold: true } : {}),
        ...(boolean(run.italic, false, `${runPath}.italic`) ? { italic: true } : {}),
        ...(boolean(run.underline, false, `${runPath}.underline`) ? { underline: true } : {}),
        ...(run.link === undefined || run.link === null
          ? {}
          : { link: inlineLink(run.link, `${runPath}.link`, knownPageResourceIds, tolerateStoredValues) }),
      });
    }
    return { runs: normalizedRuns };
  });
  if (totalLength > maximumLength) {
    fail("footer.text_too_long", `${path} may contain at most ${maximumLength} characters.`, path);
  }
  if (totalRuns > FOOTER_LIMITS.richTextRuns) {
    fail("footer.collection_too_large", `${path} may contain at most ${FOOTER_LIMITS.richTextRuns} styled runs.`, path);
  }
  return { paragraphs: normalizedParagraphs };
}

function footerLink(value, path, seenLinkIds, knownPageResourceIds, tolerateStoredValues) {
  value = object(value, path);
  closed(value, "FooterLink", path);
  return {
    id: stableId(value.id, `${path}.id`, seenLinkIds, "link"),
    label: normalizedSingleLine(value.label, FOOTER_LIMITS.linkLabelLength, `${path}.label`, {
      required: true,
      tolerateStoredValues,
    }),
    ...target(value, path, knownPageResourceIds, tolerateStoredValues),
  };
}

// Mirrors the server's social-link rules (TR01324) in the same order: the id
// shares the footer's seen set, the platform is a vocabulary key, the address
// is judged after the shared trim, and a label is optional text that is
// refused when it is only whitespace and required for a Website link.
function socialLink(value, path, seenLinkIds, tolerateStoredValues) {
  value = object(value, path);
  closed(value, "FooterSocialLink", path);
  const id = stableId(value.id, `${path}.id`, seenLinkIds, "link");
  // A stored platform that later leaves the vocabulary must still pull, as a
  // stored bottom-link address does; only an authored document is refused.
  if (typeof value.platform !== "string" || (!tolerateStoredValues && !SOCIAL_PLATFORM_KEYS.includes(value.platform))) {
    fail("footer.field_invalid", `${path}.platform must be one of ${SOCIAL_PLATFORM_KEYS.join(", ")}.`, `${path}.platform`);
  }
  if (typeof value.url !== "string") {
    fail("footer.url_invalid", `${path}.url ${SOCIAL_LINK_URL_REQUIREMENT}.`, `${path}.url`);
  }
  const url = trimSocialLinkInput(value.url);
  if (!tolerateStoredValues && !isSocialLinkUrl(url)) {
    fail("footer.url_invalid", `${path}.url ${SOCIAL_LINK_URL_REQUIREMENT}.`, `${path}.url`);
  }
  const rawLabel = value.label === undefined ? "" : value.label;
  const label = normalizedSingleLine(rawLabel, FOOTER_LIMITS.linkLabelLength, `${path}.label`, { tolerateStoredValues });
  if (!tolerateStoredValues) {
    // Blank is judged with the shared whitespace set, as the page component and the handler judge it.
    if (rawLabel.length > 0 && trimSocialLinkInput(label) === "") {
      fail("footer.text_required", `${path}.label: A label must have text, or leave it out.`, `${path}.label`);
    }
    if (trimSocialLinkInput(label) === "" && value.platform === OTHER_SOCIAL_PLATFORM) {
      fail("footer.text_required", `${path}.label: A Website link needs a label.`, `${path}.label`);
    }
  }
  return { id, platform: value.platform, url, label };
}

function footerLinks(values, path, maximum, seenLinkIds, knownPageResourceIds, tolerateStoredValues) {
  return array(values, path, maximum).map((value, index) =>
    footerLink(value, `${path}[${index}]`, seenLinkIds, knownPageResourceIds, tolerateStoredValues)
  );
}

function imageId(value, path, knownImageIds) {
  if (value === undefined || value === "") return "";
  if (!isCanonicalUuid(value)) {
    fail("footer.id_invalid", `${path} must be empty or a canonical lowercase site-owned image UUID.`, path);
  }
  if (knownImageIds && !knownImageIds.has(value)) {
    fail(
      "footer.image_reference_unknown",
      `${path} must identify media recorded by pull or 'taproot-site media upload'.`,
      path,
    );
  }
  return value;
}

function rejectReadOnly(value, field, path) {
  if (Object.hasOwn(value, field)) {
    fail(
      "footer.field_read_only",
      `${path}.${field} is a server-resolved read-only projection; remove it and author the stable image id instead.`,
      `${path}.${field}`,
    );
  }
}

function scheme(value, path, knownImageIds) {
  value = value === undefined || value === null ? {} : object(value, path);
  closed(value, "FooterSchemeSettings", path);
  rejectReadOnly(value, "backgroundImageUrl", path);
  rejectReadOnly(value, "logoUrl", path);
  const repeatHeight = value.backgroundRepeatHeightPx ?? FOOTER_LIMITS.backgroundRepeatHeightDefault;
  if (
    !Number.isInteger(repeatHeight)
    || repeatHeight < FOOTER_LIMITS.backgroundRepeatHeightMinimum
    || repeatHeight > FOOTER_LIMITS.backgroundRepeatHeightMaximum
    || (repeatHeight - FOOTER_LIMITS.backgroundRepeatHeightMinimum) % FOOTER_LIMITS.backgroundRepeatHeightStep !== 0
  ) {
    fail(
      "footer.field_invalid",
      `${path}.backgroundRepeatHeightPx must be an integer from ${FOOTER_LIMITS.backgroundRepeatHeightMinimum} through ${FOOTER_LIMITS.backgroundRepeatHeightMaximum} in ${FOOTER_LIMITS.backgroundRepeatHeightStep}-pixel steps.`,
      `${path}.backgroundRepeatHeightPx`,
    );
  }
  return {
    logoId: imageId(value.logoId, `${path}.logoId`, knownImageIds),
    backgroundImageId: imageId(value.backgroundImageId, `${path}.backgroundImageId`, knownImageIds),
    backgroundImageOpacity: number(value.backgroundImageOpacity, 1, `${path}.backgroundImageOpacity`, 0, 1),
    backgroundPresentation: choice(
      value.backgroundPresentation,
      FOOTER_BACKGROUND_PRESENTATIONS[0],
      FOOTER_BACKGROUND_PRESENTATIONS,
      `${path}.backgroundPresentation`,
    ),
    backgroundFade: choice(
      value.backgroundFade,
      FOOTER_FADE_MODES[0],
      FOOTER_FADE_MODES,
      `${path}.backgroundFade`,
    ),
    backgroundRepeatHeightPx: repeatHeight,
    additionalTopPaddingRem: number(
      value.additionalTopPaddingRem,
      0,
      `${path}.additionalTopPaddingRem`,
      0,
      FOOTER_LIMITS.additionalTopPaddingRemMaximum,
    ),
  };
}

function featureImage(value, knownImageIds, tolerateStoredValues) {
  if (value === undefined || value === null) return undefined;
  value = object(value, "footerSettings.featureImage");
  closed(value, "FooterFeatureImageSettings", "footerSettings.featureImage");
  rejectReadOnly(value, "imageUrl", "footerSettings.featureImage");
  rejectReadOnly(value, "responsiveUrls", "footerSettings.featureImage");
  const id = imageId(value.imageId, "footerSettings.featureImage.imageId", knownImageIds);
  const alt = normalizedSingleLine(
    value.alt,
    FOOTER_LIMITS.featureImageAltLength,
    "footerSettings.featureImage.alt",
    { tolerateStoredValues },
  );
  if (id === "" && alt === "") return undefined;
  if (id === "") {
    fail(
      "footer.id_invalid",
      "footerSettings.featureImage.imageId is required.",
      "footerSettings.featureImage.imageId",
    );
  }
  if (alt === "") {
    fail(
      "footer.alt_required",
      "footerSettings.featureImage.alt is required for an accessible feature image.",
      "footerSettings.featureImage.alt",
    );
  }
  return { imageId: id, alt };
}

export function footerDefaults() {
  const defaults = () => ({
    logoId: "",
    backgroundImageId: "",
    backgroundImageOpacity: 1,
    backgroundPresentation: FOOTER_BACKGROUND_PRESENTATIONS[0],
    backgroundFade: FOOTER_FADE_MODES[0],
    backgroundRepeatHeightPx: FOOTER_LIMITS.backgroundRepeatHeightDefault,
    additionalTopPaddingRem: 0,
  });
  return {
    enabled: false,
    showBrand: true,
    brandSpan: 1,
    brandSize: "standard",
    logoScale: "1.0",
    logoBox: "fixed",
    brandHoverGrow: false,
    asideSpan: 1,
    asideCta: undefined,
    asideCtaStyle: DEFAULT_FOOTER_CTA_STYLE,
    bottomLinks: [],
    light: defaults(),
    dark: defaults(),
    linkColumns: [],
    asideHeadingContent: { paragraphs: [] },
    asideBodyContent: { paragraphs: [] },
    bottomContent: { paragraphs: [] },
    featureImage: undefined,
    showBrandText: true,
    socialLinks: [],
  };
}

function normalizeFooterDocument(
  value,
  { knownPageResourceIds, knownImageIds, tolerateStoredValues = false } = {},
) {
  value = object(value ?? {}, "footerSettings");
  refuseRetiredFooterColors(value);
  closed(value, "FooterSettings", "footerSettings");
  const seenColumnIds = new Set();
  const seenGroupIds = new Set();
  const seenLinkIds = new Set();
  let groupCount = 0;
  const linkColumns = array(value.linkColumns, "footerSettings.linkColumns", FOOTER_LIMITS.linkColumns)
    .map((column, columnIndex) => {
      const columnPath = `footerSettings.linkColumns[${columnIndex}]`;
      column = object(column, columnPath);
      closed(column, "FooterLinkColumn", columnPath);
      const groups = array(column.groups, `${columnPath}.groups`, FOOTER_LIMITS.groupsPerColumn)
        .map((group, groupIndex) => {
          groupCount += 1;
          const groupPath = `${columnPath}.groups[${groupIndex}]`;
          group = object(group, groupPath);
          closed(group, "FooterLinkGroup", groupPath);
          const links = footerLinks(
            group.links,
            `${groupPath}.links`,
            FOOTER_LIMITS.linksPerGroup,
            seenLinkIds,
            knownPageResourceIds,
            tolerateStoredValues,
          );
          return {
            id: stableId(group.id, `${groupPath}.id`, seenGroupIds, "group"),
            heading: normalizedSingleLine(
              group.heading,
              FOOTER_LIMITS.groupHeadingLength,
              `${groupPath}.heading`,
              { tolerateStoredValues },
            ),
            links,
            // Stack is the default, so only an inline group carries the key (TR01481).
            ...(choice(group.layout === "" ? undefined : group.layout, "stack", ["stack", "inline"], `${groupPath}.layout`) === "inline"
              ? { layout: "inline" }
              : {}),
          };
        });
      return {
        id: stableId(column.id, `${columnPath}.id`, seenColumnIds, "column"),
        groups,
        span: span(column.span, FOOTER_LIMITS.columnSpanMax, `${columnPath}.span`),
        ...authoredAlignment(column, "alignment", columnPath, tolerateStoredValues),
      };
    });
  if (groupCount > FOOTER_LIMITS.linkGroups) {
    fail(
      "footer.collection_too_large",
      `footerSettings.linkColumns may contain at most ${FOOTER_LIMITS.linkGroups} groups in total.`,
      "footerSettings.linkColumns",
    );
  }

  const normalizedFeatureImage = featureImage(value.featureImage, knownImageIds, tolerateStoredValues);
  const brandSize = choice(
    value.brandSize === "" ? undefined : value.brandSize,
    "standard",
    ["standard", "large"],
    "footerSettings.brandSize",
  );
  const logoScale = tolerateStoredValues
    ? resolveFooterLogoScale(value.logoScale, brandSize)
    : parseFooterLogoScale(value.logoScale, brandSize);
  if (logoScale === null) {
    fail(
      "footer.field_invalid",
      "footerSettings.logoScale must be a string from 1.0 through 5.0 in 0.1 steps.",
      "footerSettings.logoScale",
    );
  }
  const context = value.context === undefined ? "" : value.context;
  if (typeof context !== "string") {
    fail(
      "settings.context_unknown",
      "footerSettings.context must name a shared theme context or be empty.",
      "footerSettings.context",
    );
  }
  const logoVariant = tolerateStoredValues
    ? resolveLogoVariant(value.logoVariant)
    : choice(value.logoVariant, "", LOGO_VARIANTS, "footerSettings.logoVariant");
  return {
    ...(context === "" ? {} : { context }),
    ...(logoVariant === "" ? {} : { logoVariant }),
    enabled: boolean(value.enabled, false, "footerSettings.enabled"),
    showBrand: boolean(value.showBrand, true, "footerSettings.showBrand"),
    brandSpan: span(value.brandSpan, FOOTER_LIMITS.brandSpanMax, "footerSettings.brandSpan"),
    brandSize,
    logoScale: logoScale.canonical,
    logoBox: tolerateStoredValues
      ? normalizeFooterLogoBox(value.logoBox)
      : choice(value.logoBox === "" || value.logoBox === null ? undefined : value.logoBox, "fixed", [
        "fixed",
        "natural",
      ], "footerSettings.logoBox"),
    brandHoverGrow: boolean(value.brandHoverGrow, false, "footerSettings.brandHoverGrow"),
    ...authoredAlignment(value, "alignment", "footerSettings", tolerateStoredValues),
    ...authoredAlignment(value, "brandAlignment", "footerSettings", tolerateStoredValues),
    ...authoredAlignment(value, "asideAlignment", "footerSettings", tolerateStoredValues),
    ...authoredAlignment(value, "bottomAlignment", "footerSettings", tolerateStoredValues, true),
    asideCtaStyle: tolerateStoredValues
      ? resolveFooterCtaStyle(value.asideCtaStyle)
      : choice(
        value.asideCtaStyle === "" ? undefined : value.asideCtaStyle,
        DEFAULT_FOOTER_CTA_STYLE,
        FOOTER_CTA_STYLES,
        "footerSettings.asideCtaStyle",
      ),
    asideSpan: span(value.asideSpan, FOOTER_LIMITS.asideSpanMax, "footerSettings.asideSpan"),
    ...(value.asideCta === undefined || value.asideCta === null
      ? {}
      : {
        asideCta: footerLink(
          value.asideCta,
          "footerSettings.asideCta",
          seenLinkIds,
          knownPageResourceIds,
          tolerateStoredValues,
        ),
      }),
    bottomLinks: footerLinks(
      value.bottomLinks,
      "footerSettings.bottomLinks",
      FOOTER_LIMITS.bottomLinks,
      seenLinkIds,
      knownPageResourceIds,
      tolerateStoredValues,
    ),
    light: scheme(value.light, "footerSettings.light", knownImageIds),
    dark: scheme(value.dark, "footerSettings.dark", knownImageIds),
    linkColumns,
    asideHeadingContent: richText(
      value.asideHeadingContent,
      "footerSettings.asideHeadingContent",
      FOOTER_LIMITS.asideHeadingLength,
      1,
      knownPageResourceIds,
      tolerateStoredValues,
    ),
    asideBodyContent: richText(
      value.asideBodyContent,
      "footerSettings.asideBodyContent",
      FOOTER_LIMITS.asideBodyLength,
      FOOTER_LIMITS.richTextParagraphs,
      knownPageResourceIds,
      tolerateStoredValues,
    ),
    bottomContent: richText(
      value.bottomContent,
      "footerSettings.bottomContent",
      FOOTER_LIMITS.bottomTextLength,
      FOOTER_LIMITS.richTextParagraphs,
      knownPageResourceIds,
      tolerateStoredValues,
    ),
    ...(normalizedFeatureImage === undefined ? {} : { featureImage: normalizedFeatureImage }),
    showBrandText: boolean(value.showBrandText, true, "footerSettings.showBrandText"),
    socialLinks: array(value.socialLinks, "footerSettings.socialLinks", FOOTER_LIMITS.socialLinks)
      .map((link, index) =>
        socialLink(link, `footerSettings.socialLinks[${index}]`, seenLinkIds, tolerateStoredValues)
      ),
  };
}

/** Validates and normalizes the strict authorable workspace/request shape. */
export function validateFooterDocument(value, options = {}) {
  return normalizeFooterDocument(value, options);
}

function withoutServerProjections(value) {
  const projected = structuredClone(isPlainObject(value) ? value : {});
  for (const schemeName of ["light", "dark"]) {
    if (isPlainObject(projected[schemeName])) {
      delete projected[schemeName].backgroundImageUrl;
      delete projected[schemeName].logoUrl;
    }
  }
  if (isPlainObject(projected.featureImage)) {
    delete projected.featureImage.imageUrl;
    delete projected.featureImage.responsiveUrls;
  }
  return projected;
}

/** The editable workspace/request shape, with response-only delivery URLs gone. */
export function projectFooterSettingsForWorkspace(value) {
  return normalizeFooterDocument(withoutServerProjections(value), { tolerateStoredValues: true });
}

export function footerImageIds(value) {
  const ids = new Set();
  for (
    const candidate of [
      value?.light?.logoId,
      value?.dark?.logoId,
      value?.light?.backgroundImageId,
      value?.dark?.backgroundImageId,
      value?.featureImage?.imageId,
    ]
  ) {
    if (isCanonicalUuid(candidate)) ids.add(candidate);
  }
  return [...ids].sort();
}

export const FOOTER_EXAMPLE = Object.freeze({
  enabled: true,
  showBrand: true,
  brandSpan: 2,
  brandSize: "large",
  logoScale: "1.5",
  logoBox: "natural",
  alignment: Object.freeze({ stacked: Object.freeze({ horizontal: "center" }) }),
  brandAlignment: Object.freeze({
    wide: Object.freeze({ vertical: "start" }),
    wrapped: Object.freeze({ horizontal: "center" }),
  }),
  asideAlignment: Object.freeze({ wide: Object.freeze({ textAlign: "justify" }) }),
  bottomAlignment: Object.freeze({ stacked: Object.freeze({ textAlign: "auto" }) }),
  asideSpan: 1,
  // The aside CTA is where a local business puts the thing a visitor came for.
  // A phone number is a `tel:` target, emitted verbatim so it stays dialable.
  asideCta: Object.freeze({
    id: "103e726d-3152-49c8-bf14-c947b1bd8a14",
    label: "Call the studio",
    externalUrl: "tel:+15555550123",
  }),
  bottomLinks: Object.freeze([
    Object.freeze({
      id: "28363e08-b341-42fc-bc83-8dd73fa87904",
      label: "Privacy",
      externalUrl: "https://example.com/privacy",
    }),
    Object.freeze({
      id: "9e2d1f04-4bb0-4a2d-9d1a-6d3b0d0a4c77",
      label: "Email us",
      externalUrl: "mailto:hello@example.com",
    }),
  ]),
  light: Object.freeze({
    logoId: "",
    backgroundImageId: "d461035a-74b6-4528-a4f5-e5a96fb50037",
    backgroundImageOpacity: 0.18,
    backgroundPresentation: "FOOTER_BACKGROUND_PRESENTATION_COVER",
    backgroundFade: "FOOTER_FADE_MODE_BOTTOM",
    backgroundRepeatHeightPx: 160,
    additionalTopPaddingRem: 0,
  }),
  dark: Object.freeze({
    logoId: "",
    backgroundImageId: "",
    backgroundImageOpacity: 1,
    backgroundPresentation: "FOOTER_BACKGROUND_PRESENTATION_TILE",
    backgroundFade: "FOOTER_FADE_MODE_NONE",
    backgroundRepeatHeightPx: 160,
    additionalTopPaddingRem: 0,
  }),
  linkColumns: Object.freeze([Object.freeze({
    id: "84bf7531-dfc8-453e-a78d-a5fa3348d56b",
    span: 1,
    alignment: Object.freeze({ stacked: Object.freeze({ horizontal: "start", textAlign: "start" }) }),
    groups: Object.freeze([
      Object.freeze({
        id: "64789fae-8862-43ab-85ca-f3b41819bddb",
        heading: "Explore",
        links: Object.freeze([Object.freeze({
          id: "b84094e6-ebd3-42ce-8c32-80166d73391a",
          label: "About",
          pageResourceId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        })]),
      }),
      // `inline` wraps the links in a row under the heading; a stacked group writes no layout.
      Object.freeze({
        id: "0f3c6d1a-7c3e-4a52-9f6e-2b1d8e5a4c90",
        heading: "Elsewhere",
        layout: "inline",
        links: Object.freeze([
          Object.freeze({
            id: "e5c7a0b2-1d34-4f8a-8b6c-3a9d2f1e7b45",
            label: "Journal",
            externalUrl: "https://example.com/journal",
          }),
          Object.freeze({
            id: "a2b4c6d8-3e5f-4a71-9c0d-5b7e9f1a3c26",
            label: "Press",
            externalUrl: "https://example.com/press",
          }),
        ]),
      }),
    ]),
  })]),
  asideHeadingContent: Object.freeze({
    paragraphs: Object.freeze([Object.freeze({
      runs: Object.freeze([Object.freeze({ text: "Build a site worth returning to.", bold: true })]),
    })]),
  }),
  asideBodyContent: Object.freeze({
    paragraphs: Object.freeze([Object.freeze({
      runs: Object.freeze([Object.freeze({ text: "Own the relationship with your readers." })]),
    })]),
  }),
  bottomContent: Object.freeze({
    paragraphs: Object.freeze([Object.freeze({ runs: Object.freeze([Object.freeze({ text: "© Example Studio" })]) })]),
  }),
  featureImage: Object.freeze({
    imageId: "df51103e-6983-477d-8fc7-d59640e284df",
    alt: "A sunlit creative studio with books, artwork, and a writing desk",
  }),
  showBrandText: true,
  // The icon row between the bottom content and the bottom links. A label is
  // the link's text; without one the platform's name is read out.
  socialLinks: Object.freeze([
    Object.freeze({
      id: "7c1f3a52-9d4e-4b8a-8f1e-2a6c9d0e4b11",
      platform: "instagram",
      url: "https://www.instagram.com/examplestudio",
      label: "Example Studio on Instagram",
    }),
  ]),
});
