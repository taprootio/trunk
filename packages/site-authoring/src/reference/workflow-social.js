import { CLI_BINARY_NAME } from "../constants.js";
import { SOCIAL_POST_REFUSALS, SOCIAL_POST_STATES } from "../social-posts.js";
import { UNATTENDED_RUN } from "./unattended-run.js";

const run = (command) => `${CLI_BINARY_NAME} ${command}`;
const codes = (heading, table) => `${heading}: ${Object.entries(table).map(([code, text]) => `${code}: ${text}`).join(" | ")}`;

export const SOCIAL_REFERENCE = Object.freeze({
  title: "Social posts",
  summary: "Submit posts to a social network for a manager to approve: times, images, states and every refusal.",
  usage: run("social submit --network linkedin --at <YYYY-MM-DDTHH:mm> --text <text>"),
  details: Object.freeze([
    "A post goes to the profile that a manager of the site connected in the app. You submit it, a manager approves or "
    + "rejects it in the app, and Taproot sends it at its time. No command approves a post. LinkedIn is the only network now.",
    `Look first: ${run("social status")} shows each network. Submit only when configured is true, state is connected and `
    + "paused is false. dailyLimit is the most posts for one day on the site's clock.",
    `Check, then submit: run ${run("social submit --network linkedin --at 2027-01-06T09:15 --text-file post.txt")} with `
    + "--dry-run, which stores nothing, then without it. --at is on the site's clock, or on --time-zone's, and its minutes "
    + "are 00, 15, 30 or 45. sendAt in the result is the scheduled time in UTC. sentAt is the time it was sent, when that is known. warnings says when the clocks change at that time.",
    "Text: the network's own limit applies, and symbols such as ( ) and _ count as two characters. Use --text-file for a "
    + "post with lines. The one line break at the end of the file is dropped.",
    "An image: add --image photo.jpg --image-alt \"What the image shows\". The command uploads it to the site's library and "
    + "waits until it is processed. A dry run does not upload, so it reports imageChecked: false. When the image was uploaded "
    + "and the post was then refused, error.completedWrites names the image. Running the command again uses the same image.",
    `A lost answer: when the result has error.recovery.postId, run ${run("social show <postId>")} first, because the post may `
    + "be stored. If it is not found, run the same command again with --id <postId>, which never makes two posts.",
    `Later: ${run("social list --state pending_approval")} shows what waits, and ${run("social show <id>")} shows one post `
    + "in full. The commands do not wait for approval, so look again in your next run. To change a post, cancel it with "
    + `${run("social cancel <id>")} and submit a new one. Do not submit a rejected post again without a change that answers `
    + "rejectionReason.",
    UNATTENDED_RUN,
    codes("States", SOCIAL_POST_STATES),
    codes("Refusals", SOCIAL_POST_REFUSALS),
  ]),
});
