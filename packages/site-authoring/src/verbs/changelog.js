import {
  changelogEntriesSince,
  changelogEntryFor,
  earliestRecordedVersion,
} from "../changelog.js";
import { compareCliVersions } from "../cli-release.js";
import { CLI_UPGRADE_COMMAND, CLI_VERSION, VERB_CHANGELOG } from "../constants.js";
import { successResult } from "../session.js";

// The whole record outgrew the 64 KiB result bound in 0.57.0, so --since keeps
// the newest releases that fit this share of it and says which were left out.
// Leave 4 KiB for the version list, recovery notes and envelope.
const ENTRIES_BYTE_BUDGET = 60 * 1024;

function newestThatFit(entries) {
  let bytes = 0;
  for (let index = 0; index < entries.length; index += 1) {
    bytes += Buffer.byteLength(JSON.stringify(entries[index]), "utf8");
    if (bytes > ENTRIES_BYTE_BUDGET) return entries.slice(0, index);
  }
  return entries;
}

/**
 * `changelog [--since <version>]` — what changed in each release, offline.
 *
 * Only the latest CLI is accepted, so an upgrade is forced often and the agent
 * that meets it needs to know what moved without diffing every help topic
 * (TR01225). With no version it prints the installed release's entry; with
 * `--since` it prints every release after that one, up to the installed one. It
 * reads the package's own record, needs no sign-in or site, and is outside the
 * outdated-CLI gate on purpose: it is how the upgraded CLI explains itself.
 */
export async function changelog(invocation) {
  const onProgress = invocation.onProgress ?? (() => {});
  const since = invocation.since;
  const installed = changelogEntryFor(CLI_VERSION);
  const recorded = since === undefined
    ? installed === undefined ? [] : [installed]
    : changelogEntriesSince(since);
  const entries = newestThatFit(recorded);
  const omitted = recorded.slice(entries.length);
  const earliest = earliestRecordedVersion();
  const startsBeforeRecord = since !== undefined && earliest !== undefined && compareCliVersions(since, earliest) < 0;

  const notes = [];
  if (since !== undefined && compareCliVersions(since, CLI_VERSION) >= 0) {
    notes.push(
      `This CLI is ${CLI_VERSION}, which is not newer than ${since}. Upgrade with: ${CLI_UPGRADE_COMMAND}, then run this again.`,
    );
  } else if (entries.length === 0) {
    notes.push(`No changelog entry is recorded for ${CLI_VERSION}.`);
  }
  if (startsBeforeRecord) {
    notes.push(`The record starts at ${earliest}; changes before it are not listed.`);
  }
  if (omitted.length > 0) {
    notes.push(
      `Releases ${omitted.at(-1).version} to ${omitted[0].version} are left out to keep the result within its size `
        + "limit. They are in the installed package's src/changelog.json.",
    );
  }

  for (const entry of entries) {
    onProgress(`${entry.version}${entry.date === undefined ? "" : ` (${entry.date})`}: ${entry.note}`);
    for (const line of entry.behavior) onProgress(`  - ${line}`);
    if (entry.help.length > 0) onProgress(`  Help changed: ${entry.help.map((topic) => `help ${topic}`).join(", ")}`);
  }
  for (const note of notes) onProgress(note);

  return successResult(VERB_CHANGELOG, undefined, {
    installedVersion: CLI_VERSION,
    ...(since === undefined ? {} : { since }),
    entries: entries.map((entry) => ({
      version: entry.version,
      ...(entry.date === undefined ? {} : { date: entry.date }),
      note: entry.note,
      behavior: [...entry.behavior],
      help: [...entry.help],
    })),
    complete: !startsBeforeRecord && omitted.length === 0,
    ...(notes.length === 0 ? {} : { notes }),
  });
}
