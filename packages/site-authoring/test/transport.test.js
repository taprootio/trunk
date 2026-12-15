import { assertTimeCloseTo } from "../test-support/timing.js";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import test from "node:test";

import { getNavigation, saveNavigation } from "../src/api.js";
import { CLI_VERSION, CAPABILITY_REFUSAL_REASON, LIMITS, REFUSAL_KINDS } from "../src/constants.js";
import { ApiError, capabilityRefusal, fieldViolations, planLimitRefusal, SiteApiClient } from "../src/transport.js";
import { SiteAuthoringError } from "../src/errors.js";
import { failureResult } from "../src/output.js";

const ISO_MILLISECOND_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const API_BASE_URL = "https://app.taproot.test/api";
const TOKEN = "tr_live_site_key_that_must_never_be_logged";

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function unreadableJsonResponse() {
  return new Response(
    new ReadableStream({
      pull(controller) {
        controller.error(new Error("response failed after headers"));
      },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function makeClient(fetch, overrides = {}) {
  return new SiteApiClient({
    apiBaseUrl: API_BASE_URL,
    token: TOKEN,
    sleep: async () => {},
    fetch,
    ...overrides,
  });
}

function violation(field) {
  return { details: [{ fieldViolations: [{ field }] }] };
}

/**
 * The transcoded shape `SiteAuthoringKeyDenial` produces for a key-mode
 * permission denial (TR00691): one `google.rpc.ErrorInfo` detail, no field
 * violation, because the request is well formed and the credential is narrow.
 */
function capabilityDetail(metadata) {
  return {
    code: 7,
    message: "Permission is not granted in this scope.",
    details: [{
      "@type": "type.googleapis.com/google.rpc.ErrorInfo",
      reason: CAPABILITY_REFUSAL_REASON,
      domain: "taproot-site-authoring",
      metadata,
    }],
  };
}

/**
 * The transcoded shape a deployment allowance or bandwidth-pause refusal takes
 * (TR00445): `FailedPrecondition` with one `google.rpc.ErrorInfo` detail in
 * the `sites.taproot.io` domain and the reset instant in `resets_at`.
 */
function allowanceDetail(reason, metadata, domain = "sites.taproot.io") {
  return {
    code: 9,
    message: "server sentence",
    details: [{
      "@type": "type.googleapis.com/google.rpc.ErrorInfo",
      reason,
      domain,
      ...(metadata === undefined ? {} : { metadata }),
    }],
  };
}

const DESIGN_ONLY_PAGE_LIST = capabilityDetail({
  permission: "site.pages.edit_any",
  granted: "delegation.design",
  required: "delegation.content",
});

test("refuses a non-reviewed origin before it ever holds a bearer token", () => {
  for (const apiBaseUrl of ["https://attacker.example/api", "http://app.taproot.io/api", "https://app.taproot.io/v1"]) {
    assert.throws(
      () => new SiteApiClient({ apiBaseUrl, token: TOKEN, fetch: async () => jsonResponse({}) }),
      (error) => error?.code === "config.api_base_url",
    );
  }
  // A malformed credential and a rejected origin together: the origin decides,
  // because the allowlist runs before the token is inspected or stored.
  assert.throws(
    () => new SiteApiClient({ apiBaseUrl: "https://attacker.example/api", token: "", fetch: async () => jsonResponse({}) }),
    (error) => error?.code === "config.api_base_url",
  );
});

test("refuses a missing or malformed credential", () => {
  for (const token of [undefined, "", 7, "x".repeat(513), `abc${String.fromCodePoint(10)}def`]) {
    assert.throws(
      () => new SiteApiClient({ apiBaseUrl: API_BASE_URL, token, fetch: async () => jsonResponse({}) }),
      (error) => error?.code === "auth.key_invalid",
    );
  }
});

test("pins the reviewed origin and the /api path prefix", async () => {
  const client = makeClient(async () => {
    throw new Error("fetch must not be reached");
  });
  for (
    const target of [
      "https://attacker.example/v1/pages",
      "//attacker.example/v1/pages",
      "../v1/pages",
      "../../v1/pages",
    ]
  ) {
    await assert.rejects(
      client.request(target),
      (error) => error?.code === "transport.request_contract",
    );
  }
});

test("accepts exactly the reviewed method set", async (testContext) => {
  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
    await testContext.test(`allows ${method}`, async () => {
      const calls = [];
      const client = makeClient(async (url, init) => {
        calls.push(init.method);
        return jsonResponse({ ok: true });
      });
      assert.deepEqual(await client.request("v1/sites/site/pages", { method }), { ok: true });
      assert.deepEqual(calls, [method]);
    });
  }
  for (const method of ["HEAD", "OPTIONS", "TRACE", "CONNECT", "get", ""]) {
    await testContext.test(`refuses ${JSON.stringify(method)}`, async () => {
      let calls = 0;
      const client = makeClient(async () => {
        calls += 1;
        return jsonResponse({ ok: true });
      });
      await assert.rejects(
        client.request("v1/sites/site/pages", { method }),
        (error) => error?.code === "transport.request_contract",
      );
      assert.equal(calls, 0);
    });
  }
});

test("sends the reviewed authorization, user agent, and redirect policy", async () => {
  const calls = [];
  const client = makeClient(async (url, init) => {
    calls.push({ url: url.toString(), init });
    return jsonResponse({ ok: true });
  });
  await client.request("v1/sites/site/pages");
  assert.equal(calls[0].url, "https://app.taproot.test/api/v1/sites/site/pages");
  assert.equal(calls[0].init.headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(calls[0].init.headers["user-agent"], `@taprootio/site-authoring/${CLI_VERSION}`);
  assert.equal(calls[0].init.headers.accept, "application/json");
  assert.equal(calls[0].init.redirect, "error");
});

test("replays a lost GET byte-identically and never replays an ordinary mutation", async (testContext) => {
  await testContext.test("GET", async () => {
    const calls = [];
    const client = makeClient(async (url, init) => {
      calls.push({ url: url.toString(), method: init.method, authorization: init.headers.authorization });
      if (calls.length === 1) throw new Error(`lost ${TOKEN}`);
      return jsonResponse({ ok: true });
    });
    assert.deepEqual(await client.request("v1/sites/site/deployments"), { ok: true });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], calls[1]);
  });

  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    await testContext.test(method, async () => {
      let calls = 0;
      const client = makeClient(async () => {
        calls += 1;
        throw new Error("connection reset");
      });
      await assert.rejects(
        client.request("v1/sites/site/pages", { method, body: { path: "about" } }),
        (error) => error?.code === "transport.mutation_ambiguous",
      );
      assert.equal(calls, 1);
    });
  }
});

/**
 * A mutation that never left the machine did not happen, and saying otherwise
 * has a cost: `login` treats an ambiguous claim as a credential that may have
 * been minted, so a certificate problem or a DNS blip used to abort the whole
 * login with revoke-it-by-hand guidance for a credential that never existed.
 */
test("a mutation that provably never reached the server is not reported as ambiguous", async (testContext) => {
  const undelivered = [
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "SELF_SIGNED_CERT_IN_CHAIN",
    "ENOTFOUND",
    "ECONNREFUSED",
  ];
  for (const code of undelivered) {
    await testContext.test(code, async () => {
      const client = makeClient(async () => {
        // The shape Node's fetch actually produces: every one of these arrives
        // as a TypeError saying "fetch failed", with the real reason on cause.
        const error = new TypeError("fetch failed");
        error.cause = Object.assign(new Error("underlying"), { code });
        throw error;
      });
      await assert.rejects(
        client.request("v1/sites/site/pages", { method: "POST", body: { path: "about" } }),
        (error) =>
          error?.code === "transport.network"
          && error.message.includes(code),
      );
    });
  }
});

test("a mutation that may have been delivered stays ambiguous, and names why", async () => {
  const client = makeClient(async () => {
    const error = new TypeError("fetch failed");
    // A socket that died mid-flight is the genuinely ambiguous case: the
    // request may already have been written. This must not be reclassified.
    error.cause = Object.assign(new Error("underlying"), { code: "ECONNRESET" });
    throw error;
  });
  await assert.rejects(
    client.request("v1/sites/site/pages", { method: "POST", body: { path: "about" } }),
    (error) =>
      error?.code === "transport.mutation_ambiguous"
      && error.message.includes("ECONNRESET"),
  );
});

/**
 * Replaying bounds how many times a request is *sent*, not whether the last
 * send arrived. So a replayable claim that exhausts its retries is still one
 * of two things: provably undelivered, or possibly applied. `login` arms its
 * possible-orphan warning on the second and must not on the first, and until
 * this split both came out as "network".
 */
test("a replayable claim that never reached the server after every retry is not ambiguous", async () => {
  let attempts = 0;
  const client = SiteApiClient.anonymous({
    apiBaseUrl: API_BASE_URL,
    sleep: async () => {},
    fetch: async () => {
      attempts += 1;
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" });
      throw error;
    },
  });
  await assert.rejects(
    client.replaceablePost("v1/site-authoring/cli-authorizations/claim", { body: { deviceCode: "a".repeat(43) } }),
    (error) => error?.code === "transport.network" && error.message.includes("UNABLE_TO_VERIFY_LEAF_SIGNATURE"),
  );
  assert.ok(attempts > 1, "the claim is replayable and must have been retried before giving up");
});

test("a replayable claim whose last retry died in flight stays ambiguous", async () => {
  const client = SiteApiClient.anonymous({
    apiBaseUrl: API_BASE_URL,
    sleep: async () => {},
    fetch: async () => {
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: "ECONNRESET" });
      throw error;
    },
  });
  await assert.rejects(
    client.replaceablePost("v1/site-authoring/cli-authorizations/claim", { body: { deviceCode: "a".repeat(43) } }),
    (error) => error?.code === "transport.mutation_ambiguous" && error.message.includes("ECONNRESET"),
  );
});

test("a claim that was ambiguous on one attempt stays ambiguous however its retry fails", async () => {
  // First send: the connection resets after the request is on the wire — the
  // mint may have committed. Retry: the TLS handshake fails, which is provably
  // undelivered. Read off the last attempt alone, this is "network", and login
  // would tell the operator nothing was issued over a possible orphan.
  let attempts = 0;
  const client = SiteApiClient.anonymous({
    apiBaseUrl: API_BASE_URL,
    sleep: async () => {},
    fetch: async () => {
      attempts += 1;
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), {
        code: attempts === 1 ? "ECONNRESET" : "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      });
      throw error;
    },
  });
  await assert.rejects(
    client.replaceablePost("v1/site-authoring/cli-authorizations/claim", { body: { deviceCode: "a".repeat(43) } }),
    (error) => error?.code === "transport.mutation_ambiguous",
  );
  assert.ok(attempts > 1);
});

test("a claim answered 5xx on one attempt stays ambiguous when its retry never arrives", async () => {
  // A 502 is a proxy giving up, possibly after the handler committed. Alone it
  // exhausts as retry_exhausted, which login treats as a loss; followed by an
  // undelivered retry it must not downgrade to "never sent".
  let attempts = 0;
  const client = SiteApiClient.anonymous({
    apiBaseUrl: API_BASE_URL,
    sleep: async () => {},
    fetch: async () => {
      attempts += 1;
      if (attempts === 1) return new Response("", { status: 502 });
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: "ECONNREFUSED" });
      throw error;
    },
  });
  await assert.rejects(
    client.replaceablePost("v1/site-authoring/cli-authorizations/claim", { body: { deviceCode: "a".repeat(43) } }),
    (error) => error?.code === "transport.mutation_ambiguous",
  );
});

test("a claim that answered 2xx unreadably stays ambiguous when every retry then never arrives", async () => {
  // The strongest orphan case: the server said success — the mint committed —
  // and this side could not read the body. The transport retries that. If the
  // retries then fail a handshake, the last error alone says "never sent".
  let attempts = 0;
  const client = SiteApiClient.anonymous({
    apiBaseUrl: API_BASE_URL,
    sleep: async () => {},
    fetch: async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response("this is not json", { status: 200, headers: { "content-type": "application/json" } });
      }
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" });
      throw error;
    },
  });
  await assert.rejects(
    client.replaceablePost("v1/site-authoring/cli-authorizations/claim", { body: { deviceCode: "a".repeat(43) } }),
    (error) => error?.code === "transport.mutation_ambiguous",
  );
  assert.ok(attempts > 1, "the unreadable 2xx must have been retried before the undelivered exhaustion");
});

/**
 * Where a cancellation lands decides whether a mutation may already have run,
 * and the transport says which on the error it raises. `login` reads that tag
 * to choose between "nothing was issued" and "a credential may exist".
 */
function claimClientCancellingDuringBackoff(firstCause) {
  const controller = new AbortController();
  let attempts = 0;
  const client = SiteApiClient.anonymous({
    apiBaseUrl: API_BASE_URL,
    signal: controller.signal,
    // Backoff: Ctrl+C lands here, between attempts, with nothing in flight.
    sleep: async () => {
      controller.abort();
      throw new SiteAuthoringError("site.cancelled", "cancelled during backoff");
    },
    fetch: async () => {
      attempts += 1;
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: firstCause });
      throw error;
    },
  });
  return { client, attempts: () => attempts };
}

test("a cancellation during backoff after only undelivered failures is not ambiguous", async () => {
  const { client } = claimClientCancellingDuringBackoff("UNABLE_TO_VERIFY_LEAF_SIGNATURE");
  await assert.rejects(
    client.replaceablePost("v1/site-authoring/cli-authorizations/claim", { body: { deviceCode: "a".repeat(43) } }),
    (error) => error?.code === "site.cancelled" && error.ambiguousMutation === false,
  );
});

test("a cancellation during backoff after a reset carries the ambiguity of that reset", async () => {
  const { client } = claimClientCancellingDuringBackoff("ECONNRESET");
  await assert.rejects(
    client.replaceablePost("v1/site-authoring/cli-authorizations/claim", { body: { deviceCode: "a".repeat(43) } }),
    (error) => error?.code === "site.cancelled" && error.ambiguousMutation === true,
  );
});

test("an abort that interrupts an in-flight mutation is ambiguous on its own", async () => {
  const controller = new AbortController();
  const client = makeClient(() => {
    // The request is on the wire when Ctrl+C lands; it may have arrived. An
    // abandoned real fetch never settles — the transport's signal race is
    // what rejects — so the double must not throw afterwards, or that throw
    // becomes an orphaned rejection nothing is left to observe.
    controller.abort();
    return new Promise(() => {});
  }, { signal: controller.signal });
  await assert.rejects(
    client.request("v1/sites/site/pages", { method: "POST", body: { path: "about" } }),
    (error) => error?.code === "site.cancelled" && error.ambiguousMutation === true,
  );
});

test("an abort that interrupts an in-flight read is never ambiguous", async () => {
  const controller = new AbortController();
  const client = makeClient(() => {
    controller.abort();
    return new Promise(() => {});
  }, { signal: controller.signal });
  await assert.rejects(
    client.request("v1/sites/site/deployments"),
    (error) => error?.code === "site.cancelled" && error.ambiguousMutation === false,
  );
});

test("a read that died in flight is a network failure, never an ambiguous mutation", async () => {
  const client = makeClient(async () => {
    const error = new TypeError("fetch failed");
    error.cause = Object.assign(new Error("underlying"), { code: "ECONNRESET" });
    throw error;
  });
  // There was nothing to apply, so "may have been applied" would be nonsense.
  await assert.rejects(
    client.request("v1/sites/site/deployments"),
    (error) => error?.code === "transport.network",
  );
});

test("an unrecognizable cause is left out rather than echoed into the message", async () => {
  const client = makeClient(async () => {
    const error = new TypeError("fetch failed");
    // Codes are a fixed vocabulary and this text reaches logs, so anything
    // that is not one is dropped rather than passed through.
    error.cause = Object.assign(new Error("underlying"), {
      code: "https://attacker.example/?stolen=" + TOKEN,
    });
    throw error;
  });
  await assert.rejects(
    client.request("v1/sites/site/pages", { method: "POST", body: { path: "about" } }),
    (error) =>
      error?.code === "transport.mutation_ambiguous"
      && !error.message.includes("attacker.example")
      && !error.message.includes(TOKEN),
  );
});

test("replays only the operation-scoped replaceable POSTs", async (testContext) => {
  const siteId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const pageId = "11111111-1111-4111-8111-111111111111";
  const snapshotId = "22222222-2222-4222-8222-222222222222";
  const path = `v1/sites/${siteId}/authoring-previews/pages/${pageId}/${snapshotId}:mint-handoff`;
  const body = { siteId, pageId, snapshotId };

  for (const failure of ["network", "status"]) {
    await testContext.test(failure, async () => {
      const calls = [];
      const client = makeClient(async (url, init) => {
        calls.push({ url: url.toString(), method: init.method, body: init.body, authorization: init.headers.authorization });
        if (calls.length === 1) {
          if (failure === "network") throw new Error("connection reset after replacement commit");
          return jsonResponse({ code: 14 }, 503);
        }
        return jsonResponse({ ok: true });
      });
      assert.deepEqual(await client.replaceablePost(path, { body }), { ok: true });
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0], calls[1]);
      assert.equal(calls[0].method, "POST");
      assert.equal(calls[0].authorization, `Bearer ${TOKEN}`);
    });
  }

  // The claim is the second member of the closed set. It is replayed for the
  // opposite reason to the handoff mint: not because a replay replaces the
  // prior result, but because the guarded single-use transition answers a
  // replay with CONSUMED rather than minting a second credential — which is
  // exactly the answer `login` needs in order to report an orphaned key.
  await testContext.test("cli authorization claim after a lost response", async () => {
    const calls = [];
    const client = SiteApiClient.anonymous({
      apiBaseUrl: API_BASE_URL,
      sleep: async () => {},
      fetch: async (url, init) => {
        calls.push({ url: url.toString(), body: init.body });
        if (calls.length === 1) throw new Error("connection reset after the mint committed");
        return jsonResponse({ status: "CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED" });
      },
    });
    assert.deepEqual(
      await client.replaceablePost("v1/site-authoring/cli-authorizations/claim", { body: { deviceCode: "a".repeat(43) } }),
      { status: "CLI_AUTHORIZATION_CLAIM_STATUS_CONSUMED" },
    );
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], calls[1]);
  });

  await testContext.test("cannot opt an ordinary POST into replay", async () => {
    const client = makeClient(async () => {
      throw new Error("fetch must not be reached");
    });
    for (
      const path of [
        `v1/sites/${siteId}/deploy`,
        `v1/sites/${siteId}/authoring-v3/footer-settings`,
        "v1/pages/authoring-v3",
        // Adjacent to the allowlisted claim, and deliberately not on it.
        "v1/site-authoring/cli-authorizations",
        "v1/site-authoring/cli-authorizations/claim/extra",
      ]
    ) {
      await assert.rejects(
        client.replaceablePost(path, { body: { siteId } }),
        (error) => error?.code === "transport.request_contract",
      );
    }
  });
});

test("replays each fenced presentation save on the identical binding", async (testContext) => {
  const siteId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const body = { siteId, expectedRevision: "pulled-revision", reusableBlockDefinitions: { blocks: [] } };
  for (const binding of ["presentation", "structured-presentation", "authoring-v3/presentation"]) {
    await testContext.test(binding, async () => {
      const path = `v1/sites/${siteId}/${binding}`;
      const writes = [];
      const client = makeClient(async (url, init) => {
        writes.push({ path: new URL(url).pathname, method: init.method, body: init.body });
        if (writes.length === 1) throw new Error("connection reset after save");
        return jsonResponse({ applied: false });
      });

      assert.deepEqual(await client.replaceablePost(path, { body }), { applied: false });
      assert.deepEqual(writes, Array(2).fill({ path: `/api/${path}`, method: "POST", body: JSON.stringify(body) }));
    });
  }
});

test("an anonymous client is identical except that it can never carry a bearer", async (testContext) => {
  await testContext.test("sends no authorization header", async () => {
    let seen;
    const client = SiteApiClient.anonymous({
      apiBaseUrl: API_BASE_URL,
      fetch: async (url, init) => {
        seen = init.headers;
        return jsonResponse({ ok: true });
      },
    });
    assert.deepEqual(await client.request("v1/site-authoring/cli-authorizations", { method: "POST", body: {} }), {
      ok: true,
    });
    assert.equal(Object.hasOwn(seen, "authorization"), false);
    assert.equal(seen.accept, "application/json");
    assert.equal(seen["content-type"], "application/json");
    assert.equal(client.anonymous, true);
  });

  await testContext.test("cannot be handed a token", async () => {
    let seen;
    // The factory overwrites whatever `token` it was given, so an anonymous
    // client is anonymous even when a caller tries to supply a credential.
    const client = SiteApiClient.anonymous({
      apiBaseUrl: API_BASE_URL,
      token: TOKEN,
      fetch: async (url, init) => {
        seen = init.headers;
        return jsonResponse({ ok: true });
      },
    });
    await client.request("v1/site-authoring/cli-authorizations", { method: "POST", body: {} });
    assert.equal(Object.hasOwn(seen, "authorization"), false);
    assert.doesNotMatch(JSON.stringify(Object.values(seen)), new RegExp(TOKEN, "u"));
  });

  await testContext.test("still refuses an origin outside the reviewed set", () => {
    for (const apiBaseUrl of ["https://attacker.example/api", "http://app.taproot.io/api"]) {
      assert.throws(
        () => SiteApiClient.anonymous({ apiBaseUrl, fetch: async () => jsonResponse({}) }),
        (error) => error?.code === "config.api_base_url",
      );
    }
  });

  await testContext.test("still pins the reviewed origin and path prefix on every request", async () => {
    const client = SiteApiClient.anonymous({
      apiBaseUrl: API_BASE_URL,
      fetch: async () => {
        throw new Error("fetch must not be reached");
      },
    });
    await assert.rejects(
      client.request("https://attacker.example/v1/site-authoring/cli-authorizations", { method: "POST" }),
      (error) => error?.code === "transport.request_contract",
    );
  });

  // The token-bearing path is unchanged: an invalid credential still cannot
  // reach a constructed client, and the anonymous path is not a way around it.
  await testContext.test("a token-bearing client still refuses a malformed credential", () => {
    assert.throws(
      () => new SiteApiClient({ apiBaseUrl: API_BASE_URL, token: "", fetch: async () => jsonResponse({}) }),
      (error) => error?.code === "auth.key_invalid",
    );
  });
});

test("retries a retryable status for GET but not an ordinary mutation", async (testContext) => {
  await testContext.test("GET", async () => {
    let calls = 0;
    const client = makeClient(async () => {
      calls += 1;
      return calls === 1 ? jsonResponse({ unavailable: true }, 503) : jsonResponse({ ok: true });
    });
    assert.deepEqual(await client.request("v1/sites/site/deployments"), { ok: true });
    assert.equal(calls, 2);
  });

  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    await testContext.test(method, async () => {
      let calls = 0;
      const client = makeClient(async () => {
        calls += 1;
        return jsonResponse({ code: 14 }, 503);
      });
      await assert.rejects(
        client.request("v1/sites/site/navigation", { method }),
        (error) => error?.code === "api.request_rejected" && error?.httpStatus === 503,
      );
      assert.equal(calls, 1);
    });
  }
});

test("retries an unreadable GET success body but not an unreadable mutation body", async (testContext) => {
  await testContext.test("GET", async () => {
    let calls = 0;
    const client = makeClient(async () => {
      calls += 1;
      return calls === 1 ? unreadableJsonResponse() : jsonResponse({ ok: true });
    });
    assert.deepEqual(await client.request("v1/sites/site/images"), { ok: true });
    assert.equal(calls, 2);
  });

  await testContext.test("POST", async () => {
    let calls = 0;
    const client = makeClient(async () => {
      calls += 1;
      return unreadableJsonResponse();
    });
    await assert.rejects(
      client.request("v1/sites/site/pages", { method: "POST", body: {} }),
      (error) => error?.code === "transport.response_read",
    );
    assert.equal(calls, 1);
  });
});

test("bounds a response body without incorporating its bytes in the error", async () => {
  const secret = "page-body-secret-content";
  let calls = 0;
  const client = makeClient(async () => {
    calls += 1;
    return new Response(secret.repeat(100_000), { status: 200 });
  });
  await assert.rejects(
    client.request("v1/sites/site/pages"),
    (error) => error?.code === "transport.response_too_large" && !error.message.includes(secret),
  );
  assert.equal(calls, 1);
});

test("navigation GET and PUT enforce their larger response budget", async (context) => {
  const siteId = "aaaa1111-bbbb-4111-8111-cccc11111111";
  const revision = "e".repeat(64);
  const response = {
    navItems: Array.from({ length: 1500 }, (_, index) => ({
      id: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`,
      kind: "NAV_ITEM_KIND_EXTERNAL_URL",
      title: "é".repeat(100),
      resourceId: "",
      externalUrl: `https://example.com/${"a".repeat(1700)}`,
      children: [],
    })),
    revision,
  };
  const json = JSON.stringify(response);
  assert.ok(Buffer.byteLength(json) > LIMITS.navigationWorkspaceBytes);
  assert.ok(Buffer.byteLength(json) < LIMITS.navigationResponseBytes);
  const atLimit = `${json}${" ".repeat(LIMITS.navigationResponseBytes - Buffer.byteLength(json))}`;

  for (const [method, request] of [
    ["GET", (client) => getNavigation(client, siteId)],
    ["PUT", (client) => saveNavigation(client, siteId, response.navItems, revision)],
  ]) {
    for (const oversized of [false, true]) {
      await context.test(`${method} ${oversized ? "refuses one byte over" : "accepts at"} the navigation bound`, async () => {
        const bytes = Buffer.from(`${atLimit}${oversized ? " " : ""}`);
        let calls = 0;
        let cancelled = false;
        const client = makeClient(async (url, init) => {
          calls += 1;
          assert.equal(new URL(url).pathname, `/api/v1/sites/${siteId}/navigation`);
          assert.equal(init.method, method);
          if (method === "PUT") {
            assert.deepEqual(JSON.parse(init.body), { siteId, navItems: response.navItems, expectedRevision: revision });
          }
          let offset = 0;
          return new Response(new ReadableStream({
            pull(controller) {
              if (offset === bytes.length) {
                controller.close();
                return;
              }
              const chunk = bytes.subarray(offset, offset + 64 * 1024);
              offset += chunk.byteLength;
              controller.enqueue(chunk);
            },
            cancel() {
              cancelled = true;
            },
          }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });
        });

        if (oversized) {
          await assert.rejects(request(client), { code: "transport.response_too_large" });
          assert.equal(cancelled, true);
        } else {
          assert.deepEqual(await request(client), response);
        }
        assert.equal(calls, 1);
      });
    }
  }
});

test("collects nested field violations without unbounded or unsafe values", () => {
  assert.deepEqual(
    fieldViolations({
      code: 3,
      details: [
        { fieldViolations: [{ field: "Path" }, { field: "Body" }] },
        { nested: { deeper: { fieldViolations: [{ field: "Path" }, { field: "ExternalApiKey" }] } } },
      ],
    }),
    ["Body", "ExternalApiKey", "Path"],
  );
  assert.deepEqual(
    fieldViolations({ details: [{ field: `Path${String.fromCodePoint(13)}spoof` }, { field: "x".repeat(201) }] }),
    [],
  );
});

test("reads the deployment allowance and bandwidth refusals out of their packed error detail", async (testContext) => {
  for (const reason of ["DEPLOYMENT_PERIOD_ALLOWANCE_EXCEEDED", "BANDWIDTH_ALLOWANCE_EXCEEDED"]) {
    await testContext.test(`${reason} carries its reset as an ISO instant`, () => {
      const actualWithTimingFields16 = planLimitRefusal(allowanceDetail(reason, { resets_at: "2026-11-01T00:00:00.1234567Z" }));
      assert.deepEqual(actualWithTimingFields16, { reason, resetsAt: actualWithTimingFields16["resetsAt"], requestedPages: undefined, remainingPages: undefined });
      assert.match(actualWithTimingFields16.resetsAt, ISO_MILLISECOND_INSTANT);
      assertTimeCloseTo(Date.parse(actualWithTimingFields16["resetsAt"]), Date.parse("2026-11-01T00:00:00.123Z"));
    });
  }

  await testContext.test("the allowance refusal carries the pages it needed and the period had left", () => {
    const actualWithTimingFields17 = planLimitRefusal(allowanceDetail("DEPLOYMENT_PERIOD_ALLOWANCE_EXCEEDED", {
        resets_at: "2026-11-01T00:00:00.0000000Z",
        requested_pages: "74",
        remaining_pages: "40",
      }));
    assert.deepEqual(actualWithTimingFields17, {
        reason: "DEPLOYMENT_PERIOD_ALLOWANCE_EXCEEDED",
        resetsAt: actualWithTimingFields17["resetsAt"],
        requestedPages: 74,
        remainingPages: 40,
      });
    assert.match(actualWithTimingFields17.resetsAt, ISO_MILLISECOND_INSTANT);
    assertTimeCloseTo(Date.parse(actualWithTimingFields17["resetsAt"]), Date.parse("2026-11-01T00:00:00.000Z"));
    for (const unreadable of ["-1", "many", "", "1e3", "99999999999"]) {
      const refusal = planLimitRefusal(allowanceDetail("DEPLOYMENT_PERIOD_ALLOWANCE_EXCEEDED", {
        requested_pages: unreadable,
        remaining_pages: unreadable,
      }));
      assert.equal(refusal.requestedPages, undefined, unreadable);
      assert.equal(refusal.remainingPages, undefined, unreadable);
    }
  });

  await testContext.test("a refusal with no reset, or an unreadable one, still classifies without a time", () => {
    assert.deepEqual(planLimitRefusal(allowanceDetail("DEPLOYMENT_PERIOD_ALLOWANCE_EXCEEDED")), {
      reason: "DEPLOYMENT_PERIOD_ALLOWANCE_EXCEEDED",
      resetsAt: undefined,
      requestedPages: undefined,
      remainingPages: undefined,
    });
    assert.equal(
      planLimitRefusal(allowanceDetail("BANDWIDTH_ALLOWANCE_EXCEEDED", { resets_at: "not a date" })).resetsAt,
      undefined,
    );
  });

  await testContext.test("a foreign domain, another reason, or no detail is not this refusal", () => {
    for (
      const body of [
        allowanceDetail("DEPLOYMENT_PERIOD_ALLOWANCE_EXCEEDED", undefined, "billing.taproot.io"),
        allowanceDetail("SOMETHING_ELSE"),
        { code: 9 },
      ]
    ) {
      assert.equal(planLimitRefusal(body), undefined);
    }
  });
});

test("reads the key-mode capability denial out of its packed error detail", async (testContext) => {
  await testContext.test("the shipped shape", () => {
    assert.deepEqual(capabilityRefusal(DESIGN_ONLY_PAGE_LIST), {
      permission: "site.pages.edit_any",
      granted: ["delegation.design"],
      required: ["delegation.content"],
    });
  });

  await testContext.test("multiple capabilities on either side", () => {
    assert.deepEqual(
      capabilityRefusal(capabilityDetail({
        permission: "site.media.manage",
        granted: "delegation.deployments",
        required: "delegation.content,delegation.design",
      })),
      {
        permission: "site.media.manage",
        granted: ["delegation.deployments"],
        required: ["delegation.content", "delegation.design"],
      },
    );
  });

  // A permission no capability carries is a real answer, and the one an agent
  // most needs: no amount of widening the exchange will reach it.
  await testContext.test("a permission no capability carries", () => {
    assert.deepEqual(
      capabilityRefusal(capabilityDetail({
        permission: "site.settings.manage",
        granted: "delegation.content,delegation.design,delegation.deployments",
        required: "",
      })).required,
      [],
    );
  });

  await testContext.test("names the CLI cannot vouch for are dropped, never printed", () => {
    assert.deepEqual(
      capabilityRefusal(capabilityDetail({
        permission: "site.pages.edit_any",
        granted: `delegation.design,delegation.${String.fromCodePoint(13)}spoof,DELEGATION.SHOUTY,x`.concat(
          `,${"y".repeat(400)}`,
        ),
        required: "delegation.content",
      })).granted,
      ["delegation.design"],
    );
  });

  await testContext.test("a detail naming no permission is not this refusal", () => {
    for (
      const body of [
        capabilityDetail({ granted: "delegation.design", required: "delegation.content" }),
        capabilityDetail({ permission: "not a permission", required: "delegation.content" }),
        { code: 7, details: [{ reason: "SOMETHING_ELSE", metadata: { permission: "site.pages.edit_any" } }] },
        { code: 7 },
      ]
    ) {
      assert.equal(capabilityRefusal(body), undefined);
    }
  });
});

test("classifies every refusal the authoring surface speaks", async (testContext) => {
  const cases = [
    // The client itself is the problem, and no retry of this binary succeeds
    // (TR00703). Classified ahead of every other field for that reason.
    {
      name: "cli upgrade required",
      status: 400,
      body: { code: 3, ...violation("CliUpgradeRequired") },
      kind: "cli_outdated",
    },
    { name: "cli upgrade required casing", status: 400, body: violation("cliupgraderequired"), kind: "cli_outdated" },
    { name: "rollout", status: 503, body: { code: 14, ...violation("SiteAuthoringRollout") }, kind: "platform_paused" },
    { name: "rollout casing", status: 503, body: violation("siteauthoringrollout"), kind: "platform_paused" },
    // The shape the authority resolver actually emits: a bare Unauthenticated
    // with no details at all, because the public boundary must not let a caller
    // enumerate key, site, or account state. This is the single most likely
    // refusal the CLI will meet, and it carries no field to classify on.
    {
      name: "credential (bare, the boundary's real shape)",
      status: 401,
      body: { code: 16 },
      kind: "credential_rejected",
    },
    { name: "credential by grpc code alone", status: 400, body: { code: 16 }, kind: "credential_rejected" },
    { name: "credential by http status alone", status: 401, body: {}, kind: "credential_rejected" },
    // The other credential shape: the in-transaction re-validation does attach
    // the field, so the field path has to keep classifying too.
    {
      name: "credential by field",
      status: 400,
      body: { code: 3, ...violation("ExternalApiKey") },
      kind: "credential_rejected",
    },
    { name: "plan limit", status: 400, body: { code: 3, ...violation("UpgradePrompt") }, kind: "plan_limit" },
    {
      name: "deployment allowance",
      status: 400,
      body: allowanceDetail("DEPLOYMENT_PERIOD_ALLOWANCE_EXCEEDED", { resets_at: "2026-11-01T00:00:00.0000000Z" }),
      kind: "plan_limit",
    },
    {
      name: "bandwidth pause",
      status: 400,
      body: allowanceDetail("BANDWIDTH_ALLOWANCE_EXCEEDED", { resets_at: "2026-11-01T00:00:00.0000000Z" }),
      kind: "plan_limit",
    },
    // The credential is valid, correctly scoped, and simply narrower than the
    // request. Classified apart from `credential_rejected` because re-issuing
    // the same credential cannot help: the verb table is what is wrong.
    { name: "capability missing", status: 403, body: DESIGN_ONLY_PAGE_LIST, kind: "capability_missing" },
    { name: "grpc throttle", status: 400, body: { code: 8 }, kind: "throttled" },
    { name: "http throttle", status: 429, body: {}, kind: "throttled" },
    { name: "ordinary validation", status: 400, body: { code: 3, ...violation("Path") }, kind: "unclassified" },
    { name: "server fault", status: 500, body: {}, kind: "unclassified" },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, () => {
      assert.equal(new ApiError(scenario.status, scenario.body).refusalKind(), scenario.kind);
    });
  }
  // Every kind in the shared vocabulary is exercised above, so a new kind
  // cannot be added to the table without a case that proves how it is reached.
  assert.deepEqual(new Set(cases.map((scenario) => scenario.kind)), new Set(REFUSAL_KINDS));

  await testContext.test("a named refusal outranks a status mapping", async (caseContext) => {
    await caseContext.test("over the throttle", () => {
      const error = new ApiError(429, { code: 8, ...violation("SiteAuthoringRollout") });
      assert.equal(error.refusalKind(), "platform_paused");
    });
    // A paused rollout answers 503 today, but the kill switch is checked inside
    // the write transaction, behind the credential — so if one ever arrives on
    // a 401 the named refusal is still the specific statement.
    await caseContext.test("over the credential status", () => {
      const error = new ApiError(401, { code: 16, ...violation("SiteAuthoringRollout") });
      assert.equal(error.refusalKind(), "platform_paused");
    });
  });

  await testContext.test("a rejection thrown by the client carries its classification", async () => {
    const client = makeClient(async () => jsonResponse({ code: 7, ...violation("ExternalApiKey") }, 403));
    await assert.rejects(
      client.request("v1/sites/site/pages", { method: "POST", body: {} }),
      (error) =>
        error?.code === "api.request_rejected"
        && error.field === "ExternalApiKey"
        && error.status === "grpc:7"
        && error.refusalKind() === "credential_rejected",
    );
  });
});

test("uploads exact bytes with only the signed headers and never forwards the bearer", async () => {
  const calls = [];
  const bytes = Buffer.from("image-bytes");
  const client = makeClient(async (url, init) => {
    calls.push({ url: url.toString(), init });
    return new Response(null, { status: 200 });
  });
  await client.upload({
    url: "https://objects.example/presigned?signature=secret",
    requiredHeaders: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(bytes.byteLength),
      "x-amz-meta-width": "800",
    },
  }, bytes);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "PUT");
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.headers.get("authorization"), null);
  // Echoed verbatim: the signed content type is the server's, not a constant
  // this package chose, and no header outside the signed set is added.
  assert.equal(calls[0].init.headers.get("content-type"), "image/jpeg");
  assert.equal(calls[0].init.headers.get("content-length"), String(bytes.byteLength));
  assert.equal(calls[0].init.headers.get("x-amz-meta-width"), "800");
  assert.deepEqual(
    [...calls[0].init.headers.keys()].sort(),
    ["content-length", "content-type", "x-amz-meta-width"],
  );
  assert.equal(calls[0].init.body, bytes);
});

const RENEWED_TOKEN = "tr_live_renewed_site_credential_never_logged";

function renewalClient({ renew, fetch, expiresInMilliseconds = 3_600_000 } = {}) {
  let clock = 1_700_000_000_000;
  const client = makeClient(fetch, {
    now: () => clock,
    credentialRenewal: { expiresAtMilliseconds: clock + expiresInMilliseconds, renew },
  });
  return { client, advance: (milliseconds) => { clock += milliseconds; } };
}

test("renews an exchanged credential shortly before it expires and sends the renewed one", async () => {
  const bearers = [];
  let renewals = 0;
  const { client, advance } = renewalClient({
    fetch: async (url, init) => {
      bearers.push(init.headers.authorization);
      return jsonResponse({});
    },
    renew: async () => {
      renewals += 1;
      return { key: RENEWED_TOKEN, expiresAtMilliseconds: 1_700_000_000_000 + 2 * 3_600_000 };
    },
  });

  await client.request("v1/sites/a/videos");
  advance(55 * 60_000 - 1);
  await client.request("v1/sites/a/videos");
  assert.equal(renewals, 0);

  advance(2);
  await client.request("v1/sites/a/videos");
  await client.request("v1/sites/a/videos");

  assert.equal(renewals, 1);
  assert.deepEqual(bearers, [`Bearer ${TOKEN}`, `Bearer ${TOKEN}`, `Bearer ${RENEWED_TOKEN}`, `Bearer ${RENEWED_TOKEN}`]);
});

test("renews once however many requests find the credential due", async () => {
  let renewals = 0;
  const bearers = [];
  const { client, advance } = renewalClient({
    fetch: async (url, init) => {
      bearers.push(init.headers.authorization);
      return jsonResponse({});
    },
    renew: async () => {
      renewals += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { key: RENEWED_TOKEN, expiresAtMilliseconds: 1_700_000_000_000 + 2 * 3_600_000 };
    },
  });
  advance(3_600_000);

  await Promise.all([1, 2, 3].map(() => client.request("v1/sites/a/videos")));

  assert.equal(renewals, 1);
  assert.deepEqual(bearers, Array(3).fill(`Bearer ${RENEWED_TOKEN}`));
});

test("a failed renewal fails the request without sending the expiring credential", async () => {
  let sent = 0;
  const { client, advance } = renewalClient({
    fetch: async () => {
      sent += 1;
      return jsonResponse({});
    },
    renew: async () => {
      throw new SiteAuthoringError("exchange.contract", "renewal refused");
    },
  });
  advance(3_600_000);

  await assert.rejects(client.request("v1/sites/a/videos"), (error) => error?.code === "exchange.contract");
  assert.equal(sent, 0);
});

test("refuses a renewed credential that is malformed", async () => {
  const { client, advance } = renewalClient({
    fetch: async () => jsonResponse({}),
    renew: async () => ({ key: "tr_live_has_a_control\ncharacter", expiresAtMilliseconds: Date.now() }),
  });
  advance(3_600_000);

  await assert.rejects(client.request("v1/sites/a/videos"), (error) => error?.code === "auth.renewal_invalid");
});

test("a renewed credential that is already due is used as it is, without exchanging on every request", async () => {
  let renewals = 0;
  const bearers = [];
  const { client, advance } = renewalClient({
    fetch: async (url, init) => {
      bearers.push(init.headers.authorization);
      return jsonResponse({});
    },
    renew: async () => {
      renewals += 1;
      // Expires one minute from now: inside the margin the moment it arrives.
      return { key: RENEWED_TOKEN, expiresAtMilliseconds: 1_700_000_000_000 + 3_600_000 + 60_000 };
    },
  });
  advance(3_600_000);

  for (let request = 0; request < 3; request += 1) await client.request("v1/sites/a/videos");

  assert.equal(renewals, 1);
  assert.deepEqual(bearers, Array(3).fill(`Bearer ${RENEWED_TOKEN}`));
});

test("a renewal with no real first expiry is not installed", async () => {
  let renewals = 0;
  const client = makeClient(async () => jsonResponse({}), {
    now: () => 9_999_999_999_999,
    credentialRenewal: {
      expiresAtMilliseconds: Number.NaN,
      renew: async () => {
        renewals += 1;
        return { key: RENEWED_TOKEN, expiresAtMilliseconds: 0 };
      },
    },
  });

  await client.request("v1/sites/a/videos");
  await client.request("v1/sites/a/videos");

  assert.equal(renewals, 0);
});

test("a client with no renewal never calls one, and an anonymous client ignores it", async () => {
  let renewals = 0;
  const renew = async () => {
    renewals += 1;
    return { key: RENEWED_TOKEN, expiresAtMilliseconds: 0 };
  };
  const plain = makeClient(async () => jsonResponse({}), { now: () => 9_999_999_999_999 });
  await plain.request("v1/sites/a/videos");
  const anonymous = SiteApiClient.anonymous({
    apiBaseUrl: API_BASE_URL,
    fetch: async () => jsonResponse({}),
    now: () => 9_999_999_999_999,
    credentialRenewal: { expiresAtMilliseconds: 0, renew },
  });
  await anonymous.request("v1/sites/a/videos");

  assert.equal(renewals, 0);
});

test("streams a video original with its declared length, and reads the file again on a retry", async () => {
  const content = Buffer.from("not-really-a-video-but-bytes");
  let opened = 0;
  const bodies = [];
  const duplexes = [];
  const client = makeClient(async (url, init) => {
    bodies.push(Buffer.from(await new Response(init.body).arrayBuffer()));
    duplexes.push(init.duplex);
    return new Response(null, { status: bodies.length === 1 ? 503 : 200 });
  });

  await client.upload({
    url: "https://objects.example/presigned?signature=secret",
    requiredHeaders: { "Content-Type": "video/mp4", "Content-Length": String(content.byteLength) },
  }, {
    byteLength: content.byteLength,
    stream: () => {
      opened += 1;
      return Readable.from([content.subarray(0, 10), content.subarray(10)]);
    },
    timeoutMilliseconds: 7_200_000,
  });

  assert.equal(opened, 2);
  assert.deepEqual(bodies, [content, content]);
  assert.deepEqual(duplexes, ["half", "half"]);
});

test("refuses a streamed upload whose length is not the signed one before sending anything", async () => {
  let calls = 0;
  const client = makeClient(async () => {
    calls += 1;
    return new Response(null, { status: 200 });
  });
  await assert.rejects(
    client.upload({
      url: "https://objects.example/presigned",
      requiredHeaders: { "Content-Type": "video/mp4", "Content-Length": "10" },
    }, { byteLength: 11, stream: () => Readable.from([Buffer.alloc(11)]) }),
    (error) => error?.code === "upload.content_length_invalid",
  );
  assert.equal(calls, 0);
});

test("refuses a body that is neither bytes nor a stream description", async () => {
  const client = makeClient(async () => new Response(null, { status: 200 }));
  for (const body of [{ byteLength: 3 }, { stream: () => Readable.from([]) }, { byteLength: -1, stream: () => null }]) {
    await assert.rejects(
      client.upload({
        url: "https://objects.example/presigned",
        requiredHeaders: { "Content-Type": "video/mp4", "Content-Length": "3" },
      }, body),
      (error) => error?.code === "upload.contract_invalid",
    );
  }
});

test("refuses a signed upload capability it cannot honor exactly", async (testContext) => {
  const bytes = Buffer.from("image-bytes");
  const signed = {
    "Content-Type": "image/jpeg",
    "Content-Length": String(bytes.byteLength),
  };
  const cases = [
    {
      name: "content length disagreement",
      capability: { url: "https://objects.example/put", requiredHeaders: { ...signed, "Content-Length": "6" } },
      code: "upload.content_length_invalid",
    },
    {
      name: "missing content type",
      capability: { url: "https://objects.example/put", requiredHeaders: { "Content-Length": "11" } },
      code: "upload.headers_invalid",
    },
    {
      name: "list instead of the signed map",
      capability: {
        url: "https://objects.example/put",
        requiredHeaders: [{ name: "Content-Type", value: "image/jpeg" }],
      },
      code: "upload.headers_invalid",
    },
    {
      name: "absent header map",
      capability: { url: "https://objects.example/put" },
      code: "upload.headers_invalid",
    },
    {
      name: "case-colliding header names",
      capability: {
        url: "https://objects.example/put",
        requiredHeaders: { ...signed, "content-type": "image/png" },
      },
      code: "upload.headers_invalid",
    },
    {
      name: "invalid header name",
      capability: { url: "https://objects.example/put", requiredHeaders: { ...signed, "bad header": "x" } },
      code: "upload.headers_invalid",
    },
    {
      name: "control character in a header value",
      capability: {
        url: "https://objects.example/put",
        requiredHeaders: { ...signed, "x-amz-meta-original-filename": `a${String.fromCodePoint(13)}b` },
      },
      code: "upload.headers_invalid",
    },
    {
      name: "empty header value",
      capability: { url: "https://objects.example/put", requiredHeaders: { ...signed, "x-amz-meta-width": "" } },
      code: "upload.headers_invalid",
    },
    {
      name: "plaintext capability outside loopback",
      capability: { url: "http://objects.example/put", requiredHeaders: signed },
      code: "upload.contract_invalid",
    },
    {
      name: "credential-bearing capability URL",
      capability: { url: "https://operator:secret@objects.example/put", requiredHeaders: signed },
      code: "upload.contract_invalid",
    },
    {
      name: "unparseable capability URL",
      capability: { url: "not-a-url", requiredHeaders: signed },
      code: "upload.contract_invalid",
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async () => {
      const client = makeClient(async () => {
        throw new Error("fetch must not be reached");
      });
      await assert.rejects(
        client.upload(scenario.capability, bytes),
        (error) => error?.code === scenario.code,
      );
    });
  }

  await testContext.test("a body that is not bytes", async () => {
    const client = makeClient(async () => {
      throw new Error("fetch must not be reached");
    });
    await assert.rejects(
      client.upload({ url: "https://objects.example/put", requiredHeaders: signed }, "image-bytes"),
      (error) => error?.code === "upload.contract_invalid",
    );
  });
});

test("replays a presigned PUT and reports a rejection that is not ambiguous", async (testContext) => {
  const bytes = Buffer.from("image-bytes");
  const capability = {
    url: "http://127.0.0.1:9000/bucket/object",
    requiredHeaders: { "Content-Type": "image/jpeg", "Content-Length": String(bytes.byteLength) },
  };

  await testContext.test("retries a retryable status", async () => {
    let calls = 0;
    const client = makeClient(async () => {
      calls += 1;
      return new Response(null, { status: calls === 1 ? 503 : 200 });
    });
    await client.upload(capability, bytes);
    assert.equal(calls, 2);
  });

  await testContext.test("reports a terminal rejection", async () => {
    let calls = 0;
    const client = makeClient(async () => {
      calls += 1;
      return new Response(null, { status: 403 });
    });
    await assert.rejects(
      client.upload(capability, bytes),
      (error) => error?.code === "upload.rejected" && error?.status === "http:403",
    );
    assert.equal(calls, 1);
  });
});

test("a one-use image gateway capability is same-origin and never retries uncertain writes", async () => {
  const bytes = Buffer.from("image-bytes");
  const capability = {
    url: "https://app.taproot.test/api/v1/images/uploads/11111111-1111-1111-1111-111111111111/content",
    requiredHeaders: {
      "Content-Type": "image/jpeg",
      "X-Taproot-Upload-Capability": "a".repeat(64),
    },
  };
  let calls = 0;
  const client = makeClient(async (_url, init) => {
    calls += 1;
    assert.equal(init.headers.get("authorization"), null);
    assert.equal(init.headers.get("x-taproot-upload-capability"), "a".repeat(64));
    return new Response(null, { status: 503 });
  });
  await assert.rejects(client.upload(capability, bytes),
    (error) => error?.code === "upload.ambiguous");
  assert.equal(calls, 1);

  await assert.rejects(client.upload({
    ...capability,
    url: "https://objects.example/api/v1/images/uploads/11111111-1111-1111-1111-111111111111/content",
  }, bytes), (error) => error?.code === "upload.contract_invalid");
  assert.equal(calls, 1);
});

test("gateway capacity retries require the authoritative preclaim marker and stay finite", async (context) => {
  const bytes = Buffer.from("image-bytes");
  const capability = {
    url: "https://app.taproot.test/api/v1/images/uploads/11111111-1111-1111-1111-111111111111/content",
    requiredHeaders: { "Content-Type": "image/jpeg", "X-Taproot-Upload-Capability": "a".repeat(64) },
  };
  const refusalHeaders = { "x-taproot-upload-admission": "capacity-before-claim", "retry-after": "1" };

  await context.test("retries a rejected preclaim PUT with the same bytes and capability", async () => {
    let calls = 0;
    let elapsed = 0;
    const client = makeClient(async (_url, init) => {
      calls += 1;
      assert.equal(init.body, bytes);
      assert.equal(init.headers.get("x-taproot-upload-capability"), "a".repeat(64));
      return calls === 1 ? new Response(null, { status: 429, headers: refusalHeaders }) : new Response(null);
    }, { now: () => elapsed, sleep: async (delay) => { elapsed += delay; } });
    await client.upload(capability, bytes);
    assert.equal(calls, 2);
    assertTimeCloseTo(elapsed, 1000);
  });

  for (const [name, status, headers] of [
    ["unmarked 429", 429, {}],
    ["5xx with marker", 503, refusalHeaders],
    ["unbounded retry-after", 429, { ...refusalHeaders, "retry-after": "60" }],
  ]) {
    await context.test(name, async () => {
      let calls = 0;
      const client = makeClient(async () => {
        calls += 1;
        return new Response(null, { status, headers });
      });
      await assert.rejects(client.upload(capability, bytes));
      assert.equal(calls, 1);
    });
  }

  await context.test("never retries a network failure", async () => {
    let calls = 0;
    const client = makeClient(async () => { calls += 1; throw new Error("lost response"); });
    await assert.rejects(client.upload(capability, bytes), (error) => error.code === "upload.ambiguous");
    assert.equal(calls, 1);
  });

  await context.test("stops after four refusals", async () => {
    let calls = 0;
    const client = makeClient(async () => {
      calls += 1;
      return new Response(null, { status: 429, headers: refusalHeaders });
    });
    await assert.rejects(client.upload(capability, bytes), (error) => error.code === "upload.rejected");
    assert.equal(calls, 4);
  });

  await context.test("cancels during the rejected-operation wait without another PUT", async () => {
    let calls = 0;
    const cancellation = new AbortController();
    const client = makeClient(async () => {
      calls += 1;
      return new Response(null, { status: 429, headers: refusalHeaders });
    }, { signal: cancellation.signal, sleep: async () => { cancellation.abort(); } });
    await assert.rejects(client.upload(capability, bytes));
    assert.equal(calls, 1);
  });

  await context.test("elapsed time stops recovery before the attempt cap", async () => {
    let calls = 0;
    let elapsed = 0;
    const client = makeClient(async () => {
      calls += 1;
      return new Response(null, { status: 429, headers: refusalHeaders });
    }, { now: () => elapsed, sleep: async () => { elapsed = 15_000; } });
    await assert.rejects(client.upload(capability, bytes), (error) => error.code === "upload.rejected");
    assert.equal(calls, 1);
  });
});

test("retains violation descriptions with the same bounds the fields get", async (testContext) => {
  const build = (field, description) => new ApiError(400, {
    code: 3,
    message: "invalid",
    details: [{ fieldViolations: [{ field, description }] }],
  });

  await testContext.test("carries the server's wording, case-insensitively", () => {
    const error = build("UpgradePrompt", "This plan allows 20 published pages.");
    assert.equal(error.descriptionFor("upgradeprompt"), "This plan allows 20 published pages.");
    assert.equal(error.descriptionFor("SomethingElse"), undefined);
  });

  await testContext.test("refuses oversized or unprintable descriptions", () => {
    assert.equal(build("UpgradePrompt", "x".repeat(2_001)).descriptionFor("UpgradePrompt"), undefined);
    assert.equal(build("UpgradePrompt", "line\u0007bell").descriptionFor("UpgradePrompt"), undefined);
    assert.equal(build("UpgradePrompt", "").descriptionFor("UpgradePrompt"), undefined);
  });

  await testContext.test("keeps the first description when a field repeats", () => {
    const error = new ApiError(400, {
      code: 3,
      details: [{
        fieldViolations: [
          { field: "UpgradePrompt", description: "first" },
          { field: "UpgradePrompt", description: "second" },
        ],
      }],
    });
    assert.equal(error.descriptionFor("UpgradePrompt"), "first");
  });
});


test("generic error output retains a safe upgrade status message without exposing unrelated server diagnostics", async () => {
  const message = "CLI 0.2.0 is outdated; latest is 9.9.9. Upgrade with: npm install -g @taprootio/site-authoring@latest.";
  // The direct packed field is the API's actual wire shape, including for a
  // request from a legacy CLI. This checks this release's generic error path;
  // the immutable 0.2.0 binary ignores body.message and cannot be repaired here.
  const body = (message, field = "CliUpgradeRequired") => ({
    code: 3, message,
    details: [{ "@type": "type.googleapis.com/google.rpc.BadRequest.FieldViolation", field }],
  });
  const client = new SiteApiClient({ apiBaseUrl: API_BASE_URL, token: TOKEN, fetch: async () => jsonResponse(body(message), 400) });
  await assert.rejects(client.request("v1/site-authoring/authorable-sites"), (error) => {
    assert.equal(error.message, message);
    assert.equal(error.field, "CliUpgradeRequired");
    assert.equal(error.status, "grpc:3");
    return true;
  });
  for (const unsafe of ["", "bad\nmessage", "bad\u001b[31m", "x".repeat(LIMITS.diagnosticScalars + 1)]) {
    assert.equal(new ApiError(400, body(unsafe)).message, "Taproot rejected the request field 'CliUpgradeRequired'.");
  }
  assert.equal(new ApiError(400, body(TOKEN, "OtherField")).message, "Taproot rejected the request field 'OtherField'.");
});

test("a refused field carries the site's own reason into the message and the JSON failure (TR01433)", () => {
  const reason = "This document role is managed by Taproot and can only be used on Taproot's platform legal site.";
  const violation = (description) => ({
    code: 3,
    message: "internal detail",
    details: [{ "@type": "type.googleapis.com/google.rpc.BadRequest", fieldViolations: [{ field: "DocumentRole", description }] }],
  });
  const error = new ApiError(400, violation(reason));
  assert.equal(error.message, `Taproot rejected the request field 'DocumentRole': ${reason}`);
  assert.equal(failureResult(error).error.reason, reason);
  // An unsafe description is never printed; the field alone is.
  const unsafe = new ApiError(400, violation("bad\u001b[31m"));
  assert.equal(unsafe.message, "Taproot rejected the request field 'DocumentRole'.");
  assert.equal(failureResult(unsafe).error.reason, undefined);
});

/**
 * An untrusted certificate means opposite things by origin, so the remediation
 * is scoped to the one where it is the answer. Locally it is nearly always
 * mkcert plus a Node that does not read the system trust store, and the bare
 * cause code costs a round-trip to diagnose. On production the same code means
 * interception or a broken chain, and "here is how to trust it" would be advice
 * to disable the check that just did its job.
 */
test("a certificate failure against the local stack names the CA fix", async () => {
  const client = SiteApiClient.anonymous({
    apiBaseUrl: "https://app.taproot.test/api",
    sleep: async () => {},
    fetch: async () => {
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" });
      throw error;
    },
  });
  await assert.rejects(client.request("v1/sites"), (error) => {
    assert.equal(error.code, "transport.network");
    assert.match(error.message, /UNABLE_TO_VERIFY_LEAF_SIGNATURE/u);
    assert.match(error.message, /NODE_EXTRA_CA_CERTS/u);
    assert.match(error.message, /mkcert/u);
    return true;
  });
});

test("the same certificate failure against production stays a bare warning", async () => {
  const client = SiteApiClient.anonymous({
    apiBaseUrl: "https://app.taproot.io/api",
    sleep: async () => {},
    fetch: async () => {
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" });
      throw error;
    },
  });
  await assert.rejects(client.request("v1/sites"), (error) => {
    assert.equal(error.code, "transport.network");
    assert.match(error.message, /UNABLE_TO_VERIFY_LEAF_SIGNATURE/u);
    assert.doesNotMatch(error.message, /NODE_EXTRA_CA_CERTS/u);
    assert.doesNotMatch(error.message, /NODE_USE_SYSTEM_CA/u);
    return true;
  });
});

test("a non-certificate transport failure carries no CA remediation", async () => {
  const client = SiteApiClient.anonymous({
    apiBaseUrl: "https://app.taproot.test/api",
    sleep: async () => {},
    fetch: async () => {
      const error = new TypeError("fetch failed");
      error.cause = Object.assign(new Error("underlying"), { code: "ECONNREFUSED" });
      throw error;
    },
  });
  await assert.rejects(client.request("v1/sites"), (error) => {
    assert.equal(error.code, "transport.network");
    assert.match(error.message, /ECONNREFUSED/u);
    assert.doesNotMatch(error.message, /NODE_EXTRA_CA_CERTS/u);
    return true;
  });
});
