import { readFileSync } from "node:fs";

import {
  CLI_BINARY_NAME,
  DEPLOY_SELECTION_CHECK,
  legalPageChangeSequence,
  LIMITS,
  pageChangeSequence,
  PREVIEW_DESIGN_LOOP_NOTE,
  STAGING_REVIEW_SESSION_NOTE,
} from "./constants.js";
import { ARTWORK_REFERENCE } from "./artwork-reference.js";
import { STRUCTURED_DATA_FRONT_MATTER_EXAMPLE } from "./structured-data.js";
import structuredDataRules from "./structured-data-rules.json" with { type: "json" };
import {
  canonicalizeComponentData,
  COMPONENT_TYPES,
  getComponentDefinition,
  getComponentPropertyReference,
  mapComponentImages,
} from "./content/components.js";
import { FREE_FORM_SECTION_REGISTRY } from "./content/free-form-sections.js";
import { BADGE_FOCUS_RING, getSettableComponentProperties, supportsBadgeFocusRing } from "./espalier-shared.js";
import { formatFontCatalog } from "./font-catalog.js";
import { DEFAULT_PAGE_TAG_BADGES } from "./page-tag-badge-modes.js";
import {
  CONTENT_ERROR_CODES,
  CONTENT_LIMITS,
  LINK_REL_TOKENS,
  LINK_TARGETS,
  MARK_TYPES,
  NODE_TYPES,
} from "./content/vocabulary.js";
import {
  FIXTURE_CONTRACT_VERSION,
  FIXTURE_DELIVERY_ORIGIN_DOMAIN,
  FIXTURE_MANIFEST_FILE_NAME,
  FIXTURE_MAXIMUM_DELIVERY_ORIGINS,
  FIXTURE_METADATA_FIELDS,
  FIXTURE_OPTIONAL_ROOT_FIELDS,
  FIXTURE_REQUIRED_ROOT_FIELDS,
  SHIPPED_FIXTURE_NAME,
  shippedFixtureDirectory,
} from "./fixture-contract.js";
import {
  DATE_ANCHORS,
  FIELD_TYPES,
  MAX_AFTER_SUBMIT_MESSAGE_LENGTH,
  MAX_CONSENT_LABEL_LENGTH,
  MAX_DATE_OFFSET_DAYS,
  MAX_FIELDS,
  MAX_HINT_LENGTH,
  MAX_SUBMIT_LABEL_LENGTH,
  MAX_LABEL_LENGTH,
  MAX_SUBMISSION_BYTES,
  RELATIVE_BOUND_GRACE_DAYS,
} from "./field-validation.js";
import {
  FORM_FILE_EXTENSION,
  FORM_KEY_MAXIMUM_LENGTH,
  FORM_KEY_PATTERN,
  FORM_LIMITS,
  FORM_RETENTION_DAYS,
  FORM_SINKS,
  FORMS_DIRECTORY,
} from "./forms-contract.js";
import {
  LINK_SOURCES,
  MARKETING_KEY_RULE,
  MARKETING_KINDS,
  MARKETING_STATES,
  maximumActive,
} from "./marketing-contract.js";
import {
  formatPresentationReference,
  getAppearanceReference,
  getFooterReference,
  getThemeComponentReference,
  getThemeIndexReference,
  getThemeReference,
  listThemeComponentGroups,
  searchThemeProperties,
} from "./presentation-reference.js";
import {
  DEFAULT_REDIRECT_STATUS,
  GONE_STATUS,
  REDIRECT_LIMITS,
  REDIRECT_STATUSES,
  REDIRECTS_FILE_NAME,
} from "./redirects-contract.js";
import { SETTINGS_GROUPS } from "./settings-catalog.js";
import { getSettingsReference } from "./setting-reference.js";
import { formatFixedValues } from "./styling-fixed-values.js";
import { buildTokenPaintCatalog, formatTokenPaints, getPageTokenReach } from "./token-reach.js";
import {
  formatTypedPageReference,
  getTypedPageReference,
  LEGAL_PLATFORM_LINK_GUIDANCE,
  MARKDOWN_PAGE_TYPES,
  STRUCTURED_DATA_FIELD_HELP,
  TYPED_PAGE_TYPES,
} from "./typed-page-reference.js";
import { PAGE_TEMPLATES } from "./typed-pages.js";
import {
  INTERNAL_PAGE_BASELINE_DIRECTORY,
  MANIFEST_VERSION,
  NAVIGATION_FILE_NAME,
  PAGE_SOURCE_EXTENSIONS,
  PAGE_WORKSPACE_MODE_EDITABLE,
  PAGE_WORKSPACE_MODE_METADATA_ONLY,
  PAGES_DIRECTORY,
  pageSourceFormat,
  SETTINGS_DIRECTORY,
  SYSTEM_PAGE_NOT_FOUND_PATH,
} from "./workspace.js";

export {
  getAppearanceReference,
  getFooterReference,
  getSettingsReference,
  getThemeComponentReference,
  getThemeIndexReference,
  getThemeReference,
  listThemeComponentGroups,
  searchThemeProperties,
};

export const REFERENCE_VERSION = 101;

// The date-limit examples `help forms` prints; tests run them through the form validator.
export const FORM_DATE_WINDOW_FIELD = Object.freeze({
  id: "visit_day",
  type: "date",
  label: "Day of your visit",
  min: Object.freeze({ from: "today" }),
  max: Object.freeze({ from: "today", offset_days: 30 }),
});
export const FORM_NEXT_MONTH_FIELD = Object.freeze({
  id: "start_day",
  type: "date",
  label: "A day next month",
  min: Object.freeze({ from: "start_of_next_month" }),
  max: Object.freeze({ from: "end_of_next_month" }),
});
export const PAGE_TYPES = Object.freeze(["free-form", ...TYPED_PAGE_TYPES]);

function deepFreeze(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export const DESIGN_TYPES = Object.freeze([
  "professional-portfolio",
  "bold-consumer-brand",
  "editorial-publication",
  "local-service",
  "cultural-events",
  "community-directory",
]);

const DESIGN_BLUEPRINTS = deepFreeze([
  {
    type: "professional-portfolio",
    displayName: "Professional portfolio",
    summary: "A focused body of selected work, credibility, and a clear route to start a conversation.",
    sitePurpose: "Present an individual or small practice's work and make its expertise easy to evaluate.",
    visualLanguage: "Quiet editorial spacing, confident typography, and a restrained image rhythm that lets work lead.",
    interactionIntensity: "Low: direct reading and deliberate links, with modest affordances only where they clarify a destination.",
    contentModel: { primary: ["selected projects", "case studies", "profile and approach"], supporting: ["services", "testimonials", "contact details"] },
    representativePages: [
      { title: "Home", purpose: "State the practice and foreground a small selection of work." },
      { title: "Work", purpose: "Browse projects by discipline, sector, or outcome." },
      { title: "Case study", purpose: "Explain the brief, process, collaboration, and result for one project." },
      { title: "About", purpose: "Introduce the practitioner, perspective, and capabilities." },
      { title: "Contact", purpose: "Offer one obvious, accessible way to begin an enquiry." },
    ],
    navigationShape: "A compact primary set: Work, About, Services, Contact; case studies remain one level below Work.",
    themeDirection: "A calm light/dark pair with generous contrast, one measured accent, and roomy display/body type scale.",
    recipes: [
      {
        name: "Selected-work opening",
        purpose: "Introduce the practice, then make the first few destinations tangible.",
        section: { entrance: "rise", entranceStagger: "tight" },
        components: [
          { type: "hero-section", properties: { titleSize: "display", alignment: "start", mediaArrangement: "split", mediaWidth: "wide" } },
          { type: "card-grid", properties: { columns: 2, presentation: "editorial", imageAspect: "landscape", interaction: "lift" } },
        ],
      },
      {
        name: "Capability proof",
        purpose: "Pair concise service language with independently readable client evidence.",
        section: { entrance: "fade", entranceStagger: "relaxed" },
        components: [
          { type: "feature-grid", properties: { columns: 3, iconSize: "small", borderWidth: 0 } },
          { type: "testimonial", properties: { columns: 2, carousel: false, borderWidth: 0 } },
        ],
      },
    ],
    motionCeiling: "One entrance family per section; no autoplaying carousels, parallax, or motion that competes with the work.",
    mediaBrief: "Use original project imagery, credited photography, and outcome-oriented captions; keep decorative media clearly optional.",
    integrationBoundaries: "Link to an external booking, portfolio-hosting, or contact service when needed. This blueprint does not provide custom code or built-in commerce, search, scheduling, or synchronization.",
    accessibilityCautions: ["Make each card title identify its destination without relying on its image.", "Keep case-study headings logical and give meaningful work images useful alt text."],
  },
  {
    type: "bold-consumer-brand",
    displayName: "Bold consumer brand",
    summary: "A product- and campaign-led presence that builds recognition while keeping the next step unmistakable.",
    sitePurpose: "Introduce a consumer offering, its point of view, and paths people can take to learn or buy elsewhere.",
    visualLanguage: "Large type, high-contrast fields, assertive image crops, and a small, consistent set of branded shapes.",
    interactionIntensity: "Medium: purposeful hover and reveal feedback, never required to understand the product or complete a task.",
    contentModel: { primary: ["product or collection stories", "brand promise", "campaign landing pages"], supporting: ["stockist links", "press", "frequently asked questions"] },
    representativePages: [
      { title: "Home", purpose: "Lead with a proposition, featured collection, and one primary action." },
      { title: "Products", purpose: "Orient visitors to product families without claiming a built-in shop." },
      { title: "Story", purpose: "Explain origins, materials, values, or makers." },
      { title: "Stockists", purpose: "Link people to approved places to purchase or visit." },
    ],
    navigationShape: "A short, campaign-aware primary nav; collection and story pages use local in-page links instead of deep menus.",
    themeDirection: "A distinctive accent against neutral surfaces, strong semantic contrast, and display typography balanced by practical body text.",
    recipes: [
      {
        name: "Campaign landing",
        purpose: "Make a single product story legible before offering supporting choices.",
        section: { entrance: "scale", entranceStagger: "none" },
        components: [
          { type: "image-banner", properties: { ratio: "3/1", heightMode: "viewport", contentPosition: "bottom-start", scrim: "bottom", imageMotion: "parallax" } },
          { type: "cta", properties: { variant: "primary", imagePosition: "right", borderWidth: 0 } },
        ],
      },
      {
        name: "Collection browse",
        purpose: "Offer product families as clear destinations with visible labels before interaction.",
        section: { entrance: "rise", entranceStagger: "tight" },
        components: [
          { type: "card-grid", properties: { columns: 3, presentation: "featured", imageAspect: "square", interaction: "zoom" } },
          { type: "feature-grid", properties: { columns: 3, iconSize: "medium", borderWidth: 0 } },
        ],
      },
    ],
    motionCeiling: "Prefer one optional image parallax per view (imageMotion: parallax-subtle or parallax). Published pages use CSS view timelines where supported and a platform-owned scroll-linked JavaScript fallback otherwise; no custom code is needed. Movement stops when scrolling stops, pauses offscreen, and is disabled for reduced motion. Without JavaScript or native timelines the image stays static. Cinematic zoom is an explicit ambient-loop alternative. Never conceal names, price context, or actions behind motion.",
    mediaBrief: "Commission or license product, material, and in-use photography; document crop-safe banner areas and supply alt text for informative images.",
    integrationBoundaries: "Use outbound links for retail, commerce, search, or booking providers. This blueprint includes none of those systems and no custom code.",
    accessibilityCautions: ["Preserve text contrast over imagery with a tested scrim and do not make text depend on hover.", "Respect reduced-motion preferences and give every campaign action a visible text label."],
  },
  {
    type: "editorial-publication",
    displayName: "Editorial publication",
    summary: "A reading-first publication that organizes recurring coverage, authorship, and archives without turning discovery into noise.",
    sitePurpose: "Publish a coherent body of reporting, criticism, essays, or institutional editorial work.",
    visualLanguage: "Measured typographic hierarchy, generous reading measure, structured metadata, and images that support rather than interrupt reading.",
    interactionIntensity: "Low: browsing aids and clear links, with no kinetic treatment that interrupts sustained reading.",
    contentModel: { primary: ["articles", "series or sections", "author bylines"], supporting: ["issue introductions", "archive pathways", "about and submission information"] },
    representativePages: [
      { title: "Home", purpose: "Feature current coverage and point to durable sections." },
      { title: "Section", purpose: "Collect related work with short editorial framing." },
      { title: "Article", purpose: "Support long-form reading with attribution and related destinations." },
      { title: "Archive", purpose: "Provide chronological or thematic browse paths without promising built-in search." },
      { title: "About", purpose: "Explain editorial purpose, contributors, and contact routes." },
    ],
    navigationShape: "Sections at the top level, with Archive and About as utilities; article-level navigation stays contextual and modest.",
    themeDirection: "Reading-optimized light and dark contexts, durable link contrast, restrained accents, and distinct display and body faces.",
    recipes: [
      {
        name: "Lead story and desk",
        purpose: "Set a lead story beside a calm selection of current work.",
        section: { entrance: "fade", entranceStagger: "tight" },
        components: [
          { type: "image-banner", properties: { ratio: "2/1", heightMode: "ratio", contentPosition: "bottom-start", scrim: "bottom", imageMotion: "none" } },
          { type: "latest-posts", properties: { count: 5, columns: 3, highlightFirst: false, showDescription: true, showDate: true, borderWidth: 1, bannerScheme: "auto" } },
        ],
      },
      {
        name: "Section archive",
        purpose: "Make recurring coverage browsable without a fabricated search interface.",
        section: { entrance: "none", entranceStagger: "none" },
        components: [{ type: "card-grid", properties: { columns: 3, presentation: "editorial", imageAspect: "landscape", interaction: "none" } }],
      },
    ],
    motionCeiling: "No motion within article reading; entrances may be brief and nonessential on index pages only.",
    mediaBrief: "Use licensed or commissioned lead images with accurate captions and credits; optimize portraits and illustrations for editorial role, not decoration.",
    integrationBoundaries: "Link to an external newsletter, membership, submission, or search provider where appropriate. This blueprint does not add custom code or built-in commerce, search, scheduling, or event synchronization.",
    accessibilityCautions: ["Maintain readable line length, heading order, and visible links in both theme modes.", "Do not encode section, author, or date only by color, position, or image treatment."],
  },
  {
    type: "local-service",
    displayName: "Local service",
    summary: "A practical local presence that explains services, establishes trust, and points visitors to an appropriate external next step.",
    sitePurpose: "Help nearby people understand a service business, its coverage, and how to make contact or arrange service.",
    visualLanguage: "Warm, legible, place-aware imagery with plain-language hierarchy and reassuring, lightly structured surfaces.",
    interactionIntensity: "Low: fast orientation, stable calls to action, and no flourishes that delay contact information.",
    contentModel: { primary: ["services", "service areas", "trust signals"], supporting: ["team", "frequently asked questions", "contact and external booking links"] },
    representativePages: [
      { title: "Home", purpose: "State who the business serves, where, and how to get help." },
      { title: "Services", purpose: "Explain services, scope, and suitable next steps." },
      { title: "Service area", purpose: "Clarify locations, travel expectations, or local context." },
      { title: "About", purpose: "Introduce people, qualifications, and operating principles." },
      { title: "Contact", purpose: "Surface phone, email, hours, and external scheduling or enquiry destinations." },
    ],
    navigationShape: "Service-led primary nav with a persistent Contact action; service-area detail stays shallow and predictable.",
    themeDirection: "High-clarity neutral surfaces, a trustworthy accent, comfortable body text, and a light/dark pair tested for contact content.",
    recipes: [
      {
        name: "Service reassurance",
        purpose: "State the offer, locality, and first action before presenting proof points.",
        section: { entrance: "rise", entranceStagger: "tight" },
        components: [
          { type: "hero-section", properties: { titleSize: "display", alignment: "start", mediaArrangement: "split", mediaWidth: "equal" } },
          { type: "feature-grid", properties: { columns: 3, iconSize: "medium", borderWidth: 1 } },
        ],
      },
      {
        name: "Service finder",
        purpose: "Direct people to the right service without pretending to provide a booking engine.",
        section: { entrance: "fade", entranceStagger: "relaxed" },
        components: [
          { type: "card-grid", properties: { columns: 3, presentation: "cards", imageAspect: "landscape", interaction: "lift" } },
          { type: "cta", properties: { variant: "primary", imagePosition: "left", borderWidth: 0 } },
        ],
      },
    ],
    motionCeiling: "Keep motion nearly absent; service, phone, hours, and access information remain immediately available.",
    mediaBrief: "Prioritize real people, local context, and service-in-progress photography; avoid generic imagery that could misrepresent the service or area.",
    integrationBoundaries: "Use direct links to an external scheduler, map, payments, or service portal if the business has one. This blueprint does not include those capabilities, custom code, or synchronization.",
    accessibilityCautions: ["Expose contact information as real text and use tel/mailto only where destination is clear.", "Do not rely on a map image alone to communicate service area or physical access information."],
  },
  {
    type: "cultural-events",
    displayName: "Cultural events",
    summary: "A program-led cultural presence that foregrounds what is happening, why it matters, and where people can learn more or reserve elsewhere.",
    sitePurpose: "Present a venue, festival, institution, or program with clear event context and durable cultural framing.",
    visualLanguage: "Expressive but disciplined poster energy, flexible image crops, and strong date/place typography.",
    interactionIntensity: "Medium: responsive cards and subtle image movement add vitality while core event information stays static and complete.",
    contentModel: { primary: ["program highlights", "event or exhibition pages", "artist or participant context"], supporting: ["visit information", "institutional story", "external ticket links"] },
    representativePages: [
      { title: "Home", purpose: "Introduce the current season, program, or headline event." },
      { title: "Program", purpose: "Collect upcoming and recurring activity as labelled destinations." },
      { title: "Event", purpose: "Explain dates, venue, access, participants, and external reservation options." },
      { title: "Visit", purpose: "Share access, location, and practical preparation information." },
      { title: "About", purpose: "Frame the organization's mission and cultural context." },
    ],
    navigationShape: "Program and Visit remain top-level; event pages are reached from program groupings rather than a deep date-only hierarchy.",
    themeDirection: "A flexible, high-contrast light/dark pair that supports poster-like color while reserving reliable semantic colors for text, links, and status.",
    recipes: [
      {
        name: "Season opening",
        purpose: "Give a headline program visual presence with readable event context.",
        section: { entrance: "slide-start", entranceStagger: "none" },
        components: [
          { type: "image-banner", properties: { ratio: "2/1", heightMode: "ratio", contentPosition: "bottom-end", scrim: "radial", imageMotion: "drift-end" } },
          { type: "cta", properties: { variant: "primary", imagePosition: "top", borderWidth: 1 } },
        ],
      },
      {
        name: "Program cards",
        purpose: "Make event destinations readable by name, date, and place before visual interaction.",
        section: { entrance: "rise", entranceStagger: "tight" },
        components: [
          { type: "card-grid", properties: { columns: 3, presentation: "poster", imageAspect: "portrait", interaction: "caption-reveal" } },
          { type: "feature-grid", properties: { columns: 3, iconSize: "small", borderWidth: 0 } },
        ],
      },
    ],
    motionCeiling: "Use one restrained banner drift or card reveal at a time; dates, venue, access, and reservation links never depend on it.",
    mediaBrief: "Use commissioned or cleared event imagery, poster art, and artist-approved materials with credits, rights notes, and legible crops.",
    integrationBoundaries: "Point to an external ticketing, calendar, reservation, or streaming service where needed. This blueprint offers no built-in commerce, scheduling, event synchronization, search, or custom code.",
    accessibilityCautions: ["Put event date, time, venue, and access information in text, not only poster imagery.", "Ensure caption-reveal content is also available without hover, and reduce decorative motion when requested."],
  },
  {
    type: "community-directory",
    displayName: "Community directory",
    summary: "A trustworthy guide to people, places, and resources, designed for clear browsing rather than an implied live database.",
    sitePurpose: "Help a defined community discover organizations, resources, and ways to participate.",
    visualLanguage: "Friendly utility, distinct category cues, calm card rhythm, and readable metadata over decorative spectacle.",
    interactionIntensity: "Low to medium: useful card feedback and filters represented as navigation, not as a claim of built-in search.",
    contentModel: { primary: ["directory entries", "category landing pages", "resource guides"], supporting: ["community story", "contribution guidance", "contact and external services"] },
    representativePages: [
      { title: "Home", purpose: "Explain who the directory is for and highlight useful routes in." },
      { title: "Categories", purpose: "Offer a stable, readable way to browse resource groups." },
      { title: "Directory entry", purpose: "Describe one organization, service, or place with clear ownership and contact context." },
      { title: "Guides", purpose: "Publish curated orientation for common community needs." },
      { title: "Contribute", purpose: "Explain how people can suggest updates through a contact route." },
    ],
    navigationShape: "Category-led browsing with Guides and Contribute as utilities; keep entry pages shallow and avoid pretending categories are live filters.",
    themeDirection: "Accessible category accents against dependable neutral layers, a high-legibility type scale, and dark-mode states tested for links and card boundaries.",
    recipes: [
      {
        name: "Directory orientation",
        purpose: "Give newcomers a clear explanation and several approachable browse routes.",
        section: { entrance: "fade", entranceStagger: "tight" },
        components: [
          { type: "hero-section", properties: { titleSize: "normal", alignment: "center", mediaArrangement: "stacked", mediaWidth: "narrow" } },
          { type: "feature-grid", properties: { columns: 3, iconSize: "large", borderWidth: 1 } },
        ],
      },
      {
        name: "Resource categories",
        purpose: "Present curated categories as explicit destinations, with enough text to distinguish them.",
        section: { entrance: "slide-end", entranceStagger: "relaxed" },
        components: [
          { type: "card-grid", properties: { columns: 3, presentation: "cards", imageAspect: "auto", interaction: "lift" } },
          { type: "cta", properties: { variant: "primary", imagePosition: "right", borderWidth: 0 } },
        ],
      },
    ],
    motionCeiling: "Limit feedback to short card affordances; never represent category navigation as a live filter or conceal names in animation.",
    mediaBrief: "Use community-supplied or properly licensed images only with permission, contextual captions, and alternatives for entries without photography.",
    integrationBoundaries: "Link out to external maps, forms, search, calendars, or member systems if the community operates them. This blueprint includes no custom code, built-in search, commerce, scheduling, or synchronization.",
    accessibilityCautions: ["Do not use color alone to identify a category or resource type.", "Keep each entry's name, purpose, contact route, and eligibility information available as semantic text."],
  },
]);

export function listDesignBlueprints() {
  return DESIGN_BLUEPRINTS.map((blueprint) => Object.freeze({
    type: blueprint.type,
    displayName: blueprint.displayName,
    summary: blueprint.summary,
    sitePurpose: blueprint.sitePurpose,
    visualLanguage: blueprint.visualLanguage,
    interactionIntensity: blueprint.interactionIntensity,
    helpCommand: `${CLI_BINARY_NAME} help design ${blueprint.type}`,
  }));
}

export function getDesignBlueprint(type) {
  return DESIGN_BLUEPRINTS.find((blueprint) => blueprint.type === type);
}
export const REFERENCE_TOPICS = Object.freeze([
  Object.freeze({ name: "pages", usage: `${CLI_BINARY_NAME} help pages`, summary: "List page types and the command that refreshes page block choices." }),
  Object.freeze({
    name: "page",
    usage: `${CLI_BINARY_NAME} help page <page-type>`,
    summary: "Describe one page type.",
  }),
  Object.freeze({
    name: "structured-data",
    usage: `${CLI_BINARY_NAME} help structured-data`,
    summary: "Add, validate, and preview JSON-LD overrides for pages and places.",
  }),
  Object.freeze({
    name: "sections",
    usage: `${CLI_BINARY_NAME} help sections`,
    summary: "Describe free-form sections: fields, photo backgrounds, decorations, contexts, and where each block may sit.",
  }),
  Object.freeze({
    name: "components",
    usage: `${CLI_BINARY_NAME} help components`,
    summary: "List free-form components.",
  }),
  Object.freeze({
    name: "component",
    usage: `${CLI_BINARY_NAME} help component <component-type>`,
    summary: "Describe one component schema and show a valid example.",
  }),
  Object.freeze({ name: "designs", usage: `${CLI_BINARY_NAME} help designs`, summary: "List composable design blueprints." }),
  Object.freeze({
    name: "design",
    usage: `${CLI_BINARY_NAME} help design <design-type>`,
    summary: "Describe one composable design blueprint.",
  }),
  Object.freeze({ name: "nav", usage: `${CLI_BINARY_NAME} help nav`, summary: "Describe nav.json item shapes." }),
  Object.freeze({
    name: "redirects",
    usage: `${CLI_BINARY_NAME} help redirects`,
    summary: "Author redirects.json: entry shape, normalization, and the refusals.",
  }),
  Object.freeze({
    name: "forms",
    usage: `${CLI_BINARY_NAME} help forms`,
    summary: "Author a form as forms/<key>.json: file shape, field types, validate, pull, push, and placing it on a page.",
  }),
  Object.freeze({
    name: "marketing",
    usage: `${CLI_BINARY_NAME} help marketing`,
    summary: "Keep a site's campaigns and placements as marketing/*.json: file shape, pull, push, archive, and what an agent may do.",
  }),
  Object.freeze({
    name: "link",
    usage: `${CLI_BINARY_NAME} help link`,
    summary: "Build a tracked address: path, source, optional campaign and placement; what counts and when it goes live.",
  }),
  Object.freeze({
    name: "media",
    usage: `${CLI_BINARY_NAME} help media`,
    summary: "Describe media selection, naming, and where the uploaded media is recorded.",
  }),
  Object.freeze({
    name: "preview",
    usage: `${CLI_BINARY_NAME} help preview`,
    summary: "The no-deploy design loop: render up to five pages under the draft theme, with limits and recovery.",
  }),
  Object.freeze({
    name: "delivery",
    usage: `${CLI_BINARY_NAME} help delivery`,
    summary: "Verify visitor-facing delivery after a deployment: routes, assets, runtime, browser.",
  }),
  Object.freeze({
    name: "walkthrough",
    usage: `${CLI_BINARY_NAME} help walkthrough`,
    summary: "Design a site end to end: select, pull, edit both schemes, validate, push, review staging, promote.",
  }),
  Object.freeze({
    name: "theme",
    usage: `${CLI_BINARY_NAME} help theme [component|--find <text>]`,
    summary: "Design and validate a complete Espalier light/dark theme pair; name a component for its full settable properties, or --find a word in any property's name or description.",
  }),
  Object.freeze({
    name: "tokens",
    usage: `${CLI_BINARY_NAME} help tokens`,
    summary: "See what each semantic color paints and which theme role drives it.",
  }),
  Object.freeze({
    name: "appearance",
    usage: `${CLI_BINARY_NAME} help appearance`,
    summary: "Map site presentation decisions to theme-push workspace fields.",
  }),
  Object.freeze({
    name: "artwork",
    usage: `${CLI_BINARY_NAME} help artwork`,
    summary: "The artwork library and the artwork block: keys, color tokens, contexts, formats, sizes, budget and accessibility.",
  }),
  Object.freeze({
    name: "settings",
    usage: `${CLI_BINARY_NAME} help settings`,
    summary: "Map every pulled site setting to its app control, say what it does and where it renders, and which verb writes it.",
  }),
  Object.freeze({
    name: "footer",
    usage: `${CLI_BINARY_NAME} help footer`,
    summary: "Author and concurrency-safely push the complete footer document.",
  }),
  Object.freeze({
    name: "import",
    usage: `${CLI_BINARY_NAME} help import`,
    summary: "Import an existing WordPress site from its export: mapping rules, order of work, and what to report.",
  }),
  Object.freeze({
    name: "fonts",
    usage: `${CLI_BINARY_NAME} help fonts [category]`,
    summary: "List the font families a published site can load, for the theme's font fields.",
  }),
  Object.freeze({
    name: "fixture",
    usage: `${CLI_BINARY_NAME} help fixture`,
    summary: "State the offline fixture manifest contract and locate the shipped example.",
  }),
]);

const WORKFLOW_REFERENCES = Object.freeze({
  artwork: ARTWORK_REFERENCE,
  "structured-data": Object.freeze({
    title: "JSON-LD overrides",
    summary: "Add Schema.org properties to the structured data Taproot publishes.",
    usage: `${CLI_BINARY_NAME} help structured-data [--json]`,
    details: Object.freeze([
      `Markdown front matter takes one line of inline JSON, such as '${STRUCTURED_DATA_FRONT_MATTER_EXAMPLE}'.`,
      'In .pm.json, put "structuredData" at the root beside template and data for a typed page, or beside type and content for free-form. Use the page target for the primary node and place for the attached place on an article, album or place review.',
      "Saving structuredData replaces the entire saved patch. Omit the field to preserve it or use {} to clear it. When Taproot renders the graph, objects merge by property, arrays replace, and null removes a property. A page's place patch takes precedence over the site's shared place patch. Clear or replace the page's place patch when changing its attachment.",
      `The protected page keys are ${structuredDataRules.protectedPage.join(", ")}.`,
      `The protected place keys are ${structuredDataRules.protectedPlace.join(", ")}. This applies to site-place and page-place patches.`,
      `Taproot protects ${structuredDataRules.protectedNested.join(", ")} at every level. Taproot also owns @type of direct ${structuredDataRules.protectedDirectObjectTypes.join(" and ")} objects.`,
      `Use recognized Schema.org properties and supported nested types. Limit the whole patch to ${structuredDataRules.limits.maxBytes} UTF-8 bytes and each target to ${structuredDataRules.limits.maxDepth} object or array levels.`,
      "Use 'validate' to check a workspace offline, 'pages push <path> --dry-run' to check the proposed patch and attachment on the site, then 'pages push <path>' to save them. Use 'preview page <path> --structured-data' to inspect the saved page's rendered graph.",
      "Use 'places structured-data get|set|clear' for a site-place patch. The patch file is the place object itself. Use 'pages structured-data get|set|clear' for a persisted generated or integration-managed page. Those files take the page target only.",
      "Check a standalone JSON file offline with 'validate --structured-data <file> --target <site-place|page>'. Add --dry-run to set to check the live target and patch. Use clear or set with a file containing {} to clear the saved override.",
      "Legal drafts require the site's legal grant. Managed pages require the site's managed grant. Run 'login --managed-structured-data' for the selected site, then pass --managed-structured-data before the verb.",
    ]),
    example: Object.freeze({ structuredData: { page: { keywords: "Filipino food, Tacoma" }, place: { priceRange: null } } }),
  }),
  import: Object.freeze({
    title: "Importing a WordPress site",
    summary: "Turn a WordPress export (WXR) into a published Taproot site with the templates, dates, media and redirects preserved, and a written account of everything that could not be mapped.",
    usage: `${CLI_BINARY_NAME} pull | media upload <files...> | pages push | redirects push | nav push | deploy --staging`,
    details: Object.freeze([
      "Source: a WordPress export file (Tools > Export > All content, WXR 1.2). Read the live site only when the owner "
      + "has said you may; the export names every media URL but carries no image bytes, so downloading originals from "
      + "the old site also needs that permission. Work in a fresh workspace: 'use' the site, then 'pull'.",
      "Order of work: 1 parse the export; 2 classify every item; 3 stage media; 4 write page sources; 5 check every "
      + "source with validate and pages push --dry-run; 6 pages push; 7 nav.json and nav push; 8 redirects.json and redirects push; 9 approve, deploy "
      + "--staging, review it; 10 redirects check and delivery check --staging; 11 deploy --production; 12 delivery "
      + "check --production --url <the origin 'sites' reports as primaryDomain>. Do not promote until the account of unmapped content has been read by the owner.",
      "Classify. Published post: article (the default); recipe when it has an Ingredients list and a Steps list "
      + "(help page recipe); album when it is a gallery with little text (help page album). Published page: a free-form "
      + "page at its path, children under their parent's path. Never guess a place review: see Place reviews "
      + "below. Not imported, and always "
      + "listed: drafts, pending, private, scheduled and password-protected items; custom post types; comments; the WordPress front "
      + "page (Taproot seeds its own home page: ask the owner what belongs there).",
      "Place reviews. A post with a rating and a place becomes a place review when the place can be found: run "
      + "'places search <name and city>', and if one prediction is plainly the same place, 'places select "
      + "<googlePlaceId> <sessionToken>' gives the placeId for its front matter (rating: will-return, might-return or "
      + "wont-return, mapped from the post's own scale). When nothing matches, import it as an article and list it. A travel "
      + "or food article, or an album, about one place can carry place: <placeId> in its front matter.",
      "Paths and dates. A post's path is '<first category slug, ignoring the default Uncategorized>/<post name>' ('journal/' with no category; a post or page whose slug has no ASCII letters gets a name like post-<id>, listed), a "
      + "page's is its post name under its parents. Keep the original publication date in displayDate (the date "
      + "part of wp:post_date). Categories beyond the first, and all tags, have no Taproot equivalent (tags are "
      + "generated per page type): list them. The featured image becomes coverImage on typed pages, and the same image must also appear in the page's own content (put it at the top of the body), or the site refuses the cover; a free-form page "
      + "has none, so list it.",
      "Content. Convert the HTML to the Markdown subset. Keep body headings from h2 to h4 (deeper levels are refused, so make h5 and h6 an h4). The h1 depends on the template: an article or place review prints its title as the h1, so its body starts at h2 (a recipe and an album print their titles too; their fixed level-2 headings are set out below); a free-form page prints no title, so open its Markdown with a '# ' line holding the page title (a level-1 heading becomes the h1 when no earlier content has claimed it; see help page free-form). Decode HTML entities (&amp;, &#8217;) in titles, excerpts, menu labels and term names; WordPress stores them encoded. An image "
      + "must stand alone in its own block, so split paragraphs around images and lift images out of links; a link "
      + "to the full-size file is dropped, so list it. Tables need a header row and 2 to 12 columns, else write "
      + "a list and report it. Remove Gutenberg block comments and the more-tag marker. In a recipe, times and servings "
      + "go to front matter, text after the steps moves into the introduction with its headings dropped to level 3, and the only "
      + "level-2 headings are Ingredients and Instructions; an album's only level-2 heading is Images.",
      "Report, never silently drop. Shortcodes with no equivalent ([contact-form-7], [adsense], maps, recipe cards "
      + "whose data sits in separate records), iframes and other embeds (a YouTube, Vimeo, X/Twitter, Instagram or TikTok address becomes a plain "
      + "link), scripts, video and audio elements, inline styles, galleries (flattened to sequential images, or an "
      + "album when they are the post), links to content you did not import (keep the absolute old link), and images "
      + "on other hosts. Every item goes in the account with its page and what happened to it.",
      "Media. Save each original in the workspace's media/ directory (PNG, JPEG, GIF or WebP up to 32 MiB each; list SVG, AVIF, HEIC and oversized files, which cannot be uploaded; use the original, not "
      + "the -300x200 thumbnail WordPress also stores), then run 'media upload' once for the whole media/ directory (at most 500 "
      + "files a run). It records every file in .taproot-site-media.json and reports counts and a bounded item list; "
      + "a run that stopped partway is safe to repeat, because identical files deduplicate.",
      "Check before sending. 'validate' (no credential, no request, unless --site) checks every page source, media reference and "
      + "setting in the workspace at once and lists the refusing validators' findings in error.problems with their code and an optional field (most name a file too; an ordinary .pm.json document finding "
      + "puts its source path in a file-qualified field, as pages/post.pm.json:data.body, and a refusal that merges several files also adds file, "
      + "while a .pm.json recipe step finding carries file and a document-relative field), "
      + "and a line field for a Markdown page when the problem has a source line: every problem in a .pm.json page, "
      + "and every section decoration, background and section-owned image problem in a free-form Markdown page. Any other "
      + "Markdown problem, or a decoration or background problem in a typed page such as an article, stops that file at "
      + "its first; recipe steps report all of theirs. The JSON keeps the problems that fit its size budget (problemCount "
      + "always, and problemsTruncated: true only when some were cut; at most 5,000 are kept), and stderr lists the kept ones. "
      + "'validate --site' also reads the site's image records and reports each placed image with no default description "
      + "in imageFindings, with the 'media images describe' command to fix it. "
      + "'pages push --dry-run' then checks the pages against the live site — paths taken, templates, revisions, "
      + "videos — and sends nothing. 'plan' checks the whole workspace against the site and orders what is left "
      + "(media, pages, footer, theme, navigation); 'apply --plan <planHash>' runs exactly that plan.",
      `Navigation. A site can have several menus (header, footer): ask which is primary and list the rest. Rebuild it as nav.json after 'pages push', at most three levels deep with canonical UUID ids, ${LIMITS.navigationItems} items and 200-character titles (help nav); a label-only dropdown heading (a WordPress '#' link) is a GROUP_HEADER, and a child of an item you cannot map is listed, not promoted (page items carry the resourceId from the `
      + "manifest; a custom link is an EXTERNAL_URL item; a category or tag item has no target, so list it). "
      + "For a page or custom link with children, save its address in a same-title first leaf child with a fresh canonical UUID, "
      + "change the parent to GROUP_HEADER and clear its address, then append the original children in order. "
      + "A parent with children has no address of its own; nav push refuses it until the address is moved into a child item.",
      "Redirects. At most 2000 entries; never redirect to a page you did not push. Every imported page's old path (from its <link>) becomes a 301 to its new path, unless the two "
      + "are the same. A category archive redirects to its folder when it became one. Query-string URLs (?p=12), "
      + "feeds, tag archives, author archives and attachment pages cannot be redirect sources or have no "
      + "destination: list them and ask the owner whether each is 410 or goes to an index. A source that a live page "
      + "occupies is refused by the site.",
      "Finish with the account: counts of pages by template, media staged, redirects written, then every unmapped "
      + "item grouped by kind with examples, the questions only the owner can answer, and the verification results "
      + "(redirects check, delivery check).",
    ]),
  }),
  delivery: Object.freeze({
    title: "Delivery verification",
    summary: "delivery check reads a completed deployment's target the way a visitor does and reports HTTP delivery, runtime compatibility and (optionally) browser behaviour as separate dimensions.",
    usage: `${CLI_BINARY_NAME} delivery check (--staging | --production [--url <origin>]) [--wait <seconds>] [--no-browser]`,
    details: Object.freeze([
      "A completed deployment job proves Taproot wrote what it meant to write, not that a visitor receives it. The "
      + "check verifies the latest completed deployment for the target, and notes when the workspace recorded a "
      + "different one.",
      "Routes are the pages a published site links in the workspace manifest (a saved page id, published or "
      + "approved) plus '/', bounded to 20; run pull after approving pages in the app so their statuses are current. "
      + "Saved pages whose manifest status is another one are omitted from that route sample and listed in "
      + "uncheckedRoutes (path and reason, bounded to 20 with a total and fitted to the output bound, never '/'). "
      + "A stale draft status says nothing about whether the deployed site links the page, so the summary says "
      + "they were left out of the sample because of their manifest status, not that they are unchecked: the "
      + "check may still fetch one as a link from another page. The verdict covers the sampled routes and the checks made from them "
      + "(verdictCovers). verdictCovers and uncheckedRoutes are in every delivery report, a failed one included: uncheckedRoutes has "
      + "no items and a total of 0 when no saved manifest page was left out for its status. With no manifest the sample holds only '/', "
      + "so a total of 0 does not show that the other deployed pages were covered. The 20-route bound is reported separately as "
      + "routes.truncated. Each sampled route must answer 200 text/html "
      + "without redirecting. Internal link targets found in those pages are checked too (bounded to 40).",
      "Assets are what the home page declares: favicon links, module preloads, the site bundle, and up to six "
      + "images. A 200 is not enough: the content type must match the kind, so an HTML error page served as an "
      + "image fails.",
      "Runtime: the page's bootstrap pins one runtime version, its entry module and the module each declared "
      + "capability resolves to. The entry must load as JavaScript and every declared capability must resolve and "
      + "load. A page whose bootstrap does not pin a runtime version and entry fails the runtime check.",
      "Browser: a fresh and a returning (same-context, cached) load are compared against the page's pinned entry when "
      + "Playwright resolves from the CLI's own install: npm install --global @taprootio/site-authoring@latest "
      + "playwright && npx playwright install chromium, then rerun through the installed taproot-site command (a "
      + "copy run through npx lives in npm's cache and cannot see a global Playwright). A DevTools "
      + "session on the browser fails any document request that would leave the site origin before it is sent "
      + "(redirect hops, frames, script-driven navigations and popups included), so a target that strays is "
      + "reported with offOriginNavigation and is not loaded again; without that session nothing is loaded and "
      + "the dimension is unchecked. Whether "
      + "the returning load really reused the cached runtime entry (memory or disk) is observed through the same "
      + "session and reported as browser.returningCache, unchecked where it cannot be observed. Every URL the "
      + "probe reports passes the same credential withholding as redirect Locations. Without Playwright the "
      + "dimension is reported as unchecked, never as passed; a cache-busted HTTP fetch cannot stand in for it.",
      "Bounds: four concurrent requests, two attempts per request, 15 seconds each; --wait re-checks failures once "
      + "after at most 120 seconds. The report stays truthful after retry exhaustion: attempts and failures are "
      + "listed with observed and expected values and the final URL. Twenty local-only references and forty "
      + "failure lines are kept across the whole run, and the whole report is trimmed (successful items first, "
      + "then failed items, failure lines, local-only references, capability detail, and finally the runtime "
      + "detail down to its verdict counts, each with totals and truncation flags) so it always fits the output bound.",
      "Read-only and bounded: the staging cookie goes only to the staging origin, only same-origin assets and the "
      + "runtime the page's bootstrap declares are fetched (an authored reference to any other host is content, "
      + "not delivery), local-only references (localhost, *.test, *.local) are reported rather than fetched, a "
      + "redirect Location that could reflect a credential is withheld, bodies are read up to a fixed bound, "
      + "member-only content is not exercised, and nothing is purged, republished or rolled back. A staging check "
      + "mints its own handoff, which ends an earlier review link minted with the same key (see 'help preview').",
      "Verdicts: delivered (no findings), degraded (every route served and the runtime is compatible, "
      + "but an asset, link or browser load did not match), failed (a route or the runtime did not deliver).",
    ]),
    example: Object.freeze({
      command: `${CLI_BINARY_NAME} delivery check --production --url https://www.example.com/ --wait 30`,
    }),
  }),
  walkthrough: Object.freeze({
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
      + "which decides what \"today\" means for relative form date bounds; it is read-only here, so ask the owner to set "
      + "it in the editor under Site settings.",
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
      + "the variants yourself with any image tool (a transparent logo at the highest resolution you have, a square favicon); there is no "
      + "recolor, crop or SVG upload command. Upload each with media upload, then assign lightLogoId and darkLogoId "
      + "(and brand.faviconId) from the image ids .taproot-site-media.json records for those files, so each scheme carries the artwork that reads on its header. "
      + "Optional lightCompactLogoId and darkCompactLogoId in the same styles file provide alternate artwork when a Fixed header above 1.0 starts shrinking. "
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
      + "Unknown settings in taproot-styles.json and site-publishing-preferences.json fail validation and theme push, including dry runs.",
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
  }),
  nav: Object.freeze({
    title: "Navigation workspace contract",
    summary: "nav push replaces the complete tree in nav.json, fenced by the revision pull recorded; item IDs are author-minted canonical lowercase UUIDs.",
    usage: `${CLI_BINARY_NAME} nav push`,
    details: Object.freeze([
      "nav.json is { siteId, navItems }, not a bare array. Defaults are left out: an item has no resourceId or "
      + "externalUrl unless its kind uses one, and no children when it has none. pull and nav push both write that "
      + "form (nav push rewrites the file after it saves), and either form is accepted on the way in, so a pull after "
      + "a push shows no change you did not make.",
      "nav push is fenced by the navigation revision that pull recorded in the manifest (navigation.revision), as "
      + "theme push, footer push and redirects push are fenced by theirs. A tree edited in the app since is refused "
      + "with nav.concurrent_modification and nothing is written: keep a copy of nav.json, run pull, re-apply the "
      + "edits, and push again. A manifest with no navigation revision is refused with nav.pull_required; run pull. "
      + "A successful push records the revision it saved, so the next push is fenced against that state.",
      "kind is NAV_ITEM_KIND_PAGE, NAV_ITEM_KIND_EXTERNAL_URL, or NAV_ITEM_KIND_GROUP_HEADER.",
      "position is optional: omit it for Menu, or use NAV_ITEM_POSITION_HEADER_END for Header end beside the header controls. "
      + "NAV_ITEM_POSITION_UNSPECIFIED and NAV_ITEM_POSITION_MENU are accepted Menu aliases; pull omits both. "
      + "Only top-level PAGE or EXTERNAL_URL leaves can use Header end; dropdown headers and nested items stay in Menu. "
      + "Invalid position is refused at its exact navItems[n].position or nested path before saving. "
      + "Header end links precede the search and theme controls inline. In auto mode they join the collapsed menu "
      + "in original navigation order, including phones; drawer mode always combines them. Minimal layout uses the drawer. "
      + "The existing auto and drawer navigation display choices are unchanged.",
      "appearance is optional: omit it for Link, or use NAV_ITEM_APPEARANCE_BUTTON for Button styling. "
      + "NAV_ITEM_APPEARANCE_UNSPECIFIED and NAV_ITEM_APPEARANCE_LINK are accepted Link aliases; pull omits both. "
      + "PAGE and EXTERNAL_URL leaves can use Button at any depth, in Menu or Header end where that position is available. "
      + "GROUP_HEADER cannot use Button. An invalid appearance is refused at its exact navItems[n].appearance or nested path before saving. "
      + "Button links keep their destination and link behavior in inline menus and the drawer; the current page stays noninteractive. "
      + "In the app, choose Display as in the navigation item dialog.",
      `The tree allows at most ${LIMITS.navigationItems} items. nav.json is bounded to `
      + `${LIMITS.navigationWorkspaceBytes / (1024 * 1024)} MiB; navigation GET and PUT replies are bounded to `
      + `${LIMITS.navigationResponseBytes / (1024 * 1024)} MiB to allow the API's printed defaults.`,
      "PAGE uses resourceId from .taproot-site-manifest.json, never pageId or path.",
      "EXTERNAL_URL uses externalUrl. Only GROUP_HEADER may carry children; it has no destination and may be empty. "
      + "Items with children cannot have an address. Move the address into a child item and use a dropdown header. "
      + "nav push refuses PAGE or EXTERNAL_URL items with children locally as nav.group_target_unexpected at the item path, before saving.",
      "pull preserves an existing linked parent's destination as a same-title first child, followed by its existing "
      + "children, and exposes the parent as GROUP_HEADER. Its ID and the children's IDs stay stable across pulls. "
      + "A normal nav push saves this migrated draft; existing published pages change at the next regeneration and deployment.",
      "externalUrl is an absolute credential-free http/https URL, or a mailto:/tel: contact URL such as "
      + "tel:+15555550123, published exactly as authored. An http or https address on another host opens in a new tab, "
      + "and the link says so to a screen reader.",
    ]),
    example: Object.freeze({
      siteId: "<site-uuid>",
      navItems: Object.freeze([Object.freeze({
        id: "<author-minted-lowercase-uuid>",
        kind: "NAV_ITEM_KIND_PAGE",
        title: "Classes",
        resourceId: "<resourceId-from-manifest>",
      }), Object.freeze({
        id: "<another-author-minted-lowercase-uuid>",
        kind: "NAV_ITEM_KIND_EXTERNAL_URL",
        title: "Sign in",
        externalUrl: "https://app.example.com/sign-in",
        position: "NAV_ITEM_POSITION_HEADER_END",
        appearance: "NAV_ITEM_APPEARANCE_BUTTON",
      })]),
    }),
  }),
  redirects: Object.freeze({
    title: "Redirect map workspace contract",
    summary: `${REDIRECTS_FILE_NAME} is the site's whole redirect map. 'redirects push' replaces it, fenced by the `
      + "revision 'redirects pull' recorded, so a stale write is refused rather than deleting an entry a page "
      + "rename added.",
    usage: `${CLI_BINARY_NAME} redirects pull | ${CLI_BINARY_NAME} redirects push | ${CLI_BINARY_NAME} redirects check`,
    details: Object.freeze([
      "Run 'redirects check' after staging, or read deploy --staging's automatic check. The Node CLI consumes "
      + "a separate staging handoff and checks the acknowledged staging release's frozen map at the edge. "
      + "It reports each path, HTTP status and Location without following targets.",
      "The result carries routeCheck (resolved or unresolved) and redirects: { revision, revisionUnchanged, stagingReleaseVerified, "
      + "verified, total, checked, matched, failed, items: [{ path, status, location, expectedStatus, matches, "
      + "error? }], itemsTruncated? }, at the top level of both redirects check and deploy --staging. An entry "
      + "whose request failed carries error: \"request_failed\". A check that cannot finish at all reports "
      + "verified: false, an empty items list and redirects.error { code, message }.",
      "verified is true when the edge showed the acknowledged output before and after the checks, every frozen entry matched, and the stage stayed the same. "
      + "redirects.waitingForMove lists authored sources whose folder indexes still serve in this stage. "
      + "Stage the page moves to activate those redirects. They are outside the mismatch count. "
      + "Requests are bounded to 90 seconds, eight at a time. Large lists are truncated explicitly, "
      + "with failed entries first. Progress output reports every entry on stderr; --quiet hides it.",
      "redirects check and deploy --staging report no review URL unless you pass --handoff; the check "
      + "authenticates with its own handoff either way. With --handoff, stagingPreview.url is a fresh, single-use "
      + "two-minute handoff, minted after checks. It is emitted only in final JSON, excluded from progress and "
      + "GITHUB_OUTPUT; keep it private. Without it, stagingPreview.reason is staging.handoff_not_requested and "
      + "'staging review' mints one after the first successful staging deployment. Check stagingHosting in status "
      + "for the staging address and acknowledged release separately from candidate readiness. The staging cookie lasts "
      + "five minutes and remains subject to current "
      + "site/host/credential permission. Each run mints its own handoff, which ends an earlier review link "
      + "minted with the same key (see 'help preview').",
      `${REDIRECTS_FILE_NAME} is { siteId, revision, entries }, not a bare array. 'redirects pull' writes it and `
      + "records the revision in .taproot-site-manifest.json; 'pull' writes it too.",
      "An entry is { path, kind, target, status }. kind is 'redirect' (the default) or 'gone'; a gone entry "
      + `carries no target and serves ${GONE_STATUS}.`,
      `status defaults to ${DEFAULT_REDIRECT_STATUS} and accepts ${REDIRECT_STATUSES.join(", ")}. A migration `
      + `wants ${DEFAULT_REDIRECT_STATUS}: it is what tells search engines the old URL has moved for good.`,
      "path is normalized exactly as the published-site edge normalizes a request: a leading slash is added, "
      + "trailing slashes are stripped, and nothing else changes — so a legacy source keeps its suffix and "
      + "'/faqs.html' is a real, representable path. It carries no query string, fragment, or host.",
      "Write a path — and the path part of a site-relative target — in the percent-encoded spelling a browser "
      + "sends ('/caf%C3%A9', '/old%20page'), never the raw one: the edge keys on the encoded pathname, so a raw "
      + "space or non-ASCII character is stored under a key no request matches, and a raw target beside an "
      + "encoded source is the self-loop loop detection cannot see.",
      "target is a site-relative path such as '/classes', or an absolute credential-free http(s) URL. A "
      + "site-relative target keeps its trailing slash: it is a Location a browser follows, not a route key.",
      "A path, or the path part of a site-relative target, is refused when any segment is '.' or '..', when two "
      + "slashes run together, or when a dot or slash is percent-encoded ('%2e', '%2f'); a target's query string "
      + "may carry any of those. The edge and the generator resolve "
      + "those away, so '/x/../visit' would be checked as itself and served as '/visit' — past the occupancy, "
      + "chain, and loop rules that were asked about a different path. Write the resolved path instead.",
      "origin is reported by the site and ignored on push: 'authored' is what you declared, 'path_history' is "
      + "what a page rename recorded. Pull the map, edit it, push the whole thing back — an entry you "
      + "did not change keeps its origin.",
      "Refused, offline and again at the site, each naming the entry index: a chain (a target that is itself a "
      + "source in the same map); a loop (an entry targeting itself); a duplicate path; a gone entry carrying a "
      + "target; and a status outside the allowed set. A chain or loop is judged on the target's path alone, so "
      + "'/b?x=1' and '/b' are the same destination to it.",
      "Refused by the site, which alone knows what it serves: a path a live page, Docs resource, or generated "
      + "resource already occupies. '/' is such a path while the site's home page is served there — and a "
      + "usable source once the home page has moved, which is the entry a home-page rename records. A page you "
      + "deleted ('pages delete', which stages a live page's removal) no longer occupies its path, and neither "
      + "does a folder index once every page under it is deleted, so the redirect goes live in the release that "
      + "removes the page. If the page is kept or restored, it takes its path back and the redirect is dropped. "
      + "An approved move can also empty a folder. Add the old folder redirect yourself and stage the move in "
      + "the same selection. Approving a rename does not publish its redirect. Staging previews the page's "
      + "automatic redirect, and production promotion makes it live and records its path history.",
      "Moving pages to another site: on the old site, point navigation items at the new site's URLs (kind "
      + "NAV_ITEM_KIND_EXTERNAL_URL with externalUrl, and no resourceId) and 'nav push', which the next staging deploy "
      + "carries; change links in pages that stay, 'pages push' and 'approve' them; 'pages "
      + "delete' each moved page; add one entry per old path with the absolute target ('https://new.example/path', in the "
      + "spelling the new site serves) and repoint every entry whose target was a moved page, path_history "
      + "entries included (a changed entry becomes authored; an unchanged one would now be a chain); "
      + "'validate', 'redirects push', 'deploy --staging', then 'redirects check' (delivery check may report a "
      + "removed folder index as degraded, since its path now answers 301). Promoting that release removes "
      + "the pages and starts the redirects at once. Generated lists, the archive and sitemap.xml drop the pages "
      + "with that release.",
      `Bounded: at most ${REDIRECT_LIMITS.entries} entries, ${REDIRECT_LIMITS.pathBytes} bytes of path, and `
      + `${REDIRECT_LIMITS.targetBytes} bytes of target, matching the edge's own key and value limits.`,
      `The ${REDIRECT_LIMITS.pathBytes}-byte path bound governs what you declare, not what the site already `
      + "holds. A page may sit at a longer path, and renaming it records a path_history entry there that "
      + "'redirects pull' returns; such an entry passes 'validate' and pushes back unchanged. The site is the "
      + "authority on that — it alone knows whether a push introduces the path or carries it back — so a push "
      + "that lengthens or changes one is still refused there.",
      `The ${REDIRECT_LIMITS.entries}-entry bound is scoped the same way: a pulled map already holding more `
      + "than that validates and pushes back unchanged, and only a document holding more entries than both the "
      + "bound and the count the last pull recorded is refused — so accumulated path history never has to be "
      + "deleted to make a push land.",
      "A push whose recorded revision predates a page rename is refused as redirects.concurrent_modification. "
      + `Run 'redirects pull', reconcile ${REDIRECTS_FILE_NAME}, and retry; nothing was written.`,
      "Converting an engagement's CSV into this file is the agent's job. The CLI's contract is JSON, on "
      + "purpose: a real migration list needs judgement about which old URLs still deserve a destination and "
      + "which are simply gone.",
      "Entries take effect on the next deploy, staging first. Each is a file inside that release, so it goes live "
      + "exactly when the release does: staging with the staged release, production when it is promoted. The edge "
      + `can keep serving the previous release for up to ${LIMITS.stagingPropagationCeilingSeconds} seconds after a deployment completes, so an entry a `
      + "check does not see may belong to a release the edge has not switched to yet; deploy --staging waits for "
      + "staging to serve the new release and reports stagingServed.",
      "A source cannot name a file the site generates: '/index.html' or any page's own 'index.html', '/404.html', "
      + "'/sitemap.xml', '/robots.txt', '/favicon.ico', the published archive's data files ('/published/months.json' "
      + "and '/published/<year>/<month>.json'), the map page's data file ('/map/places.json'), a path under any of those names, or the "
      + "search-engine key file Taproot publishes when a site tells search engines about its releases (32 "
      + "lowercase hexadecimal characters followed by '.txt', in any capitals). Nothing under "
      + "'/taproot/<version>/' (for example '/taproot/5.0.62/manifest.json') can be a source either: the platform "
      + "serves the published-site runtime there before any redirect. The platform "
      + "already redirects every '…/index.html' address to its directory, so no entry is needed for one. A source "
      + "that could not be stored as a file (a dot-prefixed segment, a reserved device name, an escaped percent "
      + "sign) is refused too. 'validate' names the entry and the reason.",
    ]),
    example: Object.freeze({
      siteId: "<site-uuid>",
      revision: "<revision-recorded-by-redirects-pull>",
      entries: Object.freeze([
        Object.freeze({ path: "/faqs.html", kind: "redirect", target: "/faq", status: 301 }),
        Object.freeze({ path: "/old-blog", kind: "redirect", target: "/journal", status: 301 }),
        Object.freeze({
          path: "/book",
          kind: "redirect",
          target: "https://booking.example.test/riverbend",
          status: 302,
        }),
        Object.freeze({ path: "/summer-2019-retreat.html", kind: "gone" }),
      ]),
    }),
  }),
  forms: Object.freeze({
    title: "Form workspace contract",
    summary: `A form is one JSON file, ${FORMS_DIRECTORY}/<key>${FORM_FILE_EXTENSION}. 'forms validate' proves it offline, `
      + "'forms push' creates or updates it on the site, and 'forms pull' reads the site's copy back.",
    usage: `${CLI_BINARY_NAME} forms validate [key...] | ${CLI_BINARY_NAME} forms pull | ${CLI_BINARY_NAME} forms push [key...]`,
    details: Object.freeze([
      `Run 'pull' once first: 'forms pull' and 'forms push' need the pulled workspace's manifest, which records the `
      + "version of each form this workspace last saw. 'forms validate' needs only taproot-site.json.",
      `The file is { key, name, sink, retention_days, notify_owner, definition }. key must equal the file's name `
      + `and is lowercase letters, digits, and single hyphens, at most ${FORM_KEY_MAXIMUM_LENGTH} characters. name is `
      + `1 to ${FORM_LIMITS.nameCharacters} characters and unique on the site, ignoring case: two files, or a file and another form on the site, with the same name `
      + "are refused (forms.name_duplicate, forms.name_taken) before anything is written. "
      + `sink is one of ${FORM_SINKS.join(", ")} and defaults to `
      + "'none' (store submissions only); 'newsletter' requests double-opt-in confirmation for the contact address. "
      + "A newsletter sink requires a required email contact field and at least one consent checkbox; every consent checkbox must be checked. "
      + "If forms push reports forms.newsletter_disabled, use sink: none or ask a Taproot platform administrator to enable "
      + "Newsletter sink enabled under Site Forms. "
      + `retention_days is ${FORM_RETENTION_DAYS.minimum} to ${FORM_RETENTION_DAYS.maximum} (a site's plan may cap it lower): `
      + "submissions are deleted that many days after they arrive. Leave it out and the site chooses on creation (its "
      + "plan's default, usually 365) and keeps the current value on an update. Shortening it deletes the submissions that fall outside it, "
      + "so a key cannot do it; the site refuses it, and an owner or admin must make that change.",
      "For a newsletter signup, the site needs a license that includes newsletters, a saved physical mailing address "
      + "and an enabled Newsletter. Place the form on a published page. On the live site, a visitor submits the "
      + "contact email and consent, then follows the confirmation link in their inbox. Staging test submissions "
      + "send no confirmation email and do not add subscribers. In Newsletter → Subscribers "
      + "the address stays pending until it confirms. To route confirmed readers to a specific manual audience, "
      + "choose an active audience in the form editor or set definition.newsletter_audience_id to that audience's ID. "
      + "The confirmation adds the reader to the chosen audience. For a Newsletter form, set the custom after-submit message "
      + "to tell visitors what to do, for example 'If your subscription still needs confirmation, check your inbox for a confirmation link.' "
      + "A staging test also shows that message, beside the staging notice.",
      "For a reusable newsletter signup, put heading, introduction, context and finePrint beside formKey in the reusable Form definition in settings/reusable-blocks.json. "
      + "Place the block with just reusableKey. Edit the definition once, then include publishing preferences in the next stage. "
      + "The privacy link uses finePrint.linkLabel and finePrint.linkUrl together. See help component form for the inline fields.",
      "In Newsletter → Templates, publish an email template version. In Campaigns, create a draft, choose that "
      + "version and a saved audience or all eligible subscribers, write the issue, preview it and send a test. "
      + "Then send or schedule the campaign. Every campaign includes unsubscribe links for that site's newsletter.",
      "Use Newsletter → Subscribers → Export subscribers to download addresses, subscription status and consent "
      + "history as CSV. Form submission retention controls the Forms inbox separately from newsletter consent "
      + "and subscription history. Unsubscribing stops this site's newsletter sends. Subscription erasure removes identifying "
      + "newsletter records while keeping anonymous delivery counts.",
      "notify_owner is an optional top-level boolean, independent of the sink. New forms default to false; omitting it "
      + "on an existing form preserves the site's preference. It opts into hourly counts-only email to the current site "
      + "account owner, never visitor answers or addresses. This setting takes effect without a new version or publishing. "
      + "Delivery also requires Taproot's rollout and email provider readiness; opt-in enables neither, and earlier submissions are not backfilled.",
      `definition is { fields, contact_field?, submit_label?, after_submit? } (contact_field only with several email fields). Each field is { id, type, label, hint?, ...constraints }; the closed `
      + `field types are ${FIELD_TYPES.join(", ")}. hint is optional helper text of up to ${MAX_HINT_LENGTH} `
      + "characters, drawn under the field on the published form. The published form marks a required field itself: its label "
      + "ends with ' *' and the form shows a '* Required' legend by default. Use the field label or hint for the visitor's instructions. The "
      + "stored label stays exactly as written. "
      + `At most ${MAX_FIELDS} fields and ${MAX_SUBMISSION_BYTES} bytes `
      + "per submission. There are no author-supplied regular expressions: use 'format' from its closed list. "
      + "The exact constraints per type are in shared/field-schema.json, which 'forms validate' enforces by "
      + "running the same validator the published form and the site use. Each refusal names the field path and a "
      + "stable code such as duplicate_id or unknown_constraint.",
      "A date field's min and max are each a fixed 'YYYY-MM-DD' date or a relative limit, { from, offset_days? }. "
      + `from is one of ${DATE_ANCHORS.join(", ")}, the site's calendar date today or that day of this or next month; `
      + `offset_days is a whole number of days from -${MAX_DATE_OFFSET_DAYS} to ${MAX_DATE_OFFSET_DAYS} (default 0; a `
      + "year either way covers a leap year, and further out is a fixed date). There is no expression language. "
      + "'Today' is the site's date in the site's time zone, which is UTC until the owner sets one in the editor's "
      + "Site settings; 'pull' shows it as timeZone in settings/site-publishing-preferences.json, read-only here. "
      + "The published form sets the date picker's limits when the page loads and checks them again when the visitor "
      + `submits; the site lets a relative minimum reach back ${RELATIVE_BOUND_GRACE_DAYS} day so a visitor who loaded `
      + "the page before midnight and submits after it is not refused for a date the page offered (a relative maximum "
      + `and a fixed date are never loosened). Within the next 30 days: ${JSON.stringify(FORM_DATE_WINDOW_FIELD)}. `
      + `A day next month: ${JSON.stringify(FORM_NEXT_MONTH_FIELD)}. A fixed and a relative limit may be mixed. 'forms `
      + "validate' refuses an unknown anchor or an offset out of range as invalid_constraint, and a minimum after the "
      + "maximum as min_exceeds_max only when both are fixed dates or both start from the same anchor; other pairs "
      + "depend on the day and are not compared.",
      `submit_label is the text on the submit button, up to ${MAX_SUBMIT_LABEL_LENGTH} characters; leave it out for "Send". `
      + "after_submit says what the visitor sees once a response is sent. Leave it out, or write "
      + `{ "show": "message" }, for Taproot's own confirmation; { "show": "message", "message": "..." } replaces `
      + `its words (up to ${MAX_AFTER_SUBMIT_MESSAGE_LENGTH} characters, line breaks kept). { "show": "page", `
      + `"page_path": "/thanks" } sends the visitor to that page on this site instead. The page is written as `
      + "its path: a leading slash, no trailing slash, '/' for the home page. 'forms push' looks the page up "
      + "and stores it by its resource id, so the form keeps pointing at the page if it is renamed, and 'forms "
      + "pull' writes the page's current path back. A page_resource_id is accepted in place of page_path, and a "
      + "pull keeps it only for a page that no longer exists. A file whose page_path names no page on the site is "
      + "refused as forms.page_not_found, so push the page first. It need not be published to save the form, but "
      + "a deploy whose release does not publish that page is refused, naming the form and the page. The path in "
      + "each release is the one the page has in that release, so the published form never asks the site where "
      + "to go. The page must be one you created, the home page included: a generated page (a folder index or "
      + "the published archive), the 404 page, a legal page (help page legal) and an integration-managed page are refused as forms.page_not_allowed. The button text and the confirmation belong to the form, not to the page that places it: "
      + "the form block takes formKey and optional layout: compact. Compact needs a required contact email and one consent checkbox, with no other fields.",
      "A form's contact address is the value of one email field, stored with each submission. That is what lets the "
      + "owner find and delete every row for a visitor who asks. With exactly one email field, that field is the "
      + "contact address and the file leaves contact_field out (a file that names it anyway is accepted, and a pull "
      + "writes it without). With two or more email fields, contact_field must name one of them; leaving it out is "
      + "refused as contact_field_required. A form with no email field has no contact address, and contact_field "
      + "there is refused as invalid_contact_field.",
      `A consent field's label is the exact words the visitor agrees to, up to ${MAX_CONSENT_LABEL_LENGTH} characters `
      + `(every other field's label is at most ${MAX_LABEL_LENGTH}); a form has no separate consent text. `
      + "Each version freezes the labels, and every submission records the hash of each consent field's label as "
      + "the visitor saw it, so a response shows what each box agreed to.",
      "Editing a definition appends a version on the site; versions are never changed. A page keeps the form "
      + "version it was published with until the next deploy, and a rollback restores the form it shipped with.",
      "definition.presentation optionally overrides the site's form appearance: background, border and shadow are "
      + "optional booleans. Omit a property to inherit the corresponding site preference (formBoxBackground, "
      + "formBoxBorder, formBoxShadow). False turns that surface choice off. Site defaults are background on, "
      + "border off and shadow on. Set presentation.hideRequiredLegend to true to hide the '* Required' legend. "
      + "Omission or false shows the legend when the form has required fields. Required indicators and validation stay in place. "
      + "Omit presentation when it has no choices. The release freezes the form choices and the site defaults. "
      + "If forms push reports forms.appearance_unavailable, retry after the rollout finishes.",
      "Both verbs write the file in one canonical key order, so a pulled file pushed back unchanged reports "
      + "'unchanged' and leaves the bytes as they were. Write your own files in that order and a push rewrites "
      + "nothing you did not change.",
      "'forms push' validates every file and compares every form with the site before the first write. It refuses "
      + "forms.concurrent_modification when the site's version or operational settings moved since this workspace last read it, "
      + "forms.pull_required when the site has a form with that key this workspace never pulled, and forms.archived "
      + "when the form is archived on the site. Reconcile with 'forms pull' and retry; nothing was written.",
      "Submissions are never pulled or pushed. They are visitors' personal data: read, mark, export and delete "
      + "them on the site's Forms page.",
      "To show a form, place the free-form component 'form' on a page (a component:form block) with formKey set "
      + "to the form's key ('help component form' lists its properties). Push the form first: 'pages push' turns the "
      + "key into the form's id for the site and refuses a key the site does not have or has archived, and 'pages pull' "
      + "turns the id back into the key. Use the same block between paragraphs of an article ('help page article'). "
      + "Then deploy: the release freezes the form it was built with.",
      "The delegation.content capability carries site.forms.manage, which every forms verb needs: it covers "
      + "definitions, settings and status. Visitors' submissions are in no capability: reading them "
      + "(site.forms.submissions.read) belongs to the site's owners, admins and moderators, and finding, marking or "
      + "deleting them (site.forms.submissions.manage) to its owners and admins, on the site's Forms page, never to "
      + "a key. A refusal names the missing permission.",
    ]),
    example: Object.freeze({
      key: "contact",
      name: "Contact",
      sink: "none",
      retention_days: 365,
      notify_owner: false,
      definition: Object.freeze({
        fields: Object.freeze([
          Object.freeze({ id: "name", type: "text", label: "Your name", required: true, max_length: 120 }),
          Object.freeze({ id: "email", type: "email", label: "Email", required: true }),
          Object.freeze({ id: "message", type: "long_text", label: "Message", required: true, max_length: 2000 }),
          Object.freeze({ id: "agree", type: "consent", label: "I agree that you may store this message and reply to me." }),
        ]),
        submit_label: "Send message",
        after_submit: Object.freeze({ show: "page", page_path: "/thanks" }),
      }),
    }),
  }),
  marketing: Object.freeze({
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
  }),
  link: Object.freeze({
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
  }),
  media: Object.freeze({
    title: "Image defaults and media upload",
    summary: "Read and change site-owned image defaults by ID, or upload workspace-root-relative raster files and videos.",
    usage: `${CLI_BINARY_NAME} media images list|get|describe | media upload [path...]`,
    details: Object.freeze([
      "media images list returns one page in images.items and images.nextPageToken; pass --page-size 1–100 (default 25) and --page-token with that exact cursor for the next page. --missing-description is a server-side filter for a null image-owned default, independent of placement alt text, captions or decorative mode. No per-result reads or page-body scans run. The authoritative default-completeness findings are in the stored deployment report that health --staging reads after staging. Before staging, validate --site and pages push report the images the workspace places whose default is missing (imageFindings, with the exact media images describe command), reading the site's image records; without --describe-missing-images they never infer a default from placement strings, and a placement's alt text only suggests the text for that command. pages push --describe-missing-images (also with --dry-run) is the one push path that fills a missing default: it sets each such image's default from the one alt text its selected custom or unset placements agree on, never over an existing description, and reports describedImages (set and skipped, each with its total, and the skip reason of every image it left).",
      "media images get <image-id> reads one library image in the selected site. Both reads expose imageId, uploadedName, defaultDescription (null when missing), descriptionRevision as a decimal string, width, height, processingState, previewUrl and responsivePreviewUrls. Preview URLs are for inspection, may expire, and are omitted from GITHUB_OUTPUT. They are not descriptions and these verbs write no workspace file.",
      "media images describe <image-id> --description <text> --expected-revision <n> saves the default; --clear replaces --description to remove it. Supply the exact revision from list/get, including 0; the revision counts description text changes, so a described-then-cleared image is above 0. With --if-missing alone the CLI reads the current revision itself and refuses (media.image_description_exists) before writing when text exists. --if-missing is also an atomic server condition, requires nonblank text, and refuses an existing default. Conflicts report media.image_description_conflict or media.image_description_exists with exit 1; read the current image and reconcile, never retry by overwriting it blindly. Input/option errors use exit 2.",
      "The server owns the 1000-Unicode-scalar limit: outer whitespace is trimmed, blank text becomes null, and oversized text is rejected without truncation. Descriptions may contain Unicode and newlines. The CLI preserves their text in JSON and never copies preview URLs or resolved defaults into page bodies. Site media management is required for all three verbs; profile/account/installation media are excluded. A default edit affects inherited usages at the next selected deployment; current published and in-flight snapshots keep their frozen text, while contextual overrides and decorative placements keep their choices.",
      "Paths are relative to the configured workspace root, not the shell's current directory.",
      "PNG, JPEG, GIF, and WebP are accepted. Each file uploads as its own image: a name such as logo@2x.png is only a filename, nothing pairs it with logo.png, and the platform generates the display sizes from the one file you assign (see help appearance for logos).",
      "For header logos prefer genuine transparent PNG/WebP, check contrast in both themes, and include a simplified square favicon. See help appearance for branding guidance.",
      "Prepare variants locally with any image tool before uploading: a transparent logo at the highest resolution you have (never a 1x and a 2x pair: assign one file and the platform generates the sizes; keep it under the 32 MiB upload limit), a scheme-specific dark logo when one asset does not read on both headers, and a square favicon. The CLI uploads what you give it; it has no recolor, crop, or SVG upload command.",
      "Assign both schemes after uploading: lightLogoId and darkLogoId in settings/taproot-styles.json and brand.faviconId in settings/brand.json take the image ids .taproot-site-media.json records for those files; theme push writes them. See help walkthrough for the full design pass.",
      "Each result item reports file, imageId, deduplicated, width, height and processingState; the delivery URLs (src, urls) are in .taproot-site-media.json, not the result, so an upload of any size reports within its bound. media.total and videos.total count every file, and media.itemsTruncated or videos.itemsTruncated says that list stopped short.",
      "MP4, MOV, and WebM files are uploaded as videos (up to 250 MB each; the site's license sets the cap, and the container is read from the file's bytes, not its name). The CLI reads each file with mediabunny. A file that is H.264 and AAC but not already an MP4 with its index first is rewritten as one without re-encoding; anything else is sent as it is and judged by the server. When the server refuses a file, its one-line message is printed as media.video_refused. A video is ready to play as soon as the upload is confirmed. The CLI sets no poster, because Node has no video decoder: the Videos page picks one automatically for a video uploaded there, and lets the owner choose another frame, so set a CLI-uploaded video's poster there, with its title and caption. The command reports videos.items: { file, videoId, title, caption, fileName, contentType, byteLength, deduplicated, durationMilliseconds, component }, where component.markdown is the component:video fence and component.block the componentBlock node that place it. Needs the site's license to include video.",
      "Place an uploaded video on a page with a video component: a component:video fence in Markdown or a componentBlock of type video, with the returned videoId and optional maxHeight and borderWidth; the poster, caption and shape are the video's own. See help component video. pages push refuses a video that is not in the site's library; validate checks it against fixture.videoIds.",
      "In Markdown, name an uploaded image by its path (such as media/photo.webp) wherever an image goes: body images, coverImage, album images, component image fields and section images. pages push resolves each path through .taproot-site-media.json, which also keeps the src/urls delivery fields a .pm.json image record carries.",
    ]),
    example: Object.freeze({
      command: `${CLI_BINARY_NAME} media upload media/logo.png`,
      markdownImage: "media/logo.png",
      pmJsonImageRecord: Object.freeze({
        imageId: "<image-uuid>",
        src: "<preferred-delivery-url>",
        urls: Object.freeze([Object.freeze({ minWidth: 640, url: "<responsive-delivery-url>" })]),
        width: 1200,
        height: 800,
        alt: "",
      }),
    }),
  }),
  preview: Object.freeze({
    title: "Authoring preview workflow",
    summary: "The no-deploy design loop: render up to five pages under the draft theme, with limits and recovery.",
    usage: `${CLI_BINARY_NAME} preview page <page-path-or-id> [<page-path-or-id>...]`,
    details: Object.freeze([
      `${PREVIEW_DESIGN_LOOP_NOTE} Each preview opens in a browser through a staging handoff.`,
      "Access: theme push needs Design access, and preview page needs Content access with edit permission for each "
      + "selected page, so a credential with Design access alone can save a theme and then be refused by preview page.",
      "Which revision: a page previews its draft if it has one, otherwise its approved revision, otherwise its "
      + "published one. The result's revision field says which (draft, approved or published) and stays the same "
      + "for that snapshot even after the page changes. Every revision renders under the site's draft settings and "
      + "theme, which is what makes this a design loop. A page with none of the three answers preview.no_draft.",
      "Several pages: pass up to five paths or ids. Every selector is resolved to a page first; a sixth page "
      + "answers preview.too_many_pages and naming one page twice (by path and by id) answers preview.page_duplicate, "
      + "both before anything is created. One page returns the flat result; several return previews[], one entry per "
      + "page in the order given, each with its own url, revision, storedPreviewCount, storedPreviewCap and "
      + "evictedPreviews. The command waits for every render and then mints every handoff together, so the "
      + "two-minute links are as fresh as possible; open them straight away. --structured-data takes one page.",
      "Lifetimes: a snapshot lasts one hour. Previewing a page again adds a new snapshot and the earlier one "
      + "keeps working; run preview revoke on it to stop its links. A handoff works once and expires two minutes after it is minted. No command reopens an existing "
      + "snapshot: preview the page again for a fresh handoff. Only at the stored cap is a "
      + "snapshot evicted; evictedPreviews lists them.",
      "Browsers: each snapshot has its own preview cookie, so several previews of one host can stay open in one "
      + "browser profile, and opening a fresh handoff for a different snapshot leaves the others open while their "
      + "snapshots are active. evictedPreviews in the result tells a tab whose snapshot was evicted apart from one whose "
      + "cookie was replaced. A "
      + "handoff works once: reopening a link that was already opened returns 404. To get another link, run preview "
      + "page again; it creates a new snapshot with a new handoff.",
      "If a render or handoff fails after some snapshots exist, the error carries preview (one page) or previews "
      + "(several) with the siteId, pageId, snapshotId, expiresAt and revision of every snapshot already created, and "
      + "never a handoff URL; revoke each with preview revoke, or preview the pages again.",
      "Preview failures carry safe error class, page ID, and node/attribute labels when known. Raw renderer "
      + "messages and page content are not returned. A deploy refuses a retained failed preview matching a "
      + "selected page's content until a newer matching preview is ready, the content changes, or the operator "
      + "explicitly supplies --allow-failed-preview. Pending retries do not clear a known failure; previews "
      + "remain optional and old snapshots without content identity do not block deployment.",
      "deploy --staging and redirects check report no review URL by default, because it is a live single-use "
      + "credential and their JSON is often saved to logs (stagingPreview.reason staging.handoff_not_requested). Run "
      + "staging review for one, or pass --handoff to get a fresh single-use handoff in stagingPreview.url, minted "
      + "after the headless redirect checks. staging review --path <page> (and --review-path <page> beside --handoff) "
      + "opens the review on that page instead of the home page. Handoffs never go to GITHUB_OUTPUT.",
      `Review session: ${STAGING_REVIEW_SESSION_NOTE} Once the session has ended, run staging review again for a `
      + "fresh link, or stay signed in to the Taproot app in a browser whose account can preview the site, to review longer.",
      "A Standard site can stage and review changes privately before a custom domain is connected and verified. "
      + "If you staged before verification, review the preview and address any redirect follow-ups, then connect "
      + "and verify the custom domain and run deploy --staging again before publishing.",
      "For a Standard site, deploy --reset-staging restores the current production release on staging without making it eligible for promotion. Use deploy --staging for your later candidate.",
      "To identify the release Taproot acknowledged, compare status stagingHosting.currentAcknowledgedStagingDeploymentId "
      + "with deploy --staging deployment.id. status stagingHosting.stagingPointerPending reports an update awaiting "
      + "acknowledgement. The deploy's stagingServed reports edge delivery.",
      "On a managed Docs site deploy --staging stages settings only: run staging review (or deploy --staging "
      + "--handoff) and open the URL once, then use the site's theme toggle to review both schemes; no page draft is "
      + "needed to preview a presentation change. When a requested handoff can't be minted the result carries "
      + "stagingPreview.reason "
      + "(staging.host_unavailable, staging.authority_denied, staging.surface_refused, or staging.handoff_unavailable) "
      + "and a recovery step; run staging review to mint another (it works on every surface). Never verify a theme "
      + "on production instead.",
      "Right after a deployment the edge can still serve the previous release. staging review then adds "
      + "stagingPreview.propagation, read from the staging status alone: state unverified with expectedBy (open the "
      + "link promptly, it works once, and reload the staging page after expectedBy, or run staging review again "
      + "after it), or state pending with a message and no expectedBy while a newer release awaits acknowledgement, "
      + "because no deadline is known then. An absent propagation field means no warning was emitted, not that the "
      + "edge is verified: an older server that omits both status fields adds none even during propagation.",
      "A preview uses the site's private staging address, <siteId>.ontaproot.io in production and "
      + "<siteId>.ontaproot.test locally. Run 'deploy --staging' once to make the address live for page previews. "
      + "If preview.staging_unavailable persists, check stagingHosting in status. The result's stagingHost field "
      + "names the address and every handoff uses it. Authors with only Content permission can read stagingHost "
      + "in the preview result. Reading stagingHosting.url in status requires Deployments permission.",
      "A page path resolves through .taproot-site-manifest.json; a canonical page UUID works directly.",
      "The homepage's manifest path is empty; address it as '/', which resolves to that empty root path.",
      "A draft-backed snapshot ends when approve consumes its draft; an approved or published page's snapshot stays readable while you can still edit the page. Any snapshot stays revocable by its ids.",
      "Creation prints pageId, snapshotId, and expiresAt before the bounded render wait starts.",
      "The default stored-preview cap is 10 per authoring key and site; operators can tune it.",
      "Success returns READY with url, snapshotId, revision, expiresAt, storedPreviewCap, storedPreviewCount, and evictedPreviews.",
      "The url is a single-use handoff that expires two minutes after it is minted: opening it consumes it, and a reused, shared, or bookmarked URL answers Not found. Run preview page again for another. Handoffs never go to GITHUB_OUTPUT, including every previews[] url.",
      "At the configured cap, creation revokes the oldest snapshot for the same page first, then the oldest snapshot held by the same key.",
      `A stalled preview can be released with ${CLI_BINARY_NAME} preview revoke <page-id> <snapshot-id>. Revocation addresses the snapshot, not the draft: it works after approve has consumed the draft, revoking an already revoked snapshot succeeds again with status REVOKED, and an unknown, expired-and-cleaned-up, or other-page snapshot answers preview.not_found without revealing whether it exists elsewhere.`,
    ]),
    example: Object.freeze({ command: `${CLI_BINARY_NAME} preview page classes about` }),
  }),
  fixture: Object.freeze({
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
  }),
});

// The box, rather than the value, is the cache: an absent fixture memoizes
// `undefined` instead of being re-read on every call.
let shippedFixtureManifestCache;

/**
 * The shipped fixture's own manifest, read on demand and memoized, or
 * `undefined` when this copy of the package has no readable `examples/`.
 *
 * The read is lazy because `examples/` ships but is not load-bearing. This
 * module sits on the path of every verb (`bin/taproot-site.js` imports
 * `src/cli.js`, which imports this) and of every library consumer through
 * `src/index.js`, while `examples/` is exactly what a `node_modules` pruner or
 * an image-slimming step drops. A static import would turn such a pruned
 * install into an `ERR_MODULE_NOT_FOUND` at module load for `login`, `pull`,
 * `push`, and every other verb; reading here degrades `help fixture` alone.
 */
function shippedFixtureManifest() {
  shippedFixtureManifestCache ??= { value: readShippedFixtureManifest() };
  return shippedFixtureManifestCache.value;
}

function readShippedFixtureManifest() {
  try {
    return JSON.parse(readFileSync(
      new URL(`../examples/${SHIPPED_FIXTURE_NAME}/${FIXTURE_MANIFEST_FILE_NAME}`, import.meta.url),
      "utf8",
    ));
  } catch {
    // Missing, unreadable, or not JSON. The contract the topic states is
    // derived from constants and stays complete without an example, so
    // `help fixture` answers rather than fails.
    return undefined;
  }
}

export function getWorkflowReference(topic) {
  if (!Object.hasOwn(WORKFLOW_REFERENCES, topic)) return undefined;
  const reference = WORKFLOW_REFERENCES[topic];
  if (topic !== "fixture") return reference;
  const example = shippedFixtureManifest();
  // The directory is resolved from this package rather than from the caller's
  // directory, so the path is right for a global install as well as a
  // checkout. Both it and the example are reported only when the fixture is
  // actually present: a pruned install has nothing to locate or to validate.
  return example === undefined
    ? reference
    : Object.freeze({ ...reference, fixtureDirectory: shippedFixtureDirectory(), example });
}

function componentSummary(type) {
  const definition = getComponentDefinition(type);
  return {
    type,
    displayName: definition.displayName,
    summary: definition.summary,
    helpCommand: `${CLI_BINARY_NAME} help component ${type}`,
  };
}

export function listComponentTypeReferences() {
  return COMPONENT_TYPES.map(componentSummary);
}

const EXAMPLE_MEDIA_PATH = "media/photo.webp";

const REUSABLE_BLOCK_CATALOG_COMMAND = `${CLI_BINARY_NAME} pages blocks pull`;
const REUSABLE_BLOCK_RELEASE_GUIDANCE =
  "Include publishing preferences in the release when the definition exists only in draft. "
  + "The draft catalog cannot identify a selected release's definitions.";

function reusablePlacementReference(type) {
  const key = type === "cta" ? "open-house" : "newsletter";
  const data = { reusableKey: key };
  return {
    data,
    schema: {
      type: "object", required: ["reusableKey"], additionalProperties: false,
      properties: { reusableKey: { type: "string", pattern: FORM_KEY_PATTERN.source, maxLength: FORM_KEY_MAXIMUM_LENGTH } },
    },
    markdown: "```component:" + type + "\n" + JSON.stringify(data) + "\n```",
    componentBlock: {
      type: "componentBlock",
      attrs: { componentType: type, componentData: canonicalizeComponentData(type, data) },
    },
    catalog: REUSABLE_BLOCK_CATALOG_COMMAND,
    release: REUSABLE_BLOCK_RELEASE_GUIDANCE,
  };
}

export function getComponentReference(type) {
  const definition = getComponentDefinition(type);
  if (!definition) return undefined;
  const example = definition.example;
  // Markdown names each image by its media path; pages push resolves it (TR01187).
  const markdownData = mapComponentImages(type, example, (value) => (value === null ? null : EXAMPLE_MEDIA_PATH));
  const markdownExample = `\`\`\`component:${type}\n${JSON.stringify(markdownData, null, 2)}\n\`\`\``;
  return {
    type,
    displayName: definition.displayName,
    summary: definition.summary,
    dataEncoding:
      type === "cta" || type === "form"
        ? "Use a JSON string in componentData. A reusable reference also accepts an object, which the CLI sends as the canonical JSON string."
        : "componentData is a JSON string containing an object.",
    componentDataMaxUtf8Bytes: CONTENT_LIMITS.componentDataBytes,
    additionalProperties: false,
    properties: getComponentPropertyReference(type),
    editorInitialData: definition.defaultData,
    accessibility: definition.accessibility,
    example,
    markdownExample,
    ...(definition.authoring
      ? {
        authoringNotes: definition.authoring.notes,
        authoringMarkdownExample: definition.authoring.markdownExample,
      }
      : {}),
    ...(type === "cta" || type === "form" ? { reusablePlacement: reusablePlacementReference(type) } : {}),
    componentBlockExample: {
      type: "componentBlock",
      attrs: {
        componentType: type,
        componentData: canonicalizeComponentData(type, example),
      },
    },
  };
}

function registryFieldReference(name, definition) {
  return Object.freeze({
    name,
    type: definition.type,
    required: definition.required,
    ...(Object.hasOwn(definition, "default") ? { default: definition.default } : {}),
    ...(definition.nullable === true ? { nullable: true } : {}),
    ...(definition.values ? { values: [...definition.values] } : {}),
    ...(definition.pattern ? { pattern: definition.pattern } : {}),
    ...(definition.maximumLength ? { maximumLength: definition.maximumLength } : {}),
    ...(definition.minimum !== undefined ? { minimum: definition.minimum } : {}),
    ...(definition.maximum !== undefined ? { maximum: definition.maximum } : {}),
    ...(definition.minItems !== undefined ? { minItems: definition.minItems } : {}),
    ...(definition.maxItems !== undefined ? { maxItems: definition.maxItems } : {}),
    ...(definition.minScalars !== undefined ? { minScalars: definition.minScalars } : {}),
    ...(definition.maxScalars !== undefined ? { maxScalars: definition.maxScalars } : {}),
    ...(definition.nonWhitespace === true ? { nonWhitespace: true } : {}),
    ...(definition.schemes ? { schemes: [...definition.schemes] } : {}),
    ...(definition.closed === true ? { additionalProperties: false } : {}),
    ...(definition.closedItems === true ? { itemAdditionalProperties: false } : {}),
    ...(definition.opacityByValue ? { opacityByValue: { ...definition.opacityByValue } } : {}),
    ...(definition.urls
      ? {
        responsiveUrls: Object.freeze({
          minItems: definition.urls.minItems,
          maxItems: definition.urls.maxItems,
          itemAdditionalProperties: !definition.urls.closedItems,
          fields: Object.freeze(
            Object.entries(definition.urls.fields).map(([fieldName, field]) =>
              registryFieldReference(fieldName, field)
            ),
          ),
        }),
      }
      : {}),
    ...(definition.srcMustMatchUrls === true ? { srcMustMatchUrls: true } : {}),
    ...(definition.fields
      ? {
        fields: Object.freeze(
          Object.entries(definition.fields).map(([fieldName, field]) =>
            Object.freeze({
              ...registryFieldReference(fieldName, field),
              ...(field.label === undefined ? {} : { label: field.label }),
              ...(field.help === undefined ? {} : { help: field.help }),
              ...(field.requiredKeys ? { requiredKeys: [...field.requiredKeys] } : {}),
              ...(field.optionalKeys ? { optionalKeys: [...field.optionalKeys] } : {}),
              ...(field.tokenByValue ? { tokenByValue: { ...field.tokenByValue } } : {}),
            })
          ),
        ),
      }
      : {}),
  });
}

function sectionAttributeReference() {
  return Object.entries(FREE_FORM_SECTION_REGISTRY.section.attrs).map(([name, definition]) =>
    Object.freeze({
      ...registryFieldReference(name, definition),
      label: definition.label,
      help: definition.help,
    })
  );
}

const SECTION_IMAGE_EXAMPLE = Object.freeze({
  imageId: "3f1c2b4a-5d6e-4f70-8a91-b2c3d4e5f607",
  src: "https://static.example.test/site/img/riverbend-class-1280.webp",
  urls: Object.freeze([
    Object.freeze({ minWidth: 640, url: "https://static.example.test/site/img/riverbend-class-640.webp" }),
    Object.freeze({ minWidth: 1280, url: "https://static.example.test/site/img/riverbend-class-1280.webp" }),
  ]),
  width: 1920,
  height: 1080,
  alt: "A welcoming hot yoga class at Riverbend Wellness",
});
const SECTION_PORTRAIT_IMAGE_EXAMPLE = Object.freeze({
  imageId: "9a8b7c6d-5e4f-4321-a098-76543210fedc",
  src: "https://static.example.test/site/img/riverbend-class-portrait-480.webp",
  urls: Object.freeze([
    Object.freeze({ minWidth: 480, url: "https://static.example.test/site/img/riverbend-class-portrait-480.webp" }),
  ]),
  width: 900,
  height: 1200,
  alt: "A welcoming hot yoga class at Riverbend Wellness",
});
const BACKGROUND_DEFINITION = FREE_FORM_SECTION_REGISTRY.section.attrs.background;
const BACKGROUND_EXAMPLE = Object.freeze({
  image: SECTION_IMAGE_EXAMPLE,
  portraitImage: SECTION_PORTRAIT_IMAGE_EXAMPLE,
  focus: Object.freeze({ x: 0.56, y: 0.42 }),
  portraitFocus: Object.freeze({ x: 0.5, y: 0.32 }),
  scrimStrength: "medium",
});

function backgroundReference() {
  return Object.freeze({
    additionalProperties: false,
    fields: sectionAttributeReference().find((attr) => attr.name === "background").fields,
    defaults: Object.freeze({
      portraitImage: BACKGROUND_DEFINITION.fields.portraitImage.default,
      focus: Object.freeze({ ...BACKGROUND_DEFINITION.fields.focus.default }),
      portraitFocus: BACKGROUND_DEFINITION.fields.portraitFocus.default,
      scrimStrength: BACKGROUND_DEFINITION.fields.scrimStrength.default,
    }),
    scrimOpacityByValue: Object.freeze({ ...BACKGROUND_DEFINITION.fields.scrimStrength.opacityByValue }),
    deliveryUrlPolicy:
      "In Markdown, give image and portraitImage as media paths recorded by media upload (such as \"media/photo.webp\"); pages push stores the image records. In a .pm.json document they are complete site-owned processed-image records: src and every urls[].url must be HTTPS or non-protocol-relative root-relative delivery URLs; credentials, whitespace, controls, and backslashes are rejected.",
    compactBehavior:
      "At the shared compact breakpoint, portraitImage and portraitFocus replace the landscape image and focus when supplied.",
    example: BACKGROUND_EXAMPLE,
    markdownExample: `:::section ${
      JSON.stringify({
        background: { ...BACKGROUND_EXAMPLE, image: "media/class.webp", portraitImage: "media/class-portrait.webp" },
      })
    }\n## Practice with us\n\nFind your next class.\n:::`,
  });
}

const DECORATION_DEFINITION = FREE_FORM_SECTION_REGISTRY.section.attrs.decoration;
const DECORATION_EXAMPLE = Object.freeze({
  image: Object.freeze({
    imageId: "3f1c2b4a-5d6e-4f70-8a91-b2c3d4e5f607",
    src: "https://static.example.test/site/img/starburst-640.webp",
    urls: Object.freeze([
      Object.freeze({ minWidth: 640, url: "https://static.example.test/site/img/starburst-640.webp" }),
    ]),
    width: 1200,
    height: 1200,
    alt: "",
  }),
  anchor: "top-end",
  inlineOffsetPercent: 18,
  blockOffsetPercent: -12,
  inlineSizePercent: 62,
  opacity: 0.09,
  tint: "heading",
});

function decorationReference() {
  return Object.freeze({
    additionalProperties: false,
    fields: sectionAttributeReference().find((attr) => attr.name === "decoration").fields,
    deliveryUrlPolicy:
      "As for the background images: a media path in Markdown (such as \"media/starburst.webp\"), the complete processed-image record in .pm.json, with the same delivery URL rules.",
    tintTokens: Object.freeze({ ...DECORATION_DEFINITION.fields.tint.tokenByValue }),
    example: DECORATION_EXAMPLE,
    markdownExample: `:::section ${
      JSON.stringify({ decoration: { ...DECORATION_EXAMPLE, image: "media/starburst.webp" } })
    }\n## Rooted in warmth\n\nMove with confidence.\n:::`,
    maskGuidance:
      "Use a transparent PNG or WebP whose alpha channel holds only the mark; the section context tints it in both schemes.",
    sizeGuidance:
      "Set inlineSizePercent to size the art by the section's width, or blockSizePercent by its height; the two cannot be combined. Or set repeat to tile a small seamless image: \"repeat\" tiles both ways at its natural size, with neither size; \"repeat-x\" and \"repeat-y\" tile along one axis. Use either percentage size or set sizeMode to \"natural\" with no percentage. Leave repeat out for no tiling.",
    opaqueWarning:
      "An opaque rectangle renders as a tinted rectangle, not a cut-out mark.",
  });
}

const INLINE_FACTS_DEFINITION = FREE_FORM_SECTION_REGISTRY.inlineFacts;
// The third fact carries no label on purpose: a phone number names itself, and
// the row is allowed to mix labelled and standalone facts.
const INLINE_FACT_ITEMS_EXAMPLE = Object.freeze([
  Object.freeze({ value: "4.9 ★", label: "Community rating" }),
  Object.freeze({
    value: "100 Riverside Way, Suite A",
    label: "Elm Harbor",
    url: "https://maps.example.test/?q=100%20Riverside%20Way%20Elm%20Harbor",
  }),
  Object.freeze({ value: "(555) 013-7788", url: "tel:+15550137788" }),
  Object.freeze({ value: "Open today until 8:30 PM", label: "Today's hours", url: "/classes" }),
]);

function inlineFactsReference() {
  const items = INLINE_FACTS_DEFINITION.attrs.items;
  const proseMirror = Object.freeze({
    type: INLINE_FACTS_DEFINITION.nodeType,
    attrs: Object.freeze({ items: INLINE_FACT_ITEMS_EXAMPLE }),
  });
  return Object.freeze({
    nodeType: INLINE_FACTS_DEFINITION.nodeType,
    label: INLINE_FACTS_DEFINITION.label,
    help: INLINE_FACTS_DEFINITION.help,
    additionalProperties: false,
    attrs: Object.freeze({
      items: Object.freeze({
        ...registryFieldReference("items", items),
        itemFieldOrder: Object.freeze(Object.keys(items.fields)),
      }),
    }),
    placement: Object.freeze({ ...INLINE_FACTS_DEFINITION.placement }),
    valuePolicy: `Required non-whitespace plain text; maximum ${items.fields.value.maxScalars} Unicode scalar values. `
      + "Unicode spaces, tabs, and LF/CRLF line breaks are allowed. Line breaks display on separate lines inside the value's link. Other C0/C1 controls, U+2028/U+2029, U+FEFF, and literal <br> tags are rejected.",
    labelPolicy: `Optional non-whitespace plain text; maximum ${items.fields.label.maxScalars} Unicode scalar values. `
      + "Omit it when the value already names itself, such as a rating, an address, or a phone number; a row may "
      + "mix labelled and standalone facts. An empty string is rejected, so omitting a label stays explicit. "
      + "Unicode spaces, tabs, and LF/CRLF line breaks are allowed; other C0/C1 controls, U+2028/U+2029, U+FEFF, and literal <br> tags are rejected. The label follows the value in reading order and is outside its link.",
    urlPolicy:
      "Optional safe HTTP(S), mailto, tel, non-protocol-relative root, fragment, query, or relative URL. Empty/whitespace-only values, other schemes, backslashes, and ASCII controls are rejected; tel: remains a native link. Contact URLs require a body and refuse tel:// and mailto:// authority forms or control characters, consistently with navigation and footer links. An absolute http(s) address on another site opens in a new tab with nothing to set; the site's own addresses and all other values keep the same tab.",
    markdown: Object.freeze({
      fence: INLINE_FACTS_DEFINITION.markdown.fence,
      body: INLINE_FACTS_DEFINITION.markdown.body,
      example: `\`\`\`${INLINE_FACTS_DEFINITION.markdown.fence}\n${
        JSON.stringify(INLINE_FACT_ITEMS_EXAMPLE, null, 2)
      }\n\`\`\``,
    }),
    examples: Object.freeze({ items: INLINE_FACT_ITEMS_EXAMPLE, proseMirror }),
  });
}

function placementMatrix() {
  const nodes = Object.entries(FREE_FORM_SECTION_REGISTRY.rootNodes).map(([type, definition]) => {
    const explicit = definition.placement === "explicit-band";
    return Object.freeze({
      kind: "node",
      type,
      label: definition.label,
      rootPlacement: definition.placement,
      fullBleed: explicit,
      contentPadding: explicit ? "standard by default; section may choose none" : "implicit: standard",
      well: explicit ? "shared site well by default; none removes the cap" : "shared site well",
      measure: type === FREE_FORM_SECTION_REGISTRY.section.nodeType ? "child-defined" : definition.measure,
    });
  });
  const components = Object.entries(FREE_FORM_SECTION_REGISTRY.components).map(([type, definition]) => {
    const rootBand = definition.rootPlacement === "root-band";
    return Object.freeze({
      kind: "component",
      type,
      label: definition.label,
      rootPlacement: definition.rootPlacement,
      fullBleed: rootBand,
      contentPadding: rootBand ? "component-owned" : "implicit: standard",
      well: rootBand ? "none at root" : "shared site well",
      measure: definition.measure,
    });
  });
  return Object.freeze([...nodes, ...components]);
}

const TABLE_DEFINITION = FREE_FORM_SECTION_REGISTRY.table;
const RATE_TABLE_EXAMPLE = "Table: Drop-in rates\n"
  + "| Plan | Rate | Details |\n"
  + "| --- | --- | --- |\n"
  + "| Single class | **$24** | [Book now](/classes) |\n"
  + "| Five-pack | $100 | Save $20 \\| valid for 90 days |";
const COMPARISON_TABLE_EXAMPLE = "Feature | Starter | Studio\n"
  + "--- | --- | ---\n"
  + "Classes | 4 / month | **Unlimited**\n"
  + "Support | [Email](/support) | Email \\| phone";
const ALIGNMENT_TABLE_EXAMPLE = "| Feature | Price |\n| :--- | ---: |\n| Class | $24 |";
const TABLE_JSON_EXAMPLE = Object.freeze({
  type: TABLE_DEFINITION.nodeTypes.table,
  attrs: Object.freeze({ caption: "Drop-in rates" }),
  content: Object.freeze([
    Object.freeze({
      type: TABLE_DEFINITION.nodeTypes.row,
      content: Object.freeze([
        Object.freeze({
          type: TABLE_DEFINITION.nodeTypes.header,
          content: Object.freeze([Object.freeze({
            type: "paragraph",
            content: Object.freeze([Object.freeze({ type: "text", text: "Plan" })]),
          })]),
        }),
        Object.freeze({
          type: TABLE_DEFINITION.nodeTypes.header,
          content: Object.freeze([Object.freeze({
            type: "paragraph",
            content: Object.freeze([Object.freeze({ type: "text", text: "Rate" })]),
          })]),
        }),
      ]),
    }),
    Object.freeze({
      type: TABLE_DEFINITION.nodeTypes.row,
      content: Object.freeze([
        Object.freeze({
          type: TABLE_DEFINITION.nodeTypes.cell,
          content: Object.freeze([Object.freeze({
            type: "paragraph",
            content: Object.freeze([Object.freeze({ type: "text", text: "Single class" })]),
          })]),
        }),
        Object.freeze({
          type: TABLE_DEFINITION.nodeTypes.cell,
          content: Object.freeze([Object.freeze({
            type: "paragraph",
            content: Object.freeze([Object.freeze({ type: "text", text: "$24" })]),
          })]),
        }),
      ]),
    }),
  ]),
});

function tableReference() {
  return Object.freeze({
    nodeTypes: Object.freeze({ ...TABLE_DEFINITION.nodeTypes }),
    attrs: Object.freeze({
      caption: Object.freeze({ ...TABLE_DEFINITION.attrs.caption }),
    }),
    structure: Object.freeze({
      headerRows: TABLE_DEFINITION.rows.header,
      headerCellType: TABLE_DEFINITION.nodeTypes.header,
      dataCellType: TABLE_DEFINITION.nodeTypes.cell,
      paragraphChildrenPerCell: TABLE_DEFINITION.cells.paragraphs,
      paragraphAttrsSupported: TABLE_DEFINITION.cells.paragraphAttrs,
      inlineNodes: Object.freeze([...TABLE_DEFINITION.cells.inlineNodes]),
      marks: Object.freeze([...TABLE_DEFINITION.cells.marks]),
      headerMustContainNonWhitespace: TABLE_DEFINITION.cells.headerNonWhitespace,
      spansSupported: TABLE_DEFINITION.cells.spans,
      unsupportedSpanAttrs: Object.freeze([...TABLE_DEFINITION.cells.spanAttrs]),
    }),
    limits: Object.freeze({
      captionScalars: Object.freeze({
        min: TABLE_DEFINITION.attrs.caption.minScalars,
        max: TABLE_DEFINITION.attrs.caption.maxScalars,
        unit: "Unicode scalar values",
        nonWhitespace: true,
      }),
      dataRows: Object.freeze({ min: TABLE_DEFINITION.rows.minData, max: TABLE_DEFINITION.rows.maxData }),
      columns: Object.freeze({
        min: TABLE_DEFINITION.columns.min,
        max: TABLE_DEFINITION.columns.max,
        everyRowMatchesHeader: !TABLE_DEFINITION.columns.ragged,
      }),
      cellTextScalars: Object.freeze({
        max: TABLE_DEFINITION.cells.maxTextScalars,
        unit: "Unicode scalar values across text descendants; marks and hard breaks add zero",
      }),
    }),
    placement: Object.freeze({ ...TABLE_DEFINITION.placement }),
    captionGuidance:
      "Use a caption when surrounding prose does not already name the table; omit it when an immediately preceding heading already names the table.",
    markdown: Object.freeze({
      captionSyntax: `${TABLE_DEFINITION.markdown.captionPrefix}Caption text`,
      captionMustImmediatelyPrecedeHeader: TABLE_DEFINITION.markdown.captionImmediate,
      outerPipes: TABLE_DEFINITION.markdown.outerPipes,
      literalPipeEscape: TABLE_DEFINITION.markdown.literalPipeEscape,
      delimiter:
        `one or more hyphens per column (minimum ${TABLE_DEFINITION.markdown.delimiterMinHyphens}); no other text`,
      alignment: TABLE_DEFINITION.markdown.alignment,
      blankLineTerminates: TABLE_DEFINITION.markdown.blankLineTerminates,
    }),
    examples: Object.freeze({
      rateTable: RATE_TABLE_EXAMPLE,
      comparisonTable: COMPARISON_TABLE_EXAMPLE,
      rejectedAlignment: ALIGNMENT_TABLE_EXAMPLE,
      proseMirror: TABLE_JSON_EXAMPLE,
    }),
    corrections: Object.freeze([
      Object.freeze({
        code: CONTENT_ERROR_CODES.childNotAllowed,
        correction:
          "Move a table to the document root or directly into a top-level section; cells contain a paragraph, never another block.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.attrUnknown,
        correction:
          "Keep only the optional caption attribute on table; tableRow, tableHeader, and tableCell have no attributes or appearance controls.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableHeader,
        correction:
          "Put exactly one tableRow first, use only tableHeader cells in it, and give every header non-whitespace text.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableShape,
        correction:
          "Use tableRow children, tableHeader only in the first row, tableCell after it, and keep tables at root or directly in a section.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableRagged,
        correction:
          "Add or remove cells so the delimiter and every data row have exactly the header row's column count.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableBounds,
        correction:
          `Use ${TABLE_DEFINITION.rows.minData}-${TABLE_DEFINITION.rows.maxData} data rows, ${TABLE_DEFINITION.columns.min}-${TABLE_DEFINITION.columns.max} columns, captions up to ${TABLE_DEFINITION.attrs.caption.maxScalars} scalars, and cells up to ${TABLE_DEFINITION.cells.maxTextScalars} text scalars.`,
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableCellContent,
        correction:
          "Give every tableHeader and tableCell exactly one paragraph containing only text, hardBreak, and the supported marks/links.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.tableSpan,
        correction: "Remove colspan, rowspan, and colwidth; express every column with one explicit cell in every row.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.markdownTable,
        correction:
          "Use a pipe header, a matching hyphen-only delimiter, at least one data row, and a blank line before the next block.",
      }),
      Object.freeze({
        code: CONTENT_ERROR_CODES.markdownTableAlignment,
        correction: "Remove alignment colons from delimiter cells; alignment is not part of this contract.",
      }),
    ]),
  });
}

const TABLE_REFERENCE = tableReference();
const INLINE_FACTS_REFERENCE = inlineFactsReference();
const BACKGROUND_REFERENCE = backgroundReference();

const SECTIONS_REFERENCE = Object.freeze({
  summary: "The :::section container for free-form pages: its fields, photo backgrounds, decorations, and where each block may sit.",
  node: Object.freeze({
    type: FREE_FORM_SECTION_REGISTRY.section.nodeType,
    label: FREE_FORM_SECTION_REGISTRY.section.label,
    help: FREE_FORM_SECTION_REGISTRY.section.help,
    minimumChildren: FREE_FORM_SECTION_REGISTRY.section.minimumChildren,
    additionalProperties: false,
    attrs: Object.freeze(sectionAttributeReference()),
    content: "ordinary flow blocks or columns layouts; sections may not nest",
  }),
  markdownSyntax: ":::section {JSON object}\nordinary structured Markdown\n:::",
  example:
    ":::section {\"context\":\"inverted\",\"contentPadding\":\"standard\",\"surface\":\"none\"}\n## A real band\n\nOrdinary structured Markdown remains editable here.\n:::",
  topLevelOnly: true,
  defaults: Object.freeze(Object.fromEntries(
    Object.entries(FREE_FORM_SECTION_REGISTRY.section.attrs).map(([name, definition]) => [name, definition.default]),
  )),
  background: BACKGROUND_REFERENCE,
  decoration: decorationReference(),
  placementMatrix: placementMatrix(),
});

const FREE_FORM_REFERENCE = Object.freeze({
  type: "free-form",
  displayName: "Free-form page",
  summary:
    "A page whose body is authored as validated ProseMirror, directly or through the supported Markdown subset. It renders no automatic heading: open the body with a '# ' title line.",
  workspace: Object.freeze({
    directory: "pages/",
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
        + "Revision covers the stored body, title, path, short description and cover image. Approval, staging and production "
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
        + "authors list includes member-linked site authors and refreshes authors.json. "
        + "authors add <handle> --name <name> [--email <address>] creates an added author. The email stays private. "
        + "A site author's byline can link to a page on the site (--link-page <path or resourceId>) or a web address "
        + "(--link-url <address>), never both (authors.link_conflict), and show an image from the media library "
        + "(--image <media path or image id>). --same-as <url>, repeated, lists the author's profile links "
        + "(up to 10 https addresses, in order; authors.same_as_invalid). authors set <handle> changes the name, email, "
        + "link, image or profile links, sending only what is passed; --no-link, --no-image, --no-email and "
        + "--no-same-as clear, and --same-as replaces the whole list. It asks for the deployments capability "
        + "because changing the byline or profile links of an author on published pages queues a deployment "
        + "(authors.deployment_refused when that is not allowed). When the sign-in exchange reports a Taproot that "
        + "has not rolled out profile links, --same-as and --no-same-as are refused before anything is sent "
        + "(cli.taproot_outdated); a TAPROOT_SITE_KEY run has no exchange to check. authors.json records "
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
        + "displayAuthor chooses the site author shown, and pull records the saved handle.",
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
        + "A later site edit invalidates that recovery. Workspaces without a reconciled revision and older servers leave the guard unarmed.",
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
          + "displayAuthor and structuredDataPerson live there too: pages meta set <path> --display-author/--structured-data-person. "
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
      attrs: Object.freeze(Object.entries(FREE_FORM_SECTION_REGISTRY.blockquote.attrs).map(([name, definition]) => Object.freeze({ name, ...definition }))),
      valuePolicy: "All fields are optional; absent or null means omitted. Supplied values must be nonblank single-line plain text, with no control characters. Values are retained exactly, never truncated or rewritten. Unknown settings are refused at their attribute path.",
      urlPolicy: "cite accepts only an explicit HTTP or HTTPS address or a root-relative path beginning with one slash. Protocol-relative, mailto, tel, script/data URLs and backslashes are refused. The URL is never fetched. Root-relative and same-site sources stay in the same tab; off-site HTTP(S) sources open in a new tab with the usual accessible cue.",
      markdownSyntax: `${FREE_FORM_SECTION_REGISTRY.blockquote.markdown.open} {JSON attrs}\nordinary Markdown without an extra > prefix\n${FREE_FORM_SECTION_REGISTRY.blockquote.markdown.close}`,
      metadataExample: `${FREE_FORM_SECTION_REGISTRY.blockquote.markdown.open} {"attribution":"Aldous Huxley","sourceTitle":"Brave New World","cite":"https://www.huxley.net/bnw/four.html"}\nWords can be like X-rays.\n${FREE_FORM_SECTION_REGISTRY.blockquote.markdown.close}`,
      pmJsonExample: Object.freeze({
        type: FREE_FORM_SECTION_REGISTRY.blockquote.nodeType,
        attrs: Object.freeze({ attribution: "Aldous Huxley", sourceTitle: "Brave New World", cite: "https://www.huxley.net/bnw/four.html" }),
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
  sectionsPointer: `Sections (the :::section container, its fields, photo backgrounds, decorations, and where each block may sit) are in '${CLI_BINARY_NAME} help sections'.`,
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

/** True of every page type, so `help pages` owns it and the type topics do not repeat it. */
export const PAGE_SOURCE_CONFLICT_RULE = "Two sources for one path are refused (pages.path_conflict).";

/** What follows a page change; `help pages` and `pages meta set` say it in the same words (TR01485 F10). */
export const PAGE_CHANGE_GUIDANCE = `After a page changes, run ${pageChangeSequence("<page-path>")}. `
  + `A legal page is the exception, because approve refuses it: run ${legalPageChangeSequence("<page-path>")}.`;

export function listPageTypeReferences() {
  return PAGE_TYPES.map((type) => {
    const reference = type === "free-form" ? FREE_FORM_REFERENCE : getTypedPageReference(type);
    return {
      type,
      displayName: reference.displayName,
      summary: reference.summary,
      helpCommand: `${CLI_BINARY_NAME} help page ${type}`,
    };
  });
}

const PAGE_INSET = Object.freeze({
  file: "settings/taproot-styles.json",
  path: "settings.contentInset",
  helpCommand: `${CLI_BINARY_NAME} help appearance`,
});

const RECIPE_ANCHOR = Object.freeze({
  name: "recipe.anchor",
  value: "#recipe",
  where: "the recipe card on every recipe page that renders it",
  source: "recipe card",
});

const BADGE_PAGE_TYPES = new Set(["article", "album", "recipe", "place-review"]);
function pageBadgeReference(type) {
  return {
    setting: "pageTagBadges",
    default: DEFAULT_PAGE_TAG_BADGES,
    renders: "On Standard sites, page displays authored tags in the page header. Page-and-cards also displays them in folder indexes and Latest Posts cards.",
    visibility: "Badges show explicitly assigned tags from the release’s selected page version, sorted alphabetically ignoring case. System tags and tags from member-only pages are omitted.",
    preview: "Generator-backed authoring preview shows the badges. The editor page preview and component previews keep their existing markup.",
    destinations: "Use settings.tagDestinations in settings/site-publishing-preferences.json to link a tag to a page resource ID. "
      + "Tags without a current published destination appear as plain badges. See help appearance for the complete tag listing workflow.",
    componentProperties: getSettableComponentProperties()
      .filter(property => property.component === "esp-badge" && property.syntax === "color").map(({ name }) => name),
    ...(supportsBadgeFocusRing() ? { focusRing: `Set the outside focus ring separately with ${BADGE_FOCUS_RING}. `
      + "It defaults to --esp-color-link. Theme resolve checks 3:1 against surrounding surfaces." } : {}),
    ...(type === "recipe" ? {
      recipeMetadata: "The bottom tag bar shows the same authored badges and links as the header, even when pageTagBadges is off. "
        + "Set recipeTagsContent to metadata or both to include category, cuisine and method. Both keeps the authored badge and its link for a shared name, ignoring case. "
        + "Metadata links can use a matching site tag's destination or an explicit recipeMetadataDestinations entry. See help settings.",
    } : {}),
  };
}

export function getPageTypeReference(type) {
  if (type === "free-form") {
    return {
      ...FREE_FORM_REFERENCE,
      components: listComponentTypeReferences(),
      contentInset: PAGE_INSET,
      fixedValues: Object.freeze([]),
      tokenReach: getPageTokenReach(type),
    };
  }
  const page = getTypedPageReference(type);
  if (!page) return undefined;
  return Object.freeze({
    ...page,
    ...(type === "article" ? { reusableBlocks: ["cta", "form"].map(reusablePlacementReference) } : {}),
    ...(BADGE_PAGE_TYPES.has(type) ? { tagBadges: pageBadgeReference(type) } : {}),
    contentInset: PAGE_INSET,
    fixedValues: Object.freeze(type === "recipe" ? [RECIPE_ANCHOR] : []),
    tokenReach: getPageTokenReach(type),
  });
}

export function getTokenReference() {
  return {
    ...buildTokenPaintCatalog(),
    pinning: "structure drives both border and shadow, and pinning either through semanticMappings "
      + "(with its token in explicitMappingTokens at the root) colors it alone.",
  };
}

function formatTokenReference({ tokens, paintCatalog, pinning }) {
  const derivations = Object.entries(tokens).map(([name, { derivation, note }]) => {
    const rolePlan = derivation === null ? note : `${derivation.role}.${derivation.slot} — ${derivation.defaultStop}`;
    return `  ${name.padEnd(18)} ${rolePlan}`;
  });
  return [
    "What each token paints",
    ...formatTokenPaints(tokens, paintCatalog),
    "",
    "Static role plan and default lightness stops",
    ...derivations,
    "",
    pinning,
    "",
  ].join("\n");
}

function formatPageTokenReach(rows = []) {
  if (!rows.length) return "";
  return "\n\nTemplate token reach\n" + rows.map(({ token, file, markup, part, label }) =>
    `  ${label} — ${token} (${file}, ${markup}, ${part})`
  ).join("\n") + "\n";
}

function schemaLabel(schema) {
  if (schema.anyOf) return schema.anyOf.map(schemaLabel).join(" | ");
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  if (schema.type === "array") return `array<${schemaLabel(schema.items)}>`;
  if (Array.isArray(schema.type)) return schema.type.join(" | ");
  if (schema.format) return `${schema.type} (${schema.format})`;
  return schema.type;
}

function schemaConstraints(schema) {
  const constraints = [];
  if (schema.minimum !== undefined) constraints.push(`minimum ${schema.minimum}`);
  if (schema.maximum !== undefined) constraints.push(`maximum ${schema.maximum}`);
  if (schema.minItems !== undefined) constraints.push(`minimum ${schema.minItems} items`);
  if (schema.maxItems !== undefined) constraints.push(`maximum ${schema.maxItems} items`);
  if (schema.minLength !== undefined) constraints.push(`minimum length ${schema.minLength}`);
  if (schema.maxLength !== undefined) constraints.push(`maximum length ${schema.maxLength}`);
  if (schema.pattern !== undefined) constraints.push(`pattern ${JSON.stringify(schema.pattern)}`);
  if (schema.allowedUnits !== undefined) constraints.push(`allowed units ${schema.allowedUnits.join(", ")}`);
  if (schema.builtInValues !== undefined) constraints.push(`built-ins ${schema.builtInValues.join(", ")}`);
  if (schema.applicationRegistered?.accepted === true) {
    constraints.push(`application-registered names accepted; ${schema.applicationRegistered.requirement}`);
  }
  if (schema.valueDescriptions !== undefined) {
    for (const [value, text] of Object.entries(schema.valueDescriptions)) constraints.push(`${value}: ${text.replace(/\.$/u, "")}`);
  }
  if (schema.description) constraints.push(schema.description);
  return constraints;
}

function formatSchemaLine(name, schema, required, indent) {
  const constraints = schemaConstraints(schema);
  // A required image (TR01322) takes no null in either form.
  const label = schema.markdownType
    ? Array.isArray(schema.type)
      ? "media path | null in Markdown; object | null in .pm.json"
      : "media path in Markdown; object in .pm.json"
    : schemaLabel(schema);
  return `${indent}${name.padEnd(Math.max(1, 28 - indent.length))} ${label}; ${
    required ? "required" : "optional"
  }${constraints.length > 0 ? `; ${constraints.join("; ")}` : ""}`;
}

function nestedSchemaLines(schema, path, indent = "    ") {
  const valueSchema = schema.type === "array" ? schema.items : schema;
  const valuePath = schema.type === "array" ? `${path}[]` : path;
  if (!valueSchema?.properties) return [];

  const lines = valueSchema.markdownType ? [`${indent}${valuePath} in a .pm.json document:`] : [];
  for (const property of valueSchema.properties) {
    const propertyPath = `${valuePath}.${property.name}`;
    lines.push(formatSchemaLine(propertyPath, property.schema, property.required, indent));
    lines.push(...nestedSchemaLines(property.schema, propertyPath, `${indent}  `));
  }
  return lines;
}

function formatComponentProperty(property) {
  const firstLine = `${formatSchemaLine(property.name, property.schema, property.required, "  ")}; ${
    formatOmission(property)
  }`;
  return [firstLine, ...nestedSchemaLines(property.schema, property.name)].join("\n");
}

function formatOmission(property) {
  const initial = property.editorInitial.kind === "value"
    ? `editor initial ${JSON.stringify(property.editorInitial.value)}`
    : "editor initial omitted";
  const omitted = property.whenOmitted.kind === "value"
    ? `when omitted ${JSON.stringify(property.whenOmitted.value)}`
    : property.whenOmitted.kind === "invalid"
    ? "when omitted invalid"
    : property.whenOmitted.kind === "conditional"
    ? `when omitted ${property.whenOmitted.then} if ${property.whenOmitted.condition}, otherwise ${property.whenOmitted.otherwise}`
    : "when omitted unspecified";
  return `${initial}; ${omitted}`;
}

function formatMetadata(field) {
  const defaultForNew = field.defaultForNew === undefined
    ? "omitted for a new page"
    : `default for a new page ${JSON.stringify(field.defaultForNew)}`;
  const requirement = field.requiredForNew
    ? "required for a new page; inherited for a tracked page"
    : `optional; ${defaultForNew}; inherited for a tracked page`;
  return `  ${field.name.padEnd(20)} ${field.type}; ${requirement}${field.description ? `; ${field.description}` : ""}`;
}

function formatSectionAttr(attr) {
  const type = attr.values ? attr.values.map((value) => JSON.stringify(value)).join(" | ") : attr.type;
  return `  ${attr.name.padEnd(20)} ${type}; default ${JSON.stringify(attr.default)}; ${attr.help}`;
}

function formatRegistryField(field, indent = "  ") {
  if (field.type === "processed-image") {
    return `${indent}${field.name.padEnd(Math.max(1, 20 - indent.length))} media path${
      field.nullable ? " | null" : ""
    } in Markdown; processed-image${
      field.nullable ? " | null" : ""
    } in .pm.json; ${field.required ? "required" : `default ${JSON.stringify(field.default)}`}; .pm.json required keys ${
      field.requiredKeys.join(", ")
    }; optional keys ${
      field.optionalKeys.join(", ")
    }; responsive candidates ${field.responsiveUrls.minItems} through ${field.responsiveUrls.maxItems}; minWidth positive integer; optional type ${
      field.responsiveUrls.fields.find((item) => item.name === "type").values.map((value) => JSON.stringify(value))
        .join(" | ")
    }; src must match one candidate; unlisted keys rejected`;
  }
  const type = field.values ? field.values.map((value) => JSON.stringify(value)).join(" | ") : field.type;
  const bounds = field.minimum === undefined ? "" : `; bounds ${field.minimum} through ${field.maximum}`;
  const itemBounds = field.minItems === undefined ? "" : `; items ${field.minItems} through ${field.maxItems}`;
  const scalarBounds = field.maxScalars === undefined
    ? ""
    : `; ${field.minScalars} through ${field.maxScalars} Unicode scalar values${
      field.nonWhitespace ? "; non-whitespace" : ""
    }`;
  // TR01329: a field with no default key is absent until an author sets it.
  const requirement = field.required
    ? "required"
    : Object.hasOwn(field, "default")
    ? `default ${JSON.stringify(field.default)}`
    : "optional; no default";
  const line = `${indent}${field.name.padEnd(Math.max(1, 20 - indent.length))} ${type}${
    field.nullable ? " | null" : ""
  }; ${requirement}${bounds}${itemBounds}${scalarBounds}`;
  return [line, ...(field.fields ?? []).map((child) => formatRegistryField(child, `${indent}  `))].join("\n");
}

function formatPlacement(row) {
  const name = `${row.kind}:${row.type}`;
  return `  ${name.padEnd(29)} ${row.rootPlacement.padEnd(13)} full bleed ${
    row.fullBleed ? "yes" : "no"
  }; ${row.contentPadding}; ${row.well}; measure ${row.measure}`;
}

function formatDesignRecipe(recipe) {
  return `  ${recipe.name}: ${recipe.purpose}\n    section entrance ${recipe.section.entrance}; stagger ${recipe.section.entranceStagger}\n${
    recipe.components.map((component) =>
      `    ${component.type}: ${Object.entries(component.properties).map(([name, value]) => `${name}=${JSON.stringify(value)}`).join(", ")}`
    ).join("\n")
  }`;
}

function formatSectionsReference(sections) {
  return `Top-level section container:\n${sections.example}\n\nSection attributes:\n${
        sections.node.attrs.map(formatSectionAttr).join("\n")
      }\n\nSection photo background (closed object):\n${
        sections.background.fields.map((field) => formatRegistryField(field)).join("\n")
      }\n  delivery URLs         ${sections.background.deliveryUrlPolicy}\n  compact behavior      ${sections.background.compactBehavior}\n\nScrim opacity mapping:\n${
        Object.entries(sections.background.scrimOpacityByValue).map(([name, opacity]) =>
          `  ${name.padEnd(20)} ${opacity}`
        ).join("\n")
      }\n\nResponsive background example:\n${sections.background.markdownExample}\n\nSection decoration (closed object):\n${
        sections.decoration.fields.map((field) => formatRegistryField(field)).join("\n")
      }\n  delivery URLs         ${sections.decoration.deliveryUrlPolicy}\n\nTint mapping:\n${
        Object.entries(sections.decoration.tintTokens).map(([name, token]) => `  ${name.padEnd(20)} ${token}`)
          .join("\n")
      }\n\nTransparent-mask example:\n${sections.decoration.markdownExample}\n\nMask guidance: ${sections.decoration.maskGuidance}\nSize guidance: ${sections.decoration.sizeGuidance}\nWarning: ${sections.decoration.opaqueWarning}\n\nRoot defaults and placement:\n${
        sections.placementMatrix.map(formatPlacement).join("\n")
      }\n`;
}

export function formatReferenceResult(result) {
  switch (result.topic) {
    case "fonts":
      return formatFontCatalog(result.fonts);
    case "tokens":
      return formatTokenReference(result);
    case "sections":
      return formatSectionsReference(result.sections);
    case "topics":
      return `Usage: ${CLI_BINARY_NAME} help <topic> [name] [--json]\n\nReference topics:\n${
        result.topics.map((topic) => `  ${topic.usage.padEnd(48)} ${topic.summary}`).join("\n")
      }\n\nAdd --json for stable machine-readable output.\n`;
    case "page-types":
      return `Page types:\n${
        result.pageTypes.map((page) =>
          `  ${page.type.padEnd(16)} ${page.summary}\n${" ".repeat(19)}Help: ${page.helpCommand}`
        ).join("\n")
      }\n\n${result.sourceRule}\n\n${result.changeSequence}\n\nPage blocks: ${result.pageBlockCatalog.command}\n${result.pageBlockCatalog.description}\n`;
    case "component-types":
      return `Free-form components:\n${
        result.components.map((component) =>
          `  ${component.type.padEnd(16)} ${component.summary}\n${" ".repeat(19)}Help: ${component.helpCommand}`
        ).join("\n")
      }\n`;
    case "design-types":
      return `Composable design blueprints:\nThese are starting points, not templates or instructions to copy protected assets or trade dress. Site purpose, visual language, and interaction intensity are intentionally orthogonal decisions.\n\n${
        result.designs.map((design) =>
          `  ${design.type.padEnd(24)} ${design.summary}\n${" ".repeat(27)}Purpose: ${design.sitePurpose}\n${" ".repeat(27)}Visual language: ${design.visualLanguage}\n${" ".repeat(27)}Interaction intensity: ${design.interactionIntensity}\n${" ".repeat(27)}Help: ${design.helpCommand}`
        ).join("\n")
      }\n`;
    case "design": {
      const design = result.design;
      return `${design.displayName} (${design.type})\n${design.summary}\n\nThese are composable starting points, not templates or instructions to copy protected assets or trade dress.\n\nSite purpose: ${design.sitePurpose}\nVisual language: ${design.visualLanguage}\nInteraction intensity: ${design.interactionIntensity}\n\nContent model:\n  Primary: ${design.contentModel.primary.join("; ")}\n  Supporting: ${design.contentModel.supporting.join("; ")}\n\nRepresentative pages:\n${
        design.representativePages.map((page) => `  ${page.title}: ${page.purpose}`).join("\n")
      }\n\nNavigation shape: ${design.navigationShape}\nTheme direction: ${design.themeDirection}\n\nComponent and section recipes:\n${
        design.recipes.map(formatDesignRecipe).join("\n")
      }\n\nMotion ceiling: ${design.motionCeiling}\nMedia brief: ${design.mediaBrief}\nIntegration boundaries: ${design.integrationBoundaries}\n\nAccessibility cautions:\n${
        design.accessibilityCautions.map((caution) => `  - ${caution}`).join("\n")
      }\n\nUse --json for the stable structured recipes.\n`;
    }
    case "page": {
      const page = result.page;
      const inset = page.contentInset;
      const styling = `\n\nContent inset uses ${inset.path} in ${inset.file}. See ${inset.helpCommand}.\n`
        + formatFixedValues(page.fixedValues) + formatPageTokenReach(page.tokenReach);
      if (page.type !== "free-form") {
        const badges = page.tagBadges;
        const badgeText = badges
          ? "\n\nTag badges (" + badges.setting + ", default " + badges.default + ")\n  "
            + [badges.renders, badges.visibility, badges.preview, badges.destinations, badges.recipeMetadata, badges.focusRing].filter(Boolean).join(" ")
            + "\n  Theme properties: " + badges.componentProperties.join(", ")
          : "";
        const reusable = page.reusableBlocks === undefined ? "" : `\n\nReusable CTA and Form blocks:\nRun '${REUSABLE_BLOCK_CATALOG_COMMAND}' to read the site's draft keys. Use reusableKey as the only field.\n${REUSABLE_BLOCK_RELEASE_GUIDANCE}\n\n${page.reusableBlocks.map(({ markdown }) => markdown).join("\n\n")}`;
        return `${formatTypedPageReference(page).trimEnd()}${badgeText}${reusable}${styling}`;
      }
      const markdownFormat = page.workspace.formats.find((format) => format.extension === ".md");
      const sourceRule = page.workspace.sourceRule;
      return `${page.displayName} (${page.type})\n${page.summary}\n\nWorkspace:\n${
        page.workspace.formats.map((format) => `  ${format.extension.padEnd(9)} ${format.purpose}`).join("\n")
      }\n\nOne source per page:\n  rule                  ${sourceRule.rule}\n  manifest fields       ${
        sourceRule.manifestFields.join(", ")
      }\n  pull                  ${sourceRule.pull}\n  internal state        ${sourceRule.internalState}\n  format change         ${sourceRule.formatChange} (${sourceRule.formatChangeError})\n  renamed source        ${sourceRule.renamedSource} (${sourceRule.renamedSourceError})\n  conflicts             ${sourceRule.conflict} (${sourceRule.conflictError})\n  conflict detail       ${sourceRule.conflictDetail}\n  push conflicts        ${sourceRule.pushConflict} (${sourceRule.pushConflictError})\n  revision              ${sourceRule.revisionSource}\n  recovery              ${sourceRule.conflictRecovery}\n  push selection        ${sourceRule.pushSelection}\n  authors               ${sourceRule.authorship} (${sourceRule.authorshipErrors.join(", ")})\n\nSystem pages: ${page.workspace.systemPages}\n\nMarkdown front matter:\n${
        markdownFormat.metadata.map(formatMetadata).join("\n")
      }\n\nDocument root: { "type": "doc", "content": [...] }\nSupported nodes: ${
        page.document.nodes.join(", ")
      }\nSupported marks: ${
        page.document.marks.join(", ")
      }\nHard break: ${page.document.hardBreak}\n\nLinks:\n  markdown              ${page.document.links.markdown}\n  rel                   ${
        page.document.links.rel.join(", ")
      }\n  default               ${page.document.links.default}\n  in Markdown           ${page.document.links.markdownRule}\n  in .pm.json           ${page.document.links.pmJson}\n  refusals              ${page.document.links.refusals}\n\nBlockquotes:\n  appearance            ${page.document.blockquotes.appearance}\n  attribution           ${page.document.blockquotes.attribution}\n  example\n${page.document.blockquotes.example.split("\n").map(line => `    ${line}`).join("\n")}\n  optional caption      ${page.document.blockquotes.metadata}\n  values                ${page.document.blockquotes.valuePolicy}\n  source URL            ${page.document.blockquotes.urlPolicy}\n  placement             ${page.document.blockquotes.placement}\n  round trip            ${page.document.blockquotes.roundTrip}\n\nBlockquote attributes (closed object):\n${page.document.blockquotes.attrs.map(attr => `  ${attr.name}: ${attr.type} | null; optional; maximum ${attr.maxScalars} Unicode characters. ${attr.help}`).join("\n")}\n\nAttributed Markdown quote:\n${page.document.blockquotes.metadataExample}\n\nDirect ProseMirror blockquote:\n${JSON.stringify(page.document.blockquotes.pmJsonExample, null, 2)}\n\nHeadings and the h1:\n  rule                  ${page.document.headings.rule}\n  banner and hero       ${page.document.headings.claimedFirst}\n  later headings        ${page.document.headings.laterHeadings}\n  depth                 ${page.document.headings.depth}\n  example\n${
        page.document.headings.example.split("\n").map((line) => `    ${line}`).join("\n")
      }\n\nLegal and privacy pages:\n  linking Taproot       ${page.document.legalAndPrivacyPages.rule}\n  example               ${page.document.legalAndPrivacyPages.example}\n  versioned policies    ${page.document.legalAndPrivacyPages.choosing}\n\n${page.sectionsPointer}\n\nColumns inside sections:\n${page.columns.markdownSyntax}\n  placement             ${page.columns.placement}\n  defaults              ${page.columns.defaults}\n  responsive            ${page.columns.responsive}\n  markers               ${page.columns.markers}\n  limits                ${page.columns.node.limits.rowsPerSection} rows per section; ${page.columns.node.limits.blocksPerRegion} blocks per region; ${page.columns.node.limits.nodesPerDocument} nodes and depth ${page.columns.node.limits.nodeDepth}\n  transport             ${page.columns.transport}\n\nSemantic tables:\n  placement             document root or directly inside a top-level section; wide/full-well measure\n  rows                  exactly ${page.tables.structure.headerRows} header row, then ${page.tables.limits.dataRows.min} through ${page.tables.limits.dataRows.max} data rows\n  columns               ${page.tables.limits.columns.min} through ${page.tables.limits.columns.max}; delimiter and every row must match the header width\n  caption               optional non-empty plain text; maximum ${page.tables.limits.captionScalars.max} Unicode scalar values; syntax ${page.tables.markdown.captionSyntax}\n  caption guidance      ${page.tables.captionGuidance}\n  cells                 exactly ${page.tables.structure.paragraphChildrenPerCell} paragraph; headers need non-whitespace text; data cells may be empty; maximum ${page.tables.limits.cellTextScalars.max} text scalars\n  inline                ${
        page.tables.structure.inlineNodes.join(", ")
      }; marks ${
        page.tables.structure.marks.join(", ")
      }\n  pipes                 outer pipes ${page.tables.markdown.outerPipes}; write a literal pipe as ${page.tables.markdown.literalPipeEscape}\n  spans                 unsupported: ${
        page.tables.structure.unsupportedSpanAttrs.join(", ")
      }\n  alignment             ${page.tables.markdown.alignment}; delimiter cells contain hyphens only\n  termination           a blank line ends the table before another block\n\nRate table example:\n${page.tables.examples.rateTable}\n\nComparison table example:\n${page.tables.examples.comparisonTable}\n\nRejected alignment example (${CONTENT_ERROR_CODES.markdownTableAlignment}):\n${page.tables.examples.rejectedAlignment}\nRemove the ':' characters from the delimiter row.\n\nDirect ProseMirror table example:\n${
        JSON.stringify(page.tables.examples.proseMirror, null, 2)
      }\n\nTable error corrections:\n${
        page.tables.corrections.map((entry) => `  ${entry.code.padEnd(34)} ${entry.correction}`).join("\n")
      }\n\nInline facts:\n  placement             document root or directly inside a top-level section; ${page.inlineFacts.placement.measure} measure\n  items                 ${page.inlineFacts.attrs.items.minItems} through ${page.inlineFacts.attrs.items.maxItems}; closed objects in ${
        page.inlineFacts.attrs.items.itemFieldOrder.join(", ")
      } order\n  value                 ${page.inlineFacts.valuePolicy}\n  label                 ${page.inlineFacts.labelPolicy}\n  url                   ${page.inlineFacts.urlPolicy}\n  Markdown              fenced ${page.inlineFacts.markdown.fence} block whose body is a JSON array\n\nInline-facts Markdown example:\n${page.inlineFacts.markdown.example}\n\nDirect ProseMirror inlineFacts example:\n${
        JSON.stringify(page.inlineFacts.examples.proseMirror, null, 2)
      }\n\n${page.document.integrationFragmentNode.type}: ${page.document.integrationFragmentNode.note}\n\nComponents:\n${
        page.components.map((component) => `  ${component.type.padEnd(16)} ${component.summary}`).join("\n")
      }\n\nWorkflow:\n${
        page.workflow.map((step) => `  ${step.command}: ${step.result}`).join("\n")
      }${styling}\nUse --json for exact metadata and component-node shapes.\n`;
    }
    case "component": {
      const component = result.component;
      const reusable = component.reusablePlacement === undefined ? "" : `\n\nReusable placement:\nRun '${component.reusablePlacement.catalog}' for the site's draft keys. Use reusableKey as the only field.\n${component.reusablePlacement.release}\n\n${component.reusablePlacement.markdown}`;
      return `${component.displayName} (${component.type})\n${component.summary}\n\nProperties:\n${
        component.properties.map(formatComponentProperty).join("\n")
      }\n\nUnlisted properties are rejected at every object level.\ncomponentData maximum: ${component.componentDataMaxUtf8Bytes} UTF-8 bytes.\n\nAccessibility:\n${
        component.accessibility.map((note) => `  - ${note}`).join("\n")
      }\n\nValid componentData object:\n${
        JSON.stringify(component.example, null, 2)
      }\n\nMarkdown component fence:\n${component.markdownExample}${
        component.authoringNotes === undefined
          ? ""
          : `\n\nAuthoring by link:\n${component.authoringNotes.map((note) => `  - ${note}`).join("\n")}\n${component.authoringMarkdownExample}`
      }${reusable}\n\nRemember: componentData stores the JSON string. Use --json for the exact nested schema and a complete componentBlock example.\n`;
    }
    case "workflow": {
      const reference = result.reference;
      // Only the fixture reference carries a shipped directory; every other
      // workflow topic renders exactly as it did.
      const shipped = reference.fixtureDirectory === undefined
        ? ""
        : `\nShipped example: ${reference.fixtureDirectory}\nValidate it: ${CLI_BINARY_NAME} validate "${reference.fixtureDirectory}"\n`;
      // Every other topic's example is a literal in this module and is always
      // present; the fixture topic's is a shipped file, so it is omitted the
      // same way the shipped-directory lines are when the file is not there.
      const example = reference.example === undefined
        ? ""
        : `\n\nExample:\n${JSON.stringify(reference.example, null, 2)}`;
      return `${reference.title}\n${reference.summary}\n\nUsage: ${reference.usage}\n${shipped}\n${
        reference.details.map((detail) => `  - ${detail}`).join("\n")
      }${example}\n`;
    }
    case "presentation":
      return formatPresentationReference(result.reference);
    default:
      throw new TypeError(`Unknown reference topic '${result.topic}'.`);
  }
}
