import { readFileSync } from "node:fs";

import { ARTICLE_APPEARANCE_CONTRACT } from "./article-appearance.js";
import { APPEARANCE_SCALAR_FIELDS } from "./appearance-contract.js";
import { BLOCK_SPACINGS, HEADING_SPACING_FIELDS } from "./block-flow.js";
import { RECIPE_TAGS_BAR_COLOR_TOKENS } from "./brand-color.js";
import { CONTENT_INSET_OPTIONS, CONTENT_WELL_MAX_REM, contentInsetPixels } from "./content-inset.js";
import { projectFooterSettingsForWorkspace } from "./footer-contract.js";
import {
  DEFAULT_RECIPE_JUMP_CONTROL,
  DEFAULT_RECIPE_TAGS_ICON,
  DEFAULT_RECIPE_TAGS_CONTENT,
  RECIPE_TAGS_CONTENT,
  RECIPE_JUMP_CONTROLS,
  RECIPE_TAGS_ICONS,
} from "./recipe-page-options.js";
import {
  SETTINGS_GROUPS,
  SETTINGS_TYPE_BRAND,
  SETTINGS_TYPE_SITE_HEADER,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "./settings-catalog.js";
import { REUSABLE_BLOCKS_FILE, REUSABLE_BLOCK_LIMITS } from "./reusable-blocks.js";
import { projectPulledTheme } from "./theme-projection.js";

/**
 * What every setting the CLI pulls means, which app control it is, and where it
 * renders (TR01222).
 *
 * This is the one owner of that prose. `help settings` prints all of it, `help
 * appearance` prints the entry beside each writable field, and a test fails
 * when a field in `settings-catalog.js` has no entry here, so the help cannot
 * drift behind a new field. Descriptions state current behavior; where the
 * platform's rendering is a known limit, the entry says so plainly.
 */

const BRAND = "Brand & style > Brand";
const HEADER = "Header & navigation";
const FEATURES = "Features";
const RECIPE_TAG_BAR_COLOR_USAGE = "Use a hex or bounded oklch color, or one of " + [...RECIPE_TAGS_BAR_COLOR_TOKENS].join(", ") + ".";

function entry(appLabel, description, renders, defaultValue) {
  return Object.freeze({
    appLabel,
    description,
    renders,
    ...(defaultValue === undefined ? {} : { default: defaultValue }),
  });
}

function readOnlyEntry(appLabel, sourceField, renders) {
  return Object.freeze({
    ...entry(
      appLabel,
      `The delivery URL projected from ${sourceField}.`,
      `${renders} The server fills this read-only URL when the image is ready.`,
    ),
    noDefault: true,
  });
}

const HEADING_BEFORE_DEFAULT = Object.freeze({
  headingStart: "--esp-size-small-to-normal",
  blockSpacing: Object.freeze({ ...BLOCK_SPACINGS }),
  where: "Taproot scales the heading’s start margin for direct h1–h5 children in section content, columns, body and "
    + "introduction slots, recipe stories and legal bodies. The first child of a column, a compact-following "
    + "section or a legal body has zero start margin. A heading after an image banner also has zero start margin.",
  source: "Taproot block flow and blockSpacing",
});

const HEADING_AFTER_DEFAULT = Object.freeze({
  headingEnd: "--esp-size-tiny-to-small",
  paragraphStart: "--esp-type-normal",
  where: "Multiply the following ordinary paragraph’s start margin by blockSpacing. The collapsed gap is the "
    + "larger of that margin and the heading’s end margin.",
  source: "Taproot block flow and esp-root heading margins",
});

function headingSpacingEntry(name) {
  const before = name.endsWith("Before");
  const side = before ? "above" : "below";
  const level = name["headingH".length];
  const titleGap = name === "headingH1SpaceAfter"
    ? " Also sets the gap from article, album, recipe and place review titles to the first metadata row. Empty uses the header gap scaled by Block spacing."
    : "";
  return Object.freeze({
    ...entry(
      `${BRAND} > Heading spacing > Heading ${level} space ${side} (Standard sites only)`,
      `Exact gap ${side} a level ${level} heading in rem. Use a canonical string such as "0" or "2.5". Empty follows Block spacing.`,
      "Between authored headings and eligible in-flow siblings in both color schemes. Published spacing follows the "
        + "rendered heading level. Page preview uses the authored level. Select Taproot styles for the next stage or deploy."
        + titleGap,
    ),
    defaultRendering: before ? HEADING_BEFORE_DEFAULT : HEADING_AFTER_DEFAULT,
  });
}

/** Both schemes' image fields share a sentence shape. */
const LOGO_RENDERS = "The brand slot of the header, at the height brandLogoSize sets, and the footer's brand once the "
  + "footer is enabled with its brand on. On a standard site a scheme with no logo of its own uses the other "
  + "scheme's, and a site with no logo shows its brand text alone. On a profile site an unset light logo is the "
  + "Taproot logo and an unset dark logo is the light one. Assign the highest-resolution file you have: the "
  + "platform keeps one normalized master and serves resized WebP renditions, so an @2x suffix is only a filename "
  + "and a second, smaller copy is never needed.";

/** The canvas image's rendering limits, stated once for both schemes. */
const CANVAS_RENDERS = "Only the empty side margins of a page, the left and right canvas columns of the page "
  + "shell, never behind the content. The browser's default background rules apply, so the image tiles at its natural "
  + "pixel size from the top-left of each margin; nothing resizes it to the margin, and the file delivered is the "
  + "largest rendition (a WebP up to 2000 px wide). A standard site's pages have margins 0 px wide at every "
  + "viewport, so the canvas image does not appear on Standard sites. Use pageBackgroundImage to paint behind "
  + "the main content.";

const OPACITY_RENDERS = "Sets the opacity of the canvas image layer in the same side margins; it applies only while a "
  + "canvas image is set.";

const COMPACT_LOGO_RENDERS =
  "When the header starts shrinking: this scheme's ready compact logo, then the other compact scheme, then the regular logo. "
  + "Pending or failed compact artwork keeps the regular logo.";

const FAVICON_RENDERS =
  "Linked from the head of every published page as favicon.ico, square PNGs from 16 to 512 px and a 180 px Apple "
  + "touch icon. A site with no favicon still serves /favicon.ico: a neutral mark on a standard site, the Taproot mark on a "
  + "profile site. Use a simplified square mark with a readable silhouette.";

/** The page background image's rendering, stated once for the theme reference, `help settings` and the README. */
export const PAGE_BACKGROUND_IMAGE_RENDERING =
  "One layer across the whole page box, behind the content. The header and "
  + "footer paint their own opaque backgrounds over it, so it shows behind the main content only.";

export const PAGE_BACKGROUND_VERSUS_CANVAS = Object.freeze({
  pageBackground:
    "Page style > Background image is the theme's pageBackgroundImage (with pageBackgroundImageOpacity) in "
    + "settings.lightTheme and settings.darkTheme. " + PAGE_BACKGROUND_IMAGE_RENDERING + " Today its value is a CSS "
    + "url(...) of a delivered image, taken from the src that .taproot-site-media.json records; there is no image-id "
    + "field for it.",
  canvas:
    "Page canvas > Canvas image is lightCanvasImageId and darkCanvasImageId in settings/taproot-styles.json, with "
    + "their opacity fields. " + CANVAS_RENDERS,
  shared:
    "Neither sets a size, repeat or position, so both tile at the image's natural pixel size from the top-left. The "
    + "published site copies the file the URL names into its own assets; it does not resize it.",
});

const ARTICLE_CODE_RENDERS = "Inline code in published article prose in both color schemes.";
const ARTICLE_TITLE_RENDERS = "The published article title in both color schemes.";
const ARTICLE_STYLE_LABEL = "Article appearance (CLI)";

function articleTitleSize(name, description, unit) {
  const { min, max, fallback, decimalPlaces } = ARTICLE_APPEARANCE_CONTRACT[name];
  return entry(ARTICLE_STYLE_LABEL,
    description + ` ${decimalPlaces ? "Decimal" : "Whole-number"} string, ${min}–${max} ${unit}.`
      + (fallback === undefined ? "" : ` Default ${fallback}.`),
    ARTICLE_TITLE_RENDERS);
}

const TAPROOT_STYLES_ENTRIES = {
  articleInlineCodeBackground: entry(ARTICLE_STYLE_LABEL,
    "Choose subtle (a tint from the current scheme's link color), transparent, layer1 or layer2. Empty uses the theme's regular inline code fill.",
    ARTICLE_CODE_RENDERS),
  articleInlineCodePadding: entry(ARTICLE_STYLE_LABEL,
    "Choose none, light (0.05em block and 0.2em inline) or regular (0 block and 0.35em inline). Empty uses regular padding.",
    ARTICLE_CODE_RENDERS),
  articleInlineCodeBorder: entry(ARTICLE_STYLE_LABEL,
    "Choose none, dotted, dashed or solid. Uses the theme border color. Empty follows the shared code border.",
    ARTICLE_CODE_RENDERS),
  articleInlineCodeShadow: entry(ARTICLE_STYLE_LABEL,
    "Choose none or an elevation of 1, 2 or 3. Empty uses the theme's regular inline code shadow.",
    ARTICLE_CODE_RENDERS),
  articleTitleMobileSize: articleTitleSize("articleTitleMobileSize",
    "Title size at 390 CSS pixels and below, capped at the desktop size.", "rem"),
  articleTitleDesktopSize: articleTitleSize("articleTitleDesktopSize",
    "Maximum size. Empty follows the theme’s large type.", "rem"),
  articleTitleDesktopAt: articleTitleSize("articleTitleDesktopAt",
    "Viewport width at which the title reaches its desktop size with a 16px root font. Between 390px and this width the title grows linearly.", "CSS pixels"),

  lightTheme: entry(
    "Brand & style (light scheme)",
    "The complete Espalier theme for the light scheme: colors, fonts, scales and the page background image.",
    "Every published page, in the light scheme. help theme lists the fields.",
  ),
  darkTheme: entry(
    "Brand & style (dark scheme)",
    "The complete Espalier theme for the dark scheme: colors, fonts, scales and the page background image.",
    "Every published page, in the dark scheme. help theme lists the fields.",
  ),
  defaultScheme: entry(
    `${BRAND} > Default scheme`,
    "The color scheme a first-time visitor sees: light, dark, or system to follow the visitor's device.",
    "The starting scheme of every published page. A visitor who uses the theme toggle keeps their own choice.",
  ),
  blockSpacing: entry(
    `${BRAND} > Block spacing`,
    "The space between blocks on every page: compact, standard or roomy. Standard keeps the gap equal to the text "
      + "spacing; compact scales it to three quarters and roomy to one and a half times. Spacer blocks add their "
      + "height on top.",
    "Both color schemes, on every published page. A site shows the change after its next whole-site render, which "
      + "happens when any settings group or navigation is selected for a stage or deploy. Pages copied forward from "
      + "an earlier deploy keep their old spacing until then.",
  ),
  ...Object.fromEntries(HEADING_SPACING_FIELDS.map(name => [name, headingSpacingEntry(name)])),
  contentInset: entry(
    `${BRAND} > Content inset`,
    "The space between the content and the sides of the page. The light theme's spacing scale sets the inset for both color schemes.",
    "Padded free-form bands, structured pages, breadcrumbs, the contained header and the footer share a "
      + `${CONTENT_WELL_MAX_REM}rem well. Wide and centered-brand headers, unpadded bands and surfaced box padding `
      + "keep their own spacing. The managed Docs content grid keeps its own inset. Root and unpadded unsurfaced banner copy aligns with the page. On a Standard site, "
      + "include Taproot styles in the next whole-site deployment.",
  ),
  breadcrumbSeparator: entry(
    `${BRAND} > Breadcrumb separator (Standard sites only)`,
    "The mark between folder crumbs. Use arrow-filled (default), chevron, line-arrow, slash, or none.",
    "Between folder crumbs on published Standard sites when a page has at least two folder ancestors. Applies in both color schemes.",
  ),
  breadcrumbTrailEnd: entry(
    `${BRAND} > Trail end (Standard sites only)`,
    "The mark after the last crumb. Use arrow-down-filled (default), same as the selected separator, or none.",
    "After the last folder crumb on published Standard sites, in both color schemes.",
  ),
  breadcrumbSeparatorArtwork: entry(
    "Breadcrumb artwork (CLI)",
    "A workspace SVG file reference {file, color} or the geometry returned by pull. It replaces the between-crumb preset when present. Empty restores the preset.",
    "Between folder crumbs on Standard sites, and after the last crumb when trail end is same.",
  ),
  breadcrumbTrailEndArtwork: entry(
    "Breadcrumb trail end artwork (CLI)",
    "A separate workspace SVG file reference {file, color} or the geometry returned by pull. Empty restores the trail end preset.",
    "After the last folder crumb on Standard sites, in both color schemes.",
  ),
  lightLogoId: entry(
    `${BRAND} > Logo`,
    "The site-owned image used as the brand logo in the light scheme.",
    LOGO_RENDERS,
  ),
  lightLogoUrl: readOnlyEntry(`${BRAND} > Logo`, "lightLogoId", LOGO_RENDERS),
  darkLogoId: entry(
    `${BRAND} > Logo`,
    "The site-owned image used as the brand logo in the dark scheme.",
    LOGO_RENDERS,
  ),
  darkLogoUrl: readOnlyEntry(`${BRAND} > Logo`, "darkLogoId", LOGO_RENDERS),
  lightCompactLogoId: entry(
    `${HEADER} > Compact logo`,
    "Optional site-owned light-scheme logo for a Fixed header above 1.0. Hidden controls retain saved choices.",
    COMPACT_LOGO_RENDERS,
  ),
  lightCompactLogoUrl: readOnlyEntry(`${HEADER} > Compact logo`, "lightCompactLogoId", COMPACT_LOGO_RENDERS),
  darkCompactLogoId: entry(
    `${HEADER} > Compact logo`,
    "Optional site-owned dark-scheme logo for a Fixed header above 1.0. Hidden controls retain saved choices.",
    COMPACT_LOGO_RENDERS,
  ),
  darkCompactLogoUrl: readOnlyEntry(`${HEADER} > Compact logo`, "darkCompactLogoId", COMPACT_LOGO_RENDERS),
  lightCanvasImageId: entry(
    "Brand & style > Page canvas > Canvas image",
    "The site-owned image painted in the side margins of a page in the light scheme.",
    CANVAS_RENDERS,
  ),
  lightCanvasImageUrl: readOnlyEntry(
    "Brand & style > Page canvas > Canvas image",
    "lightCanvasImageId",
    CANVAS_RENDERS,
  ),
  darkCanvasImageId: entry(
    "Brand & style > Page canvas > Canvas image",
    "The site-owned image painted in the side margins of a page in the dark scheme.",
    CANVAS_RENDERS,
  ),
  darkCanvasImageUrl: readOnlyEntry(
    "Brand & style > Page canvas > Canvas image",
    "darkCanvasImageId",
    CANVAS_RENDERS,
  ),
  lightCanvasImageOpacity: entry(
    "Brand & style > Page canvas > Canvas image",
    "How strongly the light canvas image shows, from 0 (invisible) to 1 (fully opaque).",
    OPACITY_RENDERS,
  ),
  darkCanvasImageOpacity: entry(
    "Brand & style > Page canvas > Canvas image",
    "How strongly the dark canvas image shows, from 0 (invisible) to 1 (fully opaque).",
    OPACITY_RENDERS,
  ),
};

const BRAND_ENTRIES = {
  faviconId: entry(
    `${BRAND} > Favicon`,
    "The square site-owned image the platform turns into the site's icon set.",
    FAVICON_RENDERS,
  ),
  faviconUrl: readOnlyEntry(
    `${BRAND} > Favicon`,
    "faviconId",
    "Supplies the single icon link in the published page head when the generated icon set is unavailable.",
  ),
};

const HEADER_ENTRIES = {
  logoVariant: entry(
    `${HEADER} > Logo`,
    "Which artwork the header uses: empty matches the color scheme, light chooses light-background artwork, and dark chooses dark-background artwork.",
    "The header's regular and eligible compact logos; footer and legal PDF choices remain independent.",
  ),
  context: entry(
    `${HEADER} > Colors`,
    "The header's theme context, declared by both schemes; empty uses the page colors.",
    "Everything in the header, including navigation and its drawer.",
  ),
  headerLayout: entry(
    `${HEADER} > Layout`,
    "How the brand, menu and buttons are arranged: standard (one row), centered-brand, minimal (the menu stays in "
      + "the drawer) or centered-menu (brand at the start, buttons at the end, menu centered).",
    "The header at the top of every published page.",
  ),
  headerWidth: entry(
    `${HEADER} > Width`,
    "contained keeps the brand and buttons at the page content edges; wide moves them to the viewport edges.",
    "The header bar's content. Its background spans the viewport either way.",
  ),
  navDrawerStyle: entry(
    `${HEADER} > Mobile menu`,
    "How the navigation opens when it does not fit inline: full-screen over the whole viewport (the default) or as a "
      + "side panel.",
    "The drawer opened by the header's burger button, on narrow screens and wherever the menu is drawer-only.",
  ),
  navDrawerTransition: entry(
    `${HEADER} > Menu transition`,
    "How the full-screen drawer appears: fade, slide-down, slide-up, slide-left or slide-right.",
    "Applies only while navDrawerStyle is full-screen.",
  ),
  brandText: entry(
    `${BRAND} > Brand text`,
    "The site name printed in the header brand.",
    "The header, beside or instead of the logo, when showBrandText is on, and the footer's brand once the footer is "
      + "enabled.",
  ),
  showBrandText: entry(
    `${HEADER} > Brand text`,
    "Whether brandText is printed in the header.",
    "The header brand.",
  ),
  logoAlt: entry(
    `${BRAND} > Logo alternative text`,
    "The alternative text of the header logo image, read aloud and shown if the image fails.",
    "The header logo and the footer's brand logo.",
  ),
  brandColor: entry(
    `${BRAND} > Brand color`,
    "The color of the brand text in both schemes, as a theme token or a custom color. Empty uses the header default.",
    "The header brand text and the footer's brand text. lightBrandColor or darkBrandColor overrides it for one scheme.",
  ),
  lightBrandColor: entry(
    `${BRAND} > Brand color`,
    "The brand text color in the light scheme. Empty falls back to brandColor, then to darkBrandColor.",
    "The header and footer brand text in the light scheme.",
  ),
  darkBrandColor: entry(
    `${BRAND} > Brand color`,
    "The brand text color in the dark scheme. Empty falls back to brandColor, then to the light color.",
    "The header and footer brand text in the dark scheme.",
  ),
  navMenuDisplay: entry(
    `${HEADER} > Navigation`,
    "auto shows the menu inline when it fits and falls back to the drawer; drawer always uses the burger and drawer.",
    "The header menu.",
  ),
  headerPosition: entry(
    `${HEADER} > Position`,
    "normal scrolls away with the page; sticky stays at the top once reached; fixed stays at the viewport top with page space reserved.",
    "The header at the top of every published page.",
  ),
  headerHeightMultiplier: entry(
    `${HEADER} > Header height`,
    "A string such as \"1.8\", from \"1.0\" through \"5.0\" in 0.1 steps. Omit it for standard 1.0; integers normalize to one decimal digit.",
    "The primary header bar; extra menu rows and controls keep their size. Fixed headers above 1.0 shrink with scroll distance from the first scroll movement until reaching the minimum header height (1.0 by default); Normal and Sticky retain their height.",
  ),
  headerMinHeightMultiplier: entry(
    `${HEADER} > Minimum header height`,
    "An optional string from \"1.0\" through \"5.0\" in 0.1 steps, using the same units as headerHeightMultiplier. Omit it for 1.0.",
    "The final Fixed header height. For example, expanded 3.8 and minimum 1.9 shrink from 3.8× to 1.9×. The effective minimum is capped at the expanded height; the saved value is retained. Normal and Sticky ignore it.",
  ),
  showThemeToggle: entry(
    `${HEADER} > Theme toggle`,
    "Whether visitors get a light/dark toggle in the header.",
    "The header buttons.",
  ),
  brandLogoSize: entry(
    `${HEADER} > Logo size`,
    "How tall the header logo is: standard (0.72 of the header height), large (0.85) or full (the whole header height).",
    "The header logo.",
  ),
  brandHoverGrow: entry(
    `${HEADER} > Hover emphasis`,
    "Whether the header brand grows slightly while the pointer is over it.",
    "The header brand.",
  ),
};

const PREFERENCES_ENTRIES = {
  commentsMode: entry(
    `${FEATURES} > Comments`,
    "Who may comment on articles, recipes, place reviews and albums, and whether a comment needs approval. pull records the enum member name, such as SITE_COMMENTS_MODE_AUTHENTICATED.",
    "The comments section under those pages.",
    "SITE_COMMENTS_MODE_AUTHENTICATED",
  ),
  tiptapImagePlacement: entry(
    `${FEATURES} > Image placement`,
    "The site's default placement for images in a page body: left, left-text-right, center, right or right-text-left.",
    "Images in page bodies.",
    "left",
  ),
  timeZone: entry(
    `${FEATURES} > Time zone`,
    "The site's IANA time zone, which decides what \"today\" means for relative date limits on forms.",
    "Form date pickers and the check at submit. A change applies after a deployment.",
    "UTC",
  ),
  allowSearch: entry(
    `${FEATURES} > Search`,
    "Whether the published site offers site search.",
    "The header search button. A change applies after a deployment.",
    false,
  ),
  showFollowButton: entry(
    `${FEATURES} > Follow button`,
    "Whether pages show a Follow button. Readers need a Taproot account to follow an author, so leave it off until "
      + "reader sign-up is available.",
    "The byline of article, album, recipe and place-review pages and the profile home. A change applies after a "
      + "deployment.",
    false,
  ),
  codeCopyEnabled: entry(
    "Settings > Footer > Publishing preferences > Code copy",
    "Whether readers can copy the text of a preformatted code block with one button.",
    "Published pages on Standard sites, including member-only content after unlock. A change applies after deployment.",
  ),
  albumSeamless: entry(
    `${FEATURES} > Album layout`,
    "Whether album images sit edge to edge (seamless) by default. An album can set its own seamless value.",
    "Album pages.",
    false,
  ),
  hideLightboxComments: entry(
    `${FEATURES} > Comments in the lightbox`,
    "True hides comments inside the image lightbox; the app shows this as a switch that reads the other way round.",
    "The image lightbox.",
    false,
  ),
  analyticsConsentPrompt: entry(
    `${FEATURES} > Ask readers before counting visits`,
    "Whether published pages ask readers to accept one short-lived cookie before Taproot counts their visits. Off, "
      + "the cookie is set without asking; on, readers who decline or ignore the prompt are counted by the estimate "
      + "only.",
    "Every page of a published Standard site, as a small prompt at the bottom of the screen. A change applies after "
      + "a deployment.",
    false,
  ),
  formBoxBackground: entry(
    `${FEATURES} > Form appearance > Background`,
    "Whether embedded forms have a box background by default. A form's presentation.background overrides this choice.",
    "Embedded forms, including validation and confirmation. A change applies after deployment.",
    true,
  ),
  formBoxBorder: entry(
    `${FEATURES} > Form appearance > Border`,
    "Whether embedded forms have a border by default. A form's presentation.border overrides this choice.",
    "Embedded forms. Independent of background and shadow; applies after deployment.",
    false,
  ),
  formBoxShadow: entry(
    `${FEATURES} > Form appearance > Shadow`,
    "Whether embedded forms have a shadow by default. A form's presentation.shadow overrides this choice.",
    "Embedded forms. Independent of background and border; applies after deployment.",
    true,
  ),
  tiptapImageMaxHeightVh: entry(
    `${FEATURES} > Image height`,
    "The tallest an image in a page body may be, in screen-height units (vh: 45, 60, 75 or 90). An image's own "
      + "maxHeight overrides it; a bare percentage there (\"50%\") also means that share of the screen height, "
      + "and a percentage inside calc() is ignored.",
    "Images in page bodies.",
    60,
  ),
  tiptapImageMaxImagesPerRow: entry(
    `${FEATURES} > Consecutive images per row`,
    "How many consecutive images in a page body share a row: 1, 2 or 3.",
    "Images in page bodies.",
    2,
  ),
  tiptapImageBorderWidth: entry(
    `${FEATURES} > Image border width`,
    "The border around images in a page body in pixels, from 0 (no border) to 20.",
    "Images in page bodies.",
    2,
  ),
  albumBorderWidth: entry(
    `${FEATURES} > Album border width`,
    "The default border around album images in pixels, from 0 to 20. An album can set its own borderWidth.",
    "Album pages.",
    0,
  ),
  albumMaxImagesPerRow: entry(
    `${FEATURES} > Maximum images per album row`,
    "The most images an album shows side by side in one row, from 1 to 5.",
    "Album pages.",
    2,
  ),
  albumMaxRowHeightVh: entry(
    `${FEATURES} > Album maximum row height`,
    "The tallest an album row may be, in screen-height units (vh, 1 to 100). A partial last row stays no "
      + "taller than the rows before it.",
    "Album pages.",
    90,
  ),
  recipeJumpControl: entry(
    `${FEATURES} > Recipe pages > Show "Jump to recipe"`,
    `Choose ${RECIPE_JUMP_CONTROLS.join(", ")}. An empty value resets this setting to ${DEFAULT_RECIPE_JUMP_CONTROL}.`,
    "In the byline after the date on public recipe pages. The link or compact button leads to #recipe. Applies after deployment.",
  ),
  recipeTagsIcon: entry(
    `${FEATURES} > Recipe pages > Tag icon`,
    `Choose ${RECIPE_TAGS_ICONS.join(", ")}. An empty value resets this setting to ${DEFAULT_RECIPE_TAGS_ICON}.`,
    "Beside the recipe card's tags. Choose none to show the tags on their own. Applies after deployment.",
  ),
  recipeTagsContent: entry(
    `${FEATURES} > Recipe pages > Recipe tag bar contents`,
    `Choose ${RECIPE_TAGS_CONTENT.join(", ")}. The default is ${DEFAULT_RECIPE_TAGS_CONTENT} and applies independently of pageTagBadges. `
      + "Both shows authored tags first and adds category, cuisine and method once each, ignoring case. "
      + "A shared name retains its authored badge and link. Set tagDestinations for that label.",
    "At the card's bottom on published recipes. An empty bar is omitted. Category, cuisine and method still appear in structured data.",
  ),
  recipeMetadataDestinations: entry(
    "Recipe metadata destinations",
    'Map metadata values to page resource IDs from pull, for example {"Soup":"<resourceId>"}. Values normalize to slugs. '
      + "A mapping overrides a matching site tag's destination for metadata badges. Without a map entry, a matching site tag provides its destination, even if unassigned. "
      + "Use {} to clear the map or omit it to preserve it. Save with theme push using Design permission (site.theme.manage).",
    "Metadata badges link when the destination is public and stays on the site. A missing destination leaves the badge plain.",
  ),
  recipeTagsBarBackground: entry(
    "Recipe tag bar fill",
    RECIPE_TAG_BAR_COLOR_USAGE + " Empty uses --esp-color-layer-3. Theme colors follow the scheme.",
    "The card's full-width bottom tag bar.",
  ),
  recipeTagsBarBorderColor: entry(
    "Recipe tag bar border",
    RECIPE_TAG_BAR_COLOR_USAGE + " Empty uses --esp-color-border.",
    "The dotted line at the top of the recipe card tag bar.",
  ),
  recipeTagsBarColor: entry(
    "Recipe tag bar ink",
    RECIPE_TAG_BAR_COLOR_USAGE + " Empty uses --esp-color-text. Validation warns below 3:1 against the bar fill in either color scheme. Set badge ink in help theme.",
    "The recipe tag bar's decorative icon.",
  ),
  listingCardInteraction: entry(
    `${FEATURES} > Listing cards > Card interaction`,
    "Choose grow, lift, press or none. An empty value resets this setting to grow.",
    "How a card answers a pointer in folder indexes and the archive, and in any Latest Posts list that leaves its own interaction out. Applies after deployment.",
  ),
  listingCardBorderWidth: entry(
    `${FEATURES} > Listing cards > Card border width`,
    "A whole number of pixels from 0 through 20; 0 draws no border. An empty string resets it to 1. Leave the field out to keep the site's value.",
    "The line around each card in folder indexes and the archive, and in any Latest Posts list that leaves its own borderWidth out. Applies after deployment.",
  ),
  listingCardContext: entry(
    `${FEATURES} > Listing cards > Card colors`,
    "Name a context declared by both lightTheme and darkTheme, or leave it empty to follow the page. Leave the field out to keep the site's value. "
      + "A context that no longer exists in both themes fails settings.context_unknown, and dropping one the listing cards still use fails theme.context_in_use. "
      + "A profile site renders in its owner's own theme, so it accepts only an empty value.",
    "The card fill, border and shadow colors of every generated listing and every Latest Posts list. Define a context whose border and shadow roles differ from the page to give cards their own. Applies after deployment.",
  ),
  tagDestinations: entry(
    "Tag destinations",
    "Map authored tag names to page resource IDs from pull. Names are case-insensitive and pull writes canonical slugs. "
      + "Use an existing site tag, even if it is not assigned to any page yet. Use {} to clear the map or omit the field to preserve it. "
      + "Save with theme push (Design permission, site.theme.manage). Validate and preview with theme push --dry-run.",
    "Published authored badges link to the destination's current public path. A missing, draft or members-only destination leaves "
      + "the badge plain. Matching values can also use the destination in a recipe tag bar. See help appearance.",
  ),
  pageTagBadges: entry(
    "Settings > Features > Tag badges",
    "Choose none, page or page-and-cards for headers and listing cards. Defaults to none. Recipe tag bars follow recipeTagsContent independently.",
    "Standard-site article, recipe, album and place review headers. Page-and-cards also adds badges to folder and Latest Posts cards. "
      + "Badges sort alphabetically, ignoring case.",
  ),
  footerSettings: entry(
    "Footer",
    "The whole footer: link columns, aside and bottom text, brand, feature image, theme context and per-scheme background art.",
    "The footer of every published page, but only once footerSettings.enabled is true. help footer has the closed "
      + "schema.",
  ),
};

export const SETTING_FIELD_REFERENCE = Object.freeze({
  [SETTINGS_TYPE_TAPROOT_STYLES]: Object.freeze(TAPROOT_STYLES_ENTRIES),
  [SETTINGS_TYPE_BRAND]: Object.freeze(BRAND_ENTRIES),
  [SETTINGS_TYPE_SITE_HEADER]: Object.freeze(HEADER_ENTRIES),
  [SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES]: Object.freeze(PREFERENCES_ENTRIES),
});

const SCALARS_BY_KEY = new Map(
  APPEARANCE_SCALAR_FIELDS.map((field) => [`${field.settingsType}:${field.name}`, field]),
);
const THEME_SCHEMES = new Map([["lightTheme", "light"], ["darkTheme", "dark"]]);
let seededThemeArtifact;

/** The description, app control and rendering note for one catalog field, for the references that list it. */
export function describeSettingField(settingsType, name) {
  const known = SETTING_FIELD_REFERENCE[settingsType]?.[name];
  if (known === undefined) throw new TypeError(`No setting reference for ${settingsType} ${name}.`);
  const scalar = SCALARS_BY_KEY.get(`${settingsType}:${name}`);
  if (scalar?.name === "contentInset") {
    const viewportWidths = [375, 1280];
    return {
      ...known,
      default: scalar.default,
      referenceRootPixels: 16,
      viewportWidths,
      sizes: CONTENT_INSET_OPTIONS.map(value => ({
        value,
        pixels: viewportWidths.map(width => Number(contentInsetPixels("", value, width).toFixed(2))),
      })),
    };
  }
  if (scalar) return { ...known, default: scalar.default };
  const scheme = THEME_SCHEMES.get(name);
  if (scheme) {
    seededThemeArtifact ??= JSON.parse(readFileSync(new URL("../test/fixtures/default-site-theme.json", import.meta.url), "utf8"));
    return { ...known, default: projectPulledTheme(seededThemeArtifact[scheme].theme, scheme) };
  }
  if (name === "footerSettings") return { ...known, default: projectFooterSettingsForWorkspace({}) };
  return known;
}

/** How the CLI changes a field: the verb that writes it, or that it is read-only here. */
function writeVerb(group, field) {
  if (field.wireType === "theme" || SCALARS_BY_KEY.has(`${group.settingsType}:${field.name}`)) return "theme push";
  if (field.name === "footerSettings") {
    return "footer push (content); theme push (context and logoVariant)";
  }
  if (field.name.endsWith("Url")) return "read-only projection of the matching id; never authored";
  return "read-only: pull records it, change it in the app";
}

/**
 * App controls that save into lightTheme and darkTheme rather than a field of
 * their own, so a lookup by label still finds a path. Both schemes carry each
 * field; the app edits the scheme it is showing.
 */
export const THEME_CONTROLS = Object.freeze([
  Object.freeze({
    appLabel: "Brand & style > Color harmony (and its hue and chroma controls)",
    fields: Object.freeze(["seedColor", "angles", "variantChroma"]),
  }),
  Object.freeze({
    appLabel: "Brand & style > Semantic color mappings > Color source",
    fields: Object.freeze(["semanticMappings"]),
  }),
  Object.freeze({
    appLabel: "Brand & style > Page style > Background image",
    fields: Object.freeze(["pageBackgroundImage", "pageBackgroundImageOpacity"]),
    renders: PAGE_BACKGROUND_IMAGE_RENDERING,
  }),
  Object.freeze({
    appLabel: "Brand & style > Brand > Brand font and Brand weight",
    fields: Object.freeze(["fontBrand", "fontWeightBrand"]),
  }),
  Object.freeze({
    appLabel: "Brand & style > Brand > Menu font and Menu weight",
    fields: Object.freeze(["fontMenu", "fontWeightMenu"]),
  }),
  Object.freeze({
    appLabel: "Brand & style > Typography > Headings and Headings weight",
    fields: Object.freeze(["fontHeadings", "fontWeightHeadings"]),
  }),
  Object.freeze({
    appLabel: "Brand & style > Typography > Body and Body weight",
    fields: Object.freeze(["fontBody", "fontWeightBody"]),
  }),
  Object.freeze({
    appLabel: "Brand & style > Typography > Monospace and Monospace weight",
    fields: Object.freeze(["fontMonospace", "fontWeightMonospace"]),
  }),
]);

/** The reference `help settings` prints: every catalog field with its meaning, app control and write path. */
export function getSettingsReference() {
  return {
    title: "Site settings: what each field is, which app control it is, and where it renders",
    referenceKind: "settings",
    usage: "pull | theme push | footer push",
    groups: SETTINGS_GROUPS.map((group) => ({
      file: `settings/${group.file}`,
      fields: group.fields.map((field) => ({
        path: `settings.${field.name}`,
        wireType: field.wireType,
        ...describeSettingField(group.settingsType, field.name),
        write: writeVerb(group, field),
      })),
    })),
    themeControls: THEME_CONTROLS.map((control) => ({
      ...control,
      file: "settings/taproot-styles.json",
      paths: ["settings.lightTheme", "settings.darkTheme"],
    })),
    pageBackgroundVersusCanvas: PAGE_BACKGROUND_VERSUS_CANVAS,
    reusableBlocks: {
      file: REUSABLE_BLOCKS_FILE,
      surface: "standard",
      pull: "pull --settings-only",
      push: "theme push",
      limits: REUSABLE_BLOCK_LIMITS,
      document: {
        blocks: [
          { key: "read-the-guide", name: "Read the guide", type: "cta", data: { heading: "Read the guide", buttonText: "Read it", buttonUrl: "/guide/" } },
          { key: "newsletter", name: "Newsletter", type: "form", data: { formKey: "email-signup", layout: "compact" } },
        ],
      },
      cta: "Use the inline CTA fields from help component cta. Use pageResourceId in place of buttonUrl for an existing page by resource ID.",
      form: "Use formKey from the Design form options. layout is optional; compact requires an eligible newsletter form.",
      presence: "An absent file preserves definitions. A present file replaces the entire list. An empty blocks array requests to clear the list, subject to removal checks.",
      evidence: "theme push --dry-run previews removals. After a complete pull, validate checks workspace placements. The real write also checks saved pages and retained releases. For current page references it reports ReusableBlockDefinitions.<key>.pages. A selected-release check needs the theme and page inventory for that release.",
    },
  };
}

export function formatReferenceDefault(field) {
  if (field.noDefault) return "no default";
  if (!Object.hasOwn(field, "default")) return "";
  const scheme = THEME_SCHEMES.get(field.path?.slice("settings.".length));
  return scheme
    ? `default seeded ${scheme} theme (see --json for the complete value)`
    : `default ${JSON.stringify(field.default)}`;
}

export function formatDefaultRendering({ defaultRendering }) {
  if (defaultRendering === undefined) return "";
  const { where, source, ...values } = defaultRendering;
  const tokens = Object.entries(values).map(([name, value]) =>
    `${name} ${typeof value === "string" ? value : JSON.stringify(value)}`
  );
  return `Default rendering when empty — ${tokens.join(", ")}. ${where} From ${source}.`;
}

export function formatSettingSizes(field) {
  if (!field.sizes) return "";
  const widths = field.viewportWidths.map(width => `${width}px`).join(" and ");
  const options = field.sizes.map(({ value, pixels }) => `${value} ${pixels.join(" / ")}px`).join(", ");
  return `\n    Default theme at ${widths} (with a ${field.referenceRootPixels}px root): ${options}.`;
}

export function formatSettingsReference(reference) {
  const groups = reference.groups.map((group) =>
    `${group.file}\n${
      group.fields.map((field) =>
        `  ${field.path}  (${field.wireType}; ${field.write}; ${formatReferenceDefault(field)})\n`
        + `    app: ${field.appLabel}\n    ${field.description}\n    renders: ${field.renders}`
        + (field.defaultRendering === undefined ? "" : `\n    ${formatDefaultRendering(field)}`)
        + formatSettingSizes(field)
      ).join("\n")
    }`
  ).join("\n\n");
  const controls = reference.themeControls.map((control) =>
    `  ${control.appLabel}\n    ${control.file} :: ${control.paths.join(" and ")} :: ${control.fields.join(", ")}${
      control.renders === undefined ? "" : `\n    renders: ${control.renders}`
    }`
  ).join("\n");
  const contrast = reference.pageBackgroundVersusCanvas;
  const blocks = reference.reusableBlocks;
  return `${reference.title}\nUsage: ${reference.usage}\n\n${blocks.file} (Standard sites)\n  Pull with '${blocks.pull}' and send changes with '${blocks.push}'.\n  ${blocks.cta}\n  ${blocks.form}\n  ${blocks.presence}\n  ${blocks.evidence}\n\nPage background image versus canvas image:\n  - ${contrast.pageBackground}\n  - ${contrast.canvas}\n  - ${contrast.shared}\n\nApp controls stored inside the theme (help theme describes each field):\n${controls}\n\n${groups}\n`;
}
