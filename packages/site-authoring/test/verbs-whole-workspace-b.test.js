import { requireManifestRoom, openSession, encodeTheme, assert, readFile, rm, stat, writeFile, path, test, CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS, CAPABILITY_LEGAL_DRAFTS, SITE_AUTHORING_CAPABILITIES, VERB_CAPABILITIES, LIMITS, saveCredential, computeFooterContentHash, computeFooterDraftHash, presentationManifestEntry, approve, footerPush, VERB_HANDLERS, pagesPush, validateAndLintThemePair, pull, status, themePush, internalPageObservedRevisionFile, MANIFEST_VERSION, pageContentKey, WORKSPACE_LIMITS, workspaceContentHash, writeWorkspaceFile, writeWorkspaceJson, SITE_ID, ABOUT_PAGE_ID, STORY_PAGE_ID, NEW_PAGE_ID, LEGAL_PAGE_ID, IMAGE_ID, BODY_MARKER, DEFAULT_SITE_THEME, REAL_CONTENT, fixture, workspacePath, readWorkspaceJson, readWorkspaceText, workspaceHas, jsonResponse, violation, api, invoke, paragraphDocument, contentStub, resourceIdFor, pageSummary, freeFormPageDetail, PAGES_LIST, PAGE_BY_ID, TAG_CAPABILITIES_PATH, PUBLISH_DRAFTS, PAGES_COLLECTION, AUTHORING_V3_PAGES, authoringV3Capabilities, NAVIGATION, AUTHORS, PRIVACY_FACTS, AUTHOR_BY_HANDLE, SETTINGS, FOOTER_SETTINGS, PRESENTATION, PRESENTATION_REVISION, NEXT_PRESENTATION_REVISION, REQUEST_UPLOAD, manifestFixture, agentTheme, themeWorkspace, authorableFooter, footerWorkspace, presentationReply, presentationSaveReply, sectionIn, ctaIn, ABOUT_MARKDOWN, trackedAboutEntry, trackedRoutes, PUSH_WORKSPACE, draftSummary, pushRoutes, TYPED_SOURCES, typedCreateRoutes, DISPLAY_AUTHORS, displayAuthorSite, displayAuthorSource, REPLACED_FILE_WORKSPACE, CONTACT_FORM_ID, runSite, wholeWorkspace, siteRoutes, cliRun, writes, WORKSPACE_CONTACT_FORM, committedLostSave, routesHolding, JANE, OWNER_MEMBER, authorsRoute, ABOUT_RESOURCE_ID, OTHER_RESOURCE_ID, BYLINE_WORKSPACE, authorsSite, LEGAL_SOURCE, legalDocument, PRIVATE_FACTS, legalRoutes, legalPush, failureCodes, newPagesFixture, legalApprovalFixture, FRONT_MATTER_FIVE, LINE_TWELVE_PAGE, pageRuns, plainSection, USAGE_ABOUT, BAD_DECORATION_PAGE, USAGE_PAGE_ENTRY, usageWorkspace, usageRuns, recordFor, personRoutes, pulledPersonPage, metaSet, LINKEDIN, GITHUB, signIn, exchangeReporting, sentToSite, wideAuthor } from "../test-support/verbs-harness.js";


test("authors list and add ask for the content capability; set also asks for deployments", () => {
  assert.deepEqual(VERB_CAPABILITIES["authors list"], [CAPABILITY_CONTENT]);
  assert.deepEqual(VERB_CAPABILITIES["authors add"], [CAPABILITY_CONTENT]);
  // A byline change on a published author queues a deployment (TR01401).
  assert.deepEqual(VERB_CAPABILITIES["authors set"], [CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS]);
});

test("authors add sends the link page, link url and image, resolving a path through the manifests", async (site) => {
  const workspace = await fixture(site, BYLINE_WORKSPACE);
  const byPath = authorsSite();
  const byAddress = authorsSite();

  const page = await cliRun(
    workspace,
    ["authors", "add", "jane-doe", "--name", "Jane Doe", "--link-page", "/about", "--image", "media/jane.jpg"],
    api(byPath.routes),
  );
  const address = await cliRun(
    workspace,
    // Padded on purpose: the site stores the address trimmed, so it is sent that way.
    ["authors", "add", "jane-doe", "--name", "Jane Doe", "--link-url", " https://example.com/jane ", "--image", IMAGE_ID],
    api(byAddress.routes),
  );

  assert.equal(page.exitCode, 0, page.stderr);
  assert.equal(address.exitCode, 0, address.stderr);
  assert.deepEqual(byPath.listing.authors[0], {
    handle: "jane-doe",
    displayName: "Jane Doe",
    hasEmail: false,
    linkPageResourceId: ABOUT_RESOURCE_ID,
    imageId: IMAGE_ID,
  });
  assert.deepEqual(byAddress.listing.authors[0], {
    handle: "jane-doe",
    displayName: "Jane Doe",
    hasEmail: false,
    linkUrl: "https://example.com/jane",
    imageId: IMAGE_ID,
  });
  assert.equal(page.result.author.linkPageResourceId, ABOUT_RESOURCE_ID);
  assert.equal(page.result.author.imageId, IMAGE_ID);
  // authors.json is a read-only projection of what the site holds.
  const file = await readWorkspaceJson(workspace, "authors.json");
  assert.deepEqual(file.authors, [
    { handle: "jane-doe", displayName: "Jane Doe", linkUrl: "https://example.com/jane", imageId: IMAGE_ID, sameAs: [] },
  ]);
});

test("authors set sends only what was passed and clears with the no flags", async (site) => {
  const workspace = await fixture(site, BYLINE_WORKSPACE);
  const held = authorsSite([{
    handle: "jane-doe",
    displayName: "Jane Doe",
    hasEmail: true,
    linkUrl: "https://example.com/jane",
    imageId: IMAGE_ID,
  }]);
  const wire = api(held.routes);
  const set = (...args) => cliRun(workspace, ["authors", "set", "jane-doe", ...args], wire);
  const lastBody = () => wire.matching("PATCH", AUTHOR_BY_HANDLE).at(-1).body;

  // Each option type, one at a time: the rest stays out of the request.
  assert.equal((await set("--link-page", "about")).exitCode, 0);
  assert.deepEqual(lastBody(), { linkPageResourceId: ABOUT_RESOURCE_ID });
  assert.equal((await set("--link-page", OTHER_RESOURCE_ID)).exitCode, 0);
  assert.deepEqual(lastBody(), { linkPageResourceId: OTHER_RESOURCE_ID });
  assert.equal((await set("--link-url", "https://example.com/next")).exitCode, 0);
  assert.deepEqual(lastBody(), { linkUrl: "https://example.com/next" });
  assert.equal((await set("--name", " Jane Q. Doe ", "--email", "Jane@Example.COM")).exitCode, 0);
  assert.deepEqual(lastBody(), { displayName: "Jane Q. Doe", email: "jane@example.com" });
  assert.equal((await set("--image", "./media/jane.jpg")).exitCode, 0);
  assert.deepEqual(lastBody(), { imageId: IMAGE_ID });

  // Clearing sends an explicit empty value for each cleared field.
  const cleared = await set("--no-link", "--no-image", "--no-email");
  assert.equal(cleared.exitCode, 0, cleared.stderr);
  assert.deepEqual(lastBody(), { linkPageResourceId: "", linkUrl: "", imageId: "", email: "" });
  assert.deepEqual(cleared.result.author, { handle: "jane-doe", displayName: "Jane Q. Doe", hasEmail: false, sameAs: [] });
  assert.deepEqual((await readWorkspaceJson(workspace, "authors.json")).authors, [
    { handle: "jane-doe", displayName: "Jane Q. Doe", sameAs: [] },
  ]);
});

test("authors add on an existing handle compares the name and only the byline options passed", async (site) => {
  const workspace = await fixture(site, BYLINE_WORKSPACE);
  const taken = (author) => {
    const held = authorsSite([author]);
    return api([
      ...held.routes.filter((route) => route.method !== "POST"),
      {
        method: "POST",
        pattern: AUTHORS,
        reply: () => jsonResponse(violation("HandleTaken", "A site author with that handle already exists."), 400),
      },
    ]);
  };
  const jane = { ...JANE, linkPageResourceId: ABOUT_RESOURCE_ID, imageId: IMAGE_ID };
  const add = (...args) => cliRun(workspace, ["authors", "add", "jane-doe", "--name", "Jane Doe", ...args], taken(jane));

  // A repeat that passes no byline option leaves the held link and image alone.
  const bare = await add();
  assert.equal(bare.exitCode, 0, bare.stderr);
  assert.equal(bare.result.existing, true);
  // Matching values pass, whether the page was named by path or by id.
  assert.equal((await add("--link-page", "about", "--image", "media/jane.jpg")).result.existing, true);
  assert.equal((await add("--link-page", ABOUT_RESOURCE_ID)).result.existing, true);

  // A passed value that differs is refused and points at authors set.
  for (const args of [
    ["--link-page", OTHER_RESOURCE_ID],
    ["--link-url", "https://example.com/jane"],
    ["--image", "66666666-6666-4666-8666-666666666666"],
  ]) {
    const refused = await add(...args);
    assert.equal(refused.exitCode, 1, args.join(" "));
    assert.equal(refused.result.error.code, "authors.handle_taken");
    assert.match(refused.stderr, /authors set jane-doe/u);
  }
});

test("authors set refuses contradicting or empty options before any request, and an unknown path", async (site) => {
  const workspace = await fixture(site, BYLINE_WORKSPACE);
  const wire = api(authorsSite().routes);
  for (const [args, code] of [
    [["authors", "set", "jane-doe"], "authors.set_empty"],
    [["authors", "set", "jane-doe", "--link-page", "about", "--link-url", "https://example.com"], "authors.link_conflict"],
    [["authors", "set", "jane-doe", "--no-link", "--link-url", "https://example.com"], "authors.link_conflict"],
    [["authors", "set", "jane-doe", "--no-link", "--link-page", "about"], "authors.link_conflict"],
    [["authors", "add", "jane-doe", "--name", "J", "--link-page", "about", "--link-url", "https://example.com"], "authors.link_conflict"],
    [["authors", "set", "jane-doe", "--no-image", "--image", "media/jane.jpg"], "authors.image_conflict"],
    [["authors", "set", "jane-doe", "--no-email", "--email", "j@example.com"], "authors.email_conflict"],
    [["authors", "set", "jane-doe", "--link-page", "no-such-page"], "authors.link_page_unknown"],
    [["authors", "set", "jane-doe", "--link-url", "  "], "authors.link_url_invalid"],
    [["authors", "add", "jane-doe", "--name", "J", "--image", "media/missing.jpg"], "authors.image_unknown"],
    [["authors", "set", "Not A Handle", "--name", "J"], "authors.handle_invalid"],
  ]) {
    const run = await cliRun(workspace, args, wire);
    assert.equal(run.exitCode, 2, `${args.join(" ")}: ${run.stderr}`);
    assert.equal(run.result.error.code, code, args.join(" "));
  }
  assert.deepEqual(wire.calls, []);
});

test("authors set and add map the site's refusals and an unknown handle to stable codes", async (site) => {
  const workspace = await fixture(site);
  const refusing = (method, pattern, field) =>
    api([{ method, pattern, reply: () => jsonResponse(violation(field), 400) }]);
  for (const [field, code] of [
    ["Link", "authors.link_conflict"],
    ["LinkUrl", "authors.link_url_invalid"],
    ["LinkPageResourceId", "authors.link_page_unknown"],
    ["ImageId", "authors.image_unknown"],
    ["SameAs", "authors.same_as_invalid"],
    ["Deployment", "authors.deployment_refused"],
  ]) {
    const set = await cliRun(
      workspace,
      ["authors", "set", "jane-doe", "--name", "Jane"],
      refusing("PATCH", AUTHOR_BY_HANDLE, field),
    );
    assert.equal(set.exitCode, 1, field);
    assert.equal(set.result.error.code, code, field);
    const add = await cliRun(
      workspace,
      ["authors", "add", "jane-doe", "--name", "Jane", "--link-url", "https://example.com"],
      refusing("POST", AUTHORS, field),
    );
    assert.equal(add.result.error.code, code, field);
  }

  const unknown = await cliRun(workspace, ["authors", "set", "nobody", "--name", "Nobody"], api(authorsSite().routes));
  assert.equal(unknown.exitCode, 1);
  assert.equal(unknown.result.error.code, "authors.handle_unknown");
});

test("an author round trip: authors add, author: front matter, push sends it, pull records it", async (site) => {
  const listing = { authors: [JANE], members: [OWNER_MEMBER] };
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "authors.json": {
      siteId: SITE_ID,
      authors: [{ handle: "jane-doe", displayName: "Jane Doe" }],
      members: [OWNER_MEMBER],
    },
    "pages/hello.md": "---\ntitle: Hello\npath: hello\nauthor: Jane-Doe\n---\n\nHello.\n",
  });
  const posted = [];
  const wire = api([
    authorsRoute(listing),
    { method: "GET", pattern: PAGES_LIST, reply: () => ({ pages: posted.map((entry) => entry.summary), nextPageToken: "" }) },
    {
      method: "POST",
      pattern: PAGES_COLLECTION,
      reply: (call) => {
        const summary = draftSummary(NEW_PAGE_ID, call.body.path, { authorRef: call.body.author ?? "" });
        posted.push({ summary });
        return summary;
      },
    },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "GET", pattern: PAGE_BY_ID, reply: () => freeFormPageDetail(NEW_PAGE_ID, "Hello.") },
  ]);

  const result = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation,
  );

  assert.equal(result.pages.created, 1);
  // The folded reference is what travels, and the page is not reported as authorless.
  assert.equal(wire.matching("POST", PAGES_COLLECTION)[0].body.author, "jane-doe");
  assert.equal(result.pages.authorless, undefined);
  assert.equal(result.pages.items[0].author, "jane-doe");
  let manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  let record = manifest.pages.find((entry) => entry.pageId === NEW_PAGE_ID);
  assert.equal(record.author, "jane-doe");
  assert.equal(record.baseline.author, "jane-doe");

  // A second push of the same source repeats nothing: not even the author.
  const again = await pagesPush(
    invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation,
  );
  assert.equal(again.pages.unchanged, 1);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 1);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);

  // Pull records the author the site reports, and keeps the Markdown source.
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  record = manifest.pages.find((entry) => entry.pageId === NEW_PAGE_ID);
  assert.equal(record.author, "jane-doe");
  assert.equal(record.baseline.author, "jane-doe");
  assert.equal(record.file, "pages/hello.md");
});

test("a page created without an author is listed, with how to credit one (TR01196)", async (site) => {
  const workspace = await fixture(site, PUSH_WORKSPACE);
  const wire = api(pushRoutes());
  const { invocation, progress } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });

  const result = await pagesPush(invocation);

  assert.deepEqual(result.pages.authorless, { total: 1, items: [{ file: "pages/about.md", path: "about" }] });
  assert.equal(wire.matching("POST", PAGES_COLLECTION)[0].body.author, undefined);
  assert.ok(progress.some((line) => line.includes("created without an author") && line.includes("--author")));
});

test("a workspace of authorless pages keeps every content key it had, so nothing is resent", () => {
  // The key as it was computed before authors existed.
  const legacy = workspaceContentHash(
    Buffer.from(JSON.stringify([`sha256:${"1".repeat(64)}`, "About", "about", "Who we are", ""]), "utf8"),
  );
  assert.equal(
    pageContentKey(`sha256:${"1".repeat(64)}`, { title: "About", path: "about", description: "Who we are" }),
    legacy,
  );
  assert.equal(
    pageContentKey(`sha256:${"1".repeat(64)}`, { title: "About", path: "about", description: "Who we are", author: "" }),
    legacy,
  );
  assert.notEqual(
    pageContentKey(`sha256:${"1".repeat(64)}`, {
      title: "About",
      path: "about",
      description: "Who we are",
      author: "jane-doe",
    }),
    legacy,
  );
});

test("pages meta set --author fills a .pm.json page, pull keeps it, push sends it once", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER) };
  const wire = api([authorsRoute(), ...trackedRoutes(state)]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const set = await VERB_HANDLERS["pages meta set"](
    invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaAuthor: "Jane-Doe" }).invocation,
  );
  assert.equal(set.changed, true);
  assert.equal(set.page.author, "jane-doe");
  const entry = async () => (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages
    .find((page) => page.pageId === ABOUT_PAGE_ID);
  assert.equal((await entry()).author, "jane-doe");
  assert.equal((await entry()).baseline.author, undefined);

  // The site has not moved, so a pull keeps the edit instead of restoring "no author".
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal((await entry()).author, "jane-doe");

  await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  );
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).at(-1).body.author, "jane-doe");
  assert.equal((await entry()).baseline.author, "jane-doe");

  // Now the site holds it; nothing about authorship is resent.
  await pagesPush(
    invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
  );
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal((await entry()).author, "jane-doe");
  assert.equal((await entry()).baseline.author, "jane-doe");
});

test("pages meta set --author never replaces the author the site holds, and checks who it names", async (t) => {
  await t.test("a different author is a conflict", async (site) => {
    const workspace = await fixture(site);
    const wire = api([authorsRoute(), ...trackedRoutes({ body: paragraphDocument(BODY_MARKER), authorRef: "bob-smith" })]);
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    await assert.rejects(
      VERB_HANDLERS["pages meta set"](
        invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaAuthor: "jane-doe" }).invocation,
      ),
      (error) =>
        error?.code === "pages.author_conflict"
        && error.message.includes("pages meta set about --author bob-smith")
        && !error.message.includes('--author ""'),
    );
    // The same author is accepted and changes nothing.
    const same = await VERB_HANDLERS["pages meta set"](
      invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaAuthor: "Bob-Smith" }).invocation,
    );
    assert.equal(same.changed, false);
  });
  await t.test("someone authors.json does not know is only warned about, and text that is no reference is refused", async (site) => {
    const workspace = await fixture(site);
    const wire = api([authorsRoute(), ...trackedRoutes({ body: paragraphDocument(BODY_MARKER) })]);
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    const { invocation, progress } = invoke(workspace, wire, {
      verb: "pages meta set",
      metaPagePath: "about",
      metaAuthor: "ghost@example.com",
    });
    const result = await VERB_HANDLERS["pages meta set"](invocation);
    // Offline, authors.json is only as fresh as the last pull: the name may be newer.
    assert.equal(result.changed, true);
    assert.equal(result.page.author, "ghost@example.com");
    assert.equal(result.authorWarnings.total, 1);
    assert.equal(result.authorWarnings.items[0].code, "pages.author_unverified");
    assert.ok(progress.some((line) => line.includes("not in authors.json")));
    await assert.rejects(
      VERB_HANDLERS["pages meta set"](
        invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaAuthor: "Not A Handle" })
          .invocation,
      ),
      (error) => error?.code === "pages.author_invalid",
    );
  });
  await t.test("an empty --author drops a pending author, and never asks the site to remove one", async (site) => {
    const workspace = await fixture(site);
    const state = { body: paragraphDocument(BODY_MARKER) };
    const wire = api([authorsRoute(), ...trackedRoutes(state)]);
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    const manifestEntry = async () => (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages
      .find((page) => page.pageId === ABOUT_PAGE_ID);

    await cliRun(workspace, ["pages", "meta", "set", "about", "--author", "jane-doe"], wire);
    assert.equal((await manifestEntry()).author, "jane-doe");
    const cleared = await cliRun(workspace, ["pages", "meta", "set", "about", "--author", ""], wire);
    assert.equal(cleared.exitCode, 0, cleared.stderr);
    assert.equal(cleared.result.changed, true);
    assert.equal(cleared.result.page.author, undefined);
    assert.equal((await manifestEntry()).author, undefined);
    // Nothing pending any more: saying so again changes nothing.
    const again = await cliRun(workspace, ["pages", "meta", "set", "about", "--author", ""], wire);
    assert.equal(again.result.changed, false);

    // Once the site holds an author, only the app changes it.
    state.authorRef = "bob-smith";
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    assert.equal((await manifestEntry()).author, "bob-smith");
    const refused = await cliRun(workspace, ["pages", "meta", "set", "about", "--author", ""], wire);
    assert.equal(refused.exitCode, 1);
    assert.equal(refused.result.error.code, "pages.author_conflict");
    assert.equal((await manifestEntry()).author, "bob-smith");
  });
  await t.test("a pull keeps a pending author the site disagrees with, and says how to settle it", async (site) => {
    const workspace = await fixture(site);
    const state = { body: paragraphDocument(BODY_MARKER) };
    const wire = api([authorsRoute(), ...trackedRoutes(state)]);
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    await cliRun(workspace, ["pages", "meta", "set", "about", "--author", "jane-doe"], wire);

    // Someone credited the page in the app after the pending edit was made.
    state.authorRef = "bob-smith";
    const { invocation, progress } = invoke(workspace, wire, { verb: "pull" });
    await pull(invocation);

    const entry = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages
      .find((page) => page.pageId === ABOUT_PAGE_ID);
    assert.equal(entry.author, "jane-doe");
    assert.equal(entry.baseline.author, "bob-smith");
    const notice = progress.find((line) => line.includes("Kept the local author"));
    assert.ok(notice?.includes("'bob-smith'"), progress.join("\n"));
    assert.ok(notice.includes("pages meta set about --author bob-smith"));
  });
  await t.test("a Markdown page points at its front matter", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
      "pages/about.md": ABOUT_MARKDOWN,
    });
    await assert.rejects(
      VERB_HANDLERS["pages meta set"](
        invoke(workspace, api([]), { verb: "pages meta set", metaPagePath: "about", metaAuthor: "jane-doe" })
          .invocation,
      ),
      (error) => error?.code === "pages.meta_markdown",
    );
  });
  await t.test("--author reaches the verb from the command line", async (site) => {
    const workspace = await fixture(site);
    const wire = api([authorsRoute(), ...trackedRoutes({ body: paragraphDocument(BODY_MARKER) })]);
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    const run = await cliRun(workspace, ["pages", "meta", "set", "about", "--author", "jane-doe"], wire);
    assert.equal(run.exitCode, 0, run.stderr);
    assert.equal(run.result.page.author, "jane-doe");
    const empty = await cliRun(workspace, ["pages", "meta", "set", "about", "--author"], wire);
    assert.equal(empty.exitCode, 2);
  });
});

test("pages push refuses an author it can already tell is wrong, before anything is sent", async (t) => {
  const markdown = (author) => `---\ntitle: Hello\npath: hello\nauthor: ${author}\n---\n\nHello.\n`;
  const recorded = { authors: [{ handle: "jane-doe", displayName: "Jane" }], members: [OWNER_MEMBER] };
  const codes = async (site, author, { withAuthors = true, routes = [], dryRun = false } = {}) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      ...(withAuthors ? { "authors.json": { siteId: SITE_ID, ...recorded } } : {}),
      "pages/hello.md": markdown(author),
    });
    const wire = api([...routes, ...pushRoutes()]);
    const error = await pagesPush(
      invoke(workspace, wire, { verb: "pages push", dryRun, content: contentStub().module }).invocation,
    ).then(() => undefined, (caught) => caught);
    return { workspace, error, wire, codes: [error?.code, ...(error?.problems ?? []).map((problem) => problem.code)] };
  };
  await t.test("text that is no reference", async (site) => {
    const { codes: found, wire } = await codes(site, "Not A Handle");
    assert.ok(found.includes("pages.author_invalid"), found.join());
    assert.deepEqual(writes(wire), []);
  });
  await t.test("someone neither authors.json nor the site lists", async (site) => {
    const { codes: found, wire } = await codes(site, "ghost-writer", { routes: [authorsRoute()] });
    assert.ok(found.includes("pages.author_unknown"), found.join());
    assert.deepEqual(writes(wire), []);
    // Asked once, however the miss was found.
    assert.equal(wire.matching("GET", AUTHORS).length, 1);
  });
  await t.test("a stale authors.json is refreshed from the site before anyone is refused", async (site) => {
    const added = { handle: "john-doe", displayName: "John Doe", hasEmail: false };
    const { workspace, error, wire } = await codes(site, "john-doe", {
      routes: [authorsRoute({ authors: [JANE, added], members: [OWNER_MEMBER] })],
    });
    assert.equal(error, undefined);
    assert.equal(wire.matching("POST", PAGES_COLLECTION)[0].body.author, "john-doe");
    assert.deepEqual((await readWorkspaceJson(workspace, "authors.json")).authors.map((author) => author.handle), [
      "jane-doe",
      "john-doe",
    ]);
  });
  await t.test("a dry run asks the site but writes no authors.json", async (site) => {
    const added = { handle: "john-doe", displayName: "John Doe", hasEmail: false };
    const route = authorsRoute({ authors: [JANE, added], members: [OWNER_MEMBER] });
    const stale = await codes(site, "john-doe", { routes: [route], dryRun: true });
    assert.equal(stale.error, undefined);
    assert.deepEqual(writes(stale.wire), []);
    assert.deepEqual(
      (await readWorkspaceJson(stale.workspace, "authors.json")).authors.map((author) => author.handle),
      ["jane-doe"],
    );
    const missing = await codes(site, "john-doe", { routes: [route], withAuthors: false, dryRun: true });
    assert.equal(missing.error, undefined);
    assert.equal(await workspaceHas(missing.workspace, "authors.json"), false);
  });
  await t.test("a listed author needs no request for the list", async (site) => {
    const { error, wire } = await codes(site, "Jane-Doe");
    assert.equal(error, undefined);
    assert.equal(wire.matching("GET", AUTHORS).length, 0);
    assert.equal(wire.matching("POST", PAGES_COLLECTION)[0].body.author, "jane-doe");
  });
  await t.test("with no authors.json the site is asked, and a list it cannot give leaves the name to the site", async (site) => {
    const refused = await codes(site, "ghost-writer", { withAuthors: false, routes: [authorsRoute()] });
    assert.ok(refused.codes.includes("pages.author_unknown"), refused.codes.join());
    assert.deepEqual(writes(refused.wire), []);

    const unreadable = await codes(site, "ghost-writer", {
      withAuthors: false,
      routes: [{ method: "GET", pattern: AUTHORS, reply: () => jsonResponse({ code: 5, message: "not found" }, 404) }],
    });
    assert.equal(unreadable.error, undefined);
    assert.equal(unreadable.wire.matching("POST", PAGES_COLLECTION)[0].body.author, "ghost-writer");
  });
  await t.test("a different author than the page already has", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([
        trackedAboutEntry({ author: "bob-smith", baseline: { author: "bob-smith" } }),
      ]),
      "authors.json": { siteId: SITE_ID, ...recorded },
      "pages/about.md": ABOUT_MARKDOWN.replace("description:", "author: jane-doe\ndescription:"),
    });
    const wire = api(pushRoutes({
      live: [pageSummary({
        pageId: ABOUT_PAGE_ID,
        path: "about",
        title: "About us",
        authorRef: "bob-smith",
        authorDisplayName: "Bob Smith",
      })],
    }));
    const error = await pagesPush(
      invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation,
    ).then(() => undefined, (caught) => caught);
    const found = [error?.code, ...(error?.problems ?? []).map((problem) => problem.code)];
    assert.ok(found.includes("pages.author_conflict"), found.join());
    assert.deepEqual(writes(wire), []);
    // A Markdown page is told to fix its front matter.
    const conflict = (error.problems ?? [error]).find((problem) => problem.code === "pages.author_conflict");
    assert.match(conflict.message, /front matter/u);
    assert.match(conflict.message, /bob-smith/u);
  });
  await t.test("an author the site dropped (a discarded draft) is sent again with the next edit", async (site) => {
    const workspace = await fixture(site);
    const state = { body: paragraphDocument(BODY_MARKER), authorRef: "jane-doe" };
    const wire = api([authorsRoute(), ...trackedRoutes(state)]);
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    await VERB_HANDLERS["pages meta set"](
      invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "about", metaDescription: "Small." }).invocation,
    );
    const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
    manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID).author = "jane-doe";
    await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    // The app discarded the draft that carried the author: the site credits nobody now.
    state.authorRef = "";
    await writeFile(
      workspacePath(workspace, "pages/about.pm.json"),
      `${JSON.stringify(paragraphDocument("edited here"), undefined, 2)}\n`,
    );
    await pagesPush(
      invoke(workspace, wire, { verb: "pages push", pagePaths: ["about"], content: contentStub().module }).invocation,
    );
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).at(-1).body.author, "jane-doe");
  });
  await t.test("a .pm.json page is told to use pages meta set, not to edit its source", async (site) => {
    const workspace = await fixture(site);
    const wire = api([authorsRoute(), ...trackedRoutes({ body: paragraphDocument(BODY_MARKER), authorRef: "bob-smith" })]);
    await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
    // An unsent `pages meta set --author jane-doe` that the site has since overtaken.
    const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
    manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID).author = "jane-doe";
    await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    const before = writes(wire).length;

    const error = await pagesPush(
      invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation,
    ).then(() => undefined, (caught) => caught);

    const conflict = (error?.problems ?? [error]).find((problem) => problem?.code === "pages.author_conflict");
    assert.ok(conflict, String(error?.code));
    assert.match(conflict.message, /pages meta set about --author bob-smith/u);
    // Clearing is refused once the site holds an author, so it is not offered.
    assert.doesNotMatch(conflict.message, /--author ""/u);
    assert.doesNotMatch(conflict.message, /remove the author from the page's source/u);
    assert.equal(writes(wire).length, before);
  });
});

test("the site's two author refusals reach the operator under their documented codes", async (t) => {
  for (const [field, code] of [["AuthorUnknown", "pages.author_unknown"], ["AuthorConflict", "pages.author_conflict"]]) {
    await t.test(field, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture([]),
        "pages/hello.md": "---\ntitle: Hello\npath: hello\nauthor: jane-doe\n---\n\nHello.\n",
      });
      const wire = api([
        // The site lists her, so the refusal below is the site's own, reached on a race.
        authorsRoute(),
        { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
        {
          method: "POST",
          pattern: PAGES_COLLECTION,
          reply: () => jsonResponse(violation(field, "No site author or member who can create pages is named 'jane-doe'."), 400),
        },
      ]);
      await assert.rejects(
        pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation),
        (error) => error?.code === code && error.message.includes("jane-doe"),
      );
    });
  }
});

test("a pulled site records each page's author on its manifest entry, and a former member's page records none", async (site) => {
  const workspace = await fixture(site);
  const state = { body: paragraphDocument(BODY_MARKER), authorRef: "owner@example.com" };
  const wire = api([authorsRoute(), ...trackedRoutes(state)]);

  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  assert.deepEqual(result.authors, { file: "authors.json", authors: 1, members: 1 });
  const entry = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages
    .find((page) => page.pageId === ABOUT_PAGE_ID);
  assert.equal(entry.author, "owner@example.com");
  assert.equal(entry.baseline.author, "owner@example.com");
});

test("validate cannot prove an author absent from a stale authors.json, so it warns instead of refusing", async (site) => {
  const files = (author) => ({
    "authors.json": { siteId: SITE_ID, authors: [{ handle: "jane-doe", displayName: "Jane" }], members: [] },
    "pages/about.md": `---\ntitle: About us\npath: about\nauthor: ${author}\n---\n\nHello.\n`,
  });
  const known = await fixture(site, wholeWorkspace({ uploaded: true, files: files("jane-doe") }));
  const passed = await cliRun(known, ["validate"]);
  assert.equal(passed.exitCode, 0, passed.stderr);
  assert.equal(passed.result.authorWarnings, undefined);

  // The name may have been added since authors.json was written: flagged, not refused.
  const unknown = await fixture(site, wholeWorkspace({ uploaded: true, files: files("ghost-writer") }));
  const warned = await cliRun(unknown, ["validate"]);
  assert.equal(warned.exitCode, 0, warned.stderr);
  assert.equal(warned.result.authorWarnings.total, 1);
  assert.deepEqual(
    { code: warned.result.authorWarnings.items[0].code, file: warned.result.authorWarnings.items[0].file },
    { code: "pages.author_unverified", file: "pages/about.md" },
  );

  // What it can prove offline it still refuses.
  const malformed = await fixture(site, wholeWorkspace({ uploaded: true, files: files("Not A Handle") }));
  const failed = await cliRun(malformed, ["validate"]);
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.result.error.code, "pages.author_invalid");
});

test("validate, plan and push refuse reusable placements in a legal body before writing", async (site) => {
  const legal = legalDocument();
  legal.data.body.content.push({ type: "componentBlock", attrs: { componentType: "form", componentData: { reusableKey: "signup" } } });
  const files = wholeWorkspace({ uploaded: true, files: { [LEGAL_SOURCE]: legal } });
  files[".taproot-site-manifest.json"].pages.push({ file: LEGAL_SOURCE, title: "Terms", path: "terms", workspaceMode: "editable" });
  const workspace = await fixture(site, files);
  for (const verb of ["validate", "pages push", "plan"]) {
    const wire = api(siteRoutes());
    const result = await cliRun(workspace, verb.split(" "), wire);
    const codes = verb === "plan" ? result.result.problems?.map((p) => p.code) : failureCodes(result.result.error);
    assert.ok(codes?.includes("pages.reusable_block_location"), JSON.stringify(result.result));
    assert.deepEqual(writes(wire), []);
  }
});

test("legal new scaffolds each supported document without a site request", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  for (const type of ["privacy", "terms", "cookies", "disclosures"]) {
    const result = await cliRun(workspace, ["legal", "new", type]);
    assert.equal(result.exitCode, 0, result.stderr);
    const { page } = result.result;
    const source = await readWorkspaceJson(workspace, page.file);
    assert.equal(source.template, "legal");
    assert.equal(source.data.documentKey, type);
    assert.equal(source.data.documentRole, "other_notice");
    assert.equal(source.data.material, false);
    assert.equal(page.path, `/${type}`);
    assert.equal(source.data.factsHash, undefined);
  }
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  const duplicate = await cliRun(workspace, ["legal", "new", "privacy"]);
  assert.equal(duplicate.result.error.code, "legal.source_exists");
  const invalid = await cliRun(workspace, ["legal", "new", "unknown"]);
  assert.equal(invalid.result.error.code, "legal.type_invalid");
});

test("legal new leaves an in-progress scaffold and its manifest alone", async (site) => {
  const lock = ".taproot-site-legal-new.lock";
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files: { [lock]: "{}" } }));
  const before = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const result = await cliRun(workspace, ["legal", "new", "terms"]);
  assert.equal(result.result.error.code, "legal.new_busy");
  assert.equal(await workspaceHas(workspace, lock), true);
  assert.equal(await workspaceHas(workspace, "pages/terms.pm.json"), false);
  assert.deepEqual(await readWorkspaceJson(workspace, ".taproot-site-manifest.json"), before);
});

test("legal new respects a path claimed by another Markdown file", async (site) => {
  const source = `---
path: privacy
title: Existing policy
---

My policy.
`;
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files: { "pages/policy.md": source } }));
  const result = await cliRun(workspace, ["legal", "new", "privacy"]);
  assert.equal(result.result.error.code, "legal.source_exists");
  assert.equal(await readWorkspaceText(workspace, "pages/policy.md"), source);
  assert.equal(await workspaceHas(workspace, "pages/privacy.pm.json"), false);
});

test("privacy starters only group newsletter practices as active when sending is enabled", async (site) => {
  for (const value of ["enabled", "disabled", "unknown"]) {
    const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
    const facts = [
      { key: "newsletter.enabled", value, detail: "Newsletter status." },
      { key: "newsletter.confirmation", value: "email-confirmation", detail: "Confirm by email." },
      { key: "newsletter.engagement", value: "recipient-open-and-click", detail: "Opens and clicks." },
    ];
    const wire = api([{ method: "GET", pattern: PRIVACY_FACTS, reply: { ...PRIVATE_FACTS, facts } }]);
    const result = await cliRun(workspace, ["legal", "new", "privacy", "--starter"], wire);
    assert.equal(result.exitCode, 0, result.stderr);
    const source = await readWorkspaceJson(workspace, result.result.page.file);
    const nodes = source.data.body.content;
    const title = nodes.findLast(node => node.type === "heading").content[0].text;
    assert.equal(title, value === "enabled" ? "Enabled or established" : "Unknown or conditional");
    assert.ok(nodes.at(-2).content[0].text.endsWith("Confirm by email."));
    assert.ok(nodes.at(-1).content[0].text.endsWith("Opens and clicks."));
  }
});

test("a legal starter records the site facts and preserves the reviewed stamp through the granted draft round trip", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  const state = { exists: false, path: "terms", document: legalDocument(), revision: "v1:1111111111111111" };
  let enabled;
  const create = legalRoutes(state).find(route => route.method === "POST" && route.pattern === PAGES_COLLECTION);
  const wire = api([
    authorsRoute(),
    { method: "GET", pattern: PRIVACY_FACTS, reply: PRIVATE_FACTS },
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: () => authoringV3Capabilities(enabled) },
    { ...create, pattern: AUTHORING_V3_PAGES },
    ...legalRoutes(state),
  ]);
  const facts = await cliRun(workspace, ["legal", "facts", "--json"], wire);
  assert.equal(facts.exitCode, 0, facts.stderr);
  assert.deepEqual(facts.result.privacy, PRIVATE_FACTS);
  const result = await cliRun(workspace, ["legal", "new", "terms", "--starter"], wire);
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.result.page.factsHash, PRIVATE_FACTS.factsHash);
  const ownership = await cliRun(workspace, ["pages", "meta", "set", "terms", "--author", "jane-doe"]);
  assert.equal(ownership.exitCode, 0, ownership.stderr);
  const source = await readWorkspaceJson(workspace, LEGAL_SOURCE);
  const starter = source.data.body.content.map(({ type, content }) => [type, content[0].text]);
  const sections = starter.filter(([type]) => type === "heading").map(([, text]) => text);
  assert.deepEqual(sections, ["Taproot processing to review", "Enabled or established", "Disabled or absent", "Unknown or conditional"]);
  for (const [heading, detail] of [
    ["Enabled or established", "Test hosting practice."],
    ["Disabled or absent", "IndexNow is off."],
    ["Unknown or conditional", "Log retention is unknown."],
  ]) {
    const headingIndex = starter.findIndex(([, text]) => text === heading);
    assert.ok(starter[headingIndex + 1][1].endsWith(detail));
  }

  await assert.rejects(legalPush(workspace, wire, false, { pagePaths: ["terms"] }),
    (error) => failureCodes(error).includes("pages.legal_grant_required"));
  for (enabled of [undefined, false]) {
    await assert.rejects(legalPush(workspace, wire, true, { pagePaths: ["terms"] }),
      { code: "authoring.v3_writes_unavailable" });
  }
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(wire.matching("POST", AUTHORING_V3_PAGES).length, 0);
  enabled = true;
  const saved = await legalPush(workspace, wire, true, { pagePaths: ["terms"] });
  assert.equal(saved.pages.created, 1);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  const sent = wire.matching("POST", AUTHORING_V3_PAGES)[0].body;
  assert.equal(sent.author, "jane-doe");
  assert.equal(sent.displayAuthor, undefined);
  assert.equal(sent.template.legalDocumentData.factsHash, PRIVATE_FACTS.factsHash);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal((await readWorkspaceJson(workspace, LEGAL_SOURCE)).data.factsHash, PRIVATE_FACTS.factsHash);
});

test("a path-scoped push of a large batch bounds its approval step instead of naming every page (TR01485 F10)", async (site) => {
  // Sixty paths of about 140 characters would make a step of more than 8 KiB if every one were named.
  const paths = Array.from({ length: 60 }, (_, index) => `section/${"a".repeat(120)}-${String(index).padStart(2, "0")}`);
  const { files, routes } = newPagesFixture(paths);
  const workspace = await fixture(site, files);
  const wire = api(routes);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", pagePaths: paths, content: contentStub().module });
  const result = await pagesPush(invocation);

  assert.equal(result.pages.created, 60);
  assert.ok(Buffer.byteLength(result.nextStep, "utf8") <= 2 * 1024, `${result.nextStep.length} characters`);
  assert.match(result.nextStep, /^approve the pages you passed to pages push, a few paths at a time, then check the selected pages/u);
  assert.ok(!result.nextStep.includes(paths[0]));
});

test("a retried path-scoped push names the page saved before the failure as well as the page it saved now (TR01485 F10)", async (site) => {
  const paths = ["notes/one", "notes/two"];
  const { files, routes, state } = newPagesFixture(paths);
  const workspace = await fixture(site, files);
  const wire = api(routes);
  const push = () => pagesPush(invoke(workspace, wire, { verb: "pages push", pagePaths: paths, content: contentStub().module }).invocation);

  state.refuse = "notes/two";
  await assert.rejects(push());
  assert.deepEqual(state.created, ["notes/one"]);

  state.refuse = undefined;
  const retried = await push();
  assert.equal(retried.pages.created, 1);
  assert.equal(retried.pages.unchanged, 1);
  // The page saved before the failure still holds its draft, so approving only the one saved now would leave it behind.
  assert.match(retried.nextStep, /^approve notes\/one notes\/two, then check the selected pages/u);
});

test("a path-scoped push of a legal page sends the author to the app, not to approve (TR01485 F10)", async (site) => {
  const workspace = await fixture(site);
  const state = { document: legalDocument(), revision: "v1:1111111111111111" };
  const wire = api(legalRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  await writeFile(workspacePath(workspace, LEGAL_SOURCE), `${JSON.stringify(legalDocument("Edited"), undefined, 2)}\n`);
  const pushed = await legalPush(workspace, wire, true, { pagePaths: ["terms"] });
  assert.equal(pushed.pages.updated, 1);
  assert.equal(pushed.nextStep, "approve and publish it in the app");
});

test("pages meta set on a legal page points to the legal grant push and the app, not approve (TR01485 F10)", async (site) => {
  const workspace = await fixture(site);
  const wire = api(legalRoutes({ document: legalDocument(), revision: "v1:1111111111111111" }));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const { invocation, progress } = invoke(workspace, wire, { verb: "pages meta set", metaPagePath: "terms", metaTitle: "Terms of use" });
  const set = await VERB_HANDLERS["pages meta set"](invocation);
  assert.equal(set.changed, true);
  assert.equal(set.nextStep, "taproot-site --legal-drafts pages push terms, then approve and publish it in the app");
  assert.ok(progress.some((line) => line.endsWith(`Next: ${set.nextStep}.`)), progress.join("\n"));
  assert.doesNotMatch(set.nextStep, /approve terms|deploy/u);
});

test("legal pull, edit and push preserves identity and the revision baseline", async (site) => {
  const workspace = await fixture(site);
  const state = { document: legalDocument(), revision: "v1:1111111111111111" };
  const wire = api(legalRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const pulled = await readWorkspaceJson(workspace, LEGAL_SOURCE);
  assert.deepEqual(pulled, legalDocument());
  assert.deepEqual((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].legal,
    { documentKey: "terms", documentRole: "other_notice" });
  assert.equal((await legalPush(workspace, wire, false)).pages.unchanged, 1);
  state.revision = "v1:2222222222222222";
  assert.equal((await legalPush(workspace, wire, false)).pages.unchanged, 1);
  state.revision = "v1:1111111111111111";
  await writeFile(workspacePath(workspace, LEGAL_SOURCE), `${JSON.stringify(legalDocument("Edited"), undefined, 2)}\n`);
  await assert.rejects(legalPush(workspace, wire, false), (error) => failureCodes(error).includes("pages.legal_grant_required"));
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  assert.equal((await legalPush(workspace, wire, true)).pages.updated, 1);
  assert.deepEqual(wire.matching("PATCH", PAGE_BY_ID)[0].body.template.legalDocumentData, legalDocument("Edited").data);
  assert.equal("displayDate" in wire.matching("PATCH", PAGE_BY_ID)[0].body, false);
});

test("pull refuses a pending page entry that a site page or a missing file would make it discard", async (t) => {
  const sources = [
    ["legal", `${JSON.stringify(legalDocument("Local draft"), undefined, 2)}\n`],
    ["malformed", '{ "template": "legal", unfinished'],
    ["missing", undefined],
  ];
  for (const remote of ["legal", "ordinary"]) {
    for (const [source, local] of sources) {
      await t.test(`${source} source with ${remote} remote`, async (site) => {
        const workspace = await fixture(site, {
          ".taproot-site-manifest.json": manifestFixture([{ file: LEGAL_SOURCE, path: "terms", title: "Local terms" }]),
          ...(local === undefined ? {} : { [LEGAL_SOURCE]: local }),
          "nav.json": "local navigation sentinel\n",
        });
        const manifestBefore = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
        const wire = api(remote === "ordinary" ? [{ method: "GET", pattern: PAGES_LIST,
          reply: { pages: [pageSummary({ path: "terms" })], nextPageToken: "" } }]
          : legalRoutes({ exists: true, document: legalDocument("Remote draft"), revision: "v1:1111111111111111" }));
        await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation),
          (error) => error.code === "pages.source_conflict" && error.field === LEGAL_SOURCE);
        assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), manifestBefore);
        assert.equal(await readWorkspaceText(workspace, "nav.json"), "local navigation sentinel\n");
        if (local === undefined) {
          assert.equal(await workspaceHas(workspace, LEGAL_SOURCE), false);
          assert.equal(wire.calls.length, 0);
        } else {
          assert.equal(await readWorkspaceText(workspace, LEGAL_SOURCE), local);
        }
      });
    }
  }
});

test("pull keeps a never-saved page entry and its file when no site page holds its path", async (t) => {
  const entries = [
    ["legal", LEGAL_SOURCE, `${JSON.stringify(legalDocument("Local draft"), undefined, 2)}\n`, /--legal-drafts pages push/u],
    ["ordinary", "pages/new.pm.json", paragraphDocument("An ordinary pending draft"), /pages push'\.$/u],
  ];
  for (const [name, file, local, reminder] of entries) {
    for (const pageId of [undefined]) {
      await t.test(`${name} pending draft with pageId ${pageId}`, async (site) => {
        const entry = { pageId, file, path: name === "legal" ? "terms" : "new", title: "Pending" };
        const workspace = await fixture(site, {
          ".taproot-site-manifest.json": manifestFixture([entry]),
          [file]: typeof local === "string" ? local : `${JSON.stringify(local, undefined, 2)}\n`,
        });
        const sourceBefore = await readWorkspaceText(workspace, file);
        const wire = api(legalRoutes({ exists: false, document: legalDocument("Remote draft"), revision: "v1:1111111111111111" }));
        const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
        assert.equal(result.keptPendingPages.count, 1);
        assert.deepEqual(result.keptPendingPages.items, [{ file, path: entry.path }]);
        assert.match(result.keptPendingPages.reminder, reminder);
        assert.equal(await readWorkspaceText(workspace, file), sourceBefore);
        const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
        const [kept] = manifest.pages.filter((page) => page.file === file);
        assert.deepEqual([kept.file, kept.path, kept.title, kept.pageId], [file, entry.path, entry.title, pageId]);
      });
    }
  }
});

test("pull counts every manifest entry in its summary and says how many were kept pending (TR01420)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ file: "pages/new.pm.json", path: "new", title: "Pending" }]),
    "pages/new.pm.json": paragraphDocument("An ordinary pending draft"),
  });
  const saved = Array.from({ length: 4 }, (_, index) => pageSummary({
    pageId: `4444444${index}-4444-4444-8444-444444444444`,
    path: `saved-${index}`,
    title: `Saved ${index}`,
  }));
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: saved, nextPageToken: "" } },
    { method: "GET", pattern: PAGE_BY_ID, reply: (call) => freeFormPageDetail(call.pathname.split("/").pop(), BODY_MARKER) },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "pull" });
  await pull(invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages.length, 5);
  assert.ok(progress.includes(`Wrote ${".taproot-site-manifest.json"} describing 5 pages (1 kept pending).`), progress.join("\n"));
});

test("pull refuses to give a remote page the file of a kept pending draft, fallback included", async (site) => {
  const fallback = `pages/${LEGAL_PAGE_ID}.pm.json`;
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      { file: LEGAL_SOURCE, path: "other", title: "Other" },
      { file: fallback, path: "new", title: "New" },
    ]),
    [LEGAL_SOURCE]: paragraphDocument("First draft"),
    [fallback]: paragraphDocument("Second draft"),
  });
  const manifestBefore = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
  const draftBefore = await readWorkspaceText(workspace, fallback);
  const wire = api(legalRoutes({ exists: true, document: legalDocument("Remote draft"), revision: "v1:1111111111111111" }));
  await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error.code === "pages.source_conflict");
  assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), manifestBefore);
  assert.equal(await readWorkspaceText(workspace, fallback), draftBefore);
});

test("pull compares kept pending files case-insensitively before giving a remote page a name", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ file: "pages/TERMS.pm.json", path: "other", title: "Other" }]),
    ["pages/TERMS.pm.json"]: paragraphDocument("Draft"),
  });
  const wire = api(legalRoutes({ exists: true, document: legalDocument("Remote draft"), revision: "v1:1111111111111111" }));
  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const files = manifest.pages.map((page) => page.file.toLowerCase());
  assert.equal(new Set(files).size, files.length);
  assert.equal(result.keptPendingPages.count, 1);
});

test("pull refuses before any write when kept pending entries would push the manifest past its bound", () => {
  const pending = Array.from({ length: 40 }, (_, index) => ({ file: `pages/${index}.pm.json`, path: "p".repeat(250000) }));
  assert.throws(() => requireManifestRoom(pending, []), (error) => error.code === "pull.manifest_too_large");
  assert.doesNotThrow(() => requireManifestRoom(pending.slice(0, 2), []));
});

test("pull counts known form catalog rows toward its manifest byte bound", () => {
  const summary = { title: "example" };
  const metadataBytes = Buffer.byteLength(JSON.stringify(summary)) + 512;
  const pendingEntry = { file: "pages/next.md", path: "next", title: "" };
  const entryBytes = Buffer.byteLength(JSON.stringify(pendingEntry));
  const catalog = { forms: [{ formId: CONTACT_FORM_ID, key: "contact", name: "Contact", version: 1 }] };
  const compactBytes = Buffer.byteLength(JSON.stringify({ pageBlockCatalog: catalog }));
  pendingEntry.title = "x".repeat(WORKSPACE_LIMITS.manifestBytes - metadataBytes - entryBytes - compactBytes - 1);
  const pending = [pendingEntry];
  assert.doesNotThrow(() => requireManifestRoom(pending, [summary]));
  assert.throws(() => requireManifestRoom(pending, [summary], catalog),
    (error) => error.code === "pull.manifest_too_large");
});

test("pull refuses a pending entry with a pageId that is not canonical, and says how to repair it", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: "not-a-canonical-page-id", file: "pages/new.pm.json", path: "new", title: "New" }]),
    "pages/new.pm.json": paragraphDocument("Draft"),
  });
  const wire = api([]);
  await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error.code === "pages.source_conflict" && /Remove the pageId/u.test(error.message));
  assert.equal(wire.calls.length, 0);
});

test("pull checks a pending Markdown source's front-matter path against the site's pages", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ file: "pages/new.md", path: "new", title: "New" }]),
    "pages/new.md": "---\ntitle: New\npath: terms\n---\n\nBody\n",
  });
  const wire = api(legalRoutes({ exists: true, document: legalDocument("Remote draft"), revision: "v1:1111111111111111" }));
  await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error.code === "pages.source_conflict" && error.field === "pages/new.md");
});

test("pull reports a kept Markdown draft under the path its front matter declares", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ file: "pages/new.md", path: "stale", title: "New" }]),
    "pages/new.md": "---\ntitle: New\npath: fresh\n---\n\nBody\n",
  });
  const wire = api(legalRoutes({ exists: false, document: legalDocument("Remote draft"), revision: "v1:1111111111111111" }));
  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.deepEqual(result.keptPendingPages.items, [{ file: "pages/new.md", path: "fresh" }]);
});

test("pull refuses a pending entry that names a file that is not a page source", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ file: "nav.json", path: "new", title: "New" }]),
    "nav.json": "local navigation sentinel\n",
  });
  const wire = api([]);
  await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error.code === "pages.source_conflict" && error.field === "nav.json");
  assert.equal(wire.calls.length, 0);
});

test("pull keeps the count but trims the item list of kept pending pages to the output budget", async (site) => {
  const entries = Array.from({ length: 200 }, (_, index) => ({
    file: `pages/${"d".repeat(100)}-${index}.pm.json`, path: `new-${"p".repeat(400)}-${index}`, title: "New",
  }));
  const files = { ".taproot-site-manifest.json": manifestFixture(entries) };
  for (const entry of entries) files[entry.file] = paragraphDocument("Draft");
  const workspace = await fixture(site, files);
  const wire = api(legalRoutes({ exists: false, document: legalDocument("Remote draft"), revision: "v1:1111111111111111" }));
  const result = await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(result.keptPendingPages.count, 200);
  assert.equal(result.keptPendingPages.itemsTruncated, true);
  assert.ok(result.keptPendingPages.items.length < 200);
  assert.ok(Buffer.byteLength(JSON.stringify(result), "utf8") < 64 * 1024);
});

test("pull refuses a pending entry whose file is another page's tracked source", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      { pageId: LEGAL_PAGE_ID, resourceId: resourceIdFor(LEGAL_PAGE_ID), path: "terms", title: "Terms", file: LEGAL_SOURCE, sourceFormat: "pm-json", workspaceMode: "editable" },
      { file: LEGAL_SOURCE, path: "other", title: "Other" },
    ]),
    [LEGAL_SOURCE]: `${JSON.stringify(legalDocument("Local draft"), undefined, 2)}\n`,
  });
  const manifestBefore = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
  const wire = api(legalRoutes({ exists: true, document: legalDocument("Remote draft"), revision: "v1:1111111111111111" }));
  await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation),
    (error) => error.code === "pages.source_conflict" && error.field === LEGAL_SOURCE);
  assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), manifestBefore);
});

test("pull preserves incomplete pending page entries and unreadable source metadata", async (t) => {
  for (const scenario of [
    { name: "file and title without path", entry: { file: LEGAL_SOURCE, title: "Unfinished terms" }, local: '{ "template": "legal", unfinished' },
    { name: "file and path without title", entry: { file: LEGAL_SOURCE, path: "terms" } },
    { name: "file alone", entry: { file: LEGAL_SOURCE }, local: `${JSON.stringify(legalDocument("Local draft"))}\n` },
    { name: "title alone", entry: { title: "Unfinished terms" } },
    { name: "path alone", entry: { path: "terms" } },
    { name: "malformed declared metadata", entry: { file: null, title: null, path: [] } },
  ]) {
    await t.test(scenario.name, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture([scenario.entry]),
        ...(scenario.local === undefined ? {} : { [LEGAL_SOURCE]: scenario.local }),
        "nav.json": "local navigation sentinel\n",
      });
      const manifestBefore = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
      const wire = api([]);
      await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation),
        (error) => error.code === "pages.source_conflict"
          && error.field === (scenario.entry.file ?? ".taproot-site-manifest.json")
          && !error.message.includes("undefined"));
      assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), manifestBefore);
      assert.equal(await readWorkspaceText(workspace, "nav.json"), "local navigation sentinel\n");
      if (scenario.local === undefined) assert.equal(await workspaceHas(workspace, LEGAL_SOURCE), false);
      else assert.equal(await readWorkspaceText(workspace, LEGAL_SOURCE), scenario.local);
      assert.equal(wire.calls.length, 0);
    });
  }
});

test("pull protects unowned legal and unreadable sources from any fresh remote destination", async (t) => {
  for (const scenario of [
    { name: "legal metadata-only upgrade", legalRemote: true, metadataOnly: true, local: legalDocument("Local draft") },
    { name: "ordinary remote over loose legal source", local: legalDocument("Local draft") },
    { name: "ordinary remote over malformed JSON", local: '{ "template": "legal", unfinished' },
    { name: "ordinary remote over JSON beyond the read bound", local: `"${"x".repeat(WORKSPACE_LIMITS.documentBytes)}"` },
    { name: "legal remote over ordinary source", legalRemote: true, local: paragraphDocument("Local ordinary draft") },
  ]) {
    await t.test(scenario.name, async (site) => {
      const local = typeof scenario.local === "string" ? scenario.local : `${JSON.stringify(scenario.local, undefined, 2)}\n`;
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture(scenario.metadataOnly ? [{
          pageId: LEGAL_PAGE_ID, path: "terms", title: "Terms", templateType: "TEMPLATE_TYPE_LEGAL", workspaceMode: "metadata-only",
        }] : []),
        [LEGAL_SOURCE]: local,
        "nav.json": "local navigation sentinel\n",
      });
      const manifestBefore = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
      const wire = api(scenario.legalRemote
        ? legalRoutes({ document: legalDocument("Remote draft"), revision: "v1:1111111111111111" })
        : [{ method: "GET", pattern: PAGES_LIST, reply: { pages: [pageSummary({ path: "terms" })], nextPageToken: "" } }]);
      await assert.rejects(pull(invoke(workspace, wire, { verb: "pull" }).invocation),
        (error) => error.code === "pages.source_conflict" && error.field === LEGAL_SOURCE);
      assert.equal(await readWorkspaceText(workspace, LEGAL_SOURCE), local);
      assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), manifestBefore);
      assert.equal(await readWorkspaceText(workspace, "nav.json"), "local navigation sentinel\n");
      assert.equal(wire.matching("GET", PAGE_BY_ID).length, 0);
    });
  }
});

test("pull upgrades a legal metadata-only entry when its new source does not exist", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{
      pageId: LEGAL_PAGE_ID, path: "terms", title: "Terms", templateType: "TEMPLATE_TYPE_LEGAL", workspaceMode: "metadata-only",
    }]),
  });
  const wire = api(legalRoutes({ document: legalDocument("Remote draft"), revision: "v1:1111111111111111" }));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].pageId, LEGAL_PAGE_ID);
  assert.equal(manifest.pages[0].workspaceMode, "editable");
  assert.equal(manifest.pages[0].file, LEGAL_SOURCE);
  assert.deepEqual(await readWorkspaceJson(workspace, LEGAL_SOURCE), legalDocument("Remote draft"));
});

test("pull keeps local edits to a tracked legal source when the remote page is unchanged", async (site) => {
  const workspace = await fixture(site);
  const state = { document: legalDocument(), revision: "v1:1111111111111111" };
  const wire = api(legalRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const local = `${JSON.stringify(legalDocument("Local draft"), undefined, 2)}\n`;
  await writeFile(workspacePath(workspace, LEGAL_SOURCE), local);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal(await readWorkspaceText(workspace, LEGAL_SOURCE), local);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages[0].pageId, LEGAL_PAGE_ID);
  assert.equal(manifest.pages[0].file, LEGAL_SOURCE);
});

test("legal create requires a grant before any ordinary page is written", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ file: LEGAL_SOURCE, path: "terms", title: "Terms" }]),
    [LEGAL_SOURCE]: legalDocument(),
    "pages/a.md": "---\ntitle: A\npath: a\n---\n\nA page.\n",
  });
  const state = { exists: false, document: legalDocument() };
  const wire = api(legalRoutes(state));
  await assert.rejects(legalPush(workspace, wire, false), (error) => failureCodes(error).includes("pages.legal_grant_required"));
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  const created = await legalPush(workspace, wire, true, { pagePaths: ["terms"] });
  assert.equal(created.pages.created, 1);
  assert.deepEqual(wire.matching("POST", PAGES_COLLECTION)[0].body.template.legalDocumentData, legalDocument().data);
});

test("a creator site's legal source with a Taproot-owned role is refused before any write; the platform legal site may use it (TR01433)", async (site) => {
  // The platform's canonical privacy notice: role privacy_notice, key and path privacy-notice.
  const owned = legalDocument(); owned.data.documentRole = "privacy_notice"; owned.data.documentKey = "privacy-notice";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ file: LEGAL_SOURCE, path: "privacy-notice", title: "Privacy notice" }]),
    [LEGAL_SOURCE]: owned,
  });
  const state = { exists: false, document: owned };
  const wire = api(legalRoutes(state));

  await assert.rejects(legalPush(workspace, wire, true), (error) => failureCodes(error).includes("pages.legal_role_taproot_owned"));
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  const offline = await cliRun(workspace, ["validate"]);
  assert.equal(offline.exitCode, 1);
  assert.ok(failureCodes(offline.result.error).includes("pages.legal_role_taproot_owned"), offline.stderr);

  // The platform legal site's sign-in carries the exception, at push and in offline validate.
  const invocation = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation;
  const session = await openSession(invocation);
  const created = await pagesPush({ ...invocation, resolvedSession: { ...session, legalDrafts: true, legalDraftPlatformSite: true } });
  assert.equal(created.pages.created, 1);
  assert.equal(created.pages.authorless, undefined);
  assert.equal(created.nextStep, "approve and publish it in the app");
  await saveCredential({ XDG_CONFIG_HOME: workspace.configHome }, {
    apiOrigin: "https://app.taproot.test",
    accountId: "eeee5555-ffff-4555-8555-aaaa55555555",
    key: "tr_live_legal_secret_never_display_this_value",
    keyId: "dddd4444-eeee-4444-8444-ffff44444444",
    keyPrefix: "tr_live_legal...",
    keyExpiresAt: "2099-01-01T00:00:00.000Z",
    purpose: "legal-drafts",
    siteId: SITE_ID,
    capabilities: [...SITE_AUTHORING_CAPABILITIES, CAPABILITY_LEGAL_DRAFTS],
    legalDraftPlatformSite: true,
  }, { now: () => 1_700_000_000_000 });
  const platform = await cliRun(workspace, ["validate"]);
  // The fixture has no theme, which validate reports; the page sources were checked and the role passed.
  const codes = failureCodes(platform.result.error);
  assert.ok(codes.includes("theme.settings_missing"), platform.stderr);
  assert.equal(codes.includes("pages.legal_role_taproot_owned"), false, platform.stderr);
});

test("legal edits refuse changed identity or revision before a write", async (site) => {
  const workspace = await fixture(site);
  const state = { document: legalDocument(), revision: "v1:1111111111111111" };
  const wire = api(legalRoutes(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  for (const field of ["documentKey", "documentRole"]) {
    const edited = legalDocument("Edited"); edited.data[field] = "different";
    await writeFile(workspacePath(workspace, LEGAL_SOURCE), `${JSON.stringify(edited)}\n`);
    await assert.rejects(legalPush(workspace, wire, true), (error) => failureCodes(error).includes("pages.legal_identity"));
  }
  await writeFile(workspacePath(workspace, LEGAL_SOURCE), `${JSON.stringify(legalDocument("Edited"))}\n`);
  state.document.data.documentRole = "privacy_notice";
  await assert.rejects(legalPush(workspace, wire, true), (error) => failureCodes(error).includes("pages.legal_identity"));
  state.document.data.documentRole = "other_notice";
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  manifest.pages[0].path = "renamed-terms";
  await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), `${JSON.stringify(manifest)}\n`);
  await assert.rejects(legalPush(workspace, wire, true), (error) => failureCodes(error).includes("pages.legal_identity"));
  manifest.pages[0].path = "terms";
  await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), `${JSON.stringify(manifest)}\n`);
  state.revision = "v1:2222222222222222";
  await assert.rejects(legalPush(workspace, wire, true), (error) => failureCodes(error).includes("pages.push_conflict"));
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("bare approve stages ordinary drafts and reports skipped legal drafts", async (site) => {
  const { workspace, wire } = await legalApprovalFixture(site);
  const { invocation, progress } = invoke(workspace, wire, { verb: "approve" });
  const result = await approve(invocation);
  assert.deepEqual(wire.matching("POST", PUBLISH_DRAFTS).map((call) => call.body.pageIds), [[ABOUT_PAGE_ID]]);
  assert.equal(result.approved.total, 1);
  assert.deepEqual(result.approved.items.map((item) => item.pageId), [ABOUT_PAGE_ID]);
  assert.deepEqual(result.skipped, { total: 1, items: [{
    pageId: LEGAL_PAGE_ID, path: "terms", status: "PAGE_STATUS_PUBLISHED", reason: "legal_requires_app",
  }] });
  assert.ok(progress.includes("Skipping 1 legal draft; approve it in the app."));
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.pages.find((entry) => entry.pageId === ABOUT_PAGE_ID).pendingApproval, false);
  assert.equal(manifest.pages.find((entry) => entry.pageId === LEGAL_PAGE_ID).hasDraft, true);
});

test("explicitly naming a legal page refuses the whole approval selection", async (site) => {
  for (const legalHasDraft of [true, false]) {
    const { workspace, wire } = await legalApprovalFixture(site, { legalHasDraft });
    await assert.rejects(approve(invoke(workspace, wire, { verb: "approve", pagePaths: ["about", "terms"] }).invocation),
      (error) => error.code === "approve.legal_not_allowed");
    assert.equal(wire.matching("POST", PUBLISH_DRAFTS).length, 0);
  }
});

test("bare approve reports an all-legal selection without publishing", async (site) => {
  const { workspace, wire } = await legalApprovalFixture(site, { ordinary: false });
  const { invocation, progress } = invoke(workspace, wire, { verb: "approve" });
  const result = await approve(invocation);
  assert.deepEqual(result.approved, { total: 0, items: [] });
  assert.equal(result.skipped.total, 1);
  assert.equal(result.skipped.items[0].reason, "legal_requires_app");
  assert.equal(result.nextStep, "approve legal drafts in the app");
  assert.ok(progress.includes("Skipping 1 legal draft; approve it in the app."));
  assert.ok(progress.some((line) => line.includes("approve the skipped legal drafts in the app")));
  assert.equal(wire.matching("POST", PUBLISH_DRAFTS).length, 0);
});


test("plan and apply block a legal draft without a grant before any step writes", async (site) => {
  const files = wholeWorkspace({ files: { [LEGAL_SOURCE]: legalDocument() } });
  files[".taproot-site-manifest.json"].pages.push({ file: LEGAL_SOURCE, path: "terms", title: "Terms" });
  const workspace = await fixture(site, files);
  const wire = api(siteRoutes());
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.exitCode, 0, planned.stderr);
  assert.equal(planned.result.ready, false);
  assert.ok(planned.result.problems.some((problem) => problem.code === "pages.legal_grant_required"));
  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.exitCode, 1);
  assert.ok([applied.result.error.code, ...(applied.result.error.problems ?? []).map((problem) => problem.code)]
    .includes("pages.legal_grant_required"));
  assert.deepEqual(writes(wire), []);
});



test("footer push strips presentation context and restores unpushed local choices after the server reply", async context => {
  for (const local of [undefined, "", "new-local-context"]) {
    await context.test(String(local), async site => {
      const footer = authorableFooter();
      if (local !== undefined) footer.context = local;
      const workspace = await fixture(site, footerWorkspace(footer));
      const wire = api([{
        method: "POST",
        pattern: FOOTER_SETTINGS,
        reply: call => {
          assert.equal("context" in call.body.footerSettings, false);
          return { footerSettings: { ...call.body.footerSettings, context: "stored-context" } };
        },
      }]);
      await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);
      const saved =
        (await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json")).settings.footerSettings;
      assert.equal(saved.context, local || undefined);
      const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
      assert.equal(manifest.footer.expectedDraftHash, computeFooterDraftHash(saved));
      assert.equal(manifest.footer.expectedContentHash, computeFooterContentHash(saved));
    });
  }
});

test("theme push adopts a declared context and atomically repoints before dropping the old one", async site => {
  const files = themeWorkspace({ header: { context: "feature" }, footerSettings: { context: "feature" } });
  const currentStyle = structuredClone(files["settings/taproot-styles.json"].settings);
  for (const scheme of ["light", "dark"]) {
    const theme = files["settings/taproot-styles.json"].settings[`${scheme}Theme`];
    theme.contexts["new-context"] = theme.contexts.feature;
    delete theme.contexts.feature;
  }
  files["settings/site-header.json"].settings.context = "new-context";
  files["settings/site-publishing-preferences.json"].settings.footerSettings.context = "new-context";
  const workspace = await fixture(site, files);
  const wire = api([
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: presentationReply({
        styleSettings: {
          lightTheme: encodeTheme(currentStyle.lightTheme),
          darkTheme: encodeTheme(currentStyle.darkTheme),
        },
        headerSettings: { context: "feature" },
        footerSettings: { context: "feature" },
      }),
    },
    { method: "POST", pattern: PRESENTATION, reply: call => presentationSaveReply(call) },
  ]);
  const result = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  assert.equal(result.ok, true);
  const save = wire.matching("POST", PRESENTATION)[0];
  assert.equal(save.body.footerContext, "new-context");
  assert.equal(save.body.settings.find(write => write.setting === "context").value, "new-context");
});

test("deleting both context keys sends explicit clears and permits removing their declaration", async site => {
  const files = themeWorkspace();
  delete files["settings/site-header.json"].settings.context;
  delete files["settings/site-publishing-preferences.json"].settings.footerSettings.context;
  for (const scheme of ["light", "dark"]) {
    files["settings/taproot-styles.json"].settings[`${scheme}Theme`].contexts = {};
  }
  const workspace = await fixture(site, files);
  const wire = api([
    {
      method: "GET",
      pattern: PRESENTATION,
      reply: presentationReply({
        headerSettings: { context: "feature" },
        footerSettings: { context: "feature" },
        styleSettings: {
          lightTheme: encodeTheme(agentTheme(DEFAULT_SITE_THEME.light.theme)),
          darkTheme: encodeTheme(agentTheme(DEFAULT_SITE_THEME.dark.theme)),
        },
      }),
    },
    { method: "POST", pattern: PRESENTATION, reply: call => presentationSaveReply(call) },
  ]);
  await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  const save = wire.matching("POST", PRESENTATION)[0];
  assert.equal(save.body.footerContext, "");
  assert.equal(save.body.settings.find(write => write.setting === "context").value, "");
});

test("validate names unknown header, footer, listing card and place review contexts at their workspace fields", async context => {
  const fields = {
    header: "site-header.context",
    footer: "footerSettings.context",
    "listing cards": "site-publishing-preferences.listingCardContext",
    "place card": "site-publishing-preferences.placeCardContext",
    "place verdict": "site-publishing-preferences.placeVerdictContext",
    "save button": "site-publishing-preferences.saveButtonContext",
  };
  const preferenceFields = {
    "listing cards": "listingCardContext",
    "place card": "placeCardContext",
    "place verdict": "placeVerdictContext",
    "save button": "saveButtonContext",
  };
  for (const surface of Object.keys(fields)) {
    await context.test(surface, async site => {
      const files = wholeWorkspace({ uploaded: true });
      if (surface === "header") files["settings/site-header.json"].settings.context = "missing";
      else if (surface === "footer") files["settings/site-publishing-preferences.json"].settings.footerSettings.context = "missing";
      else files["settings/site-publishing-preferences.json"].settings[preferenceFields[surface]] = "missing";
      const workspace = await fixture(site, files);
      const result = await cliRun(workspace, ["validate"]);
      assert.equal(result.exitCode, 1);
      assert.equal(result.result.error.code, "settings.context_unknown");
      assert.equal(result.result.error.field, fields[surface]);
    });
  }
});

test("footer-context-only changes appear in dry-run and plan without a footer-content step", async site => {
  const files = wholeWorkspace({ uploaded: true });
  const workspace = await fixture(site, files);
  const held = await committedLostSave(workspace);
  held.sitePublishingPreferences.footerSettings.context = "";
  const wire = api(routesHolding(held));
  const dry = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  assert.deepEqual(dry.differences.find(entry => entry.file === "settings/site-publishing-preferences.json").paths, [
    "$.footerSettings.context",
  ]);
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.steps.find(entry => entry.step === "theme push").status, "ready");
  assert.equal(planned.result.steps.find(entry => entry.step === "footer push").status, "nothing to do");
});

test(
  "pre-context manifests refuse before footer hashes and planning",
  async context => {
    assert.equal(MANIFEST_VERSION, 8);
    for (const verb of ["validate", "plan", "theme push", "footer push"]) {
      await context.test(verb, async site => {
        const files = wholeWorkspace({ uploaded: true });
        files[".taproot-site-manifest.json"].manifestVersion = 7;
        files[".taproot-site-manifest.json"].footer.expectedContentHash = "a".repeat(64);
        const workspace = await fixture(site, files);
        const wire = api([]);
        const result = await cliRun(workspace, verb.split(" "), wire);
        assert.equal(result.result.error.code, "workspace.manifest_version");
        assert.equal(result.result.error.field, "manifestVersion");
        assert.equal(wire.calls.length, 0);
      });
    }
  },
);

test("pull followed by an unchanged theme push retains the stored header context", async site => {
  const local = themeWorkspace({ header: { context: "feature" } });
  const styles = local["settings/taproot-styles.json"].settings;
  const presentation = presentationReply({
    styleSettings: { ...styles, lightTheme: encodeTheme(styles.lightTheme), darkTheme: encodeTheme(styles.darkTheme) },
    brandSettings: local["settings/brand.json"].settings,
    headerSettings: local["settings/site-header.json"].settings,
    footerSettings: local["settings/site-publishing-preferences.json"].settings.footerSettings,
  });
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: PRESENTATION, reply: presentation },
    {
      method: "POST",
      pattern: PRESENTATION,
      reply: call => presentationSaveReply(call, { applied: false, revision: PRESENTATION_REVISION }),
    },
  ]);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal((await readWorkspaceJson(workspace, "settings/site-header.json")).settings.context, "feature");
  await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  assert.equal(
    wire.matching("POST", PRESENTATION)[0].body.settings.find(write => write.setting === "context").value,
    "feature",
  );
});


test("theme push sends each logo variant and clears deleted keys without changing footer content", async site => {
  const workspace = await fixture(site, themeWorkspace({ header: { logoVariant: "dark" }, footerSettings: { logoVariant: "light" } }));
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply() },
    { method: "POST", pattern: PRESENTATION, reply: call => presentationSaveReply(call) },
  ]);
  await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  let save = wire.matching("POST", PRESENTATION)[0];
  assert.equal(save.body.footerLogoVariant, "light");
  assert.equal(save.body.settings.find(write => write.setting === "logoVariant").value, "dark");
  const publishing = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  assert.equal(publishing.settings.footerSettings.logoVariant, "light");
  const header = await readWorkspaceJson(workspace, "settings/site-header.json");
  delete header.settings.logoVariant;
  delete publishing.settings.footerSettings.logoVariant;
  await writeFile(workspacePath(workspace, "settings/site-header.json"), JSON.stringify(header));
  await writeFile(workspacePath(workspace, "settings/site-publishing-preferences.json"), JSON.stringify(publishing));
  const clearWire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({ revision: NEXT_PRESENTATION_REVISION }) },
    { method: "POST", pattern: PRESENTATION, reply: call => presentationSaveReply(call) },
  ]);
  await themePush(invoke(workspace, clearWire, { verb: "theme push" }).invocation);
  save = clearWire.matching("POST", PRESENTATION)[0];
  assert.equal(save.body.footerLogoVariant, "");
  assert.equal(save.body.settings.find(write => write.setting === "logoVariant").value, "");
});

test("footer push strips the logo variant and keeps unpushed local presentation edits", async context => {
  for (const variant of [undefined, "", "light", "dark"]) {
    await context.test(String(variant), async site => {
      const footer = authorableFooter({ context: "unpublished-context", ...(variant === undefined ? {} : { logoVariant: variant }) });
      const workspace = await fixture(site, footerWorkspace(footer));
      const wire = api([{ method: "POST", pattern: FOOTER_SETTINGS, reply: call => {
        assert.equal("context" in call.body.footerSettings, false);
        assert.equal("logoVariant" in call.body.footerSettings, false);
        return { footerSettings: { ...call.body.footerSettings, context: "stored", logoVariant: "dark" } };
      } }]);
      await footerPush(invoke(workspace, wire, { verb: "footer push" }).invocation);
      const saved = (await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json")).settings.footerSettings;
      assert.equal(saved.context, "unpublished-context");
      assert.equal(saved.logoVariant, variant || undefined);
      assert.equal(saved.logoScale, footer.logoScale);
      assert.deepEqual(saved.brandAlignment, footer.brandAlignment);
      assert.deepEqual(saved.bottomAlignment, footer.bottomAlignment);
    });
  }
});

test("a footer variant-only edit is a theme step in dry-run and plan", async site => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  const held = await committedLostSave(workspace);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  manifest.presentation = presentationManifestEntry(held.revision);
  await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), JSON.stringify(manifest));
  const document = await readWorkspaceJson(workspace, "settings/site-publishing-preferences.json");
  document.settings.footerSettings.logoVariant = "dark";
  await writeFile(workspacePath(workspace, "settings/site-publishing-preferences.json"), JSON.stringify(document));
  const wire = api(routesHolding(held));
  const dry = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  assert.deepEqual(dry.differences.find(value => value.file === "settings/site-publishing-preferences.json").paths, ["$.footerSettings.logoVariant"]);
  const plan = await cliRun(workspace, ["plan"], wire);
  assert.equal(plan.result.steps.find(value => value.step === "theme push").status, "ready");
  assert.equal(plan.result.steps.find(value => value.step === "footer push").status, "nothing to do");
});

test("real page validation preserves evaluator coverage when the logo engine loader is unavailable", async site => {
  const files = wholeWorkspace({ uploaded: true });
  files["settings/taproot-styles.json"].settings.lightLogoId = IMAGE_ID;
  files["settings/taproot-styles.json"].settings.darkLogoId = NEW_PAGE_ID;
  files[".taproot-site-manifest.json"].appearance.imageIds = [IMAGE_ID, NEW_PAGE_ID];
  files[".taproot-site-manifest.json"].pagesTruncated = true;
  const workspace = await fixture(site, files);
  const ordinary = await cliRun(workspace, ["validate"]);
  assert.equal(ordinary.exitCode, 0, ordinary.stderr);
  let loads = 0;
  const unavailable = await cliRun(workspace, ["validate"], undefined, REAL_CONTENT, { loadLogoEngines: async () => { loads += 1; throw new Error("module unavailable"); } });
  assert.equal(unavailable.exitCode, 0, unavailable.stderr);
  assert.equal(loads, 1);
  assert.equal(unavailable.result.validated.themes, 2);
  assert.equal(unavailable.result.validated.pages.total, 2);
  assert.deepEqual(unavailable.result.findings.items.filter(value => value.rule !== "brand.logo_on_surface"), ordinary.result.findings.items.filter(value => value.rule !== "brand.logo_on_surface"));
  for (const name of ["deferredToDeployment", "checkedBySite", "checkedAtDeploy", "checkedInEditor", "imageCheckReason"]) assert.deepEqual(unavailable.result.siteChecks[name], ordinary.result.siteChecks[name], name);
  assert.deepEqual(unavailable.result.siteChecks.skipped, [
    ...ordinary.result.siteChecks.skipped,
    "brand.logo_on_surface",
  ]);
  for (const rule of ["link.page_missing", "a11y.image_default_missing", "form.key_unknown", "footer.word_breaks", "brand.logo_on_surface"]) assert.ok(unavailable.result.siteChecks.skipped.includes(rule));
  assert.equal(unavailable.result.siteChecks.ranOffline.filter(value => value === "brand.logo_on_surface").length, 1);

  const styles = await readWorkspaceJson(workspace, "settings/taproot-styles.json");
  delete styles.settings.lightTheme;
  await writeFile(workspacePath(workspace, "settings/taproot-styles.json"), JSON.stringify(styles));
  loads = 0;
  const refused = await cliRun(workspace, ["validate"], undefined, REAL_CONTENT, { loadLogoEngines: async () => { loads += 1; throw new Error("must not load"); } });
  assert.equal(refused.result.error.code, "theme.settings_missing");
  assert.equal(loads, 0);
});

test("settings-only validation merges real logo warnings with footer word findings", async site => {
  const words = Array.from({ length: 15 }, (_, index) => `Word${index}${"x".repeat(48)}`);
  const files = themeWorkspace({ style: { lightLogoId: IMAGE_ID, darkLogoId: NEW_PAGE_ID }, header: { logoVariant: "dark", context: "feature" }, footerSettings: { enabled: true, logoVariant: "light", asideBodyContent: { paragraphs: [{ runs: [{ text: words.join(" ") }] }] } } });
  for (const scheme of ["light", "dark"]) files["settings/taproot-styles.json"].settings[`${scheme}Theme`].contexts.feature.lightness = { surface: 0.1, raised1: 0.15, raised2: 0.2, raised3: 0.25, raised4: 0.3, text: 0.95, ink: 0.98 };
  files[".taproot-site-manifest.json"].appearance.imageIds = [IMAGE_ID, NEW_PAGE_ID];
  files[".taproot-site-manifest.json"].authoringSurface = "docs-presentation";
  const workspace = await fixture(site, files, { config: { authoringSurface: "docs-presentation" } });
  const checked = await cliRun(workspace, ["validate"]);
  assert.equal(checked.exitCode, 0, checked.stderr);
  assert.ok(checked.result.findings.items.some(value => value.rule === "footer.word_breaks"));
  const logos = checked.result.findings.items.filter(value => value.rule === "brand.logo_on_surface");
  assert.deepEqual(logos.map(value => [value.subject, value.detail]), [["footer", "light:light"], ["footer", "dark:light"]]);
  assert.equal(checked.result.findings.total, words.length + logos.length);
  assert.deepEqual(checked.result.siteChecks.ranOffline, ["footer.word_breaks", "brand.logo_on_surface"]);
  assert.equal(checked.result.siteChecks.checkedBySite, undefined);
});


test("a full page-workspace findings budget keeps totals when logo warnings do not fit", async site => {
  const pages = Object.fromEntries(Array.from({ length: 80 }, (_, index) => [`pages/budget-${index}.md`, `---\ntitle: Tiny\npath: budget-${index}\ndescription:\n---\n\n# Main\n\nWords.\n`]));
  const files = wholeWorkspace({ uploaded: true, files: pages });
  const styles = files["settings/taproot-styles.json"].settings;
  styles.lightLogoId = IMAGE_ID;
  styles.darkLogoId = NEW_PAGE_ID;
  for (const scheme of ["light", "dark"]) styles[`${scheme}Theme`].contexts.feature.lightness = { surface: 0.1, raised1: 0.15, raised2: 0.2, raised3: 0.25, raised4: 0.3, text: 0.95, ink: 0.98 };
  Object.assign(files["settings/site-header.json"].settings, { context: "feature", logoVariant: "light" });
  files[".taproot-site-manifest.json"].appearance.imageIds = [IMAGE_ID, NEW_PAGE_ID];
  const workspace = await fixture(site, files);
  const primary = await cliRun(workspace, ["validate"], undefined, REAL_CONTENT, { loadLogoEngines: async () => { throw new Error("skip logo step"); } });
  const combined = await cliRun(workspace, ["validate"]);
  assert.equal(primary.exitCode, 0, primary.stderr);
  assert.equal(combined.exitCode, 0, combined.stderr);
  assert.equal(primary.result.findings.truncated, true);
  assert.equal(combined.result.findings.truncated, true);
  assert.ok(Buffer.byteLength(JSON.stringify(combined.result.findings.items)) <= 8192);
  assert.equal(combined.result.findings.total, primary.result.findings.total + 2);
  assert.equal(combined.result.findings.warnings, primary.result.findings.warnings + 2);
  assert.deepEqual(combined.result.findings.items.slice(0, primary.result.findings.items.length), primary.result.findings.items);
});

test("validate fits CTA artwork advice into the bytes left by the complete workspace result", async (site) => {
  const target = LIMITS.githubOutputBytes - 1200;
  const bytes = (result) => Buffer.byteLength(JSON.stringify(result), "utf8");
  const prefix = `pages/${"n".repeat(190)}/`;
  const pageFile = (index, length, extra) =>
    `${prefix}${String(index).padStart(3, "0")}${"m".repeat(length + (index <= extra ? 1 : 0))}/page.md`;
  const pageSource = (index) => `---\ntitle: The community art gallery number ${index}\npath: gallery-${index}\n`
    + "description: A complete description of the community art gallery with enough detail to give context to visitors.\n"
    + `---\n\n# A gallery ${index}\n\nVisit the community gallery.\n`;
  const build = (length, extra = 0) => fixture(site, wholeWorkspace({
    uploaded: true,
    files: Object.fromEntries(Array.from({ length: 200 }, (_, offset) => {
      const index = offset + 1;
      return [pageFile(index, length, extra), pageSource(index)];
    })),
  }));
  const measuring = await cliRun(await build(1), ["validate"]);
  assert.equal(measuring.exitCode, 0, measuring.stderr);
  const growing = measuring.result.validated.pages.items.filter((item) => item.file.startsWith(prefix)).length;
  assert.ok(growing > 0);
  const length = 1 + Math.floor((target - bytes(measuring.result)) / growing);
  assert.ok(length > 1 && length < 240, `directory length ${length}`);
  const near = await cliRun(await build(length), ["validate"]);
  assert.equal(near.exitCode, 0, near.stderr);
  const extra = target - bytes(near.result);
  assert.ok(extra >= 0 && extra < growing, `remaining bytes ${extra}`);
  const workspace = await build(length, extra);
  const plain = await cliRun(workspace, ["validate"]);
  assert.equal(plain.exitCode, 0, plain.stderr);
  assert.equal(bytes(plain.result), target);

  const art = JSON.stringify({ heading: "Visit the gallery", decoration: { image: "media/studio.png", opacity: 1, artScrim: 0 } });
  const artwork = Array.from({ length: 24 }, () => `\n~~~component:cta\n${art}\n~~~\n`).join("");
  await writeFile(workspacePath(workspace, pageFile(1, length, extra)), pageSource(1) + artwork);
  const decorated = await cliRun(workspace, ["validate"]);
  assert.equal(decorated.exitCode, 0, decorated.stderr);
  const { ctaArtworkWarnings: warnings, ...existing } = decorated.result;
  assert.deepEqual(existing, plain.result);
  assert.equal(warnings.total, 48);
  assert.equal(warnings.truncated, true);
  assert.ok(warnings.items.length > 0 && warnings.items.length < warnings.total);
  assert.ok(bytes(decorated.result) <= LIMITS.githubOutputBytes);
});

test("a paint-only property that differs between schemes is silent, and a layout property still warns", async () => {
  const defaults = JSON.parse(await readFile(new URL("./fixtures/default-site-theme.json", import.meta.url), "utf8"));
  const lightTheme = { ...defaults.light.theme, componentProperties: {
    "--esp-heading-mark-height": "0.25em", "--esp-button-border-width": "0.0625rem" } };
  const darkTheme = { ...defaults.dark.theme, componentProperties: {
    "--esp-heading-mark-height": "0.125em", "--esp-button-border-width": "0.125rem" } };
  const { warnings } = await validateAndLintThemePair(lightTheme, darkTheme);
  const differs = warnings.filter((warning) => warning.startsWith("theme.component_property_scheme_differs:"));
  assert.equal(differs.some((warning) => warning.includes("--esp-heading-mark-height")), false, differs.join("\n"));
  assert.equal(differs.some((warning) => warning.includes("--esp-button-border-width")), true, differs.join("\n"));
});

// TR01476: a breadcrumb frame changes padding and border width, so it is compared as a frame, not color by color.
test("a breadcrumb frame set in one scheme warns, and recoloring a frame set in both stays quiet", async () => {
  const defaults = JSON.parse(await readFile(new URL("./fixtures/default-site-theme.json", import.meta.url), "utf8"));
  const background = "--esp-breadcrumb-background";
  const color = "--esp-breadcrumb-border-color";
  const width = "--esp-breadcrumb-border-width";
  const reflow = async (light, dark, { lightContext, darkContext } = {}) => {
    const lightTheme = { ...defaults.light.theme, componentProperties: light };
    const darkTheme = { ...defaults.dark.theme, componentProperties: dark };
    if (lightContext !== undefined) {
      lightTheme.contexts = { ...lightTheme.contexts, zone: { componentProperties: lightContext } };
      darkTheme.contexts = { ...darkTheme.contexts, zone: { componentProperties: darkContext ?? {} } };
    }
    const { warnings } = await validateAndLintThemePair(lightTheme, darkTheme);
    return warnings.filter((warning) => warning.startsWith("theme.component_property_scheme_differs:") && warning.includes("breadcrumb"));
  };

  // A fill in one scheme only adds inline padding there.
  const framedOnce = await reflow({ [background]: "--esp-color-layer-2" }, {});
  assert.equal(framedOnce.length, 1, framedOnce.join("\n"));
  assert.match(framedOnce[0], /root .*set in light but not in dark.*inline padding/u);
  // A border color in only one scheme adds padding and the default width.
  const colorOnce = await reflow({}, { [color]: "--esp-color-border" });
  assert.equal(colorOnce.length, 2, colorOnce.join("\n"));
  assert.ok(colorOnce.some((warning) => /set in dark but not in light/u.test(warning)));
  assert.ok(colorOnce.some((warning) => /effective --esp-breadcrumb-border-width.*0 in light and 0\.0625rem in dark/u.test(warning)));
  // Recoloring a frame that both schemes have stays quiet.
  assert.deepEqual(await reflow({ [color]: "--esp-color-border" }, { [color]: "--esp-color-link" }), []);
  assert.deepEqual(await reflow({ [background]: "--esp-color-layer-2" }, { [background]: "--esp-color-layer-1" }), []);
  // A fill-only crumb against a fill plus border color has the same padding but not the same border.
  const fillOnly = await reflow({ [background]: "--esp-color-layer-2" }, { [background]: "--esp-color-layer-2", [color]: "--esp-color-border" });
  assert.equal(fillOnly.length, 1, fillOnly.join("\n"));
  assert.match(fillOnly[0], /effective --esp-breadcrumb-border-width.*0 in light and 0\.0625rem in dark/u);
  // The default width is the same as an explicit 0.0625rem, so naming it in one scheme only is quiet.
  assert.deepEqual(await reflow({ [color]: "--esp-color-border", [width]: "0.0625rem" }, { [color]: "--esp-color-border" }), []);
  // A different explicit width still warns.
  assert.equal((await reflow({ [color]: "--esp-color-border", [width]: "0.125rem" }, { [color]: "--esp-color-border" })).length, 1);
  // A context is compared on what it inherits: a fill in only one scheme's context warns for that context.
  const inContext = await reflow({}, {}, { lightContext: { [background]: "--esp-color-layer-2" } });
  assert.equal(inContext.length, 1, inContext.join("\n"));
  assert.match(inContext[0], /contexts\.zone /u);
});

// TR01476: a header button frame with only a color gets Espalier's default width, so an explicit 0.0625rem in one
// scheme is the same frame.
test("a header button border width is compared as the effective frame width", async () => {
  const defaults = JSON.parse(await readFile(new URL("./fixtures/default-site-theme.json", import.meta.url), "utf8"));
  const color = "--esp-header-button-border-color";
  const width = "--esp-header-button-border-width";
  const reflow = async (light, dark) => {
    const { warnings } = await validateAndLintThemePair(
      { ...defaults.light.theme, componentProperties: light },
      { ...defaults.dark.theme, componentProperties: dark },
    );
    return warnings.filter((warning) => warning.startsWith("theme.component_property_scheme_differs:") && warning.includes(width));
  };
  assert.deepEqual(await reflow({ [color]: "--esp-color-border", [width]: "0.0625rem" }, { [color]: "--esp-color-border" }), []);
  const colorOnce = await reflow({}, { [color]: "--esp-color-border" });
  assert.equal(colorOnce.length, 1, colorOnce.join("\n"));
  assert.match(colorOnce[0], /effective --esp-header-button-border-width.*0 in light and 0\.0625rem in dark/u);
  assert.equal((await reflow({ [color]: "--esp-color-border", [width]: "0.125rem" }, { [color]: "--esp-color-border" })).length, 1);
});

test("a Markdown page's problem reports its file line in validate and both push modes, and stderr names it", async (site) => {
  const { runs } = await pageRuns(site, { "pages/notes.md": LINE_TWELVE_PAGE });
  for (const [name, { exitCode, result, stderr, wire }] of Object.entries(runs)) {
    assert.equal(exitCode, 1, name);
    assert.equal(result.error.code, "content.markdown_link", name);
    assert.match(result.error.problems[0].message, /\(line 12\)$/u, name);
    assert.deepEqual(
      result.error.problems.map(({ code, file, line }) => [code, file, line]),
      [["content.markdown_link", "pages/notes.md", 12]],
      name,
    );
    assert.match(stderr, /pages\/notes\.md link \[content\.markdown_link\].*\(line 12\)/u, name);
    if (wire !== undefined) assert.equal(writes(wire).length, 0, name);
  }
});

test("a free-form page reports every section decoration and background problem with its file and line", async (site) => {
  const decoration = ':::section {"decoration":{"image":"media/studio.png","repeat":true}}\nBody\n:::\n';
  const background = ':::section {"background":{"image":"media/studio.png","scrimStrength":"nope"}}\nBody\n:::\n';
  const { workspace, runs } = await pageRuns(site, {
    "pages/notes.md": `${FRONT_MATTER_FIVE}\n${decoration}${background}${decoration}`,
  });
  for (const [name, { exitCode, result, wire }] of Object.entries(runs)) {
    assert.equal(exitCode, 1, name);
    assert.equal(result.error.code, "content.attr_invalid", name);
    assert.deepEqual(
      result.error.problems.map(({ file, field, line }) => [file, field, line]),
      [
        ["pages/notes.md", "/attrs/decoration/repeat", 7],
        ["pages/notes.md", "/attrs/background/scrimStrength", 10],
        ["pages/notes.md", "/attrs/decoration/repeat", 13],
      ],
      name,
    );
    if (wire !== undefined) assert.equal(writes(wire).length, 0, name);
  }
  assert.match(await readWorkspaceText(workspace, "pages/notes.md"), /repeat/u);
});

test("a decoration problem and a later structural error are both reported, decoration first", async (site) => {
  const page = `${FRONT_MATTER_FIVE}\n:::section {"decoration":{"image":"media/studio.png","repeat":true}}\nBody\n:::\n\nTitle\n=====\n`;
  const { runs } = await pageRuns(site, { "pages/notes.md": page });
  for (const [name, { result }] of Object.entries(runs)) {
    assert.equal(result.error.code, "content.attr_invalid", name);
    assert.deepEqual(result.error.problems.map(({ code, line }) => [code, line]), [
      ["content.attr_invalid", 7],
      ["content.markdown_setext", 12],
    ], name);
  }
});

test("a page with only a structural error still gives one problem", async (site) => {
  const { runs } = await pageRuns(site, { "pages/notes.md": `${FRONT_MATTER_FIVE}\nTitle\n=====\n` });
  for (const [name, { result }] of Object.entries(runs)) {
    assert.deepEqual(result.error.problems.map(({ code, line }) => [code, line]), [["content.markdown_setext", 8]], name);
  }
});

test("a file with many bad section headers reports the count and truncation, not every problem", async (site) => {
  const header = ':::section {"background":{"image":"media/studio.png","scrimStrength":"nope"}}\nBody\n:::\n';
  const { runs } = await pageRuns(site, { "pages/notes.md": `${FRONT_MATTER_FIVE}\n${header.repeat(300)}` });
  for (const [name, { result }] of Object.entries(runs)) {
    assert.equal(result.error.problemCount, 300, name);
    assert.equal(result.error.problemsTruncated, true, name);
    assert.ok(result.error.problems.length < 300, name);
  }
});

test("an invalid .pm.json page keeps its file-qualified field and no line", async (site) => {
  const document = {
    type: "doc",
    content: [{ type: "section", attrs: { decoration: { image: "x", repeat: "sideways" } }, content: [{ type: "paragraph" }] }],
  };
  const { runs } = await pageRuns(
    site,
    { "pages/notes.pm.json": document },
    [{ file: "pages/notes.pm.json", title: "Notes", path: "notes", workspaceMode: "editable" }],
  );
  const { result } = runs.validate;
  assert.deepEqual(result.error.problems.map(({ field, line, file }) => [field, line, file]), [
    ["pages/notes.pm.json:/content/0/attrs/decoration/image", undefined, undefined],
    ["pages/notes.pm.json:/content/0/attrs/decoration/repeat", undefined, undefined],
    ["pages/notes.pm.json:doc", undefined, undefined],
  ]);
});

test("each context warning lists the pages and positions behind its counts in theme push and validate", async (site) => {
  const { pushed, validated } = await usageRuns(site, {
    "pages/about.md": USAGE_ABOUT,
    // The uncontexted first section still takes ordinal 1.
    "pages/index.pm.json": { type: "doc", content: [plainSection(), sectionIn("highlight"), ctaIn("riso-pink"), sectionIn("highlight")] },
  });
  const expectedHighlight = {
    items: [
      { file: "pages/about.md", kind: "section", position: 1 },
      { file: "pages/index.pm.json", kind: "section", position: 2 },
      { file: "pages/index.pm.json", kind: "section", position: 3 },
    ],
    total: 3,
    truncated: false,
  };
  const expectedPink = { items: [{ file: "pages/index.pm.json", kind: "cta", position: 1 }], total: 1, truncated: false };
  assert.equal(validated.exitCode, 0, validated.stderr);
  for (const [name, records] of [["push", pushed.statusWarningPaints], ["validate", validated.result.statusWarningPaints]]) {
    assert.deepEqual(recordFor(records, "highlight").usedIn, expectedHighlight, name);
    assert.deepEqual(recordFor(records, "riso-pink").usedIn, expectedPink, name);
    // Listed once per warning: the second status family's record has no list.
    const own = records.filter(({ warning }) => warning === recordFor(records, "highlight").warning);
    assert.deepEqual(own.map((record) => record.usedIn !== undefined), own.map((_, index) => index === 0), name);
  }
  assert.match(
    validated.stderr,
    /Used by: 3 section\(s\): pages\/about\.md section 1, pages\/index\.pm\.json section 2, pages\/index\.pm\.json section 3/u,
  );
  assert.match(validated.stderr, /Used by: 1 call\(s\) to action: pages\/index\.pm\.json call to action 1/u);
});

test("an article's sections are numbered across its body, and a retired generated source is not a page to count", async (site) => {
  const article = "---\ntitle: Post\npath: post\ntemplate: article\n---\n\nIntro.\n\n"
    + ':::section {"context":"highlight"}\nOne\n:::\n\n:::section {}\nTwo\n:::\n\n:::section {"context":"highlight"}\nThree\n:::\n';
  const files = { "pages/post.md": article, "pages/stale/old.pm.json": {} };
  const whole = usageWorkspace(files);
  whole[".taproot-site-manifest.json"].retiredGeneratedSources = [{ file: "pages/stale/old.pm.json", path: "old" }];
  const workspace = await fixture(site, whole);
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const pushed = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  const highlight = recordFor(pushed.statusWarningPaints, "highlight");
  assert.deepEqual(highlight.usedIn.items.map(({ file, position }) => [file, position]), [["pages/post.md", 1], ["pages/post.md", 3]]);
  assert.equal(pushed.contextUsageSkipped, undefined, "a retired source is never listed");
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  assert.match(validated.stderr, /retire|no longer has/u);
  assert.doesNotMatch(validated.stderr, /Not counted/u);
});

test("a retired entry without a path does not hide a live page source from the usage count", async (site) => {
  const article = "---\ntitle: Post\npath: post\ntemplate: article\n---\n\nIntro.\n\n"
    + ':::section {"context":"highlight"}\nOne\n:::\n';
  const whole = usageWorkspace({ "pages/post.md": article });
  whole[".taproot-site-manifest.json"].retiredGeneratedSources = [{ file: "pages/post.md" }];
  const workspace = await fixture(site, whole);
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const pushed = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  const highlight = recordFor(pushed.statusWarningPaints, "highlight");
  assert.deepEqual(highlight.usedIn.items.map(({ file }) => file), ["pages/post.md"]);
});

test("a retired generated source is skipped silently by the usage count while an unknown kind is still listed", async (site) => {
  const generated = (kind) => ({ template: "generated", data: { kind } });
  const { pushed } = await usageRuns(
    site,
    {
      "pages/about.md": USAGE_ABOUT,
      "pages/places.pm.json": generated("GENERATED_PAGE_KIND_PLACES_CITY"),
      "pages/odd.pm.json": generated("GENERATED_PAGE_KIND_UNKNOWN"),
    },
    [USAGE_PAGE_ENTRY("pages/places.pm.json", "places"), USAGE_PAGE_ENTRY("pages/odd.pm.json", "odd")],
  );
  assert.deepEqual(pushed.contextUsageSkipped.items.map(({ file }) => file), ["pages/odd.pm.json"]);
  assert.equal(pushed.contextUsageSkipped.total, 1);
});

test("a page that cannot be counted is listed with the code validate reports, while its sibling still counts", async (site) => {
  const { pushed, pushLines, validated } = await usageRuns(
    site,
    {
      "pages/about.md": USAGE_ABOUT,
      "pages/bad.pm.json": BAD_DECORATION_PAGE,
    },
    [USAGE_PAGE_ENTRY("pages/bad.pm.json", "bad")],
  );
  assert.equal(validated.exitCode, 1);
  const firstCode = validated.result.error.problems.find((problem) => problem.field?.startsWith("pages/bad.pm.json")).code;
  assert.notEqual(firstCode, "pages.document_invalid");
  const expected = { items: [{ file: "pages/bad.pm.json", code: firstCode }], total: 1, truncated: false };
  assert.deepEqual(pushed.contextUsageSkipped, expected);
  assert.equal(recordFor(pushed.statusWarningPaints, "highlight").usedBy.sections, 1);
  const line = `Not counted: 1 page source(s) skipped: pages/bad.pm.json (${firstCode})`;
  assert.ok(pushLines.includes(line), pushLines.join("\n"));
  assert.ok(validated.stderr.includes(line), validated.stderr);
  assert.ok(validated.stderr.indexOf(line) < validated.stderr.indexOf("taproot-site failed"), "the line comes before the refusal");
});

test("validate lists a page that converts but fails a later check, and both claimants of one path", async (site) => {
  const workspace = await fixture(site, usageWorkspace({
    "forms/contact.json": WORKSPACE_CONTACT_FORM,
    "pages/about.md": USAGE_ABOUT.replace("Hi", "```component:form\n{\"formKey\":\"contakt\"}\n```"),
    "pages/one.md": "---\ntitle: One\npath: shared\n---\n\n:::section {\"context\":\"highlight\"}\nHi\n:::\n",
    "pages/two.md": "---\ntitle: Two\npath: shared\n---\n\nHello.\n",
  }));
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 1);
  const line = validated.stderr.split("\n").find((text) => text.startsWith("Not counted:"));
  assert.ok(line.startsWith("Not counted: 3 page source(s) skipped: "), line);
  assert.match(line, /pages\/about\.md \(pages\.form_unknown\)/u);
  assert.match(line, /pages\/one\.md \(pages\.path_conflict\)/u);
  assert.match(line, /pages\/two\.md \(pages\.path_conflict\)/u);
  // The page that failed after planning is absent from the counts, so no section is attributed to it.
  assert.doesNotMatch(validated.stderr, /pages\/about\.md section/u);
});

test("validate with a malformed page and no context-scoped warning still refuses and prints no usage line", async (site) => {
  const files = wholeWorkspace({ uploaded: true, files: { "pages/bad.pm.json": BAD_DECORATION_PAGE } });
  files[".taproot-site-manifest.json"].pages.push(USAGE_PAGE_ENTRY("pages/bad.pm.json", "bad"));
  const validated = await cliRun(await fixture(site, files), ["validate"]);
  assert.equal(validated.exitCode, 1);
  assert.doesNotMatch(validated.stderr, /Not counted|Used by|Usage not counted/u);
});

test("a page name the walk refuses gives one usage-unavailable line in both theme verbs and in validate", async (site) => {
  const workspace = await fixture(site, usageWorkspace({ "pages/Hero Draft.md": "---\ntitle: Hero\npath: hero\n---\n\nHi\n" }));
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const lines = [];
  const pushed = await themePush({ ...invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation, onProgress: (line) => lines.push(line) });
  const resolved = await runSite(workspace, ["theme", "resolve", "--json"]);
  const validated = await cliRun(workspace, ["validate"]);
  const unavailable = /Usage not counted: the page inventory could not be read \(workspace\.name_unsupported, pages\/Hero Draft\.md\)\./u;
  assert.equal(lines.filter((line) => unavailable.test(line)).length, 1);
  assert.match(resolved.stderr, unavailable);
  assert.equal(validated.exitCode, 1);
  assert.equal(validated.stderr.split("\n").filter((line) => unavailable.test(line)).length, 1);
  for (const records of [pushed.statusWarningPaints, resolved.result.statusWarningPaints]) {
    assert.ok(records.every((record) => record.usedBy === undefined && record.usedIn === undefined));
  }
  assert.equal(pushed.contextUsageSkipped, undefined);
  assert.equal(resolved.result.contextUsageSkipped, undefined);
});

test("a page naming a context only the candidate theme defines is still counted", async (site) => {
  const files = usageWorkspace({
    "pages/about.md": '---\ntitle: About us\npath: about\n---\n\n:::section {"context":"candidate-only"}\nHi\n:::\n',
  });
  // The styles file on disk is the candidate under evaluation; a disk reread would see the same theme, so make the
  // page's context exist only in the theme the verb evaluates by adding it to both schemes.
  for (const theme of [files["settings/taproot-styles.json"].settings.lightTheme, files["settings/taproot-styles.json"].settings.darkTheme]) {
    theme.contexts["candidate-only"] = { canvas: "anchor:brand", ink: "primary", action: "anchor:gold" };
  }
  const workspace = await fixture(site, files);
  const wire = api([{ method: "GET", pattern: PRESENTATION, reply: presentationReply() }]);
  const pushed = await themePush(invoke(workspace, wire, { verb: "theme push", dryRun: true }).invocation);
  const resolved = await runSite(workspace, ["theme", "resolve", "--json"]);
  for (const records of [pushed.statusWarningPaints, resolved.result.statusWarningPaints]) {
    assert.equal(recordFor(records, "candidate-only").usedBy.sections, 1);
  }
  assert.equal(pushed.contextUsageSkipped, undefined);
});

test("a free-form page's display author and Person setting are set with pages meta set, sent by push, and then dropped from the entry when reset", async (site) => {
  const state = {};
  const { workspace, wire, entry } = await pulledPersonPage(site, state);
  assert.equal((await entry()).baseline.displayAuthor, "");
  assert.equal((await entry()).baseline.structuredDataPerson, true);
  assert.equal(Object.hasOwn(await entry(), "displayAuthor"), false);
  assert.equal(Object.hasOwn(await entry(), "structuredDataPerson"), false);

  const set = await metaSet(workspace, wire, "--display-author", "jane-doe", "--structured-data-person", "false");
  assert.equal(set.exitCode, 0, set.stderr);
  assert.equal(set.result.changed, true);
  assert.equal(set.result.page.displayAuthor, "jane-doe");
  assert.equal(set.result.page.structuredDataPerson, false);
  assert.equal((await metaSet(workspace, wire, "--display-author", "jane-doe")).result.changed, false);

  // A pull with the site unchanged keeps the pending values, as it keeps a pending author.
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal((await entry()).displayAuthor, "jane-doe");
  assert.equal((await entry()).structuredDataPerson, false);
  assert.equal((await entry()).baseline.displayAuthor, "");

  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 0, pushed.stderr);
  const sent = wire.matching("PATCH", PAGE_BY_ID).at(-1).body;
  assert.equal(sent.displayAuthor, "jane-doe");
  assert.equal(sent.omitStructuredDataPerson, true);
  assert.equal((await entry()).baseline.displayAuthor, "jane-doe");
  assert.equal((await entry()).baseline.structuredDataPerson, false);

  // Nothing is resent, and a pull from the site writes the same entry.
  assert.equal((await cliRun(workspace, ["pages", "push"], wire)).exitCode, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal((await entry()).displayAuthor, "jane-doe");
  assert.equal((await entry()).structuredDataPerson, false);
  assert.equal((await cliRun(workspace, ["pages", "push"], wire)).exitCode, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);

  // A clear and a restore are sent, and the entry then holds neither, so the key is the absent form again.
  await metaSet(workspace, wire, "--display-author", "", "--structured-data-person", "true");
  assert.equal((await cliRun(workspace, ["pages", "push"], wire)).exitCode, 0);
  const cleared = wire.matching("PATCH", PAGE_BY_ID).at(-1).body;
  assert.equal(cleared.displayAuthor, "");
  assert.equal(cleared.omitStructuredDataPerson, false);
  assert.equal(Object.hasOwn(await entry(), "displayAuthor"), false);
  assert.equal(Object.hasOwn(await entry(), "structuredDataPerson"), false);
  assert.equal((await cliRun(workspace, ["pages", "push"], wire)).exitCode, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 2);
});

test("a pull from an older Taproot keeps a pending Person setting pending, so the next push still sends it", async (site) => {
  const state = {};
  const { workspace, wire, entry } = await pulledPersonPage(site, state);
  await metaSet(workspace, wire, "--structured-data-person", "false");

  // The older API reports no Person setting at all.
  state.legacy = true;
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal((await entry()).structuredDataPerson, false);
  assert.equal((await entry()).baseline.structuredDataPerson, true);

  delete state.legacy;
  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 0, pushed.stderr);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).at(-1).body.omitStructuredDataPerson, true);
});

for (const [key, value, code] of [
  ["structuredDataPerson", "false", "pages.structured_data_person_invalid"],
  ["displayAuthor", "Jane-Doe", "pages.display_author_invalid"],
]) {
  test(`a hand-edited manifest entry with ${key} ${JSON.stringify(value)} is refused before anything is sent`, async (site) => {
    const { workspace, wire } = await pulledPersonPage(site, {});
    const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
    manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID)[key] = value;
    await writeWorkspaceFile(
      workspace.workspaceDir,
      ".taproot-site-manifest.json",
      Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`),
    );

    const refused = await cliRun(workspace, ["pages", "push"], wire);
    assert.equal(refused.result.error.code, code, refused.stderr);
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  });
}

test("pages meta set checks the display author it is given and refuses pages that keep these in their source", async (site) => {
  const { workspace, wire } = await pulledPersonPage(site, {});
  const unknown = await metaSet(workspace, wire, "--display-author", "ghost-writer");
  assert.equal(unknown.exitCode, 0, unknown.stderr);
  assert.deepEqual(
    unknown.result.authorWarnings.items.map(({ code, author }) => [code, author]),
    [["pages.display_author_unverified", "ghost-writer"]],
  );
  assert.equal(
    (await metaSet(workspace, wire, "--display-author", "jane-doe")).result.authorWarnings,
    undefined,
  );
  const invalid = await metaSet(workspace, wire, "--display-author", "Not A Handle");
  assert.equal(invalid.result.error.code, "pages.display_author_invalid");

  // A typed Markdown page and a generated .pm.json page both get this code, before any other refusal.
  const typed = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{
      pageId: STORY_PAGE_ID, path: "blog/story", title: "Story", templateType: "TEMPLATE_TYPE_ARTICLE",
      file: "pages/story.md", sourceFormat: "markdown", workspaceMode: "editable",
    }, {
      pageId: NEW_PAGE_ID, path: "trails", title: "Trails", templateType: "TEMPLATE_TYPE_GENERATED",
      file: "pages/trails.pm.json", sourceFormat: "json", workspaceMode: "editable",
    }]),
    "pages/story.md": displayAuthorSource(""),
  });
  for (const [selector, option, value, words] of [
    ["blog/story", "--display-author", "jane-doe", /source, pages\/story\.md/u],
    ["blog/story", "--structured-data-person", "false", /source, pages\/story\.md/u],
    ["trails", "--structured-data-person", "false", /generated page, which takes no/u],
  ]) {
    const refused = await cliRun(typed, ["pages", "meta", "set", selector, option, value]);
    assert.equal(refused.result.error.code, "pages.meta_free_form_only", `${selector} ${option}`);
    assert.match(refused.stderr, words);
  }
});

test("a stale free-form display author is refused on push", async (site) => {
  const state = {};
  const { workspace, wire } = await pulledPersonPage(site, state);
  // Someone credits the page in the app after this workspace last looked.
  state.displayAuthor = "mary-poe";
  await metaSet(workspace, wire, "--display-author", "jane-doe");
  const refused = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(refused.result.error.code, "pages.push_conflict", refused.stderr);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("a pull refused for a free-form page names each changed person value, and a later site edit is still refused on push", async (site) => {
  const state = {};
  const { workspace, wire, entry, editBody } = await pulledPersonPage(site, state);
  await editBody("A local edit.");
  state.displayAuthor = "jane-doe";
  state.omitStructuredDataPerson = true;

  // The body did not move on the site, so only the person values explain the refusal.
  const refused = await cliRun(workspace, ["pull"], wire);
  assert.equal(refused.result.error.code, "pages.pull_conflict", refused.stderr);
  assert.match(refused.stderr, /displayAuthor 'jane-doe'/u);
  assert.match(refused.stderr, /structuredDataPerson false/u);
  assert.doesNotMatch(refused.stderr, /change is in the page's title, path, or description/u);
  const observed = await readWorkspaceJson(workspace, internalPageObservedRevisionFile(ABOUT_PAGE_ID));
  assert.equal(observed.displayAuthor, "jane-doe");
  assert.equal(observed.structuredDataPerson, false);
  assert.equal((await entry()).baseline.displayAuthor, "");

  // The site goes back to what the workspace last saw, but the operator was shown "jane-doe": a push that
  // declares it is a different change than the one the refusal showed.
  state.displayAuthor = "";
  await metaSet(workspace, wire, "--display-author", "jane-doe");
  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.result.error.code, "pages.push_conflict", pushed.stderr);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("a pull refused for a free-form body change also names the changed person value", async (site) => {
  const state = {};
  const { workspace, wire, editBody } = await pulledPersonPage(site, state);
  await editBody("A local edit.");
  state.body = paragraphDocument("A site edit.");
  state.displayAuthor = "jane-doe";

  const refused = await cliRun(workspace, ["pull"], wire);
  assert.equal(refused.result.error.code, "pages.pull_conflict", refused.stderr);
  assert.match(refused.stderr, /displayAuthor 'jane-doe'/u);
});

test("a refusal that showed the Person setting guards the value it showed, not the older baseline", async (site) => {
  const state = {};
  const { workspace, wire, editBody } = await pulledPersonPage(site, state);
  await editBody("A local edit.");
  // The app turns the Person off: the pull is refused and records "false".
  state.omitStructuredDataPerson = true;
  assert.equal((await cliRun(workspace, ["pull"], wire)).result.error.code, "pages.pull_conflict");
  // The app turns it back on, which is the value the baseline holds, and the operator declares false.
  state.omitStructuredDataPerson = false;
  await metaSet(workspace, wire, "--structured-data-person", "false");
  const refused = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(refused.result.error.code, "pages.push_conflict", refused.stderr);
  assert.match(refused.stderr, /structuredDataPerson setting/u);

  // A declared value the site already holds goes through.
  await metaSet(workspace, wire, "--structured-data-person", "true");
  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 0, pushed.stderr);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).at(-1).body.omitStructuredDataPerson, false);
});

test("a refusal recorded against a read without the Person setting authorizes nothing for it", async (site) => {
  const state = {};
  const { workspace, wire, editBody } = await pulledPersonPage(site, state);
  await editBody("A local edit.");
  // An older Taproot reports no setting while the body moves: the refusal cannot have shown the setting.
  state.legacy = true;
  state.body = paragraphDocument("A site edit.");
  assert.equal((await cliRun(workspace, ["pull"], wire)).result.error.code, "pages.pull_conflict");
  const observed = await readWorkspaceJson(workspace, internalPageObservedRevisionFile(ABOUT_PAGE_ID));
  assert.equal(Object.hasOwn(observed, "structuredDataPerson"), false);

  state.legacy = false;
  state.omitStructuredDataPerson = true;
  await metaSet(workspace, wire, "--structured-data-person", "true");
  const refused = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(refused.result.error.code, "pages.push_conflict", refused.stderr);
  assert.match(refused.stderr, /structuredDataPerson setting/u);
});

test("in a workspace pulled before the person values, a reset is sent and a second push sends nothing", async (site) => {
  // The site holds a credit and an opt-out, but the Taproot this workspace was pulled from reported neither.
  const state = { legacy: true, displayAuthor: "jane-doe", omitStructuredDataPerson: true };
  const { workspace, wire, entry } = await pulledPersonPage(site, state);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  const recorded = manifest.pages.find((page) => page.pageId === ABOUT_PAGE_ID);
  delete recorded.baseline.displayAuthor;
  delete recorded.baseline.structuredDataPerson;
  await writeWorkspaceJson(workspace.workspaceDir, ".taproot-site-manifest.json", manifest);
  state.legacy = false;

  await metaSet(workspace, wire, "--display-author", "", "--structured-data-person", "true");
  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 0, pushed.stderr);
  const sent = wire.matching("PATCH", PAGE_BY_ID).at(-1).body;
  assert.equal(sent.displayAuthor, "");
  assert.equal(sent.omitStructuredDataPerson, false);
  assert.equal((await entry()).baseline.structuredDataPerson, true);
  assert.equal((await cliRun(workspace, ["pages", "push"], wire)).exitCode, 0);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
});

test("a free-form Markdown page declares its display author and Person setting in front matter", async (site) => {
  const state = {};
  const markdown = (lines, body = "Hello.") =>
    `---\ntitle: About us\npath: about\ndescription: Who we are\n${lines}---\n\n${body}\n`;
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    "pages/about.md": markdown("displayAuthor: jane-doe\nstructuredDataPerson: false\n"),
  });
  const wire = api(personRoutes(state));
  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 0, pushed.stderr);
  const sent = wire.matching("PATCH", PAGE_BY_ID).at(-1).body;
  assert.equal(sent.displayAuthor, "jane-doe");
  assert.equal(sent.omitStructuredDataPerson, true);
  const recorded = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages
    .find((page) => page.pageId === ABOUT_PAGE_ID);
  assert.equal(recorded.baseline.displayAuthor, "jane-doe");
  assert.equal(recorded.baseline.structuredDataPerson, false);
  assert.equal(Object.hasOwn(recorded, "displayAuthor"), false);

  // The app changes the credit, and the stale local copy is refused rather than written over it.
  state.displayAuthor = "mary-poe";
  await writeWorkspaceFile(workspace.workspaceDir, "pages/about.md", Buffer.from(markdown('displayAuthor: ""\n', "Twice.")));
  const refused = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(refused.result.error.code, "pages.push_conflict", refused.stderr);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);

  for (const [line, code] of [
    ["structuredDataPerson: maybe\n", "pages.structured_data_person_invalid"],
    ["displayAuthor:\n", "pages.display_author_invalid"],
  ]) {
    await writeWorkspaceFile(workspace.workspaceDir, "pages/about.md", Buffer.from(markdown(line)));
    const invalid = await cliRun(workspace, ["pages", "push", "--dry-run"], wire);
    const codes = [invalid.result.error?.code, ...(invalid.result.error?.problems ?? []).map((problem) => problem.code)];
    assert.ok(codes.includes(code), `${line}: ${codes.join()}`);
  }
});

test("a page switched from a free-form .pm.json to Markdown stops carrying its person values", async (site) => {
  const workspace = await fixture(site, {
    ...REPLACED_FILE_WORKSPACE,
    "pages/about.md": "---\ntitle: About\npath: about\n---\n\nHi.\n",
  });
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  Object.assign(manifest.pages[0], { displayAuthor: "jane-doe", structuredDataPerson: false });
  await writeWorkspaceJson(workspace.workspaceDir, ".taproot-site-manifest.json", manifest);
  const wire = api(pushRoutes({ live: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about" })] }));
  const push = () => pagesPush(invoke(workspace, wire, { verb: "pages push", content: contentStub().module }).invocation);

  await push();
  const sent = wire.matching("PATCH", PAGE_BY_ID)[0].body;
  assert.equal(Object.hasOwn(sent, "displayAuthor"), false);
  assert.equal(Object.hasOwn(sent, "omitStructuredDataPerson"), false);
  const entry = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.equal(entry.file, "pages/about.md");
  assert.equal(Object.hasOwn(entry, "displayAuthor"), false);
  assert.equal(Object.hasOwn(entry, "structuredDataPerson"), false);

  await push();
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
});

test("validate reads a place review's Person setting from its declaration, else its recorded value", async (site) => {
  const fresh = TYPED_SOURCES["pages/cafe.md"];
  const variant = (name, extra = "") =>
    fresh.replace("reviews/cafe", `reviews/${name}`).replace("title: Cafe", `title: Cafe${extra}`);
  const files = wholeWorkspace({ uploaded: true, files: {
    "pages/cafe.md": fresh,
    "pages/declares-off.md": variant("declares-off", "\nstructuredDataPerson: false"),
    "pages/recorded-off.md": variant("recorded-off"),
    "pages/recorded-on.md": variant("recorded-on"),
    "pages/declares-on.md": variant("declares-on", "\nstructuredDataPerson: true"),
  } });
  const templateType = "TEMPLATE_TYPE_PLACE_REVIEW";
  const tracked = (pageId, name, structuredDataPerson) => ({
    pageId, file: `pages/${name}.md`, title: "Cafe", path: `reviews/${name}`, templateType,
    workspaceMode: "editable", reviewAuthorMissing: true, baseline: { structuredDataPerson },
  });
  files[".taproot-site-manifest.json"].pages.push(
    // A pull recorded the opt-out, and the Markdown declares nothing: no reviewer is needed.
    tracked(STORY_PAGE_ID, "recorded-off", false),
    tracked(NEW_PAGE_ID, "recorded-on", true),
    // The declaration restores the Person the site omits, so the reviewer is wanted again.
    tracked(LEGAL_PAGE_ID, "declares-on", false),
  );
  const workspace = await fixture(site, files);
  const result = await runSite(workspace, ["validate"], []);
  assert.equal(result.exitCode, 0, result.stderr);
  const flagged = result.result.findings.items
    .filter((finding) => finding.rule === "seo.place_review_author_missing")
    .map((finding) => finding.file)
    .sort();
  assert.deepEqual(flagged, ["pages/cafe.md", "pages/declares-on.md", "pages/recorded-on.md"]);
});

test("validate names the display author handle a free-form page credits but authors.json lacks", async (site) => {
  const authorsFile = { siteId: SITE_ID, authors: [{ handle: "mary-poe", displayName: "Mary Poe" }], members: [] };
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files: {
    "authors.json": authorsFile,
    "pages/credit.md": "---\ntitle: Credit\npath: credit\ndisplayAuthor: jane-doe\n---\n\nHi.\n",
  } }));
  const checked = await runSite(workspace, ["validate"], []);
  assert.equal(checked.exitCode, 0, checked.stderr);
  assert.deepEqual(
    checked.result.authorWarnings.items.map(({ code, file, author }) => [code, file, author]),
    [["pages.display_author_unverified", "pages/credit.md", "jane-doe"]],
  );
});

test("pages push reports the missing-reviewer warning for a place review it sends unless the page omits its Person", async (site) => {
  const source = (line) => TYPED_SOURCES["pages/cafe.md"].replace("title: Cafe", `title: Cafe${line}`);
  const templateType = "TEMPLATE_TYPE_PLACE_REVIEW";
  const rules = (result) => result.findings?.items.map((item) => item.rule) ?? [];
  const newPage = async (line, { dryRun }) => {
    const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), "pages/cafe.md": source(line) });
    const wire = api(typedCreateRoutes());
    const result = await pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT, dryRun }).invocation);
    return { result, wire };
  };
  assert.deepEqual(rules((await newPage("", { dryRun: true })).result), ["seo.place_review_author_missing"]);
  const omitted = await newPage("\nstructuredDataPerson: false", { dryRun: false });
  assert.deepEqual(rules(omitted.result), []);
  assert.equal(omitted.wire.matching("POST", PAGES_COLLECTION)[0].body.omitStructuredDataPerson, true);

  // A page the site already holds with its Person left out: declaring nothing keeps it out, declaring true does not.
  const live = [pageSummary({
    pageId: STORY_PAGE_ID, path: "reviews/cafe", title: "Cafe", templateType, omitStructuredDataPerson: true,
  })];
  for (const [line, expected] of [["", []], ["\nstructuredDataPerson: true", ["seo.place_review_author_missing"]]]) {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([{
        pageId: STORY_PAGE_ID, path: "reviews/cafe", title: "Cafe", templateType,
        file: "pages/cafe.md", sourceFormat: "markdown", workspaceMode: "editable",
      }]),
      "pages/cafe.md": source(line),
    });
    const wire = api(typedCreateRoutes(live));
    const result = await pagesPush(
      invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT, dryRun: true }).invocation,
    );
    assert.deepEqual(rules(result), expected, line);
  }
});

test("a typed page's Person setting is pulled from the site and push refuses a stale value", async (site) => {
  const workspace = await fixture(site, {});
  const state = { omitStructuredDataPerson: true };
  const routes = displayAuthorSite(state);
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  const { file, baseline } = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.equal(baseline.structuredDataPerson, false);
  assert.equal((await readWorkspaceJson(workspace, file)).structuredDataPerson, false);

  // The app turns the Person back on while the author edits the body: the stale value is refused.
  state.omitStructuredDataPerson = false;
  const document_ = await readWorkspaceJson(workspace, file);
  document_.data.body.content[0].content[0].text = "Twice.";
  await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(`${JSON.stringify(document_)}\n`));
  const pushWire = api(routes);
  await assert.rejects(
    pagesPush(invoke(workspace, pushWire, { verb: "pages push", content: REAL_CONTENT }).invocation),
    (error) => error?.code === "pages.push_conflict" && error.alternatives.join() === "false,true",
  );
  assert.equal(pushWire.matching("PATCH", PAGE_BY_ID).length, 0);

  // Taking the site's version drops the key: a pulled document names it only for a page that omits the Person.
  await rm(workspacePath(workspace, file));
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  assert.equal("structuredDataPerson" in await readWorkspaceJson(workspace, file), false);
  assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0].baseline.structuredDataPerson, true);
});

test("an older Taproot that does not report the Person setting leaves the source's opt-out and the baseline's value alone", async (site) => {
  const workspace = await fixture(site, {});
  const state = { omitStructuredDataPerson: true };
  const routes = displayAuthorSite(state);
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  const { file } = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.equal((await readWorkspaceJson(workspace, file)).structuredDataPerson, false);

  // The replica omits the field from the listing and from the editable read, and the body moved on the site.
  delete state.omitStructuredDataPerson;
  state.text = "Twice.";
  state.revisionMark = "b";
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);

  const document_ = await readWorkspaceJson(workspace, file);
  assert.equal(document_.data.body.content[0].content[0].text, "Twice.");
  assert.equal(document_.structuredDataPerson, false);
  const { baseline } = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  assert.equal(baseline.structuredDataPerson, false);
});

test("a pushed structuredDataPerson true stays in the source after a pull from an older Taproot", async (site) => {
  const workspace = await fixture(site, {});
  const state = { omitStructuredDataPerson: false };
  const wire = api(displayAuthorSite(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const { file } = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  const document_ = await readWorkspaceJson(workspace, file);
  await writeWorkspaceFile(
    workspace.workspaceDir,
    file,
    Buffer.from(`${JSON.stringify({ ...document_, structuredDataPerson: true }, null, 2)}\n`),
  );
  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 0, pushed.stderr);

  // The replica omits the field, and the body moved on the site.
  delete state.omitStructuredDataPerson;
  state.text = "Twice.";
  state.revisionMark = "b";
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);

  const pulled = await readWorkspaceJson(workspace, file);
  assert.equal(pulled.data.body.content[0].content[0].text, "Twice.");
  assert.equal(pulled.structuredDataPerson, true);
});

test("an opt-out added locally and never sent survives a pull from an older Taproot and is pushed afterwards", async (site) => {
  const workspace = await fixture(site, {});
  const state = { omitStructuredDataPerson: false };
  const wire = api(displayAuthorSite(state));
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  const { file } = (await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pages[0];
  const document_ = await readWorkspaceJson(workspace, file);
  await writeWorkspaceFile(
    workspace.workspaceDir,
    file,
    Buffer.from(`${JSON.stringify({ ...document_, structuredDataPerson: false }, null, 2)}\n`),
  );

  // A workspace from before these baselines existed has no source hash, so pull compares the source with the
  // fetched body directly; and the older API reports the same body and no Person setting.
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  for (const key of ["sourceHash", "sourceBodyHash", "structuredDataPerson"]) delete manifest.pages[0].baseline[key];
  await writeWorkspaceFile(
    workspace.workspaceDir,
    ".taproot-site-manifest.json",
    Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`),
  );
  delete state.omitStructuredDataPerson;
  await pull(invoke(workspace, wire, { verb: "pull" }).invocation);
  assert.equal((await readWorkspaceJson(workspace, file)).structuredDataPerson, false);

  state.omitStructuredDataPerson = false;
  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 0, pushed.stderr);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).at(-1).body.omitStructuredDataPerson, true);
});

test("authors set sends the profile links as a replacing list, each option on its own, and clears with --no-same-as", async (site) => {
  const workspace = await fixture(site, BYLINE_WORKSPACE);
  const held = authorsSite([{ handle: "jane-doe", displayName: "Jane Doe", hasEmail: false, sameAs: [GITHUB] }]);
  const wire = api(held.routes);
  const set = (...args) => cliRun(workspace, ["authors", "set", "jane-doe", ...args], wire);
  const lastBody = () => wire.matching("PATCH", AUTHOR_BY_HANDLE).at(-1).body;
  const storedLinks = async () => (await readWorkspaceJson(workspace, "authors.json")).authors[0].sameAs;

  // Alone, so it is not refused as nothing to change. The address is sent trimmed.
  const alone = await set("--same-as", ` ${LINKEDIN} `);
  assert.equal(alone.exitCode, 0, alone.stderr);
  assert.deepEqual(lastBody(), { sameAs: { urls: [LINKEDIN] } });
  assert.deepEqual(alone.result.author.sameAs, [LINKEDIN]);
  assert.deepEqual(await storedLinks(), [LINKEDIN]);

  // A repeated option is accepted and keeps its order; an exact repeat is dropped, keeping the first.
  const several = await set("--same-as", GITHUB, "--same-as", LINKEDIN, "--same-as", GITHUB);
  assert.equal(several.exitCode, 0, several.stderr);
  assert.deepEqual(lastBody(), { sameAs: { urls: [GITHUB, LINKEDIN] } });
  assert.deepEqual(several.result.author.sameAs, [GITHUB, LINKEDIN]);

  // Ten distinct addresses are the cap; a repeat of one does not count against it.
  const ten = Array.from({ length: 10 }, (_, index) => `https://example.com/profile-${index}`);
  assert.equal((await set(...ten.flatMap((url) => ["--same-as", url]), "--same-as", ten[0])).exitCode, 0);
  assert.deepEqual(lastBody().sameAs.urls, ten);

  // Another option leaves the list alone: nothing about it is sent, and the result still shows it.
  const renamed = await set("--name", "Jane Q. Doe");
  assert.deepEqual(lastBody(), { displayName: "Jane Q. Doe" });
  assert.deepEqual(renamed.result.author.sameAs, ten);

  // Clearing sends the wrapper with no addresses, which is how the site tells a clear from "unchanged".
  const cleared = await set("--no-same-as");
  assert.equal(cleared.exitCode, 0, cleared.stderr);
  assert.deepEqual(lastBody(), { sameAs: { urls: [] } });
  assert.deepEqual(cleared.result.author.sameAs, []);
  assert.deepEqual(await storedLinks(), []);
});

test("authors add sends the profile links in order, and a repeat compares them only when they were passed", async (site) => {
  const workspace = await fixture(site, BYLINE_WORKSPACE);
  const created = authorsSite();
  const add = await cliRun(
    workspace,
    ["authors", "add", "jane-doe", "--name", "Jane Doe", "--same-as", LINKEDIN, "--same-as", GITHUB],
    api(created.routes),
  );
  assert.equal(add.exitCode, 0, add.stderr);
  const wire = api(created.routes);
  assert.deepEqual(created.listing.authors[0].sameAs, [LINKEDIN, GITHUB]);
  assert.deepEqual(add.result.author.sameAs, [LINKEDIN, GITHUB]);

  const taken = (author) => {
    const held = authorsSite([author]);
    return api([
      ...held.routes.filter((route) => route.method !== "POST"),
      {
        method: "POST",
        pattern: AUTHORS,
        reply: () => jsonResponse(violation("HandleTaken", "A site author with that handle already exists."), 400),
      },
    ]);
  };
  const jane = { ...JANE, sameAs: [LINKEDIN, GITHUB] };
  const repeat = (...args) => cliRun(workspace, ["authors", "add", "jane-doe", "--name", "Jane Doe", ...args], taken(jane));

  // No option: the held list is left alone. The same list in the same order: a repeat of the command.
  assert.equal((await repeat()).result.existing, true);
  assert.equal((await repeat("--same-as", LINKEDIN, "--same-as", GITHUB)).result.existing, true);
  // A different list, or the same addresses in another order, is refused and points at authors set.
  for (const args of [["--same-as", LINKEDIN], ["--same-as", GITHUB, "--same-as", LINKEDIN]]) {
    const refused = await repeat(...args);
    assert.equal(refused.exitCode, 1, args.join(" "));
    assert.equal(refused.result.error.code, "authors.handle_taken");
    assert.match(refused.stderr, /profile links/u);
    assert.match(refused.stderr, /authors set jane-doe/u);
  }
  assert.equal(wire.calls.length, 0);
});

test("authors refuses an unusable profile link before any request, a blank one beside a valid one included", async (site) => {
  const workspace = await fixture(site, BYLINE_WORKSPACE);
  const wire = api(authorsSite().routes);
  const longLink = (letter) => `https://example.com/${letter.repeat(700)}`;
  const eleven = Array.from({ length: 11 }, (_, index) => `https://example.com/profile-${index}`);
  const same = (...urls) => urls.flatMap((url) => ["--same-as", url]);
  for (const [args, code, exitCode] of [
    // Not https, with credentials, not a plain domain name, not absolute.
    [["authors", "set", "jane-doe", ...same("http://www.linkedin.com/in/jane")], "authors.same_as_invalid", 2],
    [["authors", "set", "jane-doe", ...same("https://user:secret@example.com/jane")], "authors.same_as_invalid", 2],
    [["authors", "set", "jane-doe", ...same("https://localhost/jane")], "authors.same_as_invalid", 2],
    [["authors", "set", "jane-doe", ...same("https://127.0.0.1/jane")], "authors.same_as_invalid", 2],
    [["authors", "set", "jane-doe", ...same("linkedin.com/in/jane")], "authors.same_as_invalid", 2],
    // Blank after trimming, even beside a valid address: clearing is --no-same-as's job.
    [["authors", "set", "jane-doe", ...same(LINKEDIN, "   ")], "authors.same_as_invalid", 2],
    [["authors", "set", "jane-doe", ...same("  ", LINKEDIN)], "authors.same_as_invalid", 2],
    [["authors", "add", "jane-doe", "--name", "Jane", ...same(LINKEDIN, " ")], "authors.same_as_invalid", 2],
    // The caps apply after exact repeats are dropped: eleven distinct addresses, and more than 2048 bytes in all.
    [["authors", "set", "jane-doe", ...same(...eleven)], "authors.same_as_invalid", 2],
    [["authors", "set", "jane-doe", ...same(longLink("a"), longLink("b"), longLink("c"))], "authors.same_as_invalid", 2],
    [["authors", "add", "jane-doe", "--name", "Jane", ...same("http://example.com/jane")], "authors.same_as_invalid", 2],
    // The two options contradict each other.
    [["authors", "set", "jane-doe", ...same(LINKEDIN), "--no-same-as"], "authors.same_as_conflict", 2],
  ]) {
    const run = await cliRun(workspace, args, wire);
    assert.equal(run.exitCode, exitCode, `${args.join(" ")}: ${run.stderr}`);
    assert.equal(run.result.error.code, code, args.join(" "));
    // A refused address is named by position, so a typed password never reaches stderr.
    assert.ok(!run.stderr.includes("secret"), run.stderr);
  }
  assert.deepEqual(wire.calls, []);

  // The bytes are the total, so two addresses that fit together are not refused.
  const fits = await cliRun(
    workspace,
    ["authors", "set", "jane-doe", ...same(longLink("a"), longLink("b"))],
    api(authorsSite([JANE]).routes),
  );
  assert.equal(fits.exitCode, 0, fits.stderr);
});

test("with an older Taproot reported, pull, footer preview and saves use the v10 footer hash", async (site) => {
  const publishingFile = "settings/site-publishing-preferences.json";
  const manifestFile = ".taproot-site-manifest.json";
  const footerSettings = {
    logoBox: "fixed",
    linkColumns: [{
      id: "33333333-3333-4333-8333-333333333333",
      span: 1,
      groups: [{ id: "44444444-4444-4444-8444-444444444444", heading: "Company", links: [] }],
    }],
  };
  // These two hashes come from the v10 CLI before the layout token was added.
  const originalHash = "dd36a380f3dcd82e73c43fadad4f5aab1fbc05a43266fbdd45d834d3807e39b6";
  const editedHash = "7dc323742afcbf7a48bb5cddbbbb8a522ed3db307b9a4ef3d1345d3c2b5587bc";
  const source = themeWorkspace({ footerSettings });
  const styles = source["settings/taproot-styles.json"].settings;
  let remote = source[publishingFile].settings.footerSettings;
  const wire = api([
    exchangeReporting("0.68.0"),
    {
      method: "GET", pattern: PRESENTATION, reply: () => presentationReply({
        styleSettings: { ...styles, lightTheme: encodeTheme(styles.lightTheme), darkTheme: encodeTheme(styles.darkTheme) },
        headerSettings: source["settings/site-header.json"].settings,
        brandSettings: source["settings/brand.json"].settings,
        publishing: source[publishingFile].settings,
        footerSettings: remote,
      }),
    },
    { method: "GET", pattern: SETTINGS, reply: () => ({ sitePublishingPreferences: { footerSettings: remote } }) },
    {
      method: "POST", pattern: FOOTER_SETTINGS, reply: ({ body }) => {
        assert.equal(body.expectedFooterDraftHash, originalHash);
        assert.equal("layout" in body.footerSettings.linkColumns[0].groups[0], false);
        remote = body.footerSettings;
        return { footerSettings: remote };
      },
    },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call, { footerSettings: remote }) },
    ...siteRoutes({ live: [] }),
  ]);
  const workspace = await fixture(site);
  const signedIn = await signIn(workspace);
  const run = (verb, extra = {}) => VERB_HANDLERS[verb](invoke(workspace, wire, { verb, ...signedIn, ...extra }).invocation);
  await run("pull");
  assert.equal((await readWorkspaceJson(workspace, manifestFile)).footer.expectedDraftHash, originalHash);
  await run("pull", { settingsOnly: true });
  assert.equal((await readWorkspaceJson(workspace, manifestFile)).footer.expectedDraftHash, originalHash);
  assert.notEqual(computeFooterDraftHash(remote), originalHash);

  const document = await readWorkspaceJson(workspace, publishingFile);
  Object.assign(document.settings.footerSettings.linkColumns[0].groups[0], { heading: "Edited links", layout: "stack" });
  await writeWorkspaceJson(workspace.workspaceDir, publishingFile, document);
  for (const [verb, field] of [["footer push", "draftHash"], ["theme push", "footerContent"]]) {
    const dryRun = await run(verb, { dryRun: true });
    assert.deepEqual(field === "draftHash" ? dryRun.draftHash : dryRun.footerContent?.draftHash, {
      baseline: originalHash, current: originalHash, stale: false,
    });
  }
  const planned = await run("plan");
  assert.equal(planned.ready, true, JSON.stringify(planned.problems));
  assert.equal(planned.steps.find((entry) => entry.step === "footer push").status, "ready");

  // An upgrade changes the active token format. The workspace still sends only its recorded token.
  const upgraded = api([
    exchangeReporting("0.69.0"),
    { method: "GET", pattern: SETTINGS, reply: { sitePublishingPreferences: { footerSettings: remote } } },
    {
      method: "POST", pattern: FOOTER_SETTINGS, reply: ({ body }) => {
        assert.equal(body.expectedFooterDraftHash, originalHash);
        return jsonResponse(violation("ExpectedFooterDraftHash", "changed after pull"), 400);
      },
    },
  ]);
  const upgradeRun = (dryRun) => footerPush(invoke(workspace, upgraded, { verb: "footer push", ...signedIn, dryRun }).invocation);
  assert.deepEqual((await upgradeRun(true)).draftHash, {
    baseline: originalHash, current: computeFooterDraftHash(remote), stale: true,
  });
  await assert.rejects(upgradeRun(false), (error) => error?.code === "footer.concurrent_modification");
  assert.equal((await readWorkspaceJson(workspace, manifestFile)).footer.expectedDraftHash, originalHash);

  const saved = await run("footer push");
  assert.equal(saved.footerDraftHash, editedHash);
  assert.equal((await readWorkspaceJson(workspace, manifestFile)).footer.expectedDraftHash, editedHash);
  await run("theme push");
  assert.equal((await readWorkspaceJson(workspace, manifestFile)).footer.expectedDraftHash, editedHash);
});

test("with an older Taproot reported, inline footer groups refuse before a write or apply's earlier media step", async (site) => {
  const files = wholeWorkspace();
  const document = files["settings/site-publishing-preferences.json"];
  document.settings.footerSettings.linkColumns = [{
    id: "33333333-3333-4333-8333-333333333333",
    span: 1,
    groups: [{ id: "44444444-4444-4444-8444-444444444444", heading: "Company", links: [], layout: "inline" }],
  }];
  const workspace = await fixture(site, files);
  const signedIn = await signIn(workspace);
  const older = api([exchangeReporting("0.68.0"), ...siteRoutes()]);
  const current = api([exchangeReporting("0.69.0"), ...siteRoutes()]);
  const run = (verb, wire, extra = {}) => VERB_HANDLERS[verb](invoke(workspace, wire, { verb, ...signedIn, ...extra }).invocation);
  const field = "footerSettings.linkColumns.groups.layout";
  const isCompatibilityRefusal = (error) => error?.code === "cli.taproot_outdated" && error.field === field;

  for (const [verb, dryRun] of [["footer push", false], ["footer push", true], ["theme push", true]]) {
    await assert.rejects(run(verb, older, { dryRun }), isCompatibilityRefusal);
  }
  const blocked = await run("plan", older);
  assert.ok(blocked.problems.some(isCompatibilityRefusal));
  assert.equal(blocked.steps.find((entry) => entry.step === "footer push").status, "blocked");

  const ready = await run("plan", current);
  assert.equal(ready.ready, true, JSON.stringify(ready.problems));
  assert.equal(ready.steps.find((entry) => entry.step === "media upload").status, "ready");
  await assert.rejects(run("apply", older, { planHash: ready.planHash }), isCompatibilityRefusal);
  assert.deepEqual(sentToSite(older), []);

  const saved = await run("footer push", current);
  const [write] = current.matching("POST", FOOTER_SETTINGS);
  const footer = write.body.footerSettings;
  assert.equal(footer.linkColumns[0].groups[0].layout, "inline");
  assert.equal(saved.footerDraftHash, computeFooterDraftHash(footer));
});

test("with an older Taproot reported, authors add and set refuse profile links before any write and send everything else", async (site) => {
  const workspace = await fixture(site, BYLINE_WORKSPACE);
  const signedIn = await signIn(workspace);
  const held = () => [{ handle: "jane-doe", displayName: "Jane Doe", hasEmail: false }];
  const run = (wire, verb, options) => VERB_HANDLERS[verb]({
    ...invoke(workspace, wire, { verb, ...signedIn }).invocation,
    authorHandle: "jane-doe",
    ...options,
  });

  for (const [verb, options] of [
    ["authors set", { authorSameAs: [LINKEDIN] }],
    ["authors set", { authorNoSameAs: true }],
    ["authors add", { authorName: "Jane Doe", authorSameAs: [LINKEDIN] }],
  ]) {
    const wire = api([exchangeReporting("0.65.0"), ...authorsSite(held()).routes]);
    await assert.rejects(
      run(wire, verb, options),
      (error) => error?.code === "cli.taproot_outdated" && error.field === "sameAs" && error.refusalKind?.() !== "cli_outdated",
      `${verb} ${JSON.stringify(options)}`,
    );
    assert.deepEqual(sentToSite(wire), []);
  }

  // Nothing about profile links is sent by a rename, so it is not refused.
  const wire = api([exchangeReporting("0.65.0"), ...authorsSite(held()).routes]);
  await run(wire, "authors set", { authorName: "Jane Q. Doe" });
  assert.equal(wire.matching("PATCH", AUTHOR_BY_HANDLE).length, 1);

  // A Taproot that has the release, a later one, or one that reports nothing gets the request as today.
  for (const reported of ["0.66.0", "0.67.0", undefined]) {
    const current = api([exchangeReporting(reported), ...authorsSite(held()).routes]);
    await run(current, "authors set", { authorSameAs: [LINKEDIN] });
    assert.deepEqual(current.matching("PATCH", AUTHOR_BY_HANDLE).map((call) => call.body), [{ sameAs: { urls: [LINKEDIN] } }], String(reported));
  }
  const withKey = api([exchangeReporting("0.65.0"), ...authorsSite(held()).routes]);
  const keyed = await cliRun(workspace, ["authors", "set", "jane-doe", "--same-as", LINKEDIN], withKey);
  assert.equal(keyed.exitCode, 0, keyed.stderr);
  assert.equal(withKey.matching("PATCH", AUTHOR_BY_HANDLE).length, 1);
});

for (const [option, value, field] of [
  ["--structured-data-person", "false", "structuredDataPerson"],
  ["--display-author", "jane-doe", "displayAuthor"],
]) {
  test(`with an older Taproot reported, pages push refuses a free-form ${field} before the first write`, async (site) => {
    const state = {};
    const { workspace } = await pulledPersonPage(site, state);
    const signedIn = await signIn(workspace);
    assert.equal((await metaSet(workspace, api(personRoutes(state)), option, value)).exitCode, 0);

    const older = api([exchangeReporting("0.65.0"), ...personRoutes(state)]);
    for (const dryRun of [false, true]) {
      await assert.rejects(
        pagesPush(invoke(workspace, older, { verb: "pages push", content: REAL_CONTENT, dryRun, ...signedIn }).invocation),
        (error) => error?.code === "cli.taproot_outdated" && error.field === field && error.message.includes("about"),
      );
    }
    // Only the planning reads ran, and nothing changed on the site.
    assert.deepEqual(sentToSite(older), []);
    assert.equal(older.matching("GET", PAGES_LIST).length > 0, true);

    // Taproot has the release, a later one, or reports nothing: the page is sent as today.
    for (const reported of ["0.66.0", "0.67.0", undefined]) {
      const fresh = {};
      const pulled = await pulledPersonPage(site, fresh);
      await metaSet(pulled.workspace, pulled.wire, option, value);
      const wire = api([exchangeReporting(reported), ...personRoutes(fresh)]);
      await pagesPush(invoke(pulled.workspace, wire, {
        verb: "pages push", content: REAL_CONTENT, ...(await signIn(pulled.workspace)),
      }).invocation);
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1, String(reported));
    }
    // A run with a site key never exchanges, so it reports nothing and sends as today.
    const keyed = await cliRun(workspace, ["pages", "push"], older);
    assert.equal(keyed.exitCode, 0, keyed.stderr);
    assert.equal(older.matching("PATCH", PAGE_BY_ID).length, 1);
  });
}

test("an unchanged page that only declares a Person key is not refused by an older Taproot, but a page sent again is", async (site) => {
  const state = {};
  const { workspace, editBody } = await pulledPersonPage(site, state);
  const signedIn = await signIn(workspace);
  await metaSet(workspace, api(personRoutes(state)), "--display-author", "jane-doe", "--structured-data-person", "false");
  const push = (wire) => pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT, ...signedIn }).invocation);
  const current = api([exchangeReporting("0.66.0"), ...personRoutes(state)]);
  await push(current);
  assert.equal(current.matching("PATCH", PAGE_BY_ID).length, 1);

  // The entry still declares both keys, but this push sends nothing for the page.
  const older = api([exchangeReporting("0.65.0"), ...personRoutes(state)]);
  const unchanged = await push(older);
  assert.equal(unchanged.pages.unchanged, 1);
  assert.deepEqual(sentToSite(older), []);

  // Sent again, a page carries every key it declares, so it is refused and the message names both.
  await editBody("A local edit.");
  await assert.rejects(push(older), (error) => error?.code === "cli.taproot_outdated"
    && error.field === "structuredDataPerson" && /displayAuthor/u.test(error.message));
  assert.deepEqual(sentToSite(older), []);
});

test("with an older Taproot reported, a Markdown source's declared keys are refused on any template that sends them", async (site) => {
  const cafe = TYPED_SOURCES["pages/cafe.md"].replace("title: Cafe", "title: Cafe\nstructuredDataPerson: false");
  const aboutWith = (lines) => `---\ntitle: About us\npath: about\n${lines}---\n\nHi.\n`;
  for (const [file, source, field, routes] of [
    ["pages/about.md", aboutWith("displayAuthor: jane-doe\n"), "displayAuthor", [authorsRoute(DISPLAY_AUTHORS), ...typedCreateRoutes()]],
    ["pages/about.md", aboutWith("structuredDataPerson: false\n"), "structuredDataPerson", typedCreateRoutes()],
    ["pages/cafe.md", cafe, "structuredDataPerson", typedCreateRoutes()],
  ]) {
    const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), [file]: source });
    const signedIn = await signIn(workspace);
    const wire = api([exchangeReporting("0.65.0"), ...routes]);
    await assert.rejects(
      pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT, ...signedIn }).invocation),
      (error) => error?.code === "cli.taproot_outdated" && error.field === field,
      `${file} ${field}`,
    );
    assert.deepEqual(sentToSite(wire), [], `${file} ${field}`);
  }

  // A page that declares none of the new keys is sent as before.
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), "pages/about.md": aboutWith("") });
  const wire = api([exchangeReporting("0.65.0"), ...typedCreateRoutes()]);
  await pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT, ...(await signIn(workspace)) }).invocation);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 1);
});

test("with an older Taproot reported, plan does not list a page that would send a new field as ready, and apply uploads nothing", async (site) => {
  const credited = "---\ntitle: About us\npath: about\ndisplayAuthor: jane-doe\n---\n\n![The studio](media/studio.png)\n";
  // The home page and the media are pending, so apply would upload before it reached the pages.
  const workspace = await fixture(site, wholeWorkspace({ files: { "pages/about.md": credited } }));
  const signedIn = await signIn(workspace);
  const site_ = (latest) => api([exchangeReporting(latest), authorsRoute(DISPLAY_AUTHORS), ...siteRoutes()]);
  const run = (verb, wire, extra = {}) => VERB_HANDLERS[verb]({ ...invoke(workspace, wire, { verb, ...signedIn }).invocation, ...extra });

  const older = site_("0.65.0");
  const refused = await run("plan", older);
  assert.equal(refused.ready, false);
  assert.ok(refused.problems.some((problem) => problem.code === "cli.taproot_outdated" && problem.field === "displayAuthor"));
  assert.equal(refused.steps.find((entry) => entry.step === "pages push").status, "blocked");
  assert.deepEqual(sentToSite(older), []);

  const ready = await run("plan", site_("0.66.0"));
  assert.equal(ready.ready, true, JSON.stringify(ready.problems));
  assert.equal(ready.steps.find((entry) => entry.step === "media upload").status, "ready");
  const unreported = await run("plan", site_(undefined));
  assert.equal(unreported.ready, true, JSON.stringify(unreported.problems));

  // A plan made against a compatible Taproot and applied against an older one reports the compatibility
  // refusal rather than a stale plan, and no media was uploaded first.
  const stale = site_("0.65.0");
  await assert.rejects(
    run("apply", stale, { planHash: ready.planHash }),
    (error) => error?.code === "cli.taproot_outdated" && error.field === "displayAuthor",
  );
  assert.deepEqual(sentToSite(stale), []);
  assert.equal(stale.matching("POST", REQUEST_UPLOAD).length, 0);

  // Against a Taproot that has the release the same plan applies, uploads included.
  const current = site_("0.66.0");
  const applied = await run("apply", current, { planHash: ready.planHash });
  assert.deepEqual(
    applied.applied.map((entry) => entry.step).filter((step) => step === "media upload" || step === "pages push"),
    ["media upload", "pages push"],
  );
  assert.equal(current.matching("POST", REQUEST_UPLOAD).length, 1);
  assert.equal(current.matching("POST", PAGES_COLLECTION).length, 1);
  assert.equal(current.matching("POST", PAGES_COLLECTION)[0].body.displayAuthor, "jane-doe");
});

test("a listing and an authors.json past 1 MiB are read in full, and validate reads the file back", async (site) => {
  const files = wholeWorkspace({
    uploaded: true,
    files: {
      "pages/known.md": "---\ntitle: Known\npath: known\ndisplayAuthor: author-007\n---\n\nHi.\n",
      "pages/absent.md": "---\ntitle: Absent\npath: absent\ndisplayAuthor: ghost-writer\n---\n\nHi.\n",
    },
  });
  const workspace = await fixture(site, files);
  const listing = { authors: Array.from({ length: 200 }, (_, index) => wideAuthor(index + 1)), members: [] };
  assert.equal(Buffer.byteLength(listing.authors[0].sameAs[0], "utf8"), 2048);
  const wire = api([authorsRoute(listing)]);
  // The response is past the ordinary 1 MiB bound; the listing's own bound reads it.
  assert.ok(Buffer.byteLength(JSON.stringify(listing), "utf8") > 1024 * 1024);

  const result = await VERB_HANDLERS["authors list"](invoke(workspace, wire, { verb: "authors list" }).invocation);

  assert.equal(result.authors.total, 200);
  const written = await stat(workspacePath(workspace, "authors.json"));
  assert.ok(written.size > 1024 * 1024, `authors.json is ${written.size} bytes`);
  const file = await readWorkspaceJson(workspace, "authors.json", WORKSPACE_LIMITS.authorsBytes);
  assert.deepEqual(file.authors[199].sameAs, listing.authors[199].sameAs);

  // An unread file would report both handles or neither: only the absent one is unverified.
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  assert.deepEqual(
    validated.result.authorWarnings.items.map(({ code, file: source, author }) => [code, source, author]),
    [["pages.display_author_unverified", "pages/absent.md", "ghost-writer"]],
  );
});

test("authors list stays under the result bound with every author's profile links, and points at authors.json", async (site) => {
  const workspace = await fixture(site);
  const links = Array.from({ length: 4 }, (_, index) => `https://example.com/${String(index).repeat(500)}`);
  const listing = {
    authors: Array.from({ length: 200 }, (_, index) => ({
      handle: `author-${index + 1}`,
      displayName: `Author ${index + 1}`,
      hasEmail: false,
      linkUrl: `https://example.com/author-${index + 1}`,
      sameAs: links,
    })),
    members: [OWNER_MEMBER],
  };
  assert.ok(Buffer.byteLength(JSON.stringify(listing), "utf8") > LIMITS.githubOutputBytes);

  const run = await cliRun(workspace, ["authors", "list"], api([authorsRoute(listing)]));

  assert.equal(run.exitCode, 0, run.stderr);
  assert.ok(Buffer.byteLength(JSON.stringify(run.result), "utf8") < LIMITS.githubOutputBytes);
  assert.equal(run.result.authors.total, 200);
  assert.equal(run.result.authors.items.some((author) => Object.hasOwn(author, "sameAs")), false);
  assert.equal(run.result.sameAsFile, "authors.json");
  const file = await readWorkspaceJson(workspace, "authors.json");
  assert.deepEqual(file.authors.map((author) => author.sameAs.length), Array(200).fill(4));
});