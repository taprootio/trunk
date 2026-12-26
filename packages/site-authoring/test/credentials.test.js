import { assertTimeCloseTo } from "../test-support/timing.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { changelogEntryFor } from "../src/changelog.js";
import { runCli } from "../src/cli.js";
import {
  changelogCommandSince,
  CLI_UPGRADE_REFUSAL_FIELD,
  CLI_VERSION,
  EXTERNAL_WRITES_SETTING_KEY,
  EXTERNAL_WRITES_SETTING_LOCATION,
  LIMITS,
  REFUSAL_CLI_OUTDATED,
} from "../src/constants.js";
import { readCredentialStore, saveCredential } from "../src/credentials.js";
import { SiteAuthoringError } from "../src/errors.js";
import { openSession, warnIfExternalWritesPaused } from "../src/session.js";
import { linkBuild } from "../src/verbs/link-build.js";
import { login } from "../src/verbs/login.js";
import { logout } from "../src/verbs/logout.js";
import { sites } from "../src/verbs/sites.js";
import { status } from "../src/verbs/status.js";
import { mediaUpload } from "../src/verbs/media-upload.js";
import { use } from "../src/verbs/use.js";
import { whoami } from "../src/verbs/whoami.js";

// ---------------------------------------------------------------------------
// The values that must never leave this process
// ---------------------------------------------------------------------------

const SITE_ID = "aaaa1111-bbbb-4111-8111-cccc11111111";
const ACCOUNT_ID = "eeee5555-ffff-4555-8555-aaaa55555555";
const OTHER_SITE_ID = "bbbb2222-cccc-4222-8222-dddd22222222";
const API_BASE_URL = "https://app.taproot.test/api";
const API_ORIGIN = "https://app.taproot.test";
const OTHER_API_ORIGIN = "https://app.taproot.io";
const KEY_ID = "dddd4444-eeee-4444-8444-ffff44444444";
const KEY_PREFIX = "tr_live_ab12cd34...";
const KEY_EXPIRES_AT = "2026-12-31T23:59:59.000Z";
// The three values the flow must never emit: the minted secret, the device code
// that can redeem it, and a key already sitting in the store.
const RAW_KEY = "tr_live_ab12cd34MintedSecretThatMustNeverBeLogged";
const STORED_KEY = "tr_live_zz99yy88_stored_secret_that_must_never_be_logged";
const DEVICE_CODE = "D".repeat(43);
const USER_CODE = "BCDF-2345";
// The approval URL deliberately carries no code: the owner types it, which is
// the device flow's proof that the approver can see this terminal.
const VERIFICATION_URL = `${API_ORIGIN}/authorize-cli`;

const START_PATH = "/api/v1/site-authoring/cli-authorizations";
const CLAIM_PATH = "/api/v1/site-authoring/cli-authorizations/claim";
const EXCHANGE_PATH = "/api/v1/site-authoring/tokens:exchange";
const EXCHANGED_KEY = "tr_live_exchanged0000000000000000000000000000";
const EXCHANGED_KEY_ID = "cccc3333-dddd-4333-8333-eeee33333333";

/**
 * Every site-scoped verb now reaches its site credential by exchanging the
 * stored sign-in for one (TR00645), so a wire that serves a site verb has to
 * serve the exchange too.
 */
function exchangeRoute(overrides = {}) {
  return {
    method: "POST",
    pathname: EXCHANGE_PATH,
    reply: {
      rawKey: EXCHANGED_KEY,
      keyId: EXCHANGED_KEY_ID,
      keyPrefix: "tr_live_ex99ab88...",
      siteId: SITE_ID,
      expiresAt: "2026-12-31T23:59:59.000Z",
      capabilities: ["delegation.content", "delegation.deployments", "delegation.design"],
    },
    ...overrides,
  };
}
const READINESS = /\/publishing\/readiness$/u;
const DEPLOYMENTS = /\/deployments$/u;
const SITE_IMAGES = /\/sites\/[^/]+\/images$/u;

const PENDING = { status: "CLI_AUTHORIZATION_CLAIM_STATUS_PENDING" };
const ISSUED = {
  status: "CLI_AUTHORIZATION_CLAIM_STATUS_ISSUED",
  rawKey: RAW_KEY,
  keyId: KEY_ID,
  keyPrefix: KEY_PREFIX,
  keyExpiresAt: KEY_EXPIRES_AT,
  accountId: ACCOUNT_ID,
};

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

/**
 * A project with a configuration, plus a private XDG_CONFIG_HOME. The store
 * location is resolved from the *injected* environment, never `process.env`, so
 * every test here is fully isolated from whatever the machine running it has
 * logged in to — and nothing mutates the process it runs in.
 */
async function fixture(testContext, { siteId = SITE_ID } = {}) {
  const base = await mkdtemp(path.join(os.tmpdir(), "taproot-site-credentials-"));
  testContext.after(() => rm(base, { recursive: true, force: true }));
  const root = await realpath(base);
  const project = path.join(root, "project");
  const configHome = path.join(root, "config-home");
  await mkdir(path.join(project, "site"), { recursive: true });
  await mkdir(configHome, { recursive: true });
  await writeFile(
    path.join(project, "taproot-site.json"),
    `${JSON.stringify({ configVersion: 1, siteId, workspaceDir: "site" })}\n`,
  );
  // The endpoint is machine state since TR00645: set the way `env local` sets
  // it, inside this fixture's own XDG_CONFIG_HOME.
  await mkdir(path.join(configHome, "taproot-site"), { recursive: true });
  await writeFile(
    path.join(configHome, "taproot-site", "settings.json"),
    `${JSON.stringify({ schemaVersion: 1, apiBaseUrl: API_BASE_URL })}\n`,
  );
  return {
    root,
    project,
    configHome,
    configPath: path.join(project, "taproot-site.json"),
    environment: { XDG_CONFIG_HOME: configHome },
    storePath: path.join(configHome, "taproot-site", "credentials.json"),
    storeDirectory: path.join(configHome, "taproot-site"),
  };
}

function jsonResponse(value, httpStatus = 200) {
  return new Response(JSON.stringify(value), {
    status: httpStatus,
    headers: { "content-type": "application/json" },
  });
}

function api(routes) {
  const calls = [];
  return {
    calls,
    fetch: async (url, init = {}) => {
      const target = new URL(url);
      const method = init.method ?? "GET";
      const call = {
        method,
        pathname: target.pathname,
        search: target.searchParams,
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
        headers: init.headers,
      };
      calls.push(call);
      for (const route of routes) {
        if (route.method !== method) continue;
        const matches = typeof route.pathname === "string"
          ? route.pathname === target.pathname
          : route.pathname.test(target.pathname);
        if (!matches) continue;
        const value = typeof route.reply === "function" ? route.reply(call, calls) : route.reply;
        return value instanceof Response ? value : jsonResponse(value);
      }
      throw new Error(`unrouted ${method} ${target.pathname}`);
    },
  };
}

function clock(start = 1_700_000_000_000) {
  let value = start;
  return {
    now: () => value,
    sleep: async (milliseconds) => {
      value += milliseconds;
    },
  };
}

function invoke(site, wire, extra = {}) {
  const progress = [];
  const timing = clock();
  return {
    progress,
    timing,
    invocation: {
      cwd: site.project,
      configPath: site.configPath,
      environment: site.environment,
      quiet: false,
      onProgress: (message) => progress.push(message),
      fetch: wire.fetch,
      sleep: timing.sleep,
      now: timing.now,
      timeoutSignal: () => new AbortController().signal,
      ...extra,
    },
  };
}

/** The start route every login scenario shares. */
function startRoute(overrides = {}) {
  return {
    method: "POST",
    pathname: START_PATH,
    reply: {
      deviceCode: DEVICE_CODE,
      userCode: USER_CODE,
      expiresInSeconds: 900,
      pollIntervalSeconds: 5,
      ...overrides,
    },
  };
}

/** A claim route that answers with each supplied value in turn, repeating the last. */
function claimRoute(...answers) {
  let index = 0;
  return {
    method: "POST",
    pathname: CLAIM_PATH,
    reply: () => {
      const answer = answers[Math.min(index, answers.length - 1)];
      index += 1;
      return typeof answer === "function" ? answer() : answer;
    },
  };
}

async function storeContents(site) {
  try {
    return JSON.parse(await readFile(site.storePath, "utf8"));
  } catch {
    return undefined;
  }
}

async function seedCredential(site, overrides = {}) {
  return await saveCredential(
    site.environment,
    {
      apiOrigin: API_ORIGIN,
      accountId: ACCOUNT_ID,
      key: STORED_KEY,
      keyId: KEY_ID,
      keyPrefix: KEY_PREFIX,
      ...overrides,
    },
    { now: () => 1_700_000_000_000 },
  );
}

// ---------------------------------------------------------------------------
// login: the approved path
// ---------------------------------------------------------------------------

test("login stores an approved credential and never emits the secret or the device code", async (testContext) => {
  const site = await fixture(testContext);
  const outputPath = path.join(site.root, "github-output");
  await writeFile(outputPath, "");
  // runCli has no injectable clock, so a pending answer here would wait out the real poll interval.
  // The silent polling has its own test below on the injected clock.
  const wire = api([startRoute(), claimRoute(ISSUED)]);

  let stdout = "";
  let stderr = "";
  const exitCode = await runCli({
    arguments_: ["--config", site.configPath, "login", "--name", "Laptop CLI"],
    environment: { ...site.environment, GITHUB_OUTPUT: outputPath },
    cwd: site.project,
    stdout: { write: (chunk) => (stdout += chunk) },
    stderr: { write: (chunk) => (stderr += chunk) },
    fetch: wire.fetch,
  });

  assert.equal(exitCode, 0, stderr);
  const result = JSON.parse(stdout);
  const actualWithTimingFields1 = result;
  assert.deepEqual(actualWithTimingFields1, {
    schemaVersion: 1,
    ok: true,
    cli: { name: "@taprootio/site-authoring", version: CLI_VERSION },
    verb: "login",
    accountId: ACCOUNT_ID,
    keyId: KEY_ID,
    keyPrefix: KEY_PREFIX,
    keyExpiresAt: actualWithTimingFields1["keyExpiresAt"],
    userCode: USER_CODE,
    verificationUrl: VERIFICATION_URL,
    credentialPath: site.storePath,
  });
  assertTimeCloseTo(Date.parse(actualWithTimingFields1["keyExpiresAt"]), Date.parse(KEY_EXPIRES_AT));

  // The stored record carries the key; every emitted surface does not.
  const stored = await storeContents(site);
  assert.equal(stored.schemaVersion, 3);
  const actualWithTimingFields2 = stored.credentials;
  assert.deepEqual(actualWithTimingFields2, [{
    apiOrigin: API_ORIGIN,
    accountId: ACCOUNT_ID,
    key: RAW_KEY,
    keyId: KEY_ID,
    keyPrefix: KEY_PREFIX,
    keyExpiresAt: actualWithTimingFields2[0]["keyExpiresAt"],
    createdAt: actualWithTimingFields2[0]["createdAt"],
  }]);
  assertTimeCloseTo(Date.parse(actualWithTimingFields2[0]["keyExpiresAt"]), Date.parse(KEY_EXPIRES_AT));
  assertTimeCloseTo(Date.parse(actualWithTimingFields2[0]["createdAt"]), Date.parse(stored.credentials[0].createdAt));
  const emitted = `${stdout}${stderr}${await readFile(outputPath, "utf8")}`;
  for (const secret of [RAW_KEY, DEVICE_CODE]) {
    assert.doesNotMatch(emitted, new RegExp(secret, "u"), `emitted ${secret}`);
  }

  // The hand-off the operator actually needs, on the human channel: the code
  // first, then the bare approval URL — no embedded code, because the owner
  // must type it. runCli's stdin is not a TTY here, so this is the
  // non-interactive shape, which must print the URL rather than wait for an
  // Enter nobody is there to press.
  assert.match(stderr, new RegExp(`First, copy this code: ${USER_CODE}`, "u"));
  assert.ok(stderr.includes(`Then open this URL in a browser signed in to Taproot: ${VERIFICATION_URL}`));
  assert.doesNotMatch(stderr, /authorize-cli\?/u);
  assert.doesNotMatch(stderr, /Press Enter/u);
  assert.match(stderr, /'Laptop CLI'/u);

  // Unauthenticated on the wire, and asking for exactly what the contract says.
  const start = wire.calls.find((call) => call.pathname === START_PATH);
  assert.equal(Object.hasOwn(start.headers, "authorization"), false);
  // The version rides on sign-in as well as on the exchange (TR00703): it is
  // the earlier of the two calls, so an outdated CLI is told to upgrade before
  // an owner is asked to approve anything.
  assert.deepEqual(start.body, { keyName: "Laptop CLI", cliVersion: CLI_VERSION });
  for (const claim of wire.calls.filter((call) => call.pathname === CLAIM_PATH)) {
    assert.equal(Object.hasOwn(claim.headers, "authorization"), false);
    assert.deepEqual(claim.body, { deviceCode: DEVICE_CODE });
  }
});

test("login polls twice before ISSUED and says nothing either time", async (testContext) => {
  // A line per tick would scroll the code out of view over fifteen minutes.
  const site = await fixture(testContext);
  const wire = api([startRoute(), claimRoute(PENDING, PENDING, ISSUED)]);
  const { invocation, progress } = invoke(site, wire, { verb: "login" });
  await login(invocation);
  assert.equal(wire.calls.filter((call) => call.pathname === CLAIM_PATH).length, 3);
  assert.doesNotMatch(progress.join("\n"), /Still waiting/u);
});

test("login writes the store with a 0700 directory and a 0600 file", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api([startRoute(), claimRoute(ISSUED)]);
  const { invocation } = invoke(site, wire, { verb: "login" });
  await login(invocation);

  if (process.platform === "win32") return; // POSIX modes are advisory here.
  assert.equal((await stat(site.storeDirectory)).mode & 0o777, 0o700);
  assert.equal((await stat(site.storePath)).mode & 0o777, 0o600);
});

test("login defaults the key name and omits an absent expiry", async (testContext) => {
  const site = await fixture(testContext);
  const { keyExpiresAt: _dropped, ...neverExpires } = ISSUED;
  const wire = api([startRoute(), claimRoute(neverExpires)]);
  const { invocation, progress } = invoke(site, wire, { verb: "login" });

  const result = await login(invocation);
  assert.equal(result.keyExpiresAt, undefined);
  assert.equal(
    wire.calls.find((call) => call.pathname === START_PATH).body.keyName,
    "Site authoring CLI",
  );
  const stored = await storeContents(site);
  assert.equal(Object.hasOwn(stored.credentials[0], "keyExpiresAt"), false);
  assert.doesNotMatch(progress.join("\n"), new RegExp(RAW_KEY, "u"));
});

test("login replaces only the sign-in for its own origin", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  await seedCredential(site, { apiOrigin: OTHER_API_ORIGIN, key: `${STORED_KEY}-other` });
  const wire = api([startRoute(), claimRoute(ISSUED)]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await login(invocation);
  const stored = await storeContents(site);
  // One sign-in per Taproot: logging in to one leaves the other alone.
  assert.equal(stored.credentials.length, 2);
  assert.equal(stored.credentials.find((entry) => entry.apiOrigin === API_ORIGIN).key, RAW_KEY);
  assert.equal(
    stored.credentials.find((entry) => entry.apiOrigin === OTHER_API_ORIGIN).key,
    `${STORED_KEY}-other`,
  );
});

test("an approval that lands at the deadline is stored, never reported as a timeout", async (testContext) => {
  const site = await fixture(testContext);
  let advancePastDeadline = () => {};
  const wire = api([
    startRoute(),
    claimRoute(PENDING, () => {
      // The response arrives after the wall deadline passed mid-request — the
      // moment the server has already consumed the authorization and minted.
      // Discarding an ISSUED answer already in hand as a timeout would orphan
      // the key; the answer must be honored however late it landed.
      advancePastDeadline();
      return ISSUED;
    }),
  ]);
  const { invocation, timing } = invoke(site, wire, { verb: "login" });
  advancePastDeadline = () => {
    timing.sleep(20 * 60_000);
  };

  const result = await login(invocation);
  assert.equal(result.keyId, KEY_ID);
  const stored = await storeContents(site);
  assert.equal(stored.credentials.length, 1);
  assert.equal(stored.credentials[0].key, RAW_KEY);
});

// ---------------------------------------------------------------------------
// login: every way it can end without a credential
// ---------------------------------------------------------------------------

test("login maps each terminal outcome to a stable code and stores nothing", async (testContext) => {
  const outcomes = [
    { name: "denied", answer: { status: "CLI_AUTHORIZATION_CLAIM_STATUS_DENIED" }, code: "login.denied" },
    { name: "expired", answer: { status: "CLI_AUTHORIZATION_CLAIM_STATUS_EXPIRED" }, code: "login.expired" },
    {
      name: "consumed",
      answer: { status: "CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED" },
      code: "login.consumed",
      // The one outcome that leaves a live credential nobody holds. The message
      // has to say that a key exists and name where to revoke it.
      message: /credential WAS issued.*Revoke the credential.*Settings -> API keys/su,
    },
    {
      name: "unknown device code",
      answer: () => jsonResponse({ code: 5, message: "Not found." }, 404),
      code: "login.unknown",
    },
  ];
  for (const outcome of outcomes) {
    await testContext.test(outcome.name, async (subContext) => {
      const site = await fixture(subContext);
      const wire = api([startRoute(), claimRoute(outcome.answer)]);
      const { invocation } = invoke(site, wire, { verb: "login" });
      await assert.rejects(login(invocation), (error) => {
        assert.equal(error.code, outcome.code);
        if (outcome.message) assert.match(error.message, outcome.message);
        return true;
      });
      assert.equal(await storeContents(site), undefined, "nothing may be stored");
    });
  }
});

/**
 * Sign-in is the earlier of the two calls that carry this CLI's version, and it
 * sits outside every verb's own refusal guidance — so this pins that a refusal
 * raised there is announced with the server's own description, which is where
 * both versions and the install command live (TR00703).
 */
test("login announces the server's upgrade instruction when this CLI is behind", async (testContext) => {
  const site = await fixture(testContext);
  const upgradeDescription = "This @taprootio/site-authoring CLI reports version 0.1.0; Taproot accepts only the "
    + "latest published release, 9.9.9. Upgrade with: npm install -g @taprootio/site-authoring@latest.";
  const wire = api([{
    method: "POST",
    pathname: START_PATH,
    reply: () =>
      jsonResponse(
        { code: 3, details: [{ fieldViolations: [{ field: "CliUpgradeRequired", description: upgradeDescription }] }] },
        400,
      ),
  }]);
  const { invocation, progress } = invoke(site, wire, { verb: "login" });

  await assert.rejects(
    login(invocation),
    (error) => error?.field === "CliUpgradeRequired" && error.refusalKind() === "cli_outdated",
  );

  assert.ok(progress.some((line) => line.includes(upgradeDescription)));
  assert.ok(progress.some((line) => line.includes("npm install -g @taprootio/site-authoring@latest")));
  assert.equal(await storeContents(site), undefined, "nothing may be stored");
});

/**
 * The start endpoint's throttle is about a network, not a credential, so the
 * shared credential-budget guidance must not be announced ahead of the line
 * that says so (TR00703 kept the translation ahead of the announcement).
 */
test("a throttled sign-in start is translated, not announced as a credential budget", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api([{
    method: "POST",
    pathname: START_PATH,
    reply: () => jsonResponse({ code: 8, message: "slow down" }, 429),
  }]);
  const { invocation, progress } = invoke(site, wire, { verb: "login" });

  await assert.rejects(login(invocation), (error) => error?.code === "login.throttled");

  assert.ok(!progress.some((line) => line.includes("request budget")));
  assert.equal(await storeContents(site), undefined, "nothing may be stored");
});

test("login gives up on its own deadline with login.timeout and stores nothing", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api([startRoute(), claimRoute(PENDING)]);
  const { invocation, timing, progress } = invoke(site, wire, { verb: "login" });

  await assert.rejects(login(invocation), (error) => error?.code === "login.timeout");
  assert.equal(await storeContents(site), undefined);
  // The wait is bounded by the authorization the server issued, on the virtual
  // clock: a 900-second window at a 5-second cadence, and not one poll more.
  assertTimeCloseTo(timing.now(), 1_700_000_000_000 + 900_000);
  assert.ok(wire.calls.filter((call) => call.pathname === CLAIM_PATH).length <= 181);
  // 180 silent polls: the progress lines are the hand-off and the deadline, and
  // nothing that would scroll the code away while the operator reads it.
  assert.deepEqual(progress.filter((line) => /waiting|Waiting/u.test(line)), [
    "Waiting for approval. This request expires in about 15 minutes; press Ctrl+C to stop.",
  ]);
});

test("the hand-off puts the code first and opens the page only once Enter is pressed", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api([startRoute(), claimRoute(ISSUED)]);
  const opened = [];
  let enterPressedBeforeOpen;
  const { invocation, progress } = invoke(site, wire, {
    verb: "login",
    awaitEnter: async () => true,
    openUrl: async (url) => {
      // The code has to be on screen before the browser takes the foreground —
      // that ordering is the whole point of copying it first.
      enterPressedBeforeOpen = progress.some((line) => line.includes(`First, copy this code: ${USER_CODE}`));
      opened.push(url);
    },
  });

  await login(invocation);

  assert.deepEqual(opened, [VERIFICATION_URL]);
  assert.equal(enterPressedBeforeOpen, true);
  // The bare approval page: a prefilled code would reduce approval to one click
  // on a link, which is exactly what typed entry exists to prevent.
  assert.doesNotMatch(opened[0], /\?/u);
  assert.ok(progress.some((line) => line === `Opened ${VERIFICATION_URL}`));
});

test("a browser that will not open leaves the operator the URL, not just a code", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api([startRoute(), claimRoute(ISSUED)]);
  const { invocation, progress } = invoke(site, wire, {
    verb: "login",
    awaitEnter: async () => true,
    openUrl: async () => {
      throw new Error("no opener on this machine");
    },
  });

  // Stranding someone with a code and nowhere to type it is the one outcome
  // this path must not have.
  await login(invocation);
  assert.ok(
    progress.some((line) => line.includes(`Could not open a browser. Open this URL yourself: ${VERIFICATION_URL}`)),
  );
});

/**
 * Two claim failures that both keep the poll alive, and differ in the one
 * thing that matters at the deadline: whether a credential may exist. A
 * certificate the machine does not trust means the claim never left it, so
 * the timeout must not send the operator to Settings to revoke a credential
 * that provably was not minted. A connection reset mid-flight may have
 * carried the mint, and must.
 */
function claimThatThrows(causeCode) {
  return {
    method: "POST",
    pathname: CLAIM_PATH,
    reply: () => {
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: causeCode });
      throw error;
    },
  };
}

test("a claim that never reached Taproot keeps polling and does not arm the orphan warning", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api([startRoute(), claimThatThrows("UNABLE_TO_VERIFY_LEAF_SIGNATURE")]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(login(invocation), (error) =>
    error?.code === "login.timeout"
    && !/MAY have been issued/u.test(error.message)
    && /Nothing was stored/u.test(error.message));
  // It kept trying for the whole window rather than aborting on the first
  // refusal: the approval may still have been coming.
  assert.ok(wire.calls.filter((call) => call.pathname === CLAIM_PATH).length > 1);
  assert.equal(await storeContents(site), undefined);
});

test("a claim that died in flight keeps polling and does arm the orphan warning", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api([startRoute(), claimThatThrows("ECONNRESET")]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(
    login(invocation),
    (error) => error?.code === "login.timeout" && /MAY have been issued/u.test(error.message),
  );
  assert.ok(wire.calls.filter((call) => call.pathname === CLAIM_PATH).length > 1);
  assert.equal(await storeContents(site), undefined);
});

test("a claim that reset once and then never arrived still arms the orphan warning", async (testContext) => {
  // The transport retries the claim. If its first send died after reaching
  // Taproot and its retry failed a handshake, the last error says "undelivered"
  // — but the first one may have minted. The operator must be sent to look.
  const site = await fixture(testContext);
  let attempts = 0;
  const wire = api([startRoute(), {
    method: "POST",
    pathname: CLAIM_PATH,
    reply: () => {
      attempts += 1;
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), {
        code: attempts % 2 === 1 ? "ECONNRESET" : "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      });
      throw error;
    },
  }]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(
    login(invocation),
    (error) => error?.code === "login.timeout" && /MAY have been issued/u.test(error.message),
  );
  assert.equal(await storeContents(site), undefined);
});

test("a claim answered 2xx unreadably and then never delivered still arms the orphan warning", async (testContext) => {
  // The server said success — the mint committed — and the body could not be
  // read. Every retry then fails a handshake. Nothing about the last error
  // says a credential exists; the first answer already did.
  const site = await fixture(testContext);
  let attempts = 0;
  const wire = api([startRoute(), {
    method: "POST",
    pathname: CLAIM_PATH,
    reply: () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response("this is not json", { status: 200, headers: { "content-type": "application/json" } });
      }
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" });
      throw error;
    },
  }]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(
    login(invocation),
    (error) => error?.code === "login.timeout" && /MAY have been issued/u.test(error.message),
  );
  assert.equal(await storeContents(site), undefined);
});

test("login floors a too-fast poll interval and caps a too-long expiry", async (testContext) => {
  const site = await fixture(testContext);
  // A server that asks to be polled every zero-point-something seconds for two
  // hours gets the CLI's own walls instead.
  const wire = api([
    startRoute({ expiresInSeconds: 3_600, pollIntervalSeconds: 1 }),
    claimRoute(PENDING),
  ]);
  const { invocation, timing } = invoke(site, wire, { verb: "login" });

  await assert.rejects(login(invocation), (error) => error?.code === "login.timeout");
  // Capped at the 30-minute maximum, polled no faster than every 2 seconds.
  assertTimeCloseTo(timing.now(), 1_700_000_000_000 + 30 * 60_000);
  assert.ok(wire.calls.filter((call) => call.pathname === CLAIM_PATH).length <= 901);
});

test("login keeps polling through a rate limit instead of failing on it", async (testContext) => {
  const site = await fixture(testContext);
  let claims = 0;
  const wire = api([
    startRoute(),
    {
      method: "POST",
      pathname: CLAIM_PATH,
      reply: () => {
        claims += 1;
        if (claims <= 4) return jsonResponse({ code: 8, message: "slow down" }, 429);
        return jsonResponse(ISSUED);
      },
    },
  ]);
  const { invocation, progress } = invoke(site, wire, { verb: "login" });

  const result = await login(invocation);
  assert.equal(result.keyId, KEY_ID);
  assert.ok(progress.some((line) => line.includes("rate limiting")));
  assert.equal((await storeContents(site)).credentials[0].key, RAW_KEY);
});

test("login keeps polling through a lost claim response and surfaces the consumed answer", async (testContext) => {
  const site = await fixture(testContext);
  let claimAttempts = 0;
  const wire = api([
    startRoute(),
    {
      method: "POST",
      pathname: CLAIM_PATH,
      reply: () => {
        // The first claim's every transport attempt dies on the wire — the
        // shape of a connectivity blip whose lost response may have committed
        // the mint. The login must keep polling; the next answer is CONSUMED,
        // which carries the revoke guidance the owner needs. Aborting on the
        // network error would hide that key entirely.
        claimAttempts += 1;
        if (claimAttempts <= 4) throw new Error("connection reset");
        return { status: "CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED" };
      },
    },
  ]);
  const { invocation, progress } = invoke(site, wire, { verb: "login" });

  await assert.rejects(
    login(invocation),
    (error) => error?.code === "login.consumed" && error.message.includes("Revoke the credential"),
  );
  assert.ok(progress.some((line) => line.includes("answer was lost")));
  assert.equal(await storeContents(site), undefined);
});

test("an unusable ISSUED payload keeps polling and the consumed answer names the exact key", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api([
    startRoute(),
    // The server said ISSUED — the mint committed — but the payload is
    // unusable. Aborting on it would hide the key; the next claim's CONSUMED
    // answer carries the minted key's identity, and the guidance names it by
    // id rather than by its non-unique display name.
    claimRoute(
      { ...ISSUED, rawKey: "" },
      { status: "CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED", keyId: KEY_ID, keyPrefix: KEY_PREFIX },
    ),
  ]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(
    login(invocation),
    (error) =>
      error?.code === "login.consumed"
      && error.message.includes(`credential with id ${KEY_ID}`)
      && error.message.includes(KEY_PREFIX)
      && !error.message.includes(RAW_KEY),
  );
  assert.equal(await storeContents(site), undefined);
});

test("an oversized claim response keeps polling instead of aborting", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api([
    startRoute(),
    claimRoute(
      () =>
        jsonResponse({
          status: "CLI_AUTHORIZATION_CLAIM_STATUS_PENDING",
          padding: "x".repeat(1024 * 1024),
        }),
      { status: "CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED" },
    ),
  ]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(login(invocation), (error) => error?.code === "login.consumed");
  assert.equal(await storeContents(site), undefined);
});

test("a cancellation while a claim is in flight names the possible orphan", async (testContext) => {
  const site = await fixture(testContext);
  const controller = new AbortController();
  const wire = api([
    startRoute(),
    claimRoute(() => {
      // Ctrl+C lands while the claim is on the wire: the interrupted response
      // may have been the one carrying the mint, and the cancellation message
      // must send the owner to look rather than saying nothing.
      controller.abort();
      return PENDING;
    }),
  ]);
  const { invocation } = invoke(site, wire, { verb: "login", signal: controller.signal });

  await assert.rejects(
    login(invocation),
    (error) =>
      error?.code === "site.cancelled"
      && error.message.includes("MAY have been issued")
      && error.message.includes("Site authoring CLI")
      && error.message.includes("API keys"),
  );
  assert.equal(await storeContents(site), undefined);
});

/**
 * Ctrl+C during the transport's backoff between claim attempts. Nothing is in
 * flight at that moment, so whether a credential may exist is entirely what
 * the attempts before it did — and the two cases below differ in exactly that.
 */
function loginCancelledDuringBackoff(site, firstCause) {
  const controller = new AbortController();
  const wire = api([startRoute(), {
    method: "POST",
    pathname: CLAIM_PATH,
    reply: () => {
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: firstCause });
      throw error;
    },
  }]);
  const { invocation } = invoke(site, wire, {
    verb: "login",
    signal: controller.signal,
    // The first sleep the transport asks for is the backoff after the first
    // failed claim. Ctrl+C lands there.
    sleep: async () => {
      controller.abort();
      throw new SiteAuthoringError("site.cancelled", "cancelled during backoff");
    },
  });
  return invocation;
}

test("cancelling during backoff after only undelivered claim failures does not name an orphan", async (testContext) => {
  const site = await fixture(testContext);
  const invocation = loginCancelledDuringBackoff(site, "UNABLE_TO_VERIFY_LEAF_SIGNATURE");

  // No request ever reached Taproot, so no credential can exist. Sending the
  // operator to Settings to revoke one would be a lie in the costly direction.
  await assert.rejects(
    login(invocation),
    (error) => error?.code === "site.cancelled" && !/MAY have been issued/u.test(error.message),
  );
  assert.equal(await storeContents(site), undefined);
});

test("cancelling during backoff after a reset claim still names the possible orphan", async (testContext) => {
  const site = await fixture(testContext);
  const invocation = loginCancelledDuringBackoff(site, "ECONNRESET");

  // The positive control: the reset attempt may have minted, and the same
  // backoff cancellation must say so.
  await assert.rejects(
    login(invocation),
    (error) => error?.code === "site.cancelled" && /MAY have been issued/u.test(error.message),
  );
  assert.equal(await storeContents(site), undefined);
});

test("login keeps polling through an unreadable claim body and surfaces the consumed answer", async (testContext) => {
  const site = await fixture(testContext);
  let claimAttempts = 0;
  const wire = api([
    startRoute(),
    {
      method: "POST",
      pathname: CLAIM_PATH,
      reply: () => {
        // A 2xx whose body cannot be parsed is the same shape of loss as a
        // dead connection: the server answered — possibly with the mint — and
        // this side could not read it. The poll must continue.
        claimAttempts += 1;
        if (claimAttempts <= 4) {
          return new Response("{ not json", { status: 200, headers: { "content-type": "application/json" } });
        }
        return { status: "CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED" };
      },
    },
  ]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(login(invocation), (error) => error?.code === "login.consumed");
  assert.equal(await storeContents(site), undefined);
});

test("a timeout after a lost claim answer says a credential may exist and where to look", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api([
    startRoute(),
    {
      method: "POST",
      pathname: CLAIM_PATH,
      reply: () => {
        throw new Error("connection reset");
      },
    },
  ]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(
    login(invocation),
    (error) =>
      error?.code === "login.timeout"
      && error.message.includes("MAY have been issued")
      && error.message.includes("Site authoring CLI")
      && error.message.includes("API keys"),
  );
  assert.equal(await storeContents(site), undefined);
});

test("login refuses a malformed start contract before it can store anything", async (testContext) => {
  const cases = [
    { name: "short device code", start: { deviceCode: "too-short" } },
    { name: "malformed user code", start: { userCode: "nope" } },
    { name: "zero expiry", start: { expiresInSeconds: 0 } },
    { name: "unbounded expiry", start: { expiresInSeconds: 86_400 } },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (subContext) => {
      const site = await fixture(subContext);
      const wire = api([startRoute(scenario.start), claimRoute(ISSUED)]);
      const { invocation } = invoke(site, wire, { verb: "login" });
      await assert.rejects(login(invocation), (error) => error?.code === "login.start_contract");
      assert.equal(await storeContents(site), undefined);
    });
  }
});

test("an unreadable claim answer keeps polling as an ambiguous issuance", async (testContext) => {
  // A serializer fault or version skew — a newer server adding a status value,
  // an envelope this vocabulary cannot read, a body with no status at all
  // (proto3 omits the zero enum, so absence is never "still pending") — can
  // follow a committed mint. None of them may abort behind a generic error;
  // the next readable answer is CONSUMED, which carries the revoke guidance.
  const cases = [
    { name: "absent status", answer: {} },
    { name: "unsupported status", answer: { status: "CLI_AUTHORIZATION_CLAIM_STATUS_SOMETHING_NEW" } },
    { name: "non-object envelope", answer: () => jsonResponse([]) },
    // The transport's own retries burn out on the 5xx storm first; the final
    // attempt surfaces the ApiError, which must also read as a lost answer.
    // The call count pins that the backoff actually ran: one poll read burns
    // the whole per-request budget before the loss surfaces, and the next
    // read's first call is the CONSUMED — so the claim must stay a replayable
    // POST and 500 a retryable status for this to hold.
    {
      name: "repeated 500s",
      answer: () => jsonResponse({ code: 13, message: "boom" }, 500),
      expectedClaimCalls: LIMITS.requestAttempts + 1,
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (subContext) => {
      const site = await fixture(subContext);
      const wire = api([
        startRoute(),
        claimRoute(
          scenario.answer,
          scenario.answer,
          scenario.answer,
          scenario.answer,
          { status: "CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED", keyId: KEY_ID, keyPrefix: KEY_PREFIX },
        ),
      ]);
      const { invocation } = invoke(site, wire, { verb: "login" });

      await assert.rejects(
        login(invocation),
        (error) => error?.code === "login.consumed" && error.message.includes(`credential with id ${KEY_ID}`),
      );
      if (scenario.expectedClaimCalls !== undefined) {
        assert.equal(
          wire.calls.filter((call) => call.pathname === CLAIM_PATH).length,
          scenario.expectedClaimCalls,
        );
      }
      assert.equal(await storeContents(site), undefined);
    });
  }
});

test("a readable PENDING clears the lost-answer ambiguity for the timeout", async (testContext) => {
  const site = await fixture(testContext);
  // Read one loses its answer; read two gets a readable PENDING — proof the
  // lost claim minted nothing, because a consumed record can never answer
  // PENDING. The eventual timeout must speak plainly, not warn about a
  // credential that provably does not exist.
  let claimCalls = 0;
  const wire = api([
    startRoute(),
    {
      method: "POST",
      pathname: CLAIM_PATH,
      reply: () => {
        claimCalls += 1;
        if (claimCalls <= LIMITS.requestAttempts) return jsonResponse({ code: 13, message: "boom" }, 500);
        return PENDING;
      },
    },
  ]);
  const { invocation, progress } = invoke(site, wire, { verb: "login" });

  await assert.rejects(login(invocation), (error) => {
    assert.equal(error.code, "login.timeout");
    assert.doesNotMatch(error.message, /MAY have been issued/u);
    return true;
  });
  // The loss half is pinned positively: without this line the test would
  // also pass on a run that never lost anything, covering no reset at all.
  assert.ok(progress.some((line) => line.includes("answer was lost")));
  assert.equal(await storeContents(site), undefined);
});

test("a loss after the last PENDING re-arms the possible-orphan warning", async (testContext) => {
  const site = await fixture(testContext);
  // The inverse ordering the reset depends on: PENDING first (nothing to
  // clear), then every later answer is lost. The final timeout must carry
  // the MAY-have-been-issued guidance — one of those post-PENDING losses may
  // have been the mint.
  let claimCalls = 0;
  const wire = api([
    startRoute(),
    {
      method: "POST",
      pathname: CLAIM_PATH,
      reply: () => {
        claimCalls += 1;
        if (claimCalls === 1) return PENDING;
        return jsonResponse({ code: 13, message: "boom" }, 500);
      },
    },
  ]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(login(invocation), (error) => {
    assert.equal(error.code, "login.timeout");
    assert.match(error.message, /MAY have been issued/u);
    return true;
  });
  assert.equal(await storeContents(site), undefined);
});

test("a readable PENDING clears the lost-answer ambiguity for a cancellation", async (testContext) => {
  const site = await fixture(testContext);
  let claimCalls = 0;
  const wire = api([
    startRoute(),
    {
      method: "POST",
      pathname: CLAIM_PATH,
      reply: () => {
        claimCalls += 1;
        if (claimCalls <= LIMITS.requestAttempts) return jsonResponse({ code: 13, message: "boom" }, 500);
        return PENDING;
      },
    },
  ]);
  let innerSleep = async () => {};
  const { invocation, timing } = invoke(site, wire, {
    verb: "login",
    sleep: async (milliseconds, signal) => innerSleep(milliseconds, signal),
  });
  // Sleeps 1-3 are the transport's backoffs inside the lost read; sleep 4 is
  // the inter-poll wait before the PENDING read; sleep 5 follows the PENDING
  // that cleared the ambiguity — the cancellation lands there and must keep
  // the generic sentence.
  let sleeps = 0;
  innerSleep = async (milliseconds) => {
    sleeps += 1;
    if (sleeps >= LIMITS.requestAttempts + 1) {
      throw new SiteAuthoringError("site.cancelled", "The Taproot site authoring command was cancelled.");
    }
    await timing.sleep(milliseconds);
  };

  await assert.rejects(login(invocation), (error) => {
    assert.equal(error.code, "site.cancelled");
    assert.doesNotMatch(error.message, /MAY have been issued/u);
    return true;
  });
  assert.equal(await storeContents(site), undefined);
});

test("a cancellation between polls after a lost answer still names the possible orphan", async (testContext) => {
  const site = await fixture(testContext);
  // Read one loses its answer to a 500 storm (three transport backoffs, then
  // the surfaced ApiError marks the loss); the cancellation then lands in
  // poll()'s own inter-poll sleep — the fourth sleep — which never passes
  // through the claim's error handling at all. The upgrade must still fire.
  const wire = api([
    startRoute(),
    claimRoute(() => jsonResponse({ code: 13, message: "boom" }, 500)),
  ]);
  let innerSleep = async () => {};
  const { invocation, timing } = invoke(site, wire, {
    verb: "login",
    sleep: async (milliseconds, signal) => innerSleep(milliseconds, signal),
  });
  let sleeps = 0;
  innerSleep = async (milliseconds) => {
    sleeps += 1;
    if (sleeps >= LIMITS.requestAttempts) {
      throw new SiteAuthoringError("site.cancelled", "The Taproot site authoring command was cancelled.");
    }
    await timing.sleep(milliseconds);
  };

  await assert.rejects(
    login(invocation),
    (error) =>
      error?.code === "site.cancelled"
      && error.message.includes("MAY have been issued")
      && error.message.includes("Site authoring CLI")
      && error.message.includes("API keys"),
  );
  assert.equal(await storeContents(site), undefined);
});

test("every unusable ISSUED field is an ambiguous issuance, not a contract abort", async (testContext) => {
  // By the time any of these fields is inspected the server has said ISSUED,
  // so the mint has committed. Aborting would hide the key; each case keeps
  // polling and the follow-up CONSUMED carries the revoke guidance.
  const cases = [
    { name: "malformed raw key", claim: { rawKey: "" } },
    { name: "malformed key id", claim: { keyId: "not-a-uuid" } },
    { name: "malformed key prefix", claim: { keyPrefix: "has spaces" } },
    { name: "malformed expiry", claim: { keyExpiresAt: "whenever" } },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (subContext) => {
      const site = await fixture(subContext);
      const wire = api([
        startRoute(),
        claimRoute(
          { ...ISSUED, ...scenario.claim },
          { status: "CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED" },
        ),
      ]);
      const { invocation } = invoke(site, wire, { verb: "login" });
      await assert.rejects(login(invocation), (error) => error?.code === "login.consumed");
      assert.equal(await storeContents(site), undefined);
    });
  }
});

test("login refuses an unusable --name as a usage fault before any request", async (testContext) => {
  for (
    const keyName of [
      "",
      "   ",
      "x".repeat(101),
      `name${String.fromCodePoint(7)}`,
      // Bidi override and isolate: text that can display other than as written.
      `name${String.fromCodePoint(0x20_2e)}`,
      `name${String.fromCodePoint(0x20_66)}`,
    ]
  ) {
    await testContext.test(JSON.stringify(keyName), async (subContext) => {
      const site = await fixture(subContext);
      const wire = api([]);
      const { invocation } = invoke(site, wire, { verb: "login", keyName });
      await assert.rejects(
        login(invocation),
        (error) => error?.code === "login.key_name_invalid" && error.exitCode === 2 && error.field === "keyName",
      );
      assert.equal(wire.calls.length, 0);
    });
  }
});

// ---------------------------------------------------------------------------
// logout
// ---------------------------------------------------------------------------

test("logout discards the sign-in for its own origin only", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  await seedCredential(site, { apiOrigin: OTHER_API_ORIGIN, key: `${STORED_KEY}-other` });
  const { invocation, progress } = invoke(site, api([]), { verb: "logout" });

  const result = await logout(invocation);
  assert.equal(result.ok, true);
  assert.equal(result.verb, "logout");
  assert.equal(result.removed, true);
  assert.equal(result.credentialPath, site.storePath);
  const stored = await storeContents(site);
  assert.deepEqual(stored.credentials.map((entry) => entry.apiOrigin), [OTHER_API_ORIGIN]);
  // Local discard only; it must not imply the credential stopped working.
  assert.ok(progress.some((line) => line.includes("local discard only")));
  assert.doesNotMatch(`${JSON.stringify(result)}${progress.join("\n")}`, new RegExp(STORED_KEY, "u"));
});

test("logout with nothing stored succeeds and reports removed: false", async (testContext) => {
  const site = await fixture(testContext);
  let stdout = "";
  const exitCode = await runCli({
    arguments_: ["--config", site.configPath, "logout"],
    environment: site.environment,
    cwd: site.project,
    stdout: { write: (chunk) => (stdout += chunk) },
    stderr: { write: () => {} },
  });
  assert.equal(exitCode, 0);
  assert.equal(JSON.parse(stdout).removed, false);
  assert.equal(await storeContents(site), undefined);
});

// ---------------------------------------------------------------------------
// Precedence
// ---------------------------------------------------------------------------

function statusRoutes(exchange = exchangeRoute()) {
  return [
    exchange,
    { method: "GET", pathname: /\/deploy\/review$/u, reply: {} },
    {
      method: "POST",
      pathname: READINESS,
      reply: { state: "PAGE_PUBLISHING_READINESS_STATE_READY", hasCandidateChanges: false, blockers: [] },
    },
    { method: "GET", pathname: DEPLOYMENTS, reply: { deployments: [], nextPageToken: "" } },
    {
      method: "GET",
      pathname: SITE_IMAGES,
      reply: { images: [], totalImages: 0, processingImages: 0, nextPageToken: "" },
    },
    { method: "GET", pathname: /\/health$/u, reply: {} },
  ];
}

/**
 * The credential every *site* call in this run carried.
 *
 * Since TR00645 a run can legitimately carry two: the sign-in authorizes the
 * exchange, and the credential the exchange returns authorizes everything else.
 * The invariant worth asserting is still that the site calls all share one
 * credential — and, separately, that it is not the sign-in.
 */
function bearerOf(wire) {
  const siteCalls = wire.calls.filter((call) => call.pathname !== EXCHANGE_PATH);
  const authorizations = new Set(siteCalls.map((call) => call.headers.authorization));
  assert.equal(authorizations.size, 1, "one site credential per run");
  return [...authorizations][0];
}

/** The credential the exchange itself was authorized with. */
function exchangeBearerOf(wire) {
  const exchange = wire.calls.find((call) => call.pathname === EXCHANGE_PATH);
  return exchange?.headers?.authorization;
}

test("TAPROOT_SITE_KEY wins over a stored credential, byte for byte", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api(statusRoutes());
  const { invocation } = invoke(site, wire, {
    verb: "status",
    environment: { ...site.environment, TAPROOT_SITE_KEY: "tr_live_environment_wins" },
  });

  assert.equal((await status(invocation)).ok, true);
  assert.equal(bearerOf(wire), "Bearer tr_live_environment_wins");
});

test("the stored credential is used when the environment carries none", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api(statusRoutes());
  const { invocation } = invoke(site, wire, { verb: "status" });

  assert.equal((await status(invocation)).ok, true);
  // The sign-in buys a site credential; it never authors anything itself.
  assert.equal(exchangeBearerOf(wire), `Bearer ${STORED_KEY}`);
  assert.equal(bearerOf(wire), `Bearer ${EXCHANGED_KEY}`);
});

test("an empty environment key is authoritative and never falls back to the store", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api(statusRoutes());
  const { invocation } = invoke(site, wire, {
    verb: "status",
    environment: { ...site.environment, TAPROOT_SITE_KEY: "" },
  });

  // Presence is intent: CI that masked a missing secret into an empty string
  // meant the environment credential, and silently acting as the stored one
  // would run the command as a different identity. The value is rejected as
  // unusable instead.
  await assert.rejects(status(invocation), (error) => error?.code === "auth.key_invalid");
  assert.equal(wire.calls.length, 0);
});

test("a sign-in stored for another Taproot is never sent to this one", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site, { apiOrigin: OTHER_API_ORIGIN, key: `${STORED_KEY}-production` });
  const wire = api(statusRoutes());
  const { invocation } = invoke(site, wire, { verb: "status" });

  // Selection is by origin now, so the only way to be unauthenticated here is
  // to hold no sign-in for the origin the configuration names — and that must
  // be answered before any request leaves.
  await assert.rejects(status(invocation), (error) => error?.code === "auth.key_missing");
  assert.equal(wire.calls.length, 0);
});

test("with neither an environment key nor a stored one, the refusal names both remedies", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api(statusRoutes());
  const { invocation } = invoke(site, wire, { verb: "status" });

  await assert.rejects(status(invocation), (error) => {
    assert.equal(error.code, "auth.key_missing");
    assert.match(error.message, /taproot-site login/u);
    assert.match(error.message, /TAPROOT_SITE_KEY/u);
    return true;
  });
  assert.equal(wire.calls.length, 0);
});

test("an expired stored credential is still sent, with the expiry said out loud", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site, { keyExpiresAt: "2020-01-01T00:00:00.000Z" });
  const wire = api(statusRoutes());
  const { invocation, progress } = invoke(site, wire, { verb: "status" });

  // The server is the authority on expiry — a local clock is not a reason to
  // refuse to try — but the operator is told why a refusal may follow.
  assert.equal((await status(invocation)).ok, true);
  assert.equal(exchangeBearerOf(wire), `Bearer ${STORED_KEY}`);
  assert.ok(progress.some((line) => line.includes("2020-01-01T00:00:00.000Z") && line.includes("taproot-site login")));
});

// ---------------------------------------------------------------------------
// The platform authoring rollout switch (TR00692)
// ---------------------------------------------------------------------------

/** The exchange, answering with a named state for the platform switch. */
function exchangeReporting(externalWritesEnabled) {
  const route = exchangeRoute();
  return { ...route, reply: { ...route.reply, externalWritesEnabled } };
}

/** The one exchange time this fixture's injected clock produces. */
const EXCHANGED_AT = new Date(1_700_000_000_000).toISOString();

test("status reports a paused platform on both channels, naming the setting and where it lives", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api(statusRoutes(exchangeReporting(false)));
  const { invocation, progress } = invoke(site, wire, { verb: "status" });

  const result = await status(invocation);

  // The machine channel: a plain boolean an automation branches on without
  // having to distinguish "paused" from "nobody said".
  assert.deepEqual(result.platform, { externalWritesEnabled: false });
  // The human channel names the switch and its home. Matched against the
  // exported constants rather than prose, so rewording the sentence is free
  // and dropping the setting key is not.
  assert.ok(
    progress.some((line) =>
      line.includes(EXTERNAL_WRITES_SETTING_KEY) && line.includes(EXTERNAL_WRITES_SETTING_LOCATION)
    ),
  );
});

test("status reports an enabled platform without naming a remedy", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api(statusRoutes(exchangeReporting(true)));
  const { invocation, progress } = invoke(site, wire, { verb: "status" });

  const result = await status(invocation);

  assert.deepEqual(result.platform, { externalWritesEnabled: true });
  assert.ok(!progress.some((line) => line.includes(EXTERNAL_WRITES_SETTING_KEY)));
});

test("status says the platform switch is unknown rather than guessing it", async (testContext) => {
  const site = await fixture(testContext);
  const wire = api(statusRoutes());
  const { invocation } = invoke(site, wire, {
    verb: "status",
    environment: { ...site.environment, TAPROOT_SITE_KEY: "tr_live_environment_supplied_site_credential" },
  });

  const result = await status(invocation);

  // No exchange happens on this path and nothing else on the contract exposes
  // the switch, so the honest answer is that it was never reported. Reporting
  // `externalWritesEnabled: false` here would warn before every write against
  // a perfectly healthy platform.
  assert.equal(result.platform.externalWritesKnown, false);
  assert.equal(result.platform.externalWritesEnabled, undefined);
});

test("status treats an exchange that never reported the switch as unknown, not paused", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  // The default exchange reply carries no `externalWritesEnabled`: the wire
  // shape of a Taproot that predates the field, which a rolling deploy can
  // still answer from. Absence is a version signal, never a pause.
  const wire = api(statusRoutes());
  const { invocation, progress } = invoke(site, wire, { verb: "status" });

  const result = await status(invocation);

  assert.equal(exchangeBearerOf(wire), `Bearer ${STORED_KEY}`);
  assert.equal(result.platform.externalWritesKnown, false);
  assert.equal(result.platform.externalWritesEnabled, undefined);
  assert.ok(!progress.some((line) => line.includes(EXTERNAL_WRITES_SETTING_KEY)));
});

test("the exchange records the platform switch, dated, and whoami reports it offline", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api(statusRoutes(exchangeReporting(false)));
  await status(invoke(site, wire, { verb: "status" }).invocation);

  const stored = await storeContents(site);
  assert.equal(stored.credentials[0].lastExchange.externalWritesEnabled, false);
  assert.equal(stored.credentials[0].lastExchange.at, EXCHANGED_AT);

  // Offline: whoami reads the record and makes no request at all.
  const offline = api([]);
  const { invocation, progress } = invoke(site, offline, { verb: "whoami" });
  const result = await whoami(invocation);

  assert.equal(offline.calls.length, 0);
  assert.equal(result.lastExchange.externalWritesEnabled, false);
  assert.equal(result.lastExchange.at, EXCHANGED_AT);
  // Dated on the human channel too, because an undated flag from an offline
  // command reads as a fact about right now.
  assert.ok(progress.some((line) => line.includes(EXCHANGED_AT) && line.includes(EXTERNAL_WRITES_SETTING_KEY)));
});

test("whoami says whether the last exchange allows campaigns and placements, offline", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);

  const before = await whoami(invoke(site, api([]), { verb: "whoami" }).invocation);
  assert.deepEqual(before.marketing, { capability: "delegation.content", access: "on_exchange" });

  await status(invoke(site, api(statusRoutes()), { verb: "status" }).invocation);
  const { invocation, progress } = invoke(site, api([]), { verb: "whoami" });
  const after = await whoami(invocation);
  assert.equal(after.marketing.access, after.lastExchange.capabilities.includes("delegation.content") ? "granted" : "not_in_last_exchange");
  assert.ok(progress.some((line) => line.startsWith("Campaigns and placements ('marketing pull', 'marketing push' and 'link build')")));
});

test("link build takes the site's public host from the signed-in site", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api([authorableSitesRoute()]);
  const { invocation } = invoke(site, wire, {
    verb: "link build",
    linkPath: "https://www.blog.example.test/posts/one?x=1#top",
    linkSource: "x",
  });

  const result = await linkBuild(invocation);

  assert.equal(result.link.host, "blog.example.test");
  assert.equal(result.link.address, "https://blog.example.test/posts/one?x=1&utm_source=x&utm_medium=social#top");
});

test("link build without a sign-in or a --domain says where the host comes from", async (testContext) => {
  const site = await fixture(testContext);
  const { invocation } = invoke(site, api([]), { verb: "link build", linkPath: "/", linkSource: "x" });

  await assert.rejects(linkBuild(invocation), (error) => error.code === "link.domain_unknown" && /--domain/u.test(error.message));
});

test("link build refuses a site that has no public address yet", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api([{
    method: "GET",
    pathname: "/api/v1/site-authoring/authorable-sites",
    reply: { sites: [{ siteId: SITE_ID, name: "Blog", siteType: "SITE_TYPE_STANDARD", authoringSurface: "SITE_AUTHORING_SURFACE_STANDARD" }] },
  }]);
  const { invocation } = invoke(site, wire, { verb: "link build", linkPath: "/", linkSource: "x" });

  await assert.rejects(linkBuild(invocation), (error) => error.code === "link.no_public_address");
});

test("a sign-in stored before the switch existed still loads, and whoami says it was not recorded", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site, {
    // Exactly the shape TR00645 wrote: no exchange time, no platform state.
    lastExchange: {
      siteId: SITE_ID,
      capabilities: ["delegation.content"],
      expiresAt: "2026-12-31T23:59:59.000Z",
    },
  });

  const { invocation, progress } = invoke(site, api([]), { verb: "whoami" });
  const result = await whoami(invocation);

  // Absent is "not recorded", never "enabled": an upgrade must not read as a
  // healthy platform, and it must not read as a corrupt store either.
  assert.equal(result.lastExchange.externalWritesEnabled, undefined);
  assert.equal(result.lastExchange.at, undefined);
  assert.ok(progress.some((line) => line.includes("not recorded")));
});

test("the pre-write warning fires on a paused platform and stays silent otherwise", async (testContext) => {
  const warned = (externalWritesEnabled) => {
    const progress = [];
    const printed = warnIfExternalWritesPaused(
      { platform: { externalWritesEnabled }, onProgress: (line) => progress.push(line) },
      "pages push",
    );
    return { printed, progress };
  };

  await testContext.test("paused warns exactly once, naming the setting and its home", () => {
    const { printed, progress } = warned(false);
    assert.equal(printed, true);
    // Exactly one line: a verb that prints a paragraph before every write
    // trains an agent to skip its output.
    assert.equal(progress.length, 1);
    assert.ok(progress[0].includes(EXTERNAL_WRITES_SETTING_KEY));
    assert.ok(progress[0].includes(EXTERNAL_WRITES_SETTING_LOCATION));
  });

  await testContext.test("enabled says nothing", () => {
    assert.deepEqual(warned(true), { printed: false, progress: [] });
  });

  await testContext.test("unknown says nothing, because nothing was reported", () => {
    assert.deepEqual(warned(undefined), { printed: false, progress: [] });
  });
});

// ---------------------------------------------------------------------------
// Only the latest published CLI is supported (TR00703)
// ---------------------------------------------------------------------------

/** A writable stream stand-in, so a run through `runCli` can be read back. */
function sink() {
  let value = "";
  return {
    write: (chunk) => {
      value += chunk;
    },
    read: () => value,
  };
}

/** The exchange, naming a latest published release. */
function exchangeNamingLatest(latestCliVersion) {
  const route = exchangeRoute();
  return { ...route, reply: { ...route.reply, latestCliVersion } };
}

/** A stored sign-in whose last exchange recorded a latest release. */
function seedRecordingLatest(site, latestCliVersion, { apiOrigin = API_ORIGIN } = {}) {
  return seedCredential(site, {
    apiOrigin,
    lastExchange: {
      siteId: SITE_ID,
      capabilities: ["delegation.content"],
      expiresAt: "2026-12-31T23:59:59.000Z",
      at: EXCHANGED_AT,
      ...(latestCliVersion === undefined ? {} : { latestCliVersion }),
    },
  });
}

/**
 * What the three offline verbs answer for this fixture, through the real CLI
 * entry point — which is where the gate lives, so a test that called the verb
 * function directly would prove nothing.
 *
 * `fetch` throws, so any request at all fails the test rather than reaching a
 * network. Stdout is JSON for every failure and for every success except a
 * bare `help`, whose reference output is human-readable unless `--json` asks
 * otherwise.
 */
async function runOffline(site, arguments_) {
  const stdout = sink();
  const stderr = sink();
  const exitCode = await runCli({
    arguments_,
    cwd: site.project,
    environment: site.environment,
    stdout,
    stderr,
    fetch: () => {
      throw new Error("an offline verb made a request");
    },
  });
  const output = stdout.read();
  return {
    exitCode,
    result: output.startsWith("{") ? JSON.parse(output) : undefined,
    stdout: output,
    stderr: stderr.read(),
  };
}

test("the exchange sends this CLI's version and records the latest Taproot named", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api(statusRoutes(exchangeNamingLatest("9.9.9")));
  const { invocation, progress } = invoke(site, wire, { verb: "status" });

  const result = await status(invocation);

  const exchange = wire.calls.find((call) => call.pathname === EXCHANGE_PATH);
  assert.equal(exchange.body.cliVersion, CLI_VERSION);
  // Reported on both channels, and named apart from the result's own `cli`
  // block so neither shadows the other.
  assert.equal(result.cliRelease.version, CLI_VERSION);
  assert.equal(result.cliRelease.latestVersion, "9.9.9");
  assert.equal(result.cliRelease.behind, true);
  assert.ok(progress.some((line) => line.includes("9.9.9")));
  // The installed release's note comes from the changelog record, and a CLI that is behind says what to run after upgrading (TR01225).
  // While the batch's changelog entry is still "unreleased" the installed version has no entry, and status
  // reports no note rather than an empty one; test/changelog.test.js is what requires the stamp.
  const recorded = changelogEntryFor(CLI_VERSION);
  if (recorded === undefined) {
    assert.equal(result.cliRelease.whatsNew, undefined);
    assert.ok(!progress.some((line) => line.startsWith("What's new in")));
  } else {
    assert.equal(result.cliRelease.whatsNew.version, CLI_VERSION);
    assert.equal(result.cliRelease.whatsNew.note, recorded.note);
    assert.ok(progress.some((line) => line.startsWith("What's new in")));
  }
  assert.equal(result.cliRelease.changelogCommand, changelogCommandSince(CLI_VERSION));

  // Recorded with the sign-in, which is the only thing that lets the offline
  // verbs refuse later.
  const stored = await storeContents(site);
  assert.equal(stored.credentials[0].lastExchange.latestCliVersion, "9.9.9");
});

test("status says the latest release is unknown rather than guessing it", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  // The default exchange reply names no latest: the wire shape of a Taproot
  // that predates the field.
  const wire = api(statusRoutes());
  const { invocation } = invoke(site, wire, { verb: "status" });

  const result = await status(invocation);

  assert.equal(result.cliRelease.latestKnown, false);
  assert.equal(result.cliRelease.latestVersion, undefined);
  const stored = await storeContents(site);
  assert.equal(stored.credentials[0].lastExchange.latestCliVersion, undefined);
});

test("a latest version the CLI cannot compare is dropped rather than recorded", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api(statusRoutes(exchangeNamingLatest("not a version")));
  const { invocation } = invoke(site, wire, { verb: "status" });

  const result = await status(invocation);

  // Keeping it would store a value that could never gate anything; refusing
  // the exchange over it would break a working run on a cosmetic field.
  assert.equal(result.cliRelease.latestKnown, false);
  const stored = await storeContents(site);
  assert.equal(stored.credentials[0].lastExchange.latestCliVersion, undefined);
});

test("whoami reports the recorded latest release offline, dated with its exchange", async (testContext) => {
  const site = await fixture(testContext);
  await seedRecordingLatest(site, CLI_VERSION);

  const offline = api([]);
  const { invocation, progress } = invoke(site, offline, { verb: "whoami" });
  const result = await whoami(invocation);

  assert.equal(offline.calls.length, 0);
  assert.equal(result.lastExchange.latestCliVersion, CLI_VERSION);
  assert.ok(progress.some((line) => line.includes(EXCHANGED_AT) && line.includes(CLI_VERSION)));
});

test("whoami labels a local recording as that build's version and recommends no upgrade", async (testContext) => {
  for (const recorded of ["9.9.9", CLI_VERSION]) {
    await testContext.test(recorded, async (caseContext) => {
      const site = await fixture(caseContext);
      await seedRecordingLatest(site, recorded);

      const { invocation, progress } = invoke(site, api([]), { verb: "whoami" });
      const result = await whoami(invocation);

      assert.equal(result.lastExchange.latestCliVersion, recorded);
      const line = progress.find((entry) => entry.includes("build reported"));
      assert.ok(line?.includes(recorded));
      assert.ok(!line.includes("Latest CLI release"));
      assert.ok(!line.includes("npm install -g"));
    });
  }
});

test("a sign-in stored before the latest release was recorded still loads", async (testContext) => {
  const site = await fixture(testContext);
  await seedRecordingLatest(site, undefined);

  const { invocation, progress } = invoke(site, api([]), { verb: "whoami" });
  const result = await whoami(invocation);

  assert.equal(result.lastExchange.latestCliVersion, undefined);
  assert.ok(progress.some((line) => line.includes("not recorded")));
});

test("the offline verbs refuse once a newer release has been recorded", async (testContext) => {
  const site = await fixture(testContext);
  await seedRecordingLatest(site, "9.9.9", { apiOrigin: OTHER_API_ORIGIN });

  for (const arguments_ of [["help"], ["whoami"], ["validate", path.join(site.project, "fixture")], ["theme", "resolve"]]) {
    await testContext.test(arguments_[0], async () => {
      const { exitCode, result, stderr } = await runOffline(site, arguments_);

      assert.equal(exitCode, 1);
      assert.equal(result.ok, false);
      assert.equal(result.error.code, "cli.outdated");
      // The same field and classification the server refuses with, so an agent
      // branches on one value whichever side answered.
      assert.equal(result.error.field, CLI_UPGRADE_REFUSAL_FIELD);
      assert.equal(result.error.refusal, REFUSAL_CLI_OUTDATED);
      assert.ok(stderr.includes("npm install -g"));
    });
  }

  // The two invocations that must always answer: they are how someone finds
  // out what they have and how to fix it.
  await testContext.test("--version and --help still answer", async () => {
    const version = sink();
    assert.equal(
      await runCli({ arguments_: ["--version"], environment: site.environment, stdout: version, stderr: sink() }),
      0,
    );
    assert.equal(version.read().trim(), CLI_VERSION);
    const help = sink();
    assert.equal(
      await runCli({ arguments_: ["--help"], environment: site.environment, stdout: help, stderr: sink() }),
      0,
    );
    assert.match(help.read(), /CliUpgradeRequired/u);
    // `env` too: it is how an outdated operator finds the store the recording
    // lives in, so it stays outside the gate by design.
    const environment = await runOffline(site, ["env"]);
    assert.equal(environment.exitCode, 0, environment.stderr);
    assert.equal(environment.result.ok, true);
    // `changelog` too: it is how the upgraded CLI explains what moved (TR01225).
    const changelog = await runOffline(site, ["changelog", "--since", "0.18.0"]);
    assert.equal(changelog.exitCode, 0, changelog.stderr);
    assert.equal(changelog.result.ok, true);
  });
});

test("the offline verbs run when the recording is current, absent, or unreadable", async (testContext) => {
  await testContext.test("a recorded latest equal to this CLI proceeds", async (caseContext) => {
    const site = await fixture(caseContext);
    await seedRecordingLatest(site, CLI_VERSION, { apiOrigin: OTHER_API_ORIGIN });
    const { exitCode, result } = await runOffline(site, ["help", "--json"]);
    assert.equal(exitCode, 0);
    assert.equal(result.ok, true);
  });

  await testContext.test("a recorded latest behind this CLI proceeds", async (caseContext) => {
    const site = await fixture(caseContext);
    await seedRecordingLatest(site, "0.0.1", { apiOrigin: OTHER_API_ORIGIN });
    const { exitCode, result } = await runOffline(site, ["help", "--json"]);
    assert.equal(exitCode, 0);
    assert.equal(result.ok, true);
  });

  // A clean machine must still be able to validate a fixture: nothing recorded
  // is not evidence that this CLI is behind.
  await testContext.test("nothing recorded proceeds", async (caseContext) => {
    const site = await fixture(caseContext);
    const { exitCode, result } = await runOffline(site, ["help", "--json"]);
    assert.equal(exitCode, 0);
    assert.equal(result.ok, true);
  });

  // Neither is a store this process cannot read. Turning a corrupt store into
  // a refusal to run `help` would take away the command that explains the fix.
  await testContext.test("a store that cannot be read proceeds", async (caseContext) => {
    const site = await fixture(caseContext);
    await mkdir(site.storeDirectory, { recursive: true, mode: 0o700 });
    await writeFile(site.storePath, "{ not json", { mode: 0o600 });
    const { exitCode, result } = await runOffline(site, ["help", "--json"]);
    assert.equal(exitCode, 0);
    assert.equal(result.ok, true);
  });
});

// Only production names what npm publishes. A local Taproot built from a branch
// reports that branch's CLI version, which may be newer than any release, so
// its recording must not refuse the offline verbs (OTHER_API_ORIGIN is the
// production origin; API_ORIGIN is the local one).
test("only the production origin's recorded latest counts", async (testContext) => {
  await testContext.test("a newer local recording proceeds", async (caseContext) => {
    const site = await fixture(caseContext);
    await seedRecordingLatest(site, "9.9.9");
    await seedRecordingLatest(site, "0.0.1", { apiOrigin: OTHER_API_ORIGIN });
    const { exitCode, result } = await runOffline(site, ["help", "--json"]);
    assert.equal(exitCode, 0);
    assert.equal(result.ok, true);
  });

  await testContext.test("a newer production recording refuses while the endpoint is local", async (caseContext) => {
    const site = await fixture(caseContext);
    await seedRecordingLatest(site, "0.0.1");
    await seedRecordingLatest(site, "9.9.9", { apiOrigin: OTHER_API_ORIGIN });
    const { exitCode, result } = await runOffline(site, ["help"]);
    assert.equal(exitCode, 1);
    assert.equal(result.error.code, "cli.outdated");
  });
});

// ---------------------------------------------------------------------------
// The store itself
// ---------------------------------------------------------------------------

test("reading a store that does not exist is an empty store, not a failure", async (testContext) => {
  const site = await fixture(testContext);
  assert.deepEqual(await readCredentialStore(site.environment), { path: site.storePath, credentials: [] });
});

test("a symlinked credentials file is refused rather than followed", async (testContext) => {
  const site = await fixture(testContext);
  const elsewhere = path.join(site.root, "elsewhere.json");
  await writeFile(elsewhere, `${JSON.stringify({ schemaVersion: 1, credentials: [] })}\n`);
  await mkdir(site.storeDirectory, { recursive: true, mode: 0o700 });
  await symlink(elsewhere, site.storePath);

  await assert.rejects(
    readCredentialStore(site.environment),
    (error) => error?.code === "credentials.not_regular",
  );
  // And the refusal reaches the verbs that read it, rather than being swallowed.
  const { invocation } = invoke(site, api([]), { verb: "logout" });
  await assert.rejects(logout(invocation), (error) => error?.code === "credentials.not_regular");
});

test("a store that cannot be vouched for is refused with a stable code", async (testContext) => {
  const cases = [
    { name: "not JSON", contents: "{ not json", code: "credentials.invalid_json" },
    { name: "not an object", contents: "[]", code: "credentials.contract" },
    {
      // v1 is the pre-TR00645 per-site store. It is refused rather than
      // migrated: the CLI is unpublished, so the only v1 stores are local, and
      // a migration path would be code written for nobody.
      name: "unsupported version",
      contents: JSON.stringify({ schemaVersion: 1, credentials: [] }),
      code: "credentials.unsupported_version",
    },
    {
      name: "no credentials array",
      contents: JSON.stringify({ schemaVersion: 2 }),
      code: "credentials.contract",
    },
    {
      name: "malformed key",
      contents: JSON.stringify({
        schemaVersion: 2,
        credentials: [{
          apiOrigin: API_ORIGIN,
          accountId: ACCOUNT_ID,
          key: "",
          keyId: KEY_ID,
          keyPrefix: KEY_PREFIX,
          createdAt: "2026-08-30T00:00:00.000Z",
        }],
      }),
      code: "credentials.contract",
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (subContext) => {
      const site = await fixture(subContext);
      await mkdir(site.storeDirectory, { recursive: true, mode: 0o700 });
      await writeFile(site.storePath, scenario.contents);
      await assert.rejects(
        readCredentialStore(site.environment),
        // The refusal names the file it is about: login and logout fail through
        // the same store, and the path is what the operator repairs or removes.
        (error) => error?.code === scenario.code && error.message.includes(site.storePath),
      );
    });
  }
});

test("login refuses an unusable store before any request is made", async (testContext) => {
  const site = await fixture(testContext);
  await mkdir(site.storeDirectory, { recursive: true, mode: 0o700 });
  await symlink(path.join(site.root, "elsewhere.json"), site.storePath);
  const wire = api([]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  // The refusal lands before start, where no credential exists to orphan.
  await assert.rejects(login(invocation), (error) => error?.code === "credentials.not_regular");
  assert.equal(wire.calls.length, 0);
});

test("login refuses a store with no room for the credential before minting one", async (testContext) => {
  const site = await fixture(testContext);

  // Fill to just under the reader's cap, directly rather than through
  // `saveCredential`, because the writer's own bound would refuse the last of
  // these and the shape under test is a store that reads back fine and simply
  // has no room left.
  const credentials = [];
  const size = () => Buffer.byteLength(`${JSON.stringify({ schemaVersion: 2, credentials }, undefined, 2)}\n`, "utf8");
  for (let index = 0; size() < LIMITS.credentialsBytes - 1_400; index++) {
    credentials.push({
      apiOrigin: `https://${String(index).padStart(4, "0")}${"x".repeat(200)}.test`,
      accountId: ACCOUNT_ID,
      key: STORED_KEY,
      keyId: KEY_ID,
      keyPrefix: KEY_PREFIX,
      createdAt: "2023-11-14T22:13:20.000Z",
    });
  }
  await mkdir(site.storeDirectory, { recursive: true, mode: 0o700 });
  await writeFile(site.storePath, `${JSON.stringify({ schemaVersion: 2, credentials }, undefined, 2)}\n`, {
    mode: 0o600,
  });
  const before = await storeContents(site);

  const wire = api([startRoute(), claimRoute(ISSUED)]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(login(invocation), (error) => error?.code === "credentials.too_large");
  // The whole value of projecting: nothing was minted, so there is no live
  // credential to go and revoke.
  assert.equal(wire.calls.length, 0);
  assert.deepEqual(await storeContents(site), before);
});

test("a claim that outruns the store surfaces the orphaned key with revoke guidance", async (testContext) => {
  const site = await fixture(testContext);
  // Readable but not writable: the preflight passes (nothing stored yet), the
  // claim mints, and only then does the write fail — the disk-full shape.
  // chmod rather than mkdir's mode, because the fixture already created this
  // directory for settings.json and mkdir would silently leave it writable.
  await mkdir(site.storeDirectory, { recursive: true });
  await chmod(site.storeDirectory, 0o500);
  // Restored in the body, not an `after` hook: the fixture's own recursive rm
  // is registered first and runs first, and it cannot unlink settings.json out
  // of a directory this test left read-only.
  testContext.after(() => chmod(site.storeDirectory, 0o700).catch(() => {}));
  const wire = api([startRoute(), claimRoute(ISSUED)]);
  const { invocation } = invoke(site, wire, { verb: "login" });

  await assert.rejects(
    login(invocation),
    (error) =>
      error?.code === "login.credential_unstored"
      && error.message.includes(KEY_ID)
      && error.message.includes(KEY_PREFIX)
      && error.message.includes("Revoke")
      && !error.message.includes(RAW_KEY)
      && !error.message.includes(DEVICE_CODE),
  );
  assert.equal(await storeContents(site), undefined);
  await chmod(site.storeDirectory, 0o700);
});

/**
 * The writer and the reader must agree on what is acceptable. TR00645 dropped
 * the record-count bound that used to keep the file under the reader's byte
 * cap, so the writer now checks the cap directly — the failure it prevents is
 * the worst shape available, a write that succeeds and a store that can never
 * be read again.
 *
 * Per-field bounds do most of the work: no single value can be large enough on
 * its own. What they cannot bound is how many origins accumulate, which is the
 * gap this closes.
 */
test("a store write that would exceed the read bound is refused, not written", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);

  let refusal;
  for (let index = 0; index < 200 && refusal === undefined; index++) {
    try {
      await saveCredential(
        site.environment,
        {
          apiOrigin: `https://${String(index).padStart(4, "0")}${"x".repeat(1_900)}.test`,
          accountId: ACCOUNT_ID,
          key: STORED_KEY,
          keyId: KEY_ID,
          keyPrefix: KEY_PREFIX,
        },
        { now: () => 1_700_000_000_000 },
      );
    } catch (error) {
      refusal = error;
    }
  }

  assert.equal(refusal?.code, "credentials.too_large");
  // And the store the refusal protected is still readable, which is the whole
  // point: a partial write here would have bricked every later command.
  const stored = await readCredentialStore(site.environment);
  assert.ok(stored.credentials.some((entry) => entry.apiOrigin === API_ORIGIN));
});

test("the store location follows the injected environment, not the process", async (testContext) => {
  const site = await fixture(testContext);
  const home = path.join(site.root, "home");
  await mkdir(home, { recursive: true });

  // XDG_CONFIG_HOME first, then HOME/.config. Neither reads process.env.
  assert.equal(
    (await readCredentialStore({ XDG_CONFIG_HOME: site.configHome })).path,
    path.join(site.configHome, "taproot-site", "credentials.json"),
  );
  assert.equal(
    (await readCredentialStore({ HOME: home })).path,
    path.join(home, ".config", "taproot-site", "credentials.json"),
  );
  // A relative or unprintable value is not a directory; it falls through.
  assert.equal(
    (await readCredentialStore({ XDG_CONFIG_HOME: "relative/path", HOME: home })).path,
    path.join(home, ".config", "taproot-site", "credentials.json"),
  );
});

test("sites and use send the CLI version and preserve selection when listing is refused", async (context) => {
  for (const verb of ["sites", "use"]) {
    await context.test(verb, async (child) => {
      const site = await fixture(child);
      await seedCredential(site);
      const before = await readFile(site.configPath, "utf8");
      const message =
        "CLI 0.2.0 is outdated; latest is 9.9.9. Upgrade with: npm install -g @taprootio/site-authoring@latest.";
      const wire = api([{
        method: "GET",
        pathname: "/api/v1/site-authoring/authorable-sites",
        reply: (call) => {
          assert.equal(call.search.get("cliVersion"), CLI_VERSION);
          assert.equal(call.headers.authorization, `Bearer ${STORED_KEY}`);
          return jsonResponse({
            code: 3,
            message,
            details: [{
              "@type": "type.googleapis.com/google.rpc.BadRequest.FieldViolation",
              field: "CliUpgradeRequired",
              description: message,
            }],
          }, 400);
        },
      }]);
      const { invocation, progress } = invoke(site, wire, { verb, siteSelector: OTHER_SITE_ID });
      await assert.rejects((verb === "sites" ? sites : use)(invocation), (error) => {
        assert.equal(error.refusalKind(), "cli_outdated");
        assert.equal(error.message, message);
        return true;
      });
      assert.equal(wire.calls.length, 1);
      assert.equal(await readFile(site.configPath, "utf8"), before);
      assert.ok(progress.some((line) => line.includes(message)));
    });
  }
});

// ── Sites, kinds, and the authoring surface (TR00790) ───────────────────────

const MANAGED_DOCS_SITE_ID = "cccc3333-dddd-4333-8333-eeee33333333";
const PREBUILT_DOCS_SITE_ID = "dddd4444-eeee-4444-8444-ffff44444444";

function authorableSitesRoute() {
  return {
    method: "GET",
    pathname: "/api/v1/site-authoring/authorable-sites",
    reply: {
      sites: [
        { siteId: SITE_ID, name: "Blog", primaryDomain: "blog.example.test", siteType: "SITE_TYPE_STANDARD",
          authoringSurface: "SITE_AUTHORING_SURFACE_STANDARD" },
        { siteId: MANAGED_DOCS_SITE_ID, name: "WTFM docs", siteType: "SITE_TYPE_DOCS",
          docsPublicationMode: "DOCS_PUBLICATION_MODE_MANAGED",
          authoringSurface: "SITE_AUTHORING_SURFACE_DOCS_PRESENTATION" },
        { siteId: PREBUILT_DOCS_SITE_ID, name: "Espalier docs", siteType: "SITE_TYPE_DOCS",
          docsPublicationMode: "DOCS_PUBLICATION_MODE_PREBUILT",
          authoringSurface: "SITE_AUTHORING_SURFACE_NONE" },
      ],
    },
  };
}

test("sites lists every kind with its surface, and says which sites take no verb", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api([authorableSitesRoute()]);
  const { invocation, progress } = invoke(site, wire, { verb: "sites" });
  const result = await sites(invocation);

  assert.equal(result.sites.total, 3);
  assert.deepEqual(result.sites.items.map((item) => [item.siteType, item.docsPublicationMode, item.authoringSurface]), [
    ["standard", undefined, "standard"],
    ["docs", "managed", "docs-presentation"],
    ["docs", "prebuilt", "none"],
  ]);
  assert.ok(progress.some((line) => line.includes(`${SITE_ID}  Blog  [standard]  blog.example.test`)));
  assert.ok(progress.some((line) => line.includes(`${MANAGED_DOCS_SITE_ID}  WTFM docs  [docs, managed]`)));
  assert.ok(progress.some((line) => line.startsWith("    docs-presentation: design and theming only")));
  assert.ok(progress.some((line) => line.startsWith("    none: no authoring verb")));
});

test("use records the selected site's surface in the configuration", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api([authorableSitesRoute()]);
  const { invocation, progress } = invoke(site, wire, { verb: "use", siteSelector: "wtfm docs" });
  const result = await use(invocation);

  assert.equal(result.siteId, MANAGED_DOCS_SITE_ID);
  assert.deepEqual(result.site, {
    siteId: MANAGED_DOCS_SITE_ID,
    name: "WTFM docs",
    primaryDomain: "",
    siteType: "docs",
    docsPublicationMode: "managed",
    authoringSurface: "docs-presentation",
  });
  const written = JSON.parse(await readFile(site.configPath, "utf8"));
  assert.equal(written.authoringSurface, "docs-presentation");
  assert.equal(written.siteId, MANAGED_DOCS_SITE_ID);
  assert.ok(progress.some((line) => line.includes("Authoring surface docs-presentation")));

  // whoami reads the recording back, offline.
  const offline = api([]);
  const whoamiRun = invoke(site, offline, { verb: "whoami" });
  const reported = await whoami(whoamiRun.invocation);
  assert.equal(offline.calls.length, 0);
  assert.equal(reported.authoringSurface, "docs-presentation");
  assert.ok(whoamiRun.progress.some((line) => line.includes(`Site: ${MANAGED_DOCS_SITE_ID} (docs-presentation`)));
});

test("use with a leading --config rewrites the file it names, which must exist (TR01428)", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const named = path.join(site.project, "other", "taproot-site.json");
  await mkdir(path.dirname(named), { recursive: true });
  await writeFile(named, `${JSON.stringify({ configVersion: 1, siteId: SITE_ID, workspaceDir: "other-site" })}\n`);
  const discoveredBefore = await readFile(site.configPath, "utf8");

  const wire = api([authorableSitesRoute()]);
  const { invocation } = invoke(site, wire, { verb: "use", siteSelector: "wtfm docs", configPath: named });
  const result = await use(invocation);
  assert.equal(result.siteId, MANAGED_DOCS_SITE_ID);
  const written = JSON.parse(await readFile(named, "utf8"));
  assert.equal(written.siteId, MANAGED_DOCS_SITE_ID);
  assert.equal(written.workspaceDir, "other-site");
  assert.equal(await readFile(site.configPath, "utf8"), discoveredBefore, "the discovered file is left alone");

  const missing = path.join(site.project, "nowhere", "taproot-site.json");
  await assert.rejects(
    use(invoke(site, api([authorableSitesRoute()]), { verb: "use", siteSelector: "wtfm docs", configPath: missing }).invocation),
    (error) => error?.code === "config.not_found",
  );
  await assert.rejects(readFile(missing, "utf8"), { code: "ENOENT" });
});

for (const capability of ["delegation.social", "delegation.tasks"]) {
  test(`a signed-in run may ask a Standard site for ${capability}`, async (testContext) => {
    const site = await fixture(testContext);
    await writeFile(
      site.configPath,
      `${JSON.stringify({ configVersion: 1, siteId: SITE_ID, authoringSurface: "standard", workspaceDir: "site" })}\n`,
    );
    await seedCredential(site);
    const wire = api([
      exchangeRoute({
        reply: {
          ...exchangeRoute().reply,
          capabilities: [capability],
          authoringSurface: "SITE_AUTHORING_SURFACE_STANDARD",
        },
      }),
    ]);
    await openSession(invoke(site, wire, { verb: "status", capabilities: [capability] }).invocation);

    assert.deepEqual(wire.calls.find((call) => call.pathname === EXCHANGE_PATH).body.capabilities, [capability]);
  });
}

test("a Docs-presentation exchange asks only for the capabilities the surface offers", async (testContext) => {
  const site = await fixture(testContext, { siteId: MANAGED_DOCS_SITE_ID });
  await writeFile(
    site.configPath,
    `${JSON.stringify({ configVersion: 1, siteId: MANAGED_DOCS_SITE_ID, authoringSurface: "docs-presentation", workspaceDir: "site" })}\n`,
  );
  await seedCredential(site);
  const wire = api([
    exchangeRoute({
      reply: {
        ...exchangeRoute().reply,
        siteId: MANAGED_DOCS_SITE_ID,
        capabilities: ["delegation.deployments", "delegation.design"],
        authoringSurface: "SITE_AUTHORING_SURFACE_DOCS_PRESENTATION",
      },
    }),
    { method: "GET", pathname: /\/deploy\/review$/u, reply: {} },
    {
      method: "POST",
      pathname: READINESS,
      reply: { state: "PAGE_PUBLISHING_READINESS_STATE_READY", hasCandidateChanges: false, blockers: [] },
    },
    { method: "GET", pathname: DEPLOYMENTS, reply: { deployments: [], nextPageToken: "" } },
  ]);
  const { invocation } = invoke(site, wire, {
    verb: "status",
    surface: "docs-presentation",
    capabilities: ["delegation.content", "delegation.deployments"],
  });
  const result = await status(invocation);

  assert.equal(result.ok, true);
  assert.equal(result.authoringSurface, "docs-presentation");
  const exchange = wire.calls.find((call) => call.pathname === EXCHANGE_PATH);
  // Content was dropped before the request: the site's exchange refuses it by
  // name, and a status run does not need it there.
  assert.deepEqual(exchange.body.capabilities, ["delegation.deployments"]);
});

test("a recorded site the exchange no longer offers gets the run-use-again hint on top of Not found", async (testContext) => {
  const site = await fixture(testContext, { siteId: MANAGED_DOCS_SITE_ID });
  await writeFile(
    site.configPath,
    `${JSON.stringify({ configVersion: 1, siteId: MANAGED_DOCS_SITE_ID, authoringSurface: "docs-presentation", workspaceDir: "site" })}\n`,
  );
  await seedCredential(site);
  // What the server answers once a managed Docs source has become prebuilt:
  // the same Not found every site the account cannot author gets.
  const wire = api([
    exchangeRoute({ reply: jsonResponse({ code: 5, message: "That site is not available for authoring." }, 404) }),
  ]);
  const { invocation, progress } = invoke(site, wire, { verb: "status", surface: "docs-presentation" });

  await assert.rejects(status(invocation), (error) => error.httpStatus === 404);
  assert.ok(progress.some((line) => line.includes("publication mode may have changed") && line.includes("use <site>")));
  assert.equal(wire.calls.length, 1);
  assert.equal(wire.calls[0].pathname, EXCHANGE_PATH);
});

test("the same Not found without a recorded surface carries no Docs hint", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  const wire = api([
    exchangeRoute({ reply: jsonResponse({ code: 5, message: "That site is not available for authoring." }, 404) }),
  ]);
  const { invocation, progress } = invoke(site, wire, { verb: "status", surface: "docs-presentation" });

  await assert.rejects(status(invocation), (error) => error.httpStatus === 404);
  assert.ok(!progress.some((line) => line.includes("publication mode may have changed")));
});

test("a configuration naming an unknown surface is refused rather than read as one", async (testContext) => {
  const site = await fixture(testContext);
  await seedCredential(site);
  await writeFile(
    site.configPath,
    `${JSON.stringify({ configVersion: 1, siteId: SITE_ID, authoringSurface: "everything", workspaceDir: "site" })}\n`,
  );
  const wire = api([]);
  await assert.rejects(
    status(invoke(site, wire, { verb: "status", surface: "docs-presentation" }).invocation),
    (error) => error.code === "config.authoring_surface",
  );
  assert.equal(wire.calls.length, 0);
});

test("media upload on a Docs-presentation site exchanges for Design alone, never the whole envelope", async (testContext) => {
  const site = await fixture(testContext, { siteId: MANAGED_DOCS_SITE_ID });
  await writeFile(
    site.configPath,
    `${JSON.stringify({ configVersion: 1, siteId: MANAGED_DOCS_SITE_ID, authoringSurface: "docs-presentation", workspaceDir: "site" })}\n`,
  );
  await mkdir(path.join(site.project, "site", "media"), { recursive: true });
  await seedCredential(site);
  const wire = api([
    exchangeRoute({
      reply: {
        ...exchangeRoute().reply,
        siteId: MANAGED_DOCS_SITE_ID,
        capabilities: ["delegation.design"],
        authoringSurface: "SITE_AUTHORING_SURFACE_DOCS_PRESENTATION",
      },
    }),
  ]);
  const { invocation } = invoke(site, wire, {
    verb: "media upload",
    surface: "docs-presentation",
    capabilities: ["delegation.content"],
    surfaceCapabilities: { "docs-presentation": ["delegation.design"] },
  });
  // The exchange is the first thing the verb does; an empty media directory
  // then ends the run before any upload, which is all this test needs.
  await assert.rejects(mediaUpload(invocation), (error) => error.code === "media.none_found");

  const exchange = wire.calls.find((call) => call.pathname === EXCHANGE_PATH);
  assert.deepEqual(exchange.body.capabilities, ["delegation.design"]);
  assert.equal(wire.calls.length, 1);
});

test("a verb whose request narrows to nothing is refused rather than minting the whole envelope", async (testContext) => {
  const site = await fixture(testContext, { siteId: MANAGED_DOCS_SITE_ID });
  await writeFile(
    site.configPath,
    `${JSON.stringify({ configVersion: 1, siteId: MANAGED_DOCS_SITE_ID, authoringSurface: "docs-presentation", workspaceDir: "site" })}\n`,
  );
  await seedCredential(site);
  const wire = api([]);
  await assert.rejects(
    status(invoke(site, wire, { verb: "status", surface: "docs-presentation", capabilities: ["delegation.content"] }).invocation),
    (error) => error.code === "surface.capabilities_unavailable",
  );
  assert.equal(wire.calls.length, 0);
});
