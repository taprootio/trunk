// `notify` (TR01660): a short message to the site's owner. The API owns every rule.
import { requireObject, sitePath, withRefusalGuidance } from "../api.js";
import { VERB_NOTIFY } from "../constants.js";
import { outcomeUnknown, SiteAuthoringError } from "../errors.js";
import { readTextFile } from "../option-files.js";
import { openSession, successResult, warnIfExternalWritesPaused } from "../session.js";

const CONTRACT = "api.ai_message_contract";

/** Sends the message and returns how many more the site can send today. */
async function send(client, siteId, body) {
  try {
    const response = requireObject(await client.request(sitePath(siteId, "ai-tool-messages"), { method: "POST", body }), CONTRACT, "message");
    // A zero can be left out of the answer.
    const { remainingToday = 0 } = response;
    if (!Number.isSafeInteger(remainingToday) || remainingToday < 0) {
      throw new SiteAuthoringError(CONTRACT, "Taproot returned an invalid message response.");
    }
    return remainingToday;
  } catch (error) {
    // A second copy would reach the owner, so the tool must not send it again. An answer that cannot be read is also lost.
    if (error instanceof SiteAuthoringError && (outcomeUnknown(error) || error.code === CONTRACT)) {
      error.nextStep ??= "The message may have been sent. Do not send it again.";
    }
    throw error;
  }
}

export async function notify(invocation) {
  const { cwd, title, text, textFile } = invocation;
  const body = { title, text: textFile === undefined ? text : await readTextFile(cwd, "--text-file", textFile) };
  const session = await openSession(invocation);
  warnIfExternalWritesPaused(session, VERB_NOTIFY);
  const { client, siteId, onProgress } = session;
  const remainingToday = await withRefusalGuidance(onProgress, VERB_NOTIFY, () => send(client, siteId, body));
  return successResult(VERB_NOTIFY, siteId, { remainingToday });
}
