import { promotedContents } from "./deployments-show.js";
import { describeNavigationReadiness, isNavigationReady, reportNavigationReadiness } from "../navigation-readiness.js";
import {
  DEPLOYMENT_ENVIRONMENT_PRODUCTION,
  DEPLOYMENT_ENVIRONMENT_STAGING,
  DEPLOYMENT_REQUEST_OUTCOME_COALESCED,
  DEPLOYMENT_REQUEST_OUTCOME_UNCHANGED,
  DEPLOYMENT_STATUS_COMPLETED,
  STAGING_HOSTING_UNAVAILABLE,
  deploySite,
  describePageEstimate,
  getDeploySelection,
  getPublishingReadiness,
  getStagingPreviewStatus,
  listDeployments,
  mintStagingPreviewHandoff,
  resetSiteStaging,
  waitForDeployment,
  withRefusalGuidance,
} from "../api.js";
import {
  DEPLOY_TARGET_PRODUCTION,
  DEPLOY_TARGET_RESET_STAGING,
  DEPLOY_TARGET_STAGING,
  LIMITS,
  REFUSAL_CAPABILITY_MISSING,
  REFUSAL_CREDENTIAL_REJECTED,
  REFUSAL_UNCLASSIFIED,
  SURFACE_DOCS_PRESENTATION,
  SURFACE_NONE,
  VERB_DEPLOY,
} from "../constants.js";
import { SiteAuthoringError } from "../errors.js";
import { reportLeftForSchedules } from "../page-schedules-api.js";
import { boundedByBytes, boundedList, openSession, successResult, warnIfExternalWritesPaused } from "../session.js";
import { stagingCertificateWarnings } from "../local-certificate.js";
import { HANDOFF_NOT_REQUESTED_PROGRESS, handoffNotRequested, inspectStagingPreview } from "../staging-check.js";
import { confirmStagingServed, readStagingReleaseBefore, unverifiedStagingServed } from "../staging-served.js";
import { missingTagDestinations, reportTagDestinationWarnings } from "../tag-destination-warnings.js";
import { ApiError } from "../transport.js";
import { readManifest, writeManifest } from "../workspace.js";
import { DEPLOY_HEALTH_BUDGETS, DOCS_SITE_HEALTH_NOT_COVERED, readFailureCode, readSiteHealthReport } from "./health.js";
import { STAGING_REVIEW_GUIDANCE } from "./staging-review.js";

/**
 * When a redirect goes live (TR00702, TR00968, TR01236).
 *
 * A redirect or gone entry is a file inside the release this deploy publishes.
 * It goes live with that release and no other way: staging shows it as soon as
 * the staged release is served, production shows it when the release is
 * promoted. The release itself reaches the edge after the deployment reports
 * completed: Cloudflare propagates the route and the Worker caches it, so the
 * previous release can answer for about two minutes (the note below quotes the
 * ceiling). A check that does not see an entry is looking at a release that is
 * not served yet.
 */
const REDIRECT_ACTIVATION_NOTE =
  "Redirect and gone entries live inside the release this deploy publishes: staging serves them with the staged "
  + "release and production serves them once that release is promoted. The edge can keep serving the previous "
  + `release for up to ${LIMITS.stagingPropagationCeilingSeconds} seconds after a deployment completes, so an entry a `
  + "check does not see may belong to a release the edge has not switched to yet.";

/**
 * `deploy --staging` / `deploy --production` — readiness, deploy, poll to
 * completion.
 *
 * Staging publishes a *candidate*: approved pages, navigation, and the
 * changed candidate-selectable settings groups. The server refuses an empty candidate,
 * so the CLI refuses it first and says what to do about it.
 *
 * Production is a promotion and only a promotion. `DeploySite` rejects a
 * production request that carries both a `stagingDeploymentId` and explicit
 * candidate changes ("Choose either a completed staging deployment or explicit
 * candidate changes, not both"), so the CLI never sends a selection alongside
 * one — and refuses locally if a caller supplies both.
 *
 * Completion is observed by polling `GET /v1/sites/{id}/deployments`. The SSE
 * deployment stream is user-session-scoped and therefore unreachable from a
 * key-authorized CLI; the repo's no-polling rule governs UX surfaces and does
 * not reach this one. proto3 omits zero-valued enums, so a deployment listed
 * without a status is queued, not unknown.
 *
 * The published-page quota has no pre-flight read anywhere on the contract. It
 * surfaces here, at deploy time, as an `UpgradePrompt` field violation —
 * classified `plan_limit` and announced prominently by `announceRefusal` — and
 * the CLI never invents the numeric limit it was not told.
 */

const MAXIMUM_REPORTED_BLOCKERS = 50;

function usageError(code, message, field) {
  return new SiteAuthoringError(code, message, { field, exitCode: 2 });
}

/**
 * One line when this request coalesced into an already in-flight or recently
 * anchored identical deployment (TR00839), instead of creating a new one.
 */
function announceOutcome(created, onProgress) {
  if (created.outcome === DEPLOYMENT_REQUEST_OUTCOME_COALESCED) {
    onProgress(`An identical deployment request is already in progress; reusing deployment ${created.id}.`);
  }
}

function explicitSelection(invocation) {
  const stagedPageIds = Array.isArray(invocation.stagedPageIds) ? invocation.stagedPageIds : undefined;
  const selectedSettingsTypes = Array.isArray(invocation.selectedSettingsTypes)
    ? invocation.selectedSettingsTypes
    : undefined;
  const includeNavigation = typeof invocation.includeNavigation === "boolean"
    ? invocation.includeNavigation
    : undefined;
  const present = (stagedPageIds !== undefined && stagedPageIds.length > 0)
    || (selectedSettingsTypes !== undefined && selectedSettingsTypes.length > 0)
    || includeNavigation === true;
  return { stagedPageIds, selectedSettingsTypes, includeNavigation, present };
}

async function recordDeployment(config, manifest, key, deployment) {
  if (manifest === undefined) return;
  manifest.deployments = { ...(manifest.deployments ?? {}) };
  manifest.deployments[key] = {
    id: deployment.id,
    status: deployment.status,
    completedAt: deployment.completedAt,
  };
  await writeManifest(config.workspaceDir, manifest);
}

async function resolveStagingDeploymentId(client, siteId, invocation, manifest, onProgress) {
  if (typeof invocation.stagingDeploymentId === "string" && invocation.stagingDeploymentId !== "") {
    return invocation.stagingDeploymentId;
  }
  const recorded = manifest?.deployments?.staging;
  if (recorded !== null && typeof recorded === "object" && typeof recorded.id === "string" && recorded.id !== "") {
    return recorded.id;
  }
  onProgress("Looking for the most recent completed staging deployment to promote.");
  const { deployments } = await listDeployments(client, siteId, { environment: DEPLOYMENT_ENVIRONMENT_STAGING });
  const completed = deployments.find((deployment) => deployment.status === DEPLOYMENT_STATUS_COMPLETED);
  if (completed?.stagingReset === true) {
    throw new SiteAuthoringError(
      "deploy.reset_not_promotable",
      "The current stage was reset from production. Run 'taproot-site deploy --staging' with your next candidate before promoting.",
      { field: "stagingDeploymentId" },
    );
  }
  if (completed === undefined) {
    throw new SiteAuthoringError(
      "deploy.staging_required",
      "Production promotes a completed staging deployment, and this site has none. "
        + "Run 'taproot-site deploy --staging' first.",
      { field: "stagingDeploymentId" },
    );
  }
  return completed.id;
}

/**
 * Names the site-wide changes a staging with nothing selected publishes, the way the
 * Deployments page does (TR01184): an edited redirect map, form, or video caption or
 * poster, each frozen with every release.
 */
export function siteWideChanges(readiness) {
  return [
    readiness.redirectsChanged ? "the redirect map" : "",
    readiness.formsChanged ? "a form" : "",
    readiness.videosChanged ? "a video's caption or poster" : "",
  ].filter(Boolean);
}

function standardStagingNextStep(redirects, productionDomainVerified) {
  if (redirects.verified !== true) return "redirects check";
  if (redirects.waitingForMove !== undefined) return "deploy --staging";
  if (productionDomainVerified === false) {
    return "connect and verify a custom domain, then run deploy --staging again before publishing";
  }
  return "deploy --production";
}

function reportReadiness(readiness) {
  const blockers = boundedList(readiness.blockers, MAXIMUM_REPORTED_BLOCKERS);
  return {
    state: readiness.state,
    navigationReadiness: reportNavigationReadiness(readiness.navigationReadiness),
    approvedPageCount: readiness.approvedPageCount,
    selectedPageCount: readiness.selectedPageCount,
    blockedPageCount: readiness.blockedPageCount,
    ...(readiness.protectedCarryCount > 0 ? { protectedCarryCount: readiness.protectedCarryCount } : {}),
    hasCandidateChanges: readiness.hasCandidateChanges,
    hasSuccessfulStagingDeployment: readiness.hasSuccessfulStagingDeployment,
    redirectsChanged: readiness.redirectsChanged,
    formsChanged: readiness.formsChanged,
    videosChanged: readiness.videosChanged,
    // The pages this deployment generates and the allowance left: what staging is charged (TR01201).
    ...(readiness.pageEstimate === null ? {} : { pageEstimate: readiness.pageEstimate }),
    blockers: blockers.items,
    ...(blockers.truncated ? { blockersTruncated: true } : {}),
  };
}

/**
 * Why a managed Docs staging handoff could not be minted, as a stable reason
 * the caller can act on. The recovery never points at production or at a host
 * the CLI has not been told about.
 */
function presentationHandoffUnavailable(error) {
  if (error instanceof ApiError) {
    const refusal = error.refusalKind();
    if (refusal === REFUSAL_CREDENTIAL_REJECTED || refusal === REFUSAL_CAPABILITY_MISSING) {
      return {
        reason: "staging.authority_denied",
        recovery: "This credential cannot view staging for this site. Re-issue a site-authoring key that carries "
          + "the Deployments capability, then run 'taproot-site staging review' for a handoff.",
      };
    }
    if (refusal === REFUSAL_UNCLASSIFIED && error.hasField("SiteId")) {
      return {
        reason: "staging.surface_refused",
        recovery: "The site no longer accepts external presentation authoring (its Docs source is prebuilt). "
          + "Run 'taproot-site use' to re-record the site's surface; a prebuilt Docs site stages nothing.",
      };
    }
    if (refusal === REFUSAL_UNCLASSIFIED && error.hasField("Host")) {
      return {
        reason: "staging.host_unavailable",
        recovery: `${STAGING_HOSTING_UNAVAILABLE} When staging is available, run 'taproot-site staging review' to mint a handoff.`,
      };
    }
  }
  return {
    reason: "staging.handoff_unavailable",
    recovery: "Run 'taproot-site staging review' to mint a fresh handoff for the completed staging release.",
  };
}

/**
 * Managed Docs deploys and Standard resets use a single-use review handoff.
 * The handoff is host-bound. After a reset, confirm the expected release still
 * holds that host before returning the link.
 */
async function mintDeploymentStagingHandoff(client, siteId, onProgress, now, { returnPath, expectedDeploymentId }) {
  try {
    const handoff = await mintStagingPreviewHandoff(client, siteId, { now, returnPath });
    if (expectedDeploymentId !== undefined) {
      const current = await getStagingPreviewStatus(client, siteId).catch((error) => {
        if (client.signal?.aborted) throw error;
        return undefined;
      });
      if (current?.ready !== true || current.currentAcknowledgedStagingDeploymentId !== expectedDeploymentId ||
        current.stagingUrl !== handoff.stagingUrl) {
        const recovery = "Run 'taproot-site staging review' to open the current staging release.";
        onProgress("Warning: staging changed before the review handoff was confirmed. " + recovery);
        return { url: "", reason: "staging.release_changed", recovery };
      }
    }
    onProgress(`Staging review handoff minted for ${handoff.stagingUrl}. ${STAGING_REVIEW_GUIDANCE}`);
    return { ...handoff, review: STAGING_REVIEW_GUIDANCE };
  } catch (error) {
    if (client.signal?.aborted || error instanceof SiteAuthoringError && !(error instanceof ApiError)) throw error;
    const unavailable = presentationHandoffUnavailable(error);
    onProgress(`Warning: the deployment completed, but a staging review handoff could not be minted (${unavailable.reason}). ${unavailable.recovery}`);
    return { url: "", stagingUrl: "", ...unavailable };
  }
}

/**
 * The Site Health report of the release just staged (TR01363): the same object `health --staging` returns, under
 * a smaller byte budget. A warning never fails the deploy and a read that fails never reports a completed deploy
 * as failed, so every error but a cancelled run becomes `{ available: false, reason }`.
 */
async function readStagedSiteHealth({ client, config, siteId, onProgress, deploymentId }) {
  try {
    const report = await readSiteHealthReport({
      client, config, siteId, onProgress, environment: DEPLOY_TARGET_STAGING,
      stagedDeploymentId: deploymentId, budgets: DEPLOY_HEALTH_BUDGETS,
    });
    if (!report.available) onProgress(`Site health (staging): ${report.reason}`);
    return report;
  } catch (error) {
    const reason = `The staged Site Health report could not be read (${readFailureCode(error)}). Run 'taproot-site health --staging' to read it.`;
    onProgress(`Warning: ${reason}`);
    return { available: false, environment: DEPLOY_TARGET_STAGING, unpublishedChangesAssessed: false, reason };
  }
}

function stagingResetUnsupported() {
  return new SiteAuthoringError("deploy.reset_unsupported", "Resetting staging to production is available on Standard sites.");
}

async function openDeploySession(invocation) {
  try {
    return await openSession(invocation);
  } catch (error) {
    if (invocation.deployTarget === DEPLOY_TARGET_RESET_STAGING &&
      error instanceof SiteAuthoringError && error.code === "surface.none") throw stagingResetUnsupported();
    throw error;
  }
}

async function resetStaging(invocation, { client, siteId, surface, now, onProgress }) {
  if (surface === SURFACE_DOCS_PRESENTATION || surface === SURFACE_NONE) throw stagingResetUnsupported();
  if (explicitSelection(invocation).present || invocation.stagingDeploymentId !== undefined || invocation.allowFailedPreview === true) {
    throw usageError("deploy.reset_selection", "Resetting staging cannot carry a page, settings or navigation selection or a preview override.", "Candidate");
  }
  return await withRefusalGuidance(onProgress, "reset staging", async () => {
    const before = await readStagingReleaseBefore(client, siteId, now);
    const created = await resetSiteStaging(client, siteId);
    const unchanged = created.outcome === DEPLOYMENT_REQUEST_OUTCOME_UNCHANGED;
    const deployment = unchanged ? created : await waitForDeployment(client, {
      siteId, deploymentId: created.id, environment: DEPLOYMENT_ENVIRONMENT_STAGING, onProgress, now,
    });
    const stagingServed = unchanged ? undefined : await confirmStagingServed(client, siteId, {
      before, deploymentId: deployment.id, coalesced: created.outcome === DEPLOYMENT_REQUEST_OUTCOME_COALESCED, onProgress, now,
    });
    if (stagingServed && stagingServed.state !== "served") onProgress(`Warning: ${stagingServed.message}`);
    if (invocation.handoff !== true) onProgress(HANDOFF_NOT_REQUESTED_PROGRESS);
    const stagingPreview = invocation.handoff === true
      ? await mintDeploymentStagingHandoff(client, siteId, onProgress, now, {
        returnPath: invocation.reviewPath,
        expectedDeploymentId: deployment.id,
      })
      : handoffNotRequested();
    onProgress(unchanged ? "Staging already matches production." : "Staging was reset from production. Stage the next candidate normally.");
    return successResult(VERB_DEPLOY, siteId, {
      target: DEPLOY_TARGET_RESET_STAGING,
      environment: DEPLOYMENT_ENVIRONMENT_STAGING,
      deployment,
      outcome: created.outcome,
      resetStatus: unchanged ? "unchanged" : "reset",
      ...(stagingServed === undefined ? {} : { stagingServed }),
      stagingPreview,
      nextStep: "staging review",
    });
  });
}

async function stagingCertificateFields(options) {
  // On the local stack a staging host the certificate does not cover is named here too, so the owner learns it
  // before opening the review link (TR01477).
  const warnings = await stagingCertificateWarnings(options);
  return warnings.length === 0 ? {} : { warnings };
}

export async function deploy(invocation) {
  const target = invocation.deployTarget;
  if (target !== DEPLOY_TARGET_STAGING && target !== DEPLOY_TARGET_PRODUCTION && target !== DEPLOY_TARGET_RESET_STAGING) {
    throw usageError(
      "deploy.target_missing",
      "deploy requires --staging, --production or --reset-staging.",
      "deployTarget",
    );
  }
  const session = await openDeploySession(invocation);
  const { client, config, siteId, surface, now, onProgress, apiBaseUrl } = session;
  // A managed Docs site deploys its settings and nothing else (TR00790): the
  // Docs shell takes pages, navigation, and redirects from the artifact, so
  // the staging redirect inspection that follows a standard deployment has
  // nothing to inspect and the handoff it mints is refused there.
  const presentationOnly = surface === SURFACE_DOCS_PRESENTATION;
  // One advisory line before this verb does any work, and only when the
  // exchange said the platform is paused. It changes nothing else: the write
  // still runs and its refusal still classifies as platform_paused (TR00692).
  warnIfExternalWritesPaused(session, VERB_DEPLOY);
  if (target === DEPLOY_TARGET_RESET_STAGING) return await resetStaging(invocation, session);
  const manifest = await readManifest(config.workspaceDir, siteId, { required: false });
  const selection = explicitSelection(invocation);
  const tagDestinationWarnings = presentationOnly ? undefined : reportTagDestinationWarnings(
    missingTagDestinations(manifest?.presentation, manifest), onProgress,
  );

  return await withRefusalGuidance(onProgress, "deploy", async () => {
    if (target === DEPLOY_TARGET_PRODUCTION) {
      if (selection.present) {
        throw usageError(
          "deploy.production_selection",
          "deploy --production promotes a completed staging deployment and cannot also carry an explicit page, "
            + "settings, or navigation selection. Deploy the selection to staging first, then promote it.",
          "stagingDeploymentId",
        );
      }
      const stagingDeploymentId = await resolveStagingDeploymentId(client, siteId, invocation, manifest, onProgress);
      onProgress(`Checking publishing readiness before promoting staging deployment ${stagingDeploymentId}.`);
      const readiness = await getPublishingReadiness(client, siteId);
      const created = await deploySite(client, siteId, {
        siteId,
        environment: DEPLOYMENT_ENVIRONMENT_PRODUCTION,
        stagingDeploymentId,
        ...(invocation.allowFailedPreview === true ? { allowFailedPreview: true } : {}),
      });
      onProgress(`Production deployment ${created.id} accepted; waiting for it to complete.`);
      announceOutcome(created, onProgress);
      const completed = await waitForDeployment(client, {
        siteId,
        deploymentId: created.id,
        environment: DEPLOYMENT_ENVIRONMENT_PRODUCTION,
        onProgress,
        now,
      });
      await recordDeployment(config, manifest, "production", completed);
      if (!presentationOnly) onProgress(REDIRECT_ACTIVATION_NOTE);
      return successResult(VERB_DEPLOY, siteId, {
        target,
        environment: DEPLOYMENT_ENVIRONMENT_PRODUCTION,
        ...(presentationOnly ? { authoringSurface: SURFACE_DOCS_PRESENTATION } : {}),
        promotedStagingDeploymentId: stagingDeploymentId,
        ...await promotedContents(client, siteId, completed.id, presentationOnly),
        deployment: completed,
        outcome: created.outcome,
        readiness: reportReadiness(readiness),
        ...(tagDestinationWarnings === undefined ? {} : { tagDestinationWarnings }),
      });
    }

    // An explicit page or navigation selection on a managed Docs site is
    // refused before the review is read: the caller asked for something the
    // site cannot take. The review's own defaults are a different matter,
    // handled below.
    if (
      presentationOnly
      && ((selection.stagedPageIds?.length ?? 0) > 0 || selection.includeNavigation === true)
    ) {
      throw usageError(
        "deploy.presentation_only",
        "A managed Docs site deploys settings only: its pages and navigation come from the Docs artifact, so a "
          + "candidate naming pages or navigation cannot be staged from here.",
        "Candidate",
      );
    }
    onProgress("Reading the changed release set shown on the Deployments page.");
    const defaults = await getDeploySelection(client, siteId);
    const leftForSchedules = await reportLeftForSchedules(client, siteId, defaults.scheduledPages, {
      presentationOnly, now, onProgress,
    });
    // The review is site-type-blind, and a Docs site's settings-only
    // production manifest makes any draft navigation row read as a change
    // forever. The Deployments page zeroes pages and navigation for a Docs
    // site rather than refusing on them, and this does the same (TR00790).
    const stagedPageIds = presentationOnly ? [] : selection.stagedPageIds ?? defaults.stagedPageIds;
    const selectedSettingsTypes = selection.selectedSettingsTypes ?? defaults.selectedSettingsTypes;
    const includeNavigation = presentationOnly ? false : selection.includeNavigation ?? defaults.includeNavigation;
    const nothingSelected = stagedPageIds.length === 0 && selectedSettingsTypes.length === 0 && !includeNavigation;
    // A managed Docs site stages settings only, so an empty selection is final.
    // Any other site may still have a publishable change no selection names: an
    // edited redirect map, form, or video caption or poster. Readiness below says
    // whether it does.
    const emptySelectionError = () =>
      new SiteAuthoringError(
        "deploy.empty_selection",
        presentationOnly
          ? "A staging deployment on a managed Docs site needs at least one settings change; it stages settings "
            + "only. Change a theme, brand, header, or footer setting first."
          : "A staging deployment needs at least one approved page, settings group, or navigation change, or an "
            + "edited redirect map, form, or video caption or poster. Run 'taproot-site approve' or change "
            + "staged settings/navigation first. To restore production on staging, run 'taproot-site deploy --reset-staging'.",
        { field: "Candidate", ...(!presentationOnly ? { nextStep: "taproot-site deploy --reset-staging" } : {}) },
      );
    if (nothingSelected && presentationOnly) {
      throw emptySelectionError();
    }

    const candidate = {
      stagedPageIds,
      selectedSettingsTypes,
      includeNavigation,
    };
    onProgress(
      `Checking publishing readiness for ${stagedPageIds.length} page(s), `
        + `${selectedSettingsTypes.length} settings group(s), `
        + `navigation ${includeNavigation ? "included" : "excluded"}.`,
    );
    const readiness = await getPublishingReadiness(client, siteId, {
      ...candidate,
      useExactPageSelection: stagedPageIds.length === 0,
      includePageEstimate: true,
      // The estimate must recognize the request it is about to be followed by.
      ...(invocation.allowFailedPreview === true ? { allowFailedPreview: true } : {}),
    });
    onProgress(describeNavigationReadiness(readiness.navigationReadiness));
    if (!isNavigationReady(readiness.navigationReadiness)) {
      const media = readiness.blockers.length ? ` This candidate also has ${readiness.blockers.length} media blocker(s).` : "";
      throw new SiteAuthoringError(
        "deploy.navigation_blocked",
        describeNavigationReadiness(readiness.navigationReadiness) + media,
        { field: "Navigation", status: readiness.navigationReadiness.state },
      );
    }
    if (readiness.blockers.length > 0) {
      throw new SiteAuthoringError(
        "deploy.media_blocked",
        `Taproot reports ${readiness.blockers.length} media blocker(s) on this candidate, starting with '${
          readiness.blockers[0].uploadedName || readiness.blockers[0].imageId
        }': ${readiness.blockers[0].message || readiness.blockers[0].state}.`,
        { field: readiness.blockers[0].imageId || "blockers", status: readiness.blockers[0].state },
      );
    }
    if (nothingSelected && !readiness.hasCandidateChanges) {
      throw emptySelectionError();
    }
    const siteWide = siteWideChanges(readiness);
    if (nothingSelected && readiness.hasCandidateChanges) {
      // An API that names none of them still knows the site changed; say so, as the web dialog does.
      onProgress(
        siteWide.length > 0
          ? `Staging publishes what changed since the last release: ${siteWide.join(", ")}.`
          : "Your site has changed since the last release. Staging publishes the change.",
      );
    }
    if (!readiness.hasCandidateChanges) {
      onProgress("Taproot reports this candidate contains no changes; deploying it anyway would be a no-op.");
    }
    // The plan is the charge: the same page count admission uses, shown before anything is sent.
    if (readiness.pageEstimate !== null) {
      onProgress(describePageEstimate(readiness.pageEstimate));
      if (readiness.pageEstimate.exceedsAllowance) {
        const estimate = readiness.pageEstimate;
        throw new SiteAuthoringError(
          "deploy.page_allowance_exceeded",
          `This candidate generates ${estimate.plannedPageCount.toLocaleString("en-US")} ${
            estimate.plannedPageCount === 1 ? "page" : "pages"
          } but the site has ${(estimate.pagesGeneratedRemaining ?? 0).toLocaleString("en-US")} left for this billing `
            + `period${estimate.periodEnd === null ? "" : ` (it resets ${estimate.periodEnd})`}. Stage a smaller change, `
            + "or upgrade the site's plan for a larger allowance. Nothing was sent.",
          { field: "plannedPageCount" },
        );
      }
    }

    // The release staging serves now, so the wait after completion can tell when the new one replaces it
    // (TR01236). A managed Docs site's pages carry no release stamp, so it is not read there.
    const servedBefore = presentationOnly ? undefined : await readStagingReleaseBefore(client, siteId, now);
    const created = await deploySite(client, siteId, {
      siteId,
      environment: DEPLOYMENT_ENVIRONMENT_STAGING,
      ...candidate,
      // Confirms the number just shown: the server refuses if the plan has grown since.
      ...(readiness.pageEstimate === null ? {} : { expectedPageCount: readiness.pageEstimate.plannedPageCount }),
      ...(invocation.allowFailedPreview === true ? { allowFailedPreview: true } : {}),
    });
    onProgress(`Staging deployment ${created.id} accepted; waiting for it to complete.`);
    announceOutcome(created, onProgress);
    const completed = await waitForDeployment(client, {
      siteId,
      deploymentId: created.id,
      environment: DEPLOYMENT_ENVIRONMENT_STAGING,
      onProgress,
      now,
    });
    await recordDeployment(config, manifest, "staging", completed);
    const stagingServed = presentationOnly
      ? unverifiedStagingServed(now(), "A managed Docs site's staging is not checked for the served release.")
      : await confirmStagingServed(client, siteId, {
        before: servedBefore,
        deploymentId: created.id,
        coalesced: created.outcome === DEPLOYMENT_REQUEST_OUTCOME_COALESCED,
        onProgress,
        now,
      });
    if (stagingServed.state !== "served") onProgress(`Warning: ${stagingServed.message}`);
    // The report is stored before a release is served, so no waiting is needed (TR01363).
    const siteHealth = presentationOnly
      ? { covered: false, reason: DOCS_SITE_HEALTH_NOT_COVERED }
      : await readStagedSiteHealth({ client, config, siteId, onProgress, deploymentId: completed.id });
    const certificateField = await stagingCertificateFields({
      client, siteId, apiBaseUrl, onProgress, connect: invocation.connectTls,
    });
    if (presentationOnly) {
      // The review URL is a live credential, so it is minted only when asked for (TR01233).
      if (invocation.handoff !== true) onProgress(HANDOFF_NOT_REQUESTED_PROGRESS);
      const stagingPreview = invocation.handoff === true
        ? await mintDeploymentStagingHandoff(client, siteId, onProgress, now, { returnPath: invocation.reviewPath })
        : handoffNotRequested();
      return successResult(VERB_DEPLOY, siteId, {
        target,
        environment: DEPLOYMENT_ENVIRONMENT_STAGING,
        authoringSurface: SURFACE_DOCS_PRESENTATION,
        selection: {
          stagedPageCount: 0,
          selectedSettingsTypes,
          includeNavigation: false,
        },
        deployment: completed,
        outcome: created.outcome,
        readiness: reportReadiness(readiness),
        stagingServed,
        siteHealth,
        stagingPreview,
        ...certificateField,
        nextStep: stagingPreview.url === "" ? "staging review" : "deploy --production",
      });
    }
    const { routeCheck, redirects, stagingPreview } = await inspectStagingPreview(client, siteId, onProgress, now, {
      expectedDeploymentId: completed.id,
      handoff: invocation.handoff === true,
      returnPath: invocation.reviewPath,
    });
    onProgress(REDIRECT_ACTIVATION_NOTE);
    return fitStagingReport(successResult(VERB_DEPLOY, siteId, {
      target,
      environment: DEPLOYMENT_ENVIRONMENT_STAGING,
      ...leftForSchedules,
      selection: {
        stagedPageCount: stagedPageIds.length,
        selectedSettingsTypes,
        includeNavigation,
      },
      deployment: completed,
      outcome: created.outcome,
      readiness: reportReadiness(readiness),
      ...(tagDestinationWarnings === undefined ? {} : { tagDestinationWarnings }),
      stagingServed,
      siteHealth,
      routeCheck,
      redirects,
      stagingPreview,
      ...certificateField,
      nextStep: standardStagingNextStep(redirects, readiness.productionDomainVerified),
    }));
  });
}

// Phase history and an optional review URL share the result budget with redirect examples.
// Keep totals, failures first, and every legal group that fits its own allowance.
export function fitStagingReport(result) {
  const size = value => Buffer.byteLength(JSON.stringify(value), "utf8");
  if (size(result) <= LIMITS.githubOutputBytes || !result.redirects?.items?.length) return result;
  const { items, ...summary } = result.redirects;
  const trimmed = { ...result, redirects: { ...summary, items: [], itemsTruncated: true } };
  trimmed.redirects.items = boundedByBytes(items, LIMITS.githubOutputBytes - size(trimmed)).items;
  return trimmed;
}
