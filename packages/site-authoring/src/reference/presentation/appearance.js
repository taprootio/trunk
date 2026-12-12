import {
  APPEARANCE_FILES,
  APPEARANCE_FOOTER_FIELDS,
  APPEARANCE_READ_ONLY_FIELDS,
  APPEARANCE_SCALAR_FIELDS,
} from "../../appearance-contract.js";
import { CHROME_NAVIGATION_UNAVAILABLE_MESSAGE, CHROME_OFFLINE_PAGE_LIMITATION } from "../../chrome-input.js";
import { CLI_BINARY_NAME, PREVIEW_DESIGN_LOOP_POINTER } from "../../constants.js";
import {
  HEADING_SPACING_DEFAULTS,
  PAGE_BACKGROUND_VERSUS_CANVAS,
  describeSettingField,
} from "../../setting-reference.js";
import { SETTINGS_TYPE_BRAND, SETTINGS_TYPE_TAPROOT_STYLES } from "../../settings-catalog.js";
import { APPEARANCE_FIXED_VALUES } from "../../styling-fixed-values.js";
import { APPEARANCE_COLOR_CONSTRAINT } from "../../theme-validation.js";
import { describeFooterField } from "./footer.js";

function appearanceColorReference(definition) {
  return definition.type === "appearance-color"
    ? {
      allowedTokens: [...definition.allowedTokens],
      customForms: APPEARANCE_COLOR_CONSTRAINT.customForms,
      maximumLength: APPEARANCE_COLOR_CONSTRAINT.maximumLength,
    }
    : {};
}

const TAG_LISTING_WORKFLOW = Object.freeze([
  "Assign tags: [Soups] to your recipes (help recipe).",
  'Create pages/soups.md with an introduction and a component:latest-posts fence containing {"tags":["Soups"],"count":"all"}.',
  "Run pages push and pull. Find the /soups resourceId in .taproot-site-manifest.json.",
  'Set settings.tagDestinations to {"Soups":"<resourceId>"} and pageTagBadges to "page-and-cards" in settings/site-publishing-preferences.json. Design permission (site.theme.manage) is required.',
  "Validate, run theme push --dry-run, then theme push. Approve the pages and deploy to staging.",
  "The Soups badges open /soups. Taproot does not generate tag pages.",
]);

/**
 * Values several appearance fields share. The JSON topic states each once under sharedValues and the fields name it
 * ("sharedValues.<name>"), which keeps help appearance --json inside the output bound.
 */
const APPEARANCE_SHARED_VALUES = Object.freeze({
  colorCustomForms: APPEARANCE_COLOR_CONSTRAINT.customForms,
  ...HEADING_SPACING_DEFAULTS,
});
const SHARED_VALUE_PREFIX = "sharedValues.";
const SHARED_VALUE_KEYS = ["customForms", "defaultRendering"];

function withSharedValueNames(field) {
  const named = { ...field };
  for (const key of SHARED_VALUE_KEYS) {
    const name = Object.keys(APPEARANCE_SHARED_VALUES).find((candidate) => APPEARANCE_SHARED_VALUES[candidate] === field[key]);
    if (name !== undefined) named[key] = SHARED_VALUE_PREFIX + name;
  }
  return named;
}

/** Puts a field's shared values back for the text help. */
export function withSharedValues(reference, field) {
  const resolved = { ...field };
  for (const key of SHARED_VALUE_KEYS) {
    if (typeof field[key] === "string" && field[key].startsWith(SHARED_VALUE_PREFIX)) {
      resolved[key] = reference.sharedValues[field[key].slice(SHARED_VALUE_PREFIX.length)];
    }
  }
  return resolved;
}

export function getAppearanceReference() {
  const scalarFields = APPEARANCE_SCALAR_FIELDS.map((field) => ({
    file: APPEARANCE_FILES[field.settingsType],
    path: "settings." + field.name,
    ...describeSettingField(field.settingsType, field.name),
    type: field.type,
    ...(field.values ? { values: [...field.values] } : {}),
    ...(field.minimum !== undefined ? { minimum: field.minimum, maximum: field.maximum } : {}),
    ...(field.maximumLength !== undefined ? { maximumLength: field.maximumLength } : {}),
    ...(field.step !== undefined ? { step: field.step } : {}),
    ...(field.optional ? { optional: true } : {}),
    ...appearanceColorReference(field),
  }));
  return {
    title: "Site appearance workspace and theme-push contract",
    referenceKind: "appearance",
    usage: CLI_BINARY_NAME + " theme push",
    designLoop: PREVIEW_DESIGN_LOOP_POINTER,
    fixedValues: structuredClone(APPEARANCE_FIXED_VALUES),
    fields: [
      {
        file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
        path: "settings.lightTheme",
        ...describeSettingField(SETTINGS_TYPE_TAPROOT_STYLES, "lightTheme"),
        type: "complete-espalier-theme",
      },
      {
        file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
        path: "settings.darkTheme",
        ...describeSettingField(SETTINGS_TYPE_TAPROOT_STYLES, "darkTheme"),
        type: "complete-espalier-theme",
      },
      ...scalarFields,
      ...APPEARANCE_FOOTER_FIELDS.map(field => ({
        file: field.file,
        path: field.path,
        ...describeFooterField("FooterSettings", field.name),
        optional: field.optional,
      })),
    ].map(withSharedValueNames),
    sharedValues: APPEARANCE_SHARED_VALUES,
    readOnlyProjections: APPEARANCE_READ_ONLY_FIELDS.map((field) => ({
      ...field,
      ...describeSettingField(
        field.file === APPEARANCE_FILES[SETTINGS_TYPE_BRAND] ? SETTINGS_TYPE_BRAND : SETTINGS_TYPE_TAPROOT_STYLES,
        field.path.slice("settings.".length),
      ),
    })),
    pageBackgroundVersusCanvas: PAGE_BACKGROUND_VERSUS_CANVAS,
    tagListingWorkflow: TAG_LISTING_WORKFLOW,
    fieldMap: CLI_BINARY_NAME
      + " help settings maps every pulled field, including the read-only ones, to its app control.",
    imageReferences:
      "Use site-owned image ids retained from pull or returned by media upload. URLs are server projections, never authored inputs.",
    logoContract:
      "Set lightLogoId and darkLogoId for expanded art. Fixed headers above 1.0 can use lightCompactLogoId and darkCompactLogoId when a regular logo resolves. Pending or failed compact art keeps the regular logo, and inactive choices are retained. " +
      "For each slot, upload the highest-resolution file you have and assign it. Use PNG or WebP with genuine alpha and trim its padding. Taproot makes WebP sizes from one ID. An @2x suffix is a filename, and nothing pairs it with another file. Standard sites fall back to the other scheme, then brand text. Check both schemes.",
    faviconContract:
      "Set brand.faviconId to an uploaded square icon and run theme push. faviconUrl is read-only. Check the icon at 16 and 32 pixels in light and dark tabs.",
    logoContrastContract:
      "logoVariant is empty (Match the color scheme), light (Light-background logo), or dark (Dark-background logo). The header and footer choose independently. Deleting the key resets it on theme push. Footer overrides and scale still apply. "
      + "validate flags brand.logo_on_surface as a layer2 brightness heuristic. Footer background art is unchecked. "
      + "Evaluate lightLogoId against the rendered light-scheme header and darkLogoId against the rendered dark-scheme header at desktop and compact/mobile widths. "
      + "Transparent pixels provide no contrast. Inspect the visible mark and supply scheme-specific logo assets if one mark lacks contrast in either scheme.",
    chromeContrastContract:
      "theme resolve, validate and theme push check registered header and footer colors in both schemes. Text needs 4.5:1. Icons and focus indicators need 3:1. "
      + "Inspect background artwork and states outside the audited interactions on staging. "
      + `Offline reports leave ${CHROME_OFFLINE_PAGE_LIMITATION} unchecked. `
      + "Approved pages count as links on staging. skippedNavigationLinks lists draft_page, missing_page or unknown_path with location, resourceId and path. The path is null when no known page has that ID. "
      + "theme resolve --site reads the page inventory. A staged edit to a live page or a truncated inventory can leave its production path unknown. "
      + "Settings-only Docs validation lacks the navigation and page inventory. "
      + CHROME_NAVIGATION_UNAVAILABLE_MESSAGE,
    headerWidthContract: "headerWidth 'contained' aligns the brand and controls with content. 'wide' moves them to the viewport edges. "
      + "For viewport-wide image banners, pair headerWidth 'wide' with headerLayout 'centered-menu'. validate hints when a root-band page keeps a contained header.",
    blockSpacingContract:
      "Block spacing scales gaps and heading margins with text size. Compact uses ¾ of standard and roomy 1½ in both schemes. "
      + "A padded section keeps its last text gap. Banners stay flush and spacers add height. Select Taproot styles at deploy. "
      + 'For heading gaps, use 0 to 6 rem in 0.25 steps as strings such as "2.5" or "0". Omit units and extra zeroes. Empty follows Block spacing. Gaps apply beside eligible adjacent blocks. '
      + "The before value takes precedence over the previous heading’s after value, including zero. "
      + "Page preview styles its authored levels. Published pages and staged server preview use the normalized published outline. "
      + "Content edges and boundaries beside banners, spacers, layout-empty blocks or unclassified elements follow Block spacing. "
      + "A flow with a float or an inheriting image whose effective placement is unknown keeps the preset. "
      + "A body with adopted content or an integration placement keeps the preset throughout its sections and columns. "
      + "Headings outside authored flows, such as generated introductions and managed static output, keep their original geometry. "
      + "In articles, albums, recipes and place reviews, headingH1SpaceAfter also customizes the gap to the first metadata row. "
      + "By default, the title-to-metadata and byline-to-tags gaps follow Block spacing. The header-to-body gap is separate.",
    breadcrumbContract:
      "On Standard sites, published breadcrumb trails show folder ancestors only. breadcrumbSeparator requires at least two folder ancestors. "
      + "breadcrumbTrailEnd 'same' reuses it and 'none' hides the end. Set --esp-breadcrumb-separator-color and --esp-breadcrumb-separator-size per theme. "
      + "For spacing and unframed shape at 50em and narrower, see help theme --find breadcrumb. "
      + "Built-in chevron, line-arrow and slash take --esp-breadcrumb-separator-stroke-width from 0.5 to 6 (default 2). "
      + 'In taproot-styles.json, set breadcrumbSeparatorArtwork or breadcrumbTrailEndArtwork to a workspace file such as {"file":"sprig.svg","color":"theme"}. '
      + 'Paths are workspace-relative. "theme" follows each scheme and "original" preserves paint. Pull returns geometry. Clear with "". The separator mirrors in RTL and a separate end mark keeps its direction. '
      + "Use an ASCII SVG up to 8 KiB, a positive viewBox, and 1 to 16 direct paths of up to 1024 characters each. "
      + "Paint accepts #RGB, #RRGGBB, currentColor or none. Stroke width is 0 to 64. Separate viewBox numbers and arc flags with spaces. Coordinates must fit ±32768. "
      + "Groups, transforms, styles, links, XML declarations, DOCTYPE and scripts are refused with theme.breadcrumb_artwork_invalid, which names the file. Help artwork covers the library uses.",
    menuContract:
      "navDrawerStyle 'full-screen' (the published default) centers the brand above the mobile menu. 'panel' keeps a side panel for grouped menus. "
      + "navDrawerTransition chooses fade, slide-down, slide-up, slide-left or slide-right. Set fontMenu and fontWeightMenu per theme alongside fontBrand, and an empty fontMenu falls back to the body font.",
    changeSet: [
      "the footer context and logo variant, saved alongside the theme and header presentation",
      "default scheme, assets, favicon, breadcrumbs, heading spacing, article and header settings. Omit article fields to preserve them. Use an empty string to reset.",
      'recipeJumpControl, recipeTagsIcon, recipeTagsContent, tag bar colors, pageTagBadges, listing cards (e.g. "listingCardLayout": "below", "listingCardImageShape": "arch"), place review contexts, Save button style and alignment, and optional destination maps in settings/site-publishing-preferences.json',
      "the complete light theme and the complete dark theme",
    ],
    atomic: true,
    revision:
      "pull records the appearance revision. theme push saves atomically against it or returns theme.concurrent_modification. "
      + "The revision includes recipeJumpControl, recipeTagsIcon and pageTagBadges when they differ from their defaults. "
      + "Nondefault appearance (including recipeTagsContent and codeCopyEnabled), destination maps, reusable blocks and article-end rules also count, including explicit zero heading gaps. "
      + "Footer prose, links, images and other publishing scalars are outside the revision. Footer saves retain context and baseline.",
    dryRun: CLI_BINARY_NAME + " theme push --dry-run lists changed JSON paths and shows whether the baseline is current or a pending save would replay, without writing.",
    retry: "theme push records a pending save before sending it. After a lost response, rerun with the same files to replay the original baseline. "
      + "The site returns applied=false when the change is already saved. Editing the files breaks the replay, so pull again if the revision moved.",
    recovery: "On theme.concurrent_modification save copies of your edits, run " + CLI_BINARY_NAME
      + " pull, reapply the edits and push again. A server without atomic save returns theme.server_unsupported.",
    footerBoundary:
      "theme push owns header and footer contexts and logo variants. Use footer push for prose, links, layout, logos, images, fade and padding.",
    surfaceContexts:
      "Header, footer, listing card, place card, verdict and Save contexts must be declared in both themes. Empty follows the page. Omitted header and footer contexts clear on theme push, and omitted publishing contexts stay. "
      + "Unknown names fail settings.context_unknown. Repoint a surface in the same push when dropping its context to avoid theme.context_in_use. Clear any folder card colors that use it and push the page first (help page generated).",
    footerContentGuard: "theme push --dry-run lists unpushed footerContent differences separately. A live push returns theme.unpushed_footer_content until those edits are saved with footer push or discarded with pull. "
      + "For theme.pull_required on an older workspace, footer push records the baseline while keeping edits. Pull records it and discards edits.",
  };
}
