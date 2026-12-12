import { CLI_BINARY_NAME } from "../constants.js";
import { LINK_SOURCES } from "../marketing-contract.js";

export const LINK_REFERENCE = Object.freeze({
  title: "Tracked link builder",
  summary: "'link build' prints one address that counts under a source, and optionally a campaign and a placement. It saves nothing.",
  usage: `${CLI_BINARY_NAME} link build --path <page> --source <key> [--campaign <key>] [--placement <key>] [--domain <host>]`,
  details: Object.freeze([
    "--path is the page on this site, such as /recipes/spring-salad; / or an empty value is the home page. A query or #fragment "
    + "is kept; a full address is accepted only if it is on this site's own host. --source is where the link will be posted: "
    + `${LINK_SOURCES.map((source) => source.key).join(", ")}. The medium (social or email) is set by the source and cannot be chosen. 'reader' is not offered: `
    + "a published page's own share action sets it.",
    "The address is https://<public host><path>?utm_source=<source>&utm_medium=<medium>[&utm_campaign=<campaign>][&utm_content=<placement>]. "
    + "A utm_source, utm_medium, utm_campaign or utm_content already on the path is replaced, never duplicated. Page views carry these values into the site's "
    + "analytics only for campaigns and placements the site admits; anything else is dropped.",
    "The host is the site's public address, read from the signed-in site; a site credential alone cannot read it, so "
    + "pass --domain <host> then. A site with no public address yet has nothing to build a link to.",
    "A campaign or placement is checked first. When the workspace has marketing/campaigns.json or marketing/placements.json "
    + "(from 'marketing pull'), the file is the record of what exists; otherwise the live site is asked. A key it does not "
    + "hold, or one the site has archived, is refused, because it would not be counted. A key that exists but is not live yet is "
    + "allowed, and the result carries a note: 'publishing' while its release runs, 'goes live with your first publish' for a site "
    + "that has not published, or 'not in the current release' after a rollback. Until it is live, page views count under the source only. A note read from a file says it is as of the last marketing pull or push, so run 'marketing pull' for the current state.",
    "The result is { link: { address, host, path, source, medium, campaign?, placement? }, notes? }.",
  ]),
  example: Object.freeze({
    command: `${CLI_BINARY_NAME} link build --path /recipes/spring-salad --source newsletter --campaign spring-launch --placement nl-footer`,
    address: "https://example.com/recipes/spring-salad?utm_source=newsletter&utm_medium=email&utm_campaign=spring-launch&utm_content=nl-footer",
  }),
});
