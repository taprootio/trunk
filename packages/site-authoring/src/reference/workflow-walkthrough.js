import { CLI_BINARY_NAME, PREVIEW_DESIGN_LOOP_NOTE } from "../constants.js";

export const WALKTHROUGH_REFERENCE = Object.freeze({
  title: "Design walkthrough",
  summary: "One pass from selecting a site to promoting a reviewed presentation, with the reference each step relies on.",
  usage: `${CLI_BINARY_NAME} help walkthrough`,
  details: Object.freeze([
    `Run the current release: npm install --global @taprootio/site-authoring, or npx --yes @taprootio/site-authoring@latest <verb>. `
    + "Always name @latest with npx: an unversioned npx reuses whatever it cached, and Taproot accepts only the latest "
    + "release. --version prints what is running; status reports the latest known release as cliRelease.",
    `Select the site: ${CLI_BINARY_NAME} login, then ${CLI_BINARY_NAME} sites and ${CLI_BINARY_NAME} use <site-name-or-id>. `
    + "sites reports each site's kind and authoring surface. A standard site takes every verb. A managed Docs site "
    + "takes presentation only — pull, theme push, footer push, media upload, deploy, status, and health, which "
    + "returns covered: false there — because its pages, "
    + "navigation and redirects come from the Docs artifact; a prebuilt Docs site takes no verb at all.",
    `Pull the baseline: ${CLI_BINARY_NAME} pull writes settings/taproot-styles.json with both schemes' complete effective `
    + "themes (the stored theme resolved over the same defaults every consumer renders) beside brand.json, "
    + "site-header.json and site-publishing-preferences.json. Keep that pull as the baseline you edit; never build "
    + "a theme from memory or from an example. semanticMappings holds only authored pins, listed in explicitMappingTokens "
    + "at the root; a context's pins need no marker. "
    + "site-publishing-preferences.json also carries timeZone, the site's IANA zone (UTC until the owner sets it), "
    + "which decides what \"today\" means for relative form date bounds and the clock a schedule runs on; it is "
    + `read-only in this file, so change it with ${CLI_BINARY_NAME} schedule defaults --time-zone <Zone> and pull again.`,
    "Decorating a site with tinted artwork: https://app.taproot.io/help/guides/decorating-a-site/ "
    + "(local: https://docs.taproot.test/help/guides/decorating-a-site/). After pull and the guide's edits, run "
    + "validate, theme push --dry-run, footer push, theme push, preview page, then deploy --staging and staging review. "
    + "See help artwork, help appearance, help settings, help theme, help footer and help preview.",
    "Set Article end on a Standard site: Design pull --settings-only writes settings/article-end.json. Set "
    + "defaultCtaKey to a reusable CTA key and list rules in priority order. Each rule pairs template (article, recipe, album or place-review) "
    + "with ctaKey and an optional tag slug. Preserve each tagId recorded by pull. The first matching rule wins. Use {} to clear the settings "
    + "or omit the file to preserve them. Review the readable theme push --dry-run diff, then stage publishing preferences. "
    + "Individual pages can set articleEnd: false.",
    "Add defaultBand beside defaultCtaKey or band on an individual rule to wrap that CTA in a full-width Section. "
    + "Use {} for a band with defaults. Omit band on a rule to keep its placement inline, even when the default has a band. "
    + "A band accepts context from both themes, surface, borderBlockStartWidth, and decoration with an owned image. "
    + "Set decoration.image to a workspace media path such as media/graph-paper.png or the pulled {imageId} object. "
    + "Use the same repeat, sizeMode, opacity and tint fields as a placed Section. See help sections.",
    "Edit both schemes: settings.lightTheme and settings.darkTheme are separate documents. Declare anchors, then roles "
    + "(help theme lists the role slots and how anchor references resolve), tune typography per scheme, and keep "
    + "contexts and intents paired across schemes. Set appearance scalars (default scheme, header, logos, favicon) "
    + "in the appearance files: help appearance.",
    "Prepare media locally: PNG, JPEG, GIF and WebP raster files only, addressed relative to the workspace root. Make "
    + "the variants yourself with any image tool (a transparent logo at the highest resolution you have, a square favicon that reads on light and dark browser tabs); there is no "
    + "recolor, crop or SVG upload command. Upload each with media upload, then assign lightLogoId and darkLogoId "
    + "(and brand.faviconId) from the image ids .taproot-site-media.json records for those files, so each scheme carries the artwork that reads on its header. "
    + "Optional lightCompactLogoId and darkCompactLogoId in the same styles file provide alternate artwork when a Fixed header taller than its effective minimum starts shrinking. "
    + "Its visible height follows scroll distance down to the minimum height (1.0 by default) and expands again when scrolling back to the top; "
    + "the compact logo switches at the first actual shrink. Choose logoVariant independently in site-header.json and footerSettings: empty matches the scheme, light or dark forces that surface's effective artwork. Theme push owns those choices; footer push preserves them. validate can warn about a logo on the opposite surface brightness. "
    + "Set headerHeightMultiplier and optional headerMinHeightMultiplier as strings in site-header.json; for example, 3.8 expanded and 1.9 minimum. See help appearance for the range and fallback rules.",
    `See the compiled colors: ${CLI_BINARY_NAME} theme resolve prints, offline, every semantic color Espalier compiles `
    + "from the pair for each scheme and context, whether each is compiled from the roles or pinned, and the contrast "
    + "of every ink-on-surface pair, with a flag for each one under WCAG AA. Run it after each theme edit, in both "
    + "schemes, instead of discovering the result on staging; add --json to branch on it.",
    `Validate offline: ${CLI_BINARY_NAME} validate checks the whole workspace at once — the complete pair, the `
    + "appearance files, the footer, every page, navigation and redirects — against the contracts the site enforces, "
    + "lists every problem in error.problems, and warns when a semanticMappings pin repeats the default on a token "
    + "your roles would have moved (the pin would keep the role from rendering). validate stays offline unless you add "
    + "--site, which also reads the site's image records to report placed images that have no default description. "
    + "Unknown settings in any of the four appearance files fail validation and theme push, including dry runs.",
    `Plan a combined change: when pages, the footer, the theme and navigation all changed, ${CLI_BINARY_NAME} plan `
    + "checks them against the live site and lists the steps in the order they must run, each ready, blocked or "
    + `nothing to do; ${CLI_BINARY_NAME} apply --plan <planHash> runs them through the ordinary push verbs and refuses `
    + "a plan the workspace or the site has moved past. After a failed step, plan again: finished steps read as "
    + "nothing to do.",
    `Push: ${CLI_BINARY_NAME} theme push --dry-run first: it reads the site and lists the JSON paths at which each `
    + "settings file differs from it, and says whether the baseline pull recorded is still current. It previews "
    + "local footer content alongside theme changes. Run footer push --dry-run for the footer draft alone. To apply "
    + "both edits, run footer push first. Then "
    + `${CLI_BINARY_NAME} theme push saves both themes, the appearance scalars, header/footer contexts and logo variants in `
    + "one transaction fenced by that baseline: a concurrent change to any of those fields refuses the whole push "
    + "(theme.concurrent_modification) and nothing is written; keep copies of the edited files, pull, re-apply, "
    + "and push again. A lost response is safe to retry — the site answers applied=false when it already holds "
    + "the change set. footer push owns footer prose, links and imagery.",
    `Review on staging: ${CLI_BINARY_NAME} deploy --staging stages the presentation; it reports no review URL by default `
    + `because the URL is a live credential, so run ${CLI_BINARY_NAME} staging review (or add --handoff to deploy) for `
    + "a single-use handoff in stagingPreview.url (on a managed Docs site too). Open it once, then use the site's "
    + "theme toggle to check both schemes: text, headings, links and hover, actions and focus, the header logos, the "
    + "favicon. When a requested handoff could not be minted, stagingPreview.reason says why and staging review mints "
    + "another (add --path <page> to open it on the page under review). The review session lasts five minutes: "
    + "see 'help preview' for what ends it. A page draft is "
    + "not needed to review a presentation change. To review the design over several rounds first, use the "
    + `no-deploy loop: ${PREVIEW_DESIGN_LOOP_NOTE} `
    + `On a standard site ${CLI_BINARY_NAME} health --staging then reads the staged release's stored Site Health report: `
    + "findings with a fix, newSinceProduction when known. A new affected page makes an image finding new. "
    + "imageIdentityComplete is false when a group cannot be compared. deploy --staging returns the same report "
    + "as siteHealth. Stage again after a fix.",
    `Promote only after review: ${CLI_BINARY_NAME} deploy --production promotes the completed staging deployment. `
    + "Never use production to discover what staging should have shown.",
  ]),
  example: Object.freeze({
    commands: Object.freeze([
      `npx --yes @taprootio/site-authoring@latest login`,
      `${CLI_BINARY_NAME} sites`,
      `${CLI_BINARY_NAME} use "Riverbend Wellness"`,
      `${CLI_BINARY_NAME} pull`,
      `${CLI_BINARY_NAME} media upload media/logo.png media/logo-dark.png media/favicon.png`,
      `${CLI_BINARY_NAME} validate`,
      `${CLI_BINARY_NAME} theme push`,
      `${CLI_BINARY_NAME} deploy --staging`,
      `${CLI_BINARY_NAME} deploy --production`,
    ]),
  }),
});
