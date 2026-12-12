import { readFileSync } from "node:fs";

import { CLI_BINARY_NAME } from "../constants.js";
import {
  FIXTURE_CONTRACT_VERSION,
  FIXTURE_DELIVERY_ORIGIN_DOMAIN,
  FIXTURE_MANIFEST_FILE_NAME,
  FIXTURE_MAXIMUM_DELIVERY_ORIGINS,
  FIXTURE_METADATA_FIELDS,
  FIXTURE_OPTIONAL_ROOT_FIELDS,
  FIXTURE_REQUIRED_ROOT_FIELDS,
  SHIPPED_FIXTURE_NAME,
} from "../fixture-contract.js";
import { FORMS_DIRECTORY, FORM_FILE_EXTENSION } from "../forms-contract.js";
import { REDIRECTS_FILE_NAME } from "../redirects-contract.js";
import { SETTINGS_GROUPS } from "../settings-catalog.js";
import { PAGE_TEMPLATES } from "../typed-pages.js";
import {
  MANIFEST_VERSION,
  NAVIGATION_FILE_NAME,
  PAGES_DIRECTORY,
  PAGE_SOURCE_EXTENSIONS,
  PAGE_WORKSPACE_MODE_EDITABLE,
  PAGE_WORKSPACE_MODE_METADATA_ONLY,
  SETTINGS_DIRECTORY,
  pageSourceFormat,
} from "../workspace.js";

export const FIXTURE_REFERENCE = Object.freeze({
  title: "Offline fixture manifest contract",
  summary:
    `${FIXTURE_MANIFEST_FILE_NAME} binds a directory laid out like a pulled workspace to deterministic identities, `
    + "so validate can prove it with no credential, no network, and no write.",
  usage: `${CLI_BINARY_NAME} validate [<fixture-directory>]`,
  details: Object.freeze([
    `Required root fields: ${FIXTURE_REQUIRED_ROOT_FIELDS.join(", ")}.`,
    `Optional root fields: ${FIXTURE_OPTIONAL_ROOT_FIELDS.join(", ")}. Appearance and footer metadata, when present, `
    + "must match the local settings. Snapshot times and deployments are not live evidence. Other root fields are refused.",
    `The optional forms root field is { items: { <key>: { id, version } } }: 'forms pull' also records a settings baseline, which a fixture does not carry. Each key `
    + `names a ${FORMS_DIRECTORY}/<key>${FORM_FILE_EXTENSION} that must validate as in 'help forms', and no form file `
    + "may sit beside them unbound.",
    `manifestVersion must be ${MANIFEST_VERSION}; fixture.contractVersion must be ${FIXTURE_CONTRACT_VERSION}.`,
    "siteId, every pageId and resourceId, every settings entityId, and every fixture.imageIds entry is a canonical "
    + "lowercase UUID. They are deterministic fixture identities, not identities from a live site.",
    `Each pages[] entry binds one editable page source: pageId, resourceId, path, title, templateType `
    + `(${Object.values(PAGE_TEMPLATES).map((template) => template.wireType).join(", ")}; the source must be that template), file, `
    + `sourceFormat, and workspaceMode ${PAGE_WORKSPACE_MODE_EDITABLE}. Album images and the cover image must be `
    + "listed in fixture.imageIds. "
    + "status, hasDraft, isGenerated, and description are recorded by pull and not read: the page key set "
    + "stays open so a fixture from a newer pull is not refused. The homepage's path is the empty string. "
    + `An entry with workspaceMode ${PAGE_WORKSPACE_MODE_METADATA_ONLY} names a page the fixture has no source for, `
    + "such as a generated section page navigation links to: pageId, resourceId and path, and no file.",
    `file lives under '${PAGES_DIRECTORY}/' and ends in ${PAGE_SOURCE_EXTENSIONS.join(" or ")}; sourceFormat must be `
    + `the format that extension implies (${
      PAGE_SOURCE_EXTENSIONS.map((extension) => `${extension} is '${pageSourceFormat(`page${extension}`)}'`).join(
        ", ",
      )
    }).`,
    "No two page entries share a pageId, resourceId, file, or path; every declared source must exist; every "
    + `source under '${PAGES_DIRECTORY}/' must be declared; and each entry's path must equal the path its source `
    + "declares — a Markdown source's front-matter 'path:' wins, and the entry's value applies only when the "
    + "front matter omits it.",
    "pages must declare at least one entry, pagesTruncated must be false, and settingsSkipped must be empty: a "
    + "partial snapshot is not a fixture.",
    `navigation binds { file: "${NAVIGATION_FILE_NAME}", items }, and items must equal the tree's own item count.`,
    `redirects binds { file: "${REDIRECTS_FILE_NAME}", revision, entries }, and entries must equal the map's own `
    + "entry count. The revision is a deterministic 64-character lowercase hex placeholder, like every other "
    + "identity in a fixture: it proves the shape, never a live read. No redirect source may be a page in the "
    + `same fixture. See '${CLI_BINARY_NAME} help redirects' for the entry contract.`,
    `settings binds all ${SETTINGS_GROUPS.length} authorable groups, each with settingsType, file, and entityId: ${
      SETTINGS_GROUPS.map((group) => `${group.settingsType} to '${SETTINGS_DIRECTORY}/${group.file}'`).join("; ")
    }.`,
    `The fixture block carries ${FIXTURE_METADATA_FIELDS.join(", ")}. Every image a page references by imageId must `
    + "be listed in fixture.imageIds, and every absolute delivery URL a page uses must sit on a declared origin. "
    + "A Markdown media path resolves through the fixture's own .taproot-site-media.json, as in a workspace; "
    + "without one, no media path resolves. "
    + "videoIds is optional: list the ready videos a page may place with a video component, and validate refuses a "
    + "video component whose videoId is not listed. A live push makes the same check against the site's video library.",
    `Each deliveryOrigins entry is an origin-only HTTPS URL (no path, query, fragment, or credentials) on `
    + `${FIXTURE_DELIVERY_ORIGIN_DOMAIN} or a subdomain of it, at most ${FIXTURE_MAXIMUM_DELIVERY_ORIGINS} of them, `
    + "with no duplicates. Fixtures are copied and shipped, so a real delivery host in one would be a live "
    + "reference in every copy.",
    "validate reads the fixture and writes nothing to it. Copy the directory somewhere writable before editing it.",
    "validate --init <new-directory> exports the current pulled workspace as a validated version-7 fixture with "
    + "appearance and footer metadata. Run from the workspace or its configured project; --config may select the source.",
    "Initialization keeps editable pages of every template as workspace documents. A metadata-only page that "
    + "navigation, the footer or a page links to is kept as a metadata-only entry (initialized.linkedPages); other "
    + "metadata-only pages are left out (initialized.skippedPages). It never copies credentials, "
    + "internal reconciliation state, or deployment receipts. UUIDs and HTTP(S) origins are replaced with deterministic "
    + "fixture identities and example.test origins; URL credentials, queries and fragments are removed. Authored prose is retained.",
    "The destination must be outside the source workspace and must not exist; its parent must already exist without symlinks. Exports are bounded to 64 MiB. "
    + "The source is unchanged; a failed fixture validation removes the newly created output.",
    "Missing required settings are reported together in error.details with field paths and the pull remedy, "
    + "separately from present-but-invalid values.",
  ]),
});

// Cache a missing manifest too. Pruned installs still need every verb to load (TR00647).
let shippedFixtureManifestCache;

export function shippedFixtureManifest() {
  shippedFixtureManifestCache ??= { value: readShippedFixtureManifest() };
  return shippedFixtureManifestCache.value;
}

function readShippedFixtureManifest() {
  try {
    return JSON.parse(readFileSync(
      new URL(`../../examples/${SHIPPED_FIXTURE_NAME}/${FIXTURE_MANIFEST_FILE_NAME}`, import.meta.url),
      "utf8",
    ));
  } catch {
    // Missing, unreadable, or not JSON. The contract the topic states is
    // derived from constants and stays complete without an example, so
    // `help fixture` answers rather than fails.
    return undefined;
  }
}
