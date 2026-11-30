import assert from "node:assert/strict";
import test from "node:test";

import { unservedFooterLinks } from "../src/chrome-input.js";

const page = (id, fields) => ({ pageId: id, resourceId: id, path: fields.path, title: fields.path, ...fields });
const ids = {
  live: "11111111-1111-4111-8111-111111111111",
  draft: "22222222-2222-4222-8222-222222222222",
  newLegal: "33333333-3333-4333-8333-333333333333",
  amendedLegal: "44444444-4444-4444-8444-444444444444",
  unknown: "55555555-5555-4555-8555-555555555555",
};
const pages = [
  page(ids.live, { path: "about", status: "PAGE_STATUS_PUBLISHED", templateType: "TEMPLATE_TYPE_FREE_FORM" }),
  page(ids.draft, { path: "draft", status: "PAGE_STATUS_DRAFT", templateType: "TEMPLATE_TYPE_FREE_FORM" }),
  page(ids.newLegal, { path: "privacy", status: "PAGE_STATUS_APPROVED", templateType: "TEMPLATE_TYPE_LEGAL", neverPublished: true }),
  // Published once, then an approved revision: staging still serves the published version.
  page(ids.amendedLegal, {
    path: "terms", status: "PAGE_STATUS_APPROVED", templateType: "TEMPLATE_TYPE_LEGAL", neverPublished: false,
  }),
];

// TR01433: a footer link whose page the next release will not carry prints as plain words, so it is named.
test("footer links to a page outside the release are named with the reason, and served pages are not", () => {
  const footer = {
    enabled: true,
    links: Object.values(ids).map((resourceId, index) => ({ id: `l${index}`, label: `Link ${index}`, pageResourceId: resourceId })),
  };
  assert.deepEqual(unservedFooterLinks(pages, footer).map(({ resourceId, reason }) => [resourceId, reason]), [
    [ids.draft, "page_not_approved"],
    [ids.newLegal, "legal_page_not_published"],
  ]);
  assert.deepEqual(unservedFooterLinks(pages, { ...footer, enabled: false }), []);
});

// TR01437: an inline link in the footer's rich text is named by its words, so a footer with several links points at
// the right one.
test("an inline footer link is named by its words, and a column link by its label", () => {
  const footer = {
    enabled: true,
    linkColumns: [{ groups: [{ links: [{ id: "c1", label: "Drafts", pageResourceId: ids.draft }] }] }],
    bottomContent: {
      paragraphs: [{ runs: [{ text: "© 2026. " }, { text: "Privacy policy", link: { pageResourceId: ids.newLegal } }] }],
    },
  };
  assert.deepEqual(unservedFooterLinks(pages, footer).map(({ label, reason }) => [label, reason]), [
    ["Drafts", "page_not_approved"],
    ["Privacy policy", "legal_page_not_published"],
  ]);
});
