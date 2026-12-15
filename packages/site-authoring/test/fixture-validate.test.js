import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { APPEARANCE_SCALAR_FIELDS } from "../src/appearance-contract.js";
import { runCli } from "../src/cli.js";
import { shippedFixtureDirectory } from "../src/fixture-contract.js";
import { projectFooterSettingsForWorkspace } from "../src/footer-contract.js";
import { projectNavigationForWorkspace, validateNavigationWorkspaceDocument } from "../src/verbs/nav-push.js";
import { convertWorkspacePageSource, readWorkspacePageSource } from "../src/verbs/pages-push.js";
import { readMediaManifest } from "../src/workspace.js";
import { MONOREPO_ONLY, monorepoPath } from "./monorepo.js";

// The complete example fixture the package ships (TR00647). It is the default
// source for every case below, so the whole family runs in the public Trunk
// tree instead of skipping there.
const SHIPPED_FIXTURE = shippedFixtureDirectory();
// These legacy fixtures have no destination map and leave it outside the candidate.
const FIXTURE_APPEARANCE_SETTINGS = APPEARANCE_SCALAR_FIELDS.filter(field => !field.onlyIfPresent).length;
// The Taproot-www fixture is private, unapproved copy that does not ship with
// the package (TR00635); the two cases that replay it are monorepo-only, and
// they are additions to the shipped-fixture coverage rather than the only
// coverage.
const TAPROOT_FIXTURE = monorepoPath("business", "playbooks", "www-launch", "fixtures", "taproot-www");
// The package's copy of the representative section composition, pinned
// byte-for-byte to the canonical shared fixture by renderer-parity.test.js.
const SHY_COMPOSITION = fileURLToPath(
  new URL(
    "./fixtures/free-form-section-composition.fixture.json",
    import.meta.url,
  ),
);
// The package's copy of the seeded default theme, pinned byte-for-byte to the
// canonical shared artifact by renderer-parity.test.js. The shipped fixture's
// theme pair is that artifact plus its authored groups and its one pin.
const DEFAULT_SITE_THEME = fileURLToPath(new URL("./fixtures/default-site-theme.json", import.meta.url));
const AUTHORED_THEME_GROUPS = new Set(["anchors", "roles", "contexts", "intents", "tones"]);
const SHY_PAGE_ID = "00000000-0000-4000-8000-000000000791";
const SHY_RESOURCE_ID = "00000000-0000-4000-8000-000000000792";
const SHY_IMAGE_ID = "77777777-8888-4999-8aaa-bbbbbbbbbbbb";
// The image-row wordmark the composition fixture carries (TR01322).
const SHY_WORDMARK_IMAGE_ID = "88888888-9999-4aaa-8bbb-cccccccccccc";
const SHY_GRAPH_PAPER_IMAGE_ID = "ceaa30c1-1cd9-4541-bde6-9c711babe0f8";
const ROOT_CHROME_WARNING = /^chrome: theme\.contrast_text_below_aa; (?:lightTheme|darkTheme); ((?:light|dark) (?:header|footer) [a-z-]+\/[a-z-]+); \d+\.\d{2}:1 < \d+\.\d{2}:1\. .+ over .+\. See taproot-site theme resolve\.$/u;

function chromeWarningStates(warnings) {
  return warnings.map((warning) => ROOT_CHROME_WARNING.exec(warning)?.[1]);
}


test("WordPress menu construction preserves parent destinations in valid navigation", { skip: MONOREPO_ONLY }, async (context) => {
  const { menuToNavigation } = await import(pathToFileURL(monorepoPath("docs", "playbooks", "wordpress-import", "rehearse.mjs")));
  const resourceId = "00000000-0000-4000-8000-000000000901";
  const siteId = "00000000-0000-4000-8000-000000000902";
  const menu = (parent) => [
    { wpId: 1, parent: 0, title: "Visit", ...parent },
    { wpId: 2, parent: 1, title: "Contact", type: "custom", url: "https://example.com/contact" },
    { wpId: 3, parent: 1, title: "Hours", type: "custom", url: "https://example.com/hours" },
  ];
  const pathByWpId = new Map([[10, "visit.json"]]);
  const pathToResource = new Map([["visit.json", resourceId]]);
  const headingChildren = menuToNavigation({ pathByWpId, menu: menu({ type: "custom", url: "#" }) }, pathToResource)
    .navItems[0].children;
  for (const [name, parent, target] of [
    ["page", { type: "post_type", objectId: 10 }, { kind: "NAV_ITEM_KIND_PAGE", resourceId }],
    ["external", { type: "custom", url: "https://example.com/visit" }, { kind: "NAV_ITEM_KIND_EXTERNAL_URL", externalUrl: "https://example.com/visit" }],
    ["heading", { type: "custom", url: "#" }, undefined],
  ]) {
    await context.test(name, () => {
      const result = menuToNavigation({ pathByWpId, menu: menu(parent) }, pathToResource);
      assert.deepEqual(result.skipped, []);
      const group = result.navItems[0];
      assert.equal(group.kind, "NAV_ITEM_KIND_GROUP_HEADER");
      assert.equal(group.resourceId, undefined);
      assert.equal(group.externalUrl, undefined);
      const offset = target === undefined ? 0 : 1;
      if (target !== undefined) {
        const destination = group.children[0];
        assert.deepEqual(destination, { id: destination.id, title: group.title, ...target, children: [] });
      }
      assert.deepEqual(group.children.slice(offset), headingChildren);
      const ids = [group.id, ...group.children.map((item) => item.id)];
      assert.equal(new Set(ids).size, ids.length);
      const validated = validateNavigationWorkspaceDocument({ siteId, navItems: result.navItems }, siteId);
      assert.equal(validated.items, 3 + offset);
    });
  }
});

function sink() {
  let value = "";
  return {
    write(chunk) {
      value += chunk;
    },
    read() {
      return value;
    },
  };
}

function credentialUnreadableEnvironment(values = {}) {
  return new Proxy({ ...values }, {
    get(target, property, receiver) {
      if (property === "TAPROOT_SITE_KEY") assert.fail("offline validation read the credential environment variable");
      return Reflect.get(target, property, receiver);
    },
  });
}

async function treeDigest(root) {
  const hash = createHash("sha256");
  async function visit(relative = "") {
    const directory = path.join(root, relative);
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const child = path.posix.join(relative.split(path.sep).join(path.posix.sep), entry.name);
      hash.update(child);
      hash.update("\0");
      if (entry.isDirectory()) {
        await visit(path.join(relative, entry.name));
      } else {
        assert.equal(entry.isFile(), true, `fixture entry '${child}' must be a regular file`);
        hash.update(await readFile(path.join(root, relative, entry.name)));
      }
      hash.update("\0");
    }
  }
  await visit();
  return hash.digest("hex");
}

async function copiedFixture(context, label = "fixture with spaces", source = SHIPPED_FIXTURE) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "taproot-site-fixture-validate-"));
  context.after(() => rm(temporary, { recursive: true, force: true }));
  const fixture = path.join(temporary, label);
  await cp(source, fixture, { recursive: true });
  return { temporary, fixture };
}

async function runValidation(fixture, { quiet = true, environment = {}, arguments_ } = {}) {
  const stdout = sink();
  const stderr = sink();
  let requests = 0;
  const exitCode = await runCli({
    arguments_: arguments_ ?? ["validate", fixture, ...(quiet ? ["--quiet"] : [])],
    environment: credentialUnreadableEnvironment(environment),
    cwd: path.dirname(fixture),
    stdout,
    stderr,
    fetch() {
      requests += 1;
      throw new Error("offline validation must not make a network request");
    },
  });
  return { exitCode, stdout: stdout.read(), stderr: stderr.read(), requests };
}

test("validate warns when the enabled recipe tag icon disappears into its background", async (context) => {
  const { fixture } = await copiedFixture(context);
  const file = path.join(fixture, "settings", "site-publishing-preferences.json");
  const document = JSON.parse(await readFile(file, "utf8"));
  const samePaint = { recipeTagsBarBackground: "#2E2A24", recipeTagsBarColor: "#2E2A24" };
  for (const icon of ["info", "none"]) {
    Object.assign(document.settings, samePaint, { recipeTagsIcon: icon });
    await writeFile(file, JSON.stringify(document));
    const validation = await runValidation(fixture, { quiet: false });
    assert.equal(validation.exitCode, 0, validation.stdout + validation.stderr);
    const warnings = validation.stderr.split("\n").filter(line => line.includes("theme.recipe_tag_icon_contrast"));
    assert.equal(warnings.some(line => line.includes("in context 'raised'")), icon !== "none");
    for (const scheme of ["light", "dark"]) {
      assert.equal(warnings.some(line => line.includes(scheme + " tag-badges recipe-tag-icon/rest; 1.00:1 < 3.00:1")), icon !== "none");
    }
  }
});

test("validate accepts plain search in the header context and names removed styles", async (context) => {
  const { fixture } = await copiedFixture(context);
  const stylesFile = path.join(fixture, "settings", "taproot-styles.json");
  const headerFile = path.join(fixture, "settings", "site-header.json");
  const styles = JSON.parse(await readFile(stylesFile, "utf8"));
  const header = JSON.parse(await readFile(headerFile, "utf8"));
  header.settings.context = "frame";
  await writeFile(headerFile, JSON.stringify(header));

  const style = "--esp-header-button-style";
  const icon = "--esp-header-plain-icon-color";
  const plain = { [style]: "plain", [icon]: "--esp-color-headings" };
  styles.settings.lightTheme.contexts.frame = { componentProperties: plain };
  const darkFrame = { componentProperties: plain };
  styles.settings.darkTheme.contexts.frame = darkFrame;
  for (const [property, value] of [
    [style, "plain"],
    [style, "outline"],
    ["--esp-header-theme-toggle-style", "plain"],
    ["--esp-header-menu-button-style", "plain"],
  ]) {
    darkFrame.componentProperties = { [property]: value, [icon]: plain[icon] };
    await writeFile(stylesFile, JSON.stringify(styles));
    const result = await runValidation(fixture);
    assert.equal(result.requests, 0);
    if (property === style && value === "plain") {
      assert.equal(result.exitCode, 0, result.stdout + result.stderr);
    } else {
      assert.notEqual(result.exitCode, 0, result.stdout);
      assert.ok(result.stdout.includes(`darkTheme.contexts.frame.componentProperties.${property}`), result.stdout);
    }
  }
});

test("the shipped example fixture validates without credentials, network, or writes", async () => {
  const before = await treeDigest(SHIPPED_FIXTURE);
  const result = await runValidation(SHIPPED_FIXTURE, { quiet: false });

  assert.equal(result.exitCode, 0);
  assert.equal(result.requests, 0);
  // The README tells a reader to validate the installed copy in place, so the
  // verb must leave the package's own files exactly as it found them.
  assert.equal(await treeDigest(SHIPPED_FIXTURE), before);
  const json = JSON.parse(result.stdout);
  assert.deepEqual(
    {
      schemaVersion: json.schemaVersion,
      ok: json.ok,
      verb: json.verb,
      offline: json.offline,
      contractVersion: json.fixture.contractVersion,
      manifest: json.fixture.manifest,
      imageIds: json.fixture.imageIds,
      deliveryOrigins: json.fixture.deliveryOrigins,
      pages: json.validated.pages.total,
      navigationItems: json.validated.navigation.items,
      themes: json.validated.themes,
      appearanceSettings: json.validated.appearanceSettings,
      footer: json.validated.footer,
    },
    {
      schemaVersion: 1,
      ok: true,
      verb: "validate",
      offline: true,
      contractVersion: 1,
      manifest: "manifest.fixture.json",
      imageIds: 3,
      deliveryOrigins: 1,
      pages: 6,
      navigationItems: 3,
      themes: 2,
      appearanceSettings: FIXTURE_APPEARANCE_SETTINGS,
      footer: true,
    },
  );
  assert.deepEqual(json.validated.pages.items, [
    { file: "pages/green-smoothie.md", path: "recipes/green-smoothie" },
    { file: "pages/index.md", path: "/" },
    { file: "pages/journal-welcome.md", path: "journal/welcome" },
    { file: "pages/juice-bar.md", path: "reviews/juice-bar" },
    { file: "pages/studio-tour.pm.json", path: "albums/studio-tour" },
    { file: "pages/visit.md", path: "visit" },
  ]);
  // Espalier 7.6.0 no longer measures the nav focus ring against the hover bar (TR01411).
  assert.equal(json.warnings.count, 4);
  assert.deepEqual(chromeWarningStates(json.warnings.items), [
    "light header nav-button/focus",
    "light header nav-button/hover-focus",
    "light header nav-button/full-screen-focus",
    "light header nav-button/full-screen-hover-focus",
  ]);
  assert.deepEqual(json.findings.items.map(({ rule, severity, detail }) => ({ rule, severity, detail })), [
    { rule: "footer.word_breaks", severity: "warning", detail: "small_desktop:brand" },
  ]);
  assert.deepEqual(json.hints, []);
  assert.match(result.stderr, /^Reading manifest\.fixture\.json\./u);
  assert.match(result.stderr, /Validated 6 page\(s\), 3 navigation item\(s\)/u);
});

test("validate warns once when a sheet shape field has no page sheet width", async (context) => {
  const { fixture } = await copiedFixture(context, "inert sheet fixture");
  const file = path.join(fixture, "settings", "taproot-styles.json");
  const document_ = JSON.parse(await readFile(file, "utf8"));
  Object.assign(document_.settings, { pageSheetMaxWidth: "", pageSheetBlockInset: "2" });
  await writeFile(file, `${JSON.stringify(document_, undefined, 2)}\n`);

  const result = await runValidation(fixture, { quiet: false });

  assert.equal(result.exitCode, 0, result.stdout + result.stderr);
  const warnings = result.stderr.split("\n").filter(line => line.includes("appearance.page_sheet_inert"));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /pageSheetBlockInset/u);
});

test("validate reports a fit lint the theme's own validation cannot see", async (context) => {
  const { fixture } = await copiedFixture(context, "fit lint fixture");
  const file = path.join(fixture, "settings", "taproot-styles.json");
  const document_ = JSON.parse(await readFile(file, "utf8"));
  // A paper button on a midnight band. Espalier accepts the theme; left to
  // the engine, the action compiles grey with a pale label — the wrong way
  // round — and only the fit report over that context says so.
  for (const key of ["lightTheme", "darkTheme"]) {
    const theme = document_.settings[key];
    theme.anchors = { ...theme.anchors, "fit-paper": "#fffaf4", "fit-midnight": "#21172b" };
    theme.contexts = {
      ...theme.contexts,
      "fit-band": {
        canvas: "anchor:fit-midnight",
        ink: { color: "anchor:fit-paper", heading: "anchor:fit-paper" },
        action: { color: "anchor:fit-paper", ink: "anchor:fit-midnight" },
        lightness: { surface: 0.16, raised1: 0.2, raised2: 0.25, raised3: 0.3, raised4: 0.36, text: 0.96, ink: 0.99 },
      },
    };
  }
  await writeFile(file, `${JSON.stringify(document_, undefined, 2)}\n`);

  const result = await runValidation(fixture, { quiet: false });

  // A lint is a warning, not a refusal.
  assert.equal(result.exitCode, 0);
  const json = JSON.parse(result.stdout);
  const fitLints = json.warnings.items.filter((warning) => warning.includes(" fit lint "));
  assert.ok(fitLints.length > 0);
  for (const warning of fitLints) {
    assert.match(warning, /^(?:light|dark): contexts\.fit-band fit lint [a-z-]+ — /u);
  }
  assert.deepEqual(json.warnings.items.slice(0, fitLints.length), fitLints);
  assert.ok(
    fitLints.some((warning) => warning.startsWith("light: contexts.fit-band fit lint action-anchor-inversion — ")),
  );
  assert.equal(json.warnings.count, json.warnings.items.length);
  assert.match(result.stderr, /Espalier warning: light: contexts\.fit-band fit lint action-anchor-inversion — /u);
});

test("the shipped fixture's theme pair is the seeded default plus its authored semantics", async () => {
  const defaultTheme = JSON.parse(await readFile(DEFAULT_SITE_THEME, "utf8"));
  const styles = JSON.parse(
    await readFile(path.join(SHIPPED_FIXTURE, "settings", "taproot-styles.json"), "utf8"),
  );

  for (const [scheme, key] of [["light", "lightTheme"], ["dark", "darkTheme"]]) {
    const seeded = defaultTheme[scheme].theme;
    const fixture = styles.settings[key];
    assert.deepEqual(Object.keys(fixture).sort(), Object.keys(seeded).sort(), `${scheme}: property set`);
    for (const property of Object.keys(seeded)) {
      if (property === "semanticMappings" || property === "explicitMappingTokens") {
        // The seeded theme caches every default mapping; in a document that
        // declares roles each cached mapping pins its token and keeps the
        // role from rendering (TR00801). The example stores pins only, each
        // claimed by the marker, which is exactly what pull writes, so its
        // roles reach the page. Its one pin is the filled action: ember sits
        // in the band where no label clears its tier at the swatch's own
        // lightness, and only a pin moves the stop the engine picks.
        assert.deepEqual(Object.keys(fixture.semanticMappings), ["actionBackground"], `${scheme}.semanticMappings`);
        assert.deepEqual(fixture.explicitMappingTokens, ["actionBackground"], `${scheme}.explicitMappingTokens`);
        continue;
      }
      if (AUTHORED_THEME_GROUPS.has(property)) {
        // Authored on purpose: the seeded theme leaves these empty, and a
        // fixture with no anchors, roles, or contexts could not demonstrate a
        // named section context. The tones are the stops the action pins name.
        assert.notDeepEqual(fixture[property], seeded[property], `${scheme}.${property} is still the seeded value`);
        continue;
      }
      // Everything else is the seeded value, so a theme-contract change is a
      // re-copy of the generated artifact rather than a re-authoring.
      assert.deepEqual(fixture[property], seeded[property], `${scheme}.${property} drifted from the seeded theme`);
    }
  }
});

test("the shipped fixture keeps every example value inside the reserved example ranges", async () => {
  const files = [];
  async function visit(relative) {
    for (const entry of await readdir(path.join(SHIPPED_FIXTURE, relative), { withFileTypes: true })) {
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) await visit(child);
      else files.push(child);
    }
  }
  await visit("");
  assert.ok(files.length > 0);
  for (const file of files) {
    const text = await readFile(path.join(SHIPPED_FIXTURE, file), "utf8");
    // Every hostname the fixture names is reserved for examples, and every
    // telephone number is from the reserved 555-01xx range. A fixture ships
    // and is copied, so a live host or a real number in one would travel.
    for (const match of text.matchAll(/https?:\/\/([^/"\s)]+)/gu)) {
      const hostname = new URL(match[0]).hostname;
      assert.ok(
        hostname === "example.test" || hostname.endsWith(".example.test"),
        `${file} references non-reserved host '${hostname}'`,
      );
    }
    // Area code 555 with the 555-01xx local range: the only block reserved for
    // fiction. UUIDs carry long digit runs, so this matches the two written
    // forms exactly rather than any ten digits.
    for (const match of text.matchAll(/\(\d{3}\)\s*\d{3}-\d{4}/gu)) {
      assert.equal(match[0], "(555) 555-0147", `${file} writes a non-reserved telephone number`);
    }
    for (const match of text.matchAll(/tel:[+\d\-().\s]+/gu)) {
      assert.equal(match[0], "tel:+15555550147", `${file} links a non-reserved telephone number`);
    }
    // A mailbox domain travels the same way a host does.
    for (const match of text.matchAll(/[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/gu)) {
      assert.ok(
        match[1] === "example.test" || match[1].endsWith(".example.test"),
        `${file} writes a non-reserved email domain '${match[1]}'`,
      );
    }
  }
});

test("the public CLI validates the complete TR00621 Taproot-www fixture without credentials, network, or writes", {
  skip: MONOREPO_ONLY,
}, async () => {
  const before = await treeDigest(TAPROOT_FIXTURE);
  const result = await runValidation(TAPROOT_FIXTURE, { quiet: false });

  assert.equal(result.exitCode, 0);
  assert.equal(result.requests, 0);
  assert.equal(await treeDigest(TAPROOT_FIXTURE), before);
  const json = JSON.parse(result.stdout);
  assert.deepEqual(
    {
      schemaVersion: json.schemaVersion,
      ok: json.ok,
      verb: json.verb,
      offline: json.offline,
      contractVersion: json.fixture.contractVersion,
      pages: json.validated.pages.total,
      forms: json.validated.forms.count,
      navigationItems: json.validated.navigation.items,
      themes: json.validated.themes,
      appearanceSettings: json.validated.appearanceSettings,
      footer: json.validated.footer,
    },
    {
      schemaVersion: 1,
      ok: true,
      verb: "validate",
      offline: true,
      contractVersion: 1,
      pages: 9,
      forms: 1,
      navigationItems: 10,
      themes: 2,
      appearanceSettings: FIXTURE_APPEARANCE_SETTINGS,
      footer: true,
    },
  );
  const form = JSON.parse(await readFile(path.join(TAPROOT_FIXTURE, "forms/stay-informed.json"), "utf8"));
  assert.deepEqual(form, {
    key: "stay-informed",
    name: "Stay informed",
    sink: "newsletter",
    retention_days: 365,
    definition: {
      fields: [
        { id: "email", type: "email", label: "Email address", required: true },
        {
          id: "consent",
          type: "consent",
          label:
            "I agree to receive occasional Taproot product and launch updates by email. I can unsubscribe at any time.",
        },
      ],
      submit_label: "Stay informed",
      after_submit: {
        show: "message",
        message:
          "Thanks. If confirmation is needed and this address can receive updates, we'll email a link. Please confirm to receive updates.",
      },
    },
  });
  const manifest = JSON.parse(await readFile(path.join(TAPROOT_FIXTURE, "manifest.fixture.json"), "utf8"));
  const mediaManifest = await readMediaManifest(TAPROOT_FIXTURE, manifest.siteId);
  assert.deepEqual(manifest.forms, {
    items: { "stay-informed": { id: "00000000-0000-4000-8000-000001010671", version: 1 } },
  });
  const stayInformed = manifest.pages.find((page) => page.path === "stay-informed");
  assert.deepEqual(stayInformed, {
    pageId: "00000000-0000-4000-8000-000001010670",
    resourceId: "00000000-0000-4000-8000-000001010672",
    path: "stay-informed",
    title: "Stay informed",
    status: "PAGE_STATUS_DRAFT",
    templateType: "TEMPLATE_TYPE_FREE_FORM",
    hasDraft: true,
    isGenerated: false,
    workspaceMode: "editable",
    file: "pages/stay-informed.md",
    sourceFormat: "markdown",
  });
  assert.ok(
    json.validated.pages.items.some((page) => page.path === stayInformed.path && page.file === stayInformed.file),
  );

  function componentsIn(node) {
    const own = node.type === "componentBlock"
      ? [{ type: node.attrs.componentType, data: JSON.parse(node.attrs.componentData) }]
      : [];
    return [...own, ...(node.content ?? []).flatMap(componentsIn)];
  }
  for (const page of manifest.pages) {
    const source = await readWorkspacePageSource({
      workspaceDir: TAPROOT_FIXTURE,
      file: page.file,
      manifestEntry: page,
    });
    assert.equal(source.pagePath, page.path);
    const doc = await convertWorkspacePageSource({ source, mediaManifest });
    const components = componentsIn(doc);
    if (page.path === stayInformed.path) {
      assert.deepEqual(components.find((component) => component.type === "form")?.data, { formKey: form.key });
    } else {
      assert.deepEqual(components.find((component) => component.type === "hero-section")?.data.primaryAction, {
        label: "Stay informed",
        url: `/${stayInformed.path}`,
      });
      const cta = components.find((component) => component.type === "cta")?.data;
      assert.equal(cta?.buttonText, "Stay informed", page.file);
      assert.equal(cta?.buttonUrl, `/${stayInformed.path}`, page.file);
    }
  }
  const publishing = JSON.parse(
    await readFile(path.join(TAPROOT_FIXTURE, "settings/site-publishing-preferences.json"), "utf8"),
  );
  const footer = publishing.settings.footerSettings;
  assert.equal(footer.asideCta, null);
  assert.deepEqual(footer.asideHeadingContent.paragraphs, [{ runs: [{ text: "Draft. Stage. Publish." }] }]);
  assert.deepEqual(footer.asideBodyContent.paragraphs, []);
  assert.deepEqual([footer.brandSpan, footer.brandSize, footer.asideSpan], [2, "large", 1]);
  assert.deepEqual(footer.linkColumns.map(column => ({ span: column.span, headings: column.groups.map(group => group.heading) })), [
    { span: 1, headings: ["Product"] },
  ]);
  assert.deepEqual(footer.bottomLinks.map(({ label, externalUrl }) => ({ label, externalUrl })), [
    { label: "Privacy", externalUrl: "https://www.taproot.io/privacy-notice" },
    { label: "Terms", externalUrl: "https://www.taproot.io/terms-of-service" },
  ]);
  // The fit lint and inert mapping warnings predate the chrome audit. Inert
  // mappings fill the cap, so the measured chrome warnings must precede them.
  const items = json.warnings.items;
  const fitLints = items.filter((warning) => /^(light|dark): (contexts\.[a-z][a-z0-9-]* )?fit lint [a-z-]+ — /u.test(warning));
  const chrome = items.filter((warning) => warning.startsWith("chrome: "));
  const inert = items.filter((warning) => /^(light|dark): semanticMappings\.[a-zA-Z0-9]+ is not named in explicitMappingTokens/u.test(warning));
  assert.deepEqual(items, [...fitLints, ...chrome, ...inert]);
  assert.equal(fitLints.length, 8);
  assert.ok(fitLints.some((warning) => /^light: fit lint action-anchor-inversion — /u.test(warning)));
  // Its only chrome warnings were the focus ring measured against the hover bar, which Espalier 7.6.0 dropped (TR01411).
  assert.deepEqual(chromeWarningStates(chrome), []);
  assert.ok(inert.length > 0);
  assert.equal(json.warnings.truncated, true);
  assert.ok(json.warnings.count > items.length);
  assert.ok(json.findings.items.every(({ rule }) => rule !== "theme.contrast_text_below_aa"));
  assert.ok(json.doesNotProve.includes("credential authorization or live site ownership"));
  assert.ok(json.doesNotProve.includes("preview or published rendering"));
  // The www fixture keeps the contained header beside a full-bleed image
  // banner, so validate advises the wide header without failing (TR00697).
  assert.deepEqual(json.hints.map((hint) => hint.code), ["header.width_contained_with_root_band"]);
  assert.deepEqual(json.hints[0].suggested, { headerWidth: "wide", headerLayout: "centered-menu" });
  assert.deepEqual(json.hints[0].pages, ["pages/publishing.md"]);
  assert.match(result.stderr, /Hint: 1 page\(s\) use a full-bleed root-band component/u);
  assert.match(result.stderr, /^Reading manifest\.fixture\.json\./u);
  assert.match(result.stderr, /without credentials or mutation\.\n$/u);
});

test(
  "validate drops the header-width hint once the workspace opts into the wide header",
  { skip: MONOREPO_ONLY },
  async (context) => {
    // The www fixture owns this case: the hint needs a full-bleed root-band
    // component on a page, and the shipped fixture deliberately has none so its
    // README-promised run is clean.
    const { fixture } = await copiedFixture(context, "wide header fixture", TAPROOT_FIXTURE);
    const headerPath = path.join(fixture, "settings", "site-header.json");
    const header = JSON.parse(await readFile(headerPath, "utf8"));
    header.settings.headerWidth = "wide";
    header.settings.headerLayout = "centered-menu";
    await writeFile(headerPath, `${JSON.stringify(header, null, 2)}\n`);

    const result = await runValidation(fixture, { quiet: false });

    assert.equal(result.exitCode, 0);
    const json = JSON.parse(result.stdout);
    assert.deepEqual(json.hints, []);
    assert.doesNotMatch(result.stderr, /Hint:/u);
    assert.equal(json.validated.appearanceSettings, FIXTURE_APPEARANCE_SETTINGS);
  },
);

test("validate refuses a redirect source that a fixture page occupies under any spelling, naming the authored entry", async (context) => {
  // The site compares paths case-insensitively (citext), so the offline check
  // must too; and the refusal names the entry where the author wrote it, not
  // its position in the path-sorted map the validator returns.
  const { fixture } = await copiedFixture(context);
  const redirectsPath = path.join(fixture, "redirects.json");
  const redirects = JSON.parse(await readFile(redirectsPath, "utf8"));
  // Nothing may target the page, or the new source would be refused as a
  // chain before occupancy is ever considered.
  for (const entry of redirects.entries) {
    if (entry.target === "/visit") entry.target = "https://booking.example.test/classes";
  }
  redirects.entries.push({
    path: "/Visit",
    kind: "redirect",
    target: "https://booking.example.test/moved",
    status: 301,
  });
  await writeFile(redirectsPath, `${JSON.stringify(redirects, null, 2)}\n`);
  const manifestPath = path.join(fixture, "manifest.fixture.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.redirects.entries = redirects.entries.length;
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  const result = await runValidation(fixture);

  assert.equal(result.exitCode, 1, result.stderr);
  const { error } = JSON.parse(result.stdout);
  assert.equal(error.code, "redirects.path_occupied");
  assert.equal(error.field, `entries[${redirects.entries.length - 1}].path`);
});

test("validate ignores GITHUB_OUTPUT on both success and usage failure", async (context) => {
  const { fixture } = await copiedFixture(context, "fixture with actions output");
  const outputPath = path.join(fixture, "github-output.txt");
  const initialOutput = "caller-owned-output\n";
  await writeFile(outputPath, initialOutput);

  const success = await runValidation(fixture, { environment: { GITHUB_OUTPUT: outputPath } });
  assert.equal(success.exitCode, 0);
  assert.equal(await readFile(outputPath, "utf8"), initialOutput);

  const failure = await runValidation(fixture, {
    arguments_: ["validate", "one", "two"],
    environment: { GITHUB_OUTPUT: outputPath },
  });
  assert.equal(failure.exitCode, 2);
  assert.deepEqual(JSON.parse(failure.stdout).error, {
    code: "validate.fixture_path_invalid",
    field: "fixturePath",
  });
  assert.equal(await readFile(outputPath, "utf8"), initialOutput);
});

test("fixture path inspection failures keep the stable fixturePath contract", async () => {
  const tooLongFixtureName = path.join(os.tmpdir(), "x".repeat(300));
  const result = await runValidation(tooLongFixtureName);

  assert.equal(result.exitCode, 1);
  assert.equal(result.requests, 0);
  assert.deepEqual(JSON.parse(result.stdout).error, {
    code: "fixture.path_invalid",
    field: "fixturePath",
  });
  assert.match(result.stderr, /^taproot-site failed \[fixture\.path_invalid\]/u);
});

test("the canonical SHY composition document executes through the same quiet offline page validator", async (context) => {
  const { temporary, fixture } = await copiedFixture(context, "canonical SHY composition fixture");
  const manifestPath = path.join(fixture, "manifest.fixture.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  // This case owns the SHY document, so it asserts against the fixture's own
  // baseline rather than a literal total an unrelated fixture edit would break.
  const basePageCount = manifest.pages.length;
  manifest.fixture.imageIds.push(SHY_IMAGE_ID, SHY_WORDMARK_IMAGE_ID, SHY_GRAPH_PAPER_IMAGE_ID);
  manifest.pages.push({
    pageId: SHY_PAGE_ID,
    resourceId: SHY_RESOURCE_ID,
    path: "shy-composition",
    title: "SHY composition proof",
    status: "PAGE_STATUS_DRAFT",
    templateType: "TEMPLATE_TYPE_FREE_FORM",
    hasDraft: true,
    isGenerated: false,
    workspaceMode: "editable",
    file: "pages/shy-composition.pm.json",
    sourceFormat: "prosemirror",
  });
  await writeFile(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
  await writeFile(path.join(fixture, "pages/shy-composition.pm.json"), await readFile(SHY_COMPOSITION));
  const stylesPath = path.join(fixture, "settings/taproot-styles.json");
  const styles = JSON.parse(await readFile(stylesPath, "utf8"));
  for (const [theme, border] of [[styles.settings.lightTheme, "#111111"], [styles.settings.darkTheme, "#4a6dff"]]) {
    theme.anchors["section-band-border"] = border;
    theme.contexts["riso-pink"] = { structure: "anchor:section-band-border" };
  }
  await writeFile(stylesPath, `${JSON.stringify(styles, undefined, 2)}\n`);

  const relativeFixture = path.relative(temporary, fixture);
  const result = await runValidation(path.join(temporary, relativeFixture));

  assert.equal(result.exitCode, 0);
  assert.equal(result.requests, 0);
  assert.equal(result.stderr, "");
  const json = JSON.parse(result.stdout);
  assert.equal(json.validated.pages.total, basePageCount + 1);
  assert.ok(json.validated.pages.items.some((entry) => entry.path === "shy-composition"));
});

const FIXTURE_VIDEO_ID = "a0000000-0000-4000-8000-0000000000b0";

async function declareFixtureVideos(fixture, videoIds) {
  const manifestPath = path.join(fixture, "manifest.fixture.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.fixture.videoIds = videoIds;
  await writeFile(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
}

/** Replaces the visit page with one document that places `videoId` as a video component. */
async function placeVideoOnVisitPage(fixture, videoId) {
  const manifestPath = path.join(fixture, "manifest.fixture.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const page = manifest.pages.find((entry) => entry.path === "visit");
  await unlink(path.join(fixture, page.file));
  page.file = "pages/visit.pm.json";
  page.sourceFormat = "prosemirror";
  await writeFile(
    path.join(fixture, page.file),
    `${
      JSON.stringify(
        {
          type: "doc",
          content: [{
            type: "componentBlock",
            attrs: { componentType: "video", componentData: JSON.stringify({ videoId }) },
          }],
        },
        undefined,
        2,
      )
    }\n`,
  );
  await writeFile(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
}

test("a metadata-only fixture page is bounded to what a linked page can be (TR01198)", async (context) => {
  const linked = {
    pageId: "f1000000-0000-4000-8000-000000000001",
    resourceId: "f1000000-0000-4000-8000-000000000002",
    path: "hike",
    workspaceMode: "metadata-only",
  };
  const withPages = (edit) => async (fixture) => {
    const manifestPath = path.join(fixture, "manifest.fixture.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    edit(manifest);
    await writeFile(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
  };
  const cases = [
    ["a source file", withPages((manifest) => manifest.pages.push({ ...linked, file: "pages/hike.pm.json" })), "fixture.page_invalid"],
    ["no path", withPages((manifest) => manifest.pages.push({ ...linked, path: undefined })), "fixture.page_invalid"],
    ["the home page", withPages((manifest) => manifest.pages.push({ ...linked, path: "" })), "fixture.page_invalid"],
    ["the 404 page", withPages((manifest) => manifest.pages.push({ ...linked, path: "404" })), "fixture.page_invalid"],
    [
      "an editable page's identity",
      withPages((manifest) => manifest.pages.push({ ...linked, pageId: manifest.pages[0].pageId })),
      "fixture.page_duplicate",
    ],
    [
      "an editable page's path",
      withPages((manifest) => manifest.pages.push({ ...linked, path: manifest.pages.at(-1).path })),
      "fixture.page_duplicate",
    ],
    [
      "no editable page beside it",
      withPages((manifest) => {
        manifest.pages = manifest.pages.map((entry, index) => ({
          pageId: entry.pageId,
          resourceId: entry.resourceId,
          path: entry.path === "" || entry.path === "404" ? `moved-${index}` : entry.path,
          workspaceMode: "metadata-only",
        }));
      }),
      "fixture.pages_invalid",
    ],
  ];
  for (const [label, mutate, code] of cases) {
    await context.test(label, async (caseContext) => {
      const { fixture } = await copiedFixture(caseContext, label);
      await mutate(fixture);
      const result = await runValidation(fixture);
      assert.equal(result.exitCode, 1);
      assert.equal(JSON.parse(result.stdout).error.code, code);
    });
  }
  await context.test("an unlinked one is accepted", async (caseContext) => {
    const { fixture } = await copiedFixture(caseContext, "accepted");
    await withPages((manifest) => manifest.pages.push(linked))(fixture);
    const result = await runValidation(fixture);
    assert.equal(result.exitCode, 0, result.stderr);
  });
});

test("offline failures retain the push validators' stable code and field", async (context) => {
  const cases = [
    {
      label: "page retired rawHtml node",
      mutate: async (fixture) => {
        const manifestPath = path.join(fixture, "manifest.fixture.json");
        const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
        const page = manifest.pages.find((entry) => entry.path === "visit");
        await unlink(path.join(fixture, page.file));
        page.file = "pages/visit.pm.json";
        page.sourceFormat = "prosemirror";
        await writeFile(
          path.join(fixture, page.file),
          `${
            JSON.stringify(
              {
                type: "doc",
                content: [{ type: "rawHtml", attrs: { html: "<aside>unsafe fixture markup</aside>" } }],
              },
              undefined,
              2,
            )
          }\n`,
        );
        await writeFile(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
      },
      code: "content.raw_html_forbidden",
      field: "pages/visit.pm.json:/content/0",
    },
    {
      label: "page bound as another template",
      mutate: async (fixture) => {
        const manifestPath = path.join(fixture, "manifest.fixture.json");
        const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
        manifest.pages.find((entry) => entry.path === "recipes/green-smoothie").templateType = "TEMPLATE_TYPE_ARTICLE";
        await writeFile(manifestPath, `${JSON.stringify(manifest, undefined, 2)}\n`);
      },
      code: "pages.template_immutable",
      field: "pages/green-smoothie.md",
    },
    {
      label: "album image the fixture does not declare",
      mutate: async (fixture) => {
        const file = path.join(fixture, "pages/studio-tour.pm.json");
        const document_ = JSON.parse(await readFile(file, "utf8"));
        document_.data.images[1].imageId = "99999999-9999-4999-8999-999999999999";
        await writeFile(file, `${JSON.stringify(document_, undefined, 2)}\n`);
      },
      code: "fixture.image_reference_unknown",
      field: "pages/studio-tour.pm.json",
    },
    {
      label: "fixture settings entity binding",
      mutate: async (fixture) => {
        const file = path.join(fixture, "settings/brand.json");
        const document_ = JSON.parse(await readFile(file, "utf8"));
        document_.entityId = "99999999-9999-4999-8999-999999999999";
        await writeFile(file, `${JSON.stringify(document_, undefined, 2)}\n`);
      },
      code: "theme.settings_site_mismatch",
      field: "settings/brand.json",
      // The fixture binds settings to their own entity ids, so the refusal
      // names that entity rather than the site and offers no 'Run pull'.
      humanIncludes: ["fixture entity a0000000-0000-4000-8000-000000000021"],
      humanExcludes: ["site a0000000-0000-4000-8000-000000000001", "Run pull"],
    },
    {
      label: "appearance scalar",
      mutate: async (fixture) => {
        const file = path.join(fixture, "settings/taproot-styles.json");
        const document_ = JSON.parse(await readFile(file, "utf8"));
        document_.settings.defaultScheme = "sepia";
        await writeFile(file, `${JSON.stringify(document_, undefined, 2)}\n`);
      },
      code: "theme.setting_invalid",
      field: "taproot-styles.defaultScheme",
      guidance: /defaultScheme.*system.*light.*dark/u,
    },
    {
      // TR00728: a fixture (or a workspace) authored before the change can
      // still carry a retired scalar font at the top level of the styles
      // document. There is no compatibility read path, so validate must
      // refuse it with the same stable code and field push does.
      label: "retired top-level scalar font",
      mutate: async (fixture) => {
        const file = path.join(fixture, "settings/taproot-styles.json");
        const document_ = JSON.parse(await readFile(file, "utf8"));
        document_.settings.fontMenu = "Georgia, serif";
        await writeFile(file, `${JSON.stringify(document_, undefined, 2)}\n`);
      },
      code: "appearance.retired_scalar",
      field: "taproot-styles.fontMenu",
    },
    {
      label: "video component the fixture does not declare",
      mutate: async (fixture) => {
        await placeVideoOnVisitPage(fixture, FIXTURE_VIDEO_ID);
      },
      code: "fixture.video_reference_unknown",
      field: "pages/visit.pm.json",
    },
    {
      label: "fixture video ids that are not canonical UUIDs",
      mutate: async (fixture) => {
        await declareFixtureVideos(fixture, ["not-a-uuid"]);
      },
      code: "fixture.video_ids_invalid",
      field: "fixture.videoIds",
    },
    {
      label: "fixture video ids with a duplicate",
      mutate: async (fixture) => {
        await declareFixtureVideos(fixture, [FIXTURE_VIDEO_ID, FIXTURE_VIDEO_ID]);
      },
      code: "fixture.video_ids_invalid",
      field: "fixture.videoIds",
    },
    {
      label: "navigation page reference",
      mutate: async (fixture) => {
        const file = path.join(fixture, "nav.json");
        const document_ = JSON.parse(await readFile(file, "utf8"));
        // Point the first PAGE item at a page the fixture does not contain.
        // Group headers carry no target, so mutating one would exercise
        // nav.target_unexpected instead of the unknown-reference path.
        const index = document_.navItems.findIndex((item) => item.kind === "NAV_ITEM_KIND_PAGE");
        document_.navItems[index].resourceId = "99999999-9999-4999-8999-999999999999";
        await writeFile(file, `${JSON.stringify(document_, undefined, 2)}\n`);
        return { field: `navItems[${index}]` };
      },
      code: "nav.resource_unknown",
    },
    {
      label: "footer image reference",
      mutate: async (fixture) => {
        const file = path.join(fixture, "settings/site-publishing-preferences.json");
        const document_ = JSON.parse(await readFile(file, "utf8"));
        // The canonical fixture deliberately keeps the feature-image slot
        // cleared, so this case authors the whole object rather than
        // mutating an assumed existing reference.
        document_.settings.footerSettings.featureImage = {
          imageId: "99999999-9999-4999-8999-999999999999",
          alt: "Unknown image reference",
        };
        await writeFile(file, `${JSON.stringify(document_, undefined, 2)}\n`);
      },
      code: "footer.image_reference_unknown",
      field: "footerSettings.featureImage.imageId",
    },
  ];

  for (const scenario of cases) {
    await context.test(scenario.label, async (caseContext) => {
      const { fixture } = await copiedFixture(caseContext, scenario.label);
      // A mutation may report the field it produced, for a case whose field
      // depends on where in the fixture the mutation landed.
      const produced = await scenario.mutate(fixture);
      const field = scenario.field ?? produced.field;
      const before = await treeDigest(fixture);

      const result = await runValidation(fixture);

      assert.equal(result.exitCode, 1);
      assert.equal(result.requests, 0);
      assert.equal(await treeDigest(fixture), before);
      // A refusal may also list every problem it found (TR01002); its code and
      // field stay the first problem's.
      const { problems: _problems, problemCount: _problemCount, ...error } = JSON.parse(result.stdout).error;
      if (scenario.guidance) {
        assert.match(error.message, scenario.guidance);
        assert.ok(result.stderr.includes(error.message));
      }
      assert.deepEqual(error, { code: scenario.code, field, ...(scenario.guidance ? { message: error.message } : {}) });
      assert.match(result.stderr, new RegExp(`^taproot-site failed \\[${scenario.code.replaceAll(".", "\\.")}\\]`, "u"));
      for (const text of scenario.humanIncludes ?? []) assert.ok(result.stderr.includes(text), `missing '${text}'`);
      for (const text of scenario.humanExcludes ?? []) assert.ok(!result.stderr.includes(text), `unexpected '${text}'`);
    });
  }
});

test("validate accepts a video component whose video the fixture declares ready", async (context) => {
  const { fixture } = await copiedFixture(context, "declared-video");
  await declareFixtureVideos(fixture, [FIXTURE_VIDEO_ID]);
  await placeVideoOnVisitPage(fixture, FIXTURE_VIDEO_ID);

  const result = await runValidation(fixture);

  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.requests, 0);
  assert.equal(JSON.parse(result.stdout).fixture.videoIds, 1);
});

test("validate refuses a form key the fixture's form files do not have, and accepts one they do (TR01081)", async (context) => {
  const form = {
    key: "contact",
    name: "Contact",
    sink: "none",
    retention_days: 365,
    definition: { fields: [{ id: "email", type: "email", label: "Email", required: true }] },
  };
  for (const [label, key, expectedExit] of [["typo", "contakt", 1], ["bound", "contact", 0]]) {
    const { fixture } = await copiedFixture(context, `form-key-${label}`);
    await mkdir(path.join(fixture, "forms"));
    await writeFile(path.join(fixture, "forms/contact.json"), `${JSON.stringify(form, null, 2)}\n`);
    const manifestPath = path.join(fixture, "manifest.fixture.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.forms = { items: { contact: { id: "00000000-0000-4000-8000-000000000c01", version: 1 } } };
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const visit = path.join(fixture, "pages/visit.md");
    await writeFile(
      visit,
      `${await readFile(visit, "utf8")}\n\`\`\`component:form\n${JSON.stringify({ formKey: key })}\n\`\`\`\n`,
    );

    const result = await runValidation(fixture);

    assert.equal(result.exitCode, expectedExit, result.stderr);
    if (expectedExit === 1) {
      const { error } = JSON.parse(result.stdout);
      assert.equal(error.code, "pages.form_unknown");
      assert.equal(error.rule, "form.key_unknown");
      assert.equal(error.field, "pages/visit.md");
    }
  }
});

test("validate counts no videos for a fixture that declares none", async (context) => {
  const { fixture } = await copiedFixture(context, "no-videos");

  const result = await runValidation(fixture);

  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).fixture.videoIds, 0);
});

test("a valid page source the fixture manifest does not bind is reported as untracked", async (context) => {
  const { fixture } = await copiedFixture(context, "untracked-page");
  await writeFile(path.join(fixture, "pages/extra.md"), "---\ntitle: Extra\npath: extra\n---\n\nText.\n");

  const result = await runValidation(fixture);

  assert.equal(result.exitCode, 1, result.stderr);
  const { error } = JSON.parse(result.stdout);
  assert.equal(error.code, "fixture.page_untracked");
  assert.equal(error.field, "pages/extra.md");
});

test("a fixture's media manifest must be the fixture's own, and media paths it does not record are refused", async (context) => {
  const { fixture } = await copiedFixture(context);
  const mediaPath = path.join(fixture, ".taproot-site-media.json");
  const media = JSON.parse(await readFile(mediaPath, "utf8"));
  await writeFile(mediaPath, `${JSON.stringify({ ...media, siteId: "a0000000-0000-4000-8000-0000000000ff" })}\n`);

  const mismatched = await runValidation(fixture);
  assert.equal(mismatched.exitCode, 1, mismatched.stderr);
  const codes = JSON.stringify(JSON.parse(mismatched.stdout).error);
  assert.match(codes, /fixture\.media_manifest_site/u);

  await unlink(mediaPath);
  const missing = await runValidation(fixture);
  assert.equal(missing.exitCode, 1, missing.stderr);
  assert.equal(JSON.parse(missing.stdout).error.code, "content.markdown_image");
  assert.match(missing.stderr, /media\/riverbend-studio\.webp/u);
  assert.match(missing.stderr, /a fixture lists it in its own copy/u);
});

test("the shipped example is already in the form pull writes for navigation and the footer (TR01232)", async () => {
  const read = async (file) => JSON.parse(await readFile(path.join(SHIPPED_FIXTURE, file), "utf8"));
  const navigation = await read("nav.json");
  // Compared as text: deepEqual would not notice keys in a different order.
  assert.equal(
    JSON.stringify(projectNavigationForWorkspace(navigation.navItems)),
    JSON.stringify(navigation.navItems),
  );
  const preferences = await readFile(path.join(SHIPPED_FIXTURE, "settings/site-publishing-preferences.json"), "utf8");
  assert.doesNotMatch(preferences, /"(?:bold|italic|underline)": false/u);
  // Projecting the footer's runs changes nothing: the example spells out only the flags a run sets.
  const footer = JSON.parse(preferences).settings.footerSettings;
  assert.equal(
    JSON.stringify(projectFooterSettingsForWorkspace(footer).bottomContent),
    JSON.stringify(footer.bottomContent),
  );
});



test("fixture validation names an unknown footer context and its retired-color migration", async context => {
  for (
    const [name, edit, code, field] of [
      [
        "unknown-context",
        footer => {
          footer.context = "missing";
        },
        "settings.context_unknown",
        "footerSettings.context",
      ],
      [
        "retired-color",
        footer => {
          footer.light.backgroundColor = "";
        },
        "appearance.retired_footer_color",
        "footerSettings.light.backgroundColor",
      ],
    ]
  ) {
    await context.test(name, async caseContext => {
      const { fixture } = await copiedFixture(caseContext, name);
      const file = path.join(fixture, "settings/site-publishing-preferences.json");
      const document = JSON.parse(await readFile(file, "utf8"));
      edit(document.settings.footerSettings);
      await writeFile(file, JSON.stringify(document));
      const result = await runValidation(fixture);
      assert.equal(result.exitCode, 1);
      const error = JSON.parse(result.stdout).error;
      assert.equal(error.code, code);
      assert.equal(error.field, field);
    });
  }
});
