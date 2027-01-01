import { FOOTER_FIT_WIDTH_LABELS, footerFitFindings } from "./_shared/footer-fit.js";
import { FOOTER_SETTINGS_FILE } from "./footer-workspace.js";
import { sanitizeDiagnostic } from "./errors.js";
import { boundedByBytes } from "./session.js";
import rules from "./_shared/site-check-rules.json" with { type: "json" };
import { RULE_SHARE_IMAGE_SHAPE, SHARE_IMAGE_MINIMUM } from "./_shared/share-image-shape.js";
import { placedCompactFormKeys } from "./form-references.js";
import { isFormKey } from "./forms-contract.js";
import { DESCRIPTION_MINIMUM_LENGTH, DESCRIPTION_WARN_LENGTH, localAuthoringMetadata, METADATA_RULE_IDS, pageStructureFindings, RULE_IMAGE_DEFAULT_MISSING, RULE_PLACE_REVIEW_AUTHOR_MISSING, TITLE_MINIMUM_LENGTH, TITLE_WARN_LENGTH } from "./_shared/page-structure-checks.js";
import { missingPageLinkFindings, normalizedPathSet } from "./_shared/site-checks.js";
import { documentTemplate, TEMPLATE_FREE_FORM, TEMPLATE_GENERATED, TEMPLATE_LEGAL } from "./typed-pages.js";
import { displayPagePath } from "./workspace.js";

/**
 * The CLI's side of the site validation pipeline (TR01085). The rules, their
 * severities and where they run are `shared/site-check-rules.json`; `validate`
 * evaluates the ones that name it offline, and lists the rest as checked by the
 * site, where `status` shows them. A finding carries a rule id and values; the
 * words below are this surface's own.
 */
export const SITE_CHECK_RULES = Object.freeze(rules.rules);
export const SITE_FINDINGS_MAX_BYTES = 8 * 1024;
const RULE_FORM_COMPACT_UNAVAILABLE = "form.compact_unavailable";

/** Why `validate` did not run the image description rule, which needs the site's image records (TR01371). */
export const IMAGE_CHECK_NOT_REQUESTED = "not_requested";
export const IMAGE_CHECK_DIRECTORY_ARGUMENT = "directory_argument";
export const IMAGE_CHECK_DOCS_SITE = "docs_site";
export const IMAGE_CHECK_READ_FAILED = "read_failed";
export const IMAGE_CHECK_READ_PARTLY_FAILED = "read_partly_failed";

/** The reason an image check was skipped, with the message the codes that have a remedy carry. */
export function imageCheckSkipped(code) {
  const messages = {
    [IMAGE_CHECK_NOT_REQUESTED]:
      "Image descriptions need the site's image records. Run 'taproot-site validate --site' or 'taproot-site pages push --dry-run' to check them.",
    [IMAGE_CHECK_DIRECTORY_ARGUMENT]:
      "Image descriptions need the site's image records. Run 'taproot-site validate --site' from the workspace, or 'taproot-site pages push --dry-run'.",
    [IMAGE_CHECK_DOCS_SITE]: "This is a managed Docs site, so the rule does not apply.",
  };
  return { ran: false, code, ...(messages[code] === undefined ? {} : { message: messages[code] }) };
}

/** The CLI's sentence for each rule, keyed by rule id. A rule without an entry falls back to its id. */
export const SITE_CHECK_WORDING = Object.freeze({
  "link.page_missing": (finding) => `links to ${finding.subject}, which is not a page of this site; `
    + "unless a redirect covers it, a text link publishes as plain text until it is fixed",
  "link.legal_unpublished": finding => `links to the legal document at ${finding.subject}, which is outside this release`,
  "legal.purpose_unresolved": finding => `uses a legal link for ${finding.subject} without a published destination`,
  "legal.newsletter_privacy_unmapped": () => "includes a newsletter signup. Map the site's privacy policy",
  "legal.newsletter_privacy_unavailable": () => "includes a newsletter signup whose mapped privacy policy is outside this release",
  "image.missing": () => "places an image that is no longer available",
  "form.none_chosen": () => "has a Form block with no form chosen",
  "form.unreadable": () => "places a form by an old key or an id the site cannot read",
  "form.missing": () => "places a form that does not exist",
  "form.archived": (finding) => `places the form '${finding.detail}', which is archived`,
  "form.key_unknown": (finding) =>
    isFormKey(finding.subject)
      ? `places the form '${finding.subject}', but the workspace has no forms/${finding.subject}.json (add that form file, run 'forms pull' if the site has it, or fix the key)`
      : `places the form '${finding.subject}', which is not a form key (lowercase letters, digits and single hyphens)`,
  [RULE_FORM_COMPACT_UNAVAILABLE]: (finding) =>
    `uses Compact layout for '${finding.subject}', but the ${finding.detail === "workspace" ? "workspace definition" : "recorded form version"} `
    + "needs only a required contact email and, optionally, one consent checkbox. The selected release’s form version determines its layout",
  "form.not_supported_on_site_type": () => "places a form, but forms are available on standard sites only",
  "form.after_submit_page_unpublished": (finding) =>
    `the form '${finding.detail}' sends visitors to ${finding.subject || "a page that no longer exists"}, which the release does not publish`,
  "form.after_submit_page_not_allowed": (finding) =>
    `the form '${finding.detail}' sends visitors to ${finding.subject}, which is not a page you created`,
  "redirect.source_invalid": () => "has a source that is not an absolute site path",
  "redirect.source_index_html": () => "has a source ending in index.html",
  "redirect.source_integration_data": () => "has a source under the integration data root",
  "redirect.source_runtime_mirror": () => "has a source under the published-site runtime",
  "redirect.source_generated_file": () => "has a source naming a file the site generates",
  "redirect.source_not_storable": () => "has a source the publisher cannot store",
  "seo.h1_missing": () =>
    "has no h1: no level 1 heading, banner title or hero title opens the page, so search engines find no page title",
  "seo.h1_demoted": (finding) =>
    `has the title '${finding.subject}', which publishes as an h2 because ${H1_CLAIMANT[finding.detail] ?? "another element"} is already the page's h1`,
  "seo.heading_renumbered": (finding) => {
    const [authored, published] = finding.detail.split(">");
    return `has the heading '${finding.subject}' written as an h${authored}, which publishes as an h${published} so no level is skipped`;
  },
  "seo.heading_before_title": (finding) =>
    `has the heading '${finding.subject}' before the page's h1; it publishes as an h${finding.detail}`,
  "a11y.image_default_missing": () => "has no default image description; set one with media images describe, then deploy",
  "a11y.link_text_empty": (finding) => `has a link to ${finding.subject} with no text`,
  "seo.title_missing": () => "has no title; add one that identifies the page",
  "seo.title_short": (finding) => `has a title of ${finding.detail} characters; consider a more specific title (guidance: ${TITLE_MINIMUM_LENGTH}–${TITLE_WARN_LENGTH})`,
  // A post card takes five lines, which holds a title within the guidance on the usual card widths (TR01437).
  "seo.title_long": (finding) => `has a title of ${finding.detail} characters; consider shortening it (guidance: ${TITLE_MINIMUM_LENGTH}–${TITLE_WARN_LENGTH}). `
    + "Search results and post cards may cut a longer title; a card ends it in an ellipsis",
  "seo.description_missing": () => "has no description; add a short account of what the page offers",
  "seo.description_short": (finding) => `has a description of ${finding.detail} characters; consider adding useful detail (guidance: ${DESCRIPTION_MINIMUM_LENGTH}–${DESCRIPTION_WARN_LENGTH})`,
  "seo.description_long": (finding) => `has a description of ${finding.detail} characters; consider shortening it (guidance: ${DESCRIPTION_MINIMUM_LENGTH}–${DESCRIPTION_WARN_LENGTH})`,
  "seo.place_review_author_missing": () => "has no credited reviewer; Google review snippets require a reviewer name",
  "seo.description_matches_title": () => "has a description that repeats its title; explain what readers will find",
  "footer.word_breaks": (finding) => footerFindingWords(finding),
  "brand.logo_on_surface": finding => {
    const [scheme, second, third] = String(finding.detail ?? "").split(":");
    const artwork = third ?? second;
    return `the ${finding.subject === "footer" ? "footer" : "header"} shows ${artwork === "dark" ? "dark" : "light"}-background ${second === "compact" ? "compact " : ""}artwork against the opposite surface brightness in the ${scheme === "dark" ? "dark" : "light"} scheme; choose its other Logo variant or adjust its Colors context`;
  },
  "seo.social_image_fallback": (finding) =>
    finding.detail === "first_image"
      ? "has no share image or cover image; link previews use the page's first image only when it is public and at "
        + "least 1200 pixels wide, so choose a share image or a cover image"
      : "has no share image, cover image or other image, so link previews show no picture; choose a share image or a "
        + "cover image",
  "seo.share_image_shape": (finding) =>
    finding.detail === "small"
      ? `has a share image smaller than ${SHARE_IMAGE_MINIMUM.width} × ${SHARE_IMAGE_MINIMUM.height} pixels, so link `
        + "previews may scale it up"
      : "has a share image whose shape is far from 1.91:1, so link previews may crop it",
});

/**
 * What to do about each rule the stored Site Health report can raise (TR01363). The report belongs to a release,
 * so a page fix reaches it only after the page is pushed, approved and staged again.
 */
export const AFTER_PAGE_FIX =
  "then, for a page edit, run taproot-site pages push and taproot-site approve, and run taproot-site deploy --staging to refresh the report";
export const SITE_CHECK_REMEDIES = Object.freeze({
  "brand.logo_on_surface": "Choose a readable header or footer logoVariant in the settings files, run taproot-site theme push, and inspect both schemes on staging. This brightness heuristic does not inspect image pixels or footer background art.",
  "footer.word_breaks": "Widen the named footer region or shorten its text in settings/site-publishing-preferences.json, run taproot-site footer push, then taproot-site deploy --staging to refresh the report.",
  "link.page_missing": `A text link to it publishes as plain text. Change the link to a page this site has, or create that page, ${AFTER_PAGE_FIX}.`,
  "link.legal_unpublished": "Publish the legal document through the app, then run taproot-site deploy --staging.",
  "legal.purpose_unresolved": "Map a public legal document to the affected purpose with taproot-site legal map <purpose> <page-path>. Ask a legal document manager to deploy the publishing preferences in Taproot.",
  "legal.newsletter_privacy_unmapped": "Map the site's privacy policy with taproot-site legal map privacy <page-path>. Ask a legal document manager to deploy the publishing preferences in Taproot.",
  "legal.newsletter_privacy_unavailable": "Publish the mapped privacy policy through the app, then run taproot-site deploy --staging.",
  "image.missing": `Remove the image from the page or replace it with one from the site's library, ${AFTER_PAGE_FIX}.`,
  // Built for each image, because the command carries the image's own revision and text.
  "a11y.image_default_missing": "Use the fix on the image finding, which names the exact command for that image.",
  "form.none_chosen": `Choose a form in the Form block, or remove the block, ${AFTER_PAGE_FIX}.`,
  "form.unreadable": `Place the form by its key (forms pull lists the site's forms), ${AFTER_PAGE_FIX}.`,
  "form.missing": `Place a form the site has: run forms push if its file is new, or correct the key, ${AFTER_PAGE_FIX}.`,
  "form.archived": `Place a form that is not archived, or restore this one in the app, ${AFTER_PAGE_FIX}.`,
  "form.not_supported_on_site_type": `Remove the Form block, because forms are available on standard sites only, ${AFTER_PAGE_FIX}.`,
  "seo.title_missing": `Give the page a title (front matter title:, or pages meta set), ${AFTER_PAGE_FIX}.`,
  "seo.title_short": `Write a more specific title of ${TITLE_MINIMUM_LENGTH}–${TITLE_WARN_LENGTH} characters, ${AFTER_PAGE_FIX}.`,
  "seo.title_long": `Shorten the title to ${TITLE_MINIMUM_LENGTH}–${TITLE_WARN_LENGTH} characters, ${AFTER_PAGE_FIX}.`,
  "seo.description_missing": `Add a short description of what the page offers, ${AFTER_PAGE_FIX}.`,
  "seo.description_short": `Add useful detail so the description runs ${DESCRIPTION_MINIMUM_LENGTH}–${DESCRIPTION_WARN_LENGTH} characters, ${AFTER_PAGE_FIX}.`,
  "seo.description_long": `Shorten the description to ${DESCRIPTION_MINIMUM_LENGTH}–${DESCRIPTION_WARN_LENGTH} characters, ${AFTER_PAGE_FIX}.`,
  "seo.place_review_author_missing": `Assign a reviewer on the page, ${AFTER_PAGE_FIX}.`,
  "seo.description_matches_title": `Rewrite the description to say what readers will find, not repeat the title, ${AFTER_PAGE_FIX}.`,
});

/** An unknown rule id, cleaned and cut so every sentence that names it stays well inside the printed limit. */
const displayRuleId = (ruleId) => [...sanitizeDiagnostic(ruleId, "unknown")].slice(0, 200).join("");

/** The remedy for a rule, or one sentence naming the rule when this release has none for it. */
export function remedyForRule(ruleId) {
  return Object.hasOwn(SITE_CHECK_REMEDIES, ruleId)
    ? SITE_CHECK_REMEDIES[ruleId]
    : `The report flagged the rule '${displayRuleId(ruleId)}', which this release has no remedy for; read its detail on the app's Site Health page.`;
}

/** What a finding's `detail` names as the element that already claims the page's h1. */
const H1_CLAIMANT = Object.freeze({
  heading: "the first level 1 heading",
  banner: "the banner at the top",
  hero: "the hero title",
  fragment: "the integration's own heading",
});

const FOOTER_REGION_ADVICE = Object.freeze({
  column: "Widen its column or shorten the label",
  aside: "Widen the aside or shorten the text",
  brand: "Widen the brand or shorten its text",
});

function footerFindingWords(finding) {
  const [width, region] = String(finding.detail ?? "").split(":");
  const widthName = Object.hasOwn(FOOTER_FIT_WIDTH_LABELS, width)
    ? FOOTER_FIT_WIDTH_LABELS[width].toLowerCase()
    : undefined;
  if (region === "aside-button") {
    return `the footer button '${finding.subject}' may overflow ${widthName ? `at ${widthName} width` : "at this width"}. Shorten its label or choose a link style`;
  }
  const advice = FOOTER_REGION_ADVICE[region] ?? "Widen the region or shorten the text";
  return `'${finding.subject}' may break mid-word ${widthName === undefined ? "at this width" : `at ${widthName} width`}. ${advice}`;
}

/** The sentence for a finding, falling back to the rule id for a rule this release has no words for. */
export function describeSiteFinding(finding) {
  const words = Object.hasOwn(SITE_CHECK_WORDING, finding.ruleId) ? SITE_CHECK_WORDING[finding.ruleId] : undefined;
  return words === undefined ? `was flagged by the site check '${displayRuleId(finding.ruleId)}'` : words(finding);
}

// Progress names this many; the JSON list is bounded by bytes instead.
export const MAXIMUM_PROGRESS_LINES = 20;
const metadataRules = new Set(METADATA_RULE_IDS);

function progressPriority({ rule, severity }) {
  if (severity === "error") return 0;
  return metadataRules.has(rule) ? 2 : 1;
}

/** Keep publish warnings ahead of recurring title and description advice in the capped terminal list. */
export function siteFindingsForProgress(items) {
  return items.toSorted((left, right) => progressPriority(left) - progressPriority(right))
    .slice(0, MAXIMUM_PROGRESS_LINES);
}

const rulesRunningAt = (point) => SITE_CHECK_RULES.filter((rule) => rule.runsAt.includes(point)).map((rule) => rule.id);

// The document rules `validate` runs offline, as the set the shared evaluator filters by.
const OFFLINE_DOCUMENT_RULES = new Set(
  SITE_CHECK_RULES.filter((rule) => rule.scope === "document" && rule.runsAt.includes("validate")).map((rule) => rule.id),
);

/** The page-structure findings for one planned page, or none for a document the rules cannot read. */
function structureFindingsFor(page) {
  if (page.document === null || typeof page.document !== "object") return [];
  const template = documentTemplate(page.document);
  const freeForm = template === TEMPLATE_FREE_FORM;
  return pageStructureFindings(
    {
      freeForm,
      legalDocument: template === TEMPLATE_LEGAL,
      reviewAuthorMissing: page.reviewAuthorMissing,
      // A place review that leaves its Person out reads as an article, so a reviewer would change nothing (TR01465).
      structuredDataPersonOmitted: page.structuredDataPersonOmitted,
      body: freeForm ? page.document : undefined,
      ...localAuthoringMetadata({
        title: page.title,
        // A legal page carries no description: Taproot stores and renders none (TR01433).
        description: template === TEMPLATE_LEGAL || page.metadataDescriptionKnown === false
          ? undefined
          : page.declaredDescription ?? page.description,
        homePage: page.pagePath === "" || page.pagePath === "/",
        generated: template === TEMPLATE_GENERATED ? page.document.data ?? {} : undefined,
      }),
    },
    OFFLINE_DOCUMENT_RULES,
  );
}

const PUSH_STRUCTURE_RULES = new Set([RULE_PLACE_REVIEW_AUTHOR_MISSING]);

/**
 * The structure findings `pages push` reports for the pages it sends, through the same shared rule `validate` runs
 * (TR01465): today the place review without a credited reviewer, which does not apply once the page omits its Person.
 */
export function pushSiteFindings(pages, onProgress = () => {}) {
  const items = [];
  for (const page of pages) {
    if (page.document === null || typeof page.document !== "object") continue;
    const input = { reviewAuthorMissing: page.reviewAuthorMissing, structuredDataPersonOmitted: page.structuredDataPersonOmitted };
    for (const finding of pageStructureFindings(input, PUSH_STRUCTURE_RULES)) {
      items.push({ rule: finding.ruleId, severity: finding.severity, file: page.file, path: displayPagePath(page.pagePath), subject: "" });
      onProgress(`Warning: ${page.file} ${describeSiteFinding({ ruleId: finding.ruleId, subject: "", detail: "" })}.`);
    }
  }
  if (items.length === 0) return {};
  const reported = boundedByBytes(items, SITE_FINDINGS_MAX_BYTES);
  return {
    findings: {
      total: items.length,
      errors: 0,
      warnings: items.length,
      items: reported.items,
      ...(reported.truncated ? { truncated: true } : {}),
    },
  };
}

/**
 * Evaluates offline page and footer rules. `footerOnly` checks settings workspaces without claiming page coverage.
 * `pagePaths` is every
 * page path the workspace knows, and `pagesComplete` says whether that list is
 * the whole site: a truncated manifest cannot say a link is broken.
 */
export function evaluateOfflineSiteChecks({
  planned,
  pagePaths,
  pagesComplete = true,
  formKeysChecked = true,
  formEvidence,
  footerInput,
  footerOnly = false,
  // Whether `validate --site` ran the image description rule (TR01371), or why it did not.
  imageCheck = imageCheckSkipped(IMAGE_CHECK_NOT_REQUESTED),
  onProgress = () => {},
}) {
  const known = normalizedPathSet([...pagePaths, ...(planned ?? []).map((page) => page.pagePath)]);
  const footer = footerInput === undefined ? { findings: [], total: 0 } : footerFitFindings(footerInput);
  const hiddenFooter = footer.total - footer.findings.length;

  const found = [];
  let compactEvaluated = false;
  let compactEvidenceMissing = false;
  for (const page of footerOnly ? [] : planned ?? []) {
    if (page.document === null || typeof page.document !== "object") continue;
    // The link rule needs every page path; the structure rules read only the page itself.
    const linkFindings = pagesComplete ? missingPageLinkFindings(page.document, page.pagePath ?? "", known) : [];
    for (const finding of [...linkFindings, ...structureFindingsFor(page)]) found.push({ page, finding });
    const compactForms = [
      ...placedCompactFormKeys(page.document).map((key) => ({ key, formKey: key })),
      ...(page.reusableCompactForms ?? []),
    ];
    for (const { key, formKey, row } of compactForms) {
      const evidence = formKey === undefined ? undefined : formEvidence?.(formKey, row);
      if (evidence === undefined) {
        compactEvidenceMissing = true;
        continue;
      }
      compactEvaluated = true;
      if (!evidence.eligible) found.push({ page, finding: {
        ruleId: RULE_FORM_COMPACT_UNAVAILABLE, severity: "warning", subject: key, detail: evidence.source,
      } });
    }
  }
  for (const finding of footer.findings) found.push({ finding });
  // Keep severity and catalogue order in the byte-capped JSON list.
  const catalogueOrder = (ruleId) => SITE_CHECK_RULES.findIndex((rule) => rule.id === ruleId);
  const severityOrder = (finding) => (finding.severity === "error" ? 0 : 1);
  found.sort((left, right) =>
    severityOrder(left.finding) - severityOrder(right.finding)
    || catalogueOrder(left.finding.ruleId) - catalogueOrder(right.finding.ruleId)
  );

  const items = [];
  for (const { page, finding } of found) {
    const subject = [...sanitizeDiagnostic(finding.subject, "")].slice(0, 300).join("");
    const item = {
      rule: finding.ruleId,
      severity: finding.severity,
      file: page === undefined ? FOOTER_SETTINGS_FILE : page.file,
      ...(page === undefined ? {} : { path: displayPagePath(page.pagePath) }),
      subject,
      ...(finding.detail === "" ? {} : { detail: finding.detail }),
    };
    items.push(item);
  }
  for (const item of siteFindingsForProgress(items)) {
    const words = describeSiteFinding({ ruleId: item.rule, subject: item.subject, detail: item.detail ?? "" });
    onProgress(`Warning: ${item.file} ${words}.`);
  }
  if (items.length > MAXIMUM_PROGRESS_LINES) {
    onProgress(`Warning: ${items.length - MAXIMUM_PROGRESS_LINES} more site check finding(s); see findings.`);
  }
  if (hiddenFooter > 0) onProgress(`Warning: and ${hiddenFooter} more footer fit finding(s); widen or shorten the footer text and run validate again.`);
  const reported = boundedByBytes(items, SITE_FINDINGS_MAX_BYTES);
  const total = items.length + hiddenFooter;
  const footerSkipped = footerInput !== undefined && footerInput.enabled !== true ? ["footer.word_breaks"] : [];
  const errors = items.filter((item) => item.severity === "error").length;
  return {
    findings: {
      total,
      errors,
      warnings: total - errors,
      items: reported.items,
      ...(reported.truncated || hiddenFooter > 0 ? { truncated: true } : {}),
    },
    siteChecks: footerOnly ? {
      ranOffline: footerInput === undefined ? [] : ["footer.word_breaks"],
      ...(footerSkipped.length === 0 ? {} : { skipped: footerSkipped }),
    } : {
      ranOffline: rulesRunningAt("validate").filter((id) => id !== RULE_FORM_COMPACT_UNAVAILABLE || compactEvaluated),
      // Local values are checked above; only a deployment knows every effective fallback.
      deferredToDeployment: [...METADATA_RULE_IDS],
      // Rules that need the site's own records; `taproot-site status` shows what the site finds.
      checkedBySite: SITE_CHECK_RULES.filter((rule) => !rule.runsAt.includes("validate") && rule.runsAt.includes("health"))
        .map((rule) => rule.id),
      // Rules the deploy itself applies; the deploy refusal names them, and no read reports them beforehand.
      checkedAtDeploy: SITE_CHECK_RULES.filter((rule) =>
        !rule.runsAt.includes("validate") && !rule.runsAt.includes("health") && rule.runsAt.includes("deploy")
      ).map((rule) => rule.id),
      // Rules only the page editor evaluates, such as its selected cover.
      checkedInEditor: SITE_CHECK_RULES.filter((rule) =>
        !rule.runsAt.includes("validate") && !rule.runsAt.includes("health") && !rule.runsAt.includes("deploy")
        && rule.runsAt.includes("edit")
      ).map((rule) => rule.id),
      // A rule that had nothing to read: a truncated page manifest, no site read for the images, or a workspace
      // with no form files, or a disabled footer. In catalogue order.
      ...(pagesComplete && formKeysChecked && imageCheck.ran && !compactEvidenceMissing && footerSkipped.length === 0
        ? {}
        : {
          skipped: [
            ...(pagesComplete ? [] : ["link.page_missing"]),
            // Both rules read the site's own image records.
            ...(imageCheck.ran ? [] : [RULE_IMAGE_DEFAULT_MISSING, RULE_SHARE_IMAGE_SHAPE]),
            ...(formKeysChecked ? [] : ["form.key_unknown"]),
            ...(compactEvidenceMissing ? [RULE_FORM_COMPACT_UNAVAILABLE] : []),
            ...footerSkipped,
          ],
        }),
      ...(compactEvidenceMissing ? { formCompactCheckReason: {
        code: "form_definition_unavailable",
        message: "Some compact placements have no local form definition or version-matched catalog evidence.",
      } } : {}),
      ...(imageCheck.ran
        ? {}
        : { imageCheckReason: { code: imageCheck.code, ...(imageCheck.message === undefined ? {} : { message: imageCheck.message }) } }),
    },
  };
}


/** Add one offline step without losing the evaluator's findings or coverage metadata. */
export function mergeOfflineSiteChecks(primary, secondary) {
  const reported = boundedByBytes([...primary.findings.items, ...secondary.findings.items], SITE_FINDINGS_MAX_BYTES);
  const union = name => [...new Set([...(primary.siteChecks[name] ?? []), ...(secondary.siteChecks[name] ?? [])])];
  const skipped = union("skipped");
  return {
    ...primary,
    findings: {
      total: primary.findings.total + secondary.findings.total,
      errors: primary.findings.errors + secondary.findings.errors,
      warnings: primary.findings.warnings + secondary.findings.warnings,
      items: reported.items,
      ...(primary.findings.truncated || secondary.findings.truncated || reported.truncated ? { truncated: true } : {}),
    },
    siteChecks: {
      ...primary.siteChecks,
      ranOffline: union("ranOffline"),
      ...(skipped.length === 0 ? {} : { skipped }),
    },
  };
}
