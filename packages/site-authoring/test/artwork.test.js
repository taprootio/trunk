import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  APPEARANCE_SCALAR_FIELDS,
  appearanceImageIds,
  buildAppearanceScalarOperations,
  libraryForWorkspace,
  readBreadcrumbArtworkSettings,
  requireArtworkReferences,
  validateAppearanceScalarGroup,
} from "../src/appearance-contract.js";
import {
  ARTWORK_COLOR_TOKENS,
  ARTWORK_LIBRARY_MAX_BYTES,
  ARTWORK_LIBRARY_MAX_ENTRIES,
  ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME,
  ARTWORK_SVG_MAX_BYTES,
  artworkFootprint,
  artworkLibraryImageIds,
  artworkUsesOf,
  checkArtworkReferences,
  parseArtworkLibrary,
  parseArtworkUse,
  parseVerdictArtwork,
  resolveArtworkUse,
} from "../src/_shared/artwork.js";
import { ARTWORK_EXAMPLE } from "../src/artwork-reference.js";
import { contentHash } from "../src/image-metadata.js";
import { pageArtworkItemUses, parsePageArtwork } from "../src/_shared/page-artwork.js";
import {
  projectSettingsGroup,
  SETTINGS_GROUPS,
  SETTINGS_TYPE_BRAND,
  SETTINGS_TYPE_SITE_HEADER,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "../src/settings-catalog.js";

const vectors = JSON.parse(await readFile(new URL("./fixtures/_shared/artwork-vectors.json", import.meta.url), "utf8"));

const SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M1 1L4 8" fill="none" stroke="#8c4" stroke-width="3"/></svg>';
const PNG_ID = "11111111-1111-4111-8111-111111111111";
const WEBP_ID = "22222222-2222-4222-8222-222222222222";
const PNG_BYTES = Buffer.from("not really a png, only its bytes are hashed");
const WEBP_BYTES = Buffer.from("not really a webp either");

const SVG_ENTRY = vectors.libraryAccepted.find(vector => vector.name === "svg-entry").input;

const textOf = vector => vector.text ?? JSON.stringify(vector.input);

function generatedLibrary({ entries, paths, segments, padding = 0 }) {
  const path = index => ({
    d: "M0 0" + "L1 1".repeat(segments) + (index === paths - 1 ? " ".repeat(padding) : ""),
    fill: "currentColor",
    stroke: "none",
    strokeWidth: "0",
    strokeLinecap: "butt",
    strokeLinejoin: "miter",
    fillRule: "nonzero",
  });
  const svg = { viewBox: "0 0 1 1", paths: Array.from({ length: paths }, (_, index) => path(index)) };
  return JSON.stringify(Object.fromEntries(Array.from({ length: entries }, (_, index) => [`art-${index}`, { svg }])));
}

async function workspaceWithFiles(context, files = {}) {
  const directory = await mkdtemp(join(tmpdir(), "taproot-artwork-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  for (const [relative, contents] of Object.entries(files)) {
    await mkdir(join(directory, ...relative.split("/").slice(0, -1)), { recursive: true });
    await writeFile(join(directory, ...relative.split("/")), contents);
  }
  return directory;
}

const uploadRecord = (imageId, bytes, contentType) => ({ imageId, contentHash: contentHash(bytes), contentType });

function mediaManifest() {
  return {
    media: {
      "artwork/paper.png": uploadRecord(PNG_ID, PNG_BYTES, "image/png"),
      "artwork/grain.webp": uploadRecord(WEBP_ID, WEBP_BYTES, "image/webp"),
    },
  };
}

const rasterWorkspace = {
  "artwork/ornament.svg": SVG,
  "artwork/paper.png": PNG_BYTES,
  "artwork/grain.webp": WEBP_BYTES,
};

test("the CLI copy of the artwork contract passes the shared vectors", () => {
  assert.equal(ARTWORK_LIBRARY_MAX_ENTRIES, vectors.limits.libraryEntries);
  assert.equal(ARTWORK_LIBRARY_MAX_ENTRIES_PER_SCHEME, vectors.limits.libraryEntriesPerScheme);
  assert.equal(ARTWORK_LIBRARY_MAX_BYTES, vectors.limits.libraryLength);
  assert.equal(ARTWORK_SVG_MAX_BYTES, vectors.limits.svgLength);
  assert.deepEqual([...ARTWORK_COLOR_TOKENS].sort(), [...vectors.tokens].sort());
  for (const vector of vectors.libraryAccepted) {
    const result = parseArtworkLibrary(textOf(vector));
    assert.equal(result.ok && result.canonical, vector.canonical, vector.name);
    assert.equal(parseArtworkLibrary(vector.canonical).canonical, vector.canonical, `${vector.name} is a fixed point`);
  }
  for (const spec of vectors.libraryGeneratedAccepted) assert.equal(parseArtworkLibrary(generatedLibrary(spec)).ok, true, spec.name);
  for (const vector of vectors.libraryRefused) assert.equal(parseArtworkLibrary(textOf(vector)).code, vector.reason, vector.name);
  for (const spec of vectors.libraryGeneratedRefused) assert.equal(parseArtworkLibrary(generatedLibrary(spec)).code, spec.reason, spec.name);
  for (const vector of vectors.useAccepted) {
    const result = parseArtworkUse(textOf(vector), vector.slot);
    assert.equal(result.ok && result.canonical, vector.canonical, vector.name);
  }
  for (const vector of vectors.useRefused) assert.equal(parseArtworkUse(textOf(vector), vector.slot).code, vector.reason, vector.name);
  for (const { name, library, ids } of vectors.imageIds) {
    assert.deepEqual(artworkLibraryImageIds(typeof library === "string" ? library : JSON.stringify(library)), ids, name);
  }
  for (const { name, use, defaults, resolved } of vectors.resolve) assert.deepEqual(resolveArtworkUse(use, defaults), resolved, name);
  for (const { name, library, uses, contexts, problems } of vectors.references) {
    const found = checkArtworkReferences(typeof library === "string" ? library : JSON.stringify(library), uses, contexts);
    assert.deepEqual(found.map(({ field, code }) => ({ field, reason: code })), problems, name);
  }
  for (const { name, groups, overflows } of vectors.libraryCapacity) {
    const library = {};
    const uses = {};
    for (const { count, schemes } of groups) {
      for (let index = 0; index < count; index++) {
        const art = `art-${Object.keys(library).length}`;
        library[art] = { imageId: PNG_ID };
        for (const scheme of schemes) uses[`pageArtwork.items[${Object.keys(uses).length}]`] = { art, scheme };
      }
    }
    const problems = checkArtworkReferences(library, uses, [], true);
    assert.deepEqual(problems.map(({ field, code }) => [field, code]),
      Array.from({ length: overflows }, () => ["artworkLibrary", "library_too_many_entries"]), name);
  }
  for (const { name, input, expected } of vectors.footprint) {
    const footprint = artworkFootprint(input);
    for (const key of Object.keys(expected)) assert.ok(Math.abs(footprint[key] - expected[key]) < 1e-5, `${name} ${key}`);
  }
});

test("help artwork's example is accepted by the same validators push uses", () => {
  assert.deepEqual(Object.keys(ARTWORK_EXAMPLE.artworkLibrary), ["ornament", "paper"]);
  const slots = Object.entries(ARTWORK_EXAMPLE).filter(([key]) => key !== "artworkLibrary" && key !== "pageArtwork");
  for (const [name, example] of slots) {
    const uses = artworkUsesOf(name, example);
    assert.equal(uses.length, name === "placeVerdictArtwork" ? example.items.length : 1, name);
    for (const item of uses) {
      const parsed = parseArtworkUse(item, { allowContext: name !== "horizontalRuleArtwork" });
      assert.equal(parsed.ok, true, name);
      assert.ok(Object.hasOwn(ARTWORK_EXAMPLE.artworkLibrary, parsed.use.art), `${name} names an entry the example library has`);
    }
  }
  const layers = parsePageArtwork(ARTWORK_EXAMPLE.pageArtwork);
  assert.equal(layers.ok, true, layers.message);
  for (const [, use] of pageArtworkItemUses(layers.layers)) {
    assert.ok(Object.hasOwn(ARTWORK_EXAMPLE.artworkLibrary, use.art), "a page layer names an entry the example library has");
  }
});

function stylesWith(overrides) {
  const defaults = Object.fromEntries(
    APPEARANCE_SCALAR_FIELDS.filter(field => field.settingsType === SETTINGS_TYPE_TAPROOT_STYLES && !field.onlyIfPresent)
      .map(({ name, default: value }) => [name, value]),
  );
  return { ...defaults, ...overrides };
}

const validateStyles = (overrides, knownImageIds = new Set()) =>
  validateAppearanceScalarGroup(SETTINGS_TYPE_TAPROOT_STYLES, stylesWith(overrides), knownImageIds);

test("a library and its uses are checked in place, and the field is named", () => {
  assert.doesNotThrow(() => validateStyles({ artworkLibrary: SVG_ENTRY, cornerArtwork: { art: "ornament", fill: "--esp-color-border" } }));
  assert.doesNotThrow(() => validateStyles({ artworkLibrary: "", cornerArtwork: "", horizontalRuleArtwork: "", placeVerdictArtwork: "" }));
  const refusals = [
    [{ artworkLibrary: { Bad: SVG_ENTRY.ornament } }, "taproot-styles.artworkLibrary", "theme.artwork_invalid"],
    [{ cornerArtwork: { art: "ornament", fill: "#fff" } }, "taproot-styles.cornerArtwork", "theme.artwork_invalid"],
    [{ placeVerdictArtwork: { items: [{ art: "ornament", tint: "x" }], size: 2 } }, "taproot-styles.placeVerdictArtwork", "theme.artwork_invalid"],
    [{ horizontalRuleArtwork: { art: "ornament", context: "inverted" } }, "taproot-styles.horizontalRuleArtwork", "theme.artwork_invalid"],
  ];
  for (const [overrides, field, code] of refusals) {
    assert.throws(() => validateStyles(overrides), error => error.code === code && error.field === field, field);
  }
});

test("a library whose only key is __proto__ is refused, not dropped into a clear", async context => {
  // JSON.parse makes `__proto__` an own key; copying it into a plain object would silently drop it.
  const library = JSON.parse(`{"__proto__":{"imageId":"${PNG_ID}"}}`);
  const workspace = await workspaceWithFiles(context, {});
  const resolved = await readBreadcrumbArtworkSettings(workspace, { artworkLibrary: library }, { mediaManifest: mediaManifest() });
  assert.throws(
    () => validateStyles({ artworkLibrary: resolved.artworkLibrary }, new Set([PNG_ID])),
    error => error.code === "theme.artwork_invalid" && error.field === "taproot-styles.artworkLibrary",
  );
});

test("a library image id must be one the workspace recorded", () => {
  const library = { paper: { imageId: PNG_ID } };
  assert.throws(
    () => validateStyles({ artworkLibrary: library }),
    error => error.code === "theme.image_reference_unknown" && error.field === "taproot-styles.artworkLibrary.paper",
  );
  assert.doesNotThrow(() => validateStyles({ artworkLibrary: library }, new Set([PNG_ID])));
});

test("the retired { file, color } and geometry forms are refused with the new form shown", () => {
  for (const field of ["cornerArtwork", "horizontalRuleArtwork", "placeVerdictArtwork"]) {
    for (const retired of [{ file: "corner.svg" }, { file: "flourish.svg", color: "original" }, SVG_ENTRY.ornament.svg]) {
      let repair;
      assert.throws(
        () => validateStyles({ [field]: retired }),
        error => {
          const suggested = /then use `([^`]+)` here/u.exec(error.message)?.[1];
          if (suggested !== undefined) repair = JSON.parse(suggested);
          return error.code === "theme.artwork_invalid" && error.field === `taproot-styles.${field}`
            && error.message.includes("artworkLibrary") && repair !== undefined;
        },
        field,
      );
      const use = { art: "ornament", ...(retired.color === "original" ? { paint: "original" } : {}) };
      assert.deepEqual(repair, field === "placeVerdictArtwork" ? { items: [use], size: 2 } : use);
      assert.doesNotThrow(() => validateStyles({ artworkLibrary: SVG_ENTRY, [field]: repair }));
    }
  }
  for (const name of ["cornerArtworkColor", "horizontalRuleArtworkColor"]) {
    assert.ok(!APPEARANCE_SCALAR_FIELDS.some(field => field.name === name), `${name} is retired`);
  }
});

/** Every appearance group at its defaults, with the styles overridden. */
function appearanceDocuments(styleOverrides = {}) {
  const defaults = settingsType => Object.fromEntries(
    APPEARANCE_SCALAR_FIELDS.filter(field => field.settingsType === settingsType).map(field => [field.name, field.default]),
  );
  return {
    [SETTINGS_TYPE_TAPROOT_STYLES]: stylesWith(styleOverrides),
    [SETTINGS_TYPE_BRAND]: defaults(SETTINGS_TYPE_BRAND),
    [SETTINGS_TYPE_SITE_HEADER]: defaults(SETTINGS_TYPE_SITE_HEADER),
    [SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES]: defaults(SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES),
  };
}

const sentArtwork = styleOverrides => Object.fromEntries(
  buildAppearanceScalarOperations(appearanceDocuments(styleOverrides), new Set())
    .filter(operation => /rtwork/u.test(operation.setting))
    .map(operation => [operation.setting, operation.value]),
);

test("artwork is sent only when the workspace carries it, an empty string clears, and an empty library is a clear", () => {
  const unset = sentArtwork({});
  for (const name of ["artworkLibrary", "cornerArtwork", "horizontalRuleArtwork", "placeVerdictArtwork"]) {
    assert.ok(!(name in unset), `${name} is left alone when the file omits it`);
  }
  const explicit = sentArtwork({
    artworkLibrary: {},
    cornerArtwork: "",
    placeVerdictArtwork: { items: [{ art: "ornament", opacity: 1, flip: "x" }], size: 2 },
  });
  assert.equal(explicit.artworkLibrary, "");
  assert.equal(explicit.cornerArtwork, "");
  assert.equal(explicit.placeVerdictArtwork, '{"items":[{"art":"ornament","flip":"x"}],"size":2}');
  assert.ok(!("horizontalRuleArtwork" in explicit));
});

test("a library entry written as a file becomes its stored form", async context => {
  const workspace = await workspaceWithFiles(context, rasterWorkspace);
  const resolved = await readBreadcrumbArtworkSettings(workspace, {
    artworkLibrary: {
      ornament: { file: "artwork/ornament.svg" },
      paper: { file: "artwork/paper.png" },
      grain: { file: "artwork/grain.webp" },
      stored: { imageId: PNG_ID },
    },
  }, { mediaManifest: mediaManifest() });
  assert.deepEqual(resolved.artworkLibrary.paper, { imageId: PNG_ID });
  assert.deepEqual(resolved.artworkLibrary.grain, { imageId: WEBP_ID });
  assert.deepEqual(resolved.artworkLibrary.stored, { imageId: PNG_ID });
  assert.equal(resolved.artworkLibrary.ornament.svg.paths[0].stroke, "#8c4", "an SVG keeps its own colors");
  assert.ok(parseArtworkLibrary(resolved.artworkLibrary).ok);
  assert.deepEqual(appearanceImageIds({ [SETTINGS_TYPE_TAPROOT_STYLES]: resolved }), [PNG_ID, WEBP_ID]);
});

test("a raster that was not uploaded, or changed after its upload, names the upload command", async context => {
  const workspace = await workspaceWithFiles(context, rasterWorkspace);
  const read = (file, manifest) => readBreadcrumbArtworkSettings(
    workspace, { artworkLibrary: { paper: { file } } }, { mediaManifest: manifest },
  );
  for (const manifest of [undefined, { media: {} }]) {
    await assert.rejects(read("artwork/paper.png", manifest), error =>
      error.code === "theme.artwork_file_not_uploaded" && error.field === "taproot-styles.artworkLibrary.paper"
        && error.message.includes("taproot-site media upload artwork/paper.png"));
  }
  await writeFile(join(workspace, "artwork", "paper.png"), "a different picture at the same path");
  await assert.rejects(read("artwork/paper.png", mediaManifest()), error =>
    error.code === "theme.artwork_file_not_uploaded" && error.field === "taproot-styles.artworkLibrary.paper");
});

test("a library file with a missing source, an unsupported type or a stray key is refused by name", async context => {
  const workspace = await workspaceWithFiles(context, { ...rasterWorkspace, "artwork/photo.jpg": "jpeg", "artwork/loud.png": PNG_BYTES });
  const manifest = {
    media: {
      ...mediaManifest().media,
      "artwork/loud.png": uploadRecord(PNG_ID, PNG_BYTES, "image/jpeg"),
    },
  };
  const cases = [
    [{ file: "artwork/missing.png" }, "theme.artwork_file_invalid"],
    [{ file: "artwork/photo.jpg" }, "theme.artwork_file_invalid"],
    [{ file: "artwork/loud.png" }, "theme.artwork_file_invalid"],
    [{ file: "artwork/ornament.svg", color: "original" }, "theme.artwork_invalid"],
    [{ file: 5 }, "theme.artwork_file_invalid"],
  ];
  for (const [entry, code] of cases) {
    await assert.rejects(
      readBreadcrumbArtworkSettings(workspace, { artworkLibrary: { one: entry } }, { mediaManifest: manifest }),
      error => error.code === code && error.field === "taproot-styles.artworkLibrary.one",
      JSON.stringify(entry),
    );
  }
  await writeFile(join(workspace, "artwork", "ornament.svg"), SVG.replace("#8c4", "red"));
  await assert.rejects(
    readBreadcrumbArtworkSettings(workspace, { artworkLibrary: { one: { file: "artwork/ornament.svg" } } }),
    error => error.code === "theme.artwork_file_invalid" && error.field === "taproot-styles.artworkLibrary.one",
  );
});

test("a library past the entry limit is refused before any file is read", async context => {
  const workspace = await workspaceWithFiles(context, {});
  // None of these files exist: reading one would answer artwork_file_invalid instead.
  const artworkLibrary = Object.fromEntries(
    Array.from({ length: ARTWORK_LIBRARY_MAX_ENTRIES + 1 }, (_, index) => [`art-${index}`, { file: `artwork/missing-${index}.png` }]),
  );
  await assert.rejects(
    readBreadcrumbArtworkSettings(workspace, { artworkLibrary }, { mediaManifest: mediaManifest() }),
    error => error.code === "theme.artwork_invalid" && error.field === "taproot-styles.artworkLibrary"
      && error.message.includes(String(ARTWORK_LIBRARY_MAX_ENTRIES)),
  );
});

test("pull writes { file } for a raster whose local file is the uploaded one, and { imageId } otherwise", async context => {
  const workspace = await workspaceWithFiles(context, { "artwork/paper.png": PNG_BYTES, "artwork/grain.webp": "edited since the upload" });
  const library = {
    ornament: SVG_ENTRY.ornament,
    paper: { imageId: PNG_ID },
    grain: { imageId: WEBP_ID },
    elsewhere: { imageId: "33333333-3333-4333-8333-333333333333" },
  };
  const written = await libraryForWorkspace(workspace, library, mediaManifest());
  assert.deepEqual(written, {
    ornament: SVG_ENTRY.ornament,
    paper: { file: "artwork/paper.png" },
    grain: { imageId: WEBP_ID },
    elsewhere: { imageId: "33333333-3333-4333-8333-333333333333" },
  });
  assert.deepEqual(await libraryForWorkspace(workspace, library, { media: {} }), library, "an empty media manifest keeps every id");
  assert.deepEqual(await libraryForWorkspace(workspace, library, undefined), library);
  assert.equal(await libraryForWorkspace(workspace, "", mediaManifest()), "");
  // The file reference reads back as the id it came from.
  const reread = await readBreadcrumbArtworkSettings(workspace, { artworkLibrary: { paper: written.paper } }, { mediaManifest: mediaManifest() });
  assert.deepEqual(reread.artworkLibrary.paper, { imageId: PNG_ID });
});

test("the catalog reads the stored library and uses as objects, and a server without them projects only what it must", () => {
  const styles = SETTINGS_GROUPS.find(group => group.settingsType === SETTINGS_TYPE_TAPROOT_STYLES);
  const none = projectSettingsGroup(styles, { styleSettings: {} });
  assert.equal(none.cornerArtwork, "");
  assert.equal(none.horizontalRuleArtwork, "");
  assert.ok(!Object.hasOwn(none, "artworkLibrary") && !Object.hasOwn(none, "placeVerdictArtwork"));
  assert.ok(!Object.hasOwn(none, "cornerArtworkColor") && !Object.hasOwn(none, "horizontalRuleArtworkColor"));
  const stored = projectSettingsGroup(styles, {
    styleSettings: {
      artworkLibrary: JSON.stringify(SVG_ENTRY),
      cornerArtwork: '{"art":"ornament","fill":"--esp-color-border"}',
      placeVerdictArtwork: '{"items":[{"art":"ornament"}],"size":2}',
    },
  });
  assert.deepEqual(stored.artworkLibrary, SVG_ENTRY);
  assert.deepEqual(stored.cornerArtwork, { art: "ornament", fill: "--esp-color-border" });
  assert.deepEqual(stored.placeVerdictArtwork, { items: [{ art: "ornament" }], size: 2 });
  // A value stored in a retired or invalid form passes through as stored, for validation to refuse offline.
  const retired = projectSettingsGroup(styles, {
    styleSettings: { artworkLibrary: "{", cornerArtwork: '{"viewBox":"0 0 1 1","paths":[]}', placeVerdictArtwork: '{"art":"ornament","fill":"#fff"}' },
  });
  assert.equal(retired.artworkLibrary, "{");
  assert.deepEqual(retired.cornerArtwork, { viewBox: "0 0 1 1", paths: [] });
  assert.deepEqual(retired.placeVerdictArtwork, { art: "ornament", fill: "#fff" });
});

test("what the site holds and what the workspace sends compare as one canonical object", () => {
  const styles = SETTINGS_GROUPS.find(group => group.settingsType === SETTINGS_TYPE_TAPROOT_STYLES);
  const site = projectSettingsGroup(styles, { styleSettings: { artworkLibrary: JSON.stringify(SVG_ENTRY) } });
  const reordered = { ornament: { svg: { paths: SVG_ENTRY.ornament.svg.paths, viewBox: SVG_ENTRY.ornament.svg.viewBox } } };
  assert.equal(sentArtwork({ artworkLibrary: reordered }).artworkLibrary, sentArtwork({ artworkLibrary: site.artworkLibrary }).artworkLibrary);
  assert.equal(sentArtwork({ artworkLibrary: reordered }).artworkLibrary, JSON.stringify(SVG_ENTRY));
});

const THEMES = { lightTheme: { contexts: { inverted: {} } }, darkTheme: { contexts: { inverted: {} } } };

test("references are judged on what the site will hold: an omitted field keeps the site's value and an empty one clears it", () => {
  const current = {
    styleSettings: { artworkLibrary: JSON.stringify(SVG_ENTRY), cornerArtwork: '{"art":"ornament"}' },
  };
  // The workspace sends a use and leaves the library to the site.
  assert.doesNotThrow(() => requireArtworkReferences(
    { ...THEMES, placeVerdictArtwork: { items: [{ art: "ornament", context: "inverted" }], size: 2 } }, current,
  ));
  // Replacing the library breaks the use the workspace does not send.
  assert.throws(
    () => requireArtworkReferences({ ...THEMES, artworkLibrary: { other: SVG_ENTRY.ornament } }, current),
    error => error.code === "theme.artwork_unknown" && error.field === "taproot-styles.cornerArtwork"
      && error.problems[0].file === "settings/taproot-styles.json",
  );
  // Clearing the library with the use also cleared passes; clearing only the library does not.
  assert.doesNotThrow(() => requireArtworkReferences({ ...THEMES, artworkLibrary: "", cornerArtwork: "" }, current));
  assert.throws(() => requireArtworkReferences({ ...THEMES, artworkLibrary: "" }, current), { code: "theme.artwork_unknown" });
  // Retargeting the use with the rename passes.
  assert.doesNotThrow(() => requireArtworkReferences(
    { ...THEMES, artworkLibrary: { renamed: SVG_ENTRY.ornament }, cornerArtwork: { art: "renamed" } }, current,
  ));
});

test("library capacity uses both the authored and retained slots after the save", () => {
  const artworkLibrary = Object.fromEntries(Array.from({ length: 17 }, (_, index) => [`art-${index}`, { imageId: PNG_ID }]));
  const current = {
    styleSettings: {
      artworkLibrary: JSON.stringify(artworkLibrary),
      footerArtwork: '[{"art":"art-16","scheme":"dark","height":{"wide":2}}]',
    },
  };
  const pageArtwork = { items: [{ art: "art-15", scheme: "light", width: 2, anchor: "left" }] };
  assert.doesNotThrow(() => requireArtworkReferences({ ...THEMES, pageArtwork }, current));
  assert.throws(
    () => requireArtworkReferences({ ...THEMES, pageArtwork, footerArtwork: "" }, current),
    { code: "theme.artwork_invalid", field: "taproot-styles.artworkLibrary" },
  );
  const placeVerdictArtwork = { items: [{ art: "art-16", scheme: "dark" }], size: 2 };
  assert.doesNotThrow(() => requireArtworkReferences({ ...THEMES, pageArtwork, footerArtwork: "", placeVerdictArtwork }, current));
});

test("a use names a context both schemes declare, and every problem is listed", () => {
  const style = {
    ...THEMES,
    artworkLibrary: SVG_ENTRY,
    cornerArtwork: { art: "gone", context: "charcoal" },
    placeVerdictArtwork: { items: [{ art: "ornament", context: "inverted" }], size: 2 },
  };
  assert.throws(() => requireArtworkReferences(style), error =>
    error.code === "theme.artwork_unknown"
      && error.problems.map(problem => `${problem.field}:${problem.code}`).join() ===
        "taproot-styles.cornerArtwork:theme.artwork_unknown,taproot-styles.cornerArtwork:settings.context_unknown");
  // Offline there is no site: a use needs the workspace's own library.
  assert.throws(() => requireArtworkReferences({ ...THEMES, cornerArtwork: { art: "ornament" } }), { code: "theme.artwork_unknown" });
  assert.doesNotThrow(() => requireArtworkReferences({ ...THEMES, artworkLibrary: SVG_ENTRY }));
});

test("the verdict slot takes { items, size } and refuses a bare use with the new shape named", () => {
  const library = { ornament: SVG_ENTRY.ornament };
  assert.doesNotThrow(() => validateStyles({ artworkLibrary: library, placeVerdictArtwork: { items: [{ art: "ornament" }, { art: "ornament", flip: "x" }], size: 3.5 } }));
  const refusals = [
    { art: "ornament" },
    { items: [], size: 2 },
    { items: [{ art: "ornament" }, { art: "ornament" }, { art: "ornament" }], size: 2 },
    { items: ['{"art":"ornament"}'], size: 2 },
    { items: [{ art: "ornament" }], size: 0.5 },
    { items: [{ art: "ornament" }], size: 6.5 },
    { items: [{ art: "ornament" }] },
    { items: [{ art: "ornament" }], size: 2, extra: true },
  ];
  for (const value of refusals) {
    assert.throws(
      () => validateStyles({ artworkLibrary: library, placeVerdictArtwork: value }),
      error => error.code === "theme.artwork_invalid" && error.field === "taproot-styles.placeVerdictArtwork",
      JSON.stringify(value),
    );
  }
  assert.throws(() => validateStyles({ placeVerdictArtwork: { art: "ornament" } }), /items/u);
});

test("a divider arranged between rules or repeated accepts only a half turn", () => {
  const style = (arrangement, rotate) => ({
    ...THEMES,
    artworkLibrary: SVG_ENTRY,
    horizontalRuleArrangement: arrangement,
    horizontalRuleArtwork: { art: "ornament", rotate },
  });
  for (const arrangement of ["between-rules", "repeat"]) {
    assert.doesNotThrow(() => requireArtworkReferences(style(arrangement, 180)));
    assert.doesNotThrow(() => requireArtworkReferences(style(arrangement, 0)));
    assert.throws(
      () => requireArtworkReferences(style(arrangement, 90)),
      error => error.problems.some(problem => problem.field === "taproot-styles.horizontalRuleArtwork" && /0 or 180/u.test(problem.message)),
      arrangement,
    );
  }
  assert.doesNotThrow(() => requireArtworkReferences(style("art", 90)));
});
