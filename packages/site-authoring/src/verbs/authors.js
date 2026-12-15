import { createSiteAuthor, deleteSiteAuthor, listSiteAuthors, updateSiteAuthor, withRefusalGuidance } from "../api.js";
import {
  AUTHOR_DISPLAY_NAME_MAXIMUM_LENGTH,
  AUTHOR_HANDLE_MAXIMUM_LENGTH,
  AUTHORS_FILE_NAME,
  differingAuthorValues,
  normalizeAuthorEmail,
  normalizeAuthorHandle,
  projectAuthorsForWorkspace,
  requireConsistentAuthorOptions,
  requireSameAsList,
} from "../authors-contract.js";
import { taprootLacksPagePersonFields, taprootOutdatedError } from "../cli-release.js";
import { VERB_AUTHORS_ADD, VERB_AUTHORS_DELETE, VERB_AUTHORS_LIST, VERB_AUTHORS_SET } from "../constants.js";
import { isCanonicalUuid, sanitizeDiagnostic, SiteAuthoringError } from "../errors.js";
import { boundedByBytes, openSession, resolveSiteSession, successResult } from "../session.js";
import { trimSocialLinkInput } from "../_shared/social-link-url.js";
import { ApiError } from "../transport.js";
import {
  ensureWorkspaceRoot,
  mediaReferenceCandidates,
  normalizePagePath,
  readManifest,
  readMediaManifest,
  writeWorkspaceJson,
} from "../workspace.js";

const MAXIMUM_REPORTED = 200;

/**
 * `authors list` — site authors, including those linked to members, and the
 * members who can create pages (TR01196). It also
 * rewrites `authors.json`, the copy `validate` and `pages push` check an
 * author reference against when they run offline.
 */
export async function authorsList(invocation) {
  const { client, config, siteId, onProgress } = await openSession(invocation);
  const listing = await withRefusalGuidance(onProgress, "authors list", () => listSiteAuthors(client, siteId));
  await writeAuthorsFile(config, siteId, listing);

  onProgress(
    listing.authors.length === 0
      ? "This site has no site authors yet."
      : `Site authors (handle: name):\n${
        listing.authors.map((author) => `  ${author.handle}: ${author.displayName}`).join("\n")
      }`,
  );
  onProgress(
    listing.members.length === 0
      ? "No member can be named as an author."
      : `Members who can be named (email: name):\n${
        listing.members.map((member) => `  ${member.email}: ${member.displayName}`).join("\n")
      }`,
  );
  const duplicates = sameNameAuthors(listing.authors);
  for (const duplicate of duplicates) warnAboutDuplicateName(duplicate, onProgress);

  // Profile links stay in authors.json. Each list has a share of the 64 KiB result.
  const authors = reportAuthors(listing.authors.map(({ sameAs: _sameAs, ...author }) => author), 24 * 1024);
  const members = reportAuthors(listing.members, 24 * 1024);
  return successResult(VERB_AUTHORS_LIST, siteId, {
    authorsFile: AUTHORS_FILE_NAME,
    sameAsFile: AUTHORS_FILE_NAME,
    authors,
    members,
    ...(duplicates.length === 0 ? {} : { duplicateDisplayNames: reportAuthors(duplicates, 8 * 1024) }),
  });
}

function sameNameAuthors(authors) {
  const byName = new Map();
  for (const author of authors) {
    const displayName = author.displayName.trim();
    if (displayName === "") continue;
    const key = displayName.toLowerCase();
    if (!byName.has(key)) byName.set(key, { displayName, handles: [] });
    byName.get(key).handles.push(author.handle);
  }
  return [...byName.values()].filter(({ handles }) => handles.length > 1);
}

function warnAboutDuplicateName({ displayName, handles }, onProgress) {
  onProgress(`Warning: display authors named "${sanitizeDiagnostic(displayName, "Author")}" share a name: ${handles.join(", ")}.`);
}

function reportAuthors(values, budget) {
  const { items } = boundedByBytes(values.slice(0, MAXIMUM_REPORTED), budget);
  return {
    total: values.length,
    items,
    ...(items.length === values.length ? {} : { itemsTruncated: true }),
  };
}

/** The name readers see, trimmed, or a usage refusal. */
function requireDisplayName(value) {
  const displayName = typeof value === "string" ? value.trim() : "";
  if (displayName === "" || [...displayName].length > AUTHOR_DISPLAY_NAME_MAXIMUM_LENGTH) {
    throw new SiteAuthoringError(
      "authors.name_invalid",
      `--name must be the name readers see, 1 to ${AUTHOR_DISPLAY_NAME_MAXIMUM_LENGTH} characters.`,
      { field: "name", exitCode: 2 },
    );
  }
  return displayName;
}

function requireHandle(value) {
  const handle = normalizeAuthorHandle(value);
  if (handle === undefined) {
    throw new SiteAuthoringError(
      "authors.handle_invalid",
      `'${String(value ?? "").slice(0, 80)}' is not a handle. Use lowercase letters and digits `
        + `with single hyphens between them, at most ${AUTHOR_HANDLE_MAXIMUM_LENGTH} characters, such as jane-doe.`,
      { field: "handle", exitCode: 2 },
    );
  }
  return handle;
}

function requireEmail(value) {
  const email = normalizeAuthorEmail(value);
  if (email === undefined) {
    throw new SiteAuthoringError("authors.email_invalid", "--email must be an email address.", {
      field: "email",
      exitCode: 2,
    });
  }
  return email;
}

/**
 * The byline link and image the options name, as the ids and address the site
 * takes. A page or image given by path is looked up in the workspace's
 * manifests, so a path the workspace does not know is refused before any
 * request (TR01401). An id is passed on, and the site decides whether it is
 * this site's.
 */
async function resolveBylineOptions(invocation, config, siteId) {
  const resolved = {};
  if (invocation.authorLinkUrl !== undefined) {
    // The site stores the address trimmed, so it is sent and compared that way. A blank one names no
    // address, and sending it would read as clearing the link.
    const linkUrl = trimSocialLinkInput(invocation.authorLinkUrl);
    if (linkUrl === "") {
      throw new SiteAuthoringError(
        "authors.link_url_invalid",
        "--link-url needs an absolute http or https address. Use --no-link to remove the link.",
        { field: "link-url", exitCode: 2 },
      );
    }
    resolved.linkUrl = linkUrl;
  }
  if (invocation.authorLinkPage !== undefined) {
    resolved.linkPageResourceId = await resolvePageResourceId(config, siteId, invocation.authorLinkPage);
  }
  if (invocation.authorImage !== undefined) {
    resolved.imageId = await resolveImageId(config, siteId, invocation.authorImage);
  }
  return resolved;
}

async function resolvePageResourceId(config, siteId, reference) {
  if (isCanonicalUuid(reference)) return reference;
  const wanted = normalizePagePath(reference);
  const manifest = await readManifest(config.workspaceDir, siteId, { required: false });
  const entry = wanted === undefined
    ? undefined
    : manifest?.pages.find((page) => page !== null && normalizePagePath(page.path) === wanted);
  if (typeof entry?.resourceId !== "string" || !isCanonicalUuid(entry.resourceId)) {
    throw new SiteAuthoringError(
      "authors.link_page_unknown",
      `--link-page '${reference.slice(0, 80)}' is not a page the workspace's manifest records. Give the page's `
        + "path as 'pull' recorded it ('/' for the home page), or its resourceId.",
      { field: "link-page", exitCode: 2 },
    );
  }
  return entry.resourceId;
}

async function resolveImageId(config, siteId, reference) {
  if (isCanonicalUuid(reference)) return reference;
  const { media } = await readMediaManifest(config.workspaceDir, siteId);
  for (const candidate of mediaReferenceCandidates(reference)) {
    const imageId = media[candidate]?.imageId;
    if (isCanonicalUuid(imageId)) return imageId;
  }
  throw new SiteAuthoringError(
    "authors.image_unknown",
    `--image '${reference.slice(0, 80)}' is not an image the workspace's media manifest records. Run 'media upload' `
      + "for the file first, or give the image's id.",
    { field: "image", exitCode: 2 },
  );
}

/** How an author reads in a result and a progress line: only what it has, and always its profile links. */
function authorResult(author) {
  const { handle, displayName, hasEmail, linkPageResourceId, linkUrl, imageId, sameAs } = author;
  return {
    handle,
    displayName,
    hasEmail,
    ...(linkPageResourceId === undefined ? {} : { linkPageResourceId }),
    ...(linkUrl === undefined ? {} : { linkUrl }),
    ...(imageId === undefined ? {} : { imageId }),
    sameAs: sameAs ?? [],
  };
}

/**
 * Refuses a run that would send profile links to a Taproot that has not rolled out the release that stores them
 * (TR01465). Called before the first write; the site's own exchange is the evidence, and a run that reported
 * nothing sends as before.
 */
function requireSameAsRolledOut(session, command) {
  const reported = session.release?.latestVersion;
  if (!taprootLacksPagePersonFields(reported)) return;
  throw taprootOutdatedError(["sameAs"], `'${command}' would send a site author's profile links.`, reported);
}

/**
 * `authors add` — creates an added site author, such as a pen name or one of
 * an imported blog's authors. The author may carry a byline link and image (TR01401).
 */
export async function authorsAdd(invocation) {
  const handle = requireHandle(invocation.authorHandle);
  const displayName = requireDisplayName(invocation.authorName);
  const email = invocation.authorEmail === undefined ? undefined : requireEmail(invocation.authorEmail);
  requireConsistentAuthorOptions(invocation, { set: false });
  const sameAs = invocation.authorSameAs === undefined ? undefined : requireSameAsList(invocation.authorSameAs);

  const session = await resolveSiteSession(invocation);
  const byline = await resolveBylineOptions(invocation, session.config, session.siteId);
  const opened = await session.open();
  const { client, siteId, onProgress } = opened;
  if (sameAs !== undefined) requireSameAsRolledOut(opened, "authors add --same-as");
  // A handle that is already taken by the same person is a repeat of this
  // command, not a mistake: a script that adds its authors again succeeds.
  let existing = false;
  let known;
  const created = await withRefusalGuidance(onProgress, "authors add", async () => {
    try {
      return await createSiteAuthor(client, siteId, { handle, displayName, email, ...byline, sameAs });
    } catch (error) {
      const refusal = translateAuthorsRefusal(error, handle);
      if (refusal?.code !== "authors.handle_taken") throw refusal;
      known = await listSiteAuthors(client, siteId);
      const held = known.authors.find((author) => author.handle === handle);
      if (held === undefined) throw refusal;
      const differs = differingAuthorValues(held, { displayName, ...byline, sameAs });
      if (differs.length > 0) {
        throw new SiteAuthoringError(
          "authors.handle_taken",
          `A site author with the handle '${handle}' already exists and differs in its ${differs.join(" and ")}: `
            + `it is named '${held.displayName}'. Use another handle, the existing author, or `
            + `'authors set ${handle}' to change it.`,
          { field: "handle" },
        );
      }
      existing = true;
      return held;
    }
  });
  onProgress(
    existing
      ? `Site author '${created.handle}' (${created.displayName}) already exists; nothing was created.`
      : `Created site author '${created.handle}' (${created.displayName}).`,
  );

  const { listing, refreshed } = await refreshAuthorsFile(opened, "The author was created", known);
  const duplicates = sameNameAuthors(listing?.authors ?? []).filter(({ handles }) => handles.includes(created.handle));
  for (const duplicate of duplicates) warnAboutDuplicateName(duplicate, onProgress);
  return successResult(VERB_AUTHORS_ADD, siteId, {
    author: authorResult(created),
    existing,
    ...(refreshed ? { authorsFile: AUTHORS_FILE_NAME } : {}),
    ...(duplicates.length === 0 ? {} : { duplicateDisplayNames: reportAuthors(duplicates, 8 * 1024) }),
    nextStep: `Credit pages with 'author: ${created.handle}' in a page's front matter or `
      + `'pages meta set <path> --author ${created.handle}', then 'pages push'.`,
  });
}

/**
 * `authors set` — changes a site author's name, private email, byline link,
 * image or profile links. Only what was passed is sent, so the rest keeps its
 * stored value. A change to the byline or profile links of an author on
 * published pages queues a deployment (TR01401, TR01465).
 */
export async function authorsSet(invocation) {
  const handle = requireHandle(invocation.authorHandle);
  requireConsistentAuthorOptions(invocation, { set: true });
  const displayName = invocation.authorName === undefined ? undefined : requireDisplayName(invocation.authorName);
  const email = invocation.authorEmail === undefined ? undefined : requireEmail(invocation.authorEmail);
  const sameAs = invocation.authorSameAs === undefined ? undefined : requireSameAsList(invocation.authorSameAs);

  const session = await resolveSiteSession(invocation);
  const byline = await resolveBylineOptions(invocation, session.config, session.siteId);
  const opened = await session.open();
  const { client, config, siteId, onProgress } = opened;
  if (sameAs !== undefined || invocation.authorNoSameAs) {
    requireSameAsRolledOut(opened, sameAs === undefined ? "authors set --no-same-as" : "authors set --same-as");
  }
  const changes = {
    ...(displayName === undefined ? {} : { displayName }),
    ...(email === undefined ? {} : { email }),
    ...(invocation.authorNoEmail ? { email: "" } : {}),
    ...byline,
    ...(invocation.authorNoLink ? { linkPageResourceId: "", linkUrl: "" } : {}),
    ...(invocation.authorNoImage ? { imageId: "" } : {}),
    // The whole list replaces the stored one, and an empty list clears it.
    ...(sameAs === undefined ? {} : { sameAs }),
    ...(invocation.authorNoSameAs ? { sameAs: [] } : {}),
  };
  const author = await withRefusalGuidance(onProgress, "authors set", async () => {
    try {
      return await updateSiteAuthor(client, siteId, handle, changes);
    } catch (error) {
      if (error instanceof ApiError && error.httpStatus === 404) {
        throw new SiteAuthoringError(
          "authors.handle_unknown",
          `This site has no site author with the handle '${handle}'. Run 'authors list' to see the handles, or `
            + "'authors add' to create one.",
          { field: "handle" },
        );
      }
      throw translateAuthorsRefusal(error, handle);
    }
  });
  onProgress(`Changed site author '${author.handle}' (${author.displayName}).`);

  let refreshed = false;
  try {
    await writeAuthorsFile(config, siteId, await listSiteAuthors(client, siteId));
    refreshed = true;
  } catch (error) {
    if (!(error instanceof SiteAuthoringError)) throw error;
    onProgress(`The author was changed, but ${AUTHORS_FILE_NAME} could not be refreshed: run 'authors list'.`);
  }
  return successResult(VERB_AUTHORS_SET, siteId, {
    author: authorResult(author),
    ...(refreshed ? { authorsFile: AUTHORS_FILE_NAME } : {}),
  });
}

export async function authorsDelete(invocation) {
  const handle = requireHandle(invocation.authorHandle);
  const session = await openSession(invocation);
  const { client, siteId, onProgress } = session;
  await withRefusalGuidance(onProgress, VERB_AUTHORS_DELETE, async () => {
    try {
      await deleteSiteAuthor(client, siteId, handle);
    } catch (error) {
      throw translateAuthorsRefusal(error, handle);
    }
  });
  onProgress(`Deleted site author '${handle}'.`);
  const { refreshed } = await refreshAuthorsFile(session, "The author was deleted");
  return successResult(VERB_AUTHORS_DELETE, siteId, {
    handle,
    ...(refreshed ? { authorsFile: AUTHORS_FILE_NAME } : {}),
  });
}

export async function refreshAuthorsFile({ client, config, siteId, onProgress }, completed, listing) {
  try {
    listing ??= await listSiteAuthors(client, siteId);
    await writeAuthorsFile(config, siteId, listing);
    return { refreshed: true, listing };
  } catch (error) {
    if (!(error instanceof SiteAuthoringError)) throw error;
    onProgress(`${completed}, but ${AUTHORS_FILE_NAME} could not be refreshed: run 'authors list'.`);
    return { refreshed: false, listing };
  }
}

async function writeAuthorsFile(config, siteId, listing) {
  await ensureWorkspaceRoot(config);
  await writeWorkspaceJson(config.workspaceDir, AUTHORS_FILE_NAME, projectAuthorsForWorkspace(siteId, listing));
}

/** Gives the site's author-management refusals the stable codes the CLI documents. */
function translateAuthorsRefusal(error, handle) {
  if (!(error instanceof ApiError)) return error;
  for (const [wireField, field, code, fallback] of [
    ["HandleUnknown", "handle", "authors.handle_unknown", `This site has no author with the handle '${handle}'.`],
    ["AuthorLinked", "handle", "authors.author_linked", "This author is linked to a site member."],
    ["AuthorInUse", "handle", "authors.author_in_use", "A page or retained release credits this author."],
    ["HandleTaken", "handle", "authors.handle_taken", `A site author with the handle '${handle}' already exists.`],
    ["Handle", "handle", "authors.handle_invalid", `'${handle}' cannot be used as a handle.`],
    ["DisplayName", "name", "authors.name_invalid", "The name was refused."],
    ["Email", "email", "authors.email_invalid", "The email address was refused."],
    ["Link", "link", "authors.link_conflict", "Give a page or a web address for the byline link, not both."],
    ["LinkUrl", "linkUrl", "authors.link_url_invalid", "The byline link must be an absolute http or https address."],
    ["LinkPageResourceId", "linkPage", "authors.link_page_unknown", "The byline link is not a page on this site."],
    ["ImageId", "image", "authors.image_unknown", "The image is not in this site's media library."],
    ["SameAs", "sameAs", "authors.same_as_invalid", "The profile links must be absolute https addresses, at most 10."],
    ["Deployment", "deployment", "authors.deployment_refused", "The change could not queue the deployment it needs."],
  ]) {
    if (error.hasField(wireField)) {
      return new SiteAuthoringError(
        code,
        sanitizeDiagnostic(error.descriptionFor(wireField) ?? fallback, fallback),
        { field },
      );
    }
  }
  return error;
}
