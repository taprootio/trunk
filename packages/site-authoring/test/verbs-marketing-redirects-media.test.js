import { assertTimeCloseTo, assert, appendFile, mkdir, readFile, truncate, writeFile, path, test, normalizeImage, getSitePageBlockCatalog, ApiError, CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS, CAPABILITY_DESIGN, markdownToProseMirror, validateDocument, saveCredential, REDIRECT_LIMITS, approve, deploy, mediaUpload, pagesPush, linkBuild, marketingPull, marketingPush, pull, pagesBlocksPull, redirectsPull, redirectsPush, status, WORKSPACE_LIMITS, writeWorkspaceFile, SITE_ID, HOME_PAGE_ID, ABOUT_PAGE_ID, STORY_PAGE_ID, NOT_FOUND_PAGE_ID, IMAGE_ID, PRESIGNED_URL, REAL_CONTENT, png, fixture, workspacePath, readWorkspaceJson, readWorkspaceText, workspaceHas, jsonResponse, violation, api, clock, invoke, paragraphDocument, pageSummary, PAGES_LIST, PAGE_BLOCK_CATALOG, PAGE_BY_ID, TAG_CAPABILITIES_PATH, PUBLISH_DRAFTS, PAGES_COLLECTION, NAVIGATION, REDIRECT_MAP, REDIRECT_REVISION, NEXT_REDIRECT_REVISION, SETTINGS, PRESENTATION, SITE_IMAGES, REQUEST_UPLOAD, CONFIRM_UPLOAD, PRESIGNED_PUT, SITE_VIDEOS, SITE_FORMS, SITE_CAMPAIGNS, SITE_PLACEMENTS, REQUEST_VIDEO_UPLOAD, CONFIRM_VIDEO_UPLOAD, IMPORT_VIDEO_EMBED_POSTER, TOKEN_EXCHANGE, EXCHANGED_KEY, capabilityGatedFetch, manifestFixture, themeWorkspace, presentationReply, ABOUT_MARKDOWN, trackedAboutEntry, siteRevision, trackedRoutes, ABOUT_OBSERVED_REVISION_FILE, PUSH_WORKSPACE, draftSummary, pushRoutes, articleEndRevision, MARKETING_CAMPAIGN_ID, wireCampaign, redirectsManifest, redirectsDocument, uploadRoutes, VIDEO_ID, OTHER_VIDEO_ID, FASTSTART, INDEX_AT_END, QUICKTIME, HEVC_REFUSAL, indexComesFirstIn, ebml, unreadableMp4, confirmedVideo, videoUploadRoutes, videoPage, videoLibraryRoute, CONTACT_FORM_ID, formsRoute, formPage, formBodyPage, REUSABLE_ARTICLE, REUSABLE_CATALOG, EMBED_FENCE, embedPage, importPosterRoute, posterLibraryRoute, sentEmbeds, deployRoutes, OTHER_SITE_ID, wholeWorkspace, siteRoutes, cliRun, writes, failureCodes } from "../test-support/verbs-harness.js";


test("pull keeps the marketing baseline that marketing push is fenced by", async (site) => {
  const baseline = {
    campaigns: { items: { "spring-26": { id: MARKETING_CAMPAIGN_ID, archived: false, name: "Spring launch" } } },
  };
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([], { marketing: baseline }),
  });
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.deepEqual((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).marketing, baseline);
});

test("marketing pull, marketing push and link build stay inside the Content capability", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]) });
  const records = [wireCampaign()];
  const wire = api([
    { method: "GET", pattern: SITE_CAMPAIGNS, reply: () => ({ campaigns: records, canManage: true, maxActive: 50 }) },
    { method: "GET", pattern: SITE_PLACEMENTS, reply: { linkLabels: [], canManage: true, maxActive: 200 } },
    {
      method: "POST",
      pattern: SITE_CAMPAIGNS,
      reply: (call) => {
        const created = wireCampaign({
          id: call.body.campaignId,
          key: call.body.key,
          name: call.body.name,
          state: "SITE_CAMPAIGN_STATE_PUBLISHING",
        });
        records.push(created);
        return created;
      },
    },
  ]);

  const pulled = await marketingPull(invoke(workspace, wire, { verb: "marketing pull" }).invocation);
  assert.equal(pulled.marketing.campaigns.total, 1);

  const campaigns = await readWorkspaceJson(workspace, "marketing/campaigns.json");
  campaigns.campaigns.push({ key: "summer-26", name: "Summer sale" });
  await writeWorkspaceFile(workspace.workspaceDir, "marketing/campaigns.json", Buffer.from(JSON.stringify(campaigns)));
  const pushed = await marketingPush(invoke(workspace, wire, { verb: "marketing push" }).invocation);
  assert.deepEqual(pushed.marketing.campaigns.created, ["summer-26"]);

  // With the file pulled, the link is checked against it and the site is not asked again.
  wire.calls.length = 0;
  const built = await linkBuild(invoke(workspace, wire, {
    verb: "link build",
    linkPath: "/recipes",
    linkSource: "newsletter",
    linkCampaign: "summer-26",
    linkDomain: "example.com",
  }).invocation);
  assert.equal(
    built.link.address,
    "https://example.com/recipes?utm_source=newsletter&utm_medium=email&utm_campaign=summer-26",
  );
  assert.deepEqual(built.notes, [
    "Summer sale is publishing. Until it is live, page views count under the source only. "
      + "(As of the last marketing pull or push; marketing/campaigns.json.)",
  ]);
  assert.deepEqual(wire.calls, []);
});

test("link build asks the live site when the workspace has no marketing file, under the Content capability", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]) });
  const wire = api([
    { method: "GET", pattern: SITE_CAMPAIGNS, reply: { campaigns: [wireCampaign()], canManage: true, maxActive: 50 } },
  ]);

  const built = await linkBuild(invoke(workspace, wire, {
    verb: "link build",
    linkPath: "",
    linkSource: "linkedin",
    linkCampaign: "spring-26",
    linkDomain: "example.com",
  }).invocation);

  assert.equal(
    built.link.address,
    "https://example.com/?utm_source=linkedin&utm_medium=social&utm_campaign=spring-26",
  );
  assert.equal(built.notes, undefined);
  assert.equal(wire.matching("GET", SITE_CAMPAIGNS).length, 1);
});

test("redirects pull names a Taproot that serves no redirect map yet", async (site) => {
  // The missing-baseline refusal sends the operator here, so a bare 404 from a
  // site that predates the map must become a refusal that says what to wait for.
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]) });
  const wire = api([{ method: "GET", pattern: REDIRECT_MAP, reply: () => new Response("", { status: 404 }) }]);

  await assert.rejects(
    redirectsPull(invoke(workspace, wire, { verb: "redirects pull" }).invocation),
    (error) => error?.code === "redirects.not_served",
  );
  assert.equal(await workspaceHas(workspace, "redirects.json"), false);
});

test("redirects pull writes the map and records the revision a push is fenced by", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-manifest.json": redirectsManifest() });
  const wire = api([{
    method: "GET",
    pattern: REDIRECT_MAP,
    reply: {
      siteId: SITE_ID,
      revision: NEXT_REDIRECT_REVISION,
      entries: [
        {
          path: "/faqs.html",
          kind: "SITE_REDIRECT_KIND_REDIRECT",
          target: "/faq",
          status: 301,
          origin: "SITE_REDIRECT_ORIGIN_AUTHORED",
        },
        // Transcoding omits proto default values, so a path-history redirect at
        // the default status arrives with neither field. The CLI must read that
        // as a 301 redirect a rename recorded, not as an unknown entry.
        { path: "/old-home", target: "/" },
        {
          path: "/retired",
          kind: "SITE_REDIRECT_KIND_GONE",
          status: 410,
          origin: "SITE_REDIRECT_ORIGIN_AUTHORED",
        },
      ],
    },
  }]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects pull" });
  const result = await redirectsPull(invocation);

  assert.deepEqual(await readWorkspaceJson(workspace, "redirects.json"), {
    siteId: SITE_ID,
    revision: NEXT_REDIRECT_REVISION,
    entries: [
      { path: "/faqs.html", kind: "redirect", target: "/faq", status: 301, origin: "authored" },
      { path: "/old-home", kind: "redirect", target: "/", status: 301, origin: "path_history" },
      { path: "/retired", kind: "gone", status: 410, origin: "authored" },
    ],
  });
  assert.deepEqual((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).redirects, {
    file: "redirects.json",
    revision: NEXT_REDIRECT_REVISION,
    entries: 3,
  });
  assert.equal(result.revision, NEXT_REDIRECT_REVISION);
  assert.deepEqual(
    {
      total: result.redirects.total,
      authored: result.redirects.authored,
      pathHistory: result.redirects.pathHistory,
      gone: result.redirects.gone,
    },
    { total: 3, authored: 2, pathHistory: 1, gone: 1 },
  );
});

test("redirects push sends the recorded revision and the normalized whole map", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": redirectsManifest(REDIRECT_REVISION, 1),
    // Deliberately unnormalized on the way in: a missing leading slash, a
    // trailing slash, an omitted kind, and an omitted status all have to reach
    // the wire in exactly one canonical spelling.
    "redirects.json": redirectsDocument([
      { path: "faqs.html/", target: "faq" },
      { path: "/book", kind: "redirect", target: "https://booking.example.test/riverbend", status: 302 },
      { path: "/retired", kind: "gone" },
    ]),
  });
  const wire = api([{
    method: "PUT",
    pattern: REDIRECT_MAP,
    reply: (call) => ({
      siteId: SITE_ID,
      revision: NEXT_REDIRECT_REVISION,
      entries: call.body.entries.map((entry) => ({ ...entry, origin: "SITE_REDIRECT_ORIGIN_AUTHORED" })),
    }),
  }]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects push" });
  const result = await redirectsPush(invocation);

  const saved = wire.matching("PUT", REDIRECT_MAP)[0];
  assert.equal(saved.body.expectedRevision, REDIRECT_REVISION);
  assert.deepEqual(saved.body.entries, [
    {
      path: "/book",
      kind: "SITE_REDIRECT_KIND_REDIRECT",
      target: "https://booking.example.test/riverbend",
      status: 302,
    },
    { path: "/faqs.html", kind: "SITE_REDIRECT_KIND_REDIRECT", target: "/faq", status: 301 },
    { path: "/retired", kind: "SITE_REDIRECT_KIND_GONE", status: 410 },
  ]);
  // The new revision replaces the baseline, so a second push is fenced against
  // the state this one produced rather than the one before it.
  assert.equal(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).redirects.revision,
    NEXT_REDIRECT_REVISION,
  );
  assert.equal(result.revision, NEXT_REDIRECT_REVISION);
  assert.equal(result.redirects.gone, 1);
});

test("redirects push never sends origin, so a pulled path-history entry stays the site's own", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": redirectsManifest(REDIRECT_REVISION, 1),
    "redirects.json": redirectsDocument([
      { path: "/old-home", kind: "redirect", target: "/", status: 301, origin: "path_history" },
    ]),
  });
  const wire = api([{
    method: "PUT",
    pattern: REDIRECT_MAP,
    reply: { siteId: SITE_ID, revision: NEXT_REDIRECT_REVISION, entries: [] },
  }]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects push" });
  await redirectsPush(invocation);

  const saved = wire.matching("PUT", REDIRECT_MAP)[0];
  assert.equal(Object.hasOwn(saved.body.entries[0], "origin"), false);
});

test("redirects push translates a stale-revision refusal into re-pull guidance", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": redirectsManifest(REDIRECT_REVISION, 1),
    "redirects.json": redirectsDocument([{ path: "/faqs.html", target: "/faq" }]),
  });
  const wire = api([{
    method: "PUT",
    pattern: REDIRECT_MAP,
    reply: () => jsonResponse(violation("ExpectedRevision"), 400),
  }]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects push" });

  await assert.rejects(
    redirectsPush(invocation),
    (error) => error?.code === "redirects.concurrent_modification" && error.field === "revision",
  );
  // Nothing local moved: the workspace still names the revision it read, so the
  // re-pull the guidance asks for is the only way forward.
  assert.equal(
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).redirects.revision,
    REDIRECT_REVISION,
  );
});

test("redirects push refuses a workspace with no recorded baseline", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "redirects.json": redirectsDocument([{ path: "/faqs.html", target: "/faq" }]),
  });
  const wire = api([]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects push" });

  await assert.rejects(
    redirectsPush(invocation),
    (error) => error?.code === "redirects.pull_required",
  );
  assert.equal(wire.matching("PUT", REDIRECT_MAP).length, 0);
});

test("redirects push refuses a malformed map locally and names the entry", async (testContext) => {
  const cases = [
    {
      name: "a chain",
      entries: [{ path: "/a", target: "/b" }, { path: "/b", target: "/c" }],
      code: "redirects.chain",
      field: "entries[0].target",
    },
    {
      name: "a loop",
      entries: [{ path: "/a", target: "/a/" }],
      code: "redirects.loop",
      field: "entries[0].target",
    },
    {
      name: "a duplicate path",
      entries: [{ path: "/a", target: "/x" }, { path: "a/", target: "/y" }],
      code: "redirects.path_duplicate",
      field: "entries[1].path",
    },
    {
      name: "a path carrying a query string",
      entries: [{ path: "/a?utm=1", target: "/x" }],
      code: "redirects.path_invalid",
      field: "entries[0].path",
    },
    {
      // The edge keys a redirect on the pathname, so a query string on the
      // target hides neither a chain nor a loop from it.
      name: "a chain whose target carries a query string",
      entries: [{ path: "/a", target: "/b?x=1" }, { path: "/b", target: "/c" }],
      code: "redirects.chain",
      field: "entries[0].target",
    },
    {
      // The pair the edge would serve forever: each hop's query string used to
      // make the target unresolvable, so neither entry saw the other.
      name: "a two-hop cycle spelled with a query string on each hop",
      entries: [{ path: "/a", target: "/b?x=1" }, { path: "/b", target: "/a?y=2" }],
      code: "redirects.chain",
      field: "entries[0].target",
    },
    {
      name: "an entry targeting itself through a fragment",
      entries: [{ path: "/a", target: "/a#top" }],
      code: "redirects.loop",
      field: "entries[0].target",
    },
    {
      name: "an over-long path you authored",
      entries: [{ path: `/${"a".repeat(REDIRECT_LIMITS.pathBytes)}`, target: "/x" }],
      code: "redirects.path_too_long",
      field: "entries[0].path",
    },
    {
      // C1, which the site's own control-character rule refuses alongside C0
      // and DEL. Missing it here sent the map to the site to be refused there.
      name: "a path carrying a C1 control character",
      entries: [{ path: "/a\u0080b", target: "/x" }],
      code: "redirects.path_invalid",
      field: "entries[0].path",
    },
    {
      name: "a target carrying a C1 control character",
      entries: [{ path: "/a", target: "/x\u009Fy" }],
      code: "redirects.target_invalid",
      field: "entries[0].target",
    },
    {
      name: "a gone entry carrying a target",
      entries: [{ path: "/a", kind: "gone", target: "/x" }],
      code: "redirects.gone_target",
      field: "entries[0].target",
    },
    {
      name: "a status outside the allowed set",
      entries: [{ path: "/a", target: "/x", status: 303 }],
      code: "redirects.status_invalid",
      field: "entries[0].status",
    },
    {
      name: "a credential-bearing absolute target",
      entries: [{ path: "/a", target: "https://user:secret@elsewhere.example.test/" }],
      code: "redirects.target_invalid",
      field: "entries[0].target",
    },
    {
      name: "an unknown entry field",
      entries: [{ path: "/a", target: "/x", permanent: true }],
      code: "redirects.unknown_field",
      field: "entries[0]",
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": redirectsManifest(REDIRECT_REVISION, 1),
        "redirects.json": redirectsDocument(scenario.entries),
      });
      const wire = api([]);
      const { invocation } = invoke(workspace, wire, { verb: "redirects push" });
      await assert.rejects(
        redirectsPush(invocation),
        (error) => error?.code === scenario.code && error.field === scenario.field,
      );
      assert.equal(wire.matching("PUT", REDIRECT_MAP).length, 0);
    });
  }
});

test("redirects push sends a path_history entry over the path bound, because a rename recorded it", async (site) => {
  // A page may sit at a path longer than the map allows a source to be
  // (MaxPagePathLength is larger than the bound), and renaming it records a
  // path_history entry there that 'redirects pull' returns. Refusing it offline
  // would leave the site's own map failing 'validate' and unpushable without
  // dropping a live redirect, so the site decides: it alone knows whether the
  // push introduces that path or carries it back unchanged.
  // Short segments, so only the total length (not a file-name limit) is over.
  const overLong = `/${Array.from({ length: Math.floor(REDIRECT_LIMITS.pathBytes / 100) + 1 }, () => "a".repeat(99)).join("/")}`;
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": redirectsManifest(REDIRECT_REVISION, 1),
    "redirects.json": redirectsDocument([
      { path: overLong, target: "/classes", origin: "path_history" },
    ]),
  });
  const wire = api([{
    method: "PUT",
    pattern: REDIRECT_MAP,
    reply: { siteId: SITE_ID, revision: NEXT_REDIRECT_REVISION, entries: [] },
  }]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects push" });
  await redirectsPush(invocation);

  assert.equal(wire.matching("PUT", REDIRECT_MAP)[0].body.entries[0].path, overLong);
});

test("redirects push carries back a pulled map already over the entry bound", async (site) => {
  // Renames record entries nobody submitted, so a long-lived site can hold more
  // than the bound. Refusing offline on the submitted count alone would leave
  // its own pulled map unpushable without deleting live path history, so the
  // count the last pull recorded scopes the refusal exactly as the stored map
  // scopes it at the site.
  const entries = Array.from({ length: REDIRECT_LIMITS.entries + 1 }, (_ignored, index) => ({
    path: `/legacy-${index}`,
    target: "/faq",
    origin: "path_history",
  }));
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": redirectsManifest(REDIRECT_REVISION, entries.length),
    "redirects.json": redirectsDocument(entries),
  });
  const wire = api([{
    method: "PUT",
    pattern: REDIRECT_MAP,
    reply: { siteId: SITE_ID, revision: NEXT_REDIRECT_REVISION, entries: [] },
  }]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects push" });
  await redirectsPush(invocation);

  assert.equal(wire.matching("PUT", REDIRECT_MAP)[0].body.entries.length, entries.length);
});

test("redirects push reads back a pulled map larger than the navigation tree's bound", async (site) => {
  // The map's own bound is sized from the redirect contract, not borrowed from
  // nav.json: five hundred entries pointing at long absolute targets are well
  // inside every site-side limit and well past a megabyte on disk. Targets stay
  // under the length a redirect file can store as metadata.
  const entries = Array.from({ length: 700 }, (_ignored, index) => ({
    path: `/legacy-${index}.html`,
    target: `https://legacy.example.test/${"a".repeat(1_700)}?id=${index}`,
    origin: "path_history",
  }));
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": redirectsManifest(REDIRECT_REVISION, entries.length),
    "redirects.json": redirectsDocument(entries),
  });
  assert.ok((await readWorkspaceText(workspace, "redirects.json")).length > 1024 * 1024);
  const wire = api([{
    method: "PUT",
    pattern: REDIRECT_MAP,
    reply: { siteId: SITE_ID, revision: NEXT_REDIRECT_REVISION, entries: [] },
  }]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects push" });
  await redirectsPush(invocation);

  assert.equal(wire.matching("PUT", REDIRECT_MAP)[0].body.entries.length, entries.length);
});

test("redirects pull and push read a map larger than the ordinary response bound", async (site) => {
  // Six hundred entries with long absolute targets are inside every site-side
  // limit and well past a megabyte on the wire; the map has its own budget.
  const wireEntries = Array.from({ length: 600 }, (_ignored, index) => ({
    path: `/legacy-${index}.html`,
    kind: "SITE_REDIRECT_KIND_REDIRECT",
    target: `https://legacy.example.test/${"a".repeat(1_700)}?id=${index}`,
    status: 301,
    origin: "SITE_REDIRECT_ORIGIN_AUTHORED",
  }));
  assert.ok(JSON.stringify(wireEntries).length > 1024 * 1024);
  const workspace = await fixture(site, { ".taproot-site-manifest.json": redirectsManifest() });
  const wire = api([
    {
      method: "GET",
      pattern: REDIRECT_MAP,
      reply: { siteId: SITE_ID, revision: REDIRECT_REVISION, entries: wireEntries },
    },
    {
      method: "PUT",
      pattern: REDIRECT_MAP,
      reply: { siteId: SITE_ID, revision: NEXT_REDIRECT_REVISION, entries: wireEntries },
    },
  ]);

  const pulled = await redirectsPull(invoke(workspace, wire, { verb: "redirects pull" }).invocation);
  assert.equal(pulled.redirects.total, 600);
  assert.equal((await readWorkspaceJson(workspace, "redirects.json")).entries.length, 600);

  // The reply to a replace is the whole map too, and its revision is what the
  // next push is fenced by: it has to be recorded, not refused as too large.
  await redirectsPush(invoke(workspace, wire, { verb: "redirects push" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.redirects.revision, NEXT_REDIRECT_REVISION);
});

test("redirects push refuses a map authored past the entry bound", async (site) => {
  // The exemption is scoped to what the last pull recorded; it never lets an
  // authored map grow past the cap.
  const entries = Array.from({ length: REDIRECT_LIMITS.entries + 1 }, (_ignored, index) => ({
    path: `/legacy-${index}`,
    target: "/faq",
  }));
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": redirectsManifest(REDIRECT_REVISION, 1),
    "redirects.json": redirectsDocument(entries),
  });
  const wire = api([]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects push" });

  await assert.rejects(
    redirectsPush(invocation),
    (error) => error?.code === "redirects.too_many_entries" && error.field === "entries",
  );
  assert.equal(wire.matching("PUT", REDIRECT_MAP).length, 0);
});

test("redirects push sends a root entry, because a home page that moved records one", async (site) => {
  // '/' is refused for exactly as long as a live home page occupies it, which
  // only the site can know. Refusing it offline would leave a site whose home
  // page moved with a map it can pull and never push back: the rename records
  // the entry at the root itself.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": redirectsManifest(REDIRECT_REVISION, 1),
    "redirects.json": redirectsDocument([{ path: "/", target: "/welcome", origin: "path_history" }]),
  });
  const wire = api([{
    method: "PUT",
    pattern: REDIRECT_MAP,
    reply: { siteId: SITE_ID, revision: NEXT_REDIRECT_REVISION, entries: [] },
  }]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects push" });
  await redirectsPush(invocation);

  assert.deepEqual(wire.matching("PUT", REDIRECT_MAP)[0].body.entries, [
    { path: "/", kind: "SITE_REDIRECT_KIND_REDIRECT", target: "/welcome", status: 301 },
  ]);
});

test("narrowing redirects push to Design is refused, because the map is a content path", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": redirectsManifest(REDIRECT_REVISION, 1),
    "redirects.json": redirectsDocument([{ path: "/faqs.html", target: "/faq" }]),
  });
  const wire = api([{
    method: "PUT",
    pattern: REDIRECT_MAP,
    reply: { siteId: SITE_ID, revision: NEXT_REDIRECT_REVISION, entries: [] },
  }]);
  // Design alone, borrowed from `theme push`: one capability short of the
  // permission the map's own gate resolves.
  const { invocation } = invoke(workspace, wire, {
    verb: "redirects push",
    fetch: capabilityGatedFetch("theme push", wire.fetch),
  });

  await assert.rejects(redirectsPush(invocation), (error) => {
    assert.equal(error.refusalKind(), "capability_missing");
    assert.deepEqual(error.capability, {
      permission: "site.pages.edit_any",
      granted: [CAPABILITY_DESIGN],
      required: [CAPABILITY_CONTENT],
    });
    return true;
  });
});

test("pull records the redirect baseline beside the navigation one", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    {
      method: "GET",
      pattern: REDIRECT_MAP,
      reply: {
        siteId: SITE_ID,
        revision: NEXT_REDIRECT_REVISION,
        entries: [{ path: "/faqs.html", target: "/faq", status: 301 }],
      },
    },
    { method: "GET", pattern: SETTINGS, reply: () => ({}) },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "pull" });
  const result = await pull(invocation);

  assert.deepEqual((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).redirects, {
    file: "redirects.json",
    revision: NEXT_REDIRECT_REVISION,
    entries: 1,
  });
  assert.deepEqual(await readWorkspaceJson(workspace, "redirects.json"), {
    siteId: SITE_ID,
    revision: NEXT_REDIRECT_REVISION,
    entries: [{ path: "/faqs.html", kind: "redirect", target: "/faq", status: 301, origin: "path_history" }],
  });
  assert.deepEqual(result.redirects, {
    file: "redirects.json",
    revision: NEXT_REDIRECT_REVISION,
    entries: 1,
  });
});

test("deploy says redirect entries live inside the release, and quotes no hold", async (site) => {
  // A redirect is a file inside the release the deploy publishes (TR00968), so
  // it is live exactly when that release is served. There is no store to wait
  // on, and the CLI must not invent a propagation hold.
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]) });
  const wire = api(deployRoutes());
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  const result = await deploy(invocation);

  assert.ok(!progress.some((line) => line.includes("no separate propagation delay")));
  assert.ok(progress.some((line) => line.includes("up to 120 seconds after a deployment completes")));
  assert.equal(result.redirects?.propagationGraceSeconds, undefined);
});

// ---------------------------------------------------------------------------
// media upload
// ---------------------------------------------------------------------------

test("image normalization preserves long signed delivery URLs for manifest round trips", () => {
  const sourceUrl = `https://cdn.example.test/${"a".repeat(700)}/w/1920.webp`;
  const responsiveUrl = `https://cdn.example.test/${"b".repeat(700)}/w/640.webp`;

  const image = normalizeImage({
    imageId: IMAGE_ID,
    url: sourceUrl,
    responsiveUrls: [{ minWidth: 640, url: responsiveUrl }],
    width: 1920,
    height: 1080,
    processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
  });

  assert.equal(image.url, sourceUrl);
  assert.equal(image.responsiveUrls[0].url, responsiveUrl);
});

test("media upload hashes, sniffs, uploads with the signed headers, confirms, and waits", async (site) => {
  const workspace = await fixture(site, { "media/hero.png": png(1200, 800) });
  const wire = api(uploadRoutes({ states: ["IMAGE_PROCESSING_STATE_PENDING", "IMAGE_PROCESSING_STATE_COMPLETE"] }));
  const { invocation, progress } = invoke(workspace, wire, { verb: "media upload" });
  const result = await mediaUpload(invocation);

  const request = wire.matching("POST", REQUEST_UPLOAD)[0];
  assert.match(request.body.contentHash, /^[0-9a-f]{64}$/u);
  assert.equal(request.body.contentType, "image/png");
  assert.equal(request.body.width, 1200);
  assert.equal(request.body.height, 800);
  assert.equal(request.body.fileSize, 33);
  assert.equal(request.body.ownershipScope, "IMAGE_OWNERSHIP_SCOPE_SITE");
  assert.equal(request.body.siteId, SITE_ID);
  assert.equal(request.body.fileName, "hero.png");

  // The signed headers are echoed verbatim and the bearer never travels to the
  // object store.
  const put = wire.matching("PUT", PRESIGNED_PUT)[0];
  assert.equal(put.headers.get("content-type"), "image/png");
  assert.equal(put.headers.get("content-length"), "33");
  assert.equal(put.headers.get("x-amz-meta-original-filename"), "hero.png");
  assert.equal(put.headers.get("authorization"), null);
  assert.equal(put.bytes.byteLength, 33);
  assert.equal(wire.matching("POST", CONFIRM_UPLOAD).length, 1);

  const mediaManifest = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.equal(mediaManifest.mediaManifestVersion, 2);
  assert.equal(mediaManifest.siteId, SITE_ID);
  assert.equal(mediaManifest.media["media/hero.png"].imageId, IMAGE_ID);
  assert.equal(mediaManifest.media["media/hero.png"].width, 1200);
  assert.equal(mediaManifest.media["media/hero.png"].deduplicated, false);
  assert.equal(mediaManifest.media["media/hero.png"].src, "https://cdn.example.test/hero.webp");
  assert.deepEqual(mediaManifest.media["media/hero.png"].urls, [
    { minWidth: 640, url: "https://cdn.example.test/hero-640.webp" },
  ]);
  assert.equal(result.media.total, 1);
  assert.equal(result.media.deduplicated, 0);
  // The delivery URLs live in the media manifest (asserted above), not the result (TR01001).
  assert.deepEqual(result.media.items[0], {
    file: "media/hero.png",
    imageId: IMAGE_ID,
    deduplicated: false,
    width: 1200,
    height: 800,
    processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
  });
  assert.ok(progress.some((line) => line.includes("Waiting for 1 image(s)")));
});

test("media upload short-circuits a dedup hit without uploading or confirming", async (site) => {
  const workspace = await fixture(site, { "media/hero.png": png(1200, 800) });
  const wire = api(uploadRoutes({ duplicate: true }));
  const { invocation, progress } = invoke(workspace, wire, { verb: "media upload" });
  const result = await mediaUpload(invocation);

  assert.equal(wire.matching("PUT", PRESIGNED_PUT).length, 0);
  assert.equal(wire.matching("POST", CONFIRM_UPLOAD).length, 0);
  assert.equal(result.media.deduplicated, 1);
  assert.equal(result.media.items[0].deduplicated, true);
  const recorded = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.equal(recorded.media["media/hero.png"].imageId, IMAGE_ID);
  assert.ok(progress.some((line) => line.includes("matched an existing image")));
});

test("media upload reports a duplicate that only the confirm finds", async (site) => {
  const workspace = await fixture(site, { "media/hero.png": png(1200, 800) });
  const wire = api(uploadRoutes({ uploadId: "56565656-5555-4555-8555-555555555555" }));
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });
  const { media } = await mediaUpload(invocation);
  assert.deepEqual([media.deduplicated, media.items[0].deduplicated, media.items[0].imageId], [1, true, IMAGE_ID]);
});

test("media upload refuses a file that is not one of the accepted raster containers", async (site) => {
  const workspace = await fixture(site, {
    "media/hero.png": Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\"><script/></svg>"),
  });
  const wire = api(uploadRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });
  await assert.rejects(
    mediaUpload(invocation),
    (error) => error?.code === "media.unsupported_format" && error?.field === "media/hero.png",
  );
  assert.equal(wire.calls.length, 0);
});

test("media upload bounds the processing wait and keeps the ids it already earned", async (site) => {
  const workspace = await fixture(site, { "media/hero.png": png(10, 10) });
  const wire = api(uploadRoutes({ states: ["IMAGE_PROCESSING_STATE_IN_PROGRESS"] }));
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });
  await assert.rejects(mediaUpload(invocation), (error) => error?.code === "media.processing_timeout");
  // The manifest is written before processing is awaited, so a timeout does not
  // orphan an image that exists.
  const recorded = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.equal(recorded.media["media/hero.png"].imageId, IMAGE_ID);
});

test("media upload surfaces a processing failure as a failure", async (site) => {
  const workspace = await fixture(site, { "media/hero.png": png(10, 10) });
  const wire = api(uploadRoutes({ states: ["IMAGE_PROCESSING_STATE_FAILED"] }));
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });
  await assert.rejects(
    mediaUpload(invocation),
    (error) => error?.code === "media.processing_failed" && error?.field === "media/hero.png",
  );
});

test("media upload holds the processing deadline inside one paginated read", async (site) => {
  const workspace = await fixture(site, { "media/hero.png": png(10, 10) });
  const timing = clock();
  // A library that never stops paginating, and where each page costs a minute of
  // wall clock. The 5-minute budget has to be spent *within* the read: a bound
  // checked only between reads would let this walk its whole 200-request page
  // limit first.
  const wire = api([
    ...uploadRoutes({ duplicate: true }).filter((route) => route.pattern !== SITE_IMAGES),
    {
      method: "GET",
      pattern: SITE_IMAGES,
      reply: () => {
        timing.advance(61_000);
        return {
          images: [{
            image: { imageId: IMAGE_ID, width: 10, height: 10 },
            processingState: "IMAGE_PROCESSING_STATE_PENDING",
          }],
          nextPageToken: "keep-going",
          totalImages: 10_000,
          processingImages: 1,
        };
      },
    },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "media upload", now: timing.now, sleep: timing.sleep });
  await assert.rejects(mediaUpload(invocation), (error) => error?.code === "media.processing_timeout");
  // Six minute-long pages exhaust the budget. Anything near the 200-request
  // page bound would mean the deadline was not reaching the requests.
  assert.ok(wire.matching("GET", SITE_IMAGES).length <= 6, "the paginated read must stop at the deadline");
});

test("media upload sends a faststart H.264 MP4 as it is, declares its codecs and confirms it ready", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  const wire = api(videoUploadRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });
  const result = await mediaUpload(invocation);

  const request = wire.matching("POST", REQUEST_VIDEO_UPLOAD)[0];
  assert.deepEqual(request.body, {
    fileName: "tour.mp4",
    contentType: "video/mp4",
    sizeBytes: FASTSTART.byteLength,
    videoCodec: request.body.videoCodec,
    audioCodec: "",
  });
  assert.match(request.body.videoCodec, /^avc[13]\./u);
  assert.equal(wire.matching("POST", REQUEST_UPLOAD).length, 0);

  // Sent as it is, with the signed length, type and create-only header echoed verbatim and no bearer.
  const put = wire.matching("PUT", PRESIGNED_PUT)[0];
  assert.equal(put.duplex, "half");
  assert.equal(put.headers.get("content-type"), "video/mp4");
  assert.equal(put.headers.get("content-length"), String(FASTSTART.byteLength));
  assert.equal(put.headers.get("if-none-match"), "*");
  assert.equal(put.headers.get("authorization"), null);
  assert.ok(Buffer.from(put.bytes).equals(FASTSTART));
  assert.equal(wire.matching("POST", CONFIRM_VIDEO_UPLOAD)[0].body.uploadId, VIDEO_ID);
  // Ready on confirm: nothing is read back to wait for it.
  assert.equal(wire.matching("GET", SITE_VIDEOS).length, 0);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.deepEqual(manifest.videos["media/tour.mp4"], {
    videoId: VIDEO_ID,
    contentType: "video/mp4",
    byteLength: FASTSTART.byteLength,
    modifiedMilliseconds: manifest.videos["media/tour.mp4"].modifiedMilliseconds,
  });
  assert.equal(result.media.total, 0);
  assert.equal(result.videos.total, 1);
  const actualWithTimingFields153 = result.videos.items[0];
  assert.deepEqual(actualWithTimingFields153, {
    file: "media/tour.mp4",
    videoId: VIDEO_ID,
    title: "tour",
    caption: "",
    fileName: "tour.mp4",
    contentType: "video/mp4",
    byteLength: FASTSTART.byteLength,
    deduplicated: false,
    durationMilliseconds: actualWithTimingFields153["durationMilliseconds"],
    component: {
      markdown: `\`\`\`component:video\n${JSON.stringify({ videoId: VIDEO_ID })}\n\`\`\``,
      block: {
        type: "componentBlock",
        attrs: { componentType: "video", componentData: JSON.stringify({ videoId: VIDEO_ID }) },
      },
    },
  });
  assertTimeCloseTo(actualWithTimingFields153["durationMilliseconds"], 1000);
  // Each form is accepted as reported, and both mean the same block.
  const { component } = result.videos.items[0];
  assert.deepEqual(validateDocument({ type: "doc", content: [component.block] }).errors, []);
  const converted = await markdownToProseMirror(component.markdown, { resolveImage: async () => assert.fail() });
  assert.deepEqual(converted.doc.content, [component.block]);
});

test("media upload rewrites an MP4 whose index is at the end with the index first, without re-encoding", async (site) => {
  assert.equal(indexComesFirstIn(INDEX_AT_END), false);
  const workspace = await fixture(site, { "media/tour.mp4": INDEX_AT_END });
  const wire = api(videoUploadRoutes());
  const { invocation, progress } = invoke(workspace, wire, { verb: "media upload" });
  await mediaUpload(invocation);

  const request = wire.matching("POST", REQUEST_VIDEO_UPLOAD)[0];
  const put = wire.matching("PUT", PRESIGNED_PUT)[0];
  // What was declared is what was sent: the rewritten file, with its index first.
  assert.equal(request.body.sizeBytes, put.bytes.byteLength);
  assert.equal(indexComesFirstIn(Buffer.from(put.bytes)), true);
  assert.equal(put.headers.get("content-length"), String(put.bytes.byteLength));
  // Copied, not re-encoded: the video's codec string is unchanged.
  assert.match(request.body.videoCodec, /^avc[13]\./u);
  assert.ok(progress.some((line) => line.includes("without re-encoding")));
  // The record keeps the source file's size, which is what an unchanged re-run compares.
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.equal(manifest.videos["media/tour.mp4"].byteLength, INDEX_AT_END.byteLength);
});

test("media upload rewrites a MOV as an MP4 and names the upload .mp4", async (site) => {
  const workspace = await fixture(site, { "media/quick.mov": QUICKTIME });
  const wire = api(videoUploadRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });
  await mediaUpload(invocation);

  const request = wire.matching("POST", REQUEST_VIDEO_UPLOAD)[0];
  assert.equal(request.body.fileName, "quick.mp4");
  assert.equal(request.body.contentType, "video/mp4");
  const sent = Buffer.from(wire.matching("PUT", PRESIGNED_PUT)[0].bytes);
  assert.equal(sent.toString("latin1", 4, 8), "ftyp");
  assert.equal(indexComesFirstIn(sent), true);
});

test("media upload reads a video's container from its bytes, not its name", async (site) => {
  const workspace = await fixture(site, { "media/quick.dat": QUICKTIME, "media/clip.bin": ebml("webm") });
  const wire = api(videoUploadRoutes());
  const { invocation } = invoke(workspace, wire, {
    verb: "media upload",
    paths: ["media/quick.dat", "media/clip.bin"],
  });
  await mediaUpload(invocation);

  // Both are declared as MP4: the MOV after its rewrite, the WebM with no usable codecs so
  // the server, which decides, refuses it by name.
  assert.deepEqual(
    wire.matching("POST", REQUEST_VIDEO_UPLOAD).map((call) => [call.body.fileName, call.body.contentType]),
    [["quick.mp4", "video/mp4"], ["clip.mp4", "video/mp4"]],
  );
});

test("media upload does not claim a Matroska file as WebM", async (site) => {
  const workspace = await fixture(site, { "media/clip.mkv": ebml("matroska") });
  const wire = api(videoUploadRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "media upload", paths: ["media/clip.mkv"] });

  await assert.rejects(
    mediaUpload(invocation),
    (error) => error?.code === "media.unsupported_format" && error?.field === "media/clip.mkv",
  );
  assert.equal(wire.calls.length, 0);
});

test("media upload prints the server's one-line refusal as it came and sends nothing", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  const wire = api([
    ...videoUploadRoutes().filter((route) => route.pattern !== REQUEST_VIDEO_UPLOAD),
    {
      method: "POST",
      pattern: REQUEST_VIDEO_UPLOAD,
      reply: () => jsonResponse(violation("VideoCodec", HEVC_REFUSAL), 400),
    },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });

  await assert.rejects(
    mediaUpload(invocation),
    (error) =>
      error?.code === "media.video_refused"
      && error?.field === "media/tour.mp4"
      && error.message === `'media/tour.mp4': ${HEVC_REFUSAL}`,
  );
  assert.equal(wire.matching("PUT", PRESIGNED_PUT).length, 0);
});

test("media upload prints a refusal the server words under the file, site or upload field", async (site) => {
  for (const field of ["FileName", "SiteId", "UploadId"]) {
    const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
    const wire = api([
      ...videoUploadRoutes().filter((route) => route.pattern !== REQUEST_VIDEO_UPLOAD),
      {
        method: "POST",
        pattern: REQUEST_VIDEO_UPLOAD,
        reply: () => jsonResponse(violation(field, "The file name is not usable."), 400),
      },
    ]);

    await assert.rejects(
      mediaUpload(invoke(workspace, wire, { verb: "media upload" }).invocation),
      (error) =>
        error?.code === "media.video_refused" && error.message === "'media/tour.mp4': The file name is not usable.",
      field,
    );
  }
});

test("media upload declares a file it cannot read with no codecs and lets the server refuse it", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": unreadableMp4() });
  const wire = api(videoUploadRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });
  await mediaUpload(invocation);

  const request = wire.matching("POST", REQUEST_VIDEO_UPLOAD)[0];
  assert.deepEqual([request.body.videoCodec, request.body.audioCodec], ["", ""]);
  assert.equal(request.body.sizeBytes, 512);
});

test("media upload prints the server's refusal of a confirm whose stored file failed the check", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  const line = "This video's index is at the end of the file, so it cannot start playing at once.";
  const wire = api([
    ...videoUploadRoutes().filter((route) => route.pattern !== CONFIRM_VIDEO_UPLOAD),
    { method: "POST", pattern: CONFIRM_VIDEO_UPLOAD, reply: () => jsonResponse(violation("Video", line), 400) },
  ]);

  await assert.rejects(
    mediaUpload(invoke(workspace, wire, { verb: "media upload" }).invocation),
    (error) => error?.code === "media.video_refused" && error.message.includes(line),
  );
});

test("media upload reuses an unchanged video it already uploaded instead of uploading it again", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  const first = api(videoUploadRoutes());
  await mediaUpload(invoke(workspace, first, { verb: "media upload" }).invocation);
  assert.equal(first.matching("PUT", PRESIGNED_PUT).length, 1);

  const second = api(videoUploadRoutes());
  const { invocation, progress } = invoke(workspace, second, { verb: "media upload" });
  const result = await mediaUpload(invocation);

  assert.equal(second.matching("POST", REQUEST_VIDEO_UPLOAD).length, 0);
  assert.equal(second.matching("PUT", PRESIGNED_PUT).length, 0);
  assert.equal(result.videos.items[0].deduplicated, true);
  assert.equal(result.videos.items[0].videoId, VIDEO_ID);
  assert.ok(progress.some((line) => line.includes("unchanged since it was uploaded")));
});

test("media upload resumes a confirm whose answer was lost instead of uploading the video again", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  const lostConfirm = api([
    ...videoUploadRoutes().filter((route) => route.pattern !== CONFIRM_VIDEO_UPLOAD),
    // The confirm reached the server and committed, but its answer never arrived.
    { method: "POST", pattern: CONFIRM_VIDEO_UPLOAD, reply: () => new Response("bad gateway", { status: 502 }) },
  ]);
  await assert.rejects(mediaUpload(invoke(workspace, lostConfirm, { verb: "media upload" }).invocation));
  const pending = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.equal(pending.videos["media/tour.mp4"].videoId, VIDEO_ID);
  assert.equal(pending.videos["media/tour.mp4"].pendingConfirm, true);

  const rerun = api(videoUploadRoutes());
  const { invocation, progress } = invoke(workspace, rerun, { verb: "media upload" });
  const result = await mediaUpload(invocation);

  assert.equal(rerun.matching("POST", REQUEST_VIDEO_UPLOAD).length, 0);
  assert.equal(rerun.matching("PUT", PRESIGNED_PUT).length, 0);
  assert.equal(rerun.matching("POST", CONFIRM_VIDEO_UPLOAD)[0].body.uploadId, VIDEO_ID);
  assert.equal(result.videos.items[0].videoId, VIDEO_ID);
  assert.ok(progress.some((line) => line.includes("Confirmed the earlier upload")));
  const settled = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.equal(Object.hasOwn(settled.videos["media/tour.mp4"], "pendingConfirm"), false);
});

test("media upload sends a video again when its earlier upload can no longer be confirmed", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  await assert.rejects(mediaUpload(invoke(workspace, api([
    ...videoUploadRoutes().filter((route) => route.pattern !== CONFIRM_VIDEO_UPLOAD),
    { method: "POST", pattern: CONFIRM_VIDEO_UPLOAD, reply: () => new Response("bad gateway", { status: 502 }) },
  ]), { verb: "media upload" }).invocation));

  let confirms = 0;
  const rerun = api([
    ...videoUploadRoutes().filter((route) => route.pattern !== CONFIRM_VIDEO_UPLOAD),
    {
      method: "POST",
      pattern: CONFIRM_VIDEO_UPLOAD,
      // The reservation expired: the first confirm is refused, the new upload's is accepted.
      reply: () => {
        confirms += 1;
        return confirms === 1 ? jsonResponse({ code: 3, message: "Pending upload has expired." }, 400) : confirmedVideo();
      },
    },
  ]);
  await mediaUpload(invoke(workspace, rerun, { verb: "media upload" }).invocation);

  assert.equal(rerun.matching("POST", REQUEST_VIDEO_UPLOAD).length, 1);
  assert.equal(rerun.matching("PUT", PRESIGNED_PUT).length, 1);
});

test("media upload does not upload an unchanged video again when the library is too large to check", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  await mediaUpload(invoke(workspace, api(videoUploadRoutes()), { verb: "media upload" }).invocation);

  const wire = api([
    ...videoUploadRoutes().filter((route) => route.pattern !== SITE_VIDEOS),
    {
      method: "GET",
      pattern: SITE_VIDEOS,
      // Never stops paginating and never lists the recorded video: truncated.
      reply: () => ({ videos: [confirmedVideo(OTHER_VIDEO_ID)], nextPageToken: "more" }),
    },
  ]);
  await assert.rejects(
    mediaUpload(invoke(workspace, wire, { verb: "media upload" }).invocation),
    (error) => error?.code === "media.video_library_unverifiable" && error?.field === "media/tour.mp4",
  );
  assert.equal(wire.matching("POST", REQUEST_VIDEO_UPLOAD).length, 0);
  assert.equal(wire.matching("PUT", PRESIGNED_PUT).length, 0);
});

test("media upload uploads a video again when the file changed or the site no longer has it", async (testContext) => {
  await testContext.test("the file changed", async (site) => {
    const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
    await mediaUpload(invoke(workspace, api(videoUploadRoutes()), { verb: "media upload" }).invocation);
    await writeWorkspaceFile(workspace.workspaceDir, "media/tour.mp4", INDEX_AT_END);

    const wire = api(videoUploadRoutes());
    await mediaUpload(invoke(workspace, wire, { verb: "media upload" }).invocation);

    assert.equal(wire.matching("PUT", PRESIGNED_PUT).length, 1);
  });

  await testContext.test("the library no longer holds the video", async (site) => {
    const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
    await mediaUpload(invoke(workspace, api(videoUploadRoutes()), { verb: "media upload" }).invocation);

    const wire = api([
      ...videoUploadRoutes().filter((route) => route.pattern !== SITE_VIDEOS),
      { method: "GET", pattern: SITE_VIDEOS, reply: { videos: [], nextPageToken: "" } },
    ]);
    await mediaUpload(invoke(workspace, wire, { verb: "media upload" }).invocation);

    assert.equal(wire.matching("PUT", PRESIGNED_PUT).length, 1);
  });
});

test("media upload renews the exchanged credential when a long upload outlasts it", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  const RENEWED = "tr_live_renewed_site_credential_never_logged";
  let exchanges = 0;
  let timing;
  const routes = videoUploadRoutes().map((route) =>
    route.method === "PUT"
      ? {
        ...route,
        // The send takes almost the whole hour the exchanged credential lives.
        reply: () => {
          timing.advance(58 * 60_000);
          return new Response(null, { status: 200 });
        },
      }
      : route
  );
  const wire = api([
    {
      method: "POST",
      pattern: TOKEN_EXCHANGE,
      reply: () => {
        exchanges += 1;
        return {
          rawKey: exchanges === 1 ? EXCHANGED_KEY : RENEWED,
          keyId: "cccc3333-dddd-4333-8333-eeee33333333",
          keyPrefix: "tr_live_ex99ab88...",
          siteId: SITE_ID,
          // One hour after the suite's fixed clock.
          expiresAt: exchanges === 1 ? "2023-11-14T23:13:20.000Z" : "2023-11-15T00:11:20.000Z",
          capabilities: [CAPABILITY_CONTENT, CAPABILITY_DESIGN, CAPABILITY_DEPLOYMENTS],
        };
      },
    },
    ...routes,
  ]);
  await saveCredential(
    { XDG_CONFIG_HOME: workspace.configHome },
    {
      apiOrigin: "https://app.taproot.test",
      accountId: "eeee5555-ffff-4555-8555-aaaa55555555",
      key: "tr_live_stored_sign_in_that_must_never_be_logged",
      keyId: "dddd4444-eeee-4444-8444-ffff44444444",
      keyPrefix: "tr_live_ab12cd34...",
    },
    { now: () => 1_700_000_000_000 },
  );
  const invoked = invoke(workspace, wire, {
    verb: "media upload",
    environment: { XDG_CONFIG_HOME: workspace.configHome },
  });
  timing = invoked.timing;

  await mediaUpload(invoked.invocation);

  assert.equal(exchanges, 2);
  const bearerOf = (call) => call.headers.authorization;
  assert.equal(bearerOf(wire.matching("POST", REQUEST_VIDEO_UPLOAD)[0]), `Bearer ${EXCHANGED_KEY}`);
  // Confirm comes after the upload outlasted the first credential.
  assert.equal(bearerOf(wire.matching("POST", CONFIRM_VIDEO_UPLOAD)[0]), `Bearer ${RENEWED}`);
  // The object store never sees either credential.
  assert.equal(wire.matching("PUT", PRESIGNED_PUT)[0].headers.get("authorization"), null);
});

test("media upload keeps a confirmed video's id when a later upload in the run fails", async (site) => {
  const workspace = await fixture(site, { "media/a.mp4": FASTSTART, "media/b.mp4": INDEX_AT_END });
  const ids = [VIDEO_ID, OTHER_VIDEO_ID];
  let requested = 0;
  let sent = 0;
  const wire = api([
    {
      method: "POST",
      pattern: REQUEST_VIDEO_UPLOAD,
      reply: (call) => {
        const uploadId = ids[requested];
        requested += 1;
        return {
          presignedUrl: PRESIGNED_URL,
          uploadId,
          requiredHeaders: { "Content-Type": call.body.contentType, "Content-Length": String(call.body.sizeBytes) },
        };
      },
    },
    {
      method: "PUT",
      pattern: PRESIGNED_PUT,
      reply: () => {
        sent += 1;
        return new Response(null, { status: sent === 1 ? 200 : 403 });
      },
    },
    { method: "POST", pattern: CONFIRM_VIDEO_UPLOAD, reply: (call) => confirmedVideo(call.body.uploadId) },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });

  await assert.rejects(mediaUpload(invocation), (error) => error?.code === "upload.rejected");

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.equal(manifest.videos["media/a.mp4"].videoId, VIDEO_ID);
  assert.equal(Object.hasOwn(manifest.videos["media/a.mp4"], "pendingConfirm"), false);
  // The failed one is recorded as an unconfirmed upload, so a re-run confirms or resends it.
  assert.deepEqual(
    [manifest.videos["media/b.mp4"].videoId, manifest.videos["media/b.mp4"].pendingConfirm],
    [OTHER_VIDEO_ID, true],
  );
});

test("media upload confirms a video whose PUT landed but whose answer was lost", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  let puts = 0;
  const wire = api([
    ...videoUploadRoutes().filter((route) => route.method !== "PUT"),
    {
      method: "PUT",
      pattern: PRESIGNED_PUT,
      // The first PUT is stored but its answer never arrives; the retry meets the create-only
      // condition and is refused with 412.
      reply: () => {
        puts += 1;
        return puts === 1 ? new Response("bad gateway", { status: 502 }) : new Response(null, { status: 412 });
      },
    },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "media upload" });

  const result = await mediaUpload(invocation);

  assert.equal(puts, 2);
  assert.equal(wire.matching("POST", CONFIRM_VIDEO_UPLOAD).length, 1);
  assert.equal(result.videos.items[0].videoId, VIDEO_ID);
  assert.ok(progress.some((line) => line.includes("had already landed")));
});

test("media upload does not confirm a video whose file changed while it was being sent", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  const routes = videoUploadRoutes().map((route) =>
    route.method === "PUT"
      ? {
        ...route,
        // A recorder still appending to the file while the PUT runs.
        reply: async () => {
          await writeWorkspaceFile(workspace.workspaceDir, "media/tour.mp4", INDEX_AT_END);
          return new Response(null, { status: 200 });
        },
      }
      : route
  );
  const wire = api(routes);
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });

  await assert.rejects(
    mediaUpload(invocation),
    (error) => error?.code === "workspace.file_changed" && error?.field === "media/tour.mp4",
  );
  assert.equal(wire.matching("POST", CONFIRM_VIDEO_UPLOAD).length, 0);
});

test("media upload does not confirm a video that was appended to in place while it was being sent", async (site) => {
  const workspace = await fixture(site, { "media/tour.mp4": FASTSTART });
  const routes = videoUploadRoutes().map((route) =>
    route.method === "PUT"
      ? {
        ...route,
        reply: async () => {
          await appendFile(path.join(workspace.workspaceDir, "media/tour.mp4"), Buffer.alloc(64));
          return new Response(null, { status: 200 });
        },
      }
      : route
  );
  const wire = api(routes);
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });

  await assert.rejects(mediaUpload(invocation), (error) => error?.code === "workspace.file_changed");
  assert.equal(wire.matching("POST", CONFIRM_VIDEO_UPLOAD).length, 0);
});

test("media upload names a video over the upload ceiling as a video, before sending anything", async (site) => {
  const workspace = await fixture(site, { "media/huge.mp4": FASTSTART });
  // Sparse: the file claims one byte past the ceiling without writing it.
  await truncate(path.join(workspace.workspaceDir, "media/huge.mp4"), 5 * 1024 * 1024 * 1024 + 1);
  const wire = api(videoUploadRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });

  await assert.rejects(
    mediaUpload(invocation),
    (error) => error?.code === "media.video_too_large" && error?.field === "media/huge.mp4",
  );
  assert.equal(wire.calls.length, 0);
});

test("media upload uploads images and videos in one run", async (site) => {
  const workspace = await fixture(site, { "media/hero.png": png(1200, 800), "media/tour.mp4": FASTSTART });
  const wire = api([...uploadRoutes(), ...videoUploadRoutes()]);
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });
  const result = await mediaUpload(invocation);

  assert.equal(result.media.total, 1);
  assert.equal(result.videos.total, 1);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.equal(manifest.media["media/hero.png"].imageId, IMAGE_ID);
  assert.equal(manifest.videos["media/tour.mp4"].videoId, VIDEO_ID);
});

test("a media manifest written before video upload reads as holding no videos", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-media.json": { mediaManifestVersion: 2, siteId: SITE_ID, media: {} },
    "media/tour.mp4": FASTSTART,
  });
  const wire = api(videoUploadRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });
  await mediaUpload(invocation);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.equal(manifest.mediaManifestVersion, 2);
  assert.equal(Object.keys(manifest.videos).length, 1);
});

test("pages push places a ready video the site has", async (site) => {
  const workspace = await fixture(site, videoPage(VIDEO_ID));
  const wire = api([
    ...pushRoutes(),
    videoLibraryRoute([{ videoId: VIDEO_ID }]),
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  const result = await pagesPush(invocation);

  assert.equal(result.pages.created, 1);
  assert.equal(wire.matching("GET", SITE_VIDEOS).length, 1);
  const sent = wire.matching("POST", PAGES_COLLECTION)[0].body.template.freeFormData.body;
  const block = sent.content.find((node) => node.type === "componentBlock");
  assert.equal(block.attrs.componentType, "video");
  assert.deepEqual(JSON.parse(block.attrs.componentData), { videoId: VIDEO_ID });
});

test("pages push refuses a video the site does not have before anything is written", async (site) => {
  const workspace = await fixture(site, videoPage(OTHER_VIDEO_ID));
  const wire = api([
    ...pushRoutes(),
    videoLibraryRoute([{ videoId: VIDEO_ID }]),
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });

  await assert.rejects(
    pagesPush(invocation),
    (error) => error?.code === "pages.video_unknown" && error?.field === "pages/about.md",
  );
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("pages push does not call a video unknown when the library was too large to read in full", async (site) => {
  const workspace = await fixture(site, videoPage(OTHER_VIDEO_ID));
  const wire = api([
    ...pushRoutes(),
    {
      method: "GET",
      pattern: SITE_VIDEOS,
      // A library that never stops paginating: the listing is truncated.
      reply: () => ({ videos: [{ videoId: VIDEO_ID }], nextPageToken: "more" }),
    },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });

  await assert.rejects(pagesPush(invocation), (error) => error?.code === "pages.video_library_unverifiable");
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("pages push asks the video library nothing when no page places a video", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  await pagesPush(invocation);

  assert.equal(wire.matching("GET", SITE_VIDEOS).length, 0);
});

test("pages push sends the id of a form the workspace names by key", async (site) => {
  const workspace = await fixture(site, formPage("contact"));
  const wire = api([...pushRoutes(), formsRoute()]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  const result = await pagesPush(invocation);

  assert.equal(result.pages.created, 1);
  assert.equal(wire.matching("GET", SITE_FORMS).length, 1);
  const sent = wire.matching("POST", PAGES_COLLECTION)[0].body.template.freeFormData.body;
  const block = sent.content.find((node) => node.type === "componentBlock");
  assert.equal(block.attrs.componentType, "form");
  assert.deepEqual(JSON.parse(block.attrs.componentData), { formId: CONTACT_FORM_ID });
  // The workspace file keeps the key, so it still pushes to a site whose ids differ.
  assert.match(await readWorkspaceText(workspace, "pages/about.md"), /"formKey":"contact"/u);
});

test("direct Form presentation writes require the observed body revision and leave layout-only updates compatible", async (site) => {
  const workspace = await fixture(site);
  const manifestFile = ".taproot-site-manifest.json";
  let current = { ...formBodyPage(ABOUT_PAGE_ID, CONTACT_FORM_ID, "compact"), bodyRevision: articleEndRevision("a") };
  let enabled = false;
  const nextMarks = ["b", "c", "d"];
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: () => ({ pages: [pageSummary({ bodyRevision: current.bodyRevision })] }) },
    { method: "GET", pattern: PAGE_BY_ID, reply: () => current },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: () => ({
      authoredTagWritesEnabled: false, authoredTagWritesPermitted: false, formPlacementPresentationWritesEnabled: enabled,
    }) },
    formsRoute(),
    { method: "PATCH", pattern: PAGE_BY_ID, reply: ({ body }) => {
      current = { ...current, template: body.template, bodyRevision: articleEndRevision(nextMarks.shift()) };
      return draftSummary(ABOUT_PAGE_ID, "about", { bodyRevision: current.bodyRevision });
    } },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const readManifest = () => readWorkspaceJson(workspace, manifestFile);
  const [page] = (await readManifest()).pages;
  const document = await readWorkspaceJson(workspace, page.file);
  const block = document.content.find((node) => node.attrs?.componentType === "form");
  const writeCopy = async (data) => {
    block.attrs.componentData = JSON.stringify({ formKey: "contact", ...data });
    await writeFile(workspacePath(workspace, page.file), JSON.stringify(document));
  };
  const signup = { heading: "Subscribe 🌿", introduction: "One note a month.", finePrint: { linkLabel: "Privacy", linkUrl: "/privacy" } };
  const push = () => pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  await writeCopy({ layout: "compact", ...signup });
  await assert.rejects(push, { code: "pages.form_presentation_writes_unavailable" });
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);

  enabled = true;
  const readsBefore = wire.matching("GET", PAGE_BY_ID).length;
  assert.equal((await push()).ok, true);
  assert.equal(wire.matching("GET", PAGE_BY_ID).length, readsBefore + 1);
  const first = wire.matching("PATCH", PAGE_BY_ID)[0].body;
  assert.equal(first.formPlacementPresentationEdit, true);
  assert.equal(first.expectedBodyRevision, articleEndRevision("a"));
  const sentBlock = first.template.freeFormData.body.content.find((node) => node.attrs?.componentType === "form");
  assert.deepEqual(JSON.parse(sentBlock.attrs.componentData), { formId: CONTACT_FORM_ID, layout: "compact", ...signup });
  const recorded = await readManifest();
  assert.match(recorded.pages[0].baseline.formPresentationHash, /^sha256:[a-f0-9]{64}$/u);

  const legacy = structuredClone(recorded);
  delete legacy.pages[0].baseline.formPresentationHash;
  await writeFile(workspacePath(workspace, manifestFile), JSON.stringify(legacy));
  await writeCopy({ ...signup, heading: "An unseen replacement" });
  await assert.rejects(push, { code: "pages.form_presentation_pull_required" });
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
  await writeFile(workspacePath(workspace, manifestFile), JSON.stringify(recorded));

  enabled = false;
  await writeCopy(signup);
  assert.equal((await push()).ok, true);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID)[1].body.formPlacementPresentationEdit, undefined);
  assert.equal((await readManifest()).pages[0].baseline.formPresentationHash, recorded.pages[0].baseline.formPresentationHash);

  enabled = true;
  await writeCopy({});
  assert.equal((await push()).ok, true);
  const removal = wire.matching("PATCH", PAGE_BY_ID)[2].body;
  assert.equal(removal.formPlacementPresentationEdit, true);
  assert.equal(removal.expectedBodyRevision, articleEndRevision("c"));
  assert.equal((await readManifest()).pages[0].baseline.formPresentationHash, undefined);
});

test("a refused pull lets Markdown reconcile newer direct Form copy at the observed revision", async (site) => {
  const pageFile = "pages/about.md";
  const markdown = (copy) => ABOUT_MARKDOWN + `\n~~~component:form\n${JSON.stringify({ formKey: "contact", ...copy })}\n~~~\n`;
  const makeBody = (copy) => {
    const body = formBodyPage(ABOUT_PAGE_ID, CONTACT_FORM_ID).template.freeFormData.body;
    body.content[0].attrs.componentData = JSON.stringify({ formId: CONTACT_FORM_ID, ...copy });
    return body;
  };
  const original = { heading: "Old signup copy" };
  const newer = { heading: "Signup copy saved in the app" };
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    [pageFile]: markdown(original),
  });
  const state = { body: makeBody(original) };
  let enabled = false;
  const wire = api([
    ...trackedRoutes(state),
    formsRoute(),
    {
      method: "GET", pattern: TAG_CAPABILITIES_PATH,
      reply: () => ({
        authoredTagWritesEnabled: false, authoredTagWritesPermitted: false, formPlacementPresentationWritesEnabled: enabled,
      }),
    },
  ]);
  const pullPage = () => pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const push = () => pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  await pullPage();
  const formReads = wire.matching("GET", SITE_FORMS).length;
  assert.equal((await push()).pages.updated, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID)[0].body.formPlacementPresentationEdit, undefined);
  assert.equal(wire.matching("GET", SITE_FORMS).length - formReads, 1);

  state.body = makeBody(newer);
  await assert.rejects(pullPage, { code: "pages.pull_conflict" });
  assert.equal(await readWorkspaceText(workspace, pageFile), markdown(original));
  const evidence = await readWorkspaceJson(workspace, ABOUT_OBSERVED_REVISION_FILE);
  assert.equal(evidence.revision, siteRevision(state));
  assert.match(evidence.formPresentationHash, /^sha256:[0-9a-f]{64}$/u);
  await assert.rejects(push, { code: "pages.form_presentation_pull_required" });
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);

  await writeFile(workspacePath(workspace, pageFile), markdown(newer));
  assert.equal((await push()).pages.updated, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID)[1].body.formPlacementPresentationEdit, undefined);
  assert.equal(await workspaceHas(workspace, ABOUT_OBSERVED_REVISION_FILE), false);

  state.body = makeBody({ heading: "A second app edit" });
  await assert.rejects(pullPage, { code: "pages.pull_conflict" });
  const latest = siteRevision(state);
  await writeFile(workspacePath(workspace, pageFile), markdown({}));
  enabled = true;
  assert.equal((await push()).pages.updated, 1);
  const edit = wire.matching("PATCH", PAGE_BY_ID)[2].body;
  assert.equal(edit.formPlacementPresentationEdit, true);
  assert.equal(edit.expectedBodyRevision, latest);
  assert.equal(await workspaceHas(workspace, ABOUT_OBSERVED_REVISION_FILE), false);
});

test("pages push refuses a form key the site does not have before anything is written", async (site) => {
  const workspace = await fixture(site, formPage("missing"));
  const wire = api([...pushRoutes(), formsRoute()]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });

  await assert.rejects(
    pagesPush(invocation),
    (error) => error?.code === "pages.form_unknown" && error?.field === "pages/about.md",
  );
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("pages push refuses a form block that names no form, before anything is written", async (site) => {
  const workspace = await fixture(site, formPage(""));
  const wire = api([...pushRoutes(), formsRoute()]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });

  await assert.rejects(pagesPush(invocation), (error) => /formKey/u.test(`${error?.field ?? ""} ${error?.message ?? ""}`));
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(wire.matching("GET", SITE_FORMS).length, 0);
});

test("pages push refuses a form the site has archived", async (site) => {
  const workspace = await fixture(site, formPage("old"));
  const wire = api([...pushRoutes(), formsRoute()]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });

  await assert.rejects(pagesPush(invocation), (error) => error?.code === "pages.form_archived");
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("pages push --dry-run reports the same refusal and sends nothing", async (site) => {
  const workspace = await fixture(site, formPage("missing"));
  const wire = api([...pushRoutes(), formsRoute()]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT, dryRun: true });

  await assert.rejects(pagesPush(invocation), (error) => error?.code === "pages.form_unknown");
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("pages push asks the site for its forms only when a page places one", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  await pagesPush(invocation);

  assert.equal(wire.matching("GET", SITE_FORMS).length, 0);
});

test("article push sends reusable CTA and Form keys through Content without expanding them", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/reusable.md": REUSABLE_ARTICLE,
  });
  const wire = api([
    { method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: REUSABLE_CATALOG },
    ...pushRoutes({ live: [] }),
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  const result = await pagesPush(invocation);
  assert.equal(result.pages.created, 1);
  assert.equal(result.reusablePlacements.selectedRelease.status, "unavailable");
  assert.ok(progress.some((line) => line.includes("include publishing preferences in the release")));
  const body = wire.matching("POST", PAGES_COLLECTION)[0].body.template.articleData.body;
  assert.deepEqual(body.content.filter(({ type }) => type === "componentBlock").map(({ attrs }) => attrs), [
    { componentType: "cta", componentData: '{"reusableKey":"welcome"}' },
    { componentType: "form", componentData: '{"reusableKey":"signup"}' },
  ]);
  assert.equal(wire.matching("GET", PAGE_BLOCK_CATALOG).length, 1);
  assert.equal(wire.matching("GET", SITE_FORMS).length, 0);
});

test("pages push and plan refuse missing or type-mismatched reusable draft references before edits", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files: {
    "pages/reusable.md": REUSABLE_ARTICLE,
  } }));
  const catalog = { definitions: { rows: [{ key: "welcome", label: "Welcome", form: { formId: CONTACT_FORM_ID } }] } };
  for (const verb of ["pages push", "plan"]) {
    const wire = api([
      { method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: catalog },
      ...(verb === "plan" ? siteRoutes() : pushRoutes()),
    ]);
    const result = await cliRun(workspace, verb.split(" "), wire);
    const problems = verb === "plan" ? result.result.problems : result.result.error.problems;
    assert.ok(problems.some((problem) => problem.code === "pages.reusable_block_type_mismatch" && problem.file === "pages/reusable.md"));
    assert.ok(problems.some((problem) => problem.code === "pages.reusable_block_unknown" && problem.file === "pages/reusable.md"));
    assert.deepEqual(writes(wire), []);
  }
});

test("bulk push and plan refuse new reusable placements on a site that is not Standard or when their Form is unavailable", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files: {
    "pages/reusable.md": REUSABLE_ARTICLE,
    "pages/first.md": "---\ntitle: First\npath: first\n---\n\nFirst.\n",
  } }));
  for (const [catalog, code] of [
    [{ ...REUSABLE_CATALOG, placementWritesEnabled: false }, "pages.reusable_block_writes_unavailable"],
    [{ ...REUSABLE_CATALOG, forms: { rows: [{ ...REUSABLE_CATALOG.forms.rows[0], archived: true }] } }, "pages.form_archived"],
    [{ ...REUSABLE_CATALOG, forms: { rows: [] } }, "pages.form_unknown"],
  ]) {
    for (const verb of ["pages push", "plan"]) {
      const wire = api([{ method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: catalog },
        ...(verb === "plan" ? siteRoutes() : pushRoutes())]);
      const result = await cliRun(workspace, verb.split(" "), wire);
      const codes = verb === "plan" ? result.result.problems?.map((p) => p.code) : failureCodes(result.result.error);
      assert.ok(codes?.includes(code), JSON.stringify(result.result));
      assert.deepEqual(writes(wire), []);
    }
  }
});

test("pull canonicalizes a reusable Form object and keeps it by key without reading the Forms library", async (site) => {
  const workspace = await fixture(site);
  const page = formBodyPage(ABOUT_PAGE_ID, CONTACT_FORM_ID, "compact");
  const body = page.template.freeFormData.body;
  body.content[0].attrs.componentData = { reusableKey: "signup" };
  const wire = api([
    { method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: REUSABLE_CATALOG },
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about" })] } },
    { method: "GET", pattern: PAGE_BY_ID, reply: page },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const source = await readWorkspaceJson(workspace, manifest.pages[0].file);
  assert.equal(source.content[0].attrs.componentData, '{"reusableKey":"signup"}');
  assert.equal(wire.matching("GET", SITE_FORMS).length, 0);
});

test("a site that is not Standard keeps a placed archived reusable Form at its stored path and refuses a move", async (site) => {
  const workspace = await fixture(site);
  const stored = formBodyPage(ABOUT_PAGE_ID, CONTACT_FORM_ID);
  const body = stored.template.freeFormData.body;
  body.content[0].attrs.componentData = { reusableKey: "signup" };
  const catalog = {
    ...REUSABLE_CATALOG, placementWritesEnabled: false,
    forms: { rows: [{ ...REUSABLE_CATALOG.forms.rows[0], archived: true }] },
  };
  const live = [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", hasDraft: true })];
  const wire = api([
    { method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: catalog },
    { method: "GET", pattern: PAGE_BY_ID, reply: stored },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    ...pushRoutes({ live }),
  ]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const file = manifest.pages[0].file;
  const source = await readWorkspaceJson(workspace, file);
  source.content.push(...paragraphDocument("Edited text").content);
  await writeFile(workspacePath(workspace, file), JSON.stringify(source));
  const invocation = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation;
  assert.equal((await pagesPush(invocation)).pages.updated, 1);
  source.content.reverse();
  await writeFile(workspacePath(workspace, file), JSON.stringify(source));
  await assert.rejects(pagesPush(invocation), (error) => failureCodes(error).includes("pages.reusable_block_writes_unavailable"));
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
});

test("validate reports the same-catalog reusable compact Form fallback and selected-release uncertainty", async (site) => {
  const files = wholeWorkspace({ uploaded: true, files: { "pages/reusable.md": REUSABLE_ARTICLE } });
  files[".taproot-site-manifest.json"].pageBlockCatalog = {
    forms: REUSABLE_CATALOG.forms.rows,
    definitions: REUSABLE_CATALOG.definitions.rows,
  };
  const workspace = await fixture(site, files);
  const result = await cliRun(workspace, ["validate"]);
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.result.reusablePlacements.selectedRelease.status, "unavailable");
  assert.ok(result.result.findings.items.some(({ rule, subject, detail }) =>
    rule === "form.compact_unavailable" && subject === "signup" && detail === "catalog"));
});

test("validate checks reusable CTA artwork and links from temporary workspace data", async (site) => {
  const files = wholeWorkspace({ uploaded: true, files: {
    "pages/reusable.md": REUSABLE_ARTICLE.slice(0, REUSABLE_ARTICLE.indexOf("~~~component:form")),
    "settings/reusable-blocks.json": { blocks: [{
      key: "welcome", name: "Welcome", type: "cta",
      data: {
        heading: "Welcome", context: "feature", buttonText: "Open it", buttonUrl: "missing-target",
        decoration: { image: "media/studio.png", opacity: 1, artScrim: 0 },
      },
    }] },
  } });
  const workspace = await fixture(site, files);
  const result = await cliRun(workspace, ["validate"]);
  assert.equal(result.exitCode, 0, result.stderr);
  assert.ok(result.result.findings.items.some(({ rule, file }) => rule === "link.page_missing" && file === "pages/reusable.md"));
  assert.ok(result.result.ctaArtworkWarnings.items.some(({ key, code, context }) =>
    key === "welcome" && code === "cta.workspace_contrast_below_aa" && context === "feature"));
  assert.equal(result.result.reusablePlacements.evidence, "workspace");
  assert.match(await readWorkspaceText(workspace, "pages/reusable.md"), /"reusableKey":"welcome"/u);
});

test("pages blocks pull refreshes known, empty and unavailable choices within the same workspace", async (site) => {
  const manifestFile = ".taproot-site-manifest.json";
  const original = themeWorkspace()[manifestFile];
  const row = { key: "call-us", label: "Call us", cta: { buttonText: "Call", buttonUrl: "only the Design projection contains URLs" } };
  let response = { forms: {}, definitions: { rows: [row] } };
  const wire = api([{ method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: () => response }]);
  const workspace = await fixture(site, { [manifestFile]: original });
  const { invocation } = invoke(workspace, wire, { verb: "pages blocks pull" });

  const available = await pagesBlocksPull(invocation);
  assert.deepEqual(available.pageBlockCatalog, {
    forms: { status: "known", count: 0 }, definitions: { status: "known", count: 1 },
  });
  assert.deepEqual(await readWorkspaceJson(workspace, manifestFile), {
    ...original, pageBlockCatalog: { forms: [], definitions: [{ ...row, cta: { buttonText: "Call" } }] },
  });

  response = { definitions: {} };
  const omitted = await pagesBlocksPull(invocation);
  assert.deepEqual(omitted.pageBlockCatalog, {
    forms: { status: "unavailable" }, definitions: { status: "known", count: 0 },
  });
  assert.deepEqual((await readWorkspaceJson(workspace, manifestFile)).pageBlockCatalog, { definitions: [] });

  response = jsonResponse({}, 404);
  const unavailable = await pagesBlocksPull(invocation);
  assert.deepEqual(unavailable.pageBlockCatalog.definitions, { status: "unavailable" });
  assert.deepEqual(await readWorkspaceJson(workspace, manifestFile), original);

  const foreign = await fixture(site, { [manifestFile]: { ...original, siteId: OTHER_SITE_ID } });
  const before = wire.matching("GET", PAGE_BLOCK_CATALOG).length;
  await assert.rejects(pagesBlocksPull(invoke(foreign, wire, { verb: "pages blocks pull" }).invocation),
    (error) => error.code === "workspace.manifest_site_mismatch");
  assert.equal(wire.matching("GET", PAGE_BLOCK_CATALOG).length, before);
});

test("a settings-only pull never authorizes overwriting a live page with no content baseline", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about" })] } },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull", settingsOnly: true, capabilities: [CAPABILITY_DESIGN] }).invocation);
  const baseline = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(baseline.settingsOnly, true);
  await mkdir(workspacePath(workspace, "pages"), { recursive: true });
  await writeFile(workspacePath(workspace, "pages/about.md"), "---\ntitle: About\npath: about\n---\n\nLocal draft text.\n");
  await assert.rejects(pagesPush(invoke(workspace, wire, { verb: "pages push" }).invocation),
    (error) => error.code === "pages.pull_required");
  assert.equal(wire.matching("GET", PAGES_LIST).length, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("Design settings pull projects archived form keys and preserves the existing content inventory", async (site) => {
  const manifestFile = ".taproot-site-manifest.json";
  const original = wholeWorkspace({ uploaded: true });
  original[manifestFile].pageBlockCatalog = { definitions: [] };
  const workspace = await fixture(site, original);
  const form = { key: "contact", formId: CONTACT_FORM_ID, name: "Contact", version: 3, archived: true };
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: {
    ...presentationReply(),
    reusableBlockDefinitions: { blocks: [{ key: "reach-us", name: "Reach us", form: { formId: CONTACT_FORM_ID } }] },
    reusableBlockForms: { rows: [form] },
  } }]);
  const { invocation } = invoke(workspace, wire, { verb: "pull", settingsOnly: true, capabilities: [CAPABILITY_DESIGN] });

  const result = await pull(invocation);
  assert.equal(result.settingsOnly, true);
  assert.deepEqual(await readWorkspaceJson(workspace, "settings/reusable-blocks.json"), {
    blocks: [{ key: "reach-us", name: "Reach us", type: "form", data: { formKey: "contact" } }],
  });
  const manifest = await readWorkspaceJson(workspace, manifestFile);
  assert.deepEqual(manifest.pages, original[manifestFile].pages);
  assert.deepEqual(manifest.pageBlockCatalog, { definitions: [] });
  assert.deepEqual(manifest.reusableBlocks.formReferences, { "reach-us": { formId: CONTACT_FORM_ID } });
  assert.deepEqual(wire.calls.map(({ method, pathname }) => [method, pathname]), [["GET", `/api/v1/sites/${SITE_ID}/presentation`]]);
});

test("catalog and settings-only pulls keep the previous workspace when their manifest would exceed the byte limit", async (site) => {
  const manifestFile = ".taproot-site-manifest.json";
  const settingsFile = "settings/brand.json";
  const catalog = { definitions: { rows: [{ key: "read", label: "Read more", cta: { heading: "Read more" } }] } };
  const wire = api([
    { method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: catalog },
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
  ]);
  for (const verb of ["pages blocks pull", "pull"]) {
    const files = themeWorkspace();
    const manifest = { ...files[manifestFile], padding: "" };
    const serialize = () => `${JSON.stringify(manifest, undefined, 2)}\n`;
    const room = WORKSPACE_LIMITS.manifestBytes - Buffer.byteLength(serialize());
    manifest.padding = "🌱".repeat(Math.floor(room / 4));
    const previous = serialize();
    const workspace = await fixture(site, files);
    const manifestPath = workspacePath(workspace, manifestFile);
    await writeFile(manifestPath, previous);
    const settingsBefore = await readFile(workspacePath(workspace, settingsFile), "utf8");
    const { invocation } = invoke(workspace, wire, { verb, settingsOnly: true, capabilities: [CAPABILITY_DESIGN] });
    const run = verb === "pull" ? pull : pagesBlocksPull;

    await assert.rejects(run(invocation), (error) => error.code === "workspace.file_too_large" && error.field === manifestFile);
    assert.equal(await readFile(manifestPath, "utf8"), previous);
    assert.equal(await readFile(workspacePath(workspace, settingsFile), "utf8"), settingsBefore);
  }
});

test("compact form pull uses the site block catalog and preserves its layout and version evidence", async (site) => {
  const workspace = await fixture(site);
  const row = { key: "contact", formId: CONTACT_FORM_ID, name: "Reach us", version: 3, archived: false, compactEligible: true };
  const wire = api([
    { method: "GET", pattern: PAGE_BLOCK_CATALOG, reply: { forms: { rows: [row] } } },
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about" })] } },
    { method: "GET", pattern: PAGE_BY_ID, reply: formBodyPage(ABOUT_PAGE_ID, CONTACT_FORM_ID, "compact") },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const page = await readWorkspaceJson(workspace, manifest.pages[0].file);
  const placed = JSON.parse(page.content.find((node) => node.type === "componentBlock").attrs.componentData);

  assert.deepEqual(placed, { formKey: "contact", layout: "compact" });
  assert.deepEqual(manifest.pageBlockCatalog.forms, [row]);
  assert.equal(wire.matching("GET", PAGE_BLOCK_CATALOG).length, 1);
  assert.equal(wire.matching("GET", SITE_FORMS).length, 0);
});

test("page block catalog distinguishes legacy routes from classified refusals", async () => {
  for (const [status, body] of [[404, {}], [405, {}], [501, {}], [501, { code: 12 }]]) {
    const oldServer = { request: async () => { throw new ApiError(status, body); } };
    assert.equal(await getSitePageBlockCatalog(oldServer, SITE_ID), undefined);
  }
  for (const body of [{ code: 5 }, violation("siteId")]) {
    const refused = new ApiError(404, body);
    const currentServer = { request: async () => { throw refused; } };
    await assert.rejects(getSitePageBlockCatalog(currentServer, SITE_ID), (error) => error === refused);
  }
});

test("compact form validate distinguishes local, matched and unknown definition evidence", async (site) => {
  const email = { id: "email", type: "email", label: "Email", required: true };
  const form = {
    key: "contact", name: "Contact", sink: "none", retention_days: 365,
    definition: { fields: [email, { id: "name", type: "text", label: "Name" }] },
  };
  const row = { key: "contact", formId: CONTACT_FORM_ID, name: "Contact", version: 1, archived: false, compactEligible: true };
  const about = formPage("contact", "compact")["pages/about.md"];
  const local = wholeWorkspace({ uploaded: true, files: { "pages/about.md": about, "forms/contact.json": form } });
  const manifestName = ".taproot-site-manifest.json";
  local[manifestName].pageBlockCatalog = { forms: [row] };
  local[manifestName].forms = { items: { contact: { id: CONTACT_FORM_ID, version: 1, settings: {} } } };
  const localSite = await fixture(site, local);
  const localResult = await cliRun(localSite, ["validate"]);
  assert.equal(localResult.exitCode, 0, localResult.stderr);
  const compactRule = "form.compact_unavailable";
  assert.equal(localResult.result.findings.items.find((item) => item.rule === compactRule)?.detail, "workspace");

  const emailOnlySite = await fixture(site, { ...local, "forms/contact.json": { ...form, definition: { fields: [email] } } });
  const emailOnlyResult = await cliRun(emailOnlySite, ["validate"]);
  assert.equal(emailOnlyResult.exitCode, 0, emailOnlyResult.stderr);
  assert.equal(emailOnlyResult.result.findings.items.some((item) => item.rule === compactRule), false);

  const mixed = wholeWorkspace({ uploaded: true, files: {
    "pages/about.md": about + '\n```component:form\n{"formKey":"outside","layout":"compact"}\n```\n',
  } });
  mixed[manifestName].pageBlockCatalog = { forms: [{ ...row, compactEligible: false }] };
  mixed[manifestName].forms = local[manifestName].forms;
  const mixedSite = await fixture(site, mixed);
  const mixedResult = await cliRun(mixedSite, ["validate"]);
  assert.equal(mixedResult.exitCode, 0, mixedResult.stderr);
  assert.equal(mixedResult.result.findings.items.find((item) => item.rule === compactRule)?.detail, "catalog");
  assert.ok(mixedResult.result.siteChecks.ranOffline.includes(compactRule));
  assert.ok(mixedResult.result.siteChecks.skipped.includes(compactRule));
  assert.equal(mixedResult.result.siteChecks.formCompactCheckReason.code, "form_definition_unavailable");
});

test("pull writes a placed form back by its key, and keeps an id the site no longer has", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about" }), pageSummary({ pageId: STORY_PAGE_ID, path: "story", title: "Story" })], nextPageToken: "" } },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: (call) => {
        const pageId = call.pathname.split("/").pop();
        return formBodyPage(pageId, pageId === ABOUT_PAGE_ID ? CONTACT_FORM_ID : "0b5c6f7e-0000-4000-8000-0000000000ee");
      },
    },
    formsRoute(),
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const fileOf = (pageId) => manifest.pages.find((entry) => entry.pageId === pageId).file;
  const about = await readWorkspaceText(workspace, fileOf(ABOUT_PAGE_ID));
  const story = await readWorkspaceText(workspace, fileOf(STORY_PAGE_ID));
  assert.match(about, /formKey/u);
  assert.doesNotMatch(about, new RegExp(CONTACT_FORM_ID, "u"));
  assert.match(story, /formId/u);
  // One read of the forms serves every page.
  assert.equal(wire.matching("GET", SITE_FORMS).length, 1);
});

test("pages push copies the provider thumbnail for an embed with no poster, once per video", async (site) => {
  const workspace = await fixture(site, embedPage(
    EMBED_FENCE({ url: "https://youtu.be/dQw4w9WgXcQ", title: "Tour" }),
    EMBED_FENCE({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Tour again" }),
  ));
  const wire = api([...pushRoutes(), importPosterRoute(), posterLibraryRoute()]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  await pagesPush(invocation);

  const imports = wire.matching("POST", IMPORT_VIDEO_EMBED_POSTER);
  assert.equal(imports.length, 1);
  assert.deepEqual(imports[0].body, { provider: "youtube", videoId: "dQw4w9WgXcQ" });
  const poster = {
    imageId: IMAGE_ID,
    src: "https://img.example/poster-low.webp",
    urls: [{ minWidth: 640, url: "https://img.example/poster-640.webp" }],
    width: 1280,
    height: 720,
    alt: "",
  };
  assert.deepEqual(sentEmbeds(wire).map((data) => data.poster), [poster, poster]);
});

test("pages push leaves an embed that already has a poster alone", async (site) => {
  const kept = { imageId: OTHER_VIDEO_ID, src: "", urls: [], width: 1280, height: 720, alt: "Our poster" };
  const workspace = await fixture(site, {
    ...embedPage(EMBED_FENCE({ url: "https://youtu.be/dQw4w9WgXcQ", title: "Tour", poster: "media/poster.webp" })),
    ".taproot-site-media.json": {
      mediaManifestVersion: 2,
      siteId: SITE_ID,
      media: { "media/poster.webp": { imageId: OTHER_VIDEO_ID, width: 1280, height: 720, alt: "Our poster" } },
    },
  });
  const wire = api([...pushRoutes(), importPosterRoute(), posterLibraryRoute()]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  await pagesPush(invocation);

  assert.equal(wire.matching("POST", IMPORT_VIDEO_EMBED_POSTER).length, 0);
  assert.deepEqual(sentEmbeds(wire)[0].poster, kept);
});

test("pages push sends an embed with no poster when the thumbnail cannot be copied", async (site) => {
  const workspace = await fixture(site, embedPage(
    EMBED_FENCE({ url: "https://vimeo.com/76979871", title: "Tour" }),
  ));
  const wire = api([
    ...pushRoutes(),
    importPosterRoute(() => jsonResponse(violation("Poster", "That video's thumbnail could not be copied."), 400)),
    posterLibraryRoute(),
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  const result = await pagesPush(invocation);

  assert.equal(result.pages.created, 1);
  assert.equal(sentEmbeds(wire)[0].poster, undefined);
  assert.ok(progress.some((line) => line.includes("keeps no poster for vimeo video 76979871")));
});

test("pages push waits for the copied thumbnail to finish processing before using it", async (site) => {
  const workspace = await fixture(site, embedPage(
    EMBED_FENCE({ url: "https://youtu.be/dQw4w9WgXcQ", title: "Tour" }),
  ));
  const wire = api([
    ...pushRoutes(),
    importPosterRoute(),
    posterLibraryRoute(["IMAGE_PROCESSING_STATE_PENDING", "IMAGE_PROCESSING_STATE_COMPLETE"]),
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  await pagesPush(invocation);

  assert.equal(wire.matching("GET", SITE_IMAGES).length, 2);
  assert.equal(sentEmbeds(wire)[0].poster.imageId, IMAGE_ID);
});

test("pages push sends an embed with no poster when the copied thumbnail fails processing", async (site) => {
  const workspace = await fixture(site, embedPage(
    EMBED_FENCE({ url: "https://youtu.be/dQw4w9WgXcQ", title: "Tour" }),
  ));
  const wire = api([...pushRoutes(), importPosterRoute(), posterLibraryRoute(["IMAGE_PROCESSING_STATE_FAILED"])]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  const result = await pagesPush(invocation);

  assert.equal(result.pages.created, 1);
  assert.equal(sentEmbeds(wire)[0].poster, undefined);
  assert.ok(progress.some((line) => line.includes("keeps no poster for youtube video dQw4w9WgXcQ")));
});

test("pages push copies nothing when no page places an embed", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  const wire = api([...pushRoutes(), importPosterRoute(), posterLibraryRoute()]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });
  await pagesPush(invocation);

  assert.equal(wire.matching("POST", IMPORT_VIDEO_EMBED_POSTER).length, 0);
});

test("a video component refuses fields the page may not author", async () => {
  const errors = validateDocument({
    type: "doc",
    content: [{
      type: "componentBlock",
      attrs: {
        componentType: "video",
        componentData: JSON.stringify({
          videoId: VIDEO_ID,
          aspectRatio: "wide",
          caption: "x".repeat(301),
          delivery: { sourceUrl: "https://evil.example/x.mp4" },
        }),
      },
    }],
  }).errors.map((error) => error.path).sort();

  assert.deepEqual(errors, [
    "/content/0/attrs/componentData/aspectRatio",
    "/content/0/attrs/componentData/caption",
    "/content/0/attrs/componentData/delivery",
  ]);
});


test("media upload takes files and directories as positional arguments", async (testContext) => {
  const mediaWorkspace = {
    "media/hero.png": png(10, 10),
    "media/gallery/one.png": png(20, 20),
    "media/gallery/two.png": png(30, 30),
    "media/gallery/notes.txt": "not an image\n",
  };

  await testContext.test("a directory expands to the media inside it", async (site) => {
    const workspace = await fixture(site, mediaWorkspace);
    const wire = api(uploadRoutes());
    const { invocation } = invoke(workspace, wire, { verb: "media upload", paths: ["media/gallery"] });
    const result = await mediaUpload(invocation);
    // The directory's media only, and the non-media file inside it is ignored
    // rather than refused.
    assert.deepEqual(result.media.items.map((item) => item.file), ["media/gallery/one.png", "media/gallery/two.png"]);
  });

  await testContext.test("a trailing slash and an overlapping file upload each file once", async (site) => {
    const workspace = await fixture(site, mediaWorkspace);
    const wire = api(uploadRoutes());
    const { invocation } = invoke(workspace, wire, {
      verb: "media upload",
      paths: ["./media/gallery/", "media/gallery/one.png", "media/hero.png"],
    });
    const result = await mediaUpload(invocation);
    assert.deepEqual(
      result.media.items.map((item) => item.file),
      ["media/gallery/one.png", "media/gallery/two.png", "media/hero.png"],
    );
    assert.equal(wire.matching("POST", REQUEST_UPLOAD).length, 3);
  });

  await testContext.test("a positional that is neither a file nor a directory is named", async (site) => {
    const workspace = await fixture(site, mediaWorkspace);
    for (const positional of ["media/missing.png", "media/gallery/nowhere"]) {
      const wire = api(uploadRoutes());
      const { invocation } = invoke(workspace, wire, { verb: "media upload", paths: [positional] });
      await assert.rejects(
        mediaUpload(invocation),
        (error) => error?.code === "media.path_invalid" && error?.field === positional,
      );
      assert.equal(wire.calls.length, 0);
    }
  });

  await testContext.test("a directory holding no media is reported against that directory", async (site) => {
    const workspace = await fixture(site, { "media/notes/readme.txt": "nothing to upload\n" });
    const wire = api(uploadRoutes());
    const { invocation } = invoke(workspace, wire, { verb: "media upload", paths: ["media/notes"] });
    await assert.rejects(
      mediaUpload(invocation),
      (error) => error?.code === "media.none_found" && error?.field === "media/notes",
    );
  });
});

test("media upload accepts conventional retina asset names", async (site) => {
  const workspace = await fixture(site, { "media/logo@2x.png": png(20, 20) });
  const wire = api(uploadRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "media upload" });

  const result = await mediaUpload(invocation);

  assert.equal(result.media.items[0].file, "media/logo@2x.png");
  assert.equal(wire.matching("POST", REQUEST_UPLOAD)[0].body.fileName, "logo@2x.png");
});

// ---------------------------------------------------------------------------
// approve
// ---------------------------------------------------------------------------

test("approve stages only the drafts this workspace owns and says it did not deploy", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      { pageId: ABOUT_PAGE_ID, path: "about", title: "About", status: "PAGE_STATUS_DRAFT", file: "pages/about.md" },
      {
        pageId: NOT_FOUND_PAGE_ID,
        path: "404",
        title: "Not found",
        status: "PAGE_STATUS_DRAFT",
        hasDraft: true,
        file: "pages/404.pm.json",
        workspaceMode: "editable",
      },
    ]),
  });
  const wire = api([
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: {
        pages: [
          pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", status: "PAGE_STATUS_DRAFT", hasDraft: true }),
          // A draft an owner is editing in the browser: not in the manifest, so
          // an agent's approve must not sweep it into the next deployment.
          pageSummary({ pageId: STORY_PAGE_ID, path: "story", status: "PAGE_STATUS_DRAFT", hasDraft: true }),
          // The system 404 is an ordinary tracked page, so its draft is staged
          // like any other the workspace owns.
          pageSummary({ pageId: NOT_FOUND_PAGE_ID, path: "404", status: "PAGE_STATUS_DRAFT", hasDraft: true }),
          pageSummary({ pageId: HOME_PAGE_ID, path: "", hasDraft: false }),
        ],
        nextPageToken: "",
      },
    },
    {
      method: "POST",
      pattern: PUBLISH_DRAFTS,
      reply: (call) => ({
        pages: call.body.pageIds.map((pageId) =>
          pageSummary({ pageId, path: "about", status: "PAGE_STATUS_APPROVED", hasDraft: false })
        ),
      }),
    },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "approve" });
  const result = await approve(invocation);

  assert.deepEqual(wire.matching("POST", PUBLISH_DRAFTS)[0].body, {
    pageIds: [ABOUT_PAGE_ID, NOT_FOUND_PAGE_ID], refuseCanceledSchedules: true,
  });
  assert.equal(result.approved.total, 2);
  assert.equal(result.stagedNotDeployed, true);
  assert.equal(result.nextStep, "deploy --staging");
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].status, "PAGE_STATUS_APPROVED");
  assert.equal(manifest.pages[0].pendingApproval, false);
  assert.ok(progress.some((line) => line.includes("Stage the selection, then promote it to publish")));
  assert.ok(progress.some((line) => line.includes("staging previews its automatic redirect and production promotion makes it live")));
});