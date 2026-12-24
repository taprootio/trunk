import { LIMITS } from "./constants.js";
import { FREE_FORM_SECTION_REGISTRY, sectionBorderWidthProblem, sectionDecorationOptionProblems, sharedThemeContextNames } from "./content/free-form-sections.js";
import { CONTENT_LIMITS } from "./content/vocabulary.js";
import { isCanonicalUuid, sanitizeDiagnostic, SiteAuthoringError } from "./errors.js";
import { stableJson } from "./footer-draft-hash.js";
import { anyUnstorableString, isFormKey } from "./forms-contract.js";
import { requireReusableSurface } from "./reusable-blocks.js";
import { boundedByBytes } from "./session.js";
import { readWorkspaceJson, workspaceFileExists, workspaceImageFromReference, WORKSPACE_LIMITS } from "./workspace.js";

export const ARTICLE_END_FILE = "settings/article-end.json";
export const ARTICLE_END_MAX_RULES = 30;
const TEMPLATE_LABELS = Object.freeze({ article: "Article", recipe: "Recipe", album: "Album", "place-review": "Place review" });
const SECTION_ATTRIBUTES = FREE_FORM_SECTION_REGISTRY.section.attrs;
const DECORATION_FIELDS = Object.keys(SECTION_ATTRIBUTES.decoration.fields);
const DECORATION_WIRE_FIELDS = ["imageId", ...DECORATION_FIELDS.filter((key) => key !== "image")];
const CONTEXT_PATTERN = new RegExp(SECTION_ATTRIBUTES.context.pattern, "u");

function invalid(field, message) {
  throw new SiteAuthoringError("theme.article_end_invalid", message, { field: ARTICLE_END_FILE + (field === "" ? "" : ":" + field) });
}

function closed(value, fields) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every((field) => fields.includes(field));
}

const validSlug = (value) => typeof value === "string" && value.trim() !== "" && !anyUnstorableString(value);

function checkBand(band, path) {
  if (!closed(band, ["context", "surface", "borderBlockStartWidth", "decoration"])) {
    invalid(path, "Write a section band with optional context, surface, top border and decoration.");
  }
  if (band.context !== undefined
    && (typeof band.context !== "string" || CONTEXT_PATTERN.exec(band.context)?.[0] !== band.context)) {
    invalid(`${path}/context`, "Choose a named theme context.");
  }
  if (band.surface !== undefined && !SECTION_ATTRIBUTES.surface.values.includes(band.surface)) {
    invalid(`${path}/surface`, "Choose none, raised or elevated for the section surface.");
  }
  const borderProblem = sectionBorderWidthProblem(band.borderBlockStartWidth);
  if (borderProblem !== null) invalid(`${path}/borderBlockStartWidth`, `The top border width must be ${borderProblem}.`);
  if (band.decoration === undefined) return;
  if (!closed(band.decoration, DECORATION_FIELDS)) invalid(`${path}/decoration`, "Use the Section decoration fields and an owned image.");
  const { image } = band.decoration;
  const usableReference = typeof image === "string" && image.trim() !== "" && image.length <= CONTENT_LIMITS.imageReferenceLength
    && !anyUnstorableString(image);
  if (!usableReference && (!closed(image, ["imageId"]) || !isCanonicalUuid(image.imageId))) {
    invalid(`${path}/decoration/image`, "Choose a workspace media path or an owned image by its imageId.");
  }
  const [problem] = sectionDecorationOptionProblems(band.decoration, `${path}/decoration`);
  if (problem !== undefined) invalid(problem.path, problem.message);
}

function checkShape(data) {
  if (!closed(data, ["defaultCtaKey", "defaultBand", "rules"])) invalid("", "Write an article-end settings object.");
  if (data.defaultCtaKey !== undefined && !isFormKey(data.defaultCtaKey)) {
    invalid("/defaultCtaKey", "Choose a reusable block key.");
  }
  if (data.defaultBand !== undefined) {
    if (data.defaultCtaKey === undefined) invalid("/defaultCtaKey", "Choose a default reusable block for this band.");
    checkBand(data.defaultBand, "/defaultBand");
  }
  const rules = data.rules === undefined ? [] : data.rules;
  if (!Array.isArray(rules) || rules.length > ARTICLE_END_MAX_RULES) invalid("/rules", `Write an ordered list of up to ${ARTICLE_END_MAX_RULES} rules.`);
  const bySlug = new Map();
  const byId = new Set();
  rules.forEach((rule, index) => {
    const field = "/rules/" + index;
    if (!closed(rule, ["template", "ctaKey", "tag", "tagId", "band"])) invalid(field, "Write template, ctaKey and an optional tag or section band.");
    if (typeof rule.template !== "string" || !Object.hasOwn(TEMPLATE_LABELS, rule.template)) invalid(field + "/template", "Choose article, recipe, album or place-review.");
    if (!isFormKey(rule.ctaKey)) invalid(field + "/ctaKey", "Choose a reusable block key.");
    if ((rule.tag !== undefined && !validSlug(rule.tag)) ||
        (rule.tagId !== undefined && (rule.tag === undefined || !isCanonicalUuid(rule.tagId)))) {
      invalid(field + "/tag", "Use a tag slug and its optional stable tagId.");
    }
    if (rule.band !== undefined) checkBand(rule.band, `${field}/band`);
    const slugPair = rule.template + "/" + (rule.tag ?? "");
    const idPair = rule.template + "/" + rule.tagId;
    const unresolved = rule.tagId === undefined;
    if ((bySlug.has(slugPair) && (unresolved || bySlug.get(slugPair))) || (!unresolved && byId.has(idPair))) {
      invalid(field, "Keep one rule for each template and tag combination.");
    }
    bySlug.set(slugPair, unresolved);
    if (rule.tagId !== undefined) byId.add(idPair);
  });
  return { ...data, rules };
}

function mapBands(document, project) {
  return {
    ...document,
    ...(document.defaultBand === undefined ? {} : { defaultBand: project(document.defaultBand, "/defaultBand") }),
    rules: document.rules.map((rule, index) => rule.band === undefined
      ? rule
      : { ...rule, band: project(rule.band, `/rules/${index}/band`) }),
  };
}

function bandContexts(style) {
  return style === undefined ? undefined : new Set(sharedThemeContextNames(style.lightTheme, style.darkTheme));
}

function confirmBandContext(band, path, contexts) {
  if (band.context !== undefined && contexts !== undefined && !contexts.has(band.context)) {
    invalid(`${path}/context`, "Choose a band context defined by both workspace themes.");
  }
}

export async function readArticleEndWorkspace(workspaceDir, authoringSurface, evidence) {
  if (!await workspaceFileExists(workspaceDir, ARTICLE_END_FILE)) return undefined;
  requireReusableSurface(authoringSurface);
  const document = checkShape(await readWorkspaceJson(workspaceDir, ARTICLE_END_FILE, WORKSPACE_LIMITS.settingsBytes));
  if (evidence === undefined) return document;
  const { knownImageIds, mediaManifest, style } = evidence;
  const contexts = bandContexts(style);
  return mapBands(document, (band, path) => {
    confirmBandContext(band, path, contexts);
    if (band.decoration === undefined) return band;
    const { image } = band.decoration;
    const imageId = typeof image === "string" ? workspaceImageFromReference(mediaManifest, image)?.imageId : image.imageId;
    if (!isCanonicalUuid(imageId) || (knownImageIds !== undefined && !knownImageIds.has(imageId))) {
      invalid(`${path}/decoration/image`, "Choose an owned image recorded by media upload or a settings pull.");
    }
    return { ...band, decoration: { ...band.decoration, image: { imageId } } };
  });
}

function bandFromPresentation(band) {
  if (band?.decoration === undefined) return band;
  if (!closed(band.decoration, DECORATION_WIRE_FIELDS)) {
    invalid("", "The site returned invalid section band decoration.");
  }
  const { imageId, ...decoration } = band.decoration;
  return { ...band, decoration: { ...decoration, image: { imageId } } };
}

export function articleEndImageIds(document) {
  const bands = [document.defaultBand, ...document.rules.map((rule) => rule.band)];
  return [...new Set(bands.map((band) => band?.decoration?.image?.imageId).filter(isCanonicalUuid))].sort();
}

export function readArticleEndPresentation(presentation) {
  const articleEnd = presentation?.articleEnd;
  if (articleEnd === undefined) return undefined;
  const tags = presentation.tagDestinationCatalog?.authoredTags ?? [];
  try {
    if (articleEnd === null || typeof articleEnd !== "object" || Array.isArray(articleEnd) ||
        (articleEnd.rules !== undefined && !Array.isArray(articleEnd.rules))) invalid("", "The site returned invalid rules.");
    const rules = (articleEnd.rules ?? []).map((rule) => {
      if (rule === null || typeof rule !== "object" || Array.isArray(rule)) invalid("", "The site returned an invalid rule.");
      const { template, ctaKey, tagId, tagSlug, band } = rule;
      return {
        template, ctaKey,
        ...(tagId === undefined ? {} : { tag: tagSlug, tagId }),
        ...(band === undefined ? {} : { band: bandFromPresentation(band) }),
      };
    });
    if (!Array.isArray(tags) || tags.some((tag) => !isCanonicalUuid(tag?.id) || !validSlug(tag.slug) || typeof tag.name !== "string")) {
      invalid("", "The site returned an invalid tag catalog.");
    }
    const { defaultCtaKey, defaultBand } = articleEnd;
    return { document: checkShape({
      ...(defaultCtaKey === undefined ? {} : { defaultCtaKey }),
      ...(defaultBand === undefined ? {} : { defaultBand: bandFromPresentation(defaultBand) }),
      rules,
    }), tags };
  } catch (error) {
    if (!(error instanceof SiteAuthoringError)) throw error;
    throw new SiteAuthoringError("api.article_end_contract", "Taproot returned invalid article-end settings.", { field: "articleEnd" });
  }
}

export function resolveArticleEndWorkspace(document, { definitions, tags, style, onProgress = () => {} } = {}) {
  if (document === undefined) return undefined;
  const contexts = bandContexts(style);
  const authored = mapBands(document, (band, path) => {
    confirmBandContext(band, path, contexts);
    if (band.decoration === undefined) return band;
    const { image, ...decoration } = band.decoration;
    if (!isCanonicalUuid(image?.imageId)) invalid(`${path}/decoration/image`, "Record this image with media upload before using it in a band.");
    return { ...band, decoration: { ...decoration, imageId: image.imageId } };
  });
  const byKey = definitions === undefined ? undefined : new Map(definitions.map(row => [row.key, row]));
  function confirmBlock(key, band, field, bandField) {
    if (byKey === undefined) return;
    const block = byKey.get(key);
    if (block === undefined) invalid(field, "Choose a reusable block from settings/reusable-blocks.json.");
    if (block.section !== undefined && band !== undefined) invalid(bandField, "A reusable section supplies its own band.");
  }
  if (document.defaultCtaKey !== undefined) confirmBlock(document.defaultCtaKey, document.defaultBand, "/defaultCtaKey", "/defaultBand");
  const bySlug = tags === undefined ? undefined : new Map(tags.map((tag) => [tag.slug, tag]));
  const wholeTemplate = new Set();
  const rules = authored.rules.map((rule, index) => {
    const field = "/rules/" + index;
    const { template, ctaKey, tag, tagId, band } = rule;
    const choice = { template, ctaKey, ...(band === undefined ? {} : { band }) };
    confirmBlock(ctaKey, band, field + "/ctaKey", field + "/band");
    if (wholeTemplate.has(template)) onProgress("Warning: Article-end rule " + (index + 1) +
      " is shadowed by an earlier rule for every " + TEMPLATE_LABELS[template] + ".");
    if (tag === undefined) {
      wholeTemplate.add(template);
      return choice;
    }
    const known = bySlug?.get(tag);
    if (bySlug !== undefined && (known === undefined || (tagId !== undefined && tagId !== known.id))) {
      invalid(field + "/tag", "This site tag changed or is unavailable. Run 'taproot-site pull --settings-only' and choose the tag again.");
    }
    return { ...choice, tagSlug: tag, tagId: known?.id ?? tagId };
  });
  if (byKey === undefined && (document.defaultCtaKey !== undefined || rules.length > 0)) {
    onProgress("Article-end block checks are unavailable. Pull settings/reusable-blocks.json with a Design key.");
  }
  if (bySlug === undefined && rules.some((rule) => rule.tagSlug !== undefined)) {
    onProgress("Article-end tag checks are unavailable. Run 'taproot-site pull --settings-only' with a Design key.");
  }
  return { ...authored, rules };
}

export function requireSavedArticleEndBands(submitted, saved) {
  if (submitted === undefined) return;
  function choices(settings) {
    const bands = (settings?.rules ?? []).flatMap((rule) => rule.band === undefined ? [] : [[ruleIdentity(rule), rule.band]]);
    return { defaultBand: settings?.defaultBand, rules: Object.fromEntries(bands) };
  }
  const resolved = resolveArticleEndWorkspace(saved);
  if (stableJson(choices(submitted)) !== stableJson(choices(resolved))) {
    throw new SiteAuthoringError("api.article_end_contract", "Taproot did not confirm the submitted article-end bands. Pull settings to check the saved selection.", {
      field: ARTICLE_END_FILE,
    });
  }
}

function ruleIdentity(rule) {
  return `${rule.template}/${rule.tagId ?? rule.tagSlug ?? ""}`;
}

function bandLabel(band) {
  return [
    "Full-width section band",
    band.context === undefined ? undefined : `context ${sanitizeDiagnostic(band.context, "")}`,
    band.surface === undefined || band.surface === "none" ? undefined : `${band.surface} surface`,
    band.borderBlockStartWidth > 0 ? `${band.borderBlockStartWidth}px top border` : undefined,
    band.decoration === undefined ? undefined : "decorative artwork",
  ].filter(Boolean).join(", ");
}

/** Labels and order are enough to read a rule change without copying raw settings into the report. */
export function articleEndChanges(previous, proposed, currentDefinitions, nextDefinitions, tags) {
  if (proposed === undefined || stableJson(previous) === stableJson(proposed)) return undefined;
  const tagNames = new Map(tags.map((tag) => [tag.id, tag.name]));
  const previousRules = new Map(previous.rules.map((rule) => [ruleIdentity(rule), rule]));
  function labels(settings, definitions, compareBands = false) {
    const names = new Map((definitions ?? []).map((row) => [row.key, row.name]));
    const ctaLabel = (key) => sanitizeDiagnostic(names.get(key) ?? key, key);
    return {
      defaultCta: settings.defaultCtaKey === undefined ? "Off" : ctaLabel(settings.defaultCtaKey),
      ...(settings.defaultBand === undefined ? {} : { defaultBand: bandLabel(settings.defaultBand) }),
      ...(compareBands && stableJson(previous.defaultBand) !== stableJson(settings.defaultBand) ? { defaultBandChanged: true } : {}),
      rules: settings.rules.map((rule) => ({
        template: TEMPLATE_LABELS[rule.template],
        cta: ctaLabel(rule.ctaKey),
        tag: sanitizeDiagnostic(tagNames.get(rule.tagId) ?? rule.tagSlug ?? "Any tag", "Tag unavailable"),
        ...(rule.band === undefined ? {} : { band: bandLabel(rule.band) }),
        ...(compareBands && stableJson(previousRules.get(ruleIdentity(rule))?.band) !== stableJson(rule.band) ? { bandChanged: true } : {}),
      })),
    };
  }
  return { current: labels(previous, currentDefinitions), proposed: labels(proposed, nextDefinitions, true) };
}

export function reportArticleEndChanges(result, changes, onProgress) {
  if (changes === undefined) return result;
  if (changes.current.defaultCta !== changes.proposed.defaultCta) {
    onProgress("Article-end default changes from " + changes.current.defaultCta + " to " + changes.proposed.defaultCta + ".");
  }
  if (changes.proposed.defaultBandChanged) {
    const before = changes.current.defaultBand ?? "Inline block";
    const after = changes.proposed.defaultBand ?? "Inline block";
    onProgress(before === after
      ? `Article-end default section band changes. ${after}.`
      : `Article-end default band changes from ${before} to ${after}.`);
  }
  changes.proposed.rules.forEach((rule, index) => {
    const placement = rule.band === undefined ? "" : ` (${rule.band})`;
    const change = !rule.bandChanged ? "" : rule.band === undefined ? " The section band is removed." : " The section band changes.";
    onProgress(`Article-end rule ${index + 1} uses ${rule.cta} for ${rule.template}, ${rule.tag}${placement}.${change}`);
  });
  if (changes.proposed.rules.length === 0 && changes.current.rules.length > 0) onProgress("Article-end rules will be cleared.");
  const room = LIMITS.githubOutputBytes - Buffer.byteLength(JSON.stringify(result), "utf8") - 1024;
  if (room < 512) return result;
  const directions = Object.entries(changes).map(([key, section]) => {
    const { items: rules, truncated } = boundedByBytes(section.rules, Math.floor(room / 2));
    return [key, { ...section, rules, ...(truncated ? { truncated: true } : {}) }];
  });
  return { ...result, articleEndChanges: Object.fromEntries(directions) };
}
