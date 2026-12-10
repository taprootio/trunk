import { lstat, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";

import { atomicWriteFile } from "./atomic-file.js";
import { AUTHORS_FILE_NAME } from "./authors-contract.js";
import { LIMITS } from "./constants.js";
import { hasAsciiControl, SiteAuthoringError } from "./errors.js";
import { FORMS_DIRECTORY } from "./forms-contract.js";
import { MARKETING_KINDS } from "./marketing-contract.js";
import { REDIRECTS_FILE_NAME } from "./redirects-contract.js";
import {
  INTERNAL_STATE_DIRECTORY,
  MANIFEST_FILE_NAME,
  MEDIA_MANIFEST_FILE_NAME,
  NAVIGATION_FILE_NAME,
  PAGES_DIRECTORY,
  SETTINGS_DIRECTORY,
} from "./workspace.js";

/**
 * Where a verb may write a report the caller named with `--out` (TR01477).
 *
 * The caller picks the path, so the path is checked before anything is read: it must be a `.json` file in a real
 * directory, not a directory itself, and not a file the workspace tracks, so a mistyped name cannot overwrite
 * authored work, a page binding or the pull manifest. The write itself is the package's one atomic write.
 */

export const OUT_PATH_INVALID = "cli.out_path_invalid";
const OUT_UNWRITABLE = "cli.out_unwritable";
const TRACKED_DIRECTORIES = Object.freeze([PAGES_DIRECTORY, SETTINGS_DIRECTORY, FORMS_DIRECTORY, INTERNAL_STATE_DIRECTORY]);
const TRACKED_ROOT_FILES = Object.freeze([
  MANIFEST_FILE_NAME,
  MEDIA_MANIFEST_FILE_NAME,
  NAVIGATION_FILE_NAME,
  REDIRECTS_FILE_NAME,
  AUTHORS_FILE_NAME,
  ...Object.values(MARKETING_KINDS).map(({ file }) => file),
]);

function invalid(message) {
  return new SiteAuthoringError(OUT_PATH_INVALID, message, { field: "out", exitCode: 2 });
}

/** The text shape every consumer of `--out` accepts, refused before any path is touched. */
export function parseOutFileArgument(value) {
  if (
    typeof value !== "string"
    || value.length === 0
    || value.startsWith("--")
    || hasAsciiControl(value)
    || Buffer.byteLength(value, "utf8") > LIMITS.configPathBytes
    || !value.toLowerCase().endsWith(".json")
  ) {
    throw invalid("--out requires one printable file path that ends in .json.");
  }
  return value;
}

async function lstatOrUndefined(target) {
  try {
    return await lstat(target);
  } catch (error) {
    if (error?.code === "ENOENT") return undefined;
    throw invalid(`Could not inspect '${target}'.`);
  }
}

/** Every regular file under a tracked directory, found without following a link. A missing directory has none. */
async function filesUnder(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(child));
    else if (entry.isFile() || entry.isSymbolicLink()) files.push(child);
  }
  return files;
}

/**
 * The files this workspace tracks: its pages, settings and forms, the pull state, the manifests, the navigation and
 * redirect documents, and the CLI config. They are listed from disk, not by name, so an unusual page file counts too.
 */
async function trackedFiles({ workspaceDir, configPath }) {
  const files = [configPath, ...TRACKED_ROOT_FILES.map((file) => path.join(workspaceDir, file))];
  for (const directory of TRACKED_DIRECTORIES) files.push(...await filesUnder(path.join(workspaceDir, directory)));
  return files.filter((file) => file !== undefined);
}

/** The same file is the same device and inode, which a case-insensitive volume's other spelling also shares. */
async function sameFileAsTracked(destination, config) {
  if (config?.workspaceDir === undefined) return false;
  const known = await stat(destination);
  for (const tracked of await trackedFiles(config)) {
    let candidate;
    try {
      candidate = await stat(tracked);
    } catch {
      continue;
    }
    if (candidate.dev === known.dev && candidate.ino === known.ino) return true;
  }
  return false;
}

/**
 * The absolute path `--out` names, or a refusal with `cli.out_path_invalid`. A relative path is taken from the real
 * current directory; an absolute path must already be real, with no symlink in the directories above the file.
 */
export async function resolveOutFile(value, { cwd, config }) {
  parseOutFileArgument(value);
  const base = path.isAbsolute(value) ? undefined : await realpath(cwd);
  const destination = base === undefined ? path.normalize(value) : path.resolve(base, value);
  const directory = path.dirname(destination);
  let realDirectory;
  try {
    realDirectory = await realpath(directory);
  } catch {
    throw invalid(`The directory '${directory}' does not exist. Create it first.`);
  }
  if (realDirectory !== directory) {
    throw invalid(`'${directory}' is reached through a symbolic link (its real path is '${realDirectory}'). Name the real path.`);
  }
  const existing = await lstatOrUndefined(destination);
  if (existing !== undefined) {
    if (existing.isDirectory()) throw invalid(`'${destination}' is a directory. Name a .json file.`);
    if (existing.isSymbolicLink() || !existing.isFile()) throw invalid(`'${destination}' is not a regular file.`);
    if (await sameFileAsTracked(destination, config)) {
      throw invalid(`'${destination}' is a file this workspace tracks. Name a new .json file, so authored work is never overwritten.`);
    }
  }
  return destination;
}

/** Writes the report atomically and returns what stdout names: the path and the size written. */
export async function writeOutFile(destination, text) {
  await atomicWriteFile(destination, text, {
    mode: 0o644,
    failures: {
      inspect: () => invalid(`Could not inspect '${destination}' before writing.`),
      notRegular: () => invalid(`'${destination}' is not a regular file.`),
      write: () => new SiteAuthoringError(OUT_UNWRITABLE, `Could not write '${destination}'.`, { field: "out" }),
    },
  });
  return { path: destination, bytes: Buffer.byteLength(text, "utf8") };
}
