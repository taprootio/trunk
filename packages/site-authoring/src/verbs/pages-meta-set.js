import {
  AUTHORS_FILE_NAME,
  authorConflictMessage,
  authorKnown,
  parseAuthorReference,
  readAuthorsDocument,
  requireAuthorReference,
} from "../authors-contract.js";
import { legalPageChangeSequence, pageChangeSequence, VERB_PAGES_META_SET } from "../constants.js";
import { SiteAuthoringError } from "../errors.js";
import {
  descriptionWarnings,
  PAGE_AUTHOR_UNVERIFIED,
  PAGE_DISPLAY_AUTHOR_UNVERIFIED,
  requireDescriptionLength,
} from "../page-metadata.js";
import { openAnonymousSession, successResult } from "../session.js";
import { requireDeclaredCardContext } from "../theme-validation.js";
import {
  documentTemplate,
  GENERATED_PAGE_KIND_FOLDER_INDEX,
  isFreeFormTemplateType,
  isGeneratedTemplateType,
  isLegalTemplateType,
  PAGE_TEMPLATES,
  declaredPublishAt,
  requireDisplayAuthor,
  requireShareImageId,
  sentDisplayAuthor,
  TEMPLATE_GENERATED,
  typedDocumentFromJson,
} from "../typed-pages.js";
import {
  displayPagePath,
  isDiscoverablePageSource,
  normalizePagePath,
  pageSourceFormat,
  PAGE_SOURCE_FORMAT_MARKDOWN,
  PAGE_SOURCE_FORMAT_PROSEMIRROR,
  PAGE_WORKSPACE_MODE_EDITABLE,
  readManifest,
  readWorkspaceFile,
  readWorkspaceJson,
  workspaceFileExists,
  WORKSPACE_LIMITS,
  writeManifest,
  writeWorkspaceJson,
} from "../workspace.js";
import { readSharedThemeContexts } from "./pages-push.js";

/**
 * `pages meta set` — the supported way to change a .pm.json page's title,
 * description or author, which live in the workspace manifest rather than the
 * file (TR01194, TR01196). It edits the workspace only; `pages push` sends the
 * change, since the page's content key covers all three. A free-form page's display author and Person setting
 * (`--display-author`, `--structured-data-person`) live there too, as it has no typed document to hold them
 * (TR01465). For a new typed page, the display author instead goes in the source that will be pushed.
 *
 * The author is the one field that can only be filled, never changed: pages are
 * authorless by default and an author already on the page is never replaced.
 *
 * A generated page keeps its own title and description in its source document
 * (`data.customTitle`, `data.customDescription`), because the manifest holds the
 * ones the site reports; an empty value there means "use the generated default"
 * (TR01195).
 */
export async function pagesMetaSet(invocation) {
  const { config, onProgress } = await openAnonymousSession({ ...invocation, client: null });
  if (config === undefined) {
    throw new SiteAuthoringError(
      "config.not_found",
      "No taproot-site.json was found. pages meta set edits the workspace it names.",
    );
  }
  // The parser refuses this too; a handler called directly must not report
  // "nothing changed" for a request that asked for nothing.
  if (
    [invocation.metaTitle, invocation.metaDescription, invocation.metaAuthor, invocation.metaDisplayAuthor,
      invocation.metaStructuredDataPerson, invocation.metaCardContext, invocation.metaPublishAt,
      invocation.metaShareImage].every(value => value === undefined)
  ) {
    throw new SiteAuthoringError(
      "pages.meta_nothing_to_set",
      "Name what to set: --title, --description, --author, --display-author, --structured-data-person, "
        + "--card-context, --publish-at, --share-image, or any of them.",
      { exitCode: 2 },
    );
  }
  // Surrounding whitespace is never meant; the site would keep it otherwise.
  const title = invocation.metaTitle?.trim();
  const description = invocation.metaDescription?.trim();
  // An empty --author clears one that was never sent; any other value is a reference.
  const clearAuthor = invocation.metaAuthor === "";
  const author = invocation.metaAuthor === undefined || clearAuthor
    ? undefined
    : requireAuthorReference(invocation.metaAuthor, "author");
  // An explicit empty --display-author asks the site to use the default (TR01490).
  const displayAuthor = invocation.metaDisplayAuthor === undefined
    ? undefined
    : requireDisplayAuthor(invocation.metaDisplayAuthor, "--display-author");
  const structuredDataPerson = invocation.metaStructuredDataPerson;
  const shareImageId = requireShareImageId(invocation.metaShareImage, "--share-image");
  const publishAt = declaredPublishAt(invocation.metaPublishAt, "--publish-at");
  // An empty --card-context clears a folder's card colors so its pages inherit (TR01474).
  const cardContext = invocation.metaCardContext?.trim();
  const requested = normalizePagePath(invocation.metaPagePath);
  if (requested === undefined) {
    throw new SiteAuthoringError("pages.meta_path_invalid", "The page path is not usable.", {
      field: "pagePath",
      exitCode: 2,
    });
  }
  const manifest = await readManifest(config.workspaceDir, config.siteId);
  const entry = manifest.pages.find((candidate) => normalizePagePath(candidate?.path) === requested);
  const shown = displayPagePath(requested);
  if (entry === undefined) {
    throw new SiteAuthoringError(
      "pages.meta_page_unknown",
      `No page this workspace tracks is at '${shown}'. Run 'taproot-site pull' if it was created elsewhere.`,
      { field: shown },
    );
  }
  const pending = entry.pageId === undefined && entry.resourceId === undefined && entry.baseline === undefined;
  requireEditablePage(entry, pending, shown);
  const sourceFormat = pageSourceFormat(entry.file);
  const pendingSource = await readPendingSource(config, entry, pending, sourceFormat);
  const templateType = pendingSource === undefined ? entry.templateType : pendingTemplateType(entry, pendingSource, shown);
  const freeForm = isFreeFormTemplateType(templateType);
  const typedDisplayAuthor = supportsPendingDisplayAuthor(pendingSource, templateType);

  requireFreeFormShareImage(shareImageId, freeForm, entry, shown);
  requireSupportedPersonSettings({ publishAt, displayAuthor, structuredDataPerson, freeForm, typedDisplayAuthor, templateType, entry, shown });
  // Only a folder page carries card colors, and the folder check on its source is in setGeneratedMetadata.
  if (cardContext !== undefined && !isGeneratedTemplateType(templateType)) {
    throw new SiteAuthoringError(
      "pages.meta_page_readonly",
      `'${shown}' is not a folder page, so --card-context does not apply. Only a folder names the card colors of `
        + "the pages listed under it.",
      { field: shown },
    );
  }
  if (entry.sourceFormat === PAGE_SOURCE_FORMAT_MARKDOWN || sourceFormat === PAGE_SOURCE_FORMAT_MARKDOWN) {
    throw new SiteAuthoringError(
      "pages.meta_markdown",
      `'${shown}' is authored in ${entry.file}, whose front matter holds its title, description, author, displayAuthor, `
        + "publishAt, structuredDataPerson and shareImage; edit them there.",
      { field: shown },
    );
  }
  // The manifest entry outlives a deleted source, and pull re-creates the file
  // from the site, which would silently drop an edit made here.
  if (pendingSource === undefined &&
      (typeof entry.file !== "string" || !await workspaceFileExists(config.workspaceDir, entry.file))) {
    throw new SiteAuthoringError(
      "pages.meta_source_missing",
      `'${shown}' has no source file in this workspace. Run 'taproot-site pull' to restore it first.`,
      { field: shown },
    );
  }
  // Taproot stores and renders no description for a legal page, so one would be dropped without a word (TR01433).
  if (description !== undefined && description !== "" && isLegalTemplateType(templateType)) {
    throw new SiteAuthoringError(
      "pages.legal_description_unsupported",
      `'${shown}' is a legal page, which carries no description: Taproot drops it on save and renders none, and `
        + "the description checks skip legal pages.",
      { field: "description", exitCode: 2 },
    );
  }
  if (description !== undefined) requireDescriptionLength(description);
  // A generated page's custom title and description are in its source, where
  // pull already protects an edit like any other.
  if (isGeneratedTemplateType(templateType)) {
    if (pending) {
      throw new SiteAuthoringError(
        "pages.meta_page_readonly",
        `'${shown}' is generated by Taproot. Run 'taproot-site pull' before editing the generated page.`,
        { field: shown },
      );
    }
    if (author !== undefined || clearAuthor) {
      throw new SiteAuthoringError(
        "pages.meta_author_generated",
        `'${shown}' is a page Taproot generates, so it has no author to set.`,
        { field: shown },
      );
    }
    return await setGeneratedMetadata({ invocation, config, entry, shown, onProgress, cardContext });
  }
  // pull tells a metadata edit from the site's values by the content key the
  // last pull or push recorded. Without one the edit could not be protected,
  // and the next pull would quietly overwrite it.
  if (!pending && (typeof entry.baseline?.sourceHash !== "string" || typeof entry.baseline?.contentKey !== "string")) {
    throw new SiteAuthoringError(
      "pages.meta_unreconciled",
      `'${shown}' has not been reconciled with the site yet, so an edit here could be lost to the next pull. Run `
        + "'taproot-site pull' (or push the page) first.",
      { field: shown },
    );
  }
  if (pending && pendingSource === undefined) {
    throw new SiteAuthoringError(
      "pages.meta_page_readonly",
      `'${shown}' needs a tracked .pm.json source under pages/ before it can be edited here.`,
      { field: shown },
    );
  }
  if (title === "") {
    throw new SiteAuthoringError(
      "pages.meta_title_empty",
      `'${shown}' needs a title. Only a generated page can clear its title, to use the default one.`,
      { field: "title", exitCode: 2 },
    );
  }

  let unverifiedAuthor = false;
  if (clearAuthor) requireClearableAuthor({ entry, shown });
  else if (author !== undefined) {
    unverifiedAuthor = await requireAssignableAuthor({ config, entry, shown, author });
    if (unverifiedAuthor) {
      onProgress(
        `Warning: '${author}' is not in ${AUTHORS_FILE_NAME}; it may have been added since. 'taproot-site authors list' `
          + "refreshes it, and 'pages push' checks the name against the site before sending.",
      );
    }
  }

  // Like the author, a handle the site does not hold and authors.json lacks is only warned about offline.
  let unverifiedDisplayAuthor = false;
  if (displayAuthor !== undefined && displayAuthor !== "" && displayAuthor !== entry.baseline?.displayAuthor) {
    unverifiedDisplayAuthor = authorKnown(await readRecordedAuthors(config), displayAuthor) === false;
    if (unverifiedDisplayAuthor) {
      onProgress(
        `Warning: '${displayAuthor}' is not in ${AUTHORS_FILE_NAME}; it may have been added since. 'taproot-site `
          + "authors list' refreshes it, and 'pages push' checks the name against the site before sending.",
      );
    }
  }

  // `approve` refuses a legal page, so its sequence ends in the app.
  const nextStep = isLegalTemplateType(templateType) ? legalPageChangeSequence(shown) : pageChangeSequence(shown);
  const { next, sourceChanged, manifestChanged } = metadataChanges({
    entry, pendingSource, typedDisplayAuthor, title, description, author, clearAuthor, displayAuthor,
    structuredDataPerson, publishAt, shareImageId,
  });
  await writeMetadataChanges({
    config, entry, manifest, next, sourceChanged, manifestChanged, typedDisplayAuthor, pendingSource,
  });
  const changed = sourceChanged || manifestChanged;
  if (changed) {
    onProgress(`Set the ${describeFields(invocation)} of '${shown}'. Next: ${nextStep}.`);
  } else {
    onProgress(`'${shown}' already has that ${describeFields(invocation)}; nothing changed.`);
  }
  return successResult(VERB_PAGES_META_SET, config.siteId, {
    page: {
      path: shown,
      file: entry.file,
      title: next.title,
      description: next.description,
      ...(next.author === "" ? {} : { author: next.author }),
      ...(next.displayAuthor === undefined ? {} : { displayAuthor: next.displayAuthor }),
      ...(next.structuredDataPerson === undefined ? {} : { structuredDataPerson: next.structuredDataPerson }),
      ...(next.publishAt === undefined ? {} : { publishAt: next.publishAt }),
      ...shareImageMember(next),
    },
    changed,
    ...descriptionWarnings([{ file: entry.file, pagePath: entry.path, description: next.description }], onProgress),
    ...(unverifiedAuthor || unverifiedDisplayAuthor
      ? {
        authorWarnings: {
          total: Number(unverifiedAuthor) + Number(unverifiedDisplayAuthor),
          items: [
            ...(unverifiedAuthor
              ? [{ code: PAGE_AUTHOR_UNVERIFIED, file: entry.file, path: shown, author: next.author }]
              : []),
            ...(unverifiedDisplayAuthor
              ? [{ code: PAGE_DISPLAY_AUTHOR_UNVERIFIED, file: entry.file, path: shown, author: next.displayAuthor }]
              : []),
          ],
        },
      }
      : {}),
    ...(changed ? { nextStep } : {}),
  });
}

function requireEditablePage(entry, pending, shown) {
  if (entry.workspaceMode === PAGE_WORKSPACE_MODE_EDITABLE || (pending && entry.workspaceMode === undefined)) return;
  const nextStep = entry.workspaceMode === undefined
    ? "Save a copy of any local edits, then run 'taproot-site pull' to refresh the workspace manifest."
    : undefined;
  throw new SiteAuthoringError(
    "pages.meta_page_readonly",
    `'${shown}' is not an editable page in this workspace, so its title, description and author cannot be set here.`
      + (nextStep ? ` ${nextStep}` : ""),
    { field: shown, nextStep },
  );
}

async function readPendingSource(config, entry, pending, sourceFormat) {
  if (!pending || sourceFormat !== PAGE_SOURCE_FORMAT_PROSEMIRROR ||
      entry.sourceFormat === PAGE_SOURCE_FORMAT_MARKDOWN || !isDiscoverablePageSource(entry.file) ||
      !await workspaceFileExists(config.workspaceDir, entry.file)) return undefined;

  return await readWorkspaceJson(config.workspaceDir, entry.file, WORKSPACE_LIMITS.documentBytes);
}

function supportsPendingDisplayAuthor(source, templateType) {
  return source !== undefined && !isFreeFormTemplateType(templateType) && sentDisplayAuthor(templateType);
}

function requireSupportedPersonSettings({ publishAt, displayAuthor, structuredDataPerson, freeForm, typedDisplayAuthor, templateType, entry, shown }) {
  // Keep the source guidance for existing typed and Markdown pages.
  const typedSourceValue = (displayAuthor !== undefined || publishAt !== undefined) && !typedDisplayAuthor;
  if ((typedSourceValue || structuredDataPerson !== undefined) && !freeForm) {
    const flags = givenFlags({
      "--display-author": displayAuthor, "--structured-data-person": structuredDataPerson, "--publish-at": publishAt,
    });
    const takesNone = isGeneratedTemplateType(templateType) || isLegalTemplateType(templateType);
    throw new SiteAuthoringError(
      "pages.meta_free_form_only",
      takesNone
        ? `'${shown}' is a ${isLegalTemplateType(templateType) ? "legal" : "generated"} page, which takes no `
          + `display author, publish time or Person setting, so ${flags} does not apply.`
        : `${flags} sets a free-form page's value in the manifest. '${shown}' keeps its display author, publish time `
          + `and Person setting in its source, ${entry.file}; edit them there.`,
      { field: shown },
    );
  }
}

const shareImageMember = ({ shareImageId }) => shareImageId === undefined ? {} : { shareImageId };

function requireFreeFormShareImage(shareImageId, freeForm, entry, shown) {
  if (shareImageId === undefined || freeForm) return;
  throw new SiteAuthoringError(
    "pages.meta_free_form_only",
    `--share-image sets a free-form page's share image in the manifest. '${shown}' keeps it in its source, `
      + `${entry.file}; edit ${entry.file.endsWith(".md") ? "shareImage" : "shareImageId"} there.`,
    { field: shown },
  );
}

function givenFlags(values) {
  return Object.entries(values).filter(([, value]) => value !== undefined).map(([flag]) => flag).join(" and ");
}

function metadataChanges({
  entry, pendingSource, typedDisplayAuthor, title, description, author, clearAuthor, displayAuthor, structuredDataPerson,
  publishAt, shareImageId,
}) {
  // A new typed draft keeps these two in its source; every other page keeps them in the manifest entry.
  const prior = typedDisplayAuthor ? pendingSource : entry;
  const nextAuthor = clearAuthor ? "" : author;
  const next = {
    title: title ?? entry.title,
    description: description ?? entry.description ?? "",
    author: nextAuthor ?? entry.author ?? "",
    ...sourceValues(prior, { displayAuthor, publishAt }),
    structuredDataPerson: structuredDataPerson ?? entry.structuredDataPerson,
    shareImageId: shareImageId ?? entry.shareImageId,
  };
  const manifestChanged = manifestMetadataChanged(entry, next, typedDisplayAuthor);
  return { next, sourceChanged: typedSourceChanged(prior, next, typedDisplayAuthor), manifestChanged };
}

function sourceValues(prior, { displayAuthor, publishAt }) {
  return { displayAuthor: displayAuthor ?? prior.displayAuthor, publishAt: publishAt ?? prior.publishAt };
}

function typedSourceChanged(prior, next, typedDisplayAuthor) {
  return typedDisplayAuthor && (next.displayAuthor !== prior.displayAuthor || next.publishAt !== prior.publishAt);
}

function manifestMetadataChanged(entry, next, typedDisplayAuthor) {
  return next.title !== entry.title
    || next.description !== (entry.description ?? "")
    || next.author !== (entry.author ?? "")
    || (!typedDisplayAuthor && (next.displayAuthor !== entry.displayAuthor || next.publishAt !== entry.publishAt))
    || next.structuredDataPerson !== entry.structuredDataPerson
    || next.shareImageId !== entry.shareImageId;
}

async function writeMetadataChanges({ config, entry, manifest, next, sourceChanged, manifestChanged, typedDisplayAuthor, pendingSource }) {
  if (sourceChanged) {
    const nextSource = typedDocumentFromJson(
      { ...pendingSource, displayAuthor: next.displayAuthor, publishAt: next.publishAt }, entry.file,
    );
    await writeWorkspaceJson(config.workspaceDir, entry.file, nextSource);
  }
  if (!manifestChanged) return;
  applyManifestMetadata(entry, next, typedDisplayAuthor);
  try {
    await writeManifest(config.workspaceDir, manifest);
  } catch (error) {
    if (sourceChanged && error instanceof SiteAuthoringError) throw error.withCompletedWrites([entry.file]);
    throw error;
  }
}

function applyManifestMetadata(entry, next, typedDisplayAuthor) {
  entry.title = next.title;
  entry.description = next.description;
  if (next.author === "") delete entry.author;
  else entry.author = next.author;
  if (!typedDisplayAuthor && next.displayAuthor !== undefined) entry.displayAuthor = next.displayAuthor;
  if (!typedDisplayAuthor && next.publishAt !== undefined) entry.publishAt = next.publishAt;
  if (next.structuredDataPerson !== undefined) entry.structuredDataPerson = next.structuredDataPerson;
  if (next.shareImageId !== undefined) entry.shareImageId = next.shareImageId;
}

function pendingTemplateType(entry, source, shown) {
  const template = documentTemplate(source);
  if (!Object.hasOwn(PAGE_TEMPLATES, template) ||
      (entry.templateType !== undefined && entry.templateType !== PAGE_TEMPLATES[template].wireType)) {
    throw new SiteAuthoringError(
      "pages.meta_page_readonly",
      `'${shown}' does not have a supported workspace source for its recorded template.`,
      { field: shown },
    );
  }
  return PAGE_TEMPLATES[template].wireType;
}

function describeFields(invocation) {
  return [
    invocation.metaTitle !== undefined && "title",
    invocation.metaDescription !== undefined && "description",
    invocation.metaAuthor !== undefined && "author",
    invocation.metaDisplayAuthor !== undefined && "display author",
    invocation.metaStructuredDataPerson !== undefined && "Person setting",
    invocation.metaCardContext !== undefined && "card colors",
    invocation.metaPublishAt !== undefined && "publish time",
    invocation.metaShareImage !== undefined && "share image",
  ]
    .filter(Boolean)
    .join(" and ");
}

/**
 * Refuses an author the site would not take: a different one than the site
 * holds (never replaced). One that `authors.json` lacks is only warned about,
 * because this verb is offline and the file is as old as the last `pull` or
 * `authors list`: the person may have been added since, and `pages push` asks
 * the site before it sends anything. Answers whether the name is unverified.
 */
async function requireAssignableAuthor({ config, entry, shown, author }) {
  const held = parseAuthorReference(entry.baseline?.author)?.value ?? "";
  if (held !== "" && held !== author) {
    throw new SiteAuthoringError(
      "pages.author_conflict",
      authorConflictMessage({ shown, held, wanted: author, markdown: false, file: entry.file }),
      { field: shown },
    );
  }
  if (held === author) return false;
  return authorKnown(await readRecordedAuthors(config), author) === false;
}

/** The authors this workspace last recorded, or `undefined` when there is no usable listing. */
async function readRecordedAuthors(config) {
  try {
    if (await workspaceFileExists(config.workspaceDir, AUTHORS_FILE_NAME)) {
      return readAuthorsDocument(
        await readWorkspaceJson(config.workspaceDir, AUTHORS_FILE_NAME, WORKSPACE_LIMITS.authorsBytes),
        config.siteId,
      );
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * `--author ""` drops an author this workspace has not sent yet. It never asks
 * the site to remove one: once the site holds an author (the last pull or push
 * recorded it), only the app changes that, so the request is refused rather
 * than quietly leaving the author in place.
 */
function requireClearableAuthor({ entry, shown }) {
  const held = parseAuthorReference(entry.baseline?.author)?.value ?? "";
  if (held !== "") {
    throw new SiteAuthoringError(
      "pages.author_conflict",
      `Page '${shown}' already has the author '${held}', and an author is never removed from the CLI. `
        + "To change or remove it, use the app.",
      { field: shown },
    );
  }
}

async function readGeneratedMetadataSource(workspaceDir, entry, shown) {
  let parsed;
  try {
    const bytes = await readWorkspaceFile(workspaceDir, entry.file, WORKSPACE_LIMITS.documentBytes);
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    if (error instanceof SiteAuthoringError) throw error;
    throw new SiteAuthoringError("pages.document_shape", `'${entry.file}' is not valid JSON.`, { field: entry.file });
  }
  const document_ = typedDocumentFromJson(parsed, entry.file);
  if (document_.template !== TEMPLATE_GENERATED) {
    throw new SiteAuthoringError(
      "pages.meta_page_readonly",
      `'${entry.file}' is not a generated-page source, so '${shown}' cannot be set from it.`,
      { field: shown },
    );
  }
  return document_;
}

async function requireEditableFolderContext({ cardContext, kind, config, entry, shown }) {
  if (cardContext !== undefined && kind !== GENERATED_PAGE_KIND_FOLDER_INDEX) {
    throw new SiteAuthoringError(
      "pages.meta_page_readonly",
      `'${shown}' is a generated page that is not a folder, so --card-context does not apply. Only a folder names `
        + "the card colors of the pages listed under it.",
      { field: shown },
    );
  }
  if (cardContext !== undefined && cardContext !== "") {
    // A workspace with no readable styles file skips this check; pages push validates the themes and the name again.
    const declared = await readSharedThemeContexts(config.workspaceDir, config.siteId).catch((error) => {
      if (error instanceof SiteAuthoringError) return undefined;
      throw error;
    });
    requireDeclaredCardContext(declared, cardContext, {
      subject: `The folder '${shown}'`,
      clearWith: "clear it with --card-context \"\"",
      field: entry.file,
    });
  }
}

/** Sets a generated page's custom title, description or (for a folder) card colors in its source document. */
async function setGeneratedMetadata({ invocation, config, entry, shown, onProgress, cardContext }) {
  const document_ = await readGeneratedMetadataSource(config.workspaceDir, entry, shown);
  await requireEditableFolderContext({ cardContext, kind: document_.data.kind, config, entry, shown });
  const data = {
    ...document_.data,
    ...(invocation.metaTitle === undefined ? {} : { customTitle: invocation.metaTitle.trim() }),
    ...(invocation.metaDescription === undefined ? {} : { customDescription: invocation.metaDescription.trim() }),
    ...(cardContext === undefined ? {} : { cardContext }),
  };
  const next = typedDocumentFromJson({ ...document_, data }, entry.file);
  const changed = next.data.customTitle !== document_.data.customTitle
    || next.data.customDescription !== document_.data.customDescription
    || next.data.cardContext !== document_.data.cardContext;
  if (changed) {
    await writeWorkspaceJson(config.workspaceDir, entry.file, next);
    onProgress(
      `Set the ${describeFields(invocation)} of '${shown}' in ${entry.file}. Next: ${pageChangeSequence(shown)}.`,
    );
  } else {
    onProgress(`'${shown}' already has that ${describeFields(invocation)}; nothing changed.`);
  }
  return successResult(VERB_PAGES_META_SET, config.siteId, {
    // The owner's own values; empty means the page uses its generated default.
    page: {
      path: shown,
      file: entry.file,
      title: next.data.customTitle,
      description: next.data.customDescription,
      ...(cardContext === undefined ? {} : { cardContext: next.data.cardContext }),
      generated: true,
    },
    changed,
    ...descriptionWarnings(
      [{ file: entry.file, pagePath: entry.path, description: next.data.customDescription }],
      onProgress,
    ),
    ...(changed ? { nextStep: pageChangeSequence(shown) } : {}),
  });
}
