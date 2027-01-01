import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { DEFAULT_LIGHT_THEME, SEMANTIC_COLOR_NAMES } from "@taprootio/espalier/shared/theme";

import { CLI_NAME, CLI_VERSION } from "../src/constants.js";
import { loadThemeTraceCompiler } from "../src/theme-resolve.js";
import { MONOREPO_ONLY, monorepoPath } from "./monorepo.js";

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_SITE_THEME = "test/fixtures/default-site-theme.json";

test("the release inventory stages the heading spacing corpus for the Trunk test suite", { skip: MONOREPO_ONLY }, () => {
  const release = JSON.parse(readFileSync(monorepoPath("release/trunk/site-authoring-release-manifest.json"), "utf8"));
  assert.ok(release.packageFiles.includes("test/fixtures/_shared/heading-spacing-corpus.json"));
});

test("the release inventory stages the round 2 artwork files", { skip: MONOREPO_ONLY }, () => {
  const expectedFiles = [
    "src/footer-artwork-warnings.js",
    "src/_shared/footer-artwork.js",
    "src/page-artwork-reference.js",
    "src/page-artwork-warnings.js",
    "src/_shared/page-artwork.js",
    "src/_shared/place-review-options.js",
    "src/rule-arrangement-warnings.js",
    "test/decorating-guide-examples.test.js",
    "test/fixtures/_shared/article-appearance-vectors.json",
    "test/fixtures/_shared/footer-artwork-vectors.json",
    "test/fixtures/_shared/page-artwork-vectors.json",
    "test/footer-artwork.test.js",
    "test/page-artwork.test.js",
  ];
  const release = JSON.parse(readFileSync(monorepoPath("release/trunk/site-authoring-release-manifest.json"), "utf8"));
  for (const file of expectedFiles) {
    assert.ok(release.packageFiles.includes(file), file);
  }
});

function packedPackage(output) {
  const packResult = JSON.parse(output);
  let packs = [];
  if (Array.isArray(packResult)) {
    packs = packResult;
  } else if (packResult !== null && typeof packResult === "object") {
    packs = Object.values(packResult);
  }
  assert.equal(packs.length, 1);
  assert.ok(Array.isArray(packs[0].files));
  return packs[0];
}

test("package metadata pins the repo Node baseline, the shared theme contract, and the public release identity", () => {
  const packageJson = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8"));
  assert.equal(packageJson.name, CLI_NAME);
  assert.equal(packageJson.version, CLI_VERSION);
  assert.equal(packageJson.type, "module");
  // The repo baseline, deliberately not docs-publisher's `>=24 <25`: nothing
  // in the authoring verbs needs Node 24, and pinning it would put Node 24
  // back on the agent's path.
  assert.deepEqual(packageJson.engines, { node: ">=22" });
  assert.deepEqual(packageJson.bin, { "taproot-site": "./bin/taproot-site.js" });
  // examples/ ships because the README's credential-free first command points
  // at it: a global install with nothing pulled has no other fixture to
  // validate (TR00647).
  assert.deepEqual(packageJson.files, [
    "bin/",
    "catalogue/fonts/*.woff2",
    "catalogue/notices/*.txt",
    "catalogue/notices/NOTICES",
    "catalogue/seed.json",
    "catalogue/source-manifest.json",
    "examples/", "src/", "LICENSE", "README.md", DEFAULT_SITE_THEME,
  ]);
  assert.deepEqual(packageJson.scripts, { test: "node --import ./test-support/isolated-home.js --test", prepack: "npm test" });
  // Exact, not a range: the CLI validates against one Espalier theme contract,
  // and the release manifest's identity gate refuses anything else.
  assert.deepEqual(packageJson.dependencies, { "@taprootio/espalier": "8.1.1", mediabunny: "1.61.1" });
  assert.equal(packageJson.devDependencies, undefined);
  // The public release identity (TR00635). The Trunk stager refuses a package
  // without public access, provenance, and the public repository pointer, and
  // the pointer names the public mirror rather than the private source.
  assert.deepEqual(packageJson.repository, {
    type: "git",
    url: "https://github.com/taprootio/trunk.git",
    directory: "packages/site-authoring",
  });
  assert.deepEqual(packageJson.publishConfig, { access: "public", provenance: true });
  // An owner authorizes the CLI directly since TR00634; the description must
  // not still describe it as a key-only tool.
  assert.doesNotMatch(packageJson.description, /key-authorized/u);
});

test("the installed Espalier compiler emits the pinned contrast trace", async () => {
  const computeThemeProperties = await loadThemeTraceCompiler();
  const trace = [];
  computeThemeProperties(DEFAULT_LIGHT_THEME, "light", trace);
  assert.deepEqual(trace.map(({ token }) => token).sort(), [...SEMANTIC_COLOR_NAMES].sort());
  const link = trace.find(({ token }) => token === "link");
  assert.ok(Number.isFinite(link.requested.l));
  assert.equal(link.contrast.against, "background");
});

test("the packaged surface is exactly the reviewed runtime", (testContext) => {
  const temporary = mkdtempSync(path.join(os.tmpdir(), "taproot-site-npm-pack-"));
  testContext.after(() => rmSync(temporary, { recursive: true, force: true }));
  const output = execFileSync(
    "npm",
    ["pack", "--workspaces=false", "--offline", "--json", "--ignore-scripts", "--pack-destination", temporary],
    {
      cwd: PACKAGE_ROOT,
      encoding: "utf8",
      env: { ...process.env, npm_config_cache: path.join(temporary, "npm-cache") },
    },
  );
  const packed = packedPackage(output);
  assert.deepEqual(packed.files.map(file => file.path).sort(), [
    // The npm package page and the license text the ISC declaration promises.
    "LICENSE",
    "README.md",
    "bin/taproot-site.js",
    // The bundled Field Guide catalogue ships without its demo media.
    "catalogue/fonts/fraunces-latin-400-normal.woff2",
    "catalogue/fonts/fraunces-latin-600-normal.woff2",
    "catalogue/fonts/plus-jakarta-sans-latin-400-normal.woff2",
    "catalogue/fonts/plus-jakarta-sans-latin-700-normal.woff2",
    "catalogue/fonts/syne-latin-700-normal.woff2",
    "catalogue/fonts/syne-latin-800-normal.woff2",
    "catalogue/fonts/young-serif-latin-400-normal.woff2",
    "catalogue/notices/NOTICES",
    "catalogue/notices/fraunces.txt",
    "catalogue/notices/plus-jakarta-sans.txt",
    "catalogue/notices/syne.txt",
    "catalogue/notices/young-serif.txt",
    "catalogue/seed.json",
    "catalogue/source-manifest.json",
    // The complete offline fixture the README's first command validates and
    // 'help fixture' locates (TR00647). About 32 KB unpacked, 17 KB of it the
    // light and dark theme pair in taproot-styles.json.
    "examples/riverbend-wellness/.taproot-site-media.json",
    "examples/riverbend-wellness/manifest.fixture.json",
    "examples/riverbend-wellness/nav.json",
    "examples/riverbend-wellness/pages/green-smoothie.md",
    "examples/riverbend-wellness/pages/index.md",
    "examples/riverbend-wellness/pages/journal-welcome.md",
    "examples/riverbend-wellness/pages/juice-bar.md",
    "examples/riverbend-wellness/pages/studio-tour.pm.json",
    "examples/riverbend-wellness/pages/visit.md",
    "examples/riverbend-wellness/redirects.json",
    "examples/riverbend-wellness/settings/brand.json",
    "examples/riverbend-wellness/settings/site-header.json",
    "examples/riverbend-wellness/settings/site-publishing-preferences.json",
    "examples/riverbend-wellness/settings/taproot-styles.json",
    "package.json",
    "src/_shared/README.md",
    "src/_shared/analytics-campaign.json",
    "src/_shared/analytics-link-label.json",
    "src/_shared/analytics-source-vocabulary.json",
    "src/_shared/article-appearance.js",
    "src/_shared/article-appearance.json",
    "src/_shared/artwork.js",
    "src/_shared/authored-tag-names.js",
    // The block spacing choices and flow stylesheet, generated from shared/ (TR01328).
    "src/_shared/block-flow.js",
    "src/_shared/blockquote-metadata.js",
    "src/_shared/brand-color.js",
    "src/_shared/brand-link.js",
    "src/_shared/breadcrumb-artwork.js",
    "src/_shared/breadcrumb-separators.js",
    "src/_shared/button-styles.js",
    "src/_shared/chrome-features.js",
    "src/_shared/chrome-paint-catalog-taproot.json",
    "src/_shared/code-languages.js",
    "src/_shared/compact-panel.js",
    "src/_shared/component-urls.js",
    "src/_shared/content-inset.js",
    "src/_shared/cta-decoration-paint.js",
    "src/_shared/design-checks.js",
    "src/_shared/design-presentation.js",
    "src/_shared/design-resolver.js",
    "src/_shared/design-resources.js",
    "src/_shared/design-seed.js",
    "src/_shared/design-validation.js",
    "src/_shared/display-scale.js",
    "src/_shared/external-link.js",
    "src/_shared/field-schema.json",
    "src/_shared/field-validation.js",
    "src/_shared/footer-alignment.js",
    "src/_shared/footer-artwork.js",
    "src/_shared/footer-branding.js",
    "src/_shared/footer-content.js",
    "src/_shared/footer-cta-styles.js",
    "src/_shared/footer-fit-widths.js",
    "src/_shared/footer-fit.js",
    "src/_shared/footer-font-metrics.js",
    "src/_shared/form-confirmation.js",
    "src/_shared/form-placement-presentation.js",
    "src/_shared/form-placement-presentation.json",
    "src/_shared/free-form-columns.js",
    "src/_shared/free-form-section-registry.json",
    "src/_shared/header-presentation.js",
    // The heading outline the generator publishes with, and the page-structure checks that replay it (TR00947).
    "src/_shared/heading-outline.js",
    "src/_shared/image-description-document.js",
    "src/_shared/image-description-validation.js",
    "src/_shared/image-processing.json",
    "src/_shared/json-duplicate-guard.js",
    "src/_shared/latest-posts-settings.js",
    "src/_shared/media-presentation.js",
    "src/_shared/page-artwork.js",
    "src/_shared/page-structure-checks.js",
    "src/_shared/page-tag-badge-modes.js",
    "src/_shared/page-type-tags.js",
    "src/_shared/place-review-options.js",
    "src/_shared/place-structured-data-questions.json",
    "src/_shared/place-taxonomy.js",
    // The images a page places, over the wire form, held to the API's extractor by a shared corpus (TR01364).
    "src/_shared/placed-image-ids.js",
    "src/_shared/published-content-types.json",
    "src/_shared/recipe-page-options.js",
    "src/_shared/recipe-step-contract.js",
    "src/_shared/recipe-step-contract.json",
    "src/_shared/save-button-styles.js",
    "src/_shared/share-image-shape.js",
    "src/_shared/site-check-rules.json",
    "src/_shared/site-checks.js",
    // Site Health's missing image description rule, shared with the generator (TR01364).
    "src/_shared/site-health-image-checks.js",
    "src/_shared/site-navigation-groups.js",
    "src/_shared/site-settings-fields.js",
    "src/_shared/social-link-url.js",
    "src/_shared/social-platforms.json",
    "src/_shared/structured-data-corpus.json",
    "src/_shared/structured-data-rules.json",
    "src/_shared/surface-styles.js",
    "src/_shared/syntax-roles.js",
    "src/_shared/template-token-reach.json",
    "src/_shared/testimonial-google-reviews.js",
    "src/_shared/theme-checks.js",
    "src/_shared/theme-contexts.js",
    "src/_shared/tiptap-prosemirror.ts",
    "src/_shared/url-safety.js",
    "src/_shared/utm-link.js",
    // The video embed card's link rules, generated from shared/ (TR01109).
    "src/_shared/video-embed-url.js",
    "src/_shared/woff2-tables.js",
    // The verb-support modules TR00604 S2 added alongside the S1 foundation:
    // wire vocabulary, the image header sniffer, session/result shaping, the
    // covered settings catalog, and the workspace and its manifests.
    "src/agent-tasks-api.js",
    "src/agent-tasks.js",
    "src/ai-messages.js",
    "src/analytics-api.js",
    "src/analytics-report.js",
    "src/api.js",
    "src/appearance-contract.js",
    "src/article-end-settings.js",
    // The text of 'help artwork' (TR01479).
    "src/artwork-reference.js",
    // The one durable single-file write (TR00645), shared by the workspace and
    // the credential store so the fsync/rename discipline exists once.
    "src/atomic-file.js",
    "src/authors-contract.js",
    "src/bounded-file.js",
    "src/capabilities.js",
    "src/changelog.js",
    "src/changelog.json",
    "src/chrome-additions.js",
    "src/chrome-input.js",
    "src/chrome-output.js",
    "src/chrome-report.js",
    // The version comparison and offline refusal the latest-only gate needs
    // (TR00703). Its own module rather than a corner of constants.js: the store
    // and three verbs all read it, and none of them owns it.
    "src/cli-release.js",
    "src/cli.js",
    "src/config.js",
    "src/constants.js",
    // The one outbound-target rule the footer and the navigation share
    // (TR00704): absolute credential-free http/https, or a mailto/tel contact.
    "src/contact-url.js",
    // The content pipeline validates documents and converts Markdown.
    "src/content/components.js",
    "src/content/free-form-sections.js",
    "src/content/index.js",
    "src/content/inline-facts.js",
    "src/content/link-warnings.js",
    "src/content/markdown.js",
    "src/content/validate-document.js",
    "src/content/vocabulary.js",
    // The browser sign-in flow TR00634 added and TR00645 made account-level:
    // the credential store that lives outside every repository, and the verbs
    // that manage it and the site selection it enables.
    "src/credentials.js",
    "src/cta-artwork-warnings.js",
    "src/delivery-browser.js",
    "src/delivery-check.js",
    "src/design-cli.js",
    "src/errors.js",
    "src/espalier-shared.js",
    "src/field-suggestions.js",
    // The one home for the offline fixture contract: validate enforces it and
    // 'help fixture' states it from the same constants (TR00647).
    "src/fixture-contract.js",
    "src/fixture-init.js",
    "src/font-catalog.js",
    "src/footer-artwork-warnings.js",
    "src/footer-brand-inputs.js",
    "src/footer-contract.js",
    "src/footer-draft-hash.js",
    "src/footer-workspace.js",
    // Where a page's form key and the site's form id translate (TR01216).
    "src/form-references.js",
    "src/forms-api.js",
    "src/forms-contract.js",
    "src/forms-workspace.js",
    "src/image-description-contract.js",
    "src/image-description-write.js",
    "src/image-metadata.js",
    "src/image-upload.js",
    "src/index.js",
    "src/json-guard.js",
    "src/json-path-diff.js",
    "src/latest-posts-tags.js",
    "src/legal-privacy-facts.js",
    "src/legal-roles.js",
    "src/local-certificate.js",
    "src/logo-inputs.js",
    "src/logo-surface-checks.js",
    "src/marketing-api.js",
    "src/marketing-contract.js",
    "src/marketing-workspace.js",
    "src/navigation-readiness.js",
    "src/navigation-workspace.js",
    "src/option-files.js",
    "src/out-file.js",
    "src/output.js",
    "src/page-article-end.js",
    "src/page-artwork-reference.js",
    "src/page-artwork-warnings.js",
    "src/page-block-catalog.js",
    "src/page-form-presentation.js",
    "src/page-metadata.js",
    "src/page-schedules-api.js",
    "src/page-schedules.js",
    "src/page-sheet-warnings.js",
    "src/page-tag-writes.js",
    "src/place-structured-data.js",
    "src/presentation-reference.js",
    "src/problems.js",
    "src/progress.js",
    "src/publish-at.js",
    "src/redirects-contract.js",
    "src/redirects-workspace.js",
    "src/reference-help.js",
    "src/reference/components.js",
    "src/reference/design-blueprints.js",
    "src/reference/format.js",
    "src/reference/free-form-sections.js",
    "src/reference/free-form.js",
    "src/reference/freeze.js",
    "src/reference/index.js",
    "src/reference/page-types.js",
    "src/reference/presentation/appearance.js",
    "src/reference/presentation/examples.js",
    "src/reference/presentation/footer.js",
    "src/reference/presentation/format.js",
    "src/reference/presentation/theme-fields.js",
    "src/reference/presentation/theme.js",
    "src/reference/tokens.js",
    "src/reference/topics.js",
    "src/reference/unattended-run.js",
    "src/reference/workflow-analytics.js",
    "src/reference/workflow-delivery.js",
    "src/reference/workflow-fixture.js",
    "src/reference/workflow-forms.js",
    "src/reference/workflow-import.js",
    "src/reference/workflow-link.js",
    "src/reference/workflow-marketing.js",
    "src/reference/workflow-media.js",
    "src/reference/workflow-nav.js",
    "src/reference/workflow-notify.js",
    "src/reference/workflow-preview.js",
    "src/reference/workflow-redirects.js",
    "src/reference/workflow-schedule.js",
    "src/reference/workflow-social.js",
    "src/reference/workflow-structured-data.js",
    "src/reference/workflow-tasks.js",
    "src/reference/workflow-walkthrough.js",
    "src/report-caps.js",
    "src/reserved-paths.js",
    "src/reusable-blocks.js",
    "src/reusable-placements.js",
    "src/review-scheme.js",
    "src/rule-arrangement-warnings.js",
    "src/schedule-options.js",
    "src/session.js",
    "src/setting-reference.js",
    "src/settings-catalog.js",
    "src/settings.js",
    "src/site-check-findings.js",
    "src/site-health-findings.js",
    "src/site-health-precheck.js",
    "src/social-posts-api.js",
    "src/social-posts.js",
    "src/social-task-options.js",
    "src/staging-check.js",
    "src/staging-served.js",
    "src/status-warning-paints.js",
    "src/structured-data-api.js",
    "src/structured-data.js",
    "src/styling-fixed-values.js",
    "src/surface-reference-warnings.js",
    "src/surface.js",
    "src/tag-destination-warnings.js",
    "src/theme-projection.js",
    "src/theme-proposals.js",
    "src/theme-resolve.js",
    "src/theme-validation.js",
    "src/token-reach.js",
    "src/transport.js",
    "src/typed-page-reference.js",
    "src/typed-pages.js",
    "src/verb-options.js",
    "src/verbs/analytics-summary.js",
    "src/verbs/approve-schedule.js",
    "src/verbs/approve.js",
    "src/verbs/authors.js",
    "src/verbs/changelog.js",
    "src/verbs/delivery-check.js",
    "src/verbs/deploy.js",
    "src/verbs/deployments-show.js",
    "src/verbs/env.js",
    "src/verbs/footer-push.js",
    "src/verbs/forms-pull.js",
    "src/verbs/forms-push.js",
    "src/verbs/forms-validate.js",
    "src/verbs/health.js",
    "src/verbs/index.js",
    "src/verbs/legal-map.js",
    "src/verbs/legal.js",
    "src/verbs/link-build.js",
    "src/verbs/login.js",
    "src/verbs/logout.js",
    "src/verbs/marketing-pull.js",
    "src/verbs/marketing-push.js",
    "src/verbs/media-images.js",
    "src/verbs/media-upload.js",
    "src/verbs/nav-push.js",
    "src/verbs/notify.js",
    "src/verbs/pages-blocks-pull.js",
    "src/verbs/pages-delete.js",
    "src/verbs/pages-meta-set.js",
    "src/verbs/pages-push.js",
    "src/verbs/places.js",
    "src/verbs/plan.js",
    "src/verbs/preview-page.js",
    "src/verbs/preview-revoke.js",
    "src/verbs/pull.js",
    "src/verbs/redirects-check.js",
    "src/verbs/redirects-pull.js",
    "src/verbs/redirects-push.js",
    "src/verbs/schedule-run.js",
    "src/verbs/schedule.js",
    "src/verbs/sites.js",
    "src/verbs/social.js",
    "src/verbs/staging-review.js",
    "src/verbs/status.js",
    "src/verbs/structured-data.js",
    "src/verbs/tasks.js",
    "src/verbs/theme-push.js",
    "src/verbs/theme-resolve.js",
    "src/verbs/use.js",
    "src/verbs/validate.js",
    "src/verbs/whoami.js",
    // The MP4, MOV and WebM container sniffer `media upload` reads before it
    // decides a file is a video rather than an image (TR01110).
    "src/video-metadata.js",
    // Reads a video's codecs and rewrites it as an MP4 with its index first, without
    // re-encoding, before `media upload` sends it (TR01110).
    "src/video-prepare.js",
    "src/workspace-check.js",
    "src/workspace-context-usage.js",
    "src/workspace-ledger.js",
    "src/workspace.js",
    // Settings and appearance help report the seeded default theme (TR01399).
    DEFAULT_SITE_THEME,
  ]);
  assertOfflineDesignInstall(temporary, packed.filename);
});

function preparePackedInstall(directory, archive) {
  execFileSync("tar", ["-xzf", path.join(directory, archive), "-C", directory]);
  const installed = path.join(directory, "package");
  const metadata = JSON.parse(readFileSync(path.join(installed, "package.json"), "utf8"));
  const require = createRequire(import.meta.url);
  // Reuse locally prepared modules. An isolated package must load its own code
  // and catalogue even when dependencies are available only in this checkout.
  for (const name of Object.keys(metadata.dependencies)) {
    const source = require.resolve.paths(name)
      .map(modules => path.join(modules, name))
      .find(candidate => existsSync(path.join(candidate, "package.json")));
    assert.ok(source, `Install ${name} before running the package tests.`);
    const destination = path.join(installed, "node_modules", name);
    mkdirSync(path.dirname(destination), { recursive: true });
    cpSync(source, destination, { recursive: true, dereference: true });
  }
  return installed;
}

function assertOfflineDesignInstall(directory, archive) {
  const installed = preparePackedInstall(directory, archive);
  const cwd = path.join(directory, "workspace");
  mkdirSync(cwd);
  const failOnNetwork = "globalThis.fetch = () => { throw new Error('Network is unavailable'); };";
  const networkGuard = `data:text/javascript,${encodeURIComponent(failOnNetwork)}`;
  const cliBin = path.join(installed, "bin", "taproot-site.js");
  const catalogue = path.join(installed, "catalogue");
  const seedPath = path.join(catalogue, "seed.json");

  const run = (arguments_, status = 0) => {
    const result = spawnSync(process.execPath, ["--import", networkGuard, cliBin, "design", ...arguments_], {
      cwd,
      encoding: "utf8",
      env: { HOME: directory, XDG_CONFIG_HOME: path.join(directory, "config") },
    });
    assert.equal(result.status, status, result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  };
  const listed = run(["list"]);
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.value.editions.map(({ id }) => id), ["pacific-northwest", "sonoran"]);

  const seed = JSON.parse(readFileSync(seedPath, "utf8"));
  const [edition] = seed.editions;
  const baselinePath = path.join(cwd, "baseline.json");
  const writeBaseline = seedId => writeFileSync(baselinePath, JSON.stringify({
    seedId, editionId: edition.id, presentation: edition.presentation,
  }));
  const resolve = ["resolve", "--baseline", "baseline.json", "--operation", "operation.json"];
  writeBaseline(seed.id);
  writeFileSync(path.join(cwd, "operation.json"), JSON.stringify({
    kind: "choice", adjustmentId: "type-pairing", choiceId: "book",
  }));
  assert.equal(run(resolve).value.after.presentation.dark.fontHeadings, '"Fraunces", serif');

  const explicitDirectory = path.join(cwd, "local");
  cpSync(catalogue, explicitDirectory, { recursive: true });
  const localId = "local-field-guide";
  const explicit = ["--catalogue", "local/seed.json"];
  writeFileSync(path.join(explicitDirectory, "seed.json"), JSON.stringify({ ...seed, id: localId }));
  writeBaseline(localId);
  assert.equal(run(["list", ...explicit]).value.id, localId);
  assert.equal(run([...resolve, ...explicit]).value.after.seedId, localId);

  rmSync(seedPath);
  for (const arguments_ of [["list"], resolve]) {
    const result = run(arguments_, 1);
    assert.equal(result.ok, false);
    assert.deepEqual(result.diagnostics.map(({ field, code }) => [field, code]), [["catalogue", "unresolved"]]);
  }
}

/**
 * An installed copy whose `examples/` directory is gone (TR00647).
 *
 * `examples/` ships, but `node_modules` pruners and image-slimming steps drop
 * example directories by default, so nothing on a verb's module-load path may
 * depend on it.
 *
 * The copy sits inside the package rather than in `os.tmpdir()` so it resolves
 * its dependencies through this checkout's own `node_modules` chain, whether
 * npm installed them beside the package (the monorepo) or hoisted them to a
 * workspace root (the public Trunk tree). `src/` is copied rather than
 * symlinked because Node resolves symlinks before it computes
 * `import.meta.url`, so a linked `src/` would still find the real `examples/`.
 */
function prunedInstall(testContext) {
  const root = mkdtempSync(path.join(PACKAGE_ROOT, ".pruned-install-"));
  testContext.after(() => rmSync(root, { recursive: true, force: true }));
  for (const entry of ["bin", "src", "package.json", DEFAULT_SITE_THEME]) {
    cpSync(path.join(PACKAGE_ROOT, entry), path.join(root, entry), { recursive: true });
  }
  return root;
}

function runPruned(root, arguments_) {
  return execFileSync(process.execPath, [path.join(root, "bin", "taproot-site.js"), ...arguments_], {
    cwd: root,
    encoding: "utf8",
  });
}

test("an installed copy pruned of examples/ still runs every verb and degrades only 'help fixture'", (testContext) => {
  const root = prunedInstall(testContext);

  // The whole CLI loads. A static import of the shipped manifest fails here
  // with ERR_MODULE_NOT_FOUND before any verb can run, which is the failure
  // this case exists to catch; execFileSync throws on a non-zero exit.
  assert.equal(runPruned(root, ["--version"]).trim(), CLI_VERSION);
  assert.match(runPruned(root, ["help", "settings"]), /default seeded light theme/u);
  assert.match(runPruned(root, ["help", "pages"]), /pages blocks pull/u);
  assert.match(runPruned(root, ["pages", "blocks", "pull", "--help"]), /workspace manifest/u);
  // A second workflow topic, whose example is a literal in the source, renders
  // unchanged: the degradation is scoped to the shipped file.
  assert.ok(runPruned(root, ["help", "nav"]).includes("\n\nExample:\n"));

  const fixtureHelp = runPruned(root, ["help", "fixture"]);
  assert.match(fixtureHelp, /^Offline fixture manifest contract/u);
  // The contract still arrives in full; only the example and the path to a
  // fixture that is no longer there are dropped.
  assert.ok(fixtureHelp.includes("Required root fields: "));
  assert.ok(fixtureHelp.includes("validate reads the fixture and writes nothing to it."));
  assert.ok(!fixtureHelp.includes("Example:"));
  assert.ok(!fixtureHelp.includes("Shipped example:"));

  const machineReadable = JSON.parse(runPruned(root, ["help", "fixture", "--json"]));
  assert.equal(machineReadable.reference.example, undefined);
  assert.equal(machineReadable.reference.fixtureDirectory, undefined);
  assert.ok(Array.isArray(machineReadable.reference.details));
});
