import assert from "node:assert/strict";
import test from "node:test";

import { addUsageFields, boundSkippedLinks, fitChromeAdditions } from "../src/chrome-additions.js";
import { pageLinkInventory } from "../src/chrome-input.js";
import { LIMITS } from "../src/constants.js";
import { skippedLinkSkeleton, withFittedSkippedLinks } from "../src/verbs/theme-resolve.js";

const UUID = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const bytes = (value) => Buffer.byteLength(JSON.stringify(value), "utf8");

test("chrome additions shrink to the room a large result leaves, keeping counts and flags", () => {
  const skipped = { count: 50, items: Array.from({ length: 50 }, (_, index) => ({ label: `Link ${index}`.padEnd(80, "x"), reason: "draft_page" })) };
  const records = Array.from({ length: 12 }, (_, index) => ({ warning: `warning ${index} `.padEnd(900, "w"), family: "danger", paints: ["esp-badge"] }));
  const result = { filler: "f".repeat(LIMITS.githubOutputBytes - 6000), skippedNavigationLinks: skipped, statusWarningPaints: records };
  const fitted = fitChromeAdditions(result);
  assert.ok(bytes(fitted) < LIMITS.githubOutputBytes - 1000);
  assert.equal(fitted.skippedNavigationLinks.count, 50);
  assert.equal(fitted.skippedNavigationLinks.truncated, true);
  assert.ok(fitted.skippedNavigationLinks.items.length < 50);
  assert.ok((fitted.statusWarningPaints?.length ?? 0) + fitted.statusWarningPaintsOmitted === 12);
});

test("records carrying usedBy are kept or dropped as whole warning groups (TR01419)", () => {
  const usedBy = { header: false, footer: true, sections: 3, ctas: 1 };
  const records = Array.from({ length: 6 }, (_, index) => ["danger", "warning"].map((family) => ({
    warning: `warning ${index} `.padEnd(1800, "w"),
    family,
    paints: ["esp-badge"],
    usedBy,
  }))).flat();
  const fitted = fitChromeAdditions({ filler: "f".repeat(LIMITS.githubOutputBytes - 12_000), statusWarningPaints: records });
  assert.ok(bytes(fitted) < LIMITS.githubOutputBytes);
  const kept = fitted.statusWarningPaints ?? [];
  assert.equal(kept.length % 2, 0);
  assert.equal(new Set(kept.map(({ warning }) => warning)).size * 2, kept.length);
  assert.equal(fitted.statusWarningPaintsOmitted + kept.length / 2, 6);
  assert.ok(fitted.statusWarningPaintsOmitted > 0);
});

test("chrome additions that already fit are returned as they are", () => {
  const result = { skippedNavigationLinks: { count: 1, items: [{ label: "A", reason: "draft_page" }] } };
  assert.deepEqual(fitChromeAdditions(result), result);
});

test("a manifest entry that lost its pageId is not page evidence", () => {
  const inventory = pageLinkInventory([
    { pageId: UUID(1), resourceId: UUID(2), path: "about", status: "PAGE_STATUS_APPROVED" },
    { resourceId: UUID(3), path: "pending", status: "PAGE_STATUS_APPROVED" },
  ], true);
  assert.deepEqual([...inventory.paths.keys()], [UUID(2)]);
});

test("theme resolve refills long skipped-link rows only into the bytes the chosen surfaces leave", () => {
  const items = Array.from({ length: 50 }, (_, index) => ({
    label: "Link", reason: "draft_page", location: "header", path: `/${"p".repeat(150)}-${index}`,
  }));
  const skipped = { count: 50, items };
  const skeleton = skippedLinkSkeleton(skipped);
  // Surfaces are sized with no rows at all, so no fixed reserve can crowd a near-limit surface out.
  assert.deepEqual(skeleton, { count: 50, items: [], truncated: true });
  // A surface that fills the output bound down to a few rows' worth of space.
  const filler = "f".repeat(LIMITS.githubOutputBytes - bytes({ skippedNavigationLinks: skeleton, filler: "" }) - 1000);
  const fitted = withFittedSkippedLinks({ filler, skippedNavigationLinks: skeleton }, skipped);
  assert.ok(bytes(fitted) <= LIMITS.githubOutputBytes);
  assert.equal(fitted.skippedNavigationLinks.count, 50);
  assert.equal(fitted.skippedNavigationLinks.truncated, true);
  assert.ok(fitted.skippedNavigationLinks.items.length > skeleton.items.length && fitted.skippedNavigationLinks.items.length < 50);
  // Nothing to refill when no row was skipped.
  assert.deepEqual(withFittedSkippedLinks({ a: 1 }, { count: 0, items: [] }), { a: 1 });
});

// TR01426: the usage fields are fitted last, from what the existing fields leave, and never displace them.

const usedInList = (seed) => ({
  items: Array.from({ length: 20 }, (_, index) => ({ file: `pages/${seed}-${String(index).padStart(2, "0")}-${"p".repeat(60)}.md`, kind: "section", position: index + 1 })),
  total: 25,
  truncated: true,
});
const familyRecords = (warning, usedIn) =>
  ["danger", "warning", "info"].map((family, index) => ({
    warning,
    family,
    paints: ["esp-badge"],
    ...(index === 0 && usedIn !== undefined ? { usedIn } : {}),
  }));
const skippedReport = (count) => ({
  items: Array.from({ length: Math.min(count, 20) }, (_, index) => ({ file: `pages/skipped-${index}-${"s".repeat(80)}.md`, code: "content.attr_invalid" })),
  total: count,
  truncated: count > 20,
});

test("usage fields never change the records, skipped links or fields they are added to", () => {
  const warnings = ["a", "b", "c"].map((name) => `warning ${name}`);
  const bare = {
    filler: "f".repeat(30_000),
    skippedNavigationLinks: { count: 3, items: [{ label: "A", reason: "draft_page" }] },
    statusWarningPaints: warnings.flatMap((warning) => familyRecords(warning, undefined)),
  };
  const listed = { ...bare, statusWarningPaints: warnings.flatMap((warning, index) => familyRecords(warning, usedInList(index))), contextUsageSkipped: skippedReport(5) };
  const fitted = fitChromeAdditions(listed);
  const strip = ({ usedIn: _usedIn, ...record }) => record;
  assert.deepEqual(fitted.statusWarningPaints.map(strip), bare.statusWarningPaints);
  assert.deepEqual(fitted.skippedNavigationLinks, bare.skippedNavigationLinks);
  assert.equal(fitted.filler, bare.filler);
  assert.equal(fitted.statusWarningPaints.filter((record) => record.usedIn !== undefined).length, 3);
  assert.deepEqual(fitted.contextUsageSkipped, skippedReport(5));
});

test("at a small room the usage fields are shed, usedIn lists first, and the existing records stay whole", () => {
  const warnings = ["a", "b", "c"].map((name) => `warning ${name}`);
  const records = warnings.flatMap((warning, index) => familyRecords(warning, usedInList(index)));
  const withoutUsage = records.map(({ usedIn: _usedIn, ...record }) => record);
  const base = { statusWarningPaints: withoutUsage };
  // Leave room for the whole result but not for the usage fields: they are added from what remains.
  const room = LIMITS.githubOutputBytes - bytes({ filler: "", ...base });
  for (const spare of [0, 800, 2400, room]) {
    const filler = "f".repeat(Math.max(room - spare, 0));
    const fitted = addUsageFields({ filler, ...base }, { usedIn: new Map(warnings.map((warning, index) => [warning, usedInList(index)])), skipped: skippedReport(23) });
    assert.ok(bytes(fitted) <= LIMITS.githubOutputBytes, `spare ${spare}`);
    assert.deepEqual(fitted.statusWarningPaints.map(({ usedIn: _usedIn, ...record }) => record), withoutUsage, `spare ${spare}`);
    assert.equal(fitted.filler, filler);
    if (fitted.contextUsageSkipped !== undefined) {
      assert.equal(fitted.contextUsageSkipped.total, 23);
      assert.equal(fitted.contextUsageSkipped.truncated, true);
    }
    // A shed field is named when the name fits (TR01433).
    const shed = fitted.statusWarningPaints.filter((record) => record.usedIn !== undefined).length < 3;
    if (shed && spare >= 800) assert.ok(fitted.usageFieldsOmitted?.usedIn > 0, `spare ${spare}`);
  }
});

test("a long usedIn list is kept whole when the finished result has room, and charged its exact size", () => {
  const list = Array.from({ length: 20 }, (_, index) => `pages/${"section-".repeat(60)}${index}.md`);
  const record = { warning: "w", family: "danger", paints: ["esp-badge"] };
  const base = { statusWarningPaints: [record] };
  const withList = { statusWarningPaints: [{ ...record, usedIn: list }] };
  assert.ok(bytes(withList) - bytes(base) > 8 * 1024, "the list is longer than the old separate ceiling");
  const usedIn = new Map([["w", list]]);
  const fitted = addUsageFields(base, { usedIn });
  assert.deepEqual(fitted.statusWarningPaints[0].usedIn, list);
  // A result with exactly the room the list needs keeps it; one byte less sheds it.
  const exact = LIMITS.githubOutputBytes - bytes({ filler: "", ...withList });
  const exactFit = addUsageFields({ filler: "f".repeat(exact), ...base }, { usedIn });
  assert.ok(bytes(exactFit) <= LIMITS.githubOutputBytes);
  assert.equal(exactFit.statusWarningPaints[0].usedIn?.length, 20);
  const tight = addUsageFields({ filler: "f".repeat(exact + 1), ...base }, { usedIn });
  assert.equal(tight.statusWarningPaints[0].usedIn, undefined);
});

test("a skipped report whose summary cannot fit is left out of the JSON", () => {
  // Thirty bytes remain, less than the smallest summary needs.
  const base = { filler: "f".repeat(LIMITS.githubOutputBytes - bytes({ filler: "" }) - 30) };
  const fitted = addUsageFields(base, { skipped: skippedReport(3) });
  assert.equal(fitted.contextUsageSkipped, undefined);
  assert.deepEqual(fitted, base);
});

test("a skipped report keeps its summary and as many rows as fit, whatever room the wrapper leaves", () => {
  const skipped = skippedReport(23);
  const smallest = bytes({ contextUsageSkipped: { ...skipped, items: [], truncated: true } }) - 1;
  for (let spare = smallest; spare < smallest + 700; spare += 1) {
    const base = { filler: "f".repeat(LIMITS.githubOutputBytes - bytes({ filler: "" }) - spare) };
    const fitted = addUsageFields(base, { skipped });
    assert.ok(bytes(fitted) <= LIMITS.githubOutputBytes, `spare ${spare}`);
    assert.equal(fitted.contextUsageSkipped?.total, 23, `spare ${spare}`);
  }
});

test("a skipped row whose serialized prefix fits exactly is kept, with no comma charged for the first row", () => {
  const row = { file: "pages/a.md", code: "pages.document_invalid" };
  const skipped = { count: 2, items: [row, { file: "pages/b.md", code: "x" }] };
  const room = bytes({ ...skipped, items: [row], truncated: true });
  const exact = boundSkippedLinks(skipped, room);
  assert.equal(exact.items.length, 1, "one row fits the room exactly");
  assert.equal(boundSkippedLinks(skipped, room - 1).items.length, 0, "one byte less keeps none");
});

test("an untruncated report that is one byte too big keeps a shorter prefix and says it is truncated", () => {
  const items = [{ file: "pages/a.md", code: "x" }, { file: "pages/b.md", code: "y" }];
  const skipped = { count: 2, items, truncated: false };
  assert.equal(boundSkippedLinks(skipped, bytes(skipped)), skipped, "a report that fits is returned as it is");
  const tight = boundSkippedLinks(skipped, bytes(skipped) - 1);
  assert.equal(tight.truncated, true);
  assert.ok(tight.items.length < items.length);
  assert.ok(bytes(tight) <= bytes(skipped) - 1);
});
