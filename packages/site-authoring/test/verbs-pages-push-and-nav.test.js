import { assert, mkdir, readFile, rm, writeFile, path, test, CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS, CAPABILITY_DESIGN, runCli, EXTERNAL_WRITES_SETTING_KEY, LIMITS, saveCredential, approve, VERB_HANDLERS, navPush, validateNavigationWorkspaceDocument, pagesPush, pull, status, internalPageObservedRevisionFile, writeWorkspaceFile, writeWorkspaceJson, SITE_ID, TOKEN, HOME_PAGE_ID, ABOUT_PAGE_ID, STORY_PAGE_ID, NEW_PAGE_ID, NOT_FOUND_PAGE_ID, IMAGE_ID, BODY_MARKER, REAL_CONTENT, fixture, workspacePath, readWorkspaceJson, readWorkspaceText, touchPulledSources, workspaceHas, jsonResponse, violation, api, invoke, paragraphDocument, contentStub, resourceIdFor, navId, pageSummary, freeFormPageDetail, PAGES_LIST, PAGE_BY_ID, TAG_CAPABILITIES_PATH, PUBLISH_DRAFTS, PAGES_COLLECTION, NAVIGATION, NAVIGATION_VALIDATION, AUTHORS, NAVIGATION_REVISION, SETTINGS, DEPLOY, TOKEN_EXCHANGE, EXCHANGED_KEY, manifestFixture, settingsDocument, ABOUT_MARKDOWN, trackedAboutEntry, trackedRoutes, PUSH_WORKSPACE, draftSummary, pushRoutes, STALE_WORKSPACE, staleDocumentContent, aboutLiveRoutes, TYPED_PLACE_ID, TYPED_COVER_ID, TYPED_ALBUM_IMAGE_ID, TYPED_SOURCES, TYPED_MEDIA_MANIFEST, typedCreateRoutes, displayAuthorSite, displayAuthorSource, articleEndRevision, articleEndSite, pulledArticleEndEdit, REPLACED_FILE_WORKSPACE, NAV_ROOT, NAV_PAGE_CHILD, NAV_BROWSER_ONLY, NAV_TREE, NAV_PAGES_ROUTE, NAVIGATION_REVISION_AFTER_SAVE, withPrintedNavigationDefaults, deployRoutes, runSite, plantedWorkspace, wholeWorkspace, siteRoutes, cliRun, writes, NEW_ARTICLE_TAG_REVISION, ARTICLE_TAG_WRITES_ALLOWED, EMPTY_TAG_SNAPSHOT, authorsRoute, PRESENTATION, formWidthPresentation } from "../test-support/verbs-harness.js";


test("pages push creates and updates from the workspace and round-trips the manifest", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  const wire = api(pushRoutes());
  const content = contentStub();
  const { invocation, progress } = invoke(workspace, wire, { verb: "pages push", content: content.module });
  const result = await pagesPush(invocation);

  assert.equal(result.pages.created, 1);
  assert.equal(result.pages.updated, 1);
  assert.equal(Object.hasOwn(result, "allowRawHtml"), false);
  assert.equal(result.nextStep, "approve");

  // Every document is validated before the first mutation leaves the process:
  // the server checks a free-form body only for presence, so a half-validated
  // push would leave a half-broken site behind.
  assert.equal(content.calls.validate.length, 2);

  const created = wire.matching("POST", PAGES_COLLECTION);
  assert.equal(created.length, 1);
  assert.deepEqual(created[0].body, {
    siteId: SITE_ID,
    path: "about",
    title: "About us",
    shortDescription: "Who we are",
    template: {
      templateType: "TEMPLATE_TYPE_FREE_FORM",
      templateVersion: "1.0",
      freeFormData: {
        body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello." }] }] },
      },
    },
  });

  const updated = wire.matching("PATCH", PAGE_BY_ID);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].pathname, `/api/v1/pages/${HOME_PAGE_ID}`);
  assert.equal(updated[0].body.pageId, HOME_PAGE_ID);
  assert.equal(updated[0].body.siteId, undefined);
  assert.equal(updated[0].body.path, "");
  // The whole template travels on an update; PATCH here is not a patch mask.
  assert.equal(updated[0].body.template.templateType, "TEMPLATE_TYPE_FREE_FORM");

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const record = manifest.pages.find((entry) => entry.pageId === NEW_PAGE_ID);
  assert.equal(record.file, "pages/about.md");
  assert.equal(record.path, "about");
  assert.equal(record.pendingApproval, true);
  assert.equal(manifest.pages.find((entry) => entry.pageId === HOME_PAGE_ID).pendingApproval, true);
  assert.ok(progress.some((line) => line.includes("Validating 'pages/about.md'")));
});

/**
 * The upgrade refusal reaches the operator as an instruction, not as a field
 * name (TR00703).
 *
 * The exchange is the first request every site verb makes and it sits outside
 * each verb's own refusal guidance, so this pins that a refusal raised there is
 * still announced — and that the announcement carries the server's own
 * description, which is where both versions and the install command live. A
 * `humanFailure` line alone would say only "Taproot rejected the request field
 * 'CliUpgradeRequired'", which is the message for CLIs too old to know better,
 * not for one that can do better.
 */
test("an outdated CLI is refused at the exchange with the server's own upgrade instruction", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  const upgradeDescription = "This @taprootio/site-authoring CLI reports version 0.1.0; Taproot accepts only the "
    + "latest published release, 9.9.9. Upgrade with: npm install -g @taprootio/site-authoring@latest.";
  const wire = api([
    {
      method: "POST",
      pattern: TOKEN_EXCHANGE,
      reply: () => jsonResponse(violation("CliUpgradeRequired", upgradeDescription), 400),
    },
    ...pushRoutes(),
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
  const content = contentStub();
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "pages push",
    content: content.module,
    environment: { XDG_CONFIG_HOME: workspace.configHome },
  });

  await assert.rejects(
    pagesPush(invocation),
    (error) => error?.field === "CliUpgradeRequired" && error.refusalKind() === "cli_outdated",
  );

  // Refused before the push validated or sent anything: the check needs no
  // credential and no document, so nothing else should have run.
  assert.deepEqual(content.calls.validate, []);
  assert.ok(progress.some((line) => line.includes(upgradeDescription)));
  assert.ok(progress.some((line) => line.includes("npm install -g @taprootio/site-authoring@latest")));
});

/**
 * The rollout switch's whole point (TR00692): a paused platform is announced
 * before the push does any work, and the write is still attempted and still
 * refused as `platform_paused`.
 *
 * Run through the sign-in exchange rather than `TAPROOT_SITE_KEY`, because the
 * exchange is the only thing that reports the switch — the environment path
 * performs none and is deliberately left saying "not known".
 */
test("pages push warns about a paused platform before validating, then still refuses at the write", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  const wire = api([
    {
      method: "POST",
      pattern: TOKEN_EXCHANGE,
      reply: {
        rawKey: EXCHANGED_KEY,
        keyId: "cccc3333-dddd-4333-8333-eeee33333333",
        keyPrefix: "tr_live_ex99ab88...",
        siteId: SITE_ID,
        expiresAt: "2026-12-31T23:59:59.000Z",
        capabilities: [CAPABILITY_CONTENT, CAPABILITY_DESIGN, CAPABILITY_DEPLOYMENTS],
        externalWritesEnabled: false,
      },
    },
    // Listed before pushRoutes() because the first matching route wins: this is
    // the write the transactional freeze refuses, in the shape the server sends.
    {
      method: "PATCH",
      pattern: PAGE_BY_ID,
      reply: () => jsonResponse({ code: 14, details: [{ fieldViolations: [{ field: "SiteAuthoringRollout" }] }] }, 503),
    },
    ...pushRoutes(),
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
  const content = contentStub();
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "pages push",
    content: content.module,
    // No TAPROOT_SITE_KEY: this run exchanges the stored sign-in, which is what
    // reports the switch.
    environment: { XDG_CONFIG_HOME: workspace.configHome },
  });

  await assert.rejects(
    pagesPush(invocation),
    (error) => error?.field === "SiteAuthoringRollout" && error.refusalKind() === "platform_paused",
  );

  // Warned before the first document was validated, which is the difference
  // between learning this up front and learning it from a refusal.
  const warned = progress.findIndex((line) => line.includes(EXTERNAL_WRITES_SETTING_KEY));
  const validated = progress.findIndex((line) => line.includes("Validating 'pages/about.md'"));
  assert.ok(warned >= 0, "the paused platform is announced");
  assert.ok(validated > warned, "the warning precedes validation");
  // The refusal's own guidance repeats the setting, so an agent that reads only
  // the failure still learns where the switch is and who can flip it.
  assert.ok(
    progress.findLastIndex((line) => line.includes(EXTERNAL_WRITES_SETTING_KEY)) > validated,
    "the refusal guidance names the setting too",
  );
  // Advisory, not a gate: the push validated everything and sent the write, and
  // the server is what refused it.
  assert.equal(content.calls.validate.length, 2);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
});

test("pages push keeps the '/' field in the not-found contract", async (site) => {
  // The empty normalized root path would be dropped as falsy by the result
  // emitters, so the error names the documented spelling instead.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/about.md": "---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\nHello.\n",
  });
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, {
    verb: "pages push",
    pagePaths: ["/"],
    content: contentStub().module,
  });
  await assert.rejects(
    pagesPush(invocation),
    (error) => error?.code === "pages.page_not_found" && error?.field === "/",
  );
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("pages push can narrow mutations by the same page-path selector approve uses", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, {
    verb: "pages push",
    pagePaths: ["about"],
    content: contentStub().module,
  });

  const result = await pagesPush(invocation);

  assert.equal(result.pages.total, 1);
  assert.deepEqual(result.pages.items.map((item) => item.path), ["about"]);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("TR00622 a targeted push is not blocked by an unrelated page's stale document", async (site) => {
  const workspace = await fixture(site, STALE_WORKSPACE);
  const wire = api(aboutLiveRoutes());
  const content = staleDocumentContent();
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "pages push",
    pagePaths: ["about"],
    content: content.module,
  });

  const result = await pagesPush(invocation);

  // SHY residual R3: the stale page is not this push's business, and it is
  // never even converted, let alone validated.
  assert.equal(result.pages.updated, 1);
  assert.equal(result.pages.selection, "targeted");
  assert.deepEqual(result.pages.selectedPaths, ["about"]);
  assert.equal(result.pages.discovered, 2);
  assert.equal(result.pages.validated, 1);
  assert.equal(content.calls.convert.length, 1);
  assert.equal(content.calls.validate.length, 1);
  assert.ok(progress.some((line) => line.includes("Selected 1 of 2 page source(s)")));
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
});

test("a whole-workspace push is still the command that reports the stale page", async (site) => {
  const workspace = await fixture(site, STALE_WORKSPACE);
  const wire = api(aboutLiveRoutes());
  const content = staleDocumentContent();
  const { invocation, progress } = invoke(workspace, wire, { verb: "pages push", content: content.module });

  await assert.rejects(
    pagesPush(invocation),
    (error) => error?.code === "pages.document_invalid" && error?.field === "pages/rates.md:/content/0",
  );
  assert.ok(progress.some((line) => line.includes("Validating every one of the 2 page source(s)")));
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("a targeted push still fails every guard that applies to the selected page", async (testContext) => {
  const cases = [
    {
      label: "invalid document",
      files: { "pages/about.md": ABOUT_MARKDOWN },
      content: () => staleDocumentContent("Hello."),
      code: "pages.document_invalid",
    },
    {
      label: "unresolved media reference",
      files: {
        "pages/about.md": ABOUT_MARKDOWN,
      },
      content: () =>
        contentStub({
          onConvert: async (options) => {
            await options.resolveImage("media/missing.png");
          },
        }),
      code: "media.unresolved_reference",
    },
    {
      label: "a path a different live page already holds",
      // Tracked as the About page, but renamed onto a path another live page
      // is sitting on. The server refuses the duplicate; without this the
      // refusal arrives mid-phase-two.
      manifest: [trackedAboutEntry()],
      files: { "pages/about.md": "---\ntitle: About us\npath: taken\n---\n\nHello.\n" },
      selector: "taken",
      live: [
        pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: "About us" }),
        pageSummary({ pageId: STORY_PAGE_ID, path: "taken", title: "Taken" }),
      ],
      content: () => contentStub(),
      code: "pages.path_taken",
    },
    {
      label: "an immutable template type",
      files: { "pages/about.md": ABOUT_MARKDOWN },
      live: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", templateType: "TEMPLATE_TYPE_ARTICLE" })],
      content: () => contentStub(),
      code: "pages.template_immutable",
    },
    {
      label: "a system page this site does not have",
      files: { "pages/index.md": "---\ntitle: Home\npath: \n---\n\nHello.\n" },
      selector: "/",
      live: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: "About us" })],
      content: () => contentStub(),
      code: "pages.system_page_missing",
    },
  ];

  for (const scenario of cases) {
    await testContext.test(scenario.label, async (caseContext) => {
      const workspace = await fixture(caseContext, {
        ".taproot-site-manifest.json": manifestFixture(scenario.manifest ?? []),
        ...scenario.files,
      });
      const wire = api(pushRoutes({
        live: scenario.live ?? [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: "About us" })],
      }));
      const { invocation } = invoke(workspace, wire, {
        verb: "pages push",
        pagePaths: [scenario.selector ?? "about"],
        content: scenario.content().module,
      });

      await assert.rejects(pagesPush(invocation), (error) => error?.code === scenario.code);
      assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
    });
  }
});

test("two editable sources for one page path refuse the push that would touch that path", async (site) => {
  const workspace = await fixture(site, {
    // The manifest tracks the ProseMirror source; the author added a Markdown
    // one beside it without removing the first. Choosing between them is the
    // guess one source per page exists to refuse.
    ".taproot-site-manifest.json": manifestFixture([
      trackedAboutEntry({ file: "pages/about.pm.json", sourceFormat: "prosemirror" }),
    ]),
    "pages/about.pm.json": paragraphDocument(BODY_MARKER),
    "pages/about.md": ABOUT_MARKDOWN,
    "pages/rates.md": "---\ntitle: Rates\npath: rates\n---\n\nRates.\n",
  });
  const wire = api(aboutLiveRoutes());

  await assert.rejects(
    pagesPush(
      invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
    ),
    (error) => error?.code === "pages.path_conflict" && error?.field === "about",
  );
  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation),
    { code: "pages.path_conflict" },
  );

  // A selection that cannot reach the contested path is not the command that
  // has to resolve it.
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "pages push",
    pagePaths: ["rates"],
    content: contentStub().module,
  });
  const result = await pagesPush(invocation);
  assert.equal(result.pages.created, 1);
  assert.ok(progress.some((line) => line.includes("neither is in this selection")));
});

test("removing the tracked source is what makes a page's format change stick", async (site) => {
  const workspace = await fixture(site, {
    // The other half of the documented transition: the `.pm.json` the manifest
    // records is gone, and a `.md` claims the same path.
    ".taproot-site-manifest.json": manifestFixture([
      trackedAboutEntry({ file: "pages/about.pm.json", sourceFormat: "prosemirror" }),
    ]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const wire = api(aboutLiveRoutes());

  const result = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  );

  assert.equal(result.pages.updated, 1);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const entry = manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID);
  assert.equal(entry.file, "pages/about.md");
  assert.equal(entry.sourceFormat, "markdown");
  // The page's remote body now derives from these exact bytes, and only the
  // local half of that is recorded: what a read hands back is re-projected.
  assert.match(entry.baseline.sourceHash, /^sha256:[0-9a-f]{64}$/u);
  assert.equal(entry.baseline.remoteHash, undefined);
});

test("pages push refuses a manifest whose recorded source format contradicts its file", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry({ sourceFormat: "prosemirror" })]),
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const wire = api(aboutLiveRoutes());

  await assert.rejects(
    pagesPush(
      invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
    ),
    (error) => error?.code === "workspace.manifest_invalid" && /pull/u.test(error.message),
  );
  assert.equal(wire.calls.length, 0);
});

test("a source that declares no page path is reported by a targeted push and refused by a whole one", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": ABOUT_MARKDOWN,
    // No front matter at all: it says nothing about which page it is, so it
    // cannot be the page a selection asked for.
    "pages/orphan.md": "Just a body.\n",
    "pages/unfinished.md": "---\ntitle: Unfinished\nstructuredData:\n---\n\nJust a body.\n",
  });
  const wire = api(aboutLiveRoutes());
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "pages push",
    pagePaths: ["about"],
    content: contentStub().module,
  });

  const result = await pagesPush(invocation);
  assert.equal(result.pages.updated, 1);
  assert.equal(result.pages.unresolved, 2);
  assert.deepEqual(result.pages.unresolvedItems, [
    { file: "pages/orphan.md", code: "pages.front_matter_missing" },
    { file: "pages/unfinished.md", code: "pages.structured_data_inline_json_required" },
  ]);
  assert.ok(progress.some((line) => line.includes("'pages/orphan.md' declares no readable page path")));

  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation),
    (error) => error?.code === "pages.front_matter_missing" && error?.field === "pages/orphan.md",
  );
  const validation = await cliRun(workspace, ["validate"]);
  assert.ok(validation.result.error.problems.some(({ file, code }) => file === "pages/unfinished.md"
    && code === "pages.structured_data_inline_json_required"));
});

test("a targeted push reports the whole-workspace mode when no path narrows it", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });

  const result = await pagesPush(invocation);

  assert.equal(result.pages.selection, "workspace");
  assert.equal(result.pages.selectedPaths, undefined);
  assert.equal(result.pages.discovered, 2);
  assert.equal(result.pages.validated, 2);
  assert.equal(result.pages.unresolved, undefined);
});

test("a selection may name the system 404, which pushes like any tracked page", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      trackedAboutEntry(),
      {
        pageId: NOT_FOUND_PAGE_ID,
        resourceId: resourceIdFor(NOT_FOUND_PAGE_ID),
        path: "404",
        title: "Not found",
        status: "PAGE_STATUS_PUBLISHED",
        templateType: "TEMPLATE_TYPE_FREE_FORM",
        file: "pages/404.pm.json",
        sourceFormat: "prosemirror",
        workspaceMode: "editable",
      },
    ]),
    "pages/404.pm.json": `${JSON.stringify(paragraphDocument("system 404"), undefined, 2)}\n`,
    "pages/about.md": ABOUT_MARKDOWN,
  });
  const wire = api(pushRoutes({
    live: [
      pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: "About us" }),
      pageSummary({ pageId: NOT_FOUND_PAGE_ID, path: "404", title: "Not found" }),
    ],
  }));

  const result = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["404"], content: contentStub().module }).invocation,
  );

  assert.equal(result.pages.updated, 1);
  const patches = wire.matching("PATCH", PAGE_BY_ID);
  assert.deepEqual(patches.map((call) => [call.body.pageId, call.body.path]), [[NOT_FOUND_PAGE_ID, "404"]]);
  assert.match(JSON.stringify(patches[0].body), /system 404/u);
});

test("a selection does not soften the workspace's ownership or containment guards", async (testContext) => {
  await testContext.test("a targeted push refuses a linked walk root", async (site) => {
    const workspace = await plantedWorkspace(site);
    const wire = api(pushRoutes({ live: [] }));
    await assert.rejects(
      pagesPush(
        invoke(workspace, wire, { verb: "pages push", pagePaths: ["escaped"], content: contentStub().module })
          .invocation,
      ),
      (error) => error?.code === "workspace.not_directory" && error?.field === "pages",
    );
    assert.equal(wire.calls.length, 0);
  });

  await testContext.test("a targeted push refuses a manifest bound to another site", async (site) => {
    const foreign = manifestFixture([trackedAboutEntry()]);
    foreign.siteId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": foreign,
      "pages/about.md": ABOUT_MARKDOWN,
    });
    const wire = api(aboutLiveRoutes());
    await assert.rejects(
      pagesPush(
        invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module })
          .invocation,
      ),
      { code: "workspace.manifest_site_mismatch" },
    );
    assert.equal(wire.calls.length, 0);
  });
});

test("a source with a readable path still claims it when a later front-matter entry is bad", async (testContext) => {
  // The general form of the titleless case: a file that says `path: about` is
  // a source for `about` even if the next line is nonsense. Treating every
  // front-matter fault as "declares no path" would drop it from the duplicate
  // pass and let the other `about` source be sent as though it were alone.
  const cases = [
    {
      label: "an unsupported field",
      block: "---\ntitle: A copy\npath: about\nbogus: x\n---\n\nBody.\n",
      code: "pages.front_matter_unknown",
    },
    {
      label: "a malformed line",
      block: "---\ntitle: A copy\npath: about\nnot a pair\n---\n\nBody.\n",
      code: "pages.front_matter_invalid",
    },
    {
      label: "a nested structuredData patch",
      block: "---\ntitle: A copy\nstructuredData:\n  page:\n    keywords: tacos\npath: about\n---\n\nBody.\n",
      code: "pages.structured_data_inline_json_required",
    },
    {
      label: "a duplicated title",
      block: "---\ntitle: A copy\npath: about\ntitle: Again\n---\n\nBody.\n",
      code: "pages.front_matter_duplicate",
    },
  ];

  for (const scenario of cases) {
    await testContext.test(scenario.label, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture([]),
        "pages/about.md": ABOUT_MARKDOWN,
        "pages/about-copy.md": scenario.block,
      });
      const wire = api(aboutLiveRoutes());

      // The second source is visible to the duplicate check even though it is
      // not itself pushable.
      await assert.rejects(
        pagesPush(
          invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module })
            .invocation,
        ),
        (error) => error?.code === "pages.path_conflict" && error?.field === "about",
      );
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
      assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
    });
  }
});

test("a deferred front-matter fault is still raised for the page being sent", async (site) => {
  // Deferring the fault must not swallow it: the file is only excused while
  // nothing intends to send it.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/about.md": "---\ntitle: About us\npath: about\nbogus: x\n---\n\nHello.\n",
  });
  const wire = api(aboutLiveRoutes());

  await assert.rejects(
    pagesPush(
      invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
    ),
    (error) => error?.code === "pages.front_matter_unknown" && error?.field === "bogus",
  );
  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation),
    (error) => error?.code === "pages.front_matter_unknown",
  );
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("a page path declared twice with the same value is still that page's claim", async (site) => {
  // A repeated key is a fault, but not always an ambiguity: the same value
  // written twice says exactly one thing. Discarding it would drop this file
  // out of the duplicate pass and let the other 'about' source be sent as
  // though it were the only one.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/about.md": ABOUT_MARKDOWN,
    "pages/about-copy.md": "---\ntitle: A copy\npath: about\npath: about\n---\n\nBody.\n",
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
});

test("a page path declared twice with different values claims both, and neither can be pushed around", async (site) => {
  // Two different values leave nothing to resolve — but the file is still a
  // candidate source for each of them, so a push that touches either one
  // cannot prove this file is not that page's second source.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/about.md": ABOUT_MARKDOWN,
    "pages/rates.md": "---\ntitle: Rates\npath: rates\n---\n\nRates.\n",
    "pages/about-copy.md": "---\ntitle: A copy\npath: about\npath: elsewhere\n---\n\nBody.\n",
  });
  const wire = api(aboutLiveRoutes());

  for (const selector of ["about", "elsewhere"]) {
    await assert.rejects(
      pagesPush(
        invoke(workspace, wire, { verb: "pages push", pagePaths: [selector], content: contentStub().module })
          .invocation,
      ),
      (error) => error?.code === "pages.front_matter_duplicate" && error?.field === "path",
    );
  }
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);

  // A selection it cannot possibly be still goes through: an ambiguous file
  // narrows what can be proved, it does not block the whole workspace.
  const result = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["rates"], content: contentStub().module }).invocation,
  );
  assert.equal(result.pages.created, 1);
  assert.deepEqual(result.pages.items.map((item) => item.path), ["rates"]);
});

test("a whole-workspace push still refuses an ambiguous page identity outright", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/about-copy.md": "---\ntitle: A copy\npath: about\npath: elsewhere\n---\n\nBody.\n",
  });
  const wire = api(aboutLiveRoutes());

  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation),
    (error) => error?.code === "pages.front_matter_duplicate" && error?.field === "path",
  );
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("pages push refuses a workspace that was never pulled", async (site) => {
  const workspace = await fixture(site, { "pages/about.md": "---\ntitle: About\npath: about\n---\n\nHi.\n" });
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
  await assert.rejects(
    pagesPush(invocation),
    (error) => error?.code === "workspace.manifest_missing" && /pull/u.test(error.message),
  );
  assert.equal(wire.calls.length, 0);
});

test("pages push keeps the seeded system pages update-only with immutable paths", async (testContext) => {
  await testContext.test("a system path with no live page is never created", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      "pages/index.md": "---\ntitle: Home\npath: \"\"\n---\n\nHome.\n",
    });
    const wire = api(pushRoutes({ live: [] }));
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    await assert.rejects(
      pagesPush(invocation),
      (error) => error?.code === "pages.system_page_missing",
    );
    assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  });

  await testContext.test("a system page's path cannot be moved", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([
        {
          pageId: HOME_PAGE_ID,
          path: "",
          title: "Home",
          templateType: "TEMPLATE_TYPE_FREE_FORM",
          file: "pages/index.md",
        },
      ]),
      "pages/index.md": "---\ntitle: Home\npath: welcome\n---\n\nHome.\n",
    });
    const wire = api(pushRoutes());
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    await assert.rejects(
      pagesPush(invocation),
      (error) => error?.code === "pages.system_path_immutable" && error?.field === "pages/index.md",
    );
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  });

  await testContext.test("the 404 page is a system page too", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      "pages/404.md": "---\ntitle: Not found\npath: 404\n---\n\nMissing.\n",
    });
    const wire = api(pushRoutes({ live: [] }));
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    await assert.rejects(pagesPush(invocation), (error) => error?.code === "pages.system_page_missing");
  });
});

test("pages push refuses to change a page's immutable template type", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      {
        pageId: STORY_PAGE_ID,
        path: "story",
        title: "Story",
        templateType: "TEMPLATE_TYPE_ARTICLE",
        file: "pages/story.md",
      },
    ]),
    "pages/story.md": "---\ntitle: Story\npath: story\n---\n\nOnce.\n",
  });
  const wire = api(pushRoutes({
    live: [pageSummary({ pageId: STORY_PAGE_ID, path: "story", templateType: "TEMPLATE_TYPE_ARTICLE" })],
  }));
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
  await assert.rejects(
    pagesPush(invocation),
    (error) => error?.code === "pages.template_immutable" && /TEMPLATE_TYPE_ARTICLE/u.test(error.message),
  );
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("pages push creates an article, a recipe, an album, and a place review with their own templates", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    ".taproot-site-media.json": TYPED_MEDIA_MANIFEST,
    ...Object.fromEntries(Object.entries(TYPED_SOURCES).map(([file, source]) => [
      file,
      source.replace("\n---\n", '\ntags: ["Trails"]\n---\n'),
    ])),
  });
  const wire = api([
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: ARTICLE_TAG_WRITES_ALLOWED },
    ...typedCreateRoutes(),
  ]);
  const result = await pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation);

  assert.equal(result.pages.created, 4);
  assert.equal(wire.matching("GET", TAG_CAPABILITIES_PATH).length, 1);
  const byPath = new Map(wire.matching("POST", PAGES_COLLECTION).map((call) => [call.body.path, call.body]));
  for (const body of byPath.values()) {
    assert.deepEqual(body.authoredTags, { names: ["Trails"] });
    assert.equal(Object.hasOwn(body, "expectedBodyRevision"), false);
    assert.equal(Object.hasOwn(body, "expectedAuthoredTagRevision"), false);
  }
  const article = byPath.get("blog/story");
  assert.equal(article.template.templateType, "TEMPLATE_TYPE_ARTICLE");
  assert.equal(article.template.articleData.body.type, "doc");
  assert.equal(article.displayDate, "2019-02-03");
  assert.equal(article.coverImageId, TYPED_COVER_ID);

  const recipe = byPath.get("recipes/lemon-bars");
  assert.equal(recipe.template.templateType, "TEMPLATE_TYPE_RECIPE");
  assert.equal(recipe.template.recipeData.servings, 16);
  assert.equal(recipe.template.recipeData.ingredientGroups[0].ingredients[0].rawText, "4 eggs");
  assert.equal(recipe.template.recipeData.instructionSections[0].stepBodies.length, 1);
  assert.equal("displayDate" in recipe, false, "an unstated date is left to the first publication");

  const album = byPath.get("albums/trip");
  assert.equal(album.template.templateType, "TEMPLATE_TYPE_ALBUM");
  assert.deepEqual(album.template.albumData.images, [
    { imageId: TYPED_ALBUM_IMAGE_ID, caption: "Sunrise", width: 1200, height: 800 },
  ]);

  const review = byPath.get("reviews/cafe");
  assert.equal(review.template.templateType, "TEMPLATE_TYPE_PLACE_REVIEW");
  assert.equal(review.template.placeReviewData.rating, "PLACE_REVIEW_RATING_WILL_RETURN");
  assert.equal(review.template.placeReviewData.placeId, TYPED_PLACE_ID);

  // The manifest records each page's type and confirmed tag set for the next push.
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  for (const { baseline } of manifest.pages) {
    assert.equal(baseline.authoredTagRevision, NEW_ARTICLE_TAG_REVISION);
    assert.deepEqual(baseline.authoredTagSlugs, ["trails"]);
  }
  assert.deepEqual(
    manifest.pages.map((entry) => [entry.path, entry.templateType]).sort(),
    [
      ["albums/trip", "TEMPLATE_TYPE_ALBUM"],
      ["blog/story", "TEMPLATE_TYPE_ARTICLE"],
      ["recipes/lemon-bars", "TEMPLATE_TYPE_RECIPE"],
      ["reviews/cafe", "TEMPLATE_TYPE_PLACE_REVIEW"],
    ],
  );
  wire.assertQueryContracts();
});

test("validate advises when a new or recorded public place review has no author", async (site) => {
  const fresh = TYPED_SOURCES["pages/cafe.md"];
  const files = wholeWorkspace({ uploaded: true, files: {
    "pages/cafe.md": fresh,
    "pages/tracked.md": fresh.replace("reviews/cafe", "reviews/tracked"),
    "pages/unknown.md": fresh.replace("reviews/cafe", "reviews/unknown"),
    "pages/credited.md": fresh.replace("reviews/cafe", "reviews/credited").replace("title: Cafe", "title: Cafe\nauthor: jane-doe"),
  } });
  const templateType = "TEMPLATE_TYPE_PLACE_REVIEW";
  files[".taproot-site-manifest.json"].pages.push(
    { pageId: STORY_PAGE_ID, file: "pages/tracked.md", title: "Tracked review", path: "reviews/tracked", templateType,
      workspaceMode: "editable", reviewAuthorMissing: true },
    { pageId: NEW_PAGE_ID, file: "pages/old-name.md", title: "Unconfirmed review", path: "reviews/unknown", templateType,
      workspaceMode: "editable" },
  );
  const workspace = await fixture(site, files);
  const result = await runSite(workspace, ["validate"], []);
  assert.equal(result.exitCode, 0, result.stderr);
  const findings = result.result.findings.items.filter((finding) => finding.rule === "seo.place_review_author_missing");

  assert.deepEqual(findings.map(({ file, severity }) => [file, severity]), [
    ["pages/cafe.md", "warning"],
    ["pages/tracked.md", "warning"],
  ]);
});

test("validate and both push modes report recipe steps before any write and preserve the sources", async (site) => {
  const markdownFile = "pages/stew.md";
  const jsonFile = "pages/cake.pm.json";
  const markdown = "---\ntitle: Stew\npath: stew\ntemplate: recipe\n---\n\n## Ingredients\n\n- beans\n\n"
    + "## Instructions\n\n1. Cook.\n\n   > A note.\n\n2. Rest.\n\n   ### A heading\n";
  const json = JSON.stringify({
    template: "recipe",
    data: {
      ingredientGroups: [{ name: "", ingredients: [{ rawText: "flour" }] }],
      instructionSections: [
        { name: "Bake", stepBodies: [{ type: "doc", content: [{ type: "paragraph", attrs: { textAlign: "right" } }] }] },
      ],
    },
  });
  const files = wholeWorkspace({
    uploaded: true,
    files: { [markdownFile]: markdown, [jsonFile]: json },
  });
  files[".taproot-site-manifest.json"].pages.push({ file: jsonFile, title: "Cake", path: "cake", workspaceMode: "editable" });
  const workspace = await fixture(site, files);

  const validate = await cliRun(workspace, ["validate"]);
  const dry = await runSite(workspace, ["pages", "push", "--dry-run"], siteRoutes());
  const push = await runSite(workspace, ["pages", "push"], siteRoutes());
  for (const { exitCode, result, wire } of [validate, dry, push]) {
    assert.equal(exitCode, 1);
    assert.equal(result.error.code, "pages.recipe_step_unsupported");
    assert.deepEqual(result.error.problems.map(({ code, file, line }) => [code, file, line]), [
      ["pages.recipe_step_unsupported", jsonFile, undefined],
      ["pages.recipe_step_unsupported", markdownFile, 15],
      ["pages.recipe_step_unsupported", markdownFile, 19],
    ]);
    if (wire !== undefined) assert.equal(writes(wire).length, 0);
  }
  assert.equal(await readWorkspaceText(workspace, markdownFile), markdown);
  assert.equal(await readWorkspaceText(workspace, jsonFile), json);
});

test("pull writes each authored type as a document, and a pull-edit-push cycle sends only the edit", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-media.json": TYPED_MEDIA_MANIFEST });
  const pages = [
    ["blog/story", "TEMPLATE_TYPE_ARTICLE", ["Trail running", "trail-running"], {
      articleData: {
        body: {
          type: "doc",
          content: [
            ...paragraphDocument("Once upon a time.").content,
            { type: "taprootImage", attrs: { imageId: TYPED_COVER_ID, src: "", urls: [], width: 1600, height: 900, alt: "Cover" } },
          ],
        },
      },
    }],
    ["recipes/lemon-bars", "TEMPLATE_TYPE_RECIPE", ["Citrus desserts", "citrus-desserts"], {
      recipeData: {
        ingredientGroups: [{ ingredients: [{ rawText: "4 eggs" }] }],
        instructionSections: [{ stepBodies: [paragraphDocument("Bake.")] }],
        servings: 16,
      },
    }],
    ["albums/trip", "TEMPLATE_TYPE_ALBUM", ["Day trips", "day-trips"], {
      albumData: {
        images: [{ imageId: TYPED_ALBUM_IMAGE_ID, caption: "Sunrise", width: 1200, height: 800, urls: [{ url: "https://cdn.example/x.webp", minWidth: 640 }] }],
      },
    }],
    ["reviews/cafe", "TEMPLATE_TYPE_PLACE_REVIEW", ["Coffee shops", "coffee-shops"], {
      placeReviewData: {
        placeId: TYPED_PLACE_ID,
        rating: "PLACE_REVIEW_RATING_MIGHT_RETURN",
        body: paragraphDocument("Fine."),
        placeName: "Cafe",
      },
    }],
  ].map(([pagePath, templateType, [name, slug], data], index) => ({
    summary: pageSummary({
      pageId: `6666666${index}-6666-4666-8666-666666666666`,
      path: pagePath,
      title: pagePath,
      templateType,
      ...(pagePath === "blog/story" ? { displayDate: "2019-02-03" } : {}),
    }),
    templateType,
    data,
    tagSnapshot: {
      entries: [{ id: `7777777${index}-7777-4777-8777-777777777777`, name, slug }],
      revision: `v1:${String(index + 1).repeat(64)}`,
    },
  }));
  const detail = (call) => {
    const page = pages.find(({ summary }) => call.pathname.endsWith(`/${summary.pageId}`));
    return {
      pageId: page.summary.pageId,
      status: page.summary.status,
      title: page.summary.title,
      path: page.summary.path,
      displayDate: page.summary.path === "blog/story" ? "2019-02-03" : undefined,
      coverImageId: page.summary.path === "blog/story" ? TYPED_COVER_ID : undefined,
      shareImageId: page.summary.path === "blog/story" ? TYPED_ALBUM_IMAGE_ID : undefined,
      authoredTagSnapshot: page.tagSnapshot,
      template: { templateType: page.templateType, templateVersion: "1.0.0", ...page.data },
    };
  };
  const routes = [
    { method: "GET", pattern: PAGES_LIST, reply: { pages: pages.map(({ summary }) => summary), nextPageToken: "" } },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: ARTICLE_TAG_WRITES_ALLOWED },
    { method: "GET", pattern: PAGE_BY_ID, reply: detail },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
  ];
  const wire = api(routes);
  const pulled = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(pulled.pages.bodies, 4);
  assert.equal(wire.matching("GET", TAG_CAPABILITIES_PATH).length, 0);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.deepEqual(
    manifest.pages.map((entry) => [entry.path, entry.workspaceMode, entry.sourceFormat]),
    pages.map(({ summary }) => [summary.path, "editable", "prosemirror"]),
  );
  for (const { path, file, baseline } of manifest.pages) {
    const { tagSnapshot } = pages.find(({ summary }) => summary.path === path);
    const [{ name, slug }] = tagSnapshot.entries;
    assert.deepEqual((await readWorkspaceJson(workspace, file)).tags, [name]);
    assert.equal(baseline.authoredTagRevision, tagSnapshot.revision);
    assert.deepEqual(baseline.authoredTagSlugs, [slug]);
  }
  const storyFile = manifest.pages[0].file;
  const story = await readWorkspaceJson(workspace, storyFile);
  assert.deepEqual(Object.keys(story), ["template", "displayDate", "coverImageId", "shareImageId", "data", "tags"]);
  assert.equal(story.displayDate, "2019-02-03");
  const albumFile = manifest.pages[2].file;
  assert.deepEqual((await readWorkspaceJson(workspace, albumFile)).data.images, [
    { imageId: TYPED_ALBUM_IMAGE_ID, caption: "Sunrise", width: 1200, height: 800 },
  ]);
  const reviewFile = manifest.pages[3].file;
  assert.equal((await readWorkspaceJson(workspace, reviewFile)).data.rating, "might-return");

  // A second pull over unchanged pages rewrites nothing.
  const before = await Promise.all(manifest.pages.map((entry) => readWorkspaceText(workspace, entry.file)));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.deepEqual(
    await Promise.all(manifest.pages.map((entry) => readWorkspaceText(workspace, entry.file))),
    before,
  );

  // A single body edit sends one page and leaves the pulled tags alone.
  const edited = structuredClone(story);
  edited.data.body.content[0].content[0].text = "Twice upon a time.";
  await writeWorkspaceFile(workspace.workspaceDir, storyFile, Buffer.from(`${JSON.stringify(edited, undefined, 2)}\n`));
  const pushWire = api(routes);
  await pagesPush(invoke(workspace, pushWire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  const sent = new Map(pushWire.matching("PATCH", PAGE_BY_ID).map((call) => [call.body.path, call.body]));
  // Only the edited page is sent; the other three are unchanged since the pull.
  assert.deepEqual([...sent.keys()], ["blog/story"]);
  assert.equal(pushWire.matching("GET", TAG_CAPABILITIES_PATH).length, 0);
  assert.equal(pushWire.matching("GET", PAGE_BY_ID).length, 1);
  assert.equal(sent.get("blog/story").template.articleData.body.content[0].content[0].text, "Twice upon a time.");
  assert.equal(sent.get("blog/story").displayDate, "2019-02-03");
  assert.equal(sent.get("blog/story").coverImageId, TYPED_COVER_ID);
  assert.equal(sent.get("blog/story").shareImageId, TYPED_ALBUM_IMAGE_ID);
  // An empty value clears the share image.
  await writeWorkspaceFile(
    workspace.workspaceDir, storyFile, Buffer.from(`${JSON.stringify({ ...edited, shareImageId: "" }, undefined, 2)}\n`),
  );
  const clearWire = api(routes);
  await pagesPush(invoke(workspace, clearWire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  assert.deepEqual(clearWire.matching("PATCH", PAGE_BY_ID).map((call) => call.body.shareImageId), [""]);
  // Make a content edit to each template. Tag-bearing sources ignore formatting changes.
  const editBodies = [
    (data) => { data.body.content[0].content[0].text = "Three times upon a time."; },
    (data) => { data.instructionSections[0].stepBodies[0].content[0].content[0].text = "Bake until golden."; },
    (data) => { data.images[0].caption = "Sunrise over the lake"; },
    (data) => { data.body.content[0].content[0].text = "The coffee was excellent."; },
  ];
  for (const [index, { file }] of manifest.pages.entries()) {
    const source = await readWorkspaceJson(workspace, file);
    editBodies[index](source.data);
    await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(`${JSON.stringify(source, undefined, 2)}\n`));
  }
  const everyWire = api(routes);
  await pagesPush(invoke(workspace, everyWire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  const every = new Map(everyWire.matching("PATCH", PAGE_BY_ID).map((call) => [call.body.path, call.body]));
  assert.equal(every.size, 4);
  assert.equal(everyWire.matching("GET", TAG_CAPABILITIES_PATH).length, 0);
  assert.equal(everyWire.matching("GET", PAGE_BY_ID).length, 4);
  const saved = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  for (const { summary, templateType, data, tagSnapshot } of pages) {
    const body = every.get(summary.path);
    assert.equal(body.template.templateType, templateType);
    for (const field of ["authoredTags", "expectedAuthoredTagRevision", "expectedBodyRevision"]) {
      assert.equal(Object.hasOwn(body, field), false);
    }
    const { baseline } = saved.pages.find((entry) => entry.pageId === summary.pageId);
    assert.equal(baseline.authoredTagRevision, tagSnapshot.revision);
    assert.deepEqual(baseline.authoredTagSlugs, tagSnapshot.entries.map(({ slug }) => slug));
    const [dataKey] = Object.keys(data);
    // The site's template data reaches the wire with only defaults added and
    // the server-derived delivery URLs left off.
    assert.equal(body.template[dataKey].placeName, undefined);
    assert.equal(JSON.stringify(body.template[dataKey]).includes("cdn.example"), false);
  }
});

test("a display date changed on the site is not overwritten by a stale local copy", async (site) => {
  const workspace = await fixture(site, {});
  const state = { displayDate: "2019-02-03" };
  const summary = () => pageSummary({ pageId: STORY_PAGE_ID, path: "blog/story", title: "Story", templateType: "TEMPLATE_TYPE_ARTICLE", displayDate: state.displayDate, bodyRevision: `v2:${"a".repeat(64)}` });
  const routes = [
    { method: "GET", pattern: PAGES_LIST, reply: () => ({ pages: [summary()], nextPageToken: "" }) },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      // The revision does not move with the date: the server's revision covers
      // the body, title, path, description and cover, but not the date.
      reply: () => ({
        pageId: STORY_PAGE_ID,
        title: "Story",
        path: "blog/story",
        bodyRevision: `v2:${"a".repeat(64)}`,
        displayDate: state.displayDate,
        authoredTagSnapshot: EMPTY_TAG_SNAPSHOT,
        template: { templateType: "TEMPLATE_TYPE_ARTICLE", articleData: { body: paragraphDocument("Once.") } },
      }),
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
  ];
  const wire = api(routes);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].baseline.displayDate, "2019-02-03");

  // Someone changes only the date in the app, and the author edits the body.
  state.displayDate = "2021-05-05";
  const document_ = await readWorkspaceJson(workspace, manifest.pages[0].file);
  document_.data.body.content[0].content[0].text = "Twice.";
  await writeWorkspaceFile(workspace.workspaceDir, manifest.pages[0].file, Buffer.from(`${JSON.stringify(document_)}\n`));
  const pushWire = api(routes);
  await assert.rejects(
    pagesPush(invoke(workspace, pushWire, { verb: "pages push", content: REAL_CONTENT }).invocation),
    (error) => error?.code === "pages.push_conflict" && error.alternatives.join() === "2019-02-03,2021-05-05",
  );
  assert.equal(pushWire.matching("PATCH", PAGE_BY_ID).length, 0);

  // pull reports the same movement as a conflict rather than adopting it over the local edit.
  await assert.rejects(
    pull(invoke(workspace, api(routes), { verb: "pull" }).invocation),
    { code: "pages.pull_conflict" },
  );

  // Once the author takes the site's version, the next push goes through.
  await rm(workspacePath(workspace, manifest.pages[0].file));
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  const adopted = await readWorkspaceJson(workspace, manifest.pages[0].file);
  assert.equal(adopted.displayDate, "2021-05-05");
  // Adopting the site's version left nothing to send.
  const idleWire = api(routes);
  await pagesPush(invoke(workspace, idleWire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  assert.equal(idleWire.matching("PATCH", PAGE_BY_ID).length, 0);
  await touchPulledSources(workspace);
  const settledWire = api(routes);
  await pagesPush(invoke(workspace, settledWire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  assert.equal(settledWire.matching("PATCH", PAGE_BY_ID)[0].body.displayDate, "2021-05-05");
});

test("after a refused pull, a push overrides only the display date that pull showed", async (site) => {
  const workspace = await fixture(site, {});
  const state = { displayDate: "2019-02-03" };
  const routes = [
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: () => ({
        pages: [pageSummary({
          pageId: STORY_PAGE_ID,
          path: "blog/story",
          title: "Story",
          templateType: "TEMPLATE_TYPE_ARTICLE",
          displayDate: state.displayDate,
          bodyRevision: `v2:${"a".repeat(64)}`,
        })],
        nextPageToken: "",
      }),
    },
    {
      method: "GET",
      pattern: PAGE_BY_ID,
      reply: () => ({
        pageId: STORY_PAGE_ID,
        title: "Story",
        path: "blog/story",
        bodyRevision: `v2:${"a".repeat(64)}`,
        displayDate: state.displayDate,
        authoredTagSnapshot: EMPTY_TAG_SNAPSHOT,
        template: { templateType: "TEMPLATE_TYPE_ARTICLE", articleData: { body: paragraphDocument("Once.") } },
      }),
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
  ];
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  const { file } = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  const document_ = await readWorkspaceJson(workspace, file);
  document_.data.body.content[0].content[0].text = "Twice.";
  await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(`${JSON.stringify(document_)}\n`));

  state.displayDate = "2021-05-05";
  await assert.rejects(pull(invoke(workspace, api(routes), { verb: "pull" }).invocation), {
    code: "pages.pull_conflict",
  });

  // The date moved again after the operator was shown 2021-05-05.
  state.displayDate = "2022-06-06";
  await assert.rejects(
    pagesPush(invoke(workspace, api(routes), { verb: "pages push", content: REAL_CONTENT }).invocation),
    { code: "pages.push_conflict" },
  );

  // The date the refusal showed is the site's again: the documented recovery goes through.
  state.displayDate = "2021-05-05";
  const recovery = api(routes);
  await pagesPush(invoke(workspace, recovery, { verb: "pages push", content: REAL_CONTENT }).invocation);
  assert.equal(recovery.matching("PATCH", PAGE_BY_ID)[0].body.displayDate, "2019-02-03");
});

test("a display author set, replaced and cleared by push is recorded from the answer, with no pull between", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/story.md": displayAuthorSource("displayAuthor: jane-doe\n"),
  });
  const state = { created: false, displayAuthor: "" };
  const wire = api(displayAuthorSite(state));
  const push = () => pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  const baseline = async () =>
    (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].baseline.displayAuthor;
  const lastBody = () => wire.matching("PATCH", PAGE_BY_ID).at(-1).body;

  const created = await push();
  assert.equal(wire.matching("POST", PAGES_COLLECTION)[0].body.displayAuthor, "jane-doe");
  assert.equal(await baseline(), "jane-doe");
  // A page credited only through its display author is not reported as authorless.
  assert.equal(created.pages.authorless, undefined);

  // Replaced: the guard compares the site's value with the one the write recorded.
  await writeWorkspaceFile(workspace.workspaceDir, "pages/story.md", Buffer.from(displayAuthorSource("displayAuthor: mary-poe\n")));
  await push();
  assert.equal(lastBody().displayAuthor, "mary-poe");
  assert.equal(await baseline(), "mary-poe");

  // An absent key leaves the site's value alone, and an empty one clears it.
  await writeWorkspaceFile(workspace.workspaceDir, "pages/story.md", Buffer.from(displayAuthorSource("", "Twice.")));
  await push();
  assert.equal("displayAuthor" in lastBody(), false);
  assert.equal(state.displayAuthor, "mary-poe");
  await writeWorkspaceFile(workspace.workspaceDir, "pages/story.md", Buffer.from(displayAuthorSource('displayAuthor: ""\n', "Twice.")));
  await push();
  assert.equal(lastBody().displayAuthor, "");
  assert.equal(await baseline(), "");
});

test("a display author changed on the site is not overwritten by a stale local copy", async (site) => {
  const workspace = await fixture(site, {});
  const state = { displayAuthor: "jane-doe" };
  const routes = displayAuthorSite(state);
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  const { file, baseline } = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.equal(baseline.displayAuthor, "jane-doe");

  // Someone changes only the display author in the app, and the author edits the body.
  state.displayAuthor = "mary-poe";
  const document_ = await readWorkspaceJson(workspace, file);
  document_.data.body.content[0].content[0].text = "Twice.";
  await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(`${JSON.stringify(document_)}\n`));
  const pushWire = api(routes);
  await assert.rejects(
    pagesPush(invoke(workspace, pushWire, { verb: "pages push", content: REAL_CONTENT }).invocation),
    (error) => error?.code === "pages.push_conflict" && error.alternatives.join() === "jane-doe,mary-poe",
  );
  assert.equal(pushWire.matching("PATCH", PAGE_BY_ID).length, 0);
  await assert.rejects(pull(invoke(workspace, api(routes), { verb: "pull" }).invocation), {
    code: "pages.pull_conflict",
  });

  // Taking the site's version refreshes the document and leaves nothing to send.
  await rm(workspacePath(workspace, file));
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  assert.equal((await readWorkspaceJson(workspace, file)).displayAuthor, "mary-poe");
  const idle = api(routes);
  await pagesPush(invoke(workspace, idle, { verb: "pages push", content: REAL_CONTENT }).invocation);
  assert.equal(idle.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("pull records a member-owned page's chosen pen name as its display author", async (site) => {
  const workspace = await fixture(site, {});
  const authorRef = "jane@example.com";
  const displayAuthor = "mary-poe";
  const state = { authorRef, authorDisplayName: "Jane Doe", displayAuthor };

  await pull(invoke(workspace, api(displayAuthorSite(state)), { verb: "pull" }).invocation);

  const [entry] = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages;
  assert.equal(entry.author, authorRef);
  assert.equal(entry.baseline.displayAuthor, displayAuthor);
  assert.equal((await readWorkspaceJson(workspace, entry.file)).displayAuthor, displayAuthor);
});

test("pull refreshes an unedited document and keeps a Markdown source when the display author moved", async (site) => {
  const state = { displayAuthor: "jane-doe" };
  const routes = displayAuthorSite(state);

  const json = await fixture(site, {});
  await pull(invoke(json, api(routes), { verb: "pull" }).invocation);
  const { file } = (await readWorkspaceJson(json, ".taproot-site-manifest.json")).pages[0];
  state.displayAuthor = "mary-poe";
  await pull(invoke(json, api(routes), { verb: "pull" }).invocation);
  assert.equal((await readWorkspaceJson(json, file)).displayAuthor, "mary-poe");

  // A baseline written before displayAuthor existed has not seen the value: no conflict.
  const manifest = await readWorkspaceJson(json, ".taproot-site-manifest.json");
  delete manifest.pages[0].baseline.displayAuthor;
  await writeWorkspaceJson(json.workspaceDir, ".taproot-site-manifest.json", manifest);
  state.displayAuthor = "jane-doe";
  await pull(invoke(json, api(routes), { verb: "pull" }).invocation);
  assert.equal((await readWorkspaceJson(json, file)).displayAuthor, "jane-doe");
  assert.equal(
    (await readWorkspaceJson(json, ".taproot-site-manifest.json")).pages[0].baseline.displayAuthor,
    "jane-doe",
  );

  // Markdown is never rewritten from the site, so a moved value is a conflict to settle.
  const markdownSite = { created: false, displayAuthor: "" };
  const markdownRoutes = displayAuthorSite(markdownSite);
  const markdown = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/story.md": displayAuthorSource("displayAuthor: jane-doe\n"),
  });
  await pagesPush(invoke(markdown, api(markdownRoutes), { verb: "pages push", content: REAL_CONTENT }).invocation);
  markdownSite.displayAuthor = "mary-poe";
  await assert.rejects(pull(invoke(markdown, api(markdownRoutes), { verb: "pull" }).invocation), {
    code: "pages.pull_conflict",
  });
});

test("an unknown display author is refused after one refresh, and offline validate only warns", async (site) => {
  const state = { created: false, displayAuthor: "" };
  const source = displayAuthorSource("displayAuthor: jane-doe\n");
  const authorsFile = { siteId: SITE_ID, authors: [{ handle: "mary-poe", displayName: "Mary Poe" }], members: [] };
  const codesOf = (error) => [error?.code, ...(error?.problems ?? []).map((problem) => problem.code)];

  // Offline: authors.json lacks the handle, which may only be newer than the file.
  const offline = await fixture(site, wholeWorkspace({ uploaded: true, files: { "authors.json": authorsFile, "pages/story.md": source } }));
  const checked = await runSite(offline, ["validate"], []);
  assert.equal(checked.exitCode, 0, checked.stderr);
  assert.deepEqual(checked.result.authorWarnings.items.map(({ code, file }) => [code, file]), [
    ["pages.display_author_unverified", "pages/story.md"],
  ]);

  // Online: the site's own list is asked once and a handle it lacks is refused before any write.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "authors.json": authorsFile,
    "pages/story.md": source,
  });
  const wire = api(displayAuthorSite(state).map((route) =>
    route.pattern === AUTHORS ? authorsRoute({ authors: [], members: [] }) : route));
  const refused = await pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation)
    .then(() => undefined, (error) => error);
  assert.ok(codesOf(refused).includes("pages.display_author_unknown"), codesOf(refused).join());
  assert.equal(wire.matching("GET", AUTHORS).length, 1);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);

  // The server's own refusal of a handle that raced the list gets the same code.
  const racing = api(displayAuthorSite(state).map((route) =>
    route.method === "POST" && route.pattern === PAGES_COLLECTION
      ? { ...route, reply: () => jsonResponse(violation("DisplayAuthorUnknown"), 400) }
      : route));
  await assert.rejects(
    pagesPush(invoke(workspace, racing, { verb: "pages push", content: REAL_CONTENT }).invocation),
    { code: "pages.display_author_unknown" },
  );
});

test("a place review with a display author raises no missing-reviewer warning offline", async (site) => {
  const fresh = TYPED_SOURCES["pages/cafe.md"];
  const files = wholeWorkspace({ uploaded: true, files: {
    "pages/cafe.md": fresh,
    "pages/pen-name.md": fresh.replace("reviews/cafe", "reviews/pen-name").replace("title: Cafe", "title: Cafe\ndisplayAuthor: jane-doe"),
    "pages/tracked.md": fresh.replace("reviews/cafe", "reviews/tracked").replace("title: Cafe", "title: Cafe\ndisplayAuthor: jane-doe"),
    "pages/cleared.md": fresh.replace("reviews/cafe", "reviews/cleared").replace("title: Cafe", 'title: Cafe\ndisplayAuthor: ""'),
  } });
  const templateType = "TEMPLATE_TYPE_PLACE_REVIEW";
  files[".taproot-site-manifest.json"].pages.push(
    { pageId: STORY_PAGE_ID, file: "pages/tracked.md", title: "Tracked", path: "reviews/tracked", templateType,
      workspaceMode: "editable", reviewAuthorMissing: true },
    // The site credits this review through its display author, which the edit is clearing. Offline the
    // manifest's flag stands; the next online run sees who the page credits and warns.
    { pageId: NEW_PAGE_ID, file: "pages/cleared.md", title: "Cleared", path: "reviews/cleared", templateType,
      workspaceMode: "editable", reviewAuthorMissing: false, baseline: { displayAuthor: "jane-doe" } },
  );
  const workspace = await fixture(site, files);
  const result = await runSite(workspace, ["validate"], []);
  assert.equal(result.exitCode, 0, result.stderr);
  const findings = result.result.findings.items.filter((finding) => finding.rule === "seo.place_review_author_missing");

  assert.deepEqual(findings.map(({ file }) => file), ["pages/cafe.md"]);
});

test("articleEnd Markdown can opt out and clear by omission, naming the revision it saw", async (site) => {
  const input = "pages/story.md";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    [input]: displayAuthorSource("articleEnd: false\n"),
  });
  const state = { created: false, suppressed: false, mark: "a" };
  const wire = api(articleEndSite(state));
  const push = () => pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation);
  const baseline = async () => (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].baseline;

  await push();
  const [created] = wire.matching("POST", PAGES_COLLECTION);
  assert.equal(created.body.suppressArticleEnd, true);
  assert.equal(Object.hasOwn(created.body, "articleEnd"), false);
  assert.equal((await baseline()).articleEnd, false);

  await writeWorkspaceFile(workspace.workspaceDir, input, Buffer.from(displayAuthorSource("")));
  await push();
  const [updated] = wire.matching("PATCH", PAGE_BY_ID);
  assert.equal(updated.body.suppressArticleEnd, false);
  assert.equal(updated.body.expectedBodyRevision, articleEndRevision("b"));
  assert.equal(Object.hasOwn(updated.body, "authoredTags"), false);
  assert.equal((await baseline()).articleEnd, true);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
});

test("articleEnd ProseMirror pulls the saved preference and refuses a legacy baseline toggle", async (site) => {
  const workspace = await fixture(site, {});
  const state = { created: true, suppressed: true, mark: "a" };
  const wire = api(articleEndSite(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const { file, baseline } = manifest.pages[0];
  const document = await readWorkspaceJson(workspace, file);
  assert.equal(document.articleEnd, false);
  assert.equal(baseline.articleEnd, false);
  delete document.articleEnd;
  delete baseline.articleEnd;
  await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(JSON.stringify(document)));
  await writeWorkspaceFile(workspace.workspaceDir, ".taproot-site-manifest.json", Buffer.from(JSON.stringify(manifest)));

  for (const dryRun of [false, true]) {
    const error = await pagesPush(invoke(workspace, wire, { verb: "pages push", dryRun, content: REAL_CONTENT }).invocation)
      .then(() => undefined, (caught) => caught);
    assert.equal(error?.code, "pages.push_conflict");
  }
  assert.deepEqual(wire.matching("PATCH", PAGE_BY_ID), []);

  baseline.articleEnd = false;
  await writeWorkspaceFile(workspace.workspaceDir, ".taproot-site-manifest.json", Buffer.from(JSON.stringify(manifest)));
  state.staleWrite = true;
  const lateRefusal = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(lateRefusal.result.error?.code, "pages.push_conflict", lateRefusal.stderr);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID)[0].body.expectedBodyRevision, articleEndRevision("a"));
});

test("articleEnd creates are refused before a write on an unsupported site, and gRPC refusals pass through", async (site) => {
  for (const [createRefusal, code, status] of [
    [undefined, "pages.article_end_unsupported"],
    [jsonResponse({ code: 5 }, 404), "api.request_rejected", "grpc:5"],
    [jsonResponse({ code: 12 }, 501), "api.request_rejected", "grpc:12"],
  ]) {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      "pages/story.md": displayAuthorSource("articleEnd: false\n"),
    });
    const wire = api(articleEndSite({ created: false, suppressed: false, mark: "a",
      legacy: createRefusal === undefined, createRefusal }));
    const refused = await cliRun(workspace, ["pages", "push"], wire);
    assert.equal(refused.result.error?.code, code, refused.stderr);
    assert.equal(refused.result.error?.status, status, refused.stderr);
    assert.equal(wire.matching("POST", PAGES_COLLECTION).length, createRefusal === undefined ? 0 : 1);
  }
});

test("articleEnd capability is required before plan or apply can write", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ files: {
    "pages/story.md": displayAuthorSource("articleEnd: false\n"),
  } }));
  const state = { created: false, suppressed: false, mark: "a", withHome: true };
  const wire = api([...articleEndSite(state), ...siteRoutes()]);
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.ready, true, planned.stderr);

  state.legacy = true;
  const dryRun = await cliRun(workspace, ["pages", "push", "blog/story", "--dry-run"], wire);
  assert.equal(dryRun.result.error?.code, "pages.article_end_unsupported", dryRun.stderr);
  const blocked = await cliRun(workspace, ["plan"], wire);
  assert.equal(blocked.result.ready, false);
  assert.ok(blocked.result.problems.some((problem) => problem.code === "pages.article_end_unsupported"));
  const replay = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(replay.result.error?.code, "apply.plan_stale", replay.stderr);
  assert.deepEqual(writes(wire), []);
});

test("articleEnd updates pass a gRPC refusal through and are not sent again", async (site) => {
  const { workspace, wire, state } = await pulledArticleEndEdit(site);
  state.updateRefusal = jsonResponse({ code: 5 }, 404);
  const refused = await cliRun(workspace, ["pages", "push", "blog/story"], wire);
  assert.equal(refused.result.error?.code, "api.request_rejected", refused.stderr);
  assert.equal(refused.result.error?.status, "grpc:5", refused.stderr);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
});

test("articleEnd change from another writer blocks dry-run, plan and apply before a write", async (site) => {
  const { workspace, wire, state, file } = await pulledArticleEndEdit(site);
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.ready, true, planned.stderr);
  assert.equal(planned.result.steps.find((step) => step.step === "pages push").update, 1);

  state.suppressed = true;
  state.mark = "b";
  const dryRun = await cliRun(workspace, ["pages", "push", "blog/story", "--dry-run"], wire);
  assert.equal(dryRun.result.error?.code, "pages.push_conflict", dryRun.stderr);
  assert.equal(dryRun.result.error?.field, file);

  const blocked = await cliRun(workspace, ["plan"], wire);
  const isPageConflict = (problem) => problem.file === file && problem.code === "pages.push_conflict";
  assert.equal(blocked.result.ready, false, blocked.stderr);
  assert.ok(blocked.result.problems.some(isPageConflict), blocked.stderr);

  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.result.error?.code, "apply.plan_stale", applied.stderr);
  assert.ok(applied.result.error?.problems?.some(isPageConflict), applied.stderr);
  assert.deepEqual(writes(wire), []);
});

test("articleEnd plan and apply send the pulled revision with the update", async (site) => {
  const { workspace, wire } = await pulledArticleEndEdit(site);
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.ready, true, planned.stderr);
  assert.deepEqual(writes(wire), []);
  const capabilitiesBeforeApply = wire.matching("GET", TAG_CAPABILITIES_PATH).length;

  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.exitCode, 0, applied.stderr);
  const updates = wire.matching("PATCH", PAGE_BY_ID);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].body.pageId, STORY_PAGE_ID);
  assert.equal(updates[0].body.suppressArticleEnd, true);
  assert.equal(updates[0].body.expectedBodyRevision, articleEndRevision("a"));
  assert.equal(wire.matching("GET", TAG_CAPABILITIES_PATH).length, capabilitiesBeforeApply + 1);
});

test("articleEnd ordinary PATCH does not adopt a concurrent opt-out as the source baseline", async (site) => {
  const workspace = await fixture(site, {});
  const state = { created: true, suppressed: false, mark: "a", concurrentOptOut: true };
  const wire = api(articleEndSite(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const manifest = () => readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const { file } = (await manifest()).pages[0];
  const document = await readWorkspaceJson(workspace, file);
  document.data.body = paragraphDocument("A body edit.");
  await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(JSON.stringify(document)));
  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 0, pushed.stderr);
  assert.equal(Object.hasOwn(wire.matching("PATCH", PAGE_BY_ID)[0].body, "suppressArticleEnd"), false);
  assert.equal((await manifest()).pages[0].baseline.articleEnd, true);
  assert.equal((await manifest()).pages[0].baseline.revision, articleEndRevision("a"));
  const followUp = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(followUp.result.error?.code, "pages.push_conflict", followUp.stderr);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
});

test("articleEnd Markdown pull preserves the source and records the observed remote choice", async (site) => {
  const input = "pages/story.md";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    [input]: displayAuthorSource("articleEnd: false\n"),
  });
  const state = { created: false, suppressed: false, mark: "a" };
  const wire = api(articleEndSite(state));
  const created = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(created.exitCode, 0, created.stderr);
  state.suppressed = false;
  state.mark = "c";
  const refreshed = await cliRun(workspace, ["pull"], wire);
  assert.equal(refreshed.result.error?.code, "pages.pull_conflict", refreshed.stderr);
  assert.equal(await readWorkspaceText(workspace, input), displayAuthorSource("articleEnd: false\n"));
  const observed = await readWorkspaceJson(workspace, internalPageObservedRevisionFile(STORY_PAGE_ID));
  assert.equal(observed.articleEnd, true);
  assert.equal(observed.revision, articleEndRevision("c"));
});

test("articleEnd refuses non-booleans and free-form source in push and validate", async (site) => {
  for (const [file, source] of [
    ["pages/story.md", displayAuthorSource("articleEnd: maybe\n")],
    ["pages/story.md", displayAuthorSource('articleEnd: "false"\n')],
    ["pages/story.md", displayAuthorSource("articleEnd: 'false'\n")],
    ["pages/story.md", "---\ntitle: Story\npath: blog/story\narticleEnd: false\n---\n\nOnce.\n"],
    ["pages/index.pm.json", { ...paragraphDocument("A home page."), articleEnd: false }],
  ]) {
    const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files: { [file]: source } }));
    const wire = api(siteRoutes());
    const refused = await cliRun(workspace, ["validate"]);
    const validation = [refused.result.error, ...(refused.result.error?.problems ?? [])];
    assert.ok(validation.some((finding) => finding?.code === "pages.article_end_invalid"), refused.stderr);
    const dryRun = await cliRun(workspace, ["pages", "push", "--dry-run"], wire);
    const push = [dryRun.result.error, ...(dryRun.result.error?.problems ?? [])];
    assert.ok(push.some((finding) => finding?.code === "pages.article_end_invalid"), dryRun.stderr);
    assert.deepEqual(writes(wire), []);
  }
});

test("articleEnd first pull of a known revision preserves a conflicting legacy Markdown source", async (site) => {
  const input = "pages/story.md";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    [input]: displayAuthorSource("articleEnd: false\n"),
  });
  const state = { created: false, suppressed: false, mark: "a" };
  const wire = api(articleEndSite(state));
  const created = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(created.exitCode, 0, created.stderr);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  delete manifest.pages[0].baseline.articleEnd;
  await writeWorkspaceFile(workspace.workspaceDir, ".taproot-site-manifest.json", Buffer.from(JSON.stringify(manifest)));
  await writeWorkspaceFile(workspace.workspaceDir, input, Buffer.from(displayAuthorSource("")));

  const pulled = await cliRun(workspace, ["pull"], wire);
  assert.equal(pulled.result.error?.code, "pages.pull_conflict", pulled.stderr);
  const observed = await readWorkspaceJson(workspace, internalPageObservedRevisionFile(STORY_PAGE_ID));
  assert.equal(observed.revision, articleEndRevision("b"));
  assert.equal(observed.articleEnd, false);
  assert.equal(await readWorkspaceText(workspace, input), displayAuthorSource(""));
  assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].baseline.articleEnd, undefined);
});

test("articleEnd first pull of a known revision preserves an edited legacy ProseMirror source", async (site) => {
  const workspace = await fixture(site, {});
  const state = { created: true, suppressed: true, mark: "a", legacy: true };
  const wire = api(articleEndSite(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const { file, baseline } = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.equal(baseline.articleEnd, undefined);
  const document = await readWorkspaceJson(workspace, file);
  assert.equal(document.articleEnd, undefined);
  document.data.body = paragraphDocument("An unrelated local edit.");
  await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(JSON.stringify(document)));
  state.legacy = false;

  const pulled = await cliRun(workspace, ["pull"], wire);
  assert.equal(pulled.result.error?.code, "pages.pull_conflict", pulled.stderr);
  assert.deepEqual(await readWorkspaceJson(workspace, file), document);
  const observed = await readWorkspaceJson(workspace, internalPageObservedRevisionFile(STORY_PAGE_ID));
  assert.equal(observed.revision, articleEndRevision("a"));
  assert.equal(observed.articleEnd, false);
});

test("articleEnd true agrees with omission on older servers while clear of a known opt-out is fenced", async (site) => {
  const input = "pages/story.md";
  for (const configured of [false, true]) {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      [input]: displayAuthorSource(`articleEnd: ${configured ? "false" : "true"}\n`),
    });
    const state = { created: false, suppressed: false, mark: "a", legacy: !configured };
    const wire = api(articleEndSite(state));
    const created = await cliRun(workspace, ["pages", "push"], wire);
    assert.equal(created.exitCode, 0, created.stderr);
    state.legacy = true;
    await writeWorkspaceFile(workspace.workspaceDir, input, Buffer.from(displayAuthorSource("", "A new body.")));
    const update = await cliRun(workspace, ["pages", "push"], wire);
    if (configured) {
      assert.equal(update.result.error?.code, "pages.article_end_unsupported", update.stderr);
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
    } else {
      assert.equal(update.exitCode, 0, update.stderr);
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
      assert.equal(Object.hasOwn(wire.matching("PATCH", PAGE_BY_ID)[0].body, "suppressArticleEnd"), false);
    }
  }
});

test("a bare displayAuthor line is refused, so an unfinished field cannot clear a pen name", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/story.md": displayAuthorSource("displayAuthor:\n"),
  });
  const wire = api(displayAuthorSite({ created: false }));
  const refused = await pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation)
    .then(() => undefined, (error) => error);
  const codes = [refused?.code, ...(refused?.problems ?? []).map((problem) => problem.code)];
  assert.ok(codes.includes("pages.display_author_invalid"), codes.join());
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("a node the API refuses in an album introduction stops the whole push before any send", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      { pageId: NEW_PAGE_ID, path: "albums/trip", title: "Trip", templateType: "TEMPLATE_TYPE_ALBUM", file: "pages/trip.pm.json" },
    ]),
    "pages/story.md": "---\ntitle: Story\npath: blog/story\ntemplate: article\n---\n\nOnce.\n",
    "pages/trip.pm.json": {
      template: "album",
      data: {
        introductionBody: {
          type: "doc",
          content: [{ type: "section", attrs: {}, content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] }],
        },
        images: [{ imageId: TYPED_ALBUM_IMAGE_ID, caption: "", width: 1, height: 1 }],
      },
    },
  });
  const wire = api(typedCreateRoutes([pageSummary({ pageId: NEW_PAGE_ID, path: "albums/trip", templateType: "TEMPLATE_TYPE_ALBUM" })]));
  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation),
    { code: "pages.node_unsupported_for_template" },
  );
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length + wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("a whole-workspace push sends only the pages whose source changed since the last pull or push", async (site) => {
  const workspace = await fixture(site);
  const summaries = [
    pageSummary({ pageId: HOME_PAGE_ID, path: undefined, title: "Home" }),
    pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }),
    pageSummary({ pageId: STORY_PAGE_ID, path: "story", title: "Story" }),
  ];
  const routes = [
    { method: "GET", pattern: PAGES_LIST, reply: { pages: summaries, nextPageToken: "" } },
    { method: "GET", pattern: PAGE_BY_ID, reply: (call) => freeFormPageDetail(call.pathname.split("/").pop(), BODY_MARKER) },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(call.body.pageId, call.body.path) },
  ];
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  const push = async () => {
    const wire = api(routes);
    const result = await pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation);
    return { result, patched: wire.matching("PATCH", PAGE_BY_ID).map((call) => call.body.pageId) };
  };

  // Nothing edited since the pull: nothing is sent, so approved pages stay approved.
  const idle = await push();
  assert.deepEqual(idle.patched, []);
  assert.equal(idle.result.pages.unchanged, 3);
  assert.equal(idle.result.pages.updated, 0);

  // One page edited: exactly that page is sent.
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const aboutFile = manifest.pages.find((entry) => entry.pageId === ABOUT_PAGE_ID).file;
  const edited = await readWorkspaceJson(workspace, aboutFile);
  edited.content[0].content[0].text = "Edited";
  await writeWorkspaceFile(workspace.workspaceDir, aboutFile, Buffer.from(`${JSON.stringify(edited, undefined, 2)}\n`));
  const one = await push();
  assert.deepEqual(one.patched, [ABOUT_PAGE_ID]);
  assert.equal(one.result.pages.unchanged, 2);

  // The push recorded what it sent, so repeating it sends nothing.
  assert.deepEqual((await push()).patched, []);

  // A manifest-only edit (a .pm.json takes its description from the manifest) is a change.
  const current = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  current.pages.find((entry) => entry.pageId === STORY_PAGE_ID).description = "A new description";
  await writeWorkspaceFile(workspace.workspaceDir, ".taproot-site-manifest.json", Buffer.from(`${JSON.stringify(current)}\n`));
  assert.deepEqual((await push()).patched, [STORY_PAGE_ID]);
});

test("an unchanged Markdown page is skipped, and everything that changes what would be sent brings it back", async (site) => {
  const media = (imageId) => ({
    mediaManifestVersion: 2,
    siteId: SITE_ID,
    media: { "media/hero.png": { imageId, width: 10, height: 10, alt: "Hero", src: "", urls: [] } },
  });
  const markdown = "---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\n![Hero](media/hero.png)\n\nHello.\n";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    ".taproot-site-media.json": media(IMAGE_ID),
    "pages/about.md": markdown,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const routes = trackedRoutes(state);
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  const push = async () => {
    const wire = api(routes);
    const result = await pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation);
    return { result, patches: wire.matching("PATCH", PAGE_BY_ID).length };
  };
  assert.equal((await push()).patches, 1, "the first push after a pull of a Markdown source sends it");
  // A later pull keeps the recorded key, so the next push still has nothing to send.
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  const idle = await push();
  assert.equal(idle.patches, 0);
  assert.equal(idle.result.pages.unchanged, 1);
  assert.equal(idle.result.nextStep, undefined);
  // A targeted push of an unchanged page sends nothing either.
  const targeted = api(routes);
  await pagesPush(invoke(workspace, targeted, { verb: "pages push", pagePaths: ["about"], content: REAL_CONTENT }).invocation);
  assert.equal(targeted.matching("PATCH", PAGE_BY_ID).length, 0);

  // Re-uploading the image changes the manifest, not the file, and changes what is sent.
  await writeWorkspaceFile(workspace.workspaceDir, ".taproot-site-media.json", Buffer.from(`${JSON.stringify(media("66666666-6666-4666-8666-666666666667"))}\n`));
  assert.equal((await push()).patches, 1);
  assert.equal((await push()).patches, 0);

  // A front-matter edit is a change.
  await writeWorkspaceFile(workspace.workspaceDir, "pages/about.md", Buffer.from(markdown.replace("Who we are", "Who we really are")));
  assert.equal((await push()).patches, 1);

  // A conflict the operator was shown lets the source be reasserted even though it is unchanged.
  const { revision } = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].baseline;
  await writeWorkspaceFile(
    workspace.workspaceDir,
    internalPageObservedRevisionFile(ABOUT_PAGE_ID),
    Buffer.from(JSON.stringify({ pageId: ABOUT_PAGE_ID, revision })),
  );
  assert.equal((await push()).patches, 1);

  // Moving the source to another file re-registers it in the manifest, even with identical bytes.
  await rm(workspacePath(workspace, "pages/about.md"));
  await writeWorkspaceFile(workspace.workspaceDir, "pages/company.md", Buffer.from(markdown.replace("Who we are", "Who we really are")));
  assert.equal((await push()).patches, 1);
  assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].file, "pages/company.md");
});

test("a failed send leaves its page unrecorded, so the retry sends it and skips the one that succeeded", async (site) => {
  const workspace = await fixture(site);
  const summaries = [
    pageSummary({ pageId: HOME_PAGE_ID, path: undefined, title: "Home" }),
    pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }),
  ];
  let failHome = true;
  const routes = [
    { method: "GET", pattern: PAGES_LIST, reply: { pages: summaries, nextPageToken: "" } },
    { method: "GET", pattern: PAGE_BY_ID, reply: (call) => freeFormPageDetail(call.pathname.split("/").pop(), BODY_MARKER) },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    {
      method: "PATCH",
      pattern: PAGE_BY_ID,
      reply: (call) => (failHome && call.body.pageId === HOME_PAGE_ID
        ? jsonResponse({ code: 3, message: "invalid" }, 400)
        : draftSummary(call.body.pageId, call.body.path)),
    },
  ];
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  await touchPulledSources(workspace);
  await assert.rejects(pagesPush(invoke(workspace, api(routes), { verb: "pages push", content: REAL_CONTENT }).invocation));
  failHome = false;
  const retry = api(routes);
  await pagesPush(invoke(workspace, retry, { verb: "pages push", content: REAL_CONTENT }).invocation);
  assert.deepEqual(retry.matching("PATCH", PAGE_BY_ID).map((call) => call.body.pageId), [HOME_PAGE_ID]);
});

test("pages push refuses to send a typed source at a page that has another template", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    ".taproot-site-media.json": TYPED_MEDIA_MANIFEST,
    "pages/story.md": TYPED_SOURCES["pages/story.md"],
  });
  const wire = api([
    ...typedCreateRoutes([
      pageSummary({ pageId: STORY_PAGE_ID, path: "blog/story", templateType: "TEMPLATE_TYPE_FREE_FORM" }),
    ]),
  ]);
  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation),
    (error) => error?.code === "pages.template_immutable" && /article source/u.test(error.message),
  );
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("a typed source that fails validation sends nothing, even beside pages that are valid", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    ".taproot-site-media.json": TYPED_MEDIA_MANIFEST,
    "pages/story.md": TYPED_SOURCES["pages/story.md"],
    "pages/trip.md": "---\ntitle: The trip\npath: albums/trip\ntemplate: album\n---\n\n## Images\n\n![Gone](media/missing.jpg)\n",
  });
  const wire = api(typedCreateRoutes());
  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation),
    { code: "media.unresolved_reference" },
  );
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("pages push sends nothing when any document fails validation", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  const wire = api(pushRoutes());
  const content = contentStub({
    errors: (document_, index) => (index === 2
      ? [{ path: "doc.content[0]", code: "node.unsupported", message: "table is not in the accepted vocabulary." }]
      : []),
  });
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: content.module });
  await assert.rejects(
    pagesPush(invocation),
    (error) => error?.code === "pages.document_invalid" && /doc\.content\[0\]/u.test(error.field),
  );
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("pages push refuses an explicit section context outside the staged theme intersection before mutation", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{
      pageId: HOME_PAGE_ID,
      resourceId: resourceIdFor(HOME_PAGE_ID),
      path: "",
      title: "Home",
      description: "",
      status: "PAGE_STATUS_PUBLISHED",
      templateType: "TEMPLATE_TYPE_FREE_FORM",
      file: "pages/index.pm.json",
    }]),
    "pages/index.pm.json": {
      type: "doc",
      content: [{
        type: "section",
        attrs: { context: "missing", contentPadding: "standard", surface: "none" },
        content: [{ type: "paragraph", content: [{ type: "text", text: "Band" }] }],
      }],
    },
    "settings/taproot-styles.json": settingsDocument("SETTING_TYPE_TAPROOT_STYLES", {
      lightTheme: { contexts: { zebra: {}, alpha: {}, lightOnly: {} } },
      darkTheme: { contexts: { alpha: {}, zebra: {}, darkOnly: {} } },
    }),
  });
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
  await assert.rejects(pagesPush(invocation), (error) => {
    assert.equal(error?.code, "content.section_context_unknown");
    assert.match(error.message, /'missing'/u);
    assert.match(error.message, /alpha, zebra/u);
    return true;
  });
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("pages push refuses a call to action context outside the staged theme intersection before mutation", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{
      pageId: HOME_PAGE_ID,
      resourceId: resourceIdFor(HOME_PAGE_ID),
      path: "",
      title: "Home",
      description: "",
      status: "PAGE_STATUS_PUBLISHED",
      templateType: "TEMPLATE_TYPE_FREE_FORM",
      file: "pages/index.pm.json",
    }]),
    "pages/index.pm.json": {
      type: "doc",
      content: [{
        type: "componentBlock",
        attrs: { componentType: "cta", componentData: JSON.stringify({ heading: "Go", context: "lightOnly" }) },
      }],
    },
    "settings/taproot-styles.json": settingsDocument("SETTING_TYPE_TAPROOT_STYLES", {
      lightTheme: { contexts: { zebra: {}, lightOnly: {} } },
      darkTheme: { contexts: { zebra: {}, darkOnly: {} } },
    }),
  });
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
  await assert.rejects(pagesPush(invocation), (error) => {
    assert.equal(error?.code, "content.section_context_unknown");
    assert.match(error.message, /'lightOnly'/u);
    return true;
  });
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("pages push does not require a styles snapshot for root-only content", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  assert.equal(await workspaceHas(workspace, "settings/taproot-styles.json"), false);
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });

  await pagesPush(invocation);

  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
});

test("pages push requires the staged styles snapshot when a section names a context", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{
      pageId: HOME_PAGE_ID,
      resourceId: resourceIdFor(HOME_PAGE_ID),
      path: "",
      title: "Home",
      description: "",
      status: "PAGE_STATUS_PUBLISHED",
      templateType: "TEMPLATE_TYPE_FREE_FORM",
      file: "pages/index.pm.json",
    }]),
    "pages/index.pm.json": {
      type: "doc",
      content: [{
        type: "section",
        attrs: { context: "inverted", contentPadding: "standard", surface: "none" },
        content: [{ type: "paragraph", content: [{ type: "text", text: "Band" }] }],
      }],
    },
  });
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });

  await assert.rejects(
    pagesPush(invocation),
    (error) => error?.code === "workspace.file_missing" && error?.field === "settings/taproot-styles.json",
  );
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("a retired rawHtml node keeps a stable human and JSON refusal before any page mutation", async (site) => {
  const file = "pages/about.pm.json";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{
      pageId: ABOUT_PAGE_ID,
      resourceId: resourceIdFor(ABOUT_PAGE_ID),
      path: "about",
      title: "About",
      description: "",
      status: "PAGE_STATUS_DRAFT",
      templateType: "TEMPLATE_TYPE_FREE_FORM",
      file,
    }]),
    [file]: {
      type: "doc",
      content: [{ type: "rawHtml", attrs: { html: "<aside>Agent-authored markup</aside>" } }],
    },
  });
  const wire = api(pushRoutes({ live: [draftSummary(ABOUT_PAGE_ID, "about")] }));
  let stdout = "";
  let stderr = "";

  const exitCode = await runCli({
    arguments_: ["--config", workspace.configPath, "pages", "push"],
    environment: { TAPROOT_SITE_KEY: TOKEN, XDG_CONFIG_HOME: site.configHome },
    cwd: workspace.project,
    stdout: { write: (chunk) => (stdout += chunk) },
    stderr: { write: (chunk) => (stderr += chunk) },
    handlers: {
      ...VERB_HANDLERS,
      "pages push": (invocation) => pagesPush({ ...invocation, content: REAL_CONTENT }),
    },
    fetch: wire.fetch,
  });

  assert.equal(exitCode, 1);
  // The page's every finding travels with the refusal (TR01002): the retired
  // node, and the empty body its removal would leave.
  const { problems, ...error } = JSON.parse(stdout).error;
  assert.deepEqual(error, {
    code: "content.raw_html_forbidden",
    field: `${file}:/content/0`,
    problemCount: 2,
  });
  assert.deepEqual(problems.map((problem) => [problem.code, problem.field]), [
    ["content.raw_html_forbidden", `${file}:/content/0`],
    ["content.empty_document", `${file}:doc`],
  ]);
  assert.match(stderr, /taproot-site failed \[content\.raw_html_forbidden\]/u);
  assert.match(stderr, new RegExp(`${file}:/content/0`, "u"));
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("pages push resolves media through the workspace media manifest", async (testContext) => {
  await testContext.test("a known reference becomes an image node the rewriter can fill", async (site) => {
    const workspace = await fixture(site, {
      ...PUSH_WORKSPACE,
      ".taproot-site-media.json": {
        mediaManifestVersion: 2,
        siteId: SITE_ID,
        media: { "media/hero.png": { imageId: IMAGE_ID, width: 1200, height: 800, alt: "Hero" } },
      },
    });
    const wire = api(pushRoutes());
    const resolved = [];
    const content = contentStub({
      onConvert: async (options) => {
        resolved.push(await options.resolveImage("./media/hero.png"));
      },
    });
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: content.module });
    await pagesPush(invocation);
    assert.deepEqual(resolved, [{ imageId: IMAGE_ID, src: "", urls: [], width: 1200, height: 800, alt: "Hero" }]);
  });

  await testContext.test("an unknown reference refuses with the reference named", async (site) => {
    const workspace = await fixture(site, PUSH_WORKSPACE);
    const wire = api(pushRoutes());
    const content = contentStub({
      onConvert: async (options) => {
        await options.resolveImage("media/missing.png");
      },
    });
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: content.module });
    await assert.rejects(
      pagesPush(invocation),
      (error) => error?.code === "media.unresolved_reference" && error?.field === "media/missing.png",
    );
  });
});

test("pages push refuses a page file whose name this package cannot carry", async (testContext) => {
  // The alternative is the silent narrowing this CLI exists to prevent: a page
  // someone wrote, in the right directory with the right extension, quietly
  // left out of a push that then reports success.
  for (const name of ["Hero Draft.md", "_draft.md", "café.md"]) {
    await testContext.test(name, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture([]),
        [`pages/${name}`]: "---\ntitle: Draft\npath: draft\n---\n\nHi.\n",
      });
      const wire = api(pushRoutes({ live: [] }));
      const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
      await assert.rejects(
        pagesPush(invocation),
        (error) => error?.code === "workspace.name_unsupported" && error?.field === `pages/${name}`,
      );
      assert.equal(wire.calls.length, 0);
    });
  }

  // The other side of the boundary, pinned so it stays deliberate: a dot-entry
  // and a non-conforming *directory* are still passed over without a word.
  await testContext.test("dot-files and non-conforming directories are still skipped silently", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      "pages/.hidden.md": "---\ntitle: Hidden\npath: hidden\n---\n\nHi.\n",
      "pages/Old Drafts/kept.md": "---\ntitle: Kept\npath: kept\n---\n\nHi.\n",
      "pages/real.md": "---\ntitle: Real\npath: real\n---\n\nHi.\n",
    });
    const wire = api(pushRoutes({ live: [] }));
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    const result = await pagesPush(invocation);
    assert.deepEqual(result.pages.items.map((item) => item.file), ["pages/real.md"]);
  });
});

test("pages push refuses a path the server's grammar rejects, in phase one", async (testContext) => {
  // `Validations.ValidatePagePath` requires every segment to match
  // \A[A-Za-z0-9][A-Za-z0-9._-]*\z. Discovering that server-side would break
  // the two-phase promise: the refusal would land mid-phase-two, after earlier
  // pages had already been created.
  for (const pagePath of ["Hello World", "news/Hello World", "-leading-hyphen", "news//gap"]) {
    await testContext.test(JSON.stringify(pagePath), async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture([]),
        "pages/one.md": "---\ntitle: First\npath: first\n---\n\nHi.\n",
        "pages/two.md": `---\ntitle: Second\npath: ${pagePath}\n---\n\nHi.\n`,
      });
      const wire = api(pushRoutes({ live: [] }));
      const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
      await assert.rejects(
        pagesPush(invocation),
        // "news//gap" collapses to an unusable path before the grammar sees it;
        // either refusal is phase one, which is the property under test.
        (error) => error?.code === "pages.path_unsupported" || error?.code === "pages.path_missing",
      );
      // The well-formed sibling was never created: nothing is sent until
      // everything has passed.
      assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
    });
  }

  // TR01144: the runtime mirror is answered before the Worker, so the server
  // refuses these (PublishedOutputPaths.IsRuntimeMirrorPath) and so does phase one.
  for (const pagePath of ["taproot/5.0.62", "taproot/5.0.62/manifest.json", "Taproot/10.20.30/x"]) {
    await testContext.test(`the runtime mirror path ${pagePath} is refused before anything is sent`, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture([]),
        "pages/one.md": "---\ntitle: First\npath: first\n---\n\nHi.\n",
        "pages/two.md": `---\ntitle: Second\npath: ${pagePath}\n---\n\nHi.\n`,
      });
      const wire = api(pushRoutes({ live: [] }));
      const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
      await assert.rejects(pagesPush(invocation), (error) => error?.code === "pages.path_unsupported" && /published-site runtime/u.test(error.message));
      assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
    });
  }

  await testContext.test("near misses of the runtime mirror path are ordinary pages", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      "pages/a.md": "---\ntitle: A\npath: taproot/about\n---\n\nHi.\n",
      "pages/b.md": "---\ntitle: B\npath: taproot/5.0\n---\n\nHi.\n",
    });
    const wire = api(pushRoutes({ live: [] }));
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    const result = await pagesPush(invocation);
    assert.deepEqual(result.pages.items.map((item) => item.file).sort(), ["pages/a.md", "pages/b.md"]);
  });

  await testContext.test("the home page's empty path is still legal", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      "pages/index.md": "---\ntitle: Home\npath: \"\"\n---\n\nHi.\n",
    });
    const wire = api(pushRoutes());
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    const result = await pagesPush(invocation);
    assert.equal(result.pages.updated, 1);
  });
});

test("pages push tolerates a hand-edited manifest holding a null entry", async (site) => {
  const workspace = await fixture(site, {
    ...PUSH_WORKSPACE,
    ".taproot-site-manifest.json": manifestFixture([
      null,
      {
        pageId: HOME_PAGE_ID,
        resourceId: resourceIdFor(HOME_PAGE_ID),
        path: "",
        title: "Home",
        description: "The front door.",
        status: "PAGE_STATUS_PUBLISHED",
        templateType: "TEMPLATE_TYPE_FREE_FORM",
        file: "pages/index.pm.json",
      },
    ]),
  });
  const wire = api(pushRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
  const result = await pagesPush(invocation);
  // The null is simply never matched — it must not become a TypeError collapsed
  // to an opaque site.failed *after* pages have already been created.
  assert.equal(result.pages.created, 1);
  assert.equal(result.pages.updated, 1);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0], null);
  assert.ok(manifest.pages.some((entry) => entry?.pageId === NEW_PAGE_ID));
});

test("pages push keeps fields the workspace never restated", async (testContext) => {
  const live = [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about" })];

  await testContext.test("a replacement file inherits through the page's identity", async (site) => {
    const workspace = await fixture(site, {
      ...REPLACED_FILE_WORKSPACE,
      "pages/about.md": "---\ntitle: About\npath: about\n---\n\nHi.\n",
    });
    const wire = api(pushRoutes({ live }));
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    await pagesPush(invocation);

    // UpdatePage takes a whole template, so an omitted description is not
    // "leave it alone" — it is "clear it". Identity fallback preserves it.
    const patched = wire.matching("PATCH", PAGE_BY_ID)[0];
    assert.equal(patched.body.shortDescription, "Who we are.");
  });

  await testContext.test("front-matter still overrides what the manifest remembers", async (site) => {
    const workspace = await fixture(site, {
      ...REPLACED_FILE_WORKSPACE,
      "pages/about.md": "---\ntitle: About\npath: about\ndescription: Rewritten\n---\n\nHi.\n",
    });
    const wire = api(pushRoutes({ live }));
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    await pagesPush(invocation);

    const patched = wire.matching("PATCH", PAGE_BY_ID)[0];
    assert.equal(patched.body.shortDescription, "Rewritten");
  });
});

test("pages push refuses a path a different live page already holds", async (testContext) => {
  await testContext.test("a rename onto an outside page's path", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([
        { pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md" },
      ]),
      "pages/about.md": "---\ntitle: About\npath: story\n---\n\nHi.\n",
    });
    const wire = api(pushRoutes({
      live: [
        pageSummary({ pageId: ABOUT_PAGE_ID, path: "about" }),
        // A page this workspace does not track, sitting on the requested path.
        pageSummary({ pageId: STORY_PAGE_ID, path: "story" }),
      ],
    }));
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    await assert.rejects(
      pagesPush(invocation),
      (error) => error?.code === "pages.path_taken" && /already holds/u.test(error.message),
    );
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
    assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  });

  await testContext.test("a page matching its own path is the ordinary update", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([
        { pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md" },
      ]),
      "pages/about.md": "---\ntitle: About\npath: about\n---\n\nHi.\n",
    });
    const wire = api(pushRoutes({ live: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about" })] }));
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    const result = await pagesPush(invocation);
    assert.equal(result.pages.updated, 1);
    assert.equal(result.pages.created, 0);
  });
});

test("a page list the CLI cannot fully enumerate stops every verb that decides from it", async (testContext) => {
  // Each of these builds its whole decision — create-or-update, which drafts to
  // stage, which pages to publish — out of one listing. A partial one used to
  // narrow the work silently and still exit 0.
  const truncatedPages = {
    method: "GET",
    pattern: PAGES_LIST,
    reply: { pages: [pageSummary()], nextPageToken: "more" },
  };
  const cases = [
    {
      name: "pages push",
      code: "pages.live_list_truncated",
      files: PUSH_WORKSPACE,
      extra: () => ({ verb: "pages push", content: contentStub().module }),
      run: pagesPush,
    },
    {
      name: "approve",
      code: "approve.live_list_truncated",
      files: { ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "A" }]) },
      extra: () => ({ verb: "approve" }),
      run: approve,
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (site) => {
      const workspace = await fixture(site, scenario.files);
      const wire = api([truncatedPages, ...pushRoutes().slice(1), ...deployRoutes().slice(1)]);
      const { invocation } = invoke(workspace, wire, scenario.extra());
      await assert.rejects(scenario.run(invocation), (error) => error?.code === scenario.code);
      // Nothing was written, staged, or deployed.
      assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
      assert.equal(wire.matching("POST", PUBLISH_DRAFTS).length, 0);
      assert.equal(wire.matching("POST", DEPLOY).length, 0);
    });
  }
});

test("pages push refuses front-matter it would otherwise have to drop", async (testContext) => {
  const cases = [
    {
      name: "unknown field",
      source: "---\ntitle: A\npath: a\nlayout: wide\n---\n\nHi.\n",
      code: "pages.front_matter_unknown",
    },
    {
      name: "duplicate field",
      source: "---\ntitle: A\ntitle: B\npath: a\n---\n\nHi.\n",
      code: "pages.front_matter_duplicate",
    },
    { name: "missing block", source: "Just a body.\n", code: "pages.front_matter_missing" },
    { name: "unterminated block", source: "---\ntitle: A\npath: a\n", code: "pages.front_matter_unterminated" },
    { name: "no path", source: "---\ntitle: A\n---\n\nHi.\n", code: "pages.path_missing" },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture([]),
        "pages/new.md": scenario.source,
      });
      const wire = api(pushRoutes({ live: [] }));
      const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
      await assert.rejects(pagesPush(invocation), (error) => error?.code === scenario.code);
    });
  }
});

test("nav push accepts its item ceiling and refuses the next item", () => {
  const document = (children) => ({ siteId: SITE_ID, navItems: [{
    id: navId(1), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "Legacy group",
    children: Array.from({ length: children }, (_, index) => ({
      id: navId(index + 2), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: `Link ${index}`, externalUrl: "https://example.com",
    })),
  }] });
  assert.equal(validateNavigationWorkspaceDocument(document(1999), SITE_ID).items, 2000);
  assert.throws(() => validateNavigationWorkspaceDocument(document(2000), SITE_ID), { code: "nav.too_many_items" });
});

test("nav push reads and saves a migrated legacy tree near the former byte limit", async (site) => {
  const oldMaximumBytes = 1024 * 1024;
  const legacy = {
    siteId: SITE_ID,
    navItems: Array.from({ length: 500 }, (_, index) => ({
      id: navId(2 * index + 1),
      kind: "NAV_ITEM_KIND_EXTERNAL_URL",
      title: `Legacy group ${index}`.padEnd(200, "x"),
      externalUrl: "https://example.com/",
      children: [{
        id: navId(2 * index + 2),
        kind: "NAV_ITEM_KIND_EXTERNAL_URL",
        title: `Existing child ${index}`.padEnd(200, "x"),
        externalUrl: "https://example.com/",
      }],
    })),
  };
  const formatDocument = (document) => `${JSON.stringify(document, null, 2)}\n`;
  const legacyItems = legacy.navItems.flatMap((item) => [item, ...item.children]);
  const padding = Math.floor((oldMaximumBytes - 1 - Buffer.byteLength(formatDocument(legacy))) / legacyItems.length);
  for (const item of legacyItems) item.externalUrl += "x".repeat(padding);
  const legacyBytes = Buffer.byteLength(formatDocument(legacy));
  assert.ok(legacyBytes < oldMaximumBytes && legacyBytes >= oldMaximumBytes - legacyItems.length);

  // The API preserves each linked parent's destination as its same-title first child.
  const migrated = legacy.navItems.map((item, index) => ({
    id: item.id,
    kind: "NAV_ITEM_KIND_GROUP_HEADER",
    title: item.title,
    children: [{
      id: navId(legacyItems.length + index + 1),
      kind: item.kind,
      title: item.title,
      externalUrl: item.externalUrl,
    }, ...item.children],
  }));
  const document = { siteId: SITE_ID, navItems: migrated };
  const normalized = withPrintedNavigationDefaults(migrated);
  const response = { navItems: normalized, revision: NAVIGATION_REVISION };
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([], {
      navigation: { file: "nav.json", items: 500, revision: NAVIGATION_REVISION },
    }),
    "nav.json": document,
  });
  const pulled = await readWorkspaceText(workspace, "nav.json");
  assert.ok(Buffer.byteLength(pulled) > oldMaximumBytes);
  assert.ok(Buffer.byteLength(pulled) <= LIMITS.navigationWorkspaceBytes);
  assert.ok(Buffer.byteLength(JSON.stringify(response)) > oldMaximumBytes);
  const wire = api([
    { method: "GET", pattern: NAVIGATION, reply: response },
    {
      method: "PUT", pattern: NAVIGATION,
      reply: (call) => {
        assert.equal(call.body.expectedRevision, NAVIGATION_REVISION);
        assert.deepEqual(call.body.navItems, normalized);
        return response;
      },
    },
  ]);

  const result = await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);
  assert.equal(result.navigation.items, 1500);
  assert.equal(result.navigation.revision, NAVIGATION_REVISION);
  assert.equal(wire.matching("GET", NAVIGATION).length, 1);
  assert.equal(wire.matching("PUT", NAVIGATION).length, 1);
  assert.equal(await readWorkspaceText(workspace, "nav.json"), pulled);
  assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).navigation.items, 500);

  await writeFile(
    workspacePath(workspace, "nav.json"),
    `${pulled}${" ".repeat(LIMITS.navigationWorkspaceBytes + 1 - Buffer.byteLength(pulled))}`,
  );
  await assert.rejects(
    navPush(invoke(workspace, wire, { verb: "nav push" }).invocation),
    (error) => error?.code === "workspace.file_too_large" && error.field === "nav.json",
  );
  assert.equal(wire.matching("PUT", NAVIGATION).length, 1);
});

test("nav push re-reads the live tree immediately before replacing it whole", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), "nav.json": { siteId: SITE_ID, navItems: NAV_TREE } });
  const wire = api([
    NAV_PAGES_ROUTE,
    {
      method: "GET",
      pattern: NAVIGATION,
      reply: {
        navItems: [
          { id: NAV_ROOT, kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "Company", children: [] },
          {
            id: NAV_BROWSER_ONLY,
            kind: "NAV_ITEM_KIND_PAGE",
            title: "Added in the browser",
            resourceId: resourceIdFor(STORY_PAGE_ID),
          },
        ],
      },
    },
    { method: "PUT", pattern: NAVIGATION, reply: (call) => ({ navItems: call.body.navItems }) },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "nav push" });
  const result = await navPush(invocation);

  // The navigation read is the last thing before the write, so a tree that moved is refused before anything
  // is sent. The page list is read first, so it cannot widen that window.
  assert.deepEqual(
    wire.calls.map((call) => `${call.method} ${call.pathname.split("/").pop()}`),
    [`GET ${SITE_ID}`, "GET navigation", "PUT navigation"],
  );
  const saved = wire.matching("PUT", NAVIGATION)[0];
  assert.equal(saved.body.siteId, SITE_ID);
  assert.deepEqual(saved.body.navItems[0].children[0], {
    id: NAV_PAGE_CHILD,
    kind: "NAV_ITEM_KIND_PAGE",
    title: "Home",
    // The PAGE target is the site resource id, never the page id.
    resourceId: resourceIdFor(HOME_PAGE_ID),
    externalUrl: "",
    children: [],
  });
  assert.equal(saved.body.navItems[0].children[1].resourceId, "");
  assert.equal(result.navigation.items, 3);
  assert.deepEqual(result.navigation.removed, [{ id: NAV_BROWSER_ONLY, title: "Added in the browser" }]);
  assert.deepEqual(result.navigation.added, NAV_TREE[0].children.map(({ id, title }) => ({ id, title }))
    .sort((left, right) => left.id.localeCompare(right.id)));
  // The write carries the revision the pull recorded, and the result no longer calls itself last-write-wins.
  assert.equal(saved.body.expectedRevision, NAVIGATION_REVISION);
  assert.equal(result.lastWriteWins, undefined);
  assert.equal(result.navigation.revision, NAVIGATION_REVISION);
  assert.ok(progress.some((line) => line.includes("removes 1 navigation item")));
});

test("nav push --dry-run validates the same request as save without changing the workspace", async (t) => {
  for (const scenario of ["clean", "changed", "invalid", "stale", "server-stale"]) {
    await t.test(scenario, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture([]),
        "nav.json": { siteId: SITE_ID, navItems: NAV_TREE },
      });
      const before = await Promise.all(["nav.json", ".taproot-site-manifest.json"].map((file) =>
        readFile(workspacePath(workspace, file), "utf8")));
      const live = {
        navItems: scenario === "clean" ? NAV_TREE : [],
        revision: scenario === "stale" ? NAVIGATION_REVISION_AFTER_SAVE : NAVIGATION_REVISION,
      };
      const reply = (call) => scenario === "invalid"
        ? jsonResponse(violation("ResourceId"), 400)
        : scenario === "server-stale" ? jsonResponse(violation("ExpectedRevision"), 400)
        : call.method === "POST"
        ? { revision: live.revision, ...(scenario === "changed" ? { changed: true } : {}) }
        : { navItems: call.body.navItems, revision: NAVIGATION_REVISION_AFTER_SAVE };
      const wire = api([
        NAV_PAGES_ROUTE,
        { method: "GET", pattern: NAVIGATION, reply: live },
        { method: "POST", pattern: NAVIGATION_VALIDATION, reply },
        { method: "PUT", pattern: NAVIGATION, reply },
      ]);

      const preview = await cliRun(workspace, ["nav", "push", "--dry-run"], wire);
      assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
      assert.deepEqual(await Promise.all(["nav.json", ".taproot-site-manifest.json"].map((file) =>
        readFile(workspacePath(workspace, file), "utf8"))), before);

      const saved = await cliRun(workspace, ["nav", "push"], wire);
      if (scenario === "stale") {
        assert.equal(wire.matching("POST", NAVIGATION_VALIDATION).length, 0);
        assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
        assert.equal(preview.result.error.code, "nav.concurrent_modification");
        assert.equal(saved.result.error.code, preview.result.error.code);
        return;
      }
      assert.deepEqual(wire.matching("POST", NAVIGATION_VALIDATION)[0].body, wire.matching("PUT", NAVIGATION)[0].body);
      if (scenario === "invalid" || scenario === "server-stale") {
        assert.notEqual(preview.exitCode, 0);
        assert.equal(saved.result.error.code, preview.result.error.code);
        assert.deepEqual(saved.result.error.field, preview.result.error.field);
        return;
      }
      assert.equal(preview.exitCode, 0, preview.stderr);
      assert.equal(saved.exitCode, 0, saved.stderr);
      assert.equal(preview.result.dryRun, true);
      assert.equal(preview.result.navigation.changed, scenario === "changed");
      assert.deepEqual(preview.result.navigation.added, saved.result.navigation.added);
      assert.deepEqual(preview.result.navigation.removed, saved.result.navigation.removed);
    });
  }
});

test("nav push refuses a tree that changed on the site since the pull, before sending anything (TR01231)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "nav.json": { siteId: SITE_ID, navItems: NAV_TREE },
  });
  const wire = api([
    NAV_PAGES_ROUTE,
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [], revision: NAVIGATION_REVISION_AFTER_SAVE } },
    { method: "PUT", pattern: NAVIGATION, reply: (call) => ({ navItems: call.body.navItems }) },
  ]);

  const failure = await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation).then(
    () => undefined,
    (error) => error,
  );

  assert.equal(failure?.code, "nav.concurrent_modification");
  assert.equal(failure.field, "revision");
  assert.match(failure.message, /nothing was written/u);
  assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
});

test("nav push maps the site's own revision refusal to the same conflict (TR01231)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "nav.json": { siteId: SITE_ID, navItems: NAV_TREE },
  });
  // The tree moved between the CLI's read and its write, which only the site can see.
  const wire = api([
    NAV_PAGES_ROUTE,
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "PUT", pattern: NAVIGATION, reply: () => jsonResponse(violation("ExpectedRevision"), 400) },
  ]);

  const failure = await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation).then(
    () => undefined,
    (error) => error,
  );

  assert.equal(failure?.code, "nav.concurrent_modification");
  assert.equal(wire.matching("PUT", NAVIGATION).length, 1);
});

test("nav push settles a push whose answer was lost after it committed, instead of refusing the retry (TR01231)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "nav.json": { siteId: SITE_ID, navItems: NAV_TREE },
  });
  let live = { navItems: [], revision: NAVIGATION_REVISION };
  let lostAnswers = 1;
  const wire = api([
    NAV_PAGES_ROUTE,
    { method: "GET", pattern: NAVIGATION, reply: () => live },
    {
      method: "PUT",
      pattern: NAVIGATION,
      reply: (call) => {
        // The site commits, and the answer never reaches the CLI.
        live = { navItems: call.body.navItems, revision: NAVIGATION_REVISION_AFTER_SAVE };
        if (lostAnswers-- > 0) throw new TypeError("fetch failed");
        return live;
      },
    },
  ]);

  const first = await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation).then(() => undefined, (error) => error);
  assert.equal(first?.code, "transport.mutation_ambiguous");

  const retry = await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);

  assert.equal(retry.navigation.alreadyApplied, true);
  assert.deepEqual(retry.navigation.added, []);
  assert.deepEqual(retry.navigation.removed, []);
  assert.equal(wire.matching("PUT", NAVIGATION).length, 1);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.navigation.revision, NAVIGATION_REVISION_AFTER_SAVE);
});

test("nav push records the tree the site answered with, even when another editor emptied it meanwhile (TR01231)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "nav.json": { siteId: SITE_ID, navItems: NAV_TREE },
  });
  const wire = api([
    NAV_PAGES_ROUTE,
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    // Saved, then cleared in the app before the site read it back for the answer.
    { method: "PUT", pattern: NAVIGATION, reply: { navItems: [], revision: NAVIGATION_REVISION_AFTER_SAVE } },
  ]);

  await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);

  // The file and the recorded revision describe the same tree, so the next push cannot restore the items.
  assert.deepEqual((await readWorkspaceJson(workspace, "nav.json")).navItems, []);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.navigation.revision, NAVIGATION_REVISION_AFTER_SAVE);
  assert.equal(manifest.navigation.items, 0);
});

test("navigation default aliases settle an already-applied push without another write", async (context) => {
  const aliases = [
    ["position", "NAV_ITEM_POSITION_UNSPECIFIED", "NAV_ITEM_POSITION_MENU"],
    ["appearance", "NAV_ITEM_APPEARANCE_UNSPECIFIED", "NAV_ITEM_APPEARANCE_LINK"],
  ];
  for (const [field, unspecified, explicit] of aliases) {
    for (const value of [unspecified, explicit]) {
      await context.test(value, async (site) => {
        const item = { id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Sign in", externalUrl: "https://app.example.com/sign-in" };
        const workspace = await fixture(site, {
          ".taproot-site-manifest.json": manifestFixture([]),
          "nav.json": { siteId: SITE_ID, navItems: [{ ...item, [field]: value }] },
        });
        const wire = api([{
          method: "GET", pattern: NAVIGATION,
          reply: { navItems: [{ ...item, [field]: unspecified, resourceId: "", children: [] }], revision: NAVIGATION_REVISION_AFTER_SAVE },
        }]);
        await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);
        assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
        assert.deepEqual((await readWorkspaceJson(workspace, "nav.json")).navItems, [item]);
        assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).navigation.revision, NAVIGATION_REVISION_AFTER_SAVE);
      });
    }
  }
});

test("nav push advances the recorded revision, so the next push is fenced against what it saved (TR01231)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "nav.json": { siteId: SITE_ID, navItems: NAV_TREE },
  });
  let revision = NAVIGATION_REVISION;
  const wire = api([
    NAV_PAGES_ROUTE,
    { method: "GET", pattern: NAVIGATION, reply: () => ({ navItems: [], revision }) },
    {
      method: "PUT",
      pattern: NAVIGATION,
      reply: (call) => {
        revision = NAVIGATION_REVISION_AFTER_SAVE;
        return { navItems: call.body.navItems, revision };
      },
    },
  ]);

  await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.navigation.revision, NAVIGATION_REVISION_AFTER_SAVE);

  // Pushing again presents the revision the first push saved, not the pulled one.
  await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);
  assert.equal(wire.matching("PUT", NAVIGATION)[1].body.expectedRevision, NAVIGATION_REVISION_AFTER_SAVE);
});

test("nav push refuses toward pull when the manifest records no navigation revision (TR01231)", async (site) => {
  const manifest = manifestFixture([]);
  manifest.navigation = { file: "nav.json", items: 1 };
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifest,
    "nav.json": { siteId: SITE_ID, navItems: NAV_TREE },
  });
  const wire = api([]);

  const failure = await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation).then(
    () => undefined,
    (error) => error,
  );

  assert.equal(failure?.code, "nav.pull_required");
  assert.equal(wire.calls.length, 0);
});

test("pull records the navigation revision beside the tree (TR01231)", async (site) => {
  const workspace = await fixture(site, {});
  const wire = api([
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [], revision: NAVIGATION_REVISION_AFTER_SAVE } },
    ...trackedRoutes({ body: paragraphDocument(BODY_MARKER) }).filter((route) => route.pattern !== NAVIGATION),
  ]);

  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.deepEqual(manifest.navigation, { file: "nav.json", items: 0, revision: NAVIGATION_REVISION_AFTER_SAVE });
  assert.equal(result.navigation.revision, NAVIGATION_REVISION_AFTER_SAVE);
});

test("navigation round-trips byte-identically through pull, nav push and pull (TR01232)", async (site) => {
  let live = withPrintedNavigationDefaults([
    {
      id: navId(1),
      kind: "NAV_ITEM_KIND_GROUP_HEADER",
      title: "Company",
      position: "NAV_ITEM_POSITION_UNSPECIFIED",
      appearance: "NAV_ITEM_APPEARANCE_UNSPECIFIED",
      children: [
        { id: navId(2), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Press", externalUrl: "https://example.com/press", appearance: "NAV_ITEM_APPEARANCE_LINK" },
        { id: navId(4), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Call", externalUrl: "tel:+15555550123", appearance: "NAV_ITEM_APPEARANCE_BUTTON" },
      ],
    },
    { id: navId(3), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Contact", externalUrl: "mailto:hello@example.com", position: "NAV_ITEM_POSITION_HEADER_END", appearance: "NAV_ITEM_APPEARANCE_BUTTON" },
  ]);
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: () => ({ navItems: live }) },
    {
      method: "PUT",
      pattern: NAVIGATION,
      reply: (call) => {
        live = withPrintedNavigationDefaults(call.body.navItems);
        return { navItems: live };
      },
    },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);
  const read = async () => await readFile(workspacePath(workspace, "nav.json"), "utf8");

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const pulled = await read();
  // The defaults the API prints are left out of the file.
  assert.doesNotMatch(pulled, /"externalUrl": ""|"resourceId": ""|"children": \[\]/u);
  assert.match(pulled, /"externalUrl": "https:\/\/example\.com\/press"/u);
  assert.match(pulled, /"position": "NAV_ITEM_POSITION_HEADER_END"/u);
  assert.doesNotMatch(pulled, /NAV_ITEM_POSITION_(?:UNSPECIFIED|MENU)/u);
  assert.match(pulled, /"appearance": "NAV_ITEM_APPEARANCE_BUTTON"/u);
  assert.doesNotMatch(pulled, /NAV_ITEM_APPEARANCE_(?:UNSPECIFIED|LINK)/u);

  // Pushing the pulled file rewrites it unchanged.
  await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);
  assert.equal(await read(), pulled);

  // A hand-written file that omits the defaults and orders its keys differently is accepted,
  // and is written back in the form pull produces.
  await writeFile(
    workspacePath(workspace, "nav.json"),
    JSON.stringify({
      navItems: [
        {
          title: "Company",
          kind: "NAV_ITEM_KIND_GROUP_HEADER",
          id: navId(1),
          children: [
            { title: "Press", kind: "NAV_ITEM_KIND_EXTERNAL_URL", id: navId(2), externalUrl: "https://example.com/press", appearance: "NAV_ITEM_APPEARANCE_LINK" },
            { appearance: "NAV_ITEM_APPEARANCE_BUTTON", title: "Call", kind: "NAV_ITEM_KIND_EXTERNAL_URL", id: navId(4), externalUrl: "tel:+15555550123" },
          ],
        },
        { title: "Contact", id: navId(3), kind: "NAV_ITEM_KIND_EXTERNAL_URL", externalUrl: "mailto:hello@example.com", position: "NAV_ITEM_POSITION_HEADER_END", appearance: "NAV_ITEM_APPEARANCE_BUTTON" },
      ],
      siteId: SITE_ID,
    }),
  );
  await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);
  assert.equal(await read(), pulled);

  // The next pull is byte-identical to what the push left.
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(await read(), pulled);
});

test("a migrated linked-group response keeps its tree and revision through pull, nav push and pull", async (site) => {
  // The API owns legacy normalization. This is its normalized response, including
  // preserved page and external destinations as same-title first children.
  let live = withPrintedNavigationDefaults([
    {
      id: navId(1), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "About",
      children: [
        { id: navId(2), kind: "NAV_ITEM_KIND_PAGE", title: "About", resourceId: resourceIdFor(ABOUT_PAGE_ID) },
        { id: navId(3), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Team", externalUrl: "https://example.com/team" },
      ],
    },
    {
      id: navId(4), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "Resources",
      children: [
        { id: navId(5), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Resources", externalUrl: "https://example.com/resources" },
        { id: navId(6), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "More" },
      ],
    },
  ]);
  const normalized = structuredClone(live);
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: NAVIGATION, reply: () => ({ navItems: live, revision: NAVIGATION_REVISION }) },
    {
      method: "PUT", pattern: NAVIGATION,
      reply: (call) => {
        assert.equal(call.body.expectedRevision, NAVIGATION_REVISION);
        assert.deepEqual(call.body.navItems, normalized);
        live = withPrintedNavigationDefaults(call.body.navItems);
        return { navItems: live, revision: NAVIGATION_REVISION };
      },
    },
    ...trackedRoutes({ body: paragraphDocument(BODY_MARKER) }).filter((route) => route.pattern !== NAVIGATION),
  ]);

  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const pulled = await readWorkspaceText(workspace, "nav.json");
  const document = await readWorkspaceJson(workspace, "nav.json");
  assert.deepEqual(document.navItems.map((item) => [item.id, item.kind, item.children.map((child) => child.id)]), [
    [navId(1), "NAV_ITEM_KIND_GROUP_HEADER", [navId(2), navId(3)]],
    [navId(4), "NAV_ITEM_KIND_GROUP_HEADER", [navId(5), navId(6)]],
  ]);
  assert.equal(document.navItems[0].children[0].resourceId, resourceIdFor(ABOUT_PAGE_ID));
  assert.equal(document.navItems[1].children[0].externalUrl, "https://example.com/resources");

  const pushed = await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);
  assert.equal(pushed.navigation.revision, NAVIGATION_REVISION);
  assert.equal(wire.matching("PUT", NAVIGATION).length, 1);
  assert.equal(await readWorkspaceText(workspace, "nav.json"), pulled);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(await readWorkspaceText(workspace, "nav.json"), pulled);
  assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).navigation.revision, NAVIGATION_REVISION);
});

test("nav push keeps the file's other top-level keys, and reports a failed local rewrite after the tree was replaced (TR01232)", async (site) => {
  const items = [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Press", externalUrl: "https://example.com/press" }];
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), "nav.json": { siteId: SITE_ID, note: "kept", navItems: items } });
  let replaced = false;
  const wire = api([
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    {
      method: "PUT",
      pattern: NAVIGATION,
      reply: async (call) => {
        replaced = true;
        if (call.body.navItems.length === 1 && workspace.failRewrite) {
          await rm(workspacePath(workspace, "nav.json"));
          await mkdir(workspacePath(workspace, "nav.json"));
        }
        return { navItems: call.body.navItems };
      },
    },
  ]);
  await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);
  const rewritten = await readWorkspaceJson(workspace, "nav.json");
  assert.equal(rewritten.note, "kept");
  assert.deepEqual(rewritten.navItems, items);

  workspace.failRewrite = true;
  await assert.rejects(
    navPush(invoke(workspace, wire, { verb: "nav push" }).invocation),
    (error) => replaced && error.completedWrites?.includes("navigationTree"),
  );
});

test("nav push carries a contact target to the wire exactly as authored", async (site) => {
  // A local business's phone number and email are the two header targets that
  // are not web pages. The number's punctuation is content, so nothing between
  // the workspace file and the wire may re-encode it.
  const dialable = "tel:+1 (555) 555-0123";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "nav.json": {
      siteId: SITE_ID,
      navItems: [
        { id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Call us", externalUrl: dialable },
        {
          id: navId(2),
          kind: "NAV_ITEM_KIND_EXTERNAL_URL",
          title: "Email us",
          externalUrl: "mailto:desk+bookings@example.test?subject=Class%20booking",
        },
      ],
    },
  });
  const wire = api([
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "PUT", pattern: NAVIGATION, reply: (call) => ({ navItems: call.body.navItems }) },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "nav push" });
  await navPush(invocation);

  const saved = wire.matching("PUT", NAVIGATION)[0];
  assert.deepEqual(saved.body.navItems.map((item) => item.externalUrl), [
    dialable,
    "mailto:desk+bookings@example.test?subject=Class%20booking",
  ]);
});

test("nav push refuses a malformed tree locally and names the item", async (testContext) => {
  const cases = [
    {
      name: "deeper than three levels",
      navItems: [{
        id: navId(1),
        kind: "NAV_ITEM_KIND_GROUP_HEADER",
        title: "A",
        children: [{
          id: navId(2),
          kind: "NAV_ITEM_KIND_GROUP_HEADER",
          title: "B",
          children: [{
            id: navId(3),
            kind: "NAV_ITEM_KIND_GROUP_HEADER",
            title: "C",
            children: [{
              id: navId(4),
              kind: "NAV_ITEM_KIND_PAGE",
              title: "D",
              resourceId: resourceIdFor(ABOUT_PAGE_ID),
            }],
          }],
        }],
      }],
      code: "nav.depth_exceeded",
      field: "navItems[0].children[0].children[0].children[0]",
    },
    {
      name: "a PAGE item addressed by page id",
      navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_PAGE", title: "A", pageId: HOME_PAGE_ID }],
      code: "nav.unknown_field",
      field: "navItems[0]",
    },
    {
      name: "a duplicate id",
      navItems: [
        { id: navId(1), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "A" },
        { id: navId(1), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "B" },
      ],
      code: "nav.id_duplicate",
      field: "navItems[1]",
    },
    // The server parses `id` with RequireGuid and answers a non-GUID with a
    // bare InvalidArgument naming no field, so a readable id has to be refused
    // here or it becomes an unclassified 400 with nothing to grep for.
    {
      name: "a readable id the server would parse as a GUID",
      navItems: [{ id: "home", kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "A" }],
      code: "nav.id_invalid",
      field: "navItems[0]",
    },
    {
      name: "an uppercased id",
      navItems: [{ id: navId(1).toUpperCase(), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "A" }],
      code: "nav.id_invalid",
      field: "navItems[0]",
    },
    {
      name: "an unsupported kind",
      navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_FOLDER", title: "A" }],
      code: "nav.kind_invalid",
      field: "navItems[0]",
    },
    {
      name: "an unsupported appearance",
      navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "A", externalUrl: "https://example.com", appearance: "NAV_ITEM_APPEARANCE_UNKNOWN" }],
      code: "nav.appearance_invalid",
      field: "navItems[0].appearance",
    },
    {
      name: "a styled nested dropdown",
      navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "A", children: [{ id: navId(2), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "B", appearance: "NAV_ITEM_APPEARANCE_BUTTON" }] }],
      code: "nav.appearance_unavailable",
      field: "navItems[0].children[0].appearance",
    },
    {
      name: "a PAGE item with no resource",
      navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_PAGE", title: "A" }],
      code: "nav.resource_missing",
      field: "navItems[0]",
    },
    {
      name: "a PAGE item targeting a page path instead of a resource id",
      navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_PAGE", title: "A", resourceId: "about" }],
      code: "nav.resource_missing",
      field: "navItems[0]",
    },
    {
      name: "an external item pointing at a non-http scheme",
      navItems: [{
        id: navId(1),
        kind: "NAV_ITEM_KIND_EXTERNAL_URL",
        title: "A",
        externalUrl: "javascript:alert(1)",
      }],
      code: "nav.external_url_invalid",
      field: "navItems[0]",
    },
    {
      name: "an external item pointing at a scheme that is neither web nor contact",
      navItems: [{
        id: navId(1),
        kind: "NAV_ITEM_KIND_EXTERNAL_URL",
        title: "A",
        externalUrl: "ftp://example.test/brochure.pdf",
      }],
      code: "nav.external_url_invalid",
      field: "navItems[0]",
    },
    {
      // A raw line break in a mailto body is the header-injection vector.
      name: "an external mailto item carrying a line break",
      navItems: [{
        id: navId(1),
        kind: "NAV_ITEM_KIND_EXTERNAL_URL",
        title: "A",
        externalUrl: "mailto:hello@example.test\nBcc:victim@example.test",
      }],
      code: "nav.external_url_invalid",
      field: "navItems[0]",
    },
    {
      name: "an external contact item with nothing to reach",
      navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "A", externalUrl: "tel:" }],
      code: "nav.external_url_invalid",
      field: "navItems[0]",
    },
    {
      name: "an external item carrying embedded credentials",
      navItems: [{
        id: navId(1),
        kind: "NAV_ITEM_KIND_EXTERNAL_URL",
        title: "A",
        externalUrl: "https://user:secret@example.test/",
      }],
      code: "nav.external_url_invalid",
      field: "navItems[0]",
    },
    {
      name: "a group header carrying a target",
      navItems: [{
        id: navId(1),
        kind: "NAV_ITEM_KIND_GROUP_HEADER",
        title: "A",
        resourceId: resourceIdFor(ABOUT_PAGE_ID),
      }],
      code: "nav.target_unexpected",
      field: "navItems[0]",
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (site) => {
      const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), "nav.json": { siteId: SITE_ID, navItems: scenario.navItems } });
      const wire = api([]);
      const { invocation } = invoke(workspace, wire, { verb: "nav push" });
      await assert.rejects(
        navPush(invocation),
        (error) => error?.code === scenario.code && error?.field === scenario.field,
      );
      // Local validation runs before any wire call, so a bad tree never reaches
      // the whole-tree replace.
      assert.equal(wire.calls.length, 0);
    });
  }
});

test("nav push refuses linked groups at their item path before sending a save", async (context) => {
  const child = { id: navId(3), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Child", externalUrl: "https://example.com/child" };
  for (const [kind, target] of [
    ["NAV_ITEM_KIND_PAGE", { resourceId: resourceIdFor(ABOUT_PAGE_ID) }],
    ["NAV_ITEM_KIND_EXTERNAL_URL", { externalUrl: "https://example.com" }],
    ["NAV_ITEM_KIND_GROUP_HEADER", { externalUrl: "https://example.com" }],
  ]) {
    await context.test(kind, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture([]),
        "nav.json": {
          siteId: SITE_ID,
          navItems: [{
            id: navId(1), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "Root",
            children: [{ id: navId(2), kind, title: "Linked parent", ...target, children: [child] }],
          }],
        },
      });
      const before = await readWorkspaceText(workspace, "nav.json");
      const wire = api([]);
      await assert.rejects(navPush(invoke(workspace, wire, { verb: "nav push" }).invocation), (error) => {
        assert.equal(error.code, "nav.group_target_unexpected");
        assert.equal(error.field, "navItems[0].children[0]");
        assert.match(error.message, /Move the address into a child item/u);
        return true;
      });
      assert.equal(wire.calls.length, 0);
      assert.equal(await readWorkspaceText(workspace, "nav.json"), before);
    });
  }
});

test("nav push refuses a PAGE target that points at nothing, by item path", async (testContext) => {
  function treeTargeting(resourceId) {
    return [{
      id: NAV_ROOT,
      kind: "NAV_ITEM_KIND_GROUP_HEADER",
      title: "Company",
      children: [{ id: NAV_PAGE_CHILD, kind: "NAV_ITEM_KIND_PAGE", title: "Somewhere", resourceId }],
    }];
  }

  // A well-formed UUID naming no page passes every local shape rule and comes
  // back from the server as a bare "ResourceId" — no index, nothing to locate
  // across a tree that may hold a thousand items.
  await testContext.test("a dangling resource id is named by path", async (site) => {
    const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), "nav.json": { siteId: SITE_ID, navItems: treeTargeting(navId(9)) } });
    const wire = api([NAV_PAGES_ROUTE]);
    const { invocation } = invoke(workspace, wire, { verb: "nav push" });
    await assert.rejects(
      navPush(invocation),
      (error) =>
        error?.code === "nav.resource_unknown"
        && error?.field === "navItems[0].children[0]"
        && /does not name a page on this site/u.test(error.message),
    );
    assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
  });

  // The manifest carries pageId and resourceId side by side on one entry, so
  // reaching for the wrong one is the mistake to expect — and it is a valid
  // UUID, so only a liveness check can tell them apart.
  await testContext.test("a pageId used as a resource id says which field is wrong", async (site) => {
    const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), "nav.json": { siteId: SITE_ID, navItems: treeTargeting(HOME_PAGE_ID) } });
    const wire = api([NAV_PAGES_ROUTE]);
    const { invocation } = invoke(workspace, wire, { verb: "nav push" });
    await assert.rejects(
      navPush(invocation),
      (error) =>
        error?.code === "nav.resource_unknown"
        && error?.field === "navItems[0].children[0]"
        && /is a pageId, not a site resourceId/u.test(error.message),
    );
    assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
  });

  await testContext.test("a tree whose targets all exist still pushes", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      "nav.json": { siteId: SITE_ID, navItems: treeTargeting(resourceIdFor(STORY_PAGE_ID)) },
    });
    const wire = api([
      NAV_PAGES_ROUTE,
      { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
      { method: "PUT", pattern: NAVIGATION, reply: (call) => ({ navItems: call.body.navItems }) },
    ]);
    const { invocation } = invoke(workspace, wire, { verb: "nav push" });
    const result = await navPush(invocation);
    assert.equal(result.navigation.items, 2);
    assert.equal(wire.matching("PUT", NAVIGATION).length, 1);
  });

  // A page list the CLI could not fully enumerate must produce no refusal at
  // all: an incomplete set would reject valid trees, and a false refusal here
  // is worse than the server's vague one.
  await testContext.test("an unenumerable page list skips the check rather than refusing", async (site) => {
    const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), "nav.json": { siteId: SITE_ID, navItems: treeTargeting(navId(9)) } });
    const wire = api([
      { method: "GET", pattern: PAGES_LIST, reply: { pages: [pageSummary()], nextPageToken: "more" } },
      { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
      { method: "PUT", pattern: NAVIGATION, reply: (call) => ({ navItems: call.body.navItems }) },
    ]);
    const { invocation, progress } = invoke(workspace, wire, { verb: "nav push" });
    await navPush(invocation);
    assert.equal(wire.matching("PUT", NAVIGATION).length, 1);
    assert.ok(progress.some((line) => line.includes("PAGE targets are not checked")));
  });
});

test("nav push refuses a workspace with no navigation file", async (site) => {
  const workspace = await fixture(site);
  const wire = api([]);
  const { invocation } = invoke(workspace, wire, { verb: "nav push" });
  await assert.rejects(
    navPush(invocation),
    (error) => error?.code === "nav.file_missing" && /pull/u.test(error.message),
  );
});
test("pages push and plan refuse a page whose body changed after the run listed it", async (context) => {
  const cta = { type: "componentBlock", attrs: { componentType: "cta", componentData: '{"heading":"Join","compact":{"borderWidth":0}}' } };
  const text = (value) => paragraphDocument(value).content[0];
  const about = "---\ntitle: About\npath: about\ndescription: Who we are.\n---\n\nA local edit.\n";
  for (const [name, change] of [
    ["an edit", (document) => document.content.push(text("More."))],
    ["removal of the last compact CTA", (document) => document.content.pop()],
    ["a source matched only by its path", undefined],
  ]) {
    await context.test(name, async (site) => {
      const body = { type: "doc", content: [text("Hello."), cta] };
      const summary = pageSummary({ bodyRevision: articleEndRevision("a") });
      let editable = summary.bodyRevision;
      const wire = api([
        { method: "GET", pattern: PAGES_LIST, reply: { pages: [summary], nextPageToken: "" } },
        { method: "GET", pattern: PAGE_BY_ID, reply: () => ({ ...summary, bodyRevision: editable,
          template: { templateType: summary.templateType, freeFormData: { body } } }) },
        { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
        { method: "GET", pattern: PRESENTATION, reply: formWidthPresentation() },
        { method: "PATCH", pattern: PAGE_BY_ID, reply: () => ({ ...summary, bodyRevision: articleEndRevision("c") }) },
      ]);
      const workspace = await fixture(site);
      await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
      const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
      let { file } = manifest.pages[0];
      if (change === undefined) {
        await rm(workspacePath(workspace, file));
        await writeWorkspaceFile(workspace.workspaceDir, ".taproot-site-manifest.json", Buffer.from(JSON.stringify({ ...manifest, pages: [] })));
        file = "pages/about.md";
        await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(about));
      } else {
        const document = await readWorkspaceJson(workspace, file);
        change(document);
        await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(JSON.stringify(document)));
      }
      const reads = () => wire.matching("GET", PAGE_BY_ID).length;

      editable = articleEndRevision("b");
      const before = reads();
      const refused = await cliRun(workspace, ["pages", "push"], wire);
      assert.equal(refused.result.error?.code, "pages.push_conflict", refused.stderr);
      assert.equal(refused.result.error?.field, file);
      assert.equal(reads(), before + 1);
      const planned = await cliRun(workspace, ["plan"], wire);
      assert.ok(planned.result.problems.some((problem) => problem.file === file && problem.code === "pages.push_conflict"), planned.stderr);
      assert.deepEqual(writes(wire), []);

      editable = summary.bodyRevision;
      const pushed = await cliRun(workspace, ["pages", "push"], wire);
      assert.equal(pushed.exitCode, 0, pushed.stderr);
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
    });
  }
});
