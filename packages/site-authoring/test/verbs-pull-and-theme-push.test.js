import { assertTimeCloseTo, encodeTheme, parseTheme, assert, readdir, readFile, writeFile, path, test, APPEARANCE_SCALAR_FIELDS, readHeadingSpacing, CAPABILITY_CONTENT, CAPABILITY_DESIGN, CHROME_UNAVAILABLE_MESSAGE, runCli, LIMITS, saveCredential, BADGE_FOCUS_RING, supportsBadgeFocusRing, projectFooterSettingsForWorkspace, HEADER_CONTROLS_EXAMPLE, computeFooterContentHash, computeFooterDraftHash, footerManifestEntry, failureResult, footerPush, projectPulledTheme, loadFitReport, MAXIMUM_THEME_WARNINGS, missingThemeFields, validateAndLintThemePair, pull, status, themePush, validateThemeWorkspace, SITE_ID, HOME_PAGE_ID, ABOUT_PAGE_ID, STORY_PAGE_ID, NEW_PAGE_ID, IMAGE_ID, BODY_MARKER, DEFAULT_SITE_THEME, REAL_CONTENT, fixture, workspacePath, readWorkspaceJson, readWorkspaceText, workspaceHas, jsonResponse, violation, api, invoke, paragraphDocument, resourceIdFor, navId, pageSummary, freeFormPageDetail, PAGES_LIST, PAGE_BY_ID, NAVIGATION, SETTINGS, SETTING, FOOTER_SETTINGS, PRESENTATION, STRUCTURED_PRESENTATION, PRESENTATION_REVISION, NEXT_PRESENTATION_REVISION, capabilityDenied, manifestFixture, agentTheme, themeWorkspace, authorableFooter, footerWorkspace, presentationReply, presentationSaveReply, appearanceChoiceCases, STATUS_COLLISION_INTENTS, assertStatusPaintRecords, declareCollidingContexts, sectionIn, ctaIn, assertContextUsage, countingContent, breadcrumbFrameWorkspace, fontWeightWorkspace, YOUNG_SERIF_HEADINGS, SINGLE_FACE_WEIGHT_CASES, refuseSeveralThemeProblems, trackedAboutEntry, FOLDER_PAGE_ID, CONTACT_FORM_ID, runSite, HOME_ENTRY, wholeWorkspace, cliRun, writes, ARTWORK_STORED_LIBRARY, artworkWorkspace, ARTWORK_FILES_LIBRARY, artworkSiteRoutes, FOOTER_LAYERS_TEXT, faintHeadings } from "../test-support/verbs-harness.js";
import { houseTheme } from "../src/_shared/theme-checks.js";
import { validateAppearanceScalarGroup } from "../src/appearance-contract.js";


// ---------------------------------------------------------------------------
// pull
// ---------------------------------------------------------------------------

test("pull snapshots pages, navigation, and settings with a manifest that maps identity", async (site) => {
  const workspace = await fixture(site);
  const pulledFooterResponse = authorableFooter({ brandSpan: 3, asideSpan: 2, brandSize: "large", logoScale: "2.1" });
  pulledFooterResponse.linkColumns[0].span = 2;
  pulledFooterResponse.light.logoId = IMAGE_ID;
  pulledFooterResponse.dark.logoId = NEW_PAGE_ID;
  pulledFooterResponse.light.logoUrl = "https://cdn.example/footer-light.webp";
  pulledFooterResponse.dark.logoUrl = "https://cdn.example/footer-dark.webp";
  pulledFooterResponse.light.backgroundImageUrl = "https://cdn.example/light.webp";
  pulledFooterResponse.featureImage.imageUrl = "https://cdn.example/feature.webp";
  pulledFooterResponse.featureImage.responsiveUrls = [{
    minWidth: 640,
    url: "https://cdn.example/feature-640.webp",
  }];
  const wire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: (call) => (call.query.get("pageToken")
        ? {
          pages: [pageSummary({ pageId: STORY_PAGE_ID, path: "story", templateType: "TEMPLATE_TYPE_LEGAL" })],
          nextPageToken: "",
        }
        : {
          // `path` is omitted for the home page on purpose: proto3 drops the
          // zero value, and the empty string is what "home" means.
          pages: [
            pageSummary({
              pageId: HOME_PAGE_ID,
              path: undefined,
              title: "Home",
              status: "PAGE_STATUS_APPROVED",
              hasDraft: true,
            }),
            pageSummary({ pageId: ABOUT_PAGE_ID }),
          ],
          nextPageToken: "cursor-1",
        }),
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: (call) => call.pathname.endsWith(STORY_PAGE_ID)
        ? { pageId: STORY_PAGE_ID, title: "Story", template: { templateType: "TEMPLATE_TYPE_LEGAL", legalDocumentData: {
          documentKey: "story", documentRole: "privacy_notice", body: paragraphDocument(BODY_MARKER),
        } } }
        : freeFormPageDetail(call.pathname.split("/").pop(), BODY_MARKER),
    },
    {
      method: "GET",
      pattern: NAVIGATION,
      reply: {
        navItems: [{
          id: navId(1),
          kind: "NAV_ITEM_KIND_PAGE",
          title: "Home",
          resourceId: resourceIdFor(HOME_PAGE_ID),
        }],
      },
    },
    // No per-group settings route: the four documents and the revision that
    // covers them come from the one presentation snapshot (TR00807), so the
    // baseline the manifest records is the revision of the documents it holds.
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: presentationReply({
        revision: NEXT_PRESENTATION_REVISION,
        headerSettings: { headerLayout: "centered-brand", showThemeToggle: true },
        styleSettings: { lightLogoId: IMAGE_ID },
        footerSettings: pulledFooterResponse,
      }),
    },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "pull" });
  const result = await pull(invocation);

  assert.equal(result.ok, true);
  assert.equal(result.verb, "pull");
  assert.equal(result.siteId, SITE_ID);
  assert.equal(wire.matching("GET", PRESENTATION).length, 1);
  assert.equal(wire.matching("GET", SETTINGS).length, 0);
  assert.equal(result.pages.total, 3);
  assert.equal(result.pages.bodies, 3);
  assert.equal(result.navigation.items, 1);
  assert.deepEqual(result.settings.skipped, []);

  // The home page reads its draft, because that is the version an author is
  // editing; the published-only page reads its published body.
  const bodyReads = wire.matching("GET", PAGE_BY_ID);
  assert.equal(bodyReads.length, 3);
  assert.equal(bodyReads[0].query.get("status"), "PAGE_STATUS_DRAFT");
  assert.equal(bodyReads[1].query.get("status"), "PAGE_STATUS_PUBLISHED");

  assert.equal(await workspaceHas(workspace, "pages/index.pm.json"), true);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), true);
  assert.equal(await workspaceHas(workspace, "pages/story.pm.json"), true);
  assert.equal((await readWorkspaceJson(workspace, "pages/story.pm.json")).template, "legal");
  assert.deepEqual(
    (await readWorkspaceJson(workspace, "pages/index.pm.json")).content[0].content[0].text,
    BODY_MARKER,
  );
  assert.deepEqual((await readWorkspaceJson(workspace, "nav.json")).navItems.length, 1);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.manifestVersion, 9);
  assert.equal(manifest.siteId, SITE_ID);
  assertTimeCloseTo(Date.parse(manifest.pulledAt), 1_700_000_000_000);
  assert.deepEqual(
    manifest.pages.map((entry) => [
      entry.pageId,
      entry.path,
      entry.status,
      entry.file,
      entry.workspaceMode,
    ]),
    [
      [HOME_PAGE_ID, "", "PAGE_STATUS_APPROVED", "pages/index.pm.json", "editable"],
      [ABOUT_PAGE_ID, "about", "PAGE_STATUS_PUBLISHED", "pages/about.pm.json", "editable"],
      [STORY_PAGE_ID, "story", "PAGE_STATUS_PUBLISHED", "pages/story.pm.json", "editable"],
    ],
  );
  assert.equal(manifest.pages[0].resourceId, resourceIdFor(HOME_PAGE_ID));
  assert.deepEqual(manifest.appearance.imageIds, [IMAGE_ID]);
  assert.deepEqual(manifest.presentation, { revision: NEXT_PRESENTATION_REVISION });

  // Every catalogued field is materialized, including the ones proto3 omitted,
  // so a snapshot is readable without knowing which fields were ever set.
  const header = await readWorkspaceJson(workspace, "settings/site-header.json");
  assert.equal(header.settings.headerLayout, "centered-brand");
  assert.equal(header.settings.showThemeToggle, true);
  assert.equal(header.settings.brandHoverGrow, false);
  assert.equal(header.settings.brandText, "");
  const publishing = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  // The zero member is spelled UNSPECIFIED, not UNKNOWN like most of this
  // contract's enums (protos/Settings.proto). A snapshot naming a member that
  // does not exist is worse than one that omits the field.
  assert.equal(publishing.settings.commentsMode, "SITE_COMMENTS_MODE_UNSPECIFIED");
  assert.equal(publishing.settings.albumBorderWidth, 0);
  // TR00605 owns readable theme documents and the structured footer snapshot;
  // memberships remains plan-derived state rather than authored configuration.
  // A theme the site never set is still written complete: the effective
  // defaults every consumer renders, with no mapping pins (TR00775).
  const styles = await readWorkspaceJson(workspace, "settings/taproot-styles.json");
  for (const scheme of ["light", "dark"]) {
    const theme = styles.settings[`${scheme}Theme`];
    assert.deepEqual(missingThemeFields(theme, scheme), []);
    assert.deepEqual(theme.semanticMappings, {});
    assert.deepEqual(theme.explicitMappingTokens, []);
  }
  assert.deepEqual(
    publishing.settings.footerSettings,
    projectFooterSettingsForWorkspace(pulledFooterResponse),
  );
  assert.equal("backgroundImageUrl" in publishing.settings.footerSettings.light, false);
  assert.equal("logoUrl" in publishing.settings.footerSettings.light, false);
  assert.equal("logoUrl" in publishing.settings.footerSettings.dark, false);
  assert.equal(publishing.settings.footerSettings.logoScale, "2.1");
  assert.equal(publishing.settings.footerSettings.logoBox, "natural");
  assert.deepEqual(publishing.settings.footerSettings.alignment, { stacked: { horizontal: "center" } });
  assert.deepEqual(publishing.settings.footerSettings.brandAlignment, { wide: { vertical: "start" }, wrapped: { horizontal: "center" } });
  assert.deepEqual(publishing.settings.footerSettings.linkColumns[0].alignment, { stacked: { horizontal: "start", textAlign: "start" } });
  assert.equal("imageUrl" in publishing.settings.footerSettings.featureImage, false);
  assert.equal("responsiveUrls" in publishing.settings.footerSettings.featureImage, false);
  assert.equal(manifest.footer.file, "settings/site-publishing-preferences.json");
  assert.equal(
    manifest.footer.expectedDraftHash,
    footerManifestEntry(publishing.settings.footerSettings).expectedDraftHash,
  );
  assert.equal(
    manifest.footer.expectedContentHash,
    computeFooterContentHash(publishing.settings.footerSettings),
  );
  assert.deepEqual(
    manifest.footer.imageIds,
    [
      IMAGE_ID,
      NEW_PAGE_ID,
      publishing.settings.footerSettings.light.backgroundImageId,
      publishing.settings.footerSettings.featureImage.imageId,
    ].sort(),
  );
  assert.equal("membershipsEnabled" in publishing.settings, false);
  assert.ok(progress.some((line) => line.includes(".taproot-site-manifest.json")));
  wire.assertQueryContracts();
});

test("pull preserves stored footer values that footer push must reject for authoring", async (site) => {
  const workspace = await fixture(site);
  const storedFooter = projectFooterSettingsForWorkspace({
    bottomLinks: [{ id: navId(21), label: "Legacy", externalUrl: "https://good.example/a\\b" }],
    asideBodyContent: { paragraphs: [{ runs: [{ text: "Stored\u0001text" }] }] },
  });
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    {
      method: "GET",
      pattern: SETTINGS,
      reply: (call) =>
        call.pathname.endsWith("SETTING_TYPE_SITE_PUBLISHING_PREFERENCES")
          ? { sitePublishingPreferences: { footerSettings: storedFooter } }
          : {},
    },
  ]);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const publishing = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(publishing.settings.footerSettings.bottomLinks[0].externalUrl, "https://good.example/a\\b");
  assert.equal(
    publishing.settings.footerSettings.asideBodyContent.paragraphs[0].runs[0].text,
    "Stored\u0001text",
  );
  assert.equal(manifest.footer.expectedDraftHash, computeFooterDraftHash(storedFooter));

  const callsAfterPull = wire.calls.length;
  await assert.rejects(
    footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation),
    (error) =>
      error?.code === "footer.url_invalid"
      && error?.field === "footerSettings.bottomLinks[0].externalUrl",
  );
  assert.equal(wire.calls.length, callsAfterPull);

  publishing.settings.footerSettings.bottomLinks[0].externalUrl = "https://good.example/ab";
  await writeFile(
    workspacePath(workspace, "settings/site-publishing-preferences.json"),
    `${JSON.stringify(publishing, undefined, 2)}\n`,
  );
  await assert.rejects(
    footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation),
    (error) =>
      error?.code === "footer.text_invalid"
      && error?.field === "footerSettings.asideBodyContent.paragraphs[0].runs[0].text",
  );
  assert.equal(wire.calls.length, callsAfterPull);
});

test("the draft reads name their environment, which has no default", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    {
      method: "GET",
      pattern: NAVIGATION,
      // Pinned on the route as well as by the double's global contract, so the
      // expectation is readable at the point someone edits this fixture.
      expectQuery: { environment: "SITE_ENVIRONMENT_DRAFT" },
      reply: { navItems: [] },
    },
    {
      method: "GET",
      pattern: SETTINGS,
      expectQuery: { entityId: SITE_ID, environment: "SITE_ENVIRONMENT_DRAFT" },
      reply: {},
    },
    // The per-group reads are made only against a Taproot without the
    // presentation snapshot (TR00807); this is that Taproot.
    { method: "GET", pattern: PRESENTATION, reply: () => jsonResponse({ code: 5, message: "not found" }, 404) },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  // Omitting `environment` binds SITE_ENVIRONMENT_UNKNOWN, which both handlers
  // refuse outright before they read or authorize anything — so an absent
  // parameter is a 400, not a default. Draft is also the only branch gated on
  // SiteThemeManage, which is the permission the key holds.
  const navigationRead = wire.matching("GET", NAVIGATION)[0];
  assert.equal(navigationRead.query.get("environment"), "SITE_ENVIRONMENT_DRAFT");
  const settingsReads = wire.matching("GET", SETTINGS);
  assert.equal(settingsReads.length, 4);
  for (const read of settingsReads) {
    assert.equal(read.query.get("environment"), "SITE_ENVIRONMENT_DRAFT");
    assert.equal(read.query.get("entityId"), SITE_ID);
  }
  wire.assertQueryContracts();
});

test("agent theme text outside Latin-1 round-trips through pull and push", async (site) => {
  const workspace = await fixture(site);
  const light = agentTheme(DEFAULT_SITE_THEME.light.theme);
  const dark = agentTheme(DEFAULT_SITE_THEME.dark.theme);
  light.fontBrand = "\"日本語 😀\", serif";
  dark.fontBrand = "\"日本語 😀\", serif";
  const pulledThemeWorkspace = themeWorkspace();
  const styleSettings = {
    ...pulledThemeWorkspace["settings/taproot-styles.json"].settings,
    lightTheme: encodeTheme(light),
    darkTheme: encodeTheme(dark),
    lightLogoId: IMAGE_ID,
  };
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    {
      method: "GET",
      pattern: SETTINGS,
      reply: (call) => {
        if (call.pathname.endsWith("SETTING_TYPE_TAPROOT_STYLES")) return { styleSettings };
        if (call.pathname.endsWith("SETTING_TYPE_BRAND")) {
          return { brandSettings: pulledThemeWorkspace["settings/brand.json"].settings };
        }
        if (call.pathname.endsWith("SETTING_TYPE_SITE_HEADER")) {
          return { headerSettings: pulledThemeWorkspace["settings/site-header.json"].settings };
        }
        return {
          sitePublishingPreferences: pulledThemeWorkspace["settings/site-publishing-preferences.json"].settings,
        };
      },
    },
  ]);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const styles = await readWorkspaceJson(workspace, "settings/taproot-styles.json");
  assert.equal(styles.settings.lightTheme.fontBrand, "\"日本語 😀\", serif");
  assert.equal(styles.settings.darkTheme.fontBrand, "\"日本語 😀\", serif");
  assert.deepEqual(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).appearance.imageIds,
    [IMAGE_ID],
  );

  const pushWire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
  ]);
  await themePush(invoke(workspace, pushWire, { verb: "theme push" }).invocation);
  const themeWrites = pushWire.matching("POST", PRESENTATION)[0].body.settings.slice(-2);
  for (const write of themeWrites) {
    assert.equal(parseTheme(write.value)?.fontBrand, "\"日本語 😀\", serif");
  }
});

test("pull projects a pre-menu-font stored theme to the complete effective pair that validates, holds across a second pull, and pushes pins only", async (site) => {
  const workspace = await fixture(site);
  // The SHY Wellness shape: a seeded complete theme stored before the
  // per-scheme menu font existed, with the defaults' cached mappings and
  // one authored pin, still managed by Taproot (no external provenance).
  // The pin is claimed by the marker, which is what makes it a pin at all
  // since Espalier 4.18.0 and what the settings editor now writes.
  const stored = (scheme) => {
    const theme = structuredClone(DEFAULT_SITE_THEME[scheme].theme);
    delete theme.fontMenu;
    delete theme.fontWeightMenu;
    theme.seedColor = "#3b5b3b";
    theme.semanticMappings.headings = { source: "complementary", lightness: "ink" };
    theme.explicitMappingTokens = ["headings"];
    return theme;
  };
  const pulledThemeWorkspace = themeWorkspace({ footerSettings: { context: "" } });
  const styleSettings = {
    ...pulledThemeWorkspace["settings/taproot-styles.json"].settings,
    lightTheme: encodeTheme(stored("light")),
    darkTheme: encodeTheme(stored("dark")),
  };
  const routes = () => [
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    {
      method: "GET",
      pattern: SETTINGS,
      reply: (call) => {
        if (call.pathname.endsWith("SETTING_TYPE_TAPROOT_STYLES")) return { styleSettings };
        if (call.pathname.endsWith("SETTING_TYPE_BRAND")) {
          return { brandSettings: pulledThemeWorkspace["settings/brand.json"].settings };
        }
        if (call.pathname.endsWith("SETTING_TYPE_SITE_HEADER")) {
          return { headerSettings: pulledThemeWorkspace["settings/site-header.json"].settings };
        }
        return {
          sitePublishingPreferences: pulledThemeWorkspace["settings/site-publishing-preferences.json"].settings,
        };
      },
    },
  ];

  await pull(invoke(workspace, api(routes()), { verb: "pull" }).invocation);
  const first = await readWorkspaceJson(workspace, "settings/taproot-styles.json");
  for (const scheme of ["light", "dark"]) {
    const theme = first.settings[`${scheme}Theme`];
    assert.deepEqual(missingThemeFields(theme, scheme), []);
    assert.equal(typeof theme.fontMenu, "string");
    assert.equal(typeof theme.fontWeightMenu, "string");
    assert.equal(theme.seedColor, "#3b5b3b");
    // Only the authored pin survives; the twenty-two cached defaults do not.
    assert.deepEqual(Object.keys(theme.semanticMappings), ["headings"]);
    assert.deepEqual(theme.explicitMappingTokens, ["headings"]);
  }
  // The untouched workspace validates offline without hand-completing anything.
  await validateThemeWorkspace(workspace.workspaceDir, SITE_ID, new Set());

  // A second pull against the same sparse server projection retains the fields.
  await pull(invoke(workspace, api(routes()), { verb: "pull" }).invocation);
  assert.deepEqual(await readWorkspaceJson(workspace, "settings/taproot-styles.json"), first);

  // What push stores is the complete theme with its pin marker, so roles
  // compile at render time for every other token.
  const pushWire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
  ]);
  await themePush(invoke(workspace, pushWire, { verb: "theme push" }).invocation);
  for (const write of pushWire.matching("POST", PRESENTATION)[0].body.settings.slice(-2)) {
    const pushed = parseTheme(write.value);
    assert.equal(pushed.fontMenu, first.settings.lightTheme.fontMenu);
    assert.deepEqual(pushed.explicitMappingTokens, ["headings"]);
    assert.deepEqual(Object.keys(pushed.semanticMappings), ["headings"]);
  }
});

test("pull refuses a malformed non-empty stored theme instead of snapshotting an empty theme", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: { pages: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about" })], nextPageToken: "" },
    },
    { method: "GET", pattern: PAGE_BY_ID, reply: freeFormPageDetail(ABOUT_PAGE_ID, "about") },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    {
      method: "GET",
      pattern: SETTINGS,
      reply: (call) =>
        call.pathname.endsWith("SETTING_TYPE_TAPROOT_STYLES")
          ? { styleSettings: { lightTheme: "not-base64", darkTheme: "" } }
          : {},
    },
  ]);

  await assert.rejects(
    pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error?.code === "api.theme_contract" && error?.field === "lightTheme",
  );
  assert.equal(await workspaceHas(workspace, "settings/taproot-styles.json"), false);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  assert.equal(await workspaceHas(workspace, "nav.json"), false);
});

test("the settings catalog materializes only real enum members", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  // Every zero this CLI writes into a snapshot, pinned against the wire's own
  // member names. A value the server would not recognize is a snapshot that
  // cannot be read back.
  const snapshots = {
    "settings/taproot-styles.json": {
      // A site without a theme shows Taproot's own, written out in full
      // (TR00775, TR01580); the other zeros stay the wire's own.
      lightTheme: projectPulledTheme(houseTheme("light"), "light"),
      darkTheme: projectPulledTheme(houseTheme("dark"), "dark"),
      defaultScheme: "",
      blockSpacing: "",
      ...readHeadingSpacing(),
      contentInset: "small-to-normal",
      breadcrumbSeparator: "arrow-filled",
      breadcrumbTrailEnd: "arrow-down-filled",
      lightCanvasImageOpacity: 0,
      darkLogoId: "",
    },
    "settings/brand.json": { faviconId: "", faviconUrl: "" },
    "settings/site-header.json": {
      headerLayout: "",
      headerWidth: "",
      navDrawerStyle: "",
      navDrawerTransition: "",
      showThemeToggle: false,
      brandLogoSize: "",
      brandHoverGrow: false,
    },
    "settings/site-publishing-preferences.json": {
      commentsMode: "SITE_COMMENTS_MODE_UNSPECIFIED",
      allowSearch: false,
      codeCopyEnabled: false,
      codeHighlightingEnabled: false,
      albumSeamless: false,
      hideLightboxComments: false,
      analyticsConsentPrompt: false,
      // Never zero on the site, so the omitted value is the default.
      tiptapImageMaxHeightVh: 60,
      tiptapImageMaxImagesPerRow: 2,
      tiptapImageBorderWidth: 0,
      albumBorderWidth: 0,
      albumMaxImagesPerRow: 2,
      albumMaxRowHeightVh: 90,
      tiptapImagePlacement: "left",
      recipeJumpControl: "none",
      recipeTagsIcon: "info",
      pageTagBadges: "none",
      footerSettings: projectFooterSettingsForWorkspace({}),
    },
  };
  for (const [file, expected] of Object.entries(snapshots)) {
    const written = await readWorkspaceJson(workspace, file);
    for (const [field, value] of Object.entries(expected)) {
      assert.deepEqual(written.settings[field], value, `${file} ${field}`);
    }
  }
});

test("pull records no presentation baseline against a Taproot without the atomic save", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "GET", pattern: PRESENTATION, reply: () => jsonResponse({ code: 5, message: "not found" }, 404) },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "pull" });
  const result = await pull(invocation);

  assert.equal(result.ok, true);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.presentation, undefined);
  assert.ok(manifest.appearance !== undefined);
  assert.ok(progress.some((line) => line.includes("does not serve the atomic presentation save")));
});

test("pull falls back to per-group reads and records no baseline when the snapshot is refused", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    {
      method: "GET",
      pattern: SETTINGS,
      reply: (call) => (call.pathname.endsWith("SETTING_TYPE_TAPROOT_STYLES")
        ? capabilityDenied("site.theme.manage", [CAPABILITY_CONTENT], [CAPABILITY_DESIGN])
        : {}),
    },
  ]);
  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.deepEqual(result.settings.skipped, ["SETTING_TYPE_TAPROOT_STYLES"]);
  // The snapshot is gated on the same permissions as the groups it carries,
  // so the credential that cannot read styles cannot read it either; the
  // groups it can read are then read one at a time, and no baseline is
  // recorded for a workspace whose appearance files are incomplete.
  assert.equal(wire.matching("GET", PRESENTATION).length, 1);
  assert.equal(wire.matching("GET", SETTINGS).length, 4);
  assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation, undefined);
});

test("pull records a settings group the credential cannot read instead of failing", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    {
      method: "GET",
      pattern: SETTINGS,
      // The production shape: the named capability denial the settings read
      // gate attaches (TR00691), not a bare 403.
      reply: (call) => (call.pathname.endsWith("SETTING_TYPE_TAPROOT_STYLES")
        ? capabilityDenied("site.theme.manage", [CAPABILITY_CONTENT], [CAPABILITY_DESIGN])
        : {}),
    },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "pull" });
  const result = await pull(invocation);
  assert.deepEqual(result.settings.skipped, ["SETTING_TYPE_TAPROOT_STYLES"]);
  assert.equal(result.settings.pulled.includes("SETTING_TYPE_SITE_HEADER"), true);
  assert.equal(await workspaceHas(workspace, "settings/taproot-styles.json"), false);
  assert.equal(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).appearance,
    undefined,
  );
});

test("pull and theme push round-trip both schemes' root and context component properties", async (site) => {
  const stylesFile = "settings/taproot-styles.json";
  const publishingFile = "settings/site-publishing-preferences.json";
  const source = themeWorkspace();
  const styles = source[stylesFile].settings;
  const width = "--esp-header-brand-logo-max-width";
  const color = "--esp-breadcrumb-separator-color";
  for (const scheme of ["light", "dark"]) {
    const theme = styles[`${scheme}Theme`];
    theme.componentProperties = { [width]: "20rem", [color]: `--esp-color-${scheme === "light" ? "border" : "link"}` };
    theme.contexts.feature = { ...theme.contexts.feature, componentProperties: { [width]: "16rem" } };
  }
  const publishing = source[publishingFile].settings;
  const current = presentationReply({
    styleSettings: { ...styles, lightTheme: encodeTheme(styles.lightTheme), darkTheme: encodeTheme(styles.darkTheme) },
    brandSettings: source["settings/brand.json"].settings,
    headerSettings: source["settings/site-header.json"].settings,
    publishing,
    footerSettings: publishing.footerSettings,
  });
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: PRESENTATION, reply: current },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
  ]);

  const assertMaps = (theme, expected) => {
    assert.deepEqual(theme.componentProperties, expected.componentProperties);
    assert.deepEqual(theme.contexts.feature.componentProperties, expected.contexts.feature.componentProperties);
  };
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const { settings: pulled } = await readWorkspaceJson(workspace, stylesFile);
  for (const key of ["lightTheme", "darkTheme"]) assertMaps(pulled[key], styles[key]);
  const dryRun = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  assert.equal(dryRun.changed, false, JSON.stringify(dryRun.differences));
  assert.equal(wire.matching("POST", PRESENTATION).length, 0);
  const applied = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  assert.equal(applied.applied, true);
  const writes = wire.matching("POST", PRESENTATION)[0].body.settings;
  for (const key of ["lightTheme", "darkTheme"]) {
    assertMaps(parseTheme(writes.find(({ setting }) => setting === key).value), styles[key]);
  }
});

for (const { label, file, settingsType, defaults, configured, optional, storesDefaults } of appearanceChoiceCases) {
  test(`pull and theme push round-trip ${label} and reset empty values`, async (site) => {
    const stylesFile = "settings/taproot-styles.json";
    const publishingFile = "settings/site-publishing-preferences.json";
    const local = themeWorkspace({ footerSettings: { context: "" } });
    const styles = { ...local[stylesFile].settings };
    const keys = Object.keys(defaults);
    if (file === stylesFile) keys.forEach((key) => delete styles[key]);
    const workspace = await fixture(site);
    let savedChoices = {};
    let revision = PRESENTATION_REVISION;
    const presentation = () => presentationReply({
      revision,
      publishing: file === publishingFile ? savedChoices : {},
      styleSettings: {
        ...styles,
        ...(file === stylesFile ? Object.fromEntries(Object.entries(savedChoices).filter(([, value]) => !optional || value !== "")) : {}),
        lightTheme: encodeTheme(styles.lightTheme),
        darkTheme: encodeTheme(styles.darkTheme),
      },
      brandSettings: local["settings/brand.json"].settings,
      headerSettings: local["settings/site-header.json"].settings,
      footerSettings: local[publishingFile].settings.footerSettings,
    });
    const wire = api([
      { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
      { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
      { method: "GET", pattern: PRESENTATION, reply: presentation },
      { method: "POST", pattern: PRESENTATION, reply: ({ body }) => {
        assert.equal(body.expectedRevision, revision);
        savedChoices = Object.fromEntries(body.settings.filter(
          ({ settingsType: type, setting }) => type === settingsType && keys.includes(setting),
        ).map(({ setting, value }) => [setting, value]));
        revision = revision === PRESENTATION_REVISION ? NEXT_PRESENTATION_REVISION : PRESENTATION_REVISION;
        return { applied: true, presentation: presentation() };
      } },
    ]);
    const pullSettings = async () => {
      await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
      const { settings } = await readWorkspaceJson(workspace, file);
      return Object.fromEntries(keys.map((key) => [key, settings[key]]));
    };
    const dryRun = async () => {
      const result = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
      return result.differences.find((difference) => difference.file === file).paths;
    };
    const editSettings = async (values) => {
      const document = await readWorkspaceJson(workspace, file);
      Object.assign(document.settings, values);
      await writeFile(workspacePath(workspace, file), JSON.stringify(document));
    };
    const reset = Object.fromEntries(keys.map((key) => [key, ""]));
    const changedPaths = keys.map((key) => `$.${key}`).sort();

    const absent = Object.fromEntries(keys.map(key => [key, undefined]));
    const projectedDefaults = optional || storesDefaults ? absent : defaults;
    assert.deepEqual(await pullSettings(), projectedDefaults);
    await editSettings(reset);
    assert.deepEqual(await dryRun(), []);
    assert.equal(wire.matching("POST", PRESENTATION).length, 0);

    await editSettings(configured);
    assert.deepEqual(await dryRun(), changedPaths);
    assert.equal((await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation)).applied, true);
    assert.deepEqual(savedChoices, configured);
    assert.deepEqual(await pullSettings(), configured);

    await editSettings(reset);
    assert.deepEqual(await dryRun(), changedPaths);
    assert.equal((await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation)).applied, true);
    assert.deepEqual(savedChoices, defaults);
    assert.deepEqual(await pullSettings(), storesDefaults ? defaults : projectedDefaults);
  });
}

test("theme push reports invalid and missing appearance choices before exchanging a stored sign-in", async (site) => {
  const choices = appearanceChoiceCases.flatMap(({ file, defaults, optional }) =>
    Object.keys(defaults).map((name) => ({ file, name, optional })));
  for (const { file, name, optional } of choices) {
    for (const missing of optional ? [false] : [false, true]) {
      await site.test(`${name} is ${missing ? "missing" : "invalid"}`, async (context) => {
        const files = themeWorkspace();
        const { settings } = files[file];
        if (missing) delete settings[name];
        else settings[name] = name === "headingH2SpaceBefore" ? "7" : "unknown";
        const workspace = await fixture(context, files);
        const before = await Promise.all(Object.keys(files).map(file => readWorkspaceText(workspace, file)));
        const environment = { XDG_CONFIG_HOME: workspace.configHome };
        await saveCredential(environment, {
          apiOrigin: "https://app.taproot.test",
          accountId: "eeee5555-ffff-4555-8555-aaaa55555555",
          key: "tr_live_stored_sign_in_that_must_never_be_logged",
          keyId: "dddd4444-eeee-4444-8444-ffff44444444",
          keyPrefix: "tr_live_ab12cd34...",
        });
        let requests = 0;
        let output = "";
        const exitCode = await runCli({
          arguments_: ["theme", "push"],
          cwd: workspace.project,
          environment,
          stdout: { write: (text) => { output += text; } },
          stderr: { write: () => {} },
          fetch: () => {
            requests += 1;
            throw new Error("theme workspace validation needs no network");
          },
        });
        assert.equal(exitCode, 1, output);
        const { error } = JSON.parse(output);
        assert.equal(error.code, missing ? "theme.settings_missing" : "theme.setting_invalid");
        assert.equal(error.field, `${file.slice("settings/".length, -".json".length)}.${name}`);
        assert.equal(requests, 0);
        assert.deepEqual(await Promise.all(Object.keys(files).map(file => readWorkspaceText(workspace, file))), before);
        assert.deepEqual((await readdir(workspace.workspaceDir)).sort(), [".taproot-site-manifest.json", "settings"]);
      });
    }
  }
});

test("theme push saves the complete change set in one request fenced by the pull baseline", async (site) => {
  const workspace = await fixture(site, {
    ...themeWorkspace({
      style: { lightLogoId: IMAGE_ID, lightCompactLogoId: IMAGE_ID },
      header: { headerPosition: "fixed", headerHeightMultiplier: "2", headerMinHeightMultiplier: "1.5" },
    }),
    ".taproot-site-media.json": {
      mediaManifestVersion: 2,
      siteId: SITE_ID,
      media: { "media/logo.png": { imageId: IMAGE_ID } },
    },
  });
  const currentFooter = {
    enabled: true,
    showBrand: false,
    brandSize: "large",
    brandSpan: 3,
    asideSpan: 2,
    logoScale: "3.1",
    logoBox: "natural",
    alignment: { stacked: { horizontal: "center" } },
    brandAlignment: { wide: { vertical: "start" }, wrapped: { horizontal: "center" } },
    asideAlignment: { wide: { textAlign: "justify" }, stacked: { textAlign: "auto" } },
    bottomAlignment: { stacked: { horizontal: "end", textAlign: "auto" } },
    linkColumns: [{ id: navId(8), span: 2, groups: [], alignment: { stacked: { horizontal: "start" } } }],
    bottomLinks: [{ id: navId(9), label: "Privacy", externalUrl: "https://example.test/privacy" }],
    light: {
      logoId: IMAGE_ID,
      logoUrl: "https://cdn.example/footer-light.webp",
      backgroundImageOpacity: 0.4,
      backgroundPresentation: "FOOTER_BACKGROUND_PRESENTATION_COVER",
    },
    dark: {
      logoId: NEW_PAGE_ID,
      logoUrl: "https://cdn.example/footer-dark.webp",
      backgroundFade: "FOOTER_FADE_MODE_BOTTOM",
      additionalTopPaddingRem: 2,
    },
  };
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ footerSettings: currentFooter }) },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => presentationSaveReply(call, { footerSettings: currentFooter }),
    },
  ]);

  const { invocation, progress } = invoke(workspace, wire, { verb: "theme push" });
  const result = await themePush(invocation);

  assert.equal(result.ok, true);
  assert.equal(result.verb, "theme push");
  assert.equal(result.applied, true);
  assert.equal(result.revision, NEXT_PRESENTATION_REVISION);
  // One read, one write: nothing else touches the site.
  assert.deepEqual(wire.calls.map((call) => call.method), ["GET", "POST"]);
  const save = wire.matching("POST", PRESENTATION)[0];
  assert.equal(save.pathname, `/api/v1/sites/${SITE_ID}/presentation`);
  assert.equal(save.body.siteId, SITE_ID);
  assert.equal(save.body.expectedRevision, PRESENTATION_REVISION);
  assert.equal("expectedFooterDraftHash" in save.body, false);
  assert.equal("footerSettings" in save.body, false);
  assert.equal("footerColors" in save.body, false);
  assert.equal(save.body.footerContext, "feature");
  assert.deepEqual(
    save.body.settings.map(write => write.setting),
    [...APPEARANCE_SCALAR_FIELDS.filter(field => !field.onlyIfPresent).map(field => field.name), "lightTheme", "darkTheme"],
  );
  assert.deepEqual(result.written.items, [
    "footerSettings.context",
    "footerSettings.logoVariant",
    ...save.body.settings.map(write => `${write.settingsType}.${write.setting}`),
  ]);
  assert.equal(
    save.body.settings.find((write) => write.setting === "lightLogoId")?.value,
    IMAGE_ID,
  );
  assert.equal(
    save.body.settings.find((write) => write.setting === "lightLogoId")?.settingsType,
    "SETTING_TYPE_TAPROOT_STYLES",
  );
  assert.equal(save.body.settings.find(write => write.setting === "headerHeightMultiplier")?.value, "2.0");
  assert.equal(save.body.settings.find(write => write.setting === "headerMinHeightMultiplier")?.value, "1.5");
  assert.equal(save.body.settings.find(write => write.setting === "headerPosition")?.value, "fixed");
  assert.equal(save.body.settings.find(write => write.setting === "lightCompactLogoId")?.value, IMAGE_ID);
  assert.equal(save.body.settings.some(write => write.setting.endsWith("CompactLogoUrl")), false);
  const themes = save.body.settings.slice(-2);
  assert.deepEqual(themes.map((write) => write.setting), ["lightTheme", "darkTheme"]);
  for (const write of themes) {
    const decoded = JSON.parse(Buffer.from(write.value, "base64").toString("utf8"));
    assert.deepEqual(decoded.roles.action, { color: "anchor:brand", ink: "primary" });
    assert.equal(decoded.contexts.feature.canvas, "anchor:brand");
    assert.equal(decoded.anchors.brand, "#b83280");
    assert.deepEqual(decoded.semanticMappings, {});
  }
  // The footer document is rewritten from the saved result — the site's
  // prose and links, the workspace's context — and both baselines advance.
  const publishing = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  assert.deepEqual(publishing.settings.footerSettings.bottomLinks, currentFooter.bottomLinks);
  assert.equal(publishing.settings.footerSettings.context, "feature");
  assert.equal(publishing.settings.footerSettings.light.backgroundImageOpacity, 0.4);
  assert.equal(publishing.settings.footerSettings.logoScale, "3.1");
  for (const key of ["showBrand", "brandSize", "brandSpan", "asideSpan"]) {
    assert.equal(publishing.settings.footerSettings[key], currentFooter[key], key);
  }
  for (const key of ["logoBox", "alignment", "brandAlignment", "asideAlignment", "bottomAlignment", "linkColumns"]) {
    assert.deepEqual(publishing.settings.footerSettings[key], currentFooter[key], key);
  }
  assert.equal(publishing.settings.footerSettings.light.logoId, IMAGE_ID);
  assert.equal(publishing.settings.footerSettings.dark.logoId, NEW_PAGE_ID);
  assert.equal("logoUrl" in publishing.settings.footerSettings.light, false);
  assert.equal("logoUrl" in publishing.settings.footerSettings.dark, false);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.presentation.revision, NEXT_PRESENTATION_REVISION);
  assert.equal(
    manifest.footer.expectedDraftHash,
    computeFooterDraftHash(publishing.settings.footerSettings),
  );
  assert.equal(
    manifest.footer.expectedContentHash,
    computeFooterContentHash(publishing.settings.footerSettings),
  );
  assert.ok(progress.some((line) => line.includes("one transaction")));
  assert.ok(progress.some((line) => line.includes("Saved the complete presentation")));
  wire.assertQueryContracts();
});

test("theme push compares and saves chrome using the same server-owned publishing and delivery data", async (site) => {
  const files = themeWorkspace({
    style: { lightLogoId: IMAGE_ID },
    header: { context: "feature", brandText: "" },
    footerSettings: { logoVariant: "dark" },
  });
  files[".taproot-site-manifest.json"].appearance.imageIds = [IMAGE_ID];
  files["nav.json"] = "{";
  const workspace = await fixture(site, files);
  const currentFooter = {
    enabled: true,
    light: { logoId: IMAGE_ID, logoUrl: "https://cdn.example.test/footer-light.webp" },
    dark: { logoId: NEW_PAGE_ID },
    asideBodyContent: { paragraphs: [{ runs: [{ text: "Current site footer" }] }] },
  };
  const styleSettings = { lightLogoId: IMAGE_ID };
  const current = presentationReply({ footerSettings: currentFooter, styleSettings });
  current.sitePublishingPreferences.allowSearch = true;
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: current },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => {
        const saved = presentationSaveReply(call, { footerSettings: currentFooter });
        saved.presentation.styleSettings = styleSettings;
        saved.presentation.sitePublishingPreferences.allowSearch = true;
        return saved;
      },
    },
  ]);
  const observed = [];
  const fit = await loadFitReport();
  const loadFit = async () => ({
    themeFitReportSuite: (light, dark, options) => {
      observed.push(options.paintSurfaces);
      return fit.themeFitReportSuite(light, dark, options);
    },
  });
  const dryRun = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation, { loadFit });
  const applied = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation, { loadFit });

  assert.equal(dryRun.revision.stale, false);
  assert.equal(applied.applied, true);
  assert.deepEqual(wire.matching("POST", PRESENTATION).map(({ body }) => ({
    expectedRevision: body.expectedRevision, context: body.footerContext, logoVariant: body.footerLogoVariant,
  })), [{ expectedRevision: PRESENTATION_REVISION, context: "feature", logoVariant: "dark" }]);
  assert.equal(observed.length, 2);
  assert.deepEqual(observed[0], observed[1]);
  const [header, footer] = observed[0];
  assert.deepEqual([header.context, footer.context], ["feature", "feature"]);
  for (const scheme of ["light", "dark"]) {
    assert.ok(header.features[scheme].flags.includes("searchButton"));
    assert.ok(!header.features[scheme].flags.includes("brandLink"));
    assert.ok(footer.features[scheme].flags.includes("footerBody"));
    // The dark footer logo has no address, and the site has no logo, so the light footer logo stands in.
    assert.ok(footer.features[scheme].flags.includes("brandLink"));
  }
  assert.deepEqual(dryRun.warnings, applied.warnings);
  assert.ok(!dryRun.warnings.items.includes(CHROME_UNAVAILABLE_MESSAGE));
});

test("validate and theme push keep the exact named-context warning ahead of the inert warning cap", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  const { settings: header } = files["settings/site-header.json"];
  header.context = "feature";
  const { settings: styles } = files["settings/taproot-styles.json"];
  for (const scheme of ["light", "dark"]) {
    const theme = styles[scheme + "Theme"];
    theme.explicitMappingTokens = [];
    theme.semanticMappings = Object.fromEntries(Object.keys(DEFAULT_SITE_THEME[scheme].theme.semanticMappings)
      .map((token) => [token, { source: "danger", lightness: "ink" }]));
  }
  const legacy = await validateAndLintThemePair(styles.lightTheme, styles.darkTheme);
  assert.ok(legacy.warningCount > MAXIMUM_THEME_WARNINGS);
  const firstInert = legacy.warnings.findIndex((warning) => warning.includes("is not named in explicitMappingTokens"));
  assert.ok(firstInert >= 0);

  const workspace = await fixture(site, files);
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
  ]);
  const loadFit = async () => ({
    themeFitReportSuite: (_light, _dark, { paintSurfaces }) => {
      const header = paintSurfaces.find(({ role }) => role === "header");
      assert.equal(header.context, "feature");
      assert.ok(header.features.light.flags.includes("brandText"));
      return { paint: { dark: [], light: [{
        role: header.role,
        context: header.context,
        pairs: [{ element: "brand-text", foreground: "headings", background: "layer2", state: "rest", kind: "text", ratio: 1, required: 4.5 }],
      }] } };
    },
  });
  const validated = await cliRun(workspace, ["validate"], undefined, REAL_CONTENT, { loadChromeFit: loadFit });
  assert.equal(validated.exitCode, 0, validated.stderr);
  const dryRun = invoke(workspace, wire, { verb: "theme push", dryRun: true });
  const applied = invoke(workspace, wire, { verb: "theme push" });
  const compared = await themePush(dryRun.invocation, { loadFit });
  const saved = await themePush(applied.invocation, { loadFit });

  const warning = "chrome: theme.contrast_text_below_aa; site-header.context; light header brand-text/rest; 1.00:1 < 4.50:1. "
    + "headings (drawer brand ink, header brand resolved color, scroll transparent ink) over "
    + "layer2 (group header hover background, group icon background, host hover background, host active background). "
    + "See taproot-site theme resolve.";
  const expected = {
    items: legacy.warnings.toSpliced(firstInert, 0, warning).slice(0, MAXIMUM_THEME_WARNINGS),
    count: legacy.warningCount + 1,
    truncated: true,
  };
  for (const result of [validated.result, compared, saved]) {
    assert.deepEqual(result.warnings, expected);
  }
  for (const progress of [validated.stderr.split("\n"), dryRun.progress, applied.progress]) {
    assert.equal(progress.filter((line) => line.includes("Espalier warning: " + warning)).length, 1);
  }
});

test("theme push warns only when a layout property's effective value differs by scheme", async (site) => {
  const files = themeWorkspace();
  const { lightTheme, darkTheme } = files["settings/taproot-styles.json"].settings;
  const width = "--esp-header-brand-logo-max-width";
  const thickness = "--esp-footer-link-underline-thickness";
  const offset = "--esp-footer-link-underline-offset";
  const decoration = "--esp-footer-link-decoration";
  const separator = "--esp-breadcrumb-separator-color";
  lightTheme.componentProperties = {
    [width]: "20rem",
    [thickness]: "auto",
    [offset]: "0",
    [decoration]: "underline",
    [separator]: "--esp-color-border",
  };
  darkTheme.componentProperties = {
    [width]: "16rem",
    [thickness]: ".1em",
    [offset]: "0em",
    [separator]: "--esp-color-link",
  };
  lightTheme.contexts = { feature: {}, header: {} };
  darkTheme.contexts = { feature: {}, header: { componentProperties: { [width]: "20.0rem", [thickness]: "auto" } } };
  const workspace = await fixture(site, files);
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
  ]);

  const dryRun = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  assert.equal(wire.matching("POST", PRESENTATION).length, 0);
  const applied = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  assert.equal(applied.applied, true);
  assert.deepEqual(applied.warnings, dryRun.warnings);
  const prefix = "theme.component_property_scheme_differs:";
  const layoutWarnings = dryRun.warnings.items.filter((warning) => warning.startsWith(prefix));
  // The underline thickness differs too, but it is paint-only (Espalier 7.7.0), so only the width warns.
  assert.deepEqual(layoutWarnings, [
    `${prefix} root ${width} can move layout and is 20rem in light and 16rem in dark.`,
    `${prefix} contexts.feature ${width} can move layout and is 20rem in light and 16rem in dark.`,
  ]);
});

test("theme push counts reflow warnings past the shared publication cap", async (site) => {
  const files = themeWorkspace();
  const { lightTheme, darkTheme } = files["settings/taproot-styles.json"].settings;
  for (let index = 0; index < 6; index += 1) {
    lightTheme.contexts[`zone-${index}`] = {};
    darkTheme.contexts[`zone-${index}`] = {};
  }
  const baseline = await validateAndLintThemePair(lightTheme, darkTheme);
  lightTheme.componentProperties = {
    "--esp-breadcrumb-separator-size": "0.5rem",
    "--esp-footer-heading-size": "large",
    "--esp-footer-link-decoration": "none",
    "--esp-button-border-width": "0.0625rem",
    "--esp-code-border-width": "0.0625rem",
    "--esp-header-brand-logo-max-width": "20rem",
  };
  darkTheme.componentProperties = {
    "--esp-breadcrumb-separator-size": "2rem",
    "--esp-footer-heading-size": "medium",
    "--esp-footer-link-decoration": "underline",
    "--esp-button-border-width": "0.125rem",
    "--esp-code-border-width": "0.125rem",
    "--esp-header-brand-logo-max-width": "16rem",
  };
  const expectedReflowCount = 6 * (1 + Object.keys(lightTheme.contexts).length);
  const compiled = await validateAndLintThemePair(lightTheme, darkTheme);
  assert.equal(compiled.warningCount, baseline.warningCount + expectedReflowCount);
  assert.equal(compiled.warningsTruncated, true);

  const workspace = await fixture(site, files);
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const result = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  assert.equal(result.warnings.truncated, true);
  assert.equal(result.warnings.items.length, MAXIMUM_THEME_WARNINGS);
  assert.ok(result.warnings.count >= compiled.warningCount);
  assert.deepEqual(result.warnings.items, compiled.warnings);
});

test("theme push dry run and validate publish a paints record for every status-color warning", async (site) => {
  const files = themeWorkspace();
  files["settings/taproot-styles.json"].settings.lightTheme.intents = STATUS_COLLISION_INTENTS;
  const workspace = await fixture(site, files);
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const pushed = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  assertStatusPaintRecords(pushed.statusWarningPaints);
  assert.ok(pushed.warnings.items.includes(pushed.statusWarningPaints[0].warning));

  const validateFiles = wholeWorkspace({ uploaded: true });
  validateFiles["settings/taproot-styles.json"].settings.lightTheme.intents = STATUS_COLLISION_INTENTS;
  const validated = await cliRun(await fixture(site, validateFiles), ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  assertStatusPaintRecords(validated.result.statusWarningPaints);
  assert.ok(validated.stderr.includes("Paints ("), validated.stderr);
});

test("validate and theme push dry run say what uses a context-scoped warning, and make no claim without pages", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  declareCollidingContexts(files);
  files["pages/index.pm.json"] = { type: "doc", content: [sectionIn("highlight"), sectionIn("highlight"), ctaIn("highlight")] };
  const workspace = await fixture(site, files);
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const pushed = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  assertContextUsage(pushed.statusWarningPaints);
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  assertContextUsage(validated.result.statusWarningPaints);
  assert.match(validated.stderr, /Used by: .*2 section/u);

  // Bodies that are absent from the workspace are not a statement that nothing uses a context.
  const bare = themeWorkspace();
  declareCollidingContexts(bare);
  bare[".taproot-site-manifest.json"].pages = [{ workspaceMode: "editable", ...HOME_ENTRY }];
  const barePush = await themePush(invoke(await fixture(site, bare), wire, { verb: "theme push", dryRun: true }).invocation);
  assertContextUsage(barePush.statusWarningPaints, { absent: true });
});

test("theme push reads page sources for context usage only when a context-scoped status warning needs it", async (site) => {
  const page = { type: "doc", content: [sectionIn("highlight")] };
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const run = async (files) => {
    const { content, counter } = countingContent();
    files["pages/index.pm.json"] = page;
    const workspace = await fixture(site, files);
    await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true, content }).invocation);
    return counter.conversions;
  };
  const warningFree = wholeWorkspace({ uploaded: true });
  assert.equal(await run(warningFree), 0);
  const colliding = wholeWorkspace({ uploaded: true });
  declareCollidingContexts(colliding);
  assert.ok(await run(colliding) > 0);
});

test("theme push still saves when the context-usage read fails", async (site) => {
  const files = themeWorkspace();
  declareCollidingContexts(files);
  // A page name the workspace walk refuses makes the whole usage read reject.
  files["pages/bad name.pm.json"] = { type: "doc", content: [] };
  const workspace = await fixture(site, files);
  const { exitCode, result, stderr } = await runSite(workspace, ["theme", "push"], [
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
  ]);
  assert.equal(exitCode, 0, stderr);
  assert.equal(result.applied, true);
  assert.ok(result.statusWarningPaints.length > 0);
  assert.ok(result.statusWarningPaints.every((record) => record.usedBy === undefined));
});

test("theme push reports both widths after saving a valid length with redundant decimals", async (site) => {
  const files = themeWorkspace();
  const { lightTheme, darkTheme } = files["settings/taproot-styles.json"].settings;
  const width = "--esp-header-brand-logo-max-width";
  const authoredWidth = `20.${"0".repeat(2_100)}rem`;
  lightTheme.componentProperties = { [width]: authoredWidth };
  darkTheme.componentProperties = { [width]: "16rem" };
  const longPrefix = "a".repeat(128);
  const fullNames = [`${longPrefix}-one`, `${longPrefix}-two`];
  const enormousNames = ["a", "b"].map((middle) => `b${"x".repeat(2_100)}${middle}${"y".repeat(50)}`);
  for (const name of [...fullNames, ...enormousNames]) {
    lightTheme.contexts[name] = {};
    darkTheme.contexts[name] = {};
  }
  for (let index = 0; index < MAXIMUM_THEME_WARNINGS; index += 1) {
    lightTheme.contexts[`zone-${index}`] = {};
    darkTheme.contexts[`zone-${index}`] = {};
  }
  const workspace = await fixture(site, files);
  const { exitCode, result, stderr, wire } = await runSite(workspace, ["theme", "push"], [
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
  ]);

  assert.equal(exitCode, 0, stderr);
  assert.equal(result.applied, true);
  assert.equal(result.warnings.truncated, true);
  assert.ok(result.warnings.count > result.warnings.items.length);
  const reflow = result.warnings.items.filter((warning) => warning.startsWith("theme.component_property_scheme_differs:"));
  assert.ok(reflow.length > 1);
  assert.ok(reflow.every((warning) => warning.endsWith(`${width} can move layout and is 20rem in light and 16rem in dark.`)));
  for (const name of fullNames) assert.ok(reflow.some((warning) => warning.includes(`contexts.${name} ${width}`)));
  for (const position of [3, 4]) {
    assert.ok(reflow.some((warning) => warning.includes(`…${"y".repeat(40)} [context ${position}] ${width}`)));
  }
  const writes = wire.matching("POST", PRESENTATION)[0].body.settings;
  const uploaded = parseTheme(writes.find(({ setting }) => setting === "lightTheme").value);
  assert.equal(uploaded.componentProperties[width], authoredWidth);
});

test("theme push preserves response evidence when chrome measurement fails after save", async (site) => {
  const files = themeWorkspace();
  files["nav.json"] = {
    siteId: SITE_ID,
    navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Work", externalUrl: "https://example.test/work" }],
  };
  const workspace = await fixture(site, files);
  const savedFooter = projectFooterSettingsForWorkspace({ enabled: true });
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: async (call) => {
        await writeFile(workspacePath(workspace, "nav.json"), "{");
        await writeFile(workspacePath(workspace, "settings/site-header.json"), "{");
        return presentationSaveReply(call, { applied: false, footerSettings: savedFooter });
      },
    },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "theme push" });
  const observations = [];
  const result = await themePush(invocation, { loadFit: async () => ({
    themeFitReportSuite: (_light, _dark, options) => {
      observations.push(options.paintSurfaces);
      throw new Error("chrome report could not complete");
    },
  }) });

  assert.equal(result.ok, true);
  assert.equal(result.applied, false);
  assert.equal(result.revision, NEXT_PRESENTATION_REVISION);
  assert.equal(wire.matching("POST", PRESENTATION).length, 1);
  assert.equal(observations.length, 1);
  const header = observations[0].find(({ role }) => role === "header");
  assert.equal(header.features.light.navigation.length, 1);
  assert.ok(header.features.light.flags.includes("brandText"));
  assert.equal(observations[0].find(({ role }) => role === "footer").context, "feature");
  assert.equal(result.warnings.items.filter((item) => item === CHROME_UNAVAILABLE_MESSAGE).length, 1);
  assert.equal(progress.filter((line) => line === `Espalier warning: ${CHROME_UNAVAILABLE_MESSAGE}`).length, 1);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.deepEqual(manifest.presentation, { revision: NEXT_PRESENTATION_REVISION });
  const publishing = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  assert.equal(publishing.settings.footerSettings.enabled, true);
});

test("theme push reports only the same legacy warnings once on comparison, fence, or ambiguous save errors", async (context) => {
  const files = themeWorkspace();
  const { lightTheme, darkTheme } = files["settings/taproot-styles.json"].settings;
  faintHeadings(lightTheme);
  lightTheme.semanticMappings.typeLabel = { source: "danger", lightness: "ink" };
  const legacy = await validateAndLintThemePair(lightTheme, darkTheme);
  assert.ok(legacy.warnings.length > 0);
  const cases = [
    { name: "comparison", revision: NEXT_PRESENTATION_REVISION, code: "theme.concurrent_modification" },
    {
      name: "fence",
      save: () => jsonResponse(violation("ExpectedRevision", "changed"), 400),
      code: "theme.concurrent_modification",
    },
    {
      name: "ambiguous",
      save: () => { throw new Error("socket hang up"); },
      code: "transport.mutation_ambiguous",
    },
  ];
  for (const { name, revision, save, code } of cases) {
    await context.test(name, async (site) => {
      const workspace = await fixture(site, files);
      const wire = api([
        { method: "GET", pattern: PRESENTATION, reply: presentationReply({ revision }) },
        ...(save === undefined ? [] : [{ method: "POST", pattern: PRESENTATION, reply: save }]),
      ]);
      const { invocation, progress } = invoke(workspace, wire, { verb: "theme push" });
      let reportCalls = 0;
      await assert.rejects(
        themePush(invocation, { loadFit: async () => { reportCalls += 1; throw new Error("unexpected report"); } }),
        (error) => error?.code === code,
      );
      assert.equal(reportCalls, 0);
      assert.deepEqual(progress.filter((line) => line.startsWith("Espalier warning: ")), legacy.warnings.map(
        (warning) => `Espalier warning: ${warning}`,
      ));
    });
  }
});

for (const [setting, code] of [
  ["codeCopyEnabled", "theme.code_copy_unsupported"],
  ["codeHighlightingEnabled", "theme.code_highlighting_unsupported"],
]) test(`theme push refuses enabling ${setting} on a managed Docs site before reading or saving settings`, async (site) => {
  const files = themeWorkspace();
  files["settings/site-publishing-preferences.json"].settings[setting] = true;
  const workspace = await fixture(site, files, { config: { authoringSurface: "docs-presentation" } });
  const wire = api([]);

  for (const dryRun of [true, false]) {
    const { invocation } = invoke(workspace, wire, { verb: "theme push", surface: "docs-presentation", dryRun });
    await assert.rejects(themePush(invocation), (error) => error.code === code);
  }
  assert.deepEqual(wire.calls, []);
});

test("theme push refuses artwork on a managed Docs site, even as a dry run, and still allows clearing it", async (site) => {
  const refused = await fixture(site, artworkWorkspace({
    artworkLibrary: ARTWORK_FILES_LIBRARY,
    cornerArtwork: { art: "ornament" },
  }), { config: { authoringSurface: "docs-presentation" } });
  const wire = api([]);
  for (const dryRun of [true, false]) {
    const { invocation } = invoke(refused, wire, { verb: "theme push", surface: "docs-presentation", dryRun });
    await assert.rejects(
      themePush(invocation),
      (error) => error.code === "theme.artwork_unsupported" && error.field === "taproot-styles.artworkLibrary",
    );
  }
  assert.deepEqual(wire.calls, []);

  for (const artworkLibrary of ["", "{}"]) {
    const cleared = await fixture(site, artworkWorkspace({ artworkLibrary, cornerArtwork: "" }), {
      config: { authoringSurface: "docs-presentation" },
    });
    const clearWire = api(artworkSiteRoutes({ artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY) }));
    const { invocation } = invoke(cleared, clearWire, { verb: "theme push", surface: "docs-presentation", dryRun: true });
    await assert.doesNotReject(themePush(invocation));
  }
});

test("reading layout rejects nondefault settings in a managed Docs workspace", async (site) => {
  const options = { authoringSurface: "docs-presentation" };
  const files = themeWorkspace();
  const style = files["settings/taproot-styles.json"].settings;
  style.readingWidth = "47.5";
  const configured = await fixture(site, files);
  await assert.rejects(
    validateThemeWorkspace(configured.workspaceDir, SITE_ID, new Set(), undefined, options),
    { code: "theme.reading_layout_unsupported", field: "taproot-styles.readingWidth" },
  );

  style.readingWidth = "";
  style.readingMediaWidth = "wide";
  const defaults = await fixture(site, files);
  await assert.doesNotReject(validateThemeWorkspace(defaults.workspaceDir, SITE_ID, new Set(), undefined, options));
});

test("offline validate refuses artwork in a Docs workspace and accepts a clear in any spelling", async (site) => {
  const docs = { authoringSurface: "docs-presentation" };
  const refused = await fixture(site, artworkWorkspace({ artworkLibrary: { ornament: ARTWORK_FILES_LIBRARY.ornament }, cornerArtwork: "" }));
  await assert.rejects(
    validateThemeWorkspace(refused.workspaceDir, SITE_ID, new Set(), undefined, { ...docs, deferArtworkReferences: true }),
    (error) => error.code === "theme.artwork_unsupported" && error.field === "taproot-styles.artworkLibrary",
  );
  for (const artworkLibrary of ["", "{}"]) {
    const cleared = await fixture(site, artworkWorkspace({ artworkLibrary, cornerArtwork: "" }));
    await assert.doesNotReject(validateThemeWorkspace(cleared.workspaceDir, SITE_ID, new Set(), undefined, docs));
  }
});

test("page layers are refused on a managed Docs site, and clearing them stays allowed", async (site) => {
  const docs = { authoringSurface: "docs-presentation" };
  const layers = { items: [{ art: "ornament", anchor: "left", width: 8 }] };
  const refused = await fixture(site, artworkWorkspace({ artworkLibrary: "", cornerArtwork: "", pageArtwork: layers }));
  await assert.rejects(
    validateThemeWorkspace(refused.workspaceDir, SITE_ID, new Set(), undefined, { ...docs, deferArtworkReferences: true }),
    (error) => error.code === "theme.artwork_unsupported" && error.field === "taproot-styles.pageArtwork",
  );
  const cleared = await fixture(site, artworkWorkspace({ artworkLibrary: "", cornerArtwork: "", pageArtwork: { items: [] } }));
  await assert.doesNotReject(validateThemeWorkspace(cleared.workspaceDir, SITE_ID, new Set(), undefined, docs));
});

test("theme push --dry-run reads the site, names the paths that differ per file, and writes nothing", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const before = {};
  for (
    const file of [
      "settings/taproot-styles.json",
      "settings/brand.json",
      "settings/site-header.json",
      "settings/site-publishing-preferences.json",
      ".taproot-site-manifest.json",
    ]
  ) {
    before[file] = await readWorkspaceText(workspace, file);
  }
  const wire = api([
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: presentationReply({
        headerSettings: { brandText: "Remote brand", showThemeToggle: true },
        footerSettings: { context: "remote-context" },
      }),
    },
  ]);

  const { invocation, progress } = invoke(workspace, wire, { verb: "theme push", dryRun: true });
  const result = await themePush(invocation);

  assert.equal(result.ok, true);
  assert.equal(result.dryRun, true);
  assert.equal(result.changed, true);
  assert.deepEqual(result.revision, {
    baseline: PRESENTATION_REVISION,
    current: PRESENTATION_REVISION,
    stale: false,
  });
  assert.deepEqual(wire.calls.map((call) => call.method), ["GET"]);
  const header = result.differences.find((entry) => entry.file === "settings/site-header.json");
  assert.ok(header.paths.includes("$.brandText"));
  // A field the workspace and the site agree on is not reported.
  assert.equal(header.paths.includes("$.showThemeToggle"), false);
  const footer = result.differences.find((entry) => entry.file === "settings/site-publishing-preferences.json");
  assert.deepEqual(footer.paths, ["$.footerSettings.context"]);
  // Only the fields the save owns are compared: the site's `allowSearch` or
  // footer prose never appears here.
  assert.ok(result.differences.every((entry) => entry.paths.every((path) => !path.includes("allowSearch"))));
  assert.ok(progress.some((line) => line.includes("Dry run: nothing was written.")));
  for (const [file, contents] of Object.entries(before)) {
    assert.equal(await readWorkspaceText(workspace, file), contents, file);
  }
});

test("theme push --dry-run warns when a saved badge destination is missing", async (site) => {
  const files = themeWorkspace();
  const resourceId = resourceIdFor(ABOUT_PAGE_ID);
  const tagDestinations = { soups: resourceId };
  files["settings/site-publishing-preferences.json"].settings.tagDestinations = tagDestinations;
  const workspace = await fixture(site, files);
  const wire = api([{
    method: "GET", pattern: PRESENTATION, reply: presentationReply({ publishing: { tagDestinations } }),
  }]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "theme push", dryRun: true });

  const result = await themePush(invocation);

  assert.deepEqual(result.tagDestinationWarnings, {
    items: [{ setting: "tagDestinations", name: "soups", resourceId }],
    count: 1,
  });
  assert.ok(progress.some((line) => /soups.*absent.*plain text/u.test(line)));
  assert.equal(wire.matching("POST", PRESENTATION).length, 0);
});

test("theme push --dry-run measures proposed recipe bar paint and focus against saved destinations", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  const publishingFile = "settings/site-publishing-preferences.json";
  const { settings: publishing } = files[publishingFile];
  const barPaint = "--esp-color-layer-3";
  const recipeMetadataDestinations = { soups: resourceIdFor(HOME_PAGE_ID) };
  Object.assign(publishing, {
    recipeTagsIcon: "info",
    recipeTagsContent: "metadata",
    recipeTagsBarBackground: barPaint,
    recipeTagsBarColor: barPaint,
    recipeMetadataDestinations,
  });
  const hasFocusRing = supportsBadgeFocusRing();
  if (hasFocusRing) {
    const { lightTheme, darkTheme } = files["settings/taproot-styles.json"].settings;
    for (const theme of [lightTheme, darkTheme]) {
      theme.componentProperties = { ...theme.componentProperties, [BADGE_FOCUS_RING]: barPaint };
    }
  }
  const workspace = await fixture(site, files);
  const validated = await runSite(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);

  // An omitted optional setting keeps the site's saved destination on push.
  delete publishing.recipeMetadataDestinations;
  await writeFile(workspacePath(workspace, publishingFile), JSON.stringify(files[publishingFile]));
  const before = await Promise.all(Object.keys(files).map(file => readFile(workspacePath(workspace, file))));
  const { exitCode, result, stderr, wire } = await runSite(workspace, ["theme", "push", "--dry-run"], [{
    method: "GET",
    pattern: PRESENTATION,
    reply: presentationReply({
      publishing: { recipeTagsIcon: "none", recipeTagsContent: "tags", recipeMetadataDestinations },
    }),
  }]);

  assert.equal(exitCode, 0, stderr);
  assert.equal(result.dryRun, true);
  const rootBarWarnings = warnings => warnings.items.filter(warning =>
    / tag-badges (recipe-tag-icon\/rest|linked-badge\/focus); 1\.00:1 < 3\.00:1\./u.test(warning));
  const warnings = rootBarWarnings(result.warnings);
  assert.deepEqual(warnings, rootBarWarnings(validated.result.warnings));
  const iconWarnings = warnings.filter(warning => warning.includes("theme.recipe_tag_icon_contrast"));
  const focusWarnings = warnings.filter(warning => warning.includes(BADGE_FOCUS_RING) && warning.includes("recipe-tag-bar"));
  for (const scheme of ["light", "dark"]) {
    assert.ok(iconWarnings.some(warning => warning.includes(`${scheme} tag-badges`)));
    assert.equal(focusWarnings.some(warning => warning.includes(`${scheme} tag-badges`)), hasFocusRing);
  }
  assert.deepEqual(writes(wire), []);
  assert.deepEqual(await Promise.all(Object.keys(files).map(file => readFile(workspacePath(workspace, file)))), before);
});

test("theme push round-trips recipe bar choices and metadata destination without a matching site tag", async (site) => {
  const resourceId = resourceIdFor(ABOUT_PAGE_ID);
  const files = themeWorkspace({ manifest: { pages: [trackedAboutEntry()] } });
  const publishingFile = "settings/site-publishing-preferences.json";
  const options = {
    recipeTagsContent: "both",
    recipeTagsBarBackground: "--esp-color-layer-2",
    recipeTagsBarBorderColor: "#876",
    recipeTagsBarColor: "oklch(0.4 0.12 20)",
  };
  Object.assign(files[publishingFile].settings, options, { recipeMetadataDestinations: { "Weeknight Soup": resourceId } });
  const workspace = await fixture(site, files);
  const savedDestinations = { "weeknight-soup": resourceId };
  const routes = [
    { method: "GET", pattern: PRESENTATION, reply: { ...presentationReply(), tagDestinationCatalog: { authoredTagSlugs: [] } } },
    { method: "POST", pattern: PRESENTATION, reply: call => ({
      applied: true,
      presentation: presentationReply({
        revision: NEXT_PRESENTATION_REVISION,
        publishing: { ...options, recipeMetadataDestinations: savedDestinations },
        footerSettings: { context: call.body.footerContext },
      }),
    }) },
  ];
  const dry = await runSite(workspace, ["theme", "push", "--dry-run"], routes);
  assert.equal(dry.exitCode, 0, dry.stderr);
  assert.equal(dry.result.dryRun, true);
  assert.equal(dry.wire.matching("POST", PRESENTATION).length, 0);

  const applied = await runSite(workspace, ["theme", "push"], routes);
  assert.equal(applied.exitCode, 0, applied.stderr);
  assert.equal(applied.result.applied, true);
  const sent = Object.fromEntries(applied.wire.matching("POST", PRESENTATION)[0].body.settings
    .filter(({ setting }) => setting.startsWith("recipe")).map(({ setting, value }) => [setting, value]));
  for (const [key, value] of Object.entries(options)) assert.equal(sent[key], value, key);
  assert.deepEqual(JSON.parse(sent.recipeMetadataDestinations), savedDestinations);
  assert.deepEqual((await readWorkspaceJson(workspace, publishingFile)).settings.recipeMetadataDestinations, savedDestinations);
  assert.deepEqual((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation.recipeMetadataDestinations,
    savedDestinations);
});

test("theme push --dry-run accepts supported component properties in both schemes", async (site) => {
  const files = themeWorkspace();
  const style = files["settings/taproot-styles.json"].settings;
  for (const theme of [style.lightTheme, style.darkTheme]) {
    theme.anchors = { ...theme.anchors, sage: "#58796b" };
    theme.componentProperties = {
      "--esp-breadcrumb-separator-color": "--esp-color-border",
      "--esp-breadcrumb-separator-size": "0.75rem",
      "--esp-header-brand-logo-max-width": "20rem",
      "--esp-blockquote-bar-color": { source: "analogous-left", lightness: "border" },
      "--esp-heading-1-color": "--esp-color-text",
      "--esp-heading-2-color": { source: "anchor:sage", lightness: "muted" },
      // Espalier 7.8.0 makes these settable (TR01425); 7.7.0 refused the footer heading color as a public token.
      "--esp-footer-heading-color": "--esp-color-text",
      "--esp-button-outline-background": "--esp-color-layer-1",
    };
    theme.contexts.feature.componentProperties = { "--esp-footer-link-underline-offset": "0.25em" };
  }
  const workspace = await fixture(site, files);
  const { exitCode, result, stderr, wire } = await runSite(workspace, ["theme", "push", "--dry-run"], [
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
  ]);

  assert.equal(exitCode, 0, stderr);
  assert.equal(result.ok, true);
  assert.equal(result.dryRun, true);
  assert.equal(wire.matching("GET", PRESENTATION).length, 1);
  assert.deepEqual(writes(wire), []);
});

test("validate and theme push --dry-run lint a root breadcrumb pair only where a context authors it (ESP0290)", async (site) => {
  const files = breadcrumbFrameWorkspace();
  const { lightTheme } = files["settings/taproot-styles.json"].settings;
  // The fixture only proves the fix if frame inherits the pair: it sets no property or color source of its own.
  assert.deepEqual(lightTheme.contexts.frame, {});
  assert.equal(lightTheme.componentProperties["--esp-breadcrumb-background"], "--esp-color-layer-4");
  const workspace = await fixture(site, files);
  const validated = await runSite(workspace, ["validate"]);
  const dryRun = await runSite(workspace, ["theme", "push", "--dry-run"], [
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
  ]);

  for (const { exitCode, result, stderr } of [validated, dryRun]) {
    assert.equal(exitCode, 0, stderr);
    const breadcrumbLints = result.warnings.items.filter((warning) =>
      warning.includes("fit lint apca-target-unmet") && warning.includes("--esp-breadcrumb-"));
    // The root authors the pair, so it is still reported there; the frame context only inherits it.
    assert.ok(breadcrumbLints.some((warning) => warning.startsWith("light: fit lint")), "the root breadcrumb pair is linted");
    // A context that authors its own ground (feature sets a canvas) keeps its lint.
    assert.ok(breadcrumbLints.some((warning) => warning.includes("contexts.feature")), "feature keeps its own lint");
    assert.deepEqual(breadcrumbLints.filter((warning) => warning.includes("contexts.frame")), []);
  }
});

test("validate and theme resolve accept the header controls example help shows (ESP0289)", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  const { lightTheme, darkTheme } = files["settings/taproot-styles.json"].settings;
  for (const theme of [lightTheme, darkTheme]) theme.componentProperties = { ...HEADER_CONTROLS_EXAMPLE };
  const workspace = await fixture(site, files);

  const validated = await runSite(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  const resolved = await runSite(workspace, ["theme", "resolve", "--json"]);
  assert.equal(resolved.exitCode, 0, resolved.stderr);
  for (const name of Object.keys(HEADER_CONTROLS_EXAMPLE)) {
    assert.ok(JSON.stringify(resolved.result).includes(name), `theme resolve reports ${name}`);
  }
});

for (const { name, fields, named, unnamed, recommended } of SINGLE_FACE_WEIGHT_CASES) {
  test(`validate and theme push refuse ${name}, and pass at the weight the message gives`, async (site) => {
    const workspace = await fixture(site, fontWeightWorkspace(fields));
    for (const arguments_ of [["validate"], ["theme", "push"]]) {
      const { exitCode, result, stderr, wire } = await runSite(workspace, arguments_, arguments_[0] === "theme" ? [] : undefined);
      assert.equal(exitCode, 1, arguments_.join(" "));
      assert.equal(result.error.code, "theme.font_weight_unavailable");
      assert.equal(result.error.field, `lightTheme.${named[0]}`);
      // The message is the human line on stderr; the JSON error carries the code and the field.
      for (const field of named) {
        assert.ok(stderr.includes(`Set ${field} to ${recommended}.`), stderr);
      }
      for (const field of unnamed) assert.ok(!stderr.includes(field), `${field}: ${stderr}`);
      assert.match(stderr, /700 for headings, brand and menu and 400 for body and monospace/u);
      if (wire !== undefined) assert.equal(wire.calls.length, 0);
    }
  });
}

test("validate and theme push --dry-run accept Young Serif headings once their weights are normal", async (site) => {
  const files = fontWeightWorkspace({ ...YOUNG_SERIF_HEADINGS, fontWeightHeadings: "normal", fontWeightBrand: "normal" });
  const workspace = await fixture(site, files);
  const validated = await runSite(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  const dryRun = await runSite(workspace, ["theme", "push", "--dry-run"], [
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
  ]);
  assert.equal(dryRun.exitCode, 0, dryRun.stderr);
});

test("validate and theme push --dry-run accept a card layout and image shape, and a bad one names the field and its choices (TR01483)", async (site) => {
  const publishing = "settings/site-publishing-preferences.json";
  const workspaceWith = async (values) => {
    const files = wholeWorkspace({ uploaded: true });
    Object.assign(files[publishing].settings, values);
    return fixture(site, files);
  };
  const valid = await workspaceWith({ listingCardLayout: "below", listingCardImageShape: "arch" });
  assert.equal((await runSite(valid, ["validate"])).exitCode, 0);
  const dryRun = await runSite(valid, ["theme", "push", "--dry-run"], [
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
  ]);
  assert.equal(dryRun.exitCode, 0, dryRun.stderr);
  const paths = dryRun.result.differences.find(difference => difference.file === publishing).paths;
  assert.ok(paths.includes("$.listingCardLayout") && paths.includes("$.listingCardImageShape"), JSON.stringify(paths));

  // An explicit empty string is the default, written as that default.
  const empty = await workspaceWith({ listingCardLayout: "", listingCardImageShape: "" });
  assert.equal((await runSite(empty, ["validate"])).exitCode, 0);

  for (
    const [field, value, choices] of [
      ["listingCardLayout", "grid", ["overlay", "below"]],
      ["listingCardImageShape", "round", ["theme", "square", "arch"]],
    ]
  ) {
    const bad = await workspaceWith({ [field]: value });
    for (const arguments_ of [["validate"], ["theme", "push"]]) {
      const { exitCode, result, stderr } = await runSite(bad, arguments_, arguments_[0] === "theme" ? [] : undefined);
      assert.equal(exitCode, 1, arguments_.join(" "));
      assert.equal(result.error.code, "theme.setting_invalid");
      assert.equal(result.error.field, `site-publishing-preferences.${field}`);
      for (const choice of choices) assert.ok(stderr.includes(choice), `${choice}: ${stderr}`);
    }
  }
});

test("theme push accepts a background-only badge property with page badges enabled", async site => {
  const files = themeWorkspace();
  const { lightTheme } = files["settings/taproot-styles.json"].settings;
  lightTheme.anchors = { ...lightTheme.anchors, charcoal: "oklch(0.16 0 0)" };
  lightTheme.tones = { ...lightTheme.tones, ground: 0.16 };
  lightTheme.componentProperties = {
    "--esp-badge-background": { source: "anchor:charcoal", lightness: "tone:ground" },
  };
  files["settings/site-publishing-preferences.json"].settings.pageTagBadges = "page";
  const workspace = await fixture(site, files);
  const { exitCode, result, stderr, wire } = await runSite(workspace, ["theme", "push"], [
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: call => presentationSaveReply(call) },
  ]);

  assert.equal(exitCode, 0, stderr);
  assert.equal(result.applied, true);
  const settings = wire.matching("POST", PRESENTATION)[0].body.settings;
  const tagSetting = settings.find(({ setting }) => setting === "pageTagBadges");
  assert.equal(tagSetting?.value, "page");
  const saved = parseTheme(settings.find(({ setting }) => setting === "lightTheme").value);
  assert.deepEqual(saved.componentProperties["--esp-badge-background"], lightTheme.componentProperties["--esp-badge-background"]);
});

test("theme push refuses a footer underline offset outside its context range", async (site) => {
  const files = themeWorkspace();
  const { lightTheme } = files["settings/taproot-styles.json"].settings;
  lightTheme.contexts.feature.componentProperties = { "--esp-footer-link-underline-offset": "0.6em" };
  const workspace = await fixture(site, files);
  const { exitCode, result, wire } = await runSite(workspace, ["theme", "push"], []);
  assert.equal(exitCode, 1);
  assert.equal(result.error.code, "theme.validation_failed");
  assert.equal(result.error.field, "lightTheme.contexts.feature.componentProperties.--esp-footer-link-underline-offset");
  assert.equal(wire.calls.length, 0);
});

test("validate and theme push --dry-run refuse unknown settings without dropping pulled fields", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  const stylesFile = "settings/taproot-styles.json";
  const publishingFile = "settings/site-publishing-preferences.json";
  const styles = files[stylesFile].settings;
  const publishing = files[publishingFile].settings;
  styles.lightLogoUrl = "https://example.test/logo.svg";
  publishing.timeZone = "UTC";
  const workspace = await fixture(site, files);
  const accepted = await cliRun(workspace, ["validate"]);
  assert.equal(accepted.exitCode, 0, accepted.stderr);

  Object.assign(styles, { breadcrumbSeperator: "slash", headingH2SpaceBefor: "2rem", bogus: true });
  Object.assign(files["settings/brand.json"].settings, { faviconID: "icon" });
  Object.assign(files["settings/site-header.json"].settings, { logoAlt: "Taproot home", showBrandText: true });
  Object.assign(publishing, { pageTagBadge: "page", tagDestination: {}, bogus: true });
  for (const file of ["settings/brand.json", "settings/site-header.json"]) {
    await writeFile(workspacePath(workspace, file), JSON.stringify(files[file]));
  }
  await writeFile(workspacePath(workspace, stylesFile), JSON.stringify(files[stylesFile]));
  await writeFile(workspacePath(workspace, publishingFile), JSON.stringify(files[publishingFile]));

  const expected = [
    ["taproot-styles.breadcrumbSeperator", "breadcrumbSeparator"],
    ["taproot-styles.headingH2SpaceBefor", "headingH2SpaceBefore"],
    ["taproot-styles.bogus", "help appearance"],
    ["brand.faviconID", "faviconId"],
    ["site-header.logoAlt", "logoAlt"],
    ["site-header.showBrandText", "showBrandText"],
    ["site-publishing-preferences.pageTagBadge", "pageTagBadges"],
    ["site-publishing-preferences.tagDestination", "tagDestinations"],
    ["site-publishing-preferences.bogus", "help settings"],
  ];
  const offline = await cliRun(workspace, ["validate"]);
  const dryRun = await runSite(workspace, ["theme", "push", "--dry-run"], []);
  assert.equal(dryRun.wire.calls.length, 0);
  for (const { exitCode, result } of [offline, dryRun]) {
    assert.equal(exitCode, 1);
    assert.equal(result.error.code, "theme.setting_unknown");
    assert.deepEqual(result.error.alternatives, ["breadcrumbSeparator"]);
    assert.deepEqual(result.error.problems.map(({ field }) => field), expected.map(([field]) => field));
    for (const [index, [, hint]] of expected.entries()) {
      assert.ok(result.error.problems[index].message.includes(hint));
    }
  }
});

test("validate and both theme push modes list every refused property after the ordinary errors", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  refuseSeveralThemeProblems(files);
  const workspace = await fixture(site, files);
  const offline = await cliRun(workspace, ["validate"]);
  const dryRun = await runSite(workspace, ["theme", "push", "--dry-run"], []);
  const live = await runSite(workspace, ["theme", "push"], []);
  for (const { exitCode, result } of [offline, dryRun, live]) {
    assert.equal(exitCode, 1);
    assert.equal(result.error.code, "theme.validation_failed");
    assert.equal(result.error.problemCount, 4);
    const { problems } = result.error;
    assert.deepEqual(problems.map(({ code }) => code), Array(4).fill("theme.validation_failed"));
    assert.equal(problems[0].field, "contexts.feature.canvas");
    assert.ok(problems.slice(1).every(({ field, message }) => field.startsWith("lightTheme.componentProperties.--esp-") && message.length > 0));
    assert.equal(result.error.field, problems[0].field);
    assert.equal(result.error.problemsTruncated, undefined);
  }
});

test("an oversized refusal list is cut to a counted, explicitly truncated prefix", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  refuseSeveralThemeProblems(files, 700);
  const workspace = await fixture(site, files);
  const offline = await cliRun(workspace, ["validate"]);
  const dryRun = await runSite(workspace, ["theme", "push", "--dry-run"], []);
  for (const { exitCode, result, stdout } of [offline, dryRun]) {
    assert.equal(exitCode, 1);
    assert.equal(result.error.problemCount, 702);
    assert.equal(result.error.problemsTruncated, true);
    assert.ok(result.error.problems.length < 702);
    assert.ok(Buffer.byteLength(JSON.stringify(result.error.problems), "utf8") <= 40 * 1024);
    assert.ok(Buffer.byteLength(stdout ?? JSON.stringify(result), "utf8") <= LIMITS.githubOutputBytes);
    assert.equal(result.error.problems[0].field, "contexts.feature.canvas");
  }
});

test("theme push --dry-run reports unknown component properties and root fields", async (context) => {
  for (const [key, value, code, field, nearest] of [
    [
      "componentProperties",
      { "--esp-breadcrumb-seperator-color": "--esp-color-border", "--esp-header-brand-logo-max-width": "20rem" },
      "theme.validation_failed",
      "lightTheme.componentProperties.--esp-breadcrumb-seperator-color",
      "--esp-breadcrumb-separator-color",
    ],
    [
      "componentProperties",
      { "--esp-breadcrumb-separator-size": "3rem" },
      "theme.validation_failed",
      "lightTheme.componentProperties.--esp-breadcrumb-separator-size",
      undefined,
    ],
    [
      "componentProperties",
      { "--esp-blockquote-background": "--esp-color-layer-2" },
      "theme.validation_failed",
      "lightTheme.componentProperties.--esp-blockquote-background",
      undefined,
    ],
    [
      // An elevation takes a level, never raw CSS (TR01414).
      "componentProperties",
      { "--esp-button-shadow": "0 0 4px red" },
      "theme.validation_failed",
      "lightTheme.componentProperties.--esp-button-shadow",
      undefined,
    ],
    [
      "cssCustomProperties", {}, "theme.field_unknown", "lightTheme.cssCustomProperties", undefined,
    ],
  ]) {
    await context.test(key, async (site) => {
      const files = themeWorkspace();
      const style = files["settings/taproot-styles.json"].settings;
      style.lightTheme[key] = value;
      style.darkTheme[key] = value;
      const workspace = await fixture(site, files);
      const { exitCode, result, stderr, wire } = await runSite(workspace, ["theme", "push", "--dry-run"], []);

      assert.equal(exitCode, 1);
      assert.equal(result.ok, false);
      assert.equal(result.error.code, code);
      assert.equal(result.error.field, field);
      if (nearest) {
        assert.deepEqual(result.error.alternatives, [nearest]);
        assert.ok(stderr.includes(nearest));
      } else {
        assert.equal(result.error.alternatives, undefined);
      }
      assert.equal(wire.calls.length, 0);
    });
  }
});

test("theme push --dry-run accepts Espalier 7.6.0's shadow, button and prose properties (TR01414, TR01415)", async (site) => {
  const files = themeWorkspace();
  const style = files["settings/taproot-styles.json"].settings;
  const properties = {
    "--esp-shadow-1-geometry": "2px 2px 0",
    "--esp-shadow-2-geometry": "4px 4px 0",
    "--esp-button-shadow": "2",
    "--esp-button-border-width": "0.125rem",
    "--esp-button-press-offset": "0.125rem",
    "--esp-ordered-list-marker-style": "decimal-leading-zero",
    "--esp-code-border-style": "solid",
  };
  style.lightTheme.componentProperties = { ...properties };
  style.darkTheme.componentProperties = { ...properties };
  const workspace = await fixture(site, files);
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const result = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  assert.equal(result.ok, true);
});

test("theme push --dry-run reports a baseline the site has moved past as stale", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ revision: NEXT_PRESENTATION_REVISION }) },
  ]);

  const result = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);

  assert.equal(result.ok, true);
  assert.equal(result.revision.stale, true);
  assert.equal(result.revision.current, NEXT_PRESENTATION_REVISION);
  assert.equal(wire.matching("POST", PRESENTATION).length, 0);
});

test("theme push refuses before any write when the site's presentation moved since the pull", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const manifestBefore = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
  const wire = api([
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: presentationReply({
        revision: NEXT_PRESENTATION_REVISION,
        headerSettings: { brandText: "Changed in the app" },
      }),
    },
  ]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "theme.concurrent_modification"
      && error?.field === "revision"
      && error?.message.includes("'taproot-site pull'")
      && error?.differences.some((path) => path === "settings/site-header.json:$.brandText"),
  );
  assert.equal(wire.matching("POST", PRESENTATION).length, 0);
  assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), manifestBefore);
});

test("theme push refuses a workspace whose manifest records no presentation baseline", async (site) => {
  const files = themeWorkspace();
  delete files[".taproot-site-manifest.json"].presentation;
  const workspace = await fixture(site, files);
  const wire = api([]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "theme.pull_required"
      && error?.field === "presentation.revision"
      && error?.message.includes("'taproot-site pull'"),
  );
  assert.equal(wire.calls.length, 0);
});

test("theme push refuses truthfully against a Taproot without the atomic save instead of writing sequentially", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: () => jsonResponse({ code: 5, message: "not found" }, 404) },
    { method: "GET", pattern: SETTINGS, reply: { sitePublishingPreferences: { footerSettings: {} } } },
    { method: "POST", pattern: FOOTER_SETTINGS, reply: { footerSettings: {} } },
    { method: "POST", pattern: SETTING, reply: {} },
  ]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "theme.server_unsupported"
      && error?.field === "presentation"
      && error?.message.includes("does not fall back"),
  );
  assert.equal(wire.calls.filter((call) => call.method === "POST").length, 0);
});

test("theme push maps the site's stale-baseline refusal to pull-and-reconcile guidance without local writes", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const beforeSettings = await readWorkspaceText(workspace, "settings/site-publishing-preferences.json");
  const beforeManifest = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: () => jsonResponse(violation("ExpectedRevision", "changed after it was read"), 400),
    },
  ]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "theme.concurrent_modification"
      && error?.field === "revision"
      && /pull.*re-apply/su.test(error.message),
  );
  assert.equal(wire.matching("POST", PRESENTATION).length, 1);
  assert.equal(await readWorkspaceText(workspace, "settings/site-publishing-preferences.json"), beforeSettings);
  assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), beforeManifest);
});

test("theme push --dry-run refuses removing a context still used by either surface", async context => {
  for (const surface of ["header", "footer"]) {
    await context.test(surface, async site => {
      const files = themeWorkspace({
        header: { context: surface === "header" ? "feature" : "" },
        footerSettings: { context: surface === "footer" ? "feature" : "" },
      });
      for (const scheme of ["light", "dark"]) {
        files["settings/taproot-styles.json"].settings[`${scheme}Theme`].contexts = {};
      }
      const workspace = await fixture(site, files);
      const wire = api([{
        method: "GET",
        pattern: PRESENTATION,
        reply: presentationReply({
          headerSettings: { context: surface === "header" ? "feature" : "" },
          footerSettings: { context: surface === "footer" ? "feature" : "" },
          styleSettings: {
            lightTheme: encodeTheme(agentTheme(DEFAULT_SITE_THEME.light.theme)),
            darkTheme: encodeTheme(agentTheme(DEFAULT_SITE_THEME.dark.theme)),
          },
        }),
      }]);
      await assert.rejects(
        themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation),
        error =>
          error?.code === "theme.context_in_use"
          && error?.field === (surface === "header" ? "site-header.context" : "footerSettings.context"),
      );
      assert.deepEqual(writes(wire), []);
    });
  }
});

test("theme push --dry-run guards a context the place review surfaces use, and an omitted field keeps the stored one (TR01473)", async context => {
  for (const name of ["placeCardContext", "placeVerdictContext", "saveButtonContext"]) {
    for (const [mode, refused] of [["names the dropped context", true], ["omits the field and the site still holds it", true], ["clears it explicitly", false]]) {
      await context.test(`${name} ${mode}`, async site => {
        const files = themeWorkspace({ header: { context: "" }, footerSettings: { context: "" } });
        for (const scheme of ["light", "dark"]) files["settings/taproot-styles.json"].settings[`${scheme}Theme`].contexts = {};
        const settings = files["settings/site-publishing-preferences.json"].settings;
        if (mode === "names the dropped context") settings[name] = "feature";
        if (mode === "clears it explicitly") settings[name] = "";
        const workspace = await fixture(site, files);
        const wire = api([{
          method: "GET",
          pattern: PRESENTATION,
          reply: presentationReply({
            footerSettings: { context: "" },
            publishing: { [name]: "feature" },
            styleSettings: {
              lightTheme: encodeTheme(agentTheme(DEFAULT_SITE_THEME.light.theme)),
              darkTheme: encodeTheme(agentTheme(DEFAULT_SITE_THEME.dark.theme)),
            },
          }),
        }]);
        const run = themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
        if (refused) {
          await assert.rejects(run, error => error?.code === "theme.context_in_use" && error?.field === `site-publishing-preferences.${name}`);
        } else {
          await run;
        }
        assert.deepEqual(writes(wire), []);
      });
    }
  }
});

test("theme push --dry-run refuses dropping a context a folder source in the workspace still names as its card colors (TR01474)", async context => {
  const folder = { pageId: FOLDER_PAGE_ID, path: "recipes", file: "pages/recipes.pm.json", templateType: "TEMPLATE_TYPE_GENERATED", generated: { kind: "GENERATED_PAGE_KIND_FOLDER_INDEX" } };
  const source = (cardContext) => ({
    template: "generated",
    data: { kind: "GENERATED_PAGE_KIND_FOLDER_INDEX", customTitle: "", breadcrumbTitle: "", customDescription: "", cardContext },
  });
  for (const [name, cardContext, refused] of [["names the dropped context", "feature", true], ["names none", "", false]]) {
    await context.test(name, async site => {
      const files = themeWorkspace({ header: { context: "" }, footerSettings: { context: "" }, manifest: { pages: manifestFixture([folder]).pages } });
      for (const scheme of ["light", "dark"]) {
        files["settings/taproot-styles.json"].settings[`${scheme}Theme`].contexts = {};
      }
      files["pages/recipes.pm.json"] = source(cardContext);
      const workspace = await fixture(site, files);
      const wire = api([{
        method: "GET",
        pattern: PRESENTATION,
        reply: presentationReply({
          headerSettings: { context: "" },
          footerSettings: { context: "" },
          styleSettings: {
            lightTheme: encodeTheme(agentTheme(DEFAULT_SITE_THEME.light.theme)),
            darkTheme: encodeTheme(agentTheme(DEFAULT_SITE_THEME.dark.theme)),
          },
        }),
      }]);
      const push = themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
      if (refused) {
        await assert.rejects(
          push,
          error => error?.code === "theme.context_in_use" && error.field === "pages/recipes.pm.json"
            && error.message.includes("'recipes'") && error.message.includes("--card-context"),
        );
      } else {
        await push;
      }
      assert.deepEqual(writes(wire), []);
    });
  }
});

test("theme push --dry-run keeps the site's listing card context when the workspace omits it, and clears it for an empty string", async context => {
  for (const omitted of [true, false]) {
    await context.test(omitted ? "omitted" : "empty", async site => {
      const files = themeWorkspace({ header: { context: "" }, footerSettings: { context: "" } });
      for (const scheme of ["light", "dark"]) {
        files["settings/taproot-styles.json"].settings[`${scheme}Theme`].contexts = {};
      }
      const publishing = files["settings/site-publishing-preferences.json"].settings;
      if (omitted) delete publishing.listingCardContext;
      else publishing.listingCardContext = "";
      const workspace = await fixture(site, files);
      const wire = api([{
        method: "GET",
        pattern: PRESENTATION,
        reply: presentationReply({
          publishing: { listingCardContext: "feature" },
          styleSettings: {
            lightTheme: encodeTheme(agentTheme(DEFAULT_SITE_THEME.light.theme)),
            darkTheme: encodeTheme(agentTheme(DEFAULT_SITE_THEME.dark.theme)),
          },
        }),
      }]);
      const push = themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
      if (omitted) {
        await assert.rejects(
          push,
          error =>
            error?.code === "theme.context_in_use"
            && error?.field === "site-publishing-preferences.listingCardContext",
        );
      } else {
        await push;
      }
      assert.deepEqual(writes(wire), []);
    });
  }
});

test("theme push accepts an already-current answer as success and refreshes the baseline", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => presentationSaveReply(call, { applied: false, revision: PRESENTATION_REVISION }),
    },
  ]);

  const { invocation, progress } = invoke(workspace, wire, { verb: "theme push" });
  const result = await themePush(invocation);

  assert.equal(result.ok, true);
  assert.equal(result.applied, false);
  assert.equal(result.revision, PRESENTATION_REVISION);
  assert.ok(progress.some((line) => line.includes("already held this presentation")));
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.presentation.revision, PRESENTATION_REVISION);
});

test("theme push replays a save whose response was lost and takes the already-current answer", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  let attempts = 0;
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => {
        attempts += 1;
        // The first attempt committed on the server and the reply never
        // arrived; the second finds the site already at the new revision.
        if (attempts === 1) throw new Error("connection reset after the save committed");
        return presentationSaveReply(call, { applied: false });
      },
    },
  ]);

  const result = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  assert.equal(result.ok, true);
  assert.equal(result.applied, false);
  assert.equal(result.revision, NEXT_PRESENTATION_REVISION);
  assert.equal(wire.matching("POST", PRESENTATION).length, 2);
  const [first, second] = wire.matching("POST", PRESENTATION);
  assert.deepEqual(first.body, second.body);
  assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation.revision, NEXT_PRESENTATION_REVISION);
});

test("theme push records the save as pending before sending it and clears the record on an answer", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  let pendingDuringSave;
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: async (call) => {
        pendingDuringSave = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation.pending;
        return presentationSaveReply(call);
      },
    },
  ]);

  const result = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  assert.equal(result.ok, true);
  // Written before the request: the baseline it was sent under, the change
  // set's identity, and when.
  assert.equal(pendingDuringSave.expectedRevision, PRESENTATION_REVISION);
  assert.match(pendingDuringSave.changeSetHash, /^[0-9a-f]{64}$/u);
  assertTimeCloseTo(Date.parse(pendingDuringSave.startedAt), 1_700_000_000_000);
  assert.deepEqual(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation,
    { revision: NEXT_PRESENTATION_REVISION },
  );
});

test("theme push replays a pending save of the same change set under its original baseline after the site moved past it", async (site) => {
  // The earlier run's save committed on the server and its response never
  // arrived (the transport's retries were exhausted too), so the site is at
  // the next revision and the workspace still records the baseline the save
  // was sent under. The pending record proves the moved revision is that
  // save's own, not a concurrent edit.
  const workspace = await fixture(site, themeWorkspace());
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ revision: NEXT_PRESENTATION_REVISION }) },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => {
        assert.equal(call.body.expectedRevision, PRESENTATION_REVISION);
        return presentationSaveReply(call, { applied: false, revision: NEXT_PRESENTATION_REVISION });
      },
    },
  ]);
  const first = invoke(workspace, wire, { verb: "theme push" });
  // Stand in for the earlier run: the record it wrote before its request.
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const lostWire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: () => { throw new Error("socket hang up"); } },
  ]);
  await assert.rejects(
    themePush(invoke(workspace, lostWire, { verb: "theme push" }).invocation),
    (error) => error?.code === "transport.mutation_ambiguous",
  );
  const pending = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation.pending;
  assert.equal(pending.expectedRevision, PRESENTATION_REVISION);
  assert.equal(manifest.presentation.pending, undefined);

  const { invocation, progress } = first;
  const result = await themePush(invocation);

  assert.equal(result.ok, true);
  assert.equal(result.applied, false);
  assert.equal(result.revision, NEXT_PRESENTATION_REVISION);
  assert.ok(progress.some((line) => line.includes("Replaying the presentation save")));
  assert.deepEqual(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation,
    { revision: NEXT_PRESENTATION_REVISION },
  );
});

test("theme push --dry-run reports a replayable pending save instead of a stale baseline", async (site) => {
  const files = themeWorkspace();
  const workspace = await fixture(site, files);
  const lostWire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: () => { throw new Error("socket hang up"); } },
  ]);
  await assert.rejects(themePush(invoke(workspace, lostWire, { verb: "theme push" }).invocation));
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ revision: NEXT_PRESENTATION_REVISION }) },
  ]);

  const { invocation, progress } = invoke(workspace, wire, { verb: "theme push", dryRun: true });
  const result = await themePush(invocation);

  assert.equal(result.revision.stale, true);
  assert.deepEqual(Object.keys(result.pendingSave).sort(), ["sameChangeSet", "startedAt"]);
  assert.equal(result.pendingSave.sameChangeSet, true);
  assertTimeCloseTo(Date.parse(result.pendingSave.startedAt), 1_700_000_000_000);
  assert.ok(progress.some((line) => line.includes("would replay it")));
  assert.equal(wire.matching("POST", PRESENTATION).length, 0);
});

test("theme push refuses a stale baseline when the pending save carried a different change set", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const lostWire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: () => { throw new Error("socket hang up"); } },
  ]);
  await assert.rejects(themePush(invoke(workspace, lostWire, { verb: "theme push" }).invocation));
  // The author edits again before retrying: the pending record no longer
  // describes what is about to be sent, so it proves nothing about the site.
  const header = await readWorkspaceJson(workspace, "settings/site-header.json");
  header.settings.brandText = "Edited after the lost save";
  await writeFile(workspacePath(workspace, "settings/site-header.json"), `${JSON.stringify(header, undefined, 2)}\n`);
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ revision: NEXT_PRESENTATION_REVISION }) },
  ]);

  const { invocation, progress } = invoke(workspace, wire, { verb: "theme push" });
  await assert.rejects(themePush(invocation), (error) => error?.code === "theme.concurrent_modification");

  assert.equal(wire.matching("POST", PRESENTATION).length, 0);
  assert.ok(progress.some((line) => line.includes("different change set")));
});

test("theme push drops the pending record after an authoritative refusal", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: () => jsonResponse(violation("ExpectedRevision", "changed"), 400),
    },
  ]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) => error?.code === "theme.concurrent_modification",
  );

  assert.deepEqual(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation,
    { revision: PRESENTATION_REVISION },
  );
});

test("theme push keeps the pending record when the save errs after it may have committed, and replays it", async (site) => {
  // The server commits the presentation before deriving favicon renditions;
  // an error from that derivation arrives as an ordinary response, so the
  // transport does not call it ambiguous — but the revision has moved.
  const workspace = await fixture(site, themeWorkspace());
  let saves = 0;
  const wire = api([
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: () => presentationReply({ revision: saves === 0 ? PRESENTATION_REVISION : NEXT_PRESENTATION_REVISION }),
    },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => {
        saves += 1;
        if (saves === 1) return jsonResponse({ code: 9, message: "favicon renditions failed" }, 400);
        assert.equal(call.body.expectedRevision, PRESENTATION_REVISION);
        return presentationSaveReply(call, { applied: false, revision: NEXT_PRESENTATION_REVISION });
      },
    },
  ]);

  const first = invoke(workspace, wire, { verb: "theme push" });
  await assert.rejects(themePush(first.invocation), (error) => error?.httpStatus === 400);
  assert.ok(first.progress.some((line) => line.includes("stays recorded as pending")));
  const pending = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation.pending;
  assert.equal(pending.expectedRevision, PRESENTATION_REVISION);

  const result = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  assert.equal(result.ok, true);
  assert.equal(result.applied, false);
  assert.deepEqual(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation,
    { revision: NEXT_PRESENTATION_REVISION },
  );
});

test("theme push refuses a workspace still carrying a retired top-level scalar font", async (site) => {
  // TR00728: a workspace pulled before the change can still carry fontBrand at
  // the top level of taproot-styles.json. There is no compatibility read path
  // (the ADR forbids one), so push must refuse rather than silently discard
  // the authored value.
  const workspace = await fixture(site, themeWorkspace({ style: { fontBrand: "Georgia, serif" } }));
  const wire = api([]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "appearance.retired_scalar"
      && error?.field === "taproot-styles.fontBrand",
  );
  assert.equal(wire.calls.length, 0);
});

test("theme push succeeds when the same fonts live only inside the per-scheme themes", async (site) => {
  // The default fixture's themes already carry fontBrand/fontMenu (and their
  // weights) inside lightTheme/darkTheme with nothing at the top level of
  // taproot-styles.json, so the retired-scalar refusal above must not
  // misfire on the normal, current-shape workspace.
  const workspace = await fixture(site, themeWorkspace());
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
  ]);

  const result = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  assert.equal(result.ok, true);
});

test("theme push dry run rejects removing the CTA retained by saved article-end settings", async (site) => {
  const workspace = await fixture(site, { ...themeWorkspace(), "settings/reusable-blocks.json": { blocks: [] } });
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: {
    ...presentationReply(),
    reusableBlockDefinitions: { blocks: [{ key: "welcome", name: "Welcome", cta: { data: { heading: "Welcome" } } }] },
    articleEnd: { defaultCtaKey: "welcome", rules: [] },
  } }]);

  await assert.rejects(themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation),
    (error) => error.code === "theme.article_end_invalid" && error.field === "settings/article-end.json:/defaultCtaKey");
  assert.equal(wire.calls.length, 1);
});

test("theme push pins a saved article-end rule before another tag can reuse its slug", async (site) => {
  const file = "settings/article-end.json";
  const rule = { template: "article", ctaKey: "welcome", tag: "garden" };
  const originalTag = { id: "09ce5a21-b91e-4b15-afc4-f0c9ebe2a599", name: "Garden", slug: "garden" };
  const workspace = await fixture(site, { ...themeWorkspace(), [file]: { rules: [rule] } });
  const definitions = { blocks: [{ key: "welcome", name: "Welcome", cta: { data: { heading: "Welcome" } } }] };
  let current = {
    ...presentationReply(), reusableBlockDefinitions: definitions,
    articleEnd: { rules: [] }, tagDestinationCatalog: { authoredTags: [originalTag] },
  };
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: () => current },
    { method: "POST", pattern: STRUCTURED_PRESENTATION, reply: async (call) => {
      await writeFile(workspacePath(workspace, file), JSON.stringify({ defaultCtaKey: "welcome", rules: [rule] }));
      const saved = presentationSaveReply(call);
      current = { ...current, ...saved.presentation, articleEnd: call.body.articleEnd };
      return { ...saved, presentation: current };
    } },
  ]);
  const run = () => themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  assert.equal((await run()).ok, true);
  assert.deepEqual(await readWorkspaceJson(workspace, file), {
    defaultCtaKey: "welcome", rules: [{ ...rule, tagId: originalTag.id }],
  });
  current.tagDestinationCatalog.authoredTags = [
    { ...originalTag, slug: "raised-beds" },
    { id: "12fb3c09-c7f4-48d5-b5c8-ec24bf8f96c9", name: "New garden", slug: "garden" },
  ];

  await assert.rejects(run(), (error) =>
    error.code === "theme.article_end_invalid" && error.field === "settings/article-end.json:/rules/0/tag");
  assert.equal(wire.matching("POST", STRUCTURED_PRESENTATION).length, 1);
});

test("article-end bands survive settings pull and structured push, with a readable dry run", async (site) => {
  const file = "settings/article-end.json";
  const manifestFile = ".taproot-site-manifest.json";
  const files = themeWorkspace();
  const style = files["settings/taproot-styles.json"].settings;
  const publishing = files["settings/site-publishing-preferences.json"].settings;
  const defaultBand = { context: "feature", borderBlockStartWidth: 6, decoration: { imageId: IMAGE_ID, repeat: "repeat-x", sizeMode: "natural" } };
  const rules = [{ template: "article", ctaKey: "welcome" }, { template: "recipe", ctaKey: "welcome", band: {} }];
  let current = {
    ...presentationReply({
      styleSettings: { ...style, lightTheme: encodeTheme(style.lightTheme), darkTheme: encodeTheme(style.darkTheme) },
      brandSettings: files["settings/brand.json"].settings,
      headerSettings: files["settings/site-header.json"].settings,
      publishing,
      footerSettings: publishing.footerSettings,
    }),
    articleEnd: { defaultCtaKey: "welcome", defaultBand, rules },
    reusableBlockDefinitions: { blocks: [{ key: "welcome", name: "Welcome", cta: { data: { heading: "Welcome" } } }] },
  };
  let confirmBand = false;
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: () => current },
    { method: "POST", pattern: STRUCTURED_PRESENTATION, reply: (call) => {
      const saved = presentationSaveReply(call);
      if (confirmBand) current = { ...current, revision: saved.presentation.revision, articleEnd: call.body.articleEnd };
      return { ...saved, presentation: current };
    } },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull", settingsOnly: true, capabilities: [CAPABILITY_DESIGN] }).invocation);
  const readManifest = () => readWorkspaceJson(workspace, manifestFile);
  const recorded = await readWorkspaceJson(workspace, file);
  assert.deepEqual(recorded.defaultBand.decoration.image, { imageId: IMAGE_ID });
  assert.deepEqual((await readManifest()).articleEndOwnedImages, [IMAGE_ID]);
  assert.deepEqual(recorded.rules, rules);
  recorded.defaultBand.borderBlockStartWidth = 12;
  await writeFile(workspacePath(workspace, file), JSON.stringify(recorded));

  const dryRun = invoke(workspace, wire, { verb: "theme push", dryRun: true });
  const dry = await themePush(dryRun.invocation);
  assert.equal(wire.matching("POST", STRUCTURED_PRESENTATION).length, 0);
  assert.match(dry.articleEndChanges.current.defaultBand, /6px top border/u);
  assert.match(dry.articleEndChanges.proposed.defaultBand, /12px top border/u);
  assert.deepEqual(dry.differences.find((entry) => entry.file === file).paths, ["defaultBand"]);
  assert.match(dryRun.progress.join("\n"), /default band changes from .*6px.* to .*12px/u);

  const apply = () => themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  await assert.rejects(apply, (error) => error.code === "api.article_end_contract");
  assert.equal((await readManifest()).presentation.revision, PRESENTATION_REVISION);
  confirmBand = true;
  assert.equal((await apply()).ok, true);
  const saves = wire.matching("POST", STRUCTURED_PRESENTATION);
  assert.equal(saves.length, 2);
  assert.equal(saves[1].body.articleEndBandEdit, true);
  assert.deepEqual(saves[1].body.articleEnd, { defaultCtaKey: "welcome", defaultBand: { ...defaultBand, borderBlockStartWidth: 12 }, rules });
  assert.equal((await readManifest()).presentation.revision, NEXT_PRESENTATION_REVISION);
  assert.deepEqual((await readManifest()).articleEndOwnedImages, [IMAGE_ID]);
});

test("article-end band ownership and context errors agree in offline validate and theme push", async (site) => {
  const file = "settings/article-end.json";
  const files = wholeWorkspace({ uploaded: true });
  const workspace = await fixture(site, { ...files, [file]: {} });
  const wire = api([]);
  for (const [band, path] of [
    [{ context: "missing-band-context" }, "/rules/0/band/context"],
    [{ decoration: { image: { imageId: "0b5c6f7e-0000-4000-8000-000000000004" } } }, "/rules/0/band/decoration/image"],
  ]) {
    await writeFile(workspacePath(workspace, file), JSON.stringify({ rules: [{ template: "article", ctaKey: "welcome", band }] }));
    const checked = await cliRun(workspace, ["validate"]);
    assert.equal(checked.exitCode, 1);
    assert.equal(checked.result.error.code, "theme.article_end_invalid");
    assert.equal(checked.result.error.field, `${file}:${path}`);
    await assert.rejects(themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation),
      (error) => error.code === "theme.article_end_invalid" && error.field === `${file}:${path}`);
  }
  assert.equal(wire.calls.length, 0);
});

test("reusable newsletter copy reports its definition edit and deliberately confirms the structured save", async (site) => {
  const file = "settings/reusable-blocks.json";
  const manifestFile = ".taproot-site-manifest.json";
  const files = themeWorkspace();
  const style = files["settings/taproot-styles.json"].settings;
  const publishing = files["settings/site-publishing-preferences.json"].settings;
  const storedArtwork = { artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY), footerArtwork: FOOTER_LAYERS_TEXT };
  const form = { formId: CONTACT_FORM_ID, key: "contact", name: "Signup", version: 1, compactEligible: true };
  const copy = { heading: "Subscribe", context: "feature", finePrint: { linkLabel: "Privacy", linkUrl: "/privacy" } };
  const block = { key: "signup", name: "Newsletter signup", form: { formId: form.formId, layout: "compact", ...copy } };
  let confirm = false;
  let enabled = false;
  let current = {
    ...presentationReply({ styleSettings: { ...style, ...storedArtwork, lightTheme: encodeTheme(style.lightTheme), darkTheme: encodeTheme(style.darkTheme) },
      publishing, footerSettings: publishing.footerSettings, brandSettings: files["settings/brand.json"].settings,
      headerSettings: files["settings/site-header.json"].settings }),
    reusableBlockDefinitions: { blocks: [block] }, reusableBlockForms: { rows: [form] },
  };
  const workspace = await fixture(site, files);
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: () => ({ ...current, formPlacementPresentationWritesEnabled: enabled }) },
    { method: "POST", pattern: STRUCTURED_PRESENTATION, reply: ({ body }) => {
      if (confirm) current = { ...current, revision: NEXT_PRESENTATION_REVISION, reusableBlockDefinitions: body.reusableBlockDefinitions };
      return { applied: true, presentation: current };
    } },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull", settingsOnly: true, capabilities: [CAPABILITY_DESIGN] }).invocation);
  const local = await readWorkspaceJson(workspace, file);
  const styleFile = "settings/taproot-styles.json";
  const localStyles = await readWorkspaceJson(workspace, styleFile);
  localStyles.settings.footerArtwork = [];
  await writeFile(workspacePath(workspace, styleFile), JSON.stringify(localStyles));
  assert.deepEqual(local.blocks[0].data, { formKey: "contact", layout: "compact", ...copy });
  local.blocks[0].data.heading = "Subscribe to the garden digest";
  await writeFile(workspacePath(workspace, file), JSON.stringify(local));
  const apply = (dryRun = false) => themePush(invoke(workspace, wire, { verb: "theme push", dryRun }).invocation);
  await assert.rejects(() => apply(), { code: "theme.form_presentation_writes_unavailable" });
  assert.equal(wire.matching("POST", STRUCTURED_PRESENTATION).length, 0);
  enabled = true;
  const dry = await apply(true);
  assert.equal(dry.reusableBlocks.changes.edited.count, 1);
  assert.deepEqual(dry.reusableBlocks.workspace.unresolvedLinks.items, [{ key: "signup", path: "/privacy", type: "form" }]);
  await assert.rejects(() => apply(), { code: "api.reusable_blocks_contract" });
  assert.equal((await readWorkspaceJson(workspace, manifestFile)).presentation.revision, PRESENTATION_REVISION);
  const first = wire.matching("POST", STRUCTURED_PRESENTATION)[0].body;
  current = {
    ...current,
    revision: NEXT_PRESENTATION_REVISION,
    reusableBlockDefinitions: first.reusableBlockDefinitions,
    styleSettings: { ...current.styleSettings, footerArtwork: "" },
  };
  enabled = false;
  confirm = true;
  assert.equal((await apply()).ok, true);
  const posted = wire.matching("POST", STRUCTURED_PRESENTATION).at(-1).body;
  assert.equal(posted.expectedRevision, PRESENTATION_REVISION);
  assert.equal(posted.reusableFormPresentationEdit, true);
  assert.deepEqual(posted.settings.filter(({ setting }) => setting === "footerArtwork"), [
    { setting: "footerArtwork", settingsType: "SETTING_TYPE_TAPROOT_STYLES", value: "" },
  ]);
  assert.deepEqual(posted.reusableBlockDefinitions.blocks[0].form, { ...block.form, heading: local.blocks[0].data.heading });
  assert.equal((await readWorkspaceJson(workspace, manifestFile)).presentation.revision, NEXT_PRESENTATION_REVISION);
});

for (const numeric of ["1.8", "1e0"]) {
  test(`theme push refuses numeric header height ${numeric} before any request`, async (site) => {
    const workspace = await fixture(site, themeWorkspace());
    const header = await readWorkspaceJson(workspace, "settings/site-header.json");
    header.settings.headerHeightMultiplier = "HEIGHT_PLACEHOLDER";
    await writeFile(
      workspacePath(workspace, "settings/site-header.json"),
      JSON.stringify(header).replace('"HEIGHT_PLACEHOLDER"', numeric),
    );
    const wire = api([]);
    await assert.rejects(
      themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
      error => error?.code === "theme.setting_invalid" && error?.field === "site-header.headerHeightMultiplier",
    );
    assert.equal(wire.calls.length, 0);
  });
}

test("theme push refuses an incomplete pair before the first API call", async (site) => {
  const invalidLight = agentTheme(DEFAULT_SITE_THEME.light.theme);
  delete invalidLight.roles;
  const workspace = await fixture(site, themeWorkspace({ style: { lightTheme: invalidLight } }));
  const wire = api([]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) => error?.code === "theme.settings_missing" && error?.field === "lightTheme.roles",
  );
  assert.equal(wire.calls.length, 0);
});

test("theme push refuses an image id not proven by pull or media upload before any request", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const styles = await readWorkspaceJson(workspace, "settings/taproot-styles.json");
  styles.settings.lightLogoId = IMAGE_ID;
  await writeFile(
    workspacePath(workspace, "settings/taproot-styles.json"),
    `${JSON.stringify(styles, undefined, 2)}\n`,
  );
  const wire = api([]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "theme.image_reference_unknown"
      && error?.field === "taproot-styles.lightLogoId",
  );
  assert.equal(wire.calls.length, 0);
});

test("theme push refuses retired footer colors before mutation", async (site) => {
  const workspace = await fixture(
    site,
    themeWorkspace({
      footerSettings: {
        light: {
          backgroundColor: "--esp-color-text",
          textColor: "",
          headingColor: "",
          linkColor: "",
          linkHoverColor: "",
        },
      },
    }),
  );
  const wire = api([]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "appearance.retired_footer_color"
      && error?.field === "footerSettings.light.backgroundColor",
  );
  assert.equal(wire.calls.length, 0);
});

test("theme push refuses retired footer colors even when null", async (site) => {
  const workspace = await fixture(
    site,
    themeWorkspace({
      footerSettings: {
        light: {
          backgroundColor: null,
          textColor: "",
          headingColor: "",
          linkColor: "",
          linkHoverColor: "",
        },
      },
    }),
  );
  const wire = api([]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "appearance.retired_footer_color"
      && error?.field === "footerSettings.light.backgroundColor",
  );
  assert.equal(wire.calls.length, 0);
});

test("theme push reports a remote refusal with no completed writes, because nothing was written", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: () => jsonResponse(violation("ExternalApiKey"), 401),
    },
  ]);

  let rejected;
  try {
    await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  } catch (error) {
    rejected = error;
  }

  assert.equal(rejected?.code, "api.request_rejected");
  assert.equal(rejected?.completedWrites, undefined);
  assert.equal("completedWrites" in failureResult(rejected).error, false);
});

test("theme push can project stricter stored footer values after its context save", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const currentFooter = projectFooterSettingsForWorkspace({
    bottomLinks: [{ id: navId(22), label: "Legacy", externalUrl: "https://good.example/a\\b" }],
    asideBodyContent: { paragraphs: [{ runs: [{ text: "Storedtext" }] }] },
  });
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ footerSettings: currentFooter }) },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => presentationSaveReply(call, { footerSettings: currentFooter }),
    },
  ]);

  const result = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  assert.equal(result.ok, true);
  const save = wire.matching("POST", PRESENTATION)[0];
  assert.equal("expectedFooterDraftHash" in save.body, false);
  const publishing = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  assert.equal(publishing.settings.footerSettings.bottomLinks[0].externalUrl, "https://good.example/a\\b");
  assert.equal(
    publishing.settings.footerSettings.asideBodyContent.paragraphs[0].runs[0].text,
    "Storedtext",
  );
});

test("theme push refuses an unpushed footer-content edit before any request or write", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const document_ = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  document_.settings.footerSettings.bottomLinks = [
    { id: navId(31), label: "Careers", externalUrl: "https://example.test/careers" },
  ];
  const editedDocument = `${JSON.stringify(document_, undefined, 2)}\n`;
  await writeFile(workspacePath(workspace, "settings/site-publishing-preferences.json"), editedDocument);
  const manifestBefore = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
  const wire = api([]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "theme.unpushed_footer_content"
      && error?.field === "settings/site-publishing-preferences.json"
      && error?.message.includes("footer push"),
  );

  assert.equal(wire.calls.length, 0);
  assert.equal(await readWorkspaceText(workspace, "settings/site-publishing-preferences.json"), editedDocument);
  assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), manifestBefore);
});

test("theme push maps a hand-edited null link entry to the content refusal, not a generic failure", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const document_ = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  document_.settings.footerSettings.bottomLinks = [null];
  await writeFile(
    workspacePath(workspace, "settings/site-publishing-preferences.json"),
    `${JSON.stringify(document_, undefined, 2)}\n`,
  );
  const wire = api([]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "theme.unpushed_footer_content"
      && error?.field === "settings/site-publishing-preferences.json",
  );
  assert.equal(wire.calls.length, 0);
});

test("theme push refuses a type-shifted footer edit the canonical form would normalize away", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const document_ = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  document_.settings.footerSettings.enabled = "true";
  await writeFile(
    workspacePath(workspace, "settings/site-publishing-preferences.json"),
    `${JSON.stringify(document_, undefined, 2)}\n`,
  );
  const wire = api([]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "theme.unpushed_footer_content"
      && error?.field === "settings/site-publishing-preferences.json",
  );
  assert.equal(wire.calls.length, 0);
});

test("theme push refuses unsaved logo and alignment content, including raw shape edits, before any request", async context => {
  for (const [name, edit] of [
    ["scale", footer => { footer.logoScale = "2.0"; }],
    ["numeric scale", footer => { footer.logoScale = 1.5; }],
    ["light logo", footer => { footer.light.logoId = IMAGE_ID; }],
    ["dark logo", footer => { footer.dark.logoId = IMAGE_ID; }],
    ["logo space", footer => { footer.logoBox = "natural"; }],
    ["footer alignment", footer => { footer.alignment = { stacked: { horizontal: "center" } }; }],
    ["brand alignment", footer => { footer.brandAlignment = { wrapped: { vertical: "start" } }; }],
    ["aside justification", footer => { footer.asideAlignment = { wide: { textAlign: "justify" } }; }],
    ["bottom auto", footer => { footer.bottomAlignment = { stacked: { textAlign: "auto" } }; }],
    ["column alignment", footer => { footer.linkColumns = [{ id: navId(34), alignment: { stacked: { horizontal: "end" } } }]; }],
    ["invalid alignment axis", footer => { footer.alignment = { wide: { horizontal: 1 } }; }],
    ["empty profile", footer => { footer.alignment = {}; }],
    ["null profile", footer => { footer.brandAlignment = null; }],
  ]) {
    await context.test(name, async site => {
      const workspace = await fixture(site, themeWorkspace());
      const document = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
      edit(document.settings.footerSettings);
      const edited = `${JSON.stringify(document, undefined, 2)}\n`;
      await writeFile(workspacePath(workspace, "settings/site-publishing-preferences.json"), edited);
      const wire = api([]);
      await assert.rejects(themePush(invoke(workspace, wire, { verb: "theme push" }).invocation), error => error?.code === "theme.unpushed_footer_content");
      assert.equal(wire.calls.length, 0);
      assert.equal(await readWorkspaceText(workspace, "settings/site-publishing-preferences.json"), edited);
    });
  }
});

test("theme push proceeds when only the footer context differs from the pull baseline", async (site) => {
  const workspace = await fixture(site, themeWorkspace());
  const document_ = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  document_.settings.footerSettings.context = "";
  await writeFile(
    workspacePath(workspace, "settings/site-publishing-preferences.json"),
    `${JSON.stringify(document_, undefined, 2)}\n`,
  );
  const currentFooter = projectFooterSettingsForWorkspace({
    bottomLinks: [{ id: navId(32), label: "Remote", externalUrl: "https://example.test/remote" }],
  });
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ footerSettings: currentFooter }) },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => presentationSaveReply(call, { footerSettings: currentFooter }),
    },
  ]);

  const result = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  assert.equal(result.ok, true);
  const save = wire.matching("POST", PRESENTATION)[0];
  assert.equal(save.body.footerContext, "");
  const written = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  assert.deepEqual(written.settings.footerSettings.bottomLinks, currentFooter.bottomLinks);
  assert.equal("context" in written.settings.footerSettings, false);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(
    manifest.footer.expectedContentHash,
    computeFooterContentHash(written.settings.footerSettings),
  );
});

test("theme push refuses a workspace pulled before the footer-content baseline", async (site) => {
  const files = themeWorkspace();
  delete files[".taproot-site-manifest.json"].footer.expectedContentHash;
  const workspace = await fixture(site, files);
  const wire = api([]);

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) =>
      error?.code === "theme.pull_required"
      && error?.field === "footer.expectedContentHash"
      && error?.message.includes("footer push")
      && error?.message.includes("'taproot-site pull'"),
  );
  assert.equal(wire.calls.length, 0);
});

// ---------------------------------------------------------------------------
// footer push
// ---------------------------------------------------------------------------

test("footer push --dry-run reports draft differences and a stale token without writing", async (site) => {
  const footer = authorableFooter();
  const files = footerWorkspace(footer);
  const publishingFile = "settings/site-publishing-preferences.json";
  const manifestFile = ".taproot-site-manifest.json";
  const proposed = structuredClone(footer);
  proposed.logoVariant = "dark";
  proposed.bottomLinks[0].label = "Privacy policy";
  files[publishingFile].settings.footerSettings = proposed;
  const workspace = await fixture(site, files);
  const before = await Promise.all([publishingFile, manifestFile].map(file => readWorkspaceText(workspace, file)));
  const current = { ...footer, brandSpan: 3 };
  const { exitCode, result, stderr, wire } = await runSite(workspace, ["footer", "push", "--dry-run"], [{
    method: "GET",
    pattern: SETTINGS,
    reply: { sitePublishingPreferences: { footerSettings: current } },
  }]);

  assert.equal(exitCode, 0, stderr);
  assert.equal(result.dryRun, true);
  assert.equal(result.changed, true);
  assert.deepEqual(result.draftHash, {
    baseline: computeFooterDraftHash(footer),
    current: computeFooterDraftHash(current),
    stale: true,
  });
  assert.deepEqual(result.differences, {
    file: publishingFile,
    paths: ["$.footerSettings.bottomLinks[0].label", "$.footerSettings.brandSpan"],
  });
  assert.deepEqual(result.siteChecks.ranOffline, ["footer.word_breaks"]);
  assert.match(stderr, /A footer push would refuse/u);
  assert.deepEqual(wire.calls.map(call => call.method), ["GET"]);
  assert.deepEqual(await Promise.all([publishingFile, manifestFile].map(file => readWorkspaceText(workspace, file))), before);
});
// Each row is [name, value on the site, value the workspace pushes, value refused].
const FORM_IMAGE_AND_ALBUM_SETTINGS = [
  ["formBoxBackground", false, true, "false"],
  ["formBoxBorder", true, false, 1],
  ["formBoxShadow", false, true, ""],
  ["tiptapImagePlacement", "right-text-left", "left-text-right", "top"],
  ["tiptapImageMaxHeightVh", 45, 90, 50],
  ["tiptapImageMaxImagesPerRow", 1, 3, 4],
  ["tiptapImageBorderWidth", 20, 0, 21],
  ["albumSeamless", true, false, "true"],
  ["albumBorderWidth", 20, 0, -1],
  ["albumMaxImagesPerRow", 1, 5, 6],
  ["albumMaxRowHeightVh", 1, 100, 101],
];

test("pull reads and theme push saves the form box, in-text image and album layout settings", async (site) => {
  const local = themeWorkspace();
  const styles = local["settings/taproot-styles.json"].settings;
  const onSite = Object.fromEntries(FORM_IMAGE_AND_ALBUM_SETTINGS.map(([name, value]) => [name, value]));
  const presentation = presentationReply({
    styleSettings: { ...styles, lightTheme: encodeTheme(styles.lightTheme), darkTheme: encodeTheme(styles.darkTheme) },
    brandSettings: local["settings/brand.json"].settings,
    headerSettings: local["settings/site-header.json"].settings,
    footerSettings: local["settings/site-publishing-preferences.json"].settings.footerSettings,
    publishing: onSite,
  });
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: PRESENTATION, reply: presentation },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
  ]);
  const workspace = await fixture(site);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const file = "settings/site-publishing-preferences.json";
  const document = await readWorkspaceJson(workspace, file);
  for (const [name, value, pushed] of FORM_IMAGE_AND_ALBUM_SETTINGS) {
    assert.equal(document.settings[name], value, name);
    document.settings[name] = pushed;
  }
  await writeFile(workspacePath(workspace, file), JSON.stringify(document));

  await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  const [save] = wire.matching("POST", PRESENTATION);
  for (const [name, , pushed] of FORM_IMAGE_AND_ALBUM_SETTINGS) {
    assert.deepEqual(save.body.settings.find((write) => write.setting === name), {
      settingsType: "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES", setting: name, value: String(pushed),
    });
  }
});

test("each form box, image and album setting refuses a value outside its limits and may be left out", () => {
  const settingsType = "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES";
  for (const [name, , , refused] of FORM_IMAGE_AND_ALBUM_SETTINGS) {
    assert.throws(() => validateAppearanceScalarGroup(settingsType, { ...appearanceDefaults(settingsType), [name]: refused }, new Set()),
      { code: "theme.setting_invalid", field: `site-publishing-preferences.${name}` }, name);
    const omitted = appearanceDefaults(settingsType);
    delete omitted[name];
    validateAppearanceScalarGroup(settingsType, omitted, new Set());
  }
});

function appearanceDefaults(settingsType) {
  return Object.fromEntries(APPEARANCE_SCALAR_FIELDS.filter((field) => field.settingsType === settingsType)
    .map((field) => [field.name, field.default]));
}

test("an earlier workspace can be pulled in full, but a settings-only pull sends it to a new folder", async (context) => {
  const routes = () => api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
  ]);
  const earlier = () => {
    const files = themeWorkspace();
    files[".taproot-site-manifest.json"].manifestVersion = 8;
    return files;
  };
  const settingsOnly = { verb: "pull", settingsOnly: true, capabilities: [CAPABILITY_DESIGN] };
  const version = async (workspace) => (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).manifestVersion;

  await context.test("full pull", async (site) => {
    const workspace = await fixture(site, earlier());
    await pull(invoke(workspace, routes(), { verb: "pull" }).invocation);
    assert.equal(await version(workspace), 9);
  });
  await context.test("settings-only pull over the earlier workspace", async (site) => {
    const workspace = await fixture(site, earlier());
    const wire = routes();
    await assert.rejects(
      pull(invoke(workspace, wire, settingsOnly).invocation),
      (error) => error?.code === "workspace.manifest_version" && /--settings-only' in a new folder/u.test(error.message),
    );
    assert.deepEqual(wire.calls, []);
    assert.equal(await version(workspace), 8);
  });
  await context.test("settings-only pull in a new folder", async (site) => {
    const workspace = await fixture(site);
    await pull(invoke(workspace, routes(), settingsOnly).invocation);
    assert.equal(await version(workspace), 9);
  });
});

test("a CliUpgradeRequired refusal on a presentation or footer request prints the API's message as written", async (context) => {
  const message = "Update the CLI to 9.9.9 or later, then pull again. This version can no longer save settings.";
  const refusal = () => jsonResponse(violation("CliUpgradeRequired", message), 400);
  for (const [name, verb, files, routes] of [
    ["presentation read", "theme push", themeWorkspace, [{ method: "GET", pattern: PRESENTATION, reply: refusal }]],
    ["presentation save", "theme push", themeWorkspace, [
      { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
      { method: "POST", pattern: PRESENTATION, reply: refusal },
    ]],
    ["footer save", "footer push", footerWorkspace, [{ method: "POST", pattern: FOOTER_SETTINGS, reply: refusal }]],
  ]) {
    await context.test(name, async (site) => {
      const workspace = await fixture(site, files());
      const { invocation, progress } = invoke(workspace, api(routes), { verb });
      const run = verb === "theme push" ? themePush : footerPush;
      await assert.rejects(run(invocation), (error) => error?.field === "CliUpgradeRequired");
      assert.ok(progress.some((line) => line.endsWith(`own detail: ${message}`)), progress.join("\n"));
    });
  }
});
