import { CLI_BINARY_NAME } from "../constants.js";
import { MARKETING_KEY_RULE, MARKETING_KINDS, MARKETING_STATES, maximumActive } from "../marketing-contract.js";

export const MARKETING_REFERENCE = Object.freeze({
  title: "Campaigns and placements workspace contract",
  summary: "A site's campaigns and placements are two JSON files under marketing/. 'marketing pull' reads the site's, "
    + "'marketing push' creates, updates, restores and (with --archive) archives to match them, and 'link build' prints "
    + "an address that uses them.",
  usage: `${CLI_BINARY_NAME} marketing pull | ${CLI_BINARY_NAME} marketing push [--archive]`,
  details: Object.freeze([
    "Run 'pull' once first: both verbs need the pulled workspace's manifest, which records what each record looked "
    + "like when this workspace last read it. The site's license must include analytics, and the site must be a Standard site.",
    `A campaign groups links from one push; a placement names the spot a link appears, such as a newsletter footer. `
    + `Both are public keys the site's release admits, so page views carry them: a campaign as utm_campaign, a placement as `
    + `utm_content. ${MARKETING_KINDS.campaigns.file} is { campaigns: [ { key, name, note?, starts_on?, ends_on? } ] }; `
    + `${MARKETING_KINDS.placements.file} is { placements: [ { key, name } ] }. Records are listed by key.`,
    `A key is ${MARKETING_KEY_RULE}. It is public URL text and never changes or returns to use, even after the record is `
    + "archived, because page views already counted under it keep the key. A name (at most "
    + `${MARKETING_KINDS.campaigns.rules.nameMaxLength} characters), a campaign's note (at most ${MARKETING_KINDS.campaigns.rules.noteMaxLength}) `
    + "and its starts_on and ends_on days (YYYY-MM-DD, labels only) are private and can change.",
    `A pull also writes two read-only fields: state (${MARKETING_STATES.join(", ")}) and counted_from, the day the key first `
    + "went live and page views began to count under it. A push ignores both. A record is live once the silent release "
    + "that carries its key has run; until then page views count under the source only.",
    "'marketing push' validates both files and compares every record with the site before the first write. "
    + "A key the file names that the site lacks is created. A record whose labels differ is updated. A key the file "
    + "names that the site has archived is restored (and updated if its labels differ). Nothing else is touched: a "
    + "record the file leaves out stays unless you pass --archive, and --archive archives only records this workspace "
    + "pulled. A changed key is therefore a new record plus, if you want the old one gone, an explicit --archive.",
    "A record that changed on the site since the last pull is refused as marketing.concurrent_modification, a key "
    + "the site has that this workspace never pulled as marketing.pull_required; reconcile with 'marketing pull' and "
    + "retry. Taproot refuses a key outside the grammar, a key already used by an archived record, and a record over "
    + `the quota (${maximumActive("campaigns")} unarchived campaigns, ${maximumActive("placements")} unarchived placements, and a larger cap on archived ones `
    + "together); the refusal is shown as Taproot returns it. Archive one to make room, or restore an archived one.",
    "'marketing pull' reports, per kind, file, total, items ([{ key, state }], at most 200), archived keys (at most 200, "
    + "with archivedTotal and archivedTruncated), canManage and maxActive. 'marketing push' reports, per kind, the keys it "
    + "created, updated, restored, archived, left unchanged, left on the site because the file omits them (unlisted) and found "
    + "on the site but never pulled (unpulled), each list capped at 50 with the true totals in counts and the capped lists "
    + "named in truncated; written is { items, count } across both kinds.",
    "Creating or restoring a key queues a silent production release that starts admitting it; no 'deploy' is needed and "
    + "none is waited for. 'marketing pull' later shows the state. Archiving queues no release: the key stops being admitted from the next one.",
    "The delegation.content capability carries the permissions this needs: site.analytics.view to read and also "
    + "site.pages.publish_any to change, because a new key publishes a release. Platform-wide, an administrator can pause external "
    + "authoring; a push is then refused with the rollout field. A refusal names a missing permission.",
  ]),
  example: Object.freeze({
    campaigns: Object.freeze({
      campaigns: Object.freeze([
        Object.freeze({
          key: "spring-launch",
          name: "Spring launch",
          note: "Newsletter and social push",
          starts_on: "2026-03-01",
          ends_on: "2026-03-31",
        }),
      ]),
    }),
    placements: Object.freeze({
      placements: Object.freeze([Object.freeze({ key: "nl-footer", name: "Newsletter footer" })]),
    }),
    commands: Object.freeze([
      `${CLI_BINARY_NAME} marketing pull`,
      `${CLI_BINARY_NAME} marketing push`,
      `${CLI_BINARY_NAME} link build --path /recipes/spring-salad --source newsletter --campaign spring-launch --placement nl-footer`,
    ]),
  }),
});
