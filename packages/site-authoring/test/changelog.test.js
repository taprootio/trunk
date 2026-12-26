import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  CHANGELOG,
  changelogEntriesSince,
  changelogEntryFor,
  installedWhatsNew,
  UNRELEASED,
} from "../src/changelog.js";
import { COMPONENT_TYPES } from "../src/content/components.js";
import { cliOutdatedError, compareCliVersions, parseCliVersion } from "../src/cli-release.js";
import { changelogCommandSince, CLI_VERSION } from "../src/constants.js";
import { PAGE_TYPES, REFERENCE_TOPICS, REFERENCE_VERSION } from "../src/reference-help.js";
import { runCli } from "../src/cli.js";
import { failureResult } from "../src/output.js";
import { ApiError } from "../src/transport.js";

function sink() {
  let text = "";
  return { write: (chunk) => void (text += chunk), read: () => text };
}

// An empty config home, so a real credential store's recorded release can never make these checks fail.
const configHome = mkdtempSync(join(tmpdir(), "taproot-site-changelog-"));
test.after(() => rmSync(configHome, { recursive: true, force: true }));

async function run(arguments_) {
  const stdout = sink();
  const stderr = sink();
  const exitCode = await runCli({
    arguments_, environment: { XDG_CONFIG_HOME: configHome, HOME: configHome }, cwd: "/workspace", stdout, stderr,
  });
  return { exitCode, result: JSON.parse(stdout.read()), stderr: stderr.read() };
}

test("release 0.98.0 names the social and tasks topics, and help opens both (TR01631)", async () => {
  assert.deepEqual(changelogEntryFor("0.98.0").help, ["social", "tasks"]);
  for (const topic of ["social", "tasks"]) {
    const { exitCode, result } = await run(["help", topic, "--json"]);
    assert.deepEqual([exitCode, result.referenceKind], [0, topic]);
  }
});

test("the changelog record is well formed and covers the installed release", () => {
  assert.ok(CHANGELOG.length > 0);
  const topics = new Set(REFERENCE_TOPICS.map((topic) => topic.name));
  topics.add("settings surfaces");
  for (const type of PAGE_TYPES) topics.add(`page ${type}`);
  for (const type of COMPONENT_TYPES) topics.add(`component ${type}`);
  const released = CHANGELOG.filter((entry) => entry.version !== UNRELEASED);
  // At most one entry is being prepared, and it is the newest.
  assert.ok(CHANGELOG.filter((entry) => entry.version === UNRELEASED).length <= 1);
  if (CHANGELOG.some((entry) => entry.version === UNRELEASED)) assert.equal(CHANGELOG[0].version, UNRELEASED);
  for (const entry of CHANGELOG) {
    assert.equal(typeof entry.note, "string");
    assert.ok(entry.note.length > 0 && entry.note.length <= 300, `${entry.version} note length`);
    assert.ok(Array.isArray(entry.behavior) && entry.behavior.length > 0, `${entry.version} behavior`);
    assert.ok(entry.behavior.every((line) => typeof line === "string" && line.length > 0));
    assert.ok(Array.isArray(entry.help));
    for (const topic of entry.help) assert.ok(topics.has(topic), `${entry.version} names unknown help topic ${topic}`);
  }
  for (const entry of released) assert.notEqual(parseCliVersion(entry.version), undefined, entry.version);
  // Newest first, with no repeat.
  for (let index = 1; index < released.length; index += 1) {
    assert.equal(compareCliVersions(released[index - 1].version, released[index].version), 1);
  }
  // A release that was bumped without a note fails here: the unreleased entry is stamped with the new version.
  assert.ok(changelogEntryFor(CLI_VERSION), `changelog.json has no entry for ${CLI_VERSION}`);
  assert.ok(changelogEntryFor(CLI_VERSION).behavior.includes(`The help reference version is ${REFERENCE_VERSION}.`));
});

test("the surface releases point to runnable page and settings references", async () => {
  const { result } = await run(["changelog", "--since", "0.80.0"]);
  const topics = result.entries.flatMap(entry => entry.help);
  assert.ok(topics.includes("page free-form"));
  assert.ok(topics.includes("settings surfaces"));
  assert.ok(!topics.includes("page"));
  for (const topic of ["page free-form", "settings", "settings surfaces"]) {
    const { exitCode, result } = await run(["help", ...topic.split(" "), "--json"]);
    assert.equal(exitCode, 0, topic);
    if (topic === "settings surfaces") assert.equal(result.reference.schema.type, "object");
  }
});

test("the acceptance release links to executable form help and the reusable section topics", async () => {
  const { result, stderr } = await run(["changelog", "--since", "0.78.0"]);
  const acceptance = result.entries.find((entry) => entry.version === "0.79.0");
  assert.match(stderr, /help component form/u);
  for (const topic of ["component form", "components", "sections"]) {
    assert.ok(acceptance.help.includes(topic));
    assert.equal((await run(["help", ...topic.split(" "), "--json"])).exitCode, 0);
  }
});

test("entries since a version are the released ones after it, up to the installed release", () => {
  const entries = changelogEntriesSince("0.18.0");
  assert.ok(entries.length > 0);
  assert.ok(entries.every((entry) => entry.version !== UNRELEASED));
  assert.ok(entries.every((entry) => compareCliVersions(entry.version, "0.18.0") > 0));
  assert.ok(entries.every((entry) => compareCliVersions(entry.version, CLI_VERSION) <= 0));
  assert.equal(changelogEntriesSince(CLI_VERSION).length, 0);
  assert.deepEqual(installedWhatsNew()?.version, CLI_VERSION);
});

test("changelog prints the installed release by default, offline, and stays out of the outdated gate", async () => {
  const { exitCode, result, stderr } = await run(["changelog"]);
  assert.equal(exitCode, 0);
  assert.equal(result.ok, true);
  assert.equal(result.verb, "changelog");
  assert.equal(result.installedVersion, CLI_VERSION);
  assert.deepEqual(result.entries.map((entry) => entry.version), [CLI_VERSION]);
  assert.ok(result.entries[0].behavior.length > 0);
  assert.equal(result.complete, true);
  assert.ok(stderr === "" || stderr.includes(CLI_VERSION));
});

test("changelog --since lists every release after it, newest first, and says when the record starts later", async () => {
  // Use the last two published entries so the result still fits as the history grows.
  const [latest, previous, base] = CHANGELOG.filter((entry) => entry.version !== UNRELEASED);
  const since = await run(["changelog", "--since", base.version]);
  assert.equal(since.exitCode, 0);
  assert.deepEqual(since.result.entries.map((entry) => entry.version), [latest.version, previous.version]);
  assert.equal(since.result.since, base.version);
  assert.equal(since.result.complete, true);

  // The whole record no longer fits one result: the newest releases come first and the rest are named.
  const all = await run(["changelog", "--since", "0.18.0"]);
  assert.equal(all.exitCode, 0);
  const listed = all.result.entries.map((entry) => entry.version);
  assert.deepEqual(listed, changelogEntriesSince("0.18.0").slice(0, listed.length).map((entry) => entry.version));
  assert.ok(listed.length < changelogEntriesSince("0.18.0").length);
  assert.equal(all.result.complete, false);
  assert.match(all.result.notes.join(" "), /left out to keep the result within its size limit/u);

  const early = await run(["changelog", "--since", "0.1.0"]);
  assert.equal(early.result.complete, false);
  assert.match(early.result.notes.join(" "), /record starts at/u);

  const current = await run(["changelog", "--since", CLI_VERSION]);
  assert.deepEqual(current.result.entries, []);
  assert.match(current.result.notes.join(" "), /not newer than/u);
});

test("changelog refuses a --since that is not a version", async () => {
  for (const arguments_ of [["changelog", "--since"], ["changelog", "--since", "latest"], ["changelog", "--since", "1.2"]]) {
    const { exitCode, result } = await run(arguments_);
    assert.equal(exitCode, 2);
    assert.equal(result.error.code, "changelog.since_invalid");
  }
  const repeated = await run(["changelog", "--since", "0.18.0", "--since", "0.19.0"]);
  assert.equal(repeated.result.error.code, "cli.duplicate_option");
  const unknown = await run(["status", "--since", "0.18.0"]);
  assert.equal(unknown.result.error.code, "cli.unknown_option");
});

test("an outdated-CLI refusal carries latestVersion and the changelog command, from either side", () => {
  const command = changelogCommandSince(CLI_VERSION);

  const offline = cliOutdatedError("9.9.9");
  assert.ok(offline.message.includes(command));
  const offlineResult = failureResult(offline);
  assert.equal(offlineResult.error.refusal, "cli_outdated");
  assert.equal(offlineResult.error.latestVersion, "9.9.9");
  assert.equal(offlineResult.error.changelogCommand, command);

  const message = "This @taprootio/site-authoring CLI reports version 0.1.0; Taproot accepts only the latest published "
    + "release, 9.9.9. Upgrade with: npm install -g @taprootio/site-authoring@latest. Nothing is wrong.";
  const wire = new ApiError(400, {
    code: 3,
    message,
    details: [{ fieldViolations: [{ field: "CliUpgradeRequired", description: message }] }],
  });
  assert.equal(wire.latestCliVersion(), "9.9.9");
  const wireResult = failureResult(wire);
  assert.equal(wireResult.error.latestVersion, "9.9.9");
  assert.equal(wireResult.error.changelogCommand, command);

  // A refusal that does not name a parseable version still carries the command, and no latestVersion.
  const unnamed = failureResult(new ApiError(400, { details: [{ fieldViolations: [{ field: "CliUpgradeRequired" }] }] }));
  assert.equal(unnamed.error.latestVersion, undefined);
  assert.equal(unnamed.error.changelogCommand, command);

  // Other refusals carry neither.
  const other = failureResult(new ApiError(503, { code: 14, details: [{ fieldViolations: [{ field: "SiteAuthoringRollout" }] }] }));
  assert.equal(other.error.latestVersion, undefined);
  assert.equal(other.error.changelogCommand, undefined);
});

test("the installed changelog keeps the 0.58.0 trial release after it outgrows the bounded command (TR01423, TR01429, TR01430)", async () => {
  const { exitCode, result } = await run(["changelog", "--since", "0.57.0"]);
  const recorded = changelogEntriesSince("0.57.0");
  assert.equal(exitCode, 0);
  assert.deepEqual(result.entries.map((entry) => entry.version), recorded.slice(0, result.entries.length).map((entry) => entry.version));
  assert.equal(result.complete, result.entries.length === recorded.length);
  assert.deepEqual(
    new Set(changelogEntryFor("0.58.0").help),
    new Set(["sections", "pages", "page", "components", "component", "theme", "tokens", "appearance", "footer", "fonts", "delivery"]),
  );
});

test("the installed changelog keeps the 0.58.0 trial follow-ups after they outgrow one result (TR01429)", async () => {
  const { exitCode, result } = await run(["changelog", "--since", "0.58.0"]);
  const recorded = changelogEntriesSince("0.58.0");
  assert.equal(exitCode, 0);
  assert.equal(result.complete, false);
  assert.deepEqual(result.entries, recorded.slice(0, result.entries.length));
  assert.equal(recorded.at(-1).version, "0.59.0");
  assert.match(result.notes.join(" "), /Releases 0\.59\.0 to /u);
  const entry = changelogEntryFor("0.59.0");
  // Every topic a change touched is listed, so a bare changelog is enough to find the help.
  assert.deepEqual(new Set(entry.help), new Set(["theme", "footer", "delivery", "page", "component", "import"]));
  const text = entry.behavior.join("\n");
  for (const expected of [
    /--esp-button-outline-background/u, /--esp-footer-heading-color/u, /--esp-blockquote-font-family/u,
    /help page free-form, help component hero-section and help component cta/u,
    /npm install -g @taprootio\/site-authoring@latest/u, /Declined/u,
  ]) assert.match(text, expected);
  assert.ok(entry.behavior.includes("The help reference version is 83."));
  // The runnable help commands the entry names resolve.
  for (const arguments_ of [
    ...entry.help.filter((topic) => topic !== "page" && topic !== "component").map((topic) => ["help", topic]),
    ["help", "page", "free-form"], ["help", "component", "hero-section"], ["help", "component", "cta"],
  ]) assert.equal((await run([...arguments_, "--json"])).exitCode, 0, arguments_.join(" "));
});

test("the installed changelog keeps the emptied folder index fix after it outgrows one result (TR01430)", async () => {
  const { exitCode, result } = await run(["changelog", "--since", "0.59.0"]);
  const recorded = changelogEntriesSince("0.59.0");
  assert.equal(exitCode, 0);
  assert.equal(result.complete, false);
  assert.deepEqual(result.entries, recorded.slice(0, result.entries.length));
  assert.equal(recorded.at(-1).version, "0.60.0");
  assert.match(result.notes.join(" "), /Releases 0\.60\.0 to /u);
  const entry = changelogEntryFor("0.60.0");
  assert.deepEqual(new Set(entry.help), new Set(["pages", "page"]));
  const text = entry.behavior.join("\n");
  for (const expected of [/deploy\.page_not_stageable/u, /help page generated/u, /folder index/u]) assert.match(text, expected);
  assert.ok(entry.behavior.includes("The help reference version is 84."));
  for (const arguments_ of [["help", "pages"], ["help", "page", "generated"]]) {
    assert.equal((await run([...arguments_, "--json"])).exitCode, 0, arguments_.join(" "));
  }
});
