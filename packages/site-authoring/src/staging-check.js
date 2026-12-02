import { getStagedSiteRedirectMap, mintStagingPreviewHandoff } from "./api.js";
import { boundedByBytes } from "./session.js";
import { CLI_BINARY_NAME, LIMITS } from "./constants.js";
import { isCanonicalUuid, sanitizeDiagnostic, SiteAuthoringError } from "./errors.js";

const COOKIE = "__Host-taproot_staging_preview";
const CHECK = "__taproot_preview_check";
const TIMEOUT = 5_000;
const REPORT_BYTES = 28_000;
const IDENTITY_ATTRIBUTE = /\sdata-review-identity="([^"]{1,200})"/u;

/** The release a staged HTML document says it came from, or null when it names none. */
export function parseServedStagingRelease(html) {
  const attribute = IDENTITY_ATTRIBUTE.exec(html)?.[1];
  if (attribute === undefined) return null;
  try {
    const identity = JSON.parse(attribute.replaceAll("&quot;", "\""));
    if (Array.isArray(identity) && identity.length === 2 && identity[0] === "staging" && isCanonicalUuid(identity[1])) {
      return identity[1];
    }
  } catch {
    // An unreadable stamp is the same as no stamp.
  }
  return null;
}

/**
 * The release a staged response names, reading at most `maximumBytes` of its body and
 * stopping at the first stamp. A body past the bound is cut, which loses the stamp rather
 * than memory.
 */
export async function readServedStagingRelease(response, maximumBytes = LIMITS.stagingServedPageBytes) {
  return parseServedStagingRelease(await readBoundedText(response, maximumBytes));
}

async function readBoundedText(response, maximumBytes) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (bytes >= maximumBytes || IDENTITY_ATTRIBUTE.test(text)) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return text;
}

async function send(client, url, cookie, signal, userAgent) {
  return await client.fetch(url, {
    method: "GET",
    redirect: "manual",
    signal: AbortSignal.any([
      client.timeoutSignal(TIMEOUT),
      ...(signal ? [signal] : []),
      ...(client.signal ? [client.signal] : []),
    ]),
    headers: {
      accept: "text/html",
      "user-agent": userAgent,
      ...(cookie ? { cookie } : {}),
    },
  });
}

/** One GET on the staging host with the checker's cookie; the caller owns the body. */
export async function fetchStagingPage(client, url, cookie, signal) {
  return await send(client, url, cookie, signal, "taproot-site/staging-served-check");
}

async function request(client, url, cookie, signal) {
  const response = await send(client, url, cookie, signal, "taproot-site/staging-redirect-check");
  await response.body?.cancel().catch(() => {});
  return response;
}

function unavailable() {
  return new SiteAuthoringError("staging.gate_unavailable", "The staging gate could not establish authorized access.");
}

/** Consume only the checker's handoff; never forward a platform bearer or follow a redirect. */
export async function authorizeStagingHandoff(client, handoff, signal) {
  return await authorize(client, handoff, signal);
}

async function authorize(client, handoff, signal) {
  const response = await request(client, handoff.url, undefined, signal);
  const origin = new URL(handoff.stagingUrl).origin;
  const checkUrl = `${origin}/?${CHECK}=1`;
  const cookies = response.headers.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""];
  const matching = cookies.filter((value) => value.startsWith(`${COOKIE}=`));
  if (response.status !== 302 || response.headers.get("location") !== checkUrl || matching.length !== 1) {
    throw unavailable();
  }
  const match = new RegExp(`^${COOKIE}=([A-Za-z0-9_-]{43});`).exec(matching[0]);
  if (!match || !/;\s*Secure(?:;|$)/i.test(matching[0]) || !/;\s*HttpOnly(?:;|$)/i.test(matching[0])) {
    throw unavailable();
  }
  const cookie = `${COOKIE}=${match[1]}`;
  const checked = await request(client, checkUrl, cookie, signal);
  if (checked.status !== 302 || checked.headers.get("location") !== `${origin}/`) throw unavailable();
  return cookie;
}

/** Withhold a Location that could reflect a staging credential; exported for the delivery check. */
export function withholdCredentialLocation(value) {
  return safeLocation(value);
}

function safeLocation(value) {
  if (value === null) return "";
  // The edge could be misconfigured. Never reflect handoff credentials from a
  // redirect response into JSON, stderr or Actions, even if the check fails.
  if (
    value.length > 4096 || /[\u0000-\u001f\u007f-\u009f]/u.test(value)
    || /__taproot_preview_|[?&]handoff=/iu.test(value)
  ) return "[withheld]";
  return sanitizeDiagnostic(value, "");
}

function stagingRoute(origin, route) {
  if (
    !route.startsWith("/") || route.startsWith("//") || route.includes("\\")
    || /[?#\u0000-\u001f\u007f]/u.test(route)
  ) throw unavailable();
  const url = new URL(route, `${origin}/`);
  if (
    url.origin !== origin || url.pathname !== route || url.username || url.password || url.hash
    || [...url.searchParams.keys()].some((key) => key.startsWith("__taproot_preview_"))
  ) throw unavailable();
  return url;
}

async function readRedirectCheckRelease(client, origin, path, cookie, signal, allowNotFound) {
  const response = await send(client, stagingRoute(origin, path).href, cookie, signal, "taproot-site/staging-redirect-release-check");
  if (response.status === 200 || (allowNotFound && response.status === 404)) return await readServedStagingRelease(response);
  await response.body?.cancel().catch(() => {});
  return null;
}

/** Check the acknowledged staging redirect map at the edge. */
export async function checkStagingRedirects(client, siteId, onProgress, now, expectedDeploymentId) {
  const map = await getStagedSiteRedirectMap(client, siteId);
  if (expectedDeploymentId !== undefined && expectedDeploymentId !== map.deploymentId) {
    throw new SiteAuthoringError("staging.release_changed", "A different staging deployment is acknowledged now. Review the current stage.");
  }
  const handoff = await mintStagingPreviewHandoff(client, siteId, { now });
  const signal = client.timeoutSignal(90_000);
  const cookie = await authorize(client, handoff, signal);
  const origin = new URL(handoff.stagingUrl).origin;
  const waitingPath = map.pathsWaitingForMove[0];
  const allowNotFound = waitingPath === undefined;
  let releasePath = waitingPath ?? "/";
  let servedBefore = await readRedirectCheckRelease(client, origin, releasePath, cookie, signal, allowNotFound);
  if (servedBefore === null && allowNotFound) {
    releasePath = "/404.html";
    servedBefore = await readRedirectCheckRelease(client, origin, releasePath, cookie, signal, allowNotFound);
  }
  const rows = new Array(map.entries.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, map.entries.length) }, async () => {
    while (next < map.entries.length) {
      const index = next++;
      const entry = map.entries[index];
      const url = stagingRoute(origin, entry.path);
      let row;
      try {
        const response = await request(client, url.href, cookie, signal);
        const location = safeLocation(response.headers.get("location"));
        const expectedLocation = entry.kind === "gone" ? "" : entry.target;
        // Compare URL semantics while retaining the literal Location evidence.
        const targetMatches = entry.kind === "gone"
          ? location === ""
          : location !== "[withheld]" && location !== ""
            && new URL(location, url).href === new URL(expectedLocation, url).href;
        row = {
          path: entry.path,
          status: response.status,
          location,
          expectedStatus: entry.status,
          matches: response.status === entry.status && targetMatches,
        };
      } catch {
        row = {
          path: entry.path,
          status: 0,
          location: "",
          expectedStatus: entry.status,
          matches: false,
          error: "request_failed",
        };
      }
      rows[index] = row;
      onProgress(
        `${sanitizeDiagnostic(row.path)} → ${row.status || "unavailable"} → ${row.location || "(no Location)"}`,
      );
    }
  }));
  const servedAfter = await readRedirectCheckRelease(client, origin, releasePath, cookie, signal, allowNotFound);
  const stagingReleaseVerified = servedBefore === map.outputReleaseId && servedAfter === map.outputReleaseId;
  const latest = await getStagedSiteRedirectMap(client, siteId);
  const revisionUnchanged = latest.deploymentId === map.deploymentId && latest.outputReleaseId === map.outputReleaseId
    && latest.revision === map.revision;
  const waitingPaths = boundedByBytes(map.pathsWaitingForMove.map((path) => sanitizeDiagnostic(path, "")), 4096);
  const waitingForMove = map.pathsWaitingForMove.length === 0 ? undefined : {
    total: map.pathsWaitingForMove.length,
    ...waitingPaths,
  };
  const failed = rows.filter((row) => !row.matches).length;
  const items = [];
  let bytes = 2 + (waitingForMove === undefined ? 0 : Buffer.byteLength(JSON.stringify(waitingForMove), "utf8"));
  // Include failures first when a large map exceeds the JSON output budget.
  for (const row of [...rows.filter((row) => !row.matches), ...rows.filter((row) => row.matches)]) {
    const size = Buffer.byteLength(JSON.stringify(row), "utf8") + 1;
    if (bytes + size > REPORT_BYTES) break;
    items.push(row);
    bytes += size;
  }
  return {
    routeCheck: "resolved",
    stagingUrl: handoff.stagingUrl,
    redirects: {
      revision: map.revision,
      revisionUnchanged,
      stagingReleaseVerified,
      ...(waitingForMove === undefined ? {} : { waitingForMove }),
      total: rows.length,
      checked: rows.length,
      matched: rows.length - failed,
      failed,
      verified: stagingReleaseVerified && revisionUnchanged && failed === 0,
      items,
      ...(items.length < rows.length ? { itemsTruncated: true } : {}),
    },
  };
}

/**
 * What deploy --staging and redirects check report in place of a review URL
 * when no handoff was asked for (TR01233). The URL is a live single-use
 * credential, so it stays out of the JSON that agents save to logs unless the
 * caller passes --handoff. The staging origin is not secret and is kept.
 */
export function handoffNotRequested(stagingUrl) {
  return {
    url: "",
    ...(stagingUrl ? { stagingUrl } : {}),
    reason: "staging.handoff_not_requested",
    recovery: `Run '${CLI_BINARY_NAME} staging review' to mint a single-use review URL (add --path <page> to land on `
      + "a page), or rerun this command with --handoff.",
  };
}

export const HANDOFF_NOT_REQUESTED_PROGRESS =
  `No review URL was minted. Run '${CLI_BINARY_NAME} staging review' when you want one, or pass --handoff.`;

/**
 * The staging redirect check and, only when `handoff` is true, a fresh preview
 * handoff, as redirects check and deploy --staging report them. A check that
 * cannot finish keeps the same shape, with the reason.
 */
export async function inspectStagingPreview(
  client,
  siteId,
  onProgress,
  now,
  { handoff = false, returnPath = "/", expectedDeploymentId } = {},
) {
  let routeCheck;
  let redirects;
  let stagingUrl;
  try {
    ({ routeCheck, redirects, stagingUrl } = await checkStagingRedirects(client, siteId, onProgress, now, expectedDeploymentId));
    if (!redirects.stagingReleaseVerified) {
      onProgress("Warning: staging did not show the acknowledged release. Run 'taproot-site redirects check' once the new release is served.");
    }
    if (redirects.waitingForMove !== undefined) {
      onProgress(
        `${redirects.waitingForMove.total} redirect source(s) still serve a folder index. Stage the page moves to activate them.`,
      );
    }
    if (!redirects.verified) {
      onProgress(
        "Warning: staging redirects are not all verified. Check the reported mismatches against the staged release; run 'taproot-site redirects check' again once the deployment has completed.",
      );
    }
  } catch (error) {
    onProgress(
      "Warning: the authenticated staging redirect check could not finish. Run 'taproot-site redirects check' again.",
    );
    routeCheck = "unresolved";
    redirects = {
      total: 0,
      checked: 0,
      matched: 0,
      failed: 0,
      verified: false,
      items: [],
      error: redirectCheckError(error),
    };
  }
  if (!handoff) {
    onProgress(HANDOFF_NOT_REQUESTED_PROGRESS);
    return { routeCheck, redirects, stagingPreview: handoffNotRequested(stagingUrl) };
  }
  try {
    // Mint after checks so the final single-use URL has never been consumed.
    const stagingPreview = await mintStagingPreviewHandoff(client, siteId, { now, returnPath });
    return { routeCheck, redirects, stagingPreview };
  } catch {
    onProgress("Warning: a staging handoff could not be minted.");
    return {
      routeCheck,
      redirects,
      stagingPreview: {
        url: "",
        ...(stagingUrl ? { stagingUrl } : {}),
        warning: `Staging handoff unavailable; run '${CLI_BINARY_NAME} staging review' to mint one.`,
      },
    };
  }
}

/**
 * Why the automatic redirect check could not finish. Only this CLI's own
 * errors carry their code and message; anything else (a timeout, a network
 * failure) is named, never echoed, since its text is not ours to publish.
 */
function redirectCheckError(error) {
  if (error instanceof SiteAuthoringError) {
    return { code: error.code, message: sanitizeDiagnostic(error.message, "The redirect check could not finish.") };
  }
  const name = typeof error?.name === "string" && /^[A-Za-z]{1,40}$/u.test(error.name) ? error.name : "Error";
  return { code: "redirects.check_failed", message: `The redirect check could not finish (${name}).` };
}
