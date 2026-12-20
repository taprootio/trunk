import { realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fontFaceRequestKey } from "@taprootio/espalier/shared/font-plan";

import { resolveDesign } from "./_shared/design-resolver.js";
import { DESIGN_RESOURCE_MANIFEST, readDesignResources } from "./_shared/design-resources.js";
import { readDesignOperation, readDesignSeed, readDesignSnapshot } from "./_shared/design-validation.js";
import { readWoff2Tables } from "./_shared/woff2-tables.js";
import { readBoundedFile } from "./bounded-file.js";
import { CLI_BINARY_NAME, CLI_VERSION, LIMITS } from "./constants.js";
import { hasAsciiControl, SiteAuthoringError } from "./errors.js";
import { parseJsonWithDuplicateGuard } from "./json-guard.js";
import { loadFitReport } from "./theme-validation.js";
import { inspectWorkspaceEntry, resolveWorkspacePath } from "./workspace.js";

const JSON_BYTES = 2 * 1024 * 1024;
const FONT_BYTES = 4 * 1024 * 1024;
const NOTICE_BYTES = 1024 * 1024;
const BUNDLED_CATALOGUE = fileURLToPath(new URL("../catalogue/seed.json", import.meta.url));

const DESIGN_COMMANDS = {
  list: {
    options: ["catalogue"],
    summary: "List the editions and adjustments in a design catalogue.",
  },
  resolve: {
    options: ["catalogue", "baseline", "operation"],
    summary: "Propose and validate a change from local design files.",
  },
};

export const DESIGN_FILE_OPTIONS = new Set(Object.values(DESIGN_COMMANDS)
  .flatMap(({ options }) => options.map(name => `--${name}`)));

export const DESIGN_VERB_NAMES = Object.keys(DESIGN_COMMANDS).map(name => `design ${name}`);

export const DESIGN_HELP_ROWS = Object.entries(DESIGN_COMMANDS).map(([name, { summary }]) =>
  `  ${`design ${name}`.padEnd(20)} ${summary}`).join("\n");

function designHelp(command) {
  const { options, summary } = DESIGN_COMMANDS[command];
  const usage = options.map(option => option === "catalogue"
    ? "[--catalogue <seed.json>]" : `--${option} <${option}.json>`).join(" ");
  const resources = command === "resolve"
    ? "\nNamed fonts use source-manifest.json next to the seed, with local paths to WOFF2 files and any required notices.\n"
    : "";
  return `Usage: ${CLI_BINARY_NAME} design ${command} ${usage}

${summary}
Reads local files and prints JSON to stdout without sign-in or a version check.
Use --catalogue to select a local seed. The bundled Field Guide is the default.
${resources}`;
}

function usageError(field, message) {
  return new SiteAuthoringError("invalid", message, { field, exitCode: 2 });
}

function fileError(field, message, code = "invalid") {
  return new SiteAuthoringError(code, message, { field });
}

function readPathOption(value, option) {
  if (typeof value !== "string" || value.trim() === "" || value.startsWith("--") || hasAsciiControl(value)
    || Buffer.byteLength(value, "utf8") > LIMITS.configPathBytes) {
    throw usageError(option, `--${option} requires one local file path.`);
  }
  if (/^[/\\]{2}/u.test(value) || (/^[a-z][a-z0-9+.-]*:/iu.test(value) && !path.isAbsolute(value))) {
    throw usageError(option, `--${option} requires a local file path without a URL or network share.`);
  }
  return value;
}

function parseOptions(arguments_, command) {
  const { options } = DESIGN_COMMANDS[command];
  const files = {};
  for (let index = 0; index < arguments_.length; index += 2) {
    const argument = arguments_[index];
    const option = options.find(name => `--${name}` === argument);
    if (!option) throw usageError(command, `Use ${options.map(name => `--${name}`).join(", ")} with design ${command}.`);
    if (Object.hasOwn(files, option)) throw usageError(option, `Provide --${option} only once.`);
    files[option] = readPathOption(arguments_[index + 1], option);
  }
  const missing = options.find(option => option !== "catalogue" && !Object.hasOwn(files, option));
  if (missing) throw usageError(missing, `Provide --${missing} with design ${command}.`);
  return files;
}

function readFile(filePath, field, maximumBytes) {
  return readBoundedFile(filePath, {
    maximumBytes,
    failures: {
      isOwn: error => error instanceof SiteAuthoringError,
      inspect: () => fileError(field, "Could not inspect the file."),
      notRegular: () => fileError(field, "Use a regular file without symbolic links."),
      tooLarge: () => fileError(field, `The file is larger than ${maximumBytes} bytes.`),
      changed: () => fileError(field, "The file changed while it was opened."),
      read: () => fileError(field, "Could not read the file."),
    },
  });
}

async function readJson(filePath, field, { optional = false } = {}) {
  const bytes = await readFile(filePath, field, JSON_BYTES);
  if (bytes === undefined) {
    if (optional) return undefined;
    throw fileError(field, "The file could not be found.", "unresolved");
  }
  return parseJsonWithDuplicateGuard(bytes.toString("utf8"), {
    onDuplicate: (_key, location) => fileError(`${field}.${location.join(".")}`, "The JSON object repeats this field.", "duplicate"),
    onInvalid: () => fileError(field, "Provide valid JSON."),
  });
}

async function readResource(directory, relative, field, maximumBytes) {
  let kind;
  try {
    kind = await inspectWorkspaceEntry(directory, relative);
  } catch {
    throw fileError(field, "Use a readable regular file beneath the catalogue directory without symbolic links.");
  }
  if (kind === "missing") throw fileError(field, "The file could not be found.", "unresolved");
  if (kind !== "file") throw fileError(field, "Use a regular file without symbolic links.");
  const bytes = await readFile(resolveWorkspacePath(directory, relative), field, maximumBytes);
  if (bytes === undefined) throw fileError(field, "The file could not be found.", "unresolved");
  return bytes;
}

function readableNotice(contents) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(contents);
    return text.trim() !== "" && !/\p{Cc}/u.test(text.replace(/[\t\r\n]/gu, ""));
  } catch {
    return false;
  }
}

async function checkFont(directory, { file, notice }, index) {
  const field = `fonts[${index}]`;
  const bytes = await readResource(directory, file, `${field}.file`, FONT_BYTES);
  try {
    readWoff2Tables(bytes);
  } catch {
    throw fileError(`${field}.file`, "Provide a readable local WOFF2 font file.");
  }
  if (notice !== null) {
    const noticeField = `${field}.notice`;
    const contents = await readResource(directory, notice, noticeField, NOTICE_BYTES);
    if (!readableNotice(contents)) {
      throw fileError(noticeField, "Provide a notice with readable text.");
    }
  }
}

async function readInventory(cataloguePath) {
  const directory = await realpath(path.dirname(cataloguePath)).catch(() => {
    throw fileError("catalogue", "Could not resolve the catalogue directory.");
  });
  const source = await readJson(path.join(directory, DESIGN_RESOURCE_MANIFEST), DESIGN_RESOURCE_MANIFEST, { optional: true });
  const fontFaces = new Set();
  if (source === undefined) return { ok: true, value: fontFaces };

  const result = readDesignResources(source);
  if (!result.ok) return result;

  for (const [index, font] of result.value.fonts.entries()) {
    await checkFont(directory, font, index);
    fontFaces.add(fontFaceRequestKey(font.family, Number(font.weight), font.style));
  }
  return { ok: true, value: fontFaces };
}

function describeSeed({ id, label, brief, editions }) {
  return {
    id, label, brief,
    editions: editions.map(edition => ({
      id: edition.id,
      label: edition.label,
      brief: edition.brief,
      adjustments: edition.adjustments.map(adjustment => ({
        id: adjustment.id,
        label: adjustment.label,
        scope: adjustment.scope,
        writes: adjustment.writes,
        choices: adjustment.choices.map(choice => ({ id: choice.id, label: choice.label })),
      })),
    })),
  };
}

async function proposeChange(cwd, files, cataloguePath, seed) {
  const baseline = readDesignSnapshot(await readJson(path.resolve(cwd, files.baseline), "baseline"), seed);
  if (!baseline.ok) return baseline;

  const operation = readDesignOperation(await readJson(path.resolve(cwd, files.operation), "operation"), seed, baseline.value.editionId);
  if (!operation.ok) return operation;

  const inventory = await readInventory(cataloguePath);
  if (!inventory.ok) return inventory;

  const fit = await loadFitReport().catch(() => {
    throw fileError("presentation", "Espalier could not check contrast for this design.", "unsupported");
  });
  return resolveDesign(seed, baseline.value, operation.value, { fontFaces: inventory.value, fit });
}

async function resolveCommand(command, arguments_, cwd) {
  if (!Object.hasOwn(DESIGN_COMMANDS, command)) {
    throw usageError("design", "Use design list or design resolve.");
  }
  const files = parseOptions(arguments_, command);
  const cataloguePath = files.catalogue === undefined ? BUNDLED_CATALOGUE : path.resolve(cwd, files.catalogue);
  const seed = readDesignSeed(await readJson(cataloguePath, "catalogue"));
  if (!seed.ok) return seed;

  if (command === "list") return { ok: true, value: describeSeed(seed.value) };
  return proposeChange(cwd, files, cataloguePath, seed.value);
}

function requestedHelp(command, options) {
  if (command === "--help" && options.length === 0) return Object.keys(DESIGN_COMMANDS).map(designHelp).join("\n");
  if (!Object.hasOwn(DESIGN_COMMANDS, command) || options.length !== 1) return undefined;
  if (options[0] === "--help") return designHelp(command);
  if (options[0] === "--version") return `${CLI_VERSION}\n`;
  return undefined;
}

export async function runDesignCli({ arguments_, hasGlobalOptions, cwd, stdout }) {
  try {
    if (hasGlobalOptions) throw usageError("design", "Design commands accept only their local file options.");
    const [command, ...options] = arguments_;
    const help = requestedHelp(command, options);
    if (help !== undefined) {
      stdout.write(help);
      return 0;
    }
    const result = await resolveCommand(command, options, cwd);
    stdout.write(`${JSON.stringify(result)}\n`);
    return result.ok ? 0 : 1;
  } catch (error) {
    const failure = error instanceof SiteAuthoringError
      ? error : fileError("design", "The design command could not be completed.");
    stdout.write(`${JSON.stringify({
      ok: false,
      diagnostics: [{ field: failure.field, code: failure.code, message: failure.message }],
    })}\n`);
    return failure.exitCode;
  }
}
