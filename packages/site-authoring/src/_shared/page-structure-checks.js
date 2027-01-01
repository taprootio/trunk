// Generated from shared/page-structure-checks.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * The page-structure site checks (TR00947): the SEO and accessibility oddities
 * a creator can fix in the editor or the CLI before publishing.
 *
 * `shared/site-check-rules.json` is the catalogue; these are the `document`
 * scope rules in it. They read one document and the page's own metadata, never
 * the site's records, so the editor evaluates the open document in the browser
 * and the CLI evaluates a workspace file offline.
 * The API carries no second implementation: the rules are advice, and
 * nothing on the server needs them to decide a save or a deploy.
 *
 * The heading rules replay the generator's own outline machine
 * (`heading-outline.ts`) over the document, so what they say matches what is
 * published. `generator/src/page-structure-parity.test.ts` renders every
 * heading case in `site-check-corpus.json` and compares it with what these
 * rules predicted.
 *
 * Run `node scripts/sync-field-validation.mjs` to refresh the standalone CLI copy.
 */
import { bannerOpensPage, componentFixedHeadingLevel, createHeadingOutlineState, formPlacementHeadingLevel, htmlOpensH1, nextHeadingLevel, recordFixedHeading, } from "./heading-outline.js";
import { RULE_SHARE_IMAGE_SHAPE, shareImageShapeProblem } from "./share-image-shape.js";
export const RULE_H1_MISSING = "seo.h1_missing";
export const RULE_H1_DEMOTED = "seo.h1_demoted";
export const RULE_HEADING_RENUMBERED = "seo.heading_renumbered";
export const RULE_HEADING_BEFORE_TITLE = "seo.heading_before_title";
// Image completeness is assessed from frozen library defaults during deployment.
export const RULE_IMAGE_DEFAULT_MISSING = "a11y.image_default_missing";
export const RULE_LINK_TEXT_EMPTY = "a11y.link_text_empty";
export const RULE_TITLE_MISSING = "seo.title_missing";
export const RULE_TITLE_SHORT = "seo.title_short";
export const RULE_TITLE_LONG = "seo.title_long";
export const RULE_DESCRIPTION_MISSING = "seo.description_missing";
export const RULE_DESCRIPTION_SHORT = "seo.description_short";
export const RULE_DESCRIPTION_LONG = "seo.description_long";
export const RULE_DESCRIPTION_MATCHES_TITLE = "seo.description_matches_title";
export const RULE_PLACE_REVIEW_AUTHOR_MISSING = "seo.place_review_author_missing";
export const RULE_SOCIAL_IMAGE_FALLBACK = "seo.social_image_fallback";
const RULE_ORDER = [
    RULE_H1_MISSING,
    RULE_H1_DEMOTED,
    RULE_HEADING_RENUMBERED,
    RULE_HEADING_BEFORE_TITLE,
    RULE_LINK_TEXT_EMPTY,
    RULE_TITLE_MISSING,
    RULE_TITLE_SHORT,
    RULE_TITLE_LONG,
    RULE_DESCRIPTION_MISSING,
    RULE_DESCRIPTION_SHORT,
    RULE_DESCRIPTION_LONG,
    RULE_DESCRIPTION_MATCHES_TITLE,
    RULE_PLACE_REVIEW_AUTHOR_MISSING,
    RULE_SOCIAL_IMAGE_FALLBACK,
    RULE_SHARE_IMAGE_SHAPE,
];
/** Product guidance for useful metadata, not search-engine limits. */
export const TITLE_MINIMUM_LENGTH = 15;
export const TITLE_WARN_LENGTH = 70;
export const DESCRIPTION_MINIMUM_LENGTH = 50;
export const DESCRIPTION_WARN_LENGTH = 160;
export const METADATA_RULE_IDS = [
    RULE_TITLE_MISSING,
    RULE_TITLE_SHORT,
    RULE_TITLE_LONG,
    RULE_DESCRIPTION_MISSING,
    RULE_DESCRIPTION_SHORT,
    RULE_DESCRIPTION_LONG,
    RULE_DESCRIPTION_MATCHES_TITLE,
];
/** Local authoring cannot resolve a home page's site settings or generated fallbacks. */
export function localAuthoringMetadata(input) {
    if (input.homePage)
        return {};
    if (input.generated) {
        return {
            title: input.generated.customTitle?.trim() ? input.generated.customTitle : undefined,
            description: input.generated.customDescription?.trim() ? input.generated.customDescription : undefined,
        };
    }
    return { title: input.title, description: input.description };
}
const MAXIMUM_DEPTH = 256;
const MAXIMUM_SUBJECT_LENGTH = 80;
const characters = (value) => [...value].length;
function isNode(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}
function children(node) {
    return Array.isArray(node.content) ? node.content.filter(isNode) : [];
}
function clip(value) {
    const text = value.replace(/\s+/gu, " ").trim();
    const letters = [...text];
    return letters.length > MAXIMUM_SUBJECT_LENGTH ? `${letters.slice(0, MAXIMUM_SUBJECT_LENGTH - 1).join("")}…` : text;
}
function textOf(node) {
    if (node.type === "text")
        return typeof node.text === "string" ? node.text : "";
    return children(node).map(textOf).join(node.type === "hardBreak" ? " " : "");
}
function componentData(node) {
    const raw = node.attrs?.componentData;
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            return isNode(parsed) ? parsed : {};
        }
        catch {
            return {};
        }
    }
    // The publisher reads only a JSON string here; anything else renders as an empty component.
    return {};
}
function nonBlank(value) {
    return typeof value === "string" && value.trim() !== "";
}
function imageSource(value) {
    return isNode(value) && nonBlank(value.src);
}
function clampLevel(value) {
    const level = typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : 1;
    return Math.min(4, Math.max(1, level));
}
/**
 * The headings, images and links of a free-form body, as the publisher meets them.
 * Every component block counts as content before a banner, though the publisher drops
 * one that renders only a comment (a Latest posts block with no posts, an unknown type), and
 * an integration placement renders nothing or a status paragraph depending on the site;
 * whether it does can depend on the site, so a banner after such a block is the one case
 * where this walk and the publisher can differ.
 */
function walkBody(body) {
    const findings = [];
    // Findings about headings wait for the whole walk: whether the page has an h1 is known only at the end.
    const headings = [];
    const outline = createHeadingOutlineState({ titleOpen: true });
    let claimant;
    let imageCount = 0;
    let hasContent = false;
    const seeContent = () => {
        hasContent = true;
        outline.titleOpen = false;
    };
    const visitLinks = (node, path) => {
        // A link split by formatting is several adjacent text nodes; the link is empty only when all of them are.
        let run;
        const close = () => {
            if (run && run.text.trim() === "") {
                findings.push({ ruleId: RULE_LINK_TEXT_EMPTY, severity: "warning", subject: clip(run.href), detail: "", path });
            }
            run = undefined;
        };
        for (const child of children(node)) {
            const href = child.type === "text" && Array.isArray(child.marks)
                ? child.marks.find((mark) => isNode(mark) && mark.type === "link")?.attrs?.href
                : undefined;
            if (typeof href !== "string") {
                close();
                continue;
            }
            if (run && run.href !== href)
                close();
            run = { href, text: `${run?.text ?? ""}${typeof child.text === "string" ? child.text : ""}` };
        }
        close();
    };
    const visit = (node, path, depth) => {
        if (depth > MAXIMUM_DEPTH)
            return;
        switch (node.type) {
            case "heading": {
                const authored = clampLevel(node.attrs?.level);
                const titleWasOpen = !outline.titleClaimed;
                const level = nextHeadingLevel(outline, authored);
                const text = clip(textOf(node));
                const claimsTitle = authored === 1 && titleWasOpen;
                if (claimsTitle)
                    claimant = { kind: "heading", text };
                headings.push({
                    path,
                    text,
                    authored,
                    level,
                    role: claimsTitle ? "title" : titleWasOpen ? "before_title" : authored === 1 ? "demoted" : "numbered",
                });
                break;
            }
            case "taprootImage": {
                imageCount++;
                seeContent();
                return;
            }
            case "componentBlock": {
                const type = typeof node.attrs?.componentType === "string" ? node.attrs.componentType : "";
                const data = componentData(node);
                // The banner decides whether it is the title before the page counts it as content.
                const opensPage = type === "image-banner" && bannerOpensPage(outline, data);
                const fixedLevel = componentFixedHeadingLevel(type, data, outline);
                if (type === "image-banner" && imageSource(data.image)) {
                    imageCount++;
                }
                // The social preview also draws on a hero's picture.
                if (type === "hero-section" && imageSource(data.media)) {
                    imageCount++;
                }
                if (opensPage) {
                    recordFixedHeading(outline, 1);
                    claimant = { kind: "banner", text: clip(String(data.overlayText)) };
                }
                else if (type === "hero-section" && fixedLevel !== undefined) {
                    // A hero title is the page's h1 unless something already claimed it, then an h2 (TR01424).
                    const text = clip(String(data.title));
                    if (fixedLevel === 1)
                        claimant = { kind: "hero", text };
                    else
                        headings.push({ path, text, authored: 1, level: 2, role: "demoted" });
                    recordFixedHeading(outline, fixedLevel);
                }
                else if (fixedLevel !== undefined) {
                    recordFixedHeading(outline, fixedLevel);
                }
                else if (type === "form") {
                    const level = formPlacementHeadingLevel(data.heading, outline);
                    if (level !== undefined) {
                        headings.push({ path, text: clip(String(data.heading)), authored: level, level, role: "component" });
                    }
                }
                seeContent();
                return;
            }
            case "section": {
                // A section's photo background is an image too; its children are still walked below.
                const background = node.attrs?.background;
                if (isNode(background) && imageSource(background.image))
                    imageCount++;
                break;
            }
            case "text":
                if (nonBlank(node.text))
                    seeContent();
                return;
            case "integrationFragment": {
                // The publisher treats an adopted fragment with markup as content before a banner, and its bytes may
                // carry the page's own `<h1>`, which then claims the title (TR01424).
                const html = node.attrs?.html;
                if (nonBlank(html)) {
                    seeContent();
                    if (htmlOpensH1(html)) {
                        claimant ??= { kind: "fragment", text: "" };
                        outline.titleClaimed = true;
                    }
                }
                return;
            }
            case "inlineFacts":
                // A fact list is visible content; one with no items renders nothing.
                if (Array.isArray(node.attrs?.items) && node.attrs.items.length > 0)
                    seeContent();
                return;
            default:
                break;
        }
        visitLinks(node, path);
        children(node).forEach((child, index) => visit(child, [...path, index], depth + 1));
    };
    if (isNode(body))
        children(body).forEach((child, index) => visit(child, [index], 1));
    if (claimant === undefined) {
        // A page with nothing on it has nothing to title yet.
        if (hasContent) {
            findings.unshift({ ruleId: RULE_H1_MISSING, severity: "warning", subject: "", detail: "" });
        }
    }
    else {
        const kind = claimant.kind;
        // A Heading 1 with no text still claims the title, so the page publishes an empty `<h1>`.
        if (claimant.kind === "heading" && claimant.text === "" && hasContent) {
            findings.unshift({ ruleId: RULE_H1_MISSING, severity: "warning", subject: "", detail: "" });
        }
        for (const heading of headings) {
            if (heading.role === "demoted") {
                findings.push({
                    ruleId: RULE_H1_DEMOTED,
                    severity: "warning",
                    subject: heading.text,
                    detail: kind,
                    path: heading.path,
                });
            }
            else if (heading.role === "before_title") {
                findings.push({
                    ruleId: RULE_HEADING_BEFORE_TITLE,
                    severity: "warning",
                    subject: heading.text,
                    detail: String(heading.level),
                    path: heading.path,
                });
            }
            else if (heading.role === "numbered" && heading.level !== heading.authored) {
                findings.push({
                    ruleId: RULE_HEADING_RENUMBERED,
                    severity: "warning",
                    subject: heading.text,
                    detail: `${heading.authored}>${heading.level}`,
                    path: heading.path,
                });
            }
        }
    }
    return { findings, imageCount, hasContent };
}
/**
 * The warnings for one page. Headings, images and links are checked on a
 * free-form body only; the title, description and social preview checks run
 * for any page whose surface supplies those fields. `rules` limits the result
 * to the rule ids a surface runs: the catalogue's `runsAt` says which.
 */
export function pageStructureFindings(page, rules) {
    // Catalogue order, so a surface that shows only the first few keeps the heading rules.
    return collectFindings(page)
        .filter((finding) => rules === undefined || rules.has(finding.ruleId))
        .sort((left, right) => RULE_ORDER.indexOf(left.ruleId) - RULE_ORDER.indexOf(right.ruleId));
}
function minimumTitleLength(page) {
    return page.legalDocument ? 0 : TITLE_MINIMUM_LENGTH;
}
function collectFindings(page) {
    const findings = [];
    let imageCount = 0;
    if (page.freeForm) {
        const walked = walkBody(page.body);
        findings.push(...walked.findings);
        imageCount = walked.imageCount;
    }
    const checkText = (value, minimum, maximum, missingRule, shortRule, longRule) => {
        if (typeof value !== "string")
            return;
        const count = characters(value.trim());
        const ruleId = count === 0 ? missingRule : count < minimum ? shortRule : count > maximum ? longRule : undefined;
        if (ruleId)
            findings.push({ ruleId, severity: "warning", subject: "", detail: count === 0 ? "" : String(count) });
    };
    checkText(page.title, minimumTitleLength(page), TITLE_WARN_LENGTH, RULE_TITLE_MISSING, RULE_TITLE_SHORT, RULE_TITLE_LONG);
    checkText(page.description, DESCRIPTION_MINIMUM_LENGTH, DESCRIPTION_WARN_LENGTH, RULE_DESCRIPTION_MISSING, RULE_DESCRIPTION_SHORT, RULE_DESCRIPTION_LONG);
    const normalize = (value) => typeof value === "string" ? value.trim().replace(/\s+/gu, " ").toLowerCase() : undefined;
    const title = normalize(page.title);
    const description = normalize(page.description);
    if (title && description && title === description) {
        findings.push({ ruleId: RULE_DESCRIPTION_MATCHES_TITLE, severity: "warning", subject: "", detail: "" });
    }
    if (page.reviewAuthorMissing === true && page.structuredDataPersonOmitted !== true) {
        findings.push({ ruleId: RULE_PLACE_REVIEW_AUTHOR_MISSING, severity: "warning", subject: "", detail: "" });
    }
    if (page.freeForm && page.hasCover === false) {
        findings.push({
            ruleId: RULE_SOCIAL_IMAGE_FALLBACK,
            severity: "warning",
            subject: "",
            detail: imageCount > 0 ? "first_image" : "none",
        });
    }
    return [...findings, ...shareImageFindings(page.shareImage)];
}
function shareImageFindings(image) {
    const detail = shareImageShapeProblem(image?.width, image?.height);
    return detail ? [{ ruleId: RULE_SHARE_IMAGE_SHAPE, severity: "warning", subject: "", detail }] : [];
}
