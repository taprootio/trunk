import assert from "node:assert/strict";
import test from "node:test";
import {
  footerAuthoringV3Values, pageAuthoringV3Values, presentationAuthoringV3Field, presentationAuthoringV3Routing,
} from "../src/authoring-v3.js";
import { formPresentationHash } from "../src/form-references.js";

const block = (componentType, data) => ({ type: "componentBlock", attrs: { componentType, componentData: JSON.stringify(data) } });
const body = (...content) => ({ type: "doc", content });
const purpose = "taproot-legal:privacy";
const art = "0b5c6f7e-0000-4000-8000-000000000001";

test("page rollout values ignore ordinary sections, layout-only forms and literal near-miss links", () => {
  const legacy = body({ type: "section", content: [block("form", { formKey: "mail", layout: "compact" })] },
    block("form", { formKey: "mail", finePrint: { linkLabel: "Privacy", linkUrl: "/.taproot/legal/privacy" } }));
  assert.deepEqual(pageAuthoringV3Values(legacy), []);

  for (const [label, value] of Object.entries({
    section: body(block("section", { reusableKey: "contact" })),
    ctaPanel: body(block("cta", { compact: { borderWidth: 0 } })),
    compactArt: body(block("cta", { decoration: { compactDarkImage: { imageId: art } } })),
    formPanel: body(block("form", { formKey: "mail", compact: { edgeToEdge: true } })),
    directWidth: body(block("form", { formKey: "mail", width: "47.25" })),
    referenceWidth: body(block("form", { reusableKey: "mail", width: "reading" })),
    purpose: body(block("form", { formKey: "mail", finePrint: { linkLabel: "Privacy", linkUrl: purpose } })),
    facts: { template: "legal", data: { body: legacy, factsHash: `sha256:${"a".repeat(64)}` } },
  })) assert.equal(pageAuthoringV3Values(value).length, 1, label);
});

test("footer rollout values follow links rather than the position of surrounding prose", () => {
  const link = { externalUrl: purpose };
  const run = { text: "Privacy", link };
  const footer = { bottomContent: { paragraphs: [{ runs: [run] }] } };
  const changed = { bottomContent: { paragraphs: [{ runs: [{ text: "See " }, run] }] } };
  assert.deepEqual(footerAuthoringV3Values(footer), footerAuthoringV3Values(changed));
  assert.equal(footerAuthoringV3Values(changed).length, 1);
  changed.bottomContent.paragraphs[0].runs[1] = { ...run, link: { externalUrl: "/terms" } };
  assert.deepEqual(footerAuthoringV3Values(changed), []);
});

test("presentation rollout values cover changed reusable definitions and non-CTA choices", () => {
  const cta = { key: "offer", name: "Offer", cta: { data: { heading: "Buy" } } };
  const form = { key: "mail", name: "Mail", form: { formId: art, layout: "compact" } };
  const section = { key: "signup", name: "Signup", section: { data: { type: "section", content: body().content } } };
  const previousBlocks = [cta, form, section];
  const scenario = (changes) => presentationAuthoringV3Field([], {}, { previousBlocks, ...changes });
  assert.equal(scenario({ reusableBlocks: [{ ...cta, name: "New offer" }, form, section] }), undefined);
  assert.equal(scenario({ reusableBlocks: [cta, form] }), "settings/reusable-blocks.json");
  assert.equal(scenario({ reusableBlocks: [cta, { ...form, form: { ...form.form, compact: { borderWidth: 0 } } }, section] }),
    "settings/reusable-blocks.json");
  assert.equal(scenario({ articleEnd: { rules: [], defaultCtaKey: "offer" } }), undefined);
  assert.equal(scenario({ articleEnd: { rules: [], defaultCtaKey: "signup" } }), "settings/article-end.json");
  assert.equal(scenario({ articleEnd: { rules: [{ template: "article", ctaKey: "mail" }] } }), "settings/article-end.json");
});

test("page rollout and revision fences tie widths to direct form identity or reusable key", () => {
  const placed = (data) => block("form", data);
  const first = placed({ formKey: "mail", width: "47.50" });
  const second = placed({ reusableKey: "mail", width: "content" });
  const legacy = body(placed({ reusableKey: "mail" }));
  assert.deepEqual(pageAuthoringV3Values(legacy), []);
  assert.equal(formPresentationHash(legacy), undefined);

  const previous = body(first, second);
  const reordered = body(second, placed({ formKey: "mail", width: "47.5" }));
  const swapped = body(placed({ formKey: "mail", width: "content" }), placed({ reusableKey: "mail", width: "47.5" }));
  assert.deepEqual(pageAuthoringV3Values(previous), pageAuthoringV3Values(reordered));
  assert.notDeepEqual(pageAuthoringV3Values(previous), pageAuthoringV3Values(swapped));
  assert.equal(formPresentationHash(previous), formPresentationHash(reordered));
  assert.notEqual(formPresentationHash(previous), formPresentationHash(swapped));
});

test("presentation routing carries retained width data without requiring activation", () => {
  const width = { setting: "formBoxWidth", value: "content" };
  const empty = { authoringV3: false, authoringV3Field: undefined };
  assert.deepEqual(presentationAuthoringV3Routing([], {}, {}, {}), empty);
  assert.deepEqual(presentationAuthoringV3Routing([width], {}, {}, {}), {
    authoringV3: true, authoringV3Field: "formBoxWidth",
  });
  const current = { sitePublishingPreferences: { formBoxWidth: "content" } };
  assert.deepEqual(presentationAuthoringV3Routing([], current, {}, {}), empty);
  assert.deepEqual(presentationAuthoringV3Routing([width], current, {}, {}), {
    authoringV3: true, authoringV3Field: undefined,
  });

  const form = { key: "mail", name: "Mail", form: { formId: art, width: "reading" } };
  const section = { key: "band", name: "Band", section: {
    data: { type: "section", content: [block("form", { reusableKey: "mail", width: "47.25" })] },
  } };
  const retargeted = { ...form, form: { ...form.form, formId: "33333333-3333-4333-8333-333333333333" } };
  const route = proposed => presentationAuthoringV3Routing([], {}, { previousBlocks: [form], reusableBlocks: [proposed] }, {});
  assert.deepEqual(route(retargeted), { authoringV3: true, authoringV3Field: undefined });
  assert.equal(route({ ...retargeted, key: "another" }).authoringV3Field, "settings/reusable-blocks.json");
  assert.equal(route({ ...form, form: { ...form.form, width: "content" } }).authoringV3Field, "settings/reusable-blocks.json");
  for (const block of [form, section]) {
    assert.deepEqual(presentationAuthoringV3Routing([], {}, { reusableBlocks: [block], previousBlocks: [block] }, {}), {
      authoringV3: true, authoringV3Field: undefined,
    });
  }
});
