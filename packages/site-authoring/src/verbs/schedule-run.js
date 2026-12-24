// What `schedule set`, `schedule cancel` and `approve --publish-at` share: finding the pages, one result each, and
// an exit code that says when any page was refused (TR01623).
import { listSitePages, isGonePage } from "../api.js";
import {
  REFUSAL_CAPABILITY_MISSING,
  REFUSAL_CLI_OUTDATED,
  REFUSAL_CREDENTIAL_REJECTED,
  REFUSAL_PLATFORM_PAUSED,
  REFUSAL_THROTTLED,
} from "../constants.js";
import { isCanonicalUuid, SiteAuthoringError } from "../errors.js";
import { schedulePage } from "../page-schedules-api.js";
import { scheduleNextStep } from "../page-schedules.js";
import { boundedByBytes, successResult } from "../session.js";
import { ApiError } from "../transport.js";
import { displayPagePath, normalizePagePath } from "../workspace.js";

const ITEMS_BYTES = 48 * 1024;

// These are about the credential or the platform, so every other page would be refused the same way.
const STOPPING_REFUSALS = new Set([
  REFUSAL_CAPABILITY_MISSING, REFUSAL_CLI_OUTDATED, REFUSAL_CREDENTIAL_REJECTED, REFUSAL_PLATFORM_PAUSED,
  REFUSAL_THROTTLED,
]);

export async function listLivePages(client, siteId, onProgress) {
  const { pages, truncated } = await listSitePages(client, siteId, { onProgress });
  if (truncated) {
    throw new SiteAuthoringError(
      "schedule.live_list_truncated",
      "The site has more pages than this CLI can enumerate, so the named pages cannot be found. Nothing was changed.",
      { field: "pages" },
    );
  }
  return pages.filter((page) => !isGonePage(page));
}

const pathOf = (page) => normalizePagePath(page.path) ?? page.path;

function requirePagePath(value) {
  const path = normalizePagePath(value);
  if (path === undefined) {
    throw new SiteAuthoringError("schedule.page_path_invalid", `'${String(value)}' is not a usable page path.`, {
      field: "pagePath",
      exitCode: 2,
    });
  }
  return path;
}

const notFound = (selector) => ({
  path: selector,
  refusal: {
    code: "schedule.page_not_found",
    message: `No page is at '${selector}'.`,
    nextStep: "Run 'taproot-site schedule list' or 'taproot-site pull' to see the pages and their paths.",
  },
});

// `schedules` wins over the listing, since a moved draft has another path than the schedule.
function findTarget(selector, pages, schedules) {
  const byId = isCanonicalUuid(selector);
  const path = byId ? undefined : requirePagePath(selector);
  const matches = (candidate) => byId ? candidate.pageId === selector : pathOf(candidate) === path;
  const scheduled = schedules.find(matches);
  const page = pages.find((candidate) => candidate.pageId === scheduled?.pageId) ?? pages.find(matches);
  const pageId = scheduled?.pageId ?? page?.pageId ?? (byId ? selector : undefined);
  const shown = shownPath(selector, path, page);
  return pageId === undefined ? notFound(shown) : { pageId, path: shown, page };
}

function shownPath(selector, path, page) {
  if (path !== undefined) return displayPagePath(path);
  return page === undefined ? selector : displayPagePath(pathOf(page));
}

/** One target for each named page. */
export function findTargets(selectors, pages, schedules = []) {
  const targets = selectors.map((selector) => findTarget(selector, pages, schedules));
  return [...new Map(targets.map((target) => [target.pageId ?? target.path, target])).values()];
}

/**
 * Schedules one page. The token sent is the one the caller looked at; with none, a dry run reads it first.
 */
export async function scheduleOne(client, siteId, pageId, { version, publishAt, expectedVersion, dryRun }) {
  const request = { version, publishAt };
  let versionToken = expectedVersion;
  let response;
  if (dryRun || versionToken === undefined) {
    response = await schedulePage(client, siteId, pageId, { ...request, versionToken, dryRun: true });
    versionToken = response.versionToken;
  }
  if (!dryRun) response = await schedulePage(client, siteId, pageId, { ...request, versionToken });
  return {
    version: version.replace("PAGE_SCHEDULE_VERSION_", "").toLowerCase(),
    versionToken,
    schedule: response.schedule,
    warnings: response.warnings,
  };
}

function refusedItem(target, error) {
  const code = error.fields?.[0] ?? error.code;
  const nextStep = error.nextStep === undefined ? undefined : scheduleNextStep(code, target.path);
  return {
    path: target.path,
    ...(target.pageId === undefined ? {} : { pageId: target.pageId }),
    ok: false,
    code,
    message: error.reason ?? error.message,
    ...(error.status === undefined ? {} : { status: error.status }),
    ...(nextStep === undefined ? {} : { nextStep }),
  };
}

/** Runs `act` for every target. A page the site refuses is reported and the rest still run. */
export async function forEachPage(targets, act, { dryRun }) {
  const items = [];
  const written = [];
  for (const target of targets) {
    if (target.refusal !== undefined) {
      items.push({ path: target.path, ok: false, ...target.refusal });
      continue;
    }
    try {
      items.push({ path: target.path, pageId: target.pageId, ok: true, ...await act(target) });
      if (!dryRun) written.push(`page ${target.path}`);
    } catch (error) {
      if (!(error instanceof ApiError) || STOPPING_REFUSALS.has(error.refusalKind())) {
        throw error instanceof SiteAuthoringError ? error.withCompletedWrites(written) : error;
      }
      items.push(refusedItem(target, error));
    }
  }
  return items;
}

/** Pages of one command count for each other: a link to one that was accepted is not reported. */
function withoutSiblingLinks(items) {
  // By address, since a moved draft has another one than the version that publishes.
  const address = (path) => normalizePagePath(path)?.toLowerCase();
  const accepted = new Set(items.filter((item) => item.ok).map((item) => address(item.schedule.path)));
  return items.map((item) => item.warnings === undefined ? item : {
    ...item,
    warnings: item.warnings.filter((warning) =>
      warning.code !== "LINK_NOT_LIVE" || !accepted.has(address(warning.targetPath))),
  });
}

function describeItem(item, done, onProgress) {
  if (!item.ok) {
    onProgress(`${item.path}: refused [${item.code}] ${item.message}${item.nextStep ? ` Next: ${item.nextStep}` : ""}`);
    return;
  }
  onProgress(`${item.path}: ${done} ${item.schedule.localTime.replace("T", " ")} (${item.schedule.timeZone}).`);
  for (const warning of item.warnings ?? []) onProgress(`${item.path}: warning [${warning.code}] ${warning.message}`);
}

/** The result of a multi-page command. `ok` is false, and the exit code 1, when any page was refused. */
export function pagesResult(verb, siteId, found, { dryRun, done, onProgress, extra = {} }) {
  const items = withoutSiblingLinks(found);
  for (const item of items) describeItem(item, done, onProgress);
  const refused = items.filter((item) => !item.ok).length;
  // Refused pages come first so a long list never drops them.
  const reported = boundedByBytes([...items].sort((a, b) => Number(a.ok) - Number(b.ok)), ITEMS_BYTES);
  const result = successResult(verb, siteId, {
    ...(dryRun ? { dryRun: true } : {}),
    ...extra,
    pages: {
      total: items.length,
      refused,
      items: reported.items,
      ...(reported.truncated ? { itemsTruncated: true } : {}),
    },
  });
  return refused === 0 ? result : {
    ...result,
    ok: false,
    error: { code: "schedule.pages_refused", message: `${refused} of ${items.length} page(s) were refused; see pages.items.` },
  };
}
