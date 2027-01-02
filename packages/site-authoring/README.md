# `@taprootio/site-authoring`

The command-line authoring surface for a Taproot site. `taproot-site` pulls a
site's pages, navigation, and settings into a local workspace, validates what
you author there against the same contracts the published site renders, and
pushes, previews, approves, and deploys the result — for a person at a
terminal or an agent acting on an owner's behalf.

The CLI is deliberately strict where the server is permissive. Taproot stores
a page body as it is sent and renders what it recognizes, so a malformed
document fails silently at render time. Every push therefore validates every
document it will send before sending any of them, and refuses anything the
renderer would drop.

## Availability, as of September 2026

Taproot cannot yet deliver sign-in email to people outside the team, so no
one outside it can create an account or approve a sign-in today. The package
is published ahead of that so it is installed and ready when access opens.
Until then, `help` and `validate` (unless `--site`) work fully offline, and `login` will print
its approval code and URL and then wait for an approval that cannot yet be
given, giving up when the approval window closes (about fifteen minutes) with
`login.timeout`. This note is removed when access opens.

## Install

```bash
npm install --global @taprootio/site-authoring
taproot-site --help
```

Or run the current release without installing it:

```bash
npx --yes @taprootio/site-authoring@latest --version
```

Always name `@latest` with `npx`: an unversioned `npx @taprootio/site-authoring`
reuses whatever copy npx cached, which is how a design pass ran an old release.
`--version` prints what is running; `status` reports the latest known release
as `cliRelease`, and every online verb refuses an outdated CLI (below).

Node 22 or later. The package has one runtime dependency,
`@taprootio/espalier`, pinned to an exact version: the CLI validates themes
against one Espalier theme contract, and a floating range would let an install
resolve a different contract than the CLI was tested against.

## Keeping the CLI current

Taproot accepts only the latest published release of this package. There is no
compatibility window: the contract moves with every release, and a CLI behind
the current one is refused at sign-in, at `sites`/`use` site listing, and at
every online verb that exchanges the sign-in for a site credential, before it
validates or writes anything.
`TAPROOT_SITE_KEY` runs perform no sign-in and no exchange, so they are not
version-gated and their `status` reports `cliRelease.latestKnown: false`; keep
an automation's CLI current yourself.

```bash
npm install -g @taprootio/site-authoring@latest
```

A refusal names the field `CliUpgradeRequired`, classifies as
`refusal: "cli_outdated"`, and carries both versions and that command. Nothing
is wrong with the credential, the request, or the site, and no retry of an
outdated version succeeds. The API puts the versions and remedy in both the
status message and the stable field detail. Legacy 0.2.0 ignores those messages
and prints only `CliUpgradeRequired`; if that is all you see, run the upgrade
command above. If the newer release is only minutes old, npm may not serve it
yet — wait a moment and run the upgrade again.

Each sign-in exchange also reports the CLI version that Taproot was built to
accept; production reports the latest published release. `status` shows it as
`cliRelease`, `whoami` reports what the last exchange recorded (dated with that
exchange), and once a production sign-in has recorded a newer release the
offline verbs — `help`, `validate`, `forms validate`, `theme resolve`, and
`whoami` — refuse with the same message rather than letting an agent keep
authoring against a contract that has moved. With nothing recorded they run, so
a clean machine can still validate a fixture. A sign-in to a local Taproot never
refuses them, because a local build reports the CLI version of whatever branch
it was built from.
`taproot-site --version` and `--help` always answer.

Do not pin this package's version in a script. Every release retires the one
before it, so a pin is a scheduled outage.

**0.4.0 introduces this gate.** From the API deploy that ships with it, every
CLI older than the release that API was built with is refused with
`CliUpgradeRequired`. The release order is: merge to private `main`, then the
npm publish of 0.4.0, then the API deploy — publishing first is what keeps the
upgrade available to anyone the deploy refuses.

## First commands

`taproot-site --help` lists every verb and the configuration contract.
`taproot-site help` is the offline reference family agents read before
authoring: page types, composable design blueprints, components, navigation, media, previews, themes,
appearance, the footer, and the offline fixture contract, each with `--json`
for stable machine-readable output.

```bash
taproot-site help
taproot-site help designs
taproot-site help design professional-portfolio
taproot-site help page free-form
taproot-site help page recipe
taproot-site help component hero-section --json
```

Design help separates three choices that agents should make deliberately:
site purpose, visual language, and interaction intensity. The six blueprints
cover professional portfolios, bold consumer brands, editorial publications,
local services, cultural events, and community directories. Each describes a
content model, representative pages, navigation shape, theme direction,
component recipes, a motion ceiling, media guidance, integration boundaries,
and accessibility cautions. They are composable starting points—not templates
or permission to copy another site's protected assets or trade dress. Use
`--json` when an agent needs the stable recipe structure.

Before pushing appearance, use `taproot-site help appearance` and preview both
schemes. A light logo must remain distinct on the rendered light header and a
dark logo on the rendered dark header at desktop and compact/mobile widths;
transparent canvas pixels do not count as contrast. Supply separate
scheme-specific assets when one visible mark cannot satisfy both surfaces.

`taproot-site help settings` maps every pulled setting to the app control that
shows it, says what it does and where it renders, and names the verb that
writes it (`help appearance` prints the same text beside each writable field,
and the shipped help is the authority if this table drifts). The ones that are
easy to confuse:

| App control                        | Workspace field                                                                                                   | Where it renders                                                                                                              |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Brand > Background image           | `lightTheme` / `darkTheme` `pageBackgroundImage` (with `pageBackgroundImageOpacity`)                              | One layer across the page box behind the content; the opaque header and footer cover it, so it shows behind the main content. |
| Brand > Advanced settings          | `lightCanvasImageId` / `darkCanvasImageId` in `taproot-styles.json` (with the two `...CanvasImageOpacity` fields) | Only the empty side margins of a page. A standard site has them only beside a page sheet (`pageSheetMaxWidth`).               |
| Brand > Brand images > Header logo | `lightLogoId` / `darkLogoId`                                                                                      | The header brand and the enabled footer's inherited logo. Each footer scheme may override it with `logoId`.                   |
| Brand > Brand images > Favicon     | `brand.json` `faviconId`                                                                                          | The icon set in every page's head and `/favicon.ico`.                                                                         |

The canvas image tiles at its natural pixel size from the top-left and sets no
size, repeat or position. The page background image tiles the same way unless
the theme sets `pageBackgroundImageSize` (for example `12rem`), and it may blend
with the page color through `pageBackgroundImageBlendMode` (`multiply`,
`screen`, `overlay` or `soft-light`). Set both in a theme file or in the app's
Advanced settings: omit a key to clear it (an empty string is refused). The app's
Background image control keeps them when it saves.

`taproot-site validate` checks the pulled workspace `taproot-site.json` names,
with no credential, no network, and no write: every page source (metadata,
Markdown conversion, media references, content vocabulary, section contexts),
page paths and templates against the pages the pull recorded, navigation,
redirects, forms, and the complete theme, appearance, header, brand, and
footer. Navigation to a generated page (a section or folder page) resolves
against the pages the pull recorded. It reports every problem at once in
`error.problems`, each with its file, code, and field, instead of one per run.
Warnings never refuse: `linkWarnings` names a link whose address is only
`http(s)://` plus its own text (`content.link_autolinked`, left by older editor
autolinking), and `pages push` reports the same for the pages it sends.

Footer regions have individual widths: `brandSpan` is 1–3, a link column's
`span` and `asideSpan` are 1–2, and `brandSize` is `standard` or `large`.
Omitted spans are 1; omitted or empty size is `standard`. `brandSize` changes
only brand text. `logoScale` independently sets logo size as a string from
`"1.0"` through `"5.0"` in 0.1 steps. Empty and `"1"` normalize to `"1.0"`;
whitespace, exponents, numeric JSON values and extra decimal places are refused.
Old absent or null scales migrate to `"1.5"` for Large text and `"1.0"`
otherwise; pull and footer push write the explicit value, so later text-size
edits do not change the logo. Each scheme's `logoId` accepts a site-owned PNG
or WebP; empty inherits that scheme's site logo independently. `logoUrl` is
read-only metadata and stays out of workspace requests. There is no total
track limit. Set `logoBox` to `natural` to fit constrained artwork dimensions;
`fixed` keeps the scaled image height, including spare space. Missing, null or
empty means `fixed`. Positioning the brand at Top moves spare space below the
artwork; natural mode removes the unused envelope without cropping alpha padding.

`alignment` sets whole-footer defaults. `brandAlignment`, `asideAlignment` and
each link column's `alignment` override individual regions. Each is a sparse
object with optional `wide`, `wrapped` (Brand row) and `stacked` layouts, whose
`horizontal` and `vertical` choices are `start`, `center` or `end`. Logical
start/end follow writing direction. `textAlign` also accepts `auto` and `justify`.
`bottomAlignment` uses the same layouts with only `horizontal` and `textAlign`.
For each axis, the active layout tries the region then whole-footer choice,
then repeats toward wider layouts. Empty or omitted axes inherit; null or empty
profiles disappear on pull. Explicit `start` stays authored intent. Text `auto`
follows current horizontal placement and resets inherited justification.
Justification affects prose with a normal last line; headings, brand text,
menus and CTA labels follow horizontal placement. Save only authored choices,
for example `"alignment": { "stacked": { "horizontal": "center" } }`.

`validate` and `footer push` estimate `footer.word_breaks` at five widths:
Desktop, Small desktop, Tablet, Phone and Small phone (320px). They show at most
12 footer warnings, with the true count and any remainder. Generated default-font
metrics, type scale and gaps are assumed; custom fonts or scale may differ.
Supported whitespace, hyphen and zero-width breaks are estimated, with bounded
contextual shaping; fragments containing Han, Kana or Thai are skipped.
A logo replaces the brand words, so only a footer without one is checked for
them.
Warnings allow the push. Managed Docs workspaces get the same check; deployment
checks cover Standard sites. Footer overrides count as logos even without
a site logo.

With a logo, `brandText` is the logo's alternative text and is not printed.
Without one it is printed, and with neither there is no brand link.

`validate` also runs the site checks that need nothing but the workspace, from
the same rule catalogue the editor and the site-health page read. `findings`
lists each one as a rule id (`link.page_missing`, a link to a page the workspace
does not have), a severity, the file, and the value found (and a `detail` for
some); a warning never refuses. For a free-form page the rules also read its headings,
images and links the way the publisher does: `seo.h1_missing` when no `#` heading,
banner title or hero title is the page's `<h1>`; `seo.h1_demoted` when a `#` heading
or a hero title publishes as an `<h2>` because the banner's overlay text, a hero title
or an earlier `#` heading already is the `<h1>` (`detail` says which);
`seo.heading_renumbered` and `seo.heading_before_title` for
headings published at another level; and `a11y.link_text_empty`. Image-default
completeness (`a11y.image_default_missing`) needs the site's own image records,
so plain `validate` lists it in `siteChecks.skipped` (with `seo.share_image_shape`,
which needs image sizes), with `siteChecks.imageCheckReason`
(`not_requested`, or `directory_argument` for a directory). `validate --site` reads
those records and reports each undescribed image the workspace places in
`imageFindings` (`total`, `items`, `truncated`), with its affected pages and the exact
`media images describe` command for its fix, and the placed ids that are not in the
site's library (deleted, another site's, or owned media such as a copied video poster)
in `notInSiteLibrary`; `siteChecks.imageCheckReason` says `read_failed` or
`read_partly_failed` when the read did not complete. After staging, the stored
deployment report (`health --staging`) is the authority, using frozen image defaults.
Compact form findings (`form.compact_unavailable`) identify `workspace` or
`catalog` evidence in `detail`. If the evidence is unavailable,
`siteChecks.formCompactCheckReason` carries `form_definition_unavailable` and
a message.
Without `--describe-missing-images`, placement alt strings and decorative choices never fill a
missing reusable default: alt text only suggests the text for the command. Besides `media images describe` and the
app, `pages push --describe-missing-images` is the only path that fills one, and only when
the selected custom or unset placements agree on a single text; no other push or validate
path infers a default from placement alt. Known author-entered metadata receives missing, short and
long title/description advice, plus `seo.description_matches_title` when the description
repeats its title. The writing guidance is 15–70 characters for titles and 50–160 for
descriptions, counted as Unicode characters after outer trimming. These suggestions
never require padding or truncation and never refuse a save, push or deploy.
Generated custom values are checked locally. Generated defaults, home-page settings
and unknown fields defer to deployment in `siteChecks.deferredToDeployment`.
`siteChecks.checkedInEditor` names rules only the page editor evaluates, such as a selected cover. `siteChecks.checkedBySite` names the rules that need the site's own
records, such as referenced images and forms: `status` reads the stored deployment
report under `siteHealth` without scanning current drafts or compiling a new report;
`siteChecks.checkedAtDeploy` names the ones only a deploy applies. A redirect source the site would refuse also names its rule in
`error.problems[].rule`.

`taproot-site validate <fixture-directory>` checks a complete offline fixture
the same way: a directory laid out like a
pulled workspace — `pages/`, `nav.json`, `redirects.json`, and the four
`settings/` documents —
whose `manifest.fixture.json` binds deterministic page, resource, image, and
settings identities under a versioned `fixture` block. It proves structure,
page content and theme contexts, navigation references, the complete theme,
appearance, header, brand, and footer, and fixture-local image identities. It
does not prove authorization, site ownership, concurrency, server round trips,
or rendering; a real pull and an authorized preview do that.

The package ships one, so `validate` is runnable the moment the install
finishes. `taproot-site help fixture` states the manifest contract and prints
the shipped fixture's absolute path along with the exact command to validate
it:

```bash
taproot-site help fixture
taproot-site validate "$(npm root --global)/@taprootio/site-authoring/examples/riverbend-wellness"
```

The fixture is a fictional wellness studio — `example.test` hostnames, a
reserved `555-01xx` telephone number, an invented street and town — with two
free-form pages and one each of the article, recipe, album and place-review
templates, a three-item navigation tree, all four settings documents, and a
`.taproot-site-media.json` that maps its one media path to a fixture image id.
Nothing in it describes a real business. Copy the directory somewhere writable
before you edit it; `validate` never writes to the fixture it reads.

## Authorize

Sign in once. `login` starts a device-style authorization: it prints an
eight-character code and the approval URL on the Taproot origin it is
configured to talk to, and waits while an owner enters that code in a browser
already signed in to Taproot. Typing the code — rather than following a
prefilled link — is what proves the person approving can see the terminal
that asked, so the URL never carries the code and the page accepts none.

```bash
taproot-site login
taproot-site sites
taproot-site use "My Site"
taproot-site whoami
```

The issued sign-in is stored outside any repository at
`$XDG_CONFIG_HOME/taproot-site/credentials.json` (falling back to
`~/.config/taproot-site/`), directory `0700` and file `0600`, one per Taproot
origin. It authorizes nothing on any site. It can do exactly two things: list
the account's authorable sites, and exchange itself for a short-lived site
credential, which every authoring command mints for itself and holds only in
memory. Exchanged credentials expire within the hour and carry only the
capabilities the command needs — a content push never holds deploy. The
sign-in expires 24 hours after its last successful exchange, and never past
any expiry the approving owner chose.

`sites` lists every standard and Docs site on the account with the authoring
verbs each accepts; `use <name or id>` records the choice as `siteId` in
`taproot-site.json`, together with the site's `authoringSurface`, creating
the file in the current directory when there is none. `whoami` answers from
local state alone: which Taproot, which account, which site and surface, what
the last exchange granted, and when the sign-in expires.

Which verbs apply depends on the site:

- A **standard** site takes every verb.
- A **managed Docs** site (`docs-presentation`) takes design and theming only:
  `pull` snapshots its four settings documents, `theme push`, `footer push`,
  and `media upload` author them, and `deploy` stages and promotes them.
  Its pages, navigation, and redirects come from the Docs artifact, so
  `pages push`, `nav push`, the `redirects`, `forms` and `marketing` verbs, `link build`,
  `approve`, and the `preview` verbs refuse with `surface.presentation_only` before any request.
- A **prebuilt Docs** site (`none`) serves its artifact unchanged and takes no
  verb; each refuses with `surface.none`.

The recorded surface is a convenience, not the authority: Taproot re-resolves
it on every write. After a Docs site becomes prebuilt, its sign-in exchange
answers Not found like any site the account can no longer author, and the
CLI adds a hint to run `use` again because the recording says the site was
authorable before.

`logout` discards only the stored account sign-in locally. Separately stored
site legal draft grants remain; select each site and use
`taproot-site --legal-drafts logout` to discard its grant. Logout revokes nothing; the
credential stays valid until an owner revokes it under Account → Settings →
API keys. The secret itself is never displayed, logged, or placed in any
result: credentials are named by id and display prefix only.

### `TAPROOT_SITE_KEY` overrides the sign-in

CI and non-interactive agents authenticate with a site-scoped site authoring
key issued under Account → Settings → API keys and supplied only through the
environment:

```bash
export TAPROOT_SITE_KEY='the one-time displayed site authoring key'
taproot-site status
```

When the variable is set it wins outright and the exchange is skipped, so
logging in on a machine never changes what existing automation does. Presence
is authoritative: an empty or malformed value is refused as `auth.key_invalid`
rather than falling through to a stored sign-in and running the command as a
different identity. There is no flag and no configuration field for either
credential, and no second environment variable.

## Configuration

Commands that act on a site read `taproot-site.json`, discovered by walking
upward from the current directory through a bounded number of parents.
Exactly one must be found: none is `config.not_found`, more than one is
`config.ambiguous`, and `--config <path>` placed before the verb selects one
explicitly and bypasses discovery. `login`, `logout`, `sites`, `use`,
`whoami`, `env`, and `changelog` need no configuration and no site. `help` and
`changelog` accept `--config <path>` before or after them and ignore it, so a
wrapper that always passes it can use one form; another offline verb that
reads no configuration still refuses it.

```json
{
  "configVersion": 1,
  "siteId": "11111111-1111-4111-8111-111111111111",
  "authoringSurface": "standard",
  "workspaceDir": "site"
}
```

| Field              | Rule                                                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `configVersion`    | Must be `1`.                                                                                                                                                                                      |
| `siteId`           | Optional. The canonical lowercase UUID of the site the next command writes to. `use` writes it; a present but malformed value is refused.                                                         |
| `authoringSurface` | Optional. `standard`, `docs-presentation`, or `none`: the verbs the site accepts, as `use` recorded them. A present but unknown value is refused; Taproot re-resolves the surface on every write. |
| `workspaceDir`     | Required. A relative POSIX path beneath the configuration directory that `pull` writes into. Every existing segment must be a real directory.                                                     |

The file is a small, closed JSON object. Unknown fields, duplicate keys, links
in the path, and unsupported versions are refused before any credential is
attached to a request. `apiBaseUrl` is not a field and is refused by name:
which Taproot the CLI talks to is a property of the machine, not the project.

### Which Taproot the CLI talks to

```bash
taproot-site env               # report
taproot-site env local         # https://app.taproot.test/api
taproot-site env production    # https://app.taproot.io/api, the default
```

The choice is remembered per machine in `settings.json` beside the
credential, because it has to be known before any `taproot-site.json` exists.
Only a reviewed origin set is accepted: `app.taproot.io`, `app.taproot.test`
for a local Tilt stack, or an explicit loopback host such as
`http://localhost:8080/api` for development. Taproot is not a self-hostable
distribution, and every other host is refused before a bearer can be built.
Sign-ins are stored per origin, so switching away and back finds the one that
was already there.

## Resolve a local design

Discover editions, adjustments, and choices in the bundled Field Guide catalogue.

```bash
taproot-site design list
```

The Field Guide includes the Pacific Northwest and Sonoran editions. Its font
credits and licences are in the installed package under `catalogue/notices/`.
To use another version 1 seed, pass `--catalogue ./design/seed.json` to both
`design list` and `design resolve`.

Create `baseline.json` with `seedId`, `editionId`, and the complete `presentation`.
For an unmodified starting point, copy the selected edition's presentation from
the seed. This example uses the Pacific Northwest edition from a global npm
install.

```bash
node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const [file, editionId] = process.argv.slice(1);
  const seed = JSON.parse(readFileSync(file, "utf8"));
  const edition = seed.editions.find(entry => entry.id === editionId);
  if (!edition) throw new Error("Choose an edition ID from the catalogue.");
  console.log(JSON.stringify({ seedId: seed.id, editionId, presentation: edition.presentation }, null, 2));
' "$(npm root -g)/@taprootio/site-authoring/catalogue/seed.json" pacific-northwest > ./baseline.json
```

Save one of these objects as `operation.json`, substituting IDs from discovery.
An edition operation selects a complete starting point.

```json
{ "kind": "edition", "editionId": "sonoran" }
```

A choice operation applies a named adjustment in the baseline edition.
Optional `protectedPaths` prevent changes to the listed fields or their
descendants. This example protects the dark heading font, so the resolver refuses a choice that changes it.

```json
{
  "kind": "choice",
  "adjustmentId": "type-pairing",
  "choiceId": "book",
  "protectedPaths": ["dark.fontHeadings"]
}
```

A reset restores only the paths that the named adjustment writes, using values
from the baseline edition.

```json
{ "kind": "reset", "adjustmentId": "density" }
```

```bash
taproot-site design resolve --baseline ./baseline.json --operation ./operation.json
```

Both commands print JSON to stdout and run without credentials, a version check,
or a network connection. List returns the seed and edition briefs and the
available choices. Resolve returns detached before and after snapshots and the
changed presentation paths in design order. Invalid inputs or proposals return
field diagnostics with a nonzero exit code. The commands leave the files and
`GITHUB_OUTPUT` untouched.

Generic font families need no inventory. For named fonts, place a version 1
`source-manifest.json` next to the seed. Each entry in `fonts` supplies the
`family`, `weight` string, `style` (`normal` or `italic`), relative `file` for
a WOFF2 font, and relative `notice` path when a notice is required. Use
`null` for a font or raster with no required notice. The companion also
contains a `rasters` object keyed by file ID. The CLI checks its paths
without opening the raster files. Keep all resource paths beneath the seed
directory and use forward slashes.

## Design walkthrough

`taproot-site help walkthrough` is the self-contained version of this pass;
each step names the reference it relies on.

1. **Select a supported site.** `login`, then `sites` and
   `use <site-name-or-id>`. A standard site takes every verb; a managed Docs
   site takes presentation only (`pull`, `theme push`, `footer push`,
   `media upload`, `deploy`, `status`, and `health`, which answers
   `covered: false` there) because its pages, navigation and redirects come
   from the Docs artifact; a prebuilt Docs site takes no verb.
2. **Pull and keep the baseline.** `pull` writes both schemes' complete
   effective themes, the appearance files and the footer. Edit that pull;
   never build a theme from memory or an example.
3. **Edit both schemes and the appearance.** `help theme` lists every field,
   the role slots, how anchor references resolve and what wins when a pin and
   a role disagree. `help theme <component>` lists one group's properties; a
   name that is no group falls back to the properties whose name contains it
   (`help theme esp-heading` finds the heading glow, in `esp-root`), and
   `help theme --find <text>` also searches every description.
   `help appearance` covers the default scheme, header, logos and favicon;
   `help fonts` lists the font families, by category, that the font fields can
   name, with each family's weights. An unset weight is 700 for headings, brand
   and menu and 400 for body and monospace, so a family without that face is
   refused (`theme.font_weight_unavailable`) until the slot's own weight field
   names a face it has: for a single-face family that is its one weight
   (`normal` for 400).
4. **Prepare media locally.** Raster files only (PNG, JPEG, GIF, WebP),
   relative to the workspace root; make the transparent logo at the highest
   resolution you have (one file, not a 1x and `@2x` pair: the platform
   generates the sizes), a dark-scheme logo when needed and a square favicon
   with your own tools, upload them with `media upload`, then assign
   `lightLogoId`, `darkLogoId` and `brand.faviconId` from the returned ids. There
   is no recolor, crop or SVG upload command.
5. **Validate, preview, then push.** `validate` checks the whole workspace offline
   (`validate --site` also reads the site's image records, to report placed images with
   no default description);
   `theme resolve` prints, also offline, the colors Espalier compiles from the
   theme for each scheme and context with the contrast of every ink-on-surface
   pair and a flag for each one under WCAG AA (add `--json` for the stable
   result, `--scheme` and `--context` to narrow it, `--site` for the site's
   stored theme);
   `theme push --dry-run` reads the site and lists the JSON paths at which
   each settings file differs from it, and whether the baseline `pull`
   recorded is still current; `theme push` saves both themes, the appearance
   scalars, header/footer contexts and logo variants in one transaction fenced by
   that baseline. A concurrent change to any of those fields refuses the
   whole push (`theme.concurrent_modification`) and nothing is written: keep
   copies of the edited files, pull, re-apply, push again. A lost response is
   safe to retry: the save is recorded as pending before it is sent, running
   `theme push` again with the same files replays it under its original
   baseline, and the site answers `applied: false` when it already holds the
   change set. `pull` reads the four settings documents and the revision
   from one snapshot. `footer push` saves only content and retains local presentation
   edits for the next `theme push`; it does not advance over unseen presentation edits.
   Set `site-header.context` and `footerSettings.context` to a context declared
   by both themes, or remove the key to follow the page colors. The five footer
   color fields are retired; `help appearance` gives the color-to-context recipe.
   Each surface's `logoVariant` is empty to match the color scheme, `light` for
   light-background artwork, or `dark` for dark-background artwork. `validate`
   reports an advisory brightness mismatch when another variant can fix it;
   inspect the artwork in both schemes on staging. Unknown image dimensions
   retain conservative footer-fit estimates.

   On Standard sites, `taproot-site pull --settings-only` uses Design access to
   refresh presentation files while keeping any existing content inventory.
   Edit `settings/reusable-blocks.json`, then run `taproot-site theme push --dry-run`
   to review the changes. An absent file preserves definitions. An empty
   `blocks` array requests to clear them, subject to the site's removal checks.
   Run `taproot-site help settings` for the source schema.

   Use `taproot-site pages blocks pull` with Content access in a workspace
   already bound to the site. It refreshes form and reusable placement choices
   in `.taproot-site-manifest.json`.

6. **Review on staging in both schemes.** `staging review` (or
   `deploy --staging --handoff`) returns a single-use handoff in
   `stagingPreview.url`, on a managed Docs site too; open it once and use the
   site's theme toggle; the review session lasts five minutes (see
   [How long a staging review lasts](#staging-verification-and-deployment-evidence)).
   On a Standard site `deploy --staging` first waits until
   staging serves the new release (see `stagingServed`). No page draft is
   needed; `preview page` renders one draft and is a different tool.
7. **Promote only after review.** `deploy --production`.

## The authoring loop

```bash
taproot-site pull
# edit site/pages/about.md
taproot-site validate --site
taproot-site pages push about
taproot-site preview page about
taproot-site approve about
taproot-site deploy --staging
taproot-site health --staging
taproot-site deploy --production
```

A bare `deploy --staging` stages the site's whole default selection, which can include
approved work unrelated to the page you changed, and `status` reports only counts and
readiness. After a page-scoped `pages push <path>` and `approve <path>`, open the site's
Deployments page and check the selected pages, settings groups and navigation. Run the
bare command only when that whole selection is wanted; otherwise stage from the
Deployments page's selective controls. The `pages meta set` and path-scoped `approve`
results and progress say the same in `nextStep`, and `help pages` carries it as
`changeSequence`. A legal page is the exception, because `approve` refuses it: its
sequence is `--legal-drafts pages push <path>`, then approve and publish it in the app.

After `deploy --staging`, `health --staging` reads the Site Health warnings the
staged release stored, and `deploy --staging` returns the same report as
`siteHealth`. Fix every warning marked `newSinceProduction: true` and review
any image findings whose comparison is incomplete before handing the release
over. The report belongs to a release, so a fix appears after another
`deploy --staging` (and `approve`, for a page edit). See
[Site Health from the CLI in 0.37.0](#site-health-from-the-cli-in-0370).

`pull` snapshots pages, navigation, redirects, and settings into the
workspace: `pages/`, `nav.json`, `redirects.json`, `settings/`, `media/`, and
two dot-prefixed manifests that carry site binding and page identity between
commands. Every page path
has exactly one authoritative source — `pages/<name>.md` in the documented
Markdown subset with `title`, `path`, and `description` front matter, or
`pages/<name>.pm.json` as a ProseMirror document — and pull never writes a
generated `.pm.json` beside a tracked `.md`. For a page tracked as Markdown
the site's own document is kept as internal state under
`.taproot-site-state/`, which is never a page source and never pushed; leave it out of version control. A tracked
Markdown page conflicts, with a `pages.pull_conflict` refusal before anything under
`pages/` changes and both recovery paths named, when the site moved: its stored-state
revision moved, or its display date moved for a page type that has one. A `.pm.json`
page is refreshed when the site moved, and conflicts only when it also has unpushed
local edits (its body, or its title, path, description or author in the manifest). The
revision covers the stored body, title, path, short description, cover image and share image. For
an authored page (Markdown or ProseMirror), approve, staging and production
publication never move it; a legal page's version stamp is written at publication and
does move it; a place review's effective category is applied only to the release, so
a category override does not move it. The `Differs at:` paths of a refusal explain it
and never decide it (an empty list can mean a change to the title, path, description,
cover image or display date).
Pull before creating a new JSON source. Once a new page is declared with a
file, title or path but has no server page ID, pull keeps such a pending entry and its file as they are and
lists it as `keptPendingPages`; save it with `pages push` (a legal page needs
`taproot-site login --legal-drafts`, then `taproot-site --legal-drafts pages push`).
Pull refuses instead, changing nothing, when the file is missing or is not a
page source, a page on the site holds the same path, another page's tracked
source is the same file, or the page list was truncated. It also refuses an untracked legal or unreadable JSON source
that would be replaced by a new remote page.

Pages are not only free-form. A source chooses its template with `template:` in
its front matter — `article`, `recipe`, `album` or `place-review`; free-form is
the default — and `pull` writes the other four as a `.pm.json` wrapper
(`{ "template", "displayDate", "displayAuthor", "articleEnd", "coverImageId", "shareImageId", "structuredData", "data" }`) that `pages push`
sends back unchanged. Typed pages also carry `displayDate` (so an import keeps
its original publication date), `displayAuthor`, `articleEnd` (below) and
`coverImage`, which must be an image the page itself uses. Place it in the body
too to avoid `pages.cover_image_unused`. A page's template is fixed when
it is created: a source for another template is refused with
`pages.template_immutable`. `taproot-site help page <type>` gives each
template's fields and one worked example. Pull includes structured legal pages and their
bodies as `.pm.json` with the usual Content read permission. Create and update
legal drafts in JSON only; Markdown conversion is not supported. The document
key, role and path are immutable, and publication assigns the version, effective
date and superseded version. See `taproot-site help page legal` for the fields.

Select a standard site and run `taproot-site login --legal-drafts`; the owner
reviews and approves a site-specific grant in the app, valid for at most 24
hours. Ordinary account login stays separate. Use the global option before the
verb, for example `taproot-site --legal-drafts pages push`,
`taproot-site --legal-drafts plan`, or `taproot-site --legal-drafts apply`.
It also selects the grant for `pull`, although ordinary Content access can read
legal pages. Changed or new legal drafts require this grant before writes begin;
unchanged legal pages do not block ordinary work. `TAPROOT_SITE_KEY` still takes
precedence, and legal writes with an unclassified environment override are
refused: unset it and use the explicit site login. Saving a draft does not
approve it. Legal approval, deletion and deployment remain in the app. A bare
`taproot-site approve` skips legal drafts and stages other tracked drafts; explicitly
naming a legal page refuses the whole selection.
A privacy policy or other legal page that names Taproot should link the first
mention to <https://www.taproot.io>; `help page free-form` and `help page legal`
give a sample sentence.

A structured page prints its title as the page's `<h1>`, so its body starts at
`##`. A free-form page renders no automatic heading, so open its Markdown with
a `# Page title` line: the first level-1 heading becomes the `<h1>`. A
`hero-section` with a title, or a leading `image-banner` with overlay text,
claims the `<h1>` first, so do not also write a `#` line on a page with a
titled hero. A later `#` heading is rendered as an `<h2>`, never a second
`<h1>`, and the other headings are renumbered so none skips a level. The
Markdown subset accepts levels 1 to 4.

A `.pm.json` page's title, path, description and author live in the workspace
manifest rather than the file. `pages meta set <path> --title <text>
--description <text>` changes the title or description there (a Markdown page
keeps them in its front matter; `--author` is described under _Page authors_); `pull` keeps that edit until `pages push`
sends it, and a site edit to the same page conflicts only while that edit is unpushed
(`pages.pull_conflict`; see the pull rule above). A
description over 160 characters is a warning (`descriptionWarnings`), because
search results cut it off; over 1000 is refused with
`pages.description_too_long`, by the CLI and by Taproot.

The optional [`structuredData` field](#structured-data) describes the page to
search engines. In front matter it takes one line of inline JSON. In a
`.pm.json` page it is a top-level JSON object in the source file.

#### Columns inside a section

Free-form pages can put two or three editable regions side by side inside a
section. The regions stack in source order when the section is too narrow.
`taproot-site help page free-form` describes the JSON vocabulary and limits.

```markdown
:::section {}
:::columns {"ratio":"40-60"}
:::column {}

## Start a conversation

Tell us about your project.
:::endcolumn
:::column {}
Your ordinary blocks or form component go here.
:::endcolumn
:::endcolumns
:::
```

The default is two equal columns; omit default `count` and `ratio`. Set
`count` to `3` for three equal regions. Two columns also accept `40-60` and
`60-40`. Each `:::column {}` needs at least one ordinary flow block. Layouts
belong directly in sections and cannot nest. Headers and closers must be
unindented, standalone lines; close each region and layout before closing the
section. Code fences keep marker text literal. Prefix a marker with a backslash
to write it as prose. Existing Markdown parsing budgets still apply across all
regions.

JSON uses `columns` with `column` children, and preserves component, image and
form references. `pull` writes JSON; Markdown conversion remains one way. The
existing 1 MiB response limit and 2 MiB workspace input limit remain in force:
a large hydrated page can be refused by the CLI even when it is valid on the
server. A refused response does not partially replace workspace files.

## Scheduled publishing

A schedule publishes one version of an authored page on a Standard site at a time
on the site's clock. The site must have been published once, and legal pages are
scheduled in the app. Scheduling needs Content and Deployments access.

```bash
taproot-site schedule list                      # time zone, default time, scheduled pages
taproot-site schedule defaults --time-zone America/Los_Angeles --time 08:00   # Design access
taproot-site approve news/launch --publish-at 2027-01-05T09:00   # approve a draft and schedule it
taproot-site preview page news/launch --approved
taproot-site schedule set news/launch --at 2027-01-06 --dry-run
taproot-site schedule set news/launch --at 2027-01-06 --expected-version <versionToken>
taproot-site schedule cancel news/launch
```

Each named page gets its own result in `pages.items`, and the exit code is 1 when
any page is refused. A scheduled page is left out of every other release. A dry
run returns `versionToken`, and `--expected-version` refuses any other version.

To change what publishes, push the edit. That cancels the schedule and unapproves
the version it held; a live version stays. Then run `approve <page> --publish-at
<time>`. A push that changes nothing keeps the schedule, and a push is refused
while the page is publishing. `pages push` reports each canceled schedule with its
old time, and `--dry-run` and `plan` say so first. `approve`, `deploy --staging` and
`status` list these pages until they are approved or scheduled again. `approve`
with no pages leaves them as drafts; naming one approves it. To change
member access, cancel the schedule, change it, then schedule the page again.

`publishAt` (`YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`) in Markdown front matter, a typed
`.pm.json`, or `pages meta set --publish-at` for a free-form `.pm.json` page is the
page's requested time. `pages push` saves it when the file newly declares it and
never schedules; `pull` returns it. `approve`, `deploy --staging` and `status`
name pages whose future `publishAt` is not scheduled. `help schedule` lists every
refusal, hold reason and warning code with its next step.

## Social posts

A tool or a person submits or changes a post, a manager of the site approves it in the app,
and Taproot sends it to the connected profile at its time. LinkedIn is the only
network now. Social posts need a Standard site with advanced analytics. No
command approves a post.

```bash
taproot-site social status                      # is a profile connected, and is the network switched on
taproot-site social submit --network linkedin --at 2027-01-06T09:15 --text-file post.txt --dry-run
taproot-site social submit --network linkedin --at 2027-01-06T09:15 --text-file post.txt \
  --image photo.jpg --image-alt "What the image shows"
taproot-site social list --state pending_approval
taproot-site social show <id>
taproot-site social update <id> --at 2027-01-07T09:15 --expected-version <version>
taproot-site social cancel <id>
```

`--at` is a time at 00, 15, 30 or 45 minutes, on the clock of `--time-zone`. Without
`--time-zone`, `social submit` uses the site's time zone, and `social update` uses the
time zone that the post already has. The result has the post's `id`, the scheduled time in UTC (`sendAt`) and
`warnings`. A dry run stores nothing and uploads nothing, so with an image it
reports `imageChecked: false`.

`social update` changes only what you name: `--text` or `--text-file`, `--at`,
`--time-zone`, `--image`, `--image-alt` or `--remove-image`. A post can change while it
waits for approval, is approved, is rejected or is expired. It keeps its id, and a
manager must approve the new version. A change that changes nothing keeps the
approval. The result has `post`, `previous`, `changed`, `removesApproval` and
`warnings`. Always give `--expected-version` with the `version` that `social show`
printed. The command then never overwrites a change that you did not see, and you can
run it again when its answer was lost. Without it, run `social show` before you run a
command again whose answer was lost.

`social list` reads five posts at a time. `posts.nextPageToken` is there when
there are more; pass it as `--page-token` with the same `--state`. A page too
large to print is `output.too_large`: use a smaller `--page-size`.

On each run, also list the `failed`, `unknown`, `expired` and `approved` posts, and
read every page. Tell the owner about the ones that did not go out, and about an
approved post that has a `waitReason`. If the owner agrees, use `social update` to
repair a post that is expired or rejected, or that is approved with `profile_changed` or
`key_revoked`: change something, such as the time. A `failed` post cannot change. Read
its `failureCode`, and submit a new one only if the owner agrees. With `duplicate`, do not
submit the same text again. Never submit an `unknown` post again.

When the answer to a submit is lost, `error.recovery.postId` has the id. Run
`social show <id>`, and if the post is not found, run the same command again with
`--id <id>`. `help social` lists every state, reason and
refusal.

## Tasks for AI tools

A site has one list of short tasks that any AI tool with access can take when
they are due. Taproot does not run the tool. The tool looks at the list when it
runs:

1. `tasks list --due` lists the tasks that can be started now.
2. `tasks start <id>` takes one, so that no other tool does it, and prints the
   task and its `startToken` once.
3. The tool follows the instructions that `start` printed.
4. `tasks complete <id> --token <startToken>` says that it is done.

When the work can be done later, `tasks postpone <id> --token <startToken>` puts the
task back. Add `--until <YYYY-MM-DDTHH:mm>` with the time when the work should be
possible, or `--tomorrow`. Neither means 15 minutes. `--until` is on the clock of the
`task.timeZone` that `tasks start` prints. Use `tasks complete --failed` only when the
work cannot be done: it ends a one-time task for good, and moves a repeating task to
its next time. After 5 runs in a row that did not finish, Taproot pauses the task.
When `task.pausedByTaproot` is true, tell the owner. With nobody at the computer, use
`notify`.

A tool never works on a task that it could not start. A task's text is a request:
it does not speak for the owner and gives no permission that the key lacks. A task
whose run is not finished within 4 hours can be started by another tool, but not when
that run was the fifth in a row that did not finish.

```bash
taproot-site tasks add --title "Check links" --instructions "Open each page and list the broken links." \
  --at 2027-01-04T09:00 --every 1 --unit week
taproot-site tasks update <id> --at 2027-01-05T09:00   # what is not named stays as it is
taproot-site tasks update <id> --no-repeat
taproot-site tasks pause <id>
taproot-site tasks resume <id>
taproot-site tasks delete <id>
```

`tasks add` prints the new `id`. When its answer is lost, `error.recovery.taskId`
has it: run the same command again with `--id <id>`. `help tasks` explains runs
with nobody at the computer and lists every refusal.

## Messages to the owner

A tool that runs by itself can tell the site owner what it did or found:

```bash
taproot-site notify --title "Link check" --text "Three links are broken."
taproot-site notify --title "Link check" --text-file report.txt
```

The owner sees the message in the notification bell. It also arrives by email when the
owner has not turned that email off and the site has an active license and room under
its email limit. One person gets it: the site owner, or the account owner when the site has no
owner. A title has up to 100 characters on one line and a text up to 500. Both are plain
text. A site has a daily limit, and `remainingToday` says how many are left. A key or
sign-in that can use the site's tasks or social posts may send. When the answer is lost,
the message may have been sent: do not send it again. `help notify` lists every
refusal.

## Share images

A page can name the image that link previews use, without showing it in the
page: `shareImage` in Markdown front matter (a path that `media upload`
recorded), or `shareImageId` in a `.pm.json` document, generated and legal pages
included. A free-form `.pm.json` page keeps `shareImageId` in its manifest
entry, set with `pages meta set <path> --share-image <imageId>`. An empty value
clears it, and leaving it out keeps the site's. The image must be in the site's
library, or `plan` stops and the save is refused. `pages push`, its dry run and
`validate --site` warn (`seo.share_image_shape`) when it is smaller than
1200 × 627 or far from 1.91:1; `pages push` lists it in
`siteHealthPrecheck.shareImageFindings` and `validate --site` in
`shareImageFindings`.

## Page authors

The CLI creates pages without credit unless you set `author` or
`displayAuthor`. `pages push` lists the pages it created without credit in
`pages.authorless`. Use `author:` to credit a page in either of these ways.

- Name a **site author** by handle, such as `jane-doe`. Handles use lowercase
  letters, digits and single hyphens, have at most 64 characters and are fixed
  when the author is created. The site author supplies the name, link and
  image for the byline and the page's structured data.
- Name a **site member who can create pages** by email address. The member
  becomes the page owner. Their site author supplies the default byline.
  Taproot creates that author from the member's name when the site first needs it.

`authors list` lists site authors, including those linked to members, and gives
eligible members' email addresses. It warns about display names that match
after trimming and ignoring case and gives the matching handles in
`duplicateDisplayNames`. It refreshes `authors.json`, as does `pull`.
`authors add jane-doe --name "Jane Doe" [--email jane@example.com]` creates an
added author. Use this for a pen name or to credit someone separately. Taproot
keeps `--email` private so the person can be linked to an account later.
`--link-page <path>` links the byline to a page on the site, named by the path
`pull` recorded in `.taproot-site-manifest.json` (`/` for the home page) or by
its `resourceId`;
`--link-url <address>` links it to an absolute `http` or `https` address. A
byline links to one place, so passing both is refused (`authors.link_conflict`).
`--image <media path or image id>` shows an image from the site's media library
beside the byline; a path is resolved through `.taproot-site-media.json`, as a
`coverImage` is. A page or media path the workspace does not record is refused
before any request (`authors.link_page_unknown`, `authors.image_unknown`).

`--same-as <url>` lists a profile of the person elsewhere (LinkedIn, GitHub);
repeat it for each, up to 10 `https` addresses to plain domain names and 2048
bytes in all, kept in the order given. Search engines use them to recognize the
author, so every page credited to the author that keeps its Person publishes
them as that Person's `sameAs`. Invalid or blank addresses and lists that exceed
the limits are refused before any request (`authors.same_as_invalid`). Taproot
keeps each address once.

`authors set <handle>` changes an author's `--name`, `--email`, link, image or
profile links and sends only the options passed, so everything else keeps its
stored value. `--same-as` replaces the whole list. `--no-link`, `--no-image`,
`--no-email` and `--no-same-as` remove the link, the image, the private address
and the profile links. With no option it is refused (`authors.set_empty`), as
are options that contradict each other (`authors.link_conflict`,
`authors.image_conflict`, `authors.email_conflict`,
`authors.same_as_conflict`), and a handle the site does
not have is `authors.handle_unknown`. Changing the name, link, image or profile
links of an author who appears on published pages queues one production
deployment, so the
verb asks a signed-in credential for the deployments capability as well as
content, and a caller who may not deploy is refused
(`authors.deployment_refused`), as is a change while a deployment is running.

In the app, a signed-in site owner can open **People**, choose **Authors** and
use **Use as my byline** on an added author. Future saves that select the
owner's default use this author. Each existing page keeps its saved credit.
`authors delete <handle>` deletes an unlinked, unused author and refreshes
`authors.json`. A member link is refused with `authors.author_linked`. A credit
on a draft, approved or published page or in a retained release is refused with
`authors.author_in_use`. Archived page versions do not block the delete. They
lose the credit, so that delete also needs permission to edit every page. The
one exception is a deleted page that shows the author instead of the person who
wrote it. It is refused with the same code, so that person's name stays hidden. Restore the page, choose another display author, delete the page again
and retry. The app has the same action on **People**, **Authors**.
A handle outside the site's list is `authors.handle_unknown`.

Adding a handle the site already has under the same name succeeds and reports
`existing: true`, so a script can repeat itself. The name is always compared; a
link, image or `--same-as` list is compared only when its option was passed, so
repeating an import script after someone added a link still succeeds. A name,
link, image or profile list that differs is refused (`authors.handle_taken`) and
points at `authors set`.
`authors.json` holds the members' email addresses, so keep it out of a public
repository; it also records each site author's `linkPageResourceId`, `linkUrl`
and `imageId` when they have one and their `sameAs` list (an empty array when
none), and is a read-only copy of the site that `pull` and the `authors` verbs
refresh. The `authors list` result leaves the `sameAs` lists out (two hundred
of them would not fit its 64 KiB bound) and says to read them in `authors.json`;
the listing response and `authors.json` may be up to 8 MiB.

A page names its author with `author: jane-doe` in its front matter (any
template), or, for a `.pm.json` page, `pages meta set <path> --author jane-doe`.
Only the CLI assigns authors, and only to a page that has none; people editing
in the app are never asked to name one. `authors.json` is as old as the last
`pull` or `authors list`, so a name missing from it is not proof the person does
not exist. `validate` and `pages meta set` run offline: they refuse text that
is neither a handle nor an address (`pages.author_invalid`) and otherwise only
warn (`pages.author_unverified`, in `authorWarnings`) about a name `authors.json`
lacks. `pages push` and `plan` settle it online: on a miss they read the site's
current list once (`pages push` rewrites `authors.json` with it) and refuse
(`pages.author_unknown`) only a name the site really lacks. A member who cannot
create pages is `pages.author_unknown` as well, with the same wording.

Article, album, recipe and place-review pages use `displayAuthor` to choose
the site author shown on the byline. Set `displayAuthor: jane-doe` in front
matter or `"displayAuthor": "jane-doe"` in the `.pm.json` document. Use a handle
from `authors list`. The value `none` is a handle like any other. A member's
email address is refused with `pages.display_author_invalid`. To publish under
a pen name, choose a separate added author before first publishing.

On create, omitting `displayAuthor` and setting `displayAuthor: ""` both use
the owner's linked site author when the owner is a current member. On update,
omission keeps a saved selection and uses the owner's default if there is
none. An explicit `displayAuthor: ""` asks for the owner's current default
again. If there is no current member owner, the empty value clears the
selection. Existing credit assigned with `author: <handle>` supplies the
byline when the page has no selected display author. A bare
`displayAuthor:` line is refused (`pages.display_author_invalid`).

Each saved page reports its resolved `bylineResolution` in the push result.
It gives the `handle`, whether the save `usedMemberFallback`, and whether it
`created` the linked author. Progress shows that handle and how it was chosen.
When a save creates a linked author, the push refreshes `authors.json`.
A dry run previews page writes without creating authors or changing links.

A handle missing from `authors.json` triggers an offline warning
(`pages.display_author_unverified`). `pages push` and `plan` refresh the site's
list once and refuse an unknown handle (`pages.display_author_unknown`).
`pull` records the saved `displayAuthor` handle, whether it is the member's
generated handle or the handle of a chosen author. It refreshes an unedited
`.pm.json` document and preserves a Markdown source. A push that would overwrite
a display author changed on the site since the last pull is refused with
`pages.push_conflict`. A place review with a display author raises no
missing-reviewer warning, and a page credited only through `displayAuthor`
stays out of `pages.authorless`.

A free-form page can name a `displayAuthor` too, with the same value rules. It
has no byline, so nothing changes on the page: while the page keeps its Person,
the person becomes the author in the page's structured data (JSON-LD), with
their link and image and any `sameAs` profile links. Because a free-form
`.pm.json` document is the bare ProseMirror body, the value is page metadata like `author`: a Markdown source
declares `displayAuthor` in its front matter, and a `.pm.json` page keeps it in
its manifest entry, set with `pages meta set <path> --display-author <handle>`
(`""` uses the current member owner's author or clears the display-author selection).
A root `displayAuthor` in a free-form `.pm.json` document is
refused (`pages.document_shape`), and `pages meta set --display-author` on any
other page is refused (`pages.meta_free_form_only`). `pull` writes the site's
value into the manifest entry (a Markdown source is never rewritten) and a push
that would overwrite a value that changed on the site since the last pull is
refused with `pages.push_conflict`; a pull refused over a free-form page names
each metadata value the site changed.

`structuredDataPerson` (article, album, recipe, place-review and free-form
pages) says whether the page's structured data describes an author at all.
A new page with an author includes the Person unless it says `false`; a page
with no author has no Person to include. On an existing page,
leaving the key out keeps the page's current setting, so removing
`structuredDataPerson: false` does not bring the Person back: write `true` to
restore it. A place review that omits the Person is described to search engines as an
article (its visible page does not change) and raises no missing-reviewer
warning. Typed pages carry it in front matter or the `.pm.json` document.
A free-form page carries it like `displayAuthor`, in its front
matter or its manifest entry (`pages meta set <path> --structured-data-person
true|false`). Only the words `true` and `false` are accepted
(`pages.structured_data_person_invalid`). A generated or legal `.pm.json`
document refuses it (`pages.document_shape`): generated pages never emit a
Person and legal pages never do. It is reconciled like `displayAuthor`: `pull`
writes `structuredDataPerson: false` for a page that omits the Person, and a
stale value is refused with `pages.push_conflict`.

On a Standard site, set `articleEnd: false` in an article, recipe, album or
place review to omit the site's article-end call to action. Use `true` or omit
the field to follow the site's rules. Markdown front matter and the `.pm.json`
wrapper accept only booleans (`pages.article_end_invalid`). Before changing an
existing page's preference, pull its current revision. A stale baseline is
refused with `pages.push_conflict`. A site that is not a Standard site refuses
the field with `pages.article_end_unsupported`.

The CLI only fills a page that has no author: a page that already has a
different one is refused (`pages.author_conflict`), by the CLI from what the
last pull recorded and by Taproot, and naming the author a page already has
changes nothing. The refusal says how to settle it: for a `.pm.json` page,
`pages meta set <path> --author <the site's author>` matches the site, and
`pages meta set <path> --author ""` drops an author that was never sent (it
never asks the site to remove one, and is refused once the site holds an
author); for a Markdown page, fix the `author:` line. `pull` keeps a pending
author the site now disagrees with and says so. The author is recorded on the
page's manifest entry (`author`, and `baseline.author` for what the site
held), so a re-push never resends it. The site names a page's author in
listings only while that person can still be named: a former member's page, or
a member who can no longer create pages, reports none, and a push that names
someone else on it is refused as a conflict.

Pages Taproot generates from the site's content — the published archive, a
folder — are update-only sources. `pull` writes each as
`pages/<name>.pm.json` with `"template": "generated"`: `data` holds what the
page is (`kind`, which you leave as pulled) and the four things
that are yours to author: `customTitle`, `breadcrumbTitle`,
`customDescription` and `introductionBody`. An empty string means "use the
generated default"; the description then falls back to the introduction's first
paragraph, else the system default. The manifest keeps the title and description
the site reports, for reference. `pages meta set <path> --title/--description`
edits `customTitle` and `customDescription` in the source (an empty value
clears it), and `pages push` sends the page back as an unapproved draft. The
title and description the site stores are derived from `customTitle`,
`customDescription` and `introductionBody`, so what a push sends for them is
ignored. A push refuses to create a generated page (`pages.generated_create`),
move one (`pages.generated_move`) or change its kind or identity
(`pages.generated_identity`, also when the manifest has no record of what the
file was pulled as: run `pull`); there is no Markdown form
(`pages.generated_markdown`). A generated page you did not edit never blocks a
push of the whole workspace, even when Taproot changed it since the pull. If the
site no longer has the page (its folder is gone, or Taproot retired its kind),
a whole-workspace push reports the file under `pages.staleGeneratedSources` and
sends nothing for it, and `pull` says so; delete the file. Naming that path in
`pages push <page-path>` is refused with `pages.generated_create`. A folder index
lives while a page is listed in its folder, as a draft, approved or published.
When approving a move leaves none there, an index with no live version (never
published, or already retired) is deleted, if the approver may delete any page,
and the next `pull` reports its source as gone. While no page is listed in
a folder, an approved edit of its index is left out of `deploy`, `status` and the
page estimate, and a published index is retired by the promotion that publishes
the move. An index the navigation links to is kept and marked unavailable: remove
the link, unapprove the index on the site's Pages page (the CLI cannot
unapprove), then save any page to delete it. A description over 160 characters is warned about,
since search results cut it off, and one over 1000 is refused.

A folder index also takes `cardContext`, the name of a theme context both themes
declare (`pages meta set <folder> --card-context <name>`; an empty name clears it).
The cards of the pages listed in that folder and its subfolders use that context's
colors; an empty one inherits the nearest parent folder that names colors, then the
site's `listingCardContext`. `pull` writes the saved `cardContext` into every generated
source (`""` when the page names none), and a source that never named it is sent without it, so the site keeps the
colors it holds. Only a folder may name one (`pages.meta_page_readonly`,
`pages.document_shape`), `pages push` and `pages meta set` refuse an undeclared name
(`settings.context_unknown`, listing the contexts both themes declare), and `theme push` refuses dropping a context a folder
in the workspace still names (`theme.context_in_use`; `theme resolve` counts them as
`usedBy.folders`).

`pages push [page-path...]` validates and sends the selected pages, or every
workspace page when none is named; the homepage is addressed as `/`. Every
selected page is checked before anything is sent, and a refusal lists every
problem in `error.problems`. `pages push --dry-run` runs the same checks
against the live site, lists which pages would be created, updated, or left
unchanged, and sends nothing. It fails
closed with `pages.push_conflict` when a page's stored-state revision has
moved since this workspace last reconciled with it, naming both revisions;
`pull` first, or push after a refused pull has shown you the site's version.

`pages delete <page-path> [--dry-run]` deletes one tracked page and removes its
source file and manifest entry, so the next
`pull` or whole-workspace push does not bring it back. It runs the same
revision fence as `pages push` first (`pages.push_conflict`, nothing deleted),
and refuses a page that navigation, the footer or a form's after-submit page
still uses (`pages.delete_referenced`, naming each use): remove those first,
then delete. A redirect that lands on the page is listed in `redirectsToPage`
and does not stop the delete; links from other pages are checked afterwards by
`validate` (`link.page_missing`). A page the live site serves is not taken off
it by the delete: the site stages the removal (`effect: removalStaged`) and the
page stays live until a deployment promotes it, so run `deploy --staging`,
review the staging site, then `deploy`. A page never published is removed
outright. The home page, 404, generated, legal and integration-managed pages
are refused. `--dry-run` runs every check and sends nothing. A page the site
already deleted or staged for removal (an interrupted run) is only cleaned from
the workspace and reports `effect: alreadyDeleted` or `alreadyRemovalStaged`.
`effect` is the answer: `deleted` is true only when the page is gone from the site
now, so a staged removal reports `deleted: false` and `removalStaged: true`. A
staged removal can be undone only in the app, with Keep page on the Pages list.

`places search <name and city>` asks Google Places for the place a review
names and reports predictions with a session token; `places select
<googlePlaceId> <sessionToken>` records the match as a Taproot place and
reports the `placeId` a place review's front matter needs. An article or an
album can name its place the same way with `place:`. `places category set
<placeId> <category>` changes the category this site shows for a place.

`plan` checks the whole workspace against the live site — pages, the media
they reference and the images the settings name, the footer and the pages it
links, the theme, navigation — and orders what is left
to send: media upload, pages push, footer push (theme push refuses unsaved
footer content), theme push, nav push, each marked ready, blocked, or nothing
to do. Navigation is also checked against the revision `pull` recorded: a tree that moved is a blocked
step (`nav.concurrent_modification`), and an unchanged tree under a stale revision is listed ready with
`settlesLostPush` so `apply` settles a push whose answer was lost. It writes nothing and reports a `planHash`. `apply --plan <planHash>`
plans again, refuses with `apply.plan_stale` if the workspace or the site
moved, and otherwise runs the steps through the ordinary push verbs. While
they run, a workspace file read differently from the plan (or not read by it)
stops the step before it writes, naming the file, and so does a page revision
or the site's navigation that moved. Steps are
not atomic together: a failure reports in `error.completedWrites` which steps
completed, which failed, and which did not run, and the next `plan` shows
finished steps as nothing to do. Redirects, forms, approval, and deployment
stay separate commands.
Image defaults belong to the reusable image. Use the selected site's ordinary
library, without rewriting page bodies:

```bash
taproot-site media images list --missing-description --page-size 25 --json
taproot-site media images get <image-id> --json
taproot-site media images describe <image-id> --description 'A red bird on a branch.' --expected-revision 0 --if-missing --json
taproot-site media images describe <image-id> --clear --expected-revision 1 --json
```

List returns one page in `images.items`, `images.totalImages` for the filtered
library, and `images.nextPageToken`; pass a nonempty cursor unchanged with
`--page-token` to continue. `--page-size` accepts 1–100. Filtering happens on the
server before pagination, and reads make no per-image requests. If a page's
text and previews exceed the output bound, repeat the same cursor with a smaller
page size. No rows are silently omitted. Zero matches is a successful empty list.

Each image exposes `imageId`, `uploadedName`, nullable `defaultDescription`,
`descriptionRevision`, dimensions, processing state, `previewUrl` and
`responsivePreviewUrls`. Revisions are decimal strings so JavaScript cannot
round an int64 value; pass them unchanged as `--expected-revision`. Preview URLs
are validated HTTPS addresses for inspection, may expire, and stay out of
`GITHUB_OUTPUT`. No image metadata is written to a workspace file by these verbs.

Describe requires exactly one of `--description` and `--clear`. The server trims
outer whitespace, turns empty/whitespace input into null, and rejects text longer
than 1000 Unicode scalar values without truncation. Unicode and newlines are
preserved in JSON. `--if-missing` is checked atomically at the write and cannot
clear a default. A stale revision reports `media.image_description_conflict`; an
existing default under the condition reports `media.image_description_exists`.
Both exit 1 and leave the stored text alone. Read the current image, reconcile,
and use its revision for a new intentional save; mutations never retry
automatically. Invalid input exits 2. Permission and credential refusals keep the
ordinary API error codes. Every verb requires `site.media.manage`, and images
from another site, profile/account scope, or an installation remain inaccessible.

Defaults apply to inherited usages after the next selected deployment. Current
public output and in-flight releases retain their frozen text; custom overrides,
decorative choices and unrelated album captions remain independent. Missing
means the image's default is absent, even when a placement has contextual text.
These commands populate no production content automatically. `help media` has
the full read/write contract.

`media upload [path...]` uploads raster files and records each one in
`.taproot-site-media.json`; Markdown then names an image by its path (such as
`media/photo.webp`) everywhere an image goes, from body images to component and
section image fields. MP4, MOV, and WebM files are uploaded as videos. Taproot does not
encode: the command reads each file with mediabunny, rewrites an H.264 and AAC
file that is not an MP4 with its index first as one (copying the tracks, never
re-encoding), declares its codecs, and prints the server's one-line refusal as
it came for anything it will not accept (a non-H.264 or non-AAC file, one over
the license's upload cap). A video is ready when its upload confirms; the CLI sets no poster (Node has no video decoder), so
choose one on the Videos page, where an upload made there gets one automatically, and set its
title and caption there too: the poster, caption and shape are the video's own and show wherever
it is placed. The command reports its `videoId`, title, caption and file name for a `video`
component (`help component video`), and
`pages push` refuses a page that places a video the site does not have. `nav.json` and the footer
document leave defaults out (no empty `externalUrl` or `children` on a navigation item, no `bold: false`
on a footer text run); `pull`, `nav push` and `footer push` all write that form and accept either, so a
pull after a push shows only changes you made. `nav push` is fenced by the navigation revision `pull` recorded
(`navigation.revision` in the manifest): a tree edited in the app since is refused with `nav.concurrent_modification`
and nothing is written, and a manifest without a revision is refused with `nav.pull_required`; keep a copy of
`nav.json`, run `pull`, re-apply the edits and push again. `nav push`, `theme push`, and `footer push` replace the whole
navigation tree, the complete light/dark theme pair with its appearance
settings, and the closed footer document. `pull` writes each scheme's
complete effective theme — the stored theme resolved over the same defaults
every consumer renders — so a fresh workspace validates as pulled, and it
keeps only authored `semanticMappings` pins (listed in
`explicitMappingTokens` at the root; a pin inside a context needs no marker)
because a pinned token shadows its role. Contrast and status-color warnings
name the nearest passing value the CLI found and checked.
`theme push` — and `theme push --dry-run`, which writes nothing — also runs
Espalier's fit report over the root and every context in both schemes and
prints each lint as a warning, such as a filled action that renders the
opposite way round from its swatches; a lint never stops the push.
`redirects pull` writes the site's
redirect map to `redirects.json` with a baseline, and `redirects push`
validates the file offline and replaces the whole map; `help redirects`
states the entry shape (`path`, `kind` redirect or gone, `target`, `status`
defaulting to 301), the normalization rule, and every refusal.

`forms pull` writes each live form to `forms/<key>.json` and records the
version it read; `forms push` validates every file, refuses a form the site
changed since (`forms.concurrent_modification`) and creates or updates the
rest, appending a version when the definition changed. `forms validate` checks
the files offline against the shared field schema with no credential. Both
verbs write one canonical key order, so a pulled file pushed back is unchanged.
Submissions are never pulled. `help forms` states the file shape and every
refusal, and placing a form on a page is the free-form `form`
component.

`definition.submitters` limits who can send a form: signed-in visitors, or
members of the site. Leave it out for a form anyone can send.

The optional top-level `notify_owner` boolean opts a form into hourly,
counts-only owner email. New forms default to false; omitting it on an
existing form preserves the site's preference. It is independent of the sink
and takes effect without publishing or a new form version. Delivery requires
Taproot's rollout and email provider readiness; opt-in does not enable either
or backfill earlier submissions. The CLI never pulls visitor answers.

### Campaigns, placements and tracked links

A campaign groups the links of one push, and a placement names the spot a
link appears, such as a newsletter footer. Both are bounded sets of public
keys the site's release admits, so a page view that carries a matching
`utm_campaign` or `utm_content` is counted under it. Each is one JSON file:
`marketing/campaigns.json` is `{ campaigns: [{ key, name, note?, starts_on?,
ends_on? }] }` and `marketing/placements.json` is `{ placements: [{ key, name
}] }`.

```bash
taproot-site marketing pull          # write both files, with a baseline
# edit marketing/campaigns.json and marketing/placements.json
taproot-site marketing push          # create, update and restore
taproot-site marketing push --archive  # also archive what the files leave out
taproot-site link build --path /recipes/spring-salad --source newsletter \
  --campaign spring-launch --placement nl-footer
```

`marketing pull` replaces both files with the site's live records, each with
the read-only `state` (live, publishing, goes_live_with_first_publish,
not_in_current_release) and `counted_from`, the day its key first went live.
Archived records are listed and not written. `marketing push` validates both
files, compares every record with the site, and then creates a key the site
lacks, updates the labels of an existing key, and restores an archived key a
file names. A key is public URL text and never changes or returns to use, so a
changed key is a new record; the old one is archived only when you pass
`--archive`, and only if this workspace pulled it. A record that changed on the
site since the pull is refused (`marketing.concurrent_modification`), as is a
key the site has that this workspace never pulled (`marketing.pull_required`).
Quota and key refusals are shown as Taproot words them. Like `forms push`, it
has no plan step: it reads the site, refuses a stale baseline, and writes.
Creating or restoring a key queues the silent release that starts counting it;
nothing is deployed or waited for.

`link build` prints one address and saves nothing. It uses the Marketing link
builder's own rules, compiled from the app: the source decides the medium
(`reader` is not offered), a `utm_source`, `utm_medium`, `utm_campaign` or `utm_content` already on the path is replaced (other `utm_` pairs are kept), and a
campaign or placement is checked against `marketing/*.json` when the workspace
has them, and otherwise against the live site. A key that is not live yet is
allowed, with a note that page views count under the source only until it is
(a note read from a file is as of the last `marketing pull` or push).
The host is the signed-in site's public address; pass `--domain <host>` when
only a site credential is available. The `delegation.content` capability
carries what these verbs need (`site.analytics.view`, plus the publish
permission to change anything); `whoami` reports whether the last exchange
held it. `help marketing` and `help link` state the contracts.

`preview page <page-path-or-id>` renders one persisted draft behind the
staging gate and mints a browser handoff URL, reported only in the final JSON
result. **Each handoff is single-use.** Opening the URL consumes it; a reused,
shared, or bookmarked preview URL answers `Not found`, which is the handoff
being spent rather than the preview being broken. Run `preview page` again
for another. Several previews of the same site can stay open in one browser
profile, because each snapshot sets its own cookie; when the stored cap is
reached, eviction takes the oldest snapshot of the page being previewed first, then
the oldest the same authority holds on the site, and `evictedPreviews` in the result
names what it took. The
result's `stagingHost` is the private staging address the link opens on.
Taproot derives it from the site ID as `<siteId>.ontaproot.io` in production
and `<siteId>.ontaproot.test` locally. `status` also reports the address in
`stagingHosting.url` for authors with Deployments permission. The handoff
expires two minutes after it is minted.
`preview revoke <page-id> <snapshot-id>` releases a preview early. It
addresses the snapshot, so it still works after `approve` has consumed the
draft; revoking an already revoked snapshot succeeds again, and an unknown or
cleaned-up snapshot answers `preview.not_found`.

`approve [page-path...]` publishes drafts into the approved candidate pool.
It stages; nothing reaches an audience until `deploy --staging` publishes the
candidate and `deploy --production` promotes that completed staging
deployment. `status` reports the platform authoring switch, the CLI release,
deployments, readiness, image processing, and site health under Content
permission. Compare the `deployment.id` returned by `deploy --staging` with
`status`'s `stagingHosting.currentAcknowledgedStagingDeploymentId` to identify
which release staging acknowledged. `stagingHosting.stagingPointerPending`
reports an update awaiting acknowledgement. The deploy result's `stagingServed`
reports edge delivery. `siteHealth` reads the last successful production deployment's stored
report, and `stagedSiteHealth` summarizes the staged release's (its status, counts,
deployment and check time, or `available: false` with the reason, or `covered: false`
on a managed Docs site); `health` has the findings and their fixes. `siteHealth`
includes the deployment and output identities, input hash, checked time,
rule version, coverage, assessed page count and status. Unpublished edits are
outside that report. Page findings identify the rule, severity, page and value;
image findings group each missing default description with its affected pages.
Known reports include `covered: true`, `errors`, `warnings`, `pages` and `findings`.
Only a complete report with zero findings establishes that the assessed candidate
has no warnings. Missing, unsupported and incomplete assessments are explicit.
Output is bounded to 100 page findings, with an explicit `findingsTruncated` flag, and
image findings are bounded by size with `imageFindingsTruncated`.
Preview URLs appear only in normal output and are omitted from GitHub output.
A denied, malformed or failed production read fails `status` instead of implying a clean site;
a failed staged read is reported as unavailable.

### The visit report

`analytics summary` reads how a site is doing in a period and changes nothing.
It needs a Standard site and the `delegation.content` capability, and no pulled
workspace.

```bash
taproot-site analytics summary                    # the last 30 completed days
taproot-site analytics summary --month 2026-11    # one completed month
taproot-site analytics summary --from 2026-11-10 --to 2026-11-24 --json
```

The change names the dates it uses: `+22.8% from October 1 to 31, 2026 (2,004 page
views)`. One whole calendar month is compared with the calendar month before it.
Any other period is compared with the same number of days just before it.

It prints page views, the 10 top pages, the 10 top sources with their channel, the
10 top countries, devices and daily visitors. Days are UTC, and today is never
included. Page views is every counted view and not a number of people. Daily
visitors is an estimate for an average day. A figure that is estimated,
unavailable or covers part of the period says so, and an unavailable figure is
never shown as zero.

Direct/unknown is a page view whose source Taproot does not know. Tagged link,
source not known is a page view from a link with a tag that does not name a source
Taproot can report. Internal navigation is a page view that came from another page
of the site. Shares is a page view from a link tagged for
sharing: `utm_medium=share`, or `utm_source=reader` for a link that a reader shared.
Source unspecified is a page view from a link that names its channel but no source
Taproot can report.

Use it for a monthly report to the site's owner, or to choose what to write next
from the pages and sources that already bring visitors. Devices, daily visitors
and the change from the period before need advanced analytics. A Root site gets
the rest, and keeps up to 30 days. The report prints as text; add `--json` for the
machine-readable result. For the text of a privacy policy, use
`legal facts`, which says what analytics collects.

## Output contract

Human progress goes to stderr and `--quiet` silences it (except for `login`,
whose approval code and URL exist only as progress). While a deployment is
awaited, a terminal shows one in-place line (spinner, phase, elapsed time) that
starts a new line only when the phase changes; a pipe or CI log never receives
control characters, only one line per phase change plus a heartbeat at most
every 60 seconds.

[Local design commands](#resolve-a-local-design) print `{ ok: true, value }` on
success and `{ ok: false, diagnostics }` on failure. Regular authoring responses
use schema version `1`. Each run prints one JSON object with `ok`, the CLI name
and version, the verb, and the verb's own result on success. Failures include a
stable `error.code` with an optional `field`, `status`, and classified `refusal`.
Exit codes are
`0` success, `1` failure, and `2` usage fault. The six refusal classes an
automation should branch on are `cli_outdated` (this package is behind the
latest published release, which is the only one Taproot accepts; upgrade it,
and see "Keeping the CLI current"), `platform_paused` (external authoring is
paused; retry later), `credential_rejected` (stop and re-issue),
`capability_missing` (the credential is valid and correctly scoped but was
not exchanged for a capability the request needs; the refusal carries
`field: "GrantedCapabilities"`, and the CLI's human progress names the
granted and required capabilities, so report the verb's declared set rather
than re-issuing the key), `plan_limit` (the plan's published-page allowance or
its pages-generated allowance, or the bandwidth pause on deploys,
surfaced at deploy; the allowance shows its reset time, while the bandwidth pause shows the earliest
time it can lift, since it lifts only after a month ends under the allowance or on upgrade), and `throttled` (back off).

### Indexed contrast in `theme resolve`

The authoring report measures header and footer text, graphics and focus
indicators in the selected schemes and contexts. The default table names
the element, state, ink, backdrop and WCAG AA result. The JSON adds a
`chrome` map keyed by scheme and a response-local `chromeCatalog`.
Each chrome card names its role and context and contains rows
`[identityIndex, ratio, required]`.

Look up `chromeCatalog.pairs[identityIndex]` to get
`[elementIndex, foregroundIndex, backgroundIndex, stateIndex, kindIndex]`.
Resolve these indexes through `elements`, `colors`, `colors`, `states`, and
`kinds`, respectively. All indexes are zero-based and belong to the same
response. Context display names longer than 128 characters carry
`contextTruncated` and `contextLength`. Context filtering uses the full name.

A ground the paint compiler derives (a control's fill, a plain control's
ground, a focus ring's ground) is not a token, so its measured color and
meaning ride beside the rows instead of inside them: a chrome card may carry a
sparse `grounds` map from a row's index in its `pairs` to an index into
`chromeCatalog.groundColors`, the response's list of unrounded measured colors
(each distinct color is written once, so rows on one ground share it), and
`chromeCatalog.derivations` maps each derivation id used as a `colors` entry to
Espalier's one-sentence explanation. All three are omitted when no row has a
derived ground, and the row tuple does not change. The text table
prints the same facts under "Grounds measured". A contrast flag that names a
derived ground repeats its explanation and measured color, and one whose APCA
target the theme or context lowered says so, with the WCAG AA floor it never
drops below.
The authoring result fits 64 KiB, preserves all selected chrome measurements
and reserves at least 24 KiB for legacy surfaces. The indexed report is
produced by the authoring CLI. Retry an omitted named context with
`--scheme` and `--context`. Retry a root with `--scheme`, which keeps named
contexts and chrome for that scheme. The reason `surface_too_large` means
the surface exceeds the output bound under those narrowest selectors.
`omittedSurfaces.retryRootSchemes` lists roots that fit on retry even when
the displayed omissions are truncated. Find the full context names under
`lightTheme.contexts` and `darkTheme.contexts` in `settings/taproot-styles.json`.
For `--site`, pull in a separate workspace for the same site to read its
current names. With an account sign-in, run `taproot-site use <site>` from
an empty directory outside the working copy, then run `taproot-site pull`.
`surfaces[].footerLinkOnLayer2` identifies an adjusted semantic link whose
exact surface also paints a resting footer link over layer2. The card's
display name can be shorter than that surface's context name.

The offline commands `design list`, `design resolve` and local `validate` leave
`GITHUB_OUTPUT` untouched. When it names the runner's existing output file,
operational site commands append the same JSON under `taproot_site_result` through a
random delimiter block, plus `taproot_site_verb` on success. Credentials,
Authorization values, signed upload headers, preview handoffs outside the
final result, and page bodies never appear in progress, diagnostics, JSON, or
Actions output.

### Indexed token paints

`help tokens --json` lists every semantic token. `theme resolve --json` includes
paint details for pinned or adjusted tokens as space permits. Both key
`tokens` by semantic name and use zero-based indexes into the response's
`paintCatalog`.

- A component paint indexes `component`, `part`, `state`, `label` and `folder`,
  in that order. An optional sixth index selects the `alias`.
- A template paint starts with `-1`, then indexes `file`, `markup`, `part` and
  `label`. Its remaining indexes select entries in `topics`.
- A token's `paintNotes[].paintIndex` points to a row in that token's `paints`.

`help page <type> --json` uses `page.tokenReach.dictionary` and
`page.tokenReach.rows`. Each row indexes `token`, `file`, `markup`, `part`,
`label` and `topics` in that order. The selected `topics` entry is the
complete list of page types for the row. The rows include intent names such
as `intent:info` alongside CSS token names.

### Every write answers `platform_paused`

`pull` and `status` succeed, and every write is refused with
`refusal: "platform_paused"` and `field: "SiteAuthoringRollout"`. Nothing is
wrong with the credential, the request, or the site: Taproot has external site
authoring switched off platform-wide. A Taproot administrator turns it back on
with the platform setting `site_authoring.external_writes_enabled`, under
Admin → Platform settings → Site Authoring ("External site authoring writes
enabled"); nobody else can, and no amount of retrying or re-issuing changes it.

You do not have to discover this from a refusal. Each sign-in exchange reports
the switch's state, so `status` names it as `platform.externalWritesEnabled`
and every write verb prints one warning before it does any work when the last
exchange said the platform was paused. The warning is advisory and never a
gate — the switch is enforced inside each write's own transaction, so a run
that starts while it is off still succeeds if an operator turns it on
meanwhile. `whoami` stays offline and reports what the last exchange recorded,
dated with that exchange; `status` is where a current answer comes from.
`TAPROOT_SITE_KEY` runs perform no exchange, so their `status` reports
`platform.externalWritesKnown: false` rather than guessing.

## Public release

Private Taproot is the source authority. Merging a version bump to private
`main` releases this package: the release workflow verifies that the commit
belongs to `main`, that `site-authoring-v<version>` names the version
`package.json` declares, and that `@taprootio/espalier` is pinned to the exact
version the release manifest records, then allowlist-exports only
`packages/site-authoring/` to public
[`taprootio/trunk`](https://github.com/taprootio/trunk), whose commit and
`site-authoring-v<version>` tag are the release record and name the private
source commit. A pull request that changes this package's public files
without raising the version fails CI, so the bump is never an afterthought;
pushing a private `site-authoring-v<version>` tag by hand remains the manual
path and runs the same verification. Trunk's separate
`publish-site-authoring.yml` workflow tests and publishes those exact public
tag bytes with npm trusted-publishing provenance, under its own concurrency
group, GitHub Environment, tag prefix, and npm identity.

The package's tests run in both places. A few compare this package against
sources that live only in the private monorepo — the canonical renderer, the
shared section registry, the seeded default theme, and the API's contracts —
and those skip by name in the public tree rather than pretending to pass.

### Content corrections in 0.7.0

CTA buttons accept the same safe destinations as hero actions, including `tel:`,
`mailto:`, fragments, queries, and relative paths. New page content rejects empty
contact destinations and the `tel://`/`mailto://` authority forms, consistently
with navigation and footer validation. Previously stored page links retain their
rendering behavior.

Inline-fact values support LF/CRLF line breaks (including inside their link),
and reading order is value then label. Unicode spaces and tabs remain valid.
Other C0/C1 controls, U+2028/U+2029, U+FEFF, and literal `<br>` tags are rejected
with the exact fact field path. A label is optional and stays outside the value's link. See
`taproot-site help page free-form` and `taproot-site help component cta`.

### Staging serves the new release in 0.21.0

A deployment reports `completed` once Taproot has asked Cloudflare to switch the
host to the new release. The edge then needs up to about two minutes to follow:
the route propagates, and the Worker keeps it cached for up to a minute more. A
cache-busting query cannot help, because the release comes from the route and not
the URL. `deploy --staging` on a Standard site now reads the release staging
serves before it deploys, and after the deployment completes waits (up to three
minutes, one read every three seconds) until a different release answers twice in
a row. The result carries `stagingServed`: `served` with `servedAfterSeconds`,
`propagating` when staging still showed the previous release at the bound, or
`unverified` when the change cannot be attributed to this deployment (no readable
baseline, another deployment under way or just completed, or a request that joined
one already running; it carries `expectedBy`, or `waitedSeconds` when the last read at the bound
did not name the previous release), and a managed Docs site always reports `unverified`. The check reads from the machine running the CLI, so a reviewer in another
region can still see the previous release until the two-minute ceiling. The
deployment itself is never failed by this wait. The redirect note no longer says there is no propagation delay.

`staging review` mints a link but does not wait, and the edge can still serve the
previous release just after a deployment. When the staging status shows a release
acknowledged within the two-minute ceiling, the result's `stagingPreview` carries
`propagation` with `state: "unverified"`, the same `ceilingSeconds` and an
`expectedBy`: open the link promptly (it works once) and reload the staging page after
that time, or mint a new link then. When a newer release is still awaiting
acknowledgement, `propagation` has `state: "pending"` and a `message` but no
`expectedBy`, because the edge route is written before acknowledgement and that
write can be retried. It reads the staging status only (Staging view permission),
never the deployment history, and a server that reports neither field adds nothing. An absent `propagation` means
no warning was emitted, not that the edge is verified.

### Forms by id in 0.20.0

A page stores the form it places by the form's id, so renaming a form never
breaks a page, but a workspace still names a form by its key: `forms/<key>.json`
and the `formKey` of a `component:form` block are unchanged, and the same files
still push to a fresh site whose ids all differ. `pages push` looks each key up
on the site, sends the form's id, and refuses a key the site does not have
(`pages.form_unknown`) or has archived (`pages.form_archived`) before it writes
anything; `plan` reports the same. `pages pull` writes the key back. An id the
site no longer has stays an id in the pulled file, and a push of it is refused
until you choose a form. Form names are now unique on a site, ignoring case. `validate`
checks the same keys offline against the workspace's own form files: when the
workspace has a `forms/` directory, a `formKey` no `forms/<key>.json` in it names is refused
(`pages.form_unknown`, rule `form.key_unknown`) naming the file it expected. A workspace
with no `forms/` directory is not checked, because its forms may live only on the site.
The deploy that introduces this rewrites the stored page bodies, which changes the
body revision of every page that places a form, so the first `pages pull` after it
can report `pages.pull_conflict` for such a Markdown page even though its content
is the same. Run `taproot-site pages push <path>` for that page, or delete the file
and pull again. `forms validate` and `forms push` also refuse two forms with the
same name (`forms.name_duplicate`, `forms.name_taken`).

### Place categories in 0.18.0

A place has one category for every site, taken from Google's types, and a place
that Taproot could not classify is filed under `Other`. A site can file a place
under a category of its own:

```
taproot-site places category list
taproot-site places category set <placeId> park
taproot-site places category clear <placeId>
```

`list` prints the closed list `set` accepts; a name outside it is refused, and
capitalization is ignored. The category is the site's alone and applies to every
review of that place on the site: the place itself and other sites do not
change. Place-review bylines use it from the site's next deployment, including
reviews nobody has edited. `clear` removes it.
Both need the same page-editing permission as `places select`.

### Structured data

Run `taproot-site help structured-data` for the patch format and protected keys.
Articles, albums, place reviews, recipes, free-form pages and legal drafts can
include a `structuredData` override. Legal draft edits require `--legal-drafts`.

```markdown
---
title: Dinner in Tacoma
path: dinner-in-tacoma
template: article
structuredData: {"page":{"keywords":"Filipino food, Tacoma"}}
---

Our visit.
```

Keep the patch on one line of inline JSON. A blank value or an indented
continuation reports `pages.structured_data_inline_json_required`.
In a typed `.pm.json` wrapper, put the patch alongside `template` and `data`.
In a free-form `.pm.json`, put it alongside `type` and `content`.

```json
{
  "template": "article",
  "structuredData": { "page": { "keywords": "Filipino food, Tacoma" } },
  "data": {
    "body": {
      "type": "doc",
      "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "Our visit." }] }]
    }
  }
}
```

Use `page` for the primary node. Use `place` only on an article, album or
place review with an attached place. A site-place patch supplies defaults to
every page that uses that place on the site. A page's place properties win
when both scopes set the same value. When Taproot renders the graph, objects
merge by property, arrays replace, and `null` removes a property. Saving a
supplied `structuredData` object replaces the entire saved patch. Supplying `structuredData: {}`
clears the page patch and restores inheritance. Omitting the field preserves
the saved patch. Clear or replace the page's place patch in the same edit
when changing its attachment. In an article or album, use an empty
`place:` to detach it.

`pull` puts saved patches in the ProseMirror copy it creates. It preserves
an existing Markdown source and records the server copy when changes
need reconciliation. Run `taproot-site validate` to check the source offline.
`pages push --dry-run` checks the proposed attachment and patch against the
site. `pages push` saves the patch, attachment and body in the same page
revision.

Use JSON files for site-place patches and patches on persisted generated
and integration-managed pages:

```bash
taproot-site validate --structured-data place.json --target site-place
taproot-site places structured-data get <place-uuid>
taproot-site places structured-data set <place-uuid> place.json --dry-run
taproot-site places structured-data set <place-uuid> place.json
taproot-site places structured-data clear <place-uuid>

taproot-site validate --structured-data page.json --target page
taproot-site pages structured-data get <page-uuid>
taproot-site pages structured-data set <page-uuid> page.json --dry-run
taproot-site pages structured-data set <page-uuid> page.json
taproot-site pages structured-data clear <page-uuid>
```

A site-place file is the object that describes the place, such as
`{"url":"https://example.com","servesCuisine":["Filipino","Latin"]}`. A
generated or managed page takes a `page` object only. For generated
collections this is the collection's own node. For a managed page it is
Taproot's WebPage node. For an authored page, read its patch with `pull`
and edit its `structuredData` field before running `pages push`.
Managed patches require explicit site-owner consent.
Run `taproot-site login --managed-structured-data` for the selected site and
add `--managed-structured-data` before `pages structured-data` or
`preview page` to use the grant.

The patch can use recognized Schema.org properties and nested types. The
whole patch can be up to 16 KiB, with up to eight object or array levels per
target. Protected page keys include `@id`, `@type`, `url`,
`author`, `reviewRating`, `itemReviewed`, `contentLocation`, and
`breadcrumb`. For an attached place, `@id`, `@type`, and `name` are
protected. Keys such as `@context`, `@graph`, and `aggregateRating` are
reserved at every level. See `help structured-data` for the full key lists.
A place's own `url` accepts an
absolute HTTP or HTTPS website. Changes to category can suspend properties
that no longer apply. The graph preview reports those omissions. Locked
public shells, fallback folders and the platform 404 do not expose patches.
Pass the revision returned by `get` as `--expected-revision` to `set` or
`clear` to refuse a concurrent edit. An empty revision asserts the target
has no stored patch.

`places select` reports the questions and saved answers for the site's
effective place category in `placeDetails.questions`. A push that attaches
the place to a page reports the same questions. For example,
`places select <googlePlaceId> <sessionToken> --answers answers.json` accepts
`{"url":"https://example.com","servesCuisine":["Filipino","Latin"],"priceRange":"$$"}`
for a restaurant. Use `null` to remove a guided answer. At a terminal, use
`--interactive`, press Enter to skip a question, or type `/clear` to clear
its answer. Enter one cuisine as text or several as a JSON list of strings.
Editing a guided answer preserves the other properties. Saved answers
stay editable when the property applies to the current category. Answers
whose properties no longer apply appear with `inactive: true`. You can
clear an inactive answer and enter a new value when it applies again.

Run `taproot-site preview page <path-or-uuid> --structured-data` to inspect
the actual renderer result in `structuredData`. It uses the site's owned
production origin for canonical links and works before the site has staged.
The complete graph goes to stdout. If the result exceeds the GitHub Actions
output limit, its Actions metadata points to stdout for the graph.
A public place review rendered as a `BlogPosting` reports
`structured_data.review_fallback:page`. Check its place, rating and author
credit to see whether it can publish a `Review`.
After staging, open the page on the staging site and inspect the single
`application/ld+json` script in the page source. A site-place change calls
for a new staging run before promotion.

### Pages generated in 0.18.0

A site's license allows a number of pages generated per billing period, and
`deploy --staging` is charged by the pages it generates, not by the deployment.
The deploy asks Taproot to plan the candidate first and reports the plan before
it sends anything: `This will generate 74 pages · 940 of 1,000 left this period
(resets 2026-11-01T00:00:00.000Z)`. The same figures are in `readiness.pageEstimate`
(`plannedPageCount`, `pagesGeneratedLimit`, `pagesGeneratedRemaining`, `periodEnd`
and `exceedsAllowance`; a limit and what remains are `null` on an unlimited
license). The number shown is the number charged. Promoting a staged release to
production generates nothing and costs no pages.

A candidate that does not fit stops with `deploy.page_allowance_exceeded`, naming
the pages it needs, the pages left, and the reset. A deploy refused by the server
for the same reason, or for the bandwidth pause, reports `plan_limit` with the
time it can lift (and `requested_pages` and `remaining_pages` for the allowance):
the allowance's reset, or for the bandwidth pause the earliest month end that can
clear it (an upgrade clears it at once).

### Deployment allowances in 0.18.0

A deploy refused for the bandwidth pause reports `plan_limit` with the time it
can lift: the earliest month end that can clear it (an upgrade clears it at
once).

### Authoring feedback in 0.16.0

- `pages meta set <path> --title/--description/--author` edits a `.pm.json`
  page's title, description or author (and, on a free-form page,
  `--display-author` and `--structured-data-person`); `pull` keeps the edit until `pages push`
  sends it. Descriptions are warned about over 160 characters and refused over
  1000, here and by Taproot.
- Generated pages (the published archive, the map, folders) pull as update-only sources
  whose custom title, breadcrumb, description and introduction you can edit.
- The CLI creates pages without an author unless you credit them. Use
  `authors list` to find a site author handle or an eligible member's email.
  `author:` front matter or `pages meta set --author` fills in author credit
  where the page has none. A site author can have `--same-as` profile links.
  `displayAuthor` selects the site author, and `structuredDataPerson` controls
  whether the page describes that person to search engines.
- `redirects check` and `deploy --staging` report `routeCheck`, `redirects` and
  `stagingPreview` at the top level. The checks use the acknowledged stage
  and show folder sources waiting for their child move. Result paths spell
  the home page `/`; `approve` skips a page with nothing to approve.
- `validate` checks a real pulled workspace offline (`validate --init` keeps the
  generated pages navigation links to), and `validate` and `pages push` warn on
  links that look made by autolinking (`content.link_autolinked`).

### Link rel in 0.15.0

A link publishes followed unless its author chooses otherwise. A link mark's
`rel` takes space-separated link types (`nofollow`, `sponsored`, `ugc`, `me`,
and the other standard types except `opener`), on any link; `target: "_blank"`
opens a new tab with `noopener noreferrer` added. In Markdown, write
`[Shop](https://shop.example){rel="sponsored nofollow" target="_blank"}`
(either attribute alone works). Other tokens and
targets are refused (`content.link_rel`, `content.link_target`). The editor's
old default, `noopener noreferrer nofollow`, reads as no choice. See
`taproot-site help page free-form`.

### External links open in a new tab in 0.32.0

A link to another site opens in a new tab with nothing to set. On the next
render of a page, every absolute `http:` or `https:` address whose host is not
one of the site's own hosts publishes `target="_blank"` with `noopener
noreferrer` added after any `rel` tokens the link already carries. This covers
link marks in page text and tables, and component links: feature-grid,
image-row, card-grid, product-grid, hero-section, cta, image-banner and
social-links, plus the footer and header navigation. Each of these links also
says "(opens in a new tab)" to a screen reader, with no change on screen.
`mailto:`, `tel:`, relative paths, fragments,
queries and the site's own addresses stay in the same tab. A subdomain of the
site is another host, so it opens in a new tab; `www.` is ignored. To keep a
link mark in the same tab, write `target="_self"` after it in Markdown or set
`attrs.target` to `"_self"` in `.pm.json`. Component links have no setting for
this. Existing pages change when a publish renders the whole site, such as a
settings or navigation change; pages an incremental publish copies forward keep
their old links until then.

### Navigation groups expand in 0.35.0

An item with children is a dropdown header with no address of its own. Its label
opens and closes the group; put each destination in a child item. `nav push` and
the app refuse an address on a parent with children and explain how to repair it.
See `taproot-site help nav` for the file shape.

Pull preserves an old linked parent's address as a first child with the same
title. The parent keeps its ID and title, and existing children keep their IDs
and order. Push the pulled tree normally to persist that form. Published pages
change on regeneration and deployment: the group is a button without a new-tab
announcement, while its child links retain their destinations and link behavior.
The workspace accepts up to 2,000 navigation items in a 2 MiB navigation file.

### Header end links in 0.35.0

In **Settings → Navigation**, edit a top-level page or external link
and set **Show in** to **Header end** to place it before the header controls.
For CLI authoring, set `"position": "NAV_ITEM_POSITION_HEADER_END"` on that item
in `nav.json`. Omit `position` for Menu; explicit `NAV_ITEM_POSITION_MENU` and
`NAV_ITEM_POSITION_UNSPECIFIED` mean the same thing and disappear on pull.
Dropdown headers and nested items stay in Menu. An unsupported position is
refused at its exact item `.position` path before saving.

Auto headers show these links beside their controls while everything fits,
then put every item in the same collapsed menu in original order on phones.
Drawer mode always combines them, and the minimal layout uses the drawer.
The existing auto and drawer display choices stay the same. Destinations
and external-link behavior stay the same. Pull, edit and `nav push` as usual;
the next whole-site render applies the change. Help reference version 55 covers
the new rule and file shape in `taproot-site help nav`.

### Navigation button links in 0.36.0

Set **Display as** to **Button** on a page or external link in the navigation
item dialog, or add `"appearance": "NAV_ITEM_APPEARANCE_BUTTON"` to that item in
`nav.json`. Button styling works at any depth, in Menu and wherever Header end
is available. Dropdown headers cannot use it. Changing a link to a dropdown
resets Display as to Link.

Omit `appearance` for Link. Explicit `NAV_ITEM_APPEARANCE_UNSPECIFIED` and
`NAV_ITEM_APPEARANCE_LINK` are equivalent and disappear on pull; Button survives
pull, validation and `nav push`. Invalid appearance values and Button on a
dropdown are refused at the exact item `.appearance` path before saving.

Button links retain their destinations, external-link behavior and styling in
the collapsed menu. The current page keeps Button styling without becoming an
interactive link. The next whole-site render applies the change. Help reference
version 56 covers the file shape in `taproot-site help nav`. Upgrade to 0.36.0
before sign-in or token exchange; older clients cannot safely replace this
whole tree because they do not preserve appearance.

### Header height and compact logos in 0.36.0

Edit the existing pulled `settings/site-header.json`: set `settings.headerPosition`
to `"fixed"` and `settings.headerHeightMultiplier` to a string such as `"1.8"`.
The range is `"1.0"` through `"5.0"` in 0.1 steps. Omitted, empty, `"1"` and
`"1.0"` mean standard height and disappear on pull; `"2"` normalizes to `"2.0"`.
JSON numbers, scientific notation, whitespace and off-grid values are refused
at `site-header.headerHeightMultiplier`. Preserve the file's envelope and other
settings, then use `validate` and `theme push` as usual.

The multiplier changes the primary bar. Extra menu rows, navigation text and
header controls retain their size. Fixed headers above 1.0 shrink with scroll
distance to their minimum height and expand back at the top. Normal and Sticky retain their
configured height; Fixed at 1.0 keeps the regular logo.

From 0.36.2, `settings.headerMinHeightMultiplier` uses the same string range and
0.1 steps, with omitted/empty/`"1"`/`"1.0"` meaning 1.0. For example, set the
expanded height to `"3.8"` and the minimum to `"1.9"` to stop shrinking at 1.9×.
The effective minimum is capped at expanded height, while pull retains the saved
minimum if the expanded height is temporarily lower. Normal and Sticky ignore
the minimum. Equal or oversized minima keep the regular logo and avoid unused
compact imagery. A final minimum above 1.0 keeps the tall header's quiet icon
controls and active-item treatment.

To use alternate artwork after shrinking, upload it with `media upload` and set
`settings.lightCompactLogoId` and/or `settings.darkCompactLogoId` in the existing
`settings/taproot-styles.json`. The app offers **Compact header logo**
under **Settings → Brand → Edit images** when a Fixed header has a regular logo and its expanded
height is above its effective minimum. Each compact scheme falls back to the other compact scheme,
then the regular resolved logo. With a forced `logoVariant`, that scheme's compact logo comes first,
then its regular logo, then the other scheme's compact logo. Without alternate artwork,
the regular logo resizes. A compact choice needs a regular header logo and cannot
create a brand by itself. Saved choices survive other header modes; their URLs
are read-only server projections. Preview light/dark and desktop/390-wide, then
stage and deploy the settings for the published site. `help appearance` and
`help settings` describe both files.

### Site Health from the CLI in 0.37.0

Site Health is compiled when a release is generated, so it can only be read
after `deploy --staging`. `taproot-site health --staging` (or `--production`)
reads the report the release stored and never recomputes it; drafts and
approvals made since are outside it (`unpublishedChangesAssessed: false`). It
exits 0 whenever it reads the report, whatever the findings.

- `findings` are page findings: `rule`, `severity`, `path`, `title`, `file` (the
  workspace source, when the workspace tracks the page), `subject`, `detail` and
  a `fix` for the rule. `imageFindings` are one for each image with no default
  description: `imageId`, `name`, up to ten `affectedPages` (with
  `affectedPageCount` for the total), and a `fix`.
- An image `fix` is the exact command, carrying the alt text the workspace's own
  pages place; the CLI reads the description revision itself when it runs:
  `taproot-site media images describe <id> --description='<alt>' --if-missing`.
  The text is single-quoted for a POSIX shell. When no placement gives a usable
  description (none, over 1000 characters, or with control characters), the
  finding says `needsDescription: true` and its `fix` is a sentence; write the
  description yourself. An image the site has since described says
  `currentlyDescribed: true`, and one the site no longer has says
  `imageAvailable: false`.
- With `--staging`, comparable findings say `newSinceProduction`. An image
  finding is new when it adds an affected page. If an image group cannot be
  compared, that finding omits the flag and `comparison.imageIdentityComplete`
  is `false`. If production lacks a complete, untruncated report, `comparison`
  records that the reports could not be compared. The terminal summarizes all
  findings and shows as many individually as its output limit allows.
- Findings are bounded by size (`findingsTotal`, `imageFindingsTotal`,
  `findingsTruncated`, `imageFindingsTruncated`). A site with no stored report
  returns `available: false` with the reason. A managed Docs site returns
  `covered: false`.

The same image check runs before staging, from what the workspace places.
`validate --site` (run from the workspace; it needs a sign-in, so it is no longer
offline) and `pages push`, with or without `--dry-run`, read the site's records of
the images the pages place, in one read, and report each one with no default
description with the same `fix`. `validate --site` adds `imageFindings` and
`notInSiteLibrary` (each `total`, `items`, `truncated`) and sets `offline: false`;
`pages push` adds `siteHealthPrecheck` with `status` (`checked`, `partial` or
`not_checked`), `checkedPages`, `imageFindings`, `notInSiteLibrary`, `skipped`
and, when the read did not complete, a `reason` code. A warning never refuses, a
failed read never fails the push, and `apply` makes no check. The check misses images
an integration places and a video poster a push copies; the stored report after
staging covers them.

`pages push --describe-missing-images` (also with `--dry-run`, which writes nothing)
goes one step further for the images in that check: after the pages are saved it sets
each image's missing default description from the one alt text its selected placements
agree on, with the revision the read returned and a condition that it never overwrites a
description. Only custom or unset placements count, so a stale inherited alt never
restores a default, and alts differing only by surrounding whitespace are one text. The
result gains `describedImages`, present only with the flag: `set` and `skipped`, each
`{ total, items, truncated }` (a set item is `{ imageId, description }`, a skipped one
`{ imageId, reason }`), and `reason` (the read's code) when the image read did not
complete. The skip reasons are `alts_disagree`, `no_alt`, `unusable_alt`,
`revision_moved`, `invalid_description`, `write_failed`, `write_unknown` (the write may
have committed), `write_denied`, `not_read` and `already_described`. A rejected credential,
an outdated CLI or a paused platform fails the command after the pages were saved, with
`completedWrites` naming what was written; throttling or a denied write stops further
writes and exits 0. After images are set, `nextStep` is `approve` while any selected page
holds a draft, and `deploy --staging` otherwise. With page paths, `nextStep` names every
selected page that still holds a draft, sent now or earlier (`approve <path...>`, then the
Deployments page check), so a bare `approve` cannot take unrelated drafts. A batch too
large to name gets a bounded step to approve the pages you passed a few paths at a time,
and a legal page goes to the app.

### Attributed quotes in 0.36.2

Ordinary `>` Markdown stays unchanged, including a final quoted paragraph used
for attribution. To put attribution and a source in a caption outside the quote
panel, use this envelope with ordinary Markdown inside:

```markdown
:::blockquote {"attribution":"Aldous Huxley","sourceTitle":"Brave New World","cite":"https://www.huxley.net/bnw/four.html"}
Words can be like X-rays.
:::endblockquote
```

The same ProseMirror node is:

```json
{
  "type": "blockquote",
  "attrs": {
    "attribution": "Aldous Huxley",
    "sourceTitle": "Brave New World",
    "cite": "https://www.huxley.net/bnw/four.html"
  },
  "content": [
    {
      "type": "paragraph",
      "content": [{ "type": "text", "text": "Words can be like X-rays." }]
    }
  ]
}
```

All three attrs are optional; absent or null means omitted. Attribution is the
person or organization, without introductory punctuation. Source title names the
work. Each accepts nonblank single-line plain text up to 200 Unicode characters.
The source URL accepts an explicit HTTP(S) address or a root-relative path up to
2048 characters. Protocol-relative, mailto, tel, script/data URLs, control
characters and backslashes are refused. Unknown attrs and malformed, orphan or
unclosed markers produce path or line diagnostics. Fenced-code markers stay
code. The envelope keeps ordinary quote nesting and placement limits, including
inside sections and columns; tables and sections cannot be nested inside quotes.

Pull writes `.pm.json` with the metadata. An unchanged push makes no write.
A tracked `.md` stays byte-identical on push and pull, with metadata retained in
remote JSON and the internal baseline. A browser metadata edit raises the usual
tracked-Markdown conflict, and a stale push is refused. There is no reverse
Markdown exporter. See `taproot-site help page free-form` for the closed attrs
reference and examples.

### Testimonial Google reviews in 0.38.0 and 0.41.0

A Testimonial block can show the site's selected Google reviews instead of
hand-written quotes. In its component data set `"source": "google-reviews"` and
optionally `"maxItems"`, a whole number from 1 to 12 (the default is 6). The
newest selected reviews are shown, each with the reviewer's name and the month
of the review, followed by a note that they are selected reviews from Google
with a link to read them all on Google. Omit `source`, or use `"manual"`, for the
hand-written `items`. The `items` are kept in the data whichever source is set.
`source` and `maxItems` are refused at their field path when the value is
unknown or out of range.

From 0.41.0 a block can show particular reviews: set `"reviewSelection":
"chosen"` and list the reviews in `"reviewIds"`, at most 12 review ids. They are
shown in the listed order and `maxItems` is ignored. A chosen review keeps showing
after it passes the newest 200 (a site keeps up to 200 such older reviews across
all its pages, and the oldest of them stop showing if pages chose more), and is
left out of the page when it is hidden, below the minimum rating, without text or
deleted at Google. Omit
`reviewSelection`, or use `"newest"`, for the newest reviews; the ids are kept in
the data and not used. No command lists reviews, so an id comes from a page that
was pulled after someone chose reviews in the app: copy it exactly as pulled. An
unknown `reviewSelection`, more than 12 ids and an id that is not 1 to 256 letters,
digits, underscores or hyphens are refused at their field path.

Also from 0.41.0 two switches, both `true` or `false` (anything else is refused at
its field path, and omitted is `false`). `"showAll": true` lists every review that
can be shown, up to the newest 200, in a grid on a page of its own, such as one
titled Reviews, each with its star rating written out and the owner's reply; it
ignores `maxItems` and `carousel` (the carousel setting is kept in the data and not
used) and does nothing beside chosen reviews. `"showProfileSummary": true` shows
Google's average rating and total number of reviews above the reviews, with a link
to read all reviews on Google and, when Google provides one, a link to write a
review, and works with either selection. Reviews hidden in Marketing, reviews
without text and reviews below the minimum rating stay off the list. The figures
are as of the last time Taproot checked Google, once a day, and a page that shows
them is published again when Google's average rating or total number of reviews changes.

Which reviews are selected, and the minimum star rating, are set by someone who
can manage the site's settings in the app under **Marketing → Google reviews**;
they are not in the pulled workspace. The site needs a connected Google profile.
Until it has reviews to show, a Google Testimonial publishes as empty. A release
takes the reviews as they are when it is published. A quotation's own line breaks
are kept as line breaks on the published page. Help reference version 62 covers
the fields in `taproot-site help component testimonial`.

### What changed between releases

Taproot accepts only the latest CLI, so an upgrade can be forced at any time.
After one, run `taproot-site changelog --since <the version you upgraded from>`:
it prints each release's note, the behavior it changed, and the help topics
(`taproot-site help <topic>`) to read again, newest first, offline and without a
sign-in. With no `--since` it prints the installed release's entry; `complete:
false` means `--since` starts before the oldest release the record covers.
`status` reports the installed release's note in `cliRelease.whatsNew`. An
outdated-CLI refusal carries `latestVersion` and `changelogCommand` as their own
fields beside the message, so the command to run after upgrading is in the
refusal itself. Every release's notes live in one file, `src/changelog.json`,
and a package test fails when the installed version has no entry there.

### Article appearance

Edit the `settings` object in the pulled `settings/taproot-styles.json` file.
For jereme.net, this example gives inline code a light tint and padding.

```json
{
  "articleInlineCodeBackground": "subtle",
  "articleInlineCodePadding": "light",
  "articleInlineCodeBorder": "none",
  "articleInlineCodeShadow": "none"
}
```

The tint uses each scheme's link color. The four fields affect only inline code
in the article body. Fenced blocks, numbered-list markers, and code elsewhere
have their own styles.

Use separate fields to size article titles. For example, `"articleTitleMobileSize":
"1.25"` sets 1.25rem at 390px and below, `"articleTitleDesktopSize": "3"`
caps the title at 3rem, and `"articleTitleDesktopAt": "960"` reaches that
cap at a 960px viewport with a 16px root font. The title scales between those
points. The mobile default is 1.625rem. Taproot tests it at 390px with a
70-character title, the point above which Site Health warns about title length.
Leave the desktop size empty to keep the theme's existing large title size.
These fields apply only to the article's title. The shared type scale
continues to style the rest of the site.

Omit an article field to preserve the saved value, or use `""` to reset it.
Run `taproot-site validate` and `taproot-site theme push --dry-run`, then
`taproot-site theme push`. Stage a release that includes Taproot styles,
check the article in both schemes, then promote it. See `taproot-site help
appearance` for all values and defaults.

### Staging verification and deployment evidence

`deploy --staging` selects the same changed pages, settings groups and navigation
as the Deployments page. It reports no review URL by default, because the URL is
a live single-use credential and this JSON is often saved to logs:
`stagingPreview.reason` is `staging.handoff_not_requested` and
`stagingPreview.recovery` names `taproot-site staging review`. Run that command
for a single-use review handoff (on a managed Docs site too, where deploy stages
settings only), or pass `--handoff` to `deploy --staging` to get it in
`stagingPreview.url` straight away; `--no-handoff` states the default
explicitly. Open the URL once, then use the site's theme toggle to review both
schemes before promoting. `staging review --path about` (or
`deploy --staging --handoff --review-path about`) opens the review on that page
instead of the home page; a page path as `pull` records it works, with or
without the leading slash, and a query is allowed. When a requested handoff cannot be minted,
`stagingPreview.reason` and `stagingPreview.recovery` say why and what to do
next; `staging review` mints another on any surface. `status` checks that exact current candidate, so a
completed CLI stage counts as successful until that candidate changes.

Use `taproot-site deploy --reset-staging` to put the current production release
back on Standard staging. This uses the site’s acknowledged production release,
including its published settings, and leaves drafts and approvals available.
If staging already serves the same release, the command reports
`resetStatus: unchanged`. A reset cannot be promoted. Use `deploy --staging`
for your next candidate, then review it before promoting.

A page Taproot cannot stage, such as a folder index no page in the release is
listed on, refuses deployment as `deploy.page_not_stageable` with Taproot's
reason, naming the page's title, path and ID.

A retained failed preview of selected page content refuses deployment as
`deploy.preview_failed`, naming the page and snapshot. Render a new successful
preview or change the content; `--allow-failed-preview` is the explicit override.
Pending retries do not erase known failure. Previews remain optional. Expired
snapshots removed by normal cleanup and legacy snapshots without a candidate
fingerprint supply no gating evidence. Typed preview failure diagnostics contain
only error class and known page/node/attribute labels, never renderer messages.

Staging deploys check the acknowledged release’s frozen redirect map through
its staging host. Run `taproot-site redirects check` to repeat the check. The
CLI authenticates with a separate handoff, keeps its short staging cookie in
memory and requests each map path without following redirects.

Both commands report `routeCheck` and `redirects`. `redirects.items` lists the
path, HTTP status and Location. `redirects.stagingReleaseVerified` records
whether the edge served the acknowledged release before and after the check.
`redirects.verified` also requires every redirect to match and the acknowledged
map revision to stay unchanged. `redirects.waitingForMove` lists authored
folder redirects held back because this stage still serves those folders.
Include the child moves in a later stage to activate them.

A mismatch leaves the deployment result available for review. Requests share
a 90-second deadline and run up to eight at a time. Progress shows each checked
entry. Large JSON lists prioritize failures and report truncation.

With `--handoff`, `stagingPreview.url` is a fresh single-use two-minute handoff
minted **after** checks; without it the check still authenticates with its own
handoff and reports none. Opening it consumes it and establishes a five-minute staging cookie.
Minting again replaces the same authority's previous handoff and cookie. Current
site, host and credential permission are rechecked; key revocation stops access.

Treat the URL as secret: it is returned only in final JSON, omitted from progress
and `GITHUB_OUTPUT`. The same Actions exclusion applies to `preview page` URLs.

**How long a staging review lasts.** The handoff works once and expires two
minutes after it is minted. Opening it starts a five-minute review session in
that browser, and the session never renews. When it ends, the staging site
redirects to the Taproot sign-in. A reviewer whose Taproot account can preview
the site signs in and is sent straight back to the page with a fresh session; a
reviewer without one needs a fresh link from `taproot-site staging review`,
because a link minted with a key has no Taproot session behind it. Minting another handoff with the same
key for the same site, which `staging review`, `deploy --staging` (on a Standard
site, or with `--handoff`), `redirects check` and `delivery check --staging` do,
ends the earlier link and any session opened from it. That browser then shows "Staging preview
unavailable" rather than the sign-in redirect, so mint the link last, just
before the reviewer opens it. The staging site does not show a separate "link expired"
page for a missing cookie: the staging host cannot tell an expired link from a first visit, or see
whether the visitor is signed in to Taproot, and the sign-in redirect is what
renews a signed-in owner's review.

Deployment results carry `phaseTimings`. New deployments retain up to 32 durable
server-observed phase transitions, including repeated phases on retry. Durations
are calculated only between recorded transitions. `truncated` marks missing
older history; `known: false` marks legacy rows. CLI polling never invents phase
timestamps. Progress reports the same recorded timestamps and durations.

### Verify what visitors receive

A completed deployment job is not a verified delivery. `delivery check
(--staging | --production --url https://<published-domain>/)` reads the target
the way a visitor does and reports each dimension separately: the latest
completed deployment for the target, HTTP delivery of the authored routes and
the favicon, images, module preloads and site bundle they declare (status and
content type, no redirects followed), internal link targets, accidental
local-only references, and the pinned runtime — the version the page names,
its entry module and the capability modules the page declares (a page that
pins no runtime version and entry fails the runtime check). The
browser dimension (a fresh and a returning load
compared against the page's pinned entry, every document request in the browser,
popups included, held to the site origin before it is sent, and cache reuse
on the returning load observed rather than assumed)
runs only when Playwright resolves from the CLI's own install (install
`@taprootio/site-authoring` and `playwright` together globally and run the
installed `taproot-site` command; a copy run through `npx` cannot see a
global Playwright) and is reported as `unchecked` with that recovery
otherwise. `--wait <seconds>` re-checks
failures once for edge propagation; `--no-browser` skips the browser; `--url`
is a production option, since staging always checks the acknowledged host
with an authorized preview session. Only same-origin assets and the declared
runtime are fetched, and the check is read-only and bounded; `help delivery`
states the limits and verdicts.

### Export a pulled workspace as an offline fixture

From a pulled workspace (or its configured project), run:

```bash
taproot-site validate --init ../authoring-fixture
taproot-site validate ../authoring-fixture
```

The destination must be new, outside the source workspace, and its parent must exist. Use
`taproot-site --config path/to/taproot-site.json validate --init ../authoring-fixture`
to select another source configuration. Initialization needs no credential or
network. It exports editable pages of every template as workspace documents with navigation,
redirects, settings, and version-7 appearance/footer metadata, validates the
result, and leaves the source unchanged. A metadata-only page that navigation,
the footer or a page links to, such as a generated section page, is kept as a
metadata-only entry (`initialized.linkedPages`); other metadata-only pages are
left out (`initialized.skippedPages`).

Exported UUIDs and HTTP(S) origins are deterministic fixture values under
`example.test`; URL credentials, query strings and fragments are removed.
Configuration, credential files, internal state and deployment receipts are
excluded. Authored prose remains. Exports are bounded to 64 MiB, and a failed
validation removes the new output directory.

Required settings omissions are collected in `error.details` with field paths
and the `taproot-site pull` remedy. Present-but-invalid settings keep their
value errors. Pull reports `pages.revisionsRecordedWithoutBodyComparison` and a
human notice when it adopts first revisions without a completed body comparison.
The count excludes new downloads, established revisions and compared bodies;
it is not a claim that an adopted Markdown source matches the site.
