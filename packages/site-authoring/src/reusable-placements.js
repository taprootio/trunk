import { getPage, PAGE_STATUS_APPROVED, PAGE_STATUS_PUBLISHED } from "./api.js";
import { ApiError } from "./transport.js";
import { placedFormIds } from "./form-references.js";
import { pageLinkInventory } from "./chrome-input.js";
import { LIMITS } from "./constants.js";
import { reusablePlacementKey } from "./content/components.js";
import { readFormPlacementPresentation } from "./content/form-placement-presentation.js";
import { SiteAuthoringError } from "./errors.js";
import { getSitePageBlockCatalog } from "./page-block-catalog.js";
import { appendAll, CHECK_AREA, problemsOf } from "./problems.js";
import { reusableCtaForWorkspaceChecks } from "./reusable-blocks.js";
import { boundedByBytes } from "./session.js";
import {
  contentDocuments, documentTemplate, parseComponentData, TEMPLATE_ARTICLE, TEMPLATE_FREE_FORM, TEMPLATE_PLACE_REVIEW,
  TEMPLATE_ALBUM, TEMPLATE_GENERATED, TEMPLATE_RECIPE, workspaceDocumentFromPage,
} from "./typed-pages.js";

export const REUSABLE_CATALOG_UNAVAILABLE = "pages.reusable_block_catalog_unavailable";
const UNKNOWN_KEY = "pages.reusable_block_unknown";
const WRONG_TYPE = "pages.reusable_block_type_mismatch";

function placementNodes(document) {
  const template = documentTemplate(document);
  const placements = [];
  for (const { doc, path } of contentDocuments(document)) {
    const supported = template === TEMPLATE_FREE_FORM || (path === "data.body" && [TEMPLATE_ARTICLE, TEMPLATE_PLACE_REVIEW].includes(template))
      || (path === "data.introductionBody" && [TEMPLATE_ALBUM, TEMPLATE_GENERATED, TEMPLATE_RECIPE].includes(template));
    const pending = [{ node: doc, path }];
    while (pending.length > 0) {
      const { node, path } = pending.pop();
      if (node?.type === "componentBlock" && node.attrs) {
        const attrs = node.attrs;
        const { componentType, componentData } = attrs;
        const data = typeof componentData === "string" ? parseComponentData(componentData) : componentData;
        const key = reusablePlacementKey(componentType, data);
        if (key !== undefined) placements.push({ key, type: componentType, attrs, path, supported });
      }
      const children = Array.isArray(node?.content) ? node.content : [];
      for (let index = children.length - 1; index >= 0; index -= 1) {
        pending.push({ node: children[index], path: `${path}/content/${index}` });
      }
    }
  }
  return placements;
}

export function requireSupportedReusablePlacements(document, file) {
  const refused = placementNodes(document).find(({ supported }) => !supported);
  if (refused !== undefined) throw new SiteAuthoringError("pages.reusable_block_location",
    `'${file}' cannot place reusable ${refused.type} '${refused.key}' at ${refused.path}. Choose a page body or introduction that accepts reusable blocks.`,
    { field: `${file}:${refused.path}` });
}

/** Canonicalize the reference itself while leaving the inline source transport untouched. */
export function normalizeReusablePlacements(document) {
  if (document === undefined) return document;
  const placements = placementNodes(document);
  if (!placements.some(({ attrs, key }) => attrs.componentData !== JSON.stringify({ reusableKey: key }))) return document;
  const copy = structuredClone(document);
  for (const { attrs, key } of placementNodes(copy)) attrs.componentData = JSON.stringify({ reusableKey: key });
  return copy;
}

function siteError(page, placement, code, message) {
  return problemsOf(new SiteAuthoringError(code, message, {
    field: `${page.file}:${placement.path}/attrs/componentData/reusableKey`,
  }), { area: CHECK_AREA.pages, file: page.file });
}

function selectedReleaseReport() {
  return {
    status: "unavailable",
    reason: "Draft definitions do not identify the settings selected for a release.",
  };
}

function guidance({ file, key, state }) {
  if (state === "workspace") {
    return `'${file}' uses workspace reusable block '${key}'. Save any definition edits before pushing the page. Include publishing preferences if the key exists only in draft.`;
  }
  if (state === "draft_only") {
    return "'" + file + "' uses draft-only reusable block '" + key + "'. Include publishing preferences when staging.";
  }
  if (state === "released_key") return;
  if (state === "catalog_unavailable") {
    return `'${file}' uses reusable block '${key}'. Run 'taproot-site pages blocks pull' to check the site's draft definitions.`;
  }
  return `'${file}' uses reusable block '${key}'. If its definition is only in draft, include publishing preferences in the release.`;
}

/** Build temporary page bodies for workspace checks. The bodies sent and hashed still hold only the keys. */
export function assessReusablePlacements(planned, {
  catalog, workspaceDefinitions, manifest, online = false, onProgress = () => {},
} = {}) {
  const pagePlacements = planned.map((page) => [page, placementNodes(page.document)]);
  if (!pagePlacements.some(([, placements]) => placements.length > 0)) {
    return { problems: [], checkedPages: planned, unavailableFiles: [], report: undefined };
  }
  const draft = catalog?.definitions;
  const source = workspaceDefinitions === undefined ? draft : workspaceDefinitions;
  const byKey = Array.isArray(source) ? new Map(source.map((block) => [block.key, block])) : undefined;
  const formRows = workspaceDefinitions === undefined ? catalog?.forms ?? [] : manifest?.reusableBlocks?.forms ?? [];
  const formsById = new Map(formRows.map((form) => [form.formId, form]));
  const formsByKey = new Map(formRows.map((form) => [form.key, form]));
  const plannedPaths = new Map(planned.filter((page) => page.pageId !== undefined)
    .map(({ pageId, pagePath }) => [pageId, pagePath]));
  const knownPaths = pageLinkInventory((manifest?.pages ?? []).map((page) =>
    plannedPaths.has(page.pageId) ? { ...page, path: plannedPaths.get(page.pageId) } : page), false).knownPaths;
  const problems = [];
  const notices = new Map();
  const unavailableFiles = [];
  let total = 0;
  let ctaPlacements = 0;
  let linksPartial = workspaceDefinitions === undefined;
  const checkedPages = pagePlacements.map(([page, placements]) => {
    const replacements = new Map();
    const reusableCtaKeys = new Map();
    const reusableCompactForms = new Map();
    const seen = new Set();
    for (const placement of placements) {
      total += 1;
      const { type, key, path } = placement;
      if (type === "cta") ctaPlacements += 1;
      const label = type === "cta" ? "CTA" : "Form";
      const subject = `'${page.file}' places reusable ${label} '${key}'`;
      if (byKey === undefined) {
        const notice = { file: page.file, key, type, state: "catalog_unavailable" };
        notices.set(`${page.file}:${key}:${type}`, notice);
        if (online && !seen.has(`${type}:${key}`)) {
          appendAll(problems, siteError(page, placement, REUSABLE_CATALOG_UNAVAILABLE,
            `${subject}, but Taproot did not supply a draft catalog. Use a Taproot that serves 'pages blocks pull'.`));
        }
        seen.add(`${type}:${key}`);
        continue;
      }
      const definition = byKey.get(key);
      if (definition?.[type] === undefined) {
        const code = definition === undefined ? UNKNOWN_KEY : WRONG_TYPE;
        if (!seen.has(`${type}:${key}`)) {
          appendAll(problems, siteError(page, placement, code, definition === undefined
            ? `${subject}, which is missing from the draft definitions. Create it in Footer settings or save it with 'taproot-site theme push', then retry.`
            : `${subject}, but the draft definition is a ${type === "cta" ? "Form" : "CTA"}. Choose a key for a ${label} in Footer settings.`));
        }
        seen.add(`${type}:${key}`);
        continue;
      }
      const state = workspaceDefinitions !== undefined ? "workspace" : definition.draftOnly === true
        ? "draft_only" : definition.draftOnly === false ? "released_key" : "draft";
      notices.set(`${page.file}:${key}:${type}`, { file: page.file, key, type, state });
      if (type === "cta") {
        if (definition.cta.pageResourceId !== undefined && !knownPaths.has(definition.cta.pageResourceId)) linksPartial = true;
        const cta = workspaceDefinitions === undefined
          ? definition.cta
          : reusableCtaForWorkspaceChecks(definition.cta, knownPaths);
        replacements.set(path, cta);
        reusableCtaKeys.set(path, key);
      } else {
        const { formId, formKey, layout } = definition.form;
        const row = formId === undefined ? formsByKey.get(formKey) : formsById.get(formId);
        if (!online && page.pageId === undefined && (catalog?.forms !== undefined || manifest?.reusableBlocks?.forms !== undefined)
          && (row === undefined || row.archived)) {
          appendAll(problems, unavailableForm(page, placement, row));
        }
        replacements.set(path, {
          ...(formId === undefined ? {} : { formId }),
          ...(layout === undefined ? {} : { layout }),
          ...readFormPlacementPresentation(definition.form),
        });
        if (layout === "compact") reusableCompactForms.set(key, { key, formKey: formKey ?? row?.key, row });
      }
    }
    if (byKey === undefined && placements.some(({ type }) => type === "cta")) unavailableFiles.push(page.file);
    if (replacements.size === 0) return page;
    const document = structuredClone(page.document);
    for (const { attrs, path } of placementNodes(document)) {
      if (replacements.has(path)) attrs.componentData = JSON.stringify(replacements.get(path));
    }
    return { ...page, document, reusableCtaKeys, reusableCompactForms: [...reusableCompactForms.values()] };
  });
  const items = [...notices.values()];
  const messages = items.map(guidance).filter(Boolean);
  for (const message of messages.slice(0, 20)) onProgress(message);
  if (messages.length > 20) onProgress(`Additional reusable block placements: ${messages.length - 20}.`);
  const report = {
    evidence: workspaceDefinitions !== undefined ? "workspace" : byKey === undefined ? "unavailable" : "draft_catalog",
    total,
    // The Content projection deliberately does not supply CTA button targets.
    ...(ctaPlacements === 0 ? {} : { links: linksPartial ? "partial" : "workspace" }),
    selectedRelease: selectedReleaseReport(),
    ...boundedByBytes(items, 4 * 1024),
  };
  return { problems, checkedPages, unavailableFiles, report };
}

function unavailableForm(page, placement, row) {
  return siteError(page, placement, row === undefined ? "pages.form_unknown" : "pages.form_archived",
    `'${page.file}' places reusable Form '${placement.key}', whose form is ${row === undefined ? "missing" : "archived"}. Restore the form or choose an active form in Footer settings.`);
}

function placementIdentity({ key, type, path }) {
  return JSON.stringify([key, type, path]);
}

function storedFormIds(document, definitions) {
  const ids = placedFormIds(document);
  for (const { type, key } of placementNodes(document)) {
    const id = type === "form" ? definitions.get(key)?.form?.formId : undefined;
    if (id !== undefined) ids.add(id);
  }
  return ids;
}

export async function checkLiveReusablePlacements(client, siteId, planned, onProgress) {
  const sending = planned.filter((page) => !page.unchanged && placementNodes(page.document).length > 0);
  if (sending.length === 0) return { problems: [], report: undefined };
  const catalog = await getSitePageBlockCatalog(client, siteId);
  const checked = assessReusablePlacements(sending, { catalog, online: true, onProgress });
  if (catalog?.definitions === undefined) return checked;
  const definitions = new Map(catalog.definitions.map((row) => [row.key, row]));
  const forms = new Map((catalog.forms ?? []).map((row) => [row.formId, row]));
  for (const page of sending) {
    const placements = placementNodes(page.document);
    const unavailable = placements.filter(({ type, key }) => {
      const form = definitions.get(key)?.form;
      return type === "form" && form !== undefined && forms.get(form.formId)?.archived !== false;
    });
    if (catalog.placementWritesEnabled === true && unavailable.length === 0) continue;
    const read = async (status) => {
      const stored = workspaceDocumentFromPage(await getPage(client, page.pageId, status), page.templateType);
      if (stored === undefined) throw new SiteAuthoringError("api.page_contract",
        `Taproot did not return a readable stored body for '${page.file}'.`, { field: page.file });
      return stored;
    };
    const current = page.pageId === undefined ? undefined : await read(page.storedStatus);
    if (catalog.placementWritesEnabled !== true) {
      const existing = current === undefined ? [] : placementNodes(current);
      if (placements.length !== existing.length || placements.some((item, index) =>
        placementIdentity(item) !== placementIdentity(existing[index]))) {
        appendAll(checked.problems, siteError(page, placements[0], "pages.reusable_block_writes_unavailable",
          `'${page.file}' changes reusable placements. Retry when the site's publishing update finishes.`));
      }
    }
    const held = current === undefined || unavailable.length === 0 ? new Set() : storedFormIds(current, definitions);
    const missing = () => unavailable.filter(({ key }) => !held.has(definitions.get(key).form.formId));
    // Like the page guard, retain forms already held in a draft, approved or published version.
    if (current !== undefined) {
      for (const status of [PAGE_STATUS_APPROVED, PAGE_STATUS_PUBLISHED]) {
        if (status === page.storedStatus || missing().length === 0) continue;
        try {
          for (const id of storedFormIds(await read(status), definitions)) held.add(id);
        } catch (error) {
          if (!(error instanceof ApiError && error.httpStatus === 404)) throw error;
        }
      }
    }
    for (const placement of missing()) {
      appendAll(checked.problems, unavailableForm(page, placement, forms.get(definitions.get(placement.key).form.formId)));
    }
  }
  return checked;
}

export function appendReusablePlacementReport(result, report, onProgress = () => {}) {
  if (report === undefined) return result;
  const room = LIMITS.githubOutputBytes - Buffer.byteLength(JSON.stringify(result), "utf8") - 512;
  if (room < 512) {
    onProgress("The JSON result has no room for the reusable placement summary.");
    return result;
  }
  return { ...result, reusablePlacements: { ...report, ...boundedByBytes(report.items, room - 384) } };
}
