import {
  CLI_BINARY_NAME,
  CLI_NAME,
  CLI_VERSION,
  DEFAULT_API_BASE_URL,
  EXTERNAL_WRITES_SETTING_KEY,
  EXTERNAL_WRITES_SETTING_LOCATION,
  PRODUCTION_API_ORIGIN,
  PUBLISH_KEY_ENVIRONMENT_VARIABLE,
  REFUSAL_PLATFORM_PAUSED,
  RESULT_SCHEMA_VERSION,
  ROLLOUT_REFUSAL_FIELD,
  VERB_LOGIN,
  VERB_USE,
  SURFACE_STANDARD,
} from "./constants.js";
import { CAPABILITY_LEGAL_MAP } from "./capabilities.js";
import { loadSiteConfig } from "./config.js";
import { cliOutdatedError, compareCliVersions, isBehindLatest } from "./cli-release.js";
import {
  credentialApiOrigin,
  readCredentialStore,
  selectCredential,
  updateCredentialMetadata,
} from "./credentials.js";
import { SiteAuthoringError } from "./errors.js";
import { withinByteBudget } from "./problems.js";
import { exchangeSiteAuthoringToken, withRefusalGuidance } from "./api.js";
import { ApiError, SiteApiClient } from "./transport.js";
import { readStoredApiBaseUrl } from "./settings.js";
import { capabilitiesForSurface, surfaceAllows, surfaceRefusal } from "./surface.js";


/**
 * The two things every verb does at its edges: open a credentialed session, and
 * shape the one machine-readable result that reaches stdout.
 *
 * Since TR00645 the credential a verb runs on is usually not the credential on
 * disk. What is stored is an account-scoped sign-in that authorizes nothing;
 * what a verb needs is a site credential, minted on demand by exchanging that
 * sign-in for one. The exchange happens here so no verb has to know it happened.
 *
 * The exchanged credential is held in memory for the life of the process and
 * never written down. That is deliberate: it expires within the hour, it is
 * cheap to mint again, and a short-lived secret in a file is a long-lived
 * secret in a backup.
 */

/** The optional seams a test (or a future caller) may inject. */
const CLIENT_OPTION_KEYS = ["fetch", "signal", "sleep", "now", "timeoutSignal"];

/**
 * What a session knows about the platform's authoring rollout switch when
 * nothing told it (TR00692).
 *
 * Three states, not two, and the third is the honest one: `TAPROOT_SITE_KEY`
 * skips the exchange entirely and no other read on the contract exposes the
 * switch, so those runs know nothing about it. Collapsing unknown into "paused"
 * would warn on every write against a healthy platform; collapsing it into
 * "enabled" would claim a fact nobody supplied.
 */
const UNKNOWN_PLATFORM = Object.freeze({ externalWritesEnabled: undefined });

/**
 * What a session knows about the latest published release when nothing told it
 * (TR00703) — the same three-state shape, and unknown for the same reasons: a
 * `TAPROOT_SITE_KEY` run never exchanges, and a Taproot that predates the field
 * answers with nothing.
 */
const UNKNOWN_CLI_RELEASE = Object.freeze({ latestVersion: undefined });

function progressSink(invocation) {
  return typeof invocation.onProgress === "function" ? invocation.onProgress : () => {};
}

function keyMissingError() {
  return new SiteAuthoringError(
    "auth.key_missing",
    `No Taproot sign-in is available. Run '${CLI_BINARY_NAME} ${VERB_LOGIN}' to authorize this CLI, `
      + `or set ${PUBLISH_KEY_ENVIRONMENT_VARIABLE} to a site-scoped Taproot site authoring key.`,
  );
}

/**
 * Refuses a verb the recorded surface cannot take, before any credential is
 * used (TR00790). Offline on purpose: the answer is in the configuration `use`
 * wrote, and an agent that runs `pages push` against a Docs site should be
 * told in words, now, rather than after an exchange and a refused request.
 * The exchange's own answer is checked again afterwards, because the
 * recording can be stale.
 */
export function requireRecordedSurface(invocation, config) {
  if (invocation.surface === undefined || config.authoringSurface === undefined) return;
  if (!surfaceAllows(config.authoringSurface, invocation.surface)) {
    throw surfaceRefusal(invocation.verb ?? "This verb", config.authoringSurface, { source: "config" });
  }
}

/**
 * The verb's capability request, narrowed to the recorded surface (TR00790).
 *
 * A verb may declare its own set for a surface (`surfaceCapabilities`) where
 * plain intersection would be wrong; otherwise the declared set is
 * intersected with what the surface offers. Either way a request that started
 * non-empty must not end empty: on the wire an empty list means "everything
 * the surface offers", so sending one would hand a narrow verb a wide
 * credential. That case is a verb-table defect and is refused as one.
 */
function narrowedCapabilities(invocation, surface) {
  const requested = invocation.capabilities ?? [];
  if (surface === undefined) return requested;
  const narrowed = invocation.surfaceCapabilities?.[surface] ?? capabilitiesForSurface(surface, requested);
  if (requested.length > 0 && narrowed.length === 0) {
    throw new SiteAuthoringError(
      "surface.capabilities_unavailable",
      `'${invocation.verb ?? "This verb"}' declares no capability the ${surface} surface offers, so no credential `
        + "can be minted for it there.",
      { field: "authoringSurface", status: surface, exitCode: 2 },
    );
  }
  return narrowed;
}

function siteMissingError() {
  return new SiteAuthoringError(
    "config.site_missing",
    `No site is selected. Run '${CLI_BINARY_NAME} ${VERB_USE} <site>' to choose one, `
      + "or set siteId in taproot-site.json.",
  );
}

async function loadConfig(invocation) {
  // apply hands its steps the configuration it planned with, so a
  // taproot-site.json edited mid-apply is not read by a later step.
  if (invocation.resolvedConfig !== undefined) return invocation.resolvedConfig;
  return await loadSiteConfig({
    cwd: invocation.cwd ?? process.cwd(),
    configPath: invocation.configPath,
  });
}

function buildClientOptions(invocation, apiBaseUrl, token) {
  const clientOptions = { apiBaseUrl, ...(token === undefined ? {} : { token }) };
  for (const key of CLIENT_OPTION_KEYS) {
    if (invocation[key] !== undefined) clientOptions[key] = invocation[key];
  }
  return clientOptions;
}

/**
 * The stored sign-in for the configured origin, or a refusal naming `login`.
 *
 * Read before the configuration, and that ordering is load bearing: "there is
 * no credential anywhere" is knowable without a configuration, and answering it
 * first preserves the long-standing promise that a credential-less invocation
 * stops before reading config, resolving a workspace path, or building a
 * request.
 */
async function requireSignIn(environment, resolveApiBaseUrl) {
  const store = await readCredentialStore(environment);
  // Emptiness is answered before the configuration is resolved at all. That
  // ordering is a promise, not an optimization: a credential-less invocation
  // must stop before reading config, resolving a workspace path, or building a
  // request, and answering "no credential anywhere" needs none of those.
  if (store.credentials.length === 0) throw keyMissingError();
  const stored = selectCredential(store.credentials, credentialApiOrigin(await resolveApiBaseUrl()));
  if (stored === undefined) throw keyMissingError();
  return stored;
}

/**
 * Opens an account-authorized session: the sign-in credential itself, used for
 * the two things it can do. Never used to author.
 */
export async function openAccountSession(invocation = {}) {
  const environment = invocation.environment ?? process.env;
  // Tolerates a missing configuration for the same reason `login` does: `sites`
  // and `use` are what an operator runs *before* there is one, and requiring
  // the file they exist to produce would be a loop.
  let resolved;
  const signIn = await requireSignIn(environment, async () => {
    resolved = await openAnonymousSession({ ...invocation, client: null });
    return resolved.apiBaseUrl;
  });
  const { config, apiBaseUrl } = resolved;
  const client = invocation.client
    ?? new SiteApiClient(buildClientOptions(invocation, apiBaseUrl, signIn.key));
  return {
    config,
    apiBaseUrl,
    client,
    signIn,
    now: invocation.now ?? Date.now,
    onProgress: progressSink(invocation),
  };
}

/**
 * Opens a site-authorized session for the configured site.
 *
 * Two credential sources, in the one order that keeps existing automation
 * unaffected:
 *
 * `TAPROOT_SITE_KEY` wins outright and byte-for-byte, and skips the exchange
 * entirely. CI and non-interactive agents set it deliberately, and a stored
 * sign-in silently overriding it would be the worst kind of surprise. Presence
 * is authoritative even when the value is empty or malformed — including CI
 * that masked a missing secret into an empty string — because an operator who
 * set the variable meant that credential and no other; falling through would
 * run the command as a different identity. The transport rejects an unusable
 * value with a clear code instead.
 *
 * There is deliberately no second environment variable for the sign-in
 * credential. One override, one precedence rule.
 */
/**
 * Whether this machine's legal-drafts sign-in for the site says it is Taproot's platform legal site, read from the
 * local store without a request so offline validate can apply the same legal-role rule a push does (TR01433).
 * Anything unreadable answers false: a creator site is the common case and the site refuses again regardless.
 */
export async function storedPlatformLegalSite(invocation, siteId) {
  try {
    const environment = invocation.environment ?? process.env;
    const store = await readCredentialStore(environment);
    const credential = selectCredential(store.credentials, credentialApiOrigin(await resolveApiBaseUrl(environment)), { siteId });
    return credential?.legalDraftPlatformSite === true;
  } catch {
    return false;
  }
}

/**
 * Which Taproot to talk to. Machine state, then the production default — the
 * project has no say since TR00645, so every session path resolves it here
 * rather than reaching into a config field that no longer exists.
 */
export async function resolveApiBaseUrl(environment) {
  return (await readStoredApiBaseUrl(environment)) ?? DEFAULT_API_BASE_URL;
}

export async function openSession(invocation = {}) {
  const resolved = await resolveSiteSession(invocation);
  return await resolved.open();
}

function requireLegalGrant(credential, map) {
  if (credential === undefined || (map && !credential.capabilities.includes(CAPABILITY_LEGAL_MAP))) {
    throw new SiteAuthoringError("auth.legal_grant_missing", `Run '${CLI_BINARY_NAME} ${VERB_LOGIN} --legal-drafts' again to approve this site's legal draft access.`);
  }
}

/** Resolves the credential and bound site locally before a verb needs to use either on the wire. */
export async function resolveSiteSession(invocation = {}) {
  if (invocation.resolvedSession !== undefined) {
    const session = invocation.resolvedSession;
    return { config: session.config, siteId: session.siteId, open: () => session };
  }
  const environment = invocation.environment ?? process.env;
  const onProgress = progressSink(invocation);
  const now = invocation.now ?? Date.now;

  // The endpoint is resolved inside each branch, not ahead of both. The
  // stored-sign-in branch promises to answer "no credential anywhere" before
  // it reads anything else, and the machine settings file is something else:
  // resolving it first would turn an empty store plus a malformed settings
  // file into a settings error, in front of the one answer that needs no file
  // at all.
  const environmentToken = environment?.[PUBLISH_KEY_ENVIRONMENT_VARIABLE];
  if (environmentToken !== undefined) {
    if (invocation.managedStructuredData) {
      throw new SiteAuthoringError("auth.managed_environment_override",
        `Unset ${PUBLISH_KEY_ENVIRONMENT_VARIABLE} to use the selected site's managed structured data grant.`);
    }
    if (invocation.legalDrafts) {
      throw new SiteAuthoringError("auth.legal_environment_override", `Unset ${PUBLISH_KEY_ENVIRONMENT_VARIABLE} and run '${CLI_BINARY_NAME} ${VERB_LOGIN} --legal-drafts' to use the selected site's legal draft grant.`);
    }
    const apiBaseUrl = await resolveApiBaseUrl(environment);
    const config = await loadConfig(invocation);
    if (!config.siteId) throw siteMissingError();
    requireRecordedSurface(invocation, config);
    return resolveDirectSiteSession(invocation, { config, apiBaseUrl, now, onProgress }, environmentToken);
  }

  if (invocation.legalDrafts) {
    const apiBaseUrl = await resolveApiBaseUrl(environment);
    const config = await loadConfig(invocation);
    if (!config.siteId) throw siteMissingError();
    if (config.authoringSurface !== undefined && config.authoringSurface !== SURFACE_STANDARD) {
      throw new SiteAuthoringError("auth.legal_site_required", "Legal draft access requires a standard site.");
    }
    requireRecordedSurface(invocation, config);
    const store = await readCredentialStore(environment);
    const credential = selectCredential(store.credentials, credentialApiOrigin(apiBaseUrl), { siteId: config.siteId });
    requireLegalGrant(credential, invocation.legalMap === true);
    if (Date.parse(credential.keyExpiresAt) <= now()) {
      onProgress(
        `The stored legal draft grant expired at ${credential.keyExpiresAt}. `
          + `If Taproot refuses it, run '${CLI_BINARY_NAME} ${VERB_LOGIN} --legal-drafts' again.`,
      );
    }
    const session = resolveDirectSiteSession(invocation, { config, apiBaseUrl, now, onProgress }, credential.key);
    // Only Taproot's platform legal site may use Taproot-owned legal roles (TR01433).
    return { ...session, open: () => ({ ...session.open(), legalDraftPlatformSite: credential.legalDraftPlatformSite === true }) };
  }

  if (invocation.managedStructuredData) {
    const apiBaseUrl = await resolveApiBaseUrl(environment);
    const config = await loadConfig(invocation);
    if (!config.siteId) throw siteMissingError();
    requireRecordedSurface(invocation, config);
    const store = await readCredentialStore(environment);
    const credential = selectCredential(store.credentials, credentialApiOrigin(apiBaseUrl), {
      siteId: config.siteId, purpose: "managed-structured-data",
    });
    if (credential === undefined) {
      throw new SiteAuthoringError("auth.managed_grant_missing",
        `Run '${CLI_BINARY_NAME} ${VERB_LOGIN} --managed-structured-data' to authorize this site.`);
    }
    if (Date.parse(credential.keyExpiresAt) <= now()) {
      onProgress(`If Taproot refuses the saved grant, run '${CLI_BINARY_NAME} ${VERB_LOGIN} --managed-structured-data' again.`);
    }
    return resolveDirectSiteSession(invocation, { config, apiBaseUrl, now, onProgress }, credential.key);
  }

  let config;
  let apiBaseUrl;
  const signIn = await requireSignIn(environment, async () => {
    apiBaseUrl = await resolveApiBaseUrl(environment);
    config = await loadConfig(invocation);
    return apiBaseUrl;
  });
  if (!config.siteId) throw siteMissingError();
  requireRecordedSurface(invocation, config);

  return {
    config,
    siteId: config.siteId,
    open: () => openStoredSiteSession(invocation, { environment, apiBaseUrl, config, signIn, now, onProgress }),
  };
}

function resolveDirectSiteSession(invocation, { config, apiBaseUrl, now, onProgress }, key) {
  return {
    config,
    siteId: config.siteId,
    open: () => ({
      config,
      apiBaseUrl,
      client: invocation.client ?? new SiteApiClient(buildClientOptions(invocation, apiBaseUrl, key)),
      legalDrafts: Boolean(invocation.legalDrafts),
      siteId: config.siteId,
      surface: config.authoringSurface,
      platform: UNKNOWN_PLATFORM,
      release: UNKNOWN_CLI_RELEASE,
      now,
      onProgress,
    }),
  };
}

async function openStoredSiteSession(invocation, { environment, apiBaseUrl, config, signIn, now, onProgress }) {
  // The server is the authority on expiry, so an expired sign-in is still sent
  // — the clock here may simply be wrong. What is worth saying out loud is that
  // the credential is already past the expiry it recorded, so a refusal that
  // follows is explained rather than mysterious.
  if (signIn.keyExpiresAt !== undefined && Date.parse(signIn.keyExpiresAt) <= now()) {
    onProgress(
      `The stored sign-in expired at ${signIn.keyExpiresAt}. `
        + `If Taproot refuses it, run '${CLI_BINARY_NAME} ${VERB_LOGIN}' again.`,
    );
  }

  // A caller may supply the site client directly (tests, and the verbs that
  // already hold one); otherwise the sign-in is exchanged for one.
  if (invocation.client) {
    return {
      config,
      client: invocation.client,
      legalDrafts: false,
      siteId: config.siteId,
      surface: config.authoringSurface,
      platform: UNKNOWN_PLATFORM,
      // `apply` hands each step the client its own exchange produced, with the release that exchange reported, so
      // the step neither loses the compatibility gate's evidence nor exchanges again (TR01465).
      release: invocation.release ?? UNKNOWN_CLI_RELEASE,
      now,
      onProgress,
    };
  }

  const accountClient = new SiteApiClient(buildClientOptions(invocation, apiBaseUrl, signIn.key));
  // Announced here, not left to the generic failure line. The exchange is the
  // first network request a site verb makes and it sits outside each verb's own
  // `withRefusalGuidance`, so a refusal raised by it used to reach the operator
  // as a field name and nothing else. That matters most for `cli_outdated`,
  // whose whole remedy is a command the operator has to be handed (TR00703),
  // but it is true of every classified refusal the exchange can raise.
  let exchanged;
  try {
    exchanged = await withRefusalGuidance(
      onProgress,
      "sign-in token exchange",
      async () =>
        await exchangeSiteAuthoringToken(accountClient, {
          siteId: config.siteId,
          // Narrowed to what the recorded surface offers (TR00790): a managed
          // Docs site's exchange refuses Content by name, and a verb that only
          // reads with it — deploy, pull — still runs there without it.
          capabilities: narrowedCapabilities(invocation, config.authoringSurface),
        }),
    );
  } catch (error) {
    // A site the exchange no longer offers answers Not found, and one way a
    // site that was offered stops being offered is a Docs source becoming
    // prebuilt after `use` recorded it (TR00790). The server deliberately says
    // nothing more — the answer is the same for a site that never existed —
    // so the recording is what makes the hint possible, and the hint is what
    // turns "not found" into the command that fixes it.
    if (error instanceof ApiError && error.httpStatus === 404 && config.authoringSurface !== undefined) {
      onProgress(
        `The site recorded in the configuration (${config.authoringSurface}) is no longer available to author. `
          + "If it is a Docs site, its publication mode may have changed; run "
          + `'${CLI_BINARY_NAME} ${VERB_USE} <site>' again to see what it accepts now.`,
      );
    }
    throw error;
  }
  // The live answer outranks the recording. A site whose Docs source moved
  // since `use` ran is refused here, before any request the server would
  // refuse anyway, and the message says to record the new surface.
  if (invocation.surface !== undefined && !surfaceAllows(exchanged.authoringSurface, invocation.surface)) {
    throw surfaceRefusal(invocation.verb ?? "This verb", exchanged.authoringSurface, { source: "exchange" });
  }
  // Two non-secret facts the store should now carry: the sign-in's slid
  // deadline, and what this exchange actually produced — the latter is the only
  // thing that lets `whoami` answer offline with the real grant rather than the
  // ceiling.
  //
  // A compare-and-set, not a save: the record was read before a network round
  // trip, and in that window a concurrent logout may have removed it or a
  // login replaced it. Writing the pre-flight copy back would resurrect a
  // discarded credential or overwrite a newer one.
  //
  // Best-effort: failing a command because its *metadata* could not be recorded
  // would trade a working run for a cosmetic accuracy, and the next exchange
  // tries again.
  try {
    await updateCredentialMetadata(
      environment,
      credentialApiOrigin(apiBaseUrl),
      signIn.keyId,
      {
        ...(exchanged.signInExpiresAt === undefined ? {} : { keyExpiresAt: exchanged.signInExpiresAt }),
        lastExchange: {
          siteId: exchanged.siteId,
          capabilities: exchanged.capabilities,
          expiresAt: exchanged.expiresAt,
          // When this exchange happened, so `whoami` can date what it reports
          // rather than presenting a snapshot as current fact. Recorded for
          // every exchange, not only the ones that saw a platform state, so the
          // field has one meaning.
          at: new Date(now()).toISOString(),
          ...(exchanged.externalWritesEnabled === undefined
            ? {}
            : { externalWritesEnabled: exchanged.externalWritesEnabled }),
          // The latest published release Taproot named (TR00703). Recorded for
          // the offline verbs, which have no request to be refused and would
          // otherwise keep validating against a contract that has moved.
          ...(exchanged.latestCliVersion === undefined
            ? {}
            : { latestCliVersion: exchanged.latestCliVersion }),
        },
      },
    );
  } catch {
    // Deliberately swallowed; see above.
  }

  // The exchanged credential lasts about an hour. A long operation (a video
  // upload and its encoding) re-exchanges the same stored sign-in for the same
  // site and capabilities shortly before it lapses, rather than failing midway
  // with the work already done.
  const client = new SiteApiClient({
    ...buildClientOptions(invocation, apiBaseUrl, exchanged.key),
    credentialRenewal: {
      expiresAtMilliseconds: Date.parse(exchanged.expiresAt),
      renew: async () => {
        const renewed = await withRefusalGuidance(
          onProgress,
          "sign-in token exchange",
          async () =>
            await exchangeSiteAuthoringToken(accountClient, {
              siteId: config.siteId,
              capabilities: narrowedCapabilities(invocation, config.authoringSurface),
            }),
        );
        return { key: renewed.key, expiresAtMilliseconds: Date.parse(renewed.expiresAt) };
      },
    },
  });
  return {
    config,
    apiBaseUrl,
    client,
    siteId: config.siteId,
    legalDrafts: false,
    surface: exchanged.authoringSurface,
    exchanged: {
      keyId: exchanged.keyId,
      keyPrefix: exchanged.keyPrefix,
      expiresAt: exchanged.expiresAt,
      capabilities: exchanged.capabilities,
    },
    platform: Object.freeze({ externalWritesEnabled: exchanged.externalWritesEnabled }),
    release: Object.freeze({ latestVersion: exchanged.latestCliVersion }),
    now,
    onProgress,
  };
}

/**
 * Refuses an offline verb when the last exchange said a newer CLI exists
 * (TR00703).
 *
 * **Only for the verbs that make no request.** `help`, `validate`, and `whoami`
 * are the whole set: every other verb reaches the server, and the server's own
 * refusal is both authoritative and better informed than this recording. Gating
 * them here would only duplicate an answer — and gating `login`, `logout`, or
 * `env` would break the commands an operator needs *while* they are outdated.
 *
 * **Best effort, and silent on every uncertainty.** Nothing recorded proceeds,
 * so a clean machine can still validate a fixture. A store this process cannot
 * read or parse proceeds too: an unreadable file is not evidence that this CLI
 * is behind, and turning a corrupt store into a refusal to run `help` would
 * take away the command that explains how to fix it. Only a recorded version
 * this side can parse and compare stops anything.
 *
 * **Only production's answer counts.** The store holds one record per API
 * origin, but only the production origin names what npm publishes. A local
 * Taproot reports the CLI version of whatever branch it was built from, which
 * may be newer than any release, so a sign-in there must not refuse this CLI's
 * offline verbs everywhere. A local Taproot still refuses an outdated CLI itself
 * when it is asked. Among production records, the highest version counts.
 */
export async function assertCliCurrent(environment = process.env) {
  let store;
  try {
    store = await readCredentialStore(environment);
  } catch {
    // Deliberately swallowed; see above.
    return undefined;
  }
  let latest;
  for (const credential of store.credentials) {
    if (credential.apiOrigin !== PRODUCTION_API_ORIGIN) continue;
    const recorded = credential.lastExchange?.latestCliVersion;
    if (recorded === undefined) continue;
    if (latest === undefined || (compareCliVersions(recorded, latest) ?? 0) > 0) latest = recorded;
  }
  if (latest === undefined || !isBehindLatest(latest)) return undefined;
  throw cliOutdatedError(latest);
}

/**
 * The one pre-write warning: the platform has external site authoring paused,
 * so this verb's write is going to be refused (TR00692).
 *
 * **Advisory, never a gate.** The value is a snapshot the token exchange took
 * before this run did any work, and the authority is still the transactional
 * freeze inside the write itself — so a paused platform warns and then proceeds
 * exactly as before, and the refusal that follows keeps its `platform_paused`
 * classification for automation to branch on. An operator who flipped the
 * switch back on between the exchange and the write gets their write.
 *
 * Silent in the two cases that are not "paused": enabled, and unknown. Unknown
 * is the `TAPROOT_SITE_KEY` path, which never exchanges and therefore was never
 * told — see {@link UNKNOWN_PLATFORM}.
 *
 * **Contract.** Call it once, immediately after `openSession` and before any
 * validation, reading, or wire work, passing the whole session object and the
 * verb's own name (its `VERB_*` constant). It prints at most one progress line
 * and returns whether it printed one; it never throws, never reads, and never
 * changes what the verb does next.
 *
 * @param {{ platform?: { externalWritesEnabled?: boolean }, onProgress?: (message: string) => void }} session
 *   The session `openSession` returned.
 * @param {string} [verb] The verb's display name, for the warning's first clause.
 * @returns {boolean} Whether a warning was printed.
 */
export function warnIfExternalWritesPaused(session, verb = "This write") {
  // The guard settles both questions: only a session object can carry `false`
  // here, so nothing below needs to defend against a missing one.
  if (session?.platform?.externalWritesEnabled !== false) return false;
  const onProgress = progressSink(session);
  onProgress(
    `WARNING: Taproot has external site authoring paused platform-wide, so '${verb}' is expected to be refused `
      + `at the write (refusal=${REFUSAL_PLATFORM_PAUSED}, field=${ROLLOUT_REFUSAL_FIELD}). The credential and the `
      + `request are both fine. A Taproot administrator re-enables it with the platform setting `
      + `'${EXTERNAL_WRITES_SETTING_KEY}' (${EXTERNAL_WRITES_SETTING_LOCATION}). Continuing anyway: this is what `
      + "Taproot reported when this run's credential was exchanged, and the write itself is the authority.",
  );
  return true;
}

/**
 * The credential-free half of the session seam, for the verbs that manage the
 * credential rather than use it.
 *
 * Since TR00645 `login` needs no site and therefore no configuration at all:
 * the account sign-in is addressed by API origin, which has a default. So the
 * configuration is loaded when one is discoverable and quietly skipped when it
 * is not — which is what lets `npm i -g` then `login` work in any directory.
 */
export async function openAnonymousSession(invocation = {}) {
  let config;
  try {
    config = await loadConfig(invocation);
  } catch (error) {
    // Only "there is no configuration here" is tolerated, and only when the
    // caller did not name one. Every other config failure — malformed JSON, a
    // duplicate key, an unsafe workspace path, an unreviewed API origin —
    // surfaces. Swallowing those would silently fall back to the production
    // origin and let  overwrite a configuration written for another one.
    if (invocation.configPath !== undefined) throw error;
    if (!(error instanceof SiteAuthoringError) || error.code !== "config.not_found") throw error;
    config = undefined;
  }

  // The endpoint comes from the machine, not the project (TR00645). It has to:
  // `login`, `sites`, and `use` all run before a project configuration exists,
  // so a project-pinned endpoint could never have told the first of them where
  // to go.
  const apiBaseUrl = await resolveApiBaseUrl(invocation.environment ?? process.env);
  // `client: null` is how openAccountSession borrows the config resolution
  // without paying for an anonymous client it will immediately replace.
  const client = invocation.client === null
    ? undefined
    : invocation.client ?? SiteApiClient.anonymous(buildClientOptions(invocation, apiBaseUrl));
  return {
    config,
    apiBaseUrl,
    client,
    now: invocation.now ?? Date.now,
    onProgress: progressSink(invocation),
  };
}

/**
 * Bounds a list that is about to travel in a result. The result must fit
 * `LIMITS.githubOutputBytes`, and an unbounded per-item report over a large
 * site would blow that bound and turn a successful run into an
 * `output.too_large` failure — losing the record of work that already
 * happened. Truncation is reported, never silent.
 */
export function boundedList(values, maximum) {
  const items = values.slice(0, maximum);
  return items.length === values.length
    ? { items, count: values.length }
    : { items, count: values.length, truncated: true };
}

/**
 * The leading values whose JSON fits `budget` bytes, for a list whose entries
 * vary in length: a count bound alone can still pass the 64 KiB result bound.
 */
export function boundedByBytes(values, budget) {
  const items = withinByteBudget(values, budget);
  return items.length === values.length ? { items } : { items, truncated: true };
}

const REPORTED_BYTES = 8 * 1024;

/** A page list for the result, cut by count and by size, because paths vary in length. */
export function reportedList(items, maximum, bytes = REPORTED_BYTES) {
  const { items: shown } = boundedByBytes(items.slice(0, maximum), bytes);
  return { total: items.length, items: shown, ...(shown.length < items.length ? { itemsTruncated: true } : {}) };
}

export function successResult(verb, siteId, payload = {}) {
  return {
    schemaVersion: RESULT_SCHEMA_VERSION,
    ok: true,
    cli: { name: CLI_NAME, version: CLI_VERSION },
    verb,
    ...(siteId === undefined ? {} : { siteId }),
    ...payload,
  };
}
