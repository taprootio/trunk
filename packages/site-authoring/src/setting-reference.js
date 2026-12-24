import { readFileSync } from "node:fs";

import { ARTICLE_APPEARANCE_CONTRACT } from "./_shared/article-appearance.js";
import {
  ARTWORK_LIBRARY_MAX_BYTES, ARTWORK_LIBRARY_MAX_ENTRIES, ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME, ARTWORK_NAME,
} from "./_shared/artwork.js";
import {
  SURFACE_BLENDS, SURFACE_BORDERS, SURFACE_COMPONENTS, SURFACE_MAP_LIMIT, SURFACE_POSITIONS, SURFACE_SHADOWS,
  SURFACE_SIDES, SURFACE_STYLES_MAX_BYTES, SURFACE_TYPES,
} from "./_shared/surface-styles.js";
import { CODE_LANGUAGES } from "./_shared/code-languages.js";
import { CLI_BINARY_NAME, LIMITS } from "./constants.js";
import { FORM_KEY_MAXIMUM_LENGTH, FORM_KEY_PATTERN } from "./forms-contract.js";
import { APPEARANCE_SCALAR_FIELDS } from "./appearance-contract.js";
import { BLOCK_SPACINGS, HEADING_SPACING_FIELDS } from "./_shared/block-flow.js";
import { CONTENT_INSET_OPTIONS, CONTENT_WELL_MAX_REM, contentInsetPixels } from "./_shared/content-inset.js";
import { projectFooterSettingsForWorkspace } from "./footer-contract.js";
import {
  DEFAULT_RECIPE_JUMP_CONTROL,
  DEFAULT_RECIPE_TAGS_ICON,
  DEFAULT_RECIPE_TAGS_CONTENT,
  RECIPE_TAGS_CONTENT,
  RECIPE_JUMP_CONTROLS,
  RECIPE_TAGS_ICONS,
} from "./_shared/recipe-page-options.js";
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

/** Each language highlighted in code blocks, with the other names an author can write for it. */
export const CODE_LANGUAGE_NAMES = CODE_LANGUAGES
  .map(({ id, aliases }) => aliases.length === 0 ? id : `${id} (${aliases.join(", ")})`)
  .join(", ");

const BRAND = "Brand & style > Brand";
const BRAND_STYLE = "Brand & style";
const HEADER = "Header & navigation";
const FEATURES = "Features";
const RECIPE_TAG_BAR_COLOR_USAGE = "Use a hex or bounded oklch color, or one of the --esp-color-* tokens in allowedTokens.";

function entry(appLabel, description, renders, defaultValue) {
  return Object.freeze({
    appLabel,
    description,
    renders,
    ...(defaultValue === undefined ? {} : { default: defaultValue }),
  });
}

function readOnlyEntry(appLabel, sourceField, renders = `Renders as ${sourceField} does.`) {
  return Object.freeze({
    ...entry(
      appLabel,
      `Delivery URL projected from ${sourceField}.`,
      `${renders} The server fills this read-only URL once ready.`,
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

/** The two default renderings the eight heading spacing fields share, by the name help appearance gives them. */
export const HEADING_SPACING_DEFAULTS = Object.freeze({
  headingSpaceBefore: HEADING_BEFORE_DEFAULT,
  headingSpaceAfter: HEADING_AFTER_DEFAULT,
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
      `Gap ${side} level ${level}, in rem. Empty follows Block spacing.`,
      "Published spacing follows the rendered heading level." + titleGap,
    ),
    defaultRendering: before ? HEADING_BEFORE_DEFAULT : HEADING_AFTER_DEFAULT,
  });
}

/** Both schemes' image fields share a sentence shape. */
const LOGO_RENDERS = "Header and enabled footer brand, sized by brandLogoSize. See the logo contract in help appearance.";

const CANVAS_RENDERS = "Side gutters. Standard sites need a page sheet. See help settings.";
const CANVAS_IMAGE_RENDERING = "The image shows in the gutters and tiles at its natural "
  + "pixel size from the top-left of each margin; nothing resizes it, and the file delivered is the largest rendition "
  + "(a WebP up to 2000 px wide). A Standard site's pages have no side margins, so it does not appear there unless a "
  + "page sheet is set, then in its gutters. Use pageBackgroundImage to paint behind the main content.";

const OPACITY_RENDERS = "Sets the opacity of the canvas image layer in the same side margins; it applies only while a "
  + "canvas image is set.";

const COMPACT_LOGO_RENDERS =
  "When the header starts shrinking: this scheme's ready compact logo, then the other compact scheme, then the regular logo. "
  + "Pending or failed compact artwork keeps the regular logo.";

const FAVICON_RENDERS =
  "Linked from the head of every published page as favicon.ico, square PNGs from 16 to 512 px and a 180 px Apple "
  + "touch icon. Taproot-rendered sites without a custom favicon serve a neutral mark at /favicon.ico. "
  + "Use a simplified square mark with a readable silhouette.";

/** The page background image's rendering, stated once for the theme reference, `help settings` and the README. */
export const PAGE_BACKGROUND_IMAGE_RENDERING =
  "One layer across the whole page box, behind the content. The header and "
  + "footer paint their own opaque backgrounds over it, so it shows behind the main content only.";

/** The page texture's two theme fields (TR01480), described once for `help theme`, `help settings` and the README. */
export const PAGE_TEXTURE_SIZE_HELP =
  "How the page background image is sized: auto (its natural pixel size, the default), cover, contain, or one or two "
  + "non-negative lengths in rem, em, %, vw, vh or px (or auto), such as 12rem or 12rem auto. Write rem: it follows the "
  + "reader's text size, though Espalier also accepts px. A tile needs a delivered image at least twice its drawn "
  + "width, so for a 12 rem tile paste the .taproot-site-media.json urls entry that is 384 px wide or more. Omit the key to "
  + "clear it: an empty string is refused. It does nothing without a pageBackgroundImage.";

export const PAGE_TEXTURE_BLEND_HELP =
  "How the page background image blends with the page color behind it: normal, multiply, screen, overlay or "
  + "soft-light. Use multiply over a light page, and screen or soft-light over a dark one, with the image in its own colors. "
  + "To change content-colored areas as little as possible, or to give the image one tint, prepare a tinted transparent "
  + "image instead. The layer is behind the content and under the header and footer, like the image itself. Omit the key to "
  + "clear it: an empty string is refused. It does nothing without a pageBackgroundImage.";

export const PAGE_BACKGROUND_VERSUS_CANVAS = Object.freeze({
  pageBackground:
    "Page style > Background image is the theme's pageBackgroundImage (with pageBackgroundImageOpacity) in "
    + "settings.lightTheme and settings.darkTheme. " + PAGE_BACKGROUND_IMAGE_RENDERING + " Today its value is a CSS "
    + "url(...) of a delivered image, taken from the src that .taproot-site-media.json records; there is no image-id "
    + "field for it.",
  canvas:
    "Page canvas > Canvas image is lightCanvasImageId and darkCanvasImageId in settings/taproot-styles.json, with "
    + "their opacity fields. " + CANVAS_IMAGE_RENDERING,
  shared:
    "The canvas image sets no size, repeat or position, so it tiles at its natural pixel size from the top-left. The "
    + "page background image tiles the same way unless the theme sets pageBackgroundImageSize, and it may blend with the page "
    + "color through pageBackgroundImageBlendMode (CLI only; the app's control keeps both when it saves). The published "
    + "site copies the file the URL names into its own assets; it does not resize it.",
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

/** The page sheet, corner and divider rules, stated once for `help settings` (TR01475). */
export const PAGE_DECORATION_CONTRACT =
  "Page sheet: pageSheetMaxWidth (rem) turns on one centered sheet around the main content, footer and a header that is not fixed (a fixed "
  + "header stays viewport-wide) from 50em wide; below that the page is full width. Radius, block inset and elevation shape it, and the canvas image shows in "
  + "the gutters beside it. Corner and divider artwork draw an image from the artwork library (artworkLibrary): "
  + "cornerArtwork fills the four corners of article, place review and folder index content, sized by cornerArtworkSize, "
  + "moved by cornerArtworkInset and hidden at 50em and narrower, and horizontalRuleArtwork replaces a rich-text divider's line, which stays a "
  + "separator, arranged by horizontalRuleArrangement (art, between-rules or repeat). "
  + "The page reserves space for the painted corners and clips artwork at the viewport edge. "
  + "Divider rotations for between-rules and repeat are 0 or 180 degrees; opacity and blur apply to the whole divider. "
  + "Without a side length, the rules fill available width. "
  + "Verdict artwork starts with the item nearest the badge and mirrors the group on the end side. At 50em and narrower only "
  + "the first item shows on each side, up to 2rem high. The row can wrap. Tint tokens follow the page, or the card context "
  + "for an in-card verdict. Each item's own context overrides that lookup. placeVerdictContext styles the badge. "
  + "See help artwork for the library, use keys and formats. "
  + "Select Taproot styles for the next deploy.";

const LISTING_CARD_CONTRACT =
  "Card layout and image shape apply site-wide after deployment, including folder indexes, the archive and every Latest Posts list. "
  + "Use below to put titles under busy photos or keep them clear of an arch. Use square for straight corners or arch for rounded top corners. "
  + "Folder collages use the card image shape. Featured images use featuredImageShape. "
  + "If an overlay title is hard to read, check --esp-image-overlay-color. Scope the hero ink to the hero context, "
  + "set the token in the listing card context, or match the Latest Posts block's banner scheme to the ink.";

const PAGE_SHEET_LABEL = `${BRAND_STYLE} > Page sheet`;
const PAGE_SHEET_RENDERS = "Standard site pages from 50em; see help settings.";
const CORNER_RENDERS = "Article, place review and folder index pages above 50em.";
const RULE_RENDERS = "Rich-text dividers; see help settings.";
const PAGE_ARTWORK_RENDERS = "Behind the content of Standard site pages. See help artwork for when layers show.";
const NEEDS_WIDTH = " Needs pageSheetMaxWidth.";

const PAGE_DECORATION_ENTRIES = {
  pageSheetMaxWidth: entry(PAGE_SHEET_LABEL,
    "Width in rem, 30 to 100. Empty means full width.", PAGE_SHEET_RENDERS),
  pageSheetRadius: entry(PAGE_SHEET_LABEL,
    "Radius in rem, 0 to 4. Empty uses the theme's." + NEEDS_WIDTH, PAGE_SHEET_RENDERS),
  pageSheetBlockInset: entry(PAGE_SHEET_LABEL,
    "Canvas above and below, rem, 0 to 6." + NEEDS_WIDTH, PAGE_SHEET_RENDERS),
  pageSheetElevation: entry(PAGE_SHEET_LABEL,
    "Shadow: none, 1, 2 or 3." + NEEDS_WIDTH, PAGE_SHEET_RENDERS),
  cornerArtwork: entry("Corner artwork (CLI)",
    'Artwork use such as {"art":"ornament"}. Empty hides it. See help artwork.', CORNER_RENDERS),
  cornerArtworkSize: entry("Corner artwork (CLI)", "Size in rem, 1 to 12. Empty means 4.", CORNER_RENDERS),
  cornerArtworkInset: entry("Corner artwork (CLI)",
    "Rem in from the content edge, -4 to 4; negative bleeds past it. Empty means 0.", "As cornerArtwork."),
  horizontalRuleArtwork: entry("Divider artwork (CLI)",
    "Artwork use without a context. Empty keeps the line. See help artwork.", RULE_RENDERS),
  horizontalRuleArrangement: entry("Divider artwork (CLI)",
    "art (default), between-rules or repeat. See help artwork.", "As horizontalRuleArtwork."),
  horizontalRuleArtworkSize: entry("Divider artwork (CLI)",
    "Block size in rem, 0.5 to 6. Empty means 2.", "As horizontalRuleArtwork."),
  horizontalRuleLength: entry("Divider artwork (CLI)",
    "Side rule cap in between-rules, 1–40rem. Empty fills the width.", "As horizontalRuleArtwork."),
  pageArtwork: entry("Page artwork (CLI)",
    "{ items, depths, seed } for up to 32 layers. See help artwork.", PAGE_ARTWORK_RENDERS),
  featuredImageShape: entry(`${BRAND_STYLE} > Featured image shape`,
    "theme leaves it alone, square removes its rounding, arch rounds its top.",
    "The featured image of a page. Listing cards are separate: set listingCardImageShape for their images."),
};

const READING_LAYOUT_LABEL = `${BRAND_STYLE} > Reading layout`;
const READING_LAYOUT_RENDERS = "Article prose, album introductions and place reviews on Standard sites.";
const { min: readingMin, max: readingMax, step: readingStep } = ARTICLE_APPEARANCE_CONTRACT.readingWidth;

const TAPROOT_STYLES_ENTRIES = {
  ...PAGE_DECORATION_ENTRIES,
  readingWidth: entry(READING_LAYOUT_LABEL,
    `Width as a string from ${readingMin} to ${readingMax} in ${readingStep} rem steps. Empty uses the existing well.`,
    "Article prose, album introductions, place reviews, generated page titles, breadcrumb trails and introductions, and exposed single-column free-form text on Standard sites."),
  readingMediaWidth: entry(READING_LAYOUT_LABEL,
    "Choose text (the prose), wide (the page well) or bleed (viewport edges, including on a page with a sheet). Empty uses wide.",
    READING_LAYOUT_RENDERS),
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
  breadcrumbWidth: entry(
    `${BRAND} > Breadcrumb width`,
    "Choose well (default) or reading on article-style pages. On generated pages, a configured reading width aligns the trail with the title.",
    "The breadcrumb trail on published Standard sites.",
  ),
  breadcrumbAlignment: entry(
    `${BRAND} > Breadcrumb alignment`,
    "Choose start (default), center or end. The trail aligns within its chosen width.",
    "The breadcrumb trail on published Standard sites.",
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
  artworkLibrary: entry(
    "Artwork library (CLI)",
    `Up to ${ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME} images per scheme, ${ARTWORK_LIBRARY_MAX_ENTRIES} total. SVG, PNG or WebP. Tiles require PNG or WebP. Empty clears. See help artwork.`,
    "Nowhere on its own: each slot that uses an entry draws it. Applies after deployment.",
  ),
  placeVerdictArtwork: entry(
    "Place verdict artwork (CLI)",
    "{ items: [use, use?], size } sets a default height. Each item can override it with its own size. Both take 1–6rem. "
    + "Empty hides it. See help artwork.",
    "Mirrored on both sides of the place verdict after deployment.",
  ),
  surfaceStyles: entry(
    `${BRAND_STYLE} > Surfaces`,
    "Standard sites. An object replaces the whole setting. Omit to keep, {} to clear. See help settings surfaces.",
    "Design manages presets. Page editors set .pm.json attrs.surfaceStyle over reusable keys and site defaults field by field. Use none to opt out.",
  ),
  footerArtwork: entry(
    "Footer artwork (CLI)",
    "Up to four artwork uses. [] clears them. Each layer adds height {wide 1–20rem, compact 0–12rem}, "
      + "align (start, center or end) and repeat (x tiles edge to edge, none draws once). See help footer for examples.",
    "Above the enabled footer after deployment. Compact heights apply at 50em and narrower. Hidden in forced colors.",
  ),
  lightLogoId: entry(
    `${BRAND} > Logo`,
    "The site-owned image used as the brand logo in the light scheme.",
    LOGO_RENDERS,
  ),
  lightLogoUrl: readOnlyEntry(`${BRAND} > Logo`, "lightLogoId"),
  darkLogoId: entry(
    `${BRAND} > Logo`,
    "The site-owned image used as the brand logo in the dark scheme.",
    LOGO_RENDERS,
  ),
  darkLogoUrl: readOnlyEntry(`${BRAND} > Logo`, "darkLogoId"),
  lightCompactLogoId: entry(
    `${HEADER} > Compact logo`,
    "Optional site-owned light-scheme logo for a Fixed header above 1.0. Hidden controls retain saved choices.",
    COMPACT_LOGO_RENDERS,
  ),
  lightCompactLogoUrl: readOnlyEntry(`${HEADER} > Compact logo`, "lightCompactLogoId"),
  darkCompactLogoId: entry(
    `${HEADER} > Compact logo`,
    "Optional site-owned dark-scheme logo for a Fixed header above 1.0. Hidden controls retain saved choices.",
    COMPACT_LOGO_RENDERS,
  ),
  darkCompactLogoUrl: readOnlyEntry(`${HEADER} > Compact logo`, "darkCompactLogoId"),
  lightCanvasImageId: entry(
    "Brand & style > Page canvas > Canvas image",
    "The site-owned image painted in the side margins of a page in the light scheme.",
    CANVAS_RENDERS,
  ),
  lightCanvasImageUrl: readOnlyEntry(
    "Brand & style > Page canvas > Canvas image",
    "lightCanvasImageId",
  ),
  darkCanvasImageId: entry(
    "Brand & style > Page canvas > Canvas image",
    "The site-owned image painted in the side margins of a page in the dark scheme.",
    "Renders as lightCanvasImageId does, in the dark scheme.",
  ),
  darkCanvasImageUrl: readOnlyEntry(
    "Brand & style > Page canvas > Canvas image",
    "darkCanvasImageId",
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
    "The site's IANA time zone, which decides what \"today\" means for relative date limits on forms and the clock page schedules run on. "
      + "Set it with 'schedule defaults --time-zone'.",
    "Form date pickers and the check at submit (a change applies after a deployment), and waiting schedules (moved "
      + "at once).",
    "UTC",
  ),
  allowSearch: entry(
    `${FEATURES} > Search`,
    "Whether the published site offers site search.",
    "The header search button. A change applies after a deployment.",
    false,
  ),
  codeCopyEnabled: entry(
    "Settings > Footer > Publishing preferences > Code copy",
    "Adds a copy button to each code block.",
    "Published Standard pages, after deployment.",
  ),
  codeHighlightingEnabled: entry(
    "Settings > Footer > Publishing preferences > Syntax highlighting",
    "Colors code by the language each block names (help theme). On for new Standard sites.",
    "Published Standard pages, after deployment.",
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
  formBoxBorderColor: entry(
    "Form panel border color",
    RECIPE_TAG_BAR_COLOR_USAGE + " Omit it or use an empty string to inherit the surrounding theme's border color.",
    "The outline around an embedded form panel. Input outlines use the theme's input colors.",
  ),
  formBoxShadow: entry(
    `${FEATURES} > Form appearance > Shadow`,
    "Whether embedded forms have a shadow by default. A form's presentation.shadow overrides this choice.",
    "Embedded forms. Independent of background and border; applies after deployment.",
    true,
  ),
  formBoxWidth: entry(
    "Settings > Features > Form appearance > Width",
    'Use "reading" or a string like "47.25" (20–72 rem by 0.25). Omit to keep the saved value. "content" fills the well and does not restore the 60ch cap.',
    "Applies on deploy. If the live width is unset, Settings > Restore published settings above the tabs restores the cap and replaces all draft settings.",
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
  listingCardLayout: entry(
    `${FEATURES} > Listing cards > Card layout`,
    "overlay or below. Empty resets to overlay. Omit to keep it.",
    "Title position on image cards. See help settings.",
  ),
  listingCardImageShape: entry(
    `${FEATURES} > Listing cards > Card image shape`,
    "theme, square or arch. Empty resets to theme. Omit to keep it.",
    "Image shape on listing cards and folder collages. See help settings.",
  ),
  listingCardContext: entry(
    `${FEATURES} > Listing cards > Card colors`,
    "Name a context declared by both lightTheme and darkTheme, or leave it empty to follow the page. Leave the field out to keep the site's value. "
      + "A context that no longer exists in both themes fails settings.context_unknown, and dropping one the listing cards still use fails theme.context_in_use.",
    "The card fill, border and shadow colors of every generated listing and every Latest Posts list. Define a context whose border and shadow roles differ from the page to give cards their own. "
      + "A folder can override it for its own cards (help page generated); this setting is the fallback. Applies after deployment.",
  ),
  placeCardContext: entry(
    `${FEATURES} > Place reviews > Place card colors`,
    "A context name both themes declare, or empty to follow the page; omit to keep the site's value. The same checks apply as for listingCardContext.",
    "The fill, border and ink of the address card on every place review (the context's --esp-info-* properties). Applies after deployment.",
  ),
  placeVerdictContext: entry(
    `${FEATURES} > Place reviews > Verdict colors`,
    "A context name both themes declare, or empty to follow the page; omit to keep the site's value. The same checks apply as for listingCardContext.",
    "The verdict badge on every place review (the context's --esp-badge-* properties). The verdict is a badge on every site. Applies after deployment.",
  ),
  placeCardLayout: entry(
    `${FEATURES} > Place reviews > Place card layout`,
    "address (default), summary to fold price, cuisines and links into the card, or split to use a heading, a plain address and links at the inline end. Empty resets it.",
    "The card on every place review. Applies after deployment.",
  ),
  placeCardWidth: entry(
    `${FEATURES} > Place reviews > Place card width`,
    "Choose fit (default) or full to fill the review column at every width.",
    "The card on every place review. Applies after deployment.",
  ),
  placeVerdictLabel: entry(
    `${FEATURES} > Place reviews > Verdict label`,
    "The placement of the visible label when the verdict is after the review: start (default), center, end or hidden. Empty resets it to start.",
    "Applies when the verdict is after the review. A hidden label is still announced by assistive technology.",
  ),
  placeVerdictAlignment: entry(
    `${FEATURES} > Place reviews > Verdict alignment`,
    "Where the verdict row sits horizontally: start (default), center or end. Empty resets it to start.",
    "Aligns the badge and its artwork within the available row.",
  ),
  placeTaxonomy: entry(
    "Place taxonomy destinations",
    'Map each category slug to optional destination, hideCategory and tags. For example, {"restaurant":{"hideCategory":true,"tags":{"filipino":"<page resource ID>"}}}. Use page IDs from pull. Clear with an empty object.',
    "Links a category or tag to a public page on the site. For a category and tag together, point to a Latest Posts page filtered with tagMatch all. Missing destinations leave labels readable. Applies after deployment.",
  ),
  placeVerdictPosition: entry(
    `${FEATURES} > Place reviews > Verdict position`,
    "top (default), card or end. Empty resets it.",
    "The verdict on every place review. Applies after deployment.",
  ),
  saveButtonStyle: entry(
    `${FEATURES} > Place reviews > Save button style`,
    "Choose filled or outline. An empty value resets this setting to filled; omit to keep the site's value.",
    "The Save button on every place review. Outline adds a border and a bookmark icon. Applies after deployment.",
  ),
  saveButtonContext: entry(
    `${FEATURES} > Place reviews > Save button colors`,
    "A context name both themes declare, or empty to follow the page; omit to keep the site's value. The same checks apply as for listingCardContext.",
    "The Save button on every place review (the context's --esp-button-* properties, such as shape and outline fill). Applies after deployment.",
  ),
  saveButtonAlignment: entry(
    `${FEATURES} > Place reviews > Save button alignment`,
    "Choose inline (default) or end. Empty resets to inline. Omit to keep the site's value.",
    "Where the Save button sits in the byline on every place review. Applies after deployment.",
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

function describeScalar(known, scalar) {
  if (scalar.name === "contentInset") {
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
  return { ...known, default: scalar.default ?? null };
}

/** The description, app control and rendering note for one catalog field, for the references that list it. */
export function describeSettingField(settingsType, name) {
  const known = SETTING_FIELD_REFERENCE[settingsType]?.[name];
  if (known === undefined) throw new TypeError(`No setting reference for ${settingsType} ${name}.`);
  // The workspace holds the layers as an array, so the documented default is the empty one (TR01481).
  if (name === "footerArtwork") return { ...known, default: [] };
  const scalar = SCALARS_BY_KEY.get(`${settingsType}:${name}`);
  if (scalar) return describeScalar(known, scalar);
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
    appLabel: "Page texture size and blend (CLI)",
    fields: Object.freeze(["pageBackgroundImageSize", "pageBackgroundImageBlendMode"]),
    renders: "The page background image's tile size and blend with the page color. The app has no control for them; "
      + "Brand & style > Page style > Background image keeps both when it saves its image or opacity. "
      + PAGE_BACKGROUND_IMAGE_RENDERING,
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

function surfaceExample() {
  return {
    textures: { contours: {
      light: { art: "map", opacity: 0.14, sizeRem: 20, blendMode: "multiply" },
      dark: { art: "map", opacity: 0.1, sizeRem: 20, blendMode: "screen" },
    } },
    styles: { paper: {
      texture: "contours", edgeToEdge: true,
      bleed: { radius: 0, shadow: "none", border: { style: "dashed", width: 2, color: "theme", sides: ["top", "bottom"] } },
    } },
    defaults: { articleEnd: "paper" },
    reusable: { newsletter: "paper" },
  };
}

function reusableExample() {
  return {
    blocks: [
      { key: "read-the-guide", name: "Read the guide", type: "cta", data: { heading: "Read the guide", buttonText: "Read it", buttonUrl: "/guide/" } },
      { key: "newsletter", name: "Newsletter", type: "form", data: { formKey: "email-signup", layout: "compact", width: "reading" } },
      { key: "signup-section", name: "Signup section", type: "section", data: {
        type: "section",
        attrs: { surface: "raised", surfaceStyle: "paper", borderBlockStartWidth: 6 },
        content: [{ type: "componentBlock", attrs: {
          componentType: "form",
          componentData: JSON.stringify({ reusableKey: "newsletter", width: "47.25" }),
        } }],
      } },
    ],
  };
}

const closedObject = properties => ({ type: "object", additionalProperties: false, properties });
const surfaceMap = (propertyNames, additionalProperties) =>
  ({ type: "object", maxProperties: SURFACE_MAP_LIMIT, propertyNames, additionalProperties });

function surfaceSchema() {
  const choice = { type: "string", pattern: ARTWORK_NAME.source };
  const name = { ...choice, not: { const: "none" } };
  const tile = {
    ...closedObject({
      art: choice,
      opacity: { type: "number", minimum: 0, maximum: 1, multipleOf: 0.0001, default: 0.1 },
      sizeRem: { type: "number", minimum: 1, maximum: 128, multipleOf: 0.0001, default: 16 },
      position: { enum: SURFACE_POSITIONS, default: "center" },
      blendMode: { enum: SURFACE_BLENDS, default: "normal" },
    }),
    required: ["art"],
  };
  const edges = {
    border: closedObject({
      style: { enum: SURFACE_BORDERS, default: "solid" },
      width: { type: "integer", minimum: 0, maximum: 20, default: 1 },
      color: { type: "string", pattern: "^(theme|#[a-fA-F0-9]{6})$", default: "theme" },
      sides: { type: "array", minItems: 1, uniqueItems: true, items: { enum: SURFACE_SIDES }, default: SURFACE_SIDES },
    }),
    radius: { type: "integer", minimum: 0, maximum: 128 },
    shadow: { enum: SURFACE_SHADOWS },
  };
  const maps = {
    textures: surfaceMap(name, { ...closedObject({ light: tile, dark: tile }), minProperties: 1 }),
    styles: surfaceMap(name, closedObject({ ...edges, texture: choice, edgeToEdge: { type: "boolean" }, bleed: closedObject(edges) })),
    defaults: surfaceMap({ enum: SURFACE_TYPES }, choice),
    reusable: surfaceMap({ pattern: FORM_KEY_PATTERN.source, maxLength: FORM_KEY_MAXIMUM_LENGTH }, choice),
  };
  return {
    ...closedObject(maps),
    anyOf: [{ maxProperties: 0 }, ...Object.keys(maps).map(key => ({
      required: [key], properties: { [key]: { minProperties: 1 } },
    }))],
  };
}

function getSurfaceSettingsReference() {
  return {
    title: "Surface styles for Standard sites",
    referenceKind: "settings",
    subject: "surfaces",
    file: "settings/taproot-styles.json",
    path: "settings.surfaceStyles",
    schema: surfaceSchema(),
    rules: [
      "Edit settings.surfaceStyles in the pulled file with Design access. Supply an object to replace the whole setting. Omit it to keep saved styles. Use {} to clear. A set of empty maps alone is refused. Pull omits an unset value.",
      `Each optional map allows ${SURFACE_MAP_LIMIT} entries. Canonical UTF-8 must fit in ${SURFACE_STYLES_MAX_BYTES / 1024} KiB. Texture and style names start with a lowercase letter and allow up to 40 lowercase letters, digits or hyphens in all. The name none is reserved.`,
      "A texture needs light or dark or both. Each tile needs art naming a PNG or WebP image in settings.artworkLibrary. The tile repeats both ways at sizeRem width with proportional height. Use up to four decimal places for sizeRem and opacity. An omitted scheme stays clear.",
      `The library shares ${ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME} names per scheme with decorative art, ${ARTWORK_LIBRARY_MAX_ENTRIES} total and ${ARTWORK_LIBRARY_MAX_BYTES / 1024} KiB. See help artwork. Each tile counts in its scheme. Use the same art name in both to share an image.`,
      "A style can set texture to a texture name or none to remove just the tile. All edge fields are optional. Radius and border width use whole CSS pixels. A selected border defaults to solid, 1, theme and all sides after merging. Zero width or style none hides it. Choose theme or one #rrggbb for both schemes. Tokens and separate scheme colors are unsupported.",
      "A border, radius or shadow the style sets replaces the one from the panel's theme context or the page theme. After the styles merge, a field none of them sets leaves the panel its own edge. A raised section, or a form with its shadow on, paints the nearest --esp-box-shadow, and a quote its --esp-blockquote-shadow. An elevated section keeps level 2. A form with its shadow off paints one only when its own context sets it.",
      `Defaults and reusable entries name a style or none. Defaults keys are ${SURFACE_TYPES.join(", ")}. Section covers authored plain sections. Card covers post and collection listings and all items in latest-posts, card-grid, product-grid and feature-grid. Callout covers blockquotes and place verdicts. Generated surfaces without a placement use defaults.`,
      `Use the reusable block key, up to ${FORM_KEY_MAXIMUM_LENGTH} lowercase letters and digits separated by single hyphens. Assign forms and CTAs in surfaceStyles.reusable. Their definitions cannot carry surfaceStyle. A reusable section can set data.attrs.surfaceStyle.`,
      `In a .pm.json body set attrs.surfaceStyle on section, blockquote or componentBlock (${SURFACE_COMPONENTS.join(", ")}). Keep it beside componentData. A single choice applies to every card in a block. Remove the attribute to inherit.`,
      "Markdown inherits. For a saved Markdown page, keep the original and run pull in a clean workspace bound to the same site. Reapply local edits to the .pm.json copy there, add the choice, validate and run pages push <path> --dry-run before pushing. Keep one source per path. A pages.pull_conflict leaves your local edits intact.",
      "Start with the type default. For sections layer section, then raised or elevated, then articleEnd on an automatic band. An unbanded form or CTA keeps its own type. Apply the reusable key next, then the reusable section definition, then the page placement. Children resolve separately.",
      "Styles merge field by field, including border and bleed.border. A sides array replaces all sides. Missing fields inherit. There is no complete preset switch. Select none to clear inherited presets at that layer and restore the original appearance. A missing external style leaves lower layers in effect.",
      "At 768 CSS pixels and below, explicit compact.edgeToEdge overrides the style. Merge normal border fields first, then compact.borderWidth, then explicit bleed.border fields. A bleed color alone keeps the compact width. A bleed width wins. Omitted bleed radius and shadow inherit.",
      "Bleed applies only when a panel reaches both viewport edges. Cards, columns and panels inset in a section keep normal edges. In each scheme the outermost resolved tile with positive opacity hides nested tiles, fills and edges. Cards keep border, radius and shadow. Padding stays. Text gets a contrast halo and filled controls keep their own background.",
      "Use validate and pages push <path> --dry-run to check available workspace styles. Use plan and theme push --dry-run to compare proposed settings with saved values where available. These warnings are advisory. Review affected files before removing a preset.",
      "Check progress and surfaceStyleWarnings in JSON. A large result can shorten or omit the list. surface.style_unknown means a placement names an unavailable style. surface.reusable_unknown means an unmatched key that may match later. surface.coverage_limited means the available data was incomplete.",
      "Missing or unreadable pages or settings limit coverage. Page edits still work with Content access. Pull a complete workspace with Design access to check again. Fix invalid internal names, missing art or SVG tiles before saving. Retarget dependent textures in the same theme push. The server checks the save.",
      `Run theme push --dry-run, then theme push to save a draft. Use preview page with up to ${LIMITS.previewPages} paths per command. Open each link once within two minutes. Run preview page again for a new link. See help preview. Include theme changes when staging.`,
    ],
    exampleSetup: "Add a PNG or WebP named map to settings.artworkLibrary. Replace email-signup with the key of a form whose only fields are a required contact email and, optionally, one consent checkbox. Merge the example blocks into your list, since a present file replaces all definitions. The placement turns off paper for the section and keeps the form's own assignment.",
    example: surfaceExample(),
    reusableFile: REUSABLE_BLOCKS_FILE,
    reusableExample: reusableExample(),
    placement: { type: "componentBlock", attrs: {
      componentType: "section", componentData: JSON.stringify({ reusableKey: "signup-section" }), surfaceStyle: "none",
    } },
  };
}

/** The reference `help settings` prints: every catalog field with its meaning, app control and write path. */
export function getSettingsReference(subject) {
  if (subject === "surfaces") return getSurfaceSettingsReference();
  return {
    title: "Site settings: what each field is, which app control it is, and where it renders",
    referenceKind: "settings",
    usage: "pull | theme push | footer push",
    groups: SETTINGS_GROUPS.map((group) => ({
      file: `settings/${group.file}`,
      fields: group.fields.map((field) => ({
        path: `settings.${field.name}`,
        wireType: field.wireType,
        ...(field.name === "surfaceStyles" ? { workspaceType: "object" } : {}),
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
    pageDecorationContract: PAGE_DECORATION_CONTRACT,
    listingCardContract: LISTING_CARD_CONTRACT,
    surfaceStyles: {
      schemaCommand: `${CLI_BINARY_NAME} help settings surfaces --json`,
      example: surfaceExample(),
      tiles: "Add a PNG or WebP named map in artworkLibrary. Run help settings surfaces for the schema, reusable section and .pm.json examples, Markdown conversion and warnings.",
      edges: "At 768px and below compact.edgeToEdge overrides the style. Bleed border fields override compact.borderWidth only on panels that reach both viewport edges.",
    },
    reusableBlocks: {
      file: REUSABLE_BLOCKS_FILE,
      surface: "standard",
      pull: "pull --settings-only",
      push: "theme push",
      limits: REUSABLE_BLOCK_LIMITS,
      document: reusableExample(),
      cta: "Use the inline CTA fields from help component cta. Use pageResourceId in place of buttonUrl for an existing page by resource ID.",
      form: 'Use formKey from the Design form options. Optional layout "compact" requires a form whose only fields are a required contact email and, optionally, one consent checkbox. Use width "reading", "content" or a custom string such as "47.25". A page or section child can override that width by adding width alongside reusableKey.',
      section: "Use one free-form section node with ordinary content in data. It can reference reusable CTAs and forms. Place it at the top level of a page body as a componentBlock with componentType section and componentData containing only reusableKey. Edit the source in the CLI workspace.",
      articleEnd: "Article end accepts any of the three kinds through the existing defaultCtaKey and ctaKey settings. A section supplies its own band. Taproot omits the automatic placement when its key, a shared child key, or a form it uses is already in the page.",
      presence: "An absent file preserves definitions. A present file replaces the entire list. An empty blocks array requests to clear the list, subject to removal checks.",
      evidence: "theme push --dry-run previews removals. After a complete pull, validate checks workspace placements. The real write also checks saved pages and retained releases. For current page references it reports ReusableBlockDefinitions.<key>.pages. A selected-release check needs the theme and page inventory for that release.",
    },
  };
}

export function formatReferenceDefault(field) {
  if (field.noDefault) return "no default";
  if (field.default === undefined) return "";
  if ((field.path === "settings.formBoxWidth" || field.path === "settings.surfaceStyles") && field.default === null) return "default omitted (existing layout)";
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

function surfaceFieldSummary(field) {
  if (field.enum) return field.enum.join(" | ");
  if (field.items) return "array of distinct sides, at least one of " + field.items.enum.join(", ");
  if (field.minimum !== undefined) return `${field.type} ${field.minimum}–${field.maximum}`;
  if (field.pattern) return "string " + field.pattern;
  return field.type;
}

function surfaceFieldLines(schema, indent = "  ") {
  return Object.entries(schema.properties).flatMap(([key, field]) => {
    const required = schema.required?.includes(key) ? " (required)" : "";
    const fallback = field.default === undefined ? "" : " (default " + JSON.stringify(field.default) + ")";
    return [
      `${indent}${key}${required}  ${surfaceFieldSummary(field)}${fallback}`,
      ...(field.properties ? surfaceFieldLines(field, indent + "  ") : []),
    ];
  });
}

function formatSurfaceSettings(reference) {
  const schema = Object.entries(reference.schema.properties).map(([name, map]) => {
    const fields = map.additionalProperties;
    return [name + "  " + (fields.properties ? "map of objects" : "map of style names or none"),
      ...(fields.properties ? surfaceFieldLines(fields) : [])].join("\n");
  });
  return [
    `${reference.title}\n${reference.file} · ${reference.path}`,
    "Schema (optional unless marked required, unlisted fields refused)",
    ...schema, ...reference.rules, reference.exampleSetup,
    reference.path + "\n" + JSON.stringify(reference.example, null, 2),
    reference.reusableFile + "\n" + JSON.stringify(reference.reusableExample, null, 2),
    "Top-level .pm.json placement\n" + JSON.stringify(reference.placement, null, 2),
  ].join("\n\n") + "\n";
}

export function formatSettingsReference(reference) {
  if (reference.subject === "surfaces") return formatSurfaceSettings(reference);
  const groups = reference.groups.map((group) =>
    `${group.file}\n${
      group.fields.map((field) =>
        `  ${field.path}  (${field.workspaceType ?? field.wireType}; ${field.write}; ${formatReferenceDefault(field)})\n`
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
  return `${reference.title}\nUsage: ${reference.usage}\n\n${blocks.file} (Standard sites)\n  Pull with '${blocks.pull}' and send changes with '${blocks.push}'.\n  ${blocks.cta}\n  ${blocks.form}\n  ${blocks.section}\n  ${blocks.articleEnd}\n  ${blocks.presence}\n  ${blocks.evidence}\n\nsettings.surfaceStyles in settings/taproot-styles.json\n  ${reference.surfaceStyles.tiles}\n  ${reference.surfaceStyles.edges}\n  ${JSON.stringify(reference.surfaceStyles.example)}\n\nPage background image versus canvas image:\n  - ${contrast.pageBackground}\n  - ${contrast.canvas}\n  - ${contrast.shared}\n\nPage sheet and artwork: ${reference.pageDecorationContract}\n\nListing cards: ${reference.listingCardContract}\n\nApp controls stored inside the theme (help theme describes each field):\n${controls}\n\n${groups}\n`;
}
