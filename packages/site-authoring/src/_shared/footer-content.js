// Generated from shared/footer-content.ts by scripts/sync-field-validation.mjs. Do not edit.
import { isSafeUrl } from "./url-safety.js";
export const FOOTER_DRAFT_VERSION = "footer-draft-v11";
/** These fields belong to presentation; footer content saves and dirty checks leave them alone. */
export const FOOTER_PRESENTATION_FIELDS = ["context", "logoVariant"];
/** Preserve raw content values; callers decide whether their document needs normalization. */
export function projectFooterContent(settings) {
    const content = { ...settings };
    for (const field of FOOTER_PRESENTATION_FIELDS)
        delete content[field];
    return content;
}
const legalReference = /^taproot-legal:(cookies|disclosures|privacy|terms)$/u;
export function legalPurposeOf(value) {
    return legalReference.exec(value)?.[1];
}
export function isLegalPurposeReference(value) {
    return legalReference.test(value);
}
/** Interpret purpose markers only where the authoring contract permits them. */
export function legalDestination(link, publishedPaths) {
    const purpose = legalPurposeOf(link);
    if (purpose === undefined)
        return { kind: "literal", href: link };
    const path = publishedPaths?.[purpose];
    return { kind: "purpose", purpose, href: path?.startsWith("/") && isSafeUrl(path) ? path : null };
}
/** Live settings without a path inventory can only assume an authored page target exists. */
export function footerDestination(target, pathsByResourceId, publishedLegalPaths) {
    const pageResourceId = target.pageResourceId?.trim() ?? "";
    const externalUrl = target.externalUrl?.trim() ?? "";
    if (Boolean(pageResourceId) === Boolean(externalUrl))
        return null;
    if (pageResourceId) {
        return { kind: "resource", resourceId: pageResourceId, href: footerResourceUrl(pageResourceId, pathsByResourceId) };
    }
    const destination = legalDestination(externalUrl, publishedLegalPaths);
    if (destination.kind === "purpose")
        return destination;
    const href = normalizeExternalTargetUrl(externalUrl);
    return href ? { kind: "literal", href } : null;
}
function footerResourceUrl(resource, paths) {
    if (paths === undefined)
        return "/";
    const path = paths.get(resource);
    return path && isSafeUrl(path) ? path : null;
}
/** Preserve authored contact URLs. URL.toString() can re-encode phone or address punctuation. */
function normalizeExternalTargetUrl(candidate) {
    // The generic safe-link rule also allows relative paths. An external footer
    // target must be absolute, and the write paths also refuse C1 controls.
    if (!candidate || !isSafeUrl(candidate) || /[\u0080-\u009f]/u.test(candidate))
        return null;
    let parsed;
    try {
        parsed = new URL(candidate);
    }
    catch {
        return null;
    }
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.username || parsed.password || !parsed.hostname ? null : parsed.toString();
    }
    if (parsed.protocol !== "mailto:" && parsed.protocol !== "tel:")
        return null;
    if (candidate.slice(candidate.indexOf(":") + 1).startsWith("//"))
        return null;
    return parsed.pathname.length > 0 ? candidate : null;
}
