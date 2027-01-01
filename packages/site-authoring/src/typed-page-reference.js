import { LEGAL_ROLE_MEMBERSHIP_TERMS, LEGAL_ROLE_OTHER_NOTICE, TAPROOT_OWNED_LEGAL_ROLES } from "./legal-roles.js";
import { CLI_BINARY_NAME } from "./constants.js";
import { SHARE_IMAGE_MINIMUM } from "./_shared/share-image-shape.js";
import { RECIPE_STEP_CONTRACT } from "./_shared/recipe-step-contract.js";
import { STRUCTURED_DATA_FRONT_MATTER_EXAMPLE } from "./structured-data.js";
import {
  frontMatterKeysFor,
  PLACE_REVIEW_RATINGS,
  RECIPE_STEP_UNSUPPORTED,
  TEMPLATE_ALBUM,
  TEMPLATE_ARTICLE,
  TEMPLATE_GENERATED,
  TEMPLATE_PLACE_REVIEW,
  TEMPLATE_RECIPE,
} from "./typed-pages.js";
import { MANIFEST_FILE_NAME, PAGE_SOURCE_FORMAT_PROSEMIRROR, PAGE_WORKSPACE_MODE_EDITABLE, PAGES_DIRECTORY } from "./workspace.js";

/**
 * `help page <type>` for the four templates beyond free-form (TR00893).
 *
 * The front-matter fields are read from `typed-pages.js`, the module that
 * enforces them, so the reference cannot list a field the parser refuses. The
 * worked examples are checked against that same parser by the test suite.
 */

export const PUBLISH_AT_FIELD_HELP = Object.freeze({
  type: "YYYY-MM-DD or YYYY-MM-DDTHH:MM",
  required: false,
  description:
    "When the page should publish, on the site's clock; a date alone uses the site's default publish time. A push saves "
    + "it but schedules nothing: run approve <page> --publish-at, or schedule set. An empty value clears it, and omitting "
    + `it keeps the saved one. See '${CLI_BINARY_NAME} help schedule'.`,
});

export const SHARE_IMAGE_FIELD_HELP = Object.freeze({
  type: "media reference",
  required: false,
  description:
    "A file recorded by 'media upload', e.g. media/share.jpg. Link previews use it, and it does not appear in the page. "
    + `${SHARE_IMAGE_MINIMUM.width} × ${SHARE_IMAGE_MINIMUM.height} or larger, about 1.91:1, shows best `
    + "(seo.share_image_shape). Omit it to keep the saved one; an empty value clears it.",
});

export const STRUCTURED_DATA_FIELD_HELP = Object.freeze({
  type: "inline JSON object",
  description: `Use one line, for example ${STRUCTURED_DATA_FRONT_MATTER_EXAMPLE}. Omit the field to keep the saved patch or use {} to clear it. See '${CLI_BINARY_NAME} help structured-data'.`,
});

export const NEW_PAGE_MANIFEST = Object.freeze({
  guidance: `After writing the .pm.json source, add an entry to pages in ${MANIFEST_FILE_NAME}. `
    + "Use the site's page path and the file path relative to the workspace. Choose a title and optionally add a description. "
    + "The first successful pages push records the page IDs, the editable workspace mode and the baseline.",
  example: Object.freeze({
    path: "example",
    file: `${PAGES_DIRECTORY}/example.pm.json`,
    sourceFormat: PAGE_SOURCE_FORMAT_PROSEMIRROR,
    workspaceMode: PAGE_WORKSPACE_MODE_EDITABLE,
    title: "Example page",
  }),
});

export function formatNewPageManifest({ guidance, example }) {
  return `\nNew .pm.json page\n  ${guidance}\n  ${JSON.stringify(example)}\n`;
}

const FIELD_HELP = Object.freeze({
  title: { type: "string", required: true, description: "The page title." },
  path: {
    type: "string",
    required: true,
    description:
      "URL path, e.g. journal/first-post. Each segment starts with a letter or digit and uses only letters, digits, '.', '_' and '-'.",
  },
  description: {
    type: "string",
    required: false,
    description: "Short description used in listings and search results.",
  },
  template: {
    type: "string",
    required: true,
    description: "Selects the template. A page's template never changes after it is created.",
  },
  author: {
    type: "string",
    required: false,
    description:
      "Credits the page to a site author by handle (jane-doe) or to a site member who can create pages by email "
      + "address. Pages are authorless unless you name one, and an author already on the page is never replaced. "
      + "'authors list' shows who can be named; 'authors add' creates a site author without an account.",
  },
  structuredData: { ...STRUCTURED_DATA_FIELD_HELP, required: false },
  tags: {
    type: "JSON array of names",
    required: false,
    description:
      'Set topic tags with a list such as ["Trail running", "PNW"]. Omit tags to preserve the site\'s assignment. '
      + "An unchanged pulled list is also omitted from the save. Set [] to clear topic tags. "
      + "To replace a list on an existing page, pull first and use a key with site.tags.manage.",
  },
  displayDate: {
    type: "YYYY-MM-DD",
    required: false,
    description:
      "The date the page is about or was originally published. Set it to preserve an imported date; omit it to use the "
      + "first publication date. An empty value clears it.",
  },
  publishAt: PUBLISH_AT_FIELD_HELP,
  displayAuthor: {
    type: "site author handle",
    required: false,
    description:
      "The site author's handle, such as jane-doe. The value none is a handle. A member's email address is refused. "
      + "Choose a separate added author before publishing under a pen name. Omit the key to keep the saved value. A quoted empty value "
      + "(\"\") uses the owner's site author when the owner is a current site member. Otherwise it clears the selection. Credit from "
      + "author: <handle> still supplies the byline when there is no displayAuthor. A bare key is refused. "
      + "An unknown handle is refused (pages.display_author_unknown); offline validate only warns "
      + "(pages.display_author_unverified) about one authors.json lacks.",
  },
  structuredDataPerson: {
    type: "true or false",
    required: false,
    description:
      "Omit it to keep the page's current setting. true restores the Person that describes the page's author to search "
      + "engines, and false leaves it out; only true and false are accepted (pages.structured_data_person_invalid). A "
      + "page with no author has no Person, so there is nothing to leave out. The visible byline does not change. "
      + "On a place review, false describes a place review to search engines as an article.",
  },
  articleEnd: {
    type: "true or false",
    required: false,
    description:
      "Use false to hide the site's article-end call to action for this page. Omit the value or use true to follow the site rules. "
      + "If the page already exists, pull its current preference before changing it.",
  },
  coverImage: {
    type: "media reference",
    required: false,
    description:
      "A file recorded by 'media upload', e.g. media/cover.jpg. The site requires the cover to be one of the page's own "
      + "images, so the same file must also appear in the body, introduction or album images "
      + "(pages.cover_image_unused). Omit it for automatic selection; an empty value clears it.",
  },
  shareImage: SHARE_IMAGE_FIELD_HELP,
  prepTimeMinutes: { type: "whole number", required: false, description: "Preparation time in minutes." },
  cookTimeMinutes: { type: "whole number", required: false, description: "Cooking time in minutes." },
  servings: { type: "whole number", required: false, description: "Number of servings." },
  recipeCategory: { type: "string", required: false, description: "For example Dessert." },
  recipeCuisine: { type: "string", required: false, description: "For example American." },
  cookingMethod: { type: "string", required: false, description: "For example Baking." },
  seamless: { type: "true | false", required: false, description: "Overrides the site's seamless-album setting." },
  borderWidth: {
    type: "whole number 0-20",
    required: false,
    description: "Overrides the site's album border width in pixels.",
  },
  placeId: {
    type: "UUID",
    required: true,
    description:
      "The Taproot place being reviewed. The site fills in its name, address and coordinates from this record. Find "
      + "it with 'places search <name and city>' and 'places select <googlePlaceId> <sessionToken>'. The site publishes the "
      + "place's category in the byline; change it for this site with "
      + "'places category set <placeId> <category>'. A category override affects the release alone, never the "
      + "page's stored revision.",
  },
  place: {
    type: "UUID",
    required: false,
    description:
      "The Taproot place an article or album is about, found the same way as a place review's placeId. Omit it to "
      + "leave the page's place as it is; an empty value clears it.",
  },
  rating: {
    type: Object.keys(PLACE_REVIEW_RATINGS).join(" | "),
    required: true,
    description: "The reviewer's verdict.",
  },
});

const ARTICLE_INTRO = "We parked at the end of the gravel road and walked the last mile.";
const ARTICLE_TRANSITION = "The path forks just past the first footbridge.";
const ARTICLE_CLOSE = "We reached the trailhead just as the sun cleared the ridge.";
const ARTICLE_FORM = JSON.stringify({ formKey: "newsletter", layout: "compact" });
const ARTICLE_CTA = JSON.stringify({
  heading: "Plan your hike",
  buttonText: "See the trail guide",
  buttonUrl: "/trail-guide",
});

const ARTICLE_EXAMPLE = `---
title: How we found the trailhead
path: journal/how-we-found-the-trailhead
description: A short note about the first hike.
template: article
displayDate: 2023-06-18
coverImage: media/trailhead.jpg
---

${ARTICLE_INTRO}

\`\`\`component:form
${ARTICLE_FORM}
\`\`\`

${ARTICLE_TRANSITION}

\`\`\`component:cta
${ARTICLE_CTA}
\`\`\`

${ARTICLE_CLOSE}

![The trailhead at dawn](media/trailhead.jpg)
`;

const RECIPE_EXAMPLE = `---
title: Lemon bars
path: recipes/lemon-bars
template: recipe
displayDate: 2022-11-04
prepTimeMinutes: 15
cookTimeMinutes: 35
servings: 16
recipeCategory: Dessert
recipeCuisine: American
cookingMethod: Baking
---

Tart, sweet, and easy to double.

> Let the crust cool before slicing. Add longer notes or photos here.

## Ingredients

### Crust

- 2 cups flour
- 1/2 cup powdered sugar

### Filling

- 4 eggs
- 1 1/2 cups sugar

## Instructions

1. Press the **crust** into a pan and bake for 20 minutes.
2. Whisk the filling and pour it over the *warm* crust.\\
   Check it after 15 minutes.

   Bake until set. See the [baking temperature guide](/baking){title="Baking temperatures"}.
`;

const ALBUM_EXAMPLE = `---
title: Weekend at the lake
path: albums/lake-weekend
template: album
displayDate: 2023-07-01
seamless: true
---

Three days, one cabin.

## Images

![Sunrise over the dock](media/dock.jpg)
![Canoes on the shore](media/canoes.jpg)
`;

const PLACE_REVIEW_EXAMPLE = `---
title: Corner Cafe
path: reviews/corner-cafe
template: place-review
placeId: 0198a3f2-7c4e-4a10-9b2d-3f6e5d4c3b2a
rating: will-return
---

The espresso is excellent and the pastries sell out by ten.
`;

// The id `media upload` records for a file, shown here as a stand-in.
const EXAMPLE_IMAGE_ID = "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1";

const paragraphNode = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const PARAGRAPH = (text) => ({ type: "doc", content: [paragraphNode(text)] });

function documentExample(template, extra, data) {
  return { template, ...extra, data };
}

const TYPE_DETAILS = Object.freeze({
  [TEMPLATE_ARTICLE]: {
    displayName: "Article",
    summary: "A dated post: a title, an optional cover image, and a rich-text body. The template for blog posts.",
    body: "Everything after the front matter is the article body, in the same Markdown subset as a free-form page. "
      + "Between paragraphs, open a Markdown fence with component:form and put {\"formKey\":\"newsletter\",\"layout\":\"compact\"} inside it. "
      + "Use component:cta the same way for a call to action. Either component renders as a block at that position. "
      + "See 'help component form', 'help component cta' and 'help forms'.",
    note: "In .pm.json, put a componentBlock node in data.body.content between paragraphs. Set attrs.componentType "
      + "to the component type and attrs.componentData to the JSON string for its fields. See 'help components' for types such as form and cta. "
      + "For a reusable section, place the block directly in data.body.content with componentType section and only a reusableKey in componentData. "
      + "See 'help sections' and 'help settings'. A compact Form block needs a form whose only fields are a required email and, optionally, one consent field.",
    markdownExample: ARTICLE_EXAMPLE,
    documentExample: documentExample(
      TEMPLATE_ARTICLE,
      { displayDate: "2023-06-18", coverImageId: EXAMPLE_IMAGE_ID },
      {
        body: {
          type: "doc",
          content: [
            paragraphNode(ARTICLE_INTRO),
            { type: "componentBlock", attrs: { componentType: "form", componentData: ARTICLE_FORM } },
            paragraphNode(ARTICLE_TRANSITION),
            { type: "componentBlock", attrs: { componentType: "cta", componentData: ARTICLE_CTA } },
            paragraphNode(ARTICLE_CLOSE),
            {
              type: "taprootImage",
              attrs: { imageId: EXAMPLE_IMAGE_ID, src: "", urls: [], alt: "The trailhead at dawn", width: 1600, height: 900 },
            },
          ],
        },
      },
    ),
    dataFields: ["body: ProseMirror document (required, not empty)", "place: UUID of a Taproot place (optional; \"\" clears it)"],
  },
  [TEMPLATE_RECIPE]: {
    displayName: "Recipe",
    summary: "Structured ingredients and steps with times, servings and category, published with recipe markup.",
    body:
      "Text before '## Ingredients' is the optional introduction. It accepts paragraphs, headings, lists, quotes, "
      + "code, images, tables and components. Sections and inline facts are refused (pages.node_unsupported_for_template). "
      + "'## Ingredients' holds text bullets, optionally grouped by '### Group name'. '## Instructions' holds a list "
      + "whose items are steps, optionally grouped by '### Section name'. Use plain text for group and section names. "
      + "Indent later paragraphs to the start of the step text. Use both level-2 headings in that order.",
    stepContract: Object.freeze({
      ...RECIPE_STEP_CONTRACT,
      errorCode: RECIPE_STEP_UNSUPPORTED,
      guidance: "Use paragraphs and line breaks. Put notes, tips, quotes and photos in the introduction. "
        + "Unsupported blocks, marks and attributes are refused by validate and pages push. "
        + "The CLI reports the file, section and step, plus the source line for Markdown.",
    }),
    markdownExample: RECIPE_EXAMPLE,
    documentExample: documentExample(
      TEMPLATE_RECIPE,
      { displayDate: "2022-11-04" },
      {
        introductionBody: PARAGRAPH("Tart, sweet, and easy to double."),
        ingredientGroups: [{
          name: "Crust",
          ingredients: [{ rawText: "2 cups flour", quantity: "", unit: "", name: "", parsed: false }],
        }],
        instructionSections: [{
          name: "",
          stepBodies: [{
            type: "doc",
            content: [{
              type: "paragraph",
              content: [
                { type: "text", text: "Press the crust into a pan.", marks: [{ type: "bold" }] },
                { type: "hardBreak" },
                { type: "text", text: "Bake until set.", marks: [{ type: "underline" }] },
              ],
            }, {
              type: "paragraph",
              content: [{
                type: "text",
                text: "Read the baking temperature guide.",
                marks: [{ type: "link", attrs: { href: "/baking", title: "Baking temperatures" } }],
              }],
            }],
          }],
        }],
        prepTimeMinutes: 15,
        cookTimeMinutes: 35,
        servings: 16,
        recipeCategory: "Dessert",
        recipeCuisine: "American",
        cookingMethod: "Baking",
      },
    ),
    dataFields: [
      "introductionBody: ProseMirror document (optional)",
      "ingredientGroups: [{ name, ingredients: [{ rawText, quantity, unit, name, parsed }] }]; at least one ingredient",
      "instructionSections: [{ name, stepBodies: [ProseMirror document] }]. Include at least one step. Every step must contain text.",
      "prepTimeMinutes, cookTimeMinutes, servings: whole numbers; recipeCategory, recipeCuisine, cookingMethod: strings",
    ],
    note:
      "A Markdown source supplies each ingredient as text only, so it publishes as written. A .pm.json source may also "
      + "carry quantity, unit and name with parsed: true. The site-wide recipeJumpControl sets the Jump to recipe "
      + "control beside the date in the public recipe byline. recipeTagsContent chooses the bar contents and recipeTagsIcon sets its icon. "
      + "See help settings for these choices, the bar colors and metadata destinations. A default-height sticky header can cover the top of the card after a jump to "
      + "#recipe. Member-only recipes have no jump control. Opening a URL with #recipe before the card decrypts can "
      + "leave the reader at the top of the page. Public recipes publish recipe markup with ingredients and steps "
      + "even without an author. Google recommends a credited author for recipe rich results.",
  },
  [TEMPLATE_ALBUM]: {
    displayName: "Album",
    summary: "A gallery of images with an optional introduction and per-album layout overrides.",
    body:
      "Text before '## Images' is the introduction (optional). '## Images' holds one '![caption](media/file.jpg)' line "
      + "per image, in display order, each recorded by 'media upload'. It is the only level-2 heading allowed. The "
      + "introduction takes paragraphs, headings, lists, quotes, code, images, tables and components, but not sections "
      + "or inline facts (pages.node_unsupported_for_template).",
    markdownExample: ALBUM_EXAMPLE,
    documentExample: documentExample(
      TEMPLATE_ALBUM,
      { displayDate: "2023-07-01" },
      {
        introductionBody: PARAGRAPH("Three days, one cabin."),
        images: [{
          imageId: EXAMPLE_IMAGE_ID,
          caption: "Sunrise over the dock",
          width: 1600,
          height: 900,
        }],
        seamless: true,
      },
    ),
    dataFields: [
      "introductionBody: ProseMirror document (optional)",
      "images: [{ imageId, caption, width, height }]; at least one",
      "seamless: true | false and borderWidth: 0-20 (optional; omitted inherits the site default)",
      "place: UUID of a Taproot place (optional; \"\" clears it)",
    ],
  },
  [TEMPLATE_PLACE_REVIEW]: {
    displayName: "Place review",
    summary: "A review of a place with a three-step rating; its address card opens the place on Google Maps, and its location byline opens the site's map page when it has one.",
    body: "Everything after the front matter is the review body.",
    markdownExample: PLACE_REVIEW_EXAMPLE,
    documentExample: documentExample(
      TEMPLATE_PLACE_REVIEW,
      {},
      {
        placeId: "0198a3f2-7c4e-4a10-9b2d-3f6e5d4c3b2a",
        rating: "will-return",
        body: PARAGRAPH("The espresso is excellent and the pastries sell out by ten."),
      },
    ),
    dataFields: [
      "placeId: UUID of an existing Taproot place",
      `rating: ${Object.keys(PLACE_REVIEW_RATINGS).join(" | ")}`,
      "body: ProseMirror document (required, not empty)",
    ],
    note:
      "A site can color the address card, the verdict badge and the Save button through placeCardContext, placeVerdictContext and saveButtonContext, "
      + "choose a filled or outline Save button with saveButtonStyle and move it to the far edge of the byline with saveButtonAlignment, "
      + "fold the facts into the card with `placeCardLayout` set to `summary` or `split`, and link facts to public listing pages with `placeTaxonomy` (help settings), "
      + "move the verdict into the card or after the review with placeVerdictPosition, and draw artwork either side of the verdict with placeVerdictArtwork (help artwork). "
      + "Set placeVerdictAlignment for the badge and its artwork, and placeVerdictLabel for the label shown after the review. "
      + "Use --esp-badge-size, --esp-badge-font-family and --esp-overline-letter-spacing in the verdict context (help theme). "
      + "Google review snippets require a valid reviewer name under 100 characters, a supported place type, and a rating. "
      + "A public review with missing or ineligible review data still publishes article markup. For public reviews "
      + "without a credited reviewer, validate and deploy --staging report an advisory. Pull first to refresh a tracked page.",
  },
  [TEMPLATE_GENERATED]: {
    displayName: "Generated page",
    summary:
      "A listing Taproot generates from the site's content: the published archive, the map or a folder. You cannot create "
      + "one; you customize its title, breadcrumb, description and introduction. A folder index is a search "
      + "destination when it has an introduction or renders at least three cards; otherwise it carries noindex.",
    documentExample: documentExample(
      TEMPLATE_GENERATED,
      {},
      {
        kind: "GENERATED_PAGE_KIND_FOLDER_INDEX",
        customTitle: "Trail notes",
        breadcrumbTitle: "",
        customDescription: "Field notes from the trails I walk most often.",
        cardContext: "",
        introductionBody: PARAGRAPH("Everything I have written about walking."),
      },
    ),
    dataFields: [
      "kind: what the page is, written by pull. Leave it as pulled; a push that changes it is refused (pages.generated_identity)",
      "customTitle: string; empty uses the generated title (the page's reader-facing title)",
      "breadcrumbTitle: string; empty uses the generated label (used on pages beneath this one)",
      "customDescription: string, at most 1000 characters, about 160 shown in search results; empty uses the "
      + "introduction's first paragraph, else the generated description",
      "cardContext: a folder index only; the name of a theme context declared by both themes (see 'theme resolve'). The "
      + "cards of the pages listed in this folder and its subfolders use that context's colors. Empty inherits the nearest "
      + "parent folder that names colors, then the site's listingCardContext, then the page's own colors. A source that "
      + "leaves it out is sent without it, so the site keeps the colors it holds; an empty string clears them. Any "
      + "other generated page refuses a name (pages.document_shape), and an undeclared one fails settings.context_unknown",
      "introductionBody: ProseMirror document (optional), shown above the generated listing",
    ],
    note:
      "The manifest's title and description for a generated page are what the site reports, recorded for reference; "
      + "edit customTitle, customDescription and a folder's cardContext here (or with 'pages meta set'), not the manifest. "
      + "pages push updates the page and refuses to create one (pages.generated_create), move it (pages.generated_move) "
      + "or change its identity (pages.generated_identity). The site derives the page's title and description from "
      + "customTitle, customDescription and introductionBody, so what a push sends for them is ignored. A source the site "
      + "no longer has a page for is reported and skipped by a whole-workspace push. "
      + "A folder index lives while a page is listed in its folder, as a draft, approved or published. When approving a "
      + "move leaves none there, an index with no live version (never published, or already retired) is deleted, if the "
      + "approver may delete any page, and the next pull reports its source as gone. While no page is listed in a folder, an approved edit of its index is left out of deploy, status and the "
      + "page estimate, and a published index is retired by the promotion that publishes the move. An index the "
      + "navigation links to is kept and marked unavailable: remove the link, unapprove the index on the site's Pages "
      + "page (the CLI cannot unapprove), then save any page to delete it.",
  },
});

export const LEGAL_PAGE_TYPE = "legal";

export const TYPED_PAGE_TYPES = Object.freeze([...Object.keys(TYPE_DETAILS), LEGAL_PAGE_TYPE]);
/** The templates a Markdown source can declare: the authorable typed pages, not generated or legal. */
export const MARKDOWN_PAGE_TYPES = Object.freeze(
  TYPED_PAGE_TYPES.filter((type) => type !== TEMPLATE_GENERATED && type !== LEGAL_PAGE_TYPE),
);

/**
 * The default for any privacy policy or other legal text that names the
 * platform (TR01224). `help page free-form` prints it too, because a policy
 * written through the CLI is a free-form page.
 */
export const LEGAL_PLATFORM_LINK_GUIDANCE = Object.freeze({
  rule:
    "Where a privacy policy or other legal page names Taproot, link the first mention to https://www.taproot.io by "
    + "default, so readers can learn how the platform affects them. Leave it plain only if the owner asks.",
  example: "This site is published on [Taproot](https://www.taproot.io).",
});

function legalReference() {
  return Object.freeze({
    type: LEGAL_PAGE_TYPE,
    displayName: "Legal page",
    summary:
      "A versioned legal document such as a privacy policy or terms: an automatic h1, a version and effective date, and "
      + "permanent links to each version. The CLI can edit drafts with an explicit site grant; approval and publication happen in the app.",
    readOnly: false,
    workspace: Object.freeze({
      directory: `${PAGES_DIRECTORY}/`,
      templateType: "TEMPLATE_TYPE_LEGAL",
      newPageManifest: NEW_PAGE_MANIFEST,
      sourceRule:
        "A legal page uses a .pm.json source with template legal and data containing documentKey, documentRole, summaryOfChanges, material, body and optional factsHash. "
        + "An optional shareImageId beside template names a library image that link previews use; an empty string clears it. "
        + "Start with 'legal new <privacy|terms|cookies|disclosures>' or write the source and manifest entry by hand. A pull keeps that never-saved entry and its file (keptPendingPages in the result) unless a page on the site already holds its path, then it refuses; save it with 'login --legal-drafts' and '--legal-drafts pages push'. Version, effectiveDate and supersedesVersion are assigned by Taproot and must not be authored.",
    }),
    example: Object.freeze({
      template: "legal",
      data: Object.freeze({
        documentKey: "privacy",
        documentRole: LEGAL_ROLE_OTHER_NOTICE,
        summaryOfChanges: "Initial privacy policy.",
        material: false,
        body: Object.freeze({
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Review the processing described in this draft before approval." }] }],
        }),
      }),
    }),
    fields: Object.freeze([
      Object.freeze({ name: "title", description: "The page title. It prints as the page's h1, so the body should not open with its own title." }),
      Object.freeze({
        name: "body",
        description: "The rich-text document. A table of contents is built from its level-2 headings.",
      }),
      Object.freeze({
        name: "structuredData",
        description: `Optional JSON-LD patch beside template and data in .pm.json. See '${CLI_BINARY_NAME} help structured-data'.`,
      }),
      Object.freeze({
        name: "documentKey",
        description:
          "The document's stable identity, fixed after creation. The permanent version address exists only once the page has "
          + "a document key and a version.",
      }),
      Object.freeze({
        name: "documentRole",
        description:
          `The typed purpose of the document, fixed after creation. A creator site uses '${LEGAL_ROLE_OTHER_NOTICE}' for `
          + "its own policies, its privacy policy included, with documentKey equal to the last segment of the path "
          + `(documentKey 'privacy' at /privacy), or '${LEGAL_ROLE_MEMBERSHIP_TERMS}' for a membership product's terms `
          + "(documentKey '<product-slug>-membership-terms' at /<product-slug>/membership-terms; validate checks that "
          + "shape, and the site checks the product exists). Every other role "
          + `(${TAPROOT_OWNED_LEGAL_ROLES.join(", ")}) is Taproot's own and is refused on a creator site; validate and `
          + "pages push say so before anything is sent.",
      }),
      Object.freeze({ name: "summaryOfChanges", description: "A short note on what this version changed, written by the owner." }),
      Object.freeze({
        name: "factsHash",
        description: "Optional. After reviewing the site's current privacy facts, copy the hash from 'legal facts' into this version. "
          + "'legal new --starter' includes the hash. A missing hash means the version's reviewed facts are unknown.",
      }),
      Object.freeze({
        name: "author",
        description: "Use 'pages meta set <path> --author <ref>' to assign ownership while the draft has no author. Legal pages do not show a public byline.",
      }),
      Object.freeze({
        name: "material",
        description: "Set by a person: this version's changes need readers to accept again when the site's policy asks for that.",
      }),
      Object.freeze({
        name: "version, effectiveDate, supersedesVersion",
        description:
          "Assigned by Taproot when the document is promoted to production: the version number, the promotion date, and "
          + "the version it replaces. They cannot be written, so a document that has not been promoted shows none of them.",
      }),
    ]),
    rendering: Object.freeze([
      "An automatic <h1> from the title, then an Effective, Version and Supersedes list, a download link for a PDF of "
      + "the version, the summary of changes, and a table of contents, once those exist.",
      "Two addresses once published: the current document at /<path>, and an immutable copy of each version at "
      + "/<path>/<version> (and /<path>/<version>.pdf). Later versions never change an earlier address.",
    ]),
    authoring: Object.freeze({
      cli:
        "Pull reads legal pages with ordinary Content access. Run 'taproot-site login --legal-drafts', then "
        + "'taproot-site --legal-drafts pages push' to create or edit legal drafts. Approval and deletion are refused by the CLI; use the app. A bare 'approve' skips legal drafts; naming a legal page refuses the whole selection.",
      key:
        "Only an explicit site-specific legal-drafts grant can save legal drafts. It does not grant site.legal_documents.manage, "
        + "and cannot approve, delete or deploy legal documents.",
      app:
        "A signed-in person who may manage the site's legal documents creates the page, writes its body, and publishes it "
        + "with a production deployment in the app. Taproot assigns the version and effective date at that point.",
    }),
    choosing: Object.freeze({
      legal:
        "Choose a legal page when readers must be able to see which version applied and when it took effect, such as a "
        + "privacy policy, terms of service or membership terms.",
      freeForm:
        "A free-form page is an ordinary page. It has no version history, no effective date, no permanent version "
        + "addresses and no automatic heading: open its Markdown with a '# ' line holding the title (see "
        + `'${CLI_BINARY_NAME} help page free-form'). A policy written as free-form is an ordinary page; put its last-updated date in its text and tell the owner it is not versioned.`,
    }),
    platformLink: LEGAL_PLATFORM_LINK_GUIDANCE,
    workflow: Object.freeze([
      Object.freeze({
        command: `${CLI_BINARY_NAME} pull`,
        result: "Writes the legal draft as a .pm.json source and records its identity in the manifest.",
      }),
      Object.freeze({
        command: `${CLI_BINARY_NAME} legal new privacy --starter`,
        result: "Create a draft with site facts. Review the policy and revise it before requesting approval.",
      }),
      Object.freeze({
        command: `${CLI_BINARY_NAME} login --legal-drafts`,
        result: "Request a site-specific grant; a person approves it in the app.",
      }),
      Object.freeze({
        command: `${CLI_BINARY_NAME} --legal-drafts pages push`,
        result: "Saves changed legal drafts. A person approves and publishes them in the app.",
      }),
    ]),
  });
}

function typedReference(type) {
  const details = TYPE_DETAILS[type];
  const generated = type === TEMPLATE_GENERATED;
  return Object.freeze({
    type,
    displayName: details.displayName,
    summary: details.summary,
    workspace: Object.freeze({
      directory: `${PAGES_DIRECTORY}/`,
      ...(generated
        ? {
          sourceRule: `One source file per page, exactly as for a free-form page: see '${CLI_BINARY_NAME} help page free-form'. `
            + "A generated page exists only because the site's content produces it, so its source exists only after "
            + "'pull' and is never created by hand.",
        }
        : {
          newPageManifest: NEW_PAGE_MANIFEST,
          sourceRule: `One source file per page, exactly as for a free-form page: see '${CLI_BINARY_NAME} help page free-form'. `
            + "The template is declared in the source (front matter 'template', or the .pm.json 'template' field) and is "
            + "immutable after creation: pages push refuses a source whose template differs from the live page's "
            + "(pages.template_immutable).",
        }),
      pull: generated
        ? "pull writes each generated page as a .pm.json document, byte-stable across pulls, and keeps your edits to it "
          + "when the site's copy has not changed. A change made on the site since the last pull is reported as a conflict."
        : "pull writes each page of this template as a .pm.json document, byte-stable across pulls. A page you authored as "
          + "Markdown keeps its Markdown source, and a change made on the site since the last pull is reported as a conflict.",
      formats: Object.freeze([
        ...(generated ? [] : [Object.freeze({
          extension: ".md",
          purpose: "Author the page as Markdown with front matter.",
          metadata: Object.freeze(
            frontMatterKeysFor(type).map((name) => Object.freeze({ name, ...FIELD_HELP[name] })),
          ),
        })]),
        Object.freeze({
          extension: ".pm.json",
          purpose: generated
            ? "The pulled form, and the only one: { template, shareImageId?, data }. shareImageId is a library image "
              + "that link previews use; an empty string clears it. Path comes from the manifest; title and description "
              + `are the custom ones in data. Use pages structured-data for overrides. See '${CLI_BINARY_NAME} help structured-data'.`
            : "The pulled form: { template, displayDate?, publishAt?, displayAuthor?, structuredDataPerson?, articleEnd?, coverImageId?, shareImageId?, tags?, structuredData?, data }. "
              + "structuredData is an optional JSON-LD patch. tags is "
              + "the page's authored tag names, where the template takes them; 'status' reports whether Taproot accepts tag "
              + "writes now. Title, path and description come from the manifest.",
          dataFields: Object.freeze(details.dataFields),
        }),
      ]),
    }),
    ...(generated ? {} : { markdown: Object.freeze({ body: details.body, example: details.markdownExample }) }),
    document: Object.freeze({
      example: details.documentExample,
      ...(details.stepContract === undefined ? {} : { stepContract: details.stepContract }),
      ...(details.note ? { note: details.note } : {}),
    }),
    workflow: Object.freeze([
      ...(generated
        ? [Object.freeze({
          command: `${CLI_BINARY_NAME} pull, then pages meta set <path> --title/--description`,
          result: "Pull the page, then set its custom title or description (or edit the .pm.json).",
        })]
        : [Object.freeze({ command: `${CLI_BINARY_NAME} media upload`, result: "Upload cover and album images first." })]),
      Object.freeze({ command: `${CLI_BINARY_NAME} validate`, result: "Check the workspace before sending anything." }),
      Object.freeze({
        command: `${CLI_BINARY_NAME} pages push`,
        result: generated ? "Update the generated page's unapproved draft." : "Create or update an unapproved draft.",
      }),
      Object.freeze({
        command: `${CLI_BINARY_NAME} approve, deploy --staging, deploy --production`,
        result: "Stage, review and promote, as for any page.",
      }),
    ]),
  });
}

const REFERENCES = Object.freeze(
  Object.fromEntries(
    TYPED_PAGE_TYPES.map((type) => [type, type === LEGAL_PAGE_TYPE ? legalReference() : typedReference(type)]),
  ),
);

/** The reference for one non-free-form template, or `undefined`. */
export function getTypedPageReference(type) {
  return Object.hasOwn(REFERENCES, type) ? REFERENCES[type] : undefined;
}

function formatField(field) {
  return `  ${field.name.padEnd(18)} ${field.type}; ${field.required ? "required" : "optional"}; ${field.description}`;
}

function formatLegalReference(page) {
  return `${page.displayName} (${page.type})\n${page.summary}\n\nWorkspace (${page.workspace.directory}):\n  source rule           ${page.workspace.sourceRule}\n${formatNewPageManifest(page.workspace.newPageManifest)}\nFields:\n${
    page.fields.map((field) => `  ${field.name}: ${field.description}`).join("\n")
  }\n\nHow it renders:\n${page.rendering.map((line) => `  - ${line}`).join("\n")}\n\nWho can author it:\n  CLI                   ${page.authoring.cli}\n  site-authoring key    ${page.authoring.key}\n  app                   ${page.authoring.app}\n\nLegal page or free-form page:\n  legal                 ${page.choosing.legal}\n  free-form             ${page.choosing.freeForm}\n\nLinking Taproot: ${page.platformLink.rule}\n  example               ${page.platformLink.example}\n\nWorkflow:\n${
    page.workflow.map((step) => `  ${step.command}: ${step.result}`).join("\n")
  }\n\nUse --json for the exact structure.\n`;
}

/** The plain-text `help page <type>` rendering. */
export function formatTypedPageReference(page) {
  if (page.type === LEGAL_PAGE_TYPE) return formatLegalReference(page);
  const markdown = page.workspace.formats.find((format) => format.extension === ".md");
  const json = page.workspace.formats.find((format) => format.extension === ".pm.json");
  const contract = page.document.stepContract;
  const stepHelp = contract === undefined ? "" : `\nRecipe step contract\n  ${contract.guidance}\n`
    + `  Inline formatting includes ${Object.keys(contract.marks).join(", ")}.\n`
    + `  A link can carry ${contract.marks.link.join(", ")}. Use .pm.json for underline. In Markdown put title in a link's attribute braces.\n`
    + `  Refusal code ${contract.errorCode}.\n`;
  const markdownSection = markdown === undefined
    ? ""
    : `Markdown front matter:\n${markdown.metadata.map(formatField).join("\n")}\n\nMarkdown body: ${page.markdown.body}\n\nMarkdown example:\n${page.markdown.example}\n`;
  const manifestHelp = page.workspace.newPageManifest === undefined ? "" : formatNewPageManifest(page.workspace.newPageManifest);
  return `${page.displayName} (${page.type})\n${page.summary}\n\nWorkspace (${page.workspace.directory}):\n  source rule           ${page.workspace.sourceRule}\n  pull                  ${page.workspace.pull}\n${manifestHelp}\n${markdownSection}.pm.json (${json.purpose})\n  data:\n${
    json.dataFields.map((field) => `    ${field}`).join("\n")
  }\n${page.document.note === undefined ? "" : `  ${page.document.note}\n`}${stepHelp}\n.pm.json example:\n${
    JSON.stringify(page.document.example, null, 2)
  }\n\nWorkflow:\n${
    page.workflow.map((step) => `  ${step.command}: ${step.result}`).join("\n")
  }\n\nUse --json for the exact structure.\n`;
}
