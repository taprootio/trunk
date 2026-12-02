import { getSiteAuthoringCapabilities } from "./api.js";
import { SiteAuthoringError } from "./errors.js";
import { CHECK_AREA, collectProblems } from "./problems.js";
import { ApiError } from "./transport.js";
import { documentTemplate, supportsArticleEnd } from "./typed-pages.js";

function articleEndConflict(file) {
  return new SiteAuthoringError(
    "pages.push_conflict",
    `The article-end preference in '${file}' differs from the site. Pull and reconcile the page before changing it.`,
    { field: "articleEnd" },
  );
}

function articleEndUnavailable() {
  return new SiteAuthoringError(
    "pages.article_end_unsupported",
    "This site does not support writing the article-end preference. Use an updated Standard site.",
    { field: "articleEnd" },
  );
}

export function articleEndWriteIntent({ file, document, target, baseline, observed }) {
  if (!supportsArticleEnd(documentTemplate(document))) return undefined;
  const articleEnd = document.articleEnd !== false;
  if (target === undefined) return articleEnd ? undefined : { articleEnd };
  if (target.articleEnd === undefined) {
    if (!articleEnd || baseline?.articleEnd === false || observed?.articleEnd === false) throw articleEndUnavailable();
    return undefined;
  }
  if (target.articleEnd === articleEnd) return undefined;

  const seen = observed?.revision === target.bodyRevision && observed?.articleEnd !== undefined ? observed : baseline;
  if (target.bodyRevision === undefined || seen?.revision !== target.bodyRevision || seen?.articleEnd !== target.articleEnd) {
    throw articleEndConflict(file);
  }
  return { articleEnd, expectedBodyRevision: target.bodyRevision };
}

export async function preflightArticleEndWrites(client, siteId, plan, confirmedCapabilities) {
  const write = plan.planned.find((page) => page.articleEndWrite !== undefined);
  if (write === undefined) return undefined;
  return await collectProblems(plan.problems, { area: CHECK_AREA.pages, file: write.file }, async () => {
    const capabilities = confirmedCapabilities ?? await getSiteAuthoringCapabilities(client, siteId);
    if (capabilities?.articleEndOptOutWritesEnabled !== true) throw articleEndUnavailable();
    return capabilities;
  });
}

export function translateArticleEndRefusal(error, page) {
  if (page.articleEndWrite === undefined || !(error instanceof ApiError)) return error;
  if (error.hasField("SuppressArticleEnd")) return articleEndUnavailable();
  if (error.hasField("ExpectedBodyRevision")) return articleEndConflict(page.file);
  return error;
}

/** A concurrent preference returned by an ordinary write is not a reconciliation. */
export function articleEndBaselineAfterWrite(previous, page, summary) {
  const matched = summary.articleEnd === undefined || summary.articleEnd === (page.document.articleEnd !== false);
  const articleEnd = matched ? summary.articleEnd ?? previous?.articleEnd : previous?.articleEnd;
  const revision = matched ? summary.bodyRevision : previous?.revision;
  return {
    ...(articleEnd === undefined ? {} : { articleEnd }),
    ...(revision === undefined ? {} : { revision }),
  };
}
