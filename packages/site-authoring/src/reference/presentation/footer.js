import {
  FOOTER_ALIGNMENT_LAYOUTS,
  FOOTER_POSITION_VALUES,
  FOOTER_TEXT_ALIGN_VALUES,
} from "../../_shared/footer-alignment.js";
import { FOOTER_ARTWORK_MAX_LAYERS } from "../../_shared/footer-artwork.js";
import { FOOTER_LOGO_BOX, FOOTER_LOGO_SCALE_LIMITS } from "../../_shared/footer-branding.js";
import { FOOTER_DRAFT_VERSION } from "../../_shared/footer-content.js";
import { FOOTER_CTA_STYLES } from "../../_shared/footer-cta-styles.js";
import { APPEARANCE_FILES, APPEARANCE_FOOTER_FIELDS } from "../../appearance-contract.js";
import { CLI_BINARY_NAME } from "../../constants.js";
import { getSettableComponentProperties } from "../../espalier-shared.js";
import {
  FOOTER_BACKGROUND_PRESENTATIONS,
  FOOTER_EXAMPLE,
  FOOTER_FADE_MODES,
  FOOTER_FIELD_INVENTORY,
  FOOTER_LIMITS,
  FOOTER_READ_ONLY_FIELDS,
  SOCIAL_LINK_URL_REQUIREMENT,
  SOCIAL_PLATFORM_KEYS,
  projectFooterSettingsForWorkspace,
} from "../../footer-contract.js";
import {
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "../../settings-catalog.js";
import { FOOTER_FIXED_VALUES, FOOTER_LINK_DEFAULTS } from "../../styling-fixed-values.js";

const FOOTER_DEFAULTS = projectFooterSettingsForWorkspace({});
const FOOTER_SCHEME_DEFAULTS = FOOTER_DEFAULTS.light;
const FOOTER_LOGO_RENDERS = "The brand logo in the enabled footer, in this color scheme.";
const FOOTER_BACKGROUND_RENDERS = "The background behind the enabled footer content, in this color scheme.";
const FOOTER_FIELD_DETAILS = Object.freeze({
  "FooterSettings.logoVariant": {
    appLabel: "Footer > Logo",
    description: "Theme-owned artwork choice: empty matches the scheme. Light or dark forces that scheme's effective artwork after its footer override. Footer push strips it and retains the local choice. Only empty, light and dark are accepted.",
    renders: "The brand logo in the enabled footer.",
  },
  "FooterSettings.context": {
    appLabel: "Footer > Colors",
    description:
      "Theme-owned color context. Empty follows the page. Declare the name in both schemes and save it with theme push. Footer push preserves local presentation edits. The footer base paints the context's layer2, so a layer2 pin in the root theme or in this context sets its background.",
    renders: "The enabled footer's background (the context's layer2), text, links and controls.",
  },
  "FooterSettings.enabled": {
    type: "boolean",
    renders: "Controls whether every published page has the configured footer.",
  },
  "FooterSettings.showBrand": {
    type: "boolean",
    renders: "Controls whether the enabled footer includes the brand region.",
  },
  "FooterSettings.showBrandText": {
    type: "boolean",
    renders: "Shows the name in the enabled footer's brand region when the brand is on.",
  },
  "FooterSettings.brandSpan": {
    type: "integer",
    minimum: 1,
    maximum: FOOTER_LIMITS.brandSpanMax,
    renders: "The number of grid columns the brand region spans in the footer's wide layout.",
  },
  "FooterSettings.asideSpan": {
    type: "integer",
    minimum: 1,
    maximum: FOOTER_LIMITS.asideSpanMax,
    renders: "The number of grid columns the aside region spans in the footer's wide and wrapped layouts.",
  },
  "FooterSettings.asideCtaStyle": {
    type: "enum",
    values: FOOTER_CTA_STYLES,
    description: "Choose a regular link, bold link or a compact button. An empty value selects link.",
    renders: "The call to action in the enabled footer's aside region.",
  },
  "FooterSettings.brandHoverGrow": {
    type: "boolean",
    description:
      "Grows the footer brand slightly on hover, by the same fixed scale as the header's brandHoverGrow. Save it with footer push.",
    renders: "Footer logo and brand text on hover",
  },
  "FooterSettings.brandSize": {
    type: "enum",
    values: ["standard", "large"],
    description: "Brand text size; logoScale independently sets the logo size.",
    renders: "The name in the enabled footer's brand region.",
  },
  "FooterSettings.logoScale": {
    type: "decimal-string",
    ...FOOTER_LOGO_SCALE_LIMITS,
    description:
      "Logo size from 1.0 through 5.0 in 0.1 steps. Empty and 1 normalize to 1.0. An old absent or null value migrates to 1.5 for large brand text, otherwise 1.0; pull and footer push materialize it. Whitespace, exponents, numeric JSON values and extra decimal places are refused.",
    renders: "The brand logo at every width in the enabled footer.",
  },
  "FooterSettings.logoBox": {
    type: "enum",
    values: ["fixed", "natural"],
    description:
      "Fixed keeps scaled logo height, including unused image-box space. Natural fits the constrained artwork dimensions without cropping alpha padding. Omitted, null or empty is fixed.",
    renders: "The image box in the enabled footer's brand region.",
  },
  ...Object.fromEntries(Object.entries({
    alignment: "The default alignment across the enabled footer's content regions in each layout.",
    brandAlignment: "The brand region in each footer layout.",
    asideAlignment: "The aside region in each footer layout.",
  }).map(([name, renders]) => [
    `FooterSettings.${name}`, { type: "FooterResponsiveAlignment|null", default: null, inheritedWhenOmitted: true, renders },
  ])),
  "FooterSettings.bottomAlignment": {
    type: "FooterResponsiveInlineAlignment|null",
    default: null,
    inheritedWhenOmitted: true,
    renders: "The bottom row's horizontal and text alignment in each footer layout.",
  },
  ...Object.fromEntries(
    ["FooterResponsiveAlignment", "FooterResponsiveInlineAlignment"].flatMap(type =>
      FOOTER_ALIGNMENT_LAYOUTS.map(layout => [
        `${type}.${layout}`,
        {
          type: type === "FooterResponsiveAlignment" ? "FooterAlignment|null" : "FooterInlineAlignment|null",
          inheritedWhenOmitted: true,
        },
      ])
    ),
  ),
  ...Object.fromEntries(["FooterAlignment", "FooterInlineAlignment"].flatMap(type => [
    [`${type}.horizontal`, { type: "enum", values: ["", ...FOOTER_POSITION_VALUES], inheritedWhenOmitted: true }],
    [`${type}.textAlign`, { type: "enum", values: ["", ...FOOTER_TEXT_ALIGN_VALUES], inheritedWhenOmitted: true }],
  ])),
  "FooterAlignment.vertical": { type: "enum", values: ["", ...FOOTER_POSITION_VALUES], inheritedWhenOmitted: true },
  "FooterSettings.linkColumns": {
    type: "FooterLinkColumn[]",
    maximumItems: FOOTER_LIMITS.linkColumns,
    renders: "Grouped navigation between the brand and aside in the enabled footer.",
  },
  "FooterSettings.asideHeadingContent": {
    type: "FooterRichText",
    maximumCharacters: FOOTER_LIMITS.asideHeadingLength,
    maximumParagraphs: 1,
    renders: "The heading above the footer aside's body and call to action.",
  },
  "FooterSettings.asideBodyContent": {
    type: "FooterRichText",
    maximumCharacters: FOOTER_LIMITS.asideBodyLength,
    maximumParagraphs: FOOTER_LIMITS.richTextParagraphs,
    renders: "The body copy in the enabled footer's aside.",
  },
  "FooterSettings.asideCta": {
    type: "FooterLink|null",
    default: null,
    renders: "The call-to-action link in the enabled footer's aside.",
  },
  "FooterSettings.bottomContent": {
    type: "FooterRichText",
    maximumCharacters: FOOTER_LIMITS.bottomTextLength,
    maximumParagraphs: FOOTER_LIMITS.richTextParagraphs,
    renders: "The copy in the bottom row of the enabled footer.",
  },
  "FooterSettings.bottomLinks": {
    type: "FooterLink[]",
    maximumItems: FOOTER_LIMITS.bottomLinks,
    renders: "The utility navigation links in the enabled footer's bottom row.",
  },
  "FooterSettings.socialLinks": {
    type: "FooterSocialLink[]",
    maximumItems: FOOTER_LIMITS.socialLinks,
    renders: "The social icons in the enabled footer's bottom row.",
  },
  "FooterSettings.light": {
    type: "FooterSchemeSettings",
    renders: "The logo override, background artwork and top padding of the enabled footer in the light scheme.",
  },
  "FooterSettings.dark": {
    type: "FooterSchemeSettings",
    renders: "The logo override, background artwork and top padding of the enabled footer in the dark scheme.",
  },
  "FooterSettings.featureImage": {
    type: "FooterFeatureImageSettings|null",
    default: null,
    renders: "The full-width feature image in the enabled footer's media area.",
  },
  "FooterLinkColumn.id": { type: "canonical-lowercase-uuid", required: true },
  "FooterLinkColumn.span": { type: "integer", default: 1, minimum: 1, maximum: FOOTER_LIMITS.columnSpanMax },
  "FooterLinkColumn.alignment": { type: "FooterResponsiveAlignment|null", inheritedWhenOmitted: true },
  "FooterLinkColumn.groups": { type: "FooterLinkGroup[]", default: [], maximumItems: FOOTER_LIMITS.groupsPerColumn },
  "FooterLinkGroup.id": { type: "canonical-lowercase-uuid", required: true },
  "FooterLinkGroup.heading": {
    type: "plain-text",
    default: "",
    description: "An empty string shows only the links. The navigation is labeled Footer links.",
    maximumLength: FOOTER_LIMITS.groupHeadingLength,
  },
  "FooterLinkGroup.links": { type: "FooterLink[]", default: [], maximumItems: FOOTER_LIMITS.linksPerGroup },
  "FooterLinkGroup.layout": {
    type: "enum",
    values: ["stack", "inline"],
    default: "stack",
    description: "stack puts one link per row. inline wraps the links in a row. A stacked group writes no layout.",
    renders: "The links of this group in the enabled footer.",
    omittedWhenDefault: true,
  },
  "FooterLink.id": { type: "canonical-lowercase-uuid", required: true },
  "FooterLink.label": { type: "plain-text", required: true, maximumLength: FOOTER_LIMITS.linkLabelLength },
  "FooterLink.pageResourceId": { type: "tracked-page-resource-uuid", exclusiveWith: "externalUrl" },
  "FooterLink.externalUrl": {
    type: "contact-or-web-url",
    exclusiveWith: "pageResourceId",
    maximumLength: FOOTER_LIMITS.externalUrlLength,
  },
  "FooterSocialLink.id": { type: "canonical-lowercase-uuid", required: true },
  "FooterSocialLink.platform": { type: "social-platform-key", required: true, values: SOCIAL_PLATFORM_KEYS },
  "FooterSocialLink.url": { type: "https-url", required: true, maximumLength: FOOTER_LIMITS.externalUrlLength },
  "FooterSocialLink.label": {
    type: "plain-text",
    requiredWhen: "platform is other",
    maximumLength: FOOTER_LIMITS.linkLabelLength,
  },
  "FooterRichText.paragraphs": { type: "FooterRichTextParagraph[]", default: [] },
  "FooterRichTextParagraph.runs": { type: "FooterRichTextRun[]", default: [] },
  "FooterRichTextRun.text": { type: "string", required: true },
  "FooterRichTextRun.bold": { type: "boolean", default: false },
  "FooterRichTextRun.italic": { type: "boolean", default: false },
  "FooterRichTextRun.underline": { type: "boolean", default: false },
  "FooterRichTextRun.link": { type: "FooterInlineLink|null", default: null },
  "FooterInlineLink.pageResourceId": { type: "tracked-page-resource-uuid", exclusiveWith: "externalUrl" },
  "FooterInlineLink.externalUrl": {
    type: "contact-or-web-url",
    exclusiveWith: "pageResourceId",
    maximumLength: FOOTER_LIMITS.externalUrlLength,
  },
  "FooterSchemeSettings.logoId": {
    type: "site-owned-png-or-webp-image-uuid",
    description:
      "An optional footer logo override for this scheme. Empty inherits that scheme's site logo; clearing an override leaves the site logo and media unchanged.",
    renders: FOOTER_LOGO_RENDERS,
  },
  "FooterSchemeSettings.logoUrl": {
    type: "url",
    readOnly: true,
    noDefault: true,
    renders: `${FOOTER_LOGO_RENDERS} The server fills this read-only URL from the ready logo override.`,
  },
  "FooterSchemeSettings.backgroundImageId": {
    type: "site-owned-image-uuid",
    renders: FOOTER_BACKGROUND_RENDERS,
  },
  "FooterSchemeSettings.backgroundImageUrl": {
    type: "url",
    readOnly: true,
    noDefault: true,
    renders: `${FOOTER_BACKGROUND_RENDERS} The server fills this read-only URL from the ready background image.`,
  },
  "FooterSchemeSettings.backgroundImageOpacity": {
    type: "number",
    minimum: 0,
    maximum: 1,
    renders: "The opacity of the footer background image in this color scheme.",
  },
  "FooterSchemeSettings.backgroundPresentation": {
    type: "enum",
    values: FOOTER_BACKGROUND_PRESENTATIONS,
    renders: "How the footer background image tiles, repeats horizontally, or covers the footer in this color scheme.",
  },
  "FooterSchemeSettings.backgroundFade": {
    type: "enum",
    values: FOOTER_FADE_MODES,
    renders: "The fade at the bottom of the footer background image in this color scheme.",
  },
  "FooterSchemeSettings.backgroundRepeatHeightPx": {
    type: "integer",
    minimum: FOOTER_LIMITS.backgroundRepeatHeightMinimum,
    maximum: FOOTER_LIMITS.backgroundRepeatHeightMaximum,
    step: FOOTER_LIMITS.backgroundRepeatHeightStep,
    renders: "The background image height when it repeats horizontally, in this color scheme.",
  },
  "FooterSchemeSettings.additionalTopPaddingRem": {
    type: "number",
    minimum: 0,
    maximum: FOOTER_LIMITS.additionalTopPaddingRemMaximum,
    renders: "Space at the top of the footer content in this color scheme.",
  },
  "FooterFeatureImageSettings.imageId": { type: "site-owned-image-uuid", requiredWith: "alt" },
  "FooterFeatureImageSettings.imageUrl": { type: "url", readOnly: true },
  "FooterFeatureImageSettings.alt": {
    type: "plain-text",
    requiredWith: "imageId",
    maximumLength: FOOTER_LIMITS.featureImageAltLength,
  },
  "FooterFeatureImageSettings.responsiveUrls": { type: "FooterFeatureResponsiveImageUrl[]", readOnly: true },
  "FooterFeatureResponsiveImageUrl.minWidth": { type: "integer", readOnly: true },
  "FooterFeatureResponsiveImageUrl.url": { type: "url", readOnly: true },
});

export function describeFooterField(message, name) {
  const details = FOOTER_FIELD_DETAILS[`${message}.${name}`];
  if (message === "FooterSettings") {
    const presentation = APPEARANCE_FOOTER_FIELDS.find((field) => field.name === name);
    if (presentation) {
      const { type, values, default: defaultValue } = presentation;
      return { ...details, type, ...(values ? { values } : {}), default: defaultValue };
    }
    if (Object.hasOwn(details, "default")) return details;
    return { ...details, default: structuredClone(FOOTER_DEFAULTS[name]) };
  }
  if (message === "FooterSchemeSettings" && !details.noDefault) {
    return { ...details, default: FOOTER_SCHEME_DEFAULTS[name] };
  }
  return details;
}

function footerMessages() {
  return Object.entries(FOOTER_FIELD_INVENTORY).map(([name, fields]) => ({
    name,
    additionalProperties: false,
    fields: fields.map((field) => ({ name: field, ...describeFooterField(name, field) })),
  }));
}

/** The footer artwork a site copies, with the library entries it names. The tests run it through the real validators. */
export const FOOTER_STYLES_EXAMPLE = Object.freeze({
  file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
  note: "Styles, not footer content: save with theme push. The second layer fades into the footer band.",
  settings: Object.freeze({
    artworkLibrary: Object.freeze({
      hills: Object.freeze({ file: "artwork/hills.svg" }),
      mist: Object.freeze({ file: "artwork/mist.svg" }),
    }),
    footerArtwork: Object.freeze([
      Object.freeze({ art: "hills", height: Object.freeze({ wide: 6, compact: 3 }), fill: "--esp-color-border" }),
      Object.freeze({
        art: "mist",
        height: Object.freeze({ wide: 4, compact: 0 }),
        fill: Object.freeze({ from: "--esp-color-layer-1", to: "--esp-color-layer-2", direction: "to bottom" }),
        repeat: "none",
        align: "end",
      }),
    ]),
  }),
});

export function getFooterReference() {
  return {
    title: "Complete footer workspace and save contract",
    referenceKind: "footer",
    usage: CLI_BINARY_NAME + " footer push [--dry-run]",
    fixedValues: structuredClone(FOOTER_FIXED_VALUES),
    // The manifest owns which properties the footer has, so a new one shows up here without an edit.
    componentProperties: structuredClone(getSettableComponentProperties().filter(({ component }) => component === "esp-footer")),
    linkDefaults: structuredClone(FOOTER_LINK_DEFAULTS),
    footerStyleRule:
      "Both footer headings default to the normal text size. The link properties cover column, bottom and brand links, "
      + "links in the aside and bottom rich text, and the link and bold-link aside actions. Set resting decoration, "
      + "offset and thickness in the scheme or footer context. Offset is in em. Divide the target pixels by the "
      + "rendered link font size in pixels, for example 4 px at 16 px is 0.25em. Covered links underline on hover. Social icons keep "
      + "their own decoration and the button uses the footer action colors. Heading marks (the --esp-heading-N-mark-* "
      + "properties) do not reach footer headings; set --esp-footer-heading-background to fill behind them.",
    navigationRule:
      "Footer columns and bottom links are footer document data. They never come from nav.json, and a page in the header "
      + "navigation is not in the footer unless you add it as a link here.",
    groupLayoutRule:
      "A group's layout is stack (one link per row, the default and the omitted form) or inline (the links wrap in a row "
      + "under the heading when present). Set heading to an empty string for a group of links without a visible title. "
      + "Screen readers announce its navigation as Footer links. Combine layout with a column's span and alignment.",
    borderRule:
      "The footer's top border and the divider above the bottom content are esp-footer theme properties: "
      + "--esp-footer-border-width, -style and -color, and --esp-footer-bottom-border-width, -style and -color. Set them "
      + "per scheme or in the footer context, and save with theme push. They are listed under the component properties "
      + "below; no Taproot setting exists for either.",
    borderExample: {
      componentProperties: {
        "--esp-footer-border-width": "0.125rem",
        "--esp-footer-border-style": "solid",
        "--esp-footer-border-color": "--esp-color-link",
        "--esp-footer-bottom-border-width": "0.0625rem",
        "--esp-footer-bottom-border-style": "solid",
        "--esp-footer-bottom-border-color": "--esp-color-border",
      },
    },
    artworkRule:
      `footerArtwork in ${APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES]} raises up to ${FOOTER_ARTWORK_MAX_LAYERS} layers of artwork out of the top of the footer. `
      + "It is styles, not footer content: footer push never reads or writes it, and theme push saves it. Each layer is an "
      + "artwork use from artworkLibrary (help artwork) with height { wide 1-20 rem, compact 0-12 rem }, align "
      + "(start, center or end) and repeat (x or none). x tiles edge to edge from align before any flip or rotation of "
      + "the strip. An outer edge can crop a tile. "
      + "none draws one aligned tile. Compact applies at 50em and narrower, defaults to the lesser of wide and 12, "
      + "and 0 hides the layer there. Budget: at most four layers, 8 KiB of geometry per SVG entry, and a raster of "
      + "about 200 KiB at most 2400 px wide; prefer SVG line art. Art that sits inside the footer band stays the per-scheme "
      + "background image in footerSettings. For a seamless join, use an opaque mask that reaches the footer edge "
      + "without rotation or vertical flip. Use a solid base color and keep the footer's top edge clear of background images. "
      + "Set --esp-footer-border-width to 0rem in both themes' componentProperties and in any footer context that overrides it. "
      + "Fill the mask from --esp-color-layer-1 to --esp-color-layer-2, to bottom. The "
      + "last stop follows the footer band, including a background set in CSS through --esp-footer-background, "
      + "a hook outside theme componentProperties. "
      + "For a longer plateau, use a fill with direction and two to four ordered stops such as "
      + '[["--esp-color-layer-1",0],["--esp-color-layer-1",45],["--esp-color-layer-2",100]]. '
      + "Each stop is [token, percent] and the percent runs from 0 to 100. Artwork draws only while footerSettings.enabled "
      + "is true; validate warns (appearance.footer_artwork_inert) otherwise. [] clears it.",
    stylesExample: structuredClone(FOOTER_STYLES_EXAMPLE),
    workspaceFile: APPEARANCE_FILES[SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES],
    workspacePath: "settings.footerSettings",
    messages: footerMessages(),
    totalGroupMaximum: FOOTER_LIMITS.linkGroups,
    totalRichTextRunsMaximum: FOOTER_LIMITS.richTextRuns,
    targetRule: "Each link has exactly one target: a tracked pageResourceId, or an externalUrl that is an absolute "
      + "credential-free http/https URL, or a mailto:/tel: contact URL such as tel:+15555550123. A contact URL is "
      + "published exactly as authored, so write the number the way it should be dialled.",
    socialLinkRule: "Each social link names a platform key (" + SOCIAL_PLATFORM_KEYS.join(", ") + ") and a url that "
      + SOCIAL_LINK_URL_REQUIREMENT + ". The label is the link's text and what screen readers announce; "
      + "leave it empty to use the platform's name, and give one to every other (Website) link. Domain names "
      + "with accented or non-English letters are not supported here; use a bottom link for that site. "
      + "The row renders between the bottom content and the bottom links.",
    imageRule:
      "Image ids come from pull or media upload. Each scheme's logoId is an optional site-owned PNG/WebP override; "
      + "an empty id inherits the site's logo for that scheme independently. logoUrl is response-only metadata. "
      + "Feature images require alt text; background art is decorative.",
    layoutRule: "Brand, link columns and aside share equal tracks; each span adds tracks, with no total limit. "
      + "The brand gets its own row at tablet width, and all regions stack on phones. brandSize changes only brand text; "
      + `logoScale independently scales the logo's normal ${FOOTER_LOGO_BOX.heightRem}rem height and ${FOOTER_LOGO_BOX.maxWidthRem}rem maximum width at every width. `
      + "The available width still constrains it.",
    alignmentRule: "Save sparse wide, wrapped (Brand row) and stacked profiles on alignment (whole-footer default), "
      + "brandAlignment, asideAlignment and each column's alignment. bottomAlignment has horizontal and textAlign only. "
      + "For each axis, search from the active layout toward wider layouts, trying the region then whole-footer choice "
      + "at each layout. Empty or omitted axes inherit; null or empty profiles disappear on pull. Explicit start stays "
      + "authored intent. Horizontal and vertical accept start, center and end; start/end are logical and reverse "
      + "physical sides in RTL. Text also accepts auto and justify. Auto follows current horizontal alignment and can "
      + "reset inherited justification. Justify affects prose with a normal last line; headings, brand, menus and CTA "
      + "labels follow horizontal placement. Invalid, whitespace-padded, non-string and wrong-axis values are refused.",
    logoSpaceRule: "logoBox fixed preserves scaled image height; start moves spare height below the artwork. "
      + "Natural fits the width-constrained artwork, including its loading reservation, without changing scale or "
      + "cropping transparent padding. Absent, null or empty logoBox is fixed. Header geometry is unchanged.",
    fitCheck:
      "validate reports footer.word_breaks at five widths: desktop, small desktop, tablet, phone and Small phone (320px); footer push "
      + "prints the same warnings before saving. At most 12 are shown, with the true count and any remainder. "
      + "Estimates use default fonts, spacing and the normal footer heading size. Authored fonts, spacing or heading size can change the result. "
      + "A button stays on one line, including its padding and borders. The report calls out button overflow and suggests shortening the label or choosing a link style. "
      + "Supported whitespace, hyphen and zero-width break opportunities are estimated; contextual shaping is bounded, "
      + "and Han, Kana or Thai fragments are skipped. When local upload dimensions are unavailable the CLI assumes a maximum "
      + "4:1 logo ratio, so it can over-report brand words beside a narrow logo. Known dimensions follow the footer's own forced artwork. Warnings never refuse a save. "
      + "The deployment check covers Standard sites; managed Docs sites use validate and the Footer tab.",
    readOnlyProjections: FOOTER_READ_ONLY_FIELDS,
    concurrency:
      `pull computes expectedDraftHash for the connected API. With ${FOOTER_DRAFT_VERSION} it covers asideCtaStyle, brandHoverGrow, `
      + "effective logoScale, logoBox, each group's layout, all sparse profiles and both logo ids. It excludes context, "
      + "logoVariant, retired colors, response URLs and effective inherited choices. When sign-in reports the previous API, "
      + "the CLI uses its v10 hash for ordinary edits. Without a reported release it uses the current hash. Inline groups "
      + "require the new API. After an API upgrade, pull again. "
      + "A conflict returns footer.concurrent_modification. Pull, reconcile, and retry.",
    colorMigration:
      "Before upgrading a site with custom footer colors, pull and record its five values per scheme. In each theme declare a context: the background is layer2, text is ink.color, headings are ink.heading, links are accent.text and hover is accent.hover. Add named color anchors for literal values and bind those roles to the anchors. For a semantic background such as --esp-color-layer-1, copy that token's source/lightness mapping into the context's semanticMappings.layer2. Set footerSettings.context to the shared name, remove backgroundColor/textColor/headingColor/linkColor/linkHoverColor from both footer schemes, then theme push. Retired keys fail appearance.retired_footer_color; images, fade and padding remain footer content.",
    themeInteraction:
      "theme push saves the footer context and logoVariant atomically with the themes and rewrites the file from the saved result. "
      + "A live theme push refuses while unpushed footer-content edits exist (theme.unpushed_footer_content); run " + CLI_BINARY_NAME
      + " footer push first, or pull to discard the edit. Footer push strips the context and logoVariant from its request and restores "
      + "the local choice after projecting the response, so presentation edits not yet sent by theme push are preserved.",
    workflow: [
      CLI_BINARY_NAME + " pull",
      "edit settings/site-publishing-preferences.json at settings.footerSettings",
      CLI_BINARY_NAME + " footer push --dry-run to compare with the current draft and check the baseline",
      CLI_BINARY_NAME + " footer push",
      CLI_BINARY_NAME + " pull to verify the semantic round trip",
    ],
    example: FOOTER_EXAMPLE,
  };
}
