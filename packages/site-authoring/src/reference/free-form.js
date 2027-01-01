import { CLI_BINARY_NAME, DEPLOY_SELECTION_CHECK } from "../constants.js";
import { FREE_FORM_SECTION_REGISTRY } from "../content/free-form-sections.js";
import {
  CONTENT_ERROR_CODES,
  LINK_REL_TOKENS,
  LINK_TARGETS,
  MARK_TYPES,
  NODE_TYPES,
} from "../content/vocabulary.js";
import {
  LEGAL_PLATFORM_LINK_GUIDANCE,
  MARKDOWN_PAGE_TYPES,
  NEW_PAGE_MANIFEST,
  PUBLISH_AT_FIELD_HELP,
  SHARE_IMAGE_FIELD_HELP,
  STRUCTURED_DATA_FIELD_HELP,
} from "../typed-page-reference.js";
import { INTERNAL_PAGE_BASELINE_DIRECTORY, SYSTEM_PAGE_NOT_FOUND_PATH } from "../workspace.js";
import { INLINE_FACTS_REFERENCE, SECTIONS_REFERENCE, SURFACE_STYLE_ATTRIBUTE, TABLE_REFERENCE } from "./free-form-sections.js";

export const FREE_FORM_REFERENCE = Object.freeze({
  type: "free-form",
  displayName: "Free-form page",
  summary:
    "A page whose body is authored as validated ProseMirror, directly or through the supported Markdown subset. It renders no automatic heading: open the body with a '# ' title line.",
  workspace: Object.freeze({
    directory: "pages/",
    newPageManifest: NEW_PAGE_MANIFEST,
    sourceRule: Object.freeze({
      rule: "Each page path has exactly one authoritative editable source. The manifest records its file and sourceFormat.",
      manifestFields: Object.freeze(["file", "sourceFormat", "baseline"]),
      pull: "Pull preserves a tracked source still on disk and creates no second editable source.",
      internalState:
        `${INTERNAL_PAGE_BASELINE_DIRECTORY}/<pageId>.pm.json holds the site's document for tracked Markdown. `
        + "<pageId>.revision.json records the revision a refused pull showed for a recovery push. These files are "
        + "never discovered as a page source or pushed. A reconciled pull rewrites or removes them.",
      formatChange: "Remove the tracked source before writing the other format.",
      formatChangeError: "pages.path_conflict",
      renamedSource: "If a renamed source occupies another page's fallback file, rename or remove it and pull again.",
      renamedSourceError: "pages.source_conflict",
      conflict:
        "A new stored-state revision or supported display date signals a site edit. For stale tracked Markdown, "
        + "pull saves the site version internally and refuses before editing pages/. For .pm.json, pull refreshes the site "
        + "version unless the body or manifest metadata (title, path, description or author) also has local edits. "
        + "Revision covers the stored body, title, path, short description, cover image and share image. Approval, staging and production "
        + "leave authored revisions alone. Publishing a legal page stamps its version and changes its revision.",
      conflictError: "pages.pull_conflict",
      metadata:
        "A .pm.json page's title, path and description live in the manifest. Edit title or description with "
        + "pages meta set <path> --title/--description. Edit Markdown metadata in front matter. Pull keeps local edits "
        + "until push and refuses a concurrent site edit. Descriptions over 160 characters get a search cutoff warning. "
        + "Over 1000 is refused.",
      authorship:
        "The CLI creates pages without an author unless you credit them. pages push lists those pages in pages.authorless. "
        + "Set author: in front matter or use pages meta set <path> --author for .pm.json. Use a site author's handle or "
        + "an eligible member's email. A member becomes the page owner and their site author supplies its default byline. "
        + "authors list includes member-linked site authors, warns when multiple handles share a display name, and refreshes authors.json. "
        + "authors delete <handle> removes an unlinked, unused author and refreshes authors.json. "
        + "In People → Authors, the signed-in site owner can use an added author as their default for future page saves. "
        + "authors add <handle> --name <name> [--email <address>] creates an added author. The email stays private. "
        + "A site author's byline can link to a page on the site (--link-page <path or resourceId>) or a web address "
        + "(--link-url <address>), never both (authors.link_conflict), and show an image from the media library "
        + "(--image <media path or image id>). --same-as <url>, repeated, lists the author's profile links "
        + "(up to 10 https addresses, in order; authors.same_as_invalid). authors set <handle> changes the name, email, "
        + "link, image or profile links, sending only what is passed; --no-link, --no-image, --no-email and "
        + "--no-same-as clear, and --same-as replaces the whole list. It asks for the deployments capability "
        + "because changing the byline or profile links of an author on published pages queues a deployment "
        + "(authors.deployment_refused when that is not allowed). authors.json records "
        + "each author's link, image and sameAs list; authors list leaves the lists out of its result. "
        + "Reusing a handle and name returns existing: true; a link, image or --same-as list is compared only when its "
        + "option is passed. A difference triggers authors.handle_taken and points at authors set. "
        + "Set author: only on a page that has no author. "
        + "A different author triggers pages.author_conflict. Restore the site's author in front matter or with "
        + "pages meta set <path> --author. Use --author \"\" to clear an unsent assignment. "
        + "Offline validate and pages meta set warn pages.author_unverified on authors.json misses. pages push "
        + "and plan check the live list once on a miss. Unknown or ineligible authors trigger pages.author_unknown. "
        + "Text that is neither a handle nor an address triggers pages.author_invalid. "
        // Every page type's help carries this line. Each type's field help holds the details.
        + "displayAuthor chooses the site author shown, and pull records the saved handle. On create, omission or an empty "
        + "value selects the current member owner's default. On update, omission preserves a saved selection and an empty "
        + "value asks for the current default again. pages push reports the resolved handle and whether it used or created "
        + "the member's default author.",
      authorshipErrors: Object.freeze([
        "pages.author_invalid",
        "pages.author_unknown",
        "pages.author_conflict",
        "pages.display_author_invalid",
        "pages.display_author_unknown",
      ]),
      conflictDetail:
        "error.differences is absent when the workspace has no baseline document to compare. An empty list means "
        + "the compared documents match: only metadata changed, such as the title, path, description, cover image or "
        + "display date, or a free-form page's display author or Person setting, which the refusal names. "
        + "Otherwise it lists changed JSON body paths. "
        + "These paths explain the refusal.",
      pushConflict:
        "pages push compares recorded and live revisions when both are known. A mismatch stops all writes and lists "
        + "the recorded revision first in error.alternatives. A refused pull records the revision it showed for a recovery push. "
        + "A later site edit invalidates that recovery. Workspaces without a reconciled revision leave the guard unarmed.",
      pushConflictError: "pages.push_conflict",
      revisionSource:
        "The manifest's baseline.revision comes from bodyRevision on page reads, listings, creates and updates. "
        + "Compare the opaque value directly.",
      conflictRecovery:
        "Either push the local source or delete the local source and pull the site's document. "
        + "Use the same choices when an empty differences list reports a metadata-only change.",
      pushSelection:
        "pages push <path> converts and validates the selected page with every cross-page guard that applies. "
        + "pages push with no path is the command that reports every authored page.",
    }),
    formats: Object.freeze([
      Object.freeze({
        extension: ".md",
        purpose: "Author a page as Markdown with YAML-style front matter.",
        metadata: Object.freeze([
          Object.freeze({
            name: "title",
            type: "string",
            requiredForNew: true,
            inheritedForTracked: true,
          }),
          Object.freeze({
            name: "path",
            type: "string",
            requiredForNew: true,
            inheritedForTracked: true,
            description: "Use an empty value for the home page.",
          }),
          Object.freeze({
            name: "description",
            type: "string",
            requiredForNew: false,
            inheritedForTracked: true,
            defaultForNew: "",
          }),
          Object.freeze({
            name: "author",
            type: "string",
            requiredForNew: false,
            inheritedForTracked: true,
            defaultForNew: "",
            description:
              "A site author's handle (jane-doe) or a member's email address. Omit it for an authorless page; it "
              + "only fills a page that has none, and never replaces one.",
          }),
          Object.freeze({
            name: "publishAt",
            ...PUBLISH_AT_FIELD_HELP,
            requiredForNew: false,
            inheritedForTracked: true,
            defaultForNew: "",
          }),
          Object.freeze({
            name: "displayAuthor",
            type: "string",
            requiredForNew: false,
            inheritedForTracked: true,
            defaultForNew: "",
            description:
              "A site author's handle. The page shows no byline; the person is its author in its structured data. "
              + "An empty value uses the owner's site author when the owner is a current site member. Otherwise it clears the display-author selection. "
              + "Credit from author: <handle> still supplies the author when there is no displayAuthor.",
          }),
          Object.freeze({
            name: "structuredDataPerson",
            type: "boolean",
            requiredForNew: false,
            inheritedForTracked: true,
            defaultForNew: true,
            description: "false leaves the author out of the page's structured data; true restores it.",
          }),
          Object.freeze({
            name: "shareImage",
            ...SHARE_IMAGE_FIELD_HELP,
            requiredForNew: false,
            inheritedForTracked: true,
            defaultForNew: "",
          }),
          Object.freeze({
            name: "structuredData",
            ...STRUCTURED_DATA_FIELD_HELP,
            requiredForNew: false,
            inheritedForTracked: true,
          }),
          Object.freeze({
            name: "template",
            type: "string",
            requiredForNew: false,
            inheritedForTracked: false,
            defaultForNew: "free-form",
            description: `Other templates: ${MARKDOWN_PAGE_TYPES.join(", ")}; see '${CLI_BINARY_NAME} help pages'.`,
          }),
        ]),
      }),
      Object.freeze({
        extension: ".pm.json",
        purpose:
          "Edit a pulled page as a raw ProseMirror document. The page must already have a manifest entry for metadata.",
        metadata: Object.freeze([]),
        metadataSource:
          "Read page metadata from .taproot-site-manifest.json at the workspace root. "
          + "publishAt, displayAuthor, structuredDataPerson: pages meta set <path> --publish-at/--display-author/--structured-data-person. "
          + "A share image is the manifest entry's shareImageId: pages meta set <path> --share-image <imageId>. "
          + `For JSON-LD overrides add structuredData to the ProseMirror root beside type and content. See '${CLI_BINARY_NAME} help structured-data'.`,
      }),
    ]),
    systemPages:
      `Home and ${SYSTEM_PAGE_NOT_FOUND_PATH} are ordinary editable pages. Taproot seeds both, so they are update-only `
      + "and their paths are immutable.",
  }),
  document: Object.freeze({
    root: Object.freeze({ type: "doc", content: "array of supported block nodes" }),
    nodes: NODE_TYPES,
    marks: MARK_TYPES,
    // TR01420: hardBreak is listed in nodes, so say how Markdown writes one.
    hardBreak: "In Markdown, end a line with a backslash or two spaces for a hard break.",
    // TR01190: what a link mark's rel and target publish as.
    links: Object.freeze({
      markdown: '[Shop](https://shop.example){rel="sponsored nofollow" target="_blank"}',
      rel: LINK_REL_TOKENS,
      target: LINK_TARGETS,
      default:
        "A link with no rel is followed, whether it goes to this site or another. Choose nofollow, sponsored "
        + "(paid or affiliate), or ugc (written by someone else) for a link that should not pass endorsement; the "
        + "choice is per link, internal links included.",
      markdownRule:
        'Write {rel="…" target="…"} directly after the link\'s closing parenthesis: either attribute alone or both, '
        + 'each double-quoted once. rel is space-separated; an external web address opens in a new tab on its own, target="_blank" opens a new tab for any link, and target="_self" keeps a link in the same tab.',
      pmJson:
        'In .pm.json, a link mark carries attrs.rel (a space-separated string, or null) and attrs.target ("_blank" '
        + 'opens a new tab and publishes with noopener noreferrer added, "_self" keeps the same tab, and null leaves it to the default: an absolute http(s) link to another site opens in a new tab, and any other link keeps the same tab).',
      refusals:
        `Any other rel token, opener included, is refused (${CONTENT_ERROR_CODES.linkRel}); so is another target `
        + `(${CONTENT_ERROR_CODES.linkTarget}). The editor's old default, "noopener noreferrer nofollow", reads as no choice.`,
    }),
    blockquotes: Object.freeze({
      appearance: "Native blockquotes fill their containing section or column, with a visible themed start border, padding and lead typography in the page's current theme context.",
      attribution: "Keep an attribution as a separate final quoted paragraph. Existing emphasis or a leading dash is optional. Attribution is ordinary quote content; the renderer does not infer it from the last paragraph or the following paragraph, and a person's name does not belong in cite.",
      example: "> Only the outside portion of the double-pane glass was broken, so that's what he fixed!\n>\n> Jeana Baca, Google review",
      metadata: "For a caption outside the quote panel, use optional attribution (a name or organization without introductory punctuation), sourceTitle (the work title) and cite (the source URL). Ordinary > Markdown is unchanged. Existing final quoted paragraphs stay body content; no attribution is inferred or moved.",
      attrs: Object.freeze([
        ...Object.entries(FREE_FORM_SECTION_REGISTRY.blockquote.attrs).map(([name, definition]) => Object.freeze({ name, ...definition })),
        SURFACE_STYLE_ATTRIBUTE,
      ]),
      valuePolicy: "All fields are optional; absent or null means omitted. Supplied values must be nonblank single-line plain text, with no control characters. Values are retained exactly, never truncated or rewritten. Unknown settings are refused at their attribute path.",
      urlPolicy: "cite accepts only an explicit HTTP or HTTPS address or a root-relative path beginning with one slash. Protocol-relative, mailto, tel, script/data URLs and backslashes are refused. The URL is never fetched. Root-relative and same-site sources stay in the same tab; off-site HTTP(S) sources open in a new tab with the usual accessible cue.",
      markdownSyntax: `${FREE_FORM_SECTION_REGISTRY.blockquote.markdown.open} {JSON attrs}\nordinary Markdown without an extra > prefix\n${FREE_FORM_SECTION_REGISTRY.blockquote.markdown.close}`,
      metadataExample: `${FREE_FORM_SECTION_REGISTRY.blockquote.markdown.open} {"attribution":"Aldous Huxley","sourceTitle":"Brave New World","cite":"https://www.huxley.net/bnw/four.html"}\nWords can be like X-rays.\n${FREE_FORM_SECTION_REGISTRY.blockquote.markdown.close}`,
      pmJsonExample: Object.freeze({
        type: FREE_FORM_SECTION_REGISTRY.blockquote.nodeType,
        attrs: Object.freeze({ surfaceStyle: "paper", attribution: "Aldous Huxley", sourceTitle: "Brave New World", cite: "https://www.huxley.net/bnw/four.html" }),
        content: Object.freeze([{ type: "paragraph", content: [{ type: "text", text: "Words can be like X-rays." }] }]),
      }),
      placement: "The envelope has the same nesting and placement limits as ordinary quotes. Sections and tables cannot be placed inside it. Fenced-code markers stay code; malformed, orphan and unclosed quote markers are refused with the source line.",
      roundTrip: "Fresh pull writes .pm.json with these attrs. An unchanged push sends no write. A tracked .md stays byte-identical on push and pull; remote JSON and the internal baseline retain metadata. A browser metadata change raises the existing tracked-Markdown conflict and refuses a stale push. There is no reverse Markdown exporter.",
    }),
    // TR01220: a free-form page prints no title, so its first level-1 heading is the h1.
    headings: Object.freeze({
      rule:
        "A free-form page renders no automatic heading: its title is not printed on the page. "
        + "A level-1 heading ('#' in Markdown) becomes the page's h1 when no earlier content has claimed it, so open the Markdown with '# Page title'. A "
        + "structured page (article, recipe, album, place review) prints its title as the h1, so its body starts at '## '.",
      claimedFirst:
        "The first title on the page claims the h1: a hero-section with a title, an image-banner with overlay text that opens the page, or a '# ' heading. "
        + "Anything that comes later publishes as an h2, a hero-section title included, and validate reports it as seo.h1_demoted, so put the hero first when it should be the h1. Without a hero or banner, write the '# ' heading yourself. "
        + "validate cannot see an integration placement's rendered h1 (a placement has no HTML in the document), so an earlier placement can make a '# ' heading or a hero title render as an h2 without an seo.h1_demoted finding, "
        + "and a page whose only h1 comes from a placement can still receive seo.h1_missing; check the published page. Adopted fragments are different: their stored HTML is visible to validate and can trigger seo.h1_demoted.",
      laterHeadings:
        "Any later '# ' heading renders as an h2, like the other top-level sections, never as a second h1, "
        + "and the other headings are renumbered so none skips a level.",
      depth: `The Markdown subset accepts levels 1 to 4; a deeper heading is refused (${CONTENT_ERROR_CODES.headingDepth}).`,
      example: "# Visit the studio\n\nWe are open every day.\n\n## Hours\n\nMonday to Friday, 6 AM to 7:30 PM.",
    }),
    // TR01224: the default for a policy written as a free-form page.
    legalAndPrivacyPages: Object.freeze({
      ...LEGAL_PLATFORM_LINK_GUIDANCE,
      choosing:
        `A policy that needs a version and an effective date is a legal page; see '${CLI_BINARY_NAME} help page legal' for draft editing and app approval.`,
    }),
    componentNode: Object.freeze({
      type: "componentBlock",
      attrs: Object.freeze({
        componentType: "one of the listed component identifiers",
        componentData: "JSON string containing that component's data object",
      }),
    }),
    integrationPlacementNode: Object.freeze({
      type: "integrationPlacement",
      attrs: Object.freeze({
        placementId: "New UUID for a new or copied placement; retain identity when moving within the same page.",
        installationId: "UUID of the eligible installation consented for this site.",
        componentId: "Component identifier from the installation's consented manifest.",
        config: "JSON string validated against the component's bounded configuration schema.",
        configurationRevision: "Server-assigned revision. Preserve when unchanged; omit after editing config or copying.",
      }),
      authority: "The caller needs permission to edit the host page; installation management alone is insufficient.",
    }),
    tableNode: TABLE_REFERENCE,
    inlineFactsNode: INLINE_FACTS_REFERENCE,
    integrationFragmentNode: Object.freeze({
      type: "integrationFragment",
      note: "Adopted integration content: preserved or deleted, never authored.",
    }),
  }),
  // TR01420: the section reference lives in 'help sections' so this topic stays within the output limit.
  sectionsPointer: `See '${CLI_BINARY_NAME} help sections' for :::section fields, photo backgrounds, decorations and block placement.`,
  columns: Object.freeze({
    pageType: "free-form",
    placement: "Directly inside a top-level section only. Each region contains ordinary flow blocks; no nested layouts or full-width bands.",
    node: FREE_FORM_SECTION_REGISTRY.columns,
    region: FREE_FORM_SECTION_REGISTRY.column,
    markdownSyntax: ':::section {}\n:::columns {"ratio":"40-60"}\n:::column {}\nFirst region\n:::endcolumn\n:::column {}\nSecond region\n:::endcolumn\n:::endcolumns\n:::',
    defaults: "Two equal columns. Omit default count and ratio. Three columns must be equal.",
    responsive: "Columns stack in source order when the containing section cannot fit every region.",
    markers: "Headers require JSON objects and no indentation or trailing text. Region options are {}. Fenced code keeps markers literal; a leading backslash escapes a marker. Close every region and layout explicitly before the section.",
    transport: "Existing whole-response and workspace input limits still apply. Pull writes JSON and does not convert it back to Markdown.",
  }),
  tables: TABLE_REFERENCE,
  inlineFacts: INLINE_FACTS_REFERENCE,
  workflow: Object.freeze([
    Object.freeze({
      command: `${CLI_BINARY_NAME} pages push`,
      result: "Create or update an unapproved draft. Name the changed page paths (pages push <page-path>): with none, every "
        + "workspace page is sent.",
    }),
    Object.freeze({
      command: `${CLI_BINARY_NAME} approve [page-path...]`,
      result: "Approve drafts so they can be selected for staging. Name the changed pages: with none, every eligible "
        + "tracked draft is approved.",
    }),
    Object.freeze({
      command: `${CLI_BINARY_NAME} deploy --staging`,
      result: "Build the staging release and preview automatic redirects for selected page moves. siteHealth reports "
        + `stored Site Health warnings. Before running it, ${DEPLOY_SELECTION_CHECK}.`,
    }),
    Object.freeze({
      command: `${CLI_BINARY_NAME} health --staging`,
      result: "Read the staged release's Site Health findings with a fix for each, and fix every new one (stage again to refresh the report).",
    }),
    Object.freeze({
      command: `${CLI_BINARY_NAME} deploy --production`,
      result: "Promote the staged release. Automatic page redirects go live and become path history.",
    }),
  ]),
});

export function getSectionsReference() {
  return SECTIONS_REFERENCE;
}
