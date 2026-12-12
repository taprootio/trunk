import {
  ARTWORK_BLUR_MAX_REM,
  ARTWORK_COLOR_TOKENS,
  ARTWORK_DEFAULTS,
  ARTWORK_DIRECTIONS,
  ARTWORK_FLIPS,
  ARTWORK_LIBRARY_MAX_BYTES,
  ARTWORK_LIBRARY_MAX_ENTRIES,
  ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME,
  ARTWORK_PAINTS,
  ARTWORK_ROTATE_MAX_DEGREES,
  ARTWORK_SVG_MAX_BYTES,
  VERDICT_ARTWORK_MAX_SIZE,
  VERDICT_ARTWORK_MIN_SIZE,
} from "./_shared/artwork.js";
import { CLI_BINARY_NAME } from "./constants.js";
import { PAGE_LAYER_DETAILS, PAGE_LAYER_EXAMPLE } from "./page-artwork-reference.js";

/** What `help artwork` shows as its example; the tests run it through the real validators. */
export const ARTWORK_EXAMPLE = Object.freeze({
  artworkLibrary: Object.freeze({
    ornament: Object.freeze({ file: "artwork/ornament.svg" }),
    paper: Object.freeze({ file: "artwork/paper.webp" }),
  }),
  cornerArtwork: Object.freeze({
    art: "ornament",
    fill: "--esp-color-border",
    opacity: Object.freeze({ light: 0.6, dark: 0.9 }),
  }),
  horizontalRuleArtwork: Object.freeze({
    art: "ornament",
    fill: Object.freeze({ from: "--esp-color-link", to: "--esp-color-headings", direction: "to right" }),
  }),
  placeVerdictArtwork: Object.freeze({
    items: Object.freeze([
      Object.freeze({ art: "ornament", context: "inverted", flip: "x" }),
      Object.freeze({ art: "ornament", size: 1.5 }),
    ]),
    size: 2,
  }),
  pageArtwork: PAGE_LAYER_EXAMPLE,
});

const list = values => [...values].join(", ");

/**
 * The reference for the artwork library and the artwork block (TR01479), shown by `help artwork`. The keys, values and
 * defaults come from `artwork.js`, the one owner of the shape, so this text cannot drift from the validator.
 */
export const ARTWORK_REFERENCE = Object.freeze({
  title: "Artwork library and the artwork block",
  summary: `A Standard site keeps up to ${ARTWORK_LIBRARY_MAX_ENTRIES} named images in one artwork library, and every slot that draws `
    + "artwork holds a use of one of them: the paint, tint, opacity, blur, flip and rotation of that drawing. Draw the same image in two "
    + "slots by naming it twice.",
  usage: `${CLI_BINARY_NAME} help artwork [--json]`,
  details: Object.freeze([
    "The library is artworkLibrary in settings/taproot-styles.json: an object keyed by name. A name starts with a lowercase letter and "
    + `uses lowercase letters, digits and hyphens, up to 40 characters. The library holds up to ${ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME} distinct names per color scheme `
    + `and ${ARTWORK_LIBRARY_MAX_BYTES} bytes overall after normalization. A name counts in each scheme where it is used. Unused names count in both. `
    + "Each entry is one of three forms. The workspace form is { \"file\": \"artwork/<name>.svg\" } (or .png or .webp). "
    + "'theme push' turns it into the stored form: { \"svg\": { viewBox, paths } } for an SVG, or { \"imageId\": \"<id>\" } for a raster. "
    + "You may also write either stored form yourself; 'pull' writes the SVG geometry inline and an image as { \"file\" } when the local "
    + "file is the uploaded one, and as { \"imageId\" } otherwise.",
    `SVG entries are line art: one svg root with direct path children, up to ${ARTWORK_SVG_MAX_BYTES} bytes of geometry, 1 to 16 paths, `
    + "paint #RGB, #RRGGBB, currentColor or none, and no groups, transforms, styles, links or scripts ('help appearance' lists the full "
    + "limits). The fills and strokes are kept as written: a mask uses only the shape's alpha, and paint original shows the colors.",
    "Raster entries are painted art: a PNG or WebP with alpha. Upload the file first with 'taproot-site media upload artwork/<name>.png'; the "
    + "upload records its image id and content hash in .taproot-site-media.json, and 'theme push' saves by that id. A file "
    + "that was never uploaded fails with theme.artwork_file_not_uploaded, and so does a file replaced after its upload: upload it again. "
    + "JPEG, GIF and SVG upload are not accepted as library images (an SVG goes in as geometry).",
    "A use is one object in a slot. It takes these keys, and an unknown key is refused. Keys that equal their default are dropped when "
    + `the use is saved. art (required): a library name. paint: ${list(ARTWORK_PAINTS)}; default ${ARTWORK_DEFAULTS.paint}. 'mask' paints `
    + "the image's shape in the fill; 'original' shows the image's own colors and ignores fill. "
    + `fill: a color token (below), or { from, to, direction } with two tokens and a direction of ${list(ARTWORK_DIRECTIONS)}; default `
    + `${ARTWORK_DEFAULTS.fill}. Footer artwork also accepts { stops, direction } with two to four positioned color stops. See 'help footer'. `
    + "context: a theme context name; default none. opacity: a number from 0 to 1, or { light, dark } with both; "
    + `default ${ARTWORK_DEFAULTS.opacity}. blur: rem from 0 to ${ARTWORK_BLUR_MAX_REM}; default ${ARTWORK_DEFAULTS.blur}. `
    + `flip: ${list(ARTWORK_FLIPS)}; default ${ARTWORK_DEFAULTS.flip}. rotate: degrees from -${ARTWORK_ROTATE_MAX_DEGREES} to `
    + `${ARTWORK_ROTATE_MAX_DEGREES}; default ${ARTWORK_DEFAULTS.rotate}. `
    + "scheme: both (default), light or dark. A use only draws and requests its image in its active scheme. "
    + "Numbers keep at most four decimals.",
    `Color tokens are ${list(ARTWORK_COLOR_TOKENS)}, and nothing else: a hex or oklch color is refused. To tint with a color the page `
    + "palette lacks, declare a context in both lightTheme and darkTheme ('help theme') and name it in the use's context key. The artwork is "
    + "drawn inside that context, so each token resolves to the context's color in each scheme. A context that is not declared in both schemes is "
    + "refused with settings.context_unknown, naming the field.",
    "cornerArtwork and horizontalRuleArtwork each take a single use. cornerArtwork draws the four corners of article, place review and folder index "
    + "content. horizontalRuleArtwork decorates a rich-text separator and takes no context. See 'help settings' for both.",
    "Corner and divider options. cornerArtworkInset moves each corner in from the content edge, -4 to 4 rem. Above 50em the content reserves "
    + "top and bottom padding for the corners so they never cover a heading, byline or card, and a corner that bleeds past the page edge "
    + "(a negative inset or a rotation) is cropped there. horizontalRuleArrangement is art (the image replaces the line), between-rules "
    + "(the image centered between two plain rules that fill the remaining width unless horizontalRuleLength caps them) or repeat (the image "
    + "tiled along the line), sized by "
    + "horizontalRuleArtworkSize (0.5 to 6 rem). between-rules and repeat accept only a rotate of 0 or 180, and opacity and blur apply to the whole "
    + "divider. horizontalRuleArtworkSize and horizontalRuleLength warn appearance.horizontal_rule_arrangement_inert when nothing uses them.",
    "placeVerdictArtwork takes { \"items\": [use, use?], \"size\": rem }: one or two uses drawn on each side of a place review's verdict "
    + "badge. The required outer size is their default height. A verdict item can set its own size. Both take "
    + `${VERDICT_ARTWORK_MIN_SIZE} to ${VERDICT_ARTWORK_MAX_SIZE} rem. The first item sits next to the badge, and the end side mirrors the start side (same items, reversed, `
    + "each flipped). A bare { \"art\": ... } there is refused. Its items take the page's tokens when the verdict is above or after the review, and "
    + "the card's context (placeCardContext) when the verdict is in the card; an item's own context overrides either. They never take the badge's "
    + "ink: placeVerdictContext styles the badge only, so match it with the same token in fill or a context. At 50em and narrower, only the first "
    + "item shows on each side, at up to 2 rem high, and the row can wrap. The breadcrumb marks stay SVG file references ('help appearance').",
    "footerArtwork layers up to four uses above the footer, each with a height, alignment and repeat. See 'help footer'.",
    "Omit a slot, or the library, from the settings file to leave it as the site holds it; write \"\" to clear it. 'theme push' refuses "
    + "(theme.artwork_unknown) a use whose art the library lacks, judged on what the site will hold after the push, so a library you "
    + "leave out still serves the uses you send. 'theme push --dry-run' and 'plan' report the same refusal. Deleting or renaming an entry "
    + "that a saved use names is refused unless the same push retargets the use. The old { file, color } form, cornerArtworkColor and "
    + "horizontalRuleArtworkColor are gone: color 'original' is paint: \"original\", and a theme color is a fill token.",
    ...PAGE_LAYER_DETAILS,
    "Sizes: upload a raster at least twice the largest size it is drawn at (a 12 rem drawing needs 384 px). Publish picks the smallest of "
    + "320, 640, 960, 1200 or 2000 px that is at least twice the drawn width (2000 at most); an upload smaller than that is used at its "
    + "own size.",
    "Budget (recommended, not enforced): keep each raster under 200 KB, show at most 8 layers at once, and reuse one library entry across "
    + "uses rather than adding a copy.",
    "Accessibility: artwork is decoration. It is hidden from assistive technology, never takes pointer events, never changes a text "
    + "color, and is hidden when the visitor's forced colors are on (the divider shows its plain line). Art behind text can lower that "
    + "text's visible contrast, and no contrast check sees it: check the composited page in both schemes, or keep the art in "
    + "the margin.",
    `Errors name the field: theme.artwork_invalid (shape, limits, an unknown key, a fill that is not a token), theme.artwork_file_invalid `
    + "(a missing file, an unsupported extension or content type), theme.artwork_file_not_uploaded, theme.artwork_unknown, "
    + "theme.image_reference_unknown (an imageId that pull or media upload never recorded) and settings.context_unknown.",
  ]),
  example: ARTWORK_EXAMPLE,
});
