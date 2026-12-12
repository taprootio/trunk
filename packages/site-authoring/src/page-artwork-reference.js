import {
  PAGE_ARTWORK_ANCHORS,
  PAGE_ARTWORK_BANDS,
  PAGE_ARTWORK_COMPACT_REM,
  PAGE_ARTWORK_DEPTHS,
  PAGE_ARTWORK_GROWTH_FROM,
  PAGE_ARTWORK_GROWTH_TO,
  PAGE_ARTWORK_MAX_BYTES,
  PAGE_ARTWORK_MAX_ITEMS,
  PAGE_ARTWORK_MOTION_AMPLITUDE,
  PAGE_ARTWORK_MOTION_MIN,
  PAGE_ARTWORK_OVERLAP_MAX_REM,
  PAGE_ARTWORK_SHOW_FROM_REM,
  PAGE_ARTWORK_UNDER_TEXT_ALPHA,
  PAGE_ARTWORK_VARIATION_MAX,
  PAGE_ARTWORK_WIDTH_REM,
  PAGE_ARTWORK_X_PERCENT,
  PAGE_ARTWORK_X_REM,
  PAGE_ARTWORK_Y_REM,
} from "./_shared/page-artwork.js";

const list = values => [...values].join(", ");

/**
 * The page layers' share of `help artwork` (TR01480). Every number comes from `page-artwork.js`, the one owner of the
 * shape, so this text cannot drift from the validator.
 */
export const PAGE_LAYER_DETAILS = Object.freeze([
    'Use repeat: { period: 40, offset: 6 } to repeat an item down the page. Period is 2 to 200 rem; the optional '
      + 'offset delays the first tile by 0 to 200 rem. A short period crops the drawing. Each repeating item counts once.',
  "Page layers (the pageArtwork setting in settings/taproot-styles.json, Standard sites only): up to "
    + `${PAGE_ARTWORK_MAX_ITEMS} library uses per color scheme, in the margin beside the content or behind it. The value is `
    + "{ \"depths\": { ... }, \"items\": [ ... ] } and is at most "
    + `${PAGE_ARTWORK_MAX_BYTES} bytes. 'items' is always required. Each item is an artwork use (the keys above, with context allowed) `
    + "plus these placement keys: "
    + `anchor (required): ${list(PAGE_ARTWORK_ANCHORS)}. 'left' and 'right' measure x in rem from that edge of the page and never mirror on a `
    + "right-to-left page; 'page' measures x as a percent of the page width from the left. 'margin-left' and 'margin-right' place art in the free margin. "
    + `x: rem from ${PAGE_ARTWORK_X_REM.min} to ${PAGE_ARTWORK_X_REM.max} for left and right (a negative x bleeds past the edge), percent from `
    + `${PAGE_ARTWORK_X_PERCENT.min} to ${PAGE_ARTWORK_X_PERCENT.max} for page; default 0. `
    + `y: rem from ${PAGE_ARTWORK_Y_REM.min} to ${PAGE_ARTWORK_Y_REM.max}, measured from the top of the main content row to the top of the `
    + "unrotated drawing; default 0. "
    + `width (required): rem from ${PAGE_ARTWORK_WIDTH_REM.min} to ${PAGE_ARTWORK_WIDTH_REM.max}; the height follows the drawing's proportions. `
    + `depth: ${list(PAGE_ARTWORK_DEPTHS)}; default ${PAGE_ARTWORK_DEPTHS[0]}. Items paint back first, then middle, then front, and in the order `
    + `written within a depth. band: ${list(PAGE_ARTWORK_BANDS)}; default ${PAGE_ARTWORK_BANDS[0]}. 'margin' shows the item only when the margin `
    + "beside the content column holds all of its painted extent; 'behind' shows it from 50em of viewport, "
    + "even where it passes behind the content. "
    + `showFrom: the narrowest viewport width in em (from ${PAGE_ARTWORK_SHOW_FROM_REM.min} to ${PAGE_ARTWORK_SHOW_FROM_REM.max}) that shows the item; default `
    + "computed, see below. showUntil uses the same range and hides the item at that width and above. When both are set, showUntil must exceed showFrom. "
    + "Numbers keep at most four decimals.",
  `Adaptive margins. Replace a fixed width with { min, max } to grow the drawing between ${PAGE_ARTWORK_GROWTH_FROM} and ${PAGE_ARTWORK_GROWTH_TO}rem of layer width. `
    + "Left/right adaptive art takes x at or past the window edge (0 or negative), measured to the outward edge of its footprint. "
    + "For margin-left or margin-right, x is the percent of free space from the column (0) toward the window edge (100). Both stay in band margin. "
    + "Use a lowercase group name, up to 32 letters, digits or hyphens and starting with a letter, for a shared reveal threshold. "
    + "The whole group waits for its member with the largest minimum requirement, including any authored showFrom.",
  `Overlap: an adaptive left or right item can take { max } from 0 to ${PAGE_ARTWORK_OVERLAP_MAX_REM}rem into the column. `
    + `Paint over text is limited to ${PAGE_ARTWORK_UNDER_TEXT_ALPHA} opacity and clipped at the cap. Other adaptive margin items stay clear. `
    + "Set fade to { from, to } in viewport em from 20 to 120 to grow toward the authored opacity as the window widens. ",
  `Variation: pageArtwork.seed is an optional integer from 0 to 4294967295. Each item can set vary with width up to ${PAGE_ARTWORK_VARIATION_MAX.width} `
    + `of width, rotate up to ${PAGE_ARTWORK_VARIATION_MAX.rotate} degrees, y up to ${PAGE_ARTWORK_VARIATION_MAX.y}rem and period up to ${PAGE_ARTWORK_VARIATION_MAX.period} of its repeat period. `
    + "The values are stable for the same seed and item order. Width ranges keep their bounds. Each repeat track varies as a whole.",
  "Depths: 'depths' sets opacity and blur once per depth level (list only the levels you need; each level takes 'opacity', 'blur' and 'motion', "
    + "with the same values as a use). An item takes its depth's opacity and blur until it sets its own, and its own value replaces the "
    + "depth's even when it is the neutral one: an item with opacity 1 or blur 0 stays crisp under a dimmed, blurred depth. A "
    + "'depths' block with no 'items' is refused.",
  "Motion: set motion on a depth to 'none' (the default), or to { effect, amplitude }. Parallax moves the art vertically "
    + `(${PAGE_ARTWORK_MOTION_MIN}–${PAGE_ARTWORK_MOTION_AMPLITUDE.parallax} rem), and sway rotates it `
    + `(${PAGE_ARTWORK_MOTION_MIN}–${PAGE_ARTWORK_MOTION_AMPLITUDE.sway} degrees) with the page scroll. `
    + "Items vary independently. Motion only starts with the theme ready in browsers with scroll-driven animations. "
    + "Reduced motion and forced colors disable it. Edge-attached adaptive items retain vertical parallax and skip sway to stay attached.",
  "When an item shows. The default depends on the margin: the layer is the page width less the scrollbar, the content column is the "
    + "reading width for articles, albums, place reviews, generated and free-form pages when set. Other pages use the 72 rem well or page sheet. A margin item waits until the layer "
    + "is at least the column plus twice the distance from the page edge to the far side of its painted extent (the drawing after "
    + "rotation, plus three times its blur on every side), and never less than "
    + `${PAGE_ARTWORK_COMPACT_REM} rem. Worked number: a left item at x 1 with width 12 and no rotation reaches 13 rem from the edge, so it `
    + "shows from a layer 72 + 2 x 13 = 98 rem wide (86 beside a 60 rem sheet). A page item measures from its percent position instead; "
    + "a margin item at exactly 50 percent has a safe default only when its rotated footprint clears the content column. "
    + "An item that can never paint is not drawn and its "
    + "image is not delivered. An explicit showFrom is a viewport width. Adaptive items wait until strictly above "
    + `${PAGE_ARTWORK_COMPACT_REM}em and until their minimum fits. A fixed item can show at narrower widths with an explicit showFrom. `
    + "At the usual initial browser size of 16 px, 20em is 320 CSS px. "
    + `Without showFrom, margin items stay hidden through ${PAGE_ARTWORK_COMPACT_REM}em and behind items start at ${PAGE_ARTWORK_COMPACT_REM}em.`,
  "Placement and stacking: the layer runs from the top of the main content row to the footer, above the page background and canvas "
    + "image and below the content. A sticky or fixed header can cover art once the page scrolls, and a standard footer paints its own "
    + "surface over the layer. Layers are hidden under forced colors and before the page's scripts run, take no pointer events, and are "
    + "decoration: hidden from assistive technology, so put no meaning in them.",
  "Warnings (never blocking): appearance.page_artwork_never_shown names an item that can never be shown (it never paints, or has no "
    + "safe default and no showFrom); appearance.page_artwork_overlaps_content names an item that, at a width where it shows, paints "
    + "over the content column. Adaptive warnings name items limited by their overlap cap or schemes where over one third of visible layers overlap. "
    + "appearance.page_texture_inert names a page texture size or blend mode set while the theme has no "
    + "pageBackgroundImage. 'validate' and 'theme push' report them.",
  "Aim to show at most 8 layers at once. Each authored item counts toward the 32-item limit of each scheme it uses, even with disjoint viewport ranges. "
    + `Write { "items": [] }, with or without 'depths', to clear every layer; that is the same value as an unset `
    + "setting. Omit pageArtwork from the settings file to leave it as the site holds it.",
]);

/** The page layers' example, in the same shape the validator accepts. */
export const PAGE_LAYER_EXAMPLE = Object.freeze({
  depths: Object.freeze({ back: Object.freeze({ opacity: Object.freeze({ light: 0.35, dark: 0.55 }), blur: 0.5 }) }),
  items: Object.freeze([
    Object.freeze({ art: "ornament", anchor: "left", x: 1, y: 6, width: 12, rotate: -8, repeat: Object.freeze({ period: 40, offset: 6 }) }),
    Object.freeze({ art: "paper", anchor: "right", x: -2, y: 24, width: 18, depth: "front", opacity: 1, blur: 0 }),
  ]),
});
