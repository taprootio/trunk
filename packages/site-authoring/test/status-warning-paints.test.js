import assert from "node:assert/strict";
import test from "node:test";

import { buildContextUsage, createContextUsageCounter } from "../src/workspace-context-usage.js";
import { contextScopedNames, hasContextScopedStatusWarning, notCountedLine, omittedStatusWarnings, statusPaintFields, statusPaintLines, statusWarningPaints } from "../src/status-warning-paints.js";

const catalog = { danger: ["esp-form-item", "esp-badge"], warning: ["esp-badge"], success: [], info: ["esp-form-item"] };
const paintsFor = (family) => catalog[family];

const PAIR = 'light: contexts.band: Status colors "danger" and "warning" are hard to distinguish under normal vision (distance 0.0246 < 0.045); retune one of them via intents.';
const GROUPED = 'dark: Status colors "danger"/"success", "danger"/"action" cannot be separated as rendered: widen the chroma band.';
const NEAR = 'light: Status colors "success"/"info" may not separate by retuning as rendered: the closest retune is near the threshold.';
const ALIAS = 'light: actionBackground is sourced from the "danger" status family: ordinary and danger-intent action surfaces render identically.';

test("every shape of status-color warning gets one record per status family it names", () => {
  const records = statusWarningPaints([PAIR, GROUPED, NEAR, ALIAS, "light: something else"], { paintsFor });
  assert.deepEqual(records.map(({ warning, family }) => [warning, family]), [
    [PAIR, "danger"], [PAIR, "warning"],
    [GROUPED, "danger"], [GROUPED, "success"],
    [NEAR, "success"], [NEAR, "info"],
    [ALIAS, "danger"],
  ]);
  assert.deepEqual(records[0].paints, ["esp-form-item", "esp-badge"]);
});

test("records are bounded and classified without the proposal text", () => {
  const warnings = Array.from({ length: 30 }, (_, index) => `${PAIR} ${index}`);
  assert.equal(statusWarningPaints(warnings, { paintsFor }).length, 12);
  assert.deepEqual(statusWarningPaints([PAIR.replace(' via intents', '')], { paintsFor }).map(({ family }) => family), ["danger", "warning"]);
});

test("the text line names each family's components, or says none are listed", () => {
  const records = statusWarningPaints([GROUPED], { paintsFor });
  assert.deepEqual(statusPaintLines(records, GROUPED), [
    "  Paints (danger): esp-form-item, esp-badge",
    "  Paints (success): no component paint row in this Espalier release",
  ]);
  assert.deepEqual(statusPaintLines(records, PAIR), ["  Paints: not listed; too many status warnings"]);
  assert.deepEqual(statusPaintLines(records, "light: something else"), []);
});

test("a warning keeps all of its records or none, and the omitted warnings are counted", () => {
  const warnings = Array.from({ length: 8 }, (_, index) => `${GROUPED} ${index}`);
  const records = statusWarningPaints(warnings, { paintsFor });
  assert.equal(records.length % 2, 0);
  assert.ok(records.length <= 12);
  const shown = new Set(records.map(({ warning }) => warning));
  assert.equal(shown.size, 6);
  assert.equal(omittedStatusWarnings(warnings, records), 2);
  assert.deepEqual(statusPaintFields(warnings, records).statusWarningPaintsOmitted, 2);
  assert.equal(statusPaintFields(warnings.slice(0, 2), statusWarningPaints(warnings.slice(0, 2), { paintsFor })).statusWarningPaintsOmitted, undefined);
});

test("the installed Espalier manifest names who paints each status color", () => {
  // From Espalier 7.6.0's token reach (ESP0273); button intent fills are set from script and are not listed.
  const [danger] = statusWarningPaints([PAIR]);
  assert.equal(danger.family, "danger");
  for (const component of ["esp-form-item", "esp-badge"]) assert.ok(danger.paints.includes(component), component);
});

const SECTION = (context) => ({ type: "section", attrs: { context }, content: [] });
const CTA = (context) => ({ type: "componentBlock", attrs: { componentType: "cta", componentData: JSON.stringify({ context }) } });

const usageOf = (options) => buildContextUsage(options).usage;
const pagesOf = (...documents) => documents.map((document, index) => ({ file: `page-${index + 1}.md`, document }));

test("context usage counts header, footer, sections and call-to-action contexts, including a typed page body", () => {
  const usage = usageOf({
    header: { context: "band" },
    footerSettings: { enabled: true, context: "band" },
    contexts: new Set(["band", "other"]),
    pages: pagesOf(
      { type: "doc", content: [SECTION("band"), SECTION("band"), SECTION("")] },
      { template: "article", data: { body: { type: "doc", content: [CTA("band"), CTA("other")] } } },
    ),
  });
  const counts = ({ usedIn: _usedIn, ...rest }) => rest;
  assert.deepEqual(counts(usage.get("band")), { header: true, footer: true, listingCards: false, placeCard: false, placeVerdict: false, saveButton: false, folders: 0, sections: 2, ctas: 1 });
  assert.deepEqual(counts(usage.get("other")), { header: false, footer: false, listingCards: false, placeCard: false, placeVerdict: false, saveButton: false, folders: 0, sections: 0, ctas: 1 });
  assert.equal(usage.has(""), false);
});

test("a folder page that names a context as its card colors counts as a folder use (TR01474)", () => {
  const folder = (cardContext) => ({ template: "generated", data: { kind: "GENERATED_PAGE_KIND_FOLDER_INDEX", cardContext } });
  const usage = usageOf({
    contexts: new Set(["band", "other"]),
    pages: pagesOf(folder("band"), folder("band"), folder(""), { template: "generated", data: { kind: "GENERATED_PAGE_KIND_FOLDER_INDEX" } }),
  });
  assert.equal(usage.get("band").folders, 2);
  // Folders alone make a use, and a folder that names nothing makes none.
  assert.equal(usage.has("other"), false);
  assert.equal(usage.get("band").sections, 0);
});

test("a context only the listing cards use is still a use", () => {
  const usage = usageOf({ listingCardContext: "band", contexts: new Set(["band", "other"]), pages: pagesOf({ type: "doc", content: [] }) });
  assert.equal(usage.get("band").listingCards, true);
  assert.equal(usage.has("other"), false);
  assert.equal(usage.get("band").header, false);
});

test("context usage lists each use by page file, kind and ordinal among every section or call to action", () => {
  const usage = usageOf({
    contexts: new Set(["band", "other"]),
    pages: [
      { file: "404.md", document: { type: "doc", content: [SECTION("band")] } },
      // The uncontexted first section still takes ordinal 1, and a call to action is numbered apart from sections.
      { file: "index.md", document: { type: "doc", content: [SECTION(""), { type: "section", attrs: { context: "band" }, content: [CTA("other"), SECTION("band")] }, CTA("band")] } },
    ],
  });
  assert.deepEqual(usage.get("band").usedIn, {
    items: [
      { file: "404.md", kind: "section", position: 1 },
      { file: "index.md", kind: "section", position: 2 },
      { file: "index.md", kind: "section", position: 3 },
      { file: "index.md", kind: "cta", position: 2 },
    ],
    total: 4,
    truncated: false,
  });
  assert.deepEqual(usage.get("other").usedIn.items, [{ file: "index.md", kind: "cta", position: 1 }]);
});

test("a typed page's documents are numbered as one sequence in the order contentDocuments returns them", () => {
  const usage = usageOf({
    contexts: new Set(["band"]),
    pages: [{
      file: "recipe.md",
      document: {
        template: "recipe",
        data: {
          introductionBody: { type: "doc", content: [SECTION("band")] },
          instructionSections: [{ name: "", stepBodies: [{ type: "doc", content: [SECTION("band")] }] }],
          ingredientGroups: [],
        },
      },
    }],
  });
  assert.deepEqual(usage.get("band").usedIn.items.map(({ position }) => position), [1, 2]);
});

test("the use list keeps the first 20 in order with the true total", () => {
  const usage = usageOf({
    contexts: new Set(["band"]),
    pages: [{ file: "a.md", document: { type: "doc", content: Array.from({ length: 25 }, () => SECTION("band")) } }],
  });
  const { items, total, truncated } = usage.get("band").usedIn;
  assert.equal(items.length, 20);
  assert.deepEqual([items[0].position, items[19].position], [1, 20]);
  assert.deepEqual([total, truncated, usage.get("band").sections], [25, true, 25]);
});

test("context usage counts a very wide document, and a walk that fails adds nothing", () => {
  const wide = { type: "doc", content: Array.from({ length: 300_000 }, () => SECTION("band")) };
  assert.equal(usageOf({ pages: pagesOf(wide), contexts: new Set(["band"]) }).get("band").sections, 300_000);

  const broken = { type: "doc", content: [SECTION("band"), { type: "paragraph", get content() { throw new Error("unreadable"); } }] };
  const counter = createContextUsageCounter({ contexts: new Set(["band"]) });
  counter.add({ type: "doc", content: [SECTION("band")] }, "ok.md");
  assert.throws(() => counter.add(broken, "broken.md"), /unreadable/u);
  assert.equal(counter.result().get("band").sections, 1);
});

test("context usage ignores every context name the warnings do not mention", () => {
  const documents = [{ type: "doc", content: Array.from({ length: 50 }, (_, index) => SECTION(`arbitrary-${index}`)).concat(SECTION("band")) }];
  const usage = usageOf({ header: { context: "other" }, pages: pagesOf(...documents), contexts: new Set(["band"]) });
  assert.deepEqual([...usage.keys()], ["band"]);
});

test("context usage makes no claim without page documents", () => {
  assert.equal(usageOf({ header: { context: "band" }, pages: [] }), undefined);
  assert.equal(usageOf({ header: { context: "band" } }), undefined);
});

test("skipped pages are reported once, bounded to 20 with the true total", () => {
  const skipped = Array.from({ length: 23 }, (_, index) => ({ file: `p${index}.md`, code: "pages.title_missing" }));
  const report = buildContextUsage({ contexts: new Set(["band"]), skipped }).skipped;
  assert.equal(report.items.length, 20);
  assert.deepEqual([report.total, report.truncated], [23, true]);
  assert.equal(buildContextUsage({ skipped: [] }).skipped, undefined);
});

test("records for a context gain usedBy, an unused one says so, and root warnings and absent evidence stay bare", () => {
  const WARN = 'light: contexts.band: Status colors "danger" and "warning" are hard to distinguish under normal vision (distance 0.02 < 0.045); retune one of them via intents.';
  const unusedWarn = WARN.replace("contexts.band", "contexts.quiet");
  const usage = new Map([["band", { header: false, footer: false, sections: 2, ctas: 0 }]]);
  const records = statusWarningPaints([WARN, unusedWarn, PAIR.replace("contexts.band: ", "")], { paintsFor, usage });
  assert.deepEqual(records[0].usedBy, { header: false, footer: false, sections: 2, ctas: 0 });
  assert.equal(records.find(({ warning }) => warning === unusedWarn).usedBy, null);
  assert.equal(records.find(({ warning }) => warning === unusedWarn).usedByNote, "no use found in this workspace");
  assert.equal(records.at(-1).usedBy, undefined);
  assert.ok(statusWarningPaints([WARN], { paintsFor }).every((record) => record.usedBy === undefined));
  assert.deepEqual(statusPaintLines(records, WARN).at(-1), "  Used by: 2 section(s)");
});

test("a warning's first record alone carries usedIn, and the text line names each page and position", () => {
  const usage = usageOf({
    contexts: new Set(["band"]),
    pages: [
      { file: "404.md", document: { type: "doc", content: [SECTION("band")] } },
      { file: "index.md", document: { type: "doc", content: [SECTION("band"), CTA("band")] } },
    ],
  });
  const records = statusWarningPaints([PAIR], { paintsFor, usage });
  assert.deepEqual(records.map((record) => record.usedIn !== undefined), [true, false]);
  assert.deepEqual(statusPaintLines(records, PAIR).at(-1), "  Used by: 2 section(s), 1 call(s) to action: 404.md section 1, index.md section 1, index.md call to action 1");
  assert.ok(statusWarningPaints([PAIR], { paintsFor, usage, usedIn: false }).every((record) => record.usedIn === undefined));
  const overflow = usageOf({
    contexts: new Set(["band"]),
    pages: [{ file: "a.md", document: { type: "doc", content: Array.from({ length: 22 }, () => SECTION("band")) } }],
  });
  assert.match(statusPaintLines(statusWarningPaints([PAIR], { paintsFor, usage: overflow }), PAIR).at(-1), /a\.md section 20, and 2 more$/u);
});

test("a warning naming three status families carries usedIn once", () => {
  const three = 'light: contexts.band: Status colors "danger"/"success", "warning"/"info" cannot be separated as rendered: widen the chroma band.';
  const usage = usageOf({ contexts: new Set(["band"]), pages: pagesOf({ type: "doc", content: [SECTION("band")] }) });
  const records = statusWarningPaints([three], { paintsFor, usage });
  assert.equal(records.length, 4);
  assert.equal(records.filter((record) => record.usedIn !== undefined).length, 1);
  assert.equal(records.every((record) => record.usedBy.sections === 1), true);
});

test("a context warning the record bound drops does not trigger a usage read", () => {
  const families = ["danger", "warning", "success", "info"];
  const pairs = families.flatMap((a, index) => families.slice(index + 1).map((b) => [a, b]));
  const roots = pairs.map(([a, b], index) =>
    `light: Status colors "${a}" and "${b}" are hard to distinguish under normal vision (distance 0.0${index} < 0.045); retune one of them via intents.`
  );
  assert.equal(roots.length, 6);
  assert.equal(statusWarningPaints(roots).length, 12);
  assert.equal(hasContextScopedStatusWarning([...roots, PAIR]), false);
  assert.equal(contextScopedNames([...roots, PAIR]).size, 0);
  assert.equal(hasContextScopedStatusWarning([PAIR]), true);
  assert.deepEqual([...contextScopedNames([PAIR])], ["band"]);
});

test("a skipped file name with a newline or escape never reaches the progress line raw", () => {
  const [line] = notCountedLine({ total: 1, items: [{ file: "pages/a\nb\u001b[31m.md", code: "pages.document_invalid" }] });
  assert.ok(!/[\n\u001b]/u.test(line), JSON.stringify(line));
  assert.match(line, /pages\/ab\[31m\.md \(pages\.document_invalid\)/u);
});
