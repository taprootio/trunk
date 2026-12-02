// Generated from shared/heading-outline.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * How a published page numbers its headings (TR00929, TR00946, TR00947).
 *
 * The generator renders a page with this state machine, and the page-structure
 * checks in `page-structure-checks.ts` replay the same machine over a document
 * to tell an author which element claims the page's `<h1>` and which headings
 * the publisher renumbers. One owner keeps what the warning says in step with
 * what ships. The generator's `component-renderer.ts` and the site-authoring
 * package import copies of this file; `node scripts/sync-field-validation.mjs`
 * writes them, so edit only this file.
 *
 * It is dependency-free so every consumer can carry a copy.
 */
export function createHeadingOutlineState(options = {}) {
    const titleOpen = options.titleOpen === true;
    const parentLevel = options.parentLevel ?? 1;
    return { level: parentLevel, titleOpen, titleClaimed: !titleOpen, parentLevel, open: [] };
}
// Not `Array.prototype.at`: the editor's TypeScript library predates it.
function lastOpen(state) {
    return state.open[state.open.length - 1];
}
/**
 * The level to render an author heading at (TR00946). It closes the open
 * headings at its authored level or deeper, then sits one level below the
 * heading still open, so an h3 straight after the page's h1 becomes an h2,
 * and so do the h3s after it until the author's own h2. A free-form page's
 * first author h1 is its title; any other h1 is demoted.
 */
export function nextHeadingLevel(state, authored) {
    if (!state)
        return authored;
    if (authored === 1 && !state.titleClaimed) {
        recordFixedHeading(state, 1);
        return 1;
    }
    while ((lastOpen(state)?.authored ?? 0) >= authored)
        state.open.pop();
    const level = Math.min(6, (lastOpen(state)?.level ?? state.parentLevel) + 1);
    state.open.push({ authored, level });
    state.level = level;
    return level;
}
/** A heading whose level the page fixes, such as a hero title or CTA heading. */
export function recordFixedHeading(state, level) {
    if (level === 1)
        state.titleClaimed = true;
    while ((lastOpen(state)?.level ?? 0) >= level)
        state.open.pop();
    state.open.push({ authored: level, level });
    state.level = level;
}
/**
 * Whether an Image Banner is the page's title: it opens a free-form page,
 * shows an image, and carries overlay text. Without an image the overlay is
 * not drawn, so the banner carries no heading.
 */
export function bannerOpensPage(state, data) {
    return state?.titleOpen === true
        && Boolean(data.image?.src)
        && typeof data.overlayText === "string"
        && data.overlayText.trim() !== "";
}
/**
 * The level of the heading a hero or CTA component fixes on the page, or
 * undefined when the component carries none (a blank title or heading renders
 * no element and claims nothing). A CTA heading is an h2. A hero title is the
 * page's h1 unless an earlier element already claimed it, then an h2 (TR01424);
 * with no outline to ask, it is the h1.
 */
export function componentFixedHeadingLevel(type, data, state) {
    if (type === "hero-section" && nonBlank(data.title))
        return state?.titleClaimed ? 2 : 1;
    if (type === "cta" && nonBlank(data.heading))
        return 2;
    return undefined;
}
/** A block's own heading sits below the current heading without changing the page outline. */
export function childComponentHeadingLevel(state) {
    return Math.min(6, (state?.level ?? 1) + 1);
}
export function formPlacementHeadingLevel(heading, state) {
    return nonBlank(heading) ? childComponentHeadingLevel(state) : undefined;
}
function nonBlank(value) {
    return typeof value === "string" && value.trim() !== "";
}
// Elements whose content is text, not markup, so a tag inside is not a real tag.
const RAW_TEXT = new Set([
    "script",
    "style",
    "textarea",
    "title",
    "noscript",
    "iframe",
    "xmp",
    "noembed",
    "noframes",
    "plaintext",
]);
/**
 * Whether markup holds a real `<h1>` opening tag. The scan is quote-aware, so
 * `<h1>` inside an attribute value (a `title="<h1>"`), a comment or a script is
 * not one (TR01424). The publisher and the page-structure checks both use it to
 * decide whether an adopted fragment claims the page title.
 */
export function htmlOpensH1(html) {
    let cursor = 0;
    // A declarative shadow template's content is not light DOM, so an h1 in it
    // does not claim the page title. Templates nest, so count them.
    let templateDepth = 0;
    while (cursor < html.length) {
        const open = html.indexOf("<", cursor);
        if (open < 0)
            return false;
        if (html.startsWith("<!--", open)) {
            const end = html.indexOf("-->", open + 4);
            if (end < 0)
                return false;
            cursor = end + 3;
            continue;
        }
        const closing = html[open + 1] === "/";
        const nameStart = open + (closing ? 2 : 1);
        // A tag name ends at whitespace, "/", ">" or the end of the input, so
        // `<h1_x>` and `<h1:x>` are other elements, not an h1.
        const name = /^[a-z][^\s/>]*/iu.exec(html.slice(nameStart, nameStart + 64))?.[0]?.toLowerCase();
        if (!name) {
            cursor = open + 1;
            continue;
        }
        // Find the tag's end outside quoted attribute values.
        let end = nameStart + name.length;
        let quote = "";
        for (; end < html.length; end++) {
            const character = html[end];
            if (quote) {
                if (character === quote)
                    quote = "";
            }
            else if (character === "\"" || character === "'")
                quote = character;
            else if (character === ">")
                break;
        }
        cursor = end + 1;
        if (closing) {
            if (name === "template" && templateDepth > 0)
                templateDepth--;
            continue;
        }
        if (name === "h1" && templateDepth === 0)
            return true;
        if (name === "template")
            templateDepth++;
        else if (RAW_TEXT.has(name)) {
            const close = endTagIndex(html, name, cursor);
            if (close < 0)
                return false;
            cursor = close;
        }
    }
    return false;
}
/** The index of the next `</name` at or after `from`, matched case-insensitively, or -1. */
function endTagIndex(html, name, from) {
    const pattern = new RegExp(`</${name}`, "giu");
    pattern.lastIndex = from;
    return pattern.exec(html)?.index ?? -1;
}
