import { AI_MESSAGE_REFUSALS } from "../ai-messages.js";
import { CLI_BINARY_NAME } from "../constants.js";
import { UNATTENDED_RUN } from "./unattended-run.js";

const run = (command) => `${CLI_BINARY_NAME} ${command}`;

/** Other topics that say "tell the owner" print this, so that a run with nobody there knows how. */
export const TELL_THE_OWNER = "To tell the owner, say it to the person at the computer. When nobody is there, send it with "
  + `${run("notify")} ('${run("help notify")}').`;

export const NOTIFY_REFERENCE = Object.freeze({
  title: "Messages to the owner",
  summary: "Send the site owner a short message from an AI tool: the limits, lost answers and every refusal.",
  usage: run("notify --title <text> --text <text>"),
  details: Object.freeze([
    "The message shows in the notification bell in the app. It also arrives by email when the owner has not turned that "
    + "email off and the site can send it, with an active license and room under its email limit. One person gets it: the site owner, or the account owner when the site has no owner. You cannot choose who.",
    "Send one when the owner should know something and nobody is at the computer: a finished check, a problem, or a task "
    + "that you could not do or that Taproot paused. Put what matters in one message.",
    `${run("notify --title \"Link check\" --text \"Three links are broken, on the About and Contact pages.\"")}. Or give `
    + "--text-file for a message with lines.",
    "The title has 1 to 100 characters on one line. The text has 1 to 500 characters. Both are plain text: there is no HTML "
    + "and no link field. An email program can still turn an address into a link. Send no links, keys, tokens or private data: "
    + "the message is stored and emailed.",
    "Taproot adds a line that says that an AI tool wrote the message, with whose access, and that Taproot did not check it.",
    "A site has a daily limit of messages. remainingToday in the result says how many are left. When the refusal is "
    + "AI_MESSAGE_DAILY_LIMIT, do not try again until the next day on the site's clock.",
    "A lost answer: the message may have been sent. Do not send it again. There is no id that makes a second send safe.",
    "Your key or sign-in must be able to use the site's tasks or social posts.",
    UNATTENDED_RUN,
    `Refusals: ${Object.entries(AI_MESSAGE_REFUSALS).map(([code, text]) => `${code}: ${text}`).join(" | ")}`,
  ]),
});
