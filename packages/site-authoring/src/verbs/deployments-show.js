import { query, requireObject, sitePath, withRefusalGuidance } from "../api.js";
import { LIMITS, VERB_DEPLOYMENTS_SHOW } from "../constants.js";
import { isCanonicalUuid, SiteAuthoringError } from "../errors.js";
import { openSession, successResult } from "../session.js";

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

export async function deploymentsShow(invocation) {
  const search = deploymentOptions([invocation.deploymentId], invocation);
  const { client, siteId, onProgress } = await openSession(invocation);
  return withRefusalGuidance(onProgress, VERB_DEPLOYMENTS_SHOW, async () =>
    successResult(VERB_DEPLOYMENTS_SHOW, siteId, {
      contents: await readContents(client, siteId, invocation.deploymentId, search),
    }));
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
