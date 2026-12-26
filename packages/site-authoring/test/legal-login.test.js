import { assertTimeCloseTo } from "../test-support/timing.js";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { claimCliAuthorization, startCliAuthorization } from "../src/api.js";
import { legalMap } from "../src/verbs/legal-map.js";
import { CAPABILITY_LEGAL_MAP, legalGrantCapabilities, SITE_AUTHORING_CAPABILITIES } from "../src/capabilities.js";
import { runCli } from "../src/cli.js";
import { SiteAuthoringError } from "../src/errors.js";
import { ApiError } from "../src/transport.js";
import { findCredential, readCredentialStore, saveCredential, updateCredentialMetadata } from "../src/credentials.js";
import { openSession } from "../src/session.js";
import { login } from "../src/verbs/login.js";
import { MANIFEST_FILE_NAME, MANIFEST_VERSION } from "../src/workspace.js";
import { logout } from "../src/verbs/logout.js";

const SITE = "aaaa1111-bbbb-4111-8111-cccc11111111";
const OTHER_SITE = "bbbb2222-cccc-4222-8222-dddd22222222";
const ACCOUNT = "eeee5555-ffff-4555-8555-aaaa55555555";
const KEY_ID = "dddd4444-eeee-4444-8444-ffff44444444";
const ORIGIN = "https://app.taproot.test";
const NOW = Date.parse("2026-10-28T12:00:00.000Z");
const SECRET = "tr_live_legal_secret_never_display_this_value";
const DEVICE = "D".repeat(43);
// Literals: a sign-in saved by an earlier release holds exactly this list (TR01626).
const CAPS = ["delegation.content", "delegation.design", "delegation.deployments", "delegation.legal-drafts"];
const issued = {
  status: "CLI_AUTHORIZATION_CLAIM_STATUS_ISSUED", rawKey: SECRET, keyId: KEY_ID,
  keyPrefix: "tr_live_test...", accountId: ACCOUNT, keyExpiresAt: "2026-10-29T12:00:00.000Z",
  legalDraftSiteId: SITE, capabilities: CAPS, legalDraftPlatformSite: true,
};

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "taproot-legal-login-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const environment = { XDG_CONFIG_HOME: root };
  const directory = path.join(root, "taproot-site");
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, "settings.json"), JSON.stringify({ schemaVersion: 1, apiBaseUrl: `${ORIGIN}/api` }));
  const config = { siteId: SITE, authoringSurface: "standard" };
  return { environment, config, store: path.join(directory, "credentials.json"), invocation: {
    environment, resolvedConfig: config, now: () => NOW, onProgress: () => {},
  } };
}

function account() {
  return { apiOrigin: ORIGIN, accountId: ACCOUNT, key: "tr_live_existing_account_secret", keyId: KEY_ID, keyPrefix: "tr_live_account...", createdAt: new Date(NOW).toISOString() };
}
function legal(siteId = SITE) {
  return { apiOrigin: ORIGIN, accountId: ACCOUNT, key: SECRET, keyId: KEY_ID, keyPrefix: "tr_live_legal...", keyExpiresAt: issued.keyExpiresAt, purpose: "legal-drafts", siteId, capabilities: CAPS, legalDraftPlatformSite: true };
}
function clientFor(response = issued) {
  const starts = [];
  return { starts, request: async (_path, options) => {
    starts.push(options.body);
    return { deviceCode: DEVICE, userCode: "BCDF-2345", expiresInSeconds: 900, pollIntervalSeconds: 5, legalDraftSiteId: SITE };
  }, replaceablePost: async () => response };
}

test("v2 account records migrate without mixing legal sites or losing CAS metadata", async (t) => {
  const f = await fixture(t);
  await writeFile(f.store, JSON.stringify({ schemaVersion: 2, credentials: [account()] }));
  await saveCredential(f.environment, legal(), { now: () => NOW });
  await saveCredential(f.environment, legal(OTHER_SITE), { now: () => NOW });
  assert.equal(JSON.parse(await readFile(f.store, "utf8")).schemaVersion, 3);
  assert.equal((await findCredential(f.environment, ORIGIN)).credential.key, account().key);
  assert.equal((await findCredential(f.environment, ORIGIN, { siteId: SITE })).credential.key, SECRET);
  assert.equal(await updateCredentialMetadata(f.environment, ORIGIN, KEY_ID, { keyExpiresAt: "2026-12-01T12:00:00.000Z" }), true);
  assert.equal((await readCredentialStore(f.environment)).credentials.length, 3);
  await logout({ ...f.invocation, legalDrafts: true });
  assert.equal((await findCredential(f.environment, ORIGIN, { siteId: SITE })).credential, undefined);
  assert.ok((await findCredential(f.environment, ORIGIN)).credential);
  assert.ok((await findCredential(f.environment, ORIGIN, { siteId: OTHER_SITE })).credential);
});

test("a selected grant is stable for the batch and never hijacks ordinary or environment sessions", async (t) => {
  const f = await fixture(t);
  await saveCredential(f.environment, account(), { now: () => NOW });
  await saveCredential(f.environment, legal(), { now: () => NOW });
  const client = {};
  const selected = await openSession({ ...f.invocation, legalDrafts: true, client });
  assert.equal(selected.legalDrafts, true);
  const ordinary = await openSession({ ...f.invocation, client, now: () => NOW + 25 * 60 * 60 * 1000 });
  assert.equal(ordinary.legalDrafts, false);
  const progress = [];
  const expired = await openSession({ ...f.invocation, legalDrafts: true, client, now: () => NOW + 25 * 60 * 60 * 1000, onProgress: (line) => progress.push(line) });
  assert.equal(expired.client, client);
  assert.equal(expired.legalDrafts, true);
  assert.match(progress.join("\n"), /expired.*If Taproot refuses it.*login --legal-drafts/u);
  await logout({ ...f.invocation, legalDrafts: true });
  assert.equal(await openSession({ ...f.invocation, resolvedSession: selected }), selected);
  await assert.rejects(openSession({ ...f.invocation, legalDrafts: true }), { code: "auth.legal_grant_missing" });
  await assert.rejects(openSession({ ...f.invocation, legalDrafts: true, environment: { ...f.environment, TAPROOT_SITE_KEY: SECRET } }), { code: "auth.legal_environment_override" });
  const environment = await openSession({ ...f.invocation, client, environment: { ...f.environment, TAPROOT_SITE_KEY: SECRET } });
  assert.equal(environment.legalDrafts, false);
});

test("account logout explains separately stored legal draft grants", async (t) => {
  const f = await fixture(t);
  await saveCredential(f.environment, account(), { now: () => NOW });
  await saveCredential(f.environment, legal(), { now: () => NOW });
  const progress = [];
  await logout({ ...f.invocation, onProgress: (line) => progress.push(line) });
  assert.equal((await findCredential(f.environment, ORIGIN)).credential, undefined);
  assert.equal((await findCredential(f.environment, ORIGIN, { siteId: SITE })).credential.key, SECRET);
  assert.ok(progress.some((line) => line.includes("remain stored") && line.includes("--legal-drafts logout")));
  assert.doesNotMatch(progress.join("\n"), new RegExp(SECRET, "u"));
});

test("login pins the site, stores the approved grant, and never displays secrets", async (t) => {
  const f = await fixture(t);
  const client = clientFor();
  const progress = [];
  const result = await login({ ...f.invocation, client, legalDrafts: true, awaitEnter: async () => false, onProgress: (line) => progress.push(line) });
  assert.equal(client.starts[0].legalDraftSiteId, SITE);
  assert.equal(result.siteId, SITE);
  assert.equal((await findCredential(f.environment, ORIGIN, { siteId: SITE })).credential.key, SECRET);
  assert.doesNotMatch(JSON.stringify([result, progress]), new RegExp(`${SECRET}|${DEVICE}`, "u"));
});

test("server-issued grants survive five minutes of client clock skew", async (t) => {
  for (const skew of [-5, 5]) {
    const f = await fixture(t);
    const client = clientFor();
    let claims = 0;
    client.replaceablePost = async () => { claims += 1; return issued; };
    const now = () => NOW + skew * 60 * 1000;
    const result = await login({ ...f.invocation, client, now, legalDrafts: true, awaitEnter: async () => false });
    assert.equal(result.siteId, SITE);
    assert.equal(claims, 1);
    const stored = (await findCredential(f.environment, ORIGIN, { siteId: SITE })).credential;
    assert.equal(stored.key, SECRET);
    assertTimeCloseTo(Date.parse(stored.keyExpiresAt), Date.parse(issued.keyExpiresAt));
    assert.equal((await openSession({ ...f.invocation, now, legalDrafts: true, client })).client, client);
  }
});

test("old servers and mis-scoped or malformed claims fail closed", async () => {
  const start = clientFor();
  start.request = async () => ({ deviceCode: DEVICE, userCode: "BCDF-2345", expiresInSeconds: 900, pollIntervalSeconds: 5 });
  await assert.rejects(startCliAuthorization(start, { keyName: "CLI", legalDraftSiteId: SITE }), { code: "login.start_contract" });
  for (const change of [
    { legalDraftSiteId: OTHER_SITE }, { capabilities: SITE_AUTHORING_CAPABILITIES },
    { keyExpiresAt: undefined }, { keyExpiresAt: "not-a-timestamp" },
  ]) {
    await assert.rejects(claimCliAuthorization(clientFor({ ...issued, ...change }), DEVICE, {}, { legalDraftSiteId: SITE, now: () => NOW }), { code: "login.claim_unusable" });
  }
});

test("a legal grant keeps the list saved by earlier releases", () => {
  assert.deepEqual(legalGrantCapabilities([]), CAPS);
  assert.deepEqual(legalGrantCapabilities([CAPABILITY_LEGAL_MAP]), [...CAPS, CAPABILITY_LEGAL_MAP]);
});

test("stored grants require a parseable expiry and exact scope", async (t) => {
  const f = await fixture(t);
  for (const change of [
    { keyExpiresAt: undefined }, { keyExpiresAt: "not-a-timestamp" },
    { keyExpiresAt: "2026-99-99T12:00:00.000Z" }, { keyExpiresAt: "2026-02-30T12:00:00.000Z" },
    { capabilities: SITE_AUTHORING_CAPABILITIES },
    { siteId: "invalid" },
  ]) {
    await assert.rejects(saveCredential(f.environment, { ...legal(), ...change }, { now: () => NOW }), { code: "credentials.contract" });
  }
  for (const keyExpiresAt of ["2026-10-27T12:00:00.000Z", "2026-12-01T12:00:00.000Z"]) {
    await saveCredential(f.environment, { ...legal(), keyExpiresAt }, { now: () => NOW });
    assertTimeCloseTo(Date.parse((await findCredential(f.environment, ORIGIN, { siteId: SITE })).credential.keyExpiresAt), Date.parse(keyExpiresAt));
  }
});

test("CLI routes explicit global and login options to the same mode", async () => {
  for (const arguments_ of [["--legal-drafts", "pages", "push"], ["login", "--legal-drafts"]]) {
    let invocation;
    const output = { write: () => {} };
    const verb = arguments_.includes("login") ? "login" : "pages push";
    const exit = await runCli({ arguments_, environment: {}, stdout: output, stderr: output, handlers: { [verb]: async (value) => { invocation = value; return { ok: true }; } } });
    assert.equal(exit, 0);
    assert.equal(invocation.legalDrafts, true);
  }
});


test("login recovery preserves the requested grant and never reveals secrets", async (t) => {
  for (const legalDrafts of [false, true]) {
    for (const scenario of ["expired", "consumed", "unknown", "timeout", "lost-timeout", "cancelled", "lost-cancelled", "unstored"]) {
      const f = await fixture(t);
      let clock = NOW;
      const status = (name) => ({ status: `CLI_AUTHORIZATION_CLAIM_STATUS_${name}` });
      const client = {
        request: async () => ({ deviceCode: DEVICE, userCode: "BCDF-2345", expiresInSeconds: 1, pollIntervalSeconds: 1, ...(legalDrafts ? { legalDraftSiteId: SITE } : {}) }),
        sleep: async (milliseconds) => { clock += milliseconds; },
        replaceablePost: async () => {
          if (scenario === "expired") return status("EXPIRED");
          if (scenario === "consumed") return { ...status("CONSUMED"), keyId: KEY_ID, keyPrefix: issued.keyPrefix };
          if (scenario === "unknown") throw new ApiError(404, { code: 5 }, {});
          if (scenario === "timeout") return status("PENDING");
          if (scenario === "lost-timeout") throw new SiteAuthoringError("transport.mutation_ambiguous", "lost");
          if (scenario === "cancelled" || scenario === "lost-cancelled") {
            const error = new SiteAuthoringError("site.cancelled", "The command was cancelled.");
            if (scenario === "lost-cancelled") error.ambiguousMutation = true;
            throw error;
          }
          await mkdir(f.store);
          if (legalDrafts) return issued;
          return { status: issued.status, rawKey: issued.rawKey, keyId: issued.keyId, keyPrefix: issued.keyPrefix, accountId: issued.accountId, keyExpiresAt: issued.keyExpiresAt };
        },
      };
      const expectedCommand = `taproot-site login${legalDrafts ? " --legal-drafts" : ""}`;
      await assert.rejects(login({ ...f.invocation, now: () => clock, client, legalDrafts, awaitEnter: async () => false }), (error) => {
        if (scenario !== "cancelled" || legalDrafts) assert.ok(error.message.includes(expectedCommand), `${scenario}: ${error.message}`);
        if (!legalDrafts) assert.doesNotMatch(error.message, /--legal-drafts/u);
        if (["consumed", "lost-timeout", "lost-cancelled", "unstored"].includes(scenario)) {
          assert.match(error.message, /credential.*issued/su);
          assert.match(error.message, /API keys/u);
        }
        assert.doesNotMatch(error.message, new RegExp(`${SECRET}|${DEVICE}`, "u"));
        return true;
      });
    }
  }
});

test("login slows claims after throttles and respects Retry-After within the wait", async (t) => {
  const f = await fixture(t);
  const pending = { status: "CLI_AUTHORIZATION_CLAIM_STATUS_PENDING" };
  const responses = [pending, new ApiError(429, {}, new Headers({ "retry-after": "25" })), pending,
    new ApiError(429, {}), pending, issued];
  const waits = [];
  const progress = [];
  let clock = NOW;
  const client = clientFor();
  client.replaceablePost = async () => {
    const response = responses.shift();
    if (response instanceof ApiError) throw response;
    return response;
  };
  client.sleep = async (milliseconds) => { waits.push(milliseconds); clock += milliseconds; };

  const result = await login({
    ...f.invocation, client, legalDrafts: true, now: () => clock, awaitEnter: async () => false,
    onProgress: (line) => progress.push(line),
  });

  assert.equal(result.ok, true);
  assert.equal(waits.length, 5);
  [5_000, 25_000, 10_000, 15_000, 15_000].forEach((expected, index) => assertTimeCloseTo(waits[index], expected));
  assert.equal(progress.filter((line) => line.includes("rate limiting")).length, 1);
});

test("managed structured data consent stores a separate direct credential for the selected site", async (t) => {
  const f = await fixture(t);
  await saveCredential(f.environment, account(), { now: () => NOW });
  await saveCredential(f.environment, legal(), { now: () => NOW });
  const { legalDraftSiteId, legalDraftPlatformSite, ...baseClaim } = issued;
  const client = clientFor({
    ...baseClaim, managedStructuredDataSiteId: SITE, capabilities: ["delegation.managed-structured-data"],
  });
  client.request = async (_path, { body }) => {
    assert.equal(body.managedStructuredDataSiteId, SITE);
    assert.equal(body.legalDraftSiteId, undefined);
    return {
      deviceCode: DEVICE, userCode: "BCDF-2345", expiresInSeconds: 900, pollIntervalSeconds: 5,
      managedStructuredDataSiteId: SITE,
    };
  };
  const granted = await login({ ...f.invocation, client, managedStructuredData: true, awaitEnter: async () => false });
  assert.equal(granted.managedStructuredData, true);
  const scope = { siteId: SITE, purpose: "managed-structured-data" };
  assert.equal((await findCredential(f.environment, ORIGIN, scope)).credential.key, SECRET);

  assert.equal((await openSession({ ...f.invocation, client, managedStructuredData: true })).client, client);
  await assert.rejects(
    openSession({ ...f.invocation, resolvedConfig: { ...f.config, siteId: OTHER_SITE }, managedStructuredData: true }),
    { code: "auth.managed_grant_missing" },
  );
  await logout({ ...f.invocation, managedStructuredData: true });
  assert.equal((await findCredential(f.environment, ORIGIN, scope)).credential, undefined);
  assert.equal((await findCredential(f.environment, ORIGIN, { siteId: SITE })).credential.key, SECRET);
  assert.equal((await findCredential(f.environment, ORIGIN)).credential.key, account().key);
});

test("legal map --dry-run previews a pulled legal page without sending an assignment", async (t) => {
  const f = await fixture(t);
  await saveCredential(f.environment, { ...legal(), capabilities: [...CAPS, CAPABILITY_LEGAL_MAP] }, { now: () => NOW });
  const workspaceDir = path.dirname(f.store);
  await writeFile(path.join(workspaceDir, MANIFEST_FILE_NAME), JSON.stringify({
    manifestVersion: MANIFEST_VERSION, siteId: SITE,
    pages: [{ path: "privacy", pageId: KEY_ID, templateType: "TEMPLATE_TYPE_LEGAL" }],
  }));
  const client = { request: async (_endpoint, options) => {
    assert.equal(options, undefined);
    return { sitePublishingPreferences: {} };
  } };
  let output = "";
  const exit = await runCli({
    arguments_: ["--legal-drafts", "legal", "map", "privacy", "/privacy", "--dry-run"],
    environment: f.environment, stdout: { write: (chunk) => { output += chunk; } }, stderr: { write: () => {} },
    handlers: { "legal map": (invocation) => legalMap({ ...invocation, client, now: () => NOW, resolvedConfig: { ...f.config, workspaceDir } }) },
  });
  const result = JSON.parse(output);
  assert.equal(exit, 0, output);
  assert.equal(result.dryRun, true);
  assert.deepEqual(result.legalDocuments, { privacy: KEY_ID });
  assert.deepEqual(result.undeployedPurposes, ["privacy"]);
});

test("legal map uses the approved site grant and clears only the named purpose", async (t) => {
  const f = await fixture(t);
  await saveCredential(f.environment, legal(), { now: () => NOW });
  await assert.rejects(legalMap(f.invocation), { code: "auth.legal_grant_missing" });
  const record = { ...legal(), capabilities: [...CAPS, CAPABILITY_LEGAL_MAP] };
  await saveCredential(f.environment, record, { now: () => NOW });
  const calls = [];
  const progress = [];
  const client = { request: async (endpoint, options) => {
    calls.push({ endpoint, options, priorProgress: progress.slice() });
    if (options) return { legalDocuments: { cookies: KEY_ID, unrelated: SITE } };
    const published = endpoint.includes("environment=SITE_ENVIRONMENT_PRODUCTION");
    const legalDocuments = published ? { privacy: KEY_ID, terms: "invalid" } : { privacy: KEY_ID, cookies: KEY_ID };
    return { sitePublishingPreferences: { legalDocuments } };
  } };
  const invocation = { ...f.invocation, client, onProgress: (line) => progress.push(line) };
  const read = await legalMap(invocation);
  assert.deepEqual(read.undeployedPurposes, ["cookies"]);
  assert.deepEqual(read.legalDocuments, { privacy: KEY_ID, cookies: KEY_ID });
  assert.deepEqual(read.publishedLegalDocuments, { privacy: KEY_ID });
  assert.match(read.nextStep, /legal map <purpose> clear/u);
  const preview = await legalMap({ ...invocation, legalMapArguments: ["cookies", "clear"], dryRun: true });
  assert.equal(preview.dryRun, true);
  assert.deepEqual(preview.currentLegalDocuments, read.legalDocuments);
  assert.deepEqual(preview.legalDocuments, read.publishedLegalDocuments);
  assert.deepEqual(preview.undeployedPurposes, []);
  assert.equal(preview.nextStep, undefined);
  assert.ok(calls.every((call) => !call.options));
  progress.length = 0;
  const cleared = await legalMap({ ...invocation, legalMapArguments: ["privacy", "clear"] });
  assert.deepEqual(cleared.legalDocuments, { cookies: KEY_ID });
  assert.match(cleared.nextStep, /deploy.*in the Taproot app/u);
  assert.deepEqual(cleared.undeployedPurposes, ["privacy", "cookies"]);
  const write = calls.at(-1);
  assert.equal(write.endpoint, "v1/sites/" + SITE + "/legal-map");
  assert.deepEqual(write.options.body, { siteId: SITE, purpose: "privacy", pageId: "" });
  assert.match(write.priorProgress.join("\n"), /CLI staging.*blocked.*must deploy.*Taproot app/u);
  await assert.rejects(legalMap({ ...invocation, legalMapArguments: ["other", "clear"] }), { code: "legal.map_usage" });
  assert.equal(calls.filter((call) => call.options).length, 1);
});
