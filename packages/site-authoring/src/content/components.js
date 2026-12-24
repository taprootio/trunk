// Espalier 4.8.0 publishes the texture registry as a side-effect-free subpath
// (TR00630). Import it from there, never from `@taprootio/espalier/root`: that
// module registers `esp-root`, so a process already holding another Espalier
// copy — the generator's Playwright Node process, for one — cannot load this
// pipeline at all once a component module is in the graph.
import { BUILT_IN_IMAGE_TEXTURES } from "@taprootio/espalier/shared/image-texture-registry";
import registry from "../_shared/free-form-section-registry.json" with { type: "json" };
import { hasAsciiControl } from "../errors.js";
import { isFormKey } from "../forms-contract.js";
import { validateAuthoredTagNames } from "../_shared/authored-tag-names.js";
import { isSocialLinkUrl, SOCIAL_LINK_URL_MAX_LENGTH, trimSocialLinkInput } from "../_shared/social-link-url.js";
import socialPlatforms from "../_shared/social-platforms.json" with { type: "json" };
import { IMAGE_DESCRIPTION_MODES } from "../_shared/image-description-validation.js";
import { COMPACT_PANEL_BORDER_MAX } from "../_shared/compact-panel.js";
import { FORM_PLACEMENT_TEXT_LIMITS, formPlacementPresentationIssues, normalizeFormWidth, readFormPlacementPresentation } from "../_shared/form-placement-presentation.js";
import { stripImageDescriptionHydration } from "../_shared/image-description-document.js";
import {
  CONTENT_ERROR_CODES as CODES,
  CONTENT_LIMITS,
  contentError,
  identifier,
  isPlainObject,
  isSafeUrl,
  isUuid,
  pointerSegment,
} from "./vocabulary.js";
import {
  BUTTON_STYLE_DESCRIPTIONS,
  CTA_BUTTON_STYLE_DEFAULT,
  HERO_PRIMARY_ACTION_STYLE_DEFAULT,
  HERO_SECONDARY_ACTION_STYLE_DEFAULT,
} from "../_shared/button-styles.js";
import { normalizeCssLengthOverride } from "../_shared/media-presentation.js";
import {
  CTA_ART_COMPACT_MAX,
  CTA_ART_GUIDANCE,
  CTA_ART_OPACITY,
  CTA_DECORATION_FIELDS,
  normalizeCtaDecoration,
} from "../_shared/cta-decoration-paint.js";
import { isVideoEmbedId, parseVideoEmbedUrl, VIDEO_EMBED_REFUSAL } from "../_shared/video-embed-url.js";
import {
  REVIEW_ID_PATTERN,
  TESTIMONIAL_MAX_CHOSEN_REVIEWS,
  TESTIMONIAL_MAX_ITEMS,
  TESTIMONIAL_REVIEW_SELECTIONS,
  TESTIMONIAL_SOURCES,
} from "../_shared/testimonial-google-reviews.js";

/**
 * The eight canonical `componentBlock` data shapes. Seven remain mirrored
 * field for field from the browser component templates; `hero-section` is the
 * pre-adoption replacement owned here and by the published renderer.
 *
 * `componentBlock.attrs.componentData` is a JSON **string**, not an object.
 * The generator's component renderer reads the known fields and applies the
 * component defaults to omitted values. A typo'd enum value therefore publishes as a component silently
 * rendered with the wrong layout, and a typo'd field name publishes as a
 * component silently rendered with none of the author's content — which is why
 * these tables exist and why unknown fields are refused.
 *
 * Two deliberate asymmetries:
 *
 * - **Absent optional fields are accepted.** The component registry supplies
 *   their initial/default values. Fields explicitly marked required (the hero
 *   title and primary action, plus required nested image/action keys) fail when
 *   absent.
 * - **A present field is checked strictly**, including nested objects and array
 *   items, because a present-but-wrong value is exactly what renders wrong.
 *
 * Field order in each table is the interface's declaration order, and it is
 * the order `canonicalizeComponentData` serialises in.
 */

const MAX_ITEMS = 100;
const LATEST_POST_PAGE_TYPES = Object.freeze([
  "TEMPLATE_TYPE_ARTICLE",
  "TEMPLATE_TYPE_ALBUM",
  "TEMPLATE_TYPE_RECIPE",
  "TEMPLATE_TYPE_PLACE_REVIEW",
  "TEMPLATE_TYPE_FREE_FORM",
]);
const REGISTERED_TEXTURE_NAME_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

const str = (options = {}) => Object.freeze({ kind: "string", ...options });
/** A string bounded in length, optionally constrained to a pattern the published renderer also applies. */
const boundedStr = (maximumLength, options = {}) => str({ maximumLength, ...options });
const bool = () => Object.freeze({ kind: "boolean" });
const num = (options = {}) => Object.freeze({ kind: "number", ...options });
const enumOf = (...values) => Object.freeze({ kind: "enum", values: Object.freeze(values) });
/** An array of `item`; `minItems`/`maxItems` bound it below the global cap (TR01322). */
const list = (item, options = {}) => Object.freeze({ kind: "array", item, ...options });
const shape = (fields, options = {}) => Object.freeze({ kind: "object", fields: Object.freeze(fields), ...options });
/**
 * A processed-image record or null. `required` refuses null, `altRequired`
 * requires authored alt unless inherited, and `dimensionsRequired` demands
 * positive width and height for a component whose images are the content (TR01322).
 */
const image = (options = {}) => Object.freeze({ kind: "image", ...options });
/**
 * A safe URL; `https: true` is the social-link rule (absolute https to a plain
 * domain, TR01324), which also makes the field required and refuses an empty
 * value, so every reader of `required` agrees.
 */
const safeUrl = (options = {}) =>
  Object.freeze({ kind: "safe-url", ...(options.https ? { required: true, allowEmpty: false } : {}), ...options });
/**
 * A CSS length the published renderer accepts as a per-block override. `allowNone` makes it a max height: it adds
 * `none` and reads a bare percentage as that share of the screen height (TR01434).
 */
const cssLength = (options = {}) => Object.freeze({ kind: "css-length", ...options });
// A border width: CSS takes no percentage there.
const borderLength = (options = {}) => cssLength({ ...options, percent: false });
const textureName = () => Object.freeze({ kind: "texture-name", maximumLength: 64 });
const withOmission = (spec, whenOmitted) => Object.freeze({ ...spec, whenOmitted: Object.freeze(whenOmitted) });
/** The same spec with a description `help component` prints beside its constraints. */
const described = (spec, description) => Object.freeze({ ...spec, description });
/**
 * An enum whose values each carry a sentence; `help component` prints one per
 * value beside the constraints (TR01414). `descriptions` maps every value.
 */
const describedEnum = (descriptions) =>
  Object.freeze({ ...enumOf(...Object.keys(descriptions)), valueDescriptions: Object.freeze({ ...descriptions }) });

/**
 * `ComponentImageData`. `src` and `urls` are the only required-by-key fields
 * anywhere in these tables: `PageImageDeliveryRewriter.ReplaceUrlFields` walks
 * the parsed component data and rewrites `src`/`url`/`urls` **only where the
 * key already exists**, so an image object without them keeps whatever the
 * author wrote — or, far more often, renders blank. `imageId` is required for
 * the same reason: `TryResolveImageId` needs it to find the delivery source at
 * all.
 */
const COMPONENT_IMAGE_FIELDS = Object.freeze({
  imageId: Object.freeze({ kind: "uuid", required: true }),
  src: Object.freeze({ kind: "string", required: true, missingCode: CODES.imageKeys }),
  urls: Object.freeze({
    kind: "array",
    required: true,
    missingCode: CODES.imageKeys,
    item: shape({
      minWidth: num({ integer: true, minimum: 1 }),
      url: str(),
    }),
  }),
  // Zero is allowed here, unlike on a `taprootImage` node: the editor's
  // `uploadComponentImage` falls back to `width: 0` when the processed image
  // has not reported its dimensions yet, and refusing that would refuse a
  // pulled document on its way back.
  width: num({ integer: true, minimum: 0 }),
  height: num({ integer: true, minimum: 0 }),
  alt: str(),
  descriptionMode: Object.freeze({ ...enumOf(...IMAGE_DESCRIPTION_MODES), nullable: true }),
});

/**
 * `CropState` — persisted so the crop dialog can reopen across sessions. The
 * four crop-region fields are optional in the interface (absent when the user
 * uploaded but cancelled the crop), and the whole object is nullable.
 */
const CROP_STATE = shape({
  originalSrc: str(),
  originalWidth: num({ integer: true, minimum: 0 }),
  originalHeight: num({ integer: true, minimum: 0 }),
  cropX: num({ minimum: 0, maximum: 1 }),
  cropY: num({ minimum: 0, maximum: 1 }),
  cropWidth: num({ minimum: 0, maximum: 1 }),
  cropHeight: num({ minimum: 0, maximum: 1 }),
}, { nullable: true });

const HERO_ACTION = shape({
  label: str({ required: true, nonWhitespace: true }),
  url: safeUrl({ required: true, allowEmpty: false }),
});

/** Help for a hero or call-to-action image frame; the same override the image and video blocks take. */
const MEDIA_BORDER_HELP =
  "Leave mediaBorderWidth out to follow the site's image border; set it (such as 4px, or 0 for no border) to frame this image differently. It has the same meaning as borderWidth on an image block.";

/** The button look's values with the one an absent option renders marked as the default. */
const buttonStyleValues = (defaultStyle) =>
  describedEnum(Object.fromEntries(Object.entries(BUTTON_STYLE_DESCRIPTIONS).map(([style, description]) =>
    [style, style === defaultStyle ? `${description} This is the default, and it writes no attribute in the delivered HTML, so the HTML shows a style only when it differs from the default.` : description]
  )));

/** The pre-adoption `HeroSectionData` replacement. */
const HERO_SECTION = Object.freeze({
  overline: str(),
  title: str({ required: true, nonWhitespace: true }),
  titleSize: describedEnum({
    normal: "The heading size (the theme's huge type step).",
    compact: "A smaller title (the theme's large type step), so the next section can sit nearer the fold.",
    display: "The theme's display type recipe, a larger title.",
  }),
  lead: str(),
  leadSize: describedEnum({
    normal: "The theme's lead size (its medium type step).",
    compact: "Body-sized lead copy (the theme's normal type step).",
  }),
  primaryAction: Object.freeze({ ...HERO_ACTION, required: true }),
  primaryActionStyle: buttonStyleValues(HERO_PRIMARY_ACTION_STYLE_DEFAULT),
  secondaryAction: Object.freeze({ ...HERO_ACTION, nullable: true }),
  secondaryActionStyle: buttonStyleValues(HERO_SECONDARY_ACTION_STYLE_DEFAULT),
  alignment: enumOf("start", "center"),
  media: image(),
  mediaArrangement: enumOf("split", "stacked"),
  mediaPosition: enumOf("before", "after"),
  mediaWidth: enumOf("narrow", "equal", "wide"),
  mediaBorderWidth: borderLength({ description: MEDIA_BORDER_HELP }),
});

/**
 * `CtaData`.
 *
 * `variant` narrowed from five values to `primary|danger` at the Espalier 3
 * cutover, which retired the token re-seeding the three geometric values
 * (`analogous-left`, `analogous-right`, `complementary`) depended on. Pages
 * authored earlier may still store one: the generator's component renderer
 * misses it in its own allowlist and emits no attribute at all, so the
 * section publishes as the plain default rather than failing.
 *
 * Authoring one is refused here, and deliberately so. Pulling a pre-cutover
 * page and pushing it back unchanged fails loudly on this field instead of
 * silently rewriting a value the author never touched; the fix is to set a
 * current value, which is also what the editor does on its next save.
 */
const CTA_ART_FIELDS = Object.freeze(Object.fromEntries(Object.entries(CTA_DECORATION_FIELDS).map(([name, field]) => {
  if (field.type === "processed-image") {
    return [name, image({ required: field.required, nonNullable: true, decorationImage: field })];
  }
  let spec = field.type === "enum" ? enumOf(...field.values)
    : field.type === "boolean" ? bool()
    : num({ minimum: field.minimum, maximum: field.maximum, integer: field.type === "integer" });
  if (name === "opacity") {
    spec = described(spec, `Defaults to ${CTA_ART_OPACITY.mask} for mask and ${CTA_ART_OPACITY.original} for original colors.`);
  }
  if (name === "hideAtCompact") {
    spec = described(spec, `Hide the art and its scrim when the panel is at most ${CTA_ART_COMPACT_MAX} wide.`);
  }
  return [name, field.default === undefined ? spec : withOmission(spec, { kind: "value", value: field.default })];
})));

const COMPACT_PANEL = shape({
  edgeToEdge: bool({ description: "Let the panel reach the available layout edges at the compact breakpoint." }),
  borderWidth: num({ integer: true, minimum: 0, maximum: COMPACT_PANEL_BORDER_MAX, description: "Compact panel border in pixels. Zero removes the border." }),
});

const CTA = Object.freeze({
  compact: COMPACT_PANEL,
  context: str({
    maximumLength: registry.section.attrs.context.maximumLength,
    pattern: new RegExp(registry.section.attrs.context.pattern, "u"),
    patternDescription: "a theme context name: a letter, then letters, digits, hyphens or underscores, at most 64 characters",
    description:
      "A theme context declared by both the light and dark themes. It gives the panel that context's background and border, with its text and button colors. Run 'theme resolve' to see those colors. Without a context the panel uses the surrounding colors, filling its background when it has artwork.",
  }),
  heading: str(),
  description: str(),
  buttonText: str(),
  buttonUrl: safeUrl(),
  variant: enumOf("primary", "danger"),
  buttonStyle: buttonStyleValues(CTA_BUTTON_STYLE_DEFAULT),
  borderWidth: num({
    integer: true,
    minimum: 0,
    description: "Pixel border around the call-to-action panel; 0 leaves it unbordered.",
  }),
  imagePosition: enumOf("top", "left", "right"),
  mediaImage: image(),
  mediaBorderWidth: borderLength({ description: MEDIA_BORDER_HELP }),
  decoration: Object.freeze({
    kind: "cta-decoration",
    fields: CTA_ART_FIELDS,
    description: CTA_ART_GUIDANCE
      + " Use owned Markdown media paths for image, darkImage, compactImage and compactDarkImage. Omit darkImage to use image in both schemes at wide widths. On phones, light uses compactImage then image. Dark uses compactDarkImage, compactImage, darkImage, then image."
      + " Original keeps the artwork colors, and mask colors the silhouette with tint. Use repeat without a size for a natural-size tile."
      + ` Otherwise set either inlineSizePercent or blockSizePercent. Set hideAtCompact to true to hide artwork at ${CTA_ART_COMPACT_MAX} or less.`
      + " Set scrimEnabled false to show the artwork at its configured opacity or true to mute the full panel."
      + ` Without scrimEnabled, legacy artScrim 0 is off and values above 0 keep their assigned strength. Explicit true uses ${CTA_DECORATION_FIELDS.artScrim.default} when artScrim is missing or zero.`,
  }),
});

/** `FeatureGridData`. */
const FEATURE_GRID = Object.freeze({
  items: withOmission(
    list(shape({
      icon: image(),
      title: str(),
      description: str(),
      url: safeUrl(),
    })),
    { kind: "value", value: Object.freeze([]) },
  ),
  columns: num({ values: Object.freeze([2, 3, 4]) }),
  iconSize: enumOf("small", "medium", "large", "xlarge"),
  borderWidth: num({
    integer: true,
    minimum: 0,
    description: "Pixel border around each item, as on a card grid; the grid itself is never framed. 0 boxes nothing.",
  }),
});

/** `TestimonialData` and its `TestimonialItem`. */
const TESTIMONIAL = Object.freeze({
  source: described(
    enumOf(...TESTIMONIAL_SOURCES),
    "manual shows the items below. google-reviews shows the site's selected Google reviews instead and keeps the items unchanged; the reviews come from the connected Google profile and are chosen in Marketing, Google reviews.",
  ),
  maxItems: num({
    integer: true,
    minimum: TESTIMONIAL_MAX_ITEMS.minimum,
    maximum: TESTIMONIAL_MAX_ITEMS.maximum,
    description:
      "How many Google reviews to show, newest first. Used only when source is google-reviews, reviewSelection is newest and showAll is not true.",
  }),
  reviewSelection: described(
    enumOf(...TESTIMONIAL_REVIEW_SELECTIONS),
    "newest shows the newest selected reviews, as many as maxItems says (up to the newest 200 reviews that can be shown when showAll is true). chosen shows the reviews listed in reviewIds, in that order, and ignores maxItems. Used only when source is google-reviews. Omitted is newest.",
  ),
  reviewIds: described(
    list(boundedStr(256, {
      pattern: REVIEW_ID_PATTERN,
      patternSource: REVIEW_ID_PATTERN.source,
      patternDescription: "1 to 256 letters, digits, underscores or hyphens",
    }), { maxItems: TESTIMONIAL_MAX_CHOSEN_REVIEWS }),
    "The Google reviews a chosen component shows, by review id, at most 12. No command lists reviews: an id comes from a page that was pulled after someone chose reviews in the app, so copy it as it is. A chosen review that is hidden, below the minimum rating, without text or deleted at Google is left out of the page. Kept, and not used, while reviewSelection is newest.",
  ),
  showAll: described(
    bool(),
    "true lists every review that can be shown, up to the newest 200, in a grid, each with its star rating written out and the owner's reply, and ignores maxItems and carousel (a carousel setting is kept in the data and not used). Used only when source is google-reviews and reviewSelection is newest; beside chosen reviews it does nothing. Omitted is false.",
  ),
  showProfileSummary: described(
    bool(),
    "true shows Google's average rating and total number of reviews above the reviews, with a link to read all reviews on Google and, when Google provides one, a link to write a review. Used only when source is google-reviews, with either selection. Omitted is false.",
  ),
  items: withOmission(
    list(shape({
      quote: str(),
      authorName: str(),
      authorTitle: str(),
      authorImage: image(),
    })),
    { kind: "value", value: Object.freeze([]) },
  ),
  columns: num({ values: Object.freeze([1, 2, 3]) }),
  carousel: bool(),
  interval: num({ integer: true, minimum: 2000 }),
  borderWidth: num({
    integer: true,
    minimum: 0,
    description:
      "Pixel border around each quotation, as on a card grid; a carousel shows the visible slide's own box and is never framed. 0 boxes nothing.",
  }),
});

/** `LatestPostsData` — resolved at generation time. */
const LATEST_POSTS = Object.freeze({
  count: num({
    integer: true,
    minimum: 1,
    maximum: 12,
    alternate: "all",
    description: 'Show 1 to 12 posts, or "all" for every match. A count of 1 spans the full width.',
  }),
  columns: num({ values: Object.freeze([1, 2, 3, 4]) }),
  pageTypes: list(enumOf(...LATEST_POST_PAGE_TYPES)),
  tags: list(str({ nonWhitespace: true }), { tagNames: true }),
  tagMatch: enumOf("any", "all"),
  showPinned: bool(),
  highlightFirst: bool(),
  showDescription: bool(),
  showDate: bool(),
  showAuthor: bool(),
  borderWidth: num({
    integer: true,
    minimum: 0,
    description: "Pixel border around each card, as on a card grid; the grid itself is never framed. 0 boxes nothing; omitted follows the site's listing card default, 1 until set (taproot-site help settings).",
  }),
  bannerScheme: enumOf("auto", "light", "dark"),
  interaction: describedEnum({
    grow: "On hover or focus a card grows slightly and casts a shadow. The default until the site's listingCardInteraction setting says otherwise; omitted follows that setting, which folder and archive pages use too.",
    lift: "On hover or focus a card rises and casts a shadow, as on a card grid.",
    press: "A card rests on a shadow, moves toward it on hover and presses flat when pressed, as on a card grid. It reads as a press when theme shadow levels 1 and 2 are hard offsets; see 'help theme'.",
    none: "No hover effect.",
  }),
});

/** The registry owns the row heights; the help text and the renderer derive from the same map. */
const IMAGE_ROW_HEIGHTS = registry.components["image-row"].heights;
const IMAGE_ROW_HEIGHT_SIZES = Object.entries(IMAGE_ROW_HEIGHTS)
  .map(([name, rem]) => `${name} ${rem} (${Number.parseFloat(rem) * 16}px)`)
  .join(", ");
const IMAGE_ROW_HEIGHT_HELP =
  `Each image's height: ${IMAGE_ROW_HEIGHT_SIZES} at a 16px root; width follows each image's own shape, never cropped.`;

/** The registry owns the card image spacings too; each side takes the same four names (TR01326). */
const CARD_IMAGE_SPACINGS = registry.components["card-grid"].imageSpacings;
const CARD_IMAGE_SPACING_NAMES = Object.keys(CARD_IMAGE_SPACINGS);
const CARD_IMAGE_SPACING_VALUES =
  `none (0), small (${CARD_IMAGE_SPACINGS.small}), medium (${CARD_IMAGE_SPACINGS.medium}) or text (the same padding as around the card's text)`;
const CARD_IMAGE_SPACING_SIDE_HELP = (side, defaults) =>
  `Space on the ${side} of each card image: ${CARD_IMAGE_SPACING_VALUES}. Left out, it is ${defaults}.`;

/**
 * Help for the frame on card-grid and image-row images (TR01421). Unlike a hero or call-to-action
 * image, leaving it out does not follow the site's image border.
 */
const MEDIA_FRAME_HELP = (subject) =>
  `Frames ${subject}: a CSS width such as 4px or 0.25rem, drawn in the theme's border color; 0 means no frame. Leave it out to keep the images unframed (unlike hero and call-to-action images, which follow the site's image border when it is left out).`;

/** `CardGridData`. `cropState` is the one genuinely optional field in types.ts. */
const CARD_GRID = Object.freeze({
  cards: withOmission(
    list(shape({
      image: image(),
      title: str(),
      description: str(),
      linkUrl: safeUrl(),
      cropState: CROP_STATE,
    })),
    { kind: "value", value: Object.freeze([]) },
  ),
  columns: num({ values: Object.freeze([2, 3]) }),
  presentation: enumOf("cards", "editorial", "featured", "poster"),
  imageAspect: enumOf("auto", "landscape", "square", "portrait"),
  imageFit: withOmission(
    described(
      enumOf("cover", "contain"),
      "cover fills the card and crops each image to imageAspect; contain shows the whole image at imageHeight, never cropped, and needs each image's width and height.",
    ),
    { kind: "value", value: "cover" },
  ),
  imageHeight: described(
    enumOf(...Object.keys(IMAGE_ROW_HEIGHTS)),
    `${IMAGE_ROW_HEIGHT_HELP} Only with imageFit contain, where it is medium when left out; refused otherwise.`,
  ),
  imageAlign: described(
    enumOf("start", "center", "end"),
    "Where each whole image sits across its card, not the text: start is the left edge and end the right edge in a left-to-right page. Only with imageFit contain, where it is start when left out; refused otherwise.",
  ),
  imageSpacing: described(
    shape({
      top: described(enumOf(...CARD_IMAGE_SPACING_NAMES), CARD_IMAGE_SPACING_SIDE_HELP("top", "none with cover and small with contain")),
      bottom: described(enumOf(...CARD_IMAGE_SPACING_NAMES), CARD_IMAGE_SPACING_SIDE_HELP("bottom", "none")),
      start: described(
        enumOf(...CARD_IMAGE_SPACING_NAMES),
        CARD_IMAGE_SPACING_SIDE_HELP("left edge (start)", "none with cover and text with contain"),
      ),
      end: described(
        enumOf(...CARD_IMAGE_SPACING_NAMES),
        CARD_IMAGE_SPACING_SIDE_HELP("right edge (end)", "none with cover and text with contain"),
      ),
    }),
    "Space around each card image; name only the sides to change, and a side left out keeps its default for the fit. With imageFit contain, start moves an image aligned to start and end moves one aligned to end; otherwise they only limit how wide the image can be.",
  ),
  interaction: describedEnum({
    none: "No hover effect.",
    lift: "On hover or focus a card rises and casts a shadow (none on editorial cards).",
    zoom: "On hover a card's image scales up inside its frame; has no effect on a whole image (imageFit contain).",
    "caption-reveal": "Each card's description is hidden until hover or keyboard focus; it always shows on touch screens, with reduced motion and on cards without a link. The title is always shown.",
    press: "A card rests on a shadow, moves toward it on hover and presses flat when pressed. It reads as a press when theme shadow levels 1 and 2 are hard offsets; see 'help theme'.",
  }),
  borderWidth: num({
    integer: true,
    minimum: 0,
    description: "Pixel border around each card; the grid itself is never framed. 0 boxes nothing. mediaBorderWidth frames the card images instead.",
  }),
  mediaBorderWidth: borderLength({ description: MEDIA_FRAME_HELP("each card image") }),
});

/** `ImageBannerData`. */
const IMAGE_BANNER = Object.freeze({
  image: image(),
  altText: str(),
  descriptionMode: Object.freeze({ ...enumOf(...IMAGE_DESCRIPTION_MODES), nullable: true }),
  overlayText: str(),
  // One supporting sentence and at most one link under the headline: the copy
  // stack Espalier 6.1 lays out with a bounded measure (TR00819).
  supportingText: boundedStr(280),
  action: Object.freeze({ ...HERO_ACTION, nullable: true }),
  fontSize: enumOf("large", "standard", "small"),
  focus: shape({
    x: num({ minimum: 0, maximum: 1 }),
    y: num({ minimum: 0, maximum: 1 }),
  }),
  ratio: enumOf("4/1", "3/1", "2/1"),
  compactRatio: enumOf("", "2/1", "3/2", "1/1"),
  // `ratio` keeps the wide/compact shape, capped at the viewport space below
  // the site header; `viewport` fills exactly that space (TR00413).
  heightMode: enumOf("ratio", "viewport"),
  contentPosition: enumOf(
    "bottom-start",
    "bottom",
    "bottom-end",
    "center",
    "top-start",
    "top",
    "top-end",
    "middle-start",
    "middle-end",
  ),
  // Below the compact width the copy stays over the image, or moves into a
  // band under it when the narrow crop has no quiet region.
  compactPlacement: enumOf("overlay", "below"),
  contentGutter: enumOf("frame", "page"),
  followingSpacing: enumOf("standard", "compact"),
  scrim: enumOf("auto", "none", "flat", "top", "bottom", "left", "right", "radial"),
  scrimStrength: enumOf("soft", "medium", "strong"),
  // Finish a directional scrim's anchored edge at full alpha so the banner
  // joins the adjoining band without a seam (Espalier 4.17.0 scrim-edge).
  scrimEdge: enumOf("none", "flush"),
  bannerScheme: enumOf("auto", "light", "dark"),
  // Drop-shadow strength applied to the overlay text.
  textShadow: enumOf("none", "light", "medium", "strong"),
  // A built-in or application-registered Espalier texture name.
  texture: textureName(),
  textureScale: enumOf("fine", "medium", "coarse"),
  imageMotion: enumOf("none", "slow-zoom", "drift-start", "drift-end", "parallax-subtle", "parallax"),
});

/** The `W:H` form of a video's aspect ratio, as the published renderer and the editor accept it. */
const VIDEO_ASPECT_RATIO_PATTERN = "^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$";
const VIDEO_ASPECT_RATIO_RE = new RegExp(VIDEO_ASPECT_RATIO_PATTERN, "u");

/** Shown with both video blocks: the two optional fields follow the same site settings images use. */
const MEDIA_PRESENTATION_HELP =
  "Leave maxHeight and borderWidth out to follow the site's image max height and border; set maxHeight (a viewport or fixed height such as 50vh or 30rem, a bare percentage such as 50% for that share of the screen height, or none; a percentage inside calc() is ignored and the site height applies) or borderWidth (such as 4px, or 0 for no border) to override them for this block. The frame is never wider than the video's own pixel size.";

/**
 * `VideoData`. The page names a library video by id and nothing about where it
 * is served: the generator resolves the id at publish time and refuses a video
 * that is not `ready` or not this site's own. Delivery URLs are not authorable
 * here, so a `delivery` key is refused like any other unknown field. The poster,
 * caption and ratio are the video's own (TR01184), so a block carrying one is
 * refused the same way.
 */
const VIDEO = Object.freeze({
  videoId: Object.freeze({ kind: "uuid", required: true }),
  maxHeight: cssLength({ allowNone: true }),
  borderWidth: cssLength(),
});

/**
 * `VideoEmbedData`. A YouTube or Vimeo video is stored as its provider and id,
 * never as a link: the published page builds the player URL from the pair. A
 * Markdown component fence may name the video by `url` instead, and
 * `expandComponentAuthoringShorthand` reduces it to the pair before validation.
 */
const VIDEO_EMBED = Object.freeze({
  provider: Object.freeze({ ...enumOf("youtube", "vimeo"), required: true }),
  videoId: boundedStr(32, { required: true, nonWhitespace: true }),
  title: boundedStr(200, { required: true, nonWhitespace: true }),
  poster: image(),
  aspectRatio: str({
    pattern: VIDEO_ASPECT_RATIO_RE,
    patternSource: VIDEO_ASPECT_RATIO_PATTERN,
    patternDescription: "two whole numbers of at most three digits joined by a colon, such as 16:9",
  }),
  maxHeight: cssLength({ allowNone: true }),
  borderWidth: cssLength(),
});
const SPACER = Object.freeze({
  height: enumOf("small", "medium", "large"),
  showDivider: bool(),
  dividerStyle: enumOf("solid", "dashed", "dotted"),
  dividerWidth: num({ integer: true, minimum: 1 }),
});

/**
 * A form defined under Site → Forms (or with `forms push`), placed by key. The
 * workspace names a form by its key so the same files push to any site; the site
 * stores the form's id, and `pages push` and `pages pull` translate between the
 * two (TR01216). The key is checked against the site's forms when the page is
 * pushed, not here: this table only knows the shape.
 */
const optionalFormText = (max) => str({ nullable: true, description: `Optional plain text limited to ${max} Unicode characters.` });
const FORM = Object.freeze({
  // Required: a placement with no form chosen can never publish, so it is refused here, not at deploy.
  formKey: str({ required: true, nonWhitespace: true }),
  layout: enumOf("compact"),
  width: str({ description: "Use reading to align with prose, content to fill the content well, or a string such as 47.25 for a custom width from 20 to 72 rem in 0.25 rem steps. Omit to inherit." }),
  compact: COMPACT_PANEL,
  heading: optionalFormText(FORM_PLACEMENT_TEXT_LIMITS.headingMaxScalars),
  introduction: optionalFormText(FORM_PLACEMENT_TEXT_LIMITS.introductionMaxScalars),
  context: str({ nullable: true, description: "A name declared by both site themes. Omit it to inherit the surrounding context." }),
  finePrint: shape({
    text: optionalFormText(FORM_PLACEMENT_TEXT_LIMITS.finePrintTextMaxScalars),
    linkLabel: optionalFormText(FORM_PLACEMENT_TEXT_LIMITS.finePrintLinkLabelMaxScalars),
    linkUrl: str({ nullable: true, description: "Use taproot-legal:<purpose> for a mapped document (for example, taproot-legal:privacy), an HTTPS URL or a root-relative site path. Supply linkLabel with it." }),
  }, { nullable: true }),
});

/**
 * The image field table an image spec validates against. The shared table
 * leaves alt and dimensions optional; a spec that requires them swaps in
 * stricter entries at the same positions so canonical order is unchanged.
 * Inherited alt is delivery state, removed before a workspace round trip.
 */
function imageFieldsFor(spec, value) {
  const altRequired = spec.altRequired && value?.descriptionMode !== "inherit";
  if (!altRequired && !spec.dimensionsRequired) return COMPONENT_IMAGE_FIELDS;
  return Object.freeze({
    ...COMPONENT_IMAGE_FIELDS,
    ...(spec.dimensionsRequired
      ? {
        width: num({ integer: true, minimum: 1, required: true }),
        height: num({ integer: true, minimum: 1, required: true }),
      }
      : {}),
    ...(altRequired
      ? {
        alt: str({
          required: true,
          nonWhitespace: true,
          // What the author can act on: in Markdown the alt is the media manifest's, not the fence's.
          blankDetail: "alt text that names the picture or its destination; in Markdown the alt comes from the "
            + "media manifest entry the image path names",
        }),
      }
      : {}),
  });
}

/**
 * `ImageRowData` (TR01322). A row of pictures carries no other text, so every
 * image needs alt text and the dimensions the row sizes it by.
 */
const IMAGE_ROW = Object.freeze({
  items: list(
    shape({
      image: image({ required: true, altRequired: true, dimensionsRequired: true }),
      url: safeUrl(),
    }),
    { minItems: 1, maxItems: registry.components["image-row"].maxItems, required: true },
  ),
  height: described(enumOf(...Object.keys(IMAGE_ROW_HEIGHTS)), IMAGE_ROW_HEIGHT_HELP),
  align: described(
    enumOf("start", "center", "end"),
    "Where the images sit when they do not fill the row: start is the left edge and end the right edge in a "
      + "left-to-right page.",
  ),
  mediaBorderWidth: borderLength({ description: MEDIA_FRAME_HELP("every image in the row") }),
});

/**
 * `ProductGridData` (TR01323). The registry owns the text bounds, the item cap
 * and the crop shape; the generator's readiness check and the editor read the
 * same entry, so no side can drift. Blank optional text counts as absent on
 * every side; the cross-field hook below decides the button pair and the
 * price note.
 */
const PRODUCT_GRID_ENTRY = registry.components["product-grid"];
const PRODUCT_GRID_LIMITS = PRODUCT_GRID_ENTRY.limits;
const PRODUCT_GRID_BUTTON_TEXT_NOTE = "Keep it short; long text is cut off in narrow columns.";
const PRODUCT_GRID = Object.freeze({
  items: list(
    shape({
      image: image(),
      title: boundedStr(PRODUCT_GRID_LIMITS.title, { required: true, nonWhitespace: true }),
      price: described(boundedStr(PRODUCT_GRID_LIMITS.price), "Free text, such as \"$145\", \"From $30\" or \"Free\"."),
      priceNote: described(boundedStr(PRODUCT_GRID_LIMITS.priceNote), "Shown beside the price, such as \"per month\"; refused without a price."),
      badge: boundedStr(PRODUCT_GRID_LIMITS.badge),
      description: boundedStr(PRODUCT_GRID_LIMITS.description),
      features: list(
        described(boundedStr(PRODUCT_GRID_LIMITS.feature, { nonWhitespace: true }), "One line each; a line break inside a feature is refused."),
        { maxItems: PRODUCT_GRID_LIMITS.features },
      ),
      buttonText: described(
        boundedStr(PRODUCT_GRID_LIMITS.buttonText),
        `${PRODUCT_GRID_BUTTON_TEXT_NOTE} Needs a buttonUrl, and a buttonUrl needs it.`,
      ),
      buttonUrl: safeUrl(),
      highlighted: bool(),
      cropState: CROP_STATE,
    }),
    { minItems: 1, maxItems: PRODUCT_GRID_ENTRY.maxItems, required: true },
  ),
  columns: num({ values: Object.freeze([2, 3, 4]) }),
  density: described(enumOf("standard", "compact"), "compact tightens the card padding and gaps; nothing is hidden."),
  borderWidth: num({
    integer: true,
    minimum: 0,
    description: "Pixel border around each card; 0 boxes nothing. A highlighted card always draws at least 2px.",
  }),
});

function deepFreeze(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

const HTTPS_URL_DESCRIPTION =
  `an absolute https URL without credentials, at most ${SOCIAL_LINK_URL_MAX_LENGTH} characters, to a domain name of unaccented letters, digits and hyphens`;
const UNSUPPORTED_DOMAIN_NOTE =
  "Domain names with accented or non-English letters are not supported here; use a footer bottom link for that site.";
const SOCIAL_LINKS_ENTRY = registry.components["social-links"];
const SOCIAL_PLATFORM_KEYS = socialPlatforms.platforms.map((platform) => platform.key);
const SOCIAL_LINKS_SIZE_HELP = `The icon's edge: ${
  Object.entries(SOCIAL_LINKS_ENTRY.sizes).map(([name, rem]) => `${name} ${rem} (${Number.parseFloat(rem) * 16}px)`).join(", ")
} at a 16px root.`;
/** Social links (TR01324): the registry entry owns the cap, the label length and the sizes; the shared rule owns the address. */
const SOCIAL_LINKS = Object.freeze({
  items: list(
    shape({
      platform: described(
        Object.freeze({ ...enumOf(...SOCIAL_PLATFORM_KEYS), required: true }),
        `The platform whose icon the link shows: ${
          socialPlatforms.platforms.map((platform) => `${platform.key} (${platform.name})`).join(", ")
        }. other is any website and needs a label.`,
      ),
      url: safeUrl({ https: true }),
      label: described(
        boundedStr(SOCIAL_LINKS_ENTRY.limits.label),
        "The name screen readers announce instead of the platform name, shown beside the icon when showLabels is true; required for other, and a blank one is refused.",
      ),
    }),
    { minItems: 1, maxItems: SOCIAL_LINKS_ENTRY.maxItems, required: true },
  ),
  size: described(enumOf(...Object.keys(SOCIAL_LINKS_ENTRY.sizes)), SOCIAL_LINKS_SIZE_HELP),
  align: described(enumOf("start", "center", "end"), "Where the row sits across the page: start, center or end."),
  showLabels: described(bool(), "Show each link's text beside its icon; when false the text is read by screen readers only."),
});

function component(fields, displayName, summary, defaultData, accessibility, example, authoring) {
  return deepFreeze({
    fields,
    displayName,
    summary,
    defaultData,
    accessibility,
    example,
    ...(authoring ? { authoring } : {}),
  });
}

/**
 * The executable component registry. Validation, canonicalization, and
 * reference help all consume these same records. A component cannot acquire a
 * schema without also declaring its defaults, accessibility guidance, and a
 * validator-backed example.
 */
const COMPONENT_DEFINITIONS = Object.freeze({
  "hero-section": component(
    HERO_SECTION,
    "Hero Section",
    "Content-first introduction with a display-capable title, two actions, and optional content media.",
    {
      overline: "",
      title: "Welcome",
      titleSize: "normal",
      lead: "",
      leadSize: "normal",
      primaryAction: { label: "Learn more", url: "/" },
      secondaryAction: null,
      alignment: "start",
      media: null,
      mediaArrangement: "split",
      mediaPosition: "after",
      mediaWidth: "equal",
    },
    [
      "Use a descriptive alt value on every meaningful image; use an empty alt value only for decorative imagery.",
      "Action labels should describe their destination or action instead of using generic text such as 'Click here'.",
      "The secondary action is an outline button by default. It casts the theme's button shadow only when the theme sets --esp-button-outline-background in componentProperties; with the solid style it keeps the theme shadow.",
      "The hero title is the page's h1 when nothing earlier is, and an h2 after an earlier h1; do not add an h1 around it.",
    ],
    {
      overline: "Riverbend Hot Yoga · Elm Harbor",
      title: "Come as you are. Leave feeling stronger.",
      titleSize: "display",
      lead: "Hot yoga, barre, and wellness practices for every body.",
      leadSize: "normal",
      primaryAction: { label: "View class schedule", url: "/classes" },
      secondaryAction: { label: "Meet the studio", url: "/about" },
      secondaryActionStyle: "text",
      alignment: "start",
      media: {
        imageId: "3f1c2b4a-5d6e-4f70-8a91-b2c3d4e5f607",
        src: "https://static.example.test/site/img/riverbend-studio.webp",
        urls: [{ minWidth: 640, url: "https://static.example.test/site/img/riverbend-studio-640.webp" }],
        width: 1600,
        height: 1067,
        alt: "A welcoming hot yoga class at Riverbend Wellness",
      },
      mediaArrangement: "split",
      mediaPosition: "after",
      mediaWidth: "wide",
    },
  ),
  "cta": component(
    CTA,
    "Call to Action",
    "Focused prompt with supporting copy, a button, and optional media and panel artwork.",
    {
      heading: "",
      description: "",
      buttonText: "",
      buttonUrl: "",
      variant: "primary",
      borderWidth: 0,
      imagePosition: "top",
      mediaImage: null,
    },
    [
      "Button text must describe its action or destination.",
      "Give meaningful media a descriptive alt value and decorative media an empty alt value.",
      CTA_ART_GUIDANCE,
    ],
    {
      heading: "Ready to begin?",
      description: "Reserve a place in this week's introductory class.",
      buttonText: "Reserve a class",
      buttonUrl: "/classes/intro",
      variant: "primary",
      decoration: {
        image: {
          imageId: "80380269-2d94-4d2a-aabc-e21e18b9beb0",
          src: "https://static.example.test/rocket.webp",
          urls: [{ minWidth: 640, url: "https://static.example.test/rocket.webp" }],
        },
        paint: "original",
        anchor: "bottom-end",
        inlineSizePercent: 42,
        hideAtCompact: true,
      },
    },
  ),
  "testimonial": component(
    TESTIMONIAL,
    "Testimonials",
    "Attributed quotations displayed in a grid or timed carousel.",
    {
      source: "manual",
      maxItems: TESTIMONIAL_MAX_ITEMS.default,
      reviewSelection: "newest",
      reviewIds: [],
      showAll: false,
      showProfileSummary: false,
      items: [{ quote: "", authorName: "", authorTitle: "", authorImage: null }],
      columns: 1,
      carousel: false,
      interval: 5000,
      borderWidth: 0,
    },
    [
      "Identify the speaker with authorName; use authorTitle when it gives useful context.",
      "Author images need descriptive alt text unless they are purely decorative.",
      "Keep carousel intervals long enough for the full quotation to be read.",
      "Set carousel:true for directional previous/next arrows, dot navigation and a play/pause control. Navigation or keyboard focus pauses rotation; reduced-motion users get manual navigation without sliding or automatic rotation.",
      "Use real attributed reviews, or clearly label fictional demo reviews. Never imply invented testimonials are genuine customer endorsements.",
      "Set source:\"google-reviews\" only for a site with a connected Google profile; the published page shows the selected reviews with their reviewer names and a link to read all reviews on Google, and shows nothing until the profile has reviews it can show.",
      "A Google Testimonial shows the newest reviews unless reviewSelection is \"chosen\". Choose reviews in the app: it writes their ids into reviewIds, and a pulled page carries them. Keep an id exactly as pulled, because no command lists reviews and a made-up id shows nothing.",
      "A quotation's own line breaks are kept on the published page.",
      "Set showAll:true on a Google Testimonial with the newest selection to list up to the newest 200 reviews that can be shown on a page of its own, such as one titled Reviews; reviews hidden in Marketing, without text or below the minimum rating stay off it. Set showProfileSummary:true to show Google's average rating and total number of reviews above the reviews, with links to read and to write reviews.",
    ],
    {
      items: [{
        quote: "The coaches made the first session feel welcoming.",
        authorName: "Alex Rivera",
        authorTitle: "Member",
        authorImage: null,
      }],
      columns: 1,
      carousel: false,
    },
  ),
  "feature-grid": component(
    FEATURE_GRID,
    "Feature Grid",
    "Two-to-four-column collection of features with optional icons and links.",
    {
      items: [{ icon: null, title: "", description: "", url: "" }],
      columns: 3,
      iconSize: "medium",
      borderWidth: 0,
    },
    [
      "Each linked item needs a title that remains meaningful as link text.",
      "Icon images need descriptive alt text when they convey information; otherwise use an empty alt value.",
      "Item title and description are plain text: an item's url makes the whole item the link, and no link can be placed inside the text. Put linked prose in a paragraph beside the grid.",
      "iconSize sets the icon box: small 3rem (48px), medium 6rem (96px), large 10rem (160px), xlarge 16rem (256px) at a 16px root.",
      "Icons are cropped to a square and framed by the site's image border. For badges, logos or any picture that must keep its shape, use the image-row component instead, or a card-grid with imageFit contain when each needs a card.",
    ],
    {
      items: [
        { icon: null, title: "Personal coaching", description: "A plan shaped around your goals.", url: "/coaching" },
        { icon: null, title: "Flexible classes", description: "Morning and evening sessions.", url: "/classes" },
      ],
      columns: 2,
      iconSize: "medium",
    },
  ),
  "spacer": component(
    SPACER,
    "Spacer",
    "Intentional vertical separation with an optional decorative divider.",
    { height: "medium", showDivider: false, dividerStyle: "solid", dividerWidth: 1 },
    [
      "Do not use spacing alone to communicate document structure; keep headings and landmarks semantic.",
      "Blocks already sit one gap apart, set by the site's blockSpacing (help settings). A spacer adds its height to "
      + "that gap: after text the gap is the spacer's height plus one gap, and between two components it is one gap, "
      + "the height, and one gap. Review spacers placed to work around tight spacing, and remove ones that are no "
      + "longer needed.",
    ],
    { height: "large", showDivider: true, dividerStyle: "solid", dividerWidth: 1 },
  ),
  "latest-posts": component(
    LATEST_POSTS,
    "Latest Posts",
    "Generation-time list of published pages, optionally filtered by page type and authored tags.",
    {
      count: 6,
      columns: 3,
      pageTypes: [],
      showPinned: true,
      highlightFirst: false,
      showDescription: true,
      showDate: true,
      showAuthor: false,
      borderWidth: 1,
      bannerScheme: "auto",
      interaction: "grow",
    },
    [
      "Use tags with tagMatch any (the default) or all. Names are case-insensitive. Omit tags or pass [] for no tag filter.",
      "Assign the tags to pages first or in the same pages push. Validate warns about names absent from the pulled catalog. Pages push refuses them before sending pages, and deploy checks against the current site catalog.",
      "The listing skips its own page. Tagged lists exclude member-only pages. Pinned matches come first by default, then newest by displayed date.",
      "The count defaults to 6. Set count to the string all for every match, with no listing cap or pagination. Thumbnails load lazily.",
      "No matches render no grid. Taproot does not generate tag pages. Create a free-form page and place the listing in its body.",
    ],
    {
      count: 6,
      columns: 3,
      pageTypes: ["TEMPLATE_TYPE_ARTICLE", "TEMPLATE_TYPE_FREE_FORM"],
      showPinned: true,
      highlightFirst: true,
      showDescription: true,
      showDate: true,
      showAuthor: false,
      borderWidth: 1,
      bannerScheme: "dark",
    },
  ),
  "card-grid": component(
    CARD_GRID,
    "Card Grid",
    "Two- or three-column collection of linked cards with optional images.",
    {
      cards: [{ image: null, title: "", description: "", linkUrl: "" }],
      columns: 3,
      presentation: "cards",
      imageAspect: "landscape",
      interaction: "lift",
      borderWidth: 0,
    },
    [
      "Every linked card needs a title that describes its destination.",
      "Card images need descriptive alt text unless they are decorative.",
      "Card title and description are plain text: a card's linkUrl makes the whole card the link, and no link can be placed inside the text. Put linked prose in a paragraph beside the grid.",
      "Images are cropped when imageFit is cover, the default: each is cut to the fixed imageAspect, while imageAspect auto follows the picture's own shape up to the page's height cap. imageFit contain never crops; it shows the whole image.",
      "For a logo or mark use imageFit contain with a tightly cropped file that has no built-in padding, and set the size with imageHeight and the space around it with imageSpacing, not by padding the file.",
      `imageHeight sets the height of a whole image: ${IMAGE_ROW_HEIGHT_SIZES} at a 16px root. Width follows the image's shape, and an image wider than its card shrinks to fit.`,
      "imageHeight and imageAlign are refused with cover, and when imageFit is left out, which means cover. With contain, imageHeight is medium and imageAlign is start when left out. imageAlign moves the image only, never the text.",
      `imageSpacing is an object with any of top, bottom, start and end, each ${CARD_IMAGE_SPACING_VALUES}. It works with either fit.`,
      "A side left out of imageSpacing keeps its default, so name only the sides to change. Defaults for cover: none on every side. Defaults for contain: top small, bottom none, start and end text.",
      "imageFit contain needs each card image's width and height, which media upload records; a card image with a missing or zero size is refused.",
      "A card with a saved crop shows that crop under contain; replace the image with the whole file to show all of it. The Zoom interaction has no effect on a whole image.",
    ],
    {
      cards: [
        {
          image: null,
          title: "Beginner program",
          description: "Build a sustainable foundation.",
          linkUrl: "/programs/beginner",
        },
        {
          image: null,
          title: "Strength program",
          description: "Progressive coaching for experienced members.",
          linkUrl: "/programs/strength",
        },
      ],
      columns: 2,
      presentation: "featured",
      imageAspect: "landscape",
      interaction: "lift",
      borderWidth: 1,
      mediaBorderWidth: "4px",
    },
  ),
  "image-banner": component(
    IMAGE_BANNER,
    "Image Banner",
    "Wide responsive image with focal point, optional overlay text, scrim, and texture.",
    {
      image: null,
      altText: "",
      overlayText: "",
      supportingText: "",
      action: null,
      fontSize: "large",
      focus: { x: 0.5, y: 0.5 },
      ratio: "3/1",
      compactRatio: "3/2",
      heightMode: "ratio",
      contentPosition: "center",
      compactPlacement: "overlay",
      contentGutter: "frame",
      followingSpacing: "standard",
      scrim: "auto",
      scrimStrength: "medium",
      scrimEdge: "none",
      bannerScheme: "auto",
      textShadow: "none",
      texture: "none",
      textureScale: "medium",
      imageMotion: "none",
    },
    [
      "Set altText to describe meaningful banner imagery; leave it empty only when the image is decorative.",
      "Choose a scrim and scheme that keep overlay text readable across the image.",
      "For a full-bleed photograph with text aligned to the surrounding page well, set contentGutter to page. followingSpacing: compact reduces the top padding of an immediately following section so a bottom banner heading reads with its supporting paragraph. Use a banner-only contentPadding: none section followed by a standard text section; keep their theme contexts consistent. Defaults preserve frame-edge text and standard section spacing.",
      "scrimEdge: flush finishes a directional scrim at full strength where it meets the page, so a full-bleed banner dissolves into the band below instead of ending at a visible line. It requires the arrangement above: a banner-only contentPadding: none section immediately followed by a section in the same theme context. It is inert when scrim is none, flat, or radial, and it stops being seamless when bannerScheme pins a polarity the page scheme does not share, because the scrim ink is then a derived color rather than the adjoining band's own. Default none; add it deliberately, per banner.",
      "Compose around the actual photograph: identify the meaningful subject and a quiet area for copy. Do not cover faces, product details, or high-detail edges. A focal point controls cropping, not text placement; inspect wide and compact crops separately. Keep the subject's face, ears, and other identifying details inside the compact frame, including at both ends of parallax travel. Adjust focus toward the subject rather than reusing a generic center; reduce motion or choose a roomier crop if preserving the subject requires it.",
      "Use contentPosition to place copy in that quiet area, not automatically in the center: top, middle and bottom rows, each at start, center or end (middle-start and middle-end sit at mid-height against an edge; start and end mirror for right-to-left text). Keep one dominant message; if the photo has no safe text area, use a split hero or a separate text section instead of forcing an overlay.",
      "The copy is a stack: overlayText is the headline, supportingText one optional supporting sentence (280 characters at most) set in the lead type, and action at most one link ({ label, url } with a safe URL, or null). The stack keeps its own spacing and a bounded line length, so long copy does not run the width of a wide banner, and the link is a real keyboard-reachable link with a visible focus ring. A headline alone lays out as before.",
      "compactPlacement: below moves the copy into a band under the image at compact widths, on the banner scheme's own surface, for a crop that keeps its subject but loses the quiet region the copy sat on. Default overlay keeps the copy over the image. The banner grows instead of clipping when enlarged text or long labels need the room, past the height left below the site header if it must, and returns to its shape once the copy fits.",
      "Use the rule of thirds as a composition guide: consider the subject near one third and a compact text group in quiet space on the opposite side. Golden-ratio proportions are optional alternatives, not a proven engagement formula. Neither guide overrides legibility, the actual subject, or the compact crop. contentPosition values are edge, middle and center anchors, not exact third or golden-ratio coordinates; do not invent unsupported positioning properties.",
      "Check contrast behind the actual letters at both motion endpoints and both themes: WCAG AA requires 4.5:1 for ordinary text and 3:1 for qualifying large text. A text shadow alone is not a contrast guarantee. Keep text and actions stationary; recheck at mobile widths and enlarged text.",
      "Prefer parallax-subtle or parallax when motion is useful: motion follows the reader's scrolling and stops when they stop. Infinite ambient loops are an explicit art-direction choice, not the default recommendation.",
      "imageMotion is optional and defaults to none. slow-zoom is a cinematic 18% zoom over 6 seconds, alternating; drift-start and drift-end travel horizontally over 8 seconds with a 14% safety crop.",
      "These retuned ambient presets affect existing published banners when their shared runtime updates, without a per-site republish. Preview existing sites before rolling out the runtime.",
      "parallax-subtle and parallax are scroll-linked image motion, not autoplay: scroll to see them. Published pages prefer CSS view timelines and use a platform-owned JavaScript fallback in unsupported browsers, including Firefox; authors need no custom code. Both paths respect reduced motion. They travel vertically by +/-4% and +/-8% of image height with 12% and 22% overscan. Keep focal subjects away from edges; overlay text remains stationary in its frame.",
      "All image motion is disabled for prefers-reduced-motion. Without native view timelines and JavaScript, parallax remains static. Choose one motion per banner; never put essential text in the raster image.",
    ],
    {
      image: null,
      altText: "",
      overlayText: "Train together",
      supportingText: "Small classes, every morning, for every level.",
      action: { label: "See the schedule", url: "/classes" },
      focus: { x: 0.5, y: 0.35 },
      heightMode: "ratio",
      contentPosition: "middle-start",
      compactPlacement: "below",
      scrim: "bottom",
      scrimStrength: "medium",
      texture: "paper",
      imageMotion: "parallax-subtle",
    },
  ),
  "form": component(
    FORM,
    "Form",
    "A form from Site → Forms that visitors fill in and submit.",
    {},
    [
      "Set formKey to the key of an existing form ('forms push' creates it); 'pages push' refuses an unknown or archived key, and the site stores the form's id, not the key.",
      "The button text and what happens after a response is sent belong to the form, not the page: set submit_label and after_submit in the form's file (see 'help forms').",
      "Use layout: compact inside an article for a form whose only fields are a required contact email and, optionally, one consent checkbox. An email alone puts the box and the button on one row. Omit layout for the standard arrangement. If the selected form version no longer fits, it uses the standard layout.",
      "The form's field labels are its accessible names; write each so it makes sense out of context.",
      "Use heading and introduction for text above the form, and finePrint below Submit. Fine print can contain text, linkLabel with linkUrl, or both. Choose context from both site themes.",
      "Use compact.edgeToEdge for the available panel edges and compact.borderWidth to size only the phone panel outline. Zero removes it. Layout compact is the separate one-row signup control.",
      "Set width to reading, content, or a custom string such as \"47.25\". A reusable Form reference can set width alongside reusableKey. That value overrides the reusable definition, which overrides the site width, formBoxWidth in site-publishing-preferences.json. A direct form inherits the site width when omitted.",
      "An unset site width keeps the existing 60ch cap. Explicit Content fills the available well. If the published width is still unset, Settings > Restore published settings (above the tabs) restores the cap and replaces all draft settings. Deploy changes to the site default. Compact edge-to-edge takes priority on phones.",
      "Edit shared presentation in settings/reusable-blocks.json. Pull an existing page before adding, editing or removing its inline form presentation.",
    ],
    { formKey: "newsletter", layout: "compact", width: "reading" },
  ),
  "video": component(
    VIDEO,
    "Video",
    "A video from the site's library that plays when the visitor presses play; the page reads only the start of the file before then.",
    {},
    [
      "The poster, the caption and the shape are the video's own and show wherever it is placed: set the title, caption and poster on the site's Videos page. The caption tells a visitor what the video is about and is also the player's accessible name.",
      "A video with spoken content needs captions or a transcript in the page text; the player does not generate them.",
    ],
    {
      videoId: "7c5e2b1a-9d3f-4a68-b0c4-1e2f3a4b5c6d",
    },
    { notes: [MEDIA_PRESENTATION_HELP] },
  ),
  "video-embed": component(
    VIDEO_EMBED,
    "Video embed",
    "A YouTube or Vimeo video shown as a poster and a play button; nothing from the provider loads until the visitor presses play.",
    {},
    [
      "Set title to what the video is about; it names the play button and the player for assistive technology.",
      "A video with spoken content needs captions turned on at the provider or a transcript in the page text.",
      "Leave poster out and 'pages push' copies the provider's thumbnail into the site's images and sets it (once per video), or set poster to one of the site's images. The published page never loads anything from the provider before the visitor presses play; if the copy is refused the block is sent with no poster.",
    ],
    {
      provider: "youtube",
      videoId: "dQw4w9WgXcQ",
      title: "A walk through the studio before your first class.",
      aspectRatio: "16:9",
    },
    {
      notes: [
        MEDIA_PRESENTATION_HELP,
        "In a Markdown fence, give the video as url (a YouTube or Vimeo link) and title instead of provider and videoId; the CLI reduces the link to provider and videoId before it validates or sends the page.",
        "A link that is not an accepted YouTube or Vimeo video gets a one-line refusal that names the links it accepts.",
        "url together with provider or videoId is refused: give the video one way.",
        "Stored blocks and .pm.json sources hold only provider and videoId; url is never stored.",
      ],
      markdownExample: "```component:video-embed\n{\"url\": \"https://youtu.be/dQw4w9WgXcQ\", \"title\": \"A walk through the studio before your first class.\"}\n```",
    },
  ),
  "image-row": component(
    IMAGE_ROW,
    "Image Row",
    "A wrapping row of pictures at one height, each with alt text and an optional link, never cropped and unframed unless mediaBorderWidth is set.",
    { height: "medium", align: "start" },
    [
      "Every image needs alt text unless its descriptionMode is inherit, in which case the inherited description must resolve to non-blank text before deployment. A row of pictures carries no other text. For a linked image the alt is the link's name, so name the destination or action, such as \"Download on the App Store\"; for an unlinked image, describe the picture.",
      "In Markdown the alt comes from the media manifest entry the image path names; a blank alt is refused.",
      "Each image keeps its own shape at the chosen height and is never cropped; it is unframed unless you set mediaBorderWidth, which frames every image in the row. An image wider than the row shrinks to fit. Width and height are required so the row can size the image; media upload records them.",
      "A link to another site opens in a new tab with nothing to set. The site's own addresses, relative paths, mailto: and tel: links open in the same tab.",
    ],
    {
      items: [
        {
          image: {
            imageId: "6b2d7c4e-1f3a-4b5c-9d8e-7f6a5b4c3d2e",
            src: "https://static.example.test/site/img/app-store-badge.webp",
            urls: [{ minWidth: 240, url: "https://static.example.test/site/img/app-store-badge-240.webp" }],
            width: 1200,
            height: 400,
            alt: "Download on the App Store",
          },
          url: "https://apps.apple.com/app/id123456789",
        },
        {
          image: {
            imageId: "7c3e8d5f-2a4b-4c6d-8e9f-6a5b4c3d2e1f",
            src: "https://static.example.test/site/img/google-play-badge.webp",
            urls: [{ minWidth: 240, url: "https://static.example.test/site/img/google-play-badge-240.webp" }],
            width: 1350,
            height: 400,
            alt: "Get it on Google Play",
          },
          url: "https://play.google.com/store/apps/details?id=example",
        },
      ],
      height: "small",
      align: "start",
      mediaBorderWidth: "2px",
    },
  ),
  "product-grid": component(
    PRODUCT_GRID,
    "Product Grid",
    "Equal-height cards for things to buy or book: a title, free-text price and price note, badge, description, features and one button each, linking to any checkout.",
    { columns: 3, density: "standard", borderWidth: 0 },
    [
      "A button's visible text is its accessible name, and the product's title heads the same list item, so \"Buy now\" on every card reads with its product. Say what the button does, such as \"Buy now\" or \"Book a trial\".",
      PRODUCT_GRID_BUTTON_TEXT_NOTE,
      "buttonText and buttonUrl go together: text without an address and an address without text are both refused. A button to another site opens in a new tab with nothing to set. The site's own addresses, relative paths, mailto: and tel: links open in the same tab.",
      "price is free text (\"From $30\", \"Free\"); priceNote is shown beside it and refused without a price.",
      "An image is optional and cropped to 16:9. Its alt may be blank when the title already says what the picture shows; in Markdown the alt comes from the media manifest entry.",
      "highlighted draws a border of at least 2px (the borderWidth when that is larger) and the badge in the site's action color to mark one card, such as the most popular plan. The grid displays products only: no cart, payments or inventory.",
    ],
    {
      items: [
        {
          image: null,
          title: "Intro offer",
          price: "$49",
          priceNote: "for two weeks",
          badge: "New students",
          description: "Unlimited classes for your first two weeks.",
          features: ["Any class, any time", "No commitment"],
          buttonText: "Buy now",
          buttonUrl: "https://pay.example.test/intro",
          highlighted: false,
        },
        {
          image: null,
          title: "Monthly unlimited",
          price: "$145",
          priceNote: "per month",
          badge: "Most popular",
          description: "Every class on the schedule, plus the sauna.",
          features: ["Unlimited classes", "Sauna included", "Pause any time"],
          buttonText: "Join now",
          buttonUrl: "https://pay.example.test/monthly",
          highlighted: true,
        },
      ],
      columns: 3,
      density: "standard",
      borderWidth: 0,
    },
  ),
  "social-links": component(
    SOCIAL_LINKS,
    "Social Links",
    "A row of links to the site's social profiles, each with its platform's icon, an https address and an optional label.",
    { size: "medium", align: "start", showLabels: false },
    [
      "A link's text is its accessible name: the label if set, else the platform's name. With showLabels false the text is visually hidden and read by screen readers only, so the name is the same either way.",
      "Link only to accounts you control; each platform's brand rules apply to its mark. " + UNSUPPORTED_DOMAIN_NOTE,
      "platform other is any website and needs a label, such as \"Book online\". A link to another site opens in a new tab with nothing to set: a named platform's link publishes rel=\"me noopener noreferrer\", a Website link publishes rel=\"noopener noreferrer\", and a link to the site's own address stays in the same tab.",
    ],
    {
      items: [
        { platform: "instagram", url: "https://www.instagram.com/shywellness" },
        { platform: "facebook", url: "https://www.facebook.com/shywellness", label: "SHY Wellness on Facebook" },
        { platform: "other", url: "https://shywellness.example/book", label: "Book online" },
      ],
      size: "medium",
      align: "start",
      showLabels: false,
    },
  ),
});

export const COMPONENT_TYPES = Object.freeze(Object.keys(COMPONENT_DEFINITIONS));

/** Kept for validation/canonicalization consumers; derived from the registry. */
export const COMPONENT_SHAPES = Object.freeze(Object.fromEntries(
  Object.entries(COMPONENT_DEFINITIONS).map(([type, definition]) => [type, definition.fields]),
));

/**
 * Replaces each image field in parsed component data with
 * `mapImage(value, path)`, following the component's field table. Markdown
 * authoring turns media paths into stored image records this way, and help
 * builds its Markdown examples the other way (TR01187). A value of the wrong
 * shape is passed through for validation to report.
 */
export function mapComponentImages(componentType, data, mapImage) {
  const fields = COMPONENT_SHAPES[componentType];
  return fields !== undefined && isPlainObject(data) ? mapImageFields(fields, data, "", mapImage) : data;
}

function mapImageFields(fields, value, path, mapImage) {
  const mapped = { ...value };
  for (const [name, spec] of Object.entries(fields)) {
    if (Object.hasOwn(value, name)) mapped[name] = mapImageValue(spec, value[name], `${path}/${name}`, mapImage);
  }
  return mapped;
}

function mapImageValue(spec, value, path, mapImage) {
  if (spec.kind === "image") return mapImage(value, path);
  if ((spec.kind === "object" || spec.kind === "cta-decoration") && isPlainObject(value)) {
    return mapImageFields(spec.fields, value, path, mapImage);
  }
  if (spec.kind === "array" && Array.isArray(value)) {
    return value.map((item, index) => mapImageValue(spec.item, item, `${path}/${index}`, mapImage));
  }
  return value;
}

export function getComponentDefinition(componentType) {
  return typeof componentType === "string" && Object.hasOwn(COMPONENT_DEFINITIONS, componentType)
    ? COMPONENT_DEFINITIONS[componentType]
    : undefined;
}

function referenceSchema(spec) {
  switch (spec.kind) {
    case "string":
      return {
        type: "string",
        ...(spec.nonWhitespace ? { minLength: 1, description: "Must contain non-whitespace text." } : {}),
        ...(spec.maximumLength !== undefined ? { maxLength: spec.maximumLength } : {}),
        ...(spec.patternSource !== undefined
          ? { pattern: spec.patternSource, description: `Must be ${spec.patternDescription}.` }
          : {}),
        // A `described()` string says what the text is for (TR01323).
        ...(spec.description ? { description: spec.description } : {}),
      };
    case "safe-url":
      if (spec.https) {
        return {
          type: "string",
          format: "https-url",
          maxLength: SOCIAL_LINK_URL_MAX_LENGTH,
          description: `An ${HTTPS_URL_DESCRIPTION.slice(3)}. ${UNSUPPORTED_DOMAIN_NOTE} A link to another site opens in a new tab with nothing to set.`,
        };
      }
      return {
        type: "string",
        format: spec.allowEmpty === false ? "safe-url" : "safe-url-or-empty",
        description: `${
          spec.allowEmpty === false ? "An" : "Empty, or an"
        } explicit HTTP(S), mailto, or tel URL; a root-relative path that does not begin with //; a fragment; a query; or a relative URL. Backslashes and ASCII control characters are rejected. Contact URLs require a non-empty body and refuse tel:// and mailto:// authority forms. A web address on another site opens in a new tab with nothing to set; the site's own addresses, relative paths, fragments, queries, mailto and tel links do not.`,
      };
    case "css-length":
      return { type: "string", description: `Must be ${describe(spec)}.${spec.description ? ` ${spec.description}` : ""}` };
    case "texture-name":
      return {
        type: "string",
        pattern: "^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$",
        maxLength: spec.maximumLength,
        builtInValues: [...BUILT_IN_IMAGE_TEXTURES],
        applicationRegistered: {
          accepted: true,
          requirement: "Register the texture with Espalier before rendering the page.",
        },
        description:
          "Names outside the built-in list render with no texture until the application registers them with Espalier.",
      };
    case "boolean":
      return { type: "boolean", ...(spec.description ? { description: spec.description } : {}) };
    case "uuid":
      return { type: "string", format: "lowercase-uuid" };
    case "enum":
      return {
        type: "string",
        enum: [...spec.values],
        ...(spec.valueDescriptions ? { valueDescriptions: { ...spec.valueDescriptions } } : {}),
        ...(spec.description ? { description: spec.description } : {}),
      };
    case "number": {
      const schema = { type: spec.integer ? "integer" : "number" };
      if (spec.alternate !== undefined) {
        const { alternate, description, ...numeric } = spec;
        return { anyOf: [referenceSchema(numeric), { type: "string", enum: [alternate] }], description };
      }
      if (spec.values) schema.enum = [...spec.values];
      if (spec.minimum !== undefined) schema.minimum = spec.minimum;
      if (spec.maximum !== undefined) schema.maximum = spec.maximum;
      // A numeric field whose units say nothing about what the number does —
      // `borderWidth` is the case — carries its meaning here so `help
      // component` prints it beside the constraints.
      if (spec.description) schema.description = spec.description;
      return schema;
    }
    case "array":
      return {
        type: "array",
        ...(spec.minItems !== undefined ? { minItems: spec.minItems } : {}),
        maxItems: spec.maxItems ?? MAX_ITEMS,
        items: referenceSchema(spec.item),
      };
    case "cta-decoration":
      return {
        type: "object",
        additionalProperties: false,
        description: spec.description,
        properties: referenceProperties(spec.fields, {}),
      };
    case "object":
      return {
        type: spec.nullable ? ["object", "null"] : "object",
        additionalProperties: false,
        properties: referenceProperties(spec.fields),
        ...(spec.description ? { description: spec.description } : {}),
      };
    case "image":
      return {
        type: spec.required || spec.nonNullable ? "object" : ["object", "null"],
        // What a Markdown component fence takes instead (TR01187).
        markdownType: spec.required || spec.nonNullable ? "string" : ["string", "null"],
        description: `In Markdown, a media path recorded by media upload (such as "media/photo.webp")${
          spec.required || spec.nonNullable ? "" : ", or null"
        }; pages push stores the image record. A .pm.json document carries that record: keep imageId, src, and urls keys so the server can rewrite delivery URLs.${
          spec.altRequired ? " Alt text is required unless descriptionMode is inherit; inherited text must resolve before deployment." : ""
        }${spec.dimensionsRequired ? " Width and height are required." : ""}`,
        additionalProperties: false,
        properties: referenceProperties(spec.decorationImage ? {
          ...COMPONENT_IMAGE_FIELDS,
          urls: list(shape({ minWidth: num({ integer: true, minimum: 1 }), url: str(), type: enumOf("image/webp") }), {
            required: true, minItems: spec.decorationImage.urls.minItems, maxItems: spec.decorationImage.urls.maxItems,
          }),
          width: num({ integer: true, minimum: 1 }),
          height: num({ integer: true, minimum: 1 }),
        } : imageFieldsFor(spec)),
      };
    default:
      throw new TypeError(`Unknown component schema kind '${spec.kind}'.`);
  }
}

function referenceProperties(fields, defaults) {
  return Object.entries(fields).map(([name, spec]) => ({
    name,
    required: spec.required === true,
    ...(defaults === undefined
      ? {}
      : {
        editorInitial: Object.hasOwn(defaults, name)
          ? { kind: "value", value: defaults[name] }
          : { kind: "omitted" },
        whenOmitted: spec.whenOmitted ?? (spec.required
          ? { kind: "invalid" }
          : Object.hasOwn(defaults, name)
          ? { kind: "value", value: defaults[name] }
          : { kind: "unspecified" }),
      }),
    schema: referenceSchema(spec),
  }));
}

/** Exact, JSON-serializable property schema derived from the validator table. */
export function getComponentPropertyReference(componentType) {
  const definition = getComponentDefinition(componentType);
  return definition ? referenceProperties(definition.fields, definition.defaultData) : undefined;
}

export function isComponentType(value) {
  return typeof value === "string" && Object.hasOwn(COMPONENT_SHAPES, value);
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function describe(spec) {
  switch (spec.kind) {
    case "enum":
      return `one of ${spec.values.map((value) => `"${value}"`).join(", ")}`;
    case "number":
      if (spec.values) return `one of ${spec.values.join(", ")}`;
      return spec.integer ? "an integer" : "a number";
    case "array":
      return "an array";
    case "object":
      return "an object";
    case "image":
      return spec.required
        ? "a media path in Markdown or an image object in .pm.json"
        : "a media path in Markdown, an image object in .pm.json, or null";
    case "uuid":
      return "a canonical lowercase UUID";
    case "safe-url":
      if (spec.https) return HTTPS_URL_DESCRIPTION;
      return `${
        spec.allowEmpty === false ? "a" : "an empty string or a"
      } safe HTTP(S), mailto, tel, non-protocol-relative root path, fragment, query, or relative URL; backslashes and ASCII control characters are rejected`;
    case "css-length":
      return spec.allowNone
        ? "a CSS height such as 60vh or 32rem, a percentage of the screen height such as 50%, or none"
        : "a CSS width such as 2px or 0.25rem, or 0 for no border";
    case "texture-name":
      return "a lowercase hyphenated texture identifier of at most 64 characters";
    default:
      return `a ${spec.kind}`;
  }
}

function validateValue(spec, value, path, errors) {
  const fail = (detail) => {
    errors.push(contentError(path, CODES.componentData, `Component data at '${path}' must be ${detail}.`));
  };

  // A nullable field's null is the interface's own "not set" value, never a
  // shape violation.
  if (spec.nullable && value === null) return;

  switch (spec.kind) {
    case "string":
      if (typeof value !== "string") fail("a string");
      else if (spec.nonWhitespace && value.trim() === "") {
        fail(spec.blankDetail ?? "a string containing non-whitespace text");
      }
      else if (spec.maximumLength !== undefined && value.length > spec.maximumLength) {
        fail(`a string of at most ${spec.maximumLength} characters`);
      } else if (spec.pattern !== undefined && !spec.pattern.test(value)) fail(spec.patternDescription);
      return;
    case "safe-url":
      if (spec.https) {
        // Judged exactly as written: a hand-written document is not trimmed.
        if (!isSocialLinkUrl(value)) fail(describe(spec));
        return;
      }
      if (
        typeof value !== "string"
        || (value === "" && spec.allowEmpty === false)
        || (value !== ""
          && (value.includes("\\")
            || hasAsciiControl(value)
            || value.trim().startsWith("//")
            || !isSafeUrl(value)))
      ) {
        fail(describe(spec));
      }
      return;
    case "css-length":
      // The renderer drops a value outside this grammar silently, so it is refused here instead. A max height keeps the
      // grammar it always had: a bare percentage is now read as screen height, and a percentage inside calc() falls
      // back to the site height rather than blocking a source saved before TR01434.
      if (
        normalizeCssLengthOverride(value, { ...(spec.allowNone === true ? { allowNone: true } : {}), percent: spec.percent !== false })
          === null
      ) fail(describe(spec));
      return;
    case "texture-name":
      if (
        typeof value !== "string"
        || value.length > spec.maximumLength
        || !REGISTERED_TEXTURE_NAME_RE.test(value)
      ) {
        fail(describe(spec));
      }
      return;
    case "boolean":
      if (typeof value !== "boolean") fail("a boolean");
      return;
    case "uuid":
      if (!isUuid(value)) fail(describe(spec));
      return;
    case "enum":
      if (typeof value !== "string" || !spec.values.includes(value)) fail(describe(spec));
      return;
    case "number": {
      if (spec.alternate !== undefined && value === spec.alternate) return;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        fail(spec.alternate === undefined ? describe(spec) : `${describe(spec)} or "${spec.alternate}"`);
        return;
      }
      if (spec.values && !spec.values.includes(value)) {
        fail(describe(spec));
        return;
      }
      if (spec.integer && !Number.isInteger(value)) {
        fail("an integer");
        return;
      }
      if (spec.minimum !== undefined && value < spec.minimum) {
        fail(`at least ${spec.minimum}`);
        return;
      }
      if (spec.maximum !== undefined && value > spec.maximum) fail(`at most ${spec.maximum}`);
      return;
    }
    case "array": {
      if (spec.tagNames) {
        const result = validateAuthoredTagNames(value);
        if ("field" in result) {
          const match = /^tags\[(\d+)\]$/u.exec(result.field);
          errors.push(contentError(match ? `${path}/${match[1]}` : path, CODES.componentData, result.reason));
        }
        return;
      }
      if (!Array.isArray(value)) {
        fail("an array");
        return;
      }
      if (spec.minItems !== undefined && value.length < spec.minItems) {
        fail(`at least ${spec.minItems} entries`);
        return;
      }
      const maxItems = spec.maxItems ?? MAX_ITEMS;
      if (value.length > maxItems) {
        fail(`at most ${maxItems} entries`);
        return;
      }
      value.forEach((entry, index) => validateValue(spec.item, entry, `${path}/${index}`, errors));
      return;
    }
    case "object": {
      if (!isPlainObject(value)) {
        fail("an object");
        return;
      }
      validateFields(spec.fields, value, path, errors);
      return;
    }
    case "cta-decoration": {
      for (const issue of normalizeCtaDecoration(value, path).issues) {
        errors.push(contentError(
          issue.path,
          issue.kind === "imageKeys" ? CODES.imageKeys : CODES.componentData,
          `CTA artwork at '${issue.path}' must ${issue.expected}.`,
        ));
      }
      return;
    }
    case "image": {
      // `ComponentImageData | null` — null is the documented "no image" value
      // unless the component's images are its content.
      if (value === null) {
        if (spec.required) fail("an image object");
        return;
      }
      if (!isPlainObject(value)) {
        fail(spec.required ? "an image object" : "an image object or null");
        return;
      }
      validateFields(imageFieldsFor(spec, value), value, path, errors);
      return;
    }
    default:
      fail("a supported value");
  }
}

function validateFields(fields, value, path, errors) {
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(fields, key)) {
      errors.push(contentError(
        `${path}/${pointerSegment(key)}`,
        CODES.componentData,
        `Component data field '${identifier(key)}' is not part of this component's shape.`,
      ));
    }
  }
  for (const [key, spec] of Object.entries(fields)) {
    if (!Object.hasOwn(value, key)) {
      if (spec.required) {
        const code = spec.missingCode ?? CODES.componentData;
        const message = code === CODES.imageKeys
          ? `Component image at '${path}' must include a '${key}' key; the server only rewrites delivery `
            + "URLs onto keys that are already present, so an image without it renders blank."
          : `Component data field '${key}' is required.`;
        errors.push(contentError(
          `${path}/${key}`,
          code,
          message,
        ));
      }
      continue;
    }
    validateValue(spec, value[key], `${path}/${key}`, errors);
  }
}

/**
 * Lets a Markdown component fence name a video embed by link. Returns the
 * fence's JSON source with `url` replaced by the `provider` and `videoId` it
 * reduces to, or `{ error }` with the one-line reason a link is refused. Any
 * other component, and a source that is not a JSON object, comes back as it was
 * so validation reports it in its usual words.
 */
export function expandComponentAuthoringShorthand(componentType, source) {
  if (componentType !== "video-embed") return { source };
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch {
    return { source };
  }
  if (!isPlainObject(parsed) || !Object.hasOwn(parsed, "url")) return { source };
  if (Object.hasOwn(parsed, "provider") || Object.hasOwn(parsed, "videoId")) {
    return { error: "Give the video as url, or as provider and videoId, not both." };
  }
  const target = parseVideoEmbedUrl(parsed.url);
  if (!target) return { error: VIDEO_EMBED_REFUSAL };
  const { url: _url, ...rest } = parsed;
  return { source: JSON.stringify({ provider: target.provider, videoId: target.videoId, ...rest }) };
}

/**
 * The card grid's image rules that need two fields (TR01326): imageHeight and
 * imageAlign only mean something with `contain`, and a contained image is
 * sized from its stored width and height. The published renderer's readiness
 * check applies the same rules at the same paths.
 */
function validateCardImageFit(parsed, dataPath, errors) {
  const fit = parsed.imageFit;
  // An invalid imageFit was already reported by `validateFields`.
  if (fit !== undefined && fit !== "cover" && fit !== "contain") return;
  if (fit !== "contain") {
    for (const field of ["imageHeight", "imageAlign"]) {
      if (parsed[field] === undefined) continue;
      errors.push(contentError(
        `${dataPath}/${field}`,
        CODES.componentData,
        `${field} applies only when imageFit is "contain"; remove ${field}, or set imageFit to "contain".`,
      ));
    }
    return;
  }
  if (!Array.isArray(parsed.cards)) return;
  for (const [index, card] of parsed.cards.entries()) {
    if (!isPlainObject(card) || !isPlainObject(card.image)) continue;
    for (const dimension of ["width", "height"]) {
      const value = card.image[dimension];
      // A wrong-type dimension was already reported by `validateFields`.
      if (value !== undefined && typeof value !== "number") continue;
      if (value !== undefined && value !== 0) continue;
      errors.push(contentError(
        `${dataPath}/cards/${index}/image/${dimension}`,
        CODES.componentData,
        `With imageFit "contain" a card image needs its ${dimension} in pixels; upload the image again with media upload, or set imageFit to "cover".`,
      ));
    }
  }
}

/** A page reference can be a JSON string or a structured ProseMirror value. */
export function reusablePlacementData(componentType, value) {
  if (!["cta", "form", "section"].includes(componentType)) return undefined;
  let data = value;
  if (typeof value === "string") {
    try { data = JSON.parse(value); } catch { return undefined; }
  }
  if (!isPlainObject(data) || !Object.hasOwn(data, "reusableKey") || !isFormKey(data.reusableKey)) return undefined;
  const { reusableKey } = data;
  const width = componentType === "form" ? normalizeFormWidth(data.width) : undefined;
  if (Object.keys(data).some(key => key !== "reusableKey" && !(key === "width" && width !== undefined))) return undefined;
  return { reusableKey, ...(width === undefined ? {} : { width }) };
}

export function reusablePlacementKey(componentType, value) {
  return reusablePlacementData(componentType, value)?.reusableKey;
}

function validateFormPresentation(data, path, errors) {
  // Replace a generic string-type error with the same inheritance guidance as an invalid rem value.
  const issues = formPlacementPresentationIssues(data);
  if (errors.length) {
    const index = errors.findIndex(error => error.path === path + "/width");
    const width = issues.find(issue => issue.field === "width");
    if (index >= 0 && width) errors[index] = contentError(errors[index].path, CODES.componentData, width.message);
    return;
  }
  for (const issue of issues) {
    errors.push(contentError(`${path}/${issue.field.replaceAll(".", "/")}`, CODES.componentData, issue.message));
  }
}

function reusablePlacementIssue(componentType, data, path) {
  if (componentType === "form") {
    const [widthIssue] = formPlacementPresentationIssues({ width: data.width });
    if (widthIssue) return contentError(path + "/width", CODES.componentData, widthIssue.message);
    return contentError(path + "/reusableKey", CODES.componentData, "Use a reusable Form key and an optional width.");
  }
  const message = componentType === "cta"
    ? "Use a reusable CTA key as the only field."
    : "Use reusableKey on a CTA, Form or Section.";
  return contentError(path + "/reusableKey", CODES.componentData, message);
}

function validateReusablePlacement(type, data, path) {
  if (reusablePlacementData(type, data) !== undefined) return [];
  if (type === "section") return [contentError(path + "/reusableKey", CODES.componentData,
    "Use a reusable section key as the only field. Write the actual section in settings/reusable-blocks.json.")];
  if (type === "form" && isPlainObject(data) && Object.hasOwn(data, "reusableKey")) {
    return [reusablePlacementIssue(type, data, path)];
  }
  return undefined;
}

/**
 * Validates a `componentBlock`'s `componentType` and `componentData` pair.
 *
 * `basePath` is the JSON pointer of the owning node's `attrs`; findings inside
 * the parsed data are reported at `<basePath>/componentData/<field>/...`, which
 * points *through* the JSON string into the data an agent has to fix.
 */
export function validateComponentBlock(componentType, componentData, basePath) {
  const errors = [];
  const dataPath = `${basePath}/componentData`;
  const reusable = validateReusablePlacement(componentType, componentData, dataPath);
  if (reusable !== undefined) return reusable;
  if (!isComponentType(componentType)) {
    errors.push(contentError(
      `${basePath}/componentType`,
      CODES.componentUnknown,
      `Unknown component type '${identifier(componentType)}'. Expected one of ${COMPONENT_TYPES.join(", ")}.`,
    ));
  }
  if (typeof componentData !== "string") {
    errors.push(contentError(
      dataPath,
      CODES.componentData,
      "componentData must be a JSON string, not an object — the editor and the renderer both store it as a string.",
    ));
    return errors;
  }
  if (Buffer.byteLength(componentData, "utf8") > CONTENT_LIMITS.componentDataBytes) {
    errors.push(contentError(
      dataPath,
      CODES.componentData,
      `componentData exceeds ${CONTENT_LIMITS.componentDataBytes} bytes.`,
    ));
    return errors;
  }

  let parsed;
  try {
    parsed = JSON.parse(componentData);
  } catch {
    errors.push(contentError(dataPath, CODES.componentData, "componentData is not valid JSON."));
    return errors;
  }
  if (!isPlainObject(parsed)) {
    errors.push(contentError(dataPath, CODES.componentData, "componentData must be a JSON object."));
    return errors;
  }
  // Through `isComponentType`, never a bare index: a caller-built document can
  // carry an object as `componentType`, and indexing would coerce it through a
  // `toString` this module does not control.
  const fields = isComponentType(componentType) ? COMPONENT_SHAPES[componentType] : undefined;
  if (!fields) return errors;
  if (Object.hasOwn(parsed, "reusableKey")) {
    errors.push(reusablePlacementIssue(componentType, parsed, dataPath));
    return errors;
  }
  validateFields(fields, parsed, dataPath, errors);
  if (componentType === "form") validateFormPresentation(parsed, dataPath, errors);
  if (componentType === "card-grid") validateCardImageFit(parsed, dataPath, errors);
  if (componentType === "card-grid" && Array.isArray(parsed.cards)) {
    for (const [index, card] of parsed.cards.entries()) {
      if (
        isPlainObject(card)
        && typeof card.linkUrl === "string"
        && card.linkUrl.trim().length > 0
        && isSafeUrl(card.linkUrl)
        && (typeof card.title !== "string" || card.title.trim().length === 0)
      ) {
        errors.push(contentError(
          `${dataPath}/cards/${index}/title`,
          CODES.componentData,
          "A linked card must have a visible title.",
        ));
      }
    }
  }
  if (componentType === "product-grid" && Array.isArray(parsed.items)) {
    // Blank text is absent; a whitespace-only address is already refused by
    // `safeUrl` above, so trimming it here adds no second error (TR01323).
    for (const [index, item] of parsed.items.entries()) {
      if (!isPlainObject(item)) continue;
      // The editor keeps one feature per line, so a feature is one line.
      if (Array.isArray(item.features)) {
        for (const [featureIndex, feature] of item.features.entries()) {
          if (typeof feature === "string" && /[\r\n]/u.test(feature)) {
            errors.push(contentError(
              `${dataPath}/items/${index}/features/${featureIndex}`,
              CODES.componentData,
              "A feature is one line; put the rest in another feature or the description.",
            ));
          }
        }
      }
      // A wrong-type field or a whitespace-only address was refused by
      // `validateFields` above; a second error at the same path would say
      // nothing new, so each rule skips a pair with a wrong-type field and
      // the other rule still runs, as the generator's readiness check does.
      const wrongType = (field) => Object.hasOwn(item, field) && typeof item[field] !== "string";
      if (!wrongType("buttonText") && !wrongType("buttonUrl")) {
        const text = typeof item.buttonText === "string" ? item.buttonText.trim() : "";
        const rawUrl = typeof item.buttonUrl === "string" ? item.buttonUrl : "";
        const url = rawUrl.trim();
        const urlAlreadyRefused = rawUrl.length > 0 && url.length === 0;
        if (text.length > 0 && url.length === 0 && !urlAlreadyRefused) {
          errors.push(contentError(
            `${dataPath}/items/${index}/buttonUrl`,
            CODES.componentData,
            "A product with button text needs a buttonUrl, or clear the text.",
          ));
        }
        if (url.length > 0 && text.length === 0) {
          errors.push(contentError(
            `${dataPath}/items/${index}/buttonText`,
            CODES.componentData,
            "A product with a buttonUrl needs buttonText, or clear the address.",
          ));
        }
      }
      if (!wrongType("price") && !wrongType("priceNote")) {
        const price = typeof item.price === "string" ? item.price.trim() : "";
        const note = typeof item.priceNote === "string" ? item.priceNote.trim() : "";
        if (note.length > 0 && price.length === 0) {
          errors.push(contentError(
            `${dataPath}/items/${index}/price`,
            CODES.componentData,
            "A product with a priceNote needs a price, or clear the note.",
          ));
        }
      }
    }
  }
  if (componentType === "social-links" && Array.isArray(parsed.items)) {
    // One error per label path: a blank label first, else a Website link
    // without one. A wrong-type label or platform was refused above (TR01324).
    for (const [index, item] of parsed.items.entries()) {
      if (!isPlainObject(item)) continue;
      if ((Object.hasOwn(item, "label") && typeof item.label !== "string") || typeof item.platform !== "string") continue;
      const label = typeof item.label === "string" ? item.label : "";
      const path = `${dataPath}/items/${index}/label`;
      // The shared whitespace set, so no layer's own trim admits a label another refuses.
      if (label !== "" && trimSocialLinkInput(label) === "") {
        errors.push(contentError(path, CODES.componentData, "A label must have text, or leave it out."));
      } else if (item.platform === "other" && trimSocialLinkInput(label) === "") {
        errors.push(contentError(path, CODES.componentData, "A Website link needs a label."));
      }
    }
  }
  if (
    componentType === "video-embed" && typeof parsed.provider === "string" && typeof parsed.videoId === "string"
    && (parsed.provider === "youtube" || parsed.provider === "vimeo")
    && !isVideoEmbedId(parsed.provider, parsed.videoId)
  ) {
    errors.push(contentError(
      `${dataPath}/videoId`,
      CODES.componentData,
      `Component data field 'videoId' must be a valid ${parsed.provider} video id. ${VIDEO_EMBED_REFUSAL}`,
    ));
  }
  return errors;
}

/**
 * Serialises component data in its interface's declaration order.
 *
 * Canonical order matters because `componentData` is a string: two documents
 * whose data differs only by key order are different strings, which means a
 * needless page update, a needless publish, and a diff no reviewer can read.
 * Unknown keys are refused by validation, so ordering by the table loses
 * nothing — but the caller must validate first, and this throws if it did not.
 */
export function canonicalizeComponentData(componentType, data) {
  const placement = reusablePlacementData(componentType, data);
  if (placement !== undefined) return JSON.stringify(placement);
  const fields = isComponentType(componentType) ? COMPONENT_SHAPES[componentType] : undefined;
  if (!fields) throw new TypeError("canonicalizeComponentData requires a known component type.");
  if (!isPlainObject(data)) throw new TypeError("canonicalizeComponentData requires an object.");
  const authored = componentType === "form"
    ? { formKey: data.formKey, ...(data.layout === undefined ? {} : { layout: data.layout }), ...readFormPlacementPresentation(data) }
    : stripImageDescriptionHydration(data);
  const ordered = {};
  for (const key of Object.keys(fields)) {
    if (Object.hasOwn(authored, key)) ordered[key] = orderValue(fields[key], authored[key]);
  }
  for (const key of Object.keys(data)) {
    if (!Object.hasOwn(fields, key)) throw new TypeError("canonicalizeComponentData requires validated data.");
  }
  return JSON.stringify(ordered);
}

function orderValue(spec, value) {
  if (spec.kind === "cta-decoration" && isPlainObject(value)) {
    return Object.fromEntries(Object.keys(spec.fields).filter((key) => Object.hasOwn(value, key))
      .map((key) => [key, value[key]]));
  }
  if (spec.kind === "array" && Array.isArray(value)) {
    return value.map((entry) => orderValue(spec.item, entry));
  }
  if (spec.kind === "object" && isPlainObject(value)) {
    return orderFields(spec.fields, value);
  }
  if (spec.kind === "image" && isPlainObject(value)) {
    return orderFields(COMPONENT_IMAGE_FIELDS, value);
  }
  return value;
}

function orderFields(fields, value) {
  const ordered = {};
  for (const key of Object.keys(fields)) {
    if (Object.hasOwn(value, key)) ordered[key] = orderValue(fields[key], value[key]);
  }
  return ordered;
}
