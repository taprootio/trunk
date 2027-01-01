import { CLI_BINARY_NAME } from "../constants.js";
import { SOCIAL_POST_REASONS, SOCIAL_POST_REFUSALS, SOCIAL_POST_STATES } from "../social-posts.js";
import { UNATTENDED_RUN } from "./unattended-run.js";
import { TELL_THE_OWNER } from "./workflow-notify.js";

const run = (command) => `${CLI_BINARY_NAME} ${command}`;
const codes = (heading, table) => `${heading}: ${Object.entries(table).map(([code, text]) => `${code}: ${text}`).join(" | ")}`;

export const SOCIAL_REFERENCE = Object.freeze({
  title: "Social posts",
  summary: "Submit and change posts for a social network, which a manager approves: times, images, states and every refusal.",
  usage: run("social submit --network linkedin --at <YYYY-MM-DDTHH:mm> --text <text>"),
  details: Object.freeze([
    "A post goes to the profile that a manager of the site connected in the app. You submit it, a manager approves or "
    + "rejects it in the app, and Taproot sends it at its time. No command approves a post. LinkedIn is the only network now.",
    `Look first: ${run("social status")} shows each network. Submit only when configured is true, state is connected and `
    + "paused is false. dailyLimit is the most posts for one day on the site's clock.",
    `Check, then submit: run ${run("social submit --network linkedin --at 2027-01-06T09:15 --text-file post.txt")} with `
    + "--dry-run, which stores nothing, then without it. --at is on the clock of --time-zone, or of the site when it is left out, "
    + "and its minutes are 00, 15, 30 or 45. sendAt in the result is the scheduled time in UTC. sentAt is the time it was sent, when that is known. warnings says when the clocks change at that time.",
    "Text: the network's own limit applies, and symbols such as ( ) and _ count as two characters. Use --text-file for a "
    + "post with lines. The one line break at the end of the file is dropped.",
    "An image: add --image <file> --image-alt \"<what it shows>\". The command uploads it to the site's library and "
    + "waits until it is processed. A dry run does not upload, so it reports imageChecked: false. When the image was uploaded "
    + "and the post was then refused, error.completedWrites names the image. Running the command again uses the same image.",
    `A link: make a tracked address with ${run("link build --path <page> --source linkedin")}. The source is enough; no `
    + "campaign or placement is needed. With only a site key, add --domain <host>. Put it in the text, or in --link for a card. "
    + "Use a card when the picture, the title and the domain should show. Use a link in the text otherwise.",
    "A link card: add --link <url>. It shows an image, a title and the domain, and the text needs no address. On LinkedIn a "
    + "card and --image are alternatives, so use --link-image for the card's picture. The address is kept exactly as you give it.",
    "What fills the card: for a published page of this site, Taproot fills in the title, the description and the image. The "
    + "image is the page's share image, and then its cover. These values are fixed when you submit, so a later change to the page "
    + "does not alter them. Give --link-title, --link-description, --link-image and --link-image-alt to set your own. An empty "
    + "--link-description or --link-image-alt gives none. An outside address, or a page that is not published yet, needs "
    + "--link-title, and nothing else is filled in.",
    "A post to a page of this site that is not published waits for it up to 6 hours after its time, and then expires.",
    `Change a card: ${run("social update <id>")} takes the same options. A field that you do not name stays while the address `
    + "stays the same. --remove-link-image keeps the card without a picture, and --remove-link removes the card.",
    `The card's image after a lost answer: compare error.recovery.linkImageId with link.imageId in ${run("social show <id>")}. `
    + "When the error names no image, read the post there.",
    "Card warnings: LINK_NO_IMAGE: the card has no image. LINK_IMAGE_SMALL: the image is smaller than 1200 by 627 pixels. "
    + "LINK_IMAGE_SHAPE: a network can crop it, because its width is not about 1.91 times its height. LINK_PAGE_NOT_LIVE: the "
    + "page is not published, so the post is not sent until it is. LINK_FIELD_NOT_SHOWN: the network takes no such field, so the "
    + `post has none. ${run("social status")} shows what each network supports in linkSupport.`,
    `A lost answer to social submit: when the result has error.recovery.postId, run ${run("social show <postId>")} first, because the post may `
    + "be stored. If it is not found, run the same command again with --id <postId>, which never makes two posts.",
    `Later: ${run("social list --state pending_approval")} shows what waits, and ${run("social show <id>")} shows one post `
    + "in full. The commands do not wait for approval, so look again in your next run. "
    + "submittedWithKey is true when a CLI sign-in or a site key was used to submit the post or to change it last.",
    `Change a post: ${run("social update <id> --at 2027-01-07T09:15 --expected-version <version>")} changes only what you name. `
    + "Without --time-zone, --at is on the clock of the time zone that the post already has, not of the site. "
    + "A post can change while it is pending_approval, approved, rejected or expired. It keeps its id. A manager must always approve "
    + "the new version, also when the old one was approved, and the owner gets an email with the whole post. First run it with "
    + "--dry-run, which stores nothing and says what would change and whether the post would lose its approval. A change that "
    + "changes nothing keeps the approval.",
    "Always give --expected-version with the version that social show printed. If another person changed the post since, the command is refused "
    + "and changes nothing, unless the post already has the values that you ask for. When the answer is lost, run the same command again. When you did not give a version and the "
    + `answer is lost, run ${run("social show <id>")} first. If the post has your values, the change is done. If a value differs, `
    + "do not simply repeat the command, because your change may have been stored and then changed again by another person. Read each value "
    + "that differs, decide which one is right, and only then run the command, with the version that social show gives. For an "
    + "image, compare imageId with error.recovery.imageId.",
    "What to do with a post that did not go out: change a rejected post so that it answers rejectionReason. Change an expired post "
    + "to a later time. A canceled post cannot change, so submit a new one. For a failed post, read failureCode first. With "
    + "duplicate, the profile already has the post, so do not submit the same text again. With any other code, do what the list of reasons "
    + "says, and submit a new post only if the owner wants it. Do each of these only if the owner agrees.",
    "To repair a post that is approved, expired or rejected and has profile_changed or key_revoked, ask the owner, then use "
    + "social update with the same id. Do not submit it again. The update must change something, such as the time, because an "
    + "update that changes nothing repairs nothing.",
    `On each run, look for posts that did not go out: run ${run("social list --state <state>")} for failed, unknown, expired and `
    + "approved. A page has five posts, latest send time first, so read every page: while posts.nextPageToken is there, run the "
    + "command again with --page-token and the same --state. Tell the owner about each failed, unknown or expired post that you did "
    + "not report before. A post counts as reported when its siteId, id, state and sendAt are all the same. Tell the owner also "
    + "about each approved post that has a waitReason. Use the words in the lists below. Never submit an unknown post again, because it may be on "
    + "the network.",
    TELL_THE_OWNER,
    UNATTENDED_RUN,
    codes("States", SOCIAL_POST_STATES),
    codes("Reasons, by waitReason or failureCode (words while the post waits / words after it was not sent)", SOCIAL_POST_REASONS),
    codes("Refusals", SOCIAL_POST_REFUSALS),
  ]),
});
