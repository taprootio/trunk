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
import { RECIPE_TAGS_BAR_COLOR_TOKENS } from "../../_shared/brand-color.js";
import { APPEARANCE_COLOR_CONSTRAINT } from "../../theme-validation.js";
import { describeFooterField } from "./footer.js";

function appearanceColorReference(definition) {
  return definition.type === "appearance-color"
    ? {
      allowedTokens: APPEARANCE_SHARED_VALUES.panelColors,
      customForms: APPEARANCE_COLOR_CONSTRAINT.customForms,
      maximumLength: APPEARANCE_COLOR_CONSTRAINT.maximumLength,
    }
    : {};
}

const TAG_LISTING_WORKFLOW = Object.freeze([
  "Tag your recipes Soups (help recipe) and create pages/soups.md.",
  'Use a component:latest-posts fence containing {"tags":["Soups"],"count":"all"}.',
  "Push and pull pages to find the /soups resourceId in the manifest.",
  'In site-publishing-preferences.json, set tagDestinations to {"Soups":"<resourceId>"} and pageTagBadges to "page-and-cards". Requires Design access.',
  "Validate, dry-run and push the theme, approve, then deploy to staging.",
  "The Soups badges open your /soups page.",
]);

/**
 * Values several appearance fields share. The JSON topic states each once under sharedValues and the fields name it
 * ("sharedValues.<name>"), which keeps help appearance --json inside the output bound.
 */
const APPEARANCE_SHARED_VALUES = Object.freeze({
  colorCustomForms: APPEARANCE_COLOR_CONSTRAINT.customForms,
  panelColors: [...RECIPE_TAGS_BAR_COLOR_TOKENS],
  ...HEADING_SPACING_DEFAULTS,
});
const SHARED_VALUE_PREFIX = "sharedValues.";
const SHARED_VALUE_KEYS = ["customForms", "defaultRendering", "allowedTokens"];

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

/** The complete default themes take 4 KB, and help settings already prints them. */
function describeThemeField(name) {
  const { default: _default, ...field } = describeSettingField(SETTINGS_TYPE_TAPROOT_STYLES, name);
  return { ...field, defaultReference: CLI_BINARY_NAME + " help settings", type: "complete-espalier-theme" };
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
        ...describeThemeField("lightTheme"),
      },
      {
        file: APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES],
        path: "settings.darkTheme",
        ...describeThemeField("darkTheme"),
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
      + " help settings maps pulled fields to their app controls.",
    imageReferences:
      "Use site-owned image ids retained from pull or returned by media upload. URLs are read-only.",
    logoContract:
      "Set lightLogoId and darkLogoId for expanded art. Fixed headers taller than their effective minimum can use lightCompactLogoId and darkCompactLogoId after the regular logo resolves. Pending compact artwork keeps the regular logo. "
      + "For each slot, upload the highest-resolution file you have and assign it. Trim PNG or WebP padding and use genuine alpha. Taproot sizes one file. An @2x suffix is a name and nothing pairs it with another file. Standard sites fall back to the other scheme. "
      + "With a logo, brandText is its alternative text and is not printed. Without a logo, brandText is printed.",
    faviconContract:
      "Set brand.faviconId to an uploaded square icon and run theme push. faviconUrl is read-only. Suggested: a mark that reads at 16 and 32 pixels on light and dark tabs, such as one on a white disc.",
    logoContrastContract:
      "logoVariant is empty (Match the color scheme), light (Light-background logo), or dark (Dark-background logo). The header and footer choose independently. Deleting the key resets it on theme push. Footer overrides and scale still apply. "
      + "validate checks brand.logo_on_surface against layer2 brightness. Check footer artwork separately. "
      + "Evaluate lightLogoId against the rendered light-scheme header and darkLogoId against the rendered dark-scheme header at desktop and compact/mobile widths. "
      + "Transparent pixels provide no contrast. Inspect the visible mark and supply scheme-specific logo assets if it lacks contrast in either scheme.",
    chromeContrastContract:
      "theme resolve, validate and theme push check registered header and footer colors in both schemes. Text needs 4.5:1. Icons and focus indicators need 3:1. "
      + "Inspect background artwork and states outside the audited interactions on staging. "
      + `Offline reports leave ${CHROME_OFFLINE_PAGE_LIMITATION} unchecked. `
      + "Approved pages count as links on staging. skippedNavigationLinks lists draft_page, missing_page or unknown_path with location, resourceId and path (null if unknown). "
      + "theme resolve --site reads the page inventory. A staged edit to a live page or a truncated inventory can leave its production path unknown. "
      + "Settings-only Docs validation lacks the navigation and page inventory. "
      + CHROME_NAVIGATION_UNAVAILABLE_MESSAGE,
    headerWidthContract: "headerWidth 'contained' aligns the brand and controls with content. 'wide' moves them to the viewport edges. "
      + "For viewport-wide image banners, pair headerWidth 'wide' with headerLayout 'centered-menu'. validate hints when a root-band page keeps a contained header.",
    blockSpacingContract:
      "Block spacing scales with text. Compact uses ¾ of standard and roomy 1½. Padded sections keep their last text gap. Banners stay flush and spacers add height. Deploy Taproot styles. "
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
      + 'In taproot-styles.json, set breadcrumbSeparatorArtwork or breadcrumbTrailEndArtwork to {"file":"sprig.svg","color":"theme"}. '
      + '"theme" follows each scheme, "original" keeps paint. Pull returns geometry. Clear with "". The separator mirrors in RTL. '
      + "Use an ASCII SVG up to 8 KiB with a positive viewBox and 1 to 16 direct paths, each up to 1024 characters. "
      + "Paint accepts #RGB, #RRGGBB, currentColor or none. Stroke width is 0 to 64. Space viewBox numbers and arc flags. Coordinates fit ±32768. "
      + "Groups, transforms, styles, links, XML declarations, DOCTYPE and scripts trigger theme.breadcrumb_artwork_invalid. See help artwork.",
    menuContract:
      "navDrawerStyle 'full-screen' (the published default) centers the brand above the mobile menu. 'panel' keeps a side panel for grouped menus. "
      + "navDrawerTransition chooses fade, slide-down, slide-up, slide-left or slide-right. Set fontMenu and fontWeightMenu per theme alongside fontBrand, and an empty fontMenu falls back to the body font.",
    changeSet: [
      "the footer context and logo variant, saved alongside the theme and header presentation",
      "default scheme, assets, favicon, breadcrumbs, heading spacing, article and header settings. Omit article fields to preserve them. Use an empty string to reset.",
      'recipeJumpControl, recipeTagsIcon, recipeTagsContent, tag bar colors, pageTagBadges, listing cards (e.g. "listingCardLayout": "below", "listingCardImageShape": "arch"), place review contexts, Save button style and alignment, form box, in-text image and album layout, and optional destination maps in settings/site-publishing-preferences.json',
      "the complete light and dark themes",
    ],
    atomic: true,
    revision:
      "pull records the revision. theme push saves atomically or returns theme.concurrent_modification. "
      + "It includes recipeJumpControl, recipeTagsIcon, pageTagBadges and the form box, in-text image and album layout "
      + "settings when they differ from their defaults. "
      + "Appearance, explicit form width, zero heading gaps, destination maps, reusable blocks and Article end count. "
      + "Footer design settings count too. Footer text, links, images and other publishing scalars are outside the revision.",
    dryRun: CLI_BINARY_NAME + " theme push --dry-run lists changed JSON paths and shows whether the baseline is current or a pending save would replay, without writing.",
    retry: "After a lost response, rerun theme push with unchanged files to replay the pending save. "
      + "Already saved returns applied=false. If the files and revision both changed, pull again.",
    recovery: "On theme.concurrent_modification save copies of your edits, run " + CLI_BINARY_NAME
      + " pull, reapply the edits and push again. A server without atomic save returns theme.server_unsupported.",
    footerBoundary:
      "theme push owns header and footer contexts and logo variants. Use footer push for prose, links, layout, logos, images, fade and padding.",
    surfaceContexts:
      "Header, footer, listing card, place card, verdict and Save contexts must be declared in both themes. Empty follows the page. Omitted header and footer contexts clear on theme push, and omitted publishing contexts stay. "
      + "Unknown names fail settings.context_unknown. Repoint a surface in the same push when dropping its context to avoid theme.context_in_use. Clear any folder card colors that use it and push the page first (help page generated).",
    footerContentGuard: "theme push --dry-run lists unpushed footerContent differences separately. A live push returns theme.unpushed_footer_content until those edits are saved with footer push or discarded with pull. "
      + "For theme.pull_required about a missing footer baseline, footer push records it while keeping edits. Pull records it and discards edits. "
      + "Every push refuses a workspace with an unsupported manifestVersion: copy your edits, pull again and reapply them. With Design access only, run "
      + CLI_BINARY_NAME + " pull --settings-only in a new folder.",
  };
}
