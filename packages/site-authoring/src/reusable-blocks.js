import { pageLinkInventory } from "./chrome-input.js";
import { LIMITS, SURFACE_STANDARD } from "./constants.js";
import { ctaContrastFindings } from "./cta-artwork-warnings.js";
import { normalizeCtaDecoration } from "./_shared/cta-decoration-paint.js";
import { stripImageDescriptionHydration } from "./_shared/image-description-document.js";
import { formPlacementPresentationIssues, readFormPlacementPresentation } from "./_shared/form-placement-presentation.js";
import { canonicalizeComponentData, getComponentDefinition, mapComponentImages, validateComponentBlock } from "./content/components.js";
import { isCanonicalUuid, sanitizeDiagnostic, SiteAuthoringError } from "./errors.js";
import { stableJson } from "./footer-draft-hash.js";
import { anyUnstorableString, FORM_LIMITS, isFormKey } from "./forms-contract.js";
import { boundedByBytes } from "./session.js";
import { missingPageLinkFindings, normalizedPathSet } from "./_shared/site-checks.js";
import { fitPrecheckToBudget } from "./site-health-precheck.js";
import { sharedDeclaredThemeContextNames } from "./_shared/theme-contexts.js";
import { readWorkspaceJson, workspaceFileExists, workspaceImageFromReference, WORKSPACE_LIMITS } from "./workspace.js";

export const REUSABLE_BLOCKS_FILE = "settings/reusable-blocks.json";
export const REUSABLE_BLOCK_LIMITS = Object.freeze({ blocks: 64, nameCharacters: FORM_LIMITS.nameCharacters, payloadBytes: 16 * 1024, listBytes: 128 * 1024 });

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function closedRecord(value, fields) {
  return isRecord(value) && Object.keys(value).every((key) => fields.includes(key));
}

function invalid(field, message) {
  throw new SiteAuthoringError("theme.reusable_blocks_invalid", message, {
    field: field === "" ? REUSABLE_BLOCKS_FILE : `${REUSABLE_BLOCKS_FILE}:${field}`,
  });
}

function invalidProjection(field) {
  const catalog = field === "forms" || field === "definitions";
  throw new SiteAuthoringError(
    catalog ? "api.page_block_catalog" : "api.reusable_blocks_contract",
    catalog ? "Taproot returned an invalid page block catalog." : "Taproot returned invalid reusable block data.",
    { field },
  );
}

const validName = (name) => typeof name === "string" && name.trim() !== "" && name.length <= REUSABLE_BLOCK_LIMITS.nameCharacters;
const validLayout = (layout) => layout === undefined || layout === "compact";
const FORM_PRESENTATION_FIELDS = ["heading", "introduction", "finePrint", "context"];

function sectionRows(section, list, field, maximum = Infinity) {
  if (section === undefined) return undefined;
  const rows = section?.[list] === undefined ? [] : section[list];
  if (!isRecord(section) || !Array.isArray(rows) || rows.length > maximum) invalidProjection(field);
  return rows;
}

function readFormPayload(form, field) {
  if (!isCanonicalUuid(form?.formId) || !validLayout(form.layout) || formPlacementPresentationIssues(form).length > 0) {
    invalidProjection(field);
  }
  return {
    formId: form.formId,
    ...(form.layout === undefined ? {} : { layout: form.layout }),
    ...readFormPlacementPresentation(form),
  };
}

export function reusableDefinitionRows(section, { preview = false } = {}) {
  const field = preview ? "definitions" : "reusableBlockDefinitions";
  const rows = sectionRows(section, preview ? "rows" : "blocks", field, REUSABLE_BLOCK_LIMITS.blocks);
  const keys = new Set();
  return rows?.map((row) => {
    const displayName = row?.[preview ? "label" : "name"];
    if (!isFormKey(row?.key) || keys.has(row.key) || !validName(displayName)
      || (row.cta === undefined) === (row.form === undefined)) invalidProjection(field);
    keys.add(row.key);
    if (preview && row.draftOnly !== undefined && typeof row.draftOnly !== "boolean") invalidProjection(field);
    const identity = preview
      ? { key: row.key, label: displayName, ...(row.draftOnly === undefined ? {} : { draftOnly: row.draftOnly }) }
      : { key: row.key, name: displayName };
    if (row.form !== undefined) return { ...identity, form: readFormPayload(row.form, field) };
    if (preview) {
      if (!isRecord(row.cta)) invalidProjection(field);
      const fields = getComponentDefinition("cta").fields;
      const cta = Object.fromEntries(Object.entries(row.cta)
        .filter(([name]) => name !== "buttonUrl" && Object.hasOwn(fields, name)));
      if (validateComponentBlock("cta", JSON.stringify(cta), "").length > 0) invalidProjection(field);
      return { ...identity, cta };
    }
    const { data, pageResourceId } = row.cta ?? {};
    if (!isRecord(data) || (pageResourceId !== undefined && !isCanonicalUuid(pageResourceId))) invalidProjection(field);
    if (pageResourceId === undefined) return { ...identity, cta: { data: authoredCtaImages(data) } };
    const { buttonUrl, ...trackedPageData } = data;
    if (buttonUrl !== undefined && buttonUrl !== "") invalidProjection(field);
    return { ...identity, cta: { data: authoredCtaImages(trackedPageData), pageResourceId } };
  });
}

export function reusableFormRows(section, field) {
  return sectionRows(section, "rows", field)?.map((row) => {
    if (!isCanonicalUuid(row?.formId) || !isFormKey(row.key) || typeof row.name !== "string" ||
      !Number.isSafeInteger(row.version) || row.version < 1 ||
      (row.archived !== undefined && typeof row.archived !== "boolean") ||
      (row.compactEligible !== undefined && typeof row.compactEligible !== "boolean")) invalidProjection(field);
    return {
      key: row.key, formId: row.formId, name: row.name, version: row.version,
      archived: row.archived === true, compactEligible: row.compactEligible === true,
    };
  });
}

export function readReusablePresentation(presentation) {
  return {
    blocks: reusableDefinitionRows(presentation?.reusableBlockDefinitions),
    forms: reusableFormRows(presentation?.reusableBlockForms, "reusableBlockForms"),
  };
}

function authoredCtaImages(data) {
  return mapComponentImages("cta", data, (image) => {
    if (!isRecord(image)) return image;
    const { src, urls, ...authored } = stripImageDescriptionHydration(image);
    return authored;
  });
}

function ctaWithEmptyDelivery(data) {
  return mapComponentImages("cta", data, (image) => isRecord(image) ? { ...image, src: "", urls: [] } : image);
}

export function reusableCtaForWorkspaceChecks({ data, pageResourceId }, knownPaths) {
  const target = pageResourceId === undefined ? undefined : knownPaths.get(pageResourceId);
  return ctaWithEmptyDelivery(target === undefined ? data : { ...data, buttonUrl: target });
}

function resolveCtaImageSource(image, mediaManifest, field) {
  if (typeof image !== "string") return image;
  const record = workspaceImageFromReference(mediaManifest, image);
  if (record === undefined) invalid(field, "Record this image with media upload before placing it in a reusable CTA.");
  const { imageId, width, height, alt } = record;
  return {
    imageId,
    ...(Number.isSafeInteger(width) && width > 0 ? { width } : {}),
    ...(Number.isSafeInteger(height) && height > 0 ? { height } : {}),
    ...(typeof alt === "string" ? { alt } : {}),
  };
}

function ctaImageIds(data) {
  const ids = [];
  mapComponentImages("cta", data, (image) => {
    if (isCanonicalUuid(image?.imageId)) ids.push(image.imageId);
    return image;
  });
  return ids;
}

export function projectReusableBlocks(blocks, forms) {
  if (blocks === undefined) return undefined;
  const formKey = new Map((forms ?? []).map(({ formId, key }) => [formId, key]));
  return { blocks: blocks.map(({ key, name, cta, form }) => {
    if (cta !== undefined) {
      const data = authoredCtaImages(cta.data);
      if (cta.pageResourceId !== undefined) {
        delete data.buttonUrl;
        data.pageResourceId = cta.pageResourceId;
      }
      return { key, name, type: "cta", data };
    }
    const keyOfForm = formKey.get(form.formId);
    if (keyOfForm === undefined) invalidProjection("reusableBlockForms");
    return { key, name, type: "form", data: {
      formKey: keyOfForm, ...(form.layout === undefined ? {} : { layout: form.layout }),
      ...readFormPlacementPresentation(form),
    } };
  }) };
}

export function reusableWorkspaceEvidence({ blocks, forms }) {
  if (blocks === undefined) return undefined;
  return {
    ...(forms === undefined ? {} : { forms }),
    formReferences: Object.fromEntries(blocks.filter((block) => block.form !== undefined)
      .map(({ key, form }) => [key, form])),
    imageIds: [...new Set(blocks.flatMap(({ cta }) => cta === undefined ? [] : ctaImageIds(cta.data)))].sort(),
  };
}

export function requireRetainedReusableContexts(blocks, style) {
  const contexts = new Set(sharedDeclaredThemeContextNames(style.lightTheme, style.darkTheme));
  for (const [index, block] of (blocks ?? []).entries()) {
    const context = block.cta?.data.context ?? block.form?.context;
    if (context && !contexts.has(context)) {
      const type = block.cta === undefined ? "Form" : "CTA";
      invalid("/blocks/" + index + "/data/context",
        `The site’s reusable ${type} '` + sanitizeDiagnostic(block.name, block.key) +
        "' still uses the removed context '" + sanitizeDiagnostic(context, "") +
        "'. Keep the context in both themes or repoint the block in settings/reusable-blocks.json.");
    }
  }
}

function ctaForSave(data, field, knownImageIds, contexts, mediaManifest) {
  if (anyUnstorableString(data)) invalid(field, "Remove unsupported characters from the call to action.");
  const { pageResourceId, ...inlineData } = data;
  if (Object.hasOwn(inlineData, "reusableKey")) invalid(`${field}/reusableKey`, "Write the call-to-action fields on the definition.");
  const source = mapComponentImages("cta", inlineData, (image, path) => resolveCtaImageSource(image, mediaManifest, field + path));
  const normalized = ctaWithEmptyDelivery(source);
  if (pageResourceId !== undefined && (!isCanonicalUuid(pageResourceId) || source.buttonUrl?.trim?.())) {
    invalid(`${field}/pageResourceId`, "Use a site page resource ID in place of buttonUrl.");
  }
  const [finding] = validateComponentBlock("cta", JSON.stringify(normalized), field);
  if (finding !== undefined) invalid(finding.path.replace("/componentData", ""), finding.message);
  if (source.context && !contexts.has(source.context)) {
    invalid(`${field}/context`, "Choose a context defined by both workspace themes.");
  }
  if (knownImageIds !== undefined) {
    for (const imageId of ctaImageIds(source)) {
      if (!knownImageIds.has(imageId)) invalid(field, "Choose an owned image recorded by media upload.");
    }
  }
  if (pageResourceId !== undefined) delete normalized.buttonUrl;
  return {
    data: authoredCtaImages(JSON.parse(canonicalizeComponentData("cta", normalized))),
    ...(pageResourceId === undefined ? {} : { pageResourceId }),
  };
}

export async function readReusableWorkspace(workspaceDir, { authoringSurface, knownImageIds, mediaManifest, style }) {
  if (!await workspaceFileExists(workspaceDir, REUSABLE_BLOCKS_FILE)) return undefined;
  requireReusableSurface(authoringSurface);
  const document = await readWorkspaceJson(workspaceDir, REUSABLE_BLOCKS_FILE, WORKSPACE_LIMITS.settingsBytes);
  const { blocks: maximum, nameCharacters } = REUSABLE_BLOCK_LIMITS;
  if (!closedRecord(document, ["blocks"]) || !Array.isArray(document.blocks) || document.blocks.length > maximum) {
    invalid("/blocks", `Write a blocks array with at most ${maximum} reusable blocks.`);
  }
  const keys = new Set();
  const contexts = new Set(sharedDeclaredThemeContextNames(style.lightTheme, style.darkTheme));
  return document.blocks.map((block, index) => {
    const field = `/blocks/${index}`;
    if (!closedRecord(block, ["key", "name", "type", "data"]) || !isRecord(block.data)) {
      invalid(field, "Write a reusable block with key, name, type and data.");
    }
    const { key, name, type, data } = block;
    if (!isFormKey(key)) invalid(`${field}/key`, "Use at most 64 lowercase letters and digits, separated by single hyphens.");
    if (keys.has(key)) invalid(`${field}/key`, "Use a different key for each reusable block.");
    keys.add(key);
    if (!validName(name)) invalid(`${field}/name`, `Give the block a display name of 1 to ${nameCharacters} characters.`);
    if (anyUnstorableString(name)) invalid(`${field}/name`, "Remove unsupported characters from the block name.");
    if (type === "cta") return { key, name, field, cta: ctaForSave(data, `${field}/data`, knownImageIds, contexts, mediaManifest) };
    if (type !== "form") invalid(`${field}/type`, "Choose cta or form.");
    if (!closedRecord(data, ["formKey", "layout", ...FORM_PRESENTATION_FIELDS]) || !isFormKey(data.formKey) || !validLayout(data.layout)) {
      invalid(`${field}/data`, "Name a same-site form by its formKey and use only supported layout and presentation fields.");
    }
    const [issue] = formPlacementPresentationIssues(data, contexts);
    if (issue !== undefined) invalid(`${field}/data/${issue.field.replaceAll(".", "/")}`, issue.message);
    const { formKey, layout } = data;
    return { key, name, field, form: { formKey, ...(layout === undefined ? {} : { layout }), ...readFormPlacementPresentation(data) } };
  });
}

export function requireReusableSurface(surface) {
  if (surface !== undefined && surface !== SURFACE_STANDARD) invalid("", "Reusable blocks are available on Standard sites.");
}

export function resolveReusableWorkspace(blocks, { forms, formReferences } = {}) {
  if (blocks === undefined) return undefined;
  const byKey = Array.isArray(forms) ? new Map(forms.map((row) => [row.key, row])) : undefined;
  const resolved = blocks.map(({ key, name, field, cta, form }) => {
    if (cta !== undefined) return { key, name, cta };
    if (byKey === undefined) invalid(`${field}/data/formKey`, "Run pull --settings-only to read this site's reusable block forms.");
    const row = byKey.get(form.formKey);
    if (row === undefined) invalid(`${field}/data/formKey`, "Choose a form from this site's form options.");
    const layout = form.layout;
    const previous = Object.hasOwn(formReferences ?? {}, key) ? formReferences[key] : undefined;
    const unchanged = previous?.formId === row.formId && previous.layout === layout;
    if (row.archived && !unchanged) invalid(`${field}/data/formKey`, "Choose an active form for a new or changed reference.");
    if (layout === "compact" && !row.compactEligible && !unchanged) {
      invalid(`${field}/data/layout`, "This form cannot use the compact layout. Choose an eligible newsletter form or omit layout.");
    }
    return { key, name, form: { formId: row.formId, ...(layout === undefined ? {} : { layout }), ...readFormPlacementPresentation(form) } };
  });
  for (const [index, block] of resolved.entries()) {
    if (Buffer.byteLength(JSON.stringify(block.cta ?? block.form)) > REUSABLE_BLOCK_LIMITS.payloadBytes) {
      invalid(`${blocks[index].field}/data`, "A reusable block payload can use at most 16 KiB.");
    }
  }
  if (Buffer.byteLength(JSON.stringify(resolved)) > REUSABLE_BLOCK_LIMITS.listBytes) invalid("/blocks", "The reusable block list can use at most 128 KiB.");
  return resolved.sort((a, b) => a.key < b.key ? -1 : 1);
}

export function checkReusableWorkspaceTargets(blocks, manifest, plannedPages = []) {
  if (blocks === undefined) return undefined;
  const complete = manifest.pagesTruncated !== true;
  const inventory = pageLinkInventory(manifest.pages, complete);
  const replaced = new Set(plannedPages.map(({ pageId }) => pageId).filter(Boolean));
  const remaining = pageLinkInventory(manifest.pages.filter(({ pageId }) => !replaced.has(pageId)), complete);
  const authoredPaths = normalizedPathSet([
    ...remaining.knownPaths.values(),
    ...plannedPages.map(({ pagePath }) => pagePath),
  ]);
  let missingInventory = false;
  const unresolved = [];
  for (const { key, cta, field, form } of blocks) {
    if (cta?.pageResourceId !== undefined) {
      if (inventory.statuses.has(cta.pageResourceId)) continue;
      if (complete) invalid(`${field}/data/pageResourceId`, "This CTA target is missing from the workspace page inventory.");
      missingInventory = true;
      continue;
    }
    const url = cta?.data.buttonUrl?.trim() ?? form?.finePrint?.linkUrl;
    if (!url?.startsWith("/")) continue;
    const [finding] = missingPageLinkFindings({ linkUrl: url }, "", authoredPaths);
    if (finding === undefined) continue;
    if (complete) unresolved.push({ key, path: sanitizeDiagnostic(finding.subject, "/"), ...(form === undefined ? {} : { type: "form" }) });
    else missingInventory = true;
  }
  return {
    workspace: {
      scope: "workspace",
      links: missingInventory ? "unavailable" : unresolved.length > 0 ? "unresolved" : "checked",
      ...(unresolved.length === 0 ? {} : { unresolvedLinks: { count: unresolved.length, ...boundedByBytes(unresolved, 4 * 1024) } }),
    },
    selectedRelease: {
      status: "unavailable",
      reason: "The workspace has no theme and page inventory identified as belonging to the same selected release.",
    },
  };
}

export function reusableFormPresentationChanged(proposed, current) {
  if (proposed === undefined) return false;
  function presentations(blocks) {
    return Object.fromEntries((blocks ?? []).flatMap(({ key, form }) => {
      const presentation = readFormPlacementPresentation(form);
      return Object.keys(presentation).length === 0 ? [] : [[key, presentation]];
    }));
  }
  return stableJson(presentations(proposed)) !== stableJson(presentations(current));
}

export function requireKnownReusableFormPresentation(proposed, current, recordedForms) {
  const byKey = new Map(proposed.map(({ key, form }) => [key, form]));
  for (const [index, { key, form }] of (current ?? []).entries()) {
    const stored = readFormPlacementPresentation(form);
    if (Object.keys(stored).length === 0) continue;
    const next = readFormPlacementPresentation(byKey.get(key));
    const recorded = readFormPlacementPresentation(Object.hasOwn(recordedForms ?? {}, key) ? recordedForms[key] : undefined);
    if (stableJson(stored) !== stableJson(next) && stableJson(stored) !== stableJson(recorded)) {
      invalid(`/blocks/${index}/data`, "Run pull --settings-only and reconcile the saved Form presentation before replacing or removing it.");
    }
  }
}

export function reusableBlockChanges(proposed, current) {
  if (proposed === undefined) return undefined;
  const previous = new Map((current ?? []).map((block) => [block.key, block]));
  const added = [];
  const edited = [];
  for (const block of proposed) {
    const { key, name } = block;
    const old = previous.get(key);
    if (old === undefined) added.push({ key, name });
    else if ((old.cta === undefined) !== (block.cta === undefined))
      invalid("/blocks", "The block '" + key + "' keeps its type. Create a block with a new key for a different type.");
    else if (stableJson(old) !== stableJson(block)) edited.push({ key, name });
    previous.delete(key);
  }
  return { added, edited, removed: [...previous.values()].map(({ key, name }) => ({ key, name })) };
}

export function reportReusableChanges(changes, onProgress) {
  if (changes === undefined) return;
  for (const [action, rows] of Object.entries(changes)) {
    for (const { key, name } of rows) onProgress(`Reusable block ${action} in the proposed presentation: ${sanitizeDiagnostic(name, key)} (${key}).`);
  }
}

export async function reusableWorkspaceReport(blocks, style, targetChecks, onProgress, loadEngines) {
  if (blocks === undefined) return undefined;
  const ctas = blocks.filter(({ cta }) => cta !== undefined).map(({ key, field, cta }) => {
    const { data, pageResourceId } = cta;
    return {
      key,
      file: REUSABLE_BLOCKS_FILE,
      path: `${field}/data`,
      context: data.context,
      data: pageResourceId === undefined ? data : { ...data, buttonUrl: "/" },
      decoration: normalizeCtaDecoration(ctaWithEmptyDelivery(data).decoration).decoration,
    };
  });
  const items = (await ctaContrastFindings(ctas, style, loadEngines))
    .map(({ code, ...finding }) => ({ ...finding, code: `cta.workspace_contrast_${code}` }));
  for (const item of items.slice(0, 20)) {
    onProgress(`Warning: Workspace reusable CTA '${item.key}' (${item.scheme}). ${item.message}`);
  }
  if (targetChecks.workspace.links === "unavailable") {
    onProgress("The workspace page inventory is incomplete, so some reusable block links could not be checked.");
  }
  for (const { key, path, type } of targetChecks.workspace.unresolvedLinks?.items.slice(0, 20) ?? []) {
    const label = type === "form" ? "Form fine print" : "CTA";
    onProgress(`Warning: Workspace reusable ${label} '${key}' links to '${path}'. This path is missing from the workspace page inventory and may be another kind of route.`);
  }
  onProgress(`Selected-release reusable block checks are unavailable. ${targetChecks.selectedRelease.reason}`);
  return {
    ...targetChecks,
    workspace: {
      ...targetChecks.workspace,
      contrast: items.some(({ code }) => code === "cta.workspace_contrast_unavailable") ? "partial" : "checked",
      findings: { count: items.length, ...boundedByBytes(items, 4 * 1024) },
    },
  };
}

export function appendReusableBlockReport(result, report, onProgress, changes) {
  if (report === undefined) return result;
  const listed = changes === undefined ? {} : {
    changes: Object.fromEntries(Object.entries(changes)
      .map(([action, items]) => [action, { count: items.length, ...boundedByBytes(items, 4 * 1024) }])),
  };
  const fitted = fitPrecheckToBudget(result, { reusableBlocks: { ...listed, ...report } }, [
    "reusableBlocks.changes.removed",
    "reusableBlocks.changes.edited",
    "reusableBlocks.changes.added",
    "reusableBlocks.workspace.unresolvedLinks",
    "reusableBlocks.workspace.findings",
  ]);
  const merged = { ...result, ...fitted };
  if (Buffer.byteLength(JSON.stringify(merged), "utf8") <= LIMITS.githubOutputBytes) return merged;
  onProgress("The JSON result has no room for the reusable block summary.");
  return result;
}
