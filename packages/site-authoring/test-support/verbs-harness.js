// Shared fixtures and helpers for the verbs.*.test.js files, split from one 30,000-line file so Node runs them in parallel.
import { assertTimeAtLeast, assertTimeBetween, assertTimeCloseTo } from "../test-support/timing.js";

import {
  closedPort,
  createCertificates,
  forbiddenConnect,
  loopbackConnect,
  startSilentServer,
  startTlsServer,
} from "../test-support/tls-fixture.js";

import { requireManifestRoom } from "../src/verbs/pull.js";

import { CHROME_OFFLINE_PAGE_LIMITATION } from "../src/chrome-input.js";

import { openSession } from "../src/session.js";

import { encodeTheme, parseTheme } from "@taprootio/espalier/shared/theme";

import assert from "node:assert/strict";

import { createHash } from "node:crypto";

import { readFileSync } from "node:fs";

import { appendFile, chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, truncate, writeFile } from "node:fs/promises";

import os from "node:os";

import path from "node:path";

import test from "node:test";


import { APPEARANCE_SCALAR_FIELDS } from "../src/appearance-contract.js";

import { normalizeImage, normalizeStagingReviewPath } from "../src/api.js";

import { getSitePageBlockCatalog } from "../src/page-block-catalog.js";

import { ApiError } from "../src/transport.js";

import { HEADING_SPACING_FIELDS, readHeadingSpacing } from "../src/_shared/block-flow.js";

import {
  CAPABILITY_CONTENT,
  CAPABILITY_DEPLOYMENTS,
  CAPABILITY_DESIGN,
  CAPABILITY_LEGAL_DRAFTS,
  CAPABILITY_SOCIAL,
  CAPABILITY_TASKS,
  SITE_AUTHORING_CAPABILITIES,
} from "../src/capabilities.js";

import { CHROME_UNAVAILABLE_MESSAGE } from "../src/chrome-report.js";

import { runCli, VERB_CAPABILITIES, VERB_SURFACES, verbCapabilitiesForSurface } from "../src/cli.js";

import { CLI_VERSION, CAPABILITY_REFUSAL_REASON, EXTERNAL_WRITES_SETTING_KEY, LIMITS, STAGING_REVIEW_SESSION_NOTE } from "../src/constants.js";

import { markdownToProseMirror, validateDocument } from "../src/content/index.js";

import { saveCredential } from "../src/credentials.js";

import { BADGE_FOCUS_RING, supportsBadgeFocusRing } from "../src/espalier-shared.js";


import { FOOTER_EXAMPLE, projectFooterSettingsForWorkspace } from "../src/footer-contract.js";

import { HEADER_CONTROLS_EXAMPLE } from "../src/presentation-reference.js";

import { computeFooterContentHash, computeFooterDraftHash } from "../src/footer-draft-hash.js";

import { appearanceManifestEntry, footerManifestEntry, presentationManifestEntry } from "../src/footer-workspace.js";

import { failureResult, serializeResult, writeGithubActionsOutput } from "../src/output.js";

import { REDIRECT_LIMITS } from "../src/redirects-contract.js";

import { SETTINGS_GROUPS } from "../src/settings-catalog.js";

import structuredDataCorpus from "../src/_shared/structured-data-corpus.json" with { type: "json" };

import { approve } from "../src/verbs/approve.js";

import { deliveryCheck } from "../src/verbs/delivery-check.js";

import { deploy, fitStagingReport } from "../src/verbs/deploy.js";

import { isLocalStackApi, localCertificateWarning } from "../src/local-certificate.js";

import { parseServedStagingRelease, readServedStagingRelease } from "../src/staging-served.js";

import { footerPush } from "../src/verbs/footer-push.js";

import { health } from "../src/verbs/health.js";

import { VERB_HANDLERS } from "../src/verbs/index.js";

import { mediaUpload } from "../src/verbs/media-upload.js";

import { navPush, validateNavigationWorkspaceDocument } from "../src/verbs/nav-push.js";

import { pagesPush } from "../src/verbs/pages-push.js";

import { previewPage } from "../src/verbs/preview-page.js";

import { projectPulledTheme } from "../src/theme-projection.js";

import { loadFitReport, MAXIMUM_THEME_WARNINGS, missingThemeFields, validateAndLintThemePair } from "../src/theme-validation.js";

import { previewRevoke } from "../src/verbs/preview-revoke.js";

import { linkBuild } from "../src/verbs/link-build.js";

import { marketingPull } from "../src/verbs/marketing-pull.js";

import { marketingPush } from "../src/verbs/marketing-push.js";

import { pull } from "../src/verbs/pull.js";

import { pagesBlocksPull } from "../src/verbs/pages-blocks-pull.js";

import { redirectsPull } from "../src/verbs/redirects-pull.js";

import { redirectsPush } from "../src/verbs/redirects-push.js";

import { deploymentsShow } from "../src/verbs/deployments-show.js";

import { stagingReview } from "../src/verbs/staging-review.js";

import { status } from "../src/verbs/status.js";

import { themePush, validateThemeWorkspace } from "../src/verbs/theme-push.js";

import {
  internalPageObservedRevisionFile,
  MANIFEST_VERSION,
  pageContentKey,
  pageSourceRegistry,
  readWorkspaceFile,
  WORKSPACE_LIMITS,
  workspaceContentHash,
  workspacePageSourceBodyHash,
  writeWorkspaceFile,
  writeWorkspaceJson,
} from "../src/workspace.js";

import { INSIDE_MONOREPO, MONOREPO_ONLY } from "../test/monorepo.js";


export const SITE_ID = "aaaa1111-bbbb-4111-8111-cccc11111111";

export const API_BASE_URL = "https://app.taproot.test/api";

export const TOKEN = "tr_live_site_key_that_must_never_be_logged";

export const HOME_PAGE_ID = "11111111-1111-4111-8111-111111111111";

export const ABOUT_PAGE_ID = "22222222-2222-4222-8222-222222222222";

export const STORY_PAGE_ID = "33333333-3333-4333-8333-333333333333";

export const NEW_PAGE_ID = "44444444-4444-4444-8444-444444444444";

export const LEGAL_PAGE_ID = "55555555-5555-4555-8555-555555555555";

export const PUBLISHING_PAGE_ID = "99999999-9999-4999-8999-999999999999";

export const NOT_FOUND_PAGE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

export const IMAGE_ID = "55555555-5555-4555-8555-555555555555";

export const DEPLOYMENT_ID = "66666666-6666-4666-8666-666666666666";

export const STAGING_DEPLOYMENT_ID = "77777777-7777-4777-8777-777777777777";

export const SNAPSHOT_ID = "88888888-8888-4888-8888-888888888888";

export const PREVIEW_CAPTURED_AT = "2023-11-14T22:13:20.000Z";

export const PREVIEW_EXPIRES_AT = "2023-11-14T23:13:20.000Z";

export const HANDOFF_EXPIRES_AT = "2023-11-14T22:15:20.000Z";

export const DRAFT_REVISION = `sha256:${"a".repeat(64)}`;

export const STAGING_HOST = "authoring-preview.taproot.test";

export const HANDOFF_TOKEN = "A".repeat(43);

export const HANDOFF_URL = `https://${STAGING_HOST}/_taproot/preview/pages/${ABOUT_PAGE_ID}/${SNAPSHOT_ID}`
  + `?handoff=${HANDOFF_TOKEN}`;

// Three values that must never appear on stdout, on stderr, or in GITHUB_OUTPUT.
export const BODY_MARKER = "private-page-body-marker";

export const PRESIGNED_URL = "https://objects.example/upload?x-amz-signature=presigned-capability-secret";

// The package's copy of the seeded default theme, pinned byte-for-byte to the
// canonical shared artifact by renderer-parity.test.js.
export const DEFAULT_SITE_THEME = JSON.parse(
  await readFile(new URL("../test/fixtures/default-site-theme.json", import.meta.url), "utf8"),
);

// The Taproot-www fixture is private, unapproved copy that does not ship with
// the package (TR00635). The one test that replays it skips outside the
// monorepo, so its sources are read only where they exist.
export const TAPROOT_WWW_FIXTURE_ROOT = new URL(
  "../../../business/playbooks/www-launch/fixtures/taproot-www/",
  import.meta.url,
);

export const TAPROOT_WWW_PAGE_PATHS = Object.freeze(["", "about", "pricing", "publishing"]);

export const TAPROOT_WWW_PAGE_FILES = Object.freeze({
  "": "index.md",
  about: "about.md",
  pricing: "pricing.md",
  publishing: "publishing.md",
});

export const TAPROOT_WWW_PAGE_SOURCES = INSIDE_MONOREPO
  ? Object.freeze(Object.fromEntries(
    await Promise.all(
      TAPROOT_WWW_PAGE_PATHS.map(async (pagePath) => [
        pagePath,
        await readFile(new URL(`pages/${TAPROOT_WWW_PAGE_FILES[pagePath]}`, TAPROOT_WWW_FIXTURE_ROOT), "utf8"),
      ]),
    ),
  ))
  : undefined;

export const TAPROOT_WWW_STYLES = INSIDE_MONOREPO
  ? JSON.parse(await readFile(new URL("settings/taproot-styles.json", TAPROOT_WWW_FIXTURE_ROOT), "utf8"))
  : undefined;

export const TAPROOT_WWW_MEDIA = INSIDE_MONOREPO
  ? JSON.parse(await readFile(new URL(".taproot-site-media.json", TAPROOT_WWW_FIXTURE_ROOT), "utf8"))
  : undefined;

export const REAL_CONTENT = Object.freeze({ markdownToProseMirror, validateDocument });


// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

export function png(width, height) {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}


export async function fixture(testContext, files = {}, { config = {} } = {}) {
  const base = await mkdtemp(path.join(os.tmpdir(), "taproot-site-verbs-"));
  testContext.after(() => rm(base, { recursive: true, force: true }));
  const root = await realpath(base);
  const project = path.join(root, "project");
  const workspaceDir = path.join(project, "site");
  const configHome = path.join(root, "config-home");
  await mkdir(workspaceDir, { recursive: true });
  await writeFile(
    path.join(project, "taproot-site.json"),
    `${JSON.stringify({ configVersion: 1, siteId: SITE_ID, workspaceDir: "site", ...config })}\n`,
  );
  // The endpoint is machine state since TR00645, so the fixture sets it the way
  // an operator does — `env local` — rather than by a config field that no
  // longer exists. Every invocation below injects this XDG_CONFIG_HOME, so no
  // test can read the endpoint or credential of whoever is running it.
  await mkdir(path.join(configHome, "taproot-site"), { recursive: true });
  await writeFile(
    path.join(configHome, "taproot-site", "settings.json"),
    `${JSON.stringify({ schemaVersion: 1, apiBaseUrl: API_BASE_URL })}\n`,
  );
  for (const [relative, contents] of Object.entries(files)) {
    const target = path.join(workspaceDir, ...relative.split("/"));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(
      target,
      Buffer.isBuffer(contents)
        ? contents
        : typeof contents === "string"
        ? contents
        : `${JSON.stringify(contents, undefined, 2)}\n`,
    );
  }
  return { root, project, workspaceDir, configHome, configPath: path.join(project, "taproot-site.json") };
}


export function workspacePath(site, relative) {
  return path.join(site.workspaceDir, ...relative.split("/"));
}


export async function readWorkspaceJson(site, relative) {
  return JSON.parse(await readFile(workspacePath(site, relative), "utf8"));
}


/** For asserting a refusal left a damaged file untouched, JSON or not. */
export async function readWorkspaceText(site, relative) {
  return await readFile(workspacePath(site, relative), "utf8");
}


/**
 * Appends a newline to every editable page source the manifest names, the way an
 * edit changes a file's bytes. A push skips a page whose source and metadata
 * match what the site last agreed to, so a test that needs a page sent edits it first.
 */
export async function touchPulledSources(site) {
  const manifest = await readWorkspaceJson(site, ".taproot-site-manifest.json");
  for (const entry of manifest.pages) {
    if (typeof entry.file !== "string") continue;
    await writeWorkspaceFile(site.workspaceDir, entry.file, Buffer.from(`${await readWorkspaceText(site, entry.file)}\n`));
  }
}


export async function workspaceHas(site, relative) {
  try {
    await readFile(workspacePath(site, relative));
    return true;
  } catch {
    return false;
  }
}


export function jsonResponse(value, httpStatus = 200) {
  return new Response(JSON.stringify(value), {
    status: httpStatus,
    headers: { "content-type": "application/json" },
  });
}


export function violation(field, description = "rejected") {
  return { code: 3, message: "invalid", details: [{ fieldViolations: [{ field, description }] }] };
}


/**
 * Query parameters the double enforces on every matching request, whatever
 * route happens to serve it.
 *
 * This exists because routing on method and pathname alone let two reads ship
 * with no `environment` at all through four review passes: every fixture
 * answered them happily, while the real server refuses
 * `SITE_ENVIRONMENT_UNKNOWN` — the proto3 zero — with an `InvalidArgument`
 * raised before it reads or authorizes anything. A per-route assertion would
 * have caught those two; a contract the double applies by pathname catches the
 * next one too.
 */
export const PAGE_SCHEDULES = /^\/api\/v1\/sites\/[^/]+\/page-schedules$/u;
export const PAGE_SCHEDULE = /^\/api\/v1\/sites\/[^/]+\/page-schedules\/[^/]+$/u;
export const SOCIAL_CONNECTIONS = /^\/api\/v1\/sites\/[^/]+\/social-connections$/u;
export const SOCIAL_POSTS = /^\/api\/v1\/sites\/[^/]+\/social-posts$/u;
export const SOCIAL_POST = /^\/api\/v1\/sites\/[^/]+\/social-posts\/[^/]+(?:\/cancel)?$/u;
export const AGENT_TASKS = /^\/api\/v1\/sites\/[^/]+\/agent-tasks$/u;
export const AGENT_TASK = /^\/api\/v1\/sites\/[^/]+\/agent-tasks\/[^/]+(?:\/(?:start|complete|paused))?$/u;
export const DEFAULT_PUBLISH_TIME = /^\/api\/v1\/sites\/[^/]+\/default-publish-time$/u;
export const PUBLISHING_PREFERENCES = /^\/api\/v1\/settings\/SETTING_TYPE_SITE_PUBLISHING_PREFERENCES$/u;

export const REQUIRED_QUERY = [
  { method: "GET", pattern: /\/navigation$/u, required: { environment: "SITE_ENVIRONMENT_DRAFT" } },
  {
    method: "GET",
    pattern: /^\/api\/v1\/settings\//u,
    required: { entityId: SITE_ID, environment: "SITE_ENVIRONMENT_DRAFT" },
  },
  // The page read's `status` has no single expected value (DRAFT or PUBLISHED
  // depending on the page), but the server refuses the proto3 zero outright
  // (PagesService rejects PAGE_STATUS_UNKNOWN before reading) — so the
  // contract pins presence and forbids the zero rather than pinning a value.
  {
    method: "GET",
    pattern: /^\/api\/v1\/pages\/(?!by_site\/)[^/]+$/u,
    present: ["status"],
    forbidden: { status: "PAGE_STATUS_UNKNOWN" },
  },
];


export function api(routes) {
  // `pull` reads the redirect map on every run (TR00702), so a test that is not
  // about redirects would otherwise have to declare the route just to get past
  // it. The default is what a site with no redirects answers; a test that cares
  // declares its own GET route, which wins because route matching takes the
  // first entry.
  const withRedirects = routes.some((route) => route.method === "GET" && route.pattern === REDIRECT_MAP)
    ? [...routes]
    : [...routes, {
      method: "GET",
      pattern: REDIRECT_MAP,
      reply: (call) => call.query.get("staging") === "true"
        ? { ...emptyRedirectMap(), stagingDeploymentId: DEPLOYMENT_ID, outputReleaseId: NEW_RELEASE }
        : emptyRedirectMap(),
    }];
  // `pull` also reads who a page can be credited to (TR01196), so a test that
  // is not about authors gets the answer of a site with nobody to name.
  const withAuthors = withRedirects.some((route) => route.method === "GET" && route.pattern === AUTHORS)
    ? withRedirects
    : [...withRedirects, { method: "GET", pattern: AUTHORS, reply: { authors: [], members: [] } }];
  // `deploy --staging` reads the staged Site Health report after it serves (TR01363), so a test that is not about
  // health gets the answer of a release with no stored report.
  const withHealth = withAuthors.some((route) => route.method === "GET" && route.pattern === SITE_HEALTH)
    ? withAuthors
    : [...withAuthors, { method: "GET", pattern: SITE_HEALTH, reply: { status: "not_checked" } }];
  // `pages push` reads the records of the images its pages place (TR01371), so a test that is not about images
  // gets the answer of a library holding none of them.
  const effectiveRoutes = withHealth.some((route) => route.method === "GET" && route.pattern === SITE_IMAGES)
    ? withHealth
    : [...withHealth, { method: "GET", pattern: SITE_IMAGES, reply: { images: [], nextPageToken: "", totalImages: 0 } }];
  if (!routes.some((route) => route.method === "GET" && route.pattern === STRUCTURED_DATA)) {
    effectiveRoutes.push({ method: "GET", pattern: STRUCTURED_DATA, reply: { patchJson: "{}", effectivePlaceCategory: "Other" } });
  }
  effectiveRoutes.push({ method: "GET", pattern: PUBLISHING_PREFERENCES, reply: { sitePublishingPreferences: {} } });
  // Likewise the presentation snapshot `pull` projects the four settings
  // groups from, with the revision it records as the baseline (TR00807): a
  // test about something else gets a stable baseline, and the snapshot is
  // synthesized from whatever the test's own settings route answers per
  // group — so a fixture written per group still describes the site. A group
  // the settings route refuses refuses the snapshot the same way, which is
  // what the server does: the snapshot is gated on the same permissions.
  if (!routes.some((route) => route.method === "GET" && route.pattern === PRESENTATION)) {
    const settingsRoute = routes.find((route) => route.method === "GET" && route.pattern === SETTINGS);
    effectiveRoutes.push({
      method: "GET",
      pattern: PRESENTATION,
      reply: async (call, calls) => {
        if (settingsRoute === undefined) return jsonResponse({ code: 5, message: "not found" }, 404);
        const snapshot = { siteId: SITE_ID, revision: PRESENTATION_REVISION };
        for (const group of SETTINGS_GROUPS) {
          const groupCall = {
            ...call,
            pathname: `/api/v1/settings/${group.settingsType}`,
            query: new URLSearchParams({ entityId: SITE_ID, environment: "SITE_ENVIRONMENT_DRAFT" }),
          };
          let value = typeof settingsRoute.reply === "function"
            ? await settingsRoute.reply(groupCall, calls)
            : settingsRoute.reply;
          if (value instanceof Response) {
            if (!value.ok) return value;
            value = await value.json();
          }
          snapshot[group.responseProperty] = value?.[group.responseProperty] ?? {};
        }
        return snapshot;
      },
    });
  }
  effectiveRoutes.push({
    method: "GET",
    pattern: DEPLOY_REVIEW,
    reply: {
      stagedPages: [{ pageId: ABOUT_PAGE_ID }],
      settingsChanges: [{ settingsType: "SETTING_TYPE_SITE_HEADER", changes: [{ fieldName: "headerLayout" }] }],
      navigationChanged: true,
    },
  });
  // Tests that do not supply the authored-tag capability describe an older server.
  effectiveRoutes.push({ method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: () => jsonResponse({}, 404) });
  effectiveRoutes.push({
    method: "GET",
    pattern: /\/authoring-capabilities$/u,
    reply: () => jsonResponse({}, 404),
  });
  const calls = [];
  const queryViolations = [];
  const fetchImpl = async (url, init = {}) => {
    const target = new URL(url);
    const method = init.method ?? "GET";
    const bodyText = typeof init.body === "string" ? init.body : undefined;
    // A streamed upload body (a video original) is read to the end here, as the
    // object store would, so a test can assert what was actually sent.
    const streamedBytes = init.body !== null && typeof init.body === "object" && typeof init.body.getReader === "function"
      ? new Uint8Array(await new Response(init.body).arrayBuffer())
      : undefined;
    const call = {
      method,
      pathname: target.pathname,
      query: target.searchParams,
      body: bodyText === undefined ? undefined : JSON.parse(bodyText),
      bytes: ArrayBuffer.isView(init.body) ? init.body : streamedBytes,
      duplex: init.duplex,
      headers: init.headers,
    };
    calls.push(call);

    for (const contract of REQUIRED_QUERY) {
      if (contract.method !== method || !contract.pattern.test(target.pathname)) continue;
      const violate = (name, requirement, actual) => {
        queryViolations.push(
          `${method} ${target.pathname} must send ${name} ${requirement}, got ${actual ?? "(absent)"}`,
        );
        // Answered the way the server answers it, so the verb under test sees
        // the failure it would really see rather than a fixture that quietly
        // accepted a malformed read.
        return jsonResponse({ code: 3, message: `Invalid ${name}.` }, 400);
      };
      for (const [name, expected] of Object.entries(contract.required ?? {})) {
        const actual = target.searchParams.get(name);
        if (name === "environment" && actual === "SITE_ENVIRONMENT_PRODUCTION" && PUBLISHING_PREFERENCES.test(target.pathname)) continue;
        if (actual !== expected) return violate(name, `=${expected}`, actual);
      }
      for (const name of contract.present ?? []) {
        if (target.searchParams.get(name) === null) return violate(name, "(present)", null);
      }
      for (const [name, zero] of Object.entries(contract.forbidden ?? {})) {
        const actual = target.searchParams.get(name);
        if (actual === zero) return violate(name, `!=${zero}`, actual);
      }
    }
    // A route may also pin its own expectations for a one-off case.
    for (const route of effectiveRoutes) {
      if (route.method !== method || !route.pattern.test(target.pathname)) continue;
      for (const [name, expected] of Object.entries(route.expectQuery ?? {})) {
        assert.equal(target.searchParams.get(name), expected, `${method} ${target.pathname} query ${name}`);
      }
      const value = typeof route.reply === "function" ? await route.reply(call, calls) : route.reply;
      if (value instanceof Response) return value;
      // The site states the revision of every navigation tree it answers with.
      const isNavigation = NAVIGATION.test(target.pathname) && (method === "GET" || method === "PUT");
      return jsonResponse(
        isNavigation && value !== null && typeof value === "object" && value.revision === undefined
          ? { ...value, revision: NAVIGATION_REVISION }
          : value,
      );
    }
    throw new Error(`unrouted ${method} ${target.pathname}`);
  };
  return {
    fetch: fetchImpl,
    calls,
    queryViolations,
    matching: (method, pattern) => calls.filter((call) => call.method === method && pattern.test(call.pathname)),
    /** Fails with the exact missing parameter rather than an opaque API error. */
    assertQueryContracts: () => assert.deepEqual(queryViolations, []),
  };
}


export function clock(start = 1_700_000_000_000) {
  let value = start;
  return {
    now: () => value,
    sleep: async (milliseconds) => {
      value += milliseconds;
    },
    // Lets a route fake burn wall-clock the way a slow response would, so a
    // deadline can be exceeded *inside* one paginated read.
    advance: (milliseconds) => {
      value += milliseconds;
    },
  };
}


export function invoke(site, wire, extra = {}) {
  const progress = [];
  const timing = clock();
  return {
    progress,
    timing,
    invocation: {
      cwd: site.project,
      configPath: site.configPath,
      environment: { TAPROOT_SITE_KEY: TOKEN, XDG_CONFIG_HOME: site.configHome },
      quiet: false,
      onProgress: (message) => progress.push(message),
      // Every verb in this suite runs behind the same capability gate the
      // server applies, under exactly the set the shipped verb table declares
      // for it. See `capabilityGatedFetch`.
      fetch: capabilityGatedFetch(extra.verb, wire.fetch),
      sleep: timing.sleep,
      now: timing.now,
      // A signal that never fires: the bounded polls below take thousands of
      // attempts, and one real 60s timer per attempt is pure overhead here.
      timeoutSignal: () => new AbortController().signal,
      // No verb in this suite may open a real TLS connection to a `.test` staging host (TR01477); the certificate
      // tests below pass a loopback seam of their own.
      connectTls: forbiddenConnect(),
      ...extra,
    },
  };
}


export function paragraphDocument(text) {
  return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}


export function contentStub({ errors = () => [], doc, onConvert } = {}) {
  const calls = { validate: [], convert: [] };
  return {
    calls,
    module: {
      validateDocument(document_, options) {
        calls.validate.push({ document: document_, options });
        return { errors: errors(document_, calls.validate.length) };
      },
      async markdownToProseMirror(markdown, options) {
        calls.convert.push({ markdown, options });
        if (onConvert) await onConvert(options, markdown);
        return { doc: doc ?? paragraphDocument(markdown.trim()) };
      },
    },
  };
}


// A page's site-resource id and a navigation item's id are both GUIDs on the
// wire, so the fixtures derive real UUID shapes instead of readable stand-ins.
export function resourceIdFor(pageId) {
  return `bbbb3333-${pageId.slice(9, 13)}-4000-8000-${pageId.slice(24)}`;
}


export function navId(index) {
  return `aaaa2222-0000-4000-8000-${String(index).padStart(12, "0")}`;
}


export function pageSummary(overrides = {}) {
  return {
    pageId: ABOUT_PAGE_ID,
    resourceId: resourceIdFor(overrides.pageId ?? ABOUT_PAGE_ID),
    title: "About",
    path: "about",
    templateType: "TEMPLATE_TYPE_FREE_FORM",
    status: "PAGE_STATUS_PUBLISHED",
    hasDraft: false,
    ...overrides,
  };
}


export function freeFormPageDetail(pageId, text) {
  return {
    pageId,
    status: "PAGE_STATUS_PUBLISHED",
    title: "About",
    shortDescription: "The about page.",
    template: {
      templateType: "TEMPLATE_TYPE_FREE_FORM",
      templateVersion: "1.0",
      freeFormData: { body: paragraphDocument(text) },
    },
  };
}


export const PAGES_LIST = /^\/api\/v1\/pages\/by_site\//u;

export const PAGE_BLOCK_CATALOG = /^\/api\/v1\/sites\/[^/]+\/page-block-catalog$/u;

export const PAGE_BY_ID = /^\/api\/v1\/pages\/[^/]+$/u;

export const TAG_CAPABILITIES_PATH = /^\/api\/v1\/sites\/[^/]+\/authoring-capabilities$/u;

export const PUBLISH_DRAFTS = /^\/api\/v1\/pages\/publish_drafts$/u;

export const PAGES_COLLECTION = /^\/api\/v1\/pages$/u;

export const AUTHORING_V3_PAGES = /^\/api\/v1\/pages\/authoring-v3$/u;

export const AUTHORING_V3_PAGE_UPDATE = /^\/api\/v1\/pages\/[^/]+\/authoring-v3$/u;

export const AUTHORING_V3_EXPLICIT_PAGE_CREATE = /^\/api\/v1\/pages\/authoring-v3\/with-article-end-preference$/u;

export const AUTHORING_V3_EXPLICIT_PAGE_UPDATE = /^\/api\/v1\/pages\/[^/]+\/authoring-v3\/with-article-end-preference$/u;

export const AUTHORING_V3_PRESENTATION = /\/authoring-v3\/presentation$/u;

export const AUTHORING_V3_FOOTER = /\/authoring-v3\/footer-settings$/u;


export function authoringV3Capabilities(enabled) {
  return {
    authoredTagWritesEnabled: false,
    authoredTagWritesPermitted: false,
    articleEndOptOutWritesEnabled: true,
    formPlacementPresentationWritesEnabled: true,
    authoringV3WritesEnabled: enabled,
  };
}


export const ARTICLE_END_CREATE = /^\/api\/v1\/pages\/with-article-end-preference$/u;

export const ARTICLE_END_UPDATE = /^\/api\/v1\/pages\/[^/]+\/with-article-end-preference$/u;

export const NAVIGATION = /\/navigation$/u;

export const NAVIGATION_VALIDATION = /\/navigation:validate$/u;

export const REDIRECT_MAP = /\/redirects$/u;

export const AUTHORS = /\/authors$/u;

export const PRIVACY_FACTS = /\/privacy-facts$/u;

export const AUTHOR_BY_HANDLE = /\/authors\/[^/]+$/u;

// A deterministic stand-in for the server's map hash. It is 64 lowercase hex
// characters because that is what the CLI accepts as a revision; its value
// carries no meaning beyond being stable across a test's read and its push.
export const REDIRECT_REVISION = "a".repeat(64);

// What a navigation answer reports unless a test says otherwise (TR01231); the manifest fixture records the same one.
export const NAVIGATION_REVISION = "e".repeat(64);

export const NEXT_REDIRECT_REVISION = "b".repeat(64);


export function emptyRedirectMap() {
  return { siteId: SITE_ID, revision: REDIRECT_REVISION, entries: [] };
}

export const SETTINGS = /^\/api\/v1\/settings\//u;

export const SETTING = /^\/api\/v1\/setting$/u;

export const FOOTER_SETTINGS = /\/footer-settings$/u;

export const PRESENTATION = /\/presentation$/u;

export const STRUCTURED_PRESENTATION = /\/structured-presentation$/u;

// Two stand-ins for the server's presentation revision (TR00807): 64 lowercase
// hex characters because that is what the CLI accepts; stable across a test's
// pull and its push, and different from each other so a moved baseline reads.
export const PRESENTATION_REVISION = "c".repeat(64);

export const NEXT_PRESENTATION_REVISION = "d".repeat(64);

export const READINESS = /\/publishing\/readiness$/u;

export const DEPLOY_REVIEW = /\/deploy\/review$/u;

export const STAGING_MINT = /\/staging-preview:mint-handoff$/u;

export const STAGING_HANDOFF_URL = `https://${STAGING_HOST}/?__taproot_preview_handoff=${HANDOFF_TOKEN}`;

export const DEPLOY = /\/deploy$/u;

export const RESET_STAGING = /\/deployments\/staging\/reset$/u;

export const DEPLOYMENTS = /\/deployments$/u;

export const STAGING_PREVIEW_STATUS = /\/staging-preview\/status$/u;

export const STAGING_PREVIEW_ROOT = /^\/$/u;

export const SITE_IMAGES = /\/sites\/[^/]+\/images$/u;

export const IMAGE_DESCRIPTION = /\/sites\/[^/]+\/images\/[^/]+\/description$/u;

export const PLACES_SEARCH = /^\/api\/v1\/places\/search$/u;

export const PLACES_SELECT = /^\/api\/v1\/places\/select$/u;

export const PLACE_CATEGORY = /^\/api\/v1\/sites\/[^/]+\/places\/[^/]+\/category$/u;

export const STRUCTURED_DATA = /\/sites\/[^/]+\/structured-data\/STRUCTURED_DATA_TARGET_(?:PLACE|PAGE)\/[^/]+$/u;

export const PLACE_CATEGORIES = /^\/api\/v1\/standard-types$/u;

export const SITE_HEALTH = /\/sites\/[^/]+\/health$/u;

export const REQUEST_UPLOAD = /\/images\/request-upload$/u;

export const CONFIRM_UPLOAD = /\/images\/confirm-upload$/u;

export const PRESIGNED_PUT = /^\/upload$/u;

export const SITE_VIDEOS = /\/sites\/[^/]+\/videos$/u;

export const SITE_FORMS = /\/sites\/[^/]+\/forms$/u;

export const SITE_CAMPAIGNS = /\/sites\/[^/]+\/campaigns(?:\/[^/]+(?:\/(?:archive|restore))?)?$/u;

export const SITE_PLACEMENTS = /\/sites\/[^/]+\/link-labels(?:\/[^/]+(?:\/(?:archive|restore))?)?$/u;

export const REQUEST_VIDEO_UPLOAD = /\/sites\/[^/]+\/videos\/request-upload$/u;

export const CONFIRM_VIDEO_UPLOAD = /\/sites\/[^/]+\/videos\/confirm-upload$/u;

export const IMPORT_VIDEO_EMBED_POSTER = /\/sites\/[^/]+\/videos\/import-embed-poster$/u;

export const PREVIEW_CREATE = /\/authoring-previews\/pages\/[^/]+$/u;

export const PREVIEW_STATUS = /\/authoring-previews\/pages\/[^/]+\/[^/:]+$/u;

export const PREVIEW_MINT = /\/authoring-previews\/pages\/[^/]+\/[^/]+:mint-handoff$/u;

// The sign-in exchange, reached with the account credential rather than a site
// one — the only response that reports the platform authoring switch (TR00692).
export const TOKEN_EXCHANGE = /^\/api\/v1\/site-authoring\/tokens:exchange$/u;

export const EXCHANGED_KEY = "tr_live_exchanged_site_credential_never_logged";


// ── The server's key-mode capability gate, mirrored on the fake wire ─────────
//
// The verb table claims each declared set is the smallest its verb's *requests*
// need. Nothing checked that claim, and two verbs were a capability short of
// reads they make on every run: `nav push` and `deploy` both list the site's
// pages, and that list is gated on a Content permission (TR00691). The whole
// suite therefore runs behind this gate now, so a narrowed declaration fails
// the verb's own tests rather than a production run.
//
// The mirror can drift the other way, which is what the API-side pins in
// `GetSitePagesTests` and `SiteAuthoringKeyPipelineHandlerTests` are for.

/**
 * Which delegation capabilities carry each site permission the CLI's routes are
 * gated on — the client's reading of `SiteDelegationCapabilities`. Any one of
 * them satisfies the gate: `site.media.manage` is in both Content and Design on
 * purpose (a designer who cannot upload a logo cannot set a theme), and
 * `site.staging.view` is the baseline every authoring capability carries.
 */
export const PERMISSION_CAPABILITIES = Object.freeze({
  "site.pages.create": [CAPABILITY_CONTENT],
  "site.pages.edit_any": [CAPABILITY_CONTENT],
  "site.pages.delete_any": [CAPABILITY_CONTENT],
  "site.pages.publish_any": [CAPABILITY_CONTENT],
  "site.theme.manage": [CAPABILITY_DESIGN],
  "site.media.manage": [CAPABILITY_CONTENT, CAPABILITY_DESIGN, CAPABILITY_SOCIAL],
  "site.social.posts.submit": [CAPABILITY_SOCIAL],
  "site.agent_tasks.manage": [CAPABILITY_TASKS],
  "site.forms.manage": [CAPABILITY_CONTENT],
  "site.analytics.view": [CAPABILITY_CONTENT],
  "site.staging.view": [CAPABILITY_CONTENT, CAPABILITY_DESIGN, CAPABILITY_DEPLOYMENTS],
  "site.deploy": [CAPABILITY_DEPLOYMENTS],
  "site.deployments.view_any": [CAPABILITY_DEPLOYMENTS],
});


/**
 * The permission each route's key-mode gate resolves, in the order the server
 * resolves it. First match wins, so the narrower pattern is listed first.
 *
 * A route resolves the permission its own gate names. `POST /deploy` resolves
 * further ones on a promotion, which `promotionPermissions` below covers.
 */
export const ROUTE_PERMISSIONS = Object.freeze([
  ...[["GET", SOCIAL_CONNECTIONS], ["GET", SOCIAL_POSTS], ["POST", SOCIAL_POSTS], ["GET", SOCIAL_POST], ["POST", SOCIAL_POST]]
    .map(([method, pattern]) => ({ method, pattern, permission: "site.social.posts.submit" })),
  ...[["GET", AGENT_TASKS], ["POST", AGENT_TASKS], ["GET", AGENT_TASK], ["POST", AGENT_TASK], ["DELETE", AGENT_TASK]]
    .map(([method, pattern]) => ({ method, pattern, permission: "site.agent_tasks.manage" })),
  { method: "GET", pattern: PAGE_SCHEDULES, permission: "site.pages.edit_any", alternate: "site.theme.manage" },
  { method: "POST", pattern: PAGE_SCHEDULE, permission: "site.pages.publish_any", alsoRequires: ["site.deploy"] },
  { method: "DELETE", pattern: PAGE_SCHEDULE, permission: "site.pages.publish_any", alsoRequires: ["site.deploy"] },
  { method: "POST", pattern: DEFAULT_PUBLISH_TIME, permission: "site.theme.manage" },
  { method: "GET", pattern: PAGES_LIST, permission: "site.pages.edit_any" },
  { method: "GET", pattern: PAGE_BLOCK_CATALOG, permission: "site.pages.edit_any" },
  { method: "GET", pattern: TAG_CAPABILITIES_PATH, permission: "site.pages.edit_any", alternate: "site.theme.manage" },
  { method: "POST", pattern: PUBLISH_DRAFTS, permission: "site.pages.publish_any" },
  { method: "POST", pattern: PAGES_COLLECTION, permission: "site.pages.create" },
  { method: "POST", pattern: ARTICLE_END_CREATE, permission: "site.pages.create" },
  { method: "POST", pattern: AUTHORING_V3_PAGES, permission: "site.pages.create" },
  { method: "POST", pattern: AUTHORING_V3_EXPLICIT_PAGE_CREATE, permission: "site.pages.create" },
  { method: "GET", pattern: PAGE_BY_ID, permission: "site.pages.edit_any" },
  { method: "PATCH", pattern: PAGE_BY_ID, permission: "site.pages.edit_any" },
  { method: "PATCH", pattern: ARTICLE_END_UPDATE, permission: "site.pages.edit_any" },
  { method: "PATCH", pattern: AUTHORING_V3_PAGE_UPDATE, permission: "site.pages.edit_any" },
  { method: "PATCH", pattern: AUTHORING_V3_EXPLICIT_PAGE_UPDATE, permission: "site.pages.edit_any" },
  { method: "DELETE", pattern: PAGE_BY_ID, permission: "site.pages.delete_any" },
  { method: "GET", pattern: NAVIGATION, permission: "site.theme.manage" },
  { method: "PUT", pattern: NAVIGATION, permission: "site.theme.manage" },
  { method: "POST", pattern: NAVIGATION_VALIDATION, permission: "site.theme.manage" },
  // Staging reads the frozen release. Editing the authored map uses page-path permission.
  { method: "GET", pattern: REDIRECT_MAP, when: url => url.searchParams.get("staging") === "true", permission: "site.staging.view" },
  { method: "GET", pattern: REDIRECT_MAP, permission: "site.pages.edit_any" },
  { method: "PUT", pattern: REDIRECT_MAP, permission: "site.pages.edit_any" },
  // Naming an author is part of creating a page, so both halves resolve the
  // permission that creates pages (TR01196).
  { method: "GET", pattern: AUTHORS, permission: "site.pages.create" },
  { method: "GET", pattern: PRIVACY_FACTS, permission: "site.pages.edit_any" },
  { method: "POST", pattern: AUTHORS, permission: "site.pages.create" },
  { method: "PATCH", pattern: AUTHOR_BY_HANDLE, permission: "site.pages.create" },
  { method: "GET", pattern: SETTINGS, permission: "site.theme.manage" },
  { method: "POST", pattern: SETTING, permission: "site.theme.manage" },
  { method: "POST", pattern: FOOTER_SETTINGS, permission: "site.theme.manage" },
  { method: "GET", pattern: PRESENTATION, permission: "site.theme.manage" },
  { method: "POST", pattern: PRESENTATION, permission: "site.theme.manage" },
  { method: "POST", pattern: STRUCTURED_PRESENTATION, permission: "site.theme.manage" },
  { method: "GET", pattern: DEPLOY_REVIEW, permission: "site.deploy" },
  { method: "POST", pattern: STAGING_MINT, permission: "site.staging.view" },
  { method: "POST", pattern: READINESS, permission: "site.deploy" },
  { method: "POST", pattern: DEPLOY, permission: "site.deploy" },
  { method: "POST", pattern: RESET_STAGING, permission: "site.deploy", alsoRequires: ["site.theme.manage"] },
  { method: "GET", pattern: DEPLOYMENTS, permission: "site.deployments.view_any" },
  { method: "GET", pattern: /\/deployments\/[^/]+\/contents$/u, permission: "site.deployments.view_any", alsoRequires: ["site.pages.edit_any"] },
  { method: "GET", pattern: STAGING_PREVIEW_STATUS, permission: "site.staging.view" },
  { method: "GET", pattern: SITE_IMAGES, permission: "site.media.manage" },
  { method: "PATCH", pattern: IMAGE_DESCRIPTION, permission: "site.media.manage" },
  { method: "GET", pattern: SITE_VIDEOS, permission: "site.media.manage" },
  // A page names a form by key here and by id on the site, so a push and a pull read the site's forms (TR01216).
  { method: "GET", pattern: SITE_FORMS, permission: "site.forms.manage" },
  // Campaigns and placements: reads need the analytics view; a write needs it first and then the publish
  // permission, because a new key queues a public release (TR01301).
  { method: "GET", pattern: SITE_CAMPAIGNS, permission: "site.analytics.view" },
  { method: "GET", pattern: SITE_PLACEMENTS, permission: "site.analytics.view" },
  { method: "POST", pattern: SITE_CAMPAIGNS, permission: "site.analytics.view", alsoRequires: ["site.pages.publish_any"] },
  { method: "PUT", pattern: SITE_CAMPAIGNS, permission: "site.analytics.view", alsoRequires: ["site.pages.publish_any"] },
  { method: "POST", pattern: SITE_PLACEMENTS, permission: "site.analytics.view", alsoRequires: ["site.pages.publish_any"] },
  { method: "PUT", pattern: SITE_PLACEMENTS, permission: "site.analytics.view", alsoRequires: ["site.pages.publish_any"] },
  { method: "POST", pattern: REQUEST_VIDEO_UPLOAD, permission: "site.media.manage" },
  { method: "POST", pattern: CONFIRM_VIDEO_UPLOAD, permission: "site.media.manage" },
  { method: "POST", pattern: IMPORT_VIDEO_EMBED_POSTER, permission: "site.media.manage" },
  { method: "GET", pattern: SITE_HEALTH, permission: "site.pages.edit_any" },
  { method: "POST", pattern: REQUEST_UPLOAD, permission: "site.media.manage" },
  { method: "POST", pattern: CONFIRM_UPLOAD, permission: "site.media.manage" },
  { method: "POST", pattern: PREVIEW_MINT, permission: "site.pages.edit_any" },
  { method: "POST", pattern: PREVIEW_CREATE, permission: "site.pages.edit_any" },
  { method: "GET", pattern: PREVIEW_STATUS, permission: "site.pages.edit_any" },
  { method: "DELETE", pattern: PREVIEW_STATUS, permission: "site.pages.edit_any" },
  { method: "GET", pattern: PLACES_SEARCH, permission: "site.pages.edit_any" },
  { method: "POST", pattern: PLACES_SELECT, permission: "site.pages.edit_any" },
  { method: "GET", pattern: PLACE_CATEGORY, permission: "site.pages.edit_any" },
  { method: "GET", pattern: STRUCTURED_DATA, permission: "site.pages.edit_any" },
  { method: "PUT", pattern: STRUCTURED_DATA, permission: "site.pages.edit_any" },
  { method: "PUT", pattern: PLACE_CATEGORY, permission: "site.pages.edit_any" },
  { method: "DELETE", pattern: PLACE_CATEGORY, permission: "site.pages.edit_any" },
]);


// Reached with the account sign-in rather than a site credential, so no site
// capability applies: the exchange itself, and the two things a sign-in can do.
// The standard-types read is public, so `places category list` needs no capability for it.
export const UNGATED_API_PATH = /^\/api\/v1\/(?:site-authoring\/|standard-types$)/u;


/**
 * The transcoded shape `SiteAuthoringKeyDenial` produces: gRPC PermissionDenied
 * carrying one `google.rpc.ErrorInfo` detail. Written out rather than imported
 * so a server-side change to the shape shows up here as a real failure. The
 * shape is applied uniformly on purpose: the routes gated in pipeline
 * handlers still answer Unauthenticated in production, and the mirror models
 * them with the named shape because what it proves is that a declared set is
 * wide enough, not which status the refusal carries.
 */
export function capabilityDenialBody(permission, granted, required) {
  return {
    code: 7,
    message: "Permission is not granted in this scope.",
    details: [{
      "@type": "type.googleapis.com/google.rpc.ErrorInfo",
      reason: CAPABILITY_REFUSAL_REASON,
      domain: "taproot-site-authoring",
      metadata: {
        permission,
        granted: granted.join(","),
        required: required.join(","),
      },
    }],
  };
}


export function capabilityDenied(permission, granted, required) {
  return jsonResponse(capabilityDenialBody(permission, granted, required), 403);
}


/**
 * The further permissions a production `POST /deploy` resolves, in the server's
 * order, or an empty list.
 *
 * A promotion carries no selection of its own — the CLI refuses to send one —
 * so the pipeline resolves the promoted staging deployment's *stored* candidate
 * and re-authorizes it: each selected settings group's own permission, and
 * `site.theme.manage` when the stored manifest carries navigation
 * (`DeploySitePipelineHandler.AuthorizeSelectionForKeyAsync`). All
 * four candidate-selectable settings groups name `site.theme.manage` as well,
 * so the settings and navigation halves collapse to that one permission; the
 * stored candidate's pages then add `site.pages.publish_any`, one decision per
 * site.
 *
 * A wire double holds no deployments, so the stored candidate is modelled
 * rather than looked up: `deploy --staging` sends the pulled settings groups and
 * the pulled navigation on every run against a pulled workspace, so a promotion
 * is modelled as promoting a candidate that carried them. The model is
 * deliberately the strict direction. A workspace that pulled neither would
 * stage a pages-only candidate the server would promote without Design, so this
 * can refuse where production would allow — and refusing a case the server
 * permits keeps a declared set honest, while permitting one it refuses is
 * exactly the blind spot that let this ship.
 */
export function promotionPermissions(method, pathname, init) {
  if (method !== "POST" || !DEPLOY.test(pathname)) return [];
  let body;
  try {
    body = JSON.parse(typeof init.body === "string" ? init.body : "null");
  } catch {
    return [];
  }
  const promotes = body !== null
    && typeof body === "object"
    && typeof body.stagingDeploymentId === "string"
    && body.stagingDeploymentId !== "";
  return promotes ? ["site.theme.manage", "site.pages.publish_any"] : [];
}


/**
 * Wraps a wire double in the server's key-mode gate, under exactly the
 * capabilities the shipped verb table declares for `verbName`.
 *
 * A verb with no declared set never presents a site credential (help, whoami,
 * login), so it is ungated — but a request from one to a gated route is a
 * mistake worth failing loudly on rather than waving through.
 */
export function capabilityGatedFetch(verbName, fetchImpl) {
  const granted = Object.hasOwn(VERB_CAPABILITIES, verbName) ? VERB_CAPABILITIES[verbName] : undefined;
  return async (url, init = {}) => {
    const target = new URL(url);
    const method = init.method ?? "GET";
    const route = ROUTE_PERMISSIONS.find(
      (candidate) => candidate.method === method && candidate.pattern.test(target.pathname) && (candidate.when?.(target) ?? true),
    );
    if (route === undefined) {
      if (target.pathname.startsWith("/api/v1/") && !UNGATED_API_PATH.test(target.pathname)) {
        throw new Error(
          `No key-mode capability is mapped for ${method} ${target.pathname}. `
            + "Add it to ROUTE_PERMISSIONS with the permission its server gate resolves.",
        );
      }
      return await fetchImpl(url, init);
    }
    if (granted === undefined) {
      throw new Error(
        `The verb '${verbName}' declares no capabilities but called the gated route ${method} `
          + `${target.pathname}.`,
      );
    }
    // The route's own gate first, then anything the server resolves from state
    // the request only names — in the server's order, so the refusal a narrowed
    // credential meets is the one it would meet in production.
    for (const permission of [route.permission, ...(route.alsoRequires ?? []), ...promotionPermissions(method, target.pathname, init)]) {
      const required = PERMISSION_CAPABILITIES[permission];
      assert.ok(required !== undefined, `PERMISSION_CAPABILITIES is missing '${permission}'`);
      const alternate = permission === route.permission ? PERMISSION_CAPABILITIES[route.alternate] ?? [] : [];
      if (alternate.some(capability => granted.includes(capability))) continue;
      if (!required.some((capability) => granted.includes(capability))) {
        return capabilityDenied(permission, granted, required);
      }
    }
    return await fetchImpl(url, init);
  };
}


export function manifestFixture(pages, extra = {}) {
  return {
    manifestVersion: 9,
    siteId: SITE_ID,
    pulledAt: "2026-08-20T00:00:00.000Z",
    navigation: { file: "nav.json", items: 1, revision: NAVIGATION_REVISION },
    settings: [{ settingsType: "SETTING_TYPE_SITE_HEADER", file: "settings/site-header.json" }],
    settingsSkipped: [],
    footer: footerManifestEntry(projectFooterSettingsForWorkspace({})),
    appearance: appearanceManifestEntry({}),
    pages: pages.map((entry) =>
      entry === null
        ? null
        : {
          workspaceMode: typeof entry?.file === "string" ? "editable" : "metadata-only",
          ...entry,
        }
    ),
    ...extra,
  };
}


export function agentTheme(source) {
  return {
    ...structuredClone(source),
    semanticMappings: {},
    anchors: { brand: "#b83280" },
    roles: {
      canvas: "primary",
      ink: { color: "primary", heading: "anchor:brand" },
      accent: { color: "anchor:brand", text: "anchor:brand" },
      action: { color: "anchor:brand", ink: "primary" },
      structure: "primary",
    },
    contexts: {
      feature: { canvas: "anchor:brand", ink: "primary", action: "anchor:brand" },
    },
  };
}


/** Headings almost as light as the page, so header text that uses them fails contrast. */
export function faintHeadings(theme) {
  theme.tones = { ...theme.tones, "faint-heading": 0.95 };
  theme.semanticMappings = { ...theme.semanticMappings, headings: { source: "anchor:brand", lightness: "tone:faint-heading" } };
  theme.explicitMappingTokens = [...theme.explicitMappingTokens, "headings"];
}


export function settingsDocument(settingsType, settings) {
  return { entityId: SITE_ID, settingsType, settings };
}


export function publishingPreferencesDocument(footerSettings) {
  return settingsDocument("SETTING_TYPE_SITE_PUBLISHING_PREFERENCES", {
    recipeJumpControl: "none",
    recipeTagsIcon: "info",
    pageTagBadges: "none",
    footerSettings,
  });
}


export function themeWorkspace(overrides = {}) {
  const footerSettings = {
    context: "feature",
    light: {},
    dark: {},
    ...overrides.footerSettings,
  };
  return {
    ".taproot-site-manifest.json": manifestFixture([], {
      footer: footerManifestEntry(footerSettings),
      presentation: presentationManifestEntry(PRESENTATION_REVISION),
      ...overrides.manifest,
    }),
    "settings/taproot-styles.json": settingsDocument("SETTING_TYPE_TAPROOT_STYLES", {
      lightTheme: agentTheme(DEFAULT_SITE_THEME.light.theme),
      darkTheme: agentTheme(DEFAULT_SITE_THEME.dark.theme),
      defaultScheme: "system",
      blockSpacing: "roomy",
      ...readHeadingSpacing(),
      contentInset: "small-to-normal",
      breadcrumbSeparator: "arrow-filled",
      breadcrumbTrailEnd: "arrow-down-filled",
      lightLogoId: "",
      darkLogoId: "",
      lightCanvasImageId: "",
      darkCanvasImageId: "",
      lightCanvasImageOpacity: 0.5,
      darkCanvasImageOpacity: 0.5,
      ...overrides.style,
    }),
    "settings/brand.json": settingsDocument("SETTING_TYPE_BRAND", {
      faviconId: "",
      faviconUrl: "",
      ...overrides.brand,
    }),
    "settings/site-header.json": settingsDocument("SETTING_TYPE_SITE_HEADER", {
      headerLayout: "standard",
      headerWidth: "contained",
      navDrawerStyle: "full-screen",
      navDrawerTransition: "fade",
      brandText: "Taproot",
      navMenuDisplay: "auto",
      headerPosition: "normal",
      showThemeToggle: true,
      brandLogoSize: "standard",
      brandHoverGrow: false,
      ...overrides.header,
    }),
    "settings/site-publishing-preferences.json": publishingPreferencesDocument(footerSettings),
  };
}


export function authorableFooter(overrides = {}) {
  const footer = structuredClone(FOOTER_EXAMPLE);
  footer.linkColumns[0].groups[0].links[0].pageResourceId = resourceIdFor(ABOUT_PAGE_ID);
  return projectFooterSettingsForWorkspace({ ...footer, ...overrides });
}


export function footerWorkspace(footer = authorableFooter()) {
  return {
    ".taproot-site-manifest.json": manifestFixture([{
      pageId: ABOUT_PAGE_ID,
      resourceId: resourceIdFor(ABOUT_PAGE_ID),
      path: "about",
      title: "About",
      file: "pages/about.pm.json",
    }], { footer: footerManifestEntry(footer) }),
    "settings/site-publishing-preferences.json": publishingPreferencesDocument(footer),
  };
}


// ---------------------------------------------------------------------------
// theme push
// ---------------------------------------------------------------------------

/**
 * The site's presentation as the read and the save answer it (TR00807): the
 * four groups as GetSettings projects them, plus the revision. Groups a test
 * does not care about are left at proto3's omitted zero.
 */
export function presentationReply({
  revision = PRESENTATION_REVISION,
  footerSettings = {},
  headerSettings = {},
  styleSettings = {},
  brandSettings = {},
  publishing = {},
} = {}) {
  return {
    siteId: SITE_ID,
    revision,
    styleSettings,
    brandSettings,
    headerSettings,
    sitePublishingPreferences: { ...publishing, footerSettings },
  };
}


/**
 * What the server does with a save: overlays the context from the request
 * onto the footer document it holds and answers with the new revision. The
 * footer is a function of the request so a test can assert the overlay
 * reached the document the site holds rather than the workspace's copy.
 */
export function presentationSaveReply(
  call,
  { footerSettings = {}, revision = NEXT_PRESENTATION_REVISION, applied = true } = {},
) {
  return {
    applied,
    presentation: presentationReply({
      revision,
      footerSettings: { ...structuredClone(footerSettings), context: call.body.footerContext, logoVariant: call.body.footerLogoVariant },
    }),
  };
}


export const appearanceChoiceCases = [
  {
    label: "article inline code",
    file: "settings/taproot-styles.json",
    settingsType: "SETTING_TYPE_TAPROOT_STYLES",
    optional: true,
    defaults: { articleInlineCodeBackground: "", articleInlineCodePadding: "", articleInlineCodeBorder: "", articleInlineCodeShadow: "" },
    configured: { articleInlineCodeBackground: "subtle", articleInlineCodePadding: "light", articleInlineCodeBorder: "none", articleInlineCodeShadow: "none" },
  },
  {
    label: "article title sizing",
    file: "settings/taproot-styles.json",
    settingsType: "SETTING_TYPE_TAPROOT_STYLES",
    optional: true,
    defaults: { articleTitleMobileSize: "", articleTitleDesktopSize: "", articleTitleDesktopAt: "" },
    configured: { articleTitleMobileSize: "1.375", articleTitleDesktopSize: "3", articleTitleDesktopAt: "960" },
  },
  {
    label: "heading spacing",
    file: "settings/taproot-styles.json",
    settingsType: "SETTING_TYPE_TAPROOT_STYLES",
    defaults: readHeadingSpacing(),
    configured: Object.fromEntries(HEADING_SPACING_FIELDS.map(name => [name, name === "headingH2SpaceBefore" ? "2.5" : "0"])),
  },
  {
    label: "recipe metadata",
    file: "settings/site-publishing-preferences.json",
    settingsType: "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES",
    defaults: { recipeJumpControl: "none", recipeTagsIcon: "info" },
    configured: { recipeJumpControl: "button", recipeTagsIcon: "none" },
  },
  {
    label: "tag badges",
    file: "settings/site-publishing-preferences.json",
    settingsType: "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES",
    defaults: { pageTagBadges: "none" },
    configured: { pageTagBadges: "page" },
  },
  {
    label: "card layout and image shape",
    file: "settings/site-publishing-preferences.json",
    settingsType: "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES",
    optional: true,
    // A site that never chose has none pulled; an empty value is saved as the default and pulled back as it.
    storesDefaults: true,
    defaults: { listingCardLayout: "overlay", listingCardImageShape: "theme" },
    configured: { listingCardLayout: "below", listingCardImageShape: "arch" },
  },
  {
    label: "content inset",
    file: "settings/taproot-styles.json",
    settingsType: "SETTING_TYPE_TAPROOT_STYLES",
    defaults: { contentInset: "small-to-normal" },
    configured: { contentInset: "medium" },
  },
  {
    label: "breadcrumb marks",
    file: "settings/taproot-styles.json",
    settingsType: "SETTING_TYPE_TAPROOT_STYLES",
    defaults: { breadcrumbSeparator: "arrow-filled", breadcrumbTrailEnd: "arrow-down-filled" },
    configured: { breadcrumbSeparator: "chevron", breadcrumbTrailEnd: "none" },
  },
  {
    label: "breadcrumb layout",
    file: "settings/taproot-styles.json",
    settingsType: "SETTING_TYPE_TAPROOT_STYLES",
    optional: true,
    storesDefaults: true,
    defaults: { breadcrumbWidth: "well", breadcrumbAlignment: "start" },
    configured: { breadcrumbWidth: "reading", breadcrumbAlignment: "center" },
  },
  {
    label: "place card width",
    file: "settings/site-publishing-preferences.json",
    settingsType: "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES",
    optional: true,
    storesDefaults: true,
    defaults: { placeCardWidth: "fit" },
    configured: { placeCardWidth: "full" },
  },
];


export const STATUS_COLLISION_INTENTS = { danger: "oklch(0.6 0.2 25)", warning: "oklch(0.6 0.2 32)" };


export function assertStatusPaintRecords(records) {
  assert.ok(Array.isArray(records) && records.length > 0);
  for (const record of records) {
    assert.deepEqual(Object.keys(record), ["warning", "family", "paints"]);
    assert.match(record.warning, /Status colors/u);
    assert.ok(["danger", "warning"].includes(record.family));
    assert.ok(Array.isArray(record.paints));
  }
}


/** Two contexts whose action color collides with the warning status, so each raises a context-scoped warning. */
export function declareCollidingContexts(files) {
  const { lightTheme, darkTheme } = files["settings/taproot-styles.json"].settings;
  for (const theme of [lightTheme, darkTheme]) {
    theme.anchors.gold = "#e8a800";
    for (const name of ["highlight", "riso-pink"]) theme.contexts[name] = { canvas: "anchor:brand", ink: "primary", action: "anchor:gold" };
  }
}


export function sectionIn(context) {
  return { type: "section", attrs: { context }, content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }] };
}


export function ctaIn(context) {
  return { type: "componentBlock", attrs: { componentType: "cta", componentData: JSON.stringify({ context }) } };
}


export const usedByFor = (records, context) => records.find(({ warning }) => warning.includes(`contexts.${context}: `));


export function assertContextUsage(records, { absent = false } = {}) {
  const highlight = usedByFor(records, "highlight");
  const unused = usedByFor(records, "riso-pink");
  if (absent) {
    assert.equal(highlight.usedBy, undefined);
    assert.equal(unused.usedBy, undefined);
    return;
  }
  assert.equal(highlight.usedBy.sections, 2);
  assert.equal(highlight.usedBy.ctas, 1);
  assert.equal(unused.usedBy, null);
  assert.equal(unused.usedByNote, "no use found in this workspace");
}


/** A content pipeline that counts the pages converted through it. */
export function countingContent() {
  const counter = { conversions: 0 };
  const count = (convert) => (...args) => { counter.conversions += 1; return convert(...args); };
  return { counter, content: { markdownToProseMirror: count(markdownToProseMirror), validateDocument: count(validateDocument) } };
}


// The root fills the breadcrumb with a mid-tone no ink can read. The frame context authors neither the ink nor
// the ground, so it only inherits that unreadable pair. Espalier 7.15.0 reported it there too; ESP0290 scopes it.
export function breadcrumbFrameWorkspace() {
  const files = wholeWorkspace({ uploaded: true });
  const { lightTheme, darkTheme } = files["settings/taproot-styles.json"].settings;
  for (const theme of [lightTheme, darkTheme]) {
    theme.componentProperties = {
      "--esp-breadcrumb-color": "--esp-color-link",
      "--esp-breadcrumb-background": "--esp-color-layer-4",
    };
    theme.contexts.frame = {};
  }
  return files;
}


/** A complete theme whose font fields are set in both schemes; its brand is a separate multi-weight family. */
export function fontWeightWorkspace(fields) {
  const files = wholeWorkspace({ uploaded: true });
  const { lightTheme, darkTheme } = files["settings/taproot-styles.json"].settings;
  for (const theme of [lightTheme, darkTheme]) Object.assign(theme, fields);
  return files;
}


export const YOUNG_SERIF_HEADINGS = { fontHeadings: "\"Young Serif\", serif", fontBrand: "\"Inika\", serif" };


// validate and theme push share one diagnostic, so one table drives both (TR01485, acceptance 6).
export const SINGLE_FACE_WEIGHT_CASES = [
  {
    name: "Young Serif headings at an explicit bold name fontWeightHeadings alone",
    fields: { ...YOUNG_SERIF_HEADINGS, fontWeightHeadings: "bold", fontWeightBrand: "normal" },
    named: ["fontWeightHeadings"],
    unnamed: ["fontWeightBrand", "fontWeightBody", "fontWeightMenu", "fontWeightMonospace"],
    recommended: "normal",
  },
  {
    name: "an empty brand that inherits Young Serif names both weight fields",
    fields: { fontHeadings: "\"Young Serif\", serif", fontBrand: "", fontWeightHeadings: "bold", fontWeightBrand: "bold" },
    named: ["fontWeightHeadings", "fontWeightBrand"],
    unnamed: ["fontWeightBody", "fontWeightMenu", "fontWeightMonospace"],
    recommended: "normal",
  },
  {
    name: "a Buda body is told 300, not normal",
    fields: { fontBody: "\"Buda\", cursive", fontWeightBody: "normal", fontMenu: "\"Inika\", serif" },
    named: ["fontWeightBody"],
    unnamed: ["fontWeightHeadings", "fontWeightBrand", "fontWeightMenu", "fontWeightMonospace"],
    recommended: "300",
  },
];


export function refuseSeveralThemeProblems(files, propertyCount = 2) {
  const { lightTheme } = files["settings/taproot-styles.json"].settings;
  lightTheme.contexts.feature.canvas = "anchor:missing";
  lightTheme.componentProperties = {
    ...Object.fromEntries(Array.from({ length: propertyCount }, (_, index) =>
      [`--esp-breadcrumb-seperator-color-${String(index).padStart(3, "0")}`.padEnd(80, "x"), "--esp-color-border"])),
    "--esp-button-shadow": "0 0 4px red",
  };
}


/** A footer as the API prints it: every style flag on a run is present, set or not. */
export function withPrintedRunFlags(footer) {
  const printed = structuredClone(footer);
  for (const key of ["asideHeadingContent", "asideBodyContent", "bottomContent"]) {
    for (const paragraph of printed[key]?.paragraphs ?? []) {
      paragraph.runs = paragraph.runs.map((run) => ({ bold: false, italic: false, underline: false, ...run }));
    }
  }
  return printed;
}


// ---------------------------------------------------------------------------
// TR00622 — one authoritative source per page
// ---------------------------------------------------------------------------

export const ABOUT_MARKDOWN = "---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\nHello.\n";


export function trackedAboutEntry(overrides = {}) {
  return {
    pageId: ABOUT_PAGE_ID,
    resourceId: resourceIdFor(ABOUT_PAGE_ID),
    path: "about",
    title: "About us",
    description: "Who we are",
    status: "PAGE_STATUS_PUBLISHED",
    templateType: "TEMPLATE_TYPE_FREE_FORM",
    file: "pages/about.md",
    sourceFormat: "markdown",
    ...overrides,
  };
}


/**
 * One live free-form page whose stored body the test owns, so a pull can be
 * run twice against a body that did or did not move underneath the author.
 */
/**
 * A stand-in for the API's own body revision: opaque to the CLI, derived from
 * the stored state the site holds, and — the point of it — untouched by the
 * delivery fields a real read re-projects over the body it returns.
 */
export function siteRevision(state) {
  return `v1:${
    createHash("sha256")
      .update(JSON.stringify([state.title, state.path, state.description, state.body]))
      .digest("hex")
  }`;
}


/**
 * @param state the stored page state the test owns.
 * @param options `reportsRevision: false` answers the way a Taproot that
 *   predates the revision contract does — no `bodyRevision` on any read, which
 *   is what the published CLI meets whenever it runs ahead of the deployed API.
 */
export function trackedRoutes(state, { reportsRevision = true } = {}) {
  state.title ??= "About us";
  state.description ??= "Who we are";
  state.path ??= "about";
  const reportedRevision = () => (reportsRevision ? siteRevision(state) : undefined);
  return [
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: () => ({
        pages: [pageSummary({
          pageId: ABOUT_PAGE_ID,
          bodyRevision: reportedRevision(),
          authorRef: state.authorRef,
          // A test that needs the page in another state (a draft, ever published) says so here.
          ...state.summary,
          // A page that credits someone shows their name, which an empty
          // authorRef alone cannot say.
          ...(state.authorRef || state.authorDisplayName
            ? { authorDisplayName: state.authorDisplayName ?? state.authorRef }
            : {}),
        })],
        nextPageToken: "",
      }),
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: () => ({
        pageId: ABOUT_PAGE_ID,
        status: "PAGE_STATUS_PUBLISHED",
        title: state.title,
        shortDescription: state.description,
        bodyRevision: reportedRevision(),
        template: {
          templateType: "TEMPLATE_TYPE_FREE_FORM",
          templateVersion: "1.0",
          // Every read re-projects image delivery, so what a caller receives is
          // not what the site stored. `project` is how a test says so.
          freeFormData: { body: state.project === undefined ? state.body : state.project(state.body) },
        },
      }),
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    {
      method: "PATCH",
      pattern: PAGE_BY_ID,
      reply: (call) => {
        state.body = call.body.template.freeFormData.body;
        state.title = call.body.title;
        state.description = call.body.shortDescription;
        state.path = call.body.path;
        // The site only ever fills an empty author, as the real one does (TR01196).
        if (call.body.author !== undefined && state.authorRef === undefined) state.authorRef = call.body.author;
        return draftSummary(call.body.pageId, call.body.path, {
          bodyRevision: reportedRevision(),
          authorRef: state.authorRef,
        });
      },
    },
  ];
}


export const ABOUT_BASELINE_FILE = `.taproot-site-state/pages/${ABOUT_PAGE_ID}.pm.json`;


/** The F10 sequence for one page: push it, approve it, check the Deployments page, then (maybe) deploy (TR01485). */
export const PAGE_CHANGE_SEQUENCE = (pagePath) => new RegExp(
  `^pages push ${pagePath}, then approve ${pagePath}, then check the selected pages, settings groups and navigation on `
  + "the site's Deployments page, then run deploy --staging only when that whole default selection is wanted",
  "u",
);


// ---------------------------------------------------------------------------
// TR01195 — generated pages are update-only sources
// ---------------------------------------------------------------------------

export const FOLDER_PAGE_ID = "55555555-aaaa-4aaa-8aaa-555555555555";


/** The text of a document's first paragraph, the way the site derives a generated page's description from an introduction. */
export function firstParagraphText(document_) {
  const paragraph = (document_?.content ?? []).find((node) => node.type === "paragraph");
  return (paragraph?.content ?? []).map((node) => node.text ?? "").join("");
}


/**
 * One generated folder index whose stored state the test owns, and the PATCH that edits it.
 *
 * It behaves as the site does: the title and description a read reports are
 * derived (the custom value, else the introduction's first paragraph, else the
 * system default) and whatever a caller sends for them is ignored; the system's
 * own title and default are output-only fields; and the body revision leaves
 * those two fields out.
 */
export function generatedRoutes(state) {
  state.title ??= "Trails";
  state.description ??= "Pages in Trails.";
  state.data ??= {
    kind: "GENERATED_PAGE_KIND_FOLDER_INDEX",
    customTitle: "",
    breadcrumbTitle: "",
    customDescription: "",
    introductionBody: { type: "doc", content: [] },
    generatedTitle: "Trails",
    generatedDescription: "Pages in Trails.",
  };
  const revision = () => {
    const { generatedTitle: _title, generatedDescription: _description, ...owned } = state.data;
    return `v1:${createHash("sha256").update(JSON.stringify([state.title, state.description, owned])).digest("hex")}`;
  };
  // What a deploy's synchronizer does: recompute the derived title and description.
  state.recompute = () => {
    state.title = state.data.customTitle.trim() || state.data.generatedTitle;
    state.description = state.data.customDescription.trim()
      || firstParagraphText(state.data.introductionBody)
      || state.data.generatedDescription;
  };
  const listing = () => ({
    pages: state.retired === true ? [] : [pageSummary({
      pageId: state.pageId ?? FOLDER_PAGE_ID,
      path: "trails",
      title: state.title,
      templateType: "TEMPLATE_TYPE_GENERATED",
      isGenerated: true,
      hasDraft: state.hasDraft === true,
      bodyRevision: revision(),
    }), ...(state.unrelatedDraft === true ? [pageSummary({ pageId: ABOUT_PAGE_ID, hasDraft: true })] : [])],
    nextPageToken: "",
  });
  return [
    { method: "GET", pattern: PAGES_LIST, reply: listing },
    { method: "POST", pattern: PUBLISH_DRAFTS, reply: (call) => ({ pages: call.body.pageIds.map((pageId) =>
      pageSummary({ pageId, status: "PAGE_STATUS_APPROVED", hasDraft: false })) }) },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: () => ({
        pageId: state.pageId ?? FOLDER_PAGE_ID,
        status: "PAGE_STATUS_PUBLISHED",
        title: state.title,
        path: "trails",
        shortDescription: state.description,
        bodyRevision: revision(),
        isGenerated: true,
        template: {
          templateType: "TEMPLATE_TYPE_GENERATED",
          templateVersion: "1.0.0",
          // An unreadable body is a read whose generated data is missing.
          ...(state.unreadable === true ? {} : { generatedPageData: state.data }),
        },
      }),
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    {
      method: "PATCH",
      pattern: PAGE_BY_ID,
      reply: (call) => {
        if (state.refuseCardContext !== undefined) return jsonResponse(violation("CardContext", state.refuseCardContext), 400);
        const sent = call.body.template.generatedPageData;
        state.data = {
          ...sent,
          // An omitted cardContext keeps the stored colors; an empty one clears them (TR01474).
          ...(Object.hasOwn(sent, "cardContext") || state.data.cardContext === undefined
            ? {}
            : { cardContext: state.data.cardContext }),
          generatedTitle: state.data.generatedTitle,
          generatedDescription: state.data.generatedDescription,
        };
        state.recompute();
        return draftSummary(call.body.pageId, call.body.path, {
          title: state.title,
          templateType: "TEMPLATE_TYPE_GENERATED",
          bodyRevision: revision(),
        });
      },
    },
  ];
}


export const FOLDER_SOURCE = "pages/trails.pm.json";


export async function pullGeneratedFolder(site, state = {}) {
  const workspace = await fixture(site);
  const wire = api(generatedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  return { workspace, wire, state };
}


export const pushFolder = (workspace, wire, extra = {}) =>
  pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["trails"], content: contentStub().module, ...extra })
      .invocation,
  );


/** Declares card-color contexts in the workspace's themes, which a push checks a folder's name against. */
export async function declareFolderContexts(workspace, ...names) {
  const themeDeclaring = (source) => {
    const theme = agentTheme(source);
    theme.contexts = Object.fromEntries(names.map((name) => [name, theme.contexts.feature]));
    return theme;
  };
  await writeFile(
    workspacePath(workspace, "settings/taproot-styles.json"),
    JSON.stringify(settingsDocument("SETTING_TYPE_TAPROOT_STYLES", {
      lightTheme: themeDeclaring(DEFAULT_SITE_THEME.light.theme),
      darkTheme: themeDeclaring(DEFAULT_SITE_THEME.dark.theme),
    })),
  );
}


export const metaSetFolder = (workspace, wire, options) =>
  VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "trails", ...options }).invocation,
  );


export const ABOUT_OBSERVED_REVISION_FILE = `.taproot-site-state/pages/${ABOUT_PAGE_ID}.revision.json`;


/** A body carrying the one thing that broke in production: a delivery-rewritten image. */
export function decoratedDocument(text, source) {
  return {
    type: "doc",
    content: [{
      type: "section",
      attrs: { decoration: { image: { src: source, urls: [{ minWidth: 640, url: `${source}?w=640` }] } } },
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    }],
  };
}


// ---------------------------------------------------------------------------
// TR01226 — pages delete
// ---------------------------------------------------------------------------

export const DRAFT_ABOUT = Object.freeze({ status: "PAGE_STATUS_DRAFT", hasDraft: true });


/** A pulled workspace whose one page is a never-published draft the site can delete. */
export async function pulledDraftAbout(
  site,
  { summary = DRAFT_ABOUT, extraRoutes = [], files = {}, afterPull = {}, deleteReply = { status: "PAGE_STATUS_DELETED" } } = {},
) {
  const workspace = await fixture(site, files);
  const state = { body: paragraphDocument(BODY_MARKER), summary };
  const deleted = [];
  const wire = api([
    ...extraRoutes,
    {
      method: "DELETE",
      pattern: PAGE_BY_ID,
      reply: (call) => {
        deleted.push(call.pathname);
        return pageSummary({ pageId: ABOUT_PAGE_ID, ...deleteReply });
      },
    },
    ...trackedRoutes(state),
  ]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  // Pull writes the footer settings, so a test that edits them does so after it.
  for (const [file, contents] of Object.entries(afterPull)) {
    await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(`${JSON.stringify(contents)}\n`));
  }
  return { workspace, state, wire, deleted };
}


export const deleteAbout = (workspace, wire, extra = {}) =>
  VERB_HANDLERS["pages delete"](invoke(workspace, wire, { verb: "pages delete", deletePagePath: "about", ...extra }).invocation);


/**
 * A body that arrives inside the API response cap and does not fit back through
 * the single-document limit once pull has preserved it.
 *
 * Pull writes the preserved copy pretty-printed and under no per-file cap of
 * its own, and indentation roughly triples a document made of many small nodes.
 * So this is not a synthetic size: it is one real page. The read that trips on
 * it is a diagnostic that decides nothing, so its failure must not decide
 * anything either — not the conflict below, and not an ordinary refresh.
 */
export function bulkyDocument(text) {
  return {
    type: "doc",
    content: Array.from({ length: 5000 }, (_, index) => ({
      type: "section",
      content: [{
        type: "paragraph",
        content: [{ type: "text", marks: [{ type: "link", attrs: { href: `/p${index}` } }], text: `${text} ${index}` }],
      }],
    })),
  };
}


// ---------------------------------------------------------------------------
// pages push
// ---------------------------------------------------------------------------

export const PUSH_WORKSPACE = {
  ".taproot-site-manifest.json": manifestFixture([
    {
      pageId: HOME_PAGE_ID,
      resourceId: resourceIdFor(HOME_PAGE_ID),
      path: "",
      title: "Home",
      description: "The front door.",
      status: "PAGE_STATUS_PUBLISHED",
      templateType: "TEMPLATE_TYPE_FREE_FORM",
      file: "pages/index.pm.json",
    },
  ]),
  "pages/index.pm.json": paragraphDocument(BODY_MARKER),
  "pages/about.md": "---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\nHello.\n",
};


export function draftSummary(pageId, pagePath, overrides = {}) {
  return pageSummary({ pageId, path: pagePath, status: "PAGE_STATUS_DRAFT", hasDraft: true, ...overrides });
}


export function pushRoutes({ live = [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" })] } = {}) {
  return [
    { method: "GET", pattern: PAGES_LIST, reply: { pages: live, nextPageToken: "" } },
    {
      method: "POST",
      pattern: PAGES_COLLECTION,
      reply: (call) => draftSummary(NEW_PAGE_ID, call.body.path),
    },
    {
      method: "PATCH",
      pattern: PAGE_BY_ID,
      reply: (call) => draftSummary(call.body.pageId, call.body.path),
    },
  ];
}


// ---------------------------------------------------------------------------
// TR00622 — selection-scoped push
// ---------------------------------------------------------------------------

/** A workspace holding one valid page and one whose document no longer validates. */
export const STALE_WORKSPACE = {
  ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
  "pages/about.md": ABOUT_MARKDOWN,
  "pages/rates.md": "---\ntitle: Rates\npath: rates\n---\n\nStale.\n",
};


/**
 * Fails exactly the document a page left on an obsolete contract would fail,
 * identified by its converted text so the selected page is unaffected.
 */
export function staleDocumentContent(marker = "Stale.") {
  return contentStub({
    errors: (document_) =>
      document_?.content?.[0]?.content?.[0]?.text === marker
        ? [{ code: "content.attr_unsupported", path: "/content/0", message: "the component field was removed" }]
        : [],
  });
}


export function aboutLiveRoutes() {
  return pushRoutes({ live: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: "About us" })] });
}


// ---------------------------------------------------------------------------
// TR00893 — every authored content type, not only free-form pages
// ---------------------------------------------------------------------------

export const TYPED_PLACE_ID = "0198a3f2-7c4e-4a10-9b2d-3f6e5d4c3b2a";

export const TYPED_COVER_ID = "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1";

export const TYPED_ALBUM_IMAGE_ID = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1";

export const TYPED_SOURCES = {
  "pages/story.md": "---\ntitle: The story\npath: blog/story\ntemplate: article\ndisplayDate: 2019-02-03\n"
    + "coverImage: media/cover.jpg\n---\n\nOnce upon a time.\n\n![Cover](media/cover.jpg)\n",
  "pages/lemon-bars.md":
    "---\ntitle: Lemon bars\npath: recipes/lemon-bars\ntemplate: recipe\nservings: 16\n---\n\nTart.\n\n"
    + "## Ingredients\n\n- 4 eggs\n\n## Instructions\n\n1. Bake.\n",
  "pages/trip.md":
    "---\ntitle: The trip\npath: albums/trip\ntemplate: album\n---\n\n## Images\n\n![Sunrise](media/one.jpg)\n",
  "pages/cafe.md":
    `---\ntitle: Cafe\npath: reviews/cafe\ntemplate: place-review\nplaceId: ${TYPED_PLACE_ID}\nrating: will-return\n---\n\nGreat.\n`,
};

export const TYPED_MEDIA_MANIFEST = {
  mediaManifestVersion: 2,
  siteId: SITE_ID,
  media: {
    "media/cover.jpg": { imageId: TYPED_COVER_ID, width: 1600, height: 900, alt: "Cover" },
    "media/one.jpg": { imageId: TYPED_ALBUM_IMAGE_ID, width: 1200, height: 800, alt: "One" },
  },
};


export function typedCreateRoutes(live = []) {
  let created = 0;
  return [
    { method: "GET", pattern: PAGES_LIST, reply: { pages: live, nextPageToken: "" } },
    {
      method: "POST",
      pattern: PAGES_COLLECTION,
      reply: (call) => {
        created += 1;
        return draftSummary(`5555555${created}-5555-4555-8555-555555555555`, call.body.path, {
          templateType: call.body.template.templateType,
          ...(call.body.authoredTags === undefined ? {} : { authoredTagRevision: NEW_ARTICLE_TAG_REVISION }),
        });
      },
    },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
  ];
}


// ── Display author (TR01402) ─────────────────────────────────────────────

// JANE is declared further down this file, so the listing spells its own author out.
export const DISPLAY_AUTHORS = {
  authors: [
    { handle: "jane-doe", displayName: "Jane Doe", hasEmail: true },
    { handle: "mary-poe", displayName: "Mary Poe", hasEmail: false },
  ],
  members: [],
};


/** A site holding one article, whose display author the tests move the way the app would. */
export function displayAuthorSite(state) {
  const summary = (overrides = {}) => pageSummary({
    pageId: STORY_PAGE_ID,
    path: "blog/story",
    title: "Story",
    templateType: "TEMPLATE_TYPE_ARTICLE",
    authorRef: state.authorRef,
    authorDisplayName: state.authorDisplayName,
    displayAuthor: state.displayAuthor,
    // Left out when the test never sets it, the way an older Taproot omits the field (TR01465).
    omitStructuredDataPerson: state.omitStructuredDataPerson,
    ...overrides,
  });
  const store = (body) => {
    if (body.displayAuthor !== undefined) state.displayAuthor = body.displayAuthor;
    if (body.omitStructuredDataPerson !== undefined) state.omitStructuredDataPerson = body.omitStructuredDataPerson;
  };
  return [
    authorsRoute(DISPLAY_AUTHORS),
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: () => ({ pages: state.created === false ? [] : [summary()], nextPageToken: "" }),
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: () => ({
        pageId: STORY_PAGE_ID,
        title: "Story",
        path: "blog/story",
        bodyRevision: `v2:${(state.revisionMark ?? "a").repeat(64)}`,
        displayAuthor: state.displayAuthor,
        omitStructuredDataPerson: state.omitStructuredDataPerson,
        template: { templateType: "TEMPLATE_TYPE_ARTICLE", articleData: { body: paragraphDocument(state.text ?? "Once.") } },
      }),
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    {
      method: "POST",
      pattern: PAGES_COLLECTION,
      reply: (call) => {
        state.created = true;
        store(call.body);
        return draftSummary(STORY_PAGE_ID, call.body.path, { templateType: "TEMPLATE_TYPE_ARTICLE", displayAuthor: state.displayAuthor, omitStructuredDataPerson: state.omitStructuredDataPerson });
      },
    },
    {
      method: "PATCH",
      pattern: PAGE_BY_ID,
      reply: (call) => {
        store(call.body);
        return draftSummary(STORY_PAGE_ID, call.body.path, { templateType: "TEMPLATE_TYPE_ARTICLE", displayAuthor: state.displayAuthor, omitStructuredDataPerson: state.omitStructuredDataPerson });
      },
    },
  ];
}


export const displayAuthorSource = (line, body = "Once.") =>
  `---\ntitle: Story\npath: blog/story\ntemplate: article\n${line}---\n\n${body}\n`;


export const articleEndRevision = (mark) => `v2:${mark.repeat(64)}`;


export function articleEndSite(state) {
  const details = {
    pageId: STORY_PAGE_ID,
    title: "Story",
    path: "blog/story",
    templateType: "TEMPLATE_TYPE_ARTICLE",
  };
  const values = () => ({
    bodyRevision: articleEndRevision(state.mark),
    ...(state.legacy ? {} : { suppressArticleEnd: state.suppressed }),
  });
  const write = ({ body }) => {
    state.created = true;
    if (body.suppressArticleEnd !== undefined) state.suppressed = body.suppressArticleEnd;
    else if (state.concurrentOptOut) state.suppressed = true;
    state.mark = state.mark === "a" ? "b" : "c";
    return draftSummary(STORY_PAGE_ID, details.path, { ...details, ...values() });
  };
  return [
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: () => state.legacy
      ? jsonResponse({}, 404)
      : { authoredTagWritesEnabled: false, authoredTagWritesPermitted: false, articleEndOptOutWritesEnabled: true } },
    { method: "GET", pattern: PAGES_LIST, reply: () => ({ pages: [
      ...(state.withHome ? [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" })] : []),
      ...(state.created ? [pageSummary({ ...details, ...values() })] : []),
    ] }) },
    { method: "GET", pattern: PAGE_BY_ID, reply: () => ({
      ...details, ...values(),
      authoredTagSnapshot: { revision: SAVED_ARTICLE_TAG_REVISION, entries: [] },
      template: { templateType: details.templateType, articleData: { body: paragraphDocument("Once.") } },
    }) },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: { sitePublishingPreferences: {} } },
    { method: "POST", pattern: ARTICLE_END_CREATE, reply: (call) => state.createRefusal ?? write(call) },
    { method: "POST", pattern: PAGES_COLLECTION, reply: write },
    { method: "PATCH", pattern: ARTICLE_END_UPDATE, reply: (call) => state.updateRefusal ?? (state.staleWrite
      ? jsonResponse(violation("ExpectedBodyRevision"), 400)
      : write(call)) },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: write },
  ];
}


export async function pulledArticleEndEdit(site) {
  const workspace = await fixture(site);
  const settings = themeWorkspace();
  const styles = settings["settings/taproot-styles.json"].settings;
  const publishing = settings["settings/site-publishing-preferences.json"].settings;
  const presentation = presentationReply({
    styleSettings: { ...styles, lightTheme: encodeTheme(styles.lightTheme), darkTheme: encodeTheme(styles.darkTheme) },
    brandSettings: settings["settings/brand.json"].settings,
    headerSettings: settings["settings/site-header.json"].settings,
    publishing,
    footerSettings: publishing.footerSettings,
  });
  const state = { created: true, suppressed: false, mark: "a" };
  const wire = api([
    ...articleEndSite(state),
    { method: "GET", pattern: PRESENTATION, reply: presentation },
  ]);
  const pulled = await cliRun(workspace, ["pull"], wire);
  assert.equal(pulled.exitCode, 0, pulled.stderr);
  const { file, baseline } = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.equal(baseline.articleEnd, true);
  assert.equal(baseline.revision, articleEndRevision("a"));
  const document = await readWorkspaceJson(workspace, file);
  document.articleEnd = false;
  await writeWorkspaceJson(workspace.workspaceDir, file, document);
  return { workspace, wire, state, file };
}


// `pull` records a free-form page under the `.pm.json` it wrote. The documented
// way to switch that page to Markdown is to delete the file and author a `.md`
// beside it — after which the manifest entry is reachable by pageId and by
// nothing else.
export const REPLACED_FILE_WORKSPACE = {
  ".taproot-site-manifest.json": manifestFixture([{
    pageId: ABOUT_PAGE_ID,
    resourceId: resourceIdFor(ABOUT_PAGE_ID),
    path: "about",
    title: "About",
    description: "Who we are.",
    status: "PAGE_STATUS_PUBLISHED",
    templateType: "TEMPLATE_TYPE_FREE_FORM",
    file: "pages/about.pm.json",
  }]),
};


// ---------------------------------------------------------------------------
// nav push
// ---------------------------------------------------------------------------

// `SaveSiteNavigation` parses `id` and `resourceId` as GUIDs, so the fixtures
// carry real UUID shapes rather than readable stand-ins — a readable id would
// be refused by the server with an unclassified 400 naming nothing.
export const NAV_ROOT = navId(1);

export const NAV_PAGE_CHILD = navId(2);

export const NAV_LINK_CHILD = navId(3);

export const NAV_BROWSER_ONLY = navId(4);


export const NAV_TREE = [
  {
    id: NAV_ROOT,
    kind: "NAV_ITEM_KIND_GROUP_HEADER",
    title: "Company",
    children: [
      { id: NAV_PAGE_CHILD, kind: "NAV_ITEM_KIND_PAGE", title: "Home", resourceId: resourceIdFor(HOME_PAGE_ID) },
      {
        id: NAV_LINK_CHILD,
        kind: "NAV_ITEM_KIND_EXTERNAL_URL",
        title: "Blog",
        externalUrl: "https://example.com/blog",
      },
    ],
  },
];


// `nav push` checks PAGE targets against the live page list before it replaces
// anything, so every nav fixture that reaches the wire needs one.
export const NAV_PAGES_ROUTE = {
  method: "GET",
  pattern: PAGES_LIST,
  reply: {
    pages: [pageSummary({ pageId: HOME_PAGE_ID, path: "" }), pageSummary({ pageId: STORY_PAGE_ID, path: "story" })],
    nextPageToken: "",
  },
};


export const NAVIGATION_REVISION_AFTER_SAVE = "f".repeat(64);


/** The tree as the API's JSON transcoding prints it: every proto3 default is present. */
export function withPrintedNavigationDefaults(items) {
  return items.map((item) => ({
    id: item.id,
    kind: item.kind,
    title: item.title,
    resourceId: item.resourceId ?? "",
    externalUrl: item.externalUrl ?? "",
    ...(item.position === undefined ? {} : { position: item.position }),
    ...(item.appearance === undefined ? {} : { appearance: item.appearance }),
    children: withPrintedNavigationDefaults(item.children ?? []),
  }));
}


// ---------------------------------------------------------------------------
// marketing pull / marketing push / link build (TR01301)
// ---------------------------------------------------------------------------

export const MARKETING_CAMPAIGN_ID = "bbbb2222-cccc-4222-8222-dddd22222222";


export function wireCampaign(overrides = {}) {
  return {
    id: MARKETING_CAMPAIGN_ID,
    key: "spring-26",
    name: "Spring launch",
    state: "SITE_CAMPAIGN_STATE_LIVE",
    createdAt: "2026-02-01T10:00:00Z",
    ...overrides,
  };
}


// ---------------------------------------------------------------------------
// redirects pull / redirects push (TR00702)
// ---------------------------------------------------------------------------

/** A pulled workspace's manifest once the redirect baseline exists. */
export function redirectsManifest(revision = REDIRECT_REVISION, entries = 0) {
  return manifestFixture([], { redirects: { file: "redirects.json", revision, entries } });
}


export function redirectsDocument(entries, revision = REDIRECT_REVISION) {
  return { siteId: SITE_ID, revision, entries };
}


export function uploadRoutes({ duplicate = false, uploadId = IMAGE_ID, states = ["IMAGE_PROCESSING_STATE_COMPLETE"] } = {}) {
  let read = 0;
  return [
    {
      method: "POST",
      pattern: REQUEST_UPLOAD,
      reply: (call) => (duplicate
        ? {
          isDuplicate: true,
          image: {
            imageId: IMAGE_ID,
            url: "https://cdn.example.test/hero.webp",
            responsiveUrls: [{ minWidth: 640, url: "https://cdn.example.test/hero-640.webp" }],
            width: 1200,
            height: 800,
            processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
          },
        }
        : {
          presignedUrl: PRESIGNED_URL,
          uploadId,
          isDuplicate: false,
          requiredHeaders: {
            "Content-Type": call.body.contentType,
            "Content-Length": String(call.body.fileSize),
            "x-amz-meta-original-filename": call.body.fileName,
          },
        }),
    },
    { method: "PUT", pattern: PRESIGNED_PUT, reply: () => new Response(null, { status: 200 }) },
    {
      method: "POST",
      pattern: CONFIRM_UPLOAD,
      reply: {
        image: {
          imageId: IMAGE_ID,
          width: 1200,
          height: 800,
          processingState: "IMAGE_PROCESSING_STATE_PENDING",
        },
      },
    },
    {
      method: "GET",
      pattern: SITE_IMAGES,
      reply: () => {
        const state = states[Math.min(read, states.length - 1)];
        read += 1;
        return {
          images: [{
            image: {
              imageId: IMAGE_ID,
              url: "https://cdn.example.test/hero.webp",
              responsiveUrls: [{ minWidth: 640, url: "https://cdn.example.test/hero-640.webp" }],
              width: 1200,
              height: 800,
              uploadedName: "hero.png",
            },
            processingState: state,
          }],
          nextPageToken: "",
          totalImages: 1,
          processingImages: state === "IMAGE_PROCESSING_STATE_COMPLETE" ? 0 : 1,
        };
      },
    },
  ];
}


// ---------------------------------------------------------------------------
// media upload: video
// ---------------------------------------------------------------------------

export const VIDEO_ID = "7c5e2b1a-9d3f-4a68-b0c4-1e2f3a4b5c6d";

export const OTHER_VIDEO_ID = "0a1b2c3d-0a1b-4c3d-8a1b-0a1b2c3d4e5f";


// Real, small H.264 files (no audio) written once with mediabunny from a sample: an MP4
// with its index first, the same file with its index last, and a MOV. Taproot does not
// encode, so these are what the CLI reads, remuxes and declares.
export const videoFixture = (name) => readFileSync(new URL(`../test/fixtures/video/${name}`, import.meta.url));

export const FASTSTART = videoFixture("faststart.mp4");

export const INDEX_AT_END = videoFixture("index-at-end.mp4");

export const QUICKTIME = videoFixture("quick.mov");

export const HEVC_REFUSAL = "This video uses HEVC (H.265). Export it as H.264 and upload again.";


/** The index (`moov`) before the media data (`mdat`) among a file's top-level boxes. */
export function indexComesFirstIn(bytes) {
  let offset = 0;
  while (offset + 8 <= bytes.byteLength) {
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    if (type === "moov") return true;
    if (type === "mdat") return false;
    offset += bytes.readUInt32BE(offset);
  }
  return false;
}


/** An EBML header declaring `docType`, enough for the container sniffer. */
export function ebml(docType, size = 1024) {
  const bytes = Buffer.alloc(size, 0x11);
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, docType.length + 0x80]).copy(bytes, 0);
  bytes.write(docType, 8, "ascii");
  return bytes;
}


/** Bytes that carry an MP4 `ftyp` brand and nothing a reader can use. */
export function unreadableMp4(size = 512) {
  const bytes = Buffer.alloc(size, 0x5a);
  bytes.writeUInt32BE(24, 0);
  bytes.write("ftyp", 4, "ascii");
  bytes.write("isom", 8, "ascii");
  return bytes;
}


export const confirmedVideo = (id = VIDEO_ID) => ({
  videoId: id,
  title: "tour",
  caption: "",
  fileName: "tour.mp4",
  bytes: String(FASTSTART.byteLength),
  durationMs: 1000,
  width: 1280,
  height: 720,
  sourceUrl: `https://video.example.test/site/${id}/video.mp4`,
});


export function videoUploadRoutes() {
  return [
    {
      method: "POST",
      pattern: REQUEST_VIDEO_UPLOAD,
      reply: (call) => ({
        presignedUrl: PRESIGNED_URL,
        uploadId: VIDEO_ID,
        requiredHeaders: {
          "Content-Type": call.body.contentType,
          "Content-Length": String(call.body.sizeBytes),
          "If-None-Match": "*",
        },
      }),
    },
    { method: "PUT", pattern: PRESIGNED_PUT, reply: () => new Response(null, { status: 200 }) },
    { method: "POST", pattern: CONFIRM_VIDEO_UPLOAD, reply: () => confirmedVideo() },
    { method: "GET", pattern: SITE_VIDEOS, reply: { videos: [confirmedVideo()], nextPageToken: "" } },
  ];
}


// ---------------------------------------------------------------------------
// pages push: a page that places a video
// ---------------------------------------------------------------------------

export function videoPage(videoId) {
  return {
    ...PUSH_WORKSPACE,
    "pages/about.md": "---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\nHello.\n\n"
      + `\`\`\`component:video\n${JSON.stringify({ videoId })}\n\`\`\`\n`,
  };
}


export function videoLibraryRoute(videos) {
  return { method: "GET", pattern: SITE_VIDEOS, reply: { videos, nextPageToken: "" } };
}


// ---------------------------------------------------------------------------
// pages push and pull: a page that places a form (TR01216)
// ---------------------------------------------------------------------------

export const CONTACT_FORM_ID = "0b5c6f7e-0000-4000-8000-000000000001";

export const ARCHIVED_FORM_ID = "0b5c6f7e-0000-4000-8000-000000000002";


export function siteForm(id, key, status = "SITE_FORM_STATUS_ACTIVE") {
  return { id, key, name: `The ${key} form`, sink: "SITE_FORM_SINK_NONE", retentionDays: 365, status, currentVersion: 1 };
}


export function formsRoute(forms = [siteForm(CONTACT_FORM_ID, "contact"), siteForm(ARCHIVED_FORM_ID, "old", "SITE_FORM_STATUS_ARCHIVED")]) {
  return { method: "GET", pattern: SITE_FORMS, reply: { forms } };
}


export function formPage(formKey, layout) {
  return {
    ...PUSH_WORKSPACE,
    "pages/about.md": "---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\nHello.\n\n"
      + `\`\`\`component:form\n${JSON.stringify({ formKey, layout })}\n\`\`\`\n`,
  };
}


export function formBodyPage(pageId, formId, layout) {
  return {
    ...freeFormPageDetail(pageId, "x"),
    template: {
      templateType: "TEMPLATE_TYPE_FREE_FORM",
      templateVersion: "1.0",
      freeFormData: {
        body: {
          type: "doc",
          content: [{
            type: "componentBlock",
            attrs: { componentType: "form", componentData: JSON.stringify({ formId, layout }) },
          }],
        },
      },
    },
  };
}


export const REUSABLE_ARTICLE = "---\ntitle: Reusable blocks\npath: reusable\ntemplate: article\n---\n\nIntro.\n\n"
  + '~~~component:cta\n{"reusableKey":"welcome"}\n~~~\n\n~~~component:form\n{"reusableKey":"signup"}\n~~~\n';

export const REUSABLE_CATALOG = {
  placementWritesEnabled: true,
  definitions: { rows: [
    { key: "welcome", label: "Welcome", cta: { heading: "Welcome" } },
    { key: "signup", label: "Signup", form: { formId: CONTACT_FORM_ID, layout: "compact" } },
  ] },
  forms: { rows: [
    { key: "contact", formId: CONTACT_FORM_ID, name: "Contact", version: 3, archived: false, compactEligible: false },
  ] },
};


// ---------------------------------------------------------------------------
// pages push: a video embed with no poster gets the provider's thumbnail
// ---------------------------------------------------------------------------

export const EMBED_FENCE = (data) => `\`\`\`component:video-embed\n${JSON.stringify(data)}\n\`\`\`\n`;


export function embedPage(...fences) {
  return {
    ...PUSH_WORKSPACE,
    "pages/about.md": "---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\nHello.\n\n" + fences.join("\n"),
  };
}


export function importedPosterImage() {
  return {
    imageId: IMAGE_ID,
    url: "https://img.example/poster-low.webp",
    responsiveUrls: [{ minWidth: 640, url: "https://img.example/poster-640.webp" }],
    width: 1280,
    height: 720,
    uploadedName: "youtube dQw4w9WgXcQ poster",
    processingState: "IMAGE_PROCESSING_STATE_PENDING",
  };
}


export function importPosterRoute(reply = () => ({ imageId: IMAGE_ID, width: 1280, height: 720, image: importedPosterImage() })) {
  return { method: "POST", pattern: IMPORT_VIDEO_EMBED_POSTER, reply };
}


/**
 * The listing the CLI polls for the copied image's processing state, one state per read.
 * An embed poster is owned media: the server's library never lists it, so only a read that
 * names the image's id returns it, as the real listing does.
 */
export function posterLibraryRoute(states = ["IMAGE_PROCESSING_STATE_COMPLETE"]) {
  let read = 0;
  return {
    method: "GET",
    pattern: SITE_IMAGES,
    reply: (call) => {
      if (!call.query.getAll("imageIds").includes(IMAGE_ID)) {
        return { images: [], nextPageToken: "", totalImages: 0, processingImages: 0 };
      }
      const state = states[Math.min(read, states.length - 1)];
      read += 1;
      return {
        images: [{ image: importedPosterImage(), processingState: state }],
        nextPageToken: "",
        totalImages: 1,
        processingImages: state === "IMAGE_PROCESSING_STATE_COMPLETE" ? 0 : 1,
      };
    },
  };
}


export const sentEmbeds = (wire) =>
  wire.matching("POST", PAGES_COLLECTION)[0].body.template.freeFormData.body.content
    .filter((node) => node.type === "componentBlock")
    .map((node) => JSON.parse(node.attrs.componentData));


// ---------------------------------------------------------------------------
// deploy
// ---------------------------------------------------------------------------

export const SERVED_CHECK_AGENT = "taproot-site/staging-served-check";

export const OLD_RELEASE = "11111111-1111-4111-8111-111111111111";

export const NEW_RELEASE = "22222222-2222-4222-8222-222222222222";


// What the Worker serves on a staged page: the review notice names the release the route points at.
export function stagedPageResponse(releaseId, status = releaseId === null ? 404 : 200) {
  const stamp = releaseId === null
    ? ""
    : ` data-review-identity="${JSON.stringify(["staging", releaseId]).replaceAll('"', "&quot;")}"`;
  return new Response(`<html><body data-site-id="x"><esp-root></esp-root><aside><details${stamp}></details></aside></body></html>`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}


export function deploymentRecord(overrides = {}) {
  return {
    id: DEPLOYMENT_ID,
    siteId: SITE_ID,
    environment: "DEPLOYMENT_ENVIRONMENT_STAGING",
    startedAt: "2026-08-20T00:00:00Z",
    pageCount: 1,
    ...overrides,
  };
}


export function deployRoutes({
  statuses = ["DEPLOYMENT_STATUS_COMPLETED"],
  // The pages the server says the deployment rendered; left out, as on a promotion.
  pagesGenerated,
  deployReply,
  readiness = {},
  stagingProbeResponse,
  stagingProbeError,
  // The release id each served-release read answers with, in order, the last one repeating; null is
  // a host that answers with a page carrying no release stamp (TR01236).
  servedReleases,
  // How many of the first handoff mints the API refuses for want of an acknowledged staging host.
  mintRefusals = 0,
  // When the staging deployment before this one completed, as the deployments list shows it (TR01236).
  // `null` is a site that has never completed one. The default is long settled against the fake clock.
  previousCompletedAt = new Date(1_700_000_000_000 - 600_000).toISOString(),
  // Another staging deployment is generating when this one is sent.
  pendingStagingDeployment = false,
  // Another terminal's staging deployment completed after the baseline listing, before this request.
  interveningStagingDeployment = false,
  // How many of the first handoff consumptions the staging host refuses, as a host with no route does.
  gateFailures = 0,
  // Called with the 1-based number of each handoff mint, so a test can burn wall-clock inside one.
  onMint,
} = {}) {
  let mints = 0;
  let recentListings = 0;
  let read = 0;
  let servedReads = 0;
  let refusals = mintRefusals;
  return [
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: {
        pages: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", status: "PAGE_STATUS_APPROVED" })],
        nextPageToken: "",
      },
    },
    {
      method: "POST",
      pattern: READINESS,
      reply: {
        state: "PAGE_PUBLISHING_READINESS_STATE_READY",
        navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] },
        approvedPageCount: 1,
        selectedPageCount: 1,
        hasCandidateChanges: true,
        blockers: [],
        ...readiness,
      },
    },
    {
      method: "POST",
      pattern: DEPLOY,
      reply: deployReply ?? ((call) => ({
        deployment: deploymentRecord({ environment: call.body.environment, status: undefined }),
      })),
    },
    {
      method: "GET",
      pattern: DEPLOYMENTS,
      reply: (call) => {
        // The served-release check reads the newest few deployments before it sends anything.
        if (["5", "20"].includes(call.query.get("pageSize"))) {
          recentListings += 1;
          if (interveningStagingDeployment && recentListings > 1) {
            return {
              deployments: [
                deploymentRecord({
                  id: "77777777-7777-4777-8777-777777777777",
                  status: "DEPLOYMENT_STATUS_COMPLETED",
                  completedAt: "2023-11-14T22:13:40Z",
                }),
                deploymentRecord({
                  id: "99999999-9999-4999-8999-999999999999",
                  status: "DEPLOYMENT_STATUS_COMPLETED",
                  completedAt: previousCompletedAt ?? "2023-11-14T22:03:20Z",
                }),
              ],
              nextPageToken: "",
            };
          }
          if (previousCompletedAt === null) return { deployments: [], nextPageToken: "" };
          return {
            deployments: [
              ...(pendingStagingDeployment
                ? [deploymentRecord({ id: "88888888-8888-4888-8888-888888888888", status: "DEPLOYMENT_STATUS_GENERATING" })]
                : []),
              deploymentRecord({
              id: "99999999-9999-4999-8999-999999999999",
              status: "DEPLOYMENT_STATUS_COMPLETED",
              completedAt: previousCompletedAt,
            })],
            nextPageToken: "",
          };
        }
        const value = statuses[Math.min(read, statuses.length - 1)];
        read += 1;
        return {
          deployments: [deploymentRecord({
            status: value,
            completedAt: value === "DEPLOYMENT_STATUS_COMPLETED" ? "2026-08-20T00:01:00Z" : "",
            ...(pagesGenerated === undefined ? {} : { pagesGenerated }),
          })],
          nextPageToken: "",
        };
      },
    },
    {
      method: "POST",
      pattern: STAGING_MINT,
      reply: () =>
        (onMint?.(++mints), refusals-- > 0)
          ? jsonResponse(violation("Host", "Staging preview is unavailable."), 400)
          : {
            siteId: SITE_ID,
            stagingUrl: `https://${STAGING_HOST}/`,
            url: STAGING_HANDOFF_URL,
            handoffExpiresAt: HANDOFF_EXPIRES_AT,
          },
    },
    {
      method: "GET",
      pattern: STAGING_PREVIEW_ROOT,
      reply: (call) => {
        if (stagingProbeError) throw stagingProbeError;
        if (call.query.has("__taproot_preview_handoff") && gateFailures-- > 0) {
          return new Response("Not found", { status: 404 });
        }
        if (servedReleases !== undefined && call.headers?.["user-agent"] === SERVED_CHECK_AGENT) {
          const releaseId = servedReleases[Math.min(servedReads++, servedReleases.length - 1)];
          return stagedPageResponse(releaseId);
        }
        if (stagingProbeResponse === undefined && call.headers?.["user-agent"] === "taproot-site/staging-redirect-release-check") {
          return stagedPageResponse(NEW_RELEASE);
        }
        return stagingProbeResponse ?? new Response("", {
          status: 302,
          headers: {
            location: call.query.has("__taproot_preview_handoff")
              ? `https://${STAGING_HOST}/?__taproot_preview_check=1`
              : `https://${STAGING_HOST}/`,
            ...(call.query.has("__taproot_preview_handoff")
              ? {
                "set-cookie": `__Host-taproot_staging_preview=${
                  "B".repeat(43)
                }; Path=/; Secure; HttpOnly; SameSite=Lax`,
              }
              : {}),
          },
        });
      },
    },
  ];
}


// ---------------------------------------------------------------------------
// deploy --staging: waiting until staging serves the new release (TR01236)
// ---------------------------------------------------------------------------

export async function stagingDeploy(site, routeOptions) {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  let burn = () => {};
  const wire = api(deployRoutes({ ...routeOptions, onMint: (number) => burn(number) }));
  const { invocation, progress, timing } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  burn = (number) => routeOptions?.burnOnMint?.(number, timing);
  const started = timing.now();
  const result = await deploy(invocation);
  const servedReads = () =>
    wire.matching("GET", STAGING_PREVIEW_ROOT).filter((call) => call.headers?.["user-agent"] === SERVED_CHECK_AGENT);
  return { result, progress, wire, elapsed: timing.now() - started, servedReads };
}


export const contentsRoute = {
  method: "GET", pattern: /\/deployments\/[^/]+\/contents$/u,
  reply: {
    deploymentId: DEPLOYMENT_ID, stagingDeploymentId: STAGING_DEPLOYMENT_ID, available: true,
    pages: [
      { path: "about", revision: "frozen", bodyRevision: `v2:${"a".repeat(64)}`, publishedVersion: 3 },
      { path: "old", removed: true },
    ],
    totalPages: 3, includeNavigation: true,
    selectedSettingsTypes: ["SETTING_TYPE_SITE_PUBLISHING_PREFERENCES"], nextPageToken: "cursor",
  },
};


export const STAGE_AGAIN_SENTENCE =
  "These changes came from a tool, a key or an integration, not from your own selection of pages, so Taproot cannot "
  + "repeat them. Your drafts and approved pages are untouched, so staging again loses nothing.";

export const UPDATE_REFUSAL_SENTENCE =
  "Your staged changes are being updated with an automatic change and will be ready to publish when that finishes.";

export const UPDATE_READINESS_SENTENCE =
  "Taproot is staging your changes again so they match your live site. They will be ready to publish when that finishes.";

export const STALE_STAGE_SENTENCE = "The selected staging output is no longer the acknowledged review target.";


export function promotionRefusal(description, reason, domain = "sites.taproot.io") {
  return jsonResponse({
    code: 3,
    message: "Bad request",
    details: [
      {
        "@type": "type.googleapis.com/google.rpc.BadRequest.FieldViolation",
        field: "StagingDeploymentId",
        description,
      },
      ...(reason === undefined ? [] : [{
        "@type": "type.googleapis.com/google.rpc.ErrorInfo",
        reason,
        domain,
        ...(reason === "STAGED_RELEASE_STAGE_AGAIN" ? { metadata: { stage_again_reason: "staged_by_tool" } } : {}),
      }]),
    ],
  }, 400);
}


// ---------------------------------------------------------------------------
// preview page
// ---------------------------------------------------------------------------

export function previewRecord(overrides = {}) {
  return {
    siteId: SITE_ID,
    pageId: ABOUT_PAGE_ID,
    snapshotId: SNAPSHOT_ID,
    status: "AUTHORING_PREVIEW_STATUS_READY",
    capturedAt: PREVIEW_CAPTURED_AT,
    expiresAt: PREVIEW_EXPIRES_AT,
    draftRevision: DRAFT_REVISION,
    failureCode: "",
    stagingHost: STAGING_HOST,
    ...overrides,
  };
}


export function previewRoutes({ statuses = ["AUTHORING_PREVIEW_STATUS_READY"], createReply, mintReply } = {}) {
  let read = 0;
  return [
    {
      method: "POST",
      pattern: PREVIEW_CREATE,
      reply: createReply ?? {
        preview: previewRecord({ status: "AUTHORING_PREVIEW_STATUS_QUEUED" }),
        storedPreviewCap: 10,
        storedPreviewCount: 1,
      },
    },
    {
      method: "GET",
      pattern: PREVIEW_STATUS,
      reply: () => previewRecord({ status: statuses[Math.min(read++, statuses.length - 1)] }),
    },
    {
      method: "POST",
      pattern: PREVIEW_MINT,
      reply: mintReply ?? {
        siteId: SITE_ID,
        pageId: ABOUT_PAGE_ID,
        snapshotId: SNAPSHOT_ID,
        url: HANDOFF_URL,
        handoffExpiresAt: HANDOFF_EXPIRES_AT,
        previewExpiresAt: PREVIEW_EXPIRES_AT,
        preview: previewRecord(),
      },
    },
  ];
}


// A three-page batch: each page has its own snapshot and handoff token, and a different frozen revision.
export const BATCH_PAGES = [
  { pageId: ABOUT_PAGE_ID, snapshotId: SNAPSHOT_ID, token: HANDOFF_TOKEN, path: "about", revision: undefined },
  {
    pageId: STORY_PAGE_ID,
    snapshotId: "99999999-9999-4999-8999-999999999999",
    token: "E".repeat(43),
    path: "story",
    revision: "approved",
  },
  {
    pageId: "44444444-4444-4444-8444-444444444444",
    snapshotId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    token: "I".repeat(43),
    path: "pricing",
    revision: "published",
  },
];


export function batchPreviewRoutes({ failRenderFor } = {}) {
  const pageOf = (call) => BATCH_PAGES.find((page) => call.pathname.includes(page.pageId));
  const record = (page, overrides = {}) => previewRecord({
    pageId: page.pageId,
    snapshotId: page.snapshotId,
    revision: page.revision,
    ...overrides,
  });
  let created = 0;
  return [
    {
      method: "POST",
      pattern: PREVIEW_CREATE,
      reply: (call) => {
        created += 1;
        return {
          preview: record(pageOf(call), { status: "AUTHORING_PREVIEW_STATUS_QUEUED" }),
          storedPreviewCap: 10,
          storedPreviewCount: created,
        };
      },
    },
    {
      method: "GET",
      pattern: PREVIEW_STATUS,
      reply: (call) => failRenderFor === pageOf(call).pageId
        ? record(pageOf(call), { status: "AUTHORING_PREVIEW_STATUS_FAILED", failureCode: "preview.render_failed" })
        : record(pageOf(call)),
    },
    {
      method: "POST",
      pattern: PREVIEW_MINT,
      reply: (call) => {
        const page = pageOf(call);
        return {
          siteId: SITE_ID,
          pageId: page.pageId,
          snapshotId: page.snapshotId,
          url: `https://${STAGING_HOST}/_taproot/preview/pages/${page.pageId}/${page.snapshotId}?handoff=${page.token}`,
          handoffExpiresAt: HANDOFF_EXPIRES_AT,
          previewExpiresAt: PREVIEW_EXPIRES_AT,
          preview: record(page),
        };
      },
    },
  ];
}


export function batchWorkspace(site) {
  return fixture(site, {
    ".taproot-site-manifest.json": manifestFixture(
      BATCH_PAGES.map((page) => ({ pageId: page.pageId, path: page.path, title: page.path, file: `pages/${page.path}.md` })),
    ),
  });
}


/** The order the fake site saw: create, status and mint calls, by kind. */
export function previewCallKinds(wire) {
  return wire.calls.map((call) => {
    if (call.method === "POST" && PREVIEW_CREATE.test(call.pathname)) return "create";
    if (call.method === "POST" && PREVIEW_MINT.test(call.pathname)) return "mint";
    return call.method === "GET" && PREVIEW_STATUS.test(call.pathname) ? "status" : "other";
  });
}


// ---------------------------------------------------------------------------
// status
// ---------------------------------------------------------------------------

export function storedHealthReport(overrides = {}) {
  return {
    status: "complete",
    deploymentId: DEPLOYMENT_ID,
    outputReleaseId: SNAPSHOT_ID,
    inputHash: "a".repeat(64),
    checkedAt: "2026-11-04T12:00:00.000Z",
    ruleVersion: "2",
    coverage: ["metadata", "links", "deployment_form_guards", "deployment_image_guards", "image_defaults"],
    assessedPageCount: 1,
    environment: "production",
    ...overrides,
  };
}


// ---------------------------------------------------------------------------
// The staged Site Health report in deploy --staging and status (TR01363)
// ---------------------------------------------------------------------------

export const HEALTH_PAGE_FILE = "pages/about.md";


export function healthWorkspaceFiles() {
  return {
    ".taproot-site-manifest.json": manifestFixture([{
      pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: HEALTH_PAGE_FILE,
    }]),
    [HEALTH_PAGE_FILE]: "---\ntitle: About\npath: about\n---\n![Bird in flight](media/bird.png)\n",
    ".taproot-site-media.json": {
      mediaManifestVersion: 2, siteId: SITE_ID,
      media: { "media/bird.png": { imageId: IMAGE_ID, width: 10, height: 10 } },
    },
  };
}


export const healthPageFinding = (overrides = {}) => ({
  ruleId: "seo.description_missing", severity: "SITE_FINDING_SEVERITY_WARNING", pageId: ABOUT_PAGE_ID,
  pageTitle: "About", pagePath: "about", subject: "", ...overrides,
});

export const healthImageFinding = (imageId = IMAGE_ID, overrides = {}) => ({
  imageId, name: "bird.png", previewUrl: "",
  affectedPages: [{ pageId: ABOUT_PAGE_ID, resourceId: resourceIdFor(ABOUT_PAGE_ID), title: "About", path: "about" }], ...overrides,
});

export const withHealthTotals = (value) => ({
  ...value,
  warningCount: (value.findings ?? []).length + (value.images ?? []).length,
  pageCount: new Set((value.findings ?? []).map((finding) => finding.pageId)).size,
});

export const denied = () => jsonResponse({ code: 7, message: "denied" }, 403);


/**
 * The health read by deployment id (production when none is sent) and the batched image read, so a test says
 * what each release stored. A reply may be a `Response` for a failure.
 */
export function healthRoutes({ production, staged, imageRevisions = { [IMAGE_ID]: "2" } }) {
  return [
    {
      method: "GET",
      pattern: SITE_HEALTH,
      reply: (call) => {
        const id = call.query.get("deploymentId");
        const value = id === null ? production : typeof staged === "function" ? staged(id) : staged;
        return typeof value === "function" ? value() : value ?? { status: "not_checked" };
      },
    },
    {
      method: "GET",
      pattern: SITE_IMAGES,
      reply: (call) => ({
        images: call.query.getAll("imageIds").filter((id) => Object.hasOwn(imageRevisions, id)).map((imageId) => ({
          image: {
            imageId, siteId: SITE_ID, ownershipScope: "IMAGE_OWNERSHIP_SCOPE_SITE", uploadedName: "bird.png",
            width: 10, height: 10, defaultDescription: "", descriptionRevision: imageRevisions[imageId],
            url: "https://static.test/bird.webp", responsiveUrls: [], processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
          },
        })),
      }),
    },
  ];
}


export const healthReads = (wire) => wire.matching("GET", SITE_HEALTH).map((call) => call.query.get("deploymentId") ?? "production");


export async function runVerb(handler, workspace, wire, extra) {
  const verb = handler === health ? "health" : "status";
  return await handler(invoke(workspace, wire, { verb, ...extra }).invocation);
}


/** The session the verb would open, with its health reads failing in a way that is not the CLI's own error type. */
export async function sessionWithBrokenHealth(workspace, wire, extra) {
  const { invocation, progress } = invoke(workspace, wire, extra);
  const session = await openSession(invocation);
  const client = new Proxy(session.client, {
    get(target, property) {
      if (property === "request") {
        return async (requestPath, options) => {
          if (/\/health(?:\?|$)/u.test(requestPath)) throw new TypeError("unexpected failure with a private detail");
          return await target.request(requestPath, options);
        };
      }
      const value = target[property];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { invocation: { ...invocation, resolvedSession: { ...session, client } }, progress };
}


// ---------------------------------------------------------------------------
// The pre-staging image description check: validate --site and pages push (TR01371)
// ---------------------------------------------------------------------------

export const crabId = (index) => `${String(index).padStart(8, "0")}-0000-4000-8000-00000000c0de`;

export const IMAGE_RULE = "a11y.image_default_missing";


/** A site library entry the by-ids read returns: `defaultDescription` is "", null, absent, or a text. */
export function libraryImage(imageId, { defaultDescription = "", descriptionRevision = "5" } = {}) {
  return {
    image: {
      imageId, siteId: SITE_ID, ownershipScope: "IMAGE_OWNERSHIP_SCOPE_SITE", uploadedName: `crab-${imageId.slice(0, 8)}.png`,
      width: 10, height: 10, defaultDescription, descriptionRevision,
      url: "https://static.test/crab.webp", responsiveUrls: [], processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
    },
  };
}


/** The by-ids image read: images not in `library` are not returned, and `failFirst` refuses that many batches. */
export function imageReadRoute(library, { failFirst = 0, failStatus = 403 } = {}) {
  let batches = 0;
  return {
    method: "GET",
    pattern: SITE_IMAGES,
    reply: (call) => {
      batches += 1;
      if (batches <= failFirst) return jsonResponse({ code: failStatus === 401 ? 16 : 7, message: "refused" }, failStatus);
      return {
        images: call.query.getAll("imageIds").filter((id) => Object.hasOwn(library, id)).map((id) => libraryImage(id, library[id])),
      };
    },
  };
}


/**
 * The by-ids read and the description write of one site library, stateful: a write updates the library, so a later
 * read sees it, and it refuses a moved revision or an existing default the way the server does. `failWrite` may
 * answer a write itself; `routes.writes` lists every write that reached the server.
 */
export function imageLibraryRoutes(library, { failWrite, failReads } = {}) {
  const writes = [];
  const routes = [
    imageReadRoute(library, failReads),
    {
      method: "PATCH",
      pattern: IMAGE_DESCRIPTION,
      reply: (call) => {
        const imageId = call.pathname.split("/").at(-2);
        const index = writes.push({ imageId, body: call.body }) - 1;
        const refusal = failWrite?.(index, imageId, call.body);
        if (refusal !== undefined) return refusal;
        const current = library[imageId];
        if (current === undefined) return jsonResponse({ code: 5, message: "Image not found." }, 404);
        const revision = current.descriptionRevision ?? "5";
        if (revision !== call.body.expectedRevision) return jsonResponse(violation("ExpectedRevision"), 400);
        if (call.body.onlyIfMissing && typeof current.defaultDescription === "string" && current.defaultDescription !== "") {
          return jsonResponse(violation("OnlyIfMissing"), 400);
        }
        library[imageId] = { ...current, defaultDescription: call.body.defaultDescription, descriptionRevision: String(Number(revision) + 1) };
        return libraryImage(imageId, library[imageId]);
      },
    },
  ];
  routes.writes = writes;
  return routes;
}


export function crabMedia(count) {
  return {
    mediaManifestVersion: 2,
    siteId: SITE_ID,
    media: Object.fromEntries(Array.from({ length: count }, (_, index) => [
      `media/crab-${index + 1}.png`,
      { imageId: crabId(index + 1), src: "", urls: [], width: 10, height: 10 },
    ])),
  };
}


export const PLAIN_ABOUT = "---\ntitle: About us\npath: about\n---\n\nPlain.\n";


/** A pulled workspace whose Markdown page places `count` crab images with alt text, as the Happy Crab review did. */
export function crabWorkspace(count = 9, { alt = (index) => `Crab dish ${index}`, files = {} } = {}) {
  const body = Array.from({ length: count }, (_, index) => `![${alt(index + 1)}](media/crab-${index + 1}.png)`).join("\n\n");
  return wholeWorkspace({
    files: {
      ".taproot-site-media.json": crabMedia(count),
      "pages/about.md": PLAIN_ABOUT,
      "pages/crab.md": `---\ntitle: Happy Crab\npath: happy-crab\ndescription: A place review of a crab shack with a long and useful description.\n---\n\n# Happy Crab\n\n${body}\n`,
      ...files,
    },
  });
}


export const undescribed = (count) => Object.fromEntries(Array.from({ length: count }, (_, index) => [crabId(index + 1), {}]));


/** runCli over a pulled workspace by configuration, the site answering `routes`, with GITHUB_OUTPUT and the clock injectable. */
export function runSite(site, arguments_, routes, { environment = {}, content = REAL_CONTENT } = {}) {
  const wire = routes === undefined ? undefined : api(routes);
  const candidate = arguments_.slice(0, 2).join(" ");
  const verb = Object.hasOwn(VERB_CAPABILITIES, candidate) ? candidate : arguments_[0];
  let stdout = "";
  let stderr = "";
  return runCli({
    arguments_,
    environment: { TAPROOT_SITE_KEY: TOKEN, XDG_CONFIG_HOME: site.configHome, ...environment },
    cwd: site.project,
    stdout: { write: (chunk) => (stdout += chunk) },
    stderr: { write: (chunk) => (stderr += chunk) },
    handlers: Object.fromEntries(Object.entries(VERB_HANDLERS).map(([name, handler]) => [
      name,
      (invocation) => handler({ ...invocation, content }),
    ])),
    fetch: wire === undefined
      ? async () => assert.fail("an offline run made a request")
      : capabilityGatedFetch(verb, wire.fetch),
  }).then((exitCode) => ({ exitCode, result: JSON.parse(stdout), stdout, stderr, wire }));
}


/**
 * A whole-workspace real push whose base result is exactly 2 KiB under the output bound, found by measuring (see the
 * recipe in TR01371's plan). With `describe`, the push also carries --describe-missing-images, so the result holds the
 * real `describedImages` at its bounds as well as the precheck block.
 */
export async function pushSizeCase(site, { describe = false } = {}) {
  const target = LIMITS.githubOutputBytes - 2048;
  const TUNE_ID = "99999999-1111-4111-8111-999999999999";
  const withoutBlock = (result) => {
    const copy = structuredClone(result);
    delete copy.siteHealthPrecheck;
    delete copy.describedImages;
    return Buffer.byteLength(JSON.stringify(copy), "utf8");
  };
  // A whole-workspace real push, filling only the lists such a push reports: `pages.items`, the stale generated
  // sources, the autolink and description warnings, and the created pages with no author. The tuning page is an
  // updated page outside the warning and author lists, and sorts first (a digit sorts before any letter) so `pages.items` keeps it.
  const build = async (count, extra = 0) => {
    const files = { ".taproot-site-media.json": crabMedia(count * 2), "pages/about.md": PLAIN_ABOUT };
    const tuneFile = `pages/0${"t".repeat(10 + extra)}.md`;
    files[tuneFile] = "---\ntitle: The page that tunes the size\npath: tune\ndescription: A complete description of the page that tunes the size of the result.\n---\n\n# Tuning\n";
    for (let index = 1; index <= count; index += 1) {
      files[`pages/c-${String(index).padStart(3, "0")}-${"x".repeat(60)}.md`] =
        `---\ntitle: Crab ${index}\npath: c${index}\ndescription: ${"d".repeat(170)}\n---\n\n[example.com](http://example.com)\n\n`
        + `![Alt a](media/crab-${index * 2 - 1}.png)\n\n![Alt b](media/crab-${index * 2}.png)\n`
        // With the flag, the second image's placements disagree, so it is skipped and stays an undescribed finding.
        + (describe ? `\n![Other b](media/crab-${index * 2}.png)\n` : "");
    }
    const retired = Array.from({ length: 60 }, (_, index) => ({
      file: `pages/stale/s-${String(index).padStart(2, "0")}-${"s".repeat(100)}.pm.json`,
      path: `retired-${String(index).padStart(2, "0")}`,
    }));
    for (const entry of retired) files[entry.file] = {};
    const base = wholeWorkspace({ files });
    base[".taproot-site-manifest.json"] = {
      ...base[".taproot-site-manifest.json"],
      pages: [
        ...base[".taproot-site-manifest.json"].pages,
        {
          workspaceMode: "editable", pageId: TUNE_ID, resourceId: resourceIdFor(TUNE_ID), path: "tune", title: "The page that tunes the size",
          description: "A complete description of the page that tunes the size of the result.", status: "PAGE_STATUS_PUBLISHED",
          templateType: "TEMPLATE_TYPE_FREE_FORM", file: tuneFile, sourceFormat: "markdown",
        },
      ],
      retiredGeneratedSources: retired,
    };
    const workspace = await fixture(site, base);
    let created = 0;
    const routes = [
      {
        method: "GET",
        pattern: PAGES_LIST,
        reply: () => ({
          pages: [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" }), pageSummary({ pageId: TUNE_ID, path: "tune", title: "The page that tunes the size" })],
          nextPageToken: "",
        }),
      },
      {
        method: "POST",
        pattern: PAGES_COLLECTION,
        reply: (call) => {
          created += 1;
          return draftSummary(`${String(created).padStart(8, "0")}-2222-4222-8222-222222222222`, call.body.path);
        },
      },
      { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
      ...(describe ? imageLibraryRoutes(undescribed(count * 2)) : [imageReadRoute(undescribed(count * 2))]),
    ];
    return await runSite(workspace, ["pages", "push", ...(describe ? ["--describe-missing-images"] : [])], routes);
  };
  // Adjust the page count by what one `pages.items` entry costs until the base is within one entry of the target,
  // then take up the rest in the tuning page's file name.
  // 152 is where the search below settles today, so a run measures twice instead of climbing from 70 (about nine
  // full pushes). The search still corrects the count if the result's shape changes.
  let count = 152;
  let run = await build(count);
  assert.equal(run.exitCode, 0, run.stderr);
  const entry = Math.ceil(Buffer.byteLength(JSON.stringify(run.result.pages.items), "utf8") / run.result.pages.items.length);
  for (let attempt = 0; attempt < 14; attempt += 1) {
    const deficit = target - withoutBlock(run.result);
    if (deficit >= 0 && deficit < entry) break;
    // The warning lists are already full, so each page adds one `pages.items` entry. Step by most of the estimate,
    // so a page count that would overfill the items list is not jumped to.
    count += deficit > 0 ? Math.max(1, Math.floor((deficit / entry) * 0.8)) : Math.floor(deficit / entry) - 1;
    run = await build(count);
    assert.equal(run.exitCode, 0, run.stderr);
  }
  assert.equal(Object.hasOwn(run.result.pages, "itemsTruncated"), false, "the items list must keep every entry for the tuning to land");
  const tuned = await build(count, target - withoutBlock(run.result));
  assert.equal(tuned.exitCode, 0, tuned.stderr);
  assert.equal(Object.hasOwn(tuned.result.pages, "itemsTruncated"), false);
  assert.equal(tuned.result.pages.items[0].action, "updated");
  assert.equal(withoutBlock(tuned.result), target);
  assert.ok(Buffer.byteLength(tuned.stdout, "utf8") <= LIMITS.githubOutputBytes);
  return { result: tuned.result, count };
}


// ---------------------------------------------------------------------------
// Cross-cutting
// ---------------------------------------------------------------------------

export const OTHER_SITE_ID = "bbbb2222-cccc-4222-8222-dddd22222222";


export const OUTSIDE_MARKER = "content-that-lives-outside-the-workspace";


// A workspace is a checked-out tree, so a symlink inside it arrives with the
// checkout — nobody has to race anything. `resolveWorkspacePath` is lexical and
// `O_NOFOLLOW` guards only a path's final component, so before the directory
// chain was inspected a single `pages -> ../outside` was enough to make
// `pages push` publish out-of-tree documents and `media upload` upload
// out-of-tree files, with no positional argument and no unusual invocation.
export async function plantedWorkspace(site) {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "media/real.png": png(10, 10),
  });
  const outside = path.join(workspace.project, "outside");
  await mkdir(path.join(outside, "nested"), { recursive: true });
  await writeFile(
    path.join(outside, "escape.md"),
    `---\ntitle: Escaped\npath: escaped\n---\n\n${OUTSIDE_MARKER}\n`,
  );
  await writeFile(path.join(outside, "nested", "escape.png"), png(64, 64));
  // `pages` is not a directory at all; `media/link` is a directory-shaped door
  // out of the tree.
  await symlink(path.join("..", "outside"), path.join(workspace.workspaceDir, "pages"));
  await symlink(path.join("..", "..", "outside"), path.join(workspace.workspaceDir, "media", "link"));
  return workspace;
}


export function completeWorkspace() {
  const files = {
    ...themeWorkspace(),
    ...PUSH_WORKSPACE,
    "nav.json": { siteId: SITE_ID, navItems: NAV_TREE },
    "redirects.json": { siteId: SITE_ID, revision: REDIRECT_REVISION, entries: [] },
    "media/hero.png": png(20, 10),
  };
  // PUSH_WORKSPACE's manifest replaces themeWorkspace's, so re-point its
  // footer baseline at the footer document this workspace actually contains —
  // the same file/manifest agreement a real pull writes.
  files[".taproot-site-manifest.json"] = {
    ...files[".taproot-site-manifest.json"],
    redirects: { file: "redirects.json", revision: REDIRECT_REVISION, entries: 0 },
    footer: footerManifestEntry(
      files["settings/site-publishing-preferences.json"].settings.footerSettings,
    ),
    presentation: presentationManifestEntry(PRESENTATION_REVISION),
  };
  return files;
}


export const VERB_CASES = [
  { name: "pull", run: pull, extra: {} },
  { name: "pages push", run: pagesPush, extra: () => ({ content: contentStub().module }) },
  { name: "nav push", run: navPush, extra: {} },
  { name: "redirects pull", run: redirectsPull, extra: {} },
  { name: "redirects push", run: redirectsPush, extra: {} },
  { name: "theme push", run: themePush, extra: {} },
  { name: "footer push", run: footerPush, extra: {} },
  { name: "media upload", run: mediaUpload, extra: {} },
  { name: "approve", run: approve, extra: {} },
  { name: "deploy", run: deploy, extra: { deployTarget: "staging" } },
  { name: "preview page", run: previewPage, extra: { pageId: ABOUT_PAGE_ID } },
  { name: "status", run: status, extra: {} },
];


// The device code redeems a credential and the minted key *is* the credential,
// so both join the credential, the presigned capability, and page contents in
// the set of values that must never reach stdout, stderr, or GITHUB_OUTPUT —
// for `login` itself, and for every verb that runs alongside a stored one.
export const LOGIN_DEVICE_CODE = "E".repeat(43);

export const LOGIN_RAW_KEY = "tr_live_login_minted_secret_that_must_never_be_logged";

export const LOGIN_USER_CODE = "BCDF-2345";

export const LOGIN_KEY_ID = "dddd4444-eeee-4444-8444-ffff44444444";

export const LOGIN_ACCOUNT_ID = "eeee5555-ffff-4555-8555-aaaa55555555";

export const CLI_AUTHORIZATION_START = /^\/api\/v1\/site-authoring\/cli-authorizations$/u;

export const CLI_AUTHORIZATION_CLAIM = /^\/api\/v1\/site-authoring\/cli-authorizations\/claim$/u;


export function phasedDeployments(steps) {
  // Each poll reads the next step; the last one repeats.
  let read = 0;
  return {
    method: "GET",
    pattern: DEPLOYMENTS,
    reply: () => {
      const step = steps[Math.min(read, steps.length - 1)];
      read += 1;
      return {
        deployments: [deploymentRecord({
          status: step.status,
          errorMessage: step.errorMessage,
          completedAt: step.status === "DEPLOYMENT_STATUS_COMPLETED" ? "2026-08-20T00:01:00Z" : "",
          phaseHistory: {
            phases: [{ enteredAt: "2026-09-08T00:00:00Z" }, ...step.phases.map(([status, enteredAt]) => ({
              status,
              enteredAt,
            }))],
          },
        })],
        nextPageToken: "",
      };
    },
  };
}


export const GENERATING = ["DEPLOYMENT_STATUS_GENERATING", "2026-09-08T00:00:01Z"];

export const DEPLOYING = ["DEPLOYMENT_STATUS_DEPLOYING", "2026-09-08T00:00:05Z"];

export const COMPLETED = ["DEPLOYMENT_STATUS_COMPLETED", "2026-09-08T00:00:09Z"];


// ── The Docs-presentation surface (TR00790) ──────────────────────────────────
//
// A managed Docs site takes the design verbs and nothing else: its pages,
// navigation, and redirects come from the artifact the Docs shell renders. The
// configuration `use` writes records that, and every site verb reads it before
// touching the wire.

export function docsSettingsRoutes() {
  return [{
    method: "GET",
    pattern: SETTINGS,
    reply: (call) => {
      if (call.pathname.endsWith("SETTING_TYPE_SITE_HEADER")) {
        return { settingsType: "SETTING_TYPE_SITE_HEADER", headerSettings: { headerLayout: "centered-brand" } };
      }
      if (call.pathname.endsWith("SETTING_TYPE_TAPROOT_STYLES")) {
        return { styleSettings: { lightLogoId: IMAGE_ID } };
      }
      if (call.pathname.endsWith("SETTING_TYPE_SITE_PUBLISHING_PREFERENCES")) {
        return { sitePublishingPreferences: { footerSettings: authorableFooter() } };
      }
      return {};
    },
  }];
}


// ── delivery check (TR00824) ───────────────────────────────────────────────

export const PUBLIC_ORIGIN = "https://www.example.com";

export const RUNTIME_ENTRY = /\/taproot\/5\.0\.63\/taproot-shared-runtime-abc\.esm\.js$/u;


// An unpinned page declares a bootstrap that names no runtime version or entry.
export function deliveredHtml(links = [], { pinned = true } = {}) {
  const bootstrap = JSON.stringify(pinned
    ? {
      version: "5.0.63",
      entry: "/taproot/5.0.63/taproot-shared-runtime-abc.esm.js",
      capabilities: {},
      siteBundleUrl: "/public/main.root-abc.js",
      runtimeCapabilities: [],
    }
    : {
      siteBundleUrl: "/public/main.root-abc.js",
      runtimeCapabilities: [],
    });
  return `<!doctype html><html><head><link rel="icon" href="/favicon.ico"><script type="application/json" id="taproot-runtime-bootstrap">${bootstrap}</script></head><body><esp-root>${
    links.map((href) => `<a href="${href}">x</a>`).join("")
  }</esp-root></body></html>`;
}


export function deliveryRoutes({ pinned = true, environment = "DEPLOYMENT_ENVIRONMENT_PRODUCTION", completed = true } = {}) {
  const html = (body) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  const asset = (type, body = "x") => new Response(body, { status: 200, headers: { "content-type": type } });
  return [
    {
      method: "GET",
      pattern: DEPLOYMENTS,
      reply: {
        deployments: completed
          ? [deploymentRecord({ environment, status: "DEPLOYMENT_STATUS_COMPLETED", completedAt: "2026-08-20T00:01:00Z" })]
          : [deploymentRecord({ environment, status: "DEPLOYMENT_STATUS_FAILED" })],
        nextPageToken: "",
      },
    },
    { method: "GET", pattern: RUNTIME_ENTRY, reply: () => asset("text/javascript", "export {};") },
    { method: "GET", pattern: /^\/public\/main\.root-abc\.js$/u, reply: () => asset("text/javascript", "export {};") },
    { method: "GET", pattern: /^\/favicon\.ico$/u, reply: () => asset("image/x-icon") },
    { method: "GET", pattern: /^\/about\/$/u, reply: () => html(deliveredHtml(["/"], { pinned })) },
    { method: "GET", pattern: /^\/$/u, reply: () => html(deliveredHtml(["/about/"], { pinned })) },
  ];
}


// TR01420: delivery routes come from linked pages, which carry a resource id and a published or approved status.
export const linkedPage = (entry) => ({ resourceId: entry.pageId, status: "PAGE_STATUS_PUBLISHED", ...entry });


export const DELIVERY_OPTIONS = Object.freeze({ verb: "delivery check", deployTarget: "production", deliveryUrl: `${PUBLIC_ORIGIN}/`, browser: false });


export function stagingReviewStatus(hasStagedRelease = true) {
  return {
    method: "GET",
    pattern: STAGING_PREVIEW_STATUS,
    reply: { siteId: SITE_ID, ready: true, stagingUrl: `https://${STAGING_HOST}/`, hasStagedRelease },
  };
}


export const REVIEW_ACKNOWLEDGED_DEPLOYMENT_ID = "2d8a3f6c-4b1e-4c57-9a02-7e6f1b9d0c11";


/** The staging status a review reads, with the fields the site's pointer projection adds (TR01485 F11). */
export function stagingReviewStatusWith(fields) {
  const base = stagingReviewStatus();
  return { ...base, reply: { ...base.reply, ...fields } };
}


export const stagingMintRoute = () => ({
  method: "POST",
  pattern: STAGING_MINT,
  reply: { siteId: SITE_ID, stagingUrl: `https://${STAGING_HOST}/`, url: STAGING_HANDOFF_URL, handoffExpiresAt: HANDOFF_EXPIRES_AT },
});


// The fake clock starts at 1_700_000_000_000 ms (2023-11-14T22:13:20.000Z) and the ceiling is 120 seconds.
export const REVIEW_CLOCK_MILLISECONDS = 1_700_000_000_000;

export const secondsBeforeReviewClock = (seconds) => new Date(REVIEW_CLOCK_MILLISECONDS - seconds * 1000).toISOString();

export const RECENT_ACKNOWLEDGEMENT = secondsBeforeReviewClock(30);


/** A mint reply that lands on the path the request named, the way the server builds it. */
export function mintReplyForPath() {
  return (call) => {
    const sent = call.body?.returnPath ?? "/";
    const base = `https://${STAGING_HOST}`;
    const query = sent.includes("?") ? `${sent}&` : `${sent}?`;
    return jsonResponse({
      siteId: SITE_ID,
      stagingUrl: `${base}/`,
      url: `${base}${query}__taproot_preview_handoff=${HANDOFF_TOKEN}`,
      handoffExpiresAt: HANDOFF_EXPIRES_AT,
    });
  };
}


// ---------------------------------------------------------------------------
// Whole-workspace checks: validate on a pulled workspace, pages push
// --dry-run, plan and apply (TR01002, TR00823)
// ---------------------------------------------------------------------------

export const HOME_ENTRY = Object.freeze({
  pageId: HOME_PAGE_ID,
  resourceId: resourceIdFor(HOME_PAGE_ID),
  path: "",
  title: "Home",
  description: "The front door.",
  status: "PAGE_STATUS_PUBLISHED",
  templateType: "TEMPLATE_TYPE_FREE_FORM",
  file: "pages/index.pm.json",
  sourceFormat: "prosemirror",
});


/** A complete pulled workspace: settings, navigation, a tracked home page, and a new page with new media. */
export const STUDIO_MEDIA_MANIFEST = Object.freeze({
  mediaManifestVersion: 2,
  siteId: SITE_ID,
  media: { "media/studio.png": { imageId: IMAGE_ID, contentHash: contentHashOf(png(1200, 800)), src: "", urls: [], width: 1200, height: 800 } },
});


export function contentHashOf(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}


export function wholeWorkspace({ navItems = [], files = {}, uploaded = false } = {}) {
  const theme = themeWorkspace();
  return {
    ...theme,
    ...(uploaded ? { ".taproot-site-media.json": STUDIO_MEDIA_MANIFEST } : {}),
    ".taproot-site-manifest.json": {
      ...theme[".taproot-site-manifest.json"],
      pages: [{ workspaceMode: "editable", ...HOME_ENTRY }],
    },
    "nav.json": { siteId: SITE_ID, navItems },
    "pages/index.pm.json": paragraphDocument("Welcome home."),
    "pages/about.md": "---\ntitle: About us\npath: about\n---\n\n![The studio](media/studio.png)\n",
    "media/studio.png": png(1200, 800),
    ...files,
  };
}


export const BROKEN_PAGES = Object.freeze({
  "pages/bad-path.md": "---\ntitle: Bad path\npath: Hello World\n---\n\nText.\n",
  "pages/missing-media.md": "---\ntitle: Missing\npath: missing\n---\n\n![Gone](media/gone.png)\n",
});


/** The site's side of a whole-workspace run, with pages that a create or update really changes. */
export function siteRoutes({
  live = [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" })],
  navItems = [],
  presentationSave = (call) => presentationSaveReply(call),
  site = { presentationRevision: PRESENTATION_REVISION },
  // The footer the workspace was pulled with, so its draft is current.
  footerSettings = themeWorkspace()["settings/site-publishing-preferences.json"].settings.footerSettings,
} = {}) {
  const pages = [...live];
  return [
    { method: "GET", pattern: PAGES_LIST, reply: () => ({ pages, nextPageToken: "" }) },
    {
      method: "POST",
      pattern: PAGES_COLLECTION,
      reply: (call) => {
        const summary = draftSummary(NEW_PAGE_ID, call.body.path);
        pages.push(summary);
        return summary;
      },
    },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: () => presentationReply({ revision: site.presentationRevision, footerSettings }),
    },
    { method: "POST", pattern: PRESENTATION, reply: presentationSave },
    { method: "POST", pattern: FOOTER_SETTINGS, reply: (call) => ({ footerSettings: call.body.footerSettings }) },
    { method: "GET", pattern: NAVIGATION, reply: { navItems } },
    { method: "PUT", pattern: NAVIGATION, reply: (call) => ({ navItems: call.body.navItems }) },
    ...uploadRoutes(),
  ];
}


export function cliRun(site, arguments_, wire, content = REAL_CONTENT, validateDependencies) {
  let stdout = "";
  let stderr = "";
  return runCli({
    arguments_: ["--config", site.configPath, ...arguments_],
    environment: { TAPROOT_SITE_KEY: TOKEN, XDG_CONFIG_HOME: site.configHome },
    cwd: site.project,
    stdout: { write: (chunk) => (stdout += chunk) },
    stderr: { write: (chunk) => (stderr += chunk) },
    handlers: Object.fromEntries(Object.entries(VERB_HANDLERS).map(([name, handler]) => [
      name,
      (invocation) => handler({ ...invocation, content }, name === "validate" ? validateDependencies : undefined),
    ])),
    fetch: wire === undefined
      ? async () => assert.fail("an offline verb made a request")
      : capabilityGatedFetch(
        // The longest leading words that name a verb: "places category set" before "places".
        [3, 2].map((count) => arguments_.slice(0, count).join(" ")).find((name) => Object.hasOwn(VERB_CAPABILITIES, name))
          ?? arguments_[0],
        wire.fetch,
      ),
  }).then((exitCode) => ({ exitCode, result: JSON.parse(stdout), stderr }));
}


export function writes(wire) {
  return wire.calls.filter((call) => call.method !== "GET");
}


/** A pulled workspace that also tracks one generated folder index. */
export function workspaceWithGeneratedFolder(data) {
  const base = wholeWorkspace({ uploaded: true });
  const identity = { kind: "GENERATED_PAGE_KIND_FOLDER_INDEX" };
  return {
    ...base,
    ".taproot-site-manifest.json": {
      ...base[".taproot-site-manifest.json"],
      pages: [
        ...base[".taproot-site-manifest.json"].pages,
        {
          pageId: FOLDER_PAGE_ID,
          resourceId: resourceIdFor(FOLDER_PAGE_ID),
          path: "trails",
          title: "Trails",
          description: "y".repeat(400),
          status: "PAGE_STATUS_PUBLISHED",
          templateType: "TEMPLATE_TYPE_GENERATED",
          isGenerated: true,
          file: FOLDER_SOURCE,
          sourceFormat: "prosemirror",
          workspaceMode: "editable",
          generated: identity,
        },
      ],
    },
    [FOLDER_SOURCE]: {
      template: "generated",
      data: { ...identity, customTitle: "", breadcrumbTitle: "", customDescription: "", ...data },
    },
  };
}


export const WORKSPACE_CONTACT_FORM = Object.freeze({
  key: "contact",
  name: "Contact",
  sink: "none",
  retention_days: 365,
  definition: {
    fields: [
      { id: "name", type: "text", label: "Your name", required: true, max_length: 120 },
      { id: "email", type: "email", label: "Email", required: true },
    ],
  },
});


export function aboutPlacingForm(formKey) {
  return "---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\n# About us\n\n"
    + `\`\`\`component:form\n${JSON.stringify({ formKey })}\n\`\`\`\n`;
}



export const TAGGED_ARTICLE_FILE = "pages/tagged.pm.json";

export const TAGGED_ARTICLE_PATH = "tagged";

export const TAGGED_ARTICLE_BODY_REVISION = `v2:${"a".repeat(64)}`;

export const NEW_TAGGED_ARTICLE_BODY_REVISION = `v2:${"b".repeat(64)}`;

export const SAVED_ARTICLE_TAG_REVISION = `v1:${"c".repeat(64)}`;

export const NEW_ARTICLE_TAG_REVISION = `v1:${"d".repeat(64)}`;

export const TAGGED_ARTICLE_EXPECTATIONS = {
  expectedAuthoredTagRevision: SAVED_ARTICLE_TAG_REVISION,
  expectedBodyRevision: TAGGED_ARTICLE_BODY_REVISION,
};

export const ARTICLE_TAG_WRITES_ALLOWED = { authoredTagWritesEnabled: true, authoredTagWritesPermitted: true };


export function articleWithTags(tags, text = "A trail through the forest.") {
  return {
    template: "article",
    ...(tags === undefined ? {} : { tags }),
    data: { body: paragraphDocument(text) },
  };
}


export async function taggedArticleFixture(site, { tags = ["Wildlife"], baselineSlugs = ["cafe", "trails"], missingBaseline = false } = {}) {
  const baselineDocument = articleWithTags(["Café", "Trails"]);
  const source = `${JSON.stringify(baselineDocument, undefined, 2)}\n`;
  const sourceHash = workspaceContentHash(source);
  const page = {
    ...draftSummary(STORY_PAGE_ID, TAGGED_ARTICLE_PATH, { title: "Tagged", templateType: "TEMPLATE_TYPE_ARTICLE" }),
    file: TAGGED_ARTICLE_FILE,
    sourceFormat: "prosemirror",
    workspaceMode: "editable",
  };
  const files = wholeWorkspace({ files: { [TAGGED_ARTICLE_FILE]: articleWithTags(tags) } });
  files[".taproot-site-manifest.json"].pages.push({
    ...page,
    baseline: {
      sourceHash,
      sourceBodyHash: workspacePageSourceBodyHash(baselineDocument),
      contentKey: pageContentKey(sourceHash, page),
      revision: TAGGED_ARTICLE_BODY_REVISION,
      ...(missingBaseline ? {} : { authoredTagRevision: SAVED_ARTICLE_TAG_REVISION, authoredTagSlugs: baselineSlugs }),
    },
  });
  const workspace = await fixture(site, files);
  const state = {
    capabilities: ARTICLE_TAG_WRITES_ALLOWED,
    bodyRevision: TAGGED_ARTICLE_BODY_REVISION,
    tagRevision: SAVED_ARTICLE_TAG_REVISION,
    entries: [{ id: "710c45d9-e69a-4a8b-bb24-fd9dc93ad615", name: "Trails", slug: "trails" }],
    receipt: NEW_ARTICLE_TAG_REVISION,
    refusal: undefined,
  };
  const wire = api([
    {
      method: "GET",
      pattern: TAG_CAPABILITIES_PATH,
      reply: () => state.capabilities ?? jsonResponse({}, 404),
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      expectQuery: { status: "PAGE_STATUS_DRAFT" },
      reply: () => ({
        pageId: STORY_PAGE_ID,
        status: "PAGE_STATUS_DRAFT",
        bodyRevision: state.bodyRevision,
        authoredTagSnapshot: { revision: state.tagRevision, entries: state.entries },
      }),
    },
    {
      method: "PATCH",
      pattern: new RegExp(`/pages/${STORY_PAGE_ID}$`, "u"),
      reply: (call) => {
        if (state.refusal !== undefined) return jsonResponse(violation(state.refusal), 400);
        state.bodyRevision = NEW_TAGGED_ARTICLE_BODY_REVISION;
        if (call.body.authoredTags !== undefined) state.tagRevision = NEW_ARTICLE_TAG_REVISION;
        return {
          ...page,
          bodyRevision: state.bodyRevision,
          ...(call.body.authoredTags === undefined ? {} : { authoredTagRevision: state.receipt }),
        };
      },
    },
    ...siteRoutes({
      live: [
        pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" }),
        { ...page, bodyRevision: TAGGED_ARTICLE_BODY_REVISION },
      ],
    }),
  ]);
  const push = () => cliRun(workspace, ["pages", "push", TAGGED_ARTICLE_PATH], wire);
  const storedBaseline = async () => (await readWorkspaceJson(workspace, ".taproot-site-manifest.json"))
    .pages.find((entry) => entry.pageId === STORY_PAGE_ID).baseline;
  return { workspace, state, wire, push, storedBaseline };
}


/**
 * Sends the workspace's presentation in a save whose answer is lost, and
 * returns what the site then holds: exactly the workspace's change set, one
 * revision on. The workspace keeps the pending record that save left.
 */
export async function committedLostSave(workspace) {
  let committed;
  const lostWire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => {
        committed = call.body;
        throw new Error("socket hang up");
      },
    },
  ]);
  await assert.rejects(themePush(invoke(workspace, lostWire, { verb: "theme push" }).invocation));
  const held = { siteId: SITE_ID, revision: NEXT_PRESENTATION_REVISION, sitePublishingPreferences: {} };
  for (const group of SETTINGS_GROUPS) held[group.responseProperty] ??= {};
  for (const write of committed.settings) {
    const group = SETTINGS_GROUPS.find((candidate) => candidate.settingsType === write.settingsType);
    // SetSetting carries every value as text; the read answers booleans as booleans.
    held[group.responseProperty][write.setting] = write.value === "true" || write.value === "false"
      ? write.value === "true"
      : write.value;
  }
  held.sitePublishingPreferences.footerSettings = {
    ...themeWorkspace()["settings/site-publishing-preferences.json"].settings.footerSettings,
    context: committed.footerContext,
    logoVariant: committed.footerLogoVariant,
  };
  return held;
}


export function routesHolding(held, options) {
  return siteRoutes(options)
    .map((route) => (route.method === "GET" && route.pattern === PRESENTATION ? { ...route, reply: held } : route));
}


/** A workspace whose footer links the about page and carries a feature image, both recorded by the pull. */
export function linkedFooterWorkspace({ liveAbout }) {
  const files = wholeWorkspace({ uploaded: true });
  const manifest = structuredClone(files[".taproot-site-manifest.json"]);
  manifest.pages.push({
    workspaceMode: "metadata-only",
    pageId: ABOUT_PAGE_ID,
    resourceId: resourceIdFor(ABOUT_PAGE_ID),
    path: "about-us",
    title: "About",
    status: "PAGE_STATUS_PUBLISHED",
    templateType: "TEMPLATE_TYPE_FREE_FORM",
  });
  const publishing = structuredClone(files["settings/site-publishing-preferences.json"]);
  const footerSettings = { ...authorableFooter(), light: publishing.settings.footerSettings.light, dark: publishing.settings.footerSettings.dark };
  publishing.settings.footerSettings = footerSettings;
  // Recorded as pulled, then edited, so the footer step would run.
  const pulled = { ...footerSettings, enabled: !footerSettings.enabled };
  manifest.footer = footerManifestEntry(pulled);
  const live = [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" })];
  if (liveAbout) live.push(pageSummary({ pageId: ABOUT_PAGE_ID, path: "about-us" }));
  return {
    files: { ...files, ".taproot-site-manifest.json": manifest, "settings/site-publishing-preferences.json": publishing },
    featureImageId: footerSettings.featureImage.imageId,
    live,
    pulled,
  };
}


export function heldImages(imageIds) {
  return {
    method: "GET",
    pattern: SITE_IMAGES,
    reply: (call) => ({
      images: call.query.getAll("imageIds").filter((imageId) => imageIds.includes(imageId))
        .map((imageId) => ({ image: { imageId }, processingState: "IMAGE_PROCESSING_STATE_COMPLETE" })),
      nextPageToken: "",
    }),
  };
}


// ── Page authors (TR01196) ───────────────────────────────────────────────

export const JANE = { handle: "jane-doe", displayName: "Jane Doe", hasEmail: true };

export const OWNER_MEMBER = { email: "owner@example.com", displayName: "Olivia Owner" };


export function authorsRoute(listing = { authors: [JANE], members: [OWNER_MEMBER] }) {
  return { method: "GET", pattern: AUTHORS, reply: () => listing };
}


// ── Site author byline link and image (TR01401) ──────────────────────────

export const ABOUT_RESOURCE_ID = resourceIdFor(ABOUT_PAGE_ID);

export const OTHER_RESOURCE_ID = resourceIdFor(STORY_PAGE_ID);

export const BYLINE_WORKSPACE = {
  ".taproot-site-manifest.json": manifestFixture([
    { pageId: ABOUT_PAGE_ID, resourceId: ABOUT_RESOURCE_ID, path: "about", title: "About" },
    { pageId: HOME_PAGE_ID, resourceId: resourceIdFor(HOME_PAGE_ID), path: "", title: "Home" },
  ]),
  ".taproot-site-media.json": {
    mediaManifestVersion: 2,
    siteId: SITE_ID,
    media: { "media/jane.jpg": { imageId: IMAGE_ID } },
  },
};


/** A site that stores what a create or update sends, the way the real one does. */
export function authorsSite(initial = []) {
  const listing = { authors: [...initial], members: [OWNER_MEMBER] };
  return {
    listing,
    routes: [
      authorsRoute(listing),
      {
        method: "POST",
        pattern: AUTHORS,
        reply: (call) => {
          const { email, ...rest } = call.body;
          listing.authors.push({ ...rest, hasEmail: email !== undefined });
          return listing.authors.at(-1);
        },
      },
      {
        method: "PATCH",
        pattern: AUTHOR_BY_HANDLE,
        reply: (call) => {
          const handle = decodeURIComponent(call.pathname.split("/").at(-1));
          const held = listing.authors.find((author) => author.handle === handle);
          if (held === undefined) return jsonResponse({ code: 5, message: "Site author not found." }, 404);
          for (const key of ["displayName", "linkPageResourceId", "linkUrl", "imageId"]) {
            if (call.body[key] === undefined) continue;
            if (call.body[key] === "") delete held[key];
            else held[key] = call.body[key];
          }
          if (call.body.email !== undefined) held.hasEmail = call.body.email !== "";
          // The wrapper's presence replaces the list and an empty list clears it (TR01465).
          if (call.body.sameAs !== undefined) held.sameAs = call.body.sameAs.urls;
          return held;
        },
      },
    ],
  };
}



export const LEGAL_SOURCE = "pages/terms.pm.json";

export const legalDocument = (text = "Terms") => ({ template: "legal", data: {
  documentKey: "terms", documentRole: "other_notice", summaryOfChanges: "", material: false,
  body: paragraphDocument(text),
} });


export const PRIVATE_FACTS = {
  factsVersion: 1, factsHash: `sha256:${"a".repeat(64)}`, productionAvailable: true,
  siteLicense: { tier: "grow", basicAnalytics: true, advancedAnalytics: true, newsletter: false, unlimitedEntitlementOverride: true },
  newsletterSignupEnabled: false,
  facts: [
    { key: "features.index-now", value: "disabled", detail: "IndexNow is off." },
    { key: "delivery.operational-logs", value: "retention-unknown", detail: "Log retention is unknown." },
    { key: "delivery.hosting", value: "provider", detail: "Test hosting practice." },
  ],
};


export function legalRoutes(state) {
  const summary = () => pageSummary({ pageId: LEGAL_PAGE_ID, path: state.path ?? "terms", title: "Terms",
    templateType: "TEMPLATE_TYPE_LEGAL", hasDraft: true, status: "PAGE_STATUS_DRAFT", bodyRevision: state.revision });
  return [
    { method: "GET", pattern: PAGES_LIST, reply: () => ({ pages: state.exists === false ? [] : [summary()], nextPageToken: "" }) },
    { method: "GET", pattern: PAGE_BY_ID, reply: () => ({ ...summary(), template: {
      templateType: "TEMPLATE_TYPE_LEGAL", legalDocumentData: { ...state.document.data, version: "1" },
    } }) },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => {
      state.document = { template: "legal", data: call.body.template.legalDocumentData };
      return summary();
    } },
    { method: "POST", pattern: PAGES_COLLECTION, reply: (call) => {
      state.exists = true; state.document = { template: "legal", data: call.body.template.legalDocumentData };
      return summary();
    } },
  ];
}


export async function legalPush(workspace, wire, grant, extra = {}) {
  const invocation = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT, ...extra }).invocation;
  const session = await openSession(invocation);
  return pagesPush({ ...invocation, resolvedSession: { ...session, legalDrafts: grant } });
}


export function failureCodes(error) {
  return [error?.code, ...(error?.problems ?? []).map((problem) => problem.code)];
}


/** New markdown pages at the given paths, and routes that create them under their own ids, in the order sent. */
export function newPagesFixture(paths) {
  const files = { ...PUSH_WORKSPACE };
  for (const [index, pagePath] of paths.entries()) {
    files[`pages/new-${index}.md`] = `---\ntitle: New ${index}\npath: ${pagePath}\ndescription: Page ${index}\n---\n\nHello.\n`;
  }
  const state = { created: [], refuse: undefined };
  const idOf = (pagePath) => `bbbbbbbb-0000-4000-8000-${String(paths.indexOf(pagePath)).padStart(12, "0")}`;
  const routes = [
    { method: "GET", pattern: PAGES_LIST, reply: () => ({
      pages: [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" }), ...state.created.map((pagePath) => draftSummary(idOf(pagePath), pagePath))],
      nextPageToken: "",
    }) },
    { method: "POST", pattern: PAGES_COLLECTION, reply: (call) => {
      if (call.body.path === state.refuse) return jsonResponse(violation("path", "refused"), 400);
      state.created.push(call.body.path);
      return draftSummary(idOf(call.body.path), call.body.path);
    } },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
  ];
  return { files, routes, state };
}


export async function legalApprovalFixture(site, { ordinary = true, legalHasDraft = true } = {}) {
  const entries = [
    ...(ordinary ? [{ pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md" }] : []),
    { pageId: LEGAL_PAGE_ID, path: "terms", title: "Terms", file: LEGAL_SOURCE, templateType: "TEMPLATE_TYPE_LEGAL", hasDraft: legalHasDraft },
  ];
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture(entries) });
  const pages = [
    ...(ordinary ? [pageSummary({ pageId: ABOUT_PAGE_ID, hasDraft: true })] : []),
    pageSummary({ pageId: LEGAL_PAGE_ID, path: "terms", hasDraft: legalHasDraft, templateType: "TEMPLATE_TYPE_LEGAL" }),
  ];
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages, nextPageToken: "" } },
    { method: "POST", pattern: PUBLISH_DRAFTS, reply: (call) => ({ pages: call.body.pageIds.map((pageId) =>
      pageSummary({ pageId, status: "PAGE_STATUS_APPROVED", hasDraft: false })) }) },
  ]);
  return { workspace, wire };
}


// TR01427: Markdown problems carry their file line, and a free-form page reports every section problem.

export const FRONT_MATTER_FIVE = "---\ntitle: Notes\npath: notes\ndescription: Notes page\n---\n";

export const LINE_TWELVE_PAGE = `${FRONT_MATTER_FIVE}\nIntro paragraph.\n\nAnother.\n\nA line of text\nwith a [bad link](/x "titled") here.\n`;


export async function pageRuns(site, files, manifestPages = []) {
  const whole = wholeWorkspace({ uploaded: true, files });
  whole[".taproot-site-manifest.json"].pages.push(...manifestPages);
  const workspace = await fixture(site, whole);
  const validate = await runSite(workspace, ["validate"], undefined);
  const dry = await runSite(workspace, ["pages", "push", "--dry-run"], siteRoutes());
  const push = await runSite(workspace, ["pages", "push"], siteRoutes());
  return { workspace, runs: { validate, dry, push } };
}


// TR01426: context usage that names the pages and sections behind each count, and the pages it could not count.

export const plainSection = () => ({ type: "section", attrs: {}, content: [{ type: "paragraph", content: [{ type: "text", text: "Plain" }] }] });

export const USAGE_ABOUT = '---\ntitle: About us\npath: about\n---\n\n:::section {"context":"highlight"}\nHi\n:::\n';

export const BAD_DECORATION_PAGE = {
  type: "doc",
  content: [{ type: "section", attrs: { decoration: { image: "x", repeat: "sideways" } }, content: [{ type: "paragraph" }] }],
};

export const USAGE_PAGE_ENTRY = (file, pagePath) => ({ file, title: pagePath, path: pagePath, workspaceMode: "editable" });


/** A workspace whose two colliding contexts raise context-scoped warnings, with extra page sources and manifest rows. */
export function usageWorkspace(files = {}, manifestPages = []) {
  const whole = wholeWorkspace({ uploaded: true, files });
  declareCollidingContexts(whole);
  whole[".taproot-site-manifest.json"].pages.push(...manifestPages);
  return whole;
}


export async function usageRuns(site, files, manifestPages) {
  const workspace = await fixture(site, usageWorkspace(files, manifestPages));
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const lines = [];
  const pushInvocation = invoke(workspace, wire, { verb: "theme push", dryRun: true });
  const pushed = await themePush({ ...pushInvocation.invocation, onProgress: (line) => lines.push(line) });
  const validated = await cliRun(workspace, ["validate"]);
  return { pushed, pushLines: lines, validated };
}


export const recordFor = (records, context) => records.find(({ warning }) => warning.includes(`contexts.${context}: `));


// ── Free-form display author and Person setting (TR01465) ────────────────

/**
 * One live free-form page whose display author and Person setting the test moves the way the app would. `legacy`
 * answers like a Taproot that does not report the Person setting: the site still holds it, but no read names it.
 */
export function personRoutes(state) {
  state.title ??= "About us";
  state.description ??= "Who we are";
  state.path ??= "about";
  state.body ??= paragraphDocument("Hello.");
  const person = () => state.legacy
    ? {}
    : { displayAuthor: state.displayAuthor ?? "", omitStructuredDataPerson: state.omitStructuredDataPerson ?? false };
  return [
    authorsRoute(DISPLAY_AUTHORS),
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: () => ({
        pages: [pageSummary({ pageId: ABOUT_PAGE_ID, bodyRevision: siteRevision(state), ...person() })],
        nextPageToken: "",
      }),
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: () => ({
        pageId: ABOUT_PAGE_ID,
        status: "PAGE_STATUS_PUBLISHED",
        title: state.title,
        shortDescription: state.description,
        bodyRevision: siteRevision(state),
        ...person(),
        template: {
          templateType: "TEMPLATE_TYPE_FREE_FORM",
          templateVersion: "1.0",
          freeFormData: { body: state.body },
        },
      }),
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    {
      method: "PATCH",
      pattern: PAGE_BY_ID,
      reply: (call) => {
        state.body = call.body.template.freeFormData.body;
        state.title = call.body.title;
        state.description = call.body.shortDescription;
        state.path = call.body.path;
        if (call.body.displayAuthor !== undefined) state.displayAuthor = call.body.displayAuthor;
        if (call.body.omitStructuredDataPerson !== undefined) {
          state.omitStructuredDataPerson = call.body.omitStructuredDataPerson;
        }
        return draftSummary(call.body.pageId, call.body.path, { bodyRevision: siteRevision(state), ...person() });
      },
    },
  ];
}


/** Pulls the free-form page and returns readers for its manifest entry and the local edit of its body. */
export async function pulledPersonPage(site, state) {
  const workspace = await fixture(site);
  const wire = api(personRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const entry = async () => (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages
    .find((page) => page.pageId === ABOUT_PAGE_ID);
  const editBody = async (text) => {
    const file = (await entry()).file;
    const document_ = await readWorkspaceJson(workspace, file);
    document_.content[0].content[0].text = text;
    await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(`${JSON.stringify(document_)}\n`));
  };
  return { workspace, wire, entry, editBody };
}


export const metaSet = (workspace, wire, ...options) => cliRun(workspace, ["pages", "meta", "set", "about", ...options], wire);


// ── Site author profile links, the size bounds and the compatibility gate (TR01465) ──

export const LINKEDIN = "https://www.linkedin.com/in/jane-doe";

export const GITHUB = "https://github.com/jane-doe";


/** Stores a sign-in, so a run exchanges it and learns the release Taproot reports instead of using a site key. */
export async function signIn(workspace) {
  await saveCredential(
    { XDG_CONFIG_HOME: workspace.configHome },
    {
      apiOrigin: "https://app.taproot.test",
      accountId: "eeee5555-ffff-4555-8555-aaaa55555555",
      key: "tr_live_stored_sign_in_that_must_never_be_logged",
      keyId: "dddd4444-eeee-4444-8444-ffff44444444",
      keyPrefix: "tr_live_ab12cd34...",
    },
    { now: () => 1_700_000_000_000 },
  );
  return { environment: { XDG_CONFIG_HOME: workspace.configHome } };
}


/** The exchange, naming the latest CLI release Taproot reports, or none for a Taproot that predates the field. */
export function exchangeReporting(latestCliVersion, reported = {}) {
  return {
    method: "POST",
    pattern: TOKEN_EXCHANGE,
    reply: {
      rawKey: EXCHANGED_KEY,
      keyId: "cccc3333-dddd-4333-8333-eeee33333333",
      keyPrefix: "tr_live_ex99ab88...",
      siteId: SITE_ID,
      expiresAt: "2026-12-31T23:59:59.000Z",
      capabilities: [CAPABILITY_CONTENT, CAPABILITY_DESIGN, CAPABILITY_DEPLOYMENTS],
      ...(latestCliVersion === undefined ? {} : { latestCliVersion }),
      ...reported,
    },
  };
}


/** What a run sent to the site apart from the sign-in exchange: any of it is a write. */
export const sentToSite = (wire) => wire.calls.filter((call) => call.method !== "GET" && !TOKEN_EXCHANGE.test(call.pathname));


/** One site author whose byline link and profile links fill their bounds with multi-byte characters. */
export function wideAuthor(number) {
  const prefix = "https://example.com/";
  return {
    handle: `author-${String(number).padStart(3, "0")}`,
    displayName: `Author ${number}`,
    hasEmail: false,
    // 2048 characters: the longest byline link the site stores, and three UTF-8 bytes for every one after the host.
    linkUrl: `${prefix}${"語".repeat(2048 - prefix.length)}`,
    // 2048 bytes: the profile-link byte cap, in one address.
    sameAs: [`${prefix}${"語".repeat(675)}abc`],
  };
}


// ---------------------------------------------------------------------------
// The local certificate warning on status and deploy --staging (TR01477)
// ---------------------------------------------------------------------------

// A real loopback handshake checks whether the wildcard certificate covers the site ID host.
export const LOCAL_STAGING_HOST = `${SITE_ID}.ontaproot.test`;

export const LOCAL_CERTIFICATE_WARNING_CODE = "status.local_certificate_host";

export const PRODUCTION_API_BASE_URL = "https://app.taproot.io/api";


export let certificateFixtures;

export function certificates() {
  // The current setup adds the user-content wildcard to the development certificate.
  certificateFixtures ??= createCertificates({
    stackOnly: ["app.taproot.test", "authoring-preview.taproot.test"],
    covered: ["*.ontaproot.test"],
  });
  return certificateFixtures;
}


export async function certificateServer(testContext, label) {
  const server = await startTlsServer(certificates()[label]);
  testContext.after(() => server.stop());
  return server;
}


export function stagingStatusRoute(stagingUrl = `https://${LOCAL_STAGING_HOST}/`) {
  return { method: "GET", pattern: STAGING_PREVIEW_STATUS, reply: { siteId: SITE_ID, ready: true, stagingUrl } };
}


export function readyStatusRoutes(stagingUrl) {
  return [
    {
      method: "POST",
      pattern: READINESS,
      reply: {
        state: "PAGE_PUBLISHING_READINESS_STATE_READY",
        navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY" },
        blockers: [],
      },
    },
    stagingStatusRoute(stagingUrl),
    { method: "GET", pattern: DEPLOYMENTS, reply: { deployments: [] } },
  ];
}


export async function useProductionApi(workspace) {
  await writeFile(
    path.join(workspace.configHome, "taproot-site", "settings.json"),
    `${JSON.stringify({ schemaVersion: 1, apiBaseUrl: PRODUCTION_API_BASE_URL })}\n`,
  );
}


export function certificateWarningLines(progress) {
  return progress.filter((line) => line.startsWith("Warning: ") && line.includes(LOCAL_STAGING_HOST));
}


// ---------------------------------------------------------------------------
// Artwork library (TR01479)
// ---------------------------------------------------------------------------

export const ARTWORK_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M1 1L4 8" fill="none" stroke="#8c4" stroke-width="3"/></svg>';

export const ARTWORK_PNG_ID = "11111111-1111-4111-8111-111111111111";

export const ARTWORK_WEBP_ID = "22222222-2222-4222-8222-222222222222";

export const ARTWORK_PNG_BYTES = Buffer.from("png bytes, only hashed");

export const ARTWORK_WEBP_BYTES = Buffer.from("webp bytes, only hashed");

export const ARTWORK_STYLES_FILE = "settings/taproot-styles.json";


export function artworkUpload(imageId, bytes, contentType) {
  return { imageId, contentHash: contentHashOf(bytes), contentType };
}


/** The stored form of the SVG entry, as the site holds it after the CLI imports the file. */
export const ARTWORK_STORED_LIBRARY = Object.freeze({
  ornament: {
    svg: {
      viewBox: "0 0 24 24",
      paths: [{ d: "M1 1L4 8", fill: "none", stroke: "#8c4", strokeWidth: "3", strokeLinecap: "butt", strokeLinejoin: "miter", fillRule: "nonzero" }],
    },
  },
});


/** The artwork files, the upload records the CLI wrote for the two rasters, and a styles document that uses them. */
export function artworkFiles(style = {}, { uploaded = true } = {}) {
  return {
    [ARTWORK_STYLES_FILE]: themeWorkspace({ style })[ARTWORK_STYLES_FILE],
    "artwork/ornament.svg": ARTWORK_SVG,
    "artwork/paper.png": ARTWORK_PNG_BYTES,
    "artwork/grain.webp": ARTWORK_WEBP_BYTES,
    ".taproot-site-media.json": {
      ...STUDIO_MEDIA_MANIFEST,
      media: {
        ...STUDIO_MEDIA_MANIFEST.media,
        ...(uploaded
          ? {
            "artwork/paper.png": artworkUpload(ARTWORK_PNG_ID, ARTWORK_PNG_BYTES, "image/png"),
            "artwork/grain.webp": artworkUpload(ARTWORK_WEBP_ID, ARTWORK_WEBP_BYTES, "image/webp"),
          }
          : {}),
      },
    },
  };
}


/** A theme-only workspace: no pages, so a theme push needs nothing else. */
export const artworkWorkspace = (style, options) => ({ ...themeWorkspace(), ...artworkFiles(style, options) });


export const ARTWORK_FILES_LIBRARY = Object.freeze({
  ornament: { file: "artwork/ornament.svg" },
  paper: { file: "artwork/paper.png" },
  grain: { file: "artwork/grain.webp" },
});


/** The site's side of an artwork run: the presentation it holds, with whatever styles it has saved. */
export function artworkSiteRoutes(styleSettings = {}) {
  const footerSettings = themeWorkspace()["settings/site-publishing-preferences.json"].settings.footerSettings;
  return [
    { method: "GET", pattern: PRESENTATION, reply: () => presentationReply({ styleSettings, footerSettings }) },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call, { footerSettings }) },
  ];
}


export const artworkWrites = (wire) => wire.matching("POST", PRESENTATION).flatMap((call) => call.body.settings);


/** The stubbed site a pull reads: no pages, and a presentation whose styles hold the given stored artwork. */
export function artworkPullSite(storedLibrary, cornerArtwork = { art: "ornament" }, styleOverrides = {}) {
  const source = themeWorkspace();
  const styles = source[ARTWORK_STYLES_FILE].settings;
  return api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: presentationReply({
        styleSettings: {
          ...styles,
          lightTheme: encodeTheme(styles.lightTheme),
          darkTheme: encodeTheme(styles.darkTheme),
          artworkLibrary: JSON.stringify(storedLibrary),
          cornerArtwork: JSON.stringify(cornerArtwork),
          ...styleOverrides,
        },
        brandSettings: source["settings/brand.json"].settings,
        headerSettings: source["settings/site-header.json"].settings,
        publishing: source["settings/site-publishing-preferences.json"].settings,
        footerSettings: source["settings/site-publishing-preferences.json"].settings.footerSettings,
      }),
    },
  ]);
}


export const RETIRED_CORNER = Object.freeze({
  viewBox: "0 0 24 24",
  paths: [{ d: "M1 1L4 8", fill: "none", stroke: "#8c4", strokeWidth: "3", strokeLinecap: "butt", strokeLinejoin: "miter", fillRule: "nonzero" }],
});


// Footer artwork (TR01481): the layers ride the same presentation save as the other artwork slots.
export const FOOTER_LAYERS = Object.freeze([
  // Written in the canonical key order, so the text the push sends is the text here.
  { art: "ornament", fill: "--esp-color-border", height: { wide: 6, compact: 3 } },
  { art: "paper", height: { wide: 4 }, align: "end", repeat: "none" },
]);

export const FOOTER_LAYERS_TEXT = JSON.stringify(FOOTER_LAYERS);


/** An artwork workspace whose footer is on or off, since the inert-artwork note depends on it. */
export const footerArtworkWorkspace = (style, { footerEnabled = true } = {}) => ({
  ...themeWorkspace({ footerSettings: { enabled: footerEnabled } }),
  ...artworkFiles({ artworkLibrary: ARTWORK_FILES_LIBRARY, ...style }),
});


export const footerArtworkWrites = (wire) => artworkWrites(wire).filter((write) => write.setting === "footerArtwork");


export const WIDTH_PREFERENCES_FILE = "settings/site-publishing-preferences.json";


export function formWidthPresentation() {
  const files = themeWorkspace();
  const publishing = files[WIDTH_PREFERENCES_FILE].settings;
  const styles = files["settings/taproot-styles.json"].settings;
  return presentationReply({
    publishing,
    footerSettings: publishing.footerSettings,
    styleSettings: { ...styles, lightTheme: encodeTheme(styles.lightTheme), darkTheme: encodeTheme(styles.darkTheme) },
    brandSettings: files["settings/brand.json"].settings,
    headerSettings: files["settings/site-header.json"].settings,
  });
}


export function formWidthFence(type, data) {
  return "\n~~~component:" + type + "\n" + JSON.stringify(data) + "\n~~~\n";
}

export { assertTimeAtLeast, assertTimeBetween, assertTimeCloseTo, closedPort, createCertificates, forbiddenConnect, loopbackConnect, startSilentServer, startTlsServer, requireManifestRoom, CHROME_OFFLINE_PAGE_LIMITATION, openSession, encodeTheme, parseTheme, assert, createHash, readFileSync, appendFile, chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, truncate, writeFile, os, path, test, APPEARANCE_SCALAR_FIELDS, normalizeImage, normalizeStagingReviewPath, getSitePageBlockCatalog, ApiError, HEADING_SPACING_FIELDS, readHeadingSpacing, CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS, CAPABILITY_DESIGN, CAPABILITY_LEGAL_DRAFTS, SITE_AUTHORING_CAPABILITIES, CHROME_UNAVAILABLE_MESSAGE, runCli, VERB_CAPABILITIES, VERB_SURFACES, verbCapabilitiesForSurface, CLI_VERSION, CAPABILITY_REFUSAL_REASON, EXTERNAL_WRITES_SETTING_KEY, LIMITS, STAGING_REVIEW_SESSION_NOTE, markdownToProseMirror, validateDocument, saveCredential, BADGE_FOCUS_RING, supportsBadgeFocusRing, FOOTER_EXAMPLE, projectFooterSettingsForWorkspace, HEADER_CONTROLS_EXAMPLE, computeFooterContentHash, computeFooterDraftHash, appearanceManifestEntry, footerManifestEntry, presentationManifestEntry, failureResult, serializeResult, writeGithubActionsOutput, REDIRECT_LIMITS, SETTINGS_GROUPS, structuredDataCorpus, approve, deliveryCheck, deploy, fitStagingReport, isLocalStackApi, localCertificateWarning, parseServedStagingRelease, readServedStagingRelease, footerPush, health, VERB_HANDLERS, mediaUpload, navPush, validateNavigationWorkspaceDocument, pagesPush, previewPage, projectPulledTheme, loadFitReport, MAXIMUM_THEME_WARNINGS, missingThemeFields, validateAndLintThemePair, previewRevoke, linkBuild, marketingPull, marketingPush, pull, pagesBlocksPull, redirectsPull, redirectsPush, deploymentsShow, stagingReview, status, themePush, validateThemeWorkspace, internalPageObservedRevisionFile, MANIFEST_VERSION, pageContentKey, pageSourceRegistry, readWorkspaceFile, WORKSPACE_LIMITS, workspaceContentHash, workspacePageSourceBodyHash, writeWorkspaceFile, writeWorkspaceJson, INSIDE_MONOREPO, MONOREPO_ONLY };


// ── The command line over a fake API that stores posts and tasks (TR01631) ──

/** Runs real arguments with a fake clock, and returns the exit code, the result and what reached the output file. */
export async function runCommand(site, wire, arguments_, { githubOutput, environment } = {}) {
  const verb = arguments_.slice(0, 2).join(" ");
  const timing = clock();
  let printed = "";
  let progress = "";
  const seams = { sleep: timing.sleep, now: timing.now, timeoutSignal: () => new AbortController().signal };
  const exitCode = await runCli({
    arguments_,
    cwd: site.project,
    environment: {
      TAPROOT_SITE_KEY: TOKEN,
      XDG_CONFIG_HOME: site.configHome,
      ...(githubOutput === undefined ? {} : { GITHUB_OUTPUT: githubOutput }),
      ...environment,
    },
    stdout: { write: (text) => (printed += text) },
    stderr: { write: (text) => (progress += text) },
    fetch: capabilityGatedFetch(verb, wire.fetch),
    handlers: { [verb]: (invocation) => VERB_HANDLERS[verb]({ ...invocation, ...seams }) },
  });
  return { exitCode, result: JSON.parse(printed), printed, progress };
}

/** Pages `rows` the way the API does. A token holds the place and the filter it was made for. */
export function pageOf(rows, query, filter) {
  const token = query.get("pageToken");
  const [start, made] = token === null ? [0, filter] : JSON.parse(token);
  assert.equal(made, filter, "a page token belongs to the filter it was made for");
  const end = start + Number(query.get("pageSize"));
  return { rows: rows.slice(start, end), nextPageToken: end < rows.length ? JSON.stringify([end, filter]) : "" };
}

/** An answer that never arrives, after the API did the work. */
export const lostAnswer = () => {
  throw new Error("socket hang up");
};
