import { isCanonicalUuid, SiteAuthoringError } from "./errors.js";
import { isSocialLinkUrl, trimSocialLinkInput } from "./social-link-url.js";

/**
 * Who a page can be credited to (TR01196).
 *
 * A page's author is one of two kinds of person, named by one string:
 *
 * - a site member who can create pages, by email address; or
 * - a site author without a Taproot account, by handle. Handles are a
 *   lowercase slug the site fixes when the author is created, so a page keeps
 *   pointing at the same person if their display name changes.
 *
 * The two spellings cannot collide: a handle never contains '@'. The site
 * folds case on both (an address is stored lowercase, a handle is lowercase),
 * so this module does too, and compares only folded values.
 */

export const AUTHORS_FILE_NAME = "authors.json";

export const AUTHOR_HANDLE_MAXIMUM_LENGTH = 64;
export const AUTHOR_DISPLAY_NAME_MAXIMUM_LENGTH = 256;
export const AUTHOR_EMAIL_MAXIMUM_LENGTH = 320;
export const AUTHOR_LINK_URL_MAXIMUM_LENGTH = 2048;
// The site's own bounds on a site author's profile links (`SiteAuthorRules`): real profile addresses are tens of
// characters, and the byte cap bounds what the list adds to the listing and authors.json (TR01465).
export const AUTHOR_SAME_AS_MAXIMUM_ENTRIES = 10;
export const AUTHOR_SAME_AS_MAXIMUM_BYTES = 2048;

const HANDLE = /^[a-z0-9]+(-[a-z0-9]+)*$/u;
// Deliberately loose: the site canonicalizes and decides. This only tells an
// address from a handle and refuses text that cannot be one.
const EMAIL = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/u;

export const AUTHOR_KIND_HANDLE = "handle";
export const AUTHOR_KIND_EMAIL = "email";

/** The folded handle, or undefined when the text is not a handle. */
export function normalizeAuthorHandle(value) {
  if (typeof value !== "string") return undefined;
  const handle = value.trim().toLowerCase();
  return handle.length > 0 && handle.length <= AUTHOR_HANDLE_MAXIMUM_LENGTH && HANDLE.test(handle)
    ? handle
    : undefined;
}

/** The folded address, or undefined when the text is not an email address. */
export function normalizeAuthorEmail(value) {
  if (typeof value !== "string") return undefined;
  const email = value.trim().toLowerCase();
  return email.length <= AUTHOR_EMAIL_MAXIMUM_LENGTH && EMAIL.test(email) ? email : undefined;
}

/**
 * What an `author` reference names: `{ kind, value }` with the folded value, or
 * undefined for text that is neither a handle nor an email address.
 */
export function parseAuthorReference(value) {
  if (typeof value !== "string") return undefined;
  if (value.includes("@")) {
    const email = normalizeAuthorEmail(value);
    return email === undefined ? undefined : { kind: AUTHOR_KIND_EMAIL, value: email };
  }
  const handle = normalizeAuthorHandle(value);
  return handle === undefined ? undefined : { kind: AUTHOR_KIND_HANDLE, value: handle };
}

/** The folded reference, or a refusal that names where it was written. */
export function requireAuthorReference(value, field, code = "pages.author_invalid") {
  const reference = parseAuthorReference(value);
  if (reference === undefined) {
    throw new SiteAuthoringError(
      code,
      `'${typeof value === "string" ? value.slice(0, 80) : ""}' is not an author reference. Name a site author by `
        + "handle (lowercase letters, digits and hyphens, such as jane-doe) or a site member by email address.",
      { field },
    );
  }
  return reference.value;
}

function boundedText(value, maximum) {
  return typeof value === "string" && value.length <= maximum ? value : undefined;
}

/**
 * Reads the site's author listing, refusing a response that does not have the
 * shape this CLI relies on. A member's address is only present for a caller
 * allowed to see it; the CLI's credential is, so an absent one is dropped.
 */
export function normalizeAuthorListing(value) {
  const listing = value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
  const authors = [];
  for (const raw of Array.isArray(listing.authors) ? listing.authors : []) {
    const handle = normalizeAuthorHandle(raw?.handle);
    if (handle === undefined) continue;
    authors.push({
      handle,
      displayName: boundedText(raw.displayName, AUTHOR_DISPLAY_NAME_MAXIMUM_LENGTH) ?? "",
      hasEmail: raw.hasEmail === true || (typeof raw.email === "string" && raw.email !== ""),
      ...(isCanonicalUuid(raw.linkPageResourceId) ? { linkPageResourceId: raw.linkPageResourceId } : {}),
      ...(typeof raw.linkUrl === "string" && raw.linkUrl !== "" && raw.linkUrl.length <= AUTHOR_LINK_URL_MAXIMUM_LENGTH
        ? { linkUrl: raw.linkUrl }
        : {}),
      ...(isCanonicalUuid(raw.imageId) ? { imageId: raw.imageId } : {}),
      // ProtoJSON leaves out an empty list, so absent and empty read the same.
      sameAs: (Array.isArray(raw.sameAs) ? raw.sameAs : [])
        .filter((url) => typeof url === "string" && url !== "" && url.length <= AUTHOR_LINK_URL_MAXIMUM_LENGTH),
    });
  }
  const members = [];
  for (const raw of Array.isArray(listing.members) ? listing.members : []) {
    const email = normalizeAuthorEmail(raw?.email);
    if (email === undefined) continue;
    members.push({
      email,
      displayName: boundedText(raw.displayName, AUTHOR_DISPLAY_NAME_MAXIMUM_LENGTH) ?? "",
    });
  }
  return { authors, members };
}

/**
 * The workspace file `pull` and `authors list` write. Site authors carry no
 * address: it is private to the site and nothing local needs it. Members carry
 * theirs, because that is how a page names them. A byline link and image are
 * recorded only for an author who has one (TR01401); the file stays a
 * read-only projection of the site. The profile links are listed for every
 * author, an empty array when there are none, because `authors list` leaves
 * them out of its result and this file is where to read them (TR01465).
 */
export function projectAuthorsForWorkspace(siteId, listing) {
  return {
    siteId,
    authors: listing.authors.map(({ handle, displayName, linkPageResourceId, linkUrl, imageId, sameAs }) => ({
      handle,
      displayName,
      ...(linkPageResourceId === undefined ? {} : { linkPageResourceId }),
      ...(linkUrl === undefined ? {} : { linkUrl }),
      ...(imageId === undefined ? {} : { imageId }),
      sameAs: sameAs ?? [],
    })),
    members: listing.members.map(({ email, displayName }) => ({ email, displayName })),
  };
}

/**
 * Reads `authors.json` back. Anything unreadable or bound to another site is
 * treated as absent: it can only ever make a reference unprovable offline,
 * never turn a valid one into a refusal.
 */
export function readAuthorsDocument(value, siteId) {
  if (value === null || typeof value !== "object" || Array.isArray(value) || value.siteId !== siteId) {
    return undefined;
  }
  const handles = new Set();
  for (const author of Array.isArray(value.authors) ? value.authors : []) {
    const handle = normalizeAuthorHandle(author?.handle);
    if (handle !== undefined) handles.add(handle);
  }
  const emails = new Set();
  for (const member of Array.isArray(value.members) ? value.members : []) {
    const email = normalizeAuthorEmail(member?.email);
    if (email !== undefined) emails.add(email);
  }
  return { handles, emails };
}

/**
 * Whether a folded reference names someone the recorded listing knows, or
 * `undefined` when there is no listing to ask.
 */
export function authorKnown(authors, reference) {
  if (authors === undefined) return undefined;
  const parsed = parseAuthorReference(reference);
  if (parsed === undefined) return false;
  return parsed.kind === AUTHOR_KIND_EMAIL ? authors.emails.has(parsed.value) : authors.handles.has(parsed.value);
}

/**
 * The refusal text for a source that names a different author than the site
 * holds. The way out depends on where the author is written: a `.pm.json`
 * page keeps it in the workspace manifest, edited with `pages meta set`; a
 * Markdown page keeps it in its front matter (TR01196).
 */
export function authorConflictMessage({ shown, file, held, wanted, markdown }) {
  const lead = `Page '${shown}' already has the author '${held}'`
    + (wanted === undefined ? "" : `, and '${file}' names '${wanted}'`)
    + ". An author is never replaced from the CLI";
  return markdown
    ? `${lead}: set 'author: ${held}' in the front matter, or remove the line, to match the site. To credit someone `
      + "else, change it in the app."
    : `${lead}: run 'taproot-site pages meta set ${shown} --author ${held}' to match the site. To credit someone `
      + "else, change it in the app.";
}

/**
 * Refuses options that contradict each other, or `authors set` with nothing to
 * set, before any request (TR01401). They are usage errors, so exit code 2.
 */
export function requireConsistentAuthorOptions(options, { set }) {
  const usage = (code, message) => new SiteAuthoringError(code, message, { exitCode: 2 });
  const hasLink = options.authorLinkPage !== undefined || options.authorLinkUrl !== undefined;
  if (options.authorLinkPage !== undefined && options.authorLinkUrl !== undefined) {
    throw usage("authors.link_conflict", "--link-page and --link-url cannot be used together: a byline links to one place.");
  }
  if (options.authorNoLink === true && hasLink) {
    throw usage("authors.link_conflict", "--no-link cannot be used with --link-page or --link-url.");
  }
  if (options.authorNoImage === true && options.authorImage !== undefined) {
    throw usage("authors.image_conflict", "--no-image cannot be used with --image.");
  }
  if (options.authorNoEmail === true && options.authorEmail !== undefined) {
    throw usage("authors.email_conflict", "--no-email cannot be used with --email.");
  }
  if (options.authorNoSameAs === true && options.authorSameAs !== undefined) {
    throw usage("authors.same_as_conflict", "--no-same-as cannot be used with --same-as.");
  }
  if (set && ![
    options.authorName,
    options.authorEmail,
    options.authorLinkPage,
    options.authorLinkUrl,
    options.authorImage,
    options.authorNoLink,
    options.authorNoImage,
    options.authorNoEmail,
    options.authorSameAs,
    options.authorNoSameAs,
  ].some((value) => value !== undefined && value !== false)) {
    throw usage(
      "authors.set_empty",
      "authors set needs something to change: --name, --email, --no-email, --link-page, --link-url, --no-link, "
        + "--image, --no-image, --same-as or --no-same-as.",
    );
  }
}

/**
 * The profile links the options name, as the list the site takes, or a refusal before any request.
 *
 * The site's rule (`SiteAuthorRules`), in its order: trim each entry, refuse one that is blank (a person who
 * means to clear the list says `--no-same-as`, so a blank value is a mistake here; only a direct API caller has
 * blanks dropped), refuse any the social-link rule refuses, drop exact repeats keeping the first, then refuse more
 * than {@link AUTHOR_SAME_AS_MAXIMUM_ENTRIES} entries or {@link AUTHOR_SAME_AS_MAXIMUM_BYTES} UTF-8 bytes in all.
 * The rule is the one profile links already use, so the CLI, the app and the site agree.
 */
export function requireSameAsList(values) {
  const refuse = (message) =>
    new SiteAuthoringError("authors.same_as_invalid", message, { field: "same-as", exitCode: 2 });
  const urls = [];
  for (const [index, value] of values.entries()) {
    const url = trimSocialLinkInput(value);
    if (url === "") {
      throw refuse("--same-as needs an https address. Use --no-same-as to remove the profile links.");
    }
    if (!isSocialLinkUrl(url)) {
      // Named by position, not echoed: a refused address can hold a username and password, and stderr is often
      // kept in CI logs.
      throw refuse(
        `--same-as number ${index + 1} is not a profile link. Give an absolute https address to a plain domain `
          + "name with no username or password, such as https://www.linkedin.com/in/jane-doe.",
      );
    }
    if (!urls.includes(url)) urls.push(url);
  }
  if (urls.length > AUTHOR_SAME_AS_MAXIMUM_ENTRIES) {
    throw refuse(`A site author can have at most ${AUTHOR_SAME_AS_MAXIMUM_ENTRIES} profile links.`);
  }
  if (urls.reduce((total, url) => total + Buffer.byteLength(url, "utf8"), 0) > AUTHOR_SAME_AS_MAXIMUM_BYTES) {
    throw refuse(`The profile links together can be at most ${AUTHOR_SAME_AS_MAXIMUM_BYTES} bytes.`);
  }
  return urls;
}

/**
 * Whether a held author already has what an `authors add` repeat asked for. The
 * name is always compared; a link or image only when its flag was passed, so a
 * script that re-runs after someone added a link still succeeds. The profile
 * links are compared in order, as the site stores them. Returns the names of
 * the values that differ.
 */
export function differingAuthorValues(held, wanted) {
  const differs = [];
  if (held.displayName !== wanted.displayName) differs.push("name");
  if (wanted.linkPageResourceId !== undefined && held.linkPageResourceId !== wanted.linkPageResourceId) {
    differs.push("link");
  }
  if (wanted.linkUrl !== undefined && held.linkUrl !== wanted.linkUrl) differs.push("link");
  if (wanted.imageId !== undefined && held.imageId !== wanted.imageId) differs.push("image");
  if (wanted.sameAs !== undefined && JSON.stringify(held.sameAs ?? []) !== JSON.stringify(wanted.sameAs)) {
    differs.push("profile links");
  }
  return [...new Set(differs)];
}
