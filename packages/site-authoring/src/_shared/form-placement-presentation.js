// Generated from shared/form-placement-presentation.ts by scripts/sync-field-validation.mjs. Do not edit.
import { normalizeReadingLayoutValue } from "./article-appearance.js";
import { COMPACT_PANEL_BORDER_MAX, isCompactPanelPlacement } from "./compact-panel.js";
import { isSafeRootRelativeOrHttpsUrl } from "./cta-decoration-paint.js";
import { isLegalPurposeReference } from "./footer-content.js";
import limits from "./form-placement-presentation.json" with { type: "json" };
import registry from "./free-form-section-registry.json" with { type: "json" };
export const FORM_PLACEMENT_TEXT_LIMITS = Object.freeze(limits);
const contextPattern = new RegExp(registry.section.attrs.context.pattern, "u");
function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isContextName(value) {
    return typeof value === "string" && value === value.trim() && contextPattern.test(value);
}
function isPlainText(value, maximum) {
    if (typeof value !== "string" || /[\u0000\uD800-\uDFFF]/u.test(value) || /^\p{White_Space}*$/u.test(value)) {
        return false;
    }
    let length = 0;
    for (const _ of value) {
        if (++length > maximum)
            return false;
    }
    return true;
}
export function isSafeFormPlacementLink(value) {
    if (typeof value === "string" && isLegalPurposeReference(value))
        return true;
    if (!isSafeRootRelativeOrHttpsUrl(value) || /[\u007F-\u009F\uD800-\uDFFF]/u.test(value))
        return false;
    return value.startsWith("/") || /^https:\/\/[^@/?#]+(?:[/?#]|$)/iu.test(value);
}
export function normalizeFormWidth(value) {
    if (value === "reading" || value === "content")
        return value;
    return normalizeReadingLayoutValue("readingWidth", value) || undefined;
}
export function isFormWidth(value) {
    return normalizeFormWidth(value) !== undefined;
}
function panelIssues({ compact, width }) {
    const issues = [];
    if (compact !== undefined && !isCompactPanelPlacement(compact)) {
        issues.push({
            field: "compact",
            message: `Use a boolean edge-to-edge choice and a whole border width from 0 through ${COMPACT_PANEL_BORDER_MAX}.`,
        });
    }
    if (width !== undefined && !isFormWidth(width)) {
        issues.push({ field: "width", message: "Set width to \"reading\", \"content\" or a string from 20 to 72 rem in steps of 0.25. Omit width to inherit." });
    }
    return issues;
}
export function formPlacementPresentationIssues(value, contexts) {
    if (!isRecord(value))
        return [{ field: "presentation", message: "Enter form presentation fields as an object." }];
    const issues = panelIssues(value);
    checkText("heading", value.heading, limits.headingMaxScalars);
    checkText("introduction", value.introduction, limits.introductionMaxScalars);
    if (value.context != null && (!isContextName(value.context) || contexts && !contexts.has(value.context))) {
        issues.push({ field: "context", message: "Choose a named theme context." });
    }
    if (value.finePrint != null) {
        if (!isRecord(value.finePrint)
            || Object.keys(value.finePrint).some(key => !["text", "linkLabel", "linkUrl"].includes(key))) {
            issues.push({ field: "finePrint", message: "Enter only supported fine print fields." });
            return issues;
        }
        const { text, linkLabel, linkUrl } = value.finePrint;
        checkText("finePrint.text", text, limits.finePrintTextMaxScalars);
        checkText("finePrint.linkLabel", linkLabel, limits.finePrintLinkLabelMaxScalars);
        if (linkUrl != null ? !isSafeFormPlacementLink(linkUrl) : linkLabel != null) {
            issues.push({ field: "finePrint.linkUrl", message: "Enter a site path, an HTTPS link or a legal document reference." });
        }
        if (linkUrl != null && linkLabel == null) {
            issues.push({ field: "finePrint.linkLabel", message: "Enter a link label." });
        }
        if (text == null && linkLabel == null && linkUrl == null) {
            issues.push({ field: "finePrint", message: "Enter fine print or a link." });
        }
    }
    return issues;
    function checkText(field, text, maximum) {
        if (text != null && !isPlainText(text, maximum)) {
            issues.push({
                field,
                message: `Enter plain text of at most ${maximum} characters without unsupported characters.`,
            });
        }
    }
}
/** Resolve usable display values from a stored block, retaining text if a link is unusable. */
export function readFormPlacementPresentation(value) {
    const resolved = {};
    if (!isRecord(value))
        return resolved;
    if (isPlainText(value.heading, limits.headingMaxScalars))
        resolved.heading = value.heading;
    if (isPlainText(value.introduction, limits.introductionMaxScalars))
        resolved.introduction = value.introduction;
    if (isContextName(value.context))
        resolved.context = value.context;
    if (isCompactPanelPlacement(value.compact))
        resolved.compact = value.compact;
    const width = normalizeFormWidth(value.width);
    if (width)
        resolved.width = width;
    const finePrint = readFinePrint(value.finePrint);
    if (finePrint)
        resolved.finePrint = finePrint;
    return resolved;
}
function readFinePrint(value) {
    if (!isRecord(value))
        return undefined;
    const { text, linkLabel, linkUrl } = value;
    const finePrint = {};
    if (isPlainText(text, limits.finePrintTextMaxScalars))
        finePrint.text = text;
    if (isPlainText(linkLabel, limits.finePrintLinkLabelMaxScalars) && isSafeFormPlacementLink(linkUrl)) {
        finePrint.linkLabel = linkLabel;
        finePrint.linkUrl = linkUrl;
    }
    return Object.keys(finePrint).length > 0 ? finePrint : undefined;
}
