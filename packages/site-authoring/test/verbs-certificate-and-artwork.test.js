import { closedPort, forbiddenConnect, loopbackConnect, startSilentServer, encodeTheme, parseTheme, assert, writeFile, path, test, CAPABILITY_CONTENT, CAPABILITY_DESIGN, failureResult, deploy, isLocalStackApi, localCertificateWarning, footerPush, pagesPush, pull, status, themePush, writeWorkspaceFile, writeWorkspaceJson, SITE_ID, API_BASE_URL, HOME_PAGE_ID, ABOUT_PAGE_ID, REAL_CONTENT, fixture, workspacePath, readWorkspaceJson, jsonResponse, api, invoke, paragraphDocument, pageSummary, PAGES_LIST, PAGE_BLOCK_CATALOG, PAGE_BY_ID, TAG_CAPABILITIES_PATH, AUTHORING_V3_PAGES, AUTHORING_V3_PAGE_UPDATE, AUTHORING_V3_EXPLICIT_PAGE_UPDATE, AUTHORING_V3_PRESENTATION, AUTHORING_V3_FOOTER, authoringV3Capabilities, ARTICLE_END_UPDATE, NAVIGATION, SETTINGS, FOOTER_SETTINGS, PRESENTATION, PRESENTATION_REVISION, NEXT_PRESENTATION_REVISION, STAGING_PREVIEW_STATUS, SITE_IMAGES, capabilityDenied, manifestFixture, themeWorkspace, authorableFooter, footerWorkspace, presentationReply, presentationSaveReply, ABOUT_MARKDOWN, draftSummary, displayAuthorSite, displayAuthorSource, articleEndRevision, articleEndSite, CONTACT_FORM_ID, formsRoute, REUSABLE_CATALOG, deployRoutes, HOME_ENTRY, wholeWorkspace, siteRoutes, cliRun, writes, failureCodes, LOCAL_STAGING_HOST, LOCAL_CERTIFICATE_WARNING_CODE, PRODUCTION_API_BASE_URL, certificates, certificateServer, stagingStatusRoute, readyStatusRoutes, useProductionApi, certificateWarningLines, ARTWORK_PNG_ID, ARTWORK_WEBP_ID, ARTWORK_PNG_BYTES, ARTWORK_WEBP_BYTES, ARTWORK_STYLES_FILE, artworkUpload, ARTWORK_STORED_LIBRARY, artworkFiles, artworkWorkspace, ARTWORK_FILES_LIBRARY, artworkSiteRoutes, artworkWrites, artworkPullSite, RETIRED_CORNER, FOOTER_LAYERS, FOOTER_LAYERS_TEXT, footerArtworkWorkspace, footerArtworkWrites, WIDTH_PREFERENCES_FILE, formWidthPresentation, formWidthFence } from "../test-support/verbs-harness.js";


test("status names a staging host the local certificate does not cover, once, with the command that fixes it", async (site) => {
  const workspace = await fixture(site);
  const server = await certificateServer(site, "stackOnly");
  const connectTls = loopbackConnect(server.port, { ca: certificates().authority });
  const wire = api(readyStatusRoutes());
  const { invocation, progress } = invoke(workspace, wire, { verb: "status", connectTls });

  const result = await status(invocation);

  assert.equal(result.stagingHosting.ready, true);
  assert.equal(result.stagingHosting.url, `https://${LOCAL_STAGING_HOST}/`);
  assert.equal(result.warnings.length, 1);
  const [warning] = result.warnings;
  assert.equal(warning.code, LOCAL_CERTIFICATE_WARNING_CODE);
  assert.equal(warning.host, LOCAL_STAGING_HOST);
  assert.equal(warning.command, "devenv/setup-ssl.sh");
  assert.ok(warning.message.includes(warning.command));
  assert.match(warning.message, /pass any extra local site domains again/iu);
  assert.match(warning.message, /if Tilt is running, follow the Traefik restart instruction/iu);
  assert.equal(certificateWarningLines(progress).length, 1);
  // One handshake, to the staging host as the server name and the default TLS port, and nothing else.
  assert.deepEqual(connectTls.calls, [{ host: LOCAL_STAGING_HOST, port: 443, servername: LOCAL_STAGING_HOST }]);
});

test("status stays silent when the certificate covers the staging host, and the probe sends nothing", async (site) => {
  const workspace = await fixture(site);
  const server = await certificateServer(site, "covered");
  const connectTls = loopbackConnect(server.port, { ca: certificates().authority });
  const wire = api(readyStatusRoutes());
  const { invocation, progress } = invoke(workspace, wire, { verb: "status", connectTls });

  const result = await status(invocation);

  // The covered leaf does not name the API host, so a probe that checked the API origin would warn here.
  assert.equal(result.warnings, undefined);
  assert.equal(certificateWarningLines(progress).length, 0);
  assert.equal(connectTls.calls.length, 1);
  await server.settled();
  assert.deepEqual(server.received, []);
});

for (const [name, routeOptions] of [
  ["a redirect check that connects", {}],
  ["a redirect check whose connection fails", { stagingProbeError: new TypeError("fetch failed") }],
]) {
  test(`deploy --staging names a staging host the local certificate does not cover, with ${name}`, async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
    });
    const server = await certificateServer(site, "stackOnly");
    const connectTls = loopbackConnect(server.port, { ca: certificates().authority });
    const wire = api([stagingStatusRoute(), ...deployRoutes(routeOptions)]);
    const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", connectTls });

    const result = await deploy(invocation);

    assert.equal(result.ok, true);
    assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
    assert.equal(result.warnings.length, 1);
    assert.equal(result.warnings[0].code, LOCAL_CERTIFICATE_WARNING_CODE);
    assert.equal(result.warnings[0].host, LOCAL_STAGING_HOST);
    assert.equal(result.warnings[0].command, "devenv/setup-ssl.sh");
    assert.match(result.warnings[0].message, /if Tilt is running, follow the Traefik restart instruction/iu);
    assert.equal(certificateWarningLines(progress).length, 1);
    assert.equal(connectTls.calls.length, 1);
    if (routeOptions.stagingProbeError !== undefined) assert.equal(result.routeCheck, "unresolved");
  });
}

test("deploy --staging on a covered host adds no warning", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const server = await certificateServer(site, "covered");
  const connectTls = loopbackConnect(server.port, { ca: certificates().authority });
  const wire = api([stagingStatusRoute(), ...deployRoutes()]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", connectTls });

  const result = await deploy(invocation);

  assert.equal(result.warnings, undefined);
  assert.equal(certificateWarningLines(progress).length, 0);
  assert.equal(connectTls.calls.length, 1);
});

test("a configuration that is not the local stack makes no probe and no staging status request", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  await useProductionApi(workspace);
  const connectTls = forbiddenConnect();
  const deployWire = api([stagingStatusRoute(), ...deployRoutes()]);
  const deployed = invoke(workspace, deployWire, { verb: "deploy", deployTarget: "staging", connectTls });

  const deployResult = await deploy(deployed.invocation);

  assert.equal(deployResult.warnings, undefined);
  assert.equal(deployWire.matching("GET", STAGING_PREVIEW_STATUS).length, 0);
  const statusWire = api(readyStatusRoutes());
  const checked = invoke(workspace, statusWire, { verb: "status", connectTls });

  const statusResult = await status(checked.invocation);

  assert.equal(statusResult.warnings, undefined);
  assert.deepEqual(connectTls.calls, []);
});

test("a staging host that is not a .test host makes no probe on the local stack", async (site) => {
  const workspace = await fixture(site);
  const connectTls = forbiddenConnect();
  const wire = api(readyStatusRoutes("https://staging.example.com/"));
  const { invocation } = invoke(workspace, wire, { verb: "status", connectTls });

  const result = await status(invocation);

  assert.equal(result.stagingHosting.ready, true);
  assert.equal(result.warnings, undefined);
  assert.deepEqual(connectTls.calls, []);
});

test("the local-certificate probe says nothing unless the handshake reports a hostname mismatch", async (site) => {
  const stackOnly = await certificateServer(site, "stackOnly");
  const silent = await startSilentServer();
  site.after(() => silent.stop());
  const refusedPort = await closedPort();
  const probe = (connect, extra = {}) => localCertificateWarning({
    apiBaseUrl: API_BASE_URL,
    stagingUrl: `https://${LOCAL_STAGING_HOST}/`,
    connect,
    ...extra,
  });

  // The control: the same server and trust, so only the cause of the failure differs below.
  assert.equal((await probe(loopbackConnect(stackOnly.port, { ca: certificates().authority })))?.code, LOCAL_CERTIFICATE_WARNING_CODE);
  // A certificate from an authority the machine does not trust is a different problem, not this warning.
  assert.equal(await probe(loopbackConnect(stackOnly.port)), undefined);
  assert.equal(await probe(loopbackConnect(refusedPort)), undefined);
  assert.equal(await probe(loopbackConnect(silent.port), { timeoutMilliseconds: 50 }), undefined);
  assert.equal(await probe(() => {
    throw new Error("connect refused to start");
  }), undefined);
});

test("only the local stack and a loopback API count as local", () => {
  for (const local of ["https://app.taproot.test/api", "http://localhost:5000/api", "https://127.0.0.1/api", "http://[::1]:8080/api"]) {
    assert.equal(isLocalStackApi(local), true, local);
  }
  for (const other of [PRODUCTION_API_BASE_URL, "https://app.taproot.test.example.com/api", "not a url", undefined]) {
    assert.equal(isLocalStackApi(other), false, String(other));
  }
});

test("theme push resolves workspace artwork files to the stored library in the one presentation save", async (site) => {
  const workspace = await fixture(site, artworkWorkspace({
    artworkLibrary: ARTWORK_FILES_LIBRARY,
    cornerArtwork: { art: "ornament", fill: "--esp-color-border", opacity: 0.5 },
    horizontalRuleArtwork: { art: "paper" },
  }));
  const wire = api(artworkSiteRoutes());

  const result = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  assert.equal(result.applied, true);
  assert.equal(wire.matching("POST", PRESENTATION).length, 1);
  const sent = artworkWrites(wire);
  const library = JSON.parse(sent.find((write) => write.setting === "artworkLibrary").value);
  // The stored text is canonical, so entries come out in name order whatever order the workspace wrote them.
  assert.deepEqual(Object.keys(library), ["grain", "ornament", "paper"]);
  assert.equal(library.ornament.svg.paths[0].stroke, "#8c4");
  assert.deepEqual(library.paper, { imageId: ARTWORK_PNG_ID });
  assert.deepEqual(library.grain, { imageId: ARTWORK_WEBP_ID });
  assert.deepEqual(JSON.parse(sent.find((write) => write.setting === "cornerArtwork").value), { art: "ornament", fill: "--esp-color-border", opacity: 0.5 });
  assert.deepEqual(JSON.parse(sent.find((write) => write.setting === "horizontalRuleArtwork").value), { art: "paper" });
  // A key the workspace leaves out is not sent, so the site keeps its value.
  assert.equal(sent.some((write) => write.setting === "placeVerdictArtwork"), false);
});

test("theme push and pull round-trip the place review and decoration settings (TR01482)", async (site) => {
  const publishingFile = "settings/site-publishing-preferences.json";
  const decoration = {
    horizontalRuleArrangement: "between-rules",
    horizontalRuleArtworkSize: "0.5",
    horizontalRuleLength: "8.5",
    cornerArtworkInset: "-1.25",
  };
  const verdict = {
    items: [{ art: "ornament", flip: "x" }, { art: "ornament", rotate: 30 }],
    size: 2.5,
  };
  const placeReview = {
    placeCardLayout: "split", placeVerdictPosition: "end", saveButtonAlignment: "end",
    placeVerdictAlignment: "center", placeVerdictLabel: "hidden",
  };
  const draftStyle = {
    ...decoration,
    artworkLibrary: ARTWORK_STORED_LIBRARY,
    cornerArtwork: { art: "ornament" },
    horizontalRuleArtwork: { art: "ornament" },
    placeVerdictArtwork: verdict,
  };
  const files = themeWorkspace({ style: draftStyle });
  Object.assign(files[publishingFile].settings, placeReview);
  const workspace = await fixture(site, files);
  const baseline = themeWorkspace();
  const styles = baseline[ARTWORK_STYLES_FILE].settings;
  let revision = PRESENTATION_REVISION;
  let savedStyle = {};
  let savedPublishing = {};
  const presentation = () => presentationReply({
    revision,
    styleSettings: { ...styles, ...savedStyle, lightTheme: encodeTheme(styles.lightTheme), darkTheme: encodeTheme(styles.darkTheme) },
    publishing: { ...baseline[publishingFile].settings, ...savedPublishing },
    brandSettings: baseline["settings/brand.json"].settings,
    headerSettings: baseline["settings/site-header.json"].settings,
    footerSettings: baseline[publishingFile].settings.footerSettings,
  });
  const settingValues = (settings, type, fields) => Object.fromEntries(
    settings.filter(({ settingsType, setting }) => settingsType === type && Object.hasOwn(fields, setting))
      .map(({ setting, value }) => [setting, value]),
  );
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: PRESENTATION, reply: presentation },
    { method: "POST", pattern: PRESENTATION, reply: ({ body }) => {
      assert.equal(body.expectedRevision, PRESENTATION_REVISION);
      savedStyle = settingValues(body.settings, "SETTING_TYPE_TAPROOT_STYLES", draftStyle);
      savedPublishing = settingValues(body.settings, "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES", placeReview);
      revision = NEXT_PRESENTATION_REVISION;
      return { applied: true, presentation: presentation() };
    } },
  ]);

  const pushed = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  assert.equal(pushed.applied, true);
  assert.equal(wire.matching("POST", PRESENTATION).length, 1);
  for (const [name, value] of Object.entries(decoration)) assert.equal(savedStyle[name], value, name);
  assert.deepEqual(JSON.parse(savedStyle.placeVerdictArtwork), verdict);
  assert.deepEqual(savedPublishing, placeReview);

  // Pull into a fresh workspace so the assertions can only read values returned by the site.
  const pulled = await fixture(site);
  await pull(invoke(pulled, wire, { verb: "pull" }).invocation);
  const { settings: pulledStyle } = await readWorkspaceJson(pulled, ARTWORK_STYLES_FILE);
  const { settings: pulledPublishing } = await readWorkspaceJson(pulled, publishingFile);
  for (const [name, value] of Object.entries(decoration)) assert.equal(pulledStyle[name], value, name);
  assert.deepEqual(pulledStyle.placeVerdictArtwork, verdict);
  for (const [name, value] of Object.entries(placeReview)) assert.equal(pulledPublishing[name], value, name);
});

test("theme push compares the default divider arrangement without rewriting authored values (TR01482)", async (context) => {
  const cases = [
    { held: undefined, authored: "art", changed: false },
    { held: "", authored: "art", changed: false },
    { held: "art", authored: "", changed: false },
    { held: "repeat", authored: undefined, changed: false },
    { held: "repeat", authored: "", changed: true },
  ];
  for (const { held, authored, changed } of cases) {
    await context.test(`site ${JSON.stringify(held)}, workspace ${JSON.stringify(authored)}`, async (site) => {
      const publishingFile = "settings/site-publishing-preferences.json";
      const source = themeWorkspace();
      const styles = source[ARTWORK_STYLES_FILE].settings;
      const publishing = source[publishingFile].settings;
      const current = presentationReply({
        styleSettings: {
          ...styles,
          lightTheme: encodeTheme(styles.lightTheme),
          darkTheme: encodeTheme(styles.darkTheme),
          ...(held === undefined ? {} : { horizontalRuleArrangement: held }),
        },
        brandSettings: source["settings/brand.json"].settings,
        headerSettings: source["settings/site-header.json"].settings,
        publishing,
        footerSettings: publishing.footerSettings,
      });
      const wire = api([
        { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
        { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
        { method: "GET", pattern: PRESENTATION, reply: current },
        {
          method: "POST",
          pattern: PRESENTATION,
          reply: () => ({
            applied: changed,
            presentation: changed
              ? {
                ...current,
                revision: NEXT_PRESENTATION_REVISION,
                styleSettings: { ...current.styleSettings, horizontalRuleArrangement: authored },
              }
              : current,
          }),
        },
      ]);
      const workspace = await fixture(site);
      await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
      const document = await readWorkspaceJson(workspace, ARTWORK_STYLES_FILE);
      if (authored === undefined) delete document.settings.horizontalRuleArrangement;
      else document.settings.horizontalRuleArrangement = authored;
      await writeWorkspaceJson(workspace.workspaceDir, ARTWORK_STYLES_FILE, document);

      const dry = await cliRun(workspace, ["theme", "push", "--dry-run"], wire);
      assert.equal(dry.exitCode, 0, dry.stderr);
      assert.equal(dry.result.changed, changed, JSON.stringify(dry.result.differences));
      assert.deepEqual(
        dry.result.differences.find(({ file }) => file === ARTWORK_STYLES_FILE).paths,
        changed ? ["$.horizontalRuleArrangement"] : [],
      );
      assert.deepEqual(artworkWrites(wire), []);

      const saved = await cliRun(workspace, ["theme", "push"], wire);
      assert.equal(saved.exitCode, 0, saved.stderr);
      assert.equal(saved.result.applied, changed);
      assert.deepEqual(
        artworkWrites(wire).filter(({ setting }) => setting === "horizontalRuleArrangement").map(({ value }) => value),
        authored === undefined ? [] : [authored],
      );
    });
  }
});

test("theme push sends nothing for an artwork field the workspace omits and an empty string to clear it", async (site) => {
  const retained = { artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY) };
  const omitted = await fixture(site, artworkWorkspace());
  const keeps = api(artworkSiteRoutes(retained));
  await themePush(invoke(omitted, keeps, { verb: "theme push" }).invocation);
  assert.equal(artworkWrites(keeps).some((write) => write.setting === "artworkLibrary"), false);

  const cleared = await fixture(site, artworkWorkspace({ artworkLibrary: "", cornerArtwork: "" }));
  const clears = api(artworkSiteRoutes({ ...retained, cornerArtwork: JSON.stringify({ art: "ornament" }) }));
  const result = await themePush(invoke(cleared, clears, { verb: "theme push" }).invocation);
  assert.equal(result.applied, true);
  assert.equal(artworkWrites(clears).find((write) => write.setting === "artworkLibrary")?.value, "");
  assert.equal(artworkWrites(clears).find((write) => write.setting === "cornerArtwork")?.value, "");
});

test("theme push refuses an unknown artwork name before any save and accepts a name the site's library holds", async (site) => {
  const unknown = await fixture(site, artworkWorkspace({ cornerArtwork: { art: "missing" } }));
  const refused = api(artworkSiteRoutes());
  await assert.rejects(
    themePush(invoke(unknown, refused, { verb: "theme push" }).invocation),
    (error) => error.code === "theme.artwork_unknown" && error.field === "taproot-styles.cornerArtwork",
  );
  assert.deepEqual(writes(refused), []);

  // The site already holds the entry, so the workspace need not repeat the library.
  const retained = await fixture(site, artworkWorkspace({ cornerArtwork: { art: "ornament" } }));
  const accepted = api(artworkSiteRoutes({ artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY) }));
  const result = await themePush(invoke(retained, accepted, { verb: "theme push" }).invocation);
  assert.equal(result.applied, true);
  assert.equal(artworkWrites(accepted).some((write) => write.setting === "artworkLibrary"), false);
});

test("theme push --dry-run catches a library replacement that breaks a use the workspace does not send", async (site) => {
  const workspace = await fixture(site, artworkWorkspace({ artworkLibrary: { other: { file: "artwork/ornament.svg" } } }));
  const wire = api(artworkSiteRoutes({
    artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY),
    cornerArtwork: JSON.stringify({ art: "ornament" }),
  }));

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation),
    (error) => error.code === "theme.artwork_unknown" && error.field === "taproot-styles.cornerArtwork",
  );
  assert.deepEqual(writes(wire), []);
});

test("validate and theme push reject SVG texture art and accidental surface style resets before a request", async (site) => {
  const texture = { textures: { tile: { dark: { art: "ornament" } } } };
  for (const [surfaceStyles, field, hint] of [
    [texture, "taproot-styles.surfaceStyles.textures.tile.dark.art", /SVG.*ornament/u],
    [{ textures: {} }, "taproot-styles.surfaceStyles", /\{\}/u],
    [{ defaults: {}, styles: {}, reusable: {} }, "taproot-styles.surfaceStyles", /\{\}/u],
  ]) {
    const workspace = await fixture(site, wholeWorkspace({
      files: artworkFiles({ artworkLibrary: ARTWORK_FILES_LIBRARY, surfaceStyles }),
    }));
    const wire = api(artworkSiteRoutes());
    for (const args of [["validate"], ["theme", "push", "--dry-run"], ["theme", "push"]]) {
      const result = await cliRun(workspace, args, wire);
      assert.equal(result.exitCode, 1, result.stderr);
      assert.equal(result.result.error.code, "theme.setting_invalid");
      assert.equal(result.result.error.field, field);
      assert.match(result.result.error.message, hint);
      assert.match(result.stderr, hint);
    }
    assert.deepEqual(wire.calls, []);
  }
});

test("theme push dry run checks a texture when only its artwork library or its surface styles change", async (site) => {
  const surfaceStyles = { textures: { tile: { light: { art: "ornament" } } } };
  const artworkLibrary = { ornament: ARTWORK_FILES_LIBRARY.ornament };
  for (const [local, saved] of [
    [{ surfaceStyles }, { artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY) }],
    [{ artworkLibrary }, { surfaceStyles: JSON.stringify(surfaceStyles) }],
  ]) {
    const workspace = await fixture(site, artworkWorkspace(local));
    const wire = api(artworkSiteRoutes(saved));
    const result = await cliRun(workspace, ["theme", "push", "--dry-run"], wire);
    assert.equal(result.exitCode, 1, result.stderr);
    assert.equal(result.result.error.code, "theme.setting_invalid");
    assert.equal(result.result.error.field, "taproot-styles.surfaceStyles.textures.tile.light.art");
    assert.match(result.stderr, /SVG.*ornament/u);
    assert.deepEqual(writes(wire), []);
  }
});

test("theme push saves page layers as canonical text, warns about an overlap and still saves", async (site) => {
  const workspace = await fixture(site, artworkWorkspace({
    artworkLibrary: ARTWORK_FILES_LIBRARY,
    pageArtwork: {
      depths: { back: { opacity: 0.4, blur: 0.5 } },
      items: [{ width: 12, anchor: "left", art: "ornament", x: 1, showFrom: 60 }],
    },
  }));
  const wire = api(artworkSiteRoutes());
  const { invocation, progress } = invoke(workspace, wire, { verb: "theme push" });

  const result = await themePush(invocation);

  assert.equal(result.applied, true);
  const sent = artworkWrites(wire).find((write) => write.setting === "pageArtwork");
  assert.equal(
    sent.value,
    '{"depths":{"back":{"opacity":0.4,"blur":0.5}},"items":[{"art":"ornament","anchor":"left","x":1,"width":12,"showFrom":60}]}',
  );
  assert.equal(progress.filter((line) => line.includes("Warning (appearance.page_artwork_overlaps_content)")).length, 1);
});

test("theme push refuses a page layer whose art the library lacks, naming the item, and clears with an empty list", async (site) => {
  const unknown = await fixture(site, artworkWorkspace({ pageArtwork: { items: [{ art: "missing", anchor: "left", width: 8 }] } }));
  const refused = api(artworkSiteRoutes());
  await assert.rejects(
    themePush(invoke(unknown, refused, { verb: "theme push" }).invocation),
    (error) => error.code === "theme.artwork_unknown" && error.field === "taproot-styles.pageArtwork.items[0]",
  );
  assert.deepEqual(writes(refused), []);

  const cleared = await fixture(site, artworkWorkspace({ pageArtwork: { depths: { back: { blur: 0.5 } }, items: [] } }));
  const clears = api(artworkSiteRoutes({
    artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY),
    pageArtwork: JSON.stringify({ items: [{ art: "ornament", anchor: "left", width: 8 }] }),
  }));
  const result = await themePush(invoke(cleared, clears, { verb: "theme push" }).invocation);
  assert.equal(result.applied, true);
  assert.equal(artworkWrites(clears).find((write) => write.setting === "pageArtwork")?.value, "");
});

test("validate and theme push refuse duplicate artwork properties in both workspace forms", async (site) => {
  async function assertRefused(workspace, code, field) {
    const checked = await cliRun(workspace, ["validate"]);
    assert.equal(checked.exitCode, 1);
    assert.equal(checked.result.error.code, code);
    assert.equal(checked.result.error.field, field);

    const wire = api(artworkSiteRoutes());
    const pushed = await cliRun(workspace, ["theme", "push"], wire);
    assert.equal(pushed.exitCode, 1);
    assert.equal(pushed.result.error.code, code);
    assert.equal(pushed.result.error.field, field);
    assert.deepEqual(wire.calls, []);
  }

  await site.test("a second settings block would replace valid artwork with a clear", async (context) => {
    const workspace = await fixture(context, artworkWorkspace({
      artworkLibrary: ARTWORK_STORED_LIBRARY,
      pageArtwork: { items: [{ art: "ornament", anchor: "left", width: 8 }] },
    }));
    const document = await readWorkspaceJson(workspace, ARTWORK_STYLES_FILE);
    const replacement = { ...document.settings, pageArtwork: { items: [] } };
    await writeFile(
      workspacePath(workspace, ARTWORK_STYLES_FILE),
      `${JSON.stringify(document).slice(0, -1)},"settings":${JSON.stringify(replacement)}}`,
    );

    await assertRefused(workspace, "theme.settings_invalid", "taproot-styles.settings");
  });

  const ornament = JSON.stringify(ARTWORK_STORED_LIBRARY.ornament);
  const repeated = {
    artworkLibrary: `{"ornament":{"imageId":"${ARTWORK_PNG_ID}"},"ornament":${ornament}}`,
    cornerArtwork: '{"art":"missing","art":"ornament"}',
    horizontalRuleArtwork: '{"art":"ornament","opacity":0.4,"opacity":0.5}',
    placeVerdictArtwork: '{"items":[{"art":"ornament"}],"size":2,"size":3}',
    pageArtwork: '{"items":[{"art":"ornament","anchor":"left","width":8}],"items":[]}',
    footerArtwork: '[{"art":"ornament","height":{"wide":2,"wide":3}}]',
  };
  const placeholder = "ARTWORK_PLACEHOLDER";
  for (const [setting, value] of Object.entries(repeated)) {
    for (const serialized of [false, true]) {
      await site.test(`${setting} is ${serialized ? "serialized" : "inline"}`, async (context) => {
        const workspace = await fixture(context, artworkWorkspace({
          artworkLibrary: ARTWORK_STORED_LIBRARY,
          [setting]: serialized ? value : placeholder,
        }));
        if (!serialized) {
          const document = await readWorkspaceJson(workspace, ARTWORK_STYLES_FILE);
          await writeFile(
            workspacePath(workspace, ARTWORK_STYLES_FILE),
            JSON.stringify(document).replace(JSON.stringify(placeholder), value),
          );
        }

        await assertRefused(workspace, "theme.artwork_invalid", `taproot-styles.${setting}`);
      });
    }
  }
});

test("validate and theme push refuse duplicate place taxonomy keys in both workspace forms", async (site) => {
  const file = "settings/site-publishing-preferences.json";
  const invalid = '{"restaurant":{"hideCategory":false,"hideCategory":true}}';
  for (const serialized of [false, true]) {
    await site.test(serialized ? "serialized value" : "workspace object", async (context) => {
      const workspace = await fixture(context, artworkWorkspace({}));
      const document = await readWorkspaceJson(workspace, file);
      const placeholder = "PLACE_TAXONOMY_PLACEHOLDER";
      document.settings.placeTaxonomy = serialized ? invalid : placeholder;
      const source = JSON.stringify(document);
      await writeFile(workspacePath(workspace, file), serialized ? source : source.replace(JSON.stringify(placeholder), invalid));
      const wire = api(artworkSiteRoutes());
      for (const args of [["validate"], ["theme", "push"]]) {
        const result = await cliRun(workspace, args, wire);
        assert.equal(result.exitCode, 1);
        assert.equal(result.result.error.code, "theme.setting_invalid");
        assert.equal(result.result.error.field, "site-publishing-preferences.placeTaxonomy");
      }
      assert.deepEqual(wire.calls, []);
    });
  }
});

test("theme push reads a retained raster's size from the site when the workspace omits the library", async (site) => {
  const workspace = await fixture(site, artworkWorkspace({
    pageArtwork: { items: [{ art: "paper", anchor: "left", x: 1, width: 12, rotate: 90, showFrom: 95 }] },
  }));
  const library = JSON.stringify({ paper: { imageId: ARTWORK_PNG_ID } });
  const sized = api(artworkSiteRoutes({
    artworkLibrary: library,
    artworkLibraryImages: [{ imageId: ARTWORK_PNG_ID, width: 400, height: 200, responsiveUrls: [] }],
  }));
  const withSize = invoke(workspace, sized, { verb: "theme push", dryRun: true });
  await themePush(withSize.invocation);
  assert.equal(withSize.progress.some((line) => line.includes("page_artwork_overlaps_content")), false);

  const unsized = api(artworkSiteRoutes({ artworkLibrary: library }));
  const withoutSize = invoke(workspace, unsized, { verb: "theme push", dryRun: true });
  await themePush(withoutSize.invocation);
  assert.equal(withoutSize.progress.some((line) => line.includes("page_artwork_overlaps_content")), true);
});

test("theme push names a raster that was never uploaded, or changed after its upload", async (site) => {
  const library = { paper: { file: "artwork/paper.png" } };
  const missing = await fixture(site, artworkWorkspace({ artworkLibrary: library }, { uploaded: false }));
  const wire = api(artworkSiteRoutes());
  await assert.rejects(
    themePush(invoke(missing, wire, { verb: "theme push" }).invocation),
    (error) => error.code === "theme.artwork_file_not_uploaded" && error.field === "taproot-styles.artworkLibrary.paper",
  );

  const changed = await fixture(site, { ...artworkWorkspace({ artworkLibrary: library }), "artwork/paper.png": Buffer.from("edited since the upload") });
  await assert.rejects(
    themePush(invoke(changed, wire, { verb: "theme push" }).invocation),
    (error) => error.code === "theme.artwork_file_not_uploaded",
  );
  assert.deepEqual(writes(wire), []);
});

test("plan reports an unknown artwork name as a presentation problem and still finishes the report", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files: artworkFiles({ placeVerdictArtwork: { items: [{ art: "missing" }], size: 2 } }) }));
  const wire = api([...artworkSiteRoutes(), ...siteRoutes()]);

  const planned = await cliRun(workspace, ["plan"], wire);

  assert.equal(planned.result.ready, false, planned.stderr);
  assert.ok(
    planned.result.problems.some((problem) => problem.code === "theme.artwork_unknown" && problem.field === "taproot-styles.placeVerdictArtwork"),
    JSON.stringify(planned.result.problems),
  );
  assert.deepEqual(writes(wire), []);

  const retained = api([
    ...artworkSiteRoutes({ artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY) }),
    ...siteRoutes(),
  ]);
  const clean = await fixture(site, wholeWorkspace({ uploaded: true, files: artworkFiles({ placeVerdictArtwork: { items: [{ art: "ornament" }], size: 2 } }) }));
  const passed = await cliRun(clean, ["plan"], retained);
  assert.equal(passed.result.problems.some((problem) => problem.code === "theme.artwork_unknown"), false, JSON.stringify(passed.result.problems));
});

test("plan refuses a library image the site holds as a JPEG before apply writes anything", async (site) => {
  const jpegId = "33333333-3333-4333-8333-333333333333";
  const jpegBytes = Buffer.from("jpeg bytes, only hashed");
  const siteImage = (imageId, imageType) => ({
    image: { imageId, imageType, uploadedName: "art", width: 100, height: 100 },
    processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
  });
  const planned = async (jpegType, stringForm = false) => {
    const library = { paper: { imageId: ARTWORK_PNG_ID }, photo: { imageId: jpegId } };
    const files = artworkFiles({
      artworkLibrary: stringForm ? JSON.stringify(library) : library,
    });
    // The id is known to the workspace (recorded by media upload), so only the site's own record can refuse it.
    // The serialized form names the image only through the pull manifest, as a pulled-but-not-downloaded entry does.
    if (stringForm) files[".taproot-site-manifest.json"] = { ...wholeWorkspace()[".taproot-site-manifest.json"], appearance: { imageIds: [ARTWORK_PNG_ID, jpegId] } };
    else files[".taproot-site-media.json"].media["artwork/photo.jpg"] = artworkUpload(jpegId, jpegBytes, "image/jpeg");
    const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files }));
    // The first matching route answers, so the site's own image record goes ahead of the stock one.
    const wire = api([
      {
        method: "GET",
        pattern: SITE_IMAGES,
        // Only the ids the plan asks for come back, so an id the plan never looks up stays unread.
        reply: (call) => {
          const asked = new Set(call.query.getAll("imageIds"));
          const images = [siteImage(ARTWORK_PNG_ID, "IMAGE_TYPE_PNG"), siteImage(jpegId, jpegType)].filter(entry => asked.has(entry.image.imageId));
          return { images, nextPageToken: "", totalImages: images.length, processingImages: 0 };
        },
      },
      ...artworkSiteRoutes(),
      ...siteRoutes(),
    ]);
    return { result: (await cliRun(workspace, ["plan"], wire)).result, wire };
  };

  const refused = await planned("IMAGE_TYPE_JPEG");
  assert.equal(refused.result.ready, false);
  const problem = refused.result.problems.find((entry) => entry.code === "theme.artwork_file_invalid");
  assert.ok(problem, JSON.stringify(refused.result.problems));
  assert.equal(problem.field, "taproot-styles.artworkLibrary");
  assert.ok(problem.message.includes(jpegId));
  assert.deepEqual(writes(refused.wire), []);

  const accepted = await planned("IMAGE_TYPE_WEBP");
  assert.equal(accepted.result.problems.some((entry) => entry.code === "theme.artwork_file_invalid"), false, JSON.stringify(accepted.result.problems));

  // The serialized library form is checked the same way.
  const serialized = await planned("IMAGE_TYPE_JPEG", true);
  assert.equal(serialized.result.ready, false);
  assert.ok(
    serialized.result.problems.some((entry) => entry.code === "theme.artwork_file_invalid" && entry.message.includes(jpegId)),
    JSON.stringify(serialized.result.problems),
  );
});

test("plan refuses a library image that is a processed PNG but not a library image, such as a video poster", async (site) => {
  const posterId = "44444444-4444-4444-8444-444444444444";
  const files = artworkFiles({ artworkLibrary: { paper: { imageId: ARTWORK_PNG_ID }, poster: { imageId: posterId } } });
  files[".taproot-site-media.json"].media["artwork/poster.png"] = artworkUpload(posterId, Buffer.from("poster bytes, only hashed"), "image/png");
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files }));
  const siteImage = (imageId) => ({
    image: { imageId, imageType: "IMAGE_TYPE_PNG", uploadedName: "art", width: 100, height: 100 },
    processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
  });
  // The server answers every purpose by default and leaves the poster out when asked for the library only.
  const wire = api([
    {
      method: "GET",
      pattern: SITE_IMAGES,
      reply: (call) => {
        const library = call.query.get("libraryOnly") === "true";
        return {
          images: call.query.getAll("imageIds")
            .filter((id) => id === ARTWORK_PNG_ID || (id === posterId && !library))
            .map(siteImage),
          nextPageToken: "",
          totalImages: 2,
          processingImages: 0,
        };
      },
    },
    ...artworkSiteRoutes(),
    ...siteRoutes(),
  ]);

  const { result } = await cliRun(workspace, ["plan"], wire);

  assert.equal(result.ready, false);
  const refusals = result.problems.filter((entry) => entry.code === "theme.artwork_file_invalid");
  assert.equal(refusals.length, 1, JSON.stringify(result.problems));
  assert.ok(refusals[0].message.includes(posterId));
  assert.deepEqual(writes(wire), []);
});

test("validate judges artwork against the workspace's own library while plan leaves the site's library to the comparison", async (site) => {
  const withoutLibrary = await fixture(site, wholeWorkspace({ uploaded: true, files: artworkFiles({ cornerArtwork: { art: "ornament" } }) }));
  const strict = await cliRun(withoutLibrary, ["validate"]);
  assert.notEqual(strict.exitCode, 0);
  assert.ok(
    JSON.stringify(strict.result).includes("theme.artwork_unknown") && JSON.stringify(strict.result).includes("cornerArtwork"),
    JSON.stringify(strict.result),
  );

  const withLibrary = await fixture(site, wholeWorkspace({ uploaded: true, files: artworkFiles({
    artworkLibrary: { ornament: { file: "artwork/ornament.svg" } },
    cornerArtwork: { art: "ornament" },
  }) }));
  const passed = await cliRun(withLibrary, ["validate"]);
  assert.equal(passed.exitCode, 0, JSON.stringify(passed.result));
});

test("pull writes a raster library entry as a file only when the local file matches its upload", async (site) => {
  const stored = {
    ornament: { svg: { viewBox: "0 0 24 24", paths: [{ d: "M1 1L4 8", fill: "none", stroke: "#8c4", strokeWidth: "3", strokeLinecap: "butt", strokeLinejoin: "miter", fillRule: "nonzero" }] } },
    paper: { imageId: ARTWORK_PNG_ID },
    grain: { imageId: ARTWORK_WEBP_ID },
  };
  const workspace = await fixture(site, {
    "artwork/paper.png": ARTWORK_PNG_BYTES,
    // The WebP on disk is not what was uploaded, so the pull cannot name the file.
    "artwork/grain.webp": Buffer.from("different bytes"),
    ".taproot-site-media.json": {
      mediaManifestVersion: 2,
      siteId: SITE_ID,
      media: {
        "artwork/paper.png": artworkUpload(ARTWORK_PNG_ID, ARTWORK_PNG_BYTES, "image/png"),
        "artwork/grain.webp": artworkUpload(ARTWORK_WEBP_ID, ARTWORK_WEBP_BYTES, "image/webp"),
      },
    },
  });
  const wire = artworkPullSite(stored);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const { settings } = await readWorkspaceJson(workspace, ARTWORK_STYLES_FILE);
  assert.equal(settings.artworkLibrary.ornament.svg.paths[0].stroke, "#8c4");
  assert.deepEqual(settings.artworkLibrary.paper, { file: "artwork/paper.png" });
  assert.deepEqual(settings.artworkLibrary.grain, { imageId: ARTWORK_WEBP_ID });
  assert.deepEqual(settings.cornerArtwork, { art: "ornament" });
  // The manifest records the raster ids the site holds, whichever form the file takes.
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.ok(JSON.stringify(manifest.appearance).includes(ARTWORK_PNG_ID));
  assert.ok(JSON.stringify(manifest.appearance).includes(ARTWORK_WEBP_ID));
});

test("offline validate uses a pulled raster's dimensions for a rotated page layer without a local upload", async (site) => {
  const pageArtwork = {
    items: [{ art: "paper", anchor: "left", x: 1, width: 12, rotate: 90, showFrom: 95 }],
  };
  const width = 400;
  const height = 200;
  const dimensions = { imageId: ARTWORK_PNG_ID, width, height, responsiveUrls: [] };
  for (const artworkLibraryImages of [[dimensions], []]) {
    const workspace = await fixture(site, {
      ".taproot-site-media.json": { mediaManifestVersion: 2, siteId: SITE_ID, media: {} },
    });
    const wire = artworkPullSite({ paper: { imageId: ARTWORK_PNG_ID } }, { art: "paper" }, {
      pageArtwork: JSON.stringify(pageArtwork),
      artworkLibraryImages,
    });
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

    const { settings } = await readWorkspaceJson(workspace, ARTWORK_STYLES_FILE);
    const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
    const hasDimensions = artworkLibraryImages.length > 0;
    assert.deepEqual(settings.artworkLibrary.paper, { imageId: ARTWORK_PNG_ID });
    assert.deepEqual(settings.pageArtwork, pageArtwork);
    assert.deepEqual(manifest.appearance.artworkImages, hasDimensions ? { [ARTWORK_PNG_ID]: { width, height } } : undefined);

    const validated = await cliRun(workspace, ["validate"]);
    assert.equal(validated.exitCode, 0, validated.stderr);
    // The rotated 2:1 drawing clears the well at a 95 rem viewport. The square fallback overlaps.
    assert.equal(validated.stderr.includes("appearance.page_artwork_overlaps_content"), !hasDimensions);
  }
});

test("pull keeps a stored retired corner value as stored and validate then names the new form", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-media.json": { mediaManifestVersion: 2, siteId: SITE_ID, media: {} },
  });

  await pull(invoke(workspace, artworkPullSite({ paper: { imageId: ARTWORK_PNG_ID } }, RETIRED_CORNER), { verb: "pull" }).invocation);

  const { settings } = await readWorkspaceJson(workspace, ARTWORK_STYLES_FILE);
  assert.deepEqual(settings.cornerArtwork, RETIRED_CORNER);
  const validated = await cliRun(workspace, ["validate"]);
  assert.notEqual(validated.exitCode, 0);
  assert.deepEqual(validated.result.error, { code: "theme.artwork_invalid", field: "taproot-styles.cornerArtwork" });
  assert.ok(validated.stderr.includes("artworkLibrary"), validated.stderr);
});

test("theme push moves a site off a retired stored value in one save, and reports one it leaves alone", async (site) => {
  const stored = { artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY), cornerArtwork: JSON.stringify(RETIRED_CORNER) };
  const replaced = await fixture(site, artworkWorkspace({
    artworkLibrary: ARTWORK_FILES_LIBRARY,
    cornerArtwork: { art: "ornament" },
  }));
  const wire = api(artworkSiteRoutes(stored));

  const result = await themePush(invoke(replaced, wire, { verb: "theme push" }).invocation);

  assert.equal(result.applied, true);
  assert.equal(wire.matching("POST", PRESENTATION).length, 1);
  assert.deepEqual(JSON.parse(artworkWrites(wire).find((write) => write.setting === "cornerArtwork").value), { art: "ornament" });

  // A slot the push clears is replaced as well.
  const cleared = await fixture(site, artworkWorkspace({ artworkLibrary: ARTWORK_FILES_LIBRARY, cornerArtwork: "" }));
  const clearing = api(artworkSiteRoutes(stored));
  assert.equal((await themePush(invoke(cleared, clearing, { verb: "theme push" }).invocation)).applied, true);

  // A retired value the workspace leaves out stays on the site, so the push reports it and writes nothing.
  const omitted = await fixture(site, artworkWorkspace({ artworkLibrary: ARTWORK_FILES_LIBRARY }));
  const refusing = api(artworkSiteRoutes(stored));
  await assert.rejects(
    themePush(invoke(omitted, refusing, { verb: "theme push" }).invocation),
    (error) => error.code === "theme.artwork_invalid" && error.field === "taproot-styles.cornerArtwork",
  );
  assert.deepEqual(writes(refusing), []);
});

test("theme push sends footerArtwork as canonical text and pull returns the same layers", async (site) => {
  const workspace = await fixture(site, footerArtworkWorkspace({ footerArtwork: FOOTER_LAYERS }));
  const wire = api(artworkSiteRoutes());

  assert.equal((await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation)).applied, true);

  const sent = footerArtworkWrites(wire);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].value, FOOTER_LAYERS_TEXT);

  const pulled = await fixture(site, {});
  const pullWire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    ...artworkSiteRoutes({ artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY), footerArtwork: FOOTER_LAYERS_TEXT }),
  ]);
  await pull(invoke(pulled, pullWire, { verb: "pull" }).invocation);
  const styles = await readWorkspaceJson(pulled, "settings/taproot-styles.json");
  assert.deepEqual(styles.settings.footerArtwork, FOOTER_LAYERS);
});

test("pull writes an empty footerArtwork array whether the site returns an empty string, null or nothing", async (site) => {
  for (const footerArtwork of ["", null, undefined]) {
    const workspace = await fixture(site, {});
    const wire = api([
      { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
      { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
      ...artworkSiteRoutes(footerArtwork === undefined ? {} : { footerArtwork }),
    ]);
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    const styles = await readWorkspaceJson(workspace, "settings/taproot-styles.json");
    assert.deepEqual(styles.settings.footerArtwork, [], String(footerArtwork));
  }
});

test("theme push keeps an empty footerArtwork off the request unless it clears saved layers", async (site) => {
  // The site holds none, so an older server is never sent the field.
  const idle = await fixture(site, footerArtworkWorkspace({ footerArtwork: [] }));
  const none = api(artworkSiteRoutes());
  const idleResult = await themePush(invoke(idle, none, { verb: "theme push" }).invocation);
  assert.equal(idleResult.applied, true);
  assert.deepEqual(footerArtworkWrites(none), []);
  assert.ok(!idleResult.written.items.includes("SETTING_TYPE_TAPROOT_STYLES.footerArtwork"));

  // An omitted key leaves the site's layers alone.
  const omitted = await fixture(site, footerArtworkWorkspace({}));
  const keeps = api(artworkSiteRoutes({ footerArtwork: FOOTER_LAYERS_TEXT, artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY) }));
  await themePush(invoke(omitted, keeps, { verb: "theme push" }).invocation);
  assert.deepEqual(footerArtworkWrites(keeps), []);

  // An explicit [] clears them, and "" does too.
  for (const cleared of [[], ""]) {
    const workspace = await fixture(site, footerArtworkWorkspace({ footerArtwork: cleared }));
    const clears = api(artworkSiteRoutes({ footerArtwork: FOOTER_LAYERS_TEXT, artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY) }));
    await themePush(invoke(workspace, clears, { verb: "theme push" }).invocation);
    assert.deepEqual(footerArtworkWrites(clears).map((write) => write.value), [""]);
  }
});

test("theme push refuses null footerArtwork before clearing saved layers", async (site) => {
  const workspace = await fixture(site, footerArtworkWorkspace({ footerArtwork: null }));
  const wire = api(artworkSiteRoutes({
    footerArtwork: FOOTER_LAYERS_TEXT,
    artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY),
  }));

  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
    (error) => error.code === "theme.artwork_invalid" && error.field === "taproot-styles.footerArtwork",
  );
  assert.deepEqual(wire.calls, []);
});

test("a lost-response retry of a footerArtwork clear still matches the pending save", async (site) => {
  const held = { footerArtwork: FOOTER_LAYERS_TEXT, artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY) };
  const workspace = await fixture(site, footerArtworkWorkspace({ footerArtwork: [] }));
  const lost = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ styleSettings: held }) },
    { method: "POST", pattern: PRESENTATION, reply: () => { throw new Error("socket hang up"); } },
  ]);
  await assert.rejects(
    themePush(invoke(workspace, lost, { verb: "theme push" }).invocation),
    (error) => error?.code === "transport.mutation_ambiguous",
  );
  // The transport may retry the request; every attempt carries the clear.
  assert.ok(footerArtworkWrites(lost).length > 0);
  assert.ok(footerArtworkWrites(lost).every((write) => write.value === ""));

  // The save committed, so the site now holds none: the retry must still send the same request.
  const retry = api([
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: presentationReply({
        revision: NEXT_PRESENTATION_REVISION,
        styleSettings: { artworkLibrary: held.artworkLibrary, footerArtwork: "" },
      }),
    },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call, { applied: false }) },
  ]);
  const { invocation, progress } = invoke(workspace, retry, { verb: "theme push" });
  const result = await themePush(invocation);

  assert.equal(result.ok, true);
  assert.ok(progress.some((line) => line.includes("Replaying the presentation save")));
  assert.ok(footerArtworkWrites(retry).length > 0);
  assert.ok(footerArtworkWrites(retry).every((write) => write.value === ""));
});

test("theme push refuses footerArtwork layers by index before any save", async (site) => {
  const cases = [
    [[...FOOTER_LAYERS, ...FOOTER_LAYERS, FOOTER_LAYERS[0]], "taproot-styles.footerArtwork", "theme.artwork_invalid"],
    [[{ art: "ornament", height: { wide: 0 } }], "taproot-styles.footerArtwork[0]", "theme.artwork_invalid"],
    [[{ art: "ornament", height: { wide: 21 } }], "taproot-styles.footerArtwork[0]", "theme.artwork_invalid"],
    [[FOOTER_LAYERS[0], { art: "ornament", height: { wide: 3 }, align: "middle" }], "taproot-styles.footerArtwork[1]", "theme.artwork_invalid"],
    [[{ art: "ornament", height: { wide: 3 }, repeat: "y" }], "taproot-styles.footerArtwork[0]", "theme.artwork_invalid"],
    [[{ art: "ornament", height: { wide: 3 }, fill: "#ff0000" }], "taproot-styles.footerArtwork[0]", "theme.artwork_invalid"],
    [[FOOTER_LAYERS[0], { art: "missing", height: { wide: 3 } }], "taproot-styles.footerArtwork[1].art", "theme.artwork_unknown"],
    [[{ art: "ornament", height: { wide: 3 }, context: "nowhere" }], "taproot-styles.footerArtwork[0].context", "settings.context_unknown"],
  ];
  for (const [footerArtwork, field, code] of cases) {
    const workspace = await fixture(site, footerArtworkWorkspace({ footerArtwork }));
    const wire = api(artworkSiteRoutes());
    await assert.rejects(
      themePush(invoke(workspace, wire, { verb: "theme push" }).invocation),
      (error) => {
        // The field names the layer, and the part of it that failed when the validator can say which.
        assert.equal(error.code, code, `${JSON.stringify(footerArtwork)}: ${error.message}`);
        assert.ok(error.field === field || error.field.startsWith(`${field}.`), `${error.field}: ${error.message}`);
        return true;
      },
    );
    assert.deepEqual(writes(wire), []);
  }
});

test("theme push --dry-run names footerArtwork art that a library replacement would break", async (site) => {
  const workspace = await fixture(site, footerArtworkWorkspace({ artworkLibrary: { other: { file: "artwork/ornament.svg" } } }));
  const wire = api(artworkSiteRoutes({
    artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY),
    footerArtwork: JSON.stringify([{ art: "ornament", height: { wide: 3 } }]),
  }));
  await assert.rejects(
    themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation),
    (error) => error.code === "theme.artwork_unknown" && error.field === "taproot-styles.footerArtwork[0].art",
  );
  assert.deepEqual(writes(wire), []);
});

test("theme push warns, without blocking, when footerArtwork sits above a disabled footer", async (site) => {
  const warning = /appearance\.footer_artwork_inert.*footerArtwork/u;
  const enabledFooter = { enabled: true };
  const disabledFooter = { enabled: false };
  const routes = (footerSettings, styleSettings) => [
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ footerSettings, styleSettings }) },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: (call) => ({
        applied: true,
        presentation: presentationReply({
          revision: NEXT_PRESENTATION_REVISION,
          styleSettings,
          footerSettings: { ...footerSettings, context: call.body.footerContext, logoVariant: call.body.footerLogoVariant },
        }),
      }),
    },
  ];

  // A live push judges the saved presentation in the response.
  const off = await fixture(site, footerArtworkWorkspace({ footerArtwork: FOOTER_LAYERS }, { footerEnabled: false }));
  const offRun = invoke(off, api(routes(disabledFooter, { footerArtwork: FOOTER_LAYERS_TEXT })), { verb: "theme push" });
  assert.equal((await themePush(offRun.invocation)).applied, true);
  assert.equal(offRun.progress.filter((line) => warning.test(line)).length, 1);

  const on = await fixture(site, footerArtworkWorkspace({ footerArtwork: FOOTER_LAYERS }));
  const onRun = invoke(on, api(routes(enabledFooter, { footerArtwork: FOOTER_LAYERS_TEXT })), { verb: "theme push" });
  await themePush(onRun.invocation);
  assert.equal(onRun.progress.some((line) => warning.test(line)), false);

  // A dry run judges the effective value: an explicit [] suppresses the note, an omitted key keeps the site's layers.
  const cleared = await fixture(site, footerArtworkWorkspace({ footerArtwork: [] }, { footerEnabled: false }));
  const clearedRun = invoke(cleared, api(routes(disabledFooter, { footerArtwork: FOOTER_LAYERS_TEXT, artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY) })), { verb: "theme push", dryRun: true });
  await themePush(clearedRun.invocation);
  assert.equal(clearedRun.progress.some((line) => warning.test(line)), false);

  const stale = await fixture(site, footerArtworkWorkspace({}, { footerEnabled: false }));
  const staleRun = invoke(stale, api(routes(disabledFooter, { footerArtwork: FOOTER_LAYERS_TEXT, artworkLibrary: JSON.stringify(ARTWORK_STORED_LIBRARY) })), { verb: "theme push", dryRun: true });
  await themePush(staleRun.invocation);
  assert.equal(staleRun.progress.filter((line) => warning.test(line)).length, 1);
});

test("theme push carries all six footer border properties at scheme and footer-context scope (TR01481)", async (site) => {
  const stylesFile = "settings/taproot-styles.json";
  const source = themeWorkspace();
  const styles = source[stylesFile].settings;
  const schemeBorders = (scheme) => ({
    "--esp-footer-border-width": scheme === "light" ? "0.125rem" : "0.0625rem",
    "--esp-footer-border-style": scheme === "light" ? "dashed" : "double",
    "--esp-footer-border-color": scheme === "light" ? "--esp-color-link" : "--esp-color-border",
    "--esp-footer-bottom-border-width": "0.0625rem",
    "--esp-footer-bottom-border-style": "dotted",
    "--esp-footer-bottom-border-color": "--esp-color-border",
  });
  const contextBorders = { ...schemeBorders("dark"), "--esp-footer-border-style": "solid" };
  for (const scheme of ["light", "dark"]) {
    const theme = styles[`${scheme}Theme`];
    theme.componentProperties = schemeBorders(scheme);
    theme.contexts.feature = { ...theme.contexts.feature, componentProperties: contextBorders };
  }
  const workspace = await fixture(site, source);
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ footerSettings: source["settings/site-publishing-preferences.json"].settings.footerSettings }) },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
  ]);

  const result = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);

  assert.equal(result.applied, true);
  const sent = wire.matching("POST", PRESENTATION)[0].body.settings;
  for (const scheme of ["light", "dark"]) {
    const theme = parseTheme(sent.find(({ setting }) => setting === `${scheme}Theme`).value);
    assert.deepEqual(theme.componentProperties, schemeBorders(scheme));
    assert.deepEqual(theme.contexts.feature.componentProperties, contextBorders);
  }
});


test("a mixed-release Article end update uses the v3 binding and never retries the older route", async (site) => {
  const input = "pages/story.md";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    [input]: displayAuthorSource(""),
  });
  const state = { created: false, suppressed: false, mark: "a" };
  const routes = articleEndSite(state);
  const explicit = routes.find(route => route.method === "PATCH" && route.pattern === ARTICLE_END_UPDATE);
  let bindingAvailable = false;
  const wire = api([
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: () => authoringV3Capabilities(true) },
    { ...explicit, pattern: AUTHORING_V3_EXPLICIT_PAGE_UPDATE,
      reply: call => bindingAvailable ? explicit.reply(call) : jsonResponse({}, 404) },
    ...routes,
  ]);
  const push = () => pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  await push();
  await writeWorkspaceFile(workspace.workspaceDir, input, Buffer.from(displayAuthorSource("articleEnd: false\n")
    + '\n```component:cta\n{"heading":"Read more","compact":{"borderWidth":0}}\n```\n'));

  await assert.rejects(push);
  assert.equal(wire.matching("PATCH", ARTICLE_END_UPDATE).length, 0);
  bindingAvailable = true;
  assert.equal((await push()).pages.updated, 1);
  const [first, second] = wire.matching("PATCH", AUTHORING_V3_EXPLICIT_PAGE_UPDATE);
  assert.deepEqual(first.body, second.body);
  assert.equal(second.body.suppressArticleEnd, true);
  assert.equal(wire.matching("PATCH", ARTICLE_END_UPDATE).length, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("footer push preflights new purpose links and uses the versioned write after activation", async (site) => {
  const footer = authorableFooter();
  const files = footerWorkspace(footer);
  const proposed = structuredClone(footer);
  proposed.bottomLinks[0].externalUrl = "taproot-legal:privacy";
  files["settings/site-publishing-preferences.json"].settings.footerSettings = proposed;
  const workspace = await fixture(site, files);
  let enabled;
  let current = footer;
  const wire = api([
    { method: "GET", pattern: SETTINGS, reply: () => ({ sitePublishingPreferences: { footerSettings: current } }) },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: () => enabled === undefined
      ? capabilityDenied("site.pages.edit_any", [CAPABILITY_DESIGN], [CAPABILITY_CONTENT])
      : authoringV3Capabilities(enabled) },
    { method: "POST", pattern: AUTHORING_V3_FOOTER, reply: ({ body }) => ({ footerSettings: current = body.footerSettings }) },
    { method: "POST", pattern: FOOTER_SETTINGS, reply: ({ body }) => ({ footerSettings: current = body.footerSettings }) },
  ]);
  const push = () => footerPush(invoke(workspace, wire, { verb: "footer push", capabilities: [CAPABILITY_DESIGN] }).invocation);
  for (enabled of [undefined, false]) await assert.rejects(push(), { code: "authoring.v3_writes_unavailable" });
  assert.equal(wire.matching("POST", FOOTER_SETTINGS).length, 0);
  enabled = true;
  assert.equal((await push()).ok, true);
  assert.equal(wire.matching("POST", AUTHORING_V3_FOOTER).length, 1);
  enabled = false;
  const document = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  document.settings.footerSettings.bottomLinks[0].label = "Privacy statement";
  await writeWorkspaceJson(workspace.workspaceDir, "settings/site-publishing-preferences.json", document);
  assert.equal((await push()).ok, true);
  assert.equal(wire.matching("POST", AUTHORING_V3_FOOTER).length, 1);
  assert.equal(wire.matching("POST", FOOTER_SETTINGS).at(-1).body.footerSettings.bottomLinks[0].label, "Privacy statement");
});

test("theme push fences the form border color and can save it through the v3 presentation binding", async (site) => {
  const files = themeWorkspace();
  const publishing = files["settings/site-publishing-preferences.json"].settings;
  const current = presentationReply({ publishing, footerSettings: publishing.footerSettings });
  publishing.formBoxBorderColor = "#112233";
  const workspace = await fixture(site, files);
  let enabled;
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: current },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: () => authoringV3Capabilities(enabled) },
    { method: "POST", pattern: AUTHORING_V3_PRESENTATION, reply: presentationSaveReply },
  ]);
  const push = () => themePush(invoke(workspace, wire, { verb: "theme push", capabilities: [CAPABILITY_DESIGN] }).invocation);
  for (enabled of [undefined, false]) await assert.rejects(push(), { code: "authoring.v3_writes_unavailable" });
  assert.equal(wire.matching("POST", PRESENTATION).length, 0);
  enabled = true;
  assert.equal((await push()).ok, true);
  const [save] = wire.matching("POST", AUTHORING_V3_PRESENTATION);
  assert.equal(save.body.settings.find(({ setting }) => setting === "formBoxBorderColor").value, "#112233");
});

test("theme push preserves width omission, round-trips a custom width and sends explicit Content", async (site) => {
  const files = themeWorkspace();
  let current = formWidthPresentation();
  let activation;
  let saves = 0;
  const widthOperation = (call) => call.body.settings.find(({ setting }) => setting === "formBoxWidth");
  const save = (call) => {
    const operation = widthOperation(call);
    if (operation !== undefined) current.sitePublishingPreferences.formBoxWidth = operation.value;
    current = { ...current, revision: (++saves).toString(16).padStart(64, "0") };
    return { applied: true, presentation: current };
  };
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: () => current },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: () => authoringV3Capabilities(activation) },
    { method: "POST", pattern: PRESENTATION, reply: save },
    { method: "POST", pattern: AUTHORING_V3_PRESENTATION, reply: save },
  ]);
  const options = { verb: "theme push", capabilities: [CAPABILITY_DESIGN] };
  const workspace = await fixture(site, files);
  const read = () => readWorkspaceJson(workspace, WIDTH_PREFERENCES_FILE);
  const pullSettings = () => pull(invoke(workspace, wire, {
    verb: "pull", settingsOnly: true, capabilities: [CAPABILITY_DESIGN],
  }).invocation);
  const push = (dryRun = false) => themePush(invoke(workspace, wire, { ...options, dryRun }).invocation);
  const writeWidth = async (value) => {
    const document = await read();
    if (value === undefined) delete document.settings.formBoxWidth;
    else document.settings.formBoxWidth = value;
    await writeWorkspaceJson(workspace.workspaceDir, WIDTH_PREFERENCES_FILE, document);
  };

  await pullSettings();
  assert.equal(Object.hasOwn((await read()).settings, "formBoxWidth"), false);
  assert.equal((await push()).ok, true);
  assert.equal(widthOperation(wire.matching("POST", PRESENTATION)[0]), undefined);

  await writeWidth("wide");
  await assert.rejects(push(), error => {
    const failure = failureResult(error).error;
    assert.equal(failure.code, "theme.setting_invalid");
    assert.match(failure.message, /formBoxWidth.*reading.*content.*0\.25/u);
    return true;
  });
  await writeWidth("47.50");
  const docs = await fixture(site, { ...files, [WIDTH_PREFERENCES_FILE]: await read() }, {
    config: { authoringSurface: "docs-presentation" },
  });
  const docsWire = api([]);
  await assert.rejects(themePush(invoke(docs, docsWire, { ...options, dryRun: true }).invocation), {
    code: "theme.form_width_unsupported", field: "site-publishing-preferences.formBoxWidth",
  });
  assert.deepEqual(docsWire.calls, []);

  for (activation of [undefined, false]) await assert.rejects(push(), { code: "authoring.v3_writes_unavailable" });
  assert.equal(wire.matching("POST", AUTHORING_V3_PRESENTATION).length, 0);
  activation = true;
  assert.equal((await push(true)).ok, true);
  assert.equal(wire.matching("POST", AUTHORING_V3_PRESENTATION).length, 0);
  const widthField = "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES.formBoxWidth";
  assert.ok((await push()).written.items.includes(widthField));
  assert.equal(widthOperation(wire.matching("POST", AUTHORING_V3_PRESENTATION)[0]).value, "47.5");
  await pullSettings();
  assert.equal((await read()).settings.formBoxWidth, "47.5");

  activation = false;
  const brandFile = "settings/site-header.json";
  const brand = await readWorkspaceJson(workspace, brandFile);
  brand.settings.brandText = "New brand name";
  await writeWorkspaceJson(workspace.workspaceDir, brandFile, brand);
  assert.equal((await push()).written.items.includes(widthField), false);
  const retained = wire.matching("POST", AUTHORING_V3_PRESENTATION).at(-1);
  assert.equal(widthOperation(retained).value, "47.5");
  assert.ok(retained.body.settings.some(({ setting, value }) => setting === "brandText" && value === "New brand name"));

  await writeWidth(undefined);
  assert.equal((await push()).ok, true);
  assert.equal(widthOperation(wire.matching("POST", PRESENTATION).at(-1)), undefined);
  assert.equal(current.sitePublishingPreferences.formBoxWidth, "47.5");

  await writeWidth("content");
  await assert.rejects(push(), { code: "authoring.v3_writes_unavailable" });
  activation = true;
  assert.equal((await push()).ok, true);
  await pullSettings();
  assert.equal((await read()).settings.formBoxWidth, "content");
});

test("an Article end newsletter retains its width during an unrelated paused theme edit", async (site) => {
  const block = { key: "newsletter", name: "Newsletter", form: { formId: CONTACT_FORM_ID, width: "reading" } };
  const current = {
    ...formWidthPresentation(),
    reusableBlockDefinitions: { blocks: [block] },
    reusableBlockForms: { rows: [{ key: "signup", name: "Signup", formId: CONTACT_FORM_ID, version: 3 }] },
    articleEnd: { defaultCtaKey: block.key, rules: [] },
  };
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: () => current },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: authoringV3Capabilities(false) },
    { method: "POST", pattern: AUTHORING_V3_PRESENTATION, reply: ({ body }) => {
      assert.deepEqual(body.reusableBlockDefinitions.blocks, [block]);
      assert.equal(body.articleEnd.defaultCtaKey, block.key);
      current.headerSettings.brandText = "Garden notes";
      current.revision = "b".repeat(64);
      return { applied: true, presentation: current };
    } },
  ]);
  const request = (verb) => invoke(workspace, wire, { verb, settingsOnly: true, capabilities: [CAPABILITY_DESIGN] }).invocation;
  await pull(request("pull"));
  const header = await readWorkspaceJson(workspace, "settings/site-header.json");
  header.settings.brandText = "Garden notes";
  await writeWorkspaceJson(workspace.workspaceDir, "settings/site-header.json", header);
  assert.equal((await themePush(request("theme push"))).ok, true);
  assert.equal(wire.matching("POST", AUTHORING_V3_PRESENTATION).length, 1);
  await pull(request("pull"));
  const { blocks } = await readWorkspaceJson(workspace, "settings/reusable-blocks.json");
  assert.deepEqual(blocks[0].data, { formKey: "signup", width: "reading" });
});

test("pages validate and push refuse invalid form widths and excess reference fields before edits", async (site) => {
  const file = "pages/about.md";
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  const wire = api(siteRoutes());
  const bad = ["", 47.25, "wide", "19.75", "47.2", "73", "47.25rem"];
  const rejected = [
    ...bad.map(width => ["form", { formKey: "contact", width }, /width.*inherit/u]),
    ["form", { reusableKey: "signup", width: null }, /width/u],
    ["form", { reusableKey: "signup", width: "reading", heading: "Hello" }, /reusable/u],
    ["cta", { reusableKey: "welcome", width: "content" }, /reusable/u],
    ["section", { reusableKey: "welcome", width: "content" }, /reusable/u],
  ];

  for (const [type, data, guidance] of rejected) {
    await writeFile(workspacePath(workspace, file), ABOUT_MARKDOWN + formWidthFence(type, data));
    for (const args of [["validate"], ["pages", "push", "about"]]) {
      const result = await cliRun(workspace, args, wire);
      assert.equal(result.exitCode, 1, JSON.stringify(data));
      assert.ok(failureCodes(result.result.error).includes("content.component_data"), JSON.stringify(result.result));
      assert.match(result.stderr, guidance);
    }
  }
  assert.deepEqual(writes(wire), []);
});

test("page writes round-trip direct and reusable widths and keep the compatible binding on pause", async (site) => {
  const placements = [
    { formKey: "contact", width: "47.50" },
    { reusableKey: "signup", width: "reading" },
    { reusableKey: "weekly", width: "content" },
  ];
  const initial = await fixture(site, wholeWorkspace({ uploaded: true, files: {
    "pages/about.md": ABOUT_MARKDOWN + placements.map(data => formWidthFence("form", data)).join("\n"),
  } }));
  const weekly = { key: "weekly", label: "Weekly signup", form: { formId: CONTACT_FORM_ID } };
  const catalog = structuredClone(REUSABLE_CATALOG);
  catalog.definitions.rows.push(weekly);
  let activation;
  let current;
  const revisions = ["a", "b", "c"];
  const save = ({ body }) => {
    const summary = draftSummary(ABOUT_PAGE_ID, "about", {
      title: body.title, bodyRevision: articleEndRevision(revisions.shift()),
    });
    current = { ...summary, template: body.template };
    return summary;
  };
  const wire = api([
    { method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: catalog },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: () => authoringV3Capabilities(activation) },
    { method: "GET", pattern: PAGES_LIST, reply: () => ({ pages: current === undefined
      ? [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" })] : [current], nextPageToken: "" }) },
    { method: "GET", pattern: PAGE_BY_ID, reply: () => current },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    formsRoute(),
    { method: "POST", pattern: AUTHORING_V3_PAGES, reply: save },
    { method: "PATCH", pattern: AUTHORING_V3_PAGE_UPDATE, reply: save },
  ]);
  const push = (workspace) => pagesPush(invoke(workspace, wire, {
    verb: "pages push", content: REAL_CONTENT, pagePaths: ["about"],
  }).invocation);
  const formNodes = (doc) => doc.content.filter(node => node.attrs?.componentType === "form");
  const formData = (doc) => formNodes(doc).map(node => JSON.parse(node.attrs.componentData));
  assert.equal((await cliRun(initial, ["validate"])).exitCode, 0);
  for (activation of [undefined, false]) {
    await assert.rejects(() => push(initial), { code: "authoring.v3_writes_unavailable" });
  }
  assert.deepEqual(writes(wire), []);
  activation = true;
  assert.equal((await push(initial)).pages.created, 1);
  const [created] = wire.matching("POST", AUTHORING_V3_PAGES);
  assert.equal(created.body.formPlacementPresentationEdit, true);
  assert.deepEqual(formData(current.template.freeFormData.body), [
    { formId: CONTACT_FORM_ID, width: "47.5" }, ...placements.slice(1),
  ]);

  const workspace = await fixture(site);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const [entry] = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages;
  const document = await readWorkspaceJson(workspace, entry.file);
  assert.deepEqual(formData(document), [{ formKey: "contact", width: "47.5" }, ...placements.slice(1)]);
  document.content.push(paragraphDocument("More about the site.").content[0]);
  const write = () => writeWorkspaceJson(workspace.workspaceDir, entry.file, document);
  await write();

  activation = false;
  assert.equal((await push(workspace)).pages.updated, 1);
  const [retained] = wire.matching("PATCH", AUTHORING_V3_PAGE_UPDATE);
  assert.equal(retained.body.formPlacementPresentationEdit, undefined);
  assert.deepEqual(formData(retained.body.template.freeFormData.body), [
    { formId: CONTACT_FORM_ID, width: "47.5" }, ...placements.slice(1),
  ]);

  const [, signup, weeklySignup] = formNodes(document);
  signup.attrs.componentData = JSON.stringify({ reusableKey: "signup", width: "content" });
  weeklySignup.attrs.componentData = JSON.stringify({ reusableKey: "weekly", width: "reading" });
  await write();
  await assert.rejects(() => push(workspace), { code: "authoring.v3_writes_unavailable" });
  assert.equal(wire.matching("PATCH", AUTHORING_V3_PAGE_UPDATE).length, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("surface styles round-trip, preserve omission and gate changes and resets", async (site) => {
  const file = "settings/taproot-styles.json";
  const workspace = await fixture(site, themeWorkspace());
  const current = formWidthPresentation();
  let activation;
  let saves = 0;
  const save = ({ body }) => {
    const operation = body.settings.find(item => item.setting === "surfaceStyles");
    if (operation) current.styleSettings.surfaceStyles = operation.value;
    current.revision = (++saves).toString(16).padStart(64, "0");
    return { applied: true, presentation: current };
  };
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: () => current },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: () => authoringV3Capabilities(activation) },
    { method: "POST", pattern: PRESENTATION, reply: save },
    { method: "POST", pattern: AUTHORING_V3_PRESENTATION, reply: save },
  ]);
  const capabilities = [CAPABILITY_DESIGN];
  const refresh = async () => {
    await pull(invoke(workspace, wire, { verb: "pull", settingsOnly: true, capabilities }).invocation);
    return (await readWorkspaceJson(workspace, file)).settings.surfaceStyles;
  };
  const push = (dryRun = false) => themePush(invoke(workspace, wire, { verb: "theme push", capabilities, dryRun }).invocation);
  const write = async value => {
    const document = await readWorkspaceJson(workspace, file);
    document.settings.surfaceStyles = value;
    await writeWorkspaceJson(workspace.workspaceDir, file, document);
  };
  const value = { styles: { map: { edgeToEdge: true } }, defaults: { form: "map" }, reusable: { signup: "map" } };
  assert.equal(await refresh(), undefined);
  await write({ defaults: { form: "bad" } });
  await assert.rejects(push(), { code: "theme.setting_invalid" });
  await write(value);
  for (activation of [undefined, false]) await assert.rejects(push(), { code: "authoring.v3_writes_unavailable" });
  activation = true;
  const preview = await push(true);
  assert.equal(preview.ok, true);
  assert.deepEqual(preview.surfaceStyleWarnings.items.map(({ code, field }) => [code, field]), [
    ["surface.coverage_limited", "surfaceStyles.reusable.signup"], ["surface.coverage_limited", "surfaceStyle"],
  ]);
  assert.equal(saves, 0);
  assert.equal((await push()).ok, true);
  assert.equal(wire.matching("POST", AUTHORING_V3_PRESENTATION).length, 1);
  assert.deepEqual(await refresh(), value);
  activation = false;
  await write(undefined);
  await push();
  assert.deepEqual(await refresh(), value);
  await write({});
  await assert.rejects(push(), { code: "authoring.v3_writes_unavailable" });
  activation = true;
  await push();
  assert.equal(await refresh(), undefined);
});

test("surface choices on page placements pull, require revision-fenced edits and gate final removal", async (site) => {
  const revision = articleEndRevision("a");
  const body = { type: "doc", content: [
    { type: "section", attrs: { surfaceStyle: "paper" }, content: [
      { type: "blockquote", attrs: { surfaceStyle: "none" }, content: paragraphDocument("A quote").content },
      { type: "componentBlock", attrs: { componentType: "form", componentData: '{"reusableKey":"signup"}', surfaceStyle: "card" } },
    ] },
  ] };
  let activation = false;
  const current = { ...draftSummary(ABOUT_PAGE_ID, "about", { bodyRevision: revision }), template: { freeFormData: { body } } };
  const wire = api([
    { method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: REUSABLE_CATALOG },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: () => authoringV3Capabilities(activation) },
    { method: "GET", pattern: PAGES_LIST, reply: () => ({ pages: [current], nextPageToken: "" }) },
    { method: "GET", pattern: PAGE_BY_ID, reply: () => current },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PATCH", pattern: AUTHORING_V3_PAGE_UPDATE, reply: ({ body: request }) => {
      current.bodyRevision = articleEndRevision(current.bodyRevision === revision ? "b" : "c");
      current.template = request.template;
      return current;
    } },
  ]);
  const workspace = await fixture(site);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const [entry] = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages;
  const document = await readWorkspaceJson(workspace, entry.file);
  const [section] = document.content;
  const nodes = [section, ...section.content];
  assert.deepEqual(nodes.map(node => node.attrs.surfaceStyle), ["paper", "none", "card"]);
  const push = async (dryRun = false) => {
    await writeWorkspaceJson(workspace.workspaceDir, entry.file, document);
    return pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT, pagePaths: ["about"], dryRun }).invocation);
  };
  document.content.push(...paragraphDocument("Edited").content);
  const styles = themeWorkspace({ style: { surfaceStyles: { styles: { paper: {} } } } })[ARTWORK_STYLES_FILE];
  for (const input of [undefined, { ...styles, settings: { surfaceStyles: {} } }, { settings: { surfaceStyles: {} } }]) {
    if (input) await writeWorkspaceJson(workspace.workspaceDir, ARTWORK_STYLES_FILE, input);
    assert.deepEqual((await push(true)).surfaceStyleWarnings.items.map(({ code, name }) => [code, name]), [
      ["surface.coverage_limited", "paper"], ["surface.coverage_limited", "card"],
    ]);
  }
  await writeWorkspaceJson(workspace.workspaceDir, ARTWORK_STYLES_FILE, styles);
  for (const dryRun of [true, false]) {
    const pushed = await push(dryRun);
    if (!dryRun) assert.equal(pushed.pages.updated, 1);
    assert.deepEqual(pushed.surfaceStyleWarnings.items.map(({ code, name, file, field }) => [code, name, file, field]), [
      ["surface.style_unknown", "card", entry.file, "/content/0/content/1/attrs/surfaceStyle"],
    ]);
  }
  assert.equal(wire.matching("GET", PRESENTATION).length, 1);
  for (const node of nodes) delete node.attrs.surfaceStyle;
  await assert.rejects(push(), { code: "authoring.v3_writes_unavailable" });
  activation = true;
  assert.equal((await push()).pages.updated, 1);
  const [retained, removal] = wire.matching("PATCH", AUTHORING_V3_PAGE_UPDATE);
  assert.equal(retained.body.template.freeFormData.body.content[0].attrs.surfaceStyle, "paper");
  assert.equal(removal.body.formPlacementPresentationEdit, true);
  assert.equal(removal.body.expectedBodyRevision, articleEndRevision("b"));
});

test("surface references use effective draft settings and name affected pages before a preset removal", async (site) => {
  const section = { type: "section", attrs: { surfaceStyle: "paper" }, content: paragraphDocument("News").content };
  const body = { type: "doc", content: [
    { type: "componentBlock", attrs: { componentType: "section", componentData: '{"reusableKey":"news"}', surfaceStyle: "ghost" } },
  ] };
  const page = {
    ...draftSummary(ABOUT_PAGE_ID, "about", { bodyRevision: articleEndRevision("a") }), template: { freeFormData: { body } },
  };
  const current = formWidthPresentation();
  current.reusableBlockDefinitions = { blocks: [{ key: "news", name: "News", section: { data: section } }] };
  const wire = api([
    { method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: {
      placementWritesEnabled: true, definitions: { rows: [{ key: "news", label: "News", section }] },
    } },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: authoringV3Capabilities(true) },
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [page], nextPageToken: "" } },
    { method: "GET", pattern: PAGE_BY_ID, reply: page },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: PRESENTATION, reply: () => current },
    { method: "POST", pattern: AUTHORING_V3_PRESENTATION, reply: presentationSaveReply },
  ]);
  const workspace = await fixture(site);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const [entry] = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages;
  const run = async (...args) => {
    const { exitCode, result, stderr } = await cliRun(workspace, args, wire);
    assert.equal(exitCode, 0, stderr);
    if (args[0] === "plan") assert.equal(result.ready, true, JSON.stringify(result.problems));
    return result.surfaceStyleWarnings.items;
  };
  for (const args of [["validate"], ["plan"], ["theme", "push", "--dry-run"]]) {
    const warnings = await run(...args);
    assert.ok(warnings.every(({ code }) => code === "surface.coverage_limited"));
    assert.ok(warnings.some(({ file, name }) => file === entry.file && name === "ghost"));
  }
  current.styleSettings.surfaceStyles = JSON.stringify({ styles: { paper: {} } });
  for (const args of [["plan"], ["theme", "push", "--dry-run"]]) {
    const retained = await run(...args);
    assert.deepEqual(retained.map(({ name, removed }) => [name, removed]), [["ghost", false]]);
  }
  const style = await readWorkspaceJson(workspace, ARTWORK_STYLES_FILE);
  style.settings.surfaceStyles = {};
  await writeWorkspaceJson(workspace.workspaceDir, ARTWORK_STYLES_FILE, style);
  await writeFile(workspacePath(workspace, entry.file), "{");
  const partial = await run("theme", "push", "--dry-run");
  assert.ok(partial.some(item => item.code === "surface.coverage_limited" && item.file === entry.file));
  assert.ok(partial.some(item => item.removed && item.name === "paper"));
  await writeWorkspaceJson(workspace.workspaceDir, entry.file, body);
  const blocks = await readWorkspaceJson(workspace, "settings/reusable-blocks.json");
  blocks.blocks.unshift({ type: "section", key: "zzz", name: "Last", data: { type: "section", content: paragraphDocument("Last").content } });
  await writeWorkspaceJson(workspace.workspaceDir, "settings/reusable-blocks.json", blocks);
  style.settings.surfaceStyles = { reusable: { missing: "none", news: "none" } };
  await writeWorkspaceJson(workspace.workspaceDir, ARTWORK_STYLES_FILE, style);
  for (const args of [["validate"], ["plan"], ["theme", "push", "--dry-run"], ["theme", "push"]]) {
    const warnings = await run(...args);
    assert.deepEqual(warnings.filter(item => item.code === "surface.reusable_unknown").map(item => item.field),
      ["surfaceStyles.reusable.missing"]);
    const affected = warnings.filter(item => item.name === "paper");
    assert.deepEqual(affected.map(item => item.file), ["settings/reusable-blocks.json", entry.file]);
    assert.equal(affected[0].field, "/blocks/1/data/attrs/surfaceStyle");
    assert.ok(affected.every(item => item.via === "news" && item.removed === (args[0] !== "validate")));
    assert.ok(warnings.some(item => item.file === entry.file && item.name === "ghost" && !item.removed));
  }
  assert.equal(wire.matching("POST", AUTHORING_V3_PRESENTATION).length, 1);
});

test("theme push checks a new surface placement even when the pull recorded no styles or placements", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  files[HOME_ENTRY.file] = { type: "doc", content: [
    { type: "blockquote", attrs: { surfaceStyle: "ghost" }, content: paragraphDocument("New").content },
  ] };
  const workspace = await fixture(site, files);
  const wire = api(siteRoutes());
  for (const dryRun of [true, false]) {
    const result = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun }).invocation);
    assert.deepEqual(result.surfaceStyleWarnings.items.map(({ code, file, name }) => [code, file, name]),
      [["surface.coverage_limited", HOME_ENTRY.file, "ghost"]]);
  }
});

test("surface removal follows automatic Article end defaults, first matching rules and opt-outs", async (site) => {
  const files = themeWorkspace({ style: { surfaceStyles: {} } });
  const current = formWidthPresentation();
  current.styleSettings.surfaceStyles = JSON.stringify({ styles: { paper: {} } });
  current.reusableBlockDefinitions = { blocks: [
    { key: "news", name: "News", section: { data: {
      type: "section", attrs: { surfaceStyle: "paper" }, content: paragraphDocument("News").content,
    } } },
    { key: "other", name: "Other", cta: { data: { heading: "Other" } } },
  ] };
  current.articleEnd = { defaultCtaKey: "news", rules: [] };
  const workspace = await fixture(site, {
    ...files,
    "pages/first.md": displayAuthorSource('tags: ["Garden"]\n'),
    "pages/other.md": displayAuthorSource('tags: ["Travel"]\n').replace("blog/story", "blog/other"),
    "pages/off.md": displayAuthorSource("articleEnd: false\n").replace("blog/story", "blog/off"),
    "pages/unknown.md": displayAuthorSource("").replace("blog/story", "blog/unknown"),
  });
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: () => current },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: authoringV3Capabilities(true) },
  ]);
  const run = async () => (await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation))
    .surfaceStyleWarnings.items.filter(item => item.field === "articleEnd");
  assert.deepEqual((await run()).filter(item => item.removed).map(item => item.file).sort(),
    ["pages/first.md", "pages/other.md", "pages/unknown.md"]);
  current.tagDestinationCatalog = { authoredTags: [
    { id: "09ce5a21-b91e-4b15-afc4-f0c9ebe2a599", name: "Garden", slug: "garden" },
  ] };
  await writeWorkspaceJson(workspace.workspaceDir, "settings/article-end.json", { rules: [
    { template: "article", ctaKey: "news", tag: "garden" },
    { template: "article", ctaKey: "other" },
  ] });
  const selected = await run();
  assert.deepEqual(selected.filter(item => item.removed).map(item => [item.file, item.via]), [["pages/first.md", "news"]]);
  assert.deepEqual(selected.filter(item => item.code === "surface.coverage_limited").map(item => item.file), ["pages/unknown.md"]);
  assert.deepEqual(writes(wire), []);
});

test("pages push checks automatic surface choices from a local pull without Design access", async site => {
  const section = { type: "section", attrs: { surfaceStyle: "ghost" }, content: paragraphDocument("News").content };
  const workspace = await fixture(site, {
    ...themeWorkspace(),
    "nav.json": { siteId: SITE_ID, navItems: [] },
    ".taproot-site-manifest.json": {
      ...manifestFixture([]), pageBlockCatalog: { definitions: [{ key: "news", label: "News", section }] },
    },
    [ARTWORK_STYLES_FILE]: themeWorkspace({ style: { surfaceStyles: { styles: { paper: {} } } } })[ARTWORK_STYLES_FILE],
    "pages/story.md": displayAuthorSource(""),
  });
  const wire = api(displayAuthorSite({ created: false, displayAuthor: "" }));
  const check = async dryRun => (await pagesPush(invoke(workspace, wire, {
    verb: "pages push", content: REAL_CONTENT, dryRun,
  }).invocation)).surfaceStyleWarnings.items;
  const { result, exitCode, stderr } = await cliRun(workspace, ["validate"], wire);
  assert.equal(exitCode, 0, stderr);
  assert.ok(result.surfaceStyleWarnings.items.some(item => item.file === "pages/story.md"
    && item.field === "articleEnd" && item.code === "surface.coverage_limited"));
  assert.equal((await check(true))[0].code, "surface.coverage_limited");
  await writeWorkspaceJson(workspace.workspaceDir, "settings/article-end.json", { defaultCtaKey: "news", rules: [] });
  for (const dryRun of [true, false]) {
    const rows = await check(dryRun);
    assert.deepEqual(rows.map(item => [item.code, item.name, item.field]), [["surface.style_unknown", "ghost", "articleEnd"]]);
  }
  assert.equal(wire.matching("GET", PRESENTATION).length, 0);
});