import { assessReusablePlacements, REUSABLE_CATALOG_UNAVAILABLE } from "./reusable-placements.js";
import { FREE_FORM_SECTION_REGISTRY, namedContext } from "./content/free-form-sections.js";
import { isPlainObject } from "./content/vocabulary.js";
import { SiteAuthoringError } from "./errors.js";
import { problemsOf } from "./problems.js";
import { contentDocuments } from "./typed-pages.js";
import { PAGE_SOURCE_EXTENSIONS, PAGES_DIRECTORY, retiredSourcesByFile, walkWorkspaceFiles } from "./workspace.js";
import {
  convertWorkspacePageSource,
  isRetiredGeneratedSource,
  readWorkspacePageSource,
  requireCompletePageMetadata,
  validateWorkspacePageDocument,
} from "./verbs/pages-push.js";

// The list a warning or the skipped report carries holds at most this many rows, whatever the true total.
export const MAXIMUM_LISTED_USES = 20;

const KIND_SECTION = "section";
const KIND_CTA = "cta";

/**
 * Counts which theme contexts a workspace uses (TR01419), one document at a time so a large workspace never holds
 * every converted document in memory. The header and footer name theirs in settings; sections and calls to action
 * name theirs inside page documents. Only the `contexts` names are counted, so a workspace of raw documents with
 * many arbitrary context strings cannot grow the map.
 *
 * Each section or call-to-action use also records where it is (TR01426): the page file, its kind, and its 1-based
 * ordinal among every section (or every call to action) of the page, in document order. Documents arrive in the
 * workspace page walk's order, so the first rows kept are the first in that order.
 */
export function createContextUsageCounter({ header, footerSettings, listingCardContext, contexts } = {}) {
  const usage = new Map();
  let documents = 0;
  const entry = (name) => {
    if (!contexts?.has(name)) return undefined;
    if (!usage.has(name)) usage.set(name, { header: false, footer: false, listingCards: false, sections: 0, ctas: 0, items: [], total: 0 });
    return usage.get(name);
  };
  if (typeof header?.context === "string" && header.context !== "") {
    const used = entry(header.context);
    if (used !== undefined) used.header = true;
  }
  if (footerSettings?.enabled === true && typeof footerSettings?.context === "string" && footerSettings.context !== "") {
    const used = entry(footerSettings.context);
    if (used !== undefined) used.footer = true;
  }
  if (typeof listingCardContext === "string" && listingCardContext !== "") {
    const used = entry(listingCardContext);
    if (used !== undefined) used.listingCards = true;
  }
  return {
    add(document, file) {
      // Tallied apart and merged at the end, so a walk that throws adds nothing.
      const found = [];
      // A typed page's documents are numbered as one sequence, in the order `contentDocuments` returns them.
      const ordinals = { [KIND_SECTION]: 0, [KIND_CTA]: 0 };
      for (const { doc } of contentDocuments(document)) {
        // An explicit stack: a raw document can nest deeper than the call stack allows.
        const pending = [doc];
        while (pending.length > 0) {
          const node = pending.pop();
          if (node === null || typeof node !== "object") continue;
          const kind = node.type === FREE_FORM_SECTION_REGISTRY.section.nodeType
            ? KIND_SECTION
            : node.type === "componentBlock" && node.attrs?.componentType === "cta"
            ? KIND_CTA
            : undefined;
          if (kind !== undefined) ordinals[kind] += 1;
          const named = kind === undefined ? undefined : namedContext(node);
          if (named?.context) found.push({ name: named.context, kind, position: ordinals[kind] });
          // The stack is last in, first out, so children go in reversed to be visited in order. A loop, not a
          // spread: a very wide array would overflow the call stack as arguments.
          if (Array.isArray(node.content)) {
            for (let index = node.content.length - 1; index >= 0; index -= 1) pending.push(node.content[index]);
          }
        }
      }
      documents += 1;
      for (const { name, kind, position } of found) {
        const used = entry(name);
        if (used === undefined) continue;
        used[kind === KIND_SECTION ? "sections" : "ctas"] += 1;
        used.total += 1;
        if (used.items.length < MAXIMUM_LISTED_USES) used.items.push({ file, kind, position });
      }
    },
    /** With no page documents the workspace says nothing about use, so callers make no claim. */
    result: () => documents === 0
      ? undefined
      : new Map([...usage].map(([name, { items, total, ...counts }]) => [
        name,
        { ...counts, usedIn: { items, total, truncated: total > items.length } },
      ])),
  };
}

/** The skipped pages as a bounded report with the true total, or nothing when none were skipped. */
function skippedReport(skipped) {
  if (skipped.length === 0) return undefined;
  return {
    items: skipped.slice(0, MAXIMUM_LISTED_USES).map(({ file, code }) => ({ file, code })),
    total: skipped.length,
    truncated: skipped.length > MAXIMUM_LISTED_USES,
  };
}

function contextSetting(settings, field, declaredContexts) {
  if (!isPlainObject(settings)) return null;
  const value = settings[field] === undefined ? "" : settings[field];
  return typeof value === "string" && (value === "" || declaredContexts.has(value)) ? value : null;
}

/** Read only the fields needed for usage so an unrelated invalid setting cannot hide a context. */
export function contextUsageSettings({ header, publishing }, declaredContexts) {
  const footer = publishing?.footerSettings;
  const footerContext = contextSetting(footer, "context", declaredContexts);
  const enabled = footer?.enabled === undefined ? false : footer.enabled;
  return {
    header: contextSetting(header, "context", declaredContexts),
    footer: footerContext === null || typeof enabled !== "boolean" ? null : enabled ? footerContext : "",
    listingCards: contextSetting(publishing, "listingCardContext", declaredContexts),
  };
}

/** Project the inventory for every selected context, including those with no uses or warnings. */
export function projectContextUsage({ scope, contexts, settings, usage, skipped, reason, settingsOnly = false }) {
  if (contexts.size === 0) return undefined;
  const available = scope === "workspace" && !settingsOnly && reason === undefined;
  const usedBySetting = (name, context) => name === null ? null : name === context;
  return {
    scope,
    status: !available ? "unavailable" : skipped === undefined ? "complete" : "partial",
    contexts: [...contexts].map((context) => {
      const used = usage?.get(context);
      return {
        context,
        usedBy: {
          header: usedBySetting(settings.header, context),
          footer: usedBySetting(settings.footer, context),
          listingCards: usedBySetting(settings.listingCards, context),
          sections: available ? used?.sections ?? 0 : null,
          ctas: available ? used?.ctas ?? 0 : null,
        },
      };
    }),
    omitted: 0,
    ...(reason === undefined ? {} : { reason }),
  };
}

/**
 * The one builder of the context usage every verb reports: the counts and positions, the pages that could not be
 * counted with their first problem code, and, when the page inventory itself could not be read, why (TR01426).
 * `pages` are `{ file, document }` rows already converted and checked; `skipped` are `{ file, code }` rows.
 */
export function buildContextUsage(
  { header, footerSettings, listingCardContext, contexts, pages = [], skipped = [], unavailable } = {},
) {
  const counter = createContextUsageCounter({ header, footerSettings, listingCardContext, contexts });
  for (const { file, document } of pages) counter.add(document, file);
  return { usage: counter.result(), skipped: skippedReport(skipped), ...(unavailable === undefined ? {} : { unavailable }) };
}

/** The code a page's refusal is listed under: the first problem's own, as `validate` reports it. */
export function firstProblemCode(error) {
  return error instanceof SiteAuthoringError ? problemsOf(error)[0].code : "site.failed";
}

/** Why the page inventory could not be read: the walk's error code and any path it names. */
function unavailableReason(error) {
  const known = error instanceof SiteAuthoringError;
  return {
    code: known ? error.code : "site.failed",
    ...(known && error.field !== undefined ? { field: error.field } : {}),
  };
}

/**
 * The usage for a pulled workspace read from disk. Pages come from the same bounded walk `validate` uses, with the
 * manifest supplying metadata, so a page added after pull still counts. A page counts only when it reads, converts
 * and passes the content check `validate` runs against `themeContexts` (the candidate theme's full shared context
 * list, never the file on disk); any other page is listed in `skipped` with its first problem code. A source the
 * manifest retired is not a page to count. When the walk itself fails, `unavailable` says why and nothing is claimed.
 */
export async function readWorkspaceContextUsage({
  workspaceDir,
  siteId,
  manifest,
  mediaManifest,
  header,
  footerSettings,
  listingCardContext,
  content,
  contexts,
  themeContexts,
  reusableDefinitions,
}) {
  const counter = createContextUsageCounter({ header, footerSettings, listingCardContext, contexts });
  const manifestByFile = new Map(
    (manifest?.pages ?? []).filter((entry) => typeof entry?.file === "string").map((entry) => [entry.file, entry]),
  );
  const retired = retiredSourcesByFile(manifest);
  let files;
  try {
    files = await walkWorkspaceFiles(workspaceDir, PAGES_DIRECTORY, PAGE_SOURCE_EXTENSIONS);
  } catch (error) {
    return { usage: undefined, skipped: undefined, unavailable: unavailableReason(error) };
  }
  const skipped = [];
  for (const file of files) {
    if (!manifestByFile.has(file) && retired.has(file)) continue;
    try {
      const source = requireCompletePageMetadata(
        await readWorkspacePageSource({ workspaceDir, file, manifestEntry: manifestByFile.get(file) }),
      );
      // A retired generated kind is no page to count (TR01308), as `validate` treats it; other kinds still refuse.
      if (isRetiredGeneratedSource(source)) continue;
      const document = await convertWorkspacePageSource({ source, mediaManifest, content });
      await validateWorkspacePageDocument({
        workspaceDir,
        siteId,
        file,
        document,
        content,
        getSharedThemeContexts: async () => themeContexts,
      });
      const evaluated = assessReusablePlacements([{ file, document }], {
        catalog: manifest?.pageBlockCatalog, workspaceDefinitions: reusableDefinitions,
      });
      const code = evaluated.problems[0]?.code
        ?? (evaluated.unavailableFiles.length > 0 ? REUSABLE_CATALOG_UNAVAILABLE : undefined);
      if (code === undefined) counter.add(evaluated.checkedPages[0].document, file);
      else skipped.push({ file, code });
    } catch (error) {
      skipped.push({ file, code: firstProblemCode(error) });
    }
  }
  return { usage: counter.result(), skipped: skippedReport(skipped) };
}
