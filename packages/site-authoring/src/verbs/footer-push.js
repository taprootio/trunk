import {
  getSettingsGroup,
  getSiteAuthoringCapabilities,
  PRESENTATION_REVISION,
  saveSiteFooterSettings,
  withRefusalGuidance,
} from "../api.js";
import { VERB_FOOTER_PUSH } from "../constants.js";
import { SiteAuthoringError } from "../errors.js";
import { FOOTER_PRESENTATION_FIELDS, isLegalPurposeReference, projectFooterContent } from "../_shared/footer-content.js";
import { projectFooterSettingsForWorkspace, validateFooterDocument } from "../footer-contract.js";
import { computeFooterDraftHash, stableJson } from "../footer-draft-hash.js";
import { readFooterFitInput } from "../footer-brand-inputs.js";
import { evaluateOfflineSiteChecks } from "../site-check-findings.js";
import {
  advanceFooterManifest,
  compareFooterContent,
  FOOTER_SETTINGS_FILE,
  readFooterWorkspaceContext,
  readPresentationBaseline,
  reportFooterPreview,
} from "../footer-workspace.js";
import { boundedByBytes, openSession, successResult, warnIfExternalWritesPaused } from "../session.js";
import { unservedFooterLinks } from "../chrome-input.js";
import { SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES } from "../settings-catalog.js";
import { ApiError } from "../transport.js";
import { readWorkspaceJson, WORKSPACE_LIMITS, writeWorkspaceJson } from "../workspace.js";

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireSettingsDocument(document_, siteId, expectedEntityId = siteId) {
  if (!isPlainObject(document_) || !isPlainObject(document_.settings)) {
    throw new SiteAuthoringError(
      "footer.settings_invalid",
      `${FOOTER_SETTINGS_FILE} must be the settings document written by pull.`,
      { field: FOOTER_SETTINGS_FILE },
    );
  }
  if (
    document_.entityId !== expectedEntityId
    || document_.settingsType !== SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES
  ) {
    throw new SiteAuthoringError(
      "footer.settings_site_mismatch",
      `${FOOTER_SETTINGS_FILE} is not bound to this site. Run 'taproot-site pull' again.`,
      { field: FOOTER_SETTINGS_FILE },
    );
  }
  return document_;
}

/** The complete local validation phase shared by live push and offline fixtures. */
export function validateFooterWorkspaceDocument(document_, siteId, options = {}) {
  const { expectedEntityId = siteId, ...validationOptions } = options;
  const settingsDocument = requireSettingsDocument(document_, siteId, expectedEntityId);
  return {
    document: settingsDocument,
    footerSettings: validateFooterDocument(settingsDocument.settings.footerSettings, validationOptions),
  };
}

function translateConcurrency(error) {
  if (error instanceof ApiError && error.hasField("ExpectedFooterDraftHash")) {
    return new SiteAuthoringError(
      "footer.concurrent_modification",
      "The footer changed after this workspace was pulled. Run 'taproot-site pull', reconcile the footer document, and retry.",
      { field: "expectedFooterDraftHash", status: error.status },
    );
  }
  return error;
}

const FOOTER_LINK_REASONS = Object.freeze({
  page_not_approved: "the page is not approved, so no release carries it",
  legal_page_not_published: "it is an approved legal page that was never published; deploy leaves legal pages out, so "
    + "stage and publish it from the app",
});

/** Footer page links the next release cannot render as links, reported rather than refused (TR01433). */
const FOOTER_LINK_WARNING_BYTES = 4 * 1024;

export function footerLinkWarnings(pages, footerSettings, onProgress, budget = FOOTER_LINK_WARNING_BYTES) {
  const links = unservedFooterLinks(pages, footerSettings);
  for (const link of links) {
    onProgress(`Warning: the footer link '${link.label}'${link.path === null ? "" : ` to ${link.path}`} is unavailable `
      + "until its page is in the release (a column, utility or aside link is left out; an inline link keeps only its "
      + `words): ${FOOTER_LINK_REASONS[link.reason]}.`);
  }
  // Left out, as the progress text still names the links, when not even its summary fits.
  if (links.length === 0 || budget < 512) return {};
  const reported = boundedByBytes(links, Math.min(budget - 256, FOOTER_LINK_WARNING_BYTES));
  return { footerLinkWarnings: { count: links.length, ...reported } };
}

function retainFooterPresentation(saved, footerSettings) {
  for (const field of FOOTER_PRESENTATION_FIELDS) {
    if (Object.hasOwn(footerSettings, field)) saved[field] = footerSettings[field];
    else delete saved[field];
  }
}

async function readLiveFooter(client, siteId) {
  const response = await getSettingsGroup(client, siteId, SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES);
  const current = response.sitePublishingPreferences?.footerSettings;
  if (!isPlainObject(current)) {
    throw new SiteAuthoringError("api.footer_settings_contract", "Taproot returned no draft footer document.", {
      field: "footerSettings",
    });
  }
  return projectFooterSettingsForWorkspace(current);
}

function legalReferences(settings = {}) {
  const grouped = (settings.linkColumns ?? []).flatMap((column) => (column.groups ?? []).flatMap((group) => group.links ?? []));
  const links = [...grouped, ...(settings.bottomLinks ?? []), settings.asideCta]
    .map((link) => [link?.id, link?.externalUrl]);
  const inline = ["asideHeadingContent", "asideBodyContent", "bottomContent"].flatMap((region) =>
    (settings[region]?.paragraphs ?? []).flatMap((paragraph) => paragraph.runs.map((run) => [region, run.link?.externalUrl])));
  return [...links, ...inline].filter(([, url]) => isLegalPurposeReference(url)).map(stableJson).sort();
}

/** The API saves a legal document link on any site, but only a Standard site can resolve one (TR01641). */
export async function requireStandardSiteForLegalReferences(client, siteId, current, proposed) {
  if (stableJson(legalReferences(current)) === stableJson(legalReferences(proposed))) return;
  const capabilities = await getSiteAuthoringCapabilities(client, siteId);
  if (capabilities?.formPlacementPresentationWritesEnabled === true) return;
  throw new SiteAuthoringError("footer.legal_references_unsupported",
    "Footer links to assigned legal documents are available on Standard sites.", { field: FOOTER_SETTINGS_FILE });
}

export async function footerPush(invocation) {
  const session = await openSession(invocation);
  const { client, config, siteId, onProgress } = session;
  const dryRun = invocation.dryRun === true;
  // One advisory line before this verb does any work, and only when the
  // exchange said the platform is paused. It changes nothing else: the write
  // still runs and its refusal still classifies as platform_paused (TR00692).
  if (!dryRun) warnIfExternalWritesPaused(session, VERB_FOOTER_PUSH);
  const context = await readFooterWorkspaceContext(config.workspaceDir, siteId);
  const { document: document_, footerSettings } = validateFooterWorkspaceDocument(
    await readWorkspaceJson(config.workspaceDir, FOOTER_SETTINGS_FILE, WORKSPACE_LIMITS.settingsBytes),
    siteId,
    {
      knownPageResourceIds: context.knownPageResourceIds,
      knownImageIds: context.knownImageIds,
    },
  );
  onProgress(context.manifest.settingsOnly === true
    ? "Validated the footer document and site-owned image references locally. Taproot will check page targets when saving."
    : "Validated the complete footer document, stable page targets, and site-owned image references locally.");

  const footerChecks = {
    ...evaluateOfflineSiteChecks({
      pagePaths: [],
      footerOnly: true,
      footerInput: await readFooterFitInput(config.workspaceDir, footerSettings),
      onProgress,
    }),
    ...(context.manifest.settingsOnly === true ? {} : footerLinkWarnings(context.manifest.pages, footerSettings, onProgress)),
  };

  const current = await withRefusalGuidance(onProgress, VERB_FOOTER_PUSH, async () => {
    const live = await readLiveFooter(client, siteId);
    await requireStandardSiteForLegalReferences(client, siteId, live, footerSettings);
    return live;
  });
  if (dryRun) {
    const preview = compareFooterContent(context.footer, current, footerSettings);
    reportFooterPreview(preview, onProgress);
    onProgress("Dry run: nothing was written.");
    return successResult(VERB_FOOTER_PUSH, siteId, {
      dryRun: true,
      footerFile: FOOTER_SETTINGS_FILE,
      ...preview,
      ...footerChecks,
    });
  }

  let response;
  try {
    response = await withRefusalGuidance(onProgress, "footer push", async () =>
      await saveSiteFooterSettings(
        client,
        siteId,
        projectFooterContent(footerSettings),
        context.footer.expectedDraftHash,
      ));
  } catch (error) {
    throw translateConcurrency(error);
  }

  if (!isPlainObject(response.footerSettings)) {
    throw new SiteAuthoringError(
      "api.footer_settings_contract",
      "Taproot returned no normalized footer document after saving.",
      { field: "footerSettings" },
    ).withCompletedWrites(["footerSettings"]);
  }

  let saved;
  let footerDraftHash;
  try {
    saved = projectFooterSettingsForWorkspace(response.footerSettings);
    retainFooterPresentation(saved, footerSettings);
    footerDraftHash = computeFooterDraftHash(saved);
    const nextDocument = structuredClone(document_);
    nextDocument.settings.footerSettings = saved;
    // The authorable document lands before its token. If either local write
    // fails, a stale token prevents the next push from overwriting the saved
    // remote footer and the completed-write report tells the caller to pull.
    await writeWorkspaceJson(config.workspaceDir, FOOTER_SETTINGS_FILE, nextDocument);
    // Only a changed design moves the presentation revision. The baseline
    // follows it from the revision this workspace has read, so it cannot adopt
    // newer appearance edits. Older servers may omit the fields.
    const baseline = readPresentationBaseline(context.manifest);
    const reported = PRESENTATION_REVISION.test(response.presentationRevision ?? "")
      && PRESENTATION_REVISION.test(response.previousPresentationRevision ?? "");
    const advances = reported && baseline !== undefined && baseline.revision === response.previousPresentationRevision;
    if (reported && baseline !== undefined && !advances) {
      onProgress(
        "The site's presentation moved after this workspace was pulled, so its presentation baseline was left as "
          + "it is; 'taproot-site theme push' will refuse until the workspace is pulled again.",
      );
    }
    await advanceFooterManifest(config.workspaceDir, siteId, saved, footerDraftHash, {
      presentationRevision: advances ? response.presentationRevision : undefined,
      tagDestinations: context.manifest.presentation?.tagDestinations,
      recipeMetadataDestinations: context.manifest.presentation?.recipeMetadataDestinations,
      authoredTagSlugs: context.manifest.presentation?.authoredTagSlugs,
    });
  } catch (error) {
    if (error instanceof SiteAuthoringError) throw error.withCompletedWrites(["footerSettings"]);
    throw error;
  }
  onProgress("Saved the complete footer and refreshed its local draft hash.");

  return successResult(VERB_FOOTER_PUSH, siteId, {
    footerFile: FOOTER_SETTINGS_FILE,
    footerDraftHash,
    ...footerChecks,
    written: { items: ["footerSettings"], count: 1 },
  });
}
