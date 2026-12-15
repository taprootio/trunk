import { surfacePlacementChoices } from "./_shared/surface-styles.js";
import { isCompactFormEligible } from "./_shared/field-validation.js";
import { stableJson } from "./footer-draft-hash.js";
import { isFormWidth, readFormPlacementPresentation } from "./_shared/form-placement-presentation.js";
import { recordedForm } from "./forms-workspace.js";
import { listSiteForms } from "./forms-api.js";
import { contentDocuments, parseComponentData } from "./typed-pages.js";
import { workspaceContentHash } from "./workspace.js";

/**
 * Where the workspace and the site spell a placed form differently (TR01216).
 *
 * A workspace names a form by its key, as `forms/<key>.json` and the Markdown
 * `form` fence do, so the same workspace can be pushed to a fresh site whose
 * ids all differ. A page stored on the site names the form by its id. `pages
 * push` turns keys into ids on the way out and `pages pull` turns ids back
 * into keys, the way a form's `page_path` and `page_resource_id` already
 * translate. The translation is block-scoped: a `formKey` anywhere but a `form`
 * component block is author prose.
 */

const FORM_COMPONENT = "form";

/** Each `form` component block in the document's content documents, with its parsed data. */
function formBlocks(document_) {
  const found = [];
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (value !== null && typeof value === "object") {
      if (value.type === "componentBlock" && value.attrs?.componentType === FORM_COMPONENT) {
        const data = typeof value.attrs.componentData === "string"
          ? parseComponentData(value.attrs.componentData)
          : value.attrs.componentData;
        if (data !== null && typeof data === "object" && !Array.isArray(data)) found.push({ attrs: value.attrs, data });
        return;
      }
      Object.values(value).forEach(visit);
    }
  };
  for (const { doc } of contentDocuments(document_)) visit(doc);
  return found;
}

export function hasPlacedFormWidth(document_) {
  return formBlocks(document_).some(({ data }) => isFormWidth(data.width));
}

export function surfacePlacementRows(document_) {
  return surfacePlacementChoices(contentDocuments(document_).map(({ doc }) => doc));
}

/** Form and surface choices share the same revision fence, independent of block order. */
export function formPresentationHash(document_) {
  const rows = surfacePlacementRows(document_);
  for (const { data } of formBlocks(document_)) {
    const presentation = readFormPlacementPresentation(data);
    if (typeof data.reusableKey === "string") {
      if (presentation.width !== undefined) rows.push(stableJson([["reusableKey", data.reusableKey], { width: presentation.width }]));
      continue;
    }
    const identity = data.formKey ?? data.formId;
    if (typeof identity === "string" && Object.keys(presentation).length > 0) rows.push(stableJson([identity, presentation]));
  }
  return rows.length === 0 ? undefined : workspaceContentHash(JSON.stringify(rows.sort()));
}

/** Contexts of direct Form placements, in their first document order. */
export function formPlacementContexts(document_) {
  const contexts = new Set();
  for (const { data } of formBlocks(document_)) {
    if (Object.hasOwn(data, "reusableKey")) continue;
    const { context } = readFormPlacementPresentation(data);
    if (context !== undefined) contexts.add(context);
  }
  return [...contexts];
}

/** The distinct form keys a workspace document places, in document order. */
export function placedFormKeys(document_) {
  const keys = [];
  for (const { data } of formBlocks(document_)) {
    if (typeof data.formKey === "string" && data.formKey !== "" && !keys.includes(data.formKey)) keys.push(data.formKey);
  }
  return keys;
}

/** Local definitions take precedence over version-matched catalog evidence. */
export function compactFormEvidence(manifest, localForms) {
  const definitions = new Map((localForms ?? []).map(({ key, document }) => [key, document.definition]));
  const forms = manifest?.pageBlockCatalog?.forms;
  const catalog = new Map((Array.isArray(forms) ? forms : []).map((row) => [row?.key, row]));
  return (key, matchingCatalogRow) => {
    if (definitions.has(key)) return { eligible: isCompactFormEligible(definitions.get(key)), source: "workspace" };
    // A reusable Form and its options come from the same draft catalog read.
    // Inline Form keys need the independent form version recorded at pull.
    const row = matchingCatalogRow ?? catalog.get(key);
    if (row?.archived !== false || typeof row.compactEligible !== "boolean") return undefined;
    if (matchingCatalogRow === undefined) {
      const baseline = recordedForm(manifest ?? {}, key);
      if (!baseline || row.version !== baseline.version || row.formId !== baseline.id) return undefined;
    }
    return { eligible: row.compactEligible, source: "catalog" };
  };
}

export function placedCompactFormKeys(document_) {
  return [...new Set(formBlocks(document_).filter(({ data }) => data.layout === "compact" &&
    typeof data.formKey === "string").map(({ data }) => data.formKey))];
}

/** Form ids in the stored body, before pull translates them to workspace keys. */
export function placedFormIds(document_) {
  return new Set(formBlocks(document_).map(({ data }) => data.formId).filter((id) => typeof id === "string"));
}

/** Whether a document read from the site places any form by id. */
export function placesFormIds(document_) {
  return placedFormIds(document_).size > 0;
}

/**
 * A copy of the document with every placed form named by id, for the wire. A key
 * the index does not know is left as it is: `placedFormProblems` has already
 * refused the push for it, so nothing sends it.
 */
export function withFormIds(document_, idByKey) {
  return translate(document_, (data) => {
    const id = typeof data.formKey === "string" ? idByKey.get(data.formKey) : undefined;
    if (id === undefined) return undefined;
    const { layout } = data;
    return { formId: id, ...(layout === undefined ? {} : { layout }), ...readFormPlacementPresentation(data) };
  });
}

/**
 * A copy of a document read from the site with every placed form named by key,
 * for the workspace. An id the site no longer has stays an id: pull must not hide
 * what the site holds, and a push of that file is refused until the author picks a form.
 */
export function withFormKeys(document_, keyById) {
  return translate(document_, (data) => {
    const key = typeof data.formId === "string" ? keyById.get(data.formId) : undefined;
    if (key === undefined) return undefined;
    const rest = { ...data };
    delete rest.formId;
    return { ...rest, formKey: key };
  });
}

function translate(document_, convert) {
  const copy = structuredClone(document_);
  for (const { attrs, data } of formBlocks(copy)) {
    const converted = convert(data);
    if (converted !== undefined) attrs.componentData = JSON.stringify(converted);
  }
  return copy;
}

export function liveFormIndexReader(client, siteId) {
  let index;
  return () => index ??= readFormIndex(client, siteId);
}

/** The site's forms by key and by id, archived ones marked. One request serves a whole push or pull. */
export async function readFormIndex(client, siteId, catalogForms) {
  const idByKey = new Map();
  const keyById = new Map();
  const archivedKeys = new Set();
  for (const form of catalogForms ?? await listSiteForms(client, siteId)) {
    const id = form.formId ?? form.id;
    keyById.set(id, form.key);
    if (form.archived) archivedKeys.add(form.key);
    else idByKey.set(form.key, id);
  }
  return { idByKey, keyById, archivedKeys };
}
