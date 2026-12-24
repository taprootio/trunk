import { listDeployments, query, requireObject, sitePath, withRefusalGuidance } from "../api.js";
import { LIMITS, VERB_DEPLOYMENTS_SHOW } from "../constants.js";
import { isCanonicalUuid, SiteAuthoringError } from "../errors.js";
import { boundedByBytes, openSession, successResult } from "../session.js";

export function deploymentOptions(ids, { pageSize = 25, pageToken = "" }) {
  if (ids.length !== 1 || !isCanonicalUuid(ids[0])) {
    throw new SiteAuthoringError("deployments.id_invalid", "Name one deployment UUID from status.", { exitCode: 2 });
  }
  if (!/^(?:[1-9]|1[0-9]|2[0-5])$/u.test(String(pageSize))) {
    throw new SiteAuthoringError("deployments.size_invalid", "--page-size must be between 1 and 25.", { exitCode: 2 });
  }
  if (typeof pageToken !== "string" || Buffer.byteLength(pageToken) > LIMITS.configPathBytes) {
    throw new SiteAuthoringError("deployments.token_invalid", "Pass the previous contents.nextPageToken.", { exitCode: 2 });
  }
  return query([["pageSize", pageSize], ["pageToken", pageToken]]);
}

// Proto3 omits the empty path of the home page.
function selectedPage({ path = "", revision, bodyRevision = "", publishedVersion, removed }) {
  if (typeof path !== "string" || (!removed && (typeof revision !== "string" || typeof bodyRevision !== "string"))) {
    throw new SiteAuthoringError("deployments.invalid", "Taproot returned an invalid page revision.");
  }
  return removed ? { path, removed: true } : { path, revision, bodyRevision: bodyRevision || null, publishedVersion: publishedVersion ?? 0 };
}

async function readContents(client, siteId, deploymentId, search) {
  const result = requireObject(
    await client.request(sitePath(siteId, "deployments/" + deploymentId + "/contents" + search)),
    "deployments.invalid", "deployment contents",
  );
  if (result.deploymentId !== deploymentId) {
    throw new SiteAuthoringError("deployments.invalid", "Taproot did not return the requested deployment.");
  }
  const identity = { deploymentId, stagingDeploymentId: result.stagingDeploymentId || null };
  if (!result.available) return { ...identity, available: false, reason: "selection_unavailable" };
  return {
    ...identity,
    available: true,
    pages: (result.pages ?? []).map(selectedPage),
    totalPages: result.totalPages ?? 0,
    selectedSettingsTypes: (result.selectedSettingsTypes ?? []).filter((value) => typeof value === "string"),
    includeNavigation: result.includeNavigation === true,
    nextPageToken: result.nextPageToken || null,
  };
}

// The contents share the result with these pages.
const SCHEDULED_PAGES_BYTES = 16 * 1024;

// Only the list says why a release was made and who scheduled its pages (TR01623).
async function scheduledRelease(client, siteId, deploymentId) {
  let pageToken;
  do {
    const { deployments, nextPageToken } = await listDeployments(client, siteId, { pageToken });
    const found = deployments.find((deployment) => deployment.id === deploymentId);
    if (found !== undefined) {
      const { releaseReason, scheduledPages } = found;
      return releaseReason === undefined ? {} : { release: {
        releaseReason,
        scheduledPages: { total: scheduledPages.length, ...boundedByBytes(scheduledPages, SCHEDULED_PAGES_BYTES) },
      } };
    }
    pageToken = nextPageToken;
  } while (pageToken !== "");
  return {};
}

function describeRelease({ release }, onProgress) {
  for (const page of release?.scheduledPages.items ?? []) {
    onProgress(
      `Scheduled release: ${page.title || page.pageId}, set for ${page.localTime.replace("T", " ")} (${page.timeZone}) `
        + `by ${page.scheduledBy || "a removed account"} on ${page.scheduledAt}.`,
    );
  }
}

export async function deploymentsShow(invocation) {
  const search = deploymentOptions([invocation.deploymentId], invocation);
  const { client, siteId, onProgress } = await openSession(invocation);
  return withRefusalGuidance(onProgress, VERB_DEPLOYMENTS_SHOW, async () => {
    const contents = await readContents(client, siteId, invocation.deploymentId, search);
    // The pages were read; a failed second read must not lose them.
    const release = await scheduledRelease(client, siteId, invocation.deploymentId).catch((error) => {
      if (!(error instanceof SiteAuthoringError)) throw error;
      onProgress(`Warning: whether a schedule made this release could not be read (${error.code}).`);
      return {};
    });
    describeRelease(release, onProgress);
    return successResult(VERB_DEPLOYMENTS_SHOW, siteId, { contents, ...release });
  });
}

export async function promotedContents(client, siteId, deploymentId, presentationOnly) {
  if (presentationOnly) return {};
  try {
    return { contents: await readContents(client, siteId, deploymentId, "") };
  } catch {
    // A second read must never make a successful promotion look like a failed write.
    return { contents: { deploymentId, available: false, retry: "taproot-site deployments show " + deploymentId } };
  }
}
