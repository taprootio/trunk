import { reviewFragment } from "../review-scheme.js";
import {
  AUTHORING_PREVIEW_HANDOFF_LIFETIME_MILLISECONDS,
  createAuthoringPreview,
  mintAuthoringPreviewHandoff,
  translateAuthoringPreviewApiError,
  waitForAuthoringPreview,
  withRefusalGuidance,
} from "../api.js";
import { LIMITS, VERB_PREVIEW_PAGE } from "../constants.js";
import { asSiteAuthoringError, isCanonicalUuid, SiteAuthoringError } from "../errors.js";
import { openSession, successResult, warnIfExternalWritesPaused } from "../session.js";
import { normalizePagePath, readManifest } from "../workspace.js";

async function mintPreviewHandoffs(client, ready, now, onProgress, batch) {
  // The mint requests start together so the first link does not age while the others are minted.
  const mintedAt = [];
  const handoffs = await Promise.all(ready.map(async (preview, index) => {
    if (preview.graphOnly) {
      return { structuredData: preview.structuredData, structuredDataDiagnostics: preview.structuredDataDiagnostics };
    }
    const report = progressFor(onProgress, batch ? `[${index + 1}/${ready.length}] ` : "");
    const handoff = await browserHandoff(client, preview, now, report);
    mintedAt[index] = now();
    return handoff;
  }));
  // A slow mint can leave an earlier link dead. Its age is judged on the local clock alone, so a skewed clock
  // cannot hide or invent an expiry; a dead link is recovered like any other late failure.
  const finished = now();
  if (mintedAt.some((minted) => finished - minted >= AUTHORING_PREVIEW_HANDOFF_LIFETIME_MILLISECONDS)) {
    throw new SiteAuthoringError("preview.expired", "A browser handoff expired before every handoff was minted.");
  }
  return handoffs;
}

/**
 * Creates an immutable page preview for each selected page, observes the
 * generator-owned renders, and mints every short browser handoff only after all
 * the snapshots are ready, so the two-minute single-use links are as fresh as
 * they can be when the command returns.
 *
 * A canonical UUID selects directly. A page path resolves through the pulled
 * manifest, giving push, approve, and preview one human-facing selector. One
 * selector returns the flat result; several return `previews[]` with the same
 * fields per page. The URL is emitted only in the final success object — never
 * in progress or failure text — because its query value is a two-minute bearer
 * capability.
 */
export async function previewPage(invocation) {
  const fragment = reviewFragment(invocation);
  const selectors = requestedSelectors(invocation);
  const session = await openSession(invocation);
  const { client, config, siteId, now, onProgress } = session;
  // One advisory line before this verb does any work, and only when the
  // exchange said the platform is paused. It changes nothing else: the write
  // still runs and its refusal still classifies as platform_paused (TR00692).
  warnIfExternalWritesPaused(session, VERB_PREVIEW_PAGE);
  const pageIds = await resolvePageIds(selectors, { config, siteId, onProgress });
  const batch = pageIds.length > 1;
  const created = [];
  try {
    return await withRefusalGuidance(onProgress, "authoring preview", async () => {
      // Every snapshot is requested first so the renders run side by side, then each is awaited, then every handoff
      // is minted together at the end.
      for (const [index, pageId] of pageIds.entries()) {
        const report = progressFor(onProgress, batch ? `[${index + 1}/${pageIds.length}] ` : "");
        report("Requesting an immutable authoring preview snapshot.");
        const snapshot = await createAuthoringPreview(client, siteId, pageId, {
          graphOnly: invocation.structuredDataGraph, useApprovedVersion: invocation.useApprovedVersion,
        });
        created.push(snapshot);
        report(
          `Authoring preview created: pageId=${snapshot.pageId} snapshotId=${snapshot.snapshotId} revision=${snapshot.revision} expiresAt=${snapshot.expiresAt} storedPreviews=${snapshot.storedPreviewCount}/${snapshot.storedPreviewCap}.`,
        );
        for (const evicted of snapshot.evictedPreviews) {
          report(
            `Authoring preview evicted at the stored-preview cap: pageId=${evicted.pageId} snapshotId=${evicted.snapshotId} capturedAt=${evicted.capturedAt}.`,
          );
        }
      }
      onProgress(
        batch
          ? `The ${pageIds.length} authoring previews were accepted; waiting for the renders to become ready.`
          : "The authoring preview was accepted; waiting for the render to become ready.",
      );
      const credentialScope = invocation.managedStructuredData ? "--managed-structured-data"
        : invocation.legalDrafts ? "--legal-drafts" : undefined;
      const ready = [];
      for (const [index, snapshot] of created.entries()) {
        const report = progressFor(onProgress, batch ? `[${index + 1}/${created.length}] ` : "");
        ready.push(await waitForAuthoringPreview(client, { created: snapshot, onProgress: report, now, credentialScope }));
      }
      const handoffs = await mintPreviewHandoffs(client, ready, now, onProgress, batch);
      const results = ready.map((preview, index) => ({
        pageId: preview.pageId,
        snapshotId: preview.snapshotId,
        status: preview.status,
        revision: preview.revision,
        draftRevision: preview.draftRevision,
        capturedAt: preview.capturedAt,
        ...handoffs[index],
        ...(fragment ? { url: handoffs[index].url + fragment, scheme: invocation.themeScheme } : {}),
        expiresAt: preview.expiresAt,
        storedPreviewCap: created[index].storedPreviewCap,
        storedPreviewCount: created[index].storedPreviewCount,
        evictedPreviews: created[index].evictedPreviews,
      }));
      return successResult(VERB_PREVIEW_PAGE, siteId, batch ? { previews: results } : results[0]);
    });
  } catch (error) {
    const translated = asSiteAuthoringError(translateAuthoringPreviewApiError(error));
    // A batch names every snapshot it created; a single page keeps its one record.
    if (batch) translated.withPreviewRecoveries(created);
    else if (created[0]) translated.withPreviewRecovery(created[0]);
    throw translated;
  }
}

function progressFor(onProgress, prefix) {
  return prefix === "" ? onProgress : (message, event) => onProgress(`${prefix}${message}`, event);
}

function selectorArguments(invocation) {
  let selectors;
  if (Array.isArray(invocation.pageSelectors)) {
    selectors = invocation.pageSelectors;
    if (selectors.length === 0 || selectors.some((selector) => typeof selector !== "string")) {
      throw new SiteAuthoringError(
        "preview.page_selector_invalid",
        "preview page requires at least one page path or canonical lowercase page UUID.",
        { field: "pageSelector", exitCode: 2 },
      );
    }
  } else {
    if (typeof invocation.pageSelector !== "string" && !isCanonicalUuid(invocation.pageId)) {
      throw new SiteAuthoringError(
        "preview.page_id_invalid",
        "preview page requires one canonical lowercase page UUID when called programmatically with pageId.",
        { field: "pageId", exitCode: 2 },
      );
    }
    selectors = [invocation.pageSelector ?? invocation.pageId];
  }
  return selectors;
}

/** The selectors this call asked for, refused before any session or request when the list itself is wrong. */
function requestedSelectors(invocation) {
  const selectors = selectorArguments(invocation);
  for (const selector of selectors) {
    if (typeof selector === "string" && !isCanonicalUuid(selector) && isCanonicalUuid(selector.toLowerCase())) {
      throw new SiteAuthoringError(
        "preview.page_selector_invalid",
        "preview page UUID selectors must use canonical lowercase characters.",
        { field: "pageSelector", exitCode: 2 },
      );
    }
  }
  if (selectors.length > LIMITS.previewPages) {
    throw new SiteAuthoringError(
      "preview.too_many_pages",
      `preview page accepts at most ${LIMITS.previewPages} pages in one command; run another command for the rest.`,
      { field: "pageSelector", exitCode: 2 },
    );
  }
  if (selectors.length > 1 && invocation.structuredDataGraph) {
    throw new SiteAuthoringError(
      "preview.structured_data_single_page",
      "preview page --structured-data inspects one page at a time.",
      { field: "pageSelector", exitCode: 2 },
    );
  }
  if (new Set(selectors).size !== selectors.length) throw duplicateSelectors();
  return selectors;
}

function duplicateSelectors() {
  return new SiteAuthoringError(
    "preview.page_duplicate",
    "preview page was given the same page more than once. Name each page once.",
    { field: "pageSelector", exitCode: 2 },
  );
}

/** Resolves every selector to a page id before any snapshot is created, and refuses two selectors for one page. */
async function resolvePageIds(selectors, { config, siteId, onProgress }) {
  let manifest;
  const pageIds = [];
  for (const selector of selectors) {
    if (isCanonicalUuid(selector)) {
      pageIds.push(selector);
      continue;
    }
    const pagePath = normalizePagePath(selector);
    if (pagePath === undefined) {
      throw new SiteAuthoringError(
        "preview.page_selector_invalid",
        `'${selector}' is not a usable page path or canonical lowercase page UUID.`,
        { field: "pageSelector", exitCode: 2 },
      );
    }
    manifest ??= await readManifest(config.workspaceDir, siteId);
    const matches = manifest.pages.filter((entry) =>
      typeof entry?.pageId === "string" && normalizePagePath(entry.path) === pagePath);
    if (matches.length !== 1 || !isCanonicalUuid(matches[0].pageId)) {
      throw new SiteAuthoringError(
        "preview.page_not_found",
        `No unique manifest page was found for path '${pagePath || "/"}'. Run 'taproot-site pull' and try again.`,
        // The homepage normalizes to the empty path, which the emitters drop
        // as falsy; name it by its documented spelling so the stable error
        // contract keeps a field for every unknown path.
        { field: pagePath || "/" },
      );
    }
    pageIds.push(matches[0].pageId);
    onProgress(`Resolved page path '${pagePath}' to pageId=${matches[0].pageId}.`);
  }
  if (new Set(pageIds).size !== pageIds.length) throw duplicateSelectors();
  return pageIds;
}

async function browserHandoff(client, ready, now, onProgress) {
  onProgress("The authoring preview is ready; minting a short-lived browser handoff.");
  const handoff = await mintAuthoringPreviewHandoff(client, ready, { now });
  return { stagingHost: ready.stagingHost, url: handoff.url, handoffExpiresAt: handoff.handoffExpiresAt };
}
