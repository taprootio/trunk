import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from "@taprootio/espalier/shared/theme";

import { runCli } from "../src/cli.js";

const fixtures = new URL("./fixtures/_shared/design/", import.meta.url);
const versionedSeed = JSON.parse(await readFile(new URL("seed.json", fixtures), "utf8"));
const compact = { kind: "choice", adjustmentId: "density", choiceId: "compact" };
const paired = { kind: "choice", adjustmentId: "type-pairing", choiceId: "plain-print" };
const FONT = {
  family: "Fraunces", weight: "600", style: "normal", file: "fonts/fraunces.woff2", notice: "fonts/OFL.txt",
};
const DEFAULT_LIST = ["design", "list"];
const DEFAULT_RESOLVE = ["design", "resolve", "--baseline", "baseline.json", "--operation", "operation.json"];
const EXPLICIT_CATALOGUE = ["--catalogue", "catalogue/seed.json"];
const LIST = [...DEFAULT_LIST, ...EXPLICIT_CATALOGUE];
const RESOLVE = [...DEFAULT_RESOLVE, ...EXPLICIT_CATALOGUE];

function fixtureSeed(named) {
  const seed = structuredClone(versionedSeed);
  const edition = seed.editions[0];
  for (const [scheme, defaults] of [["light", DEFAULT_LIGHT_THEME], ["dark", DEFAULT_DARK_THEME]]) {
    const { surface, raised1, border } = defaults.lightness;
    Object.assign(edition.presentation[scheme], {
      seedColor: "#00b1d0",
      lightness: { surface },
      contexts: { feature: { lightness: { surface, raised1, border } } },
      fontHeadings: "serif",
    });
  }
  if (named) edition.adjustments[0].choices[0].values["light.fontHeadings"] = '"Fraunces", serif';
  return seed;
}

async function writeJson(filePath, value) {
  await writeFile(filePath, JSON.stringify(value));
}

async function fixture(t, { named = false } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "taproot-design-cli-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = path.join(root, "empty-workspace");
  const catalogue = path.join(cwd, "catalogue");
  const manifest = path.join(catalogue, "source-manifest.json");
  const output = path.join(root, "github-output");
  await mkdir(catalogue, { recursive: true });
  const seed = fixtureSeed(named);
  const baseline = { seedId: seed.id, editionId: seed.editions[0].id, presentation: seed.editions[0].presentation };
  const operation = named ? paired : compact;

  await Promise.all([
    writeJson(path.join(catalogue, "seed.json"), seed),
    writeJson(path.join(cwd, "baseline.json"), baseline),
    writeJson(path.join(cwd, "operation.json"), operation),
    writeFile(output, "untouched\n"),
  ]);

  async function run(arguments_) {
    let text = "";
    const exitCode = await runCli({
      arguments_,
      cwd,
      environment: {
        XDG_CONFIG_HOME: path.join(root, "empty-config"),
        GITHUB_OUTPUT: output,
      },
      stdout: { write(value) { text += value; } },
      stderr: { write() {} },
      fetch() { assert.fail("An offline design command attempted network access"); },
    });
    assert.equal(await readFile(output, "utf8"), "untouched\n");
    return { exitCode, text };
  }

  return { root, cwd, catalogue, manifest, seed, baseline, operation, run };
}

function inventory(font = FONT) {
  return {
    version: 1,
    rasters: { "not-installed": { file: "missing.webp", notice: null } },
    fonts: [font],
    photos: { cover: { file: "demo-only.jpg" } },
    publication: "publication.json",
  };
}

async function supplyFraunces(directory) {
  const fonts = path.join(directory, "fonts");
  await mkdir(fonts, { recursive: true });
  await Promise.all([
    copyFile(new URL("fraunces-opsz-latin.woff2", fixtures), path.join(fonts, "fraunces.woff2")),
    copyFile(new URL("OFL.txt", fixtures), path.join(fonts, "OFL.txt")),
  ]);
}

function diagnostic(run, field, code, exitCode = 1) {
  const result = JSON.parse(run.text);
  assert.equal(run.exitCode, exitCode);
  assert.deepEqual(Object.keys(result).sort(), ["diagnostics", "ok"]);
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].field, field);
  assert.equal(result.diagnostics[0].code, code);
}

test("design list discovers editions, briefs and choices using only the seed", async t => {
  const site = await fixture(t);
  await writeFile(site.manifest, "Invalid JSON that discovery must never read.");
  const { exitCode, text } = await site.run(LIST);
  const { id, label, brief, editions: [edition] } = site.seed;

  assert.equal(exitCode, 0);
  assert.deepEqual(JSON.parse(text), {
    ok: true,
    value: {
      id, label, brief,
      editions: [{
        id: edition.id,
        label: edition.label,
        brief: edition.brief,
        adjustments: [
          {
            id: "type-pairing", label: "Type pairing", scope: "both",
            writes: ["light.fontHeadings", "light.fontBody", "dark.fontHeadings", "dark.fontBody"],
            choices: [{ id: "plain-print", label: "Plain print" }],
          },
          {
            id: "density", label: "Sheet density", scope: "global", writes: ["style.pageSheetBlockInset"],
            choices: [{ id: "compact", label: "Compact" }],
          },
        ],
      }],
    },
  });
});

test("the bundled Field Guide is discovered and every edition and choice resolves offline", async t => {
  const site = await fixture(t);
  const seed = JSON.parse(await readFile(new URL("../catalogue/seed.json", import.meta.url), "utf8"));
  const listed = await site.run(DEFAULT_LIST);
  assert.equal(listed.exitCode, 0);
  const { ok, value } = JSON.parse(listed.text);
  assert.equal(ok, true);
  assert.equal(value.id, "field-guide");
  assert.deepEqual(value.brief, seed.brief);
  assert.deepEqual(value.editions.map(({ id }) => id), ["pacific-northwest", "sonoran"]);
  const [first, second] = seed.editions;

  for (const [edition, other] of [[first, second], [second, first]]) {
    const entry = value.editions.find(({ id }) => id === edition.id);
    assert.deepEqual(entry.brief, edition.brief);
    assert.deepEqual(entry.adjustments, edition.adjustments.map(adjustment => ({
      id: adjustment.id,
      label: adjustment.label,
      scope: adjustment.scope,
      writes: adjustment.writes,
      choices: adjustment.choices.map(({ id, label }) => ({ id, label })),
    })));
    const baseline = { seedId: seed.id, editionId: other.id, presentation: other.presentation };
    await writeJson(path.join(site.cwd, "baseline.json"), baseline);
    await writeJson(path.join(site.cwd, "operation.json"), { kind: "edition", editionId: edition.id });
    const selected = await site.run(DEFAULT_RESOLVE);
    assert.equal(selected.exitCode, 0, selected.text);
    const selectedBaseline = JSON.parse(selected.text).value.after;
    assert.deepEqual(selectedBaseline, { seedId: seed.id, editionId: edition.id, presentation: edition.presentation });

    await writeJson(path.join(site.cwd, "baseline.json"), selectedBaseline);
    for (const adjustment of edition.adjustments) {
      for (const choice of adjustment.choices) {
        await writeJson(path.join(site.cwd, "operation.json"), {
          kind: "choice", adjustmentId: adjustment.id, choiceId: choice.id,
        });
        const proposed = await site.run(DEFAULT_RESOLVE);
        assert.equal(proposed.exitCode, 0, `${edition.id}/${adjustment.id}/${choice.id} ${proposed.text}`);
        const { before, after } = JSON.parse(proposed.text).value;
        assert.deepEqual(before, selectedBaseline);
        assert.equal(after.editionId, edition.id);
        for (const [field, expected] of Object.entries(choice.values)) {
          const actual = field.split(".").reduce((current, segment) => current[segment], after.presentation);
          assert.deepEqual(actual, expected, field);
        }
      }
    }
  }
});

test("an explicit missing catalogue does not fall back to the bundled seed", async t => {
  const site = await fixture(t);
  await rm(path.join(site.catalogue, "seed.json"));
  diagnostic(await site.run(LIST), "catalogue", "unresolved");
  diagnostic(await site.run(RESOLVE), "catalogue", "unresolved");
});

test("design resolve succeeds with generic families without writing workspace or input files", async t => {
  const site = await fixture(t);
  const { exitCode, text } = await site.run(RESOLVE);
  const result = JSON.parse(text);

  assert.equal(exitCode, 0);
  assert.deepEqual(result, {
    ok: true,
    value: {
      before: site.baseline,
      after: {
        ...site.baseline,
        presentation: {
          ...site.baseline.presentation,
          style: { ...site.baseline.presentation.style, pageSheetBlockInset: "1" },
        },
      },
      changed: ["style.pageSheetBlockInset"],
    },
  });
  assert.deepEqual((await readdir(site.cwd)).sort(), ["baseline.json", "catalogue", "operation.json"]);
  assert.deepEqual(await readdir(site.catalogue), ["seed.json"]);
  for (const [file, value] of [
    ["catalogue/seed.json", site.seed], ["baseline.json", site.baseline], ["operation.json", site.operation],
  ]) {
    assert.equal(await readFile(path.join(site.cwd, file), "utf8"), JSON.stringify(value));
  }
});

test("design resolve uses the local licensed face and leaves raster files to packaging", async t => {
  const site = await fixture(t, { named: true });
  diagnostic(await site.run(RESOLVE), "light.fontHeadings", "unresolved");

  await supplyFraunces(site.catalogue);
  await writeJson(site.manifest, inventory());
  const { exitCode, text } = await site.run(RESOLVE);
  assert.equal(exitCode, 0);
  const result = JSON.parse(text);
  assert.equal(result.value.after.presentation.light.fontHeadings, '"Fraunces", serif');
  assert.deepEqual(result.value.changed, ["light.fontBody", "light.fontHeadings", "dark.fontBody", "dark.fontHeadings"]);

  for (const face of [{ weight: "500" }, { style: "italic" }]) {
    await writeJson(site.manifest, inventory({ ...FONT, ...face }));
    diagnostic(await site.run(RESOLVE), "light.fontHeadings", "unresolved");
  }
});

test("design resolve rejects unsafe, absent and nonfont resources", async t => {
  const site = await fixture(t, { named: true });
  await supplyFraunces(site.catalogue);

  for (const [file, code] of [
    ["../outside.woff2", "invalid"], ["https://example.invalid/face.woff2", "invalid"],
    ["C:/fonts/face.woff2", "invalid"], ["//host/path/face.woff2", "invalid"], ["fonts/absent.woff2", "unresolved"],
  ]) {
    await writeJson(site.manifest, inventory({ ...FONT, file }));
    diagnostic(await site.run(RESOLVE), "fonts[0].file", code);
  }

  await writeJson(site.manifest, inventory({ ...FONT, notice: "fonts/missing-notice.txt" }));
  diagnostic(await site.run(RESOLVE), "fonts[0].notice", "unresolved");
  await writeJson(site.manifest, inventory({ ...FONT, file: "fonts/OFL.txt" }));
  diagnostic(await site.run(RESOLVE), "fonts[0].file", "invalid");
});

test("design resolve rejects corrupt font data and blank notices", async t => {
  const site = await fixture(t, { named: true });
  await supplyFraunces(site.catalogue);
  await writeJson(site.manifest, inventory());

  const fontPath = path.join(site.catalogue, FONT.file);
  const original = await readFile(fontPath);
  const badPayload = Buffer.from(original);
  // The fixture has no trailing metadata. Overwrite the latter half of its compressed stream.
  badPayload.fill(0, original.length - Math.floor(original.readUInt32BE(20) / 2));
  const badDirectory = Buffer.from(original);
  badDirectory.writeUInt16BE(0xffff, 12);
  for (const file of [badPayload, badDirectory]) {
    await writeFile(fontPath, file);
    diagnostic(await site.run(RESOLVE), "fonts[0].file", "invalid");
  }

  await writeFile(fontPath, original);
  for (const notice of ["", "  \t\r\n", "License\u0000"]) {
    await writeFile(path.join(site.catalogue, FONT.notice), notice);
    diagnostic(await site.run(RESOLVE), "fonts[0].notice", "invalid");
  }
  await writeJson(site.manifest, inventory({ ...FONT, notice: FONT.file }));
  diagnostic(await site.run(RESOLVE), "fonts[0].notice", "invalid");
});

test("design resolve refuses a link at the font, parent directory or companion manifest", async t => {
  const site = await fixture(t, { named: true });
  const external = path.join(site.root, "external");
  await supplyFraunces(external);
  await symlink(path.join(external, "fonts"), path.join(site.catalogue, "linked"), "dir");
  await symlink(path.join(external, "fonts", "fraunces.woff2"), path.join(site.catalogue, "linked.woff2"), "file");

  for (const file of ["linked.woff2", "linked/fraunces.woff2"]) {
    await writeJson(site.manifest, inventory({ ...FONT, file }));
    diagnostic(await site.run(RESOLVE), "fonts[0].file", "invalid");
  }

  const externalManifest = path.join(external, "manifest.json");
  await writeJson(externalManifest, inventory());
  await rm(site.manifest);
  await symlink(externalManifest, site.manifest, "file");
  diagnostic(await site.run(RESOLVE), "source-manifest.json", "invalid");
});

test("design commands refuse malformed files and keep protected changes atomic", async t => {
  const site = await fixture(t);
  const operationPath = path.join(site.cwd, "operation.json");
  await writeJson(operationPath, { ...compact, protectedPaths: ["style"] });
  diagnostic(await site.run(RESOLVE), "style", "protected");
  await writeFile(operationPath, '{"kind":"edition","kind":"choice"}');
  diagnostic(await site.run(RESOLVE), "operation.kind", "duplicate");
  await writeFile(operationPath, "bad JSON");
  diagnostic(await site.run(RESOLVE), "operation", "invalid");
});

test("design help is available while malformed invocations remain standalone usage errors", async t => {
  const site = await fixture(t);
  const top = await site.run(["--help"]);
  assert.match(top.text, /^  design list\s+List the editions/mu);
  assert.match(top.text, /^  design resolve\s+Propose and validate/mu);
  const help = await site.run(["design", "resolve", "--help"]);
  assert.equal(help.exitCode, 0);
  assert.match(help.text, /^Usage: taproot-site design resolve \[--catalogue <seed.json>\] --baseline <baseline.json> --operation <operation.json>/u);
  assert.match(help.text, /bundled Field Guide is the default/u);
  assert.match(help.text, /source-manifest\.json/u);
  assert.equal((await site.run(["help", "design", "professional-portfolio", "--json"])).exitCode, 0);
  assert.equal((await site.run(["--config", "design", "help", "designs", "--json"])).exitCode, 0);

  for (const [arguments_, field] of [
    [["design"], "design"],
    [["design", "resolve"], "baseline"],
    [["design", "resolve", "--baseline", "baseline.json"], "operation"],
    [["design", "list", "--catalogue"], "catalogue"],
    [[...LIST, "--catalogue", "repeat.json"], "catalogue"],
    [["--config", "ignored.json", "--legal-drafts", "--legal-drafts", ...LIST], "design"],
    [["--config", "--config", "ignored.json", ...LIST], "design"],
    [["--config", ...LIST], "design"],
    [["--config", ...RESOLVE], "design"],
    [["--config", "design", "--help"], "design"],
    [["--config=ignored.json", ...LIST], "design"],
    [["-h", ...LIST], "design"],
    [["--catalogue", "seed.json", ...LIST], "design"],
  ]) {
    diagnostic(await site.run(arguments_), field, "invalid", 2);
  }
});
