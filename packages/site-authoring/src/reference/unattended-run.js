import { CLI_BINARY_NAME } from "../constants.js";

/** What a tool that runs by itself needs. Both the social and the tasks topics print it (TR01631). */
export const UNATTENDED_RUN = "A run with nobody at the computer: set TAPROOT_SITE_KEY to a site authoring key, because a "
  + "sign-in ends 24 hours after its last use. Run in a directory whose taproot-site.json names the site, such as "
  + '{"configVersion": 1, "siteId": "11111111-1111-4111-8111-111111111111", "authoringSurface": "standard", '
  + '"workspaceDir": "site"} '
  + `('${CLI_BINARY_NAME} use <site>' writes it after a sign-in; with only a key, write the file yourself). Install the latest version before each run with `
  + "npm install --global @taprootio/site-authoring@latest, because a run with a key is not told when the CLI is out of date.";
