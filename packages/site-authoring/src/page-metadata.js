import { documentTemplate, TEMPLATE_LEGAL } from "./typed-pages.js";
import { SiteAuthoringError } from "./errors.js";
import { DESCRIPTION_WARN_LENGTH } from "./_shared/page-structure-checks.js";
import { boundedByBytes } from "./session.js";
import { displayPagePath } from "./workspace.js";

/**
 * Description length advice is shared with the document rules. The separate
 * descriptionWarnings output stays compatible; the 1000-character storage
 * maximum is still enforced here and by the API (TR01194).
 */
export { DESCRIPTION_WARN_LENGTH };
export const DESCRIPTION_MAXIMUM_LENGTH = 1000;
export const PAGE_DESCRIPTION_LONG = "pages.description_long";

const length = (value) => [...value].length;

/** Refuses a description the API would refuse. */
export function requireDescriptionLength(description, field = "description") {
  if (typeof description === "string" && length(description) > DESCRIPTION_MAXIMUM_LENGTH) {
    throw new SiteAuthoringError(
      "pages.description_too_long",
      `The description is ${length(description)} characters; it may be at most ${DESCRIPTION_MAXIMUM_LENGTH} `
        + `(the writing guidance is at most ${DESCRIPTION_WARN_LENGTH}).`,
      { field },
    );
  }
}

/** The compatible length-warning output for known author-entered descriptions. */
export function descriptionWarnings(pages, onProgress) {
  const items = [];
  for (const page of pages ?? []) {
    // A legal page carries no description: Taproot drops it (TR01433).
    if (page.document !== null && typeof page.document === "object" && documentTemplate(page.document) === TEMPLATE_LEGAL) continue;
    const description = page.metadataDescriptionKnown === false ? undefined : page.declaredDescription ?? page.description;
    if (typeof description !== "string" || length(description.trim()) <= DESCRIPTION_WARN_LENGTH) continue;
    const item = {
      code: PAGE_DESCRIPTION_LONG,
      file: page.file,
      path: displayPagePath(page.pagePath ?? page.path),
      length: length(description.trim()),
    };
    onProgress(
      `Warning: ${item.file}'s description is ${item.length} characters; consider shortening it `
        + `(guidance: at most ${DESCRIPTION_WARN_LENGTH}).`,
    );
    items.push(item);
  }
  const reported = boundedByBytes(items, 8 * 1024);
  return items.length === 0
    ? {}
    : {
      descriptionWarnings: {
        total: items.length,
        items: reported.items,
        ...(reported.truncated ? { truncated: true } : {}),
      },
    };
}

export const PAGE_AUTHOR_UNVERIFIED = "pages.author_unverified";
export const PAGE_DISPLAY_AUTHOR_UNVERIFIED = "pages.display_author_unverified";

/**
 * Warnings for authors an offline run could not confirm (TR01196). The only
 * evidence offline is `authors.json`, which is as old as the last `pull` or
 * `authors list`, so a name missing from it may simply be newer; it is flagged
 * rather than refused, and an online run settles it against the site. A display
 * author's handle (TR01402) is held to the same evidence and has its own code.
 */
export function authorWarnings(pages, onProgress) {
  const items = [];
  for (const page of pages ?? []) {
    for (const [flag, code, label, name] of [
      [page.authorUnverified, PAGE_AUTHOR_UNVERIFIED, "author", page.author],
      [page.displayAuthorUnverified, PAGE_DISPLAY_AUTHOR_UNVERIFIED, "displayAuthor", page.declaredPerson?.displayAuthor ?? page.document?.displayAuthor],
    ]) {
      if (flag !== true) continue;
      const item = { code, file: page.file, path: displayPagePath(page.pagePath ?? page.path), author: name };
      onProgress(
        `Warning: ${item.file} names ${label} '${item.author}', who is not in authors.json; it may have been added `
          + "since. 'taproot-site authors list' refreshes it, and 'pages push' checks the name against the site.",
      );
      items.push(item);
    }
  }
  const reported = boundedByBytes(items, 8 * 1024);
  return items.length === 0
    ? {}
    : {
      authorWarnings: {
        total: items.length,
        items: reported.items,
        ...(reported.truncated ? { truncated: true } : {}),
      },
    };
}
