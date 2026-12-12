// Generated from shared/form-placement-presentation.ts by scripts/sync-field-validation.mjs. Do not edit.
import { isSafeRootRelativeOrHttpsUrl } from "./cta-decoration-paint.js";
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
    if (!isSafeRootRelativeOrHttpsUrl(value) || /[\u007F-\u009F\uD800-\uDFFF]/u.test(value))
        return false;
    return value.startsWith("/") || /^https:\/\/[^@/?#]+(?:[/?#]|$)/iu.test(value);
}
export function formPlacementPresentationIssues(value, contexts) {
    if (!isRecord(value))
        return [{ field: "presentation", message: "Enter form presentation fields as an object." }];
    const issues = [];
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
            issues.push({ field: "finePrint.linkUrl", message: "Enter a root-relative path or an HTTPS link." });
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
    if (isRecord(value.finePrint)) {
        const { text, linkLabel, linkUrl } = value.finePrint;
        const finePrint = {};
        if (isPlainText(text, limits.finePrintTextMaxScalars))
            finePrint.text = text;
        if (isPlainText(linkLabel, limits.finePrintLinkLabelMaxScalars) && isSafeFormPlacementLink(linkUrl)) {
            finePrint.linkLabel = linkLabel;
            finePrint.linkUrl = linkUrl;
        }
        if (Object.keys(finePrint).length > 0)
            resolved.finePrint = finePrint;
    }
    return resolved;
}
