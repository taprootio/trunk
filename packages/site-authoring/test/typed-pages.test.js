import { assertTimeCloseTo } from "../test-support/timing.js";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runCli } from "../src/cli.js";
import { LIMITS } from "../src/constants.js";
import { markdownToProseMirror, validateDocument } from "../src/content/index.js";
import { getPageTypeReference } from "../src/reference-help.js";
import { RECIPE_STEP_CONTRACT } from "../src/_shared/recipe-step-contract.js";
import { requireDeclaredCardContext } from "../src/theme-validation.js";
import { formatTypedPageReference } from "../src/typed-page-reference.js";
import {
  contentDocuments,
  documentImageIds,
  documentTemplate,
  folderCardContext,
  frontMatterKeysFor,
  typedDocumentFromJson,
  typedDocumentFromMarkdown,
  unsupportedRestrictedNode,
  usedImageIds,
  unusedCoverImageId,
  wirePageFields,
  wireTemplate,
  workspaceDocumentFromPage,
} from "../src/typed-pages.js";
import { validateWorkspacePageDocument, validateWorkspacePageSource } from "../src/verbs/pages-push.js";
import { pageContentKey, pageEntryMetadata, workspaceContentHash } from "../src/workspace.js";

const CONTENT = Object.freeze({ markdownToProseMirror, validateDocument });
const PLACE_ID = "0198a3f2-7c4e-7a10-9b2d-3f6e5d4c3b2a";
const COVER_ID = "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1";
const IMAGE_ONE = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1";
const IMAGE_TWO = "b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2";

const MEDIA = {
  media: {
    "media/cover.jpg": { imageId: COVER_ID, width: 1600, height: 900, alt: "Cover" },
    "media/one.jpg": { imageId: IMAGE_ONE, width: 1200, height: 800, alt: "One" },
    "media/two.jpg": { imageId: IMAGE_TWO, width: 800, height: 1200, alt: "Two" },
  },
};

const RECIPE = `---
title: Lemon bars
path: lemon-bars
template: recipe
displayDate: 2021-06-14
coverImage: media/cover.jpg
prepTimeMinutes: 15
cookTimeMinutes: 35
servings: 16
recipeCategory: Dessert
---

Bright and **tart**.

![Cover](media/cover.jpg)

## Ingredients

### Crust

- 2 cups flour
- 1/2 cup sugar

### Filling

- 4 eggs

## Instructions

1. Mix the crust.
2. Bake for 20 minutes.

   Cool completely.

### Finish

1. Dust with sugar.
`;

async function workspaceWith(context, files) {
  const base = await mkdtemp(path.join(os.tmpdir(), "taproot-typed-pages-"));
  context.after(() => rm(base, { recursive: true, force: true }));
  const workspaceDir = await realpath(base);
  await mkdir(path.join(workspaceDir, "pages"), { recursive: true });
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(workspaceDir, "pages", name), text);
  return workspaceDir;
}

async function readSource(context, name, text) {
  const workspaceDir = await workspaceWith(context, { [name]: text });
  return await validateWorkspacePageSource({
    workspaceDir,
    file: `pages/${name}`,
    mediaManifest: MEDIA,
    content: CONTENT,
  });
}

/** What the API's JSON keeps: proto3 drops every default value. */
function omitDefaults(value) {
  if (Array.isArray(value)) return value.map(omitDefaults);
  // A ProseMirror document rides in a Struct, whose members are all kept.
  if (value === null || typeof value !== "object" || value.type === "doc") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, child]) => child !== "" && child !== 0 && child !== false)
      .map(([key, child]) => [key, omitDefaults(child)]),
  );
}

/** A `GetPageById` response for a document, the way the site would echo it back. */
function pageEcho(document_) {
  const template = wireTemplate(document_);
  return {
    displayDate: document_.displayDate,
    coverImageId: document_.coverImageId,
    template: Object.fromEntries(
      Object.entries(template).map(([key, value]) => [key, key.endsWith("Data") ? omitDefaults(value) : value]),
    ),
  };
}

test("a recipe source becomes structured ingredients, grouped steps, and page fields", async (context) => {
  const page = await readSource(context, "lemon-bars.md", RECIPE);
  const document_ = page.document;

  assert.equal(documentTemplate(document_), "recipe");
  assert.equal(document_.displayDate, "2021-06-14");
  assert.equal(document_.coverImageId, COVER_ID);
  assert.deepEqual(Object.keys(document_), ["template", "displayDate", "coverImageId", "data"]);
  const { data } = document_;
  assertTimeCloseTo(data.prepTimeMinutes * 60, 15 * 60, "seconds");
  assert.equal(data.servings, 16);
  assert.equal(data.recipeCategory, "Dessert");
  assert.equal(data.recipeCuisine, "");
  assert.deepEqual(
    data.ingredientGroups.map((group) => [group.name, group.ingredients.map((entry) => entry.rawText)]),
    [["Crust", ["2 cups flour", "1/2 cup sugar"]], ["Filling", ["4 eggs"]]],
  );
  assert.deepEqual(data.ingredientGroups[0].ingredients[0], {
    rawText: "2 cups flour",
    quantity: "",
    unit: "",
    name: "",
    parsed: false,
  });
  assert.deepEqual(data.instructionSections.map((section) => [section.name, section.stepBodies.length]), [
    ["", 2],
    ["Finish", 1],
  ]);
  // A step keeps its continuation paragraph rather than dropping it.
  assert.equal(data.instructionSections[0].stepBodies[1].content.length, 2);
  assert.equal(data.introductionBody.type, "doc");

  const wire = wireTemplate(document_);
  assert.equal(wire.templateType, "TEMPLATE_TYPE_RECIPE");
  assert.equal(wire.templateVersion, "1.0");
  assert.deepEqual(wire.recipeData, data);
  assert.deepEqual(wirePageFields(document_), { displayDate: "2021-06-14", coverImageId: COVER_ID });
  assert.equal(contentDocuments(document_).length, 4);
  await validateWorkspacePageDocument({
    workspaceDir: "/unused",
    siteId: "unused",
    file: "pages/lemon-bars.md",
    document: document_,
    content: CONTENT,
    getSharedThemeContexts: async () => new Set(),
  });
});

test("an article and a place review keep their body, and a review maps its rating to the wire enum", async (context) => {
  const article = (await readSource(
    context,
    "story.md",
    "---\ntitle: Story\npath: story\ntemplate: article\ndisplayDate: 2019-02-03\n---\n\nOnce upon a time.\n",
  )).document;
  assert.deepEqual(Object.keys(article), ["template", "displayDate", "data"]);
  assert.equal(wireTemplate(article).articleData.body.type, "doc");
  assert.deepEqual(wirePageFields(article), { displayDate: "2019-02-03" });

  const review = (await readSource(
    context,
    "cafe.md",
    `---\ntitle: Cafe\npath: cafe\ntemplate: place-review\nplaceId: ${PLACE_ID}\nrating: will-return\n---\n\nGreat.\n`,
  )).document;
  const wire = wireTemplate(review);
  assert.equal(wire.templateType, "TEMPLATE_TYPE_PLACE_REVIEW");
  assert.equal(wire.placeReviewData.rating, "PLACE_REVIEW_RATING_WILL_RETURN");
  assert.equal(wire.placeReviewData.placeId, PLACE_ID);
  // The document itself keeps the author's word, so a pull-edit-push cycle
  // does not rewrite it.
  assert.equal(review.data.rating, "will-return");
  assert.deepEqual(wirePageFields(review), {});
});

test("an album lists its images under the Images heading and resolves them through the media manifest", async (context) => {
  const album = (await readSource(
    context,
    "trip.md",
    "---\ntitle: Trip\npath: trip\ntemplate: album\nseamless: true\nborderWidth: 4\n---\n\nA weekend away.\n\n"
      + "## Images\n\n![Sunrise](media/one.jpg)\n![Dusk](./media/two.jpg)\n",
  )).document;
  assert.deepEqual(album.data.images, [
    { imageId: IMAGE_ONE, caption: "Sunrise", width: 1200, height: 800 },
    { imageId: IMAGE_TWO, caption: "Dusk", width: 800, height: 1200 },
  ]);
  assert.equal(album.data.seamless, true);
  assert.equal(album.data.borderWidth, 4);
  assert.deepEqual(documentImageIds(album), [IMAGE_ONE, IMAGE_TWO]);
  assert.equal(wireTemplate(album).albumData.images.length, 2);
});

test("the document a page read projects to is the one its source produced, byte for byte", async (context) => {
  const sources = {
    "lemon-bars.md": RECIPE,
    "trip.md": "---\ntitle: Trip\npath: trip\ntemplate: album\ncoverImage: media/one.jpg\n---\n\n## Images\n\n"
      + "![Sunrise](media/one.jpg)\n",
    "story.md": "---\ntitle: Story\npath: story\ntemplate: article\n---\n\nOnce.\n",
    "cafe.md":
      `---\ntitle: Cafe\npath: cafe\ntemplate: place-review\nplaceId: ${PLACE_ID}\nrating: might-return\n---\n\nFine.\n`,
  };
  for (const [name, text] of Object.entries(sources)) {
    const document_ = (await readSource(context, name, text)).document;
    const pulled = workspaceDocumentFromPage(pageEcho(document_));
    assert.equal(JSON.stringify(pulled, undefined, 2), JSON.stringify(document_, undefined, 2), name);
    // Pulling what a push sent, then pushing that, changes nothing.
    assert.deepEqual(wireTemplate(pulled), wireTemplate(document_), name);
    assert.deepEqual(typedDocumentFromJson(pulled, name), pulled, name);
  }
});

test("pull keeps only what the site reports, and a page it cannot read yields nothing", () => {
  assert.equal(workspaceDocumentFromPage({ template: { templateType: "TEMPLATE_TYPE_ARTICLE" } }), undefined);
  assert.equal(
    workspaceDocumentFromPage({ template: { templateType: "TEMPLATE_TYPE_LEGAL", legalDocumentData: {} } }),
    undefined,
  );
  assert.equal(
    workspaceDocumentFromPage({
      template: {
        templateType: "TEMPLATE_TYPE_PLACE_REVIEW",
        placeReviewData: { placeId: PLACE_ID, body: { type: "doc", content: [] } },
      },
    }),
    undefined,
    "a review with no rating is not a document this package can round-trip",
  );
  // The API's JSON omits defaults; the projection writes them back so two
  // reads of one page cannot differ in which keys exist.
  const recipe = workspaceDocumentFromPage({
    template: {
      templateType: "TEMPLATE_TYPE_RECIPE",
      recipeData: {
        ingredientGroups: [{ ingredients: [{ rawText: "1 egg" }] }],
        instructionSections: [{ stepBodies: [{ type: "doc", content: [] }] }],
      },
    },
  });
  assert.deepEqual(recipe.data.ingredientGroups, [{
    name: "",
    ingredients: [{ rawText: "1 egg", quantity: "", unit: "", name: "", parsed: false }],
  }]);
  assert.equal(recipe.data.servings, 0);
});

test("a source is refused before anything is sent when its shape cannot be sent", async (context) => {
  const cases = [
    ["unknown template", "---\ntitle: T\npath: t\ntemplate: poem\n---\n\nx\n", "pages.template_unknown"],
    [
      "a field of another template",
      "---\ntitle: T\npath: t\ntemplate: article\nservings: 4\n---\n\nx\n",
      "pages.front_matter_unknown",
    ],
    [
      "typed fields on a free-form page",
      "---\ntitle: T\npath: t\ndisplayDate: 2020-01-01\n---\n\nx\n",
      "pages.front_matter_unknown",
    ],
    [
      "an impossible date",
      "---\ntitle: T\npath: t\ntemplate: article\ndisplayDate: 2021-02-30\n---\n\nx\n",
      "pages.display_date_invalid",
    ],
    [
      "an unresolved cover",
      "---\ntitle: T\npath: t\ntemplate: article\ncoverImage: media/nope.jpg\n---\n\nx\n",
      "media.unresolved_reference",
    ],
    [
      "a review without a place",
      "---\ntitle: T\npath: t\ntemplate: place-review\nrating: will-return\n---\n\nx\n",
      "pages.place_review_invalid",
    ],
    [
      "a review with a made-up rating",
      `---\ntitle: T\npath: t\ntemplate: place-review\nplaceId: ${PLACE_ID}\nrating: great\n---\n\nx\n`,
      "pages.document_shape",
    ],
    ["an empty article", "---\ntitle: T\npath: t\ntemplate: article\n---\n\n\n", "content.markdown_empty"],
    [
      "a non-numeric count",
      "---\ntitle: T\npath: t\ntemplate: recipe\nservings: many\n---\n\n## Ingredients\n\n- egg\n\n## Instructions\n\n1. Cook.\n",
      "pages.front_matter_value_invalid",
    ],
    [
      "an album with no Images section",
      "---\ntitle: T\npath: t\ntemplate: album\n---\n\nx\n",
      "pages.album_sections_invalid",
    ],
    [
      "an album with a stray line",
      "---\ntitle: T\npath: t\ntemplate: album\n---\n\n## Images\n\nnot an image\n",
      "pages.album_section_invalid",
    ],
    [
      "an album with no images",
      "---\ntitle: T\npath: t\ntemplate: album\n---\n\n## Images\n\n",
      "pages.album_images_missing",
    ],
    [
      "a recipe with an extra section",
      "---\ntitle: T\npath: t\ntemplate: recipe\n---\n\n## Ingredients\n\n- egg\n\n## Instructions\n\n1. Cook.\n\n## Notes\n\nKeep cold.\n",
      "pages.recipe_sections_invalid",
    ],
    [
      "a recipe with prose among the ingredients",
      "---\ntitle: T\npath: t\ntemplate: recipe\n---\n\n## Ingredients\n\nsome egg\n\n## Instructions\n\n1. Cook.\n",
      "pages.recipe_section_invalid",
    ],
    [
      "a recipe with no steps",
      "---\ntitle: T\npath: t\ntemplate: recipe\n---\n\n## Ingredients\n\n- egg\n\n## Instructions\n\n",
      "pages.recipe_incomplete",
    ],
  ];
  for (const [label, text, code] of cases) {
    await assert.rejects(readSource(context, "page.md", text), { code }, label);
  }
});

test("a .pm.json source is held to the same shape, and unknown fields are refused rather than dropped", () => {
  const good = {
    template: "article",
    displayDate: "2020-05-05",
    coverImageId: COVER_ID,
    data: { body: { type: "doc", content: [{ type: "paragraph" }] } },
  };
  assert.deepEqual(typedDocumentFromJson(good, "pages/a.pm.json"), good);
  for (
    const [label, bad] of [
      ["an unknown top-level field", { ...good, extra: 1 }],
      ["an unknown data field", { ...good, data: { ...good.data, place: { placeId: PLACE_ID } } }],
      ["the free-form template as a wrapper", { ...good, template: "free-form" }],
      ["a body that is not a document", { ...good, data: { body: "text" } }],
      ["a body with no content", { ...good, data: { body: { type: "doc", content: [] } } }],
      ["a cover that is not an id", { ...good, coverImageId: "nope" }],
      ["an unknown template", { ...good, template: "poem" }],
    ]
  ) {
    assert.throws(() => typedDocumentFromJson(bad, "pages/a.pm.json"), Error, label);
  }
  assert.equal(typedDocumentFromJson({ ...good, coverImageId: "" }, "pages/a.pm.json").coverImageId, "");
});

test("every worked example in the page-type reference is a valid source, and its two forms agree", async (context) => {
  for (const type of ["article", "recipe", "album", "place-review"]) {
    let output = "";
    let errors = "";
    const exitCode = await runCli({
      arguments_: ["help", "page", type, "--json"],
      environment: {},
      stdout: { write: (chunk) => { output += chunk; } },
      stderr: { write: (chunk) => { errors += chunk; } },
    });
    assert.equal(exitCode, 0, errors || output);
    const { page: reference } = JSON.parse(output);
    assert.equal(reference.type, type);
    const workspaceDir = await workspaceWith(context, { [`${type}.md`]: reference.markdown.example });
    const fromMarkdown = await validateWorkspacePageSource({
      workspaceDir,
      file: `pages/${type}.md`,
      mediaManifest: {
        media: {
          "media/trailhead.jpg": { imageId: COVER_ID, width: 1600, height: 900 },
          "media/dock.jpg": { imageId: IMAGE_ONE, width: 1600, height: 900 },
          "media/canoes.jpg": { imageId: IMAGE_TWO, width: 1600, height: 900 },
        },
      },
      content: CONTENT,
    });
    assert.equal(documentTemplate(fromMarkdown.document), type);
    // The worked example must also pass the checks a push runs, cover-image rule included.
    await validateWorkspacePageDocument({
      workspaceDir,
      siteId: "unused",
      file: `pages/${type}.md`,
      document: fromMarkdown.document,
      content: CONTENT,
      getSharedThemeContexts: async () => new Set(),
    });
    // The .pm.json example is the same page in its pulled form.
    const json = typedDocumentFromJson(reference.document.example, `${type}.pm.json`);
    assert.equal(documentTemplate(json), type);
    for (const { doc } of contentDocuments(json)) assert.deepEqual(CONTENT.validateDocument(doc).errors, []);
    if (type === "article") {
      assert.match(reference.document.note, /componentType section.*reusableKey.*help sections/u);
      for (const { data: { body } } of [fromMarkdown.document, json]) {
        const opening = body.content.slice(0, 5);
        assert.deepEqual(opening.map(({ type }) => type), [
          "paragraph", "componentBlock", "paragraph", "componentBlock", "paragraph",
        ]);
        assert.deepEqual(opening.filter(({ type }) => type === "componentBlock").map(({ attrs }) => ({
          type: attrs.componentType,
          data: JSON.parse(attrs.componentData),
        })), [
          { type: "form", data: { formKey: "newsletter", layout: "compact" } },
          {
            type: "cta",
            data: { heading: "Plan your hike", buttonText: "See the trail guide", buttonUrl: "/trail-guide" },
          },
        ]);
      }
    }
    // Every front-matter field the reference lists is one the parser accepts.
    const listed = reference.workspace.formats[0].metadata.map((field) => field.name);
    assert.deepEqual(listed, frontMatterKeysFor(type));
  }
});

test("an introduction the site returns empty is not a document, and a blank one still validates", async () => {
  const listed = (introductionBody) =>
    workspaceDocumentFromPage({
      template: {
        templateType: "TEMPLATE_TYPE_ALBUM",
        albumData: { introductionBody, images: [{ imageId: IMAGE_ONE }] },
      },
    });
  assert.equal("introductionBody" in listed({ type: "doc", content: [] }).data, false);
  const blank = listed({ type: "doc", content: [{ type: "paragraph" }] });
  assert.equal(blank.data.introductionBody.content.length, 1);
  // The editor saves that blank paragraph for every album with no introduction,
  // so pushing a pulled album back must not trip the empty-document rule.
  await validateWorkspacePageDocument({
    workspaceDir: "/unused",
    siteId: "unused",
    file: "pages/album.pm.json",
    document: blank,
    content: CONTENT,
    getSharedThemeContexts: async () => new Set(),
  });
});

test("introductions keep the wider typed-page vocabulary and recipe steps use their own contract", async () => {
  const paragraph = { type: "paragraph", content: [{ type: "text", text: "x" }] };
  const section = { type: "section", attrs: {}, content: [paragraph] };
  const inlineFacts = { type: "inlineFacts", attrs: { items: [{ value: "1", label: "x" }] } };
  const image = { imageId: IMAGE_ONE, caption: "", width: 1, height: 1 };
  const validate = (document_) =>
    validateWorkspacePageDocument({
      workspaceDir: "/unused",
      siteId: "unused",
      file: "pages/page.pm.json",
      document: document_,
      content: CONTENT,
      getSharedThemeContexts: async () => new Set(),
    });
  const refusal = { code: "pages.node_unsupported_for_template" };

  await assert.rejects(
    validate({ template: "album", data: { introductionBody: { type: "doc", content: [section] }, images: [image] } }),
    refusal,
  );
  await assert.rejects(
    validate({
      template: "recipe",
      data: {
        ingredientGroups: [{ name: "", ingredients: [{ rawText: "egg" }] }],
        instructionSections: [{ name: "", stepBodies: [{ type: "doc", content: [inlineFacts] }] }],
      },
    }),
    { code: "pages.recipe_step_unsupported" },
  );
  // A table is fine at the root of an introduction and refused inside a list.
  const table = (rows) => ({ type: "table", content: rows });
  assert.equal(unsupportedRestrictedNode({ type: "doc", content: [table([])] }), undefined);
  assert.equal(
    unsupportedRestrictedNode({
      type: "doc",
      content: [{ type: "bulletList", content: [{ type: "listItem", content: [table([])] }] }],
    }),
    "table",
  );
  // An article body has no such limit: the API accepts what a free-form page does.
  await validate({ template: "article", data: { body: { type: "doc", content: [section] } } });
});

test("a display date must be a real date the API can parse", async (context) => {
  for (const bad of ["2024-13-01", "2023-02-29", "0000-01-01", "2024-00-10", "2024-04-31", "24-01-01"]) {
    await assert.rejects(
      readSource(context, "page.md", `---\ntitle: T\npath: t\ntemplate: article\ndisplayDate: ${bad}\n---\n\nx\n`),
      { code: "pages.display_date_invalid" },
      bad,
    );
  }
  for (const good of ["2024-02-29", "0001-01-01", "9999-12-31", "2000-02-29"]) {
    const page = await readSource(
      context,
      "page.md",
      `---\ntitle: T\npath: t\ntemplate: article\ndisplayDate: ${good}\n---\n\nx\n`,
    );
    assert.equal(page.document.displayDate, good);
  }
});

test("a display author is a site author's handle: set, cleared or absent, in both source formats", async (context) => {
  const markdown = (line) => `---\ntitle: T\npath: t\ntemplate: article\n${line}---\n\nx\n`;
  const set = (await readSource(context, "set.md", markdown("displayAuthor: Jane-Doe\n"))).document;
  const cleared = (await readSource(context, "cleared.md", markdown('displayAuthor: ""\n'))).document;
  const absent = (await readSource(context, "absent.md", markdown(""))).document;

  // The handle is folded, an empty value is kept so a push clears, and an absent key stays absent.
  assert.equal(set.displayAuthor, "jane-doe");
  assert.deepEqual(wirePageFields(set), { displayAuthor: "jane-doe" });
  assert.equal(cleared.displayAuthor, "");
  assert.deepEqual(wirePageFields(cleared), { displayAuthor: "" });
  assert.equal("displayAuthor" in absent, false);
  assert.deepEqual(wirePageFields(absent), {});
  assert.deepEqual(Object.keys(typedDocumentFromJson({ template: "article", displayAuthor: "a", data: absent.data }, "p.pm.json")), [
    "template",
    "displayAuthor",
    "data",
  ]);

  // Every handle names an author, so `none` survives a pull and the document round trip.
  const pulled = workspaceDocumentFromPage({ displayAuthor: "none", ...pageEcho(absent) }, "TEMPLATE_TYPE_ARTICLE");
  assert.equal(pulled.displayAuthor, "none");
  assert.deepEqual(typedDocumentFromJson(pulled, "p.pm.json"), pulled);
  assert.equal("displayAuthor" in workspaceDocumentFromPage({ displayAuthor: "", ...pageEcho(absent) }, "TEMPLATE_TYPE_ARTICLE"), false);

  // A member's email address and text that is no handle are refused, in either format.
  for (const bad of ["owner@example.com", "Not A Handle", "double--hyphen"]) {
    await assert.rejects(readSource(context, "bad.md", markdown(`displayAuthor: ${bad}\n`)), {
      code: "pages.display_author_invalid",
    });
    assert.throws(() => typedDocumentFromJson({ template: "article", displayAuthor: bad, data: absent.data }, "p.pm.json"), {
      code: "pages.display_author_invalid",
    });
  }
});

test("both person keys are front-matter keys of the byline and free-form templates", () => {
  for (const template of ["article", "album", "recipe", "place-review", "free-form"]) {
    for (const key of ["displayAuthor", "structuredDataPerson"]) {
      assert.ok(frontMatterKeysFor(template).includes(key), `${template} ${key}`);
    }
  }
  for (const template of ["generated", "legal"]) {
    for (const key of ["displayAuthor", "structuredDataPerson"]) {
      assert.equal(frontMatterKeysFor(template).includes(key), false, `${template} ${key}`);
    }
  }
});

test("structuredDataPerson is true or false, goes to the wire only when declared, and a pull writes it only for false", async (context) => {
  const markdown = (line) => `---\ntitle: T\npath: t\ntemplate: article\n${line}---\n\nx\n`;
  const off = (await readSource(context, "off.md", markdown("structuredDataPerson: false\n"))).document;
  const on = (await readSource(context, "on.md", markdown('structuredDataPerson: "true"\n'))).document;
  const absent = (await readSource(context, "absent.md", markdown(""))).document;

  assert.equal(off.structuredDataPerson, false);
  assert.deepEqual(wirePageFields(off), { structuredDataPerson: false });
  assert.deepEqual(wirePageFields(on), { structuredDataPerson: true });
  assert.deepEqual(wirePageFields(absent), {});
  assert.equal(
    typedDocumentFromJson({ template: "article", structuredDataPerson: false, data: absent.data }, "p.pm.json")
      .structuredDataPerson,
    false,
  );
  for (const bad of ["yes", "False", "1", "null", '""']) {
    await assert.rejects(readSource(context, "bad.md", markdown(`structuredDataPerson: ${bad}\n`)), {
      code: "pages.structured_data_person_invalid",
    });
  }
  for (const bad of ["false", "true", 0, null]) {
    assert.throws(
      () => typedDocumentFromJson({ template: "article", structuredDataPerson: bad, data: absent.data }, "p.pm.json"),
      { code: "pages.structured_data_person_invalid" },
    );
  }
  const pulled = (structuredDataPerson) =>
    workspaceDocumentFromPage({ structuredDataPerson, ...pageEcho(absent) }, "TEMPLATE_TYPE_ARTICLE");
  assert.equal(pulled(false).structuredDataPerson, false);
  assert.equal("structuredDataPerson" in pulled(true), false);
  assert.equal("structuredDataPerson" in pulled(undefined), false);
  assert.deepEqual(typedDocumentFromJson(pulled(false), "p.pm.json"), pulled(false));
});

test("reports every unsupported Markdown recipe block by section, step and source line", async (context) => {
  const lines = [
    "---",
    "title: Recipe",
    "path: recipe",
    "template: recipe",
    "---",
    "",
    "> A quote is allowed here.",
    "",
    "## Ingredients",
    "",
    "- eggs",
    "",
    "## Instructions",
    "",
    "### Bake",
    "",
    "1. Mix.",
    "",
    "   > A quote",
    "",
    "   - a bullet",
    "",
    "   1. a substep",
    "",
    "   ### A heading",
    "",
    "   ---",
    "",
    "   ![No upload](/missing.jpg)",
    "",
    "   | First | Second |",
    "   | ----- | ------ |",
    "   | A | B |",
    "",
    "   ```js",
    "   3. this is code",
    "   ```",
    "",
    "2. ```component:spacer",
    "   {}",
    "   ```",
    "",
    "3. ```inline-facts",
    "   []",
    "   ```",
    "",
    "   :::section {}",
    "   Outside step structure",
    "   :::",
    "",
    "   :::columns {}",
    "   :::endcolumns",
    "",
    '4. Read [the guide](/baking){class="custom"}.',
  ];
  const expected = [
    ["   > A quote", 1, "contains a quote"],
    ["   - a bullet", 1, "contains a bulleted list. Move it to the introduction or make it a paragraph."],
    ["   1. a substep", 1, "contains a numbered list"],
    ["   ### A heading", 1, "contains a heading"],
    ["   ---", 1, "contains a horizontal rule. Remove it from the step."],
    ["   ![No upload](/missing.jpg)", 1, "contains an image. Move it to the introduction."],
    ["   | First | Second |", 1, "contains a table"],
    ["   ```js", 1, "contains a code block"],
    ["2. ```component:spacer", 2, "contains a component. Move it to the introduction."],
    ["3. ```inline-facts", 3, "contains inline facts"],
    ["   :::section {}", 3, "contains a section"],
    ["   :::columns {}", 3, "contains a columns layout"],
    ['4. Read [the guide](/baking){class="custom"}.', 4, "does not support the class attribute"],
  ];
  await assert.rejects(readSource(context, "recipe.md", lines.join("\r\n")), error => {
    assert.equal(error.code, "pages.recipe_step_unsupported");
    assert.equal(error.problems.length, expected.length);
    for (const [index, [text, step, kind]] of expected.entries()) {
      const problem = error.problems[index];
      assert.equal(problem.code, error.code);
      assert.equal(problem.file, "pages/recipe.md");
      assert.equal(problem.line, lines.indexOf(text) + 1);
      assert.equal(problem.field, `data.instructionSections[0].stepBodies[${step - 1}]`);
      assert.ok(problem.message.includes(`section 1 ('Bake'), step ${step} (line ${problem.line})`), problem.message);
      assert.ok(problem.message.endsWith(kind) || problem.message.includes(kind + "."), problem.message);
    }
    return true;
  });
});

test("reports each inline recipe issue on its original line within a multiline mark", async (context) => {
  const inlineImage = "   together around ![first](/first.png)**. Read [the guide](/baking){class=\"custom\"";
  const continuation = "   style=\"color\"} then add ![second](/second.png) and [the source](custom://[).";
  const lines = [
    "---", "title: Recipe", "path: recipe", "template: recipe", "---",
    "", "## Ingredients", "", "- beans", "", "## Instructions",
    "", "### Mix", "", "1. **Stir the ingredients",
    inlineImage, continuation,
  ];
  await assert.rejects(readSource(context, "recipe.md", lines.join("\n")), error => {
    assert.equal(error.code, "pages.recipe_step_unsupported");
    assert.deepEqual(error.problems.map(({ line }) => line), [16, 16, 17, 17, 17]);
    assert.match(error.problems[0].message, /contains an inline image\. Move it to the introduction\.$/u);
    assert.match(error.problems[1].message, /does not support the class attribute/u);
    assert.match(error.problems[2].message, /does not support the style attribute/u);
    assert.match(error.problems[3].message, /contains an inline image\. Move it to the introduction\.$/u);
    assert.match(error.problems[4].message, /A link destination must be a safe/u);
    assert.ok(error.problems.every(problem => problem.field === "data.instructionSections[0].stepBodies[0]"));
    return true;
  });

  const allowed = await readSource(context, "recipe.md", [
    ...lines.slice(0, 15), "   together** then cook.",
  ].join("\n"));
  assert.deepEqual(allowed.document.data.instructionSections[0].stepBodies[0].content[0].content, [
    { type: "text", text: "Stir the ingredients together", marks: [{ type: "bold" }] },
    { type: "text", text: " then cook." },
  ]);
});

test("a malformed recipe block does not hide inline problems on either side", async context => {
  const lines = [
    "---", "title: Recipe", "path: recipe", "template: recipe", "---",
    "", "## Ingredients", "", "- beans", "", "## Instructions",
    "1. Mix ![a photo](a.png).",
    "   | malformed row |",
    "   Stir <i>slowly</i>.",
  ];
  await assert.rejects(readSource(context, "recipe.md", lines.join("\n")), error => {
    assert.equal(error.code, "pages.recipe_step_unsupported");
    assert.deepEqual(error.problems.map(({ line }) => line), [12, 13, 14, 14]);
    assert.match(error.problems[0].message, /contains an inline image\. Move it to the introduction\.$/u);
    assert.match(error.problems[1].message, /malformed pipe table/u);
    assert.match(error.problems[2].message, /Inline HTML/u);
    return true;
  });
});

test("reports disallowed recipe JSON nodes, marks and attributes without hiding later steps", () => {
  const page = structuredClone(getPageTypeReference("recipe").document.example);
  const unsupported = [
    "heading", "bulletList", "orderedList", "table", "blockquote", "taprootImage", "componentBlock",
    "codeBlock", "horizontalRule", "section", "columns", "inlineFacts", "integrationFragment", "integrationPlacement",
  ];
  page.data.instructionSections = [{
    name: "Cook",
    stepBodies: [{
      type: "doc",
      content: unsupported.map(type => ({ type })),
    }, {
      type: "doc",
      content: [{
        type: "paragraph",
        attrs: { textAlign: "center" },
        content: [
          { type: "text", text: "Stir", marks: [{ type: "textStyle", attrs: { fontSize: "18px" } }] },
          { type: "text", text: "Serve", marks: [{ type: "link", attrs: { href: "/serve", class: null } }] },
        ],
      }],
    }],
  }];
  assert.throws(() => typedDocumentFromJson(page, "pages/recipe.pm.json"), error => {
    assert.equal(error.code, "pages.recipe_step_unsupported");
    assert.equal(error.problems.length, unsupported.length + 3);
    assert.deepEqual(error.problems.slice(0, unsupported.length).map(({ field }) => field),
      unsupported.map((_, index) => `data.instructionSections[0].stepBodies[0].content[${index}]`));
    for (const [type, guidance] of [
      ["bulletList", "a bulleted list. Move it to the introduction or make it a paragraph."],
      ["taprootImage", "an image. Move it to the introduction."],
      ["componentBlock", "a component. Move it to the introduction."],
      ["horizontalRule", "a horizontal rule. Remove it from the step."],
    ]) {
      const problem = error.problems[unsupported.indexOf(type)];
      assert.ok(problem.message.endsWith(`This step contains ${guidance}`), problem.message);
    }
    for (const [index, where] of [".attrs.textAlign", ".marks[0]", ".attrs.class"].entries()) {
      const problem = error.problems[unsupported.length + index];
      assert.ok(problem.field.endsWith(where), problem.field);
      assert.ok(problem.message.includes("section 1 ('Cook'), step 2"));
      assert.equal(problem.line, undefined);
    }
    return true;
  });
});

test("recipe source refuses blank saved steps even alongside meaningful text", async () => {
  const page = structuredClone(getPageTypeReference("recipe").document.example);
  const section = page.data.instructionSections[0];
  const valid = section.stepBodies[0];
  const blank = { type: "doc", content: [{ type: "paragraph" }] };
  const file = "pages/recipe.pm.json";
  for (const empty of [blank, ...["\uFEFF", "\u200B", "\u0085", "\uFE0F", "\u{E0100}", "   "].map(paragraphDoc)]) {
    section.stepBodies = [valid, empty];
    assert.throws(() => typedDocumentFromJson(page, file), error => {
      assert.equal(error.code, "pages.recipe_step_unsupported");
      assert.equal(error.problems.length, 1);
      assert.equal(error.problems[0].field, "data.instructionSections[0].stepBodies[1]");
      assert.match(error.problems[0].message, /step 2.*This step has no text/u);
      return true;
    });
  }
  section.stepBodies = [];
  assert.throws(() => typedDocumentFromJson(page, file), { code: "pages.recipe_incomplete" });
  section.stepBodies = [paragraphDoc("\u200bStir the soup.\u200d")];
  const withJoiners = typedDocumentFromJson(page, file);
  await validateWorkspacePageDocument({
    workspaceDir: "/unused", siteId: "unused", file, document: withJoiners, content: CONTENT,
  });
});

test("recipe help and validation cover the same inline step vocabulary and keep introduction quotes", async (context) => {
  const reference = getPageTypeReference("recipe");
  const { errorCode, guidance, ...contract } = reference.document.stepContract;
  assert.deepEqual(contract, RECIPE_STEP_CONTRACT);
  assert.equal(errorCode, "pages.recipe_step_unsupported");
  assert.match(guidance, /notes, tips, quotes and photos in the introduction/u);
  const output = formatTypedPageReference(reference);
  assert.match(output, /Recipe step contract/u);
  assert.match(output, /bold, italic, underline, strike, code, link/u);
  assert.match(output, /pages\.recipe_step_unsupported/u);

  const recipe = structuredClone(reference.document.example);
  const marked = Object.keys(contract.marks).map(type => ({
    type: "text",
    text: type,
    marks: [{
      type,
      ...(type === "link" ? { attrs: { href: "/recipe", target: "_blank", rel: "nofollow", title: "Recipe" } } : {}),
    }],
  }));
  const step = {
    type: "doc",
    content: [
      { type: "paragraph", content: [...marked, { type: "hardBreak" }, { type: "text", text: "rest" }] },
      { type: "paragraph", content: [{ type: "text", text: "Serve." }] },
    ],
  };
  recipe.data.instructionSections[0].stepBodies = [step];
  const document = typedDocumentFromJson(recipe, "pages/recipe.pm.json");
  assert.deepEqual(document.data.instructionSections[0].stepBodies, [step]);
  await validateWorkspacePageDocument({
    workspaceDir: "/unused", siteId: "unused", file: "pages/recipe.pm.json", document, content: CONTENT,
  });
  const markdown = await readSource(context, "recipe.md", reference.markdown.example);
  assert.ok(markdown.document.data.introductionBody.content.some(node => node.type === "blockquote"));
  const steps = markdown.document.data.instructionSections[0].stepBodies;
  assert.deepEqual(steps.map(step => step.content.length), [1, 2]);
  assert.ok(steps[1].content[0].content.some(node => node.type === "hardBreak"));
  assert.equal(steps[1].content[1].content.flatMap(node => node.marks ?? [])
    .find(mark => mark.type === "link")?.attrs.title, "Baking temperatures");
});

function paragraphDoc(text) {
  return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

test("a cover image the page's own content does not use is refused before anything is sent", async (context) => {
  const validate = async (source) => {
    const page = await readSource(context, "page.md", source);
    return await validateWorkspacePageDocument({
      workspaceDir: "/unused",
      siteId: "unused",
      file: "pages/page.md",
      document: page.document,
      content: CONTENT,
      getSharedThemeContexts: async () => new Set(),
    });
  };
  const head = (template) => `---\ntitle: T\npath: t\ntemplate: ${template}\ncoverImage: media/cover.jpg\n---\n\n`;
  const refused = { code: "pages.cover_image_unused", message: /The selected cover image must be used by this page\./u };

  // The rule is the API's, for every typed template: the cover is one of the page's own images.
  await assert.rejects(validate(`${head("article")}No picture here.\n`), refused);
  await assert.rejects(validate(`${head("article")}![Other](media/one.jpg)\n`), refused);
  await validate(`${head("article")}![Cover](media/cover.jpg)\n\nText.\n`);
  await assert.rejects(
    validate(`${head("album")}## Images\n\n![One](media/one.jpg)\n`),
    refused,
  );
  await validate(`${head("album")}## Images\n\n![Cover](media/cover.jpg)\n![One](media/one.jpg)\n`);
  await assert.rejects(
    validate(`${head("recipe")}## Ingredients\n\n- egg\n\n## Instructions\n\n1. Cook.\n`),
    refused,
  );
  await validate(`${head("recipe")}![Cover](media/cover.jpg)\n\n## Ingredients\n\n- egg\n\n## Instructions\n\n1. Cook.\n`);
  await assert.rejects(
    validate(`${head("place-review")}Placeholder.\n`.replace("---\n\n", `placeId: ${PLACE_ID}\nrating: will-return\n---\n\n`)),
    refused,
  );
});

test("the cover rule counts every place the API counts an image, and ignores an empty or upper-case cover", async () => {
  const cover = "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1";
  const article = (extra, coverImageId = cover) => ({
    template: "article",
    coverImageId,
    data: { body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }, ...extra] } },
  });
  const inComponent = (data) => ({ type: "componentBlock", attrs: { componentType: "hero-section", componentData: data } });
  assert.notEqual(unusedCoverImageId(article([])), undefined);
  // Component data, plain or entity-encoded the way the server reads it.
  assert.equal(unusedCoverImageId(article([inComponent(JSON.stringify({ image: { imageId: cover } }))])), undefined);
  assert.equal(
    unusedCoverImageId(article([inComponent(JSON.stringify({ image: { imageId: cover } }).replace(/"/gu, "&quot;"))])),
    undefined,
  );
  assert.equal(unusedCoverImageId(article([{ type: "integrationFragment", attrs: { imageIds: [cover] } }])), undefined);
  assert.equal(
    unusedCoverImageId(article([{ type: "section", attrs: { background: { image: { imageId: cover } } }, content: [] }])),
    undefined,
  );
  // Case does not matter, and an empty cover (clear it) is never refused.
  assert.equal(unusedCoverImageId(article([{ type: "taprootImage", attrs: { imageId: cover.toUpperCase() } }])), undefined);
  assert.equal(unusedCoverImageId(article([], "")), undefined);
});

test("an article or album names its place by id, sends it for the site to fill in, and keeps only the id on pull", async (context) => {
  const article = (await readSource(
    context,
    "trip.md",
    `---\ntitle: Trip\npath: trip\ntemplate: article\nplace: ${PLACE_ID}\n---\n\nWe went.\n`,
  )).document;
  assert.equal(article.data.place, PLACE_ID);
  assert.deepEqual(wireTemplate(article).articleData.place, { placeId: PLACE_ID });

  const album = (await readSource(
    context,
    "market.md",
    `---\ntitle: Market\npath: market\ntemplate: album\nplace: ${PLACE_ID}\n---\n\n## Images\n\n![One](media/one.jpg)\n`,
  )).document;
  assert.deepEqual(wireTemplate(album).albumData.place, { placeId: PLACE_ID });

  // The site answers with the place it filled in; the workspace keeps the id.
  const pulled = workspaceDocumentFromPage({
    template: {
      templateType: "TEMPLATE_TYPE_ARTICLE",
      articleData: { body: article.data.body, place: { placeId: PLACE_ID, name: "Cafe", city: "Oakland" } },
    },
  });
  assert.equal(pulled.data.place, PLACE_ID);

  // Omitted leaves the page's place alone; empty clears it.
  const plain = (await readSource(context, "plain.md", "---\ntitle: Plain\npath: plain\ntemplate: article\n---\n\nText.\n")).document;
  assert.equal("place" in wireTemplate(plain).articleData, false);
  const cleared = (await readSource(context, "cleared.md", "---\ntitle: Cleared\npath: cleared\ntemplate: article\nplace:\n---\n\nText.\n")).document;
  assert.deepEqual(wireTemplate(cleared).articleData.place, { placeId: "" });

  await assert.rejects(
    readSource(context, "bad.md", "---\ntitle: Bad\npath: bad\ntemplate: article\nplace: cafe\n---\n\nText.\n"),
    (error) => error?.code === "pages.document_shape",
  );
});

// ---------------------------------------------------------------------------
// TR01195 — the generated template
// ---------------------------------------------------------------------------

const generatedData = (extra = {}) => ({ kind: "GENERATED_PAGE_KIND_FOLDER_INDEX", ...extra });

test("a generated page reads from the site with its defaults written out and no date or cover", () => {
  const document_ = workspaceDocumentFromPage({
    displayDate: "2024-01-01",
    coverImageId: COVER_ID,
    template: {
      templateType: "TEMPLATE_TYPE_GENERATED",
      generatedPageData: {
        kind: "GENERATED_PAGE_KIND_PUBLISHED_INDEX",
        customDescription: "Spring.",
        introductionBody: { type: "doc", content: [] },
      },
    },
  });
  assert.deepEqual(document_, {
    template: "generated",
    data: {
      kind: "GENERATED_PAGE_KIND_PUBLISHED_INDEX",
      customTitle: "",
      breadcrumbTitle: "",
      customDescription: "Spring.",
      cardContext: "",
    },
  });
  assert.equal(documentTemplate(document_), "generated");
  // A kind this package does not know cannot be pushed back, so it is not readable.
  assert.equal(
    workspaceDocumentFromPage({
      template: { templateType: "TEMPLATE_TYPE_GENERATED", generatedPageData: { kind: "GENERATED_PAGE_KIND_UNKNOWN" } },
    }),
    undefined,
  );
});

test("a generated source is strict about its shape, and its description is bounded", () => {
  const file = "pages/trails.pm.json";
  const parse = (data, extra = {}) => typedDocumentFromJson({ template: "generated", data, ...extra }, file);
  assert.equal(parse(generatedData({ customDescription: "  Trim me.  " })).data.customDescription, "Trim me.");
  assert.equal(parse(generatedData({ customDescription: "x".repeat(1000) })).data.customDescription.length, 1000);
  for (
    const [label, bad, extra] of [
      ["an unknown field", generatedData({ slug: "trails" })],
      ["a missing kind", { customTitle: "Trails" }],
      ["the unknown kind", { kind: "GENERATED_PAGE_KIND_UNKNOWN" }],
      ["a tag id the data no longer carries", generatedData({ tagId: "0198a3f2-7c4e-4a10-9b2d-3f6e5d4c3b2a" })],
      ["a year the data no longer carries", generatedData({ year: 2024 })],
      ["a non-string title", generatedData({ customTitle: 3 })],
      ["a non-document introduction", generatedData({ introductionBody: "text" })],
      ["a date the page does not carry", generatedData(), { displayDate: "2024-01-01" }],
      ["a cover the page does not carry", generatedData(), { coverImageId: COVER_ID }],
      ["a Person setting the page does not carry", generatedData(), { structuredDataPerson: false }],
    ]
  ) {
    assert.throws(() => parse(bad, extra), (error) => error?.code === "pages.document_shape", label);
  }
  assert.throws(
    () => parse(generatedData({ customDescription: "x".repeat(1001) })),
    (error) => error?.code === "pages.description_too_long",
  );
  // Counted as characters, not UTF-16 units.
  assert.doesNotThrow(() => parse(generatedData({ customDescription: "😀".repeat(1000) })));
});

test("a folder's card colors read from the site, trim on a source, and go to the wire (TR01474)", () => {
  const file = "pages/recipes.pm.json";
  const pulled = workspaceDocumentFromPage({
    template: {
      templateType: "TEMPLATE_TYPE_GENERATED",
      generatedPageData: { kind: "GENERATED_PAGE_KIND_FOLDER_INDEX", cardContext: "band", introductionBody: { type: "doc", content: [] } },
    },
  });
  assert.equal(pulled.data.cardContext, "band");
  assert.equal(folderCardContext(pulled), "band");

  const source = typedDocumentFromJson({ template: "generated", data: generatedData({ cardContext: "  band  " }) }, file);
  assert.equal(source.data.cardContext, "band");
  assert.equal(wireTemplate(source).generatedPageData.cardContext, "band");
  // A pull writes an empty name out, so every fresh source reads the same.
  const unnamed = workspaceDocumentFromPage({
    template: {
      templateType: "TEMPLATE_TYPE_GENERATED",
      generatedPageData: { kind: "GENERATED_PAGE_KIND_FOLDER_INDEX", introductionBody: { type: "doc", content: [] } },
    },
  });
  assert.equal(unnamed.data.cardContext, "");
  assert.equal(folderCardContext({ template: "article", data: {} }), "");
});

test("a source that never named card colors sends none, and an explicit empty name is a deliberate clear (TR01474)", () => {
  const file = "pages/recipes.pm.json";
  // A source written before the field existed: sending an empty name would clear colors the app saved.
  const legacy = typedDocumentFromJson({ template: "generated", data: generatedData() }, file);
  assert.equal(Object.hasOwn(legacy.data, "cardContext"), false);
  assert.equal(Object.hasOwn(wireTemplate(legacy).generatedPageData, "cardContext"), false);
  assert.equal(folderCardContext(legacy), "");

  const cleared = typedDocumentFromJson({ template: "generated", data: generatedData({ cardContext: "" }) }, file);
  assert.equal(wireTemplate(cleared).generatedPageData.cardContext, "");
});

test("a push names the folder whose card colors the staged themes do not both declare (TR01474)", async () => {
  const check = (cardContext, contexts) =>
    validateWorkspacePageDocument({
      workspaceDir: "/unused",
      siteId: "unused",
      file: "pages/recipes.pm.json",
      document: typedDocumentFromJson({ template: "generated", data: generatedData({ cardContext }) }, "pages/recipes.pm.json"),
      content: CONTENT,
      getSharedThemeContexts: async () => contexts,
    });
  await check("band", new Set(["band", "ink"]));
  await check("", new Set());
  // No contexts means the theme failed on its own, which is reported as its own problem.
  await check("band", undefined);
  await assert.rejects(
    check("band", new Set(["ink"])),
    (error) => error?.code === "settings.context_unknown" && error.field === "pages/recipes.pm.json",
  );
});

test("a card-colors refusal keeps its recovery step in front of a bounded list of declared contexts", () => {
  const options = { subject: "'pages/recipes.pm.json'", clearWith: "set cardContext to an empty string", field: "pages/recipes.pm.json" };
  const refusal = (declared) => {
    try {
      requireDeclaredCardContext(new Set(declared), "nope", options);
    } catch (error) {
      return error.message;
    }
    return assert.fail("the unknown name is refused");
  };
  const instruction = "Name a context both declare, or set cardContext to an empty string to inherit.";
  const many = Array.from({ length: 400 }, (_, index) => `context-${String(index).padStart(3, "0")}`);
  const long = refusal(many);
  assert.ok(long.length <= LIMITS.diagnosticScalars, `${long.length} characters`);
  assert.ok(long.indexOf(instruction) > 0 && long.indexOf(instruction) < long.indexOf("context-000"));
  assert.match(long, /Declared in both themes: context-000, context-001, .*, and \d+ more\.$/u);
  const shown = long.match(/context-\d{3}/gu).length;
  assert.ok(long.endsWith(`, and ${many.length - shown} more.`), long.slice(-40));
  // A name too long for the cap is skipped, not the end of the list: the short names after it are still offered.
  const wide = "a".repeat(LIMITS.diagnosticScalars);
  const skipped = refusal([wide, "band", "ink"]);
  assert.ok(skipped.length <= LIMITS.diagnosticScalars);
  assert.ok(skipped.endsWith(`${instruction} Declared in both themes: band, ink, and 1 more.`), skipped.slice(-90));
  // A short list is written whole, and an empty one says so.
  assert.ok(refusal(["band", "ink"]).endsWith(`${instruction} Declared in both themes: band, ink.`));
  assert.ok(refusal([]).endsWith(`${instruction} The themes declare none in common.`));
});

test("only a folder source may name card colors", () => {
  const file = "pages/published.pm.json";
  for (const kind of ["GENERATED_PAGE_KIND_PUBLISHED_INDEX", "GENERATED_PAGE_KIND_MAP_INDEX"]) {
    assert.throws(
      () => typedDocumentFromJson({ template: "generated", data: generatedData({ kind, cardContext: "band" }) }, file),
      (error) => error?.code === "pages.document_shape" && error.field === `${file}:data.cardContext`,
      kind,
    );
    assert.equal(
      typedDocumentFromJson({ template: "generated", data: generatedData({ kind, cardContext: "  " }) }, file).data.cardContext,
      "",
    );
  }
  assert.throws(
    () => typedDocumentFromJson({ template: "generated", data: generatedData({ cardContext: 3 }) }, file),
    (error) => error?.code === "pages.document_shape",
  );
});

test("a generated source goes to the wire with its identity, an introduction always present, and no page fields", () => {
  const document_ = typedDocumentFromJson({ template: "generated", data: generatedData({ customTitle: "Trails" }) }, "a.pm.json");
  const wire = wireTemplate(document_);
  assert.equal(wire.templateType, "TEMPLATE_TYPE_GENERATED");
  assert.deepEqual(wire.generatedPageData.introductionBody, { type: "doc", content: [] });
  assert.equal(wire.generatedPageData.customTitle, "Trails");
  assert.deepEqual(wirePageFields(document_), {});

  const introduction = paragraphDoc("Intro.");
  const withIntroduction = typedDocumentFromJson(
    { template: "generated", data: generatedData({ introductionBody: introduction }) },
    "a.pm.json",
  );
  assert.deepEqual(wireTemplate(withIntroduction).generatedPageData.introductionBody, introduction);
  // The introduction is validated like an album's or a recipe's.
  assert.deepEqual(
    contentDocuments(withIntroduction).map(({ path, mayBeEmpty, restricted }) => [path, mayBeEmpty, restricted]),
    [["data.introductionBody", true, true]],
  );
});

test("a Markdown source cannot be a generated page", async (context) => {
  await assert.rejects(
    typedDocumentFromMarkdown({
      template: "generated",
      fields: new Map(),
      markdown: "Text.",
      file: "pages/a.md",
      convert: async () => paragraphDoc("Text."),
      resolveImage: async () => ({ imageId: COVER_ID }),
    }),
    (error) => error?.code === "pages.generated_markdown",
  );
  await assert.rejects(
    readSource(context, "tags.md", "---\ntitle: Tags\npath: tags\ntemplate: generated\n---\n\nText.\n"),
    (error) => error?.code === "pages.generated_markdown",
  );
});

test("help page generated describes an update-only source without a Markdown form", () => {
  const reference = getPageTypeReference("generated");
  assert.equal(reference.type, "generated");
  assert.deepEqual(reference.workspace.formats.map((format) => format.extension), [".pm.json"]);
  assert.equal(reference.markdown, undefined);
  const json = typedDocumentFromJson(reference.document.example, "generated.pm.json");
  assert.equal(documentTemplate(json), "generated");
  for (const { doc } of contentDocuments(json)) assert.deepEqual(CONTENT.validateDocument(doc).errors, []);
  const text = formatTypedPageReference(reference);
  assert.match(text, /^Generated page \(generated\)/u);
  assert.match(text, /pages\.generated_create/u);
  assert.doesNotMatch(text, /Markdown front matter/u);
});


test("legal drafts project defaults and omit assigned metadata, then round-trip their body", () => {
  const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Terms" }] }] };
  const pulled = workspaceDocumentFromPage({
    displayDate: "2026-01-01", coverImageId: COVER_ID,
    template: { templateType: "TEMPLATE_TYPE_LEGAL", legalDocumentData: {
      documentKey: "terms", documentRole: "platform_terms", body,
      version: "1", effectiveDate: "2026-01-01T00:00:00Z", supersedesVersion: "0",
    } },
  });
  assert.deepEqual(pulled, { template: "legal", data: {
    documentKey: "terms", documentRole: "platform_terms", summaryOfChanges: "", material: false, body,
  } });
  assert.deepEqual(typedDocumentFromJson(pulled, "terms.pm.json"), pulled);
  assert.deepEqual(wireTemplate(pulled).legalDocumentData, pulled.data);
  assert.deepEqual(wirePageFields(pulled), {});
  assert.deepEqual(contentDocuments(pulled), [{ doc: body, path: "data.body" }]);
  const illustrated = structuredClone(pulled);
  illustrated.data.body.content.push({ type: "taprootImage", attrs: { imageId: IMAGE_ONE } });
  assert.deepEqual([...usedImageIds(illustrated)], [IMAGE_ONE]);
  for (const key of ["version", "effectiveDate", "supersedesVersion"]) {
    assert.throws(() => typedDocumentFromJson({ ...pulled, data: { ...pulled.data, [key]: "1" } }, "terms.pm.json"),
      (error) => error.code === "pages.document_shape");
  }
  for (const key of ["displayDate", "displayAuthor", "structuredDataPerson", "coverImageId"]) {
    assert.throws(() => typedDocumentFromJson({ ...pulled, [key]: "" }, "terms.pm.json"),
      (error) => error.code === "pages.document_shape");
  }
});

test("every typed template reads, pulls, sends and clears a share image, generated and legal included (TR01666)", async (context) => {
  const markdown = (value) => `---\ntitle: Story\npath: story\ntemplate: article\nshareImage: ${value}\n---\n\nOnce.\n`;
  const set = (await readSource(context, "set.md", markdown("media/one.jpg"))).document;
  assert.equal(set.shareImageId, IMAGE_ONE);
  // The share image is not in the page, and that is not an unused cover.
  assert.equal(unusedCoverImageId(set), undefined);
  assert.equal((await readSource(context, "cleared.md", markdown('""'))).document.shareImageId, "");
  for (const type of ["article", "recipe", "album", "place-review", "free-form"]) {
    assert.ok(frontMatterKeysFor(type).includes("shareImage"), type);
  }

  const paragraph = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Text." }] }] };
  const sources = [
    { template: "generated", data: generatedData() },
    {
      template: "legal",
      data: { documentKey: "terms", documentRole: "platform_terms", summaryOfChanges: "", material: false, body: paragraph },
    },
  ];
  for (const source of sources) {
    const document_ = typedDocumentFromJson({ ...source, shareImageId: IMAGE_TWO }, "pages/a.pm.json");
    assert.equal(wirePageFields(document_).shareImageId, IMAGE_TWO, source.template);
    assert.deepEqual(wirePageFields({ ...document_, shareImageId: "" }), { shareImageId: "" }, source.template);
    assert.deepEqual(wirePageFields(typedDocumentFromJson(source, "pages/a.pm.json")), {}, source.template);
    const wire = wireTemplate(document_);
    const pulled = workspaceDocumentFromPage({ shareImageId: IMAGE_TWO, template: wire });
    assert.equal(pulled.shareImageId, IMAGE_TWO, source.template);
  }
});

test("a page without a share image keeps the content key it had (TR01666)", () => {
  const hash = `sha256:${"a".repeat(64)}`;
  const before = workspaceContentHash(Buffer.from(JSON.stringify([hash, "T", "p", "", ""]), "utf8"));
  assert.equal(pageContentKey(hash, pageEntryMetadata({ title: "T", path: "p" })), before);
  assert.notEqual(pageContentKey(hash, pageEntryMetadata({ title: "T", path: "p", shareImageId: IMAGE_ONE })), before);
});

test("legal Markdown is refused instead of falling through to a recipe", async () => {
  await assert.rejects(typedDocumentFromMarkdown({ template: "legal", fields: new Map(), markdown: "Terms", file: "terms.md" }),
    (error) => error.code === "pages.legal_markdown");
});

test("tagged typed sources preserve omission and clear and trim labels in both source formats", async (context) => {
  const sources = {
    "lemon-bars.md": RECIPE,
    "trip.md": "---\ntitle: Trip\npath: trip\ntemplate: album\n---\n\n## Images\n\n![Sunrise](media/one.jpg)\n",
    "story.md": "---\ntitle: Story\npath: story\ntemplate: article\n---\n\nOnce.\n",
    "cafe.md":
      `---\ntitle: Cafe\npath: cafe\ntemplate: place-review\nplaceId: ${PLACE_ID}\nrating: might-return\n---\n\nFine.\n`,
  };
  for (const [file, source] of Object.entries(sources)) {
    const { document: omitted } = await readSource(context, file, source);
    const { document: cleared } = await readSource(context, file, source.replace("\n---\n", "\ntags: []\n---\n"));
    const { document: tagged } = await readSource(
      context,
      file,
      source.replace("\n---\n", '\ntags: [" PNW ", "Trail running"]\n---\n'),
    );
    assert.equal(Object.hasOwn(omitted, "tags"), false, file);
    assert.deepEqual(cleared.tags, [], file);
    assert.deepEqual(tagged.tags, ["PNW", "Trail running"], file);
    assert.deepEqual(wireTemplate(tagged), wireTemplate(omitted), file);
    assert.deepEqual(wirePageFields(tagged), wirePageFields(omitted), file);
    for (const document of [omitted, cleared, tagged]) {
      assert.deepEqual(typedDocumentFromJson(document, file), document, file);
    }
  }
});

test("unsupported and malformed tag lists report the source field", async (context) => {
  await assert.rejects(
    readSource(context, "recipe.md", RECIPE.replace("\n---\n", "\ntags: Trail running, PNW\n---\n")),
    { code: "pages.tags_invalid", field: "tags" },
  );
  await assert.rejects(
    readSource(context, "free-form.md", "---\ntitle: Home\npath: home\ntags: []\n---\n\nWelcome.\n"),
    { code: "pages.front_matter_unknown", field: "tags" },
  );
  assert.throws(() => typedDocumentFromJson({ template: "generated", tags: [], data: {} }, "archive.pm.json"), {
    code: "pages.tags_unsupported",
    field: "tags",
  });
  assert.throws(() => typedDocumentFromJson({ template: "article", tags: ["PNW", 42], data: {} }, "story.pm.json"), {
    code: "pages.tags_invalid",
    field: "tags[1]",
  });
});

// TR01427: typed pages report file lines, and keep first-error behavior for section decorations.

const FRONT = (template, extra = "") => `---\ntitle: Page\npath: page\ntemplate: ${template}\n${extra}---\n`;
const BAD_LINK = 'A line of text\nwith a [bad link](/x "titled") here.\n';
const BAD_SECTION = ':::section {"decoration":{"image":"media/one.jpg","repeat":true}}\nBody\n:::\n';

test("a typed body or lead names the file line of its problem and the file", async (context) => {
  const cases = [
    ["article.md", FRONT("article") + "\nIntro.\n\n" + BAD_LINK, 10],
    ["review.md", FRONT("place-review", `placeId: ${PLACE_ID}\nrating: recommend\n`) + "\nIntro.\n\n" + BAD_LINK, 12],
    ["recipe.md", FRONT("recipe") + "\nLead.\n\n" + BAD_LINK + "\n## Ingredients\n\n- beans\n\n## Instructions\n\n1. Cook.\n", 10],
    ["album.md", FRONT("album") + "\nLead.\n\n" + BAD_LINK + "\n## Images\n\n![One](media/one.jpg)\n", 10],
  ];
  for (const [name, text, line] of cases) {
    await assert.rejects(readSource(context, name, text), error => {
      assert.equal(error.problems.length, 1, name);
      assert.deepEqual(
        [error.problems[0].file, error.problems[0].line, error.problems[0].code],
        [`pages/${name}`, line, "content.markdown_link"],
        name,
      );
      assert.match(error.message, new RegExp(`\\(line ${line}\\)$`, "u"));
      return true;
    });
  }
});

test("a recipe step names its file line and an article stops at its first bad section decoration", async (context) => {
  const recipe = FRONT("recipe") + "\n## Ingredients\n\n- beans\n\n## Instructions\n\n1. Cook.\n\n   > A note.\n";
  await assert.rejects(readSource(context, "step.md", recipe), error => {
    assert.deepEqual(error.problems.map(({ file, line }) => [file, line]), [["pages/step.md", 15]]);
    return true;
  });
  await assert.rejects(readSource(context, "post.md", FRONT("article") + "\n" + BAD_SECTION + BAD_SECTION), error => {
    assert.equal(error.problems.length, 1);
    assert.equal(error.problems[0].line, 7);
    return true;
  });
});

test("problems with no meaningful source line stay without one", async (context) => {
  const unlocated = [
    ["control.md", FRONT("article") + "\nBad \u0001 text.\n"],
    ["album.md", FRONT("album") + "\n## Images\n\nnot an image row\n"],
    ["recipe.md", FRONT("recipe") + "\n## Ingredients\n\nnot a bullet row\n\n## Instructions\n\n1. Cook.\n"],
  ];
  for (const [name, text] of unlocated) {
    await assert.rejects(readSource(context, name, text), error => {
      assert.ok(error instanceof Error && error.code, name);
      assert.ok((error.problems ?? []).every(problem => problem.line === undefined), name);
      return true;
    });
  }
  // A malformed front-matter entry is refused before conversion.
  await assert.rejects(readSource(context, "front.md", "---\ntitle: Page\nnot a pair\n---\n\nBody.\n"), error => {
    assert.equal(error.problems?.find(problem => problem.line !== undefined), undefined);
    return true;
  });
});
