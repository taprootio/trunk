// The files that --image, --text-file and --instructions-file name (TR01631). They need not be in a workspace.
import path from "node:path";

import { readBoundedFile } from "./bounded-file.js";
import { SiteAuthoringError } from "./errors.js";
import { WORKSPACE_LIMITS } from "./workspace.js";

/** Far more than a post or a task can hold. The API checks the real length. */
export const MAXIMUM_TEXT_FILE_BYTES = 64 * 1024;

async function readOptionFile(cwd, option, file, maximumBytes) {
  const refuse = (code, message) => () => new SiteAuthoringError(code, `${option}: ${message}`, { field: option.slice(2), exitCode: 2 });
  const unreadable = refuse("cli.option_file_unreadable", "the file does not exist or cannot be read.");
  const bytes = await readBoundedFile(path.resolve(cwd ?? process.cwd(), file), {
    maximumBytes,
    failures: {
      inspect: unreadable,
      read: unreadable,
      changed: unreadable,
      notRegular: refuse("cli.option_file_invalid", "name a regular file, not a link or a directory."),
      tooLarge: refuse("cli.option_file_too_large", `the file is larger than ${maximumBytes} bytes.`),
      isOwn: (error) => error instanceof SiteAuthoringError,
    },
  });
  if (bytes === undefined) throw unreadable();
  return bytes;
}

/** The image's bytes, and a name that an upload header can carry: a macOS screenshot's name has a special space. */
export async function readImageFile(cwd, file, option = "--image") {
  return {
    bytes: await readOptionFile(cwd, option, file, WORKSPACE_LIMITS.mediaBytes),
    fileName: path.basename(file).replaceAll(/[^\x20-\x7e]/gu, "-"),
  };
}

/** The file's text. The one line break that editors add at the end is not part of it. */
export async function readTextFile(cwd, option, file) {
  const bytes = await readOptionFile(cwd, option, file, MAXIMUM_TEXT_FILE_BYTES);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r?\n$/u, "");
  } catch {
    throw new SiteAuthoringError("cli.option_file_encoding", `${option}: save the file as UTF-8 text.`, {
      field: option.slice(2),
      exitCode: 2,
    });
  }
}
