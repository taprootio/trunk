import { isPrivacyFactsHash } from "./legal-privacy-facts.js";
import { FREE_FORM_TEMPLATE_VERSION, TEMPLATE_TYPE_FREE_FORM } from "./api.js";
import { normalizeAuthorHandle } from "./authors-contract.js";
import { authoredTagSlug, validateAuthoredTagNames } from "./_shared/authored-tag-names.js";
import { isVideoEmbedId } from "./_shared/video-embed-url.js";
import { hasControlCharacter, SiteAuthoringError } from "./errors.js";
import { isImageDescriptionMode } from "./_shared/image-description-validation.js";
import { stripImageDescriptionHydration } from "./_shared/image-description-document.js";
import { requireDescriptionLength } from "./page-metadata.js";
import { recipeStepProblems } from "./_shared/recipe-step-contract.js";

/**
 * The authored page templates (TR00893).
 *
 * A page has one template for life, and each template has one *workspace
 * document*: the object every reader and writer in this package agrees on.
 * Free-form keeps its historical shape (the ProseMirror document itself). The
 * other templates use a small wrapper:
 *
 *     { "template": "recipe", "displayDate": "2024-05-01", "displayAuthor": "jane-doe", "coverImageId": "…", "data": { … } }
 *
 * `pull` writes that wrapper, a Markdown source is converted into it, and
 * `pages push` turns it into the API's `PageTemplate`. Because all three meet
 * at the same object, a pull-edit-push cycle changes only what the agent
 * changed, and there is one place that knows each template's shape.
 *
 * `data` follows the API's field names (`Pages.proto`) so nothing needs a
 * translation table; the two deliberate differences are that defaults are
 * always written out (the API's JSON omits them, and a document that gained
 * and lost keys between reads would never be byte-stable) and that a place
 * review's rating uses the words an author writes.
 */

export const TEMPLATE_FREE_FORM = "free-form";
export const TEMPLATE_ARTICLE = "article";
export const TEMPLATE_RECIPE = "recipe";
export const TEMPLATE_ALBUM = "album";
export const TEMPLATE_PLACE_REVIEW = "place-review";
export const TEMPLATE_LEGAL = "legal";
/**
 * A page Taproot generates (the published archive, the map or a folder). It is update-only: the
 * owner's title, breadcrumb, description and introduction are authored, and
 * pages push refuses to create one or to change what it is (TR01195).
 */
export const TEMPLATE_GENERATED = "generated";

/** Wire identity and the `PageTemplate` member that carries each template's data. */
export const PAGE_TEMPLATES = Object.freeze({
  [TEMPLATE_FREE_FORM]: Object.freeze({ wireType: TEMPLATE_TYPE_FREE_FORM, dataKey: "freeFormData" }),
  [TEMPLATE_ARTICLE]: Object.freeze({ wireType: "TEMPLATE_TYPE_ARTICLE", dataKey: "articleData" }),
  [TEMPLATE_RECIPE]: Object.freeze({ wireType: "TEMPLATE_TYPE_RECIPE", dataKey: "recipeData" }),
  [TEMPLATE_ALBUM]: Object.freeze({ wireType: "TEMPLATE_TYPE_ALBUM", dataKey: "albumData" }),
  [TEMPLATE_PLACE_REVIEW]: Object.freeze({ wireType: "TEMPLATE_TYPE_PLACE_REVIEW", dataKey: "placeReviewData" }),
  [TEMPLATE_LEGAL]: Object.freeze({ wireType: "TEMPLATE_TYPE_LEGAL", dataKey: "legalDocumentData" }),
  [TEMPLATE_GENERATED]: Object.freeze({ wireType: "TEMPLATE_TYPE_GENERATED", dataKey: "generatedPageData" }),
});

export const PAGE_TEMPLATE_NAMES = Object.freeze(Object.keys(PAGE_TEMPLATES));

/** Front-matter fields every template accepts. */
export const SHARED_FRONT_MATTER_KEYS = Object.freeze(["title", "path", "description", "template", "author", "structuredData"]);

/**
 * The page-level fields the other templates add. A free-form page's source is
 * its bare document, which has nowhere to carry them, so it does not accept
 * them, except the two person fields below (TR01465).
 */
const TYPED_PAGE_FRONT_MATTER_KEYS = Object.freeze(["displayDate", "publishAt", "displayAuthor", "structuredDataPerson", "articleEnd", "coverImage", "shareImage", "tags"]);

/**
 * The page metadata a free-form page may carry beside `author` (TR01465): who its structured data credits, and
 * whether it names a Person at all. Like `author`, they live in the front matter or, for a .pm.json page, in the
 * workspace manifest entry, never in the bare document.
 */
const FREE_FORM_PERSON_KEYS = Object.freeze(["publishAt", "displayAuthor", "structuredDataPerson"]);

/** Front-matter fields only one template accepts. Others are refused for it. */
const TEMPLATE_FRONT_MATTER_KEYS = Object.freeze({
  [TEMPLATE_FREE_FORM]: Object.freeze([...FREE_FORM_PERSON_KEYS, "shareImage"]),
  // `place` is the Taproot place id an article or album is about (TR01003).
  [TEMPLATE_ARTICLE]: Object.freeze([...TYPED_PAGE_FRONT_MATTER_KEYS, "place"]),
  [TEMPLATE_RECIPE]: Object.freeze([
    ...TYPED_PAGE_FRONT_MATTER_KEYS,
    "prepTimeMinutes",
    "cookTimeMinutes",
    "servings",
    "recipeCategory",
    "recipeCuisine",
    "cookingMethod",
  ]),
  [TEMPLATE_ALBUM]: Object.freeze([...TYPED_PAGE_FRONT_MATTER_KEYS, "seamless", "borderWidth", "place"]),
  [TEMPLATE_PLACE_REVIEW]: Object.freeze([...TYPED_PAGE_FRONT_MATTER_KEYS, "placeId", "rating"]),
  // Generated pages have no Markdown form.
  [TEMPLATE_GENERATED]: Object.freeze([]),
  [TEMPLATE_LEGAL]: Object.freeze([]),
});

export const FRONT_MATTER_KEYS = Object.freeze(
  new Set([...SHARED_FRONT_MATTER_KEYS, ...Object.values(TEMPLATE_FRONT_MATTER_KEYS).flat()]),
);

/** The accepted front-matter fields for one template, for messages and help. */
export function frontMatterKeysFor(template) {
  return [...SHARED_FRONT_MATTER_KEYS, ...(TEMPLATE_FRONT_MATTER_KEYS[template] ?? [])];
}

export const PLACE_REVIEW_RATINGS = Object.freeze({
  "wont-return": "PLACE_REVIEW_RATING_WONT_RETURN",
  "might-return": "PLACE_REVIEW_RATING_MIGHT_RETURN",
  "will-return": "PLACE_REVIEW_RATING_WILL_RETURN",
});
const RATING_NAME_BY_WIRE = Object.freeze(
  Object.fromEntries(Object.entries(PLACE_REVIEW_RATINGS).map(([name, wire]) => [wire, name])),
);

// Not `isCanonicalUuid`: that accepts only RFC 4122 versions 1 to 5, and place
// and image ids are minted by the server, which is free to use any version.
const IDENTIFIER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
/** An id the server minted, of any UUID version. */
export const IMAGE_IDENTIFIER = IDENTIFIER;
const DISPLAY_DATE = /^\d{4}-\d{2}-\d{2}$/u;
const ALBUM_IMAGES_HEADING = "images";
const RECIPE_HEADINGS = Object.freeze(["ingredients", "instructions"]);

export const GENERATED_PAGE_KIND_FOLDER_INDEX = "GENERATED_PAGE_KIND_FOLDER_INDEX";

/** The generated page kinds the site reports, as the API names them (never the unknown kind). */
export const GENERATED_PAGE_KINDS = Object.freeze([
  "GENERATED_PAGE_KIND_PUBLISHED_INDEX",
  GENERATED_PAGE_KIND_FOLDER_INDEX,
  "GENERATED_PAGE_KIND_MAP_INDEX",
]);
/**
 * The kinds Taproot no longer generates (TR01308, TR01309, TR01310), which an older
 * pull may have written. Named, so a typo or the unknown kind is refused as a bad
 * document and is never mistaken for a page Taproot retired.
 */
export const RETIRED_GENERATED_PAGE_KINDS = Object.freeze([
  "GENERATED_PAGE_KIND_TAG",
  "GENERATED_PAGE_KIND_TAGS_INDEX",
  "GENERATED_PAGE_KIND_PUBLISHED_YEAR",
  "GENERATED_PAGE_KIND_PUBLISHED_MONTH",
  "GENERATED_PAGE_KIND_PLACES_INDEX",
  "GENERATED_PAGE_KIND_PLACES_COUNTRY",
  "GENERATED_PAGE_KIND_PLACES_STATE",
  "GENERATED_PAGE_KIND_PLACES_CITY",
  "GENERATED_PAGE_KIND_PLACES_CATEGORY",
]);
/** What a generated page is: system-managed, so a push must send it back unchanged. */
export const GENERATED_IDENTITY_KEYS = Object.freeze([
  "kind",
]);
const GENERATED_KEYS = [
  ...GENERATED_IDENTITY_KEYS,
  "customTitle",
  "breadcrumbTitle",
  "customDescription",
  "cardContext",
  "introductionBody",
];
const GENERATED_TEXT_KEYS = [
  "customTitle",
  "breadcrumbTitle",
  "customDescription",
  // The card colors a folder gives the pages listed under it; empty inherits (TR01474).
  "cardContext",
];
const EMPTY_DOCUMENT = Object.freeze({ type: "doc", content: Object.freeze([]) });

function fail(code, message, field) {
  return new SiteAuthoringError(code, message, { field });
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// ── Template identity ────────────────────────────────────────────────────────

/** The template name for a wire `templateType`, or `undefined` when it is not authorable here. */
export function templateNameForWireType(wireType) {
  return PAGE_TEMPLATE_NAMES.find((name) => PAGE_TEMPLATES[name].wireType === wireType);
}

/** Whether `pull` and `pages push` handle pages of this wire `templateType`. */
export function isAuthorableTemplateType(wireType) {
  return templateNameForWireType(wireType) !== undefined;
}

/** Whether the workspace template accepts an authored tag list. */
export function supportsAuthoredTags(template) {
  return Object.hasOwn(TEMPLATE_FRONT_MATTER_KEYS, template) && TEMPLATE_FRONT_MATTER_KEYS[template].includes("tags");
}

/** Which workspace templates support the site’s article-end placement. */
export function supportsArticleEnd(template) {
  return TEMPLATE_FRONT_MATTER_KEYS[template]?.includes("articleEnd") === true;
}

export function requireArticleEnd(template, value, file, { fromText = false } = {}) {
  if (!supportsArticleEnd(template)) {
    throw fail("pages.article_end_invalid", `'${file}' is a ${template} page, which does not accept articleEnd.`, "articleEnd");
  }
  if (typeof value === "boolean") return value;
  if (fromText && (value === "true" || value === "false")) return value === "true";
  throw fail("pages.article_end_invalid", `'${file}' needs a boolean articleEnd value of true or false.`, "articleEnd");
}

/** Whether a site's wire template supports authored tags. */
export function supportsAuthoredTagWireType(wireType) {
  return supportsAuthoredTags(templateNameForWireType(wireType));
}

/** A snapshot can have valid wire data that a present source list could not write back. */
export function projectAuthoredTagSnapshot({ entries }) {
  const projected = validateAuthoredTagNames(entries.map(({ name }) => name));
  if ("reason" in projected) return projected;

  const bySlug = new Map();
  for (const [index, entry] of entries.entries()) {
    const name = projected.names[index];
    const slug = authoredTagSlug(name);
    if (hasControlCharacter(entry.name)) {
      return { field: `tags[${index}]`, reason: "A stored tag name contains control characters." };
    }
    if (slug !== entry.slug.toLowerCase()) {
      return { field: `tags[${index}]`, reason: "A stored tag name cannot round-trip to its current slug." };
    }
    bySlug.set(slug, name);
  }
  return { names: projected.slugs.map((slug) => bySlug.get(slug)), slugs: projected.slugs };
}

/** Whether this wire template type is a legal document. */
export function isLegalTemplateType(wireType) {
  return wireType === PAGE_TEMPLATES[TEMPLATE_LEGAL].wireType;
}

/** The legal identity fields that remain fixed after creation. */
export function legalIdentity(data) {
  return { documentKey: data.documentKey, documentRole: data.documentRole };
}

/** Whether this wire template type is a generated page. */
export function isGeneratedTemplateType(wireType) {
  return wireType === PAGE_TEMPLATES[TEMPLATE_GENERATED].wireType;
}

/** The system-managed fields of a generated page's `data`, which the manifest records and a push must not change. */
export function generatedIdentity(data) {
  return Object.fromEntries(GENERATED_IDENTITY_KEYS.map((key) => [key, data[key]]));
}

/** The names of the identity fields that differ, for a message. */
export function changedGeneratedIdentity(recorded, data) {
  return GENERATED_IDENTITY_KEYS.filter((key) => recorded[key] !== data[key]);
}

/** The title a generated page is sent with: the owner's, else the one the site last reported. */
export function generatedPageTitle(data, reportedTitle) {
  // Trimmed as Taproot trims it, or a padded title would never match the key a pull recorded.
  return data.customTitle.trim() || reportedTitle;
}

/** The description a generated page is sent with: the owner's, else the one the site last reported. */
export function generatedPageDescription(data, reportedDescription) {
  return data.customDescription.trim() === "" ? reportedDescription : data.customDescription.trim();
}

/** The card colors a folder source names, and empty for any other page (TR01474). */
export function folderCardContext(document_) {
  return documentTemplate(document_) === TEMPLATE_GENERATED ? document_.data.cardContext ?? "" : "";
}

/** The template a canonical workspace document represents. */
export function documentTemplate(document_) {
  return isPlainObject(document_) && typeof document_.template === "string" && document_.type === undefined
    ? document_.template
    : TEMPLATE_FREE_FORM;
}

export function requireTemplateName(value, file) {
  if (typeof value === "string" && Object.hasOwn(PAGE_TEMPLATES, value)) return value;
  throw fail(
    "pages.template_unknown",
    `'${file}' declares template '${typeof value === "string" ? value : ""}'. Supported templates: `
      + `${PAGE_TEMPLATE_NAMES.join(", ")}.`,
    file,
  );
}

// ── Strict shape helpers (source documents) ──────────────────────────────────

export function requireKeys(value, allowed, file, path) {
  if (!isPlainObject(value)) throw fail("pages.document_shape", `'${file}' ${path} must be an object.`, file);
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  if (unknown !== undefined) {
    throw fail(
      "pages.document_shape",
      `'${file}' ${path} has unsupported field '${unknown}'. Supported fields: ${allowed.join(", ")}.`,
      `${file}:${path}.${unknown}`,
    );
  }
  return value;
}

function requireString(value, file, path, { allowEmpty = true } = {}) {
  if (typeof value !== "string" || (!allowEmpty && value.trim() === "")) {
    throw fail(
      "pages.document_shape",
      `'${file}' ${path} must be ${allowEmpty ? "a string" : "a non-empty string"}.`,
      file,
    );
  }
  return value;
}

function requireCount(value, file, path, maximum) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw fail("pages.document_shape", `'${file}' ${path} must be an integer from 0 to ${maximum}.`, file);
  }
  return value;
}

function requireDocument(value, file, path, { nonEmpty = false } = {}) {
  if (!isPlainObject(value) || value.type !== "doc") {
    throw fail(
      "pages.document_shape",
      `'${file}' ${path} must be a ProseMirror document: an object with "type": "doc".`,
      file,
    );
  }
  // The server refuses an empty body only after earlier pages were sent, so the
  // same rule is applied here, before anything is.
  if (nonEmpty && (!Array.isArray(value.content) || value.content.length === 0)) {
    throw fail("pages.body_empty", `'${file}' ${path} has no content.`, file);
  }
  return value;
}

export const RECIPE_STEP_UNSUPPORTED = "pages.recipe_step_unsupported";

function appendRecipeStepProblems(problems, issues, { file, name, sectionIndex, stepIndex, firstLine }) {
  const section = name?.trim() ? `section ${sectionIndex + 1} ('${name.trim()}')` : `section ${sectionIndex + 1}`;
  const stepPath = `data.instructionSections[${sectionIndex}].stepBodies[${stepIndex}]`;
  for (const issue of issues) {
    const line = issue.line ?? firstLine;
    const source = line === undefined ? "" : ` (line ${line})`;
    problems.push({
      code: RECIPE_STEP_UNSUPPORTED,
      file,
      field: stepPath + (issue.path ?? ""),
      ...(line === undefined ? {} : { line }),
      message: `'${file}', ${section}, step ${stepIndex + 1}${source}. ${issue.message}`,
    });
  }
}

function refuseRecipeStepProblems(problems) {
  const first = problems[0];
  if (first === undefined) return;
  throw fail(first.code, first.message, first.field).withProblems(problems);
}

export function requireRecipeStepDocuments(sections, file) {
  const problems = [];
  for (const [sectionIndex, { name, stepBodies }] of sections.entries()) {
    for (const [stepIndex, step] of stepBodies.entries()) {
      appendRecipeStepProblems(problems, recipeStepProblems(step), { file, name, sectionIndex, stepIndex });
    }
  }
  refuseRecipeStepProblems(problems);
  if (!sections.some(({ stepBodies }) => stepBodies.length > 0)) {
    throw fail("pages.recipe_incomplete", `'${file}' needs at least one instruction step with text.`, file);
  }
}

function requireArray(value, file, path) {
  if (!Array.isArray(value)) throw fail("pages.document_shape", `'${file}' ${path} must be a list.`, file);
  return value;
}

function requireIdentifier(value, file, path) {
  if (typeof value !== "string" || !IDENTIFIER.test(value)) {
    throw fail("pages.document_shape", `'${file}' ${path} must be a UUID.`, file);
  }
  return value;
}

// The API parses the date as a .NET DateOnly, whose years run 0001 to 9999. The
// calendar is checked by hand because `Date` would accept year 0 and throws on
// a month of 13, which is a crash where a refusal is wanted.
function isCalendarDate(value) {
  if (typeof value !== "string" || !DISPLAY_DATE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= daysInMonth;
}

export function requireDisplayDate(value, file) {
  if (value === "") return value;
  if (!isCalendarDate(value)) {
    throw fail(
      "pages.display_date_invalid",
      `'${file}' declares displayDate '${typeof value === "string" ? value : ""}', which is not a real calendar date. `
        + "Use YYYY-MM-DD, or leave the value empty to use the first publication date.",
      file,
    );
  }
  return value;
}

/**
 * The requested publish time (TR01623): a date, or a date and a time on the site's clock. It never schedules
 * anything. "" clears it, and an absent value stays absent.
 */
export function declaredPublishAt(value, file) {
  if (value === undefined || value === "") return value;
  const [date, time, ...rest] = typeof value === "string" ? value.split("T") : [];
  if (!isCalendarDate(date) || rest.length > 0 || (time !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(time))) {
    throw fail(
      "pages.publish_at_invalid",
      `'${file}' declares publishAt '${typeof value === "string" ? value.slice(0, 40) : ""}'. `
        + "Use YYYY-MM-DD or YYYY-MM-DDTHH:mm, or leave the value empty to clear it.",
      file,
    );
  }
  return value;
}

const pagePublishAt = (page, generated) =>
  !generated && typeof page.requestedPublishAt === "string" && page.requestedPublishAt !== ""
    ? page.requestedPublishAt
    : undefined;

/**
 * A display author is a site author's handle. An empty value requests the
 * current member owner's default or clears the selection when there is no
 * current member owner. The value `none` is a handle.
 */
export function requireDisplayAuthor(value, file) {
  if (value === "") return value;
  const handle = normalizeAuthorHandle(value);
  if (handle === undefined) {
    throw fail(
      "pages.display_author_invalid",
      `'${file}' declares displayAuthor '${typeof value === "string" ? value.slice(0, 80) : ""}', which is not a `
        + "site author's handle (lowercase letters, digits and single hyphens, such as jane-doe). Use '' to reset the display-author selection.",
      file,
    );
  }
  return handle;
}

/**
 * A JSON boolean or a Markdown literal `true` or `false`. Refusing other values keeps a typo from publishing
 * a Person the author meant to leave out (TR01465).
 */
export function requireStructuredDataPerson(value, file, { fromText = false } = {}) {
  if (typeof value === "boolean") return value;
  if (fromText && (value === "true" || value === "false")) return value === "true";
  throw fail(
    "pages.structured_data_person_invalid",
    `'${file}' declares structuredDataPerson ${typeof value === "string" ? `'${value.slice(0, 80)}'` : "with a value"}, which is `
      + `not ${fromText ? "true or false" : "a JSON boolean (true or false)"}.`,
    file,
  );
}

/** The free-form person fields a front-matter block declares, checked; absent ones stay absent. */
export function freeFormPersonFromFields(fields, file) {
  return definedEntries([
    ["publishAt", declaredPublishAt(fields.get("publishAt"), file)],
    ["displayAuthor", fields.has("displayAuthor") ? requireDisplayAuthor(fields.get("displayAuthor"), file) : undefined],
    [
      "structuredDataPerson",
      fields.has("structuredDataPerson")
        ? requireStructuredDataPerson(fields.get("structuredDataPerson"), file, { fromText: true })
        : undefined,
    ],
  ]);
}

// ── Canonical data per template ──────────────────────────────────────────────

const INGREDIENT_KEYS = ["rawText", "quantity", "unit", "name", "parsed"];
const RECIPE_KEYS = [
  "introductionBody",
  "ingredientGroups",
  "instructionSections",
  "prepTimeMinutes",
  "cookTimeMinutes",
  "servings",
  "recipeCategory",
  "recipeCuisine",
  "cookingMethod",
];
const ALBUM_KEYS = ["introductionBody", "images", "seamless", "borderWidth", "place"];
const ALBUM_IMAGE_KEYS = ["imageId", "caption", "width", "height", "altText", "descriptionMode"];
const ALBUM_MAXIMUM_BORDER_WIDTH = 20;
const MAXIMUM_MINUTES = 100_000;
const MAXIMUM_SERVINGS = 10_000;

export function definedEntries(entries) {
  return Object.fromEntries(entries.filter(([, value]) => value !== undefined));
}

function canonicalIngredient(value) {
  return {
    rawText: value.rawText,
    quantity: value.quantity ?? "",
    unit: value.unit ?? "",
    name: value.name ?? "",
    parsed: value.parsed === true,
  };
}

/**
 * Builds the canonical `data` object from either a source document (strict:
 * unknown fields are refused, because silently dropping an authored field is
 * how content disappears) or a page read from the site (lenient, since the
 * server's JSON omits defaults and may gain fields).
 */
const DATA_BUILDERS = Object.freeze({
  [TEMPLATE_LEGAL]: (raw) => ({
    documentKey: raw.documentKey ?? "",
    documentRole: raw.documentRole ?? "",
    summaryOfChanges: raw.summaryOfChanges ?? "",
    material: raw.material === true,
    ...(raw.factsHash === undefined ? {} : { factsHash: raw.factsHash }),
    body: raw.body,
  }),
  [TEMPLATE_ARTICLE]: (raw) => definedEntries([["body", raw.body], ["place", raw.place]]),
  [TEMPLATE_PLACE_REVIEW]: (raw) => ({ placeId: raw.placeId, rating: raw.rating, body: raw.body }),
  // Defaults are written out, so a page with no custom title reads the same on every pull.
  [TEMPLATE_GENERATED]: (raw) =>
    definedEntries([
      ["kind", raw.kind],
      ["customTitle", raw.customTitle ?? ""],
      ["breadcrumbTitle", raw.breadcrumbTitle ?? ""],
      ["customDescription", raw.customDescription ?? ""],
      // A pull always writes it (the wire projection defaults it to ""); a source file that never named it stays
      // without it, so a push does not send an empty name that would clear the folder's saved colors (TR01474).
      ["cardContext", raw.cardContext],
      ["introductionBody", raw.introductionBody],
    ]),
  [TEMPLATE_ALBUM]: (raw) =>
    definedEntries([
      ["introductionBody", raw.introductionBody],
      [
        "images",
        raw.images.map((image) => {
          const authored = stripImageDescriptionHydration(image);
          return definedEntries([
            ["imageId", authored.imageId],
            ["caption", authored.caption ?? ""],
            ["width", authored.width ?? 0],
            ["height", authored.height ?? 0],
            ["altText", authored.altText],
            ["descriptionMode", authored.descriptionMode],
          ]);
        }),
      ],
      ["seamless", raw.seamless],
      ["borderWidth", raw.borderWidth],
      ["place", raw.place],
    ]),
  [TEMPLATE_RECIPE]: (raw) =>
    definedEntries([
      ["introductionBody", raw.introductionBody],
      [
        "ingredientGroups",
        raw.ingredientGroups.map((group) => ({
          name: group.name ?? "",
          ingredients: group.ingredients.map(canonicalIngredient),
        })),
      ],
      [
        "instructionSections",
        raw.instructionSections.map((section) => ({
          name: section.name ?? "",
          stepBodies: section.stepBodies,
        })),
      ],
      ["prepTimeMinutes", raw.prepTimeMinutes ?? 0],
      ["cookTimeMinutes", raw.cookTimeMinutes ?? 0],
      ["servings", raw.servings ?? 0],
      ["recipeCategory", raw.recipeCategory ?? ""],
      ["recipeCuisine", raw.recipeCuisine ?? ""],
      ["cookingMethod", raw.cookingMethod ?? ""],
    ]),
});

const OPTIONAL_INTRODUCTION = (value, file, path) =>
  value === undefined ? undefined : requireDocument(value, file, path);

/** A Taproot place id, or "" to clear the page's place; omitted leaves it as the site holds it. */
function optionalPlace(value, file, path) {
  if (value === undefined || value === "") return value;
  requireIdentifier(value, file, path);
  return value;
}

/** Strict checks on a source document's `data`, returning it in canonical form. */
function canonicalFolderContext(data, file, path) {
  // The API trims the name too, and takes one only for a folder (TR01474).
  const cardContext = data.cardContext?.trim();
  if (cardContext && data.kind !== GENERATED_PAGE_KIND_FOLDER_INDEX) {
    throw fail(
      "pages.document_shape",
      `'${file}' ${path}.cardContext is set only on a folder page, and this page is not one. Leave it empty.`,
      `${file}:${path}.cardContext`,
    );
  }
  return cardContext;
}

function canonicalLegalSource(data, file, path) {
  requireKeys(data, ["documentKey", "documentRole", "summaryOfChanges", "material", "factsHash", "body"], file, path);
  for (const key of ["documentKey", "documentRole", "summaryOfChanges"]) {
    if (data[key] !== undefined) requireString(data[key], file, `${path}.${key}`);
  }
  if (data.material !== undefined && typeof data.material !== "boolean") {
    throw fail("pages.document_shape", `'${file}' ${path}.material must be true or false.`, file);
  }
  if (data.factsHash !== undefined && !isPrivacyFactsHash(data.factsHash)) {
    throw fail("pages.legal_facts_hash_invalid", `'${file}' ${path}.factsHash must be the SHA-256 hash reported by legal facts.`,
      `${file}:${path}.factsHash`);
  }
  return DATA_BUILDERS[TEMPLATE_LEGAL]({ ...data, body: requireDocument(data.body, file, `${path}.body`, { nonEmpty: true }) });
}

function canonicalSourceData(template, data, file) {
  const path = "data";
  if (template === TEMPLATE_LEGAL) {
    return canonicalLegalSource(data, file, path);
  }
  if (template === TEMPLATE_ARTICLE) {
    requireKeys(data, ["body", "place"], file, path);
    return DATA_BUILDERS[template]({
      body: requireDocument(data.body, file, `${path}.body`, { nonEmpty: true }),
      place: optionalPlace(data.place, file, `${path}.place`),
    });
  }
  if (template === TEMPLATE_PLACE_REVIEW) {
    requireKeys(data, ["placeId", "rating", "body"], file, path);
    requireIdentifier(data.placeId, file, `${path}.placeId`);
    if (!Object.hasOwn(PLACE_REVIEW_RATINGS, data.rating)) {
      throw fail(
        "pages.document_shape",
        `'${file}' ${path}.rating must be one of ${Object.keys(PLACE_REVIEW_RATINGS).join(", ")}.`,
        file,
      );
    }
    return DATA_BUILDERS[template]({
      ...data,
      body: requireDocument(data.body, file, `${path}.body`, { nonEmpty: true }),
    });
  }
  if (template === TEMPLATE_GENERATED) {
    requireKeys(data, GENERATED_KEYS, file, path);
    if (!GENERATED_PAGE_KINDS.includes(data.kind)) {
      throw fail(
        "pages.document_shape",
        `'${file}' ${path}.kind must be one of ${GENERATED_PAGE_KINDS.join(", ")}.`,
        file,
      );
    }
    for (const key of GENERATED_TEXT_KEYS) {
      if (data[key] !== undefined) requireString(data[key], file, `${path}.${key}`);
    }
    // The API trims a description, so the length that counts is the trimmed one.
    const customDescription = data.customDescription?.trim();
    requireDescriptionLength(customDescription, `${file}:${path}.customDescription`);
    const cardContext = canonicalFolderContext(data, file, path);
    return DATA_BUILDERS[template]({
      ...data,
      customDescription,
      cardContext,
      introductionBody: OPTIONAL_INTRODUCTION(data.introductionBody, file, `${path}.introductionBody`),
    });
  }
  if (template === TEMPLATE_ALBUM) {
    requireKeys(data, ALBUM_KEYS, file, path);
    const images = requireArray(data.images, file, `${path}.images`);
    if (images.length === 0) {
      throw fail("pages.album_images_missing", `'${file}' is an album with no images.`, file);
    }
    images.forEach((image, index) => {
      const at = `${path}.images[${index}]`;
      requireKeys(image, ALBUM_IMAGE_KEYS, file, at);
      requireIdentifier(image.imageId, file, `${at}.imageId`);
      if (image.caption !== undefined) requireString(image.caption, file, `${at}.caption`);
      if (!isImageDescriptionMode(image.descriptionMode)) {
        throw fail(
          "pages.document_shape",
          `'${file}' ${at}.descriptionMode must be inherit, custom or decorative.`,
          `${file}:${at}.descriptionMode`,
        );
      }
      if (image.altText !== undefined && image.altText !== null) requireString(image.altText, file, `${at}.altText`);
      if (image.width !== undefined) requireCount(image.width, file, `${at}.width`, 100_000);
      if (image.height !== undefined) requireCount(image.height, file, `${at}.height`, 100_000);
    });
    if (data.seamless !== undefined && typeof data.seamless !== "boolean") {
      throw fail("pages.document_shape", `'${file}' ${path}.seamless must be true or false.`, file);
    }
    if (data.borderWidth !== undefined) {
      requireCount(data.borderWidth, file, `${path}.borderWidth`, ALBUM_MAXIMUM_BORDER_WIDTH);
    }
    return DATA_BUILDERS[template]({
      ...data,
      introductionBody: OPTIONAL_INTRODUCTION(data.introductionBody, file, `${path}.introductionBody`),
      place: optionalPlace(data.place, file, `${path}.place`),
    });
  }
  requireKeys(data, RECIPE_KEYS, file, path);
  const ingredientGroups = requireArray(data.ingredientGroups, file, `${path}.ingredientGroups`);
  ingredientGroups.forEach((group, groupIndex) => {
    const at = `${path}.ingredientGroups[${groupIndex}]`;
    requireKeys(group, ["name", "ingredients"], file, at);
    if (group.name !== undefined) requireString(group.name, file, `${at}.name`);
    requireArray(group.ingredients, file, `${at}.ingredients`).forEach((ingredient, index) => {
      const ingredientAt = `${at}.ingredients[${index}]`;
      requireKeys(ingredient, INGREDIENT_KEYS, file, ingredientAt);
      requireString(ingredient.rawText, file, `${ingredientAt}.rawText`, { allowEmpty: false });
      for (const key of ["quantity", "unit", "name"]) {
        if (ingredient[key] !== undefined) requireString(ingredient[key], file, `${ingredientAt}.${key}`);
      }
      if (ingredient.parsed !== undefined && typeof ingredient.parsed !== "boolean") {
        throw fail("pages.document_shape", `'${file}' ${ingredientAt}.parsed must be true or false.`, file);
      }
    });
  });
  const instructionSections = requireArray(data.instructionSections, file, `${path}.instructionSections`);
  instructionSections.forEach((section, sectionIndex) => {
    const at = `${path}.instructionSections[${sectionIndex}]`;
    requireKeys(section, ["name", "stepBodies"], file, at);
    if (section.name !== undefined) requireString(section.name, file, `${at}.name`);
    requireArray(section.stepBodies, file, `${at}.stepBodies`);
  });
  requireRecipeStepDocuments(instructionSections, file);
  const hasIngredient = ingredientGroups.some((group) => group.ingredients.length > 0);
  if (!hasIngredient) {
    throw fail("pages.recipe_incomplete", `'${file}' needs at least one ingredient.`, file);
  }
  if (data.prepTimeMinutes !== undefined) {
    requireCount(data.prepTimeMinutes, file, `${path}.prepTimeMinutes`, MAXIMUM_MINUTES);
  }
  if (data.cookTimeMinutes !== undefined) {
    requireCount(data.cookTimeMinutes, file, `${path}.cookTimeMinutes`, MAXIMUM_MINUTES);
  }
  if (data.servings !== undefined) requireCount(data.servings, file, `${path}.servings`, MAXIMUM_SERVINGS);
  for (const key of ["recipeCategory", "recipeCuisine", "cookingMethod"]) {
    if (data[key] !== undefined) requireString(data[key], file, `${path}.${key}`);
  }
  return DATA_BUILDERS[template]({
    ...data,
    introductionBody: OPTIONAL_INTRODUCTION(data.introductionBody, file, `${path}.introductionBody`),
  });
}

/**
 * The canonical workspace document for a typed page, with keys in one fixed
 * order. The order is part of the byte-stability contract.
 */
function typedDocument(template, {
  displayDate, publishAt, displayAuthor, structuredDataPerson, articleEnd, coverImageId, shareImageId, tags, data,
}) {
  return {
    template,
    ...(displayDate === undefined ? {} : { displayDate }),
    ...(publishAt === undefined ? {} : { publishAt }),
    ...(displayAuthor === undefined ? {} : { displayAuthor }),
    ...(structuredDataPerson === undefined ? {} : { structuredDataPerson }),
    ...(articleEnd === undefined ? {} : { articleEnd }),
    ...(coverImageId === undefined ? {} : { coverImageId }),
    ...(shareImageId === undefined ? {} : { shareImageId }),
    ...(tags === undefined ? {} : { tags }),
    data,
  };
}

/** Validates a parsed `.pm.json` that declares a template, and returns its canonical form. */
export function typedDocumentFromJson(parsed, file) {
  requireKeys(parsed, ["template", "displayDate", "publishAt", "displayAuthor", "structuredDataPerson", "articleEnd", "coverImageId", "shareImageId", "tags", "data"], file, "document");
  const template = requireTemplateName(parsed.template, file);
  const articleEnd = Object.hasOwn(parsed, "articleEnd")
    ? requireArticleEnd(template, parsed.articleEnd, file)
    : undefined;
  const tags = Object.hasOwn(parsed, "tags") ? requireSourceTags(template, parsed.tags, file).names : undefined;
  if (template === TEMPLATE_FREE_FORM) {
    throw fail(
      "pages.document_shape",
      `'${file}' declares the free-form template, whose source is the ProseMirror document itself, `
        + "not a wrapper.",
      file,
    );
  }
  if ((template === TEMPLATE_GENERATED || template === TEMPLATE_LEGAL) && ["displayDate", "publishAt", "displayAuthor", "structuredDataPerson", "coverImageId"].some((key) => parsed[key] !== undefined)) {
    throw fail(
      "pages.document_shape",
      `'${file}' is a ${template} page, which has no displayDate, publishAt, displayAuthor, structuredDataPerson or coverImageId of its own: its document is `
        + "{ template, data }.",
      file,
    );
  }
  const displayDate = parsed.displayDate === undefined ? undefined : requireDisplayDate(parsed.displayDate, file);
  const displayAuthor = parsed.displayAuthor === undefined ? undefined : requireDisplayAuthor(parsed.displayAuthor, file);
  const structuredDataPerson = parsed.structuredDataPerson === undefined
    ? undefined
    : requireStructuredDataPerson(parsed.structuredDataPerson, file);
  let coverImageId;
  if (parsed.coverImageId !== undefined) {
    coverImageId = parsed.coverImageId === "" ? "" : requireIdentifier(parsed.coverImageId, file, "coverImageId");
  }
  return typedDocument(template, {
    shareImageId: requireShareImageId(parsed.shareImageId, file),
    displayDate,
    publishAt: declaredPublishAt(parsed.publishAt, file),
    displayAuthor,
    structuredDataPerson,
    articleEnd,
    coverImageId,
    tags,
    data: canonicalSourceData(template, parsed.data, file),
  });
}

/** The declared share image: a library image id, "" to clear it, or `undefined` without one (TR01666). */
export function requireShareImageId(value, file) {
  return value === undefined || value === "" ? value : requireIdentifier(value, file, "shareImageId");
}

/** The share image the site holds for a page, as a member that is absent without one. */
export function siteShareImage(page) {
  const { shareImageId } = page;
  return typeof shareImageId === "string" && shareImageId !== "" ? { shareImageId } : {};
}

function requireSourceTags(template, value, file) {
  if (!supportsAuthoredTags(template)) {
    throw fail("pages.tags_unsupported", `'${file}' declares tags, which the ${template} template does not accept.`, "tags");
  }
  const result = validateAuthoredTagNames(value);
  if ("reason" in result) throw fail("pages.tags_invalid", `'${file}', ${result.field}. ${result.reason}`, result.field);
  return result;
}

// ── The site's page → the workspace document (pull) ──────────────────────────

const ratingName = (wire) => RATING_NAME_BY_WIRE[wire];
const presentDocument = (value) => (isPlainObject(value) && value.type === "doc" ? value : undefined);
// The site answers a missing introduction with an empty document, so an empty
// one reads as "no introduction". Keeping it would make an authored page and
// its own pulled copy differ.
const presentIntroduction = (value) => {
  const doc = presentDocument(value);
  return doc !== undefined && Array.isArray(doc.content) && doc.content.length === 0 ? undefined : doc;
};
const listOf = (value) => (Array.isArray(value) ? value : []);
// The site stores a page's place with its name and address; the workspace keeps only the id.
const pagePlaceId = (value) =>
  isPlainObject(value) && typeof value.placeId === "string" && value.placeId !== "" ? value.placeId : undefined;

/** Lenient projections of what the site returned for each template's data. */
const PAGE_PROJECTIONS = Object.freeze({
  [TEMPLATE_LEGAL]: (raw) => {
    const body = presentDocument(raw.body);
    return body === undefined ? undefined : DATA_BUILDERS[TEMPLATE_LEGAL]({
      documentKey: typeof raw.documentKey === "string" ? raw.documentKey : "",
      documentRole: typeof raw.documentRole === "string" ? raw.documentRole : "",
      summaryOfChanges: typeof raw.summaryOfChanges === "string" ? raw.summaryOfChanges : "",
      material: raw.material === true,
      factsHash: isPrivacyFactsHash(raw.factsHash) ? raw.factsHash : undefined,
      body,
    });
  },
  [TEMPLATE_ARTICLE]: (raw) => {
    const body = presentDocument(raw.body);
    return body === undefined ? undefined : DATA_BUILDERS[TEMPLATE_ARTICLE]({ body, place: pagePlaceId(raw.place) });
  },
  [TEMPLATE_PLACE_REVIEW]: (raw) => {
    const body = presentDocument(raw.body);
    const rating = ratingName(raw.rating);
    if (body === undefined || rating === undefined || typeof raw.placeId !== "string") return undefined;
    return DATA_BUILDERS[TEMPLATE_PLACE_REVIEW]({ placeId: raw.placeId, rating, body });
  },
  // A kind this package does not know cannot be pushed back safely, so it is not readable here.
  [TEMPLATE_GENERATED]: (raw) =>
    GENERATED_PAGE_KINDS.includes(raw.kind)
      ? DATA_BUILDERS[TEMPLATE_GENERATED]({
        kind: raw.kind,
        ...Object.fromEntries(GENERATED_TEXT_KEYS.map((key) => [key, typeof raw[key] === "string" ? raw[key] : ""])),
        introductionBody: presentIntroduction(raw.introductionBody),
      })
      : undefined,
  [TEMPLATE_ALBUM]: (raw) =>
    DATA_BUILDERS[TEMPLATE_ALBUM]({
      introductionBody: presentIntroduction(raw.introductionBody),
      images: listOf(raw.images).filter((image) => isPlainObject(image) && typeof image.imageId === "string"),
      seamless: typeof raw.seamless === "boolean" ? raw.seamless : undefined,
      borderWidth: Number.isSafeInteger(raw.borderWidth) ? raw.borderWidth : undefined,
      place: pagePlaceId(raw.place),
    }),
  [TEMPLATE_RECIPE]: (raw) =>
    DATA_BUILDERS[TEMPLATE_RECIPE]({
      ...raw,
      introductionBody: presentIntroduction(raw.introductionBody),
      ingredientGroups: listOf(raw.ingredientGroups).filter(isPlainObject).map((group) => ({
        name: group.name,
        ingredients: listOf(group.ingredients).filter((item) =>
          isPlainObject(item) && typeof item.rawText === "string"
        ),
      })),
      instructionSections: listOf(raw.instructionSections).filter(isPlainObject).map((section) => ({
        name: section.name,
        stepBodies: listOf(section.stepBodies).map(presentDocument).filter((step) => step !== undefined),
      })),
    }),
});

/**
 * The workspace document for a page read from the site, or `undefined` when the
 * read carries nothing this package can represent. Free-form pages keep their
 * bare body exactly as stored: the server never validates it, and a body this
 * package would refuse to push is still the site's, so pull must not hide it.
 * The listing's template type stands in when the read does not state one.
 */
export function workspaceDocumentFromPage(page, listedTemplateType) {
  const template = page?.template;
  if (!isPlainObject(template)) return undefined;
  const name = templateNameForWireType(template.templateType ?? listedTemplateType);
  if (name === undefined) return undefined;
  const raw = template[PAGE_TEMPLATES[name].dataKey];
  if (!isPlainObject(raw)) return undefined;
  const authored = stripImageDescriptionHydration(raw);
  if (name === TEMPLATE_FREE_FORM) return isPlainObject(authored.body) ? authored.body : undefined;
  const data = PAGE_PROJECTIONS[name](authored);
  if (data === undefined) return undefined;
  // A generated page's date and cover are not part of its source: a push leaves them as the site holds them.
  const generated = name === TEMPLATE_GENERATED || name === TEMPLATE_LEGAL;
  return typedDocument(name, {
    displayDate: !generated && typeof page.displayDate === "string" && page.displayDate !== ""
      ? page.displayDate
      : undefined,
    publishAt: pagePublishAt(page, generated),
    displayAuthor: !generated && typeof page.displayAuthor === "string" && page.displayAuthor !== ""
      ? normalizeAuthorHandle(page.displayAuthor)
      : undefined,
    // Written only when the page leaves its Person out. A read that says nothing (an older replica) writes nothing.
    structuredDataPerson: !generated && page.structuredDataPerson === false ? false : undefined,
    articleEnd: supportsArticleEnd(name) && page.articleEnd === false ? false : undefined,
    coverImageId: !generated && typeof page.coverImageId === "string" && page.coverImageId !== ""
      ? page.coverImageId
      : undefined,
    // Unlike the cover, generated and legal sources carry it too.
    ...siteShareImage(page),
    data,
  });
}

// ── The workspace document → the wire (push) ─────────────────────────────────

/** Every ProseMirror document in a workspace document, with where it sits, for validation. */
export function contentDocuments(document_) {
  const template = documentTemplate(document_);
  if (template === TEMPLATE_FREE_FORM) return [{ doc: document_, path: "" }];
  const { data } = document_;
  const found = [];
  const add = (doc, path, options = {}) => {
    if (doc !== undefined) found.push({ doc, path, ...options });
  };
  add(data.body, "data.body");
  // The server accepts an empty introduction (the editor saves one for every
  // recipe and album that has none), so it is validated but may be blank.
  // Introductions accept fewer nodes than free-form and more than recipe steps.
  add(data.introductionBody, "data.introductionBody", { mayBeEmpty: true, restricted: true });
  for (const [sectionIndex, section] of (data.instructionSections ?? []).entries()) {
    for (const [stepIndex, step] of section.stepBodies.entries()) {
      add(step, `data.instructionSections[${sectionIndex}].stepBodies[${stepIndex}]`, { recipeStep: true });
    }
  }
  return found;
}

/** Whether a push sends `displayDate` for pages of this wire template type (every template but free-form). */
export function sentDisplayDate(wireType) {
  const name = templateNameForWireType(wireType);
  return name !== undefined && name !== TEMPLATE_FREE_FORM && name !== TEMPLATE_GENERATED && name !== TEMPLATE_LEGAL;
}

/**
 * `displayAuthor` and `structuredDataPerson` travel with the four byline templates and with free-form pages, whose
 * page metadata lives outside the document (TR01402, TR01465). The one predicate for both keys.
 */
export function sentDisplayAuthor(wireType) {
  return sentDisplayDate(wireType) || templateNameForWireType(wireType) === TEMPLATE_FREE_FORM;
}
export const sentStructuredDataPerson = sentDisplayAuthor;

/** Whether this wire template type is a free-form page. */
export function isFreeFormTemplateType(wireType) {
  return templateNameForWireType(wireType) === TEMPLATE_FREE_FORM;
}

/**
 * The document with its `structuredDataPerson` set (or dropped, when `undefined`) in the canonical key position. A
 * pull against a replica that does not report the setting uses it to keep the source's own value (TR01465).
 */
export function withStructuredDataPerson(document_, structuredDataPerson) {
  return typedDocument(document_.template, { ...document_, structuredDataPerson });
}

// The nodes the API accepts in an album or recipe introduction
// (`MembershipTermsDocumentRules.AllowedNodeTypes`). A page body accepts
// more, such as `section` and `inlineFacts`, so a document valid as a body can
// still be refused there, after earlier pages have been saved.
const RESTRICTED_NODE_TYPES = new Set([
  "doc",
  "paragraph",
  "text",
  "hardBreak",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "codeBlock",
  "horizontalRule",
  "taprootImage",
  "componentBlock",
  "table",
]);

/**
 * The first node type a restricted introduction cannot hold, or
 * `undefined`. A table is allowed only directly
 * under the document root; the content validator already checks its cells.
 */
export function unsupportedRestrictedNode(doc) {
  const visit = (node, parentType) => {
    if (!isPlainObject(node)) return undefined;
    if (!RESTRICTED_NODE_TYPES.has(node.type) || (node.type === "table" && parentType !== "doc")) return node.type;
    if (node.type === "table") return undefined;
    for (const child of Array.isArray(node.content) ? node.content : []) {
      const unsupported = visit(child, node.type);
      if (unsupported !== undefined) return unsupported;
    }
    return undefined;
  };
  return visit(doc, undefined);
}

/**
 * The API's wording when a selected cover image is not one of the page's own
 * images (`CreatePagePipelineHandlerBase`, `UpdatePagePipelineHandlerBase`).
 * Kept identical so the CLI's refusal and the server's read the same.
 */
export const COVER_IMAGE_UNUSED_MESSAGE = "The selected cover image must be used by this page.";

/**
 * Every image id the page uses, the way the API's `PageImageReferenceExtractor`
 * counts them: album images, and any image node, section background or
 * decoration, integration fragment or component data inside its documents.
 * Read loosely (every `imageId` and `imageIds` value) because a cover the CLI
 * wrongly thinks unused would be refused for nothing, and the server has the
 * final say.
 */
/**
 * The parsed JSON of a `componentData` string, or `undefined` when it is not
 * JSON. The server decodes HTML entities (up to three rounds) before reading
 * component JSON, so a string that only parses once decoded is read the way the
 * server reads it.
 */
export function parseComponentData(text) {
  let decoded = text;
  for (let round = 0; round < 3 && /&(?:quot|amp|#39|lt|gt);/u.test(decoded); round += 1) {
    decoded = decoded.replace(/&quot;/gu, "\"").replace(/&#39;/gu, "'").replace(/&lt;/gu, "<").replace(/&gt;/gu, ">")
      .replace(/&amp;/gu, "&");
  }
  for (const candidate of [text, decoded]) {
    try {
      return JSON.parse(candidate);
    } catch { /* not JSON: try the decoded form, then nothing to read */ }
  }
  return undefined;
}

export function usedImageIds(document_) {
  const found = new Set();
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (isPlainObject(value)) {
      for (const [key, child] of Object.entries(value)) {
        if (key === "imageId" && typeof child === "string") found.add(child.toLowerCase());
        else if (key === "imageIds" && Array.isArray(child)) {
          child.filter((id) => typeof id === "string").forEach((id) => found.add(id.toLowerCase()));
        } else if (key === "componentData" && typeof child === "string") {
          const parsed = parseComponentData(child);
          if (parsed !== undefined) visit(parsed);
        } else visit(child);
      }
    }
  };
  for (const { doc } of contentDocuments(document_)) visit(doc);
  for (const image of document_.data?.images ?? []) found.add(image.imageId.toLowerCase());
  return found;
}

/**
 * Every video id the page places: the `videoId` of each `video` component block
 * in any of its documents. Block-scoped on purpose — a `videoId` anywhere else
 * is author prose, not a reference the publisher resolves.
 */
export function placedVideoIds(document_) {
  const found = new Set();
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (isPlainObject(value)) {
      if (value.type === "componentBlock" && isPlainObject(value.attrs) && value.attrs.componentType === "video") {
        const data = typeof value.attrs.componentData === "string"
          ? parseComponentData(value.attrs.componentData)
          : undefined;
        if (isPlainObject(data) && typeof data.videoId === "string") found.add(data.videoId.toLowerCase());
        return;
      }
      Object.values(value).forEach(visit);
    }
  };
  for (const { doc } of contentDocuments(document_)) visit(doc);
  return found;
}

/**
 * The `video-embed` blocks in any of the page's documents that name a video and
 * hold no poster, each with a way to set one. `pages push` copies the provider's
 * thumbnail into the site's images for these (TR01109). Block-scoped like
 * `placedVideoIds`.
 */
export function posterlessVideoEmbeds(document_) {
  const found = [];
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (isPlainObject(value)) {
      if (value.type === "componentBlock" && isPlainObject(value.attrs) && value.attrs.componentType === "video-embed") {
        const data = typeof value.attrs.componentData === "string"
          ? parseComponentData(value.attrs.componentData)
          : undefined;
        if (isPlainObject(data) && (data.poster === undefined || data.poster === null)
          && isVideoEmbedId(data.provider, data.videoId)) {
          found.push({
            provider: data.provider,
            videoId: data.videoId,
            setPoster: (poster) => {
              value.attrs.componentData = JSON.stringify({ ...data, poster });
            },
          });
        }
        return;
      }
      Object.values(value).forEach(visit);
    }
  };
  for (const { doc } of contentDocuments(document_)) visit(doc);
  return found;
}

/** The selected cover image when the page does not use it, else `undefined`. */
export function unusedCoverImageId(document_) {
  if (documentTemplate(document_) === TEMPLATE_FREE_FORM) return undefined;
  const cover = document_.coverImageId;
  return typeof cover === "string" && cover !== "" && !usedImageIds(document_).has(cover.toLowerCase()) ? cover : undefined;
}

/** The image ids a typed document references directly: its cover and its album images. */
export function documentImageIds(document_) {
  if (documentTemplate(document_) === TEMPLATE_FREE_FORM) return [];
  return [
    ...(document_.coverImageId ? [document_.coverImageId] : []),
    ...(document_.data.images ?? []).map((image) => image.imageId),
  ];
}

/** The API `PageTemplate` for a workspace document. */
export function wireTemplate(document_) {
  const template = documentTemplate(document_);
  const { wireType, dataKey } = PAGE_TEMPLATES[template];
  const data = template === TEMPLATE_FREE_FORM
    ? { body: document_ }
    : template === TEMPLATE_PLACE_REVIEW
    ? { ...document_.data, rating: PLACE_REVIEW_RATINGS[document_.data.rating] }
    // The API reads a missing introduction as no document at all, so the empty one is sent.
    : template === TEMPLATE_GENERATED
    ? { ...document_.data, introductionBody: document_.data.introductionBody ?? EMPTY_DOCUMENT }
    : document_.data.place === undefined
    ? document_.data
    : { ...document_.data, place: { placeId: document_.data.place } };
  return { templateType: wireType, templateVersion: FREE_FORM_TEMPLATE_VERSION, [dataKey]: data };
}

/**
 * The page-level fields beside the template. Omitted means "leave as it is" on
 * an update, and an empty string means "clear", which is what the API does.
 * A free-form document carries none, so its person fields come from the page's
 * source metadata (`freeFormPerson`: the front matter or the manifest entry).
 */
export function wirePageFields(document_, freeFormPerson = {}) {
  const template = documentTemplate(document_);
  if (template === TEMPLATE_LEGAL) return definedEntries([["shareImageId", document_.shareImageId]]);
  if (template === TEMPLATE_FREE_FORM) {
    return definedEntries([
      ["shareImageId", freeFormPerson.shareImageId],
      ["displayAuthor", freeFormPerson.displayAuthor],
      ["structuredDataPerson", freeFormPerson.structuredDataPerson],
    ]);
  }
  return definedEntries([
    ["displayDate", document_.displayDate],
    ["displayAuthor", document_.displayAuthor],
    ["structuredDataPerson", document_.structuredDataPerson],
    ["coverImageId", document_.coverImageId],
    ["shareImageId", document_.shareImageId],
  ]);
}

// ── Markdown sources ─────────────────────────────────────────────────────────

const FENCE = /^\s{0,3}(```|~~~)/u;
const H2 = /^##[ \t]+(.+?)[ \t]*#*[ \t]*$/u;
const H3 = /^###[ \t]+(.+?)[ \t]*#*[ \t]*$/u;
const BULLET = /^[-*+][ \t]+(.*)$/u;
const STEP = /^(?:\d{1,3}[.)]|[-*+])[ \t]+(.*)$/u;
const IMAGE_LINE = /^!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)$/u;
const CONTINUATION = /^(?: {2,}|\t)/u;

/** Splits a body at its level-2 headings, ignoring anything inside a code fence. */
function splitSections(markdown, firstLine = 1) {
  const lead = [];
  const sections = [];
  let current;
  let fence;
  for (const [index, line] of markdown.split(/\r?\n/u).entries()) {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch !== null) {
      if (fence === undefined) fence = fenceMatch[1];
      else if (fenceMatch[1] === fence) fence = undefined;
    }
    const heading = fence === undefined && fenceMatch === null ? H2.exec(line) : null;
    if (heading !== null) {
      current = { title: heading[1].trim(), lines: [], firstLine: firstLine + index + 1 };
      sections.push(current);
    } else {
      (current?.lines ?? lead).push(line);
    }
  }
  return { lead: lead.join("\n"), sections };
}

function requireSectionTitles(sections, expected, file, template) {
  const titles = sections.map((section) => section.title.toLowerCase());
  const unknown = sections.find((section) => !expected.includes(section.title.toLowerCase()));
  if (
    unknown !== undefined || titles.length !== expected.length
    || expected.some((title, index) => titles[index] !== title)
  ) {
    const names = expected.map((title) => `'## ${title[0].toUpperCase()}${title.slice(1)}'`).join(" then ");
    throw fail(
      `pages.${template}_sections_invalid`,
      `'${file}' is ${template === TEMPLATE_ALBUM ? "an" : "a"} ${template}, whose body is an introduction followed by `
        + `${names}. ${
          unknown === undefined ? "" : `The heading '## ${unknown.title}' is not part of that shape; `
            + "move that text into the introduction so nothing is dropped. "
        }Found: ${
          sections.length === 0 ? "no ## headings" : sections.map((section) => `'## ${section.title}'`).join(", ")
        }.`,
      file,
    );
  }
}

/** Removes up to `width` leading spaces (or one tab) from a step's continuation line. */
function dedent(line, width) {
  if (line.startsWith("\t")) return line.slice(1);
  let removed = 0;
  while (removed < width && line[removed] === " ") removed += 1;
  return line.slice(removed);
}

function groupedLines({ lines, firstLine }, file, itemPattern, describe) {
  const groups = [{ name: "", items: [] }];
  let item;
  let markerWidth = 0;
  let blanks = 0;
  let fence;
  const closeItem = () => {
    if (item !== undefined) groups.at(-1).items.push({ text: item.lines.join("\n"), line: item.line });
    item = undefined;
  };
  const readFence = (text) => {
    const delimiter = /^( {0,3})(```+|~~~+)/u.exec(text)?.[2];
    if (fence === undefined) fence = delimiter;
    else if (delimiter?.[0] === fence[0] && delimiter.length >= fence.length && text.trim() === delimiter) fence = undefined;
  };
  for (const [index, line] of lines.entries()) {
    if (line.trim() === "") {
      blanks += 1;
      continue;
    }
    const continuation = item === undefined ? null : CONTINUATION.exec(line);
    if (item !== undefined && (fence !== undefined || continuation !== null)) {
      for (let blank = 0; blank < blanks; blank += 1) item.lines.push("");
      const text = dedent(line, markerWidth);
      item.lines.push(text);
      if (itemPattern === STEP) readFence(text);
      blanks = 0;
      continue;
    }
    const group = H3.exec(line);
    if (group !== null) {
      closeItem();
      groups.push({ name: group[1].trim(), items: [] });
      blanks = 0;
      continue;
    }
    const first = itemPattern.exec(line);
    if (first !== null) {
      closeItem();
      item = { lines: [first[1]], line: firstLine + index };
      markerWidth = line.length - first[1].length;
      if (itemPattern === STEP) readFence(first[1]);
      blanks = 0;
      continue;
    }
    throw fail(
      "pages.recipe_section_invalid",
      `'${file}' has a line in ${describe} that is not a list item or a '### group' heading. `
        + `'${line.trim().slice(0, 80)}'.`,
      file,
    );
  }
  closeItem();
  return groups.filter((group) => group.items.length > 0 || group.name !== "");
}

async function parseRecipeBody(markdown, { file, convert, convertStep, firstLine }) {
  const { lead, sections } = splitSections(markdown, firstLine);
  requireSectionTitles(sections, RECIPE_HEADINGS, file, TEMPLATE_RECIPE);
  const ingredientGroups = groupedLines(sections[0], file, BULLET, "the Ingredients section")
    .map((group) => ({
      name: group.name,
      ingredients: group.items.map(({ text }) => ({ rawText: text.trim() })),
    }))
    .filter((group) => group.ingredients.length > 0);
  const instructionSections = [];
  const problems = [];
  for (const { name, items } of groupedLines(sections[1], file, STEP, "the Instructions section")) {
    if (items.length === 0) continue;
    const sectionIndex = instructionSections.length;
    const stepBodies = [];
    for (const [stepIndex, { text, line }] of items.entries()) {
      const location = { file, name, sectionIndex, stepIndex, firstLine: line };
      try {
        const { doc, recipeStepIssues = [] } = await convertStep(text, line);
        appendRecipeStepProblems(problems, recipeStepIssues.length > 0 ? recipeStepIssues : recipeStepProblems(doc), location);
        stepBodies.push(doc);
      } catch (error) {
        if (!(error instanceof SiteAuthoringError)) throw error;
        appendRecipeStepProblems(problems, [{
          line: error.markdownLine,
          message: error.message.replace(/ \(line \d+\)$/u, ""),
        }], location);
      }
    }
    instructionSections.push({ name, stepBodies });
  }
  refuseRecipeStepProblems(problems);
  return {
    introductionBody: lead.trim() === "" ? undefined : await convert(lead, firstLine),
    ingredientGroups,
    instructionSections,
  };
}

async function parseAlbumBody(markdown, { file, convert, resolveImage, firstLine }) {
  const { lead, sections } = splitSections(markdown, firstLine);
  requireSectionTitles(sections, [ALBUM_IMAGES_HEADING], file, TEMPLATE_ALBUM);
  const images = [];
  for (const line of sections[0].lines) {
    if (line.trim() === "") continue;
    const match = IMAGE_LINE.exec(line.trim());
    if (match === null) {
      throw fail(
        "pages.album_section_invalid",
        `'${file}' has a line in the Images section that is not '![caption](media/file.jpg)': `
          + `'${line.trim().slice(0, 80)}'.`,
        file,
      );
    }
    const image = await resolveImage(match[2]);
    images.push({ imageId: image.imageId, caption: match[1], width: image.width, height: image.height });
  }
  if (images.length === 0) {
    throw fail("pages.album_images_missing", `'${file}' is an album whose Images section lists no images.`, file);
  }
  return { introductionBody: lead.trim() === "" ? undefined : await convert(lead, firstLine), images };
}

function parseCount(fields, key, file, maximum) {
  if (!fields.has(key)) return undefined;
  const value = fields.get(key);
  if (!/^\d{1,6}$/u.test(value) || Number(value) > maximum) {
    throw fail(
      "pages.front_matter_value_invalid",
      `'${file}' declares ${key} '${value}', which must be a whole number from 0 to ${maximum}.`,
      key,
    );
  }
  return Number(value);
}

function parseFlag(fields, key, file) {
  if (!fields.has(key)) return undefined;
  const value = fields.get(key);
  if (value !== "true" && value !== "false") {
    throw fail(
      "pages.front_matter_value_invalid",
      `'${file}' declares ${key} '${value}', which must be true or false.`,
      key,
    );
  }
  return value === "true";
}

/** Generated pages are edited in their .pm.json source only. */
export function legalMarkdownFault(file) {
  return fail("pages.legal_markdown", `'${file}' declares the legal template, which has no Markdown form. Use a .pm.json document.`, file);
}

export function generatedMarkdownFault(file) {
  return fail(
    "pages.generated_markdown",
    `'${file}' declares the generated template, which has no Markdown form: a generated page is pulled as a `
      + ".pm.json document and edited there.",
    file,
  );
}

/**
 * Front-matter fields the declared template does not accept.
 *
 * Kept separate from the parse so the fault is recorded against the file the
 * way every other metadata fault is, and so the message can name what the
 * template *does* accept.
 */
export function templateFrontMatterFault(template, fieldNames, file) {
  const accepted = frontMatterKeysFor(template);
  const stray = fieldNames.find((name) => !accepted.includes(name));
  return stray === undefined
    ? undefined
    : fail(
      "pages.front_matter_unknown",
      `'${file}' declares '${stray}', which the ${template} template does not accept. `
        + `Supported fields: ${accepted.join(", ")}.`,
      stray,
    );
}

/**
 * Converts a Markdown source into its canonical workspace document.
 *
 * `convert` turns Markdown into a ProseMirror document and `resolveImage` maps
 * a media reference through the media manifest; both are injected so this
 * module stays pure.
 */
export async function typedDocumentFromMarkdown({
  template, fields, markdown, file, convert, resolveImage,
  firstLine = 1,
  convertStep = async text => ({ doc: await convert(text) }),
}) {
  if (template === TEMPLATE_GENERATED) throw generatedMarkdownFault(file);
  if (template === TEMPLATE_LEGAL) throw legalMarkdownFault(file);
  const articleEnd = fields.has("articleEnd")
    ? requireArticleEnd(template, fields.get("articleEnd"), file, { fromText: true })
    : undefined;
  const tags = fields.has("tags") ? parseMarkdownTags(fields.get("tags"), file) : undefined;
  const displayDate = fields.has("displayDate") ? requireDisplayDate(fields.get("displayDate"), file) : undefined;
  const displayAuthor = fields.has("displayAuthor") ? requireDisplayAuthor(fields.get("displayAuthor"), file) : undefined;
  const structuredDataPerson = fields.has("structuredDataPerson")
    ? requireStructuredDataPerson(fields.get("structuredDataPerson"), file, { fromText: true })
    : undefined;
  const coverImageId = await frontMatterImageId(fields, "coverImage", resolveImage);
  const shareImageId = await frontMatterImageId(fields, "shareImage", resolveImage);
  let data;
  if (template === TEMPLATE_ARTICLE) {
    data = { body: await convert(markdown, firstLine), place: fields.get("place") };
  } else if (template === TEMPLATE_PLACE_REVIEW) {
    const placeId = fields.get("placeId");
    const rating = fields.get("rating");
    if (placeId === undefined || rating === undefined) {
      throw fail(
        "pages.place_review_invalid",
        `'${file}' is a place review, so its front matter must declare placeId (the Taproot place's id) and rating `
          + `(${Object.keys(PLACE_REVIEW_RATINGS).join(", ")}).`,
        file,
      );
    }
    data = { placeId, rating, body: await convert(markdown, firstLine) };
  } else if (template === TEMPLATE_ALBUM) {
    data = {
      ...(await parseAlbumBody(markdown, { file, convert, resolveImage, firstLine })),
      seamless: parseFlag(fields, "seamless", file),
      borderWidth: parseCount(fields, "borderWidth", file, ALBUM_MAXIMUM_BORDER_WIDTH),
      place: fields.get("place"),
    };
  } else {
    data = {
      ...(await parseRecipeBody(markdown, { file, convert, convertStep, firstLine })),
      prepTimeMinutes: parseCount(fields, "prepTimeMinutes", file, MAXIMUM_MINUTES),
      cookTimeMinutes: parseCount(fields, "cookTimeMinutes", file, MAXIMUM_MINUTES),
      servings: parseCount(fields, "servings", file, MAXIMUM_SERVINGS),
      recipeCategory: fields.get("recipeCategory"),
      recipeCuisine: fields.get("recipeCuisine"),
      cookingMethod: fields.get("cookingMethod"),
    };
  }
  // The same strict pass a `.pm.json` source gets, so a Markdown source and a
  // pulled document are held to one definition of "valid".
  return typedDocumentFromJson(
    {
      template,
      ...definedEntries([["displayDate", displayDate], ["publishAt", declaredPublishAt(fields.get("publishAt"), file)], ["displayAuthor", displayAuthor], ["structuredDataPerson", structuredDataPerson], ["articleEnd", articleEnd], ["coverImageId", coverImageId], ["shareImageId", shareImageId], ["tags", tags]]),
      data: withoutUndefined(data),
    },
    file,
  );
}

/** The image id a front-matter media path names, "" for an empty value, or `undefined` without the field. */
export async function frontMatterImageId(fields, name, resolveImage) {
  if (!fields.has(name)) return undefined;
  const reference = fields.get(name);
  return reference === "" ? "" : (await resolveImage(reference)).imageId;
}

function parseMarkdownTags(value, file) {
  try {
    return JSON.parse(value);
  } catch {
    throw fail(
      "pages.tags_invalid",
      `'${file}' needs a one-line JSON array of tag names, for example tags: ["Trail running", "PNW"].`,
      "tags",
    );
  }
}

function withoutUndefined(value) {
  return definedEntries(Object.entries(value));
}
