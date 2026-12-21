import assert from "node:assert/strict";
import test from "node:test";

import { legalRoleRefusal, testerTermsNonLegalPathRefusal } from "../src/legal-roles.js";

const FILE = "pages/privacy.pm.json";

// TR01433: the roles and key rule the site enforces, named before a push.
for (const [name, identity, pagePath, options, code] of [
  ["Tester License Terms on a creator site", { documentRole: "tester_license_terms", documentKey: "tester-license-terms" }, "tester-license-terms", {}, "pages.legal_role_taproot_owned"],
  ["Tester License Terms disguised as a creator notice", { documentRole: "other_notice", documentKey: "tester-license-terms" }, "tester-license-terms", {}, "pages.legal_role_taproot_owned"],
  ["Tester License Terms at the canonical platform path", { documentRole: "tester_license_terms", documentKey: "tester-license-terms" }, "tester-license-terms", { platformLegalSite: true }, undefined],
  ["Tester License Terms at another platform path", { documentRole: "tester_license_terms", documentKey: "tester-license-terms" }, "terms", { platformLegalSite: true }, "pages.legal_tester_terms_identity"],
  ["a Taproot-owned role on a creator site", { documentRole: "privacy_notice", documentKey: "privacy" }, "privacy", {}, "pages.legal_role_taproot_owned"],
  ["a Taproot-owned role on the platform legal site", { documentRole: "privacy_notice", documentKey: "privacy" }, "privacy", { platformLegalSite: true }, undefined],
  ["an unknown role", { documentRole: "privacy_policy", documentKey: "privacy" }, "privacy", {}, "pages.legal_role_unknown"],
  ["an other_notice whose key is the last path segment", { documentRole: "other_notice", documentKey: "privacy" }, "legal/privacy", {}, undefined],
  ["an other_notice whose key is not the last path segment", { documentRole: "other_notice", documentKey: "privacy-policy" }, "privacy", {}, "pages.legal_key_path_mismatch"],
  ["membership terms, which the site checks against its products", { documentRole: "membership_terms", documentKey: "club-membership-terms" }, "club/membership-terms", {}, undefined],
  ["membership terms whose key has no membership-terms suffix", { documentRole: "membership_terms", documentKey: "terms" }, "terms", {}, "pages.legal_membership_terms_mismatch"],
  ["membership terms at a path other than its product's", { documentRole: "membership_terms", documentKey: "club-membership-terms" }, "club-membership-terms", {}, "pages.legal_membership_terms_mismatch"],
  ["membership terms with slashes and capitals in its key and path, as the site trims them", { documentRole: "membership_terms", documentKey: "/Club-Membership-Terms/" }, "/club/membership-terms/", {}, undefined],
  ["membership terms whose key is only the suffix", { documentRole: "membership_terms", documentKey: "-membership-terms" }, "/membership-terms", {}, "pages.legal_key_invalid"],
  ["an other_notice with a key Taproot reserves", { documentRole: "other_notice", documentKey: "privacy-notice" }, "privacy-notice", {}, "pages.legal_key_reserved"],
  ["an other_notice whose key ends like membership terms", { documentRole: "other_notice", documentKey: "club-membership-terms" }, "club-membership-terms", {}, undefined],
  ["an other_notice key with slashes, as the site trims them", { documentRole: "other_notice", documentKey: "/privacy/" }, "privacy", {}, undefined],
  ["an other_notice at a capitalized path, which the site compares as written", { documentRole: "other_notice", documentKey: "privacy" }, "Privacy", {}, "pages.legal_key_path_mismatch"],
  ["a key outside the site's pattern", { documentRole: "other_notice", documentKey: "privacy_policy" }, "privacy_policy", {}, "pages.legal_key_invalid"],
  ["a source with no role, which the site refuses too", { documentRole: "", documentKey: "terms" }, "terms", {}, "pages.legal_role_unknown"],
]) {
  test(`legal role check: ${name}`, () => {
    assert.equal(legalRoleRefusal(identity, pagePath, FILE, options)?.code, code);
  });
}

test("a non-Legal page cannot take the tester terms path", () => {
  assert.equal(testerTermsNonLegalPathRefusal("/Tester-License-Terms/", FILE)?.code, "pages.legal_tester_terms_identity");
  assert.equal(testerTermsNonLegalPathRefusal("/about/tester-license-terms", FILE), undefined);
});
