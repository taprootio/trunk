import { assert, chmod, mkdir, readdir, readFile, rm, symlink, writeFile, path, test, CAPABILITY_DESIGN, runCli, projectFooterSettingsForWorkspace, computeFooterContentHash, footerManifestEntry, presentationManifestEntry, failureResult, approve, deploy, footerPush, VERB_HANDLERS, pagesPush, pull, status, themePush, workspaceContentHash, writeWorkspaceFile, MONOREPO_ONLY, SITE_ID, HOME_PAGE_ID, ABOUT_PAGE_ID, STORY_PAGE_ID, NEW_PAGE_ID, LEGAL_PAGE_ID, PUBLISHING_PAGE_ID, NOT_FOUND_PAGE_ID, IMAGE_ID, BODY_MARKER, TAPROOT_WWW_PAGE_PATHS, TAPROOT_WWW_PAGE_FILES, TAPROOT_WWW_PAGE_SOURCES, TAPROOT_WWW_STYLES, TAPROOT_WWW_MEDIA, REAL_CONTENT, fixture, workspacePath, readWorkspaceJson, readWorkspaceText, touchPulledSources, workspaceHas, jsonResponse, violation, api, invoke, paragraphDocument, contentStub, resourceIdFor, navId, pageSummary, freeFormPageDetail, PAGES_LIST, PAGE_BLOCK_CATALOG, PAGE_BY_ID, PUBLISH_DRAFTS, PAGES_COLLECTION, NAVIGATION, REDIRECT_MAP, REDIRECT_REVISION, SETTINGS, FOOTER_SETTINGS, PRESENTATION, PRESENTATION_REVISION, NEXT_PRESENTATION_REVISION, manifestFixture, settingsDocument, themeWorkspace, authorableFooter, footerWorkspace, presentationReply, withPrintedRunFlags, ABOUT_MARKDOWN, trackedAboutEntry, siteRevision, trackedRoutes, ABOUT_BASELINE_FILE, PAGE_CHANGE_SEQUENCE, FOLDER_PAGE_ID, generatedRoutes, FOLDER_SOURCE, pullGeneratedFolder, pushFolder, declareFolderContexts, metaSetFolder, ABOUT_OBSERVED_REVISION_FILE, decoratedDocument, DRAFT_ABOUT, pulledDraftAbout, deleteAbout, bulkyDocument, draftSummary, pushRoutes, aboutLiveRoutes, DISPLAY_AUTHORS, deployRoutes, runSite, wholeWorkspace, cliRun, writes, authorsRoute, LEGAL_SOURCE, legalDocument, pulledPersonPage, EMPTY_TAG_SNAPSHOT, imageReadRoute } from "../test-support/verbs-harness.js";


test("theme push --dry-run previews local footer content with the proposed context and leaves both files intact", async (site) => {
  const files = themeWorkspace();
  const publishingFile = "settings/site-publishing-preferences.json";
  const manifestFile = ".taproot-site-manifest.json";
  const footer = files[publishingFile].settings.footerSettings;
  footer.enabled = true;
  footer.bottomLinks = [{ id: navId(31), label: "Careers", externalUrl: "https://example.test/careers" }];
  const workspace = await fixture(site, files);
  const before = await Promise.all([publishingFile, manifestFile].map(file => readWorkspaceText(workspace, file)));
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "theme push", dryRun: true });
  const observed = [];
  const result = await themePush(invocation, { loadFit: async () => ({
    themeFitReportSuite: (_light, _dark, { paintSurfaces }) => {
      observed.push(paintSurfaces.find(({ role }) => role === "footer"));
      return { paint: { light: [], dark: [] } };
    },
  }) });

  assert.equal(result.dryRun, true);
  assert.equal(result.footerContent.changed, true);
  assert.equal(result.footerContent.draftHash.stale, false);
  assert.deepEqual(result.footerContent.differences, {
    file: publishingFile,
    paths: ["$.footerSettings.bottomLinks[0]", "$.footerSettings.enabled"],
  });
  assert.deepEqual(result.differences.find(({ file }) => file === publishingFile).paths, ["$.footerSettings.context"]);
  assert.equal(observed[0].context, "feature");
  assert.ok(observed[0].features.light.flags.includes("footerLinks"));
  assert.ok(progress.some(line => line.includes("Run footer push to save footer content")));
  assert.deepEqual(wire.calls.map(call => call.method), ["GET"]);
  assert.deepEqual(await Promise.all([publishingFile, manifestFile].map(file => readWorkspaceText(workspace, file))), before);
});

test("footer push replaces the complete validated document and advances its local token", async (site) => {
  const footer = authorableFooter({ brandSpan: 3, asideSpan: 2, brandSize: "large", logoScale: "2.1" });
  footer.linkColumns[0].span = 2;
  footer.light.logoId = IMAGE_ID;
  footer.dark.logoId = NEW_PAGE_ID;
  const workspace = await fixture(site, footerWorkspace(footer));
  const wire = api([{
    method: "POST",
    pattern: FOOTER_SETTINGS,
    reply: (call) => {
      const response = structuredClone(call.body.footerSettings);
      response.light.logoUrl = "https://cdn.example/footer-light.webp";
      response.dark.logoUrl = "https://cdn.example/footer-dark.webp";
      response.light.backgroundImageUrl = "https://cdn.example/light.webp";
      response.featureImage.imageUrl = "https://cdn.example/feature.webp";
      response.featureImage.responsiveUrls = [{ minWidth: 640, url: "https://cdn.example/feature-640.webp" }];
      return { footerSettings: response };
    },
  }]);

  const result = await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);

  assert.equal(result.ok, true);
  assert.equal(result.verb, "footer push");
  assert.match(result.footerDraftHash, /^[0-9a-f]{64}$/u);
  const save = wire.matching("POST", FOOTER_SETTINGS)[0];
  assert.equal(save.body.expectedFooterDraftHash, footerManifestEntry(footer).expectedDraftHash);
  assert.equal(save.body.footerSettings.light.backgroundImageId, footer.light.backgroundImageId);
  assert.equal(save.body.footerSettings.logoScale, "2.1");
  assert.equal(save.body.footerSettings.logoBox, "natural");
  assert.deepEqual(save.body.footerSettings.alignment, { stacked: { horizontal: "center" } });
  assert.deepEqual(save.body.footerSettings.brandAlignment, { wide: { vertical: "start" }, wrapped: { horizontal: "center" } });
  assert.deepEqual(save.body.footerSettings.asideAlignment, { wide: { textAlign: "justify" } });
  assert.deepEqual(save.body.footerSettings.bottomAlignment, { stacked: { textAlign: "auto" } });
  assert.deepEqual(save.body.footerSettings.linkColumns[0].alignment, { stacked: { horizontal: "start", textAlign: "start" } });
  assert.equal(save.body.footerSettings.light.logoId, IMAGE_ID);
  assert.equal(save.body.footerSettings.dark.logoId, NEW_PAGE_ID);
  assert.deepEqual([save.body.footerSettings.brandSpan, save.body.footerSettings.brandSize, save.body.footerSettings.asideSpan, save.body.footerSettings.linkColumns[0].span], [3, "large", 2, 2]);
  assert.equal("backgroundImageUrl" in save.body.footerSettings.light, false);
  assert.equal("logoUrl" in save.body.footerSettings.light, false);
  assert.equal("logoUrl" in save.body.footerSettings.dark, false);
  assert.equal("imageUrl" in save.body.footerSettings.featureImage, false);

  const written = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  assert.equal("backgroundImageUrl" in written.settings.footerSettings.light, false);
  assert.equal("logoUrl" in written.settings.footerSettings.light, false);
  assert.equal("logoUrl" in written.settings.footerSettings.dark, false);
  assert.equal("imageUrl" in written.settings.footerSettings.featureImage, false);
  assert.equal("responsiveUrls" in written.settings.footerSettings.featureImage, false);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.footer.expectedDraftHash, result.footerDraftHash);
  assert.equal(
    manifest.footer.expectedContentHash,
    computeFooterContentHash(written.settings.footerSettings),
  );
  assert.deepEqual(
    manifest.footer.imageIds,
    [
      IMAGE_ID,
      NEW_PAGE_ID,
      footer.light.backgroundImageId,
      footer.featureImage.imageId,
    ].sort(),
  );
});

test("footer push sends an inline group layout and a pulled stack group writes none (TR01481)", async (site) => {
  const footer = authorableFooter();
  const groups = footer.linkColumns[0].groups;
  assert.deepEqual(groups.map((group) => group.layout), [undefined, "inline"]);
  const workspace = await fixture(site, footerWorkspace(footer));
  const wire = api([{
    method: "POST",
    pattern: FOOTER_SETTINGS,
    // The server writes an empty layout for a stack group.
    reply: (call) => {
      const response = structuredClone(call.body.footerSettings);
      for (const group of response.linkColumns[0].groups) group.layout ??= "";
      return { footerSettings: response };
    },
  }]);

  const result = await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);

  assert.equal(result.ok, true);
  const sent = wire.matching("POST", FOOTER_SETTINGS)[0].body.footerSettings.linkColumns[0].groups;
  assert.equal(sent[1].layout, "inline");
  assert.equal(sent[0].layout ?? "", "");
  const written = (await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json")).settings.footerSettings;
  assert.deepEqual(written.linkColumns[0].groups.map((group) => group.layout), [undefined, "inline"]);
});

test("footer push leaves linked-page validation to the site after a settings-only pull", async (site) => {
  const workspace = await fixture(site);
  const footerSettings = authorableFooter();
  const target = footerSettings.linkColumns[0].groups[0].links[0].pageResourceId;
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ footerSettings }) },
    { method: "GET", pattern: SETTINGS, reply: { sitePublishingPreferences: { footerSettings } } },
    { method: "POST", pattern: FOOTER_SETTINGS, reply: (call) => ({ footerSettings: call.body.footerSettings }) },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull", settingsOnly: true, capabilities: [CAPABILITY_DESIGN] }).invocation);
  const dryRun = await footerPush(invoke(workspace, wire, { verb: "footer push", dryRun: true }).invocation);
  assert.equal(dryRun.footerLinkWarnings, undefined);
  assert.equal(wire.matching("POST", FOOTER_SETTINGS).length, 0);

  const saved = await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);
  assert.equal(saved.footerLinkWarnings, undefined);
  const [write] = wire.matching("POST", FOOTER_SETTINGS);
  assert.equal(write.body.footerSettings.linkColumns[0].groups[0].links[0].pageResourceId, target);
  assert.equal(wire.matching("GET", PAGES_LIST).length, 0);
});

test("footer push migrates old Large scale before sending and records the explicit scale", async context => {
  for (const [name, setLegacy] of [
    ["absent", footer => { delete footer.logoScale; }],
    ["null", footer => { footer.logoScale = null; }],
  ]) {
    await context.test(name, async site => {
      const footer = authorableFooter({ brandSize: "large" });
      setLegacy(footer);
      const workspace = await fixture(site, footerWorkspace(footer));
      const wire = api([{ method: "POST", pattern: FOOTER_SETTINGS, reply: call => ({ footerSettings: call.body.footerSettings }) }]);
      await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);
      assert.equal(wire.matching("POST", FOOTER_SETTINGS)[0].body.footerSettings.logoScale, "1.5");
      const written = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
      assert.equal(written.settings.footerSettings.logoScale, "1.5");
      assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).footer.expectedContentHash, computeFooterContentHash(written.settings.footerSettings));
    });
  }
});

test("footer push warns before sending with either optional brand file missing or both absent", async context => {
  for (const [name, header, styles] of [
    ["both available", true, true],
    ["header missing", false, true],
    ["styles missing", true, false],
    ["both missing", false, false],
  ]) {
    await context.test(name, async site => {
      const footer = authorableFooter({ brandSpan: 1 });
      footer.linkColumns[0].groups[0].links[0].label = "Documentation" + "x".repeat(90);
      const files = footerWorkspace(footer);
      if (header) files["settings/site-header.json"] = settingsDocument("SETTING_TYPE_SITE_HEADER", { brandText: "Brand" + "x".repeat(90) });
      if (styles) files["settings/taproot-styles.json"] = settingsDocument("SETTING_TYPE_TAPROOT_STYLES", { lightLogoId: IMAGE_ID });
      const workspace = await fixture(site, files);
      const wire = api([{
        method: "POST", pattern: FOOTER_SETTINGS,
        reply: call => {
          assert.ok(progress.some(line => line.includes("may break mid-word")), "warnings precede the save");
          return { footerSettings: call.body.footerSettings };
        },
      }]);
      const { invocation, progress } = invoke(workspace, wire, { verb: "footer push" });
      const result = await footerPush(invocation);
      assert.equal(result.ok, true);
      assert.equal(wire.matching("POST", FOOTER_SETTINGS).length, 1);
      assert.ok(result.findings.items.some(item => item.rule === "footer.word_breaks" && item.detail.endsWith(":column")));
      assert.equal(result.findings.items.some(item => item.detail.endsWith(":brand")), header && !styles);
      assert.deepEqual(result.siteChecks.ranOffline, ["footer.word_breaks"]);
    });
  }
});

test("footer push advances the presentation baseline only when the save replaced the revision it was pulled at", async (site) => {
  const cases = [
    { previous: PRESENTATION_REVISION, next: PRESENTATION_REVISION, expected: PRESENTATION_REVISION, warned: false },
    {
      previous: NEXT_PRESENTATION_REVISION,
      next: NEXT_PRESENTATION_REVISION,
      expected: PRESENTATION_REVISION,
      warned: true,
    },
    // The save replaced the recorded baseline: the workspace's appearance
    // files are still the site's, and the new revision covers them plus this
    // footer save.
    {
      previous: PRESENTATION_REVISION,
      next: NEXT_PRESENTATION_REVISION,
      expected: NEXT_PRESENTATION_REVISION,
      warned: false,
    },
    // The save replaced a revision the workspace never pulled: the site's
    // appearance moved unseen, so the baseline stays and theme push refuses
    // toward a pull instead of overwriting that edit.
    { previous: "e".repeat(64), next: "f".repeat(64), expected: PRESENTATION_REVISION, warned: true },
    // A Taproot that predates the fields leaves the baseline alone.
    { previous: undefined, next: undefined, expected: PRESENTATION_REVISION, warned: false },
  ];
  for (const { previous, next, expected, warned } of cases) {
    const footer = authorableFooter();
    const tagDestinations = { soups: resourceIdFor(ABOUT_PAGE_ID) };
    const authoredTagSlugs = ["soups", "unused"];
    const workspace = await fixture(site, {
      ...footerWorkspace(footer),
      ".taproot-site-manifest.json": {
        ...footerWorkspace(footer)[".taproot-site-manifest.json"],
        presentation: presentationManifestEntry(PRESENTATION_REVISION, tagDestinations, authoredTagSlugs),
      },
    });
    const wire = api([{
      method: "POST",
      pattern: FOOTER_SETTINGS,
      reply: (call) => ({
        footerSettings: call.body.footerSettings,
        ...(next === undefined ? {} : { presentationRevision: next, previousPresentationRevision: previous }),
      }),
    }]);

    const { invocation, progress } = invoke(workspace, wire, { verb: "footer push" });
    const result = await footerPush(invocation);

    assert.equal(result.ok, true);
    const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
    assert.deepEqual(manifest.presentation, presentationManifestEntry(expected, tagDestinations, authoredTagSlugs));
    assert.equal(progress.some((line) => line.includes("presentation baseline was left")), warned);
  }
});

test("footer push does not mint a presentation baseline for a workspace that has none", async (site) => {
  const footer = authorableFooter();
  const workspace = await fixture(site, footerWorkspace(footer));
  const wire = api([{
    method: "POST",
    pattern: FOOTER_SETTINGS,
    reply: (call) => ({
      footerSettings: call.body.footerSettings,
      presentationRevision: NEXT_PRESENTATION_REVISION,
      previousPresentationRevision: PRESENTATION_REVISION,
    }),
  }]);

  const result = await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);

  assert.equal(result.ok, true);
  // The workspace's appearance files were pulled at no known revision, so no
  // revision this save reports can vouch for them.
  assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation, undefined);
});

test("footer push heals a manifest that predates the footer-content baseline", async (site) => {
  const footer = authorableFooter();
  const files = footerWorkspace(footer);
  delete files[".taproot-site-manifest.json"].footer.expectedContentHash;
  const workspace = await fixture(site, files);
  const wire = api([{
    method: "POST",
    pattern: FOOTER_SETTINGS,
    reply: (call) => ({ footerSettings: call.body.footerSettings }),
  }]);

  const result = await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);

  assert.equal(result.ok, true);
  const written = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(
    manifest.footer.expectedContentHash,
    computeFooterContentHash(written.settings.footerSettings),
  );
});

test("the footer round-trips byte-identically through pull, footer push and pull (TR01232)", async (site) => {
  const footer = projectFooterSettingsForWorkspace({
    enabled: true,
    asideCta: { id: navId(30), label: "Contact us", externalUrl: "https://example.com/contact" },
    bottomLinks: [{ id: navId(31), label: "Privacy", externalUrl: "https://example.com/privacy" }],
    bottomContent: {
      paragraphs: [{ runs: [{ text: "Plain " }, { text: "bold", bold: true }, { text: " and italic", italic: true }] }],
    },
  });
  let stored = withPrintedRunFlags(footer);
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    {
      method: "GET",
      pattern: SETTINGS,
      reply: (call) =>
        call.pathname.endsWith("SETTING_TYPE_SITE_PUBLISHING_PREFERENCES")
          ? { sitePublishingPreferences: { footerSettings: stored } }
          : {},
    },
    {
      method: "POST",
      pattern: FOOTER_SETTINGS,
      reply: (call) => {
        stored = withPrintedRunFlags(call.body.footerSettings);
        return { footerSettings: stored };
      },
    },
  ]);
  const file = "settings/site-publishing-preferences.json";
  const read = async () => await readFile(workspacePath(workspace, file), "utf8");

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const pulled = await read();
  // Only the flags a run sets are written.
  assert.doesNotMatch(pulled, /"(?:bold|italic|underline)": false/u);
  assert.match(pulled, /"bold": true/u);

  await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);
  assert.equal(await read(), pulled);

  // A hand-written file that spells every flag out is accepted and written back in the pulled form.
  const document = JSON.parse(pulled);
  document.settings.footerSettings = withPrintedRunFlags(document.settings.footerSettings);
  await writeFile(workspacePath(workspace, file), JSON.stringify(document));
  await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);
  assert.equal(await read(), pulled);

  document.settings.footerSettings.asideCtaStyle = "button";
  await writeFile(workspacePath(workspace, file), JSON.stringify(document));
  await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);
  assert.equal(stored.asideCtaStyle, "button");
  const pushed = await read();
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(await read(), pushed);

  document.settings.footerSettings.brandHoverGrow = true;
  await writeFile(workspacePath(workspace, file), JSON.stringify(document));
  await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);
  assert.equal(stored.brandHoverGrow, true);
  const grown = await read();
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(await read(), grown);
  assert.equal(JSON.parse(grown).settings.footerSettings.brandHoverGrow, true);

  document.settings.footerSettings.brandHoverGrow = "yes";
  await writeFile(workspacePath(workspace, file), JSON.stringify(document));
  const notBoolean = await runSite(workspace, ["footer", "push"], []);
  assert.equal(notBoolean.exitCode, 1);
  assert.deepEqual(notBoolean.result.error, { code: "footer.field_invalid", field: "footerSettings.brandHoverGrow" });
  assert.equal(notBoolean.wire.calls.length, 0);
  document.settings.footerSettings.brandHoverGrow = true;

  document.settings.footerSettings.asideCtaStyle = "unsupported";
  await writeFile(workspacePath(workspace, file), JSON.stringify(document));
  const refused = await runSite(workspace, ["footer", "push"], []);
  assert.equal(refused.exitCode, 1);
  assert.deepEqual(refused.result.error, { code: "footer.field_invalid", field: "footerSettings.asideCtaStyle" });
  assert.equal(refused.wire.calls.length, 0);
});

test("footer push maps a stale draft token to stable pull-and-reconcile guidance without local writes", async (site) => {
  const footer = authorableFooter();
  const workspace = await fixture(site, footerWorkspace(footer));
  const beforeSettings = await readWorkspaceText(workspace, "settings/site-publishing-preferences.json");
  const beforeManifest = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
  const wire = api([{
    method: "POST",
    pattern: FOOTER_SETTINGS,
    reply: () => jsonResponse(violation("ExpectedFooterDraftHash", "changed after pull"), 400),
  }]);

  await assert.rejects(
    footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation),
    (error) =>
      error?.code === "footer.concurrent_modification"
      && error?.field === "expectedFooterDraftHash"
      && /pull.*reconcile/iu.test(error.message),
  );
  assert.equal(wire.matching("POST", FOOTER_SETTINGS).length, 1);
  assert.equal(await readWorkspaceText(workspace, "settings/site-publishing-preferences.json"), beforeSettings);
  assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), beforeManifest);
});

test("footer push reports the committed remote write when response normalization fails", async (site) => {
  const footer = authorableFooter();
  const workspace = await fixture(site, footerWorkspace(footer));
  const wire = api([{
    method: "POST",
    pattern: FOOTER_SETTINGS,
    reply: { footerSettings: { ...footer, unknownServerField: true } },
  }]);

  await assert.rejects(
    footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation),
    (error) =>
      error?.code === "footer.field_unknown"
      && error?.field === "footerSettings.unknownServerField"
      && error?.completedWrites?.[0] === "footerSettings",
  );
});

test("footer push may reuse an appearance image identity proven by pull", async (site) => {
  const pulledFooter = authorableFooter();
  pulledFooter.light.backgroundImageId = "";
  pulledFooter.featureImage = null;
  const files = footerWorkspace(pulledFooter);
  files[".taproot-site-manifest.json"].appearance = { imageIds: [IMAGE_ID] };
  const workspace = await fixture(site, files);
  const document_ = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  document_.settings.footerSettings.featureImage = { imageId: IMAGE_ID, alt: "The site logo" };
  await writeFile(
    workspacePath(workspace, "settings/site-publishing-preferences.json"),
    `${JSON.stringify(document_, undefined, 2)}\n`,
  );
  const wire = api([{
    method: "POST",
    pattern: FOOTER_SETTINGS,
    reply: (call) => ({ footerSettings: call.body.footerSettings }),
  }]);

  const result = await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);

  assert.equal(result.ok, true);
  assert.equal(wire.matching("POST", FOOTER_SETTINGS)[0].body.footerSettings.featureImage.imageId, IMAGE_ID);
});

test("an interrupted workspace rewrite leaves the prior file intact and no temporary artifact", async (site) => {
  const workspace = await fixture(site, { "settings/example.json": "original\n" });

  await assert.rejects(
    writeWorkspaceFile(workspace.workspaceDir, "settings/example.json", { invalid: "writeFile input" }),
    (error) => error?.code === "workspace.unwritable" && error?.field === "settings/example.json",
  );

  assert.equal(await readWorkspaceText(workspace, "settings/example.json"), "original\n");
  assert.deepEqual(
    (await readdir(workspacePath(workspace, "settings"))).filter((file) => file.endsWith(".tmp")),
    [],
  );
});

test("workspace writes can create and replace a maximum-length page filename", async (site) => {
  const workspace = await fixture(site, {});
  const filename = `${"a".repeat(247)}.pm.json`;
  const relativePath = `pages/${filename}`;

  await writeWorkspaceFile(workspace.workspaceDir, relativePath, "original\n");
  assert.equal(await readWorkspaceText(workspace, relativePath), "original\n");

  await writeWorkspaceFile(workspace.workspaceDir, relativePath, "replacement\n");
  assert.equal(await readWorkspaceText(workspace, relativePath), "replacement\n");
  assert.deepEqual(await readdir(workspacePath(workspace, "pages")), [filename]);
});

test("an unsupported parent-directory sync does not report the committed replacement as failed", async (site) => {
  const workspace = await fixture(site, { "settings/example.json": "original\n" });

  const written = await writeWorkspaceFile(
    workspace.workspaceDir,
    "settings/example.json",
    "replacement\n",
    {
      openDirectory: async () => {
        const error = new Error("directory handles are unsupported");
        error.code = "EISDIR";
        throw error;
      },
    },
  );

  assert.equal(written, "settings/example.json");
  assert.equal(await readWorkspaceText(workspace, "settings/example.json"), "replacement\n");
});

test("footer push --dry-run warns about a footer link to a page the release will not carry (TR01433)", async (site) => {
  const footer = authorableFooter();
  footer.linkColumns[0].groups[0].links[0].pageResourceId = resourceIdFor(ABOUT_PAGE_ID);
  const files = footerWorkspace(footer);
  Object.assign(files[".taproot-site-manifest.json"].pages[0], {
    path: "privacy", title: "Privacy", status: "PAGE_STATUS_APPROVED", templateType: "TEMPLATE_TYPE_LEGAL", neverPublished: true,
  });
  const workspace = await fixture(site, files);
  const { exitCode, result, stderr } = await runSite(workspace, ["footer", "push", "--dry-run"], [{
    method: "GET",
    pattern: SETTINGS,
    reply: { sitePublishingPreferences: { footerSettings: footer } },
  }]);

  assert.equal(exitCode, 0, stderr);
  assert.deepEqual(result.footerLinkWarnings.items.map(({ path, reason }) => ({ path, reason })),
    [{ path: "/privacy", reason: "legal_page_not_published" }]);
  assert.match(stderr, /is unavailable until its page is in the release/u);
});

test("footer push validates the whole local document and references before the first request", async (site) => {
  const footer = authorableFooter();
  footer.bottomLinks[0].pageResourceId = resourceIdFor(ABOUT_PAGE_ID);
  const workspace = await fixture(site, footerWorkspace(footer));
  const wire = api([]);

  await assert.rejects(
    footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation),
    (error) => error?.code === "footer.target_invalid" && error?.field === "footerSettings.bottomLinks[0]",
  );
  assert.equal(wire.calls.length, 0);
});

test("theme push followed by footer push preserves both the merged remote footer and desired context", async (site) => {
  const remoteStart = authorableFooter();
  remoteStart.bottomContent.paragraphs[0].runs[0].text = "Remote content before theme push";
  const desired = authorableFooter();
  desired.context = "feature";
  const files = {
    ...themeWorkspace({ footerSettings: desired }),
    ...footerWorkspace(desired),
  };
  files[".taproot-site-manifest.json"].presentation = presentationManifestEntry(PRESENTATION_REVISION);
  const workspace = await fixture(site, files);
  let remote = remoteStart;
  let revision = PRESENTATION_REVISION;
  const wire = api([
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: () => presentationReply({ revision, footerSettings: remote }),
    },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => {
        assert.equal(call.body.expectedRevision, revision);
        assert.equal("expectedFooterDraftHash" in call.body, false);
        remote = projectFooterSettingsForWorkspace({ ...remote, context: call.body.footerContext });
        revision = NEXT_PRESENTATION_REVISION;
        return { applied: true, presentation: presentationReply({ revision, footerSettings: remote }) };
      },
    },
    {
      method: "POST",
      pattern: FOOTER_SETTINGS,
      reply: (call) => {
        assert.equal(call.body.expectedFooterDraftHash, footerManifestEntry(remote).expectedDraftHash);
        remote = projectFooterSettingsForWorkspace({ ...call.body.footerSettings, context: remote.context });
        return { footerSettings: remote, presentationRevision: revision };
      },
    },
  ]);

  await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  const document_ = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  assert.equal(
    document_.settings.footerSettings.bottomContent.paragraphs[0].runs[0].text,
    "Remote content before theme push",
  );
  document_.settings.footerSettings.bottomContent.paragraphs[0].runs[0].text = "Footer content after theme push";
  await writeFile(
    workspacePath(workspace, "settings/site-publishing-preferences.json"),
    `${JSON.stringify(document_, undefined, 2)}\n`,
  );
  await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);

  assert.equal(remote.bottomContent.paragraphs[0].runs[0].text, "Footer content after theme push");
  assert.equal(remote.context, desired.context);
});

test("footer push followed by theme push preserves the footer edit while applying later context decisions", async (site) => {
  const initial = authorableFooter();
  const files = {
    ...themeWorkspace({ footerSettings: initial }),
    ...footerWorkspace(initial),
  };
  files[".taproot-site-manifest.json"].presentation = presentationManifestEntry(PRESENTATION_REVISION);
  const workspace = await fixture(site, files);
  let remote = initial;
  // A content save retains the presentation revision while refreshing its own token.
  let revision = PRESENTATION_REVISION;
  const wire = api([
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: () => presentationReply({ revision, footerSettings: remote }),
    },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => {
        assert.equal(call.body.expectedRevision, revision);
        remote = projectFooterSettingsForWorkspace({ ...remote, context: call.body.footerContext });
        revision = "e".repeat(64);
        return { applied: true, presentation: presentationReply({ revision, footerSettings: remote }) };
      },
    },
    {
      method: "POST",
      pattern: FOOTER_SETTINGS,
      reply: (call) => {
        assert.equal(call.body.expectedFooterDraftHash, footerManifestEntry(remote).expectedDraftHash);
        remote = projectFooterSettingsForWorkspace({ ...call.body.footerSettings, context: remote.context });
        const previousPresentationRevision = revision;
        return { footerSettings: remote, presentationRevision: revision, previousPresentationRevision };
      },
    },
  ]);

  const document_ = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  document_.settings.footerSettings.bottomContent.paragraphs[0].runs[0].text = "Footer content first";
  await writeFile(
    workspacePath(workspace, "settings/site-publishing-preferences.json"),
    `${JSON.stringify(document_, undefined, 2)}\n`,
  );
  await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);
  assert.equal(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).presentation.revision,
    PRESENTATION_REVISION,
  );

  const afterFooter = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  afterFooter.settings.footerSettings.context = "feature";
  await writeFile(
    workspacePath(workspace, "settings/site-publishing-preferences.json"),
    `${JSON.stringify(afterFooter, undefined, 2)}\n`,
  );
  await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  assert.equal(remote.bottomContent.paragraphs[0].runs[0].text, "Footer content first");
  assert.equal(remote.context, "feature");
});

test("pull never writes outside the workspace, whatever path the server reports", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: { pages: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "../../escape" })], nextPageToken: "" },
    },
    { method: "GET", pattern: PAGE_BY_ID, reply: freeFormPageDetail(ABOUT_PAGE_ID, "text") },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "pull" });
  await pull(invocation);

  // The traversal-shaped path names the file after the page id instead, and the
  // manifest keeps the true path so a later push still targets the right page.
  assert.equal(await workspaceHas(workspace, `pages/${ABOUT_PAGE_ID}.pm.json`), true);
  // config-home is the fixture's own XDG_CONFIG_HOME, not something pull wrote:
  // what this pins is that the escape attempt created nothing beside them.
  assert.deepEqual((await readdir(workspace.root)).sort(), ["config-home", "project"]);
  assert.deepEqual((await readdir(workspace.project)).sort(), ["site", "taproot-site.json"]);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].path, "../../escape");
});

test("pull gives two pages that want the same file name distinct files", async (site) => {
  const workspace = await fixture(site);
  // The home page ("" -> index) and a page literally at path "index" both want
  // pages/index.pm.json. One clobbering the other would put one page's body
  // under the other's name and leave only one of them reachable from a push.
  const collidingPages = [
    pageSummary({ pageId: ABOUT_PAGE_ID, path: "index", title: "Index" }),
    pageSummary({ pageId: HOME_PAGE_ID, path: undefined, title: "Home" }),
  ];
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: collidingPages, nextPageToken: "" } },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: (call) => freeFormPageDetail(call.pathname.split("/").pop(), BODY_MARKER),
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    {
      method: "PATCH",
      pattern: PAGE_BY_ID,
      reply: (call) => draftSummary(call.body.pageId, call.body.path),
    },
  ]);
  const pulled = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(pulled.pages.bodies, 2);
  await touchPulledSources(workspace);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const files = new Map(manifest.pages.map((entry) => [entry.pageId, entry.file]));
  // The seeded home page keeps `index` whatever order the listing arrived in;
  // the contender falls back to its own page id, which nothing else can claim.
  assert.equal(files.get(HOME_PAGE_ID), "pages/index.pm.json");
  assert.equal(files.get(ABOUT_PAGE_ID), `pages/${ABOUT_PAGE_ID}.pm.json`);
  assert.equal(new Set(files.values()).size, 2);
  assert.equal(await workspaceHas(workspace, "pages/index.pm.json"), true);
  assert.equal(await workspaceHas(workspace, `pages/${ABOUT_PAGE_ID}.pm.json`), true);

  // Both round-trip: the manifest maps each file back to its own page, so a
  // push updates two pages rather than one.
  const pushed = await pagesPush(
    invoke(workspace, wire, {
      verb: "pages push",
      content: contentStub().module,
    }).invocation,
  );
  assert.equal(pushed.pages.updated, 2);
  assert.equal(pushed.pages.created, 0);
  assert.deepEqual(
    wire.matching("PATCH", PAGE_BY_ID).map((call) => [call.body.pageId, call.body.path]).sort(),
    [[ABOUT_PAGE_ID, "index"], [HOME_PAGE_ID, ""]].sort(),
  );
});

test("a pull whose redirect-map read answers 404 fails and writes nothing", async (site) => {
  const workspace = await fixture(site, {});
  const wire = api([
    { method: "GET", pattern: REDIRECT_MAP, reply: () => new Response("", { status: 404 }) },
    ...trackedRoutes({ body: paragraphDocument(BODY_MARKER) }),
  ]);

  await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation), (error) => error?.httpStatus === 404);

  assert.deepEqual(await readdir(workspace.workspaceDir, { recursive: true }), []);
});

test("a failed redirect-map read strands nothing: pull refuses before its first workspace write", async (site) => {
  const workspace = await fixture(site, {});
  const wire = api([
    { method: "GET", pattern: REDIRECT_MAP, reply: () => new Response("", { status: 500 }) },
    ...trackedRoutes({ body: paragraphDocument(BODY_MARKER) }),
  ]);

  await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation));

  assert.equal(await workspaceHas(workspace, ".taproot-site-manifest.json"), false);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  assert.equal(await workspaceHas(workspace, "nav.json"), false);
});

test("pull keeps a tracked Markdown source instead of writing a competing document beside it", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const wire = api(trackedRoutes({ body: paragraphDocument(BODY_MARKER) }));

  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  // The sibling `.pm.json` is the whole of SHY residual R4: it made every pull
  // leave two sources for one path, and the next push refused on the pair.
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  assert.equal(await readWorkspaceText(workspace, "pages/about.md"), ABOUT_MARKDOWN);
  assert.equal(result.pages.tracked, 1);
  assert.equal(result.pages.bodies, 0);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].file, "pages/about.md");
  assert.equal(manifest.pages[0].sourceFormat, "markdown");
  assert.match(manifest.pages[0].baseline.remoteHash, /^sha256:[0-9a-f]{64}$/u);
  assert.match(manifest.pages[0].baseline.sourceHash, /^sha256:[0-9a-f]{64}$/u);

  // The site's own document is still snapshotted — as internal state, where
  // nothing discovers it as a page or sends it back.
  const baseline = await readWorkspaceJson(workspace, ABOUT_BASELINE_FILE);
  assert.equal(baseline.content[0].content[0].text, BODY_MARKER);
});

test("TR00622 repeated pull, edit, and targeted push never grow a second source for one page", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));

  // The loop SHY0019 actually ran: pull for current state, edit the Markdown,
  // push that one path. It used to need a manual `rm` between every iteration.
  for (const round of [0, 1, 2]) {
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
    await writeFile(
      workspacePath(workspace, "pages/about.md"),
      `---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\nRound ${round}.\n`,
    );
    const pushed = await pagesPush(
      invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
    );
    assert.equal(pushed.pages.updated, 1);
    assert.equal(pushed.pages.selection, "targeted");
  }

  // And a pull that follows a push with no local edit is not a conflict
  // either: the baseline the push recorded is the local half only, because
  // what the site hands back is not comparable with what was sent.
  const settled = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(settled.pages.tracked, 1);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  assert.equal(state.body.content[0].content[0].text, "Round 2.");
});

test("pull repairs a version-4 workspace that already tracks a Markdown source", async (site) => {
  const legacy = manifestFixture([trackedAboutEntry()]);
  legacy.manifestVersion = 4;
  delete legacy.pages[0].sourceFormat;
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": legacy,
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const wire = api(trackedRoutes({ body: paragraphDocument(BODY_MARKER) }));

  // Every other verb refuses an old manifest outright. Pull is the verb that
  // repairs one, so it honors the `pageId -> file` mapping it can still read
  // rather than making the workspace grow the sibling one more time.
  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(result.pages.tracked, 1);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.manifestVersion, 9);
  assert.equal(manifest.pages[0].file, "pages/about.md");
  assert.equal(manifest.pages[0].sourceFormat, "markdown");
});

test("pull refuses, and changes nothing, when the site edited a page this workspace authors as Markdown", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const reconciled = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].baseline;

  // Somebody edited the page in the browser. Markdown is one-way, so there is
  // no honest way to make the workspace represent this.
  state.body = paragraphDocument("edited on the site");
  await assert.rejects(
    pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) =>
      error?.code === "pages.pull_conflict"
      && error?.field === "pages/about.md"
      && error.message.includes(ABOUT_BASELINE_FILE)
      && /pages push about/u.test(error.message),
  );

  // Both revisions survive, and the manifest still records what was actually
  // reconciled rather than quietly adopting the site's new document.
  assert.equal(await readWorkspaceText(workspace, "pages/about.md"), ABOUT_MARKDOWN);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  assert.equal(
    (await readWorkspaceJson(workspace, ABOUT_BASELINE_FILE)).content[0].content[0].text,
    "edited on the site",
  );
  assert.deepEqual((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].baseline, reconciled);
});

test("pull names the local edit too when both sides of a Markdown page moved", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  state.body = paragraphDocument("edited on the site");
  await writeFile(workspacePath(workspace, "pages/about.md"), `${ABOUT_MARKDOWN}\nEdited locally.\n`);

  await assert.rejects(
    pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error?.code === "pages.pull_conflict" && /and in this workspace/u.test(error.message),
  );
});

test("deleting the tracked Markdown source is the documented way out of a pull conflict", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  state.body = paragraphDocument("edited on the site");
  await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation), { code: "pages.pull_conflict" });

  // The recovery the refusal names: give up the Markdown source, and pull
  // adopts the site's document as this page's one source.
  await rm(workspacePath(workspace, "pages/about.md"));
  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(result.pages.tracked, 0);
  assert.equal(result.pages.bodies, 1);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].file, "pages/about.pm.json");
  assert.equal(manifest.pages[0].sourceFormat, "prosemirror");
  assert.equal(
    (await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text,
    "edited on the site",
  );
  // The page's own source now holds the site's document, so the second copy of
  // it under internal state is retired rather than left to go stale.
  assert.equal(await workspaceHas(workspace, ABOUT_BASELINE_FILE), false);
});

test("pull keeps unpushed edits to a tracked ProseMirror source and still refreshes an untouched one", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), true);

  // An untouched source is refreshed, exactly as the documented pulled-source
  // behavior always did.
  state.body = paragraphDocument("second revision");
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(
    (await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text,
    "second revision",
  );

  // An edited one is not. It is work no push has sent yet, and overwriting it
  // would destroy it without ever saying so.
  await writeFile(
    workspacePath(workspace, "pages/about.pm.json"),
    `${JSON.stringify(paragraphDocument("local draft"), undefined, 2)}\n`,
  );
  const { invocation, progress } = invoke(workspace, wire, { verb: "pull" });
  await pull(invocation);
  assert.equal((await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text, "local draft");
  assert.ok(progress.some((line) => line.includes("Kept the local edits in 'pages/about.pm.json'")));
  // The site's own document is preserved as internal state, because the
  // workspace source no longer holds it.
  assert.equal(
    (await readWorkspaceJson(workspace, ABOUT_BASELINE_FILE)).content[0].content[0].text,
    "second revision",
  );
});

test("pages push warns about autolinks only in the pages it sends, real push included (TR01198)", async (site) => {
  const autolinked = (text) => ({
    type: "doc",
    content: [{
      type: "paragraph",
      content: [
        { type: "text", text: "ASP.NET", marks: [{ type: "link", attrs: { href: "http://ASP.NET" } }] },
        { type: "text", text },
      ],
    }],
  });
  const workspace = await fixture(site);
  const state = { body: autolinked(" Core") };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const pushAbout = () =>
    pagesPush(
      invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
    );
  // Unchanged since the pull: nothing is sent, so nothing is re-reported.
  assert.equal((await pushAbout()).linkWarnings, undefined);
  await writeFile(
    workspacePath(workspace, "pages/about.pm.json"),
    `${JSON.stringify(autolinked(" Core, edited"), undefined, 2)}\n`,
  );
  const pushed = await pushAbout();
  assert.equal(pushed.pages.updated, 1);
  assert.deepEqual(pushed.linkWarnings.items.map((item) => [item.file, item.text]), [["pages/about.pm.json", "ASP.NET"]]);
});

test("pages meta set changes a .pm.json page's description, pull keeps it, and push sends it (TR01194)", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const set = await VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "/about/", metaDescription: "Small classes." })
      .invocation,
  );
  assert.equal(set.changed, true);
  assert.deepEqual(set.page, {
    path: "about",
    file: "pages/about.pm.json",
    title: "About us",
    description: "Small classes.",
  });
  assert.match(set.nextStep, PAGE_CHANGE_SEQUENCE("about"));

  // The site has not moved, so a pull keeps the local edit rather than
  // restoring the site's description.
  const { invocation, progress } = invoke(workspace, wire, { verb: "pull" });
  await pull(invocation);
  const entry = () => readWorkspaceJson(workspace, ".taproot-site-manifest.json")
    .then((manifest) => manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID));
  assert.equal((await entry()).description, "Small classes.");
  assert.ok(progress.some((line) => line.includes("Kept the local page settings")));

  await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  );
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).at(-1).body.shortDescription, "Small classes.");
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal((await entry()).description, "Small classes.");
});

test("a free-form .pm.json page's share image is pulled, set, cleared and pushed from its manifest entry (TR01666)", async (site) => {
  const next = "66666666-6666-4666-8666-666666666666";
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER), shareImageId: IMAGE_ID };
  const wire = api(trackedRoutes(state));
  const run = () => pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const push = () => pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation);
  const set = (metaShareImage) => VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaShareImage }).invocation,
  );
  const entry = async () => (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  const sent = () => wire.matching("PATCH", PAGE_BY_ID).map((call) => call.body.shareImageId);

  await run();
  assert.equal((await entry()).shareImageId, IMAGE_ID);
  await push();
  assert.deepEqual(sent(), [], "a pulled page is unchanged");

  assert.equal((await set(next)).page.shareImageId, next);
  await push();
  assert.equal((await entry()).shareImageId, next);

  await set("");
  await push();
  assert.deepEqual(sent(), [next, ""]);
  assert.equal(Object.hasOwn(await entry(), "shareImageId"), false);
  await run();
  await push();
  assert.equal(sent().length, 2);
});

test("a Markdown free-form page's shareImage follows the uploaded bytes and clears (TR01666)", async (site) => {
  const next = "66666666-6666-4666-8666-666666666666";
  const source = (value) => `---\ntitle: About us\npath: about\ndescription: Who we are\nshareImage: ${value}\n---\n\nHello.\n`;
  const media = (imageId) => ({
    mediaManifestVersion: 2, siteId: SITE_ID,
    media: { "media/share.png": { imageId, width: 10, height: 10, src: "", urls: [] } },
  });
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    ".taproot-site-media.json": media(IMAGE_ID),
    "pages/about.md": source("media/share.png"),
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  const run = () => pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const push = () => pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  const sent = () => wire.matching("PATCH", PAGE_BY_ID).map((call) => call.body.shareImageId);
  const write = (file, text) => writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(text));

  await run();
  await push();
  await push();
  assert.deepEqual(sent(), [IMAGE_ID]);

  await write(".taproot-site-media.json", JSON.stringify(media(next)));
  await push();
  assert.deepEqual(sent(), [IMAGE_ID, next]);

  await write("pages/about.md", source('""'));
  await push();
  assert.deepEqual(sent(), [IMAGE_ID, next, ""]);
});

test("pages push and its dry run warn about a typed shareImageId the media manifest does not have (TR01666)", async (site) => {
  const unlisted = "66666666-6666-4666-8666-666666666666";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ file: "pages/story.pm.json", path: "story", title: "Story" }]),
    "pages/story.pm.json": { template: "article", shareImageId: unlisted, data: { body: paragraphDocument("Once.") } },
  });
  for (const arguments_ of [["pages", "push", "--dry-run"], ["pages", "push"]]) {
    const { exitCode, result, stderr, wire } = await runSite(workspace, arguments_, [
      ...pushRoutes(), imageReadRoute({ [unlisted]: { defaultDescription: "Shared" } }),
    ]);
    assert.equal(exitCode, 0, stderr);
    assert.deepEqual(
      result.siteHealthPrecheck.shareImageFindings.items.map(({ file, imageId, detail }) => [file, imageId, detail]),
      [["pages/story.pm.json", unlisted, "small"]],
    );
    assert.match(stderr, /has a share image smaller than 1200/u);
    if (!arguments_.includes("--dry-run")) assert.equal(wire.matching("POST", PAGES_COLLECTION)[0].body.shareImageId, unlisted);
  }
});

test("a local metadata edit conflicts with a site edit instead of being overwritten (TR01194)", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaTitle: "About the studio" }).invocation,
  );
  state.description = "Edited in the app";
  await assert.rejects(
    pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error?.code === "pages.pull_conflict",
  );
});

test("pages meta set refuses what it cannot set and warns on a long description (TR01194)", async (t) => {
  await t.test("a Markdown page points at its front matter", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
      "pages/about.md": ABOUT_MARKDOWN,
    });
    await assert.rejects(
      VERB_HANDLERS["pages meta set"](
        invoke(workspace, api([]), { verb: "pages meta set", metaPagePath: "about", metaTitle: "X" }).invocation,
      ),
      (error) => error?.code === "pages.meta_markdown",
    );
  });
  await t.test("an unknown path is named", async (site) => {
    const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]) });
    await assert.rejects(
      VERB_HANDLERS["pages meta set"](
        invoke(workspace, api([]), { verb: "pages meta set", metaPagePath: "nowhere", metaTitle: "X" }).invocation,
      ),
      (error) => error?.code === "pages.meta_page_unknown" && error?.field === "nowhere",
    );
  });
  await t.test("a legal page's description is refused, since Taproot drops it (TR01433)", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([{ file: LEGAL_SOURCE, path: "terms", title: "Terms", templateType: "TEMPLATE_TYPE_LEGAL" }]),
      [LEGAL_SOURCE]: legalDocument(),
    });
    await assert.rejects(
      VERB_HANDLERS["pages meta set"](
        invoke(workspace, api([]), { verb: "pages meta set", metaPagePath: "terms", metaDescription: "Our terms." }).invocation,
      ),
      (error) => error?.code === "pages.legal_description_unsupported",
    );
  });
  await t.test("over 1000 characters is refused; over 160 is warned about", async (site) => {
    const workspace = await fixture(site);
    const wire = api(trackedRoutes({ body: paragraphDocument(BODY_MARKER) }));
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    await assert.rejects(
      VERB_HANDLERS["pages meta set"](
        invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaDescription: "x".repeat(1001) })
          .invocation,
      ),
      (error) => error?.code === "pages.description_too_long",
    );
    const { invocation, progress } = invoke(workspace, wire, {
      verb: "pages meta set",
      metaPagePath: "about",
      metaDescription: "x".repeat(161),
    });
    const result = await VERB_HANDLERS["pages meta set"](invocation);
    assert.equal(result.descriptionWarnings.items[0].length, 161);
    assert.ok(progress.some((line) => line.includes("consider shortening it")));
  });
});

test("pages meta set from the command line reaches the workspace, trimmed (TR01194)", async (site) => {
  const workspace = await fixture(site);
  const wire = api(trackedRoutes({ body: paragraphDocument(BODY_MARKER) }));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const set = await cliRun(workspace, [
    "pages",
    "meta",
    "set",
    "about",
    "--title",
    "  About the studio ",
    "--description",
    "Small classes.",
  ], wire);
  assert.equal(set.exitCode, 0, set.stderr);
  assert.equal(set.result.changed, true);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const entry = manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID);
  assert.deepEqual([entry.title, entry.description], ["About the studio", "Small classes."]);
});

test("pages meta set refuses an empty request and a page whose source is gone (TR01194)", async (site) => {
  const workspace = await fixture(site);
  const wire = api(trackedRoutes({ body: paragraphDocument(BODY_MARKER) }));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await assert.rejects(
    VERB_HANDLERS["pages meta set"](invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about" }).invocation),
    (error) => error?.code === "pages.meta_nothing_to_set",
  );
  await rm(workspacePath(workspace, "pages/about.pm.json"));
  await assert.rejects(
    VERB_HANDLERS["pages meta set"](
      invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaTitle: "X" }).invocation,
    ),
    (error) => error?.code === "pages.meta_source_missing",
  );
});

test("a metadata-only conflict says the title, path or description moved, not the file (TR01194)", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaDescription: "Mine" }).invocation,
  );
  state.body = paragraphDocument("edited in the app");
  await assert.rejects(
    pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) =>
      error?.code === "pages.pull_conflict"
      && error.message.includes("pages meta set")
      && error.message.includes("drops those local page settings"),
  );
  // The refusal says the site's version is preserved; it must be the new one.
  assert.equal(
    (await readWorkspaceJson(workspace, ABOUT_BASELINE_FILE)).content[0].content[0].text,
    "edited in the app",
  );
});

test("new tracked .pm.json pages preserve metadata through validate, push and pull", async (t) => {
  for (const typed of [false, true]) {
    await t.test(typed ? "article" : "free-form", async (site) => {
      const file = "pages/new.pm.json";
      const document = paragraphDocument("My new draft.");
      const templateType = typed ? "TEMPLATE_TYPE_ARTICLE" : "TEMPLATE_TYPE_FREE_FORM";
      const files = wholeWorkspace({ uploaded: true, files: {
        [file]: typed ? { template: "article", data: { body: document } } : document,
      } });
      files[".taproot-site-manifest.json"].pages.push({ file, path: "new", title: "Draft" });
      const workspace = await fixture(site, files);
      let stored;
      const summary = () => draftSummary(NEW_PAGE_ID, "new", {
        title: stored.title, templateType, authorRef: stored.author, authorDisplayName: "Jane Doe",
        displayAuthor: stored.displayAuthor,
      });
      const wire = api([
        authorsRoute(DISPLAY_AUTHORS),
        { method: "GET", pattern: PAGES_LIST, reply: () => ({ pages: stored === undefined ? [] : [summary()] }) },
        { method: "POST", pattern: PAGES_COLLECTION, reply: ({ body }) => {
          stored = body;
          return summary();
        } },
        { method: "GET", pattern: PAGE_BY_ID, reply: () => ({
          ...summary(), shortDescription: stored.shortDescription, template: stored.template,
          ...(typed ? { authoredTagSnapshot: EMPTY_TAG_SNAPSHOT } : {}),
        }) },
        { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
        { method: "GET", pattern: SETTINGS, reply: {} },
      ]);
      const entry = async () => (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages
        .find((page) => page.path === "new");
      const set = await cliRun(workspace, ["pages", "meta", "set", "new", "--title", "First title",
        "--description", "First description", "--author", "jane-doe", "--display-author", "jane-doe"]);
      assert.equal(set.exitCode, 0, set.stderr);
      assert.equal((await entry()).baseline, undefined);
      assert.equal((await entry()).displayAuthor, typed ? undefined : "jane-doe");
      assert.equal((await readWorkspaceJson(workspace, file)).displayAuthor, typed ? "jane-doe" : undefined);

      const valid = await cliRun(workspace, ["validate"]);
      assert.equal(valid.exitCode, 0, valid.stderr);
      const pushed = await cliRun(workspace, ["pages", "push", "new"], wire);
      assert.equal(pushed.exitCode, 0, pushed.stderr);
      assert.deepEqual([stored.title, stored.shortDescription, stored.author, stored.displayAuthor],
        ["First title", "First description", "jane-doe", "jane-doe"]);
      const pulled = await cliRun(workspace, ["pull"], wire);
      assert.equal(pulled.exitCode, 0, pulled.stderr);
      const tracked = await entry();
      assert.deepEqual([tracked.pageId, tracked.title, tracked.description, tracked.author],
        [NEW_PAGE_ID, "First title", "First description", "jane-doe"]);
      assert.equal(tracked.displayAuthor, typed ? undefined : "jane-doe");
      assert.equal((await readWorkspaceJson(workspace, file)).displayAuthor, typed ? "jane-doe" : undefined);
    });
  }
});

test("pages meta set recommends a backup and pull for a tracked page missing its workspace mode", async (site) => {
  const file = "pages/about.pm.json";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ file, path: "about", pageId: ABOUT_PAGE_ID, workspaceMode: undefined }]),
    [file]: paragraphDocument("Local edit"),
  });
  const { result, stderr } = await cliRun(workspace, ["pages", "meta", "set", "about", "--description", "New"]);
  assert.equal(result.error.code, "pages.meta_page_readonly");
  assert.match(result.error.nextStep, /copy.*local edits.*taproot-site pull/u);
  assert.ok(stderr.includes(result.error.nextStep));
});

test("pages meta set keeps an explicitly read-only pending page unchanged", async (site) => {
  const file = "pages/new.pm.json";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ file, path: "new", title: "Draft", workspaceMode: "read-only" }]),
    [file]: paragraphDocument("My new draft."),
  });
  const result = await cliRun(workspace, ["pages", "meta", "set", "new", "--title", "Blocked"]);
  assert.equal(result.result.error.code, "pages.meta_page_readonly");
  assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].title, "Draft");
});

test("pages meta set refuses a page this workspace has not reconciled (TR01194)", async (site) => {
  const workspace = await fixture(site);
  const wire = api(trackedRoutes({ body: paragraphDocument(BODY_MARKER) }));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  delete manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID).baseline;
  await writeFile(
    workspacePath(workspace, ".taproot-site-manifest.json"),
    `${JSON.stringify(manifest, undefined, 2)}\n`,
  );
  await assert.rejects(
    VERB_HANDLERS["pages meta set"](
      invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaTitle: "X" }).invocation,
    ),
    (error) => error?.code === "pages.meta_unreconciled",
  );
});

test("a metadata edit survives a pull that cannot read the site's body (TR01194)", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaDescription: "Mine" }).invocation,
  );
  const readable = state.body;
  state.body = null;
  const unreadable = invoke(workspace, wire, { verb: "pull" });
  await pull(unreadable.invocation);
  assert.ok(unreadable.progress.some((line) => line.includes("has no readable body")));
  state.body = readable;
  const { invocation, progress } = invoke(workspace, wire, { verb: "pull" });
  await pull(invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID).description, "Mine");
  assert.ok(progress.some((line) => line.includes("Kept the local page settings")));
});

test("a site title adopted while a body edit is kept is not later read as a local edit (TR01194)", async (site) => {
  const workspace = await fixture(site);
  // A Taproot that reports no revision compares bodies only, so a title moved
  // on the site is adopted beside the kept body edit.
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state, { reportsRevision: false }));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await writeFile(
    workspacePath(workspace, "pages/about.pm.json"),
    `${JSON.stringify(paragraphDocument("edited here"), undefined, 2)}\n`,
  );
  state.title = "Retitled in the app";
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const { invocation, progress } = invoke(workspace, wire, { verb: "pull" });
  await pull(invocation);
  assert.ok(!progress.some((line) => line.includes("Kept the local page settings")));
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID).title, "Retitled in the app");
});

test("an over-long description refuses only a page the push sends (TR01194)", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await writeFile(
    workspacePath(workspace, "pages/notes.md"),
    `---\ntitle: Notes\npath: notes\ndescription: ${"x".repeat(1001)}\n---\n\nText.\n`,
  );
  await writeFile(
    workspacePath(workspace, "pages/about.pm.json"),
    `${JSON.stringify(paragraphDocument("edited here"), undefined, 2)}\n`,
  );
  const pushed = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  );
  assert.equal(pushed.pages.updated, 1);
  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation),
    (error) =>
      [error?.code, ...(error?.problems ?? []).map((problem) => problem.code)].includes("pages.description_too_long"),
  );
});

test("pull writes a generated page as an editable source with its identity recorded (TR01195)", async (site) => {
  const { workspace } = await pullGeneratedFolder(site);

  assert.deepEqual(await readWorkspaceJson(workspace, FOLDER_SOURCE), {
    template: "generated",
    data: {
      kind: "GENERATED_PAGE_KIND_FOLDER_INDEX",
      customTitle: "",
      breadcrumbTitle: "",
      customDescription: "",
      cardContext: "",
    },
  });
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const entry = manifest.pages.find((page) => page.pageId === FOLDER_PAGE_ID);
  assert.equal(entry.workspaceMode, "editable");
  assert.equal(entry.file, FOLDER_SOURCE);
  assert.equal(entry.templateType, "TEMPLATE_TYPE_GENERATED");
  // What the site reports is recorded for reference; the owner's own values are in the document.
  assert.equal(entry.title, "Trails");
  assert.equal(entry.description, "Pages in Trails.");
  assert.equal(entry.generated.kind, "GENERATED_PAGE_KIND_FOLDER_INDEX");
});

test("a generated page's description and introduction round-trip through pull, edit and push (TR01195)", async (site) => {
  const { workspace, wire, state } = await pullGeneratedFolder(site);
  const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
  document_.data.customDescription = "Field notes from the trails I walk most often.";
  document_.data.introductionBody = paragraphDocument("Everything I have written about walking.");
  await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);

  const pushed = await pushFolder(workspace, wire);

  assert.equal(pushed.pages.updated, 1);
  const sent = wire.matching("PATCH", PAGE_BY_ID).at(-1).body;
  assert.equal(sent.pageId, FOLDER_PAGE_ID);
  assert.equal(sent.path, "trails");
  // No custom title, so the title the site reported is sent back unchanged.
  assert.equal(sent.title, "Trails");
  assert.equal(sent.shortDescription, "Field notes from the trails I walk most often.");
  assert.equal(sent.template.templateType, "TEMPLATE_TYPE_GENERATED");
  assert.deepEqual(sent.template.generatedPageData, {
    kind: "GENERATED_PAGE_KIND_FOLDER_INDEX",
    customTitle: "",
    breadcrumbTitle: "",
    customDescription: "Field notes from the trails I walk most often.",
    cardContext: "",
    introductionBody: paragraphDocument("Everything I have written about walking."),
  });
  assert.equal("displayDate" in sent, false);
  assert.equal("coverImageId" in sent, false);
  assert.equal(state.data.customDescription, "Field notes from the trails I walk most often.");

  // The push recorded what it sent, so the next pull keeps the document and the next push has nothing to send.
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const after = await readWorkspaceJson(workspace, FOLDER_SOURCE);
  assert.equal(after.data.customDescription, "Field notes from the trails I walk most often.");
  assert.deepEqual(after.data.introductionBody, paragraphDocument("Everything I have written about walking."));
  const again = await pushFolder(workspace, wire);
  assert.equal(again.pages.unchanged, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
});

test("a custom generated title is sent as the title, and an empty one falls back to the reported title (TR01195)", async (site) => {
  const { workspace, wire } = await pullGeneratedFolder(site);
  const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
  document_.data.customTitle = "Trail notes";
  await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
  await pushFolder(workspace, wire);
  const sent = wire.matching("PATCH", PAGE_BY_ID).at(-1).body;
  assert.equal(sent.title, "Trail notes");
  assert.equal(sent.template.templateType, "TEMPLATE_TYPE_GENERATED");
  assert.equal(sent.template.generatedPageData.customTitle, "Trail notes");
  // The description is the one the site reported: the owner wrote none.
  assert.equal(sent.shortDescription, "Pages in Trails.");
});

test("a padded custom title the site trimmed leaves an untouched generated page unchanged (TR01195)", async (site) => {
  const state = {};
  generatedRoutes(state);
  state.data = { ...state.data, customTitle: "  Trail notes  " };
  state.recompute();
  const { workspace, wire } = await pullGeneratedFolder(site, state);
  const pushed = await pushFolder(workspace, wire);
  assert.equal(pushed.pages.unchanged, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("a push refuses to create, move, or re-identify a generated page (TR01195)", async (t) => {
  await t.test("a source whose page the site no longer has is not created", async (site) => {
    const { workspace } = await pullGeneratedFolder(site);
    const wire = api([
      { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
      ...pushRoutes({ live: [] }).slice(1),
    ]);
    await assert.rejects(
      pushFolder(workspace, wire),
      (error) => error?.code === "pages.generated_create" && error?.field === FOLDER_SOURCE,
    );
    assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  });
  await t.test("a different path is a move", async (site) => {
    const { workspace, wire } = await pullGeneratedFolder(site);
    const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
    manifest.pages.find((page) => page.pageId === FOLDER_PAGE_ID).path = "hikes";
    await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), `${JSON.stringify(manifest, undefined, 2)}\n`);
    await assert.rejects(
      pushFolder(workspace, wire, { pagePaths: ["hikes"] }),
      (error) => error?.code === "pages.generated_move",
    );
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  });
  await t.test("changing the kind or an identity field is refused, naming the field", async (site) => {
    const { workspace, wire } = await pullGeneratedFolder(site);
    const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
    document_.data.kind = "GENERATED_PAGE_KIND_PUBLISHED_INDEX";
    await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
    await assert.rejects(
      pushFolder(workspace, wire),
      (error) => error?.code === "pages.generated_identity" && error.message.includes("kind"),
    );
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  });
  await t.test("a Markdown source cannot declare the generated template", async (site) => {
    const { workspace, wire } = await pullGeneratedFolder(site);
    await writeFile(
      workspacePath(workspace, "pages/hand-made.md"),
      "---\ntitle: Hand made\npath: hand-made\ntemplate: generated\n---\n\nHello.\n",
    );
    await assert.rejects(
      pagesPush(
        invoke(workspace, wire, {
          verb: "pages push",
          pagePaths: ["hand-made"],
          content: contentStub().module,
        }).invocation,
      ),
      (error) => error?.code === "pages.generated_markdown",
    );
  });
  await t.test("a custom description over 1000 characters is refused, and over 160 is warned about", async (site) => {
    const { workspace, wire } = await pullGeneratedFolder(site);
    const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
    document_.data.customDescription = "x".repeat(1001);
    await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
    await assert.rejects(pushFolder(workspace, wire), (error) => error?.code === "pages.description_too_long");

    document_.data.customDescription = "x".repeat(161);
    await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
    const pushed = await pushFolder(workspace, wire);
    assert.equal(pushed.descriptionWarnings.items[0].length, 161);
  });
  await t.test("a stale reported description is not warned about when the owner wrote none", async (site) => {
    const { workspace, wire } = await pullGeneratedFolder(site, { description: "y".repeat(400) });
    const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
    document_.data.customTitle = "Trail notes";
    await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
    const pushed = await pushFolder(workspace, wire);
    assert.equal(pushed.pages.updated, 1);
    assert.equal(pushed.descriptionWarnings, undefined);
  });
});

test("a generated page's server-only title and default description are neither pulled nor sent (TR01195)", async (site) => {
  const { workspace, wire } = await pullGeneratedFolder(site);
  const pulled = await readWorkspaceJson(workspace, FOLDER_SOURCE);
  assert.equal("generatedTitle" in pulled.data, false);
  assert.equal("generatedDescription" in pulled.data, false);

  pulled.data.customDescription = "Field notes.";
  await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(pulled, undefined, 2)}\n`);
  await pushFolder(workspace, wire);
  const sent = wire.matching("PATCH", PAGE_BY_ID).at(-1).body.template.generatedPageData;
  assert.equal("generatedTitle" in sent, false);
  assert.equal("generatedDescription" in sent, false);
});

test("an introduction-only edit leaves the next push unrefused once the site recomputes its description (TR01195)", async (site) => {
  const { workspace, wire, state } = await pullGeneratedFolder(site);
  const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
  document_.data.introductionBody = paragraphDocument("Everything I have written about walking.");
  await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
  const first = await pushFolder(workspace, wire);
  assert.equal(first.pages.updated, 1);
  // The site derived the description from the introduction when it saved the draft.
  assert.equal(state.description, "Everything I have written about walking.");

  // A deploy's synchronizer recomputes the description; the draft already holds it.
  const revisionBefore = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages
    .find((page) => page.pageId === FOLDER_PAGE_ID).baseline.revision;
  state.recompute();

  document_.data.customDescription = "Field notes.";
  await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
  const second = await pushFolder(workspace, wire);

  assert.equal(second.pages.updated, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 2);
  assert.notEqual(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages.find((page) => page.pageId === FOLDER_PAGE_ID)
      .baseline.revision,
    revisionBefore,
  );
});

test("an untouched generated page never blocks a whole-workspace push (TR01195)", async (t) => {
  const handMade = "---\ntitle: Hand made\npath: hand-made\n---\n\nHello.\n";
  const routes = (state, extra = []) => [
    ...extra,
    ...generatedRoutes(state),
    { method: "POST", pattern: PAGES_COLLECTION, reply: (call) => draftSummary(NEW_PAGE_ID, call.body.path) },
  ];
  const wholePush = (workspace, wire) =>
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation);

  await t.test("its revision moved because the site renamed the tag", async (site) => {
    const { workspace, state } = await pullGeneratedFolder(site);
    await writeFile(workspacePath(workspace, "pages/hand-made.md"), handMade);
    state.data = { ...state.data, generatedTitle: "Hikes", generatedDescription: "Pages tagged with Hikes." };
    state.recompute();
    const wire = api(routes(state));

    const pushed = await wholePush(workspace, wire);

    assert.equal(pushed.pages.created, 1);
    assert.equal(pushed.pages.unchanged, 1);
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  });
  await t.test("but one the push sends still refuses a revision that moved", async (site) => {
    const { workspace, state } = await pullGeneratedFolder(site);
    const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
    document_.data.customDescription = "Mine.";
    await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
    state.data = { ...state.data, introductionBody: paragraphDocument("Theirs.") };
    state.recompute();
    const wire = api(routes(state));

    await assert.rejects(wholePush(workspace, wire), (error) =>
      [error?.code, ...(error?.problems ?? []).map((problem) => problem.code)].includes("pages.push_conflict"));
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  });
  await t.test("its page is gone: reported, nothing sent, and the other pages still go", async (site) => {
    const { workspace, state } = await pullGeneratedFolder(site);
    await writeFile(workspacePath(workspace, "pages/hand-made.md"), handMade);
    state.retired = true;
    const wire = api(routes(state));
    const progressWire = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });

    const pushed = await pagesPush(progressWire.invocation);

    assert.equal(pushed.pages.created, 1);
    assert.deepEqual(pushed.pages.staleGeneratedSources, {
      total: 1,
      items: [{ file: FOLDER_SOURCE, path: "trails" }],
    });
    assert.ok(progressWire.progress.some((line) => line.includes(FOLDER_SOURCE) && line.includes("Delete the file")));
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);

    // A dry run reports it too.
    const dry = await pagesPush(
      invoke(workspace, wire, { verb: "pages push", dryRun: true, content: contentStub().module }).invocation,
    );
    assert.equal(dry.pages.staleGeneratedSources.total, 1);

    // So does a pull, which will not delete the authored file.
    const pulling = invoke(workspace, wire, { verb: "pull" });
    const pulled = await pull(pulling.invocation);
    assert.ok(pulling.progress.some((line) => line.includes(FOLDER_SOURCE) && line.includes("no longer has")));
    // And its JSON names the file, for an agent that reads only JSON (TR01433).
    assert.deepEqual(pulled.retiredGeneratedSources, { items: [{ file: FOLDER_SOURCE, path: "trails" }], count: 1 });
    assert.equal(await workspaceHas(workspace, FOLDER_SOURCE), true);

    // After that pull, and the next, the file is still known: a whole push
    // reports it and sends the rest instead of refusing it as an unknown
    // raw document, and naming its path is still refused.
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
    assert.deepEqual(manifest.retiredGeneratedSources, [{ pageId: FOLDER_PAGE_ID, file: FOLDER_SOURCE, path: "trails" }]);
    assert.equal(manifest.pages.some((page) => page.file === FOLDER_SOURCE), false);
    await writeFile(workspacePath(workspace, "pages/hand-made.md"), handMade.replace("Hello", "Hello again"));
    const afterPull = await pagesPush(
      invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation,
    );
    assert.equal(afterPull.pages.staleGeneratedSources.total, 1);
    await assert.rejects(pushFolder(workspace, wire), (error) => error?.code === "pages.generated_create");
    // validate reads the same record (the mock site's settings fail it for
    // reasons of their own, so only this file's handling is asserted).
    const validated = await cliRun(workspace, ["validate"]);
    assert.ok(validated.stderr.includes(`'${FOLDER_SOURCE}' is the source of a generated page the site no longer has`));
    assert.ok(!validated.stderr.includes("pages.metadata_missing"), validated.stderr);

    // Deleting the file ends the record.
    await rm(workspacePath(workspace, FOLDER_SOURCE));
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    assert.equal(
      (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).retiredGeneratedSources,
      undefined,
    );
  });
  await t.test("its page is of a kind this release retired: reported stale, not refused as unknown", async (site) => {
    // TR01308: a workspace pulled a /places page before the release that retired the kind.
    const { workspace, state } = await pullGeneratedFolder(site);
    const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
    document_.data = {
      ...document_.data,
      kind: "GENERATED_PAGE_KIND_PLACES_CITY",
      countryCode: "us",
      regionCode: "wa",
      citySlug: "seattle",
      categorySlug: "",
    };
    await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
    await writeFile(workspacePath(workspace, "pages/hand-made.md"), handMade);
    state.retired = true;
    const wire = api(routes(state));

    const pushed = await wholePush(workspace, wire);

    assert.equal(pushed.pages.created, 1);
    assert.equal(pushed.pages.staleGeneratedSources.total, 1);
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  });
  await t.test("an unknown or misspelled kind is a bad document, never mistaken for a retired page", async (site) => {
    for (const kind of ["GENERATED_PAGE_KIND_UNKNOWN", "GENERATED_PAGE_KIND_FOLDER_INDX"]) {
      const { workspace, state } = await pullGeneratedFolder(site);
      const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
      document_.data = { ...document_.data, kind };
      await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
      const wire = api(routes(state));

      await assert.rejects(wholePush(workspace, wire), (error) => error?.code === "pages.document_shape", kind);
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0, kind);
    }
  });
  await t.test("its page is of a retired kind the site has not synchronized away yet: still stale, and refused by path", async (site) => {
    // Until the site's next synchronization the retired page is still listed, so the
    // target exists; the kind alone decides.
    const { workspace, state } = await pullGeneratedFolder(site);
    const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
    document_.data = { ...document_.data, kind: "GENERATED_PAGE_KIND_PLACES_CATEGORY", categorySlug: "cafe" };
    await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
    await writeFile(workspacePath(workspace, "pages/hand-made.md"), handMade);
    const wire = api(routes(state));

    const pushed = await wholePush(workspace, wire);

    assert.equal(pushed.pages.created, 1);
    assert.deepEqual(pushed.pages.staleGeneratedSources, { total: 1, items: [{ file: FOLDER_SOURCE, path: "trails" }] });
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
    await assert.rejects(pushFolder(workspace, wire), (error) =>
      error?.code === "pages.generated_create" && /no longer publishes/u.test(error.message));
  });
  await t.test("its page is gone and the path was asked for: refused", async (site) => {
    const { workspace, state } = await pullGeneratedFolder(site);
    state.retired = true;
    const wire = api(routes(state));

    await assert.rejects(
      pushFolder(workspace, wire),
      (error) => error?.code === "pages.generated_create" && error?.field === FOLDER_SOURCE,
    );
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
    assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  });
});

test("a generated page recreated at a retired page's path never writes over its source (TR01195)", async (site) => {
  const { workspace, state } = await pullGeneratedFolder(site);
  const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
  document_.data.customDescription = "Unpushed words.";
  const edited = `${JSON.stringify(document_, undefined, 2)}\n`;
  await writeFile(workspacePath(workspace, FOLDER_SOURCE), edited);

  // Retired and recreated between two pulls: a new page id at the same path.
  const recreatedId = "6f2d7c1e-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
  state.pageId = recreatedId;
  const wire = api(generatedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(await readFile(workspacePath(workspace, FOLDER_SOURCE), "utf8"), edited);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.deepEqual(manifest.retiredGeneratedSources, [{ pageId: FOLDER_PAGE_ID, file: FOLDER_SOURCE, path: "trails" }]);
  const recreated = manifest.pages.find((page) => page.pageId === recreatedId);
  assert.equal(recreated.file, `pages/${recreatedId}.pm.json`);

  // A push by that path sends the new page's own source.
  const pushed = await pushFolder(workspace, wire);
  assert.equal(pushed.pages.unchanged, 1);
});

test("a bounded listing keeps a generated source it cannot see, and a full one gives it back (TR01195)", async (site) => {
  const { workspace, state } = await pullGeneratedFolder(site);
  const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
  document_.data.customDescription = "Unpushed words.";
  const edited = `${JSON.stringify(document_, undefined, 2)}\n`;
  await writeFile(workspacePath(workspace, FOLDER_SOURCE), edited);

  // A listing the CLI cannot finish: it shows a page created at the tag's
  // path with a new id, and not the tracked one.
  const recreatedId = "6f2d7c1e-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
  const filler = (index) =>
    pageSummary({
      pageId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      path: `legal-${index}`,
      templateType: "TEMPLATE_TYPE_LEGAL",
    });
  let calls = 0;
  const bounded = {
    method: "GET",
    pattern: PAGES_LIST,
    reply: () => {
      calls += 1;
      return {
        pages: calls === 1
          ? [pageSummary({
            pageId: recreatedId,
            path: "trails",
            title: "Trails",
            templateType: "TEMPLATE_TYPE_GENERATED",
            isGenerated: true,
          })]
          : [filler(calls)],
        nextPageToken: "more",
      };
    },
  };
  const boundedState = { ...state, pageId: recreatedId };
  const boundedWire = api([bounded, ...generatedRoutes(boundedState).slice(1)]);
  const boundedPull = invoke(workspace, boundedWire, { verb: "pull" });
  await pull(boundedPull.invocation);
  assert.equal(await readFile(workspacePath(workspace, FOLDER_SOURCE), "utf8"), edited);
  assert.ok(boundedPull.progress.some((line) => line.includes("bounded listing did not include")));
  assert.deepEqual(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).retiredGeneratedSources,
    [{ pageId: FOLDER_PAGE_ID, file: FOLDER_SOURCE, path: "trails" }],
  );

  // The full listing has the tracked page after all: it takes its file back,
  // and the unpushed edit is kept rather than replaced by the site's copy.
  const fullWire = api(generatedRoutes(state));
  await pull(invoke(workspace, fullWire, { verb: "pull" }).invocation);
  assert.equal(await readFile(workspacePath(workspace, FOLDER_SOURCE), "utf8"), edited);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages.find((page) => page.pageId === FOLDER_PAGE_ID).file, FOLDER_SOURCE);
  // The page the bounded listing showed is the one this listing lacks now.
  assert.deepEqual(manifest.retiredGeneratedSources, [
    { pageId: recreatedId, file: `pages/${recreatedId}.pm.json`, path: "trails" },
  ]);
});

test("a first pull over a manifest that held generated pages as metadata only writes their sources cleanly (TR01195)", async (site) => {
  const state = {};
  const workspace = await fixture(site);
  const routes = generatedRoutes(state);
  // The workspace tracks an ordinary page whose file was renamed onto the name the generated page would prefer.
  const trackedFile = FOLDER_SOURCE;
  const tracked = { body: paragraphDocument(BODY_MARKER), path: "about" };
  const aboutRoutes = trackedRoutes(tracked);
  const combined = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: () => ({
        pages: [
          pageSummary({ pageId: ABOUT_PAGE_ID, bodyRevision: siteRevision(tracked) }),
          ...routes[0].reply().pages,
        ],
        nextPageToken: "",
      }),
    },
    {
      method: "GET",
      pattern: new RegExp(`^/api/v1/pages/${ABOUT_PAGE_ID}$`, "u"),
      reply: aboutRoutes[1].reply,
    },
    ...routes.slice(1),
  ]);
  await pull(invoke(workspace, combined, { verb: "pull" }).invocation);
  // Rewrite what that pull recorded into what an older CLI left: the generated page metadata only, no source.
  const manifestFile = ".taproot-site-manifest.json";
  const manifest = await readWorkspaceJson(workspace, manifestFile);
  const generatedEntry = manifest.pages.find((page) => page.pageId === FOLDER_PAGE_ID);
  for (const key of ["file", "sourceFormat", "baseline", "generated"]) delete generatedEntry[key];
  generatedEntry.workspaceMode = "metadata-only";
  await writeFile(workspacePath(workspace, manifestFile), `${JSON.stringify(manifest, undefined, 2)}\n`);
  await rm(workspacePath(workspace, FOLDER_SOURCE), { force: true });
  // And the ordinary page's tracked source now sits where the generated page would go.
  const aboutEntry = manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID);
  const aboutBytes = await readFile(workspacePath(workspace, aboutEntry.file));
  await mkdir(path.dirname(workspacePath(workspace, trackedFile)), { recursive: true });
  await writeFile(workspacePath(workspace, trackedFile), aboutBytes);
  await rm(workspacePath(workspace, aboutEntry.file), { force: true });
  aboutEntry.file = trackedFile;
  await writeFile(workspacePath(workspace, manifestFile), `${JSON.stringify(manifest, undefined, 2)}\n`);

  const result = await pull(invoke(workspace, combined, { verb: "pull" }).invocation);

  assert.equal(result.ok, true);
  const after = await readWorkspaceJson(workspace, manifestFile);
  const aboutAfter = after.pages.find((page) => page.pageId === ABOUT_PAGE_ID);
  const folderAfter = after.pages.find((page) => page.pageId === FOLDER_PAGE_ID);
  assert.equal(aboutAfter.file, trackedFile);
  assert.equal(folderAfter.workspaceMode, "editable");
  assert.equal(folderAfter.file, `pages/${FOLDER_PAGE_ID}.pm.json`);
  assert.equal(folderAfter.generated.kind, "GENERATED_PAGE_KIND_FOLDER_INDEX");
  assert.deepEqual(await readFile(workspacePath(workspace, trackedFile)), aboutBytes);
  assert.equal((await readWorkspaceJson(workspace, folderAfter.file)).template, "generated");
});

test("a generated page's identity is carried through a pull that cannot read its body, and a push without it is refused (TR01195)", async (site) => {
  const { workspace, wire, state } = await pullGeneratedFolder(site);
  const manifestFile = ".taproot-site-manifest.json";
  const recorded = (await readWorkspaceJson(workspace, manifestFile)).pages.find((page) => page.pageId === FOLDER_PAGE_ID)
    .generated;

  state.unreadable = true;
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const kept = (await readWorkspaceJson(workspace, manifestFile)).pages.find((page) => page.pageId === FOLDER_PAGE_ID);
  assert.deepEqual(kept.generated, recorded);
  assert.equal(kept.file, FOLDER_SOURCE);

  // A manifest entry with no record cannot prove what the file is, so an edit to its identity would pass.
  state.unreadable = false;
  const manifest = await readWorkspaceJson(workspace, manifestFile);
  delete manifest.pages.find((page) => page.pageId === FOLDER_PAGE_ID).generated;
  await writeFile(workspacePath(workspace, manifestFile), `${JSON.stringify(manifest, undefined, 2)}\n`);
  const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
  document_.data.customDescription = "Mine.";
  await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);
  await assert.rejects(
    pushFolder(workspace, wire),
    (error) => error?.code === "pages.generated_identity" && error.message.includes("pull"),
  );
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("pages meta set edits a generated page's own title and description in its source (TR01195)", async (site) => {
  const { workspace, wire } = await pullGeneratedFolder(site);

  const set = await VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, {
      verb: "pages meta set",
      metaPagePath: "trails",
      metaTitle: "Trail notes",
      metaDescription: "  Field notes.  ",
    }).invocation,
  );
  assert.equal(set.changed, true);
  assert.deepEqual(set.page, {
    path: "trails",
    file: FOLDER_SOURCE,
    title: "Trail notes",
    description: "Field notes.",
    generated: true,
  });
  const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
  assert.equal(document_.data.customTitle, "Trail notes");
  assert.equal(document_.data.customDescription, "Field notes.");
  // The manifest keeps what the site reported.
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages.find((page) => page.pageId === FOLDER_PAGE_ID).title, "Trails");

  await pushFolder(workspace, wire);
  const sent = wire.matching("PATCH", PAGE_BY_ID).at(-1).body;
  assert.equal(sent.title, "Trail notes");
  assert.equal(sent.shortDescription, "Field notes.");

  // An empty value clears the custom one, back to the generated default.
  const cleared = await VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, {
      verb: "pages meta set",
      metaPagePath: "trails",
      metaTitle: "",
      metaDescription: "",
    }).invocation,
  );
  assert.equal(cleared.changed, true);
  assert.equal((await readWorkspaceJson(workspace, FOLDER_SOURCE)).data.customDescription, "");
  assert.equal((await readWorkspaceJson(workspace, FOLDER_SOURCE)).data.customTitle, "");
  const unchanged = await VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "trails", metaDescription: "" }).invocation,
  );
  assert.equal(unchanged.changed, false);

  // The 160-character warning and the 1000-character refusal apply here too.
  await assert.rejects(
    VERB_HANDLERS["pages meta set"](
      invoke(workspace, wire, {
        verb: "pages meta set",
        metaPagePath: "trails",
        metaDescription: "x".repeat(1001),
      }).invocation,
    ),
    (error) => error?.code === "pages.description_too_long",
  );
  const warned = await VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, {
      verb: "pages meta set",
      metaPagePath: "trails",
      metaDescription: "x".repeat(161),
    }).invocation,
  );
  assert.equal(warned.descriptionWarnings.items[0].length, 161);
});

test("a folder's card colors are pulled, set and cleared with pages meta set, and sent by push (TR01474)", async (site) => {
  const { workspace, wire, state } = await pullGeneratedFolder(site, {
    data: {
      kind: "GENERATED_PAGE_KIND_FOLDER_INDEX",
      customTitle: "",
      breadcrumbTitle: "",
      customDescription: "",
      cardContext: "band",
      introductionBody: { type: "doc", content: [] },
      generatedTitle: "Trails",
      generatedDescription: "Pages in Trails.",
    },
  });
  assert.equal((await readWorkspaceJson(workspace, FOLDER_SOURCE)).data.cardContext, "band");
  await declareFolderContexts(workspace, "band", "ink");

  // The option alone is a request to set something, and the name is trimmed.
  const set = await metaSetFolder(workspace, wire, { metaCardContext: "  ink  " });
  assert.equal(set.changed, true);
  assert.equal(set.page.cardContext, "ink");
  assert.equal((await readWorkspaceJson(workspace, FOLDER_SOURCE)).data.cardContext, "ink");
  assert.equal((await metaSetFolder(workspace, wire, { metaCardContext: "ink" })).changed, false);

  await pushFolder(workspace, wire);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).at(-1).body.template.generatedPageData.cardContext, "ink");
  assert.equal(state.data.cardContext, "ink");

  // An empty name clears them, and the push says so with the empty name.
  assert.equal((await metaSetFolder(workspace, wire, { metaCardContext: "" })).changed, true);
  assert.equal((await readWorkspaceJson(workspace, FOLDER_SOURCE)).data.cardContext, "");
  await pushFolder(workspace, wire);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).at(-1).body.template.generatedPageData.cardContext, "");
  assert.equal(state.data.cardContext, "");
});

test("pages meta set checks a folder's card colors against the workspace's declared contexts, as pages push does (TR01485)", async (site) => {
  const { workspace, wire } = await pullGeneratedFolder(site);
  const before = (await readWorkspaceJson(workspace, FOLDER_SOURCE)).data.cardContext;
  // A workspace whose themes declare no context in common refuses any name, as pages push does.
  await assert.rejects(
    metaSetFolder(workspace, wire, { metaCardContext: "nope" }),
    (error) => error?.code === "settings.context_unknown" && error.field === FOLDER_SOURCE
      && error.message.includes("'trails'") && error.message.includes("none in common"),
  );
  await declareFolderContexts(workspace, "band", "ink");

  await assert.rejects(
    metaSetFolder(workspace, wire, { metaCardContext: "other" }),
    (error) => error?.code === "settings.context_unknown" && error.field === FOLDER_SOURCE
      && error.message.includes("'trails'") && error.message.includes("Declared in both themes: band, ink."),
  );
  // The refused names were not written.
  assert.equal((await readWorkspaceJson(workspace, FOLDER_SOURCE)).data.cardContext, before);

  const declared = await metaSetFolder(workspace, wire, { metaCardContext: "band" });
  assert.equal(declared.page.cardContext, "band");
  assert.equal((await metaSetFolder(workspace, wire, { metaCardContext: "" })).page.cardContext, "");
});

test("a folder change names push, approve, the Deployments page check and only then deploy (TR01485)", async (site) => {
  const { workspace, wire, state } = await pullGeneratedFolder(site);
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "pages meta set",
    metaPagePath: "trails",
    metaDescription: "Field notes.",
  });
  const set = await VERB_HANDLERS["pages meta set"](invocation);
  assert.equal(typeof set.nextStep, "string");
  assert.match(set.nextStep, PAGE_CHANGE_SEQUENCE("trails"));
  // Never the bare forms, which would push, approve or stage unrelated work.
  assert.doesNotMatch(set.nextStep, /pages push,|approve,|deploy --staging(?! only)/u);
  assert.ok(progress.some((line) => line.includes(set.nextStep)), progress.join("\n"));

  // The sequence holds through the push and the approval, with unrelated work waiting on the site.
  const pushed = await pushFolder(workspace, wire);
  assert.equal(pushed.pages.updated, 1);
  assert.match(pushed.nextStep, /^approve trails, then check the selected pages, settings groups and navigation on the site's Deployments page/u);
  state.hasDraft = true;
  state.unrelatedDraft = true;
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  manifest.pages.push({ pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md", hasDraft: true });
  await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), `${JSON.stringify(manifest, undefined, 2)}\n`);
  const [, named] = /^approve (.+?), then /u.exec(pushed.nextStep);
  await approve(invoke(workspace, wire, { verb: "approve", pagePaths: named.split(" ") }).invocation);
  assert.deepEqual(wire.matching("POST", PUBLISH_DRAFTS).map((call) => call.body.pageIds), [[FOLDER_PAGE_ID]]);
});

test("the site's refusal of a folder's card colors reaches the caller as settings.context_unknown at the page file (TR01474)", async (site) => {
  const { workspace, wire, state } = await pullGeneratedFolder(site);
  // The workspace still declares the context, which the site's themes have since lost.
  await declareFolderContexts(workspace, "band");
  await metaSetFolder(workspace, wire, { metaCardContext: "band" });
  state.refuseCardContext = "The card colors must be a color context declared in both theme schemes.";

  await assert.rejects(
    pushFolder(workspace, wire),
    (error) => error?.code === "settings.context_unknown" && error.field === FOLDER_SOURCE && error.message.includes("both theme schemes"),
  );
});

test("pages push refuses a folder's card colors the site's saved themes lack before any write, and takes them once saved (TR01474)", async (site) => {
  const { workspace, state } = await pullGeneratedFolder(site);
  // The workspace theme declares the context, but only the workspace: `apply` sends pages before the theme.
  await declareFolderContexts(workspace, "band");
  await metaSetFolder(workspace, api(generatedRoutes(state)), { metaCardContext: "band" });
  const wireWith = (formPlacementContextNames) => api([
    { method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: { formPlacementContextNames } },
    ...generatedRoutes(state),
  ]);

  const unsaved = wireWith(["quiet"]);
  await assert.rejects(
    pushFolder(workspace, unsaved),
    (error) => error?.code === "settings.context_unknown" && error.field === FOLDER_SOURCE && /theme push/u.test(error.message),
  );
  assert.deepEqual(writes(unsaved), []);

  const saved = wireWith(["band", "quiet"]);
  await pushFolder(workspace, saved);
  assert.equal(saved.matching("PATCH", PAGE_BY_ID).at(-1).body.template.generatedPageData.cardContext, "band");
});

test("only a folder takes card colors from pages meta set (TR01474)", async (site) => {
  const refused = (error) => error?.code === "pages.meta_page_readonly" && /--card-context/u.test(error.message);

  // The other generated kinds, such as the archive.
  const archive = await pullGeneratedFolder(site, {
    data: {
      kind: "GENERATED_PAGE_KIND_PUBLISHED_INDEX",
      customTitle: "",
      breadcrumbTitle: "",
      customDescription: "",
      introductionBody: { type: "doc", content: [] },
      generatedTitle: "Trails",
      generatedDescription: "Pages in Trails.",
    },
  });
  await assert.rejects(metaSetFolder(archive.workspace, archive.wire, { metaCardContext: "band" }), refused);
  assert.equal((await readWorkspaceJson(archive.workspace, FOLDER_SOURCE)).data.cardContext, "");

  // An ordinary page, even when the name is empty.
  const state = {};
  const { workspace, wire } = await pulledPersonPage(site, state);
  for (const metaCardContext of ["band", ""]) {
    await assert.rejects(
      VERB_HANDLERS["pages meta set"](
        invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaCardContext }).invocation,
      ),
      (error) => error?.code === "pages.meta_page_readonly" && /--card-context/u.test(error.message),
      JSON.stringify(metaCardContext),
    );
  }
});

test("a folder source that never named card colors sends none, so a title-only push keeps the saved ones (TR01474)", async (site) => {
  const { workspace, wire, state } = await pullGeneratedFolder(site, {
    data: {
      kind: "GENERATED_PAGE_KIND_FOLDER_INDEX",
      customTitle: "",
      breadcrumbTitle: "",
      customDescription: "",
      cardContext: "band",
      introductionBody: { type: "doc", content: [] },
      generatedTitle: "Trails",
      generatedDescription: "Pages in Trails.",
    },
  });
  // A source written before the field existed, for a folder that holds card colors.
  const document_ = await readWorkspaceJson(workspace, FOLDER_SOURCE);
  delete document_.data.cardContext;
  await writeFile(workspacePath(workspace, FOLDER_SOURCE), `${JSON.stringify(document_, undefined, 2)}\n`);

  await metaSetFolder(workspace, wire, { metaTitle: "Trail notes" });
  assert.equal(Object.hasOwn((await readWorkspaceJson(workspace, FOLDER_SOURCE)).data, "cardContext"), false);
  await pushFolder(workspace, wire);
  const sent = wire.matching("PATCH", PAGE_BY_ID).at(-1).body;
  assert.equal(sent.title, "Trail notes");
  assert.equal(Object.hasOwn(sent.template.generatedPageData, "cardContext"), false);
  assert.equal(state.data.cardContext, "band");

  // Naming the empty string is the deliberate clear.
  await metaSetFolder(workspace, wire, { metaCardContext: "" });
  await pushFolder(workspace, wire);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).at(-1).body.template.generatedPageData.cardContext, "");
  assert.equal(state.data.cardContext, "");
});

test("pages meta set will not empty an ordinary page's title (TR01195)", async (site) => {
  const workspace = await fixture(site);
  const wire = api(trackedRoutes({ body: paragraphDocument(BODY_MARKER) }));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await assert.rejects(
    VERB_HANDLERS["pages meta set"](
      invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaTitle: " " }).invocation,
    ),
    (error) => error?.code === "pages.meta_title_empty",
  );
});

test("a local edit to a generated page survives a pull and conflicts with a site change (TR01195)", async (site) => {
  const { workspace, wire, state } = await pullGeneratedFolder(site);
  await VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "trails", metaDescription: "Mine." })
      .invocation,
  );
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal((await readWorkspaceJson(workspace, FOLDER_SOURCE)).data.customDescription, "Mine.");

  state.data = { ...state.data, customDescription: "Theirs." };
  await assert.rejects(
    pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error?.code === "pages.pull_conflict" && error?.field === FOLDER_SOURCE,
  );
});

test("a hand-edited manifest title for a generated page is not local work to keep (TR01195)", async (site) => {
  const { workspace, wire } = await pullGeneratedFolder(site);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  manifest.pages.find((page) => page.pageId === FOLDER_PAGE_ID).title = "Edited by hand";
  await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), `${JSON.stringify(manifest, undefined, 2)}\n`);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const refreshed = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(refreshed.pages.find((page) => page.pageId === FOLDER_PAGE_ID).title, "Trails");
});

test("an unpushed ProseMirror edit survives every later pull, not just the first", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await writeFile(
    workspacePath(workspace, "pages/about.pm.json"),
    `${JSON.stringify(paragraphDocument("local draft"), undefined, 2)}\n`,
  );

  // The baseline records the source as of the last time it agreed with the
  // site's document, not as of the last pull. Advancing it here would make the
  // second pull read the edit as already reconciled and refresh the file
  // straight over it — silently, with nothing changed on the site at all.
  for (const round of [1, 2, 3]) {
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    assert.equal(
      (await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text,
      "local draft",
      `pull ${round} overwrote an unpushed edit`,
    );
  }

  // The divergence is still live, so a site-side edit is still a conflict
  // rather than a silent overwrite.
  state.body = paragraphDocument("edited on the site");
  await assert.rejects(
    pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error?.code === "pages.pull_conflict" && error?.field === "pages/about.pm.json",
  );

  // Pushing it is what settles the divergence: the site's body now derives
  // from these bytes, so the next pull refreshes rather than refusing.
  await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  );
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(
    (await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text,
    "local draft",
  );
});

test("a projection change between two pulls is not a remote edit", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  // The SHY production home page, exactly: the stored body never changed, but
  // every read re-signs the image's delivery URLs, so the previous
  // projected-body hash reported a remote edit whose only recoveries were to
  // re-push identical content or abandon the Markdown source.
  let signature = 0;
  const state = {
    body: decoratedDocument(BODY_MARKER, "https://images.example.test/hero.webp"),
    project: (body) => {
      signature += 1;
      return decoratedDocument(
        body.content[0].content[0].content[0].text,
        `https://images.example.test/hero.webp?sig=${signature}`,
      );
    },
  };
  const wire = api(trackedRoutes(state));

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const settled = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(settled.pages.tracked, 1);
  assert.equal(await readWorkspaceText(workspace, "pages/about.md"), ABOUT_MARKDOWN);
  assert.equal(await workspaceHas(workspace, ABOUT_OBSERVED_REVISION_FILE), false);
});

test("pull names the JSON paths at which the site's document moved", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: decoratedDocument(BODY_MARKER, "https://images.example.test/hero.webp") };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  state.body = decoratedDocument("edited on the site", "https://images.example.test/hero.webp");
  const failure = await pull(invoke(workspace, wire, { verb: "pull" }).invocation).then(
    () => undefined,
    (error) => error,
  );

  assert.equal(failure?.code, "pages.pull_conflict");
  // The list is what tells an operator whether the site gained real content or
  // only a re-signed delivery URL. Without it the refusal is unactionable.
  assert.deepEqual(failure.differences, ["$.content[0].content[0].content[0].text"]);
  assert.deepEqual(failureResult(failure).error.differences, ["$.content[0].content[0].content[0].text"]);
});

test("a title-only remote edit conflicts and reports no differing body path", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  // Stored state a body hash cannot see at all. The revision covers it, so the
  // refusal is raised — and the empty path list is what says the body is not
  // where to look.
  state.title = "About us, renamed";
  const failure = await pull(invoke(workspace, wire, { verb: "pull" }).invocation).then(
    () => undefined,
    (error) => error,
  );

  assert.equal(failure?.code, "pages.pull_conflict");
  // Compared, and identical: the empty list is the machine-readable half of
  // "the body is not where to look". Omitting it would leave this
  // indistinguishable from a conflict nothing could be compared against.
  assert.deepEqual(failure.differences, []);
  assert.deepEqual(failureResult(failure).error.differences, []);
});

test("pages push refuses a page the site changed since this workspace last reconciled with it", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const reconciled = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].baseline.revision;

  // Somebody edited the page in the browser after this workspace pulled. The
  // window between a push and the next pull is the one divergence TR00622
  // could not see, and the push used to overwrite it silently.
  state.body = paragraphDocument("edited on the site");
  const live = siteRevision(state);
  const failure = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  ).then(() => undefined, (error) => error);

  assert.equal(failure?.code, "pages.push_conflict");
  assert.equal(failure.field, "pages/about.md");
  assert.deepEqual(failure.alternatives, [reconciled, live]);
  // Fails closed: nothing was sent, so the site still holds its own edit.
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  assert.equal(state.body.content[0].content[0].text, "edited on the site");
});

test("pages delete removes a never-published page and its workspace source (TR01226)", async (site) => {
  const { workspace, wire, deleted } = await pulledDraftAbout(site);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), true);

  const result = await deleteAbout(workspace, wire);

  assert.deepEqual(deleted, [`/api/v1/pages/${ABOUT_PAGE_ID}`]);
  assert.equal(result.deleted, true);
  assert.equal(result.effect, "removed");
  assert.deepEqual(result.page, {
    path: "about",
    file: "pages/about.pm.json",
    pageId: ABOUT_PAGE_ID,
    title: "About us",
  });
  assert.equal(result.nextStep, "deploy --staging");
  // Gone from the workspace, so neither the next push nor the next pull brings it back.
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages.some((entry) => entry.pageId === ABOUT_PAGE_ID), false);
});

test("pages delete --dry-run reports the effect and sends and changes nothing (TR01226)", async (site) => {
  const { workspace, wire, deleted } = await pulledDraftAbout(site);
  const before = await readWorkspaceText(workspace, ".taproot-site-manifest.json");

  const result = await deleteAbout(workspace, wire, { dryRun: true });

  assert.equal(result.dryRun, true);
  assert.equal(result.effect, "removed");
  assert.equal(result.deleted, undefined);
  assert.deepEqual(deleted, []);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), true);
  assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), before);
});

test("pages delete refuses a page the site changed since this workspace reconciled with it (TR01226)", async (site) => {
  const { workspace, state, wire, deleted } = await pulledDraftAbout(site);
  const reconciled = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].baseline.revision;
  // Somebody edited the page in the app after the pull.
  state.body = paragraphDocument("edited on the site");

  for (const dryRun of [true, false]) {
    const failure = await deleteAbout(workspace, wire, { dryRun }).then(() => undefined, (error) => error);
    assert.equal(failure?.code, "pages.push_conflict");
    assert.deepEqual(failure.alternatives, [reconciled, siteRevision(state)]);
    assert.match(failure.message, /No page was deleted/u);
  }
  assert.deepEqual(deleted, []);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), true);
});

test("pages delete honours the revision a refused pull showed, like a push does (TR01226)", async (site) => {
  const { workspace, state, wire, deleted } = await pulledDraftAbout(site);
  state.body = paragraphDocument("edited on the site");
  await writeWorkspaceFile(
    workspace.workspaceDir,
    `.taproot-site-state/pages/${ABOUT_PAGE_ID}.revision.json`,
    Buffer.from(JSON.stringify({ pageId: ABOUT_PAGE_ID, revision: siteRevision(state) })),
  );

  const result = await deleteAbout(workspace, wire);

  assert.equal(result.deleted, true);
  assert.equal(deleted.length, 1);
  assert.equal(await workspaceHas(workspace, `.taproot-site-state/pages/${ABOUT_PAGE_ID}.revision.json`), false);
});

test("pages delete refuses a link where a workspace file should be before sending anything (TR01226)", async (site) => {
  const { workspace, wire, deleted } = await pulledDraftAbout(site);
  const baseline = workspacePath(workspace, `.taproot-site-state/pages/${ABOUT_PAGE_ID}.pm.json`);
  await mkdir(path.dirname(baseline), { recursive: true });
  await symlink(workspacePath(workspace, "pages/about.pm.json"), baseline);

  for (const dryRun of [true, false]) {
    const failure = await deleteAbout(workspace, wire, { dryRun }).then(() => undefined, (error) => error);
    assert.match(failure?.code ?? "", /^workspace\./u);
    assert.deepEqual(deleted, []);
  }
});

test("pages delete stages the removal of a page the live site serves and cleans the workspace (TR01278)", async (site) => {
  for (const summary of [
    { status: "PAGE_STATUS_PUBLISHED" },
    // A published page being edited reports a draft status; its first publication still shows.
    { ...DRAFT_ABOUT, datePublished: "2026-10-01T00:00:00Z" },
  ]) {
    const { workspace, wire, deleted } = await pulledDraftAbout(site, {
      summary,
      deleteReply: { status: "PAGE_STATUS_PUBLISHED", removalStaged: true },
    });

    const result = await deleteAbout(workspace, wire);

    assert.deepEqual(deleted, [`/api/v1/pages/${ABOUT_PAGE_ID}`]);
    assert.equal(result.effect, "removalStaged");
    assert.equal(result.removalStaged, true);
    assert.equal(result.deleted, false);
    assert.equal(result.nextStep, "deploy --staging");
    // The page is still live, but this workspace no longer tracks it, so neither a push nor a pull brings it back.
    assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  }
});

test("pages delete --dry-run says a live page would only be staged for removal (TR01278)", async (site) => {
  const { workspace, wire, deleted } = await pulledDraftAbout(site, { summary: { status: "PAGE_STATUS_PUBLISHED" } });

  const result = await deleteAbout(workspace, wire, { dryRun: true });

  assert.equal(result.effect, "removalStaged");
  assert.deepEqual(deleted, []);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), true);
});

test("pages delete only cleans the workspace for a page already staged for removal (TR01278)", async (site) => {
  const { workspace, state, wire, deleted } = await pulledDraftAbout(site, { summary: { status: "PAGE_STATUS_PUBLISHED" } });
  state.summary = { status: "PAGE_STATUS_PUBLISHED", removalStaged: true };

  const result = await deleteAbout(workspace, wire);

  assert.equal(result.effect, "alreadyRemovalStaged");
  assert.deepEqual(deleted, []);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
});

test("pull does not bring back a page staged for removal (TR01278)", async (site) => {
  const workspace = await fixture(site, {});
  const state = { body: paragraphDocument(BODY_MARKER), summary: { status: "PAGE_STATUS_PUBLISHED", removalStaged: true } };

  await pull(invoke(workspace, api(trackedRoutes(state)), { verb: "pull" }).invocation);

  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages.some((entry) => entry.pageId === ABOUT_PAGE_ID), false);
});

test("pages delete refuses a page navigation, the footer or a form still uses, naming each use (TR01226)", async (site) => {
  const resourceId = resourceIdFor(ABOUT_PAGE_ID);
  const { workspace, wire, deleted } = await pulledDraftAbout(site, {
    extraRoutes: [{
      method: "GET",
      pattern: NAVIGATION,
      reply: {
        navItems: [{
          id: navId(1),
          kind: "NAV_ITEM_KIND_GROUP_HEADER",
          title: "Company",
          children: [{ id: navId(2), kind: "NAV_ITEM_KIND_PAGE", title: "About", resourceId }],
        }],
      },
    }],
    files: { "forms/contact.json": { definition: { after_submit: { show: "page", page_path: "/about" } } } },
    afterPull: {
      "settings/site-publishing-preferences.json": { footer: { links: [{ id: "f1", label: "About us", pageResourceId: resourceId }] } },
    },
  });

  const failure = await deleteAbout(workspace, wire).then(() => undefined, (error) => error);

  assert.equal(failure?.code, "pages.delete_referenced");
  assert.deepEqual(failure.alternatives, [
    "navItems[0].children[0] (About)",
    "footer: About us",
    "forms/contact.json",
  ]);
  assert.deepEqual(deleted, []);
});

test("pages delete --dry-run reports tag destinations without deleting the page", async (site) => {
  const { workspace, wire, deleted } = await pulledDraftAbout(site);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const resourceId = resourceIdFor(ABOUT_PAGE_ID);
  manifest.presentation = presentationManifestEntry(PRESENTATION_REVISION, { soups: resourceId });
  await writeWorkspaceFile(workspace.workspaceDir, ".taproot-site-manifest.json", Buffer.from(JSON.stringify(manifest)));
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "pages delete", deletePagePath: "about", dryRun: true,
  });

  const result = await VERB_HANDLERS["pages delete"](invocation);

  assert.deepEqual(result.tagDestinationWarnings, {
    items: [{ setting: "tagDestinations", name: "soups", resourceId }],
    count: 1,
  });
  assert.ok(progress.some((line) => /soups.*about.*plain text/u.test(line)));
  assert.deepEqual(deleted, []);
});

test("pages delete reports redirects that land on the page without stopping (TR01226)", async (site) => {
  const { workspace, wire, deleted } = await pulledDraftAbout(site, {
    extraRoutes: [{
      method: "GET",
      pattern: REDIRECT_MAP,
      reply: {
        siteId: SITE_ID,
        revision: REDIRECT_REVISION,
        entries: [{ path: "/company", kind: "SITE_REDIRECT_KIND_REDIRECT", target: "/about", status: 301 }],
      },
    }],
  });

  const result = await deleteAbout(workspace, wire);

  assert.deepEqual(result.redirectsToPage, ["/company"]);
  assert.equal(result.redirectsToPageCount, 1);
  assert.equal(deleted.length, 1);
});

test("pages delete only cleans the workspace for a page the site already deleted (TR01226)", async (site) => {
  const { workspace, state, wire, deleted } = await pulledDraftAbout(site);
  state.summary = { status: "PAGE_STATUS_DELETED" };

  const result = await deleteAbout(workspace, wire);

  assert.equal(result.effect, "alreadyDeleted");
  assert.equal(result.deleted, false);
  assert.deepEqual(deleted, []);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
});

test("pages delete finds a form that names the page by resource id, and does not crash on one without a path (TR01226)", async (site) => {
  const resourceId = resourceIdFor(ABOUT_PAGE_ID);
  const { workspace, wire, deleted } = await pulledDraftAbout(site, {
    files: {
      "forms/contact.json": { definition: { after_submit: { show: "page", page_resource_id: resourceId } } },
      "forms/other.json": { definition: { after_submit: { show: "message", message: "Thanks" } } },
    },
  });

  const failure = await deleteAbout(workspace, wire).then(() => undefined, (error) => error);

  assert.equal(failure?.code, "pages.delete_referenced");
  assert.deepEqual(failure.alternatives, ["forms/contact.json"]);
  assert.deepEqual(deleted, []);
});

test("pages delete fails closed when a file that could name the page cannot be read (TR01226)", async (site) => {
  const resourceId = resourceIdFor(ABOUT_PAGE_ID);
  // A valid form that targets the page beside a file the forms folder will not accept.
  const { workspace, wire, deleted } = await pulledDraftAbout(site, {
    files: {
      "forms/contact.json": { definition: { after_submit: { show: "page", page_resource_id: resourceId } } },
      "forms/contact backup.json": {},
    },
  });

  const failure = await deleteAbout(workspace, wire).then(() => undefined, (error) => error);
  assert.equal(failure?.code, "pages.delete_references_unreadable");
  assert.deepEqual(deleted, []);

  // The same for a form file that is not JSON.
  await rm(workspacePath(workspace, "forms/contact backup.json"));
  await writeWorkspaceFile(workspace.workspaceDir, "forms/broken.json", Buffer.from("not json"));
  const broken = await deleteAbout(workspace, wire).then(() => undefined, (error) => error);
  assert.equal(broken?.code, "pages.delete_references_unreadable");
  assert.deepEqual(deleted, []);
});

test("pages delete refuses a hand-edited manifest entry before any request (TR01226)", async (site) => {
  const { workspace, wire, deleted } = await pulledDraftAbout(site);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const attempt = async (edit) => {
    const edited = structuredClone(manifest);
    edit(edited.pages[0]);
    await writeWorkspaceFile(workspace.workspaceDir, ".taproot-site-manifest.json", Buffer.from(JSON.stringify(edited)));
    return (await deleteAbout(workspace, wire).then(() => undefined, (error) => error))?.code;
  };

  assert.equal(await attempt((entry) => delete entry.pageId), "pages.delete_manifest_invalid");
  assert.equal(await attempt((entry) => (entry.file = "nav.json")), "pages.delete_manifest_invalid");
  assert.deepEqual(deleted, []);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), true);
});

test("pages delete refuses the 404 page and a listing too large to search (TR01226)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      trackedAboutEntry(),
      trackedAboutEntry({ pageId: HOME_PAGE_ID, resourceId: resourceIdFor(HOME_PAGE_ID), path: "404", file: "pages/404.md" }),
    ]),
  });
  const wire = api([{
    method: "GET",
    pattern: PAGES_LIST,
    // Never ends, and never lists the page: the CLI cannot tell it is gone.
    reply: { pages: [pageSummary({ pageId: NEW_PAGE_ID, path: "other" })], nextPageToken: "more" },
  }]);
  const attempt = async (deletePagePath) =>
    (await VERB_HANDLERS["pages delete"](invoke(workspace, wire, { verb: "pages delete", deletePagePath }).invocation)
      .then(() => undefined, (error) => error))?.code;

  assert.equal(await attempt("404"), "pages.delete_system");
  assert.equal(await attempt("about"), "pages.delete_list_incomplete");
  assert.equal(wire.matching("DELETE", PAGE_BY_ID).length, 0);
});

test("pages delete names an unknown outcome, and the retry finishes the cleanup (TR01226)", async (site) => {
  const { workspace, state, wire } = await pulledDraftAbout(site, {
    extraRoutes: [{ method: "DELETE", pattern: PAGE_BY_ID, reply: () => jsonResponse({ code: 13, message: "boom" }, 500) }],
  });

  const failure = await deleteAbout(workspace, wire).then(() => undefined, (error) => error);

  assert.deepEqual(failure?.completedWrites, ["page about: unknown"]);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), true);
  // The delete had in fact committed, so the retry meets the page gone and only cleans up.
  state.summary = { status: "PAGE_STATUS_DELETED" };
  const retry = await deleteAbout(workspace, wire);
  assert.equal(retry.effect, "alreadyDeleted");
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
});

test("pages delete --dry-run names no effect for a page that may be a restored draft (TR01278)", async (site) => {
  // A published page being edited and a restored draft that is not live look the same from the listing.
  const { workspace, wire, deleted } = await pulledDraftAbout(site, {
    summary: { ...DRAFT_ABOUT, datePublished: "2026-10-01T00:00:00Z" },
  });

  const result = await deleteAbout(workspace, wire, { dryRun: true });

  assert.equal(result.dryRun, true);
  assert.equal(result.effect, undefined);
  assert.deepEqual(deleted, []);
});

test("pages delete names an unreadable answer as an unknown outcome (TR01278)", async (site) => {
  const { workspace, wire } = await pulledDraftAbout(site, { deleteReply: { pageId: "" } });

  const failure = await deleteAbout(workspace, wire).then(() => undefined, (error) => error);

  assert.equal(failure?.code, "api.page_contract");
  assert.deepEqual(failure?.completedWrites, ["page about: unknown"]);
});

test("pages delete says the page was deleted when the workspace cleanup fails (TR01226)", async (t) => {
  const { workspace, wire, deleted } = await pulledDraftAbout(t);
  const pagesDirectory = workspacePath(workspace, "pages");
  await chmod(pagesDirectory, 0o555);
  let failure;
  try {
    failure = await deleteAbout(workspace, wire).then(() => undefined, (error) => error);
  } finally {
    await chmod(pagesDirectory, 0o755);
  }

  assert.equal(deleted.length, 1);
  assert.deepEqual(failure?.completedWrites, ["page about: deleted"]);
});

test("pages delete refuses what the CLI does not delete, before any request (TR01226)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      trackedAboutEntry(),
      trackedAboutEntry({ pageId: HOME_PAGE_ID, resourceId: resourceIdFor(HOME_PAGE_ID), path: "", file: "pages/index.md" }),
      trackedAboutEntry({
        pageId: NEW_PAGE_ID,
        resourceId: resourceIdFor(NEW_PAGE_ID),
        path: "news",
        templateType: "TEMPLATE_TYPE_GENERATED",
        file: "pages/news.pm.json",
        sourceFormat: "prosemirror",
      }),
      trackedAboutEntry({
        pageId: LEGAL_PAGE_ID,
        resourceId: resourceIdFor(LEGAL_PAGE_ID),
        path: "terms",
        templateType: "TEMPLATE_TYPE_LEGAL",
        file: undefined,
      }),
    ]),
  });
  const wire = api([]);
  const attempt = async (deletePagePath) =>
    (await VERB_HANDLERS["pages delete"](invoke(workspace, wire, { verb: "pages delete", deletePagePath }).invocation)
      .then(() => undefined, (error) => error))?.code;

  assert.equal(await attempt("missing"), "pages.delete_page_unknown");
  assert.equal(await attempt("/"), "pages.delete_system");
  assert.equal(await attempt("news"), "pages.delete_generated");
  assert.equal(await attempt("terms"), "pages.delete_not_authorable");
  assert.equal(wire.calls.length, 0);
});

test("pages delete takes exactly one page path (TR01226)", async () => {
  for (const arguments_ of [["pages", "delete"], ["pages", "delete", "a", "b"]]) {
    const stderr = [];
    const code = await runCli({
      arguments_,
      stdout: { write: () => true },
      stderr: { write: (chunk) => stderr.push(chunk) && true },
    });
    assert.equal(code, 2);
    assert.match(stderr.join(""), /pages\.delete_path_invalid/u);
  }
});

/**
 * The revision a push records from its own response is what lets the *next*
 * push tell "nobody else touched this page" from "someone did" without a pull
 * in between (TR00643). Pinned here because every other push test either runs
 * against a wire that reports no revision, so the guard is unarmed, or pushes
 * once.
 */
test("a push records the revision it wrote, so a second push needs no pull in between", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const first = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  );
  const second = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  );

  assert.equal(first.pages.updated, 1);
  // Nothing changed between the two pushes, so the second sends nothing.
  assert.equal(second.pages.updated, 0);
  assert.equal(second.pages.unchanged, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].baseline.revision, siteRevision(state));
});

/**
 * The page read is what supplies the revision, so its title and path are the
 * ones that revision describes (TR00643). A rename that lands between the
 * listing and the read must not be recorded beside the newer revision with the
 * older metadata, or the next push would revert it without a conflict.
 */
test("pull records a page's title and path from the read that supplied its revision", async (site) => {
  const workspace = await fixture(site, {});
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api([
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: () => ({
        pageId: ABOUT_PAGE_ID,
        status: "PAGE_STATUS_PUBLISHED",
        title: "Renamed on the site",
        path: "about-us",
        shortDescription: "Who we are",
        bodyRevision: siteRevision(state),
        template: {
          templateType: "TEMPLATE_TYPE_FREE_FORM",
          templateVersion: "1.0",
          freeFormData: { body: state.body },
        },
      }),
    },
    ...trackedRoutes(state),
  ]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const entry = manifest.pages.find((candidate) => candidate.pageId === ABOUT_PAGE_ID);
  assert.equal(entry.title, "Renamed on the site");
  assert.equal(entry.path, "about-us");
  await touchPulledSources(workspace);

  // A ProseMirror source takes its metadata from the manifest, so the next
  // push carries the rename rather than reverting it.
  await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about-us"], content: contentStub().module }).invocation,
  );
  const sent = wire.matching("PATCH", PAGE_BY_ID)[0].body;
  assert.equal(sent.title, "Renamed on the site");
  assert.equal(sent.path, "about-us");
});

test("pull records a tracked page's title and path from its read too, stripped like the listing's", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api([
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: () => ({
        pageId: ABOUT_PAGE_ID,
        status: "PAGE_STATUS_PUBLISHED",
        // A bidi override in the title is stripped, as the listing path strips it.
        title: "Renamed\u202E on the site",
        path: "/about-us/",
        shortDescription: "Who we are",
        bodyRevision: siteRevision(state),
        template: {
          templateType: "TEMPLATE_TYPE_FREE_FORM",
          templateVersion: "1.0",
          freeFormData: { body: state.body },
        },
      }),
    },
    ...trackedRoutes(state),
  ]);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const entry = manifest.pages.find((candidate) => candidate.pageId === ABOUT_PAGE_ID);
  assert.equal(entry.file, "pages/about.md");
  assert.equal(entry.title, "Renamed on the site");
  assert.equal(entry.path, "about-us");
});

/**
 * The observed-revision record a push may spend has to be removable after the
 * send, so a shape that cannot be removed is refused before any page is
 * written — never discovered after the site has changed (TR00643).
 */
test("pages push refuses before sending when the observed-revision record is not a regular file", async (testContext) => {
  const recordFile = `.taproot-site-state/pages/${ABOUT_PAGE_ID}.revision.json`;
  const shapes = [
    { name: "a directory", plant: (target) => mkdir(target, { recursive: true }) },
    {
      name: "a symlink",
      plant: async (target) => {
        await mkdir(path.dirname(target), { recursive: true });
        await symlink(path.join(path.dirname(target), "elsewhere.json"), target);
      },
    },
  ];
  for (const shape of shapes) {
    await testContext.test(shape.name, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
        "pages/about.md": ABOUT_MARKDOWN,
      });
      const state = { body: paragraphDocument(BODY_MARKER) };
      const wire = api(trackedRoutes(state));
      await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
      await shape.plant(workspacePath(workspace, recordFile));

      await assert.rejects(
        pagesPush(
          invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module })
            .invocation,
        ),
        (error) => error?.code === "workspace.not_regular",
      );
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
    });
  }
});

test("a refused pull is what unblocks its own recovery push, and only for the version it showed", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  state.body = paragraphDocument("edited on the site");
  await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation), { code: "pages.pull_conflict" });

  // The site moved again between the refusal and the push, so the operator has
  // not been shown *this* version and the push still fails closed.
  state.body = paragraphDocument("edited on the site again");
  await assert.rejects(
    pagesPush(
      invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
    ),
    { code: "pages.push_conflict" },
  );

  // Shown that version too, the documented recovery from a pull conflict —
  // push the local source to make the site match it — goes through.
  await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation), { code: "pages.pull_conflict" });
  const pushed = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  );

  assert.equal(pushed.pages.updated, 1);
  // The override is spent: nothing is left that would let the next push
  // overwrite an edit nobody has seen.
  assert.equal(await workspaceHas(workspace, ABOUT_OBSERVED_REVISION_FILE), false);
});

test("a second refusal for the same version reports the differences the first one showed", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  state.body = paragraphDocument("edited on the site");
  const first = await pull(invoke(workspace, wire, { verb: "pull" }).invocation).then(
    () => undefined,
    (error) => error,
  );

  assert.equal(first?.code, "pages.pull_conflict");
  assert.deepEqual(first.differences, ["$.content[0].content[0].text"]);

  // The refusal preserved the version it refused, overwriting the only copy the
  // comparison could be made from. A second refusal that recomputed would
  // compare that version with itself, find nothing, and tell the operator the
  // change was in the page's title, path, or description rather than its body —
  // for a page whose body is the only thing that moved.
  const second = await pull(invoke(workspace, wire, { verb: "pull" }).invocation).then(
    () => undefined,
    (error) => error,
  );

  assert.equal(second?.code, "pages.pull_conflict");
  assert.deepEqual(second.differences, first.differences);
  assert.deepEqual(failureResult(second).error.differences, first.differences);

  // A further remote edit is a different version, so the record no longer
  // applies and the comparison is redone — against the version the previous
  // refusal preserved, which is the one the operator was last shown.
  state.body = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "edited on the site" }] },
      { type: "paragraph", content: [{ type: "text", text: "and again" }] },
    ],
  };
  const third = await pull(invoke(workspace, wire, { verb: "pull" }).invocation).then(
    () => undefined,
    (error) => error,
  );

  assert.equal(third?.code, "pages.pull_conflict");
  assert.deepEqual(third.differences, ["$.content[1]"]);
});

test("a site that reports no revision still repeats the differences on the second refusal", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  // A Taproot that predates the revision contract, which the published CLI
  // meets whenever it runs ahead of the deployed API. Pull compares body hashes
  // there, and the refusal preserves the version it refused over the only copy
  // the comparison could be made from — so without a record naming that
  // version by its hash, the second refusal recomputed against the new body,
  // found nothing, and reported a body edit as a title, path, or description
  // change.
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state, { reportsRevision: false }));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  state.body = paragraphDocument("edited on the site");
  const first = await pull(invoke(workspace, wire, { verb: "pull" }).invocation).then(
    () => undefined,
    (error) => error,
  );
  const second = await pull(invoke(workspace, wire, { verb: "pull" }).invocation).then(
    () => undefined,
    (error) => error,
  );

  assert.equal(first?.code, "pages.pull_conflict");
  assert.equal(second?.code, "pages.pull_conflict");
  assert.deepEqual(first.differences, ["$.content[0].content[0].text"]);
  assert.deepEqual(second.differences, first.differences);
  assert.deepEqual(failureResult(second).error.differences, first.differences);
});

test("a version-5 manifest's superseded body hash does not refuse the pull that migrates it", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture(
      [trackedAboutEntry({
        baseline: {
          // Version 5 could only record the hash of a *projected* body, and the
          // projection moves on its own — the SHY case. Honoring it here would
          // make this Markdown page conflict on the first pull after the
          // upgrade and refuse without writing a manifest, and the documented
          // recovery, `pages push`, reads the manifest strictly and refuses a
          // version-5 one telling the operator to pull again.
          remoteHash: `sha256:${"a".repeat(64)}`,
          sourceHash: workspaceContentHash(Buffer.from(ABOUT_MARKDOWN, "utf8")),
        },
      })],
      { manifestVersion: 5 },
    ),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));

  const migrated = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(migrated.pages.tracked, 1);
  assert.equal(await readWorkspaceText(workspace, "pages/about.md"), ABOUT_MARKDOWN);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.manifestVersion, 9);
  // The migration pull establishes the revision baseline, which is what every
  // later pull compares instead of falling back to a hash again.
  assert.equal(manifest.pages[0].baseline.revision, siteRevision(state));
});

test("a version-5 manifest keeps an edited ProseMirror source through the migration pull", async (site) => {
  const edited = paragraphDocument("local draft");
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture(
      [trackedAboutEntry({
        file: "pages/about.pm.json",
        sourceFormat: "prosemirror",
        baseline: {
          remoteHash: `sha256:${"a".repeat(64)}`,
          // Kept across the version bump, unlike the hash beside it: it answers
          // a question that has not changed — whether the author has edited
          // this file since the last pull — and losing it would let this same
          // pull refresh the site's document over unpushed work.
          sourceHash: workspaceContentHash(
            Buffer.from(`${JSON.stringify(paragraphDocument(BODY_MARKER), undefined, 2)}\n`, "utf8"),
          ),
        },
      })],
      { manifestVersion: 5 },
    ),
    "pages/about.pm.json": edited,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));

  const migrated = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(migrated.pages.tracked, 1);
  assert.deepEqual(await readWorkspaceJson(workspace, "pages/about.pm.json"), edited);
});

test("a hash-only baseline of this version yields to the revision the site now reports", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry({
      // This version's manifest, recorded against a Taproot that had no
      // revision to give: `withoutSupersededRemoteHashes` never sees it, so
      // nothing else drops the projected-body hash it holds.
      baseline: {
        remoteHash: `sha256:${"a".repeat(64)}`,
        sourceHash: workspaceContentHash(Buffer.from(ABOUT_MARKDOWN, "utf8")),
      },
    })]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  // The API deploy has landed, so the site reports a revision — and the image's
  // delivery projection moved in the meantime, so the hash beside it no longer
  // matches anything. Comparing it would refuse this Markdown page's every
  // later pull, which is the SHY failure this task removes.
  let signature = 0;
  const state = {
    body: decoratedDocument(BODY_MARKER, "https://images.example.test/hero.webp"),
    project: (body) => {
      signature += 1;
      return decoratedDocument(
        body.content[0].content[0].content[0].text,
        `https://images.example.test/hero.webp?sig=${signature}`,
      );
    },
  };
  const wire = api(trackedRoutes(state));

  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(result.pages.tracked, 1);
  assert.equal(await readWorkspaceText(workspace, "pages/about.md"), ABOUT_MARKDOWN);
  // The revision baseline is established, so the next pull compares stored
  // state rather than falling back to a hash again.
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].baseline.revision, siteRevision(state));
  const settled = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(settled.pages.tracked, 1);
});

test("an oversized preserved baseline still refuses, rather than failing the pull", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const state = { body: bulkyDocument("before") };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  state.body = bulkyDocument("after");
  const failure = await pull(invoke(workspace, wire, { verb: "pull" }).invocation).then(
    () => undefined,
    (error) => error,
  );

  // The conflict is still the outcome, and the record that keeps the refusal's
  // own recovery push reachable is still written. A `workspace.file_too_large`
  // here would replace both.
  assert.equal(failure?.code, "pages.pull_conflict");
  // Nothing was compared, so the refusal claims nothing about where the change
  // is — as distinct from the empty list, which claims the body is unchanged.
  assert.equal(failure.differences, undefined);
  assert.equal("differences" in failureResult(failure).error, false);
  assert.equal(await workspaceHas(workspace, ABOUT_OBSERVED_REVISION_FILE), true);
});

test("an oversized preserved baseline does not fail an ordinary refresh", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  // What an earlier refusal of a since-shrunk body leaves behind: internal
  // state past the single-document limit, beside a source file that still holds
  // exactly what pull wrote and so has nothing to protect.
  await mkdir(path.dirname(workspacePath(workspace, ABOUT_BASELINE_FILE)), { recursive: true });
  await writeFile(
    workspacePath(workspace, ABOUT_BASELINE_FILE),
    `${JSON.stringify(bulkyDocument("preserved"), undefined, 2)}\n`,
  );
  state.body = paragraphDocument("edited on the site");

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(
    (await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text,
    "edited on the site",
  );
  assert.equal(await workspaceHas(workspace, ABOUT_BASELINE_FILE), false);
});

test("push, pull, approve, deploy, pull on a page carrying an image reports no conflict", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  // The production run of 2026-09-03, as a test. Every read re-signs the
  // image's delivery URLs, and the approve/deploy steps in between move the
  // page's status without touching its stored authoring state.
  let signature = 0;
  const state = {
    body: decoratedDocument(BODY_MARKER, "https://images.example.test/hero.webp"),
    status: "PAGE_STATUS_PUBLISHED",
    hasDraft: false,
    project: (body) => {
      signature += 1;
      return decoratedDocument(
        body.content[0]?.content?.[0]?.content?.[0]?.text ?? BODY_MARKER,
        `https://images.example.test/hero.webp?sig=${signature}`,
      );
    },
  };
  const wire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: () => ({
        pages: [pageSummary({
          pageId: ABOUT_PAGE_ID,
          status: state.status,
          hasDraft: state.hasDraft,
          bodyRevision: siteRevision(state),
        })],
        nextPageToken: "",
      }),
    },
    ...trackedRoutes(state).filter((route) => route.pattern !== PAGES_LIST),
    {
      method: "POST",
      pattern: PUBLISH_DRAFTS,
      reply: () => {
        // Approval stages the draft: the status moves, the stored authoring
        // state does not, so the revision must not move either.
        state.status = "PAGE_STATUS_APPROVED";
        state.hasDraft = false;
        return {
          pages: [pageSummary({
            pageId: ABOUT_PAGE_ID,
            status: state.status,
            hasDraft: false,
            bodyRevision: siteRevision(state),
          })],
        };
      },
    },
    ...deployRoutes().filter((route) => route.pattern !== PAGES_LIST),
  ]);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await writeFile(
    workspacePath(workspace, "pages/about.md"),
    `---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\nLaunch copy.\n`,
  );
  await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  );
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await approve(invoke(workspace, wire, { verb: "approve" }).invocation);
  await deploy(invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" }).invocation);
  state.status = "PAGE_STATUS_PUBLISHED";
  await deploy(invoke(workspace, wire, { verb: "deploy", deployTarget: "production" }).invocation);

  const settled = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(settled.pages.tracked, 1);
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  assert.equal(await workspaceHas(workspace, ABOUT_OBSERVED_REVISION_FILE), false);
});

test("pull refuses when a tracked ProseMirror source and the site both moved", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  await writeFile(
    workspacePath(workspace, "pages/about.pm.json"),
    `${JSON.stringify(paragraphDocument("local draft"), undefined, 2)}\n`,
  );
  state.body = paragraphDocument("edited on the site");

  await assert.rejects(
    pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error?.code === "pages.pull_conflict" && error?.field === "pages/about.pm.json",
  );
  assert.equal((await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text, "local draft");
  assert.equal(
    (await readWorkspaceJson(workspace, ABOUT_BASELINE_FILE)).content[0].content[0].text,
    "edited on the site",
  );
});

test("a page whose site body is unreadable keeps its tracked source registered", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  // The server accepts and stores a body it never validates, so an unreadable
  // one is a real state. Forgetting which file authors the page because of it
  // would let the next pull mint the competing document.
  const wire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: { pages: [pageSummary({ pageId: ABOUT_PAGE_ID })], nextPageToken: "" },
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: { pageId: ABOUT_PAGE_ID, status: "PAGE_STATUS_PUBLISHED", title: "About us", template: {} },
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  const entry = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.equal(entry.file, "pages/about.md");
  assert.equal(entry.sourceFormat, "markdown");
  assert.equal(entry.baseline, undefined);
});

test("a manifest entry naming a file the workspace walk could never produce is not a tracked source", async (site) => {
  const workspace = await fixture(site, {
    // A hand-edited registry pointing out of the tree. Pull is the verb that
    // repairs a workspace, so it drops the entry and re-registers the page
    // rather than failing on a path it would never have read anyway.
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry({ file: "pages/../../escape.md" })]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const wire = api(trackedRoutes({ body: paragraphDocument(BODY_MARKER) }));

  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(result.pages.tracked, 0);
  const entry = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.equal(entry.file, "pages/about.pm.json");
  assert.equal(entry.sourceFormat, "prosemirror");
});

test("one file recorded as two pages' source is never trusted by either verb", async (site) => {
  // Only a hand edit or a damaged manifest produces this, and both readers
  // would otherwise resolve it in favour of whichever entry was read last:
  // pull would hash one file against two unrelated baselines, and push keys
  // its manifest lookup by file, so this file's content would be sent to
  // whichever page won that lookup.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      trackedAboutEntry(),
      trackedAboutEntry({
        pageId: STORY_PAGE_ID,
        resourceId: resourceIdFor(STORY_PAGE_ID),
        path: "story",
        title: "Story",
      }),
    ]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const wire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: {
        pages: [
          pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: "About us" }),
          pageSummary({ pageId: STORY_PAGE_ID, path: "story", title: "Story" }),
        ],
        nextPageToken: "",
      },
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: (call) => freeFormPageDetail(call.pathname.split("/").pop(), BODY_MARKER),
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
  ]);

  // Push refuses outright: it cannot send that file without guessing.
  await assert.rejects(
    pagesPush(
      invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
    ),
    (error) => error?.code === "workspace.manifest_invalid" && error?.field === "pages/about.md",
  );
  assert.equal(wire.calls.length, 0);

  // Pull is the verb that repairs a workspace, so it ignores both entries and
  // gives each page its own collision-safe file. That rewrites the ambiguity
  // out of the manifest, which is what makes "run pull again" a real remedy
  // rather than a loop.
  const { invocation, progress } = invoke(workspace, wire, { verb: "pull" });
  const result = await pull(invocation);

  assert.equal(result.pages.tracked, 0);
  assert.ok(progress.some((line) => line.includes("recorded as the source of more than one page")));
  const files = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages.map((entry) => entry.file);
  assert.deepEqual(files.slice().sort(), ["pages/about.pm.json", "pages/story.pm.json"]);
});

test("pull refuses when a renamed tracked source leaves another page nowhere to be written", async (site) => {
  // Two hand-renamed tracked sources between them claim both names the third
  // page could take: its path-derived `pages/story.pm.json` and the
  // `pages/<pageId>.pm.json` fallback that is otherwise reserved for it alone.
  // Writing it anyway would put one page's body under a file the manifest says
  // belongs to another, which is the clobbering `assignPageFiles` exists to
  // make impossible.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      trackedAboutEntry({ file: "pages/story.pm.json", sourceFormat: "prosemirror" }),
      trackedAboutEntry({
        pageId: HOME_PAGE_ID,
        resourceId: resourceIdFor(HOME_PAGE_ID),
        path: "",
        title: "Home",
        file: `pages/${STORY_PAGE_ID}.pm.json`,
        sourceFormat: "prosemirror",
      }),
    ]),
    "pages/story.pm.json": paragraphDocument(BODY_MARKER),
    [`pages/${STORY_PAGE_ID}.pm.json`]: paragraphDocument(BODY_MARKER),
  });
  const wire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: {
        pages: [
          pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: "About us" }),
          pageSummary({ pageId: HOME_PAGE_ID, path: undefined, title: "Home" }),
          pageSummary({ pageId: STORY_PAGE_ID, path: "story", title: "Story" }),
        ],
        nextPageToken: "",
      },
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: (call) => freeFormPageDetail(call.pathname.split("/").pop(), BODY_MARKER),
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);

  await assert.rejects(
    pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error?.code === "pages.source_conflict" && error?.field === `pages/${STORY_PAGE_ID}.pm.json`,
  );
  // The refusal lands before any page body is written, so neither renamed file
  // is disturbed and the workspace stays exactly as repairable as it was.
  assert.equal(await workspaceHas(workspace, "pages/about.pm.json"), false);
  assert.equal(
    (await readWorkspaceJson(workspace, "pages/story.pm.json")).content[0].content[0].text,
    BODY_MARKER,
  );
});

test("a version-4 workspace whose ProseMirror source was edited keeps the edit", async (site) => {
  // The migration pull is the one pull that has no recorded source hash to
  // compare against, so treating "unrecorded" as "unchanged" would refresh the
  // file straight over an edit nobody has pushed. The bytes still answer it:
  // a pulled source is exactly what pull wrote.
  const legacy = manifestFixture([
    trackedAboutEntry({ file: "pages/about.pm.json", sourceFormat: "prosemirror" }),
  ]);
  legacy.manifestVersion = 4;
  delete legacy.pages[0].sourceFormat;
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": legacy,
    "pages/about.pm.json": paragraphDocument("local draft"),
  });
  const wire = api(trackedRoutes({ body: paragraphDocument(BODY_MARKER) }));

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.equal(
    (await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text,
    "local draft",
  );
  // The site's document is preserved as internal state rather than discarded,
  // and the divergence stays unrecorded so the next pull decides the same way.
  assert.equal(
    (await readWorkspaceJson(workspace, ABOUT_BASELINE_FILE)).content[0].content[0].text,
    BODY_MARKER,
  );
  const entry = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.equal(entry.baseline.sourceHash, undefined);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(
    (await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text,
    "local draft",
  );
});

test("a version-4 workspace whose ProseMirror source is untouched re-establishes and keeps refreshing", async (site) => {
  // The other half of the same decision: a pristine pulled source must not be
  // mistaken for authored work, or a migrated workspace would stop tracking
  // the site. With the site unchanged the bytes still match, so the migration
  // pull records the hash and normal refreshing resumes from there.
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const migrated = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  migrated.manifestVersion = 4;
  for (const entry of migrated.pages) delete entry.baseline;
  await writeFile(
    workspacePath(workspace, ".taproot-site-manifest.json"),
    `${JSON.stringify(migrated, undefined, 2)}\n`,
  );

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const entry = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.match(entry.baseline.sourceHash, /^sha256:[0-9a-f]{64}$/u);

  state.body = paragraphDocument("second revision");
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(
    (await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text,
    "second revision",
  );
});

test("a titleless source still claims its page path against the rest of the workspace", async (site) => {
  // A file that declares `path: about` is a source for `about` whether or not
  // it also declares a title. Dropping it from the duplicate pass as
  // "unresolved" would let the other `about` source be sent as though it were
  // the only one — the guess one source per page exists to refuse.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/about.md": ABOUT_MARKDOWN,
    "pages/about-draft.md": "---\npath: about\n---\n\nA second source for the same path.\n",
  });
  const wire = api(aboutLiveRoutes());

  await assert.rejects(
    pagesPush(
      invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
    ),
    (error) => error?.code === "pages.path_conflict" && error?.field === "about",
  );
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);

  // Selecting it by name still reports the missing title rather than pretending
  // the file is unreadable.
  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation),
    (error) => error?.code === "pages.path_conflict" || error?.code === "pages.title_missing",
  );
});

test("a titleless selected page is refused by name, not silently skipped", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/about.md": "---\npath: about\n---\n\nNo title here.\n",
  });
  const wire = api(aboutLiveRoutes());

  await assert.rejects(
    pagesPush(
      invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
    ),
    (error) => error?.code === "pages.title_missing" && error?.field === "pages/about.md",
  );
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("two files recorded as one page's source are refused before any page is written twice", async (site) => {
  // The mirror image of one file claiming two pages. The registry is keyed by
  // page id, so the second entry would simply replace the first and the
  // manifest would read as consistent — while push keys its own lookup by
  // file, plans both, and PATCHes that one live page twice from two sources.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      trackedAboutEntry(),
      trackedAboutEntry({ file: "pages/about-copy.md", path: "about-copy" }),
    ]),
    "pages/about.md": ABOUT_MARKDOWN,
    "pages/about-copy.md": "---\ntitle: About us\npath: about-copy\n---\n\nA copy.\n",
  });
  const wire = api(aboutLiveRoutes());

  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation),
    (error) =>
      error?.code === "workspace.manifest_invalid"
      // Both files are named: "remove the extra one" is not guidance anybody
      // can follow without knowing which files are meant.
      && error.message.includes("pages/about.md")
      && error.message.includes("pages/about-copy.md")
      && error.message.includes(ABOUT_PAGE_ID),
  );
  assert.equal(wire.calls.length, 0);

  // Pull repairs it the same way it repairs one file claiming two pages:
  // neither entry is trusted, and each page is reassigned its own file.
  const pullWire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: {
        pages: [
          pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: "About us" }),
          pageSummary({ pageId: STORY_PAGE_ID, path: "about-copy", title: "A copy" }),
        ],
        nextPageToken: "",
      },
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: (call) => freeFormPageDetail(call.pathname.split("/").pop(), BODY_MARKER),
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);
  const { invocation, progress } = invoke(workspace, pullWire, { verb: "pull" });
  const result = await pull(invocation);
  assert.equal(result.pages.tracked, 0);
  const files = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages.map((entry) => entry.file);
  assert.equal(new Set(files).size, files.length);
  // One page with two sources is the opposite relationship to one file naming
  // two pages, so it gets its own wording: reporting this file as "the source
  // of more than one page" would send the author looking for the wrong thing.
  assert.ok(progress.some((line) =>
    line.includes(`Page ${ABOUT_PAGE_ID} is recorded with more than one source`)
    && line.includes("pages/about.md")
    && line.includes("pages/about-copy.md")
  ));
});

test("re-ordered members of an unchanged site document are not mistaken for a local edit", async (site) => {
  // `FreeFormData.body` is a protobuf Struct, so two reads of one unchanged
  // page may serialize their members in different orders. Comparing the file
  // to the site's document byte for byte would read that as an authored edit,
  // and the next genuine remote change would then raise a conflict naming a
  // local edit that never happened — whose offered remedy is to push the
  // untouched file straight over the real one.
  const ordered = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: BODY_MARKER }] }],
  };
  const reordered = {
    content: [{ content: [{ text: BODY_MARKER, type: "text" }], type: "paragraph" }],
    type: "doc",
  };
  const workspace = await fixture(site);
  const state = { body: ordered };
  const wire = api(trackedRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  // Drop the recorded hashes, so the next pull takes the unknown-baseline
  // path — the migration case this comparison exists for.
  const migrated = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  for (const entry of migrated.pages) delete entry.baseline;
  await writeFile(
    workspacePath(workspace, ".taproot-site-manifest.json"),
    `${JSON.stringify(migrated, undefined, 2)}\n`,
  );

  state.body = reordered;
  const { invocation, progress } = invoke(workspace, wire, { verb: "pull" });
  await pull(invocation);

  const entry = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.match(entry.baseline.sourceHash, /^sha256:[0-9a-f]{64}$/u);
  assert.ok(!progress.some((line) => line.includes("does not match the site's document")));

  // And the page still tracks the site: a real edit refreshes it rather than
  // colliding with a divergence that was never there.
  state.body = paragraphDocument("second revision");
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(
    (await readWorkspaceJson(workspace, "pages/about.pm.json")).content[0].content[0].text,
    "second revision",
  );
});

test("internal baseline state is never discovered as an authored page source", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const wire = api(trackedRoutes({ body: paragraphDocument(BODY_MARKER) }));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(await workspaceHas(workspace, ABOUT_BASELINE_FILE), true);

  // A whole-workspace push considers every authored source there is. If the
  // baseline were one of them, this page would be pushed twice — which is the
  // ambiguity the hidden directory exists to prevent, one level down.
  const result = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation,
  );
  assert.equal(result.pages.discovered, 1);
  assert.equal(result.pages.validated, 1);
  assert.deepEqual(result.pages.items.map((entry) => entry.file), ["pages/about.md"]);
});

test("a long page title round-trips through pull and push unchanged", async (site) => {
  const workspace = await fixture(site);
  // `Page.Title` is citext with no maximum. Truncating what was read renames the
  // page on the next push — silently, and in the direction nobody inspects. The
  // trailing astral character also pins that nothing slices UTF-16 units and
  // hands the server half a surrogate pair.
  const longTitle = `${"t".repeat(600)}🌱`;
  const wire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: {
        pages: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: longTitle })],
        nextPageToken: "",
      },
    },
    // The read is what the manifest records the title from, so it carries the
    // same long title the listing does.
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: { ...freeFormPageDetail(ABOUT_PAGE_ID, BODY_MARKER), title: longTitle },
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
  ]);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].title, longTitle);
  await touchPulledSources(workspace);

  await pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID)[0].body.title, longTitle);
});

test("TR00621 pull-to-push tracks the system 404 as an editable page beside four canonical drafts", {
  skip: MONOREPO_ONLY,
}, async (site) => {
  const workspace = await fixture(site);
  const ordinaryPages = [
    pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Taproot", status: "PAGE_STATUS_DRAFT", hasDraft: true }),
    pageSummary({
      pageId: ABOUT_PAGE_ID,
      path: "about",
      title: "About Taproot",
      status: "PAGE_STATUS_DRAFT",
      hasDraft: true,
    }),
    pageSummary({
      pageId: STORY_PAGE_ID,
      path: "pricing",
      title: "Pricing",
      status: "PAGE_STATUS_DRAFT",
      hasDraft: true,
    }),
    pageSummary({
      pageId: PUBLISHING_PAGE_ID,
      path: "publishing",
      title: "Publishing",
      status: "PAGE_STATUS_DRAFT",
      hasDraft: true,
    }),
  ];
  const notFound = pageSummary({
    pageId: NOT_FOUND_PAGE_ID,
    path: "404",
    title: "Not found",
    status: "PAGE_STATUS_DRAFT",
    hasDraft: true,
    isGenerated: true,
  });
  const livePages = [...ordinaryPages, notFound];
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: livePages, nextPageToken: "" } },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: (call) => {
        const pageId = call.pathname.split("/").pop();
        if (pageId === NOT_FOUND_PAGE_ID) {
          return { ...freeFormPageDetail(pageId, "Nothing rooted here yet."), title: "Not found" };
        }
        return freeFormPageDetail(pageId, `pulled body ${pageId}`);
      },
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
  ]);

  const pulled = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(Object.hasOwn(pulled.pages, "readOnly"), false);
  // Results spell the home page '/', as plan does; the manifest keeps "" (TR01192).
  assert.ok(pulled.pages.items.some((item) => item.pageId === HOME_PAGE_ID && item.path === "/"));
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const notFoundEntry = manifest.pages.find((entry) => entry.pageId === NOT_FOUND_PAGE_ID);
  assert.deepEqual(
    { file: notFoundEntry.file, path: notFoundEntry.path, workspaceMode: notFoundEntry.workspaceMode },
    { file: "pages/404.pm.json", path: "404", workspaceMode: "editable" },
  );
  assert.match(notFoundEntry.baseline.sourceHash, /^sha256:[0-9a-f]{64}$/u);
  assert.equal(Object.hasOwn(notFoundEntry, "readOnlyReason"), false);
  assert.equal(Object.hasOwn(notFoundEntry, "workspaceContentHash"), false);

  // The complete unchanged pull is executable: every page validates, and none
  // is sent, because nothing changed since the pull.
  const unchanged = await pagesPush(
    invoke(workspace, wire, {
      verb: "pages push",
      content: REAL_CONTENT,
    }).invocation,
  );
  assert.equal(unchanged.pages.updated, 0);
  assert.equal(unchanged.pages.unchanged, 5);
  assert.equal(Object.hasOwn(unchanged.pages, "skippedReadOnly"), false);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);

  // Reproduce the dogfood edit: replace the four ordinary pulled sources with
  // the checked-in Taproot-www Markdown fixture and edit the 404 in place, then
  // push the whole workspace again. The real converter and validator exercise
  // tables, sections, inline facts, and component documents.
  const currentManifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  for (const pagePath of TAPROOT_WWW_PAGE_PATHS) {
    const entry = currentManifest.pages.find((candidate) => candidate.path === pagePath);
    await rm(workspacePath(workspace, entry.file));
    await writeFile(
      workspacePath(workspace, `pages/${TAPROOT_WWW_PAGE_FILES[pagePath]}`),
      TAPROOT_WWW_PAGE_SOURCES[pagePath],
    );
  }
  await writeFile(
    workspacePath(workspace, "pages/404.pm.json"),
    `${JSON.stringify(paragraphDocument("This page wandered off."), undefined, 2)}\n`,
  );
  // The pages name their media by path, recorded in the fixture's media manifest.
  await writeFile(
    workspacePath(workspace, ".taproot-site-media.json"),
    `${JSON.stringify({ ...TAPROOT_WWW_MEDIA, siteId: SITE_ID }, undefined, 2)}\n`,
  );
  const styles = structuredClone(TAPROOT_WWW_STYLES);
  styles.entityId = SITE_ID;
  await writeFile(
    workspacePath(workspace, "settings/taproot-styles.json"),
    `${JSON.stringify(styles, undefined, 2)}\n`,
  );

  const dogfood = await pagesPush(
    invoke(workspace, wire, {
      verb: "pages push",
      content: REAL_CONTENT,
    }).invocation,
  );
  assert.equal(dogfood.pages.updated, 5);
  const dogfoodPatches = wire.matching("PATCH", PAGE_BY_ID).slice(-5);
  assert.deepEqual(
    dogfoodPatches.map((call) => call.body.path).sort(),
    [...TAPROOT_WWW_PAGE_PATHS, "404"].sort(),
  );
  const notFoundPatch = dogfoodPatches.find((call) => call.body.pageId === NOT_FOUND_PAGE_ID);
  assert.match(JSON.stringify(notFoundPatch.body), /This page wandered off\./u);
  // Pull and both pushes each resolve the site's page list instead of trusting
  // fixture ids without a current site-bound lookup.
  assert.equal(wire.matching("GET", PAGES_LIST).length, 3);
});

test("pull re-pulls a version-6 read-only 404 projection as an ordinary editable page", async (site) => {
  // Version 6 wrote the system 404 as a hash-checked read-only projection with
  // no baseline, holding the site's then-current rawHtml body. The owner has
  // since converted the page on the site.
  const retiredSource = {
    type: "doc",
    content: [{ type: "rawHtml", attrs: { html: "<p>Old stored markup</p>" } }],
  };
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{
      pageId: NOT_FOUND_PAGE_ID,
      resourceId: resourceIdFor(NOT_FOUND_PAGE_ID),
      path: "404",
      title: "Not found",
      description: "",
      status: "PAGE_STATUS_PUBLISHED",
      templateType: "TEMPLATE_TYPE_FREE_FORM",
      file: "pages/404.pm.json",
      workspaceMode: "read-only",
      readOnlyReason: "system-404",
      workspaceContentHash: `sha256:${"0".repeat(64)}`,
    }], { manifestVersion: 6 }),
    "pages/404.pm.json": `${JSON.stringify(retiredSource, undefined, 2)}\n`,
  });
  const wire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: {
        pages: [pageSummary({ pageId: NOT_FOUND_PAGE_ID, path: "404", title: "Not found", isGenerated: true })],
        nextPageToken: "",
      },
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: { ...freeFormPageDetail(NOT_FOUND_PAGE_ID, "Converted not-found body."), title: "Not found" },
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
  ]);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.manifestVersion, 9);
  const entry = manifest.pages.find((candidate) => candidate.pageId === NOT_FOUND_PAGE_ID);
  assert.equal(entry.file, "pages/404.pm.json");
  assert.equal(entry.workspaceMode, "editable");
  assert.equal(Object.hasOwn(entry, "readOnlyReason"), false);
  assert.equal(Object.hasOwn(entry, "workspaceContentHash"), false);
  assert.match(entry.baseline.sourceHash, /^sha256:[0-9a-f]{64}$/u);
  assert.match(entry.baseline.remoteHash, /^sha256:[0-9a-f]{64}$/u);
  const pulledSource = await readWorkspaceJson(workspace, "pages/404.pm.json");
  assert.match(JSON.stringify(pulledSource), /Converted not-found body\./u);
  assert.doesNotMatch(JSON.stringify(pulledSource), /rawHtml/u);

  // Once the author edits it, the next whole-workspace push sends the page like
  // any other rather than refusing on the retired markup the author never touched.
  await touchPulledSources(workspace);
  const pushed = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation,
  );
  assert.equal(pushed.pages.updated, 1);
  const patches = wire.matching("PATCH", PAGE_BY_ID);
  assert.deepEqual(patches.map((call) => call.body.pageId), [NOT_FOUND_PAGE_ID]);
  assert.match(JSON.stringify(patches[0].body), /Converted not-found body\./u);
});