import { FOOTER_DRAFT_VERSION } from "../src/_shared/footer-content.js";
import { assertTimeCloseTo } from "../test-support/timing.js";
import { CLI_VERSION, LIMITS, STAGING_REVIEW_SESSION_NOTE } from "../src/constants.js";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runCli } from "../src/cli.js";
import { SiteAuthoringError } from "../src/errors.js";
import { shippedFixtureDirectory } from "../src/fixture-contract.js";
import { REFERENCE_VERSION } from "../src/reference-help.js";

const SHIPPED_FIXTURE_DIRECTORY = shippedFixtureDirectory();
const PAGE_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const SNAPSHOT_ID = "11111111-2222-4333-8444-555555555555";
const SITE_ID = "aaaa1111-bbbb-4111-8111-cccc11111111";

function sink() {
  let value = "";
  return {
    write: (chunk) => {
      value += chunk;
    },
    read: () => value,
  };
}

function successResult(verb) {
  return {
    schemaVersion: 1,
    ok: true,
    cli: { name: "@taprootio/site-authoring", version: CLI_VERSION },
    verb,
  };
}

const ROUTES = [
  // Credential-free but config-reading: they manage the stored credential
  // rather than using one, so they take --config and never require a key.
  { arguments_: ["login"], verb: "login", credentialFree: true },
  { arguments_: ["login", "--name", "Laptop CLI"], verb: "login", keyName: "Laptop CLI", credentialFree: true },
  { arguments_: ["logout"], verb: "logout", credentialFree: true },
  { arguments_: ["pull"], verb: "pull" },
  { arguments_: ["pull", "--settings-only"], verb: "pull", settingsOnly: true },
  { arguments_: ["pages", "blocks", "pull"], verb: "pages blocks pull" },
  { arguments_: ["pages", "push"], verb: "pages push" },
  { arguments_: ["nav", "push"], verb: "nav push" },
  { arguments_: ["redirects", "pull"], verb: "redirects pull" },
  { arguments_: ["redirects", "push"], verb: "redirects push" },
  { arguments_: ["forms", "pull"], verb: "forms pull" },
  { arguments_: ["forms", "push"], verb: "forms push" },
  { arguments_: ["theme", "push"], verb: "theme push" },
  { arguments_: ["footer", "push"], verb: "footer push" },
  { arguments_: ["media", "upload"], verb: "media upload" },
  { arguments_: ["media", "images", "list", "--json"], verb: "media images list" },
  { arguments_: ["media", "images", "get", PAGE_ID], verb: "media images get", imageId: PAGE_ID },
  { arguments_: ["media", "images", "describe", PAGE_ID, "--description", "A bird", "--expected-revision", "0"], verb: "media images describe", imageId: PAGE_ID },
  { arguments_: ["approve"], verb: "approve" },
  { arguments_: ["deploy", "--staging"], verb: "deploy", deployTarget: "staging" },
  { arguments_: ["deploy", "--reset-staging"], verb: "deploy", deployTarget: "reset-staging" },
  { arguments_: ["deploy", "--production"], verb: "deploy", deployTarget: "production" },
  { arguments_: ["deployments", "show", PAGE_ID, "--page-size", "2", "--page-token", "cursor"],
    verb: "deployments show", deploymentId: PAGE_ID, pageSize: "2", pageToken: "cursor" },
  {
    arguments_: ["deploy", "--staging-deployment-id", PAGE_ID, "--production"],
    verb: "deploy",
    deployTarget: "production",
    stagingDeploymentId: PAGE_ID,
  },
  { arguments_: ["deploy", "--staging", "--handoff"], verb: "deploy", deployTarget: "staging", handoff: true },
  { arguments_: ["deploy", "--no-handoff", "--staging"], verb: "deploy", deployTarget: "staging", handoff: false },
  { arguments_: ["redirects", "check", "--handoff"], verb: "redirects check", handoff: true },
  { arguments_: ["staging", "review", "--scheme", "dark"], verb: "staging review", themeScheme: "dark" },
  { arguments_: ["preview", "page", "/", "--scheme", "light"], verb: "preview page", pageSelectors: ["/"], themeScheme: "light" },
  { arguments_: ["staging", "review", "--path", "about"], verb: "staging review", reviewPath: "/about" },
  {
    arguments_: ["deploy", "--staging", "--handoff", "--review-path", "/posts/one"],
    verb: "deploy",
    deployTarget: "staging",
    handoff: true,
    reviewPath: "/posts/one",
  },
  { arguments_: ["preview", "page", PAGE_ID, "--json"], verb: "preview page", pageSelectors: [PAGE_ID] },
  // The documented homepage spelling must survive positional validation, which
  // refuses the raw empty string the manifest records for the root page.
  { arguments_: ["preview", "page", "/"], verb: "preview page", pageSelectors: ["/"] },
  // Up to five pages share one invocation, in the order given (TR01477).
  { arguments_: ["preview", "page", "/", "about", "posts/one"], verb: "preview page", pageSelectors: ["/", "about", "posts/one"] },
  {
    arguments_: ["preview", "revoke", PAGE_ID, SNAPSHOT_ID, "--json"],
    verb: "preview revoke",
    previewIds: [PAGE_ID, SNAPSHOT_ID],
  },
  { arguments_: ["status"], verb: "status" },
];

test("routes every verb to its own handler with the parsed invocation", async (testContext) => {
  for (const route of ROUTES) {
    await testContext.test(route.arguments_.join(" "), async () => {
      const invocations = [];
      const stdout = sink();
      // Login is the one verb that refuses --quiet: its approval URL exists
      // only as progress, so a silenced login could never be completed.
      const quiet = route.verb !== "login";
      const exitCode = await runCli({
        arguments_: ["--config", "site config.json", ...route.arguments_, ...(quiet ? ["--quiet"] : [])],
        environment: {},
        cwd: "/workspace",
        stdout,
        stderr: sink(),
        handlers: {
          [route.verb]: async (invocation) => {
            invocations.push(invocation);
            return successResult(route.verb);
          },
        },
      });
      assert.equal(exitCode, 0);
      assert.equal(invocations.length, 1);
      assert.equal(invocations[0].verb, route.verb);
      assert.equal(invocations[0].cwd, "/workspace");
      assert.equal(invocations[0].configPath, "site config.json");
      assert.equal(invocations[0].quiet, quiet);
      assert.equal(invocations[0].settingsOnly, route.settingsOnly);
      if (route.settingsOnly) assert.deepEqual(invocations[0].capabilities, ["delegation.design"]);
      if (route.verb === "pages blocks pull") assert.deepEqual(invocations[0].capabilities, ["delegation.content"]);
      assert.equal(invocations[0].deployTarget, route.deployTarget);
      assert.equal(invocations[0].stagingDeploymentId, route.stagingDeploymentId);
      assert.equal(invocations[0].handoff, route.handoff);
      assert.equal(invocations[0].themeScheme, route.themeScheme);
      assert.equal(invocations[0].reviewPath, route.reviewPath);
      assert.deepEqual(invocations[0].pageSelectors, route.pageSelectors);
      assert.equal(invocations[0].keyName, route.keyName);
      assert.equal(invocations[0].imageId, route.imageId);
      assert.deepEqual(invocations[0].previewIds, route.previewIds);
      assert.deepEqual(JSON.parse(stdout.read()), successResult(route.verb));
    });
  }
});

test("invalid review schemes fail before minting", async () => {
  for (const args of [["staging", "review"], ["preview", "page", "/"]]) {
    const stderr = sink();
    assert.equal(await runCli({ arguments_: [...args, "--scheme", "sepia"], environment: {}, stdout: sink(), stderr }), 2);
    assert.match(stderr.read(), /scheme/u);
  }
});

test("routes offline validate without config or credential state", async () => {
  let seen;
  const stdout = sink();
  const exitCode = await runCli({
    arguments_: ["validate", "fixtures/site with spaces", "--quiet"],
    environment: {},
    cwd: "/workspace",
    stdout,
    stderr: sink(),
    handlers: {
      validate: async (invocation) => {
        seen = invocation;
        return successResult("validate");
      },
    },
  });

  assert.equal(exitCode, 0);
  assert.equal(seen.verb, "validate");
  assert.equal(seen.fixturePath, "fixtures/site with spaces");
  assert.equal(seen.configPath, undefined);
  assert.equal(seen.quiet, true);
  assert.deepEqual(JSON.parse(stdout.read()), successResult("validate"));
});

test("the shipped status handler honors explicit config from a config-free cwd and parent discovery", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "taproot-site-cli-config-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "configuration with spaces");
  const workspace = path.join(project, "site");
  const invocationDirectory = path.join(root, "invocation directory");
  const discoveredDirectory = path.join(project, "nested", "command");
  await mkdir(workspace, { recursive: true });
  await mkdir(invocationDirectory, { recursive: true });
  await mkdir(discoveredDirectory, { recursive: true });
  const configPath = path.join(project, "taproot-site.json");
  await writeFile(
    configPath,
    `${
      JSON.stringify({
        configVersion: 1,
        siteId: SITE_ID,
        workspaceDir: "site",
      })
    }\n`,
  );
  // The endpoint is machine state since TR00645, so it is set here the way
  // `env local` sets it rather than in the project configuration.
  const configHome = path.join(root, "config-home");
  await mkdir(path.join(configHome, "taproot-site"), { recursive: true });
  await writeFile(
    path.join(configHome, "taproot-site", "settings.json"),
    `${JSON.stringify({ schemaVersion: 1, apiBaseUrl: "https://app.taproot.test/api" })}\n`,
  );

  const token = "test-key-not-a-real-credential";
  const responses = (url, options) => {
    assert.equal(options.headers.authorization, `Bearer ${token}`);
    let body;
    if (url.pathname.endsWith("/deploy/review")) {
      return new Response("{}", { headers: { "content-type": "application/json" } });
    }
    if (url.pathname.endsWith("/publishing/readiness")) {
      body = {
        state: "PAGE_PUBLISHING_READINESS_STATE_READY",
        navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] },
        approvedPageCount: 0,
        blockedPageCount: 0,
        hasCandidateChanges: false,
        hasSuccessfulStagingDeployment: false,
        blockers: [],
      };
    } else if (url.pathname.endsWith("/deployments")) {
      body = { deployments: [], nextPageToken: "" };
    } else if (url.pathname.endsWith("/images")) {
      body = { images: [], totalImages: 0, processingImages: 0, nextPageToken: "" };
    } else if (url.pathname.endsWith("/health")) {
      body = {};
    } else if (url.pathname.endsWith("/authoring-capabilities")) {
      body = { authoredTagWritesEnabled: false, authoredTagWritesPermitted: true };
    } else {
      assert.fail(`unexpected request path ${url.pathname}`);
    }
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const cases = [
    {
      label: "explicit path with spaces",
      cwd: invocationDirectory,
      arguments_: ["--config", path.relative(invocationDirectory, configPath), "status"],
    },
    { label: "parent discovery", cwd: discoveredDirectory, arguments_: ["status"] },
  ];
  for (const scenario of cases) {
    await context.test(scenario.label, async () => {
      const stdout = sink();
      const stderr = sink();
      const exitCode = await runCli({
        arguments_: scenario.arguments_,
        environment: { TAPROOT_SITE_KEY: token, XDG_CONFIG_HOME: configHome },
        cwd: scenario.cwd,
        stdout,
        stderr,
        fetch: responses,
      });
      assert.equal(exitCode, 0);
      const result = JSON.parse(stdout.read());
      assert.equal(result.ok, true);
      // A paused tag-write switch shows in status, not first at a push (TR01433).
      assert.deepEqual(result.authoredTagWrites, { enabled: false, permitted: true });
      assert.equal(result.verb, "status");
      assert.equal(result.siteId, SITE_ID);
      // Not anchored: `status` states the platform authoring switch first, from
      // local state, before any wire read (TR00692). What this pins is that the
      // handler ran and reached its reads.
      assert.match(stderr.read(), /Reading publishing readiness\./u);
      assert.doesNotMatch(`${stdout.read()}${stderr.read()}`, new RegExp(token, "u"));
    });
  }
});

// Routing reaches a real handler for every key-authorized verb, and every one of
// them stops at the same place without a credential: before the configuration is
// read, before any workspace path is resolved, and before a single request is
// built. login and logout are excluded because they are credential-free by
// design — they exist to obtain and discard the credential the others need.
//
// XDG_CONFIG_HOME points at an empty directory so the sweep asserts against a
// store that is genuinely empty rather than against whatever the machine
// running the tests happens to have logged in to.
test("the shipped verb handlers refuse a missing credential before doing anything else", async (testContext) => {
  const emptyConfigHome = await mkdtemp(path.join(os.tmpdir(), "taproot-site-empty-config-"));
  testContext.after(() => rm(emptyConfigHome, { recursive: true, force: true }));
  for (const route of ROUTES.filter((candidate) => !candidate.credentialFree)) {
    await testContext.test(route.arguments_.join(" "), async () => {
      const stdout = sink();
      const stderr = sink();
      const exitCode = await runCli({
        arguments_: route.arguments_,
        environment: { XDG_CONFIG_HOME: emptyConfigHome },
        cwd: "/nonexistent-workspace-root",
        stdout,
        stderr,
        fetch: () => {
          throw new Error("no request may be built without a credential");
        },
      });
      assert.equal(exitCode, 1);
      assert.deepEqual(JSON.parse(stdout.read()).error, { code: "auth.key_missing" });
      assert.match(stderr.read(), /^taproot-site failed \[auth\.key_missing\]/u);
      // Both remedies, because there are now two: the environment variable CI
      // sets, and the login that stores one for a person.
      assert.match(stderr.read(), /TAPROOT_SITE_KEY/u);
      assert.match(stderr.read(), /taproot-site login/u);
    });
  }
});

test("usage faults exit 2 with stable codes", async (testContext) => {
  const faults = [
    { arguments_: [], code: "cli.usage" },
    { arguments_: ["pages"], code: "cli.usage" },
    { arguments_: ["nav"], code: "cli.usage" },
    { arguments_: ["publish"], code: "cli.usage" },
    { arguments_: ["pull", "extra"], code: "cli.unexpected_argument" },
    { arguments_: ["pull", "--nope"], code: "cli.unknown_option" },
    { arguments_: ["pull", "--staging"], code: "cli.unknown_option" },
    { arguments_: ["pull", "--quiet", "--quiet"], code: "cli.duplicate_option" },
    // A silenced login can never be approved: the URL and code exist only as
    // progress, and the JSON result arrives only after the approval completes.
    { arguments_: ["login", "--quiet"], code: "cli.quiet_option", field: "quiet" },
    { arguments_: ["validate", "--init"], code: "validate.fixture_path_invalid", field: "fixturePath" },
    {
      arguments_: ["validate", "one", "two"],
      code: "validate.fixture_path_invalid",
      field: "fixturePath",
    },
    {
      arguments_: ["--config", "site.json", "validate", "fixture"],
      code: "cli.config_option",
      field: "configPath",
    },
    { arguments_: ["--config"], code: "cli.config_option", field: "configPath" },
    { arguments_: ["--config", "--quiet", "pull"], code: "cli.config_option", field: "configPath" },
    { arguments_: ["pull", "--config", "one.json"], code: "cli.config_option", field: "configPath" },
    {
      arguments_: ["--config", "one.json", "pull", "--config", "two.json"],
      code: "cli.config_option",
      field: "configPath",
    },
    { arguments_: ["deploy"], code: "cli.deploy_target" },
    { arguments_: ["deploy", "--staging", "--production"], code: "cli.deploy_target" },
    { arguments_: ["deploy", "--staging", "--staging"], code: "cli.duplicate_option" },
    {
      arguments_: ["deploy", "--production", "--staging-deployment-id"],
      code: "cli.staging_deployment_id",
      field: "stagingDeploymentId",
    },
    {
      arguments_: ["deploy", "--production", "--staging-deployment-id", "not-an-id"],
      code: "cli.staging_deployment_id",
      field: "stagingDeploymentId",
    },
    {
      arguments_: ["deploy", "--staging", "--staging-deployment-id", PAGE_ID],
      code: "cli.staging_deployment_id_target",
      field: "stagingDeploymentId",
    },
    {
      arguments_: ["deploy", "--production", "--staging-deployment-id", PAGE_ID, "--staging-deployment-id", SNAPSHOT_ID],
      code: "cli.duplicate_option",
    },
    { arguments_: ["status", "--staging-deployment-id", PAGE_ID], code: "cli.unknown_option" },
    { arguments_: ["deploy", "--staging", "--handoff", "--handoff"], code: "cli.duplicate_option" },
    { arguments_: ["deploy", "--staging", "--handoff", "--no-handoff"], code: "cli.handoff_conflict" },
    { arguments_: ["redirects", "check", "--no-handoff", "--handoff"], code: "cli.handoff_conflict" },
    { arguments_: ["deploy", "--production", "--handoff"], code: "cli.handoff_target", field: "handoff" },
    { arguments_: ["pull", "--handoff"], code: "cli.unknown_option" },
    { arguments_: ["staging", "review", "--path"], code: "staging.review_path_invalid" },
    { arguments_: ["staging", "review", "--path", "--json"], code: "staging.review_path_invalid" },
    { arguments_: ["staging", "review", "--path", "//attacker.example"], code: "staging.review_path_invalid" },
    { arguments_: ["staging", "review", "--path", "about", "--path", "faq"], code: "cli.duplicate_option" },
    { arguments_: ["pull", "--path", "about"], code: "cli.unknown_option" },
    { arguments_: ["deploy", "--staging", "--review-path", "about"], code: "cli.review_path_requires_handoff" },
    { arguments_: ["redirects", "check", "--review-path", "about"], code: "cli.review_path_requires_handoff" },
    { arguments_: ["staging", "review", "--review-path", "about"], code: "cli.unknown_option" },
    { arguments_: ["staging", "review", "--handoff"], code: "cli.unknown_option" },
    { arguments_: ["pull", "--allow-raw-html"], code: "cli.unknown_option" },
    { arguments_: ["pages", "push", "--allow-raw-html"], code: "cli.unknown_option" },
    { arguments_: ["status", "stray-positional"], code: "cli.unexpected_argument" },
    { arguments_: ["approve", "blogpage"], code: "cli.unexpected_argument" },
    { arguments_: ["preview", "page"], code: "preview.page_selector_invalid" },
    { arguments_: ["preview", "page", PAGE_ID, PAGE_ID], code: "preview.page_duplicate" },
    { arguments_: ["preview", "page", "about", "about"], code: "preview.page_duplicate" },
    { arguments_: ["preview", "page", "a", "b", "c", "d", "e", "f"], code: "preview.too_many_pages" },
    { arguments_: ["preview", "page", "a", "b", "--structured-data"], code: "preview.structured_data_single_page" },
    { arguments_: ["preview", "page", PAGE_ID.toUpperCase()], code: "preview.page_selector_invalid" },
    { arguments_: ["preview", "page", PAGE_ID, "--json", "--json"], code: "cli.duplicate_option" },
    { arguments_: ["preview", "revoke", PAGE_ID], code: "preview.identity_invalid" },
    {
      arguments_: ["preview", "revoke", "NOT-A-UUID", SNAPSHOT_ID],
      code: "preview.identity_invalid",
      field: "pageId",
    },
    { arguments_: ["preview", "revoke", PAGE_ID, "NOT-A-UUID"], code: "preview.identity_invalid" },
    { arguments_: ["preview", "revoke", PAGE_ID, SNAPSHOT_ID, PAGE_ID], code: "preview.identity_invalid" },
    { arguments_: ["pull", "--json"], code: "cli.unknown_option" },
    // --name belongs to login alone, takes exactly one printable value, and is
    // refused outright on every other verb.
    { arguments_: ["login", "--name"], code: "cli.name_option", field: "keyName" },
    { arguments_: ["login", "--name", "--quiet"], code: "cli.name_option", field: "keyName" },
    { arguments_: ["login", "--name", "a", "--name", "b"], code: "cli.duplicate_option" },
    { arguments_: ["login", "stray-positional"], code: "cli.unexpected_argument" },
    { arguments_: ["logout", "--name", "a"], code: "cli.unknown_option" },
    { arguments_: ["pull", "--name", "a"], code: "cli.unknown_option" },
  ];
  for (const fault of faults) {
    await testContext.test(`[${fault.arguments_.join(" ")}] -> ${fault.code}`, async () => {
      let handlerCalls = 0;
      const stdout = sink();
      const handlers = Object.fromEntries(ROUTES.map((route) => [
        route.verb,
        async () => {
          handlerCalls += 1;
          return successResult(route.verb);
        },
      ]));
      handlers.validate = async () => {
        handlerCalls += 1;
        return successResult("validate");
      };
      const exitCode = await runCli({
        arguments_: fault.arguments_,
        environment: {},
        stdout,
        stderr: sink(),
        handlers,
      });
      assert.equal(exitCode, 2);
      assert.equal(handlerCalls, 0);
      const error = JSON.parse(stdout.read()).error;
      assert.equal(error.code, fault.code);
      if (fault.field !== undefined) assert.equal(error.field, fault.field);
      if (fault.code.startsWith("preview.page_") || fault.code === "preview.too_many_pages"
        || fault.code === "preview.structured_data_single_page") assert.equal(error.field, "pageSelector");
      if (fault.code === "preview.identity_invalid") assert.equal(error.field, fault.field ?? "snapshotId");
    });
  }
});

test("an unknown verb points to both local design commands", async () => {
  const stdout = sink();
  const stderr = sink();
  const exitCode = await runCli({ arguments_: ["unknown-verb"], environment: {}, stdout, stderr });

  assert.equal(exitCode, 2);
  assert.equal(JSON.parse(stdout.read()).error.code, "cli.usage");
  assert.match(stderr.read(), /\bdesign list\b/u);
  assert.match(stderr.read(), /\bdesign resolve\b/u);
});

test("threads verb positionals into the invocation", async (testContext) => {
  const cases = [
    {
      arguments_: ["validate", "fixtures/taproot-www"],
      verb: "validate",
      expect: (invocation) => invocation.fixturePath === "fixtures/taproot-www" && invocation.configPath === undefined,
      label: "validate receives one scalar fixture directory",
    },
    {
      arguments_: ["pages", "push"],
      verb: "pages push",
      expect: (invocation) => invocation.pagePaths === undefined && !Object.hasOwn(invocation, "allowRawHtml"),
      label: "pages push without positionals pushes the whole workspace",
    },
    {
      arguments_: ["media", "upload", "a.png", "assets/b.jpg"],
      verb: "media upload",
      expect: (invocation) =>
        Array.isArray(invocation.paths)
        && invocation.paths.length === 2
        && invocation.paths[0] === "a.png"
        && invocation.paths[1] === "assets/b.jpg",
      label: "media upload positionals become paths",
    },
    {
      arguments_: ["media", "upload"],
      verb: "media upload",
      expect: (invocation) => invocation.paths === undefined,
      label: "media upload without positionals keeps the default walk",
    },
    {
      arguments_: ["approve", "blog/hello", "about"],
      verb: "approve",
      expect: (invocation) =>
        Array.isArray(invocation.pagePaths)
        && invocation.pagePaths.length === 2
        && invocation.pagePaths[0] === "blog/hello",
      label: "approve positionals become pagePaths",
    },
    {
      arguments_: ["preview", "page", PAGE_ID, "--json"],
      verb: "preview page",
      expect: (invocation) =>
        Array.isArray(invocation.pageSelectors) && invocation.pageSelectors.length === 1
        && invocation.pageSelectors[0] === PAGE_ID && invocation.pageSelector === undefined,
      label: "preview page receives its path-or-id selectors as a list",
    },
    {
      arguments_: ["preview", "revoke", PAGE_ID, SNAPSHOT_ID, "--json"],
      verb: "preview revoke",
      expect: (invocation) =>
        Array.isArray(invocation.previewIds)
        && invocation.previewIds[0] === PAGE_ID
        && invocation.previewIds[1] === SNAPSHOT_ID,
      label: "preview revoke receives the page and snapshot IDs",
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.label, async () => {
      let seen;
      const exitCode = await runCli({
        arguments_: scenario.arguments_,
        environment: {},
        stdout: sink(),
        stderr: sink(),
        handlers: {
          [scenario.verb]: async (invocation) => {
            seen = invocation;
            return successResult(scenario.verb);
          },
        },
      });
      assert.equal(exitCode, 0);
      assert.ok(seen, "the handler ran");
      assert.ok(scenario.expect(seen), "the invocation carried the parsed shape");
    });
  }
});

test("does not accept a credential command-line option", async () => {
  const stdout = sink();
  const stderr = sink();
  const exitCode = await runCli({
    arguments_: ["pages", "push", "--token", "secret-on-command-line"],
    environment: {},
    stdout,
    stderr,
    handlers: { "pages push": async () => successResult("pages push") },
  });
  assert.equal(exitCode, 2);
  assert.equal(JSON.parse(stdout.read()).error.code, "cli.unknown_option");
  assert.doesNotMatch(`${stdout.read()}${stderr.read()}`, /secret-on-command-line/u);
});

test("exposes help and version at the binary and verb levels", async (testContext) => {
  const stdout = sink();
  assert.equal(await runCli({ arguments_: ["--help"], stdout, stderr: sink() }), 0);
  assert.match(stdout.read(), /^Usage: taproot-site \[--config <path>\] <verb>/u);
  assert.match(stdout.read(), /^  help\s+Show offline authoring reference help/mu);
  assert.match(stdout.read(), /^  validate\s+Check a whole workspace or offline fixture at once/mu);
  assert.match(stdout.read(), /validate\n\(unless --site\), help, whoami, and env are offline and read-only/u);
  assert.match(stdout.read(), /^  login\s+Authorize this CLI against a Taproot account/mu);
  assert.match(stdout.read(), /^  logout\s+Discard the stored Taproot sign-in/mu);
  // The three verbs TR00645 added, which are what make a site selectable
  // without hand-writing one into JSON.
  assert.match(stdout.read(), /^  sites\s+List this account's sites and the authoring verbs each accepts/mu);
  assert.match(stdout.read(), /^  use\s+Choose the site the next command writes to/mu);
  assert.match(stdout.read(), /^  whoami\s+Report the Taproot, account, site/mu);
  // The configuration contract is documented at the top level (TR00635), so
  // it is no longer discoverable only by triggering validation errors: the
  // file, its three fields, the explicit-path option, and the fact that the
  // endpoint is machine state with a reviewed origin set.
  assert.match(stdout.read(), /^Configuration:$/mu);
  assert.match(stdout.read(), /taproot-site\.json/u);
  assert.match(stdout.read(), /--config <path> before the verb/u);
  assert.match(stdout.read(), /^\s+configVersion\s+must be 1$/mu);
  assert.match(stdout.read(), /^\s+siteId\s+optional/mu);
  assert.match(stdout.read(), /^\s+workspaceDir\s+a relative POSIX path beneath the configuration directory/mu);
  assert.match(stdout.read(), /apiBaseUrl is not a field/u);
  assert.match(stdout.read(), /app\.taproot\.io \(the default\), app\.taproot\.test, or an explicit loopback URL/u);
  await testContext.test("validate", async () => {
    const verbStdout = sink();
    assert.equal(await runCli({ arguments_: ["validate", "--help"], stdout: verbStdout, stderr: sink() }), 0);
    assert.match(verbStdout.read(), /^Usage: taproot-site validate \[<directory>\]/u);
    assert.match(verbStdout.read(), /Validation uses no credential, network or write/u);
    // The version gate is the one thing this verb reads that is not its own
    // input, so the boundary sentence has to state it (TR00703).
    assert.match(verbStdout.read(), /recorded a newer published release/u);
    assert.match(verbStdout.read(), /does not prove authorization, live site ownership, concurrency/u);
    // Only --site uses a credential, and the boundary says so (TR01371).
    assert.match(verbStdout.read(), /Validation uses no credential, network or write unless --site is given/u);
    assert.match(verbStdout.read(), /With --site it reads the site's image records with the site-scoped credential from TAPROOT_SITE_KEY/u);
    assert.match(verbStdout.read(), /--site {11}Also read the site's image records/u);
    assert.match(verbStdout.read(), /the configuration naming the workspace \(no\n\s+directory\) or the --init source/u);
  });
  // What login and logout help must say. They mention TAPROOT_SITE_KEY like
  // every other config-reading verb — the precedence rule is exactly what a
  // reader of these two needs — but must never repeat the old claim that the
  // credential comes only from the environment, which login exists to falsify.
  await testContext.test("login help contract", async () => {
    const verbStdout = sink();
    assert.equal(await runCli({ arguments_: ["login", "--help"], stdout: verbStdout, stderr: sink() }), 0);
    assert.match(verbStdout.read(), /^Usage: taproot-site \[--config <path>\] login/u);
    assert.match(verbStdout.read(), /requires no existing credential/u);
    assert.match(verbStdout.read(), /TAPROOT_SITE_KEY always takes precedence/u);
    assert.match(verbStdout.read(), /--name <text>/u);
    assert.match(verbStdout.read(), /\$XDG_CONFIG_HOME\/taproot-site\//u);
    assert.match(verbStdout.read(), /directory 0700 and file 0600/u);
    assert.match(verbStdout.read(), /never displayed, logged, or placed in the JSON\s+result/u);
    assert.match(verbStdout.read(), /--quiet is rejected for this verb/u);
    assert.match(verbStdout.read(), /display\s+prefix\s+is\s+tr_live_\s+for\s+production\s+Taproot\s+and\s+tr_test_\s+for\s+any\s+other\s+Taproot/u);
    // The Options block must not advertise the option the note rejects: a
    // list entry and a contradiction two paragraphs apart is worse than
    // either alone.
    assert.doesNotMatch(verbStdout.read(), /--quiet\s+Suppress/u);
    assert.doesNotMatch(verbStdout.read(), /read only from/u);
  });
  await testContext.test("whoami help names the key prefixes", async () => {
    const verbStdout = sink();
    assert.equal(await runCli({ arguments_: ["whoami", "--help"], stdout: verbStdout, stderr: sink() }), 0);
    assert.match(verbStdout.read(), /display\s+prefix\s+is\s+tr_live_\s+for\s+production\s+Taproot\s+and\s+tr_test_\s+for\s+any\s+other\s+Taproot/u);
  });
  await testContext.test("logout help contract", async () => {
    const verbStdout = sink();
    assert.equal(await runCli({ arguments_: ["logout", "--help"], stdout: verbStdout, stderr: sink() }), 0);
    assert.match(verbStdout.read(), /^Usage: taproot-site \[--config <path>\] logout/u);
    assert.match(verbStdout.read(), /local discard only/u);
    assert.match(verbStdout.read(), /Account -> Settings -> API keys/u);
    assert.match(verbStdout.read(), /TAPROOT_SITE_KEY/u);
    assert.doesNotMatch(verbStdout.read(), /--name/u);
  });
  for (
    const verb of [
      "login",
      "logout",
      "pull",
      "pages push",
      "nav push",
      "theme push",
      "footer push",
      "media upload",
      "approve",
      "deploy",
      "preview page",
      "preview revoke",
      "status",
      "delivery check",
      "staging review",
      "health",
    ]
  ) {
    await testContext.test(verb, async () => {
      const verbStdout = sink();
      assert.equal(
        await runCli({ arguments_: [...verb.split(" "), "--help"], stdout: verbStdout, stderr: sink() }),
        0,
      );
      assert.match(verbStdout.read(), new RegExp(`^Usage: taproot-site \\[--config <path>\\] ${verb}`, "u"));
      assert.match(verbStdout.read(), /TAPROOT_SITE_KEY/u);
      if (verb === "preview page") {
        assert.match(
          verbStdout.read(),
          /^Usage: taproot-site \[--config <path>\] preview page <page-path-or-id>/u,
        );
        assert.match(verbStdout.read(), /--json/u);
        // A reused preview URL answers Not found; help must say the handoff is
        // spent, not that the preview is broken (TR00635).
        assert.match(verbStdout.read(), /handoff URL in the result is single-use/u);
        assert.match(verbStdout.read(), /reused, shared, or bookmarked preview URL answers Not found/u);
      }
      if (verb === "pages push") {
        assert.match(verbStdout.read(), /--describe-missing-images {2}Set each placed image's missing default description/u);
        assert.match(verbStdout.read(), /taproot-site help page free-form/u);
        assert.doesNotMatch(verbStdout.read(), /raw-html|read-only/u);
      }
      if (verb === "preview revoke") {
        assert.match(
          verbStdout.read(),
          /^Usage: taproot-site \[--config <path>\] preview revoke <page-id> <snapshot-id>/u,
        );
        assert.match(verbStdout.read(), /--json/u);
      }
      if (verb === "delivery check") {
        assert.match(verbStdout.read(), /^Usage: taproot-site \[--config <path>\] delivery check \(--staging \| --production\)/u);
        assert.match(verbStdout.read(), /--url <origin>/u);
        assert.match(verbStdout.read(), /--wait <seconds>/u);
        assert.match(verbStdout.read(), /--no-browser/u);
        assert.match(verbStdout.read(), /reported as unchecked/u);
      }
      if (verb === "health") {
        assert.match(verbStdout.read(), /^Usage: taproot-site \[--config <path>\] health \(--staging \| --production\)/u);
        assert.match(verbStdout.read(), /--staging {8}Read the stored report/u);
        assert.doesNotMatch(verbStdout.read(), /--allow-failed-preview|Deploy the staged site/u);
      }
      if (verb === "use") {
        // A site selector, never a page path (TR00806).
        assert.match(verbStdout.read(), /^Usage: taproot-site \[--config <path>\] use <site-name-or-id>/u);
        assert.doesNotMatch(verbStdout.read(), /page-path/u);
      }
    });
  }
  for (
    const arguments_ of [
      ["--version"],
      ["help", "--version"],
      ["validate", "--version"],
      ["pull", "--version"],
      ["media", "upload", "--version"],
    ]
  ) {
    const versionStdout = sink();
    assert.equal(await runCli({ arguments_, stdout: versionStdout, stderr: sink() }), 0);
    assert.equal(versionStdout.read(), `${CLI_VERSION}\n`);
  }
});

test("serves page and component reference help without configuration, credentials, handlers, or network", async (context) => {
  const cases = [
    { arguments_: ["help"], match: /^Usage: taproot-site help/u },
    { arguments_: ["help", "--help"], match: /^Usage: taproot-site help/u },
    { arguments_: ["help", "pages"], match: /^Page types:/u },
    {
      arguments_: ["help", "page", "free-form"],
      match: /^Free-form page \(free-form\)/u,
      contains: [
        "System pages: Home and 404 are ordinary editable pages.",
        "integrationFragment: Adopted integration content: preserved or deleted, never authored.",
        "Semantic tables:",
        "Table: Drop-in rates",
        "content.markdown_table_alignment",
        "help sections",
        "Inline facts:",
        "```inline-facts",
        "tel: remains a native link",
        "Headings and the h1:",
        "Legal and privacy pages:",
        "link the first mention to https://www.taproot.io by default",
        "[Taproot](https://www.taproot.io)",
        "A free-form page renders no automatic heading",
        "open the Markdown with '# Page title'",
        "renders as an h2, like the other top-level sections",
      ],
    },
    {
      arguments_: ["help", "import"],
      match: /./u,
      contains: [
        "an ordinary .pm.json document finding puts its source path in a file-qualified field",
        "a refusal that merges several files also adds file",
      ],
    },
    {
      // TR01420: the section reference moved here from the free-form topic.
      arguments_: ["help", "sections"],
      match: /^Top-level section container:/u,
      contains: [
        "Section attributes:",
        "Section photo background (closed object):",
        "Scrim opacity mapping:",
        "Section decoration (closed object):",
        "Root defaults and placement:",
      ],
    },
    {
      // Legal drafts require a separate site grant; publication remains in the app.
      arguments_: ["help", "page", "legal"],
      match: /^Legal page \(legal\)/u,
      contains: [
        "template legal",
        ".pm.json source",
        "automatic <h1>",
        "/<path>/<version>",
        "Assigned by Taproot when the document is promoted to production",
        "site.legal_documents.manage",
        "login --legal-drafts",
        "--legal-drafts pages push",
        "Linking Taproot: Where a privacy policy or other legal page names Taproot",
        "Approval and deletion are refused by the CLI",
        "no automatic heading",
        "keptPendingPages",
      ],
    },
    {
      arguments_: ["help", "settings"],
      match: /^Site settings: what each field is/u,
      contains: [
        "Page background image versus canvas image:",
        "Settings > Brand > Brand images > Header logo",
        "settings.lightCanvasImageId",
        "tiles at its natural pixel size",
        "App controls stored inside the theme",
        "fontMenu, fontWeightMenu",
        "default {\"enabled\":false,\"showBrand\":true,",
        "Settings > Features > Time zone",
      ],
    },
    { arguments_: ["help", "components"], match: /^Free-form components:/u },
    {
      arguments_: ["help", "nav"],
      match: /^Navigation workspace contract/u,
      contains: ["NAV_ITEM_KIND_PAGE", "resourceId", "author-minted"],
    },
    {
      arguments_: ["help", "media"],
      match: /^Image defaults and media upload/u,
      contains: [
        "workspace root",
        "logo@2x.png",
        "nothing pairs it with logo.png",
        "never a 1x and a 2x pair",
        "imageId",
        "src",
        "urls",
      ],
    },
    {
      // The whole contract an agent needs to author redirects.json without
      // reading source: the shape, the normalization rule, every refusal, and
      // a complete example including a gone entry.
      arguments_: ["help", "redirects"],
      match: /^Redirect map workspace contract/u,
      contains: [
        "redirects.json is { siteId, revision, entries }",
        "kind is 'redirect' (the default) or 'gone'",
        "carries no target and serves 410",
        "status defaults to 301 and accepts 301, 302, 307, 308",
        "trailing slashes are stripped",
        "'/faqs.html' is a real, representable path",
        "absolute credential-free http(s) URL",
        "a chain (a target that is itself a source in the same map)",
        "a loop (an entry targeting itself)",
        "a usable source once the home page has moved",
        "at most 2000 entries",
        "the count the last pull recorded",
        "redirects.concurrent_modification",
        "Converting an engagement's CSV into this file is the agent's job",
        `up to ${LIMITS.stagingPropagationCeilingSeconds} seconds after a deployment completes`,
        "cannot name a file the site generates",
        "\"kind\": \"gone\"",
      ],
    },
    {
      arguments_: ["help", "preview"],
      match: /^Authoring preview workflow/u,
      contains: [
        "snapshotId",
        "preview revoke",
        "page path",
        "default stored-preview cap is 10",
        "storedPreviewCount",
        "evictedPreviews",
      ],
    },
    {
      arguments_: ["help", "component", "hero-section"],
      match: /^Hero Section \(hero-section\)/u,
      contains: [
        "Unlisted properties are rejected at every object level",
        "componentData maximum: 262144 UTF-8 bytes",
        "titleSize",
        "primaryAction.url",
        "string (safe-url); required",
        "mediaPosition",
        "when omitted \"after\"",
        "```component:hero-section",
      ],
    },
    {
      arguments_: ["help", "component", "testimonial"],
      match: /^Testimonials \(testimonial\)/u,
      contains: ["interval", "minimum 2000", "items[].authorImage.imageId", "required"],
    },
    {
      arguments_: ["help", "component", "image-banner"],
      match: /^Image Banner \(image-banner\)/u,
      contains: ["maximum length 64", "pattern", "image.imageId", "required"],
    },
    {
      arguments_: ["help", "theme"],
      match: /^Espalier \d+\.\d+\.\d+ complete site-theme contract/u,
      contains: ["Design workflow", "brand-color-model", "semantic-engine", "Valid complete pair"],
    },
    {
      arguments_: ["help", "appearance"],
      match: /^Site appearance workspace and theme-push contract/u,
      contains: [
        "lightLogoId",
        "darkLogoId",
        "lightCompactLogoId",
        "headerHeightMultiplier",
        "upload the highest-resolution file you have and assign it",
        "nothing pairs it with another file",
        "Logo contrast: logoVariant is empty",
        "Evaluate lightLogoId against the rendered light-scheme header",
        "brand.logo_on_surface",
        "Transparent pixels provide no contrast",
        "desktop and compact/mobile widths",
        "supply scheme-specific logo assets",
        "Header width: headerWidth 'contained'",
        "pair headerWidth 'wide' with headerLayout 'centered-menu'",
        "Mobile menu and menu font: navDrawerStyle 'full-screen' (the published default)",
        "an empty fontMenu falls back to the body font",
        "tokens --esp-color-background",
        "chroma 0..0.25",
        "Atomic change set (one transaction)",
        "Dry run: taproot-site theme push --dry-run",
        "theme.concurrent_modification",
        "Footer content guard",
        "theme.unpushed_footer_content",
      ],
    },
    {
      arguments_: ["help", "footer"],
      match: /^Complete footer workspace and save contract/u,
      contains: [
        "footer push",
        "unlisted fields rejected",
        FOOTER_DRAFT_VERSION,
        "excludes context, logoVariant, retired colors",
        "footer.concurrent_modification",
        "theme.unpushed_footer_content",
        "featureImage",
        "The footer base paints the context's layer2",
        "Heading marks (the --esp-heading-N-mark-* properties) do not reach footer headings",
        "--esp-footer-heading-background to fill behind them",
      ],
    },
    {
      arguments_: ["help", "fixture"],
      match: /^Offline fixture manifest contract/u,
      contains: [
        "Shipped example: ",
        `Validate it: taproot-site validate "${SHIPPED_FIXTURE_DIRECTORY}"`,
        "Required root fields: manifestVersion, siteId, pages, pagesTruncated, navigation, redirects, settings, "
        + "settingsSkipped, fixture.",
        "Optional root fields: pulledAt, deployments, appearance, footer",
        "manifestVersion must be 9; fixture.contractVersion must be 1.",
        "workspaceMode editable",
        ".md is 'markdown', .pm.json is 'prosemirror'",
        "pages must declare at least one entry, pagesTruncated must be false, and settingsSkipped must be empty",
        "navigation binds { file: \"nav.json\", items }",
        "settings binds all 4 authorable groups",
        "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES to 'settings/site-publishing-preferences.json'",
        "contractVersion, imageIds, deliveryOrigins",
        "on example.test or a subdomain of it, at most 100 of them",
        "validate reads the fixture and writes nothing to it.",
      ],
    },
  ];
  for (const scenario of cases) {
    await context.test(scenario.arguments_.join(" "), async () => {
      const stdout = sink();
      const exitCode = await runCli({
        arguments_: scenario.arguments_,
        environment: { GITHUB_OUTPUT: "/path/that/must/not/be-opened" },
        cwd: "/path/that/must/not/be-read",
        stdout,
        stderr: sink(),
        handlers: new Proxy({}, {
          get: () => {
            throw new Error("reference help must not resolve a handler");
          },
        }),
        fetch: () => {
          throw new Error("reference help must not make a request");
        },
      });
      assert.equal(exitCode, 0);
      assert.match(stdout.read(), scenario.match);
      for (const text of scenario.contains ?? []) assert.ok(stdout.read().includes(text), `missing '${text}'`);
      // No topic may tell an agent to prepare a 1x and a 2x logo pair (TR01235).
      assert.doesNotMatch(stdout.read(), /@2x copy/u);
    });
  }
});

test("the help index lists sections and the section reference stays out of free-form help (TR01420)", async () => {
  const run = async (...arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout, stderr: sink() }), 0);
    return JSON.parse(stdout.read());
  };
  const index = await run("help", "--json");
  assert.ok(index.topics.some((topic) => topic.name === "sections" && topic.usage === "taproot-site help sections"));
  const freeForm = await run("help", "page", "free-form", "--json");
  assert.match(freeForm.page.sectionsPointer, /taproot-site help sections/u);
  assert.equal(Object.hasOwn(freeForm.page, "sections"), false);
  const sections = await run("help", "sections", "--json");
  assert.ok(sections.sections.node.attrs.some((attr) => attr.name === "background"));
  assert.ok(sections.sections.placementMatrix.length > 0);
});

test("free-form and sections help JSON stay within the output limit with headroom for growth (TR01420)", async () => {
  const size = async (...arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout, stderr: sink() }), 0);
    return Buffer.byteLength(stdout.read(), "utf8");
  };
  assert.ok(await size("help", "page", "free-form", "--json") <= LIMITS.githubOutputBytes - 5 * 1024);
  assert.ok(await size("help", "sections", "--json") <= LIMITS.githubOutputBytes);
});

test("deploy reset is a separate target with no promotion or preview override", async () => {
  for (const [arguments_, expected] of [
    [["deploy", "--reset-staging", "--production"], "cli.deploy_target"],
    [["deploy", "--staging", "--reset-staging"], "cli.deploy_target"],
    [["deploy", "--reset-staging", "--allow-failed-preview"], "cli.reset_staging_options"],
    [["deploy", "--reset-staging", "--staging-deployment-id", PAGE_ID], "cli.staging_deployment_id_target"],
  ]) {
    const stdout = sink();
    const code = await runCli({ arguments_, environment: {}, stdout, stderr: sink() });
    assert.notEqual(code, 0);
    assert.equal(JSON.parse(stdout.read()).error.code, expected);
  }
  const stdout = sink();
  assert.equal(await runCli({ arguments_: ["deploy", "--help"], environment: {}, stdout, stderr: sink() }), 0);
  assert.match(stdout.read(), /--reset-staging/u);
  assert.match(stdout.read(), /resetStatus is unchanged/u);
});

test("deploy and status help explain staging retry and local TLS recovery", async () => {
  for (const [verb, patterns] of [
    ["deploy", [/--staging-deployment-id <id>/u, /deploy\.stage_again/u, /deploy\.stage_updating/u]],
    ["status", [/current acknowledged stage/u, /stagingHosting\.productionRetryCommand/u]],
  ]) {
    const stdout = sink();
    assert.equal(await runCli({ arguments_: [verb, "--help"], environment: {}, stdout, stderr: sink() }), 0);
    const text = stdout.read();
    for (const pattern of patterns) assert.match(text, pattern);
    assert.match(text, /devenv\/setup-ssl\.sh/u);
    assert.match(text, /if Tilt is running, follow the Traefik restart instruction/iu);
  }
});

test("approve help separates approval, staging, and automatic redirect publication", async () => {
  const stdout = sink();
  assert.equal(await runCli({ arguments_: ["approve", "--help"], environment: {}, stdout, stderr: sink() }), 0);
  assert.match(stdout.read(), /Approve drafts so they can be selected for staging/u);
  assert.match(stdout.read(), /staging previews its automatic redirect/u);
  assert.match(stdout.read(), /Production promotion makes it live and records history/u);
});

test("deploy help defines the four page counts it reports (TR01420)", async () => {
  const stdout = sink();
  assert.equal(await runCli({ arguments_: ["deploy", "--help"], environment: {}, stdout, stderr: sink() }), 0);
  const text = stdout.read();
  for (const field of [
    "deployment.pageCount",
    "deployment.pagesGenerated",
    "selection.stagedPageCount",
    "readiness.pageEstimate.plannedPageCount",
  ]) {
    assert.ok(text.includes(field), field);
  }
  assert.match(text, /null is not 0/u);
});

test("help states the facts that were trimmed for size, each in its own topic (TR01420)", async () => {
  const output = async (...arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout, stderr: sink() }), 0);
    return stdout.read();
  };
  const flat = (text) => text.replace(/\s+/gu, " ");
  assert.match(flat(await output("pull", "--help")), /you can ignore that folder in version control/u);
  assert.match(flat(await output("pull", "--help")), /never saved \(no pageId\).+keptPendingPages/u);
  assert.match(flat(await output("authors", "add", "--help")), /Create an added site author, such as a pen name/u);
  assert.match(flat(await output("pages", "push", "--help")), /Repeating the author a page already has sends no author update/u);
  assert.match(flat(await output("help", "page", "place-review")), /category override affects the release alone/u);
  // The Person setting and what it does to a place review are part of the page help (TR01465).
  const placeReview = flat(await output("help", "page", "place-review"));
  assert.match(placeReview, /keep the page's current setting/u);
  assert.match(placeReview, /true restores the Person/u);
  assert.match(placeReview, /false describes a place review to search engines as an article/u);
  assert.match(flat(await output("help", "pages")), /Two sources for one path are refused \(pages\.path_conflict\)/u);
  assert.doesNotMatch(flat(await output("help", "page", "free-form")), /Two sources for one path are refused/u);
  const useHelp = flat(await output("use", "--help"));
  assert.match(useHelp, /found in this or a parent directory, keeping its workspaceDir.+only when none is found/u);
  assert.match(useHelp, /leading --config <path>.+rewrites that file, keeping its workspaceDir.+must already exist.+config\.not_found/u);
  assert.match(useHelp, /more than one taproot-site\.json.+config\.ambiguous.+--config <path> chooses the intended one/u);
  assert.match(
    flat(await output("help", "page", "free-form")),
    /In Markdown, end a line with a backslash or two spaces for a hard break\./u,
  );
  const json = JSON.parse(await output("help", "page", "free-form", "--json"));
  assert.match(json.page.document.hardBreak, /backslash or two spaces/u);
});

test("validate and import help say which problems stop a file and how the problem list is bounded (TR01427)", async () => {
  const output = async (...arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout, stderr: sink() }), 0);
    return stdout.read().replace(/\s+/gu, " ");
  };
  for (const text of [await output("validate", "--help"), await output("help", "import")]) {
    assert.match(text, /every section decoration, background and section-owned image problem in a free-form Markdown page/u);
    assert.match(text, /a decoration or background problem in a typed page such as an article/u);
    assert.match(text, /problemsTruncated: true only when some were (cut|dropped)/u);
    assert.match(text, /line/u);
    assert.match(text, /recipe steps report all of theirs/u);
  }
  assert.match(await output("validate", "--help"), /pages\/post\.pm\.json:data\.body/u);
});

test("help theme documents context usage and the warning usage fields with their bounds", async () => {
  const stdout = sink();
  assert.equal(await runCli({ arguments_: ["help", "theme", "--json"], environment: {}, stdout, stderr: sink() }), 0);
  const notes = JSON.parse(stdout.read()).reference.workflow;
  const note = notes.find((entry) => entry.includes("usedBy"));
  assert.ok(note !== undefined);
  for (const name of ["usedIn", "contextUsageSkipped", "at most 20", "kind", "position", "Not counted"]) assert.ok(note.includes(name), name);
  for (const name of [
    "contextUsage", "scope", "complete", "partial", "unavailable", "listingCards", "sections", "ctas", "omitted",
    "narrowWith", "contextUsageOmitted",
  ]) assert.ok(note.includes(name), name);
});

test("help says what delivery, deploy, validate, components and use report and write (TR01428)", async () => {
  const output = async (...arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout, stderr: sink() }), 0);
    return stdout.read().replace(/\s+/gu, " ");
  };
  const delivery = await output("help", "delivery");
  assert.match(delivery, /verdictCovers and uncheckedRoutes are in every delivery report.+a total of 0 does not show that the other deployed pages were covered.+routes\.truncated/u);
  const deploy = await output("deploy", "--help");
  assert.match(deploy, /on a Standard site it leaves out the home page, the 404 page and generated pages\. deployment\.pagesGenerated is the pages this deployment rendered/u);
  assert.doesNotMatch(deploy, /pagesGenerated is the number of pages the release serves/u);
  const validate = await output("validate", "--help");
  assert.match(validate, /cannot see an integration placement's rendered h1.+seo\.h1_missing.+Adopted fragments/u);
  const freeForm = await output("help", "page", "free-form");
  assert.match(freeForm, /level-1 heading \('#' in Markdown\) becomes the page's h1 when no earlier content has claimed it/u);
  assert.match(freeForm, /cannot see an integration placement's rendered h1.+seo\.h1_missing.+check the published page/u);
  assert.match(await output("help", "import"), /a level-1 heading becomes the h1 when no earlier content has claimed it/u);
  const noAttribute = /writes no attribute in the delivered HTML, so the HTML shows a style only when it differs from the default/gu;
  // The hero's primary and secondary action styles and the call to action's button style each say it once.
  assert.equal((await output("help", "component", "hero-section", "--json")).match(noAttribute)?.length, 2);
  assert.equal((await output("help", "component", "cta", "--json")).match(noAttribute)?.length, 1);
});

test("emits versioned machine-readable reference topics", async (context) => {
  const cases = [
    { arguments_: ["help", "--json"], topic: "topics", field: "topics" },
    { arguments_: ["help", "pages", "--json"], topic: "page-types", field: "pageTypes" },
    { arguments_: ["help", "page", "free-form", "--json"], topic: "page", field: "page" },
    { arguments_: ["help", "sections", "--json"], topic: "sections", field: "sections" },
    { arguments_: ["help", "components", "--json"], topic: "component-types", field: "components" },
    { arguments_: ["help", "component", "image-banner", "--json"], topic: "component", field: "component" },
    { arguments_: ["help", "designs", "--json"], topic: "design-types", field: "designs" },
    { arguments_: ["help", "design", "professional-portfolio", "--json"], topic: "design", field: "design" },
    { arguments_: ["help", "nav", "--json"], topic: "workflow", field: "reference" },
    { arguments_: ["help", "redirects", "--json"], topic: "workflow", field: "reference" },
    { arguments_: ["help", "forms", "--json"], topic: "workflow", field: "reference" },
    { arguments_: ["help", "media", "--json"], topic: "workflow", field: "reference" },
    { arguments_: ["help", "preview", "--json"], topic: "workflow", field: "reference" },
    { arguments_: ["help", "structured-data", "--json"], topic: "workflow", field: "reference" },
    { arguments_: ["help", "theme", "--json"], topic: "presentation", field: "reference" },
    { arguments_: ["help", "appearance", "--json"], topic: "presentation", field: "reference" },
    { arguments_: ["help", "artwork", "--json"], topic: "workflow", field: "reference" },
    { arguments_: ["help", "settings", "--json"], topic: "presentation", field: "reference" },
    { arguments_: ["help", "footer", "--json"], topic: "presentation", field: "reference" },
    { arguments_: ["help", "fixture", "--json"], topic: "workflow", field: "reference" },
    { arguments_: ["help", "import", "--json"], topic: "workflow", field: "reference" },
    { arguments_: ["help", "walkthrough", "--json"], topic: "workflow", field: "reference" },
    { arguments_: ["help", "delivery", "--json"], topic: "workflow", field: "reference" },
  ];
  for (const scenario of cases) {
    await context.test(scenario.topic, async () => {
      const stdout = sink();
      assert.equal(await runCli({ arguments_: scenario.arguments_, environment: {}, stdout, stderr: sink() }), 0);
      const result = JSON.parse(stdout.read());
      assert.deepEqual(
        {
          schemaVersion: result.schemaVersion,
          ok: result.ok,
          cli: result.cli,
          verb: result.verb,
          referenceVersion: result.referenceVersion,
          topic: result.topic,
        },
        {
          schemaVersion: 1,
          ok: true,
          cli: { name: "@taprootio/site-authoring", version: CLI_VERSION },
          verb: "help",
          referenceVersion: REFERENCE_VERSION,
          topic: scenario.topic,
        },
      );
      assert.ok(result[scenario.field]);
      if (scenario.topic === "page") {
        const placement = result.page.document.integrationPlacementNode;
        assert.equal(placement.type, "integrationPlacement");
        assert.deepEqual(Object.keys(placement.attrs).sort(),
          ["componentId", "config", "configurationRevision", "installationId", "placementId"]);
        assert.match(placement.attrs.configurationRevision, /Server-assigned/);
      }
    });
  }
});

test("CLI help explains JSON-LD override authoring and connects the relevant commands", async () => {
  const output = async (...arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout, stderr: sink() }), 0);
    return stdout.read();
  };
  const topic = await output("help", "structured-data");
  for (const phrase of ["one line of inline JSON", 'beside template and data', "arrays replace", "null removes",
    "protected page keys are @id, @type, url", "protected place keys are @id, @type, name",
    "whole patch to 16384 UTF-8 bytes and each target to 8", "replaces the entire saved patch",
    "validate --structured-data", "pages push <path> --dry-run", "preview page <path> --structured-data"]) {
    assert.ok(topic.includes(phrase), phrase);
  }
  assert.match(await output("help"), /taproot-site help structured-data/u);
  for (const group of ["places", "pages"]) {
    const groupHelp = await output(group, "structured-data", "--help");
    const jsonHelp = JSON.parse(await output(group, "structured-data", "--help", "--json"));
    const actions = ["get", "set", "clear"];
    assert.equal(jsonHelp.command, `${group} structured-data`);
    assert.ok(groupHelp.includes(jsonHelp.usage));
    assert.deepEqual(jsonHelp.commands.map(({ command }) => command), actions.map((action) => `${group} structured-data ${action}`));
    for (const [index, action] of actions.entries()) {
      const leaf = await output(group, "structured-data", action, "--help");
      const leafJson = JSON.parse(await output(group, "structured-data", action, "--json", "--help"));
      assert.ok(groupHelp.includes(jsonHelp.commands[index].usage));
      assert.equal(leafJson.usage, jsonHelp.commands[index].usage);
      assert.equal(leafJson.help, leaf);
      assert.match(leaf, /taproot-site help structured-data/u);
    }
  }
  for (const type of ["article", "album", "recipe", "place-review", "free-form", "legal"]) {
    const page = await output("help", "page", type);
    assert.match(page, /structuredData\b/u);
    assert.match(page, /taproot-site help structured-data/u);
    assert.match(page, /New \.pm\.json page/u);
    assert.match(page, /"workspaceMode":"editable"/u);
  }
  assert.match(await output("help", "page", "generated"), /Use pages structured-data for overrides/u);
  assert.doesNotMatch(await output("help", "page", "free-form"), /default for a new page undefined/u);
});

test("media help shows description search and its incompatible filter", async () => {
  const stdout = sink();
  assert.equal(await runCli({ arguments_: ["help", "media"], environment: {}, stdout, stderr: sink() }), 0);
  assert.match(stdout.read(), /--query <text>.*literal text, ignoring case.*--query and --missing-description cannot be combined/u);
});

test("places help lists its subcommands in text and JSON", async () => {
  const stdout = sink();
  assert.equal(await runCli({ arguments_: ["places", "--help"], environment: {}, stdout, stderr: sink() }), 0);
  const text = stdout.read();
  const json = sink();
  assert.equal(await runCli({ arguments_: ["places", "--json", "--help"], environment: {}, stdout: json, stderr: sink() }), 0);
  const help = JSON.parse(json.read());
  assert.equal(help.command, "places");
  assert.ok(text.includes(help.usage));
  assert.deepEqual(help.commands.map(({ command }) => command), [
    "places search", "places select", "places structured-data get", "places structured-data set", "places structured-data clear",
    "places category set", "places category clear", "places category list",
  ]);
  assert.ok(help.commands.every(({ usage }) => text.includes(usage)));
});

test("legal facts exposes the same site observations in text and JSON", async () => {
  const privacy = {
    factsVersion: 1, factsHash: `sha256:${"c".repeat(64)}`,
    siteLicense: { tier: "grow", basicAnalytics: true, advancedAnalytics: false, newsletter: true },
    productionAvailable: true, newsletterSignupEnabled: false,
    facts: [{ key: "analytics.page-views", value: "enabled", detail: "First-party page-view records." }],
  };
  const run = async (flags) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_: ["legal", "facts", ...flags], environment: {}, stdout, stderr: sink(),
      handlers: { "legal facts": () => ({ ok: true, privacy }) } }), 0);
    return stdout.read();
  };
  const json = JSON.parse(await run(["--json"]));
  assert.deepEqual(json.privacy, privacy);
  const text = await run([]);
  assert.ok(text.includes(json.privacy.factsHash));
  assert.ok(text.includes(json.privacy.facts[0].detail));
  assert.match(text, /Grow.*basic analytics included.*advanced analytics unavailable.*newsletter included/iu);
});

test("legal page JSON help includes a complete editable draft example", async () => {
  const stdout = sink();
  assert.equal(await runCli({ arguments_: ["help", "page", "legal", "--json"], environment: {}, stdout, stderr: sink() }), 0);
  const { page } = JSON.parse(stdout.read());
  assert.equal(page.example.template, "legal");
  assert.equal(page.example.data.documentKey, "privacy");
  assert.equal(page.example.data.material, false);
  assert.equal(typeof page.example.data.summaryOfChanges, "string");
  assert.equal(page.example.data.body.type, "doc");
});

test("preview reference documents the homepage spelling in human and JSON forms", async () => {
  const homepageDetail =
    "The homepage's manifest path is empty; address it as '/', which resolves to that empty root path.";

  const humanOut = sink();
  assert.equal(await runCli({ arguments_: ["help", "preview"], environment: {}, stdout: humanOut, stderr: sink() }), 0);
  assert.ok(humanOut.read().includes(homepageDetail));

  const jsonOut = sink();
  assert.equal(
    await runCli({ arguments_: ["help", "preview", "--json"], environment: {}, stdout: jsonOut, stderr: sink() }),
    0,
  );
  const result = JSON.parse(jsonOut.read());
  assert.ok(result.reference.details.includes(homepageDetail));

  const verbHelpOut = sink();
  assert.equal(
    await runCli({ arguments_: ["preview", "page", "--help"], environment: {}, stdout: verbHelpOut, stderr: sink() }),
    0,
  );
  assert.ok(verbHelpOut.read().includes("The homepage is recorded with an empty path, so address it as '/'."));
});

test("preview help says previews coexist in one browser, handoffs are single-use, and names the staging host field (TR01485)", async () => {
  const output = async (...arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout, stderr: sink() }), 0);
    return stdout.read();
  };
  for (const text of [await output("help", "preview"), await output("preview", "page", "--help")]) {
    assert.match(text, /several previews of one host can stay open in one browser profile/iu);
    assert.doesNotMatch(text, /separate browser (?:profile|context)/iu);
    assert.ok(text.includes("evictedPreviews"));
    assert.match(text, /run preview page again/iu);
    assert.ok(text.includes("stagingHost"));
  }
  const help = await output("help", "preview");
  assert.ok(help.includes("reopening a link that was already opened returns 404"));
  // Status and preview help both explain the site ID staging addresses.
  for (const text of [help, await output("status", "--help")]) {
    assert.ok(text.includes("<siteId>.ontaproot.io"), text);
    assert.ok(text.includes("<siteId>.ontaproot.test"), text);
    assert.ok(text.includes("stagingHost"), text);
  }
});

test("help pages and the page workflow name the path-scoped sequence and the Deployments-page check (TR01485)", async () => {
  const output = async (...arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout, stderr: sink() }), 0);
    return stdout.read();
  };
  const sequence = /pages push <page-path>, then approve <page-path>, then check the selected pages, settings groups and navigation on the site's Deployments page, then run deploy --staging only when that whole default selection is wanted/u;
  assert.match(await output("help", "pages"), sequence);
  assert.match(JSON.parse(await output("help", "pages", "--json")).changeSequence, sequence);
  // The free-form page workflow steps agree: the bare forms are named as the whole-workspace ones.
  const workflow = await output("help", "page", "free-form");
  assert.match(workflow, /pages push: .*pages push <page-path>.*with none, every workspace page is sent/u);
  assert.match(workflow, /approve \[page-path\.\.\.\]: .*with none, every eligible tracked draft is approved/u);
  assert.match(workflow, /deploy --staging: .*Deployments page/u);
  assert.match(await output("approve", "--help"), /After a path-scoped approve, check the selected pages/u);
  assert.match(await output("pages", "meta", "set", "--help"), sequence);
});

test("recipe page help names both publishing settings and explains fragment limits", async () => {
  const json = sink();
  assert.equal(await runCli({ arguments_: ["help", "page", "recipe", "--json"], environment: {}, stdout: json, stderr: sink() }), 0);
  const { page } = JSON.parse(json.read());
  assert.deepEqual(page.fixedValues.find((entry) => entry.name === "recipe.anchor"), {
    name: "recipe.anchor",
    value: "#recipe",
    where: "the recipe card on every recipe page that renders it",
    source: "recipe card",
  });
  const note = page.document.note;
  for (const phrase of [
    "recipeJumpControl",
    "recipeTagsIcon",
    "A default-height sticky header can cover the top of the card",
    "Member-only recipes have no jump control",
    "before the card decrypts can leave the reader at the top",
  ]) {
    assert.ok(note.includes(phrase), phrase);
  }
  const human = sink();
  assert.equal(await runCli({ arguments_: ["help", "page", "recipe"], environment: {}, stdout: human, stderr: sink() }), 0);
  assert.ok(human.read().includes(note));
});

test("appearance reference requires scheme-specific header-logo contrast checks", async () => {
  const stdout = sink();
  assert.equal(
    await runCli({ arguments_: ["help", "appearance", "--json"], environment: {}, stdout, stderr: sink() }),
    0,
  );
  const result = JSON.parse(stdout.read());
  assert.match(result.reference.logoContrastContract, /lightLogoId against the rendered light-scheme header/u);
  assert.match(result.reference.logoContrastContract, /darkLogoId against the rendered dark-scheme header/u);
  assert.match(result.reference.logoContrastContract, /desktop and compact\/mobile widths/u);
  assert.match(result.reference.logoContrastContract, /Transparent pixels provide no contrast/u);
  assert.match(result.reference.logoContrastContract, /supply scheme-specific logo assets/u);
  assert.match(result.reference.logoContract, /genuine alpha/u);
  assert.match(result.reference.faviconContract, /brand\.faviconId/u);
  assert.match(result.reference.faviconContract, /16 and 32 pixels/u);
});

test("appearance help explains measured contrast and missing evidence", async () => {
  const json = sink();
  assert.equal(await runCli({ arguments_: ["help", "appearance", "--json"], environment: {}, stdout: json, stderr: sink() }), 0);
  const contract = JSON.parse(json.read()).reference.chromeContrastContract;
  assert.match(contract, /Text needs 4\.5:1\. Icons and focus indicators need 3:1/u);
  assert.match(contract, /background artwork and states outside the audited interactions/u);
  assert.match(contract, /a staged edit to a live page or a truncated inventory can leave its production path unknown/iu);
  assert.match(contract, /Approved pages count as links.*skippedNavigationLinks.*draft_page, missing_page or unknown_path/u);
  assert.match(contract, /Settings-only Docs validation lacks the navigation and page inventory/u);
  assert.match(contract, /Navigation contrast was not checked because navigation information was unavailable/u);
  const human = sink();
  assert.equal(await runCli({ arguments_: ["help", "appearance"], environment: {}, stdout: human, stderr: sink() }), 0);
  assert.ok(human.read().includes(contract));
});

test("reference help reports stable usage errors with valid alternatives", async (context) => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "taproot-site-reference-output-"));
  context.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const outputPath = path.join(temporaryDirectory, "github-output");
  await writeFile(outputPath, "");
  const cases = [
    {
      arguments_: ["help", "widgets", "--json"],
      code: "help.topic_unknown",
      alternatives: [
        "pages",
        "page",
        "structured-data",
        "sections",
        "components",
        "component",
        "designs",
        "design",
        "nav",
        "redirects",
        "forms",
        "marketing",
        "link",
        "analytics",
        "media",
        "preview",
        "schedule",
        "social",
        "tasks",
        "notify",
        "delivery",
        "walkthrough",
        "theme",
        "tokens",
        "appearance",
        "artwork",
        "settings",
        "footer",
        "import",
        "fonts",
        "fixture",
      ],
    },
    {
      arguments_: ["help", "fonts", "gothic", "--json"],
      code: "help.font_category_unknown",
      alternatives: ["sans-serif", "display", "serif", "handwriting", "monospace"],
    },
    {
      arguments_: ["help", "page", "poem", "--json"],
      code: "help.page_type_unknown",
      alternatives: ["free-form", "article", "recipe", "album", "place-review", "generated", "legal"],
    },
    {
      arguments_: ["help", "component", "carousel", "--json"],
      code: "help.component_type_unknown",
      alternatives: [
        "hero-section",
        "cta",
        "testimonial",
        "feature-grid",
        "spacer",
        "latest-posts",
        "card-grid",
        "image-banner",
        "form",
        "video",
        "video-embed",
        "image-row",
        "product-grid",
        "social-links",
      ],
    },
    {
      arguments_: ["help", "design", "award-winning-clone", "--json"],
      code: "help.design_type_unknown",
      alternatives: [
        "professional-portfolio",
        "bold-consumer-brand",
        "editorial-publication",
        "local-service",
        "cultural-events",
        "community-directory",
      ],
    },
  ];
  for (const scenario of cases) {
    await context.test(scenario.code, async () => {
      const stdout = sink();
      const stderr = sink();
      const exitCode = await runCli({
        arguments_: scenario.arguments_,
        environment: { GITHUB_OUTPUT: outputPath },
        stdout,
        stderr,
      });
      assert.equal(exitCode, 2);
      assert.deepEqual(JSON.parse(stdout.read()).error, {
        code: scenario.code,
        alternatives: scenario.alternatives,
      });
      for (const alternative of scenario.alternatives) assert.match(stderr.read(), new RegExp(alternative, "u"));
      assert.equal(await readFile(outputPath, "utf8"), "");
    });
  }
});

test("help fonts lists the catalog's categories, then one category's families within the output bound", async () => {
  const capture = async (arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, stdout, stderr: sink() }), 0);
    return stdout.read();
  };
  const overview = JSON.parse(await capture(["help", "fonts", "--json"])).fonts;
  assert.equal(
    overview.categories.reduce((total, entry) => total + entry.familyCount, 0),
    overview.familyCount,
  );
  for (const { category, familyCount, helpCommand } of overview.categories) {
    assert.equal(helpCommand, `taproot-site help fonts ${category}`);
    // The largest category has to fit one result, whose bound is the
    // step-output limit; an Espalier catalog update that outgrows it fails
    // here, not for an agent.
    const json = await capture(["help", "fonts", category, "--json"]);
    assert.ok(
      Buffer.byteLength(json, "utf8") <= LIMITS.githubOutputBytes,
      `${category} is ${Buffer.byteLength(json, "utf8")} bytes`,
    );
    const { fonts } = JSON.parse(json);
    assert.equal(fonts.category, category);
    assert.equal(fonts.families.length, familyCount);
  }
  const inter = JSON.parse(await capture(["help", "fonts", "sans-serif", "--json"])).fonts.families
    .find((entry) => entry.family === "Inter");
  // Inter has the optical-size axis, so help marks it with its range (TR01476).
  assert.deepEqual(inter, {
    family: "Inter", weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], opticalSize: { min: 14, max: 32 },
  });
  assert.match(await capture(["help", "fonts", "monospace"]), /Azeret Mono\s+100 200 300 400/u);
  assert.match(await capture(["help", "fonts", "handwriting"]), /Molle\s+none \(italic only; cannot be used\)/u);
  assert.match(await capture(["help", "theme"]), /help fonts/u);
});

test("reference help rejects malformed topic shapes with help.usage", async (context) => {
  for (
    const arguments_ of [
      ["help", "page"],
      ["help", "component"],
      ["help", "pages", "free-form"],
      ["help", "components", "hero-section"],
      ["help", "footer", "extra"],
      ["help", "settings", "extra"],
      ["help", "redirects", "gone"],
      ["help", "analytics", "sources"],
      ["help", "social", "submit"],
      ["help", "tasks", "start"],
      ["help", "notify", "extra"],
      ["help", "fonts", "serif", "display"],
      ["help", "components", "--json", "--json"],
      ["help", "components", "--quiet"],
    ]
  ) {
    await context.test(arguments_.join(" "), async () => {
      const stdout = sink();
      assert.equal(await runCli({ arguments_, environment: {}, stdout, stderr: sink() }), 2);
      assert.equal(JSON.parse(stdout.read()).error.code, "help.usage");
    });
  }
});

test("config-prefixed reference help succeeds and, on a fault, never writes GITHUB_OUTPUT", async (context) => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "taproot-site-help-output-"));
  context.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const outputPath = path.join(temporaryDirectory, "github-output");
  const initialOutput = "caller-owned-output\n";
  await writeFile(outputPath, initialOutput);

  // TR01485 F12: help reads no configuration, so a leading --config is accepted and ignored.
  const stdout = sink();
  const exitCode = await runCli({
    arguments_: ["--config", "site.json", "help", "pages"],
    environment: { GITHUB_OUTPUT: outputPath },
    stdout,
    stderr: sink(),
  });
  assert.equal(exitCode, 0);
  assert.match(stdout.read(), /^Page types:/u);

  const refused = sink();
  assert.equal(await runCli({
    arguments_: ["--config", "site.json", "help", "no-such-topic"],
    environment: { GITHUB_OUTPUT: outputPath },
    stdout: refused,
    stderr: sink(),
  }), 2);
  assert.equal(JSON.parse(refused.read()).error.code, "help.topic_unknown");
  assert.equal(await readFile(outputPath, "utf8"), initialOutput);
});

test("help and changelog accept --config before or after them and never read it (TR01485 F12)", async (context) => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "taproot-site-ignored-config-"));
  context.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  // Neither path exists: a verb that read it would fail.
  const missing = path.join(temporaryDirectory, "missing-site.json");
  const environment = { XDG_CONFIG_HOME: temporaryDirectory, HOME: temporaryDirectory };
  const run = async (arguments_) => {
    const stdout = sink();
    const stderr = sink();
    const exitCode = await runCli({ arguments_, environment, stdout, stderr });
    return { exitCode, stdout: stdout.read(), stderr: stderr.read() };
  };
  for (const verbArguments of [["help", "theme", "esp-heading", "--json"], ["help", "fonts", "serif"], ["changelog"]]) {
    const plain = await run(verbArguments);
    assert.equal(plain.exitCode, 0, plain.stderr);
    const [verb, ...rest] = verbArguments;
    for (const arguments_ of [["--config", missing, verb, ...rest], [verb, ...rest, "--config", missing], [verb, "--config", missing, ...rest]]) {
      const configured = await run(arguments_);
      assert.equal(configured.exitCode, 0, `${arguments_.join(" ")}: ${configured.stderr}`);
      assert.equal(configured.stdout, plain.stdout, arguments_.join(" "));
    }
  }

  // The option still needs one usable value, and only once.
  for (const arguments_ of [
    ["help", "pages", "--config"],
    ["changelog", "--config"],
    ["--config", missing, "help", "pages", "--config", missing],
    ["--config", missing, "changelog", "--config", missing],
  ]) {
    const refused = await run(arguments_);
    assert.equal(refused.exitCode, 2, arguments_.join(" "));
    assert.match(JSON.parse(refused.stdout).error.code, /^cli\.(config_option|duplicate_option)$/u);
  }
  // Another offline verb that reads no configuration still refuses it.
  const other = await run(["--config", missing, "validate", "fixture"]);
  assert.equal(other.exitCode, 2);
  assert.equal(JSON.parse(other.stdout).error.code, "cli.config_option");
});

test("--quiet suppresses progress and nothing else", async () => {
  for (const quiet of [false, true]) {
    const stdout = sink();
    const stderr = sink();
    const exitCode = await runCli({
      arguments_: quiet ? ["status", "--quiet"] : ["status"],
      environment: {},
      stdout,
      stderr,
      handlers: {
        status: async (invocation) => {
          invocation.onProgress("Reading deployments.");
          return successResult("status");
        },
      },
    });
    assert.equal(exitCode, 0);
    assert.deepEqual(JSON.parse(stdout.read()), successResult("status"));
    assert.equal(stderr.read(), quiet ? "" : "Reading deployments.\n");
  }
});

test("emits one JSON result and collision-safe GitHub Actions outputs", async (testContext) => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "taproot-site-output-"));
  testContext.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const outputPath = path.join(temporaryDirectory, "github-output");
  await writeFile(outputPath, "");
  const stdout = sink();
  const exitCode = await runCli({
    arguments_: ["pull", "--quiet"],
    environment: { GITHUB_OUTPUT: outputPath, TAPROOT_SITE_KEY: "never-emitted" },
    stdout,
    stderr: sink(),
    handlers: { pull: async () => successResult("pull") },
  });
  assert.equal(exitCode, 0);
  assert.deepEqual(JSON.parse(stdout.read()), successResult("pull"));
  const githubOutput = await readFile(outputPath, "utf8");
  assert.match(githubOutput, /^taproot_site_result<<taproot_site_[0-9a-f]{32}\n/u);
  assert.match(githubOutput, /\ntaproot_site_verb=pull\n$/u);
  assert.doesNotMatch(`${stdout.read()}${githubOutput}`, /never-emitted/u);
});

test("preserves preview recovery identity when GitHub output fails after minting", async (testContext) => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "taproot-site-preview-output-"));
  testContext.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const stdout = sink();
  const secretUrl = `https://preview.example/_taproot/preview/pages/${PAGE_ID}/${SNAPSHOT_ID}?handoff=secret`;
  const siteId = "22222222-3333-4444-8555-666666666666";
  const expiresAt = "2026-08-24T20:00:00.000Z";
  const exitCode = await runCli({
    arguments_: ["preview", "page", PAGE_ID, "--json"],
    environment: { GITHUB_OUTPUT: path.join(temporaryDirectory, "missing-output") },
    stdout,
    stderr: sink(),
    handlers: {
      "preview page": async () => ({
        ...successResult("preview page"),
        siteId,
        pageId: PAGE_ID,
        snapshotId: SNAPSHOT_ID,
        expiresAt,
        url: secretUrl,
      }),
    },
  });

  assert.equal(exitCode, 1);
  const actualWithTimingFields12 = JSON.parse(stdout.read()).error;
  assert.deepEqual(actualWithTimingFields12, {
    code: "output.github_missing",
    preview: { siteId, pageId: PAGE_ID, snapshotId: SNAPSHOT_ID, expiresAt: actualWithTimingFields12["preview"]["expiresAt"] },
  });
  assertTimeCloseTo(Date.parse(actualWithTimingFields12["preview"]["expiresAt"]), Date.parse(expiresAt));
  assert.equal(stdout.read().includes(secretUrl), false);
});

test("a failed output write after a batch preview names every snapshot and no handoff URL", async (testContext) => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "taproot-site-preview-batch-output-"));
  testContext.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const stdout = sink();
  const siteId = "22222222-3333-4444-8555-666666666666";
  const entries = ["4", "5"].map((digit) => ({
    pageId: `${digit.repeat(8)}-bbbb-4ccc-8ddd-eeeeeeeeeeee`,
    snapshotId: `${digit.repeat(8)}-cccc-4ddd-8eee-ffffffffffff`,
    expiresAt: "2026-08-24T20:00:00.000Z",
    revision: digit === "4" ? "draft" : "approved",
    url: `https://preview.example/_taproot/preview/pages/${digit}?handoff=secret-${digit}`,
  }));
  const exitCode = await runCli({
    arguments_: ["preview", "page", "a", "b", "--json"],
    environment: { GITHUB_OUTPUT: path.join(temporaryDirectory, "missing-output") },
    stdout,
    stderr: sink(),
    handlers: {
      "preview page": async () => ({ ...successResult("preview page"), siteId, previews: entries }),
    },
  });

  assert.equal(exitCode, 1);
  const { error } = JSON.parse(stdout.read());
  assert.equal(error.code, "output.github_missing");
  assert.deepEqual(
    error.previews.map((entry) => [entry.pageId, entry.snapshotId, entry.revision, entry.siteId]),
    entries.map((entry) => [entry.pageId, entry.snapshotId, entry.revision, siteId]),
  );
  assert.equal("preview" in error, false);
  assert.equal(stdout.read().includes("secret-"), false);
});

test("unexpected failures redact tokens, capability URLs, and workspace contents", async () => {
  const secrets = [
    "tr_live_site_authoring_secret",
    "https://objects.example/upload?signature=secret",
    "private page body contents",
    "unrelated-environment-secret",
  ];
  const stdout = sink();
  const stderr = sink();
  const exitCode = await runCli({
    arguments_: ["pages", "push"],
    environment: {
      TAPROOT_SITE_KEY: secrets[0],
      UNRELATED_SECRET: secrets[3],
    },
    stdout,
    stderr,
    handlers: {
      "pages push": async () => {
        throw new Error(secrets.join(" "));
      },
    },
  });
  assert.equal(exitCode, 1);
  assert.equal(JSON.parse(stdout.read()).error.code, "site.failed");
  for (const secret of secrets) {
    assert.doesNotMatch(
      `${stdout.read()}${stderr.read()}`,
      new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u"),
    );
  }
});

test("strips terminal controls from stable fields and human diagnostics", async () => {
  const stdout = sink();
  const stderr = sink();
  const exitCode = await runCli({
    arguments_: ["approve"],
    environment: {},
    stdout,
    stderr,
    handlers: {
      approve: async () => {
        throw new SiteAuthoringError("api.request_rejected", "invalid\nsecond-line", { field: "Path\rspoof" });
      },
    },
  });
  assert.equal(exitCode, 1);
  assert.deepEqual(JSON.parse(stdout.read()).error, { code: "api.request_rejected", field: "Pathspoof" });
  assert.equal(
    stderr.read(),
    "taproot-site failed [api.request_rejected] field=Pathspoof: invalidsecond-line\n",
  );
  assert.doesNotMatch(stderr.read().slice(0, -1), /[\r\n]/u);
});

test("refuses a verb result that is not a serializable result object", async () => {
  const stdout = sink();
  const exitCode = await runCli({
    arguments_: ["status"],
    environment: {},
    stdout,
    stderr: sink(),
    handlers: { status: async () => undefined },
  });
  assert.equal(exitCode, 1);
  assert.equal(JSON.parse(stdout.read()).error.code, "output.result_invalid");
});

test("on a terminal, the wait line is wiped before the failure text and the JSON, and never reaches stdout", async () => {
  const stdout = sink();
  const stderrWrites = [];
  const stderr = { isTTY: true, columns: 120, write: (chunk) => stderrWrites.push(chunk) };

  const exitCode = await runCli({
    arguments_: ["deploy", "--staging"],
    environment: { TAPROOT_SITE_KEY: "key" },
    cwd: "/workspace",
    stdout,
    stderr,
    handlers: {
      deploy: async (invocation) => {
        invocation.onProgress("Waiting for the deployment (DEPLOYMENT_STATUS_GENERATING).", {
          phase: "DEPLOYMENT_STATUS_GENERATING",
        });
        throw new SiteAuthoringError("deploy.failed", "The deployment failed: Files: no root page.");
      },
    },
  });

  assert.equal(exitCode, 1);
  const text = stderrWrites.join("");
  assert.doesNotMatch(stdout.read(), /\u001B|Waiting for the deployment/u);
  // The in-place line is erased before the failure text is written.
  assert.match(text, /Waiting for the deployment \(GENERATING\)[^\n]*\r\u001B\[2K[^\n]*The deployment failed/u);
});

test("off a terminal, a wait writes plain lines to stderr and no control characters", async () => {
  const stderrWrites = [];
  const stderr = { isTTY: false, write: (chunk) => stderrWrites.push(chunk) };

  await runCli({
    arguments_: ["deploy", "--staging"],
    environment: { TAPROOT_SITE_KEY: "key" },
    cwd: "/workspace",
    stdout: sink(),
    stderr,
    handlers: {
      deploy: async (invocation) => {
        invocation.onProgress("Waiting for the deployment (DEPLOYMENT_STATUS_GENERATING).", {
          phase: "DEPLOYMENT_STATUS_GENERATING",
        });
        invocation.onProgress("Waiting for the deployment (DEPLOYMENT_STATUS_GENERATING).", {
          phase: "DEPLOYMENT_STATUS_GENERATING",
        });
        return successResult("deploy");
      },
    },
  });

  assert.equal(stderrWrites.join(""), "Waiting for the deployment (DEPLOYMENT_STATUS_GENERATING).\n");
});

test("every verb and topic that hands out a staging review says how long it lasts (TR01237)", async () => {
  const helpText = async (arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, stdout, stderr: sink() }), 0);
    return stdout.read().replace(/\s+/gu, " ");
  };
  for (const arguments_ of [["staging", "review", "--help"], ["deploy", "--help"]]) {
    assert.ok((await helpText(arguments_)).includes(STAGING_REVIEW_SESSION_NOTE), arguments_.join(" "));
  }
  for (const topic of ["preview", "redirects", "delivery", "walkthrough"]) {
    const text = await helpText(["help", topic]);
    assert.ok(text.includes(STAGING_REVIEW_SESSION_NOTE) || text.includes("help preview"), topic);
  }
});

test("--describe-missing-images is accepted by pages push alone, with or without --dry-run", async () => {
  let received;
  const capture = { "pages push": async (invocation) => { received = invocation; return { ok: true, verb: "pages push" }; } };
  for (const arguments_ of [["pages", "push", "--describe-missing-images"], ["pages", "push", "--dry-run", "--describe-missing-images"]]) {
    received = undefined;
    const out = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout: out, stderr: sink(), handlers: capture }), 0);
    assert.equal(received.describeMissingImages, true);
  }
  received = undefined;
  assert.equal(await runCli({ arguments_: ["pages", "push"], environment: {}, stdout: sink(), stderr: sink(), handlers: capture }), 0);
  assert.equal(Object.hasOwn(received, "describeMissingImages"), false);

  // Only the verb that declares it advertises or accepts the flag.
  for (const verb of [["pages", "delete"], ["plan"], ["apply"], ["pages", "meta", "set"]]) {
    const help = sink();
    await runCli({ arguments_: [...verb, "--help"], stdout: help, stderr: sink() });
    assert.doesNotMatch(help.read(), /--describe-missing-images/u, verb.join(" "));
  }
  for (const arguments_ of [["plan", "--describe-missing-images"], ["apply", "--describe-missing-images", "--plan", "x"], ["pages", "delete", "about", "--describe-missing-images"]]) {
    const out = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout: out, stderr: sink() }), 2, arguments_.join(" "));
    assert.equal(JSON.parse(out.read()).error.code, "cli.unknown_option");
  }
  const twice = sink();
  assert.equal(await runCli({ arguments_: ["pages", "push", "--describe-missing-images", "--describe-missing-images"], environment: {}, stdout: twice, stderr: sink() }), 2);
  assert.equal(JSON.parse(twice.read()).error.code, "cli.duplicate_option");
});

test("pages meta set takes --display-author and --structured-data-person, each on its own", async () => {
  let received;
  const capture = { "pages meta set": async (invocation) => { received = invocation; return { ok: true, verb: "pages meta set" }; } };
  const run = async (...rest) => {
    received = undefined;
    const out = sink();
    const exitCode = await runCli({ arguments_: ["pages", "meta", "set", "about", ...rest], environment: {}, stdout: out, stderr: sink(), handlers: capture });
    return { exitCode, out: out.read() };
  };

  // Alone, neither is refused as nothing to set.
  assert.equal((await run("--display-author", "jane-doe")).exitCode, 0);
  assert.equal(received.metaDisplayAuthor, "jane-doe");
  assert.equal(Object.hasOwn(received, "metaStructuredDataPerson"), false);
  assert.equal((await run("--display-author", "")).exitCode, 0);
  assert.equal(received.metaDisplayAuthor, "");
  assert.equal((await run("--structured-data-person", "false")).exitCode, 0);
  assert.equal(received.metaStructuredDataPerson, false);
  assert.equal((await run("--structured-data-person", "true")).exitCode, 0);
  assert.equal(received.metaStructuredDataPerson, true);

  // Only true and false are values, and each option may be named once.
  for (const [rest, code] of [
    [["--structured-data-person", "yes"], "pages.structured_data_person_invalid"],
    [["--structured-data-person"], "pages.structured_data_person_invalid"],
    [["--structured-data-person", "true", "--structured-data-person", "false"], "cli.duplicate_option"],
    [["--display-author", "a", "--display-author", "b"], "cli.duplicate_option"],
  ]) {
    const refused = await run(...rest);
    assert.equal(refused.exitCode, 2, rest.join(" "));
    assert.equal(JSON.parse(refused.out).error.code, code, rest.join(" "));
    assert.equal(received, undefined);
  }
});

test("pages meta set takes --card-context on its own, including an empty value that clears (TR01474)", async () => {
  let received;
  const capture = { "pages meta set": async (invocation) => { received = invocation; return { ok: true, verb: "pages meta set" }; } };
  const run = async (...rest) => {
    received = undefined;
    const out = sink();
    const exitCode = await runCli({ arguments_: ["pages", "meta", "set", "recipes", ...rest], environment: {}, stdout: out, stderr: sink(), handlers: capture });
    return { exitCode, out: out.read() };
  };

  // Alone it is not refused as nothing to set, and an empty value is the clear.
  assert.equal((await run("--card-context", "band")).exitCode, 0);
  assert.equal(received.metaCardContext, "band");
  assert.equal((await run("--card-context", "")).exitCode, 0);
  assert.equal(received.metaCardContext, "");
  assert.equal((await run("--title", "Recipes")).exitCode, 0);
  assert.equal(Object.hasOwn(received, "metaCardContext"), false);

  for (const [rest, code] of [
    [["--card-context", "a", "--card-context", "b"], "cli.duplicate_option"],
    [["--card-context"], "cli.meta_option"],
    [["--card-context", "bad\u0007name"], "cli.meta_option"],
    [[], "pages.meta_nothing_to_set"],
  ]) {
    const refused = await run(...rest);
    assert.equal(refused.exitCode, 2, rest.join(" "));
    assert.equal(JSON.parse(refused.out).error.code, code, rest.join(" "));
    assert.equal(received, undefined);
  }
});

test("authors add and set take a repeatable --same-as, and set takes --no-same-as, each on its own (TR01465)", async () => {
  let received;
  const capture = {
    "authors add": async (invocation) => { received = invocation; return { ok: true, verb: "authors add" }; },
    "authors set": async (invocation) => { received = invocation; return { ok: true, verb: "authors set" }; },
  };
  const run = async (verb, ...rest) => {
    received = undefined;
    const out = sink();
    const exitCode = await runCli({
      arguments_: ["authors", verb, "jane-doe", ...rest], environment: {}, stdout: out, stderr: sink(), handlers: capture,
    });
    return { exitCode, out: out.read() };
  };
  const linkedin = "https://www.linkedin.com/in/jane";
  const github = "https://github.com/jane";

  // Alone, each reaches the handler (the guards that run after parsing count them as a change).
  assert.equal((await run("set", "--same-as", linkedin)).exitCode, 0);
  assert.deepEqual(received.authorSameAs, [linkedin]);
  assert.equal(Object.hasOwn(received, "authorNoSameAs"), false);
  assert.equal((await run("set", "--no-same-as")).exitCode, 0);
  assert.equal(received.authorNoSameAs, true);
  assert.equal(Object.hasOwn(received, "authorSameAs"), false);

  // A repeat is accepted and keeps its order, on add as well as set; the other author options still refuse one.
  assert.equal((await run("set", "--same-as", linkedin, "--same-as", github)).exitCode, 0);
  assert.deepEqual(received.authorSameAs, [linkedin, github]);
  assert.equal((await run("add", "--name", "Jane", "--same-as", github, "--same-as", linkedin)).exitCode, 0);
  assert.deepEqual(received.authorSameAs, [github, linkedin]);
  const repeated = await run("set", "--name", "A", "--name", "B");
  assert.equal(JSON.parse(repeated.out).error.code, "cli.duplicate_option");

  // Each value keeps the author options' bounds: an empty or option-like value is a usage error.
  for (const rest of [["--same-as"], ["--same-as", ""], ["--same-as", "--no-same-as"]]) {
    const refused = await run("set", ...rest);
    assert.equal(refused.exitCode, 2, rest.join(" "));
    assert.equal(JSON.parse(refused.out).error.code, "cli.author_option", rest.join(" "));
    assert.equal(received, undefined);
  }

  // Only set clears, and only once.
  const added = await run("add", "--name", "Jane", "--no-same-as");
  assert.equal(added.exitCode, 2);
  assert.equal(received, undefined);
  assert.equal((await run("set", "--no-same-as", "--no-same-as")).exitCode, 2);
});

test("the authors help and the free-form page help describe the profile links and the page Person keys (TR01465)", async () => {
  const output = async (...arguments_) => {
    const stdout = sink();
    assert.equal(await runCli({ arguments_, environment: {}, stdout, stderr: sink() }), 0);
    return stdout.read().replace(/\s+/gu, " ");
  };
  const listHelp = await output("authors", "list", "--help");
  const setHelp = await output("authors", "set", "--help");
  const addHelp = await output("authors", "add", "--help");
  assert.match(listHelp, /site authors, including those linked to members/u);
  assert.match(addHelp, /Create an added site author/u);
  for (const text of [setHelp, addHelp]) {
    assert.match(text, /--same-as <url>/u);
    assert.match(text, /authors\.same_as_invalid/u);
    assert.match(text, /cli\.taproot_outdated/u);
  }
  assert.match(setHelp, /--no-same-as/u);
  assert.match(setHelp, /authors\.same_as_conflict/u);

  const metaHelp = await output("pages", "meta", "set", "--help");
  assert.match(metaHelp, /pages\.meta_free_form_only/u);
  assert.match(metaHelp, /shows no byline/u);
  assert.match(metaHelp, /uses the owner's site author when the owner is a current site member/u);
  const freeForm = await output("help", "page", "free-form");
  assert.match(freeForm, /displayAuthor/u);
  assert.match(freeForm, /structuredDataPerson/u);
  const { workspace } = JSON.parse(await output("help", "page", "free-form", "--json")).page;
  assert.match(workspace.formats.find((format) => format.extension === ".pm.json").metadataSource, /--display-author\/--structured-data-person/u);
  assert.match(workspace.sourceRule.authorship, /--same-as/u);
  assert.match(workspace.sourceRule.authorship, /cli\.taproot_outdated/u);
  assert.match(workspace.sourceRule.authorship, /pull records the saved handle/u);
});
