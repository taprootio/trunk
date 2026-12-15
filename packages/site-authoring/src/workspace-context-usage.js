import { assessReusablePlacements, REUSABLE_CATALOG_UNAVAILABLE } from "./reusable-placements.js";
import { FREE_FORM_SECTION_REGISTRY, namedContext } from "./content/free-form-sections.js";
import { isPlainObject } from "./content/vocabulary.js";
import { SiteAuthoringError } from "./errors.js";
import { problemsOf } from "./problems.js";
import { capListedRows, MAXIMUM_LISTED_USES } from "./report-caps.js";
import { contentDocuments, folderCardContext, GENERATED_PAGE_KIND_FOLDER_INDEX } from "./typed-pages.js";
import {
  displayPagePath,
  PAGE_SOURCE_FORMAT_MARKDOWN,
  PAGE_SOURCE_EXTENSIONS,
  PAGES_DIRECTORY,
  readWorkspaceFile,
  retiredSourcesByFile,
  walkWorkspaceFiles,
  WORKSPACE_LIMITS,
} from "./workspace.js";
import {
  convertWorkspacePageSource,
  isRetiredGeneratedSource,
  readWorkspacePageSource,
  requireCompletePageMetadata,
  validateWorkspacePageDocument,
} from "./verbs/pages-push.js";

const STALE_CODES = new Set(["apply.plan_stale", "plan.workspace_changed"]);

// The place review surfaces: the publishing setting that names each one's context, and the usage flag it sets (TR01473).
const PLACE_SURFACES = Object.freeze([
  ["placeCardContext", "placeCard"],
  ["placeVerdictContext", "placeVerdict"],
  ["saveButtonContext", "saveButton"],
]);

const KIND_SECTION = "section";
const KIND_CTA = "cta";

function countFolderContext(document, entry) {
  const folderContext = folderCardContext(document);
  if (folderContext !== "") {
    const used = entry(folderContext);
    if (used !== undefined) used.folders += 1;
  }
}

/**
 * Counts which theme contexts a workspace uses (TR01419), one document at a time so a large workspace never holds
 * every converted document in memory. The header and footer name theirs in settings; sections and calls to action
 * name theirs inside page documents. Only the `contexts` names are counted, so a workspace of raw documents with
 * many arbitrary context strings cannot grow the map.
 *
 * Each section or call-to-action use also records where it is (TR01426): the page file, its kind, and its 1-based
 * ordinal among every section (or every call to action) of the page, in document order. Documents arrive in the
 * workspace page walk's order, so the first rows kept are the first in that order. The list holds at most
 * `MAXIMUM_LISTED_USES` rows whatever the true total, unless `complete` asks for every row (TR01477). A folder page
 * that names the context as its card colors is counted in `folders` (TR01474).
 */
export function createContextUsageCounter({
  header,
  footerSettings,
  listingCardContext,
  placeCardContext,
  placeVerdictContext,
  saveButtonContext,
  contexts,
  complete = false,
} = {}) {
  const limit = complete ? Infinity : MAXIMUM_LISTED_USES;
  const usage = new Map();
  let documents = 0;
  const entry = (name) => {
    if (!contexts?.has(name)) return undefined;
    if (!usage.has(name)) usage.set(name, { header: false, footer: false, listingCards: false, placeCard: false, placeVerdict: false, saveButton: false, folders: 0, sections: 0, ctas: 0, items: [], total: 0 });
    return usage.get(name);
  };
  const placeContexts = { placeCardContext, placeVerdictContext, saveButtonContext };
  const assigned = [
    ["header", header?.context],
    ["footer", footerSettings?.enabled === true ? footerSettings.context : undefined],
    ["listingCards", listingCardContext],
    ...PLACE_SURFACES.map(([setting, flag]) => [flag, placeContexts[setting]]),
  ];
  for (const [flag, name] of assigned) {
    if (typeof name !== "string" || name === "") continue;
    const used = entry(name);
    if (used !== undefined) used[flag] = true;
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
      countFolderContext(document, entry);
      for (const { name, kind, position } of found) {
        const used = entry(name);
        if (used === undefined) continue;
        used[kind === KIND_SECTION ? "sections" : "ctas"] += 1;
        used.total += 1;
        if (used.items.length < limit) used.items.push({ file, kind, position });
      }
    },
    /** With no page documents the workspace says nothing about use, so callers make no claim. */
    result: () => documents === 0
      ? undefined
      : new Map([...usage].map(([name, { items, total, ...counts }]) => [
        name,
        { ...counts, usedIn: capListedRows({ items, total }, limit) },
      ])),
  };
}

/** The skipped pages as a report with the true total, bounded unless `complete`, or nothing when none were skipped. */
function skippedReport(skipped, complete = false) {
  if (skipped.length === 0) return undefined;
  return capListedRows(
    { items: skipped.map(({ file, code }) => ({ file, code })), total: skipped.length },
    complete ? Infinity : MAXIMUM_LISTED_USES,
  );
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
    ...Object.fromEntries(PLACE_SURFACES.map(([setting, flag]) => [flag, contextSetting(publishing, setting, declaredContexts)])),
  };
}

function contextPageCounts(available, used) {
  return {
    folders: available ? used?.folders ?? 0 : null,
    sections: available ? used?.sections ?? 0 : null,
    ctas: available ? used?.ctas ?? 0 : null,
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
          placeCard: usedBySetting(settings.placeCard, context),
          placeVerdict: usedBySetting(settings.placeVerdict, context),
          saveButton: usedBySetting(settings.saveButton, context),
          ...contextPageCounts(available, used),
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
  {
    header,
    footerSettings,
    listingCardContext,
    placeCardContext,
    placeVerdictContext,
    saveButtonContext,
    contexts,
    pages = [],
    skipped = [],
    unavailable,
    complete = false,
  } = {},
) {
  const counter = createContextUsageCounter({
    header,
    footerSettings,
    listingCardContext,
    placeCardContext,
    placeVerdictContext,
    saveButtonContext,
    contexts,
    complete,
  });
  for (const { file, document } of pages) counter.add(document, file);
  return { usage: counter.result(), skipped: skippedReport(skipped, complete), ...(unavailable === undefined ? {} : { unavailable }) };
}

async function readFolderContext(workspaceDir, entry) {
  try {
    const parsed = JSON.parse((await readWorkspaceFile(workspaceDir, entry.file, WORKSPACE_LIMITS.documentBytes)).toString("utf8"));
    const context = typeof parsed?.data?.cardContext === "string" ? parsed.data.cardContext.trim() : "";
    return context === "" ? undefined : { path: displayPagePath(entry.path), file: entry.file, context };
  } catch (error) {
    // A moved workspace must stop the plan or apply that asked, not read as "no folder names a context".
    if (error instanceof SiteAuthoringError && STALE_CODES.has(error.code)) throw error;
  }
  return undefined;
}

/**
 * The folders this workspace gives card colors, with the page path of each (TR01474), read from the folder sources
 * the manifest tracks. The evidence for a refusal, so a source that cannot be read names nothing and never fails
 * the run that asked.
 */
export async function readWorkspaceFolderCardContexts(workspaceDir, manifest) {
  const folders = [];
  for (const entry of manifest?.pages ?? []) {
    if (entry?.generated?.kind !== GENERATED_PAGE_KIND_FOLDER_INDEX || typeof entry.file !== "string") continue;
    const folder = await readFolderContext(workspaceDir, entry);
    if (folder !== undefined) folders.push(folder);
  }
  return folders;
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

function countPageContexts({ counter, document, file, manifest, reusableDefinitions, skipped }) {
  const evaluated = assessReusablePlacements([{ file, document }], {
    catalog: manifest?.pageBlockCatalog, workspaceDefinitions: reusableDefinitions,
  });
  const code = evaluated.problems[0]?.code
    ?? (evaluated.unavailableFiles.length > 0 ? REUSABLE_CATALOG_UNAVAILABLE : undefined);
  if (code === undefined) counter.add(evaluated.checkedPages[0].document, file);
  else skipped.push({ file, code });
}

async function inspectPage({ source, mediaManifest, content, surfaces, contexts, themeContexts, ...options }) {
  // A fresh placement can exist before the first preset. Only ProseMirror can carry one directly.
  const placementsOnly = contexts.size === 0 && surfaces?.placementsOnly;
  if (placementsOnly && source.sourceFormat === PAGE_SOURCE_FORMAT_MARKDOWN) return;
  const document = await convertWorkspacePageSource({ source, mediaManifest, content });
  if (!placementsOnly) await validateWorkspacePageDocument({
    ...options, document, content, getSharedThemeContexts: async () => themeContexts,
  });
  surfaces?.inspect(document, source.file);
  if (contexts.size > 0) countPageContexts({ ...options, document });
}

/**
 * The usage for a pulled workspace read from disk. Pages come from the same bounded walk `validate` uses, with the
 * manifest supplying metadata, so a page added after pull still counts. A page counts only when it reads, converts
 * and passes the content check `validate` runs against `themeContexts` (the candidate theme's full shared context
 * list, never the file on disk); any other page is listed in `skipped` with its first problem code. A source the
 * manifest retired is not a page to count. When the walk itself fails, `unavailable` says why and nothing is claimed.
 * The lists are cut to `MAXIMUM_LISTED_USES` rows unless `complete` asks for every row (TR01477).
 */
export async function readWorkspaceContextUsage({
  workspaceDir,
  siteId,
  manifest,
  mediaManifest,
  header,
  footerSettings,
  listingCardContext,
  placeCardContext,
  placeVerdictContext,
  saveButtonContext,
  content,
  contexts,
  themeContexts,
  reusableDefinitions,
  surfaces,
  complete,
}) {
  const counter = createContextUsageCounter({
    header,
    footerSettings,
    listingCardContext,
    placeCardContext,
    placeVerdictContext,
    saveButtonContext,
    contexts,
    complete,
  });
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
      await inspectPage({
        workspaceDir, siteId, file, source, mediaManifest, content, themeContexts, contexts, surfaces,
        counter, manifest, reusableDefinitions, skipped,
      });
    } catch (error) {
      skipped.push({ file, code: firstProblemCode(error) });
    }
  }
  return { usage: counter.result(), skipped: skippedReport(skipped, complete) };
}
