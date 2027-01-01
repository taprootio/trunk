// What a social post can be and what to do about each refusal (TR01631). The help topic prints these tables.
import { CLI_BINARY_NAME } from "./constants.js";

const run = (command) => `'${CLI_BINARY_NAME} ${command}'`;

/** Each state begins with the word that the app shows for it. */
export const SOCIAL_POST_STATES = Object.freeze({
  pending_approval: "Waiting for approval. A manager approves or rejects it in the app",
  approved: "Scheduled. It waits for its time. If something will stop it, waitReason says what",
  rejected: "Rejected. A manager refused it; rejectionReason can say why",
  canceled: "Canceled. A person or a tool canceled it",
  expired: "Not sent, time passed. waitReason says why. It can still be changed",
  queued: "Sending. Taproot is about to send it",
  sending: "Sending. Taproot is sending it now",
  sent: "Sent. It is on the network",
  failed: "Not sent, send failed. failureCode says why. It cannot be changed",
  unknown: "May have reached LinkedIn. A manager looks and says so in the app. Never submit it again",
});

/**
 * Why a post waits or was not sent, by waitReason or failureCode (TR01657). Each begins with the words that the app shows,
 * which social-post-presentation.ts in the app owns: while the post waits / after it was not sent.
 */
export const SOCIAL_POST_REASONS = Object.freeze({
  network_disabled: "LinkedIn is not available right now / LinkedIn was not available. Taproot switched the network off. Nobody on the site can change it",
  site_not_eligible: "this site's license does not include social posts / this site's license did not include social posts. "
    + "The owner looks at the site's license",
  not_connected: "LinkedIn is not connected / LinkedIn was not connected. A manager connects the same profile in Settings, Connections",
  paused: "sending is paused / sending was paused. A manager resumes sending in Settings, Connections",
  credential_expired: "LinkedIn must be reconnected / LinkedIn had to be reconnected. The connection ends at or before the post's time, or has "
    + "ended. A manager connects the same profile again in Settings, Connections",
  profile_changed: "it was approved for another LinkedIn profile. A post goes only to the profile that was connected when it was submitted "
    + "or last changed. To send it to the profile that is connected now, first ask the owner. Then change something, such as the time, "
    + "with 'social update', and a manager approves it again. A failed post cannot change, so it needs a new post",
  connector_lost_access: "the person who connected LinkedIn can no longer manage it / the person who connected LinkedIn could no longer "
    + "manage it. The owner gives that person the access back, or another manager connects the same profile",
  key_revoked: "the key that submitted or last changed it was revoked. Taproot does not send the post as it is. First ask the owner. Then change something, "
    + "such as the time, with 'social update' and a key that works, and a manager approves it again. A failed post cannot change, so it "
    + "needs a new post",
  not_approved: "it was not approved in time. A manager has to approve a post before its time",
  send_window_passed: "Taproot could not send it within 6 hours of its time",
  link_page_not_live: "the page that the post links to is not published yet / the page that the post links to was not published. "
    + "A post waits up to 6 hours after its time for the page, then expires. Publish the page, or ask the owner to choose a later time "
    + "or another link",
  image_missing: "its image is not in the library any more. Submit the new post with its image file",
  image_rejected: "its image cannot be used on LinkedIn. Use another image",
  upload_failed: "its image could not be prepared or sent",
  credential_unreadable: "LinkedIn must be reconnected. A manager connects the profile again in Settings, Connections",
  credential_rejected: "LinkedIn refused Taproot's access to the profile. A manager connects the profile again in Settings, Connections",
  rejected_by_network: "LinkedIn refused it. Ask the owner to check the cause before submitting a new post",
  duplicate: "the profile already has the same post. Do not submit the same text again",
  not_delivered: "Taproot could not send it",
  not_posted: "a manager marked it as not posted",
});

/** The next step for each refusal, by the API's error field. */
export const SOCIAL_POST_REFUSALS = Object.freeze({
  SOCIAL_POST_NETWORK_UNAVAILABLE: `Run ${run("social status")}, which lists the networks. For 'social submit', check the spelling of --network. `
    + "For 'social update', look at the network that the post has. "
    + "If its network shows configured: false, it is switched off, so do not try again until it shows true.",
  SOCIAL_POST_NOT_CONNECTED: "Ask a manager of the site to connect the profile in the app, in Settings, Connections.",
  SOCIAL_POST_DAILY_LIMIT: "Choose a time on another day on the site's clock, or ask a manager to raise the daily limit in Settings, Connections.",
  SOCIAL_POST_TIME_NOT_QUARTER_HOUR: "Give --at a time that ends in 00, 15, 30 or 45 minutes.",
  SOCIAL_POST_TIME_PAST: "Give --at a later time.",
  SOCIAL_POST_TIME_INVALID: "Give --at a real date and time as YYYY-MM-DDTHH:mm.",
  SOCIAL_POST_TIME_ZONE_INVALID: "Give --time-zone a name such as America/New_York. Without --time-zone, 'social submit' uses the site's time "
    + "zone and 'social update' keeps the post's own.",
  SOCIAL_POST_NOT_CHANGEABLE: `Read its state with ${run("social show <id>")}. A post can be canceled while it waits for approval or is approved. `
    + "It can be changed then too, and when it is rejected or expired.",
  SOCIAL_POST_CHANGED: `Read the post with ${run("social show <id>")}, then decide again. Give the version that it prints with --expected-version.`,
  SOCIAL_POST_ID_USED: `Look at the post with ${run("social show <id>")}. It may have been changed after it was submitted, so do not `
    + "submit it again. Leave out --id only when another post is really wanted.",
  SOCIAL_POST_OPEN_LIMIT: `Wait until a post is sent, or cancel one with ${run("social cancel <id>")}.`,
  SOCIAL_POST_TEXT_EMPTY: "Give the post some text.",
  SOCIAL_POST_TEXT_INVALID: "Remove the NUL characters from the text, and save the file as UTF-8 text.",
  SOCIAL_POST_TEXT_TOO_LONG: "Make the text shorter.",
  SOCIAL_POST_ALT_TEXT_TOO_LONG: "Make --image-alt shorter.",
  SOCIAL_POST_ALT_TEXT_WITHOUT_IMAGE: "Give --image with --image-alt, or leave --image-alt out.",
  SOCIAL_POST_IMAGE_NOT_USABLE: "For 'social submit', give --image with an image that can be used, or leave out both --image and --image-alt. "
    + "For 'social update', give --image with an image that can be used, or --remove-image without --image-alt.",
  SOCIAL_POST_LINK_URL_INVALID: "Give --link a whole address of at most 2048 characters that starts with https:// or http://, "
    + "without spaces, a user name or a backslash.",
  SOCIAL_POST_LINK_TITLE_REQUIRED: "Give --link-title. Taproot fills it in only for a page of this site that is published.",
  SOCIAL_POST_LINK_TITLE_TOO_LONG: "Make --link-title shorter.",
  SOCIAL_POST_LINK_TITLE_INVALID: "Remove the NUL characters from --link-title.",
  SOCIAL_POST_LINK_DESCRIPTION_TOO_LONG: "Make --link-description shorter.",
  SOCIAL_POST_LINK_DESCRIPTION_INVALID: "Remove the NUL characters from --link-description.",
  SOCIAL_POST_LINK_IMAGE_NOT_USABLE: "Give --link-image an image that can be used.",
  SOCIAL_POST_LINK_ALT_TEXT_WITHOUT_IMAGE: "Give --link-image with --link-image-alt, or leave --link-image-alt out.",
  SOCIAL_POST_LINK_ALT_TEXT_TOO_LONG: "Make --link-image-alt shorter.",
  SOCIAL_POST_LINK_ALT_TEXT_INVALID: "Remove the NUL characters from --link-image-alt.",
  SOCIAL_POST_LINK_NOT_SUPPORTED: `Run ${run("social status")}, which shows linkSupport for each network, and leave out what the network `
    + "does not take.",
  SOCIAL_POST_LINK_WITH_IMAGE: "A post on this network cannot have a link card and an image of its own. For 'social submit', leave out "
    + "--image or --link, or give the image with --link-image. For 'social update', add --remove-image to add a card, or --remove-link "
    + "to add an image.",
  SOCIAL_POST_NOT_FOUND: `Find the post's id with ${run("social list")}.`,
  SOCIAL_POST_NOT_SUPPORTED: "Social posts need a Standard site with advanced analytics.",
  SOCIAL_POST_CREDENTIAL_HAS_NO_PERSON: "Set TAPROOT_SITE_KEY to a new site authoring key that a person made, or unset it and run "
    + `${run("login")}.`,
});
