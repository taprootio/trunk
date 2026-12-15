import { surfacePlacementChoices } from "./_shared/surface-styles.js";
import { isCompactPanelPlacement } from "./_shared/compact-panel.js";
import { isFormWidth, normalizeFormWidth } from "./_shared/form-placement-presentation.js";
import { isLegalPurposeReference } from "./_shared/footer-content.js";
import { stripImageDescriptionHydration } from "./_shared/image-description-document.js";
import { getPage, getSiteAuthoringCapabilities } from "./api.js";
import { SiteAuthoringError } from "./errors.js";
import { stableJson } from "./footer-draft-hash.js";
import { hasPlacedFormWidth, placesFormIds, surfacePlacementRows, withFormKeys } from "./form-references.js";
import { CHECK_AREA, collectProblems } from "./problems.js";
import { ApiError } from "./transport.js";
import { contentDocuments, parseComponentData, workspaceDocumentFromPage } from "./typed-pages.js";
import { normalizePageBodyRevision } from "./workspace.js";

function legalReference(value) {
  return isLegalPurposeReference(value) ? value : undefined;
}

function authoredArtwork(image) {
  if (image == null) return undefined;
  const { src, urls, ...authored } = stripImageDescriptionHydration(image);
  return authored;
}

function panelValues(type, data) {
  const { compact: panel, finePrint, decoration } = data ?? {};
  const compact = isCompactPanelPlacement(panel) ? panel : undefined;
  if (type === "form") return { compact, purpose: legalReference(finePrint?.linkUrl), width: normalizeFormWidth(data?.width) };
  const { compactImage, compactDarkImage } = decoration ?? {};
  return { compact, compactImage: authoredArtwork(compactImage), compactDarkImage: authoredArtwork(compactDarkImage) };
}

function hasValues(row) {
  return Object.values(row).some(value => value !== undefined);
}

function pageComponentValue(node) {
  const { componentType: type, componentData } = node.attrs ?? {};
  const parsed = typeof componentData === "string" ? parseComponentData(componentData) : componentData;
  const data = parsed ?? {};
  if (type === "section" && typeof data.reusableKey === "string") return [type, data.reusableKey];
  if (type !== "cta" && type !== "form") return undefined;
  const values = panelValues(type, data);
  return hasValues(values) ? [type, panelIdentity(data), values] : undefined;
}

function panelIdentity(data) {
  return data.reusableKey === undefined ? data.formKey ?? data.formId : ["reusableKey", data.reusableKey];
}

function collectPageValues(node, rows) {
  if (node?.type === "componentBlock") {
    const row = pageComponentValue(node);
    if (row !== undefined) rows.push(stableJson(row));
  }
  for (const child of node?.content ?? []) collectPageValues(child, rows);
}

export function pageAuthoringV3Values(document) {
  const rows = surfacePlacementRows(document);
  for (const { doc } of contentDocuments(document)) collectPageValues(doc, rows);
  const factsHash = document.data?.factsHash;
  if (factsHash !== undefined) rows.push(stableJson(["factsHash", factsHash]));
  return rows.sort();
}

export function authoringV3PageBaseline(document) {
  return pageAuthoringV3Values(document).length === 0 ? {} : { hasAuthoringV3Values: true };
}

function footerLinkPurposes(settings) {
  const grouped = (settings.linkColumns ?? []).flatMap(column => (column.groups ?? []).flatMap(group => group.links ?? []));
  const links = [...grouped, ...(settings.bottomLinks ?? []), settings.asideCta];
  return links.filter(link => isLegalPurposeReference(link?.externalUrl))
    .map(link => stableJson([link.id, link.externalUrl]));
}

function footerInlinePurposes(settings) {
  return ["asideHeadingContent", "asideBodyContent", "bottomContent"].flatMap(region => {
    const links = (settings[region]?.paragraphs ?? []).flatMap(paragraph => paragraph.runs.map(run => run.link));
    return links.filter(link => isLegalPurposeReference(link?.externalUrl))
      .map(link => stableJson([region, link.externalUrl]));
  });
}

export function footerAuthoringV3Values(settings = {}) {
  return [...footerLinkPurposes(settings), ...footerInlinePurposes(settings)].sort();
}

export function authoringV3FooterBaseline(settings) {
  return footerAuthoringV3Values(settings).length === 0 ? {} : { hasAuthoringV3Values: true };
}

function reusableValues(blocks) {
  return (blocks ?? []).flatMap(block => {
    const { key, cta, form, section } = block;
    if (section !== undefined) return [stableJson([key, block])];
    const { width, ...values } = form === undefined ? panelValues("cta", cta?.data) : panelValues("form", form);
    const rows = hasValues(values) ? [stableJson([key, form?.formId, values])] : [];
    // A reusable width belongs to the placement key even when its target form changes.
    if (width !== undefined) rows.push(stableJson([key, { width }]));
    return rows;
  }).sort();
}

function articleEndValues(settings, blocks) {
  const nonCtaKeys = new Set((blocks ?? []).filter(block => block.cta === undefined).map(block => block.key));
  return {
    default: nonCtaKeys.has(settings?.defaultCtaKey) ? [settings.defaultCtaKey, settings.defaultBand] : undefined,
    rules: (settings?.rules ?? []).filter(rule => nonCtaKeys.has(rule.ctaKey)),
  };
}

function formBorderChanged(settings, current) {
  const operation = settings.find(({ setting }) => setting === "formBoxBorderColor");
  return operation !== undefined && operation.value !== (current.sitePublishingPreferences?.formBoxBorderColor ?? "");
}

export function formWidthChanged(settings, current) {
  const operation = settings.find(({ setting }) => setting === "formBoxWidth");
  return operation !== undefined && operation.value !== normalizeFormWidth(current.sitePublishingPreferences?.formBoxWidth);
}

export function surfaceStylesChanged(settings, current) {
  const operation = settings.find(({ setting }) => setting === "surfaceStyles");
  return operation !== undefined && operation.value !== (current.styleSettings?.surfaceStyles ?? "");
}

export function presentationAuthoringV3Field(settings, current, { reusableBlocks, previousBlocks, articleEnd, previousArticleEnd }) {
  if (surfaceStylesChanged(settings, current)) return "surfaceStyles";
  if (formWidthChanged(settings, current)) return "formBoxWidth";
  if (formBorderChanged(settings, current)) return "formBoxBorderColor";
  if (reusableBlocks !== undefined && stableJson(reusableValues(reusableBlocks)) !== stableJson(reusableValues(previousBlocks))) {
    return "settings/reusable-blocks.json";
  }
  if (articleEnd !== undefined && stableJson(articleEndValues(articleEnd, reusableBlocks ?? previousBlocks))
    !== stableJson(articleEndValues(previousArticleEnd, previousBlocks))) return "settings/article-end.json";
  return undefined;
}

function presentationCarriesV3Values(settings, reusableBlocks) {
  return settings.some(({ setting }) => setting === "formBoxWidth" || setting === "surfaceStyles")
    || (reusableBlocks ?? []).some(({ form, section }) => isFormWidth(form?.width) || hasPlacedFormWidth(section?.data) || surfacePlacementChoices([section?.data]).length > 0);
}

export function presentationAuthoringV3Routing(settings, current, definitions, { replayable, pending }) {
  const authoringV3Field = presentationAuthoringV3Field(settings, current, definitions);
  const replayV3 = replayable && pending?.authoringV3 === true;
  return {
    authoringV3Field,
    authoringV3: authoringV3Field !== undefined || replayV3 || presentationCarriesV3Values(settings, definitions.reusableBlocks),
  };
}

export async function preflightFooterAuthoringV3(client, siteId, { proposed, current, footer, field }) {
  const purposes = footerAuthoringV3Values(proposed);
  if (purposes.length === 0 && footer?.hasAuthoringV3Values !== true) return false;
  const previous = typeof current === "function" ? await current() : current;
  if (stableJson(footerAuthoringV3Values(previous)) === stableJson(purposes)) return false;
  await requireAuthoringV3Writes(client, siteId, field);
  return true;
}

function confirmAuthoringV3Writes(capabilities, field) {
  if (capabilities?.authoringV3WritesEnabled !== true) {
    throw new SiteAuthoringError("authoring.v3_writes_unavailable",
      `This site is not ready to save the new authoring values in '${field}'. Retry after its publishing update finishes.`, { field });
  }
}

export async function requireAuthoringV3Writes(client, siteId, field) {
  let capabilities;
  try {
    capabilities = await getSiteAuthoringCapabilities(client, siteId);
  } catch (error) {
    // Older servers require a page-edit capability even for this design preflight.
    if (!(error instanceof ApiError) || error.capability?.permission !== "site.pages.edit_any") throw error;
  }
  confirmAuthoringV3Writes(capabilities, field);
}

async function comparePageValues(client, page, proposed, readFormIndex) {
  if (page.pageId === undefined) return proposed.length > 0;
  const stored = await getPage(client, page.pageId, page.storedStatus);
  const document = workspaceDocumentFromPage(stored, page.templateType);
  if (document === undefined || normalizePageBodyRevision(stored.bodyRevision) !== page.revision) {
    throw new SiteAuthoringError("pages.push_conflict",
      `Pull and reconcile '${page.file}' before changing its authoring values. The edit must use the body revision you saw.`,
      { field: page.file });
  }
  const previous = placesFormIds(document) ? withFormKeys(document, (await readFormIndex()).keyById) : document;
  return stableJson(pageAuthoringV3Values(previous)) !== stableJson(proposed);
}

export function hasRecordedAuthoringV3Values(baseline) {
  return baseline?.hasAuthoringV3Values === true;
}

export async function preflightPageAuthoringV3Writes(client, siteId, plan, manifest, readFormIndex, confirmedCapabilities) {
  const recorded = new Set(manifest.pages.filter(page => hasRecordedAuthoringV3Values(page?.baseline)).map(page => page.pageId));
  let request;
  const readCapabilities = () => confirmedCapabilities ?? (request ??= getSiteAuthoringCapabilities(client, siteId));
  for (const page of plan.planned.filter(page => !page.unchanged)) {
    const proposed = pageAuthoringV3Values(page.document);
    if (proposed.length === 0 && !recorded.has(page.pageId) && page.observedAuthoringV3Values !== true) continue;
    await collectProblems(plan.problems, { area: CHECK_AREA.pages, file: page.file }, async () => {
      const changed = await comparePageValues(client, page, proposed, readFormIndex);
      if (changed) confirmAuthoringV3Writes(await readCapabilities(), page.file);
      page.authoringV3 = changed || hasPlacedFormWidth(page.document) || surfacePlacementRows(page.document).length > 0;
    });
  }
}
