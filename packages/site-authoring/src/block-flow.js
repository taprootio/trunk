// Generated from shared/block-flow.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * The one owner of how page blocks space themselves (TR01328): the three
 * site-wide spacing choices and the stylesheet that turns them into margins.
 *
 * Text used to get its space from a browser default and components got none.
 * Now every direct child of a flow container takes one gap, a token that
 * follows the site's text size and the chosen spacing. The published page
 * shell inlines `BLOCK_FLOW_CSS` in its core section and the editor's page
 * preview, which has no shell, applies the same string, so both agree.
 *
 * The generator and the site-authoring CLI cannot import a repo-root file, so
 * `node scripts/sync-field-validation.mjs` writes their copies; edit only this
 * file and re-run it. The editor imports it by relative path.
 */
/** The scale each choice puts on the gap and on a heading's top margin. */
export const BLOCK_SPACINGS = {
    compact: 0.75,
    standard: 1,
    roomy: 1.5,
};
/** What a site that never chose gets; it is also the value the page leaves unwritten. */
export const DEFAULT_BLOCK_SPACING = "standard";
export const HEADING_SPACING_MIN = 0;
export const HEADING_SPACING_MAX = 6;
export const HEADING_SPACING_STEP = 0.25;
export const HEADING_SPACING_FIELDS = [
    "headingH1SpaceBefore",
    "headingH1SpaceAfter",
    "headingH2SpaceBefore",
    "headingH2SpaceAfter",
    "headingH3SpaceBefore",
    "headingH3SpaceAfter",
    "headingH4SpaceBefore",
    "headingH4SpaceAfter",
];
const canonicalHeadingSpacing = /^(?:[0-5](?:\.(?:25|5|75))?|6)(?![\s\S])/u;
export function isHeadingSpacing(value) {
    return typeof value === "string" && canonicalHeadingSpacing.test(value);
}
export function normalizeHeadingSpacing(value) {
    return isHeadingSpacing(value) ? value : "";
}
export function readHeadingSpacing(settings) {
    return Object.fromEntries(HEADING_SPACING_FIELDS.map(field => [
        field, normalizeHeadingSpacing(settings?.[field]),
    ]));
}
// A flow container holds a page's blocks as direct children. This is the
// shell's older list with `.taproot-free-form` swapped for the section
// content: the free-form element's own children are sections and root bands,
// which must not gain a margin.
export const FLOW_CONTAINERS = [
    "[data-section-content]",
    "[data-taproot-column]",
    "[slot=\"body\"]",
    "[slot=\"introduction\"]",
    ".recipe-story",
    ".taproot-legal__body",
].join(", ");
// The end room needs only the text elements whose bottom margin is 0; the
// unpadded edge leaves text, lists and rules alone, as they are today.
const TEXT_AND_LISTS = "p, h1, h2, h3, h4, h5, h6, figure, blockquote, dl, ul, ol, pre, hr";
const TEXT_WITHOUT_END_MARGIN = "p, h1, h2, h3, h4, h5, h6, figure, blockquote, dl";
const SCALE_MAPPING = Object.entries(BLOCK_SPACINGS)
    .map(([name, scale]) => `[data-block-spacing="${name}"] {\n  --taproot-block-scale: ${scale};\n}`)
    .join("\n");
/**
 * The block flow rules, compact enough to inline in every page. No CSS comments
 * ship, so each rule's reason is here:
 *
 * - The gap is a token, not em, so a heading and a paragraph resolve the same
 *   length and it stays fluid on phones. The 1em fallback holds the browser's
 *   text margin when the runtime never ran and set `--esp-type-normal`.
 * - The block rule and its text reset have zero specificity (`:where()`), so any
 *   rule a component, a banner or an author writes for its own margin wins with
 *   no ordering fight. The reset repeats `esp-reset.css` because the page preview
 *   has no reset.
 * - Components load lazily and an undefined element is inline, where a vertical
 *   margin does nothing, so the listed hosts match their `:host` from first paint.
 *   Add every new lazily loaded component host to that list.
 * - A heading's top margin scales with the setting. At (0,1,0) it beats Espalier's
 *   root heading rule and loses to the banner resets, in any section order.
 * - A spacer adds its height to the gap instead of a second margin.
 * - The last text block of a padded section gets room, so a section closes as it
 *   opens. The descendant combinator reaches past a surface's `esp-box`.
 * - An unpadded section's first and last component stay flush. Text, lists, rules
 *   and anything with a margin rule of its own keep what they have.
 * - Banners stay flush with their neighbors. Those rules live here, not in the
 *   banner section, because the page preview has no shell.
 */
export const BLOCK_FLOW_CSS = `
:where(${FLOW_CONTAINERS}) {
  --taproot-block-gap: calc(var(--esp-type-normal, 1em) * var(--taproot-block-scale, 1));
}
${SCALE_MAPPING}
:where(${FLOW_CONTAINERS}) > * {
  margin-block: var(--taproot-block-gap);
}
:where(${FLOW_CONTAINERS}) > :where(p, h1, h2, h3, h4, figure, blockquote, dl) {
  margin-block-end: 0;
}
esp-columns,
taproot-hero,
taproot-cta,
taproot-testimonial,
taproot-feature-grid,
taproot-latest-posts,
taproot-card-grid,
taproot-product-grid {
  display: block;
}
[data-taproot-column] {
  display: flow-root;
  min-inline-size: 0;
}
[data-taproot-column] > :first-child { margin-block-start: 0; }
[data-taproot-column] > :last-child { margin-block-end: 0; }
:is(${FLOW_CONTAINERS}) > :where(h1, h2, h3, h4, h5) {
  margin-block-start: calc(var(--esp-size-small-to-normal, 0.83em) * var(--taproot-block-scale, 1));
}
:where(${FLOW_CONTAINERS}) > taproot-spacer {
  margin-block: 0;
}
esp-section[data-content-padding="standard"] [data-section-content] > :is(${TEXT_WITHOUT_END_MARGIN}):last-child {
  margin-block-end: var(--taproot-block-gap);
}
:where(esp-section[data-content-padding="none"] [data-section-content]) > :where(:first-child:not(${TEXT_AND_LISTS})) {
  margin-block-start: 0;
}
:where(esp-section[data-content-padding="none"] [data-section-content]) > :where(:last-child:not(${TEXT_AND_LISTS})) {
  margin-block-end: 0;
}
:is(${FLOW_CONTAINERS}) taproot-image-banner {
  margin: 0;
}
:is(${FLOW_CONTAINERS}) esp-image[banner] {
  margin: 0;
}
:is(${FLOW_CONTAINERS}) *:has(+ taproot-image-banner) {
  margin-block-end: 0;
}
:is(${FLOW_CONTAINERS}) taproot-image-banner + * {
  margin-block-start: 0;
}
[data-taproot-section][data-following-spacing="compact"] > [data-section-content] > :first-child,
[data-taproot-section][data-following-spacing="compact"] > esp-box > [data-section-content] > :first-child {
  margin-block-start: 0;
}
`.trim();
export function hasHeadingSpacing(settings) {
    return HEADING_SPACING_FIELDS.some(field => isHeadingSpacing(settings?.[field]));
}
export const HEADING_FLOW_NEIGHBORS = [
    { surface: "both", selector: '[data-heading-flow="paragraph"], [data-heading-flow="heading"]', edge: "line-box" },
    { surface: "both", selector: '[data-heading-flow="empty"]', edge: "excluded" },
    { surface: "both", selector: '[data-heading-flow-neighbor="list"], [data-heading-flow-neighbor="code"]', edge: "barrier" },
    { surface: "both", selector: '[data-heading-flow-neighbor="quote"], [data-heading-flow-neighbor="rule"]', edge: "self-contained" },
    { surface: "both", selector: "figure[data-taproot-quote]", edge: "barrier" },
    { surface: "both", selector: ".taproot-table-scroll", edge: "self-contained" },
    { surface: "published", selector: ".taproot-free-form ul.taproot-inline-facts", edge: "self-contained" },
    { surface: "published", selector: "ul.taproot-inline-facts:not(.taproot-free-form *)", edge: "barrier" },
    { surface: "preview", selector: "ul.taproot-inline-facts", edge: "barrier" },
    { surface: "both", selector: "esp-columns[data-taproot-columns]", edge: "self-contained" },
    { surface: "both", selector: "esp-section[data-taproot-section], taproot-integration-placement[data-placement-id]", edge: "excluded" },
    { surface: "both", selector: "esp-image[data-tiptap-image]:not([banner])", edge: "self-contained" },
    // Before the element upgrades its text and links are light DOM but hidden, and only its media shows; the
    // element then reports whether it shows anything (TR01424).
    { surface: "both", selector: ":is(taproot-hero, taproot-cta)[data-heading-flow-ready]", edge: "self-contained" },
    { surface: "both", selector: ":is(taproot-hero, taproot-cta)[data-heading-flow-component]:not(:defined)", edge: "barrier" },
    { surface: "both", selector: ":is(taproot-hero, taproot-cta)[data-heading-flow-component]:defined:not([data-heading-flow-ready])", edge: "excluded" },
    { surface: "both", selector: "taproot-feature-grid:not(:empty), taproot-card-grid:not(:empty), taproot-product-grid:not(:empty), taproot-testimonial:not(:empty)", edge: "barrier" },
    { surface: "published", selector: "taproot-latest-posts:not(:empty)", edge: "barrier" },
    { surface: "preview", selector: '[data-heading-flow-neighbor="latest-posts"]:not(:empty)', edge: "barrier" },
    { surface: "published", selector: ".testimonial-summary:not(:empty)", edge: "barrier" },
    { surface: "published", selector: "p.testimonial-attribution:not(:empty)", edge: "line-box" },
    { surface: "preview", selector: "[data-testimonial-google]:not(:empty)", edge: "barrier" },
    { surface: "published", selector: "taproot-form", edge: "self-contained" },
    { surface: "published", selector: ".place-review-header, .place-review-rating", edge: "excluded" },
    { surface: "preview", selector: "p[data-recipe-preview-summary], p.integration-fragment-placeholder", edge: "excluded" },
    { surface: "preview", selector: "[data-form-preview]", edge: "self-contained" },
    { surface: "published", selector: ".taproot-video, taproot-video-embed", edge: "self-contained" },
    { surface: "preview", selector: ".component-preview--video, .component-preview--video-embed, .component-preview--default", edge: "self-contained" },
    { surface: "both", selector: "taproot-image-row:not(:empty), .taproot-social-links:not(:empty)", edge: "self-contained" },
    { surface: "both", selector: "taproot-image-banner, esp-image[banner], taproot-spacer", edge: "excluded" },
    { surface: "preview", selector: "[data-component-block], .preview-empty, [data-testimonial-google]:empty", edge: "excluded" },
    { surface: "preview", selector: "taproot-feature-grid:empty, taproot-card-grid:empty, taproot-product-grid:empty, taproot-testimonial:empty, taproot-image-row:empty, .taproot-social-links:empty", edge: "excluded" },
];
export const HEADING_GROUP_END_PROPERTY = "--taproot-heading-group-gap-end";
const READING_IMAGE_RUN = '.taproot-reading-media[data-reading-media-edge="images"]';
const READING_GROUPED_RUN = `${READING_IMAGE_RUN}:has(> esp-image[data-tiptap-image-grouped])`;
const READING_FLOW_NEIGHBORS = [
    { surface: "both", selector: '.taproot-reading-media[data-reading-media-edge="barrier"]', edge: "barrier" },
    { surface: "both", selector: `${READING_IMAGE_RUN}, .taproot-reading-media[data-reading-media-edge="contained"]`, edge: "self-contained" },
];
export function buildHeadingSpacingCss(settings, surface = "published", readingLayout = false) {
    if (!hasHeadingSpacing(settings))
        return "";
    const entries = headingFlowNeighbors(surface, readingLayout);
    const matching = (selected) => `:where(${selected.map(entry => entry.selector).join(", ")})`;
    const allowed = matching(entries.filter(entry => entry.edge !== "excluded"));
    const barrier = matching(entries.filter(entry => entry.edge === "barrier"));
    const from = `:is(${FLOW_CONTAINERS}):nth-child(n) > `;
    const known = (selector) => `${selector}:not([data-heading-flow="empty"])`;
    const neighbor = known(allowed);
    const blocked = known(barrier);
    const rules = [];
    const pair = (selector, declaration) => rules.push(`${selector} { ${declaration} }`);
    const contain = 'content: ""; display: table; block-size: 0;';
    // Before wins for adjacent headings, including an explicit zero.
    for (const edge of ["After", "Before"]) {
        for (const [index, field] of HEADING_SPACING_FIELDS.entries()) {
            const value = settings?.[field];
            if (!field.endsWith(edge) || !isHeadingSpacing(value))
                continue;
            const heading = `:where(h${Math.floor(index / 2) + 1})[data-heading-flow="heading"]`;
            if (edge === "After") {
                pair(`${from}${heading}:has(+ ${neighbor})`, "margin-block-end: 0;");
                pair(`${from}${heading} + ${neighbor}`, `margin-block-start: ${value}rem;`);
                pair(`${from}${heading} + ${blocked}::before`, contain);
            }
            else {
                appendHeadingBeforeRules(pair, { from, neighbor, blocked, heading, value, contain, readingLayout, surface });
            }
        }
    }
    return rules.join("\n");
}
function headingFlowNeighbors(surface, readingLayout) {
    const candidates = readingLayout ? [...HEADING_FLOW_NEIGHBORS, ...READING_FLOW_NEIGHBORS] : HEADING_FLOW_NEIGHBORS;
    return candidates.filter(entry => entry.surface === "both" || entry.surface === surface);
}
function appendHeadingBeforeRules(pair, { from, neighbor, blocked, heading, value, contain, readingLayout, surface }) {
    pair(`${from}${neighbor}:has(+ ${heading})`, "margin-block-end: 0;");
    pair(`${from}${neighbor} + ${heading}`, `margin-block-start: ${value}rem;`);
    pair(`${from}${blocked}:has(+ ${heading})::after`, contain);
    pair(`${from}esp-image[data-tiptap-image]:not([banner]):has(+ ${heading})`, `${HEADING_GROUP_END_PROPERTY}: ${value}rem;`);
    pair(`${from}esp-image[data-tiptap-image-grouped]:not([banner]) + ${heading}`, "margin-block-start: 0;");
    if (readingLayout) {
        // The last image reads this value by inheritance from its media wrapper.
        pair(`${from}${READING_IMAGE_RUN}:has(+ ${heading})`, `${HEADING_GROUP_END_PROPERTY}: ${value}rem;`);
        pair(`${from}${READING_GROUPED_RUN} + ${heading}`, "margin-block-start: 0;");
    }
    if (surface === "preview") {
        pair(`${from}[data-testimonial-google]:has(+ ${heading}) .testimonial-attribution:last-child`, "margin-block-end: 0;");
    }
}
