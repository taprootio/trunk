// What to do about each refusal of a message from an AI tool (TR01660). The help topic prints this table.
import { CLI_BINARY_NAME } from "./constants.js";

/** The next step for each refusal, by the API's error field. */
export const AI_MESSAGE_REFUSALS = Object.freeze({
  AI_MESSAGE_TITLE_INVALID: "Give --title 1 to 100 characters on one line, with no NUL character.",
  AI_MESSAGE_TEXT_INVALID: "Give --text or --text-file 1 to 500 characters, with no NUL character.",
  AI_MESSAGE_DAILY_LIMIT: "The site sent its most messages for today. Do not try again until the next day on the site's clock.",
  AI_MESSAGE_NO_RECIPIENT: "This site has no owner who can get a message. Do not send it again. Give your result where you can.",
  AI_MESSAGE_NOT_SUPPORTED: "Messages from AI tools need a Standard site.",
  AI_MESSAGE_ACCESS_CHANGED: "Run the command again. If it is refused again, ask the owner for access to the site's tasks or social posts.",
  AI_MESSAGE_CREDENTIAL_HAS_NO_PERSON: "Set TAPROOT_SITE_KEY to a new site authoring key that a person made, or unset it and run "
    + `'${CLI_BINARY_NAME} login'.`,
});
