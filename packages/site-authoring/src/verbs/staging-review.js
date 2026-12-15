import { reviewFragment } from "../review-scheme.js";
import {
  AUTHORING_PREVIEW_HANDOFF_LIFETIME_MILLISECONDS,
  getStagingPreviewStatus,
  mintStagingPreviewHandoff,
  STAGING_HOSTING_UNAVAILABLE,
  withRefusalGuidance,
} from "../api.js";
import { STAGING_REVIEW_SESSION_NOTE, VERB_STAGING_REVIEW } from "../constants.js";
import { SiteAuthoringError } from "../errors.js";
import { openSession, successResult } from "../session.js";
import { stagingReviewPropagation } from "../staging-served.js";

export const STAGING_REVIEW_GUIDANCE = "Open the URL once in a browser, then switch the site's theme toggle between "
  + "light and dark to review both schemes; no page draft is needed to review a presentation change. "
  + STAGING_REVIEW_SESSION_NOTE;

/**
 * `staging review` — mint a fresh single-use review handoff for the site's
 * acknowledged staging host, and nothing else (TR00800 follow-up).
 *
 * It is the recovery `deploy --staging` names when it could not mint one,
 * and the only such path a managed Docs site can take: `redirects check`
 * inspects a redirect map the Docs shell does not have and needs the
 * Standard surface. Minting is read-only for the site: the handoff is a
 * short-lived capability bound to the current host, reported only in the
 * final JSON and never in progress or GITHUB_OUTPUT.
 */
export async function stagingReview(invocation) {
  const fragment = reviewFragment(invocation);
  const { client, siteId, now, onProgress } = await openSession(invocation);
  return await withRefusalGuidance(onProgress, "staging review", async () => {
    const staging = await getStagingPreviewStatus(client, siteId);
    if (!staging.ready) {
      throw new SiteAuthoringError("staging.host_unavailable", STAGING_HOSTING_UNAVAILABLE, { field: "Hosting" });
    }
    if (staging.hasStagedRelease === false) {
      throw new SiteAuthoringError(
        "staging.deployment_required",
        "There is no acknowledged staging release to review. Run 'taproot-site deploy --staging' first "
          + "or wait for the first staging deployment to finish.",
        { field: "staging" },
      );
    }
    if (staging.hasStagedRelease !== true) {
      throw new SiteAuthoringError(
        "staging.release_status_unavailable",
        "Taproot could not confirm a staging release. Retry on an updated server, or run "
          + "'taproot-site deploy --staging --handoff' when ready to stage a release.",
        { field: "staging" },
      );
    }
    onProgress("Minting a fresh single-use staging review handoff.");
    const handoff = await mintStagingPreviewHandoff(client, siteId, { now, returnPath: invocation.reviewPath });
    onProgress(`Staging review handoff minted for ${handoff.stagingUrl}. ${STAGING_REVIEW_GUIDANCE}`);
    // The edge can still serve the previous release just after a deployment, so a fresh link may open the old one.
    // Measured from the server's mint time, since the client clock may be minutes off and the mint accepts that.
    const mintedAt = Date.parse(handoff.handoffExpiresAt) - AUTHORING_PREVIEW_HANDOFF_LIFETIME_MILLISECONDS;
    const propagation = stagingReviewPropagation(staging, mintedAt);
    if (propagation !== undefined) onProgress(`Warning: ${propagation.message}`);
    return successResult(VERB_STAGING_REVIEW, siteId, {
      stagingPreview: {
        ...handoff,
        url: handoff.url + fragment,
        ...(fragment ? { scheme: invocation.themeScheme } : {}),
        review: STAGING_REVIEW_GUIDANCE,
        ...(propagation === undefined ? {} : { propagation }),
      },
    });
  });
}
