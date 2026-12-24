import { statusSchedules } from "./schedule.js";
import { describeNavigationReadiness, reportNavigationReadiness } from "../navigation-readiness.js";
import {
  getDeploySelection,
  getPublishingReadiness,
  getSiteAuthoringCapabilities,
  getSiteHealth,
  getStagingPreviewStatus,
  IMAGE_PROCESSING_STATE_COMPLETE,
  IMAGE_PROCESSING_STATE_FAILED,
  listDeployments,
  listSiteImages,
  STAGING_HOSTING_UNAVAILABLE,
  withRefusalGuidance,
} from "../api.js";
import { SiteAuthoringError } from "../errors.js";
import { installedWhatsNew } from "../changelog.js";
import { isBehindLatest } from "../cli-release.js";
import { localCertificateWarning } from "../local-certificate.js";
import {
  changelogCommandSince,
  CLI_BINARY_NAME,
  CLI_UPGRADE_COMMAND,
  CLI_VERSION,
  EXTERNAL_WRITES_SETTING_KEY,
  EXTERNAL_WRITES_SETTING_LOCATION,
  PUBLISH_KEY_ENVIRONMENT_VARIABLE,
  REFUSAL_CLI_OUTDATED,
  REFUSAL_PLATFORM_PAUSED,
  STAGING_DEPLOYMENT_ID_OPTION,
  SURFACE_DOCS_PRESENTATION,
  VERB_STATUS,
} from "../constants.js";
import { boundedByBytes, boundedList, openSession, successResult } from "../session.js";
import { readFailureCode } from "./health.js";
import { describeSiteAuthoringLicense } from "../legal-privacy-facts.js";

// `deployments show` names the pages. Naming them for every release here could pass the result bound.
function withoutScheduledPages({ scheduledPages, ...deployment }) {
  return scheduledPages === undefined ? deployment : { ...deployment, scheduledPageCount: scheduledPages.length };
}

/**
 * `status` — the platform authoring switch, CLI release, deployments,
 * publishing readiness, image processing, and the site checks' findings.
 */
const MAXIMUM_DEPLOYMENTS = 20;
const MAXIMUM_FAILED_IMAGES = 50;
const MAXIMUM_BLOCKERS = 50;
const MAXIMUM_HEALTH_FINDINGS = 100;
// Each image finding lists its affected pages, so a full report would pass the result bound without this.
const MAXIMUM_HEALTH_IMAGE_BYTES = 16 * 1024;

const PLATFORM_UNKNOWN_NOTE =
  "Taproot never reported the platform authoring switch on this run: either no sign-in token exchange happened "
  + `(${PUBLISH_KEY_ENVIRONMENT_VARIABLE} supplies the site credential directly and skips it), or the Taproot that `
  + "answered the exchange predates the field.";

const CLI_RELEASE_UNKNOWN_NOTE =
  "Taproot never named the latest published CLI release on this run: either no sign-in token exchange happened "
  + `(${PUBLISH_KEY_ENVIRONMENT_VARIABLE} supplies the site credential directly and skips it), or the Taproot that `
  + "answered the exchange predates the field.";

/**
 * Which release this CLI is against the latest Taproot named (TR00703).
 *
 * The same three-state shape as the platform switch, and reported the same way:
 * a known answer carries `latestVersion`, an unknown one carries
 * `latestKnown: false` and the reason. It is named `cliRelease` rather than
 * `cli` because every result already carries a top-level `cli` naming this
 * package and its version, and shadowing that would change what a field means
 * depending on which verb produced it.
 *
 * `behind: true` is not reachable through a live exchange, and deliberately not
 * removed: the exchange that supplies this value refuses an outdated CLI before
 * it answers, so a run that gets here was accepted. What the branch protects is
 * the case where those two facts ever come apart — a server that reports a
 * latest it does not enforce — where reporting `behind: false` would be a
 * confident lie rather than a missing field.
 */
function reportCliRelease(release, onProgress) {
  const latestVersion = release?.latestVersion;
  // The installed release's one-line note, from the same record `changelog` prints.
  const whatsNew = installedWhatsNew();
  const whatsNewField = whatsNew === undefined ? {} : { whatsNew };
  if (whatsNew !== undefined) {
    onProgress(`What's new in ${CLI_VERSION}: ${whatsNew.note} ('${changelogCommandSince("<version>")}' lists the details.)`);
  }
  if (latestVersion === undefined) {
    onProgress(`CLI release: ${CLI_VERSION}. Latest not known on this run. ${CLI_RELEASE_UNKNOWN_NOTE}`);
    return { version: CLI_VERSION, latestKnown: false, reason: CLI_RELEASE_UNKNOWN_NOTE, ...whatsNewField };
  }
  const behind = isBehindLatest(latestVersion);
  onProgress(
    behind
      ? `CLI release: ${CLI_VERSION} is BEHIND the latest published release ${latestVersion}, and Taproot accepts `
        + `only the latest, so every online verb is refused (refusal=${REFUSAL_CLI_OUTDATED}). Upgrade with: `
        + CLI_UPGRADE_COMMAND
        + `. Once upgraded, run '${changelogCommandSince(CLI_VERSION)}' to see what changed.`
      : `CLI release: ${CLI_VERSION}; latest published release ${latestVersion}.`,
  );
  return {
    version: CLI_VERSION,
    latestVersion,
    behind,
    ...whatsNewField,
    ...(behind ? { changelogCommand: changelogCommandSince(CLI_VERSION) } : {}),
  };
}

/**
 * The rollout switch as `status` reports it (TR00692), on both channels.
 *
 * Three states, and the JSON says which it is by shape rather than by a
 * three-valued boolean: a known state carries `externalWritesEnabled`, and an
 * unknown one carries `externalWritesKnown: false` and the reason. An
 * automation reading `platform.externalWritesEnabled === false` is therefore
 * never reading an absent field as "paused".
 */
function reportPlatform(platform, onProgress) {
  const enabled = platform?.externalWritesEnabled;
  if (enabled === undefined) {
    onProgress(`Platform authoring switch: not known on this run. ${PLATFORM_UNKNOWN_NOTE}`);
    return { externalWritesKnown: false, reason: PLATFORM_UNKNOWN_NOTE };
  }
  onProgress(
    enabled
      ? "Platform authoring switch: external site authoring writes are enabled."
      : "Platform authoring switch: external site authoring writes are PAUSED platform-wide, so every write verb "
        + `is refused (refusal=${REFUSAL_PLATFORM_PAUSED}). A Taproot administrator re-enables the platform `
        + `setting '${EXTERNAL_WRITES_SETTING_KEY}' (${EXTERNAL_WRITES_SETTING_LOCATION}).`,
  );
  return { externalWritesEnabled: enabled };
}

/**
 * What a managed Docs site's status leaves out (TR00790), said the same way
 * the platform switch says "unknown": by shape. The image library and the
 * site-health read are page-authoring reads a Docs site refuses, so
 * they are reported as not covered rather than as empty — an automation
 * reading `failed: 0` off a report that was never made would be reading a lie.
 */
const DOCS_SITE_NOT_COVERED_NOTE =
  "This is a managed Docs site: its pages come from the Docs artifact, so the image library and site-health "
  + "reads do not apply and were not made.";

/**
 * The staged release's report as a summary (TR01363); `health --staging` has the findings and their fixes. A
 * failed read never fails `status`, which still answers from production, so it is reported as unavailable.
 */
async function summarizeStagedHealth(client, siteId, stagedDeploymentId, onProgress) {
  if (stagedDeploymentId === undefined) {
    return { available: false, reason: "No stored staging report exists yet; deploy --staging creates one." };
  }
  onProgress("Reading the stored staging health report.");
  let staged;
  try {
    staged = await getSiteHealth(client, siteId, { deploymentId: stagedDeploymentId });
  } catch (error) {
    const reason = `The staged Site Health report could not be read (${readFailureCode(error)}).`;
    onProgress(`Warning: ${reason}`);
    return { available: false, reason };
  }
  if (!["complete", "incomplete"].includes(staged.status) || !staged.deploymentId) {
    return { available: false, status: staged.status, reason: "The staged release has no complete supported assessment." };
  }
  return {
    available: true,
    status: staged.status,
    deploymentId: staged.deploymentId,
    checkedAt: staged.checkedAt,
    errors: staged.errorCount,
    warnings: staged.warningCount,
    ...(staged.truncated ? { truncated: true } : {}),
    details: "Run 'taproot-site health --staging' for the findings, the ones new since production, and their fixes.",
  };
}

function reportAcknowledgedStage(hosting, stagedReleaseUpdateState, onProgress) {
  const releaseStatus = hosting.hasStagedRelease === undefined ? {} : { hasStagedRelease: hosting.hasStagedRelease };
  if (hosting.stagingPointerPending !== undefined) releaseStatus.stagingPointerPending = hosting.stagingPointerPending;
  if (hosting.currentAcknowledgedStagingAt !== undefined) {
    releaseStatus.currentAcknowledgedStagingAt = hosting.currentAcknowledgedStagingAt;
  }
  const deploymentId = hosting.currentAcknowledgedStagingDeploymentId;
  if (deploymentId !== undefined) {
    releaseStatus.currentAcknowledgedStagingDeploymentId = deploymentId;
    onProgress(`Current acknowledged stage: ${deploymentId}.`);
    if (hosting.suggestAuthoringPromotionRetry === true
      && (stagedReleaseUpdateState === "" || stagedReleaseUpdateState === "STAGED_RELEASE_UPDATE_STATE_UNSPECIFIED")) {
      const command = `${CLI_BINARY_NAME} deploy --production ${STAGING_DEPLOYMENT_ID_OPTION} ${deploymentId}`;
      releaseStatus.productionRetryCommand = command;
      onProgress(`After reviewing the current acknowledged stage, you can promote it with '${command}'.`);
      onProgress("Run it from the same workspace and reuse your leading --config if you supplied one.");
    }
  }
  return releaseStatus;
}

/** The hosting report and, on the local stack, the warning when its host is outside the development certificate. */
async function reportStagingHosting({ client, siteId, apiBaseUrl, connectTls }, stagedReleaseUpdateState, onProgress) {
  let hosting;
  try {
    hosting = await getStagingPreviewStatus(client, siteId);
  } catch (error) {
    const reason = `Staging hosting status could not be read (${readFailureCode(error)}).`;
    onProgress(reason);
    return { stagingHosting: { readyKnown: false, reason }, warnings: [] };
  }
  const releaseStatus = reportAcknowledgedStage(hosting, stagedReleaseUpdateState, onProgress);
  if (!hosting.ready) {
    onProgress(STAGING_HOSTING_UNAVAILABLE);
    return { stagingHosting: { ready: false, guidance: STAGING_HOSTING_UNAVAILABLE, ...releaseStatus }, warnings: [] };
  }
  onProgress(`Staging hosting: ${hosting.stagingUrl}`);
  const warning = await localCertificateWarning({ apiBaseUrl, stagingUrl: hosting.stagingUrl, connect: connectTls });
  if (warning !== undefined) onProgress(`Warning: ${warning.message}`);
  return {
    stagingHosting: { ready: true, url: hosting.stagingUrl, ...releaseStatus },
    warnings: warning === undefined ? [] : [warning],
  };
}

function publicReadiness(readiness, blockers) {
  const { stagedReleaseUpdateState, stagedReleaseUpdateMessage } = readiness;
  return {
    state: readiness.state,
    navigationReadiness: reportNavigationReadiness(readiness.navigationReadiness),
    approvedPageCount: readiness.approvedPageCount,
    blockedPageCount: readiness.blockedPageCount,
    hasCandidateChanges: readiness.hasCandidateChanges,
    ...(stagedReleaseUpdateState === "" ? {} : { stagedReleaseUpdateState }),
    ...(stagedReleaseUpdateMessage === "" ? {} : { stagedReleaseUpdateMessage }),
    redirectsChanged: readiness.redirectsChanged,
    formsChanged: readiness.formsChanged,
    videosChanged: readiness.videosChanged,
    blockers: blockers.items,
    ...(blockers.truncated ? { blockersTruncated: true } : {}),
  };
}

export async function status(invocation) {
  const { client, siteId, surface, platform, release, apiBaseUrl, now, onProgress } = await openSession(invocation);
  const presentationOnly = surface === SURFACE_DOCS_PRESENTATION;
  // Said first, and before any wire read: an operator running `status` because
  // writes are being refused should not have to wait on network calls to
  // learn that the platform is paused — and this answer needs none of them.
  const platformReport = reportPlatform(platform, onProgress);
  const cliReleaseReport = reportCliRelease(release, onProgress);

  return await withRefusalGuidance(onProgress, "status check", async () => {
    onProgress("Reading publishing readiness.");
    const reviewed = await getDeploySelection(client, siteId);
    // The review is site-type-blind: a managed Docs site's settings-only
    // production manifest makes any draft navigation row read as changed
    // forever. Readiness is asked about the candidate `deploy` would actually
    // send there — settings only — so hasCandidateChanges answers for it
    // (TR00790).
    const selection = presentationOnly
      ? { ...reviewed, stagedPageIds: [], includeNavigation: false }
      : reviewed;
    const readiness = await getPublishingReadiness(client, siteId, {
      ...selection,
      // Use the same empty page selection as deploy for a settings-only candidate.
      useExactPageSelection: selection.stagedPageIds.length === 0,
    });
    const { stagedReleaseUpdateState, stagedReleaseUpdateMessage } = readiness;
    if (stagedReleaseUpdateMessage !== "") onProgress(stagedReleaseUpdateMessage);
    const { stagingHosting, warnings } = await reportStagingHosting(
      { client, siteId, apiBaseUrl, connectTls: invocation.connectTls },
      stagedReleaseUpdateState,
      onProgress,
    );
    if (stagingHosting.stagingPointerPending === true) {
      onProgress("A staging release is awaiting acknowledgement.");
    }
    onProgress("Reading the deployment log.");
    const {
      deployments,
      truncated: deploymentsTruncated,
    } = await listDeployments(client, siteId, { pageSize: MAXIMUM_DEPLOYMENTS });
    if (presentationOnly) {
      onProgress(DOCS_SITE_NOT_COVERED_NOTE);
    }
    let images = [];
    let summary = { totalImages: 0, processingImages: 0 };
    let truncated = false;
    let health = { findings: [], errorCount: 0, warningCount: 0, pageCount: 0, truncated: false };
    if (!presentationOnly) {
      onProgress("Reading image processing state.");
      ({ images, summary, truncated } = await listSiteImages(client, siteId));
      onProgress("Reading the stored deployment health report.");
      health = await getSiteHealth(client, siteId);
    }
    // Whether 'tags' in a page source can be sent, so a paused platform switch shows here and not first at a push
    // (TR01433). Absent from a server that predates authored tag writes, and on a Docs site.
    // Advisory, so a failed read leaves the field out rather than failing status.
    const tagCapabilities = presentationOnly
      ? undefined
      : await getSiteAuthoringCapabilities(client, siteId).catch((error) => {
        if (!(error instanceof SiteAuthoringError)) throw error;
        onProgress("Authored tags: Taproot did not say whether tag writes are accepted; 'plan' checks before a push.");
        return undefined;
      });
    const authoringCapabilities = reportAuthoringCapabilities(tagCapabilities, onProgress);
    const schedules = await statusSchedules(client, siteId, { presentationOnly, now, onProgress });
    const reportedFindings = boundedList(health.findings, MAXIMUM_HEALTH_FINDINGS);
    const reportedImageFindings = boundedByBytes(health.images ?? [], MAXIMUM_HEALTH_IMAGE_BYTES);
    const stagedSiteHealth = presentationOnly
      ? { covered: false, reason: DOCS_SITE_NOT_COVERED_NOTE }
      : await summarizeStagedHealth(client, siteId, health.stagedDeploymentId, onProgress);

    const byState = {};
    for (const image of images) {
      byState[image.processingState] = (byState[image.processingState] ?? 0) + 1;
    }
    const failedImages = boundedList(
      images
        .filter((image) => image.processingState === IMAGE_PROCESSING_STATE_FAILED)
        .map((image) => ({
          imageId: image.imageId,
          uploadedName: image.uploadedName,
          reason: image.processingFailureReason,
        })),
      MAXIMUM_FAILED_IMAGES,
    );
    const reportedDeployments = boundedList(deployments.map(withoutScheduledPages), MAXIMUM_DEPLOYMENTS);
    const blockers = boundedList(readiness.blockers, MAXIMUM_BLOCKERS);

    onProgress(describeNavigationReadiness(readiness.navigationReadiness));
    const assessed = ["complete", "incomplete"].includes(health.status) && Boolean(health.deploymentId);
    if (!presentationOnly) {
      onProgress(assessed
        ? `Site health (${health.environment}, checked ${health.checkedAt}): ${health.errorCount} problem(s) and ${health.warningCount} warning(s). Unpublished changes are outside this report.`
        : health.status === "not_checked"
        ? "Site health: not checked yet. Deploy the site to create a report."
        : "Site health: no complete supported deployment assessment is available.");
    }

    return successResult(VERB_STATUS, siteId, {
      platform: platformReport,
      cliRelease: cliReleaseReport,
      ...(presentationOnly ? { authoringSurface: SURFACE_DOCS_PRESENTATION } : {}),
      ...authoringCapabilities,
      ...schedules,
      readiness: publicReadiness(readiness, blockers),
      stagingHosting,
      ...(warnings.length === 0 ? {} : { warnings }),
      deployments: {
        // One page of the log, not the site's history. `listTruncated` says so
        // rather than letting `total` read as a count of every deployment the
        // site has ever had.
        total: deployments.length,
        items: reportedDeployments.items,
        ...(reportedDeployments.truncated ? { itemsTruncated: true } : {}),
        ...(deploymentsTruncated ? { listTruncated: true } : {}),
      },
      images: presentationOnly ? { covered: false, reason: DOCS_SITE_NOT_COVERED_NOTE } : {
        covered: true,
        total: summary.totalImages,
        processing: summary.processingImages,
        complete: byState[IMAGE_PROCESSING_STATE_COMPLETE] ?? 0,
        failed: byState[IMAGE_PROCESSING_STATE_FAILED] ?? 0,
        byState,
        failedItems: failedImages.items,
        ...(failedImages.truncated ? { failedItemsTruncated: true } : {}),
        ...(truncated ? { listTruncated: true } : {}),
      },
      siteHealth: presentationOnly ? { covered: false, reason: DOCS_SITE_NOT_COVERED_NOTE } : {
        covered: assessed,
        status: health.status ?? "unknown",
        ...(assessed ? {
        deploymentId: health.deploymentId, outputReleaseId: health.outputReleaseId,
        inputHash: health.inputHash, checkedAt: health.checkedAt, ruleVersion: health.ruleVersion,
        coverage: health.coverage, assessedPages: health.assessedPageCount, environment: health.environment,
        unpublishedChangesAssessed: false,
        errors: health.errorCount,
        warnings: health.warningCount,
        pages: health.pageCount,
        findings: reportedFindings.items,
        imageFindings: reportedImageFindings.items,
        ...(reportedImageFindings.truncated ? { imageFindingsTruncated: true } : {}),
        ...(reportedFindings.truncated || health.truncated ? { findingsTruncated: true } : {}),
        } : { reason: health.status === "not_checked" ? "Not checked yet; deploy the site to create a report." : "A complete supported deployment assessment is unavailable." }),
      },
      stagedSiteHealth,
    });
  });
}

function reportAuthoringCapabilities(tagCapabilities, onProgress) {
  if (tagCapabilities === undefined) return {};
  const { siteLicense } = tagCapabilities;
  if (siteLicense !== undefined) onProgress(describeSiteAuthoringLicense(siteLicense));
  const authoredTagWrites = {
    enabled: tagCapabilities.authoredTagWritesEnabled,
    permitted: tagCapabilities.authoredTagWritesPermitted,
  };
  if (!(authoredTagWrites.enabled && authoredTagWrites.permitted)) {
    onProgress(authoredTagWrites.enabled
      ? "Authored tags: this credential cannot write them; a push that sets 'tags' is refused."
      : "Authored tags: Taproot has paused tag writes; a push that sets 'tags' is refused until an administrator "
        + "turns them on.");
  }
  return { authoredTagWrites, ...(siteLicense === undefined ? {} : { siteLicense }) };
}
