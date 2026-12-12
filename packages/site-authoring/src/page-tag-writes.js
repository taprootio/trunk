import {
  getPage,
  getSiteAuthoringCapabilities,
  PAGE_STATUS_DRAFT,
  PAGE_STATUS_UNKNOWN,
  requireAuthoredTagSnapshot,
  wireAuthoredTagFields,
} from "./api.js";
import { authoredTagSlug } from "./_shared/authored-tag-names.js";
import { SiteAuthoringError } from "./errors.js";
import { CHECK_AREA, collectProblems } from "./problems.js";
import { ApiError } from "./transport.js";
import { projectAuthoredTagSnapshot } from "./typed-pages.js";
import { normalizePageBodyRevision } from "./workspace.js";

const TAG_PERMISSION = "site.tags.manage";

export function outgoingTagIntent(names, baseline) {
  if (names === undefined) return undefined;
  const slugs = names.map(authoredTagSlug).sort();
  if (Array.isArray(baseline) && slugs.length === baseline.length && slugs.every((slug, index) => slug === baseline[index])) {
    return undefined;
  }
  return { names, slugs };
}

function tagWritesPaused() {
  return new SiteAuthoringError(
    "pages.tag_writes_paused",
    "Taproot has paused authored tag writes. Omit 'tags' to send body edits, or ask an administrator to enable tagged writes.",
    { field: "tags" },
  );
}

function tagGrantRequired() {
  return new SiteAuthoringError(
    "pages.tag_grant_required",
    `This credential needs the '${TAG_PERMISSION}' permission to replace or clear authored tags.`,
    { field: "tags" },
  );
}

function requireTagWrites(capabilities) {
  if (capabilities === undefined) {
    throw new SiteAuthoringError(
      "pages.tag_writes_unsupported",
      "This Taproot server predates authored tag writes. Omit 'tags' to send body edits, or upgrade the server.",
      { field: "tags" },
    );
  }
  if (!capabilities.authoredTagWritesEnabled) throw tagWritesPaused();
  if (!capabilities.authoredTagWritesPermitted) throw tagGrantRequired();
}

function tagRevisionConflict(page, bodyChanged) {
  const changed = bodyChanged ? "body" : "authored tags";
  return new SiteAuthoringError(
    bodyChanged ? "pages.tag_body_revision_conflict" : "pages.tag_revision_conflict",
    `The site's ${changed} for '${page.pagePath || "/"}' changed since this workspace reconciled with it. `
      + `Back up '${page.file}', pull and reconcile with the current site version, then reapply your edits.`,
    { field: bodyChanged ? "expectedBodyRevision" : "expectedAuthoredTagRevision" },
  );
}

function v2BodyRevision(value) {
  const revision = normalizePageBodyRevision(value);
  return revision?.startsWith("v2:") ? revision : undefined;
}

async function readTagWriteFields(client, page) {
  const { tagIntent, tagUpdate } = page;
  if (tagUpdate === undefined) return wireAuthoredTagFields(tagIntent.names);

  const { target, tagBaseline, bodyRevision } = tagUpdate;
  const status = target.hasDraft ? PAGE_STATUS_DRAFT : target.status;
  if (status === PAGE_STATUS_UNKNOWN) {
    throw new SiteAuthoringError("api.page_status", `Taproot did not report an authoring status for '${page.file}'.`, {
      field: page.file,
    });
  }
  const current = await getPage(client, target.pageId, status);
  if (current.pageId !== target.pageId || current.status !== status) {
    throw new SiteAuthoringError("api.page_contract", `Taproot did not return the requested authoring version for '${page.file}'.`, {
      field: page.file,
    });
  }
  const snapshot = requireAuthoredTagSnapshot(current);
  const projected = projectAuthoredTagSnapshot(snapshot);
  if ("reason" in projected) {
    throw new SiteAuthoringError(
      "pages.tags_unrepresentable",
      `'${page.file}' has an authored tag set this CLI cannot write. ${projected.reason} `
        + "Omit 'tags' to send body edits while preserving the site's assignments.",
      { field: projected.field },
    );
  }

  const expectedBodyRevision = v2BodyRevision(current.bodyRevision);
  if (tagBaseline === undefined || v2BodyRevision(bodyRevision) === undefined) {
    throw new SiteAuthoringError(
      "pages.tag_revision_required",
      `Back up '${page.file}', reconcile it with 'taproot-site pull', then reapply your edits to replace its authored tags.`,
      { field: "tags" },
    );
  }
  if (expectedBodyRevision === undefined) {
    throw new SiteAuthoringError(
      "api.page_contract",
      `Taproot did not return a v2 body revision for '${page.file}'. Pull the page before replacing its authored tags.`,
      { field: "bodyRevision" },
    );
  }
  if (expectedBodyRevision !== bodyRevision) throw tagRevisionConflict(page, true);
  if (snapshot.revision !== tagBaseline.authoredTagRevision) throw tagRevisionConflict(page, false);
  return wireAuthoredTagFields(tagIntent.names, {
    expectedAuthoredTagRevision: snapshot.revision,
    expectedBodyRevision,
  });
}

/** Resolve every requested replacement before a command can enter its write phase. */
export async function preflightPageTagWrites(client, siteId, plan, confirmedCapabilities) {
  const tagged = plan.planned.filter((page) => page.tagIntent !== undefined);
  if (tagged.length === 0) return undefined;

  const capabilities = await collectProblems(plan.problems, { area: CHECK_AREA.pages, file: tagged[0].file }, async () => {
    const current = confirmedCapabilities ?? await getSiteAuthoringCapabilities(client, siteId);
    requireTagWrites(current);
    return current;
  });
  if (capabilities === undefined) return undefined;

  for (const page of tagged) {
    page.tagFields = await collectProblems(plan.problems, { area: CHECK_AREA.pages, file: page.file }, () =>
      readTagWriteFields(client, page));
  }
  return capabilities;
}

/** Match the server's in-transaction refusals to the same remedies as preflight. */
export function translatePageTagRefusal(error, page) {
  if (page.tagIntent === undefined || !(error instanceof ApiError)) return error;
  if (error.hasField("AuthoredTagWritesPaused")) return tagWritesPaused();
  if (error.hasField("AuthoredTagsPermission") || error.capability?.permission === TAG_PERMISSION) return tagGrantRequired();
  if (error.hasField("ExpectedBodyRevision")) return tagRevisionConflict(page, true);
  if (error.hasField("ExpectedAuthoredTagRevision")) return tagRevisionConflict(page, false);
  return error;
}

export function tagBaselineAfterWrite(previous, page, summary) {
  if (page.tagIntent !== undefined) {
    return { authoredTagRevision: summary.authoredTagRevision, authoredTagSlugs: page.tagIntent.slugs };
  }
  return {
    ...(previous?.authoredTagRevision === undefined ? {} : { authoredTagRevision: previous.authoredTagRevision }),
    ...(previous?.authoredTagSlugs === undefined ? {} : { authoredTagSlugs: previous.authoredTagSlugs }),
  };
}
