import { isSurfaceChoice, parseSurfaceStyles, supportsSurfaceStyle } from "./_shared/surface-styles.js";
import { authoredTagSlug } from "./_shared/authored-tag-names.js";
import { APPEARANCE_FILES } from "./appearance-contract.js";
import { LIMITS } from "./constants.js";
import { reusablePlacementKey } from "./content/components.js";
import { isCanonicalUuid } from "./errors.js";
import { isFormKey } from "./forms-contract.js";
import { REUSABLE_BLOCKS_FILE } from "./reusable-blocks.js";
import { pageDocumentNodes } from "./reusable-placements.js";
import { boundedByBytes } from "./session.js";
import { SETTINGS_TYPE_TAPROOT_STYLES } from "./settings-catalog.js";
import { documentTemplate, parseComponentData, supportsArticleEnd } from "./typed-pages.js";

const LIMITED = "surface.coverage_limited";
const STYLES_FILE = APPEARANCE_FILES[SETTINGS_TYPE_TAPROOT_STYLES];

function surfaceSettings(value) {
  if (value === undefined || value === "") return undefined;
  const parsed = parseSurfaceStyles(value);
  return parsed.ok ? parsed.value : undefined;
}

function checkAssignments(settings, definitions, warn) {
  for (const key of Object.keys(settings?.reusable ?? {})) {
    const field = "surfaceStyles.reusable." + key;
    if (definitions === undefined) {
      warn(LIMITED, STYLES_FILE, field, "Reusable definitions are unavailable. Check the key after a full pull.");
    } else if (!definitions.has(key)) {
      warn("surface.reusable_unknown", STYLES_FILE, field,
        "No reusable block has this key. Choose an existing key or save its definition.", { key });
    }
  }
}

function checkChoice(settings, saved, warn, file, field, name, via) {
  if (settings === undefined) {
    warn(LIMITED, file, field, "Cannot check surface style '" + name + "'. The surface settings are unavailable. Check the draft before staging.", { name });
  } else if (!Object.hasOwn(settings.styles ?? {}, name)) {
    const removed = Object.hasOwn(saved?.styles ?? {}, name);
    const reason = removed ? "This change removes surface style" : "The available settings do not define surface style";
    const source = via ? " from reusable section '" + via + "'" : "";
    warn("surface.style_unknown", file, field, reason + " '" + name + "'" + source +
      ". Choose another preset or restore it before staging.", { name, removed, via });
  }
}

function choices(document, placements) {
  const names = new Map();
  for (const { node, path } of pageDocumentNodes(document)) {
    const attrs = node?.attrs;
    const name = attrs?.surfaceStyle;
    if (name !== "none" && isSurfaceChoice(name) && supportsSurfaceStyle(node.type, attrs.componentType)) {
      names.set(name, path + "/attrs/surfaceStyle");
    }
    if (placements) recordSection(placements, node, path);
  }
  return names;
}

function recordSection(placements, node, path) {
  if (node?.type !== "componentBlock" || node.attrs?.componentType !== "section") return;
  const key = reusablePlacementKey("section", node.attrs.componentData);
  if (key) placements.set(key, path + "/attrs/componentData/reusableKey");
}

function sectionChoices(definitions, check, pagesOnly, localBlocks) {
  const paths = new Map(localBlocks?.map(block => [block.key, block.field]));
  const sections = new Map();
  for (const block of definitions ?? []) {
    if (!block.section) continue;
    const names = choices(block.section.data ?? block.section);
    sections.set(block.key, names);
    if (pagesOnly) continue;
    const local = paths.get(block.key);
    const field = local ? local + "/data" : "ReusableBlockDefinitions." + block.key;
    for (const [name, path] of names) check(local ? REUSABLE_BLOCKS_FILE : "saved settings", field + path, name, block.key);
  }
  return sections;
}

function checkSections(placements, file, sections, check, warn) {
  for (const [key, field] of placements) {
    const names = sections.get(key);
    if (names === undefined) {
      warn(LIMITED, file, field, "Cannot check surface styles inside unavailable reusable section '" + key + "'.", { key });
      continue;
    }
    for (const name of names.keys()) check(file, field, name, key);
  }
}

function articleEndKey(articleEnd, template, tags) {
  for (const rule of articleEnd.rules) {
    if (rule.template !== template) continue;
    const slug = rule.tag ?? rule.tagSlug;
    if (slug === undefined) return rule.ctaKey;
    if (!Array.isArray(tags)) return null;
    if (tags.includes(slug)) return rule.ctaKey;
  }
  return articleEnd.defaultCtaKey;
}

// The renderer drops an automatic section if a block or form it contains already appears on the page.
function formReference(key, data, byKey) {
  const form = key ? byKey.get(key)?.form : data;
  return form?.formKey ?? form?.formId;
}

function placementUses(document, byKey) {
  const keys = new Set();
  const forms = new Set();
  for (const { node } of pageDocumentNodes(document)) {
    if (node?.type !== "componentBlock" || !node.attrs) continue;
    const { componentType, componentData } = node.attrs;
    const data = typeof componentData === "string" ? parseComponentData(componentData) : componentData;
    const key = reusablePlacementKey(componentType, data);
    if (key) keys.add(key);
    if (componentType === "form") forms.add(formReference(key, data, byKey));
  }
  return { keys, forms };
}

function duplicateForms(body, candidate) {
  if (!body.size || !candidate.size) return false;
  if (body.has(undefined) || candidate.has(undefined)) return null;
  if (!candidate.isDisjointFrom(body)) return true;
  // Stored forms can have IDs while workspace documents have keys.
  const references = [...candidate, ...body];
  return references.some(isCanonicalUuid) && !references.every(isCanonicalUuid) ? null : false;
}

function duplicateSection(document, candidate, byKey) {
  const body = placementUses(document, byKey);
  for (const key of [...body.keys]) {
    const section = byKey.get(key)?.section;
    if (!section) continue;
    const children = placementUses(section.data ?? section, byKey);
    for (const child of children.keys) body.keys.add(child);
    for (const form of children.forms) body.forms.add(form);
  }
  if (!candidate.keys.isDisjointFrom(body.keys)) return true;
  return duplicateForms(body.forms, candidate.forms);
}

function articleTags(document, entry) {
  return document.tags?.map(authoredTagSlug) ?? entry?.baseline?.authoredTagSlugs;
}

function articleEndChecker({ articleEnd, sections, rows, settings, manifest, warn }) {
  const unresolved = new Set([...sections].filter(([, names]) =>
    [...names.keys()].some(name => !Object.hasOwn(settings?.styles ?? {}, name))).map(([key]) => key));
  if (!unresolved.size) return () => {};
  const entries = new Map(manifest.pages.map(entry => [entry?.file, entry]));
  const byKey = new Map(rows.map(row => [row.key, row]));
  const candidates = new Map([...unresolved].map(key => {
    const { section } = byKey.get(key);
    return [key, placementUses(section.data ?? section, byKey)];
  }));
  return (document, file, placements) => {
    const template = documentTemplate(document);
    if (document.articleEnd === false || !supportsArticleEnd(template)) return;
    const tags = articleTags(document, entries.get(file));
    const key = articleEnd ? articleEndKey(articleEnd, template, tags) : null;
    const limited = () => warn(LIMITED, file, "articleEnd", "Check the automatic Article end section in preview. The workspace cannot confirm which block appears.");
    if (key === null) return limited();
    if (!candidates.has(key) || placements.has(key)) return;
    const duplicate = duplicateSection(document, candidates.get(key), byKey);
    if (duplicate === null) return limited();
    if (!duplicate) placements.set(key, "articleEnd");
  };
}

function incompleteInventory(manifest, checked, unavailable) {
  return manifest.settingsOnly || manifest.pagesTruncated || unavailable || checked.size === 0
    || manifest.pages.some(entry => typeof entry?.file !== "string");
}

function checkInventory(manifest, checked, { unavailable, skipped } = {}, warn) {
  if (incompleteInventory(manifest, checked, unavailable)) {
    warn(LIMITED, "pages/", "surfaceStyle", "The workspace page inventory is incomplete. Other pages may use these presets.");
  }
  const missing = new Set((skipped?.items ?? []).map(row => row.file));
  for (const entry of manifest.pages) {
    if (typeof entry?.file === "string" && !checked.has(entry.file)) missing.add(entry.file);
  }
  for (const file of missing) warn(LIMITED, file, "surfaceStyle", "Could not check this page for surface styles.");
}

function effectiveSettings(presentation, theme, manifest) {
  const saved = surfaceSettings(theme?.current.styleSettings?.surfaceStyles);
  const skipped = Array.isArray(manifest.settingsSkipped) && manifest.settingsSkipped.includes(SETTINGS_TYPE_TAPROOT_STYLES);
  const proposed = skipped && !theme ? undefined : presentation?.style?.surfaceStyles;
  const settings = proposed === undefined ? saved : surfaceSettings(proposed);
  return { settings, saved };
}

function effectiveDefinitions(theme, presentation, manifest) {
  const definitions = theme ? theme.definitions : presentation?.reusableBlocks ?? manifest.pageBlockCatalog?.definitions;
  return Array.isArray(definitions) && definitions.every(row => isFormKey(row?.key)) ? definitions : undefined;
}

// Check the authored nodes before expanding reusable sections. Expansion replaces the placement's own choice.
export function createSurfaceCheck({ presentation, theme, manifest, pagesOnly = false, onProgress }) {
  const { settings, saved } = effectiveSettings(presentation, theme, manifest);
  const rows = effectiveDefinitions(theme, presentation, manifest);
  const checked = new Set();
  const items = [];
  let total = 0;
  function warn(code, file, field, message, details) {
    total++;
    if (items.length >= 20) return;
    items.push({ code, file, field, message, ...details });
    onProgress("Warning: " + file + ":" + field + " " + message);
  }
  const check = checkChoice.bind(null, settings, saved, warn);
  if (!pagesOnly) checkAssignments(settings, rows && new Set(rows.map(row => row.key)), warn);
  const sections = sectionChoices(rows, check, pagesOnly, presentation?.reusableBlocks);
  const checkArticleEnd = articleEndChecker({
    articleEnd: presentation?.articleEnd ?? theme?.savedArticleEnd, sections, rows, settings, manifest, warn,
  });
  return {
    needsPages: !manifest.settingsOnly && manifest.authoringSurface === undefined,
    placementsOnly: settings === undefined && total === 0,
    inspect(document, file) {
      checked.add(file);
      const placements = new Map();
      for (const [name, field] of choices(document, placements)) check(file, field, name);
      checkArticleEnd(document, file, placements);
      checkSections(placements, file, sections, check, warn);
    },
    finish(usage) {
      if (!pagesOnly && settings !== undefined) checkInventory(manifest, checked, usage, warn);
      if (!total) return undefined;
      if (total > items.length) onProgress("Additional surface style warnings: " + (total - items.length) + ".");
      return { total, items };
    },
  };
}

export function plannedSurfaceWarnings({ pages, ...options }) {
  const check = createSurfaceCheck(options);
  for (const page of pages?.planned ?? []) check.inspect(page.document, page.file);
  return check.finish();
}

export function appendSurfaceWarnings(result, warnings) {
  if (!warnings) return result;
  const room = LIMITS.githubOutputBytes - Buffer.byteLength(JSON.stringify(result), "utf8") - 512;
  if (room < 0) return result;
  const { total, items } = warnings;
  const shown = boundedByBytes(items, Math.min(room, 8 * 1024));
  return { ...result, surfaceStyleWarnings: { total, items: shown.items, ...(shown.items.length < total ? { truncated: true } : {}) } };
}
