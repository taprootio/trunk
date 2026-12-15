import { preflightPageAuthoringV3Writes } from "./authoring-v3.js";
import { getSiteAuthoringCapabilities } from "./api.js";
import { SiteAuthoringError } from "./errors.js";
import { formPlacementContexts, formPresentationHash, withFormKeys } from "./form-references.js";
import { getSitePageBlockCatalog } from "./page-block-catalog.js";
import { CHECK_AREA, appendAll, collectProblems, problemsOf } from "./problems.js";
import { ApiError } from "./transport.js";
import { folderCardContext, workspaceDocumentFromPage } from "./typed-pages.js";
import { normalizePageBodyRevision, WORKSPACE_CONTENT_HASH } from "./workspace.js";

function formPresentationPullRequired(file) {
  return new SiteAuthoringError("pages.form_presentation_pull_required",
    `Pull and reconcile '${file}' before changing its form or surface presentation. The edit must use the body revision you saw.`,
    { field: file });
}

function formPresentationUnavailable(file) {
  return new SiteAuthoringError("pages.form_presentation_writes_unavailable",
    `This site is not ready to change form or surface presentation in '${file}'. Retry after its publishing update finishes.`,
    { field: file });
}

export async function formPresentationWriteIntent({ file, hash, target, baseline, observed, readEditablePage, readFormIndex }) {
  if (target === undefined) return hash === undefined ? undefined : { formPlacementPresentationEdit: true };
  const saved = typeof baseline?.formPresentationHash === "string" && WORKSPACE_CONTENT_HASH.test(baseline.formPresentationHash)
    ? baseline.formPresentationHash : undefined;
  const observedRevision = normalizePageBodyRevision(observed?.revision);
  if (observedRevision !== undefined && observedRevision === target.bodyRevision &&
    observed.formPresentationHash !== undefined) {
    if (hash === (observed.formPresentationHash ?? undefined)) return undefined;
    // When the workspace did not record the older copy, reconcile the exact
    // remote copy first so that an unrelated source edit cannot replace it.
    if (hash === saved || (saved === undefined && observed.formPresentationHash !== null)) {
      throw formPresentationPullRequired(file);
    }
    return { formPlacementPresentationEdit: true, expectedBodyRevision: observedRevision };
  }
  if (hash === saved) return undefined;
  const revision = normalizePageBodyRevision(baseline?.revision);
  if (revision === undefined || revision !== target.bodyRevision) throw formPresentationPullRequired(file);
  if (saved === undefined) {
    // An older baseline may lack the Form hash. Compare the exact saved body
    // so the author can keep a matching copy without marking an edit.
    if (readEditablePage === undefined) throw formPresentationPullRequired(file);
    const page = await readEditablePage(target);
    const stored = workspaceDocumentFromPage(page, target.templateType);
    if (normalizePageBodyRevision(page.bodyRevision) !== revision || stored === undefined) {
      throw formPresentationPullRequired(file);
    }
    if (formPresentationHash(stored) !== undefined) {
      if (readFormIndex !== undefined && formPresentationHash(withFormKeys(stored, (await readFormIndex()).keyById)) === hash) {
        return undefined;
      }
      throw formPresentationPullRequired(file);
    }
  }
  return { formPlacementPresentationEdit: true, expectedBodyRevision: revision };
}

export async function preflightFormPresentationWrites(client, siteId, plan, confirmedCapabilities) {
  const sending = plan.planned.filter((page) => !page.unchanged);
  const write = sending.find((page) => page.formPresentationWrite !== undefined);
  let capabilities;
  if (write !== undefined) {
    capabilities = await collectProblems(plan.problems, { area: CHECK_AREA.pages, file: write.file }, async () => {
      const current = confirmedCapabilities ?? await getSiteAuthoringCapabilities(client, siteId);
      if (current?.formPlacementPresentationWritesEnabled !== true) throw formPresentationUnavailable(write.file);
      return current;
    });
    if (capabilities === undefined) return undefined;
  }

  const named = sending.filter((page) => page.formPresentationHash !== undefined)
    .map((page) => ({ file: page.file, contexts: formPlacementContexts(page.document) }))
    .filter((page) => page.contexts.length > 0);
  if (named.length === 0) return capabilities;
  const catalog = await collectProblems(plan.problems, { area: CHECK_AREA.pages, file: named[0].file }, () =>
    getSitePageBlockCatalog(client, siteId));
  if (catalog?.formPlacementContextNames === undefined) return capabilities;

  // A plan sends pages before its theme step. A valid workspace context must
  // also be in both saved draft themes before the site will accept a page.
  const saved = new Set(catalog.formPlacementContextNames);
  for (const { file, contexts } of named) {
    for (const context of contexts) {
      if (saved.has(context)) continue;
      const refusal = new SiteAuthoringError("pages.form_context_not_saved",
        `Form theme context '${context}' in '${file}' is missing from one or both saved draft themes. `
          + "Run 'taproot-site theme push' to save the context before pushing pages, then plan or try the push again.",
        { field: "context" });
      appendAll(plan.problems, problemsOf(refusal, { area: CHECK_AREA.pages, file }));
    }
  }
  return capabilities;
}

export async function preflightPagePresentationWrites(client, siteId, plan, manifest, readFormIndex, confirmedCapabilities) {
  const formCapabilities = await preflightFormPresentationWrites(client, siteId, plan, confirmedCapabilities);
  await preflightPageAuthoringV3Writes(client, siteId, plan, manifest, readFormIndex, formCapabilities ?? confirmedCapabilities);
  return formCapabilities;
}

/**
 * A folder that would send a card context must find it in both saved draft themes. A plan sends pages before its
 * theme step, so a context added only to the workspace theme would be refused by the site after earlier pages were
 * written (TR01474). The same catalog names the saved contexts the form preflight reads.
 */
export async function preflightFolderCardContexts(client, siteId, plan) {
  const named = plan.planned.filter((page) => !page.unchanged)
    .map((page) => ({ file: page.file, context: folderCardContext(page.document) }))
    .filter((page) => page.context !== "");
  if (named.length === 0) return;
  const catalog = await collectProblems(plan.problems, { area: CHECK_AREA.pages, file: named[0].file }, () =>
    getSitePageBlockCatalog(client, siteId));
  // An older Taproot reports no names, and the server's own refusal still guards the write.
  if (catalog?.formPlacementContextNames === undefined) return;
  const saved = new Set(catalog.formPlacementContextNames);
  for (const { file, context } of named) {
    if (saved.has(context)) continue;
    const refusal = new SiteAuthoringError("settings.context_unknown",
      `'${file}' names card colors '${context}', which one or both saved draft themes do not declare. `
        + "Run 'taproot-site theme push' to save the context before pushing pages, then plan or try the push again.",
      { field: file });
    appendAll(plan.problems, problemsOf(refusal, { area: CHECK_AREA.pages, file }));
  }
}

export function translateFormPresentationRefusal(error, page) {
  if (!(error instanceof ApiError)) return error;
  if (page.formPresentationWrite === undefined) {
    return error.hasField("FormPlacement") ? formPresentationPullRequired(page.file) : error;
  }
  if (error.hasField("ExpectedBodyRevision")) return formPresentationPullRequired(page.file);
  if (error.hasField("FormPlacement")) return formPresentationUnavailable(page.file);
  return error;
}
