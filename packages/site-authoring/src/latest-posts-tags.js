import { authoredTagSlug } from "./_shared/authored-tag-names.js";
import { SiteAuthoringError } from "./errors.js";
import { CHECK_AREA, problemsOf } from "./problems.js";
import { contentDocuments, parseComponentData } from "./typed-pages.js";

function listingTags(document) {
  const tags = new Map();
  function visit(node) {
    if (node?.type === "componentBlock" && node.attrs?.componentType === "latest-posts") {
      const data = parseComponentData(node.attrs.componentData);
      const names = Array.isArray(data?.tags) ? data.tags : [];
      for (const [index, name] of names.entries()) {
        if (typeof name !== "string") continue;
        const slug = authoredTagSlug(name);
        if (!tags.has(slug)) tags.set(slug, { name, index });
      }
    }
    if (Array.isArray(node?.content)) node.content.forEach(visit);
  }
  for (const { doc } of contentDocuments(document)) visit(doc);
  return tags;
}

/** Pull records the whole catalog. Older or permission-limited pulls cannot prove an unknown tag. */
export function latestPostsTagProblems(pages, manifest, { sendingOnly = false } = {}) {
  const catalog = manifest.presentation?.authoredTagSlugs;
  if (!Array.isArray(catalog)) return [];
  const knownTags = new Set(catalog);
  // The catalog is from the last pull. A completed pages push leaves a newer per-page baseline.
  for (const page of manifest.pages) {
    if (Array.isArray(page?.baseline?.authoredTagSlugs)) {
      for (const slug of page.baseline.authoredTagSlugs) knownTags.add(slug);
    }
  }
  // A tag assigned by another page in this same selection will exist before deploy.
  for (const page of pages) {
    if (page.unchanged) continue;
    for (const slug of page.tagIntent?.slugs ?? []) knownTags.add(slug);
  }

  const problems = [];
  for (const page of pages) {
    if (sendingOnly && page.unchanged) continue;
    for (const [slug, { name, index }] of listingTags(page.document)) {
      if (knownTags.has(slug)) continue;
      const error = new SiteAuthoringError(
        "pages.latest_posts_tag_unknown",
        "'" + page.file + "' filters Latest Posts by tag " + JSON.stringify(name)
          + ", which is absent from the pulled tag catalog. Correct the spelling, assign it to a page in this push, "
          + "or pull again if the tag was added on the site.",
        { field: "tags[" + index + "]" },
      );
      problems.push(...problemsOf(error, { area: CHECK_AREA.pages, file: page.file }));
    }
  }
  return problems;
}
