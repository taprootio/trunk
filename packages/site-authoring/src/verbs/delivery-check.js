import {
  DEPLOYMENT_ENVIRONMENT_PRODUCTION,
  DEPLOYMENT_ENVIRONMENT_STAGING,
  DEPLOYMENT_STATUS_COMPLETED,
  getStagingPreviewStatus,
  listDeployments,
  mintStagingPreviewHandoff,
  withRefusalGuidance,
} from "../api.js";
import { boundSkippedLinks } from "../chrome-additions.js";
import { isUnpublishedApprovedLegalPage, linkedPageEntries, unlinkedSavedPageEntries } from "../chrome-input.js";
import { DEPLOY_TARGET_PRODUCTION, DEPLOY_TARGET_STAGING, LIMITS, VERB_DELIVERY_CHECK } from "../constants.js";
import { probeDeliveryWithBrowser } from "../delivery-browser.js";
import { checkDelivery, selectDeliveryRoutes } from "../delivery-check.js";
import { sanitizeDiagnostic, SiteAuthoringError } from "../errors.js";
import { openSession, successResult } from "../session.js";
import { authorizeStagingHandoff } from "../staging-check.js";
import { readManifest } from "../workspace.js";

/**
 * `delivery check (--staging | --production)` — verify what a visitor
 * receives after a deployment completed (TR00824).
 *
 * The deployment log says the job finished. This verb reads the target the
 * way a visitor does and reports three dimensions separately: the completed
 * deployment (from the site's deployment log and the workspace record), HTTP
 * delivery of the authored routes, their assets and the declared runtime, and
 * — only when a browser is available — what a fresh and a returning browser
 * actually loaded. Nothing is purged, republished, rolled back or mutated.
 */

function usageError(code, message, field) {
  return new SiteAuthoringError(code, message, { field, exitCode: 2 });
}

function environmentFor(target) {
  return target === DEPLOY_TARGET_STAGING ? DEPLOYMENT_ENVIRONMENT_STAGING : DEPLOYMENT_ENVIRONMENT_PRODUCTION;
}

/**
 * The site-relative routes to verify, one page of every template first.
 *
 * `checkDelivery` looks at a bounded number of routes. A site with a long blog
 * would otherwise spend the whole allowance on its first pages and never fetch
 * the recipe, album or review that renders through a different template, which
 * is exactly what a delivery check on a typed-content site has to prove (TR00893).
 */
function routesToCheck(pages, target) {
  const seenTemplates = new Set();
  const firstOfTemplate = [];
  const rest = [];
  const unstaged = unstagedLegalResourceIds(pages, target);
  for (const page of linkedPageEntries(pages).filter((entry) => !unstaged.has(entry.resourceId))) {
    (seenTemplates.has(page.templateType) ? rest : firstOfTemplate).push(page);
    seenTemplates.add(page.templateType);
  }
  return [...firstOfTemplate, ...rest].map((page) => (page.path === "" ? "/" : `/${page.path}/`));
}

const UNCHECKED_ROUTE_LIMIT = 20;
const UNCHECKED_ROUTE_REASON = "omitted from the authored-route sample: the workspace manifest records a status other than published or approved (a stale status may not match the deployed site); the check may still fetch the page as a link from another page";
// Room kept for the envelope a verb wraps around its fields.
const RESULT_ENVELOPE_RESERVE_BYTES = 2048;

const UNSTAGED_LEGAL_ROUTE_REASON = "omitted from the authored-route sample: an approved legal page that has never been published, which deploy --staging leaves out; staging serves it only if it was staged from the app, so check it there by hand";

/**
 * An approved, never-published legal page on a staging check: the CLI's deploy leaves legal pages out, so staging
 * serves no copy of it and sampling it could only fail (TR01433).
 */
function unstagedLegalResourceIds(pages, target) {
  return new Set(target !== DEPLOY_TARGET_STAGING ? [] : (pages ?? [])
    .filter(isUnpublishedApprovedLegalPage)
    .map((page) => page.resourceId));
}

/** Saved manifest pages the check skips, bounded like the other report lists. */
function uncheckedRoutes(pages, target) {
  // The home page is always probed, so it is never listed as unchecked.
  const unstaged = unstagedLegalResourceIds(pages, target);
  const entries = [
    ...unlinkedSavedPageEntries(pages).map(({ path }) => ({ path, reason: UNCHECKED_ROUTE_REASON })),
    ...linkedPageEntries(pages).filter((page) => unstaged.has(page.resourceId))
      .map((page) => ({
        path: sanitizeDiagnostic(page.path === "" ? "/" : `/${page.path}/`, "(unprintable path)"),
        reason: UNSTAGED_LEGAL_ROUTE_REASON,
      })),
  ].filter(({ path }) => path !== "/");
  return {
    items: entries.slice(0, UNCHECKED_ROUTE_LIMIT),
    total: entries.length,
    truncated: entries.length > UNCHECKED_ROUTE_LIMIT,
    basis: "workspace manifest status and template",
  };
}

async function resolveTarget(client, siteId, target, invocation, onProgress, now) {
  if (typeof invocation.deliveryUrl === "string" && invocation.deliveryUrl !== "") {
    if (target === DEPLOY_TARGET_STAGING) {
      // The staging edge serves only an authorized preview session bound to
      // the acknowledged host, so another origin could not be checked as
      // staging; refusing is truer than an unauthenticated probe.
      throw usageError(
        "delivery.url_not_for_staging",
        "--url applies to --production; --staging always checks the site's acknowledged staging host with an "
          + "authorized preview session.",
        "url",
      );
    }
    return { baseUrl: invocation.deliveryUrl, source: "option" };
  }
  if (target === DEPLOY_TARGET_STAGING) {
    const status = await getStagingPreviewStatus(client, siteId);
    if (!status.ready) {
      throw new SiteAuthoringError(
        "delivery.staging_unavailable",
        "The site has no acknowledged staging host yet, so there is nothing a visitor could receive. Wait for the "
          + "staging hostname to become ready (taproot-site status), then run delivery check again.",
        { field: "stagingUrl" },
      );
    }
    // The staging edge serves nothing without the preview cookie; the
    // handoff is consumed here, once, and the cookie never leaves this run.
    onProgress("Authorizing a staging preview session for the check.");
    const handoff = await mintStagingPreviewHandoff(client, siteId, { now });
    const cookie = await authorizeStagingHandoff(client, handoff, client.timeoutSignal(90_000));
    // The cookie is bound to the host the handoff was minted for; if the
    // acknowledged host moved between the status read and the mint, that
    // host — not the earlier status — is the only origin the cookie may reach.
    if (handoff.stagingUrl !== status.stagingUrl) {
      onProgress(`The acknowledged staging host changed to ${handoff.stagingUrl} while the check started; checking that host.`);
    }
    return { baseUrl: handoff.stagingUrl, source: "staging-status", cookie };
  }
  throw usageError(
    "delivery.production_url_required",
    "delivery check --production needs the site's public origin: pass --url https://<published-domain>/ using the "
      + "primaryDomain that 'taproot-site sites' reports. A site-authoring key cannot read hosting configuration, so "
      + "the CLI does not guess it.",
    "url",
  );
}

export async function deliveryCheck(invocation) {
  const target = invocation.deployTarget;
  if (target !== DEPLOY_TARGET_STAGING && target !== DEPLOY_TARGET_PRODUCTION) {
    throw usageError("delivery.target_missing", "delivery check requires exactly one of --staging or --production.", "deployTarget");
  }
  const session = await openSession(invocation);
  const { client, config, siteId, now, onProgress } = session;
  const environment = environmentFor(target);
  const manifest = await readManifest(config.workspaceDir, siteId, { required: false });
  const recorded = manifest?.deployments?.[target];

  return await withRefusalGuidance(onProgress, "delivery check", async () => {
    onProgress("Reading the deployment log.");
    const { deployments } = await listDeployments(client, siteId, { environment });
    const completed = deployments.find((deployment) => deployment.status === DEPLOYMENT_STATUS_COMPLETED);
    if (completed === undefined) {
      throw new SiteAuthoringError(
        "delivery.no_completed_deployment",
        `No completed ${target} deployment exists for this site, so there is no delivery to verify. Run `
          + `'taproot-site deploy --${target}' first.`,
        { field: "deploymentId" },
      );
    }
    const deployment = {
      id: completed.id,
      completedAt: completed.completedAt,
      recordedInWorkspace: typeof recorded?.id === "string" ? recorded.id === completed.id : undefined,
      ...(typeof recorded?.id === "string" && recorded.id !== completed.id ? { workspaceRecordedId: recorded.id } : {}),
    };
    if (deployment.recordedInWorkspace === false) {
      onProgress(
        `Note: the workspace recorded ${target} deployment ${recorded.id}, but the latest completed ${target} deployment is ${completed.id}; the latest one is what visitors receive and is what this check verifies.`,
      );
    }

    const resolved = await resolveTarget(client, siteId, target, invocation, onProgress, now);
    const routes = routesToCheck(manifest?.pages ?? [], target);
    const unchecked = uncheckedRoutes(manifest?.pages ?? [], target);
    if (unchecked.total > 0) {
      onProgress(
        `${unchecked.total} saved page(s) the workspace manifest records as not published or approved were left out of the authored-route sample because of their manifest status (a stale status may not match the deployed site; the check may still fetch one as a link from another page), so the verdict covers the sampled routes and the checks made from them; run pull after approving pages in the app, then check again.`,
      );
    }
    onProgress(`Checking ${resolved.baseUrl} (${selectDeliveryRoutes(routes).sampled.length} route(s), assets, runtime).`);
    const report = await checkDelivery({
      fetch: client.fetch,
      timeoutSignal: client.timeoutSignal,
      baseUrl: resolved.baseUrl,
      routes,
      cookie: resolved.cookie,
      propagationWaitSeconds: invocation.propagationWaitSeconds ?? 0,
      now,
    });
    for (const failure of report.failures) onProgress(`Delivery: ${failure}`);

    let browser;
    if (invocation.browser === false) {
      browser = { status: "unchecked", reason: "disabled", note: "Browser verification was not requested." };
    } else {
      onProgress("Browser dimension: probing with Playwright when it is installed.");
      browser = await probeDeliveryWithBrowser({
        baseUrl: resolved.baseUrl,
        expectedEntryUrl: report.runtime.entry?.url ?? "",
        capabilities: report.runtime.capabilities,
        cookie: resolved.cookie,
        importPlaywright: invocation.importPlaywright,
      });
    }
    if (browser.status === "unchecked") onProgress(`Browser dimension unchecked: ${browser.reason}.`);
    else if (browser.status === "checked" && !browser.ok) onProgress("Browser dimension: a load did not match the declared runtime or left the site origin; see browser.fresh and browser.returning.");
    if (browser.status === "checked" && browser.returningCache?.status !== "checked") onProgress("Browser dimension: cache reuse on the returning load could not be observed; it is unchecked.");

    const verdict = report.verdict === "delivered" && browser.status === "checked" && !browser.ok ? "degraded" : report.verdict;
    if (unchecked.total > 0) onProgress("The verdict covers the sampled routes and the checks made from them; a page left out of the sample for its manifest status can still be fetched as a link and affect it.");
    onProgress(
      verdict === "delivered"
        ? "Delivery verified over HTTP" + (browser.status === "checked" ? " and in a browser." : "; browser behaviour unchecked.")
        : `Delivery ${verdict}: ${report.failures.length} HTTP finding(s)` + (browser.status === "checked" && !browser.ok ? " and a browser mismatch." : "."),
    );
    const fields = {
      environment,
      target: { ...report.target, resolvedFrom: resolved.source },
      deployment,
      verdict,
      verdictCovers: "sampled routes and the checks made from them",
      routes: report.routes,
      assets: report.assets,
      links: report.links,
      localOnlyReferences: report.localOnlyReferences,
      ...(report.localOnlyReferencesTotal === undefined ? {} : { localOnlyReferencesTotal: report.localOnlyReferencesTotal }),
      runtime: report.runtime,
      browser,
      failures: report.failures,
      ...(report.failuresTruncated ? { failuresTruncated: true, failuresTotal: report.failuresTotal } : {}),
      propagation: report.propagation,
      limits: report.limits,
      checkedAt: report.checkedAt,
      doesNotProve: [
        "a full visual or accessibility audit",
        "member-only content delivery, which stays behind the member boundary",
        ...(browser.status === "checked" && browser.returningCache?.status === "checked"
          ? []
          : ["what a returning browser loads from its own cache"]),
      ],
    };
    // The unchecked list takes only the room the rest of the result leaves, so long paths never exceed the output bound.
    // It is present in every report: no items and a total of 0 mean no saved page was left out for its status.
    const room = Math.min(
      8 * 1024,
      LIMITS.githubOutputBytes - Buffer.byteLength(JSON.stringify(fields), "utf8") - RESULT_ENVELOPE_RESERVE_BYTES,
    );
    return successResult(VERB_DELIVERY_CHECK, siteId, {
      ...fields,
      uncheckedRoutes: boundSkippedLinks(unchecked, Math.max(room, 0)),
    });
  });
}
