// What a social post can be and what to do about each refusal (TR01631). The help topic prints these tables.
import { CLI_BINARY_NAME } from "./constants.js";

const run = (command) => `'${CLI_BINARY_NAME} ${command}'`;

export const SOCIAL_POST_STATES = Object.freeze({
  pending_approval: "waits for a manager to approve it in the app",
  approved: "waits for its time to be sent",
  rejected: "a manager refused it; rejectionReason can say why",
  canceled: "was canceled",
  expired: "was not sent, because its time passed; waitReason says why",
  queued: "is about to be sent",
  sending: "is being sent",
  sent: "is on the network",
  failed: "was not posted; failureCode says why",
  unknown: "may be on the network; a manager looks and says so in the app",
});

/** The next step for each refusal, by the API's error field. */
export const SOCIAL_POST_REFUSALS = Object.freeze({
  SOCIAL_POST_NETWORK_UNAVAILABLE: `Run ${run("social status")}, which lists the networks. Check the spelling of --network. `
    + "If its network shows configured: false, it is switched off, so do not try again until it shows true.",
  SOCIAL_POST_NOT_CONNECTED: "Ask a manager of the site to connect the profile in the app, in Settings, Connections.",
  SOCIAL_POST_DAILY_LIMIT: "Choose a time on another day on the site's clock, or ask a manager to raise the daily limit in Settings, Connections.",
  SOCIAL_POST_TIME_NOT_QUARTER_HOUR: "Give --at a time that ends in 00, 15, 30 or 45 minutes.",
  SOCIAL_POST_TIME_PAST: "Give --at a later time.",
  SOCIAL_POST_TIME_INVALID: "Give --at a real date and time as YYYY-MM-DDTHH:mm.",
  SOCIAL_POST_TIME_ZONE_INVALID: "Give --time-zone a name such as America/New_York, or leave it out to use the site's time zone.",
  SOCIAL_POST_NOT_CHANGEABLE: `Read its state with ${run("social show <id>")}. Only a post that waits or is approved can be canceled.`,
  SOCIAL_POST_ID_USED: `Look at the post with ${run("social show <id>")}. If it is not this one, leave out --id to submit a new post.`,
  SOCIAL_POST_OPEN_LIMIT: `Wait until a post is sent, or cancel one with ${run("social cancel <id>")}.`,
  SOCIAL_POST_TEXT_EMPTY: "Give the post some text.",
  SOCIAL_POST_TEXT_INVALID: "Remove the NUL characters from the text, and save the file as UTF-8 text.",
  SOCIAL_POST_TEXT_TOO_LONG: "Make the text shorter.",
  SOCIAL_POST_ALT_TEXT_TOO_LONG: "Make --image-alt shorter.",
  SOCIAL_POST_IMAGE_NOT_USABLE: "Run the command again, which uploads the image again if it is gone.",
  SOCIAL_POST_NOT_FOUND: `Find the post's id with ${run("social list")}.`,
  SOCIAL_POST_NOT_SUPPORTED: "Social posts need a Standard site with advanced analytics.",
  SOCIAL_POST_CREDENTIAL_HAS_NO_PERSON: "Set TAPROOT_SITE_KEY to a new site authoring key that a person made, or unset it and run "
    + `${run("login")}.`,
});
