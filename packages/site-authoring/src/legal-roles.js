import { SiteAuthoringError } from "./errors.js";

/**
 * Legal document roles as the site checks them (`LegalDocumentRoles` and
 * `LegalDocumentPageValidation` in the API), so a creator site learns before a
 * push which role it may use (TR01433).
 */

export const LEGAL_ROLE_OTHER_NOTICE = "other_notice";
export const LEGAL_ROLE_MEMBERSHIP_TERMS = "membership_terms";
const TESTER_LICENSE_TERMS_ROLE = "tester_license_terms";
const TESTER_LICENSE_TERMS_KEY = "tester-license-terms";

/** The roles a creator site may use. Every other role is Taproot's own. */
export const CREATOR_LEGAL_ROLES = Object.freeze([LEGAL_ROLE_OTHER_NOTICE, LEGAL_ROLE_MEMBERSHIP_TERMS]);

/** Roles only Taproot's platform legal site may use (`LegalDocumentRoles.IsTaprootOwned`). */
export const TAPROOT_OWNED_LEGAL_ROLES = Object.freeze([
  "platform_terms",
  "privacy_notice",
  "cookie_notice",
  "affiliate_agreement",
  "creator_commerce_terms",
  "creator_merchant_commerce_terms",
  "member_purchase_terms",
  "creator_merchant_member_purchase_terms",
  "free_membership_program_terms",
  "free_membership_join_terms",
  TESTER_LICENSE_TERMS_ROLE,
]);

/** A membership-terms key is its product slug and this suffix, at `/<product-slug>/membership-terms` (`LegalDocumentRoles`). */
const MEMBERSHIP_TERMS_KEY_SUFFIX = "-membership-terms";
const MEMBERSHIP_TERMS_PATH_SEGMENT = "membership-terms";

/** The site's document key rule (`LegalDocumentPageValidation.DocumentKeyPattern`). */
const DOCUMENT_KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/**
 * Document keys Taproot reserves for its own roles: the site resolves an other_notice with one of these keys to the
 * Taproot-owned role (`LegalDocumentRoles.Resolve`).
 */
export const TAPROOT_RESERVED_LEGAL_KEYS = Object.freeze([
  "terms-of-service",
  "privacy-notice",
  "cookie-notice",
  "affiliate-agreement",
  "creator-commerce-terms",
  "member-purchase-terms",
  "creator-merchant-commerce-terms",
  "creator-merchant-member-purchase-terms",
  "free-membership-program-terms",
  "free-membership-join-terms",
  TESTER_LICENSE_TERMS_KEY,
]);

/**
 * The refusal for a legal source's role and key at its path, or undefined. `platformLegalSite` is true only when
 * the stored legal-drafts sign-in says this is Taproot's platform legal site. Whether a membership-terms key names
 * one of the site's products only the site can check; its key and path shape are checked here (TR01437).
 */
export function legalRoleRefusal({ documentRole, documentKey }, pagePath, file, { platformLegalSite = false } = {}) {
  const role = (documentRole ?? "").trim().toLowerCase();
  const key = (documentKey ?? "").trim().replace(/^\/+|\/+$/gu, "").toLowerCase();
  const path = (pagePath ?? "").replace(/^\/+|\/+$/gu, "");
  if (isTesterTermsIdentity(role, key, path)) {
    return testerTermsRefusal({ role, key, path, file, platformLegalSite });
  }
  if (TAPROOT_OWNED_LEGAL_ROLES.includes(role)) return ownedRoleRefusal(role, file, platformLegalSite);
  if (!CREATOR_LEGAL_ROLES.includes(role)) {
    return new SiteAuthoringError(
      "pages.legal_role_unknown",
      `'${file}' ${role === "" ? "has no documentRole" : `has the documentRole '${role}', which Taproot does not know`}. Use one of: `
        + `${CREATOR_LEGAL_ROLES.join(", ")}.`,
      { field: `${file}:data.documentRole` },
    );
  }
  return creatorLegalRoleRefusal({ role, documentKey, key, path, file, platformLegalSite });
}

function ownedRoleRefusal(role, file, platformLegalSite) {
  if (platformLegalSite) return undefined;
  return new SiteAuthoringError(
    "pages.legal_role_taproot_owned",
    `'${file}' uses the documentRole '${role}', which only Taproot's platform legal site may use. A site's own `
      + `policy, its privacy policy included, uses '${LEGAL_ROLE_OTHER_NOTICE}' with the documentKey equal to the `
      + "last segment of its path (documentKey 'privacy' at /privacy).",
    { field: `${file}:data.documentRole` },
  );
}

function creatorLegalRoleRefusal({ role, documentKey, key, path, file, platformLegalSite }) {
  const lastSegment = path.split("/").at(-1) ?? "";
  if (role === LEGAL_ROLE_OTHER_NOTICE && !platformLegalSite
    && TAPROOT_RESERVED_LEGAL_KEYS.includes(key)) {
    return new SiteAuthoringError(
      "pages.legal_key_reserved",
      `'${file}' uses the documentKey '${key}', which Taproot reserves for its own documents. Use another key and `
        + "a path ending in it (documentKey 'privacy' at /privacy).",
      { field: `${file}:data.documentKey` },
    );
  }
  if (!DOCUMENT_KEY_PATTERN.test(key)) {
    return new SiteAuthoringError(
      "pages.legal_key_invalid",
      `'${file}' has the documentKey '${key}'; a document key uses lowercase letters, numbers and hyphens.`,
      { field: `${file}:data.documentKey` },
    );
  }
  if (role === LEGAL_ROLE_OTHER_NOTICE && key !== lastSegment) {
    return new SiteAuthoringError(
      "pages.legal_key_path_mismatch",
      `'${file}' is an ${LEGAL_ROLE_OTHER_NOTICE} with the documentKey '${documentKey ?? ""}', but its path ends in `
        + `'${lastSegment}'. An ${LEGAL_ROLE_OTHER_NOTICE}'s documentKey is the last segment of its path.`,
      { field: `${file}:data.documentKey` },
    );
  }
  return role === LEGAL_ROLE_MEMBERSHIP_TERMS ? membershipTermsRefusal(key, path, file, documentKey) : undefined;
}

function membershipTermsRefusal(key, path, file, documentKey) {
  const productSlug = key.endsWith(MEMBERSHIP_TERMS_KEY_SUFFIX) ? key.slice(0, -MEMBERSHIP_TERMS_KEY_SUFFIX.length) : "";
  if (productSlug === "" || path !== `${productSlug}/${MEMBERSHIP_TERMS_PATH_SEGMENT}`) {
    return new SiteAuthoringError(
      "pages.legal_membership_terms_mismatch",
      `'${file}' is ${LEGAL_ROLE_MEMBERSHIP_TERMS} with the documentKey '${documentKey ?? ""}' at /${path}. Membership `
        + `terms use the documentKey '<product-slug>${MEMBERSHIP_TERMS_KEY_SUFFIX}' at `
        + `/<product-slug>/${MEMBERSHIP_TERMS_PATH_SEGMENT}, where <product-slug> is one of the site's membership `
        + "products; the site checks that the product exists.",
      { field: `${file}:data.documentKey` },
    );
  }
  return undefined;
}

function isTesterTermsIdentity(role, key, path) {
  return role === TESTER_LICENSE_TERMS_ROLE || key === TESTER_LICENSE_TERMS_KEY || path === TESTER_LICENSE_TERMS_KEY;
}

function testerTermsRefusal({ role, key, path, file, platformLegalSite }) {
  if (!platformLegalSite) {
    return new SiteAuthoringError(
      "pages.legal_role_taproot_owned",
      `'${file}' uses the Tester License Terms identity, which is reserved for Taproot's platform legal site.`,
      { field: `${file}:data.documentRole` },
    );
  }
  if (role !== TESTER_LICENSE_TERMS_ROLE || key !== TESTER_LICENSE_TERMS_KEY || path !== TESTER_LICENSE_TERMS_KEY) {
    return new SiteAuthoringError(
      "pages.legal_tester_terms_identity",
      `'${file}' must use documentRole '${TESTER_LICENSE_TERMS_ROLE}' and documentKey '${TESTER_LICENSE_TERMS_KEY}' at /${TESTER_LICENSE_TERMS_KEY}.`,
      { field: `${file}:data.documentKey` },
    );
  }
  return undefined;
}

export function testerTermsNonLegalPathRefusal(pagePath, file) {
  const path = (pagePath ?? "").replace(/^\/+|\/+$/gu, "").toLowerCase();
  if (path !== TESTER_LICENSE_TERMS_KEY) return undefined;
  return new SiteAuthoringError(
    "pages.legal_tester_terms_identity",
    `'${file}' uses /${TESTER_LICENSE_TERMS_KEY}, which is reserved for the platform Tester License Terms page.`,
    { field: `${file}:path` },
  );
}
