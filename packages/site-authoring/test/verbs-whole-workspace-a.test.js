import { assertTimeCloseTo, CHROME_OFFLINE_PAGE_LIMITATION, assert, appendFile, readdir, readFile, rm, stat, writeFile, path, test, CHROME_UNAVAILABLE_MESSAGE, LIMITS, markdownToProseMirror, validateDocument, structuredDataCorpus, VERB_HANDLERS, navPush, pagesPush, status, pageSourceRegistry, workspaceContentHash, writeWorkspaceFile, SITE_ID, HOME_PAGE_ID, ABOUT_PAGE_ID, STORY_PAGE_ID, NEW_PAGE_ID, IMAGE_ID, DRAFT_REVISION, PRESIGNED_URL, REAL_CONTENT, png, fixture, workspacePath, readWorkspaceJson, jsonResponse, violation, api, invoke, paragraphDocument, resourceIdFor, navId, pageSummary, freeFormPageDetail, PAGES_LIST, PAGE_SCHEDULES, PAGE_BY_ID, TAG_CAPABILITIES_PATH, PUBLISH_DRAFTS, PAGES_COLLECTION, NAVIGATION, AUTHORS, REDIRECT_REVISION, SETTINGS, FOOTER_SETTINGS, PRESENTATION, PRESENTATION_REVISION, NEXT_PRESENTATION_REVISION, DEPLOY, SITE_IMAGES, PLACES_SEARCH, PLACES_SELECT, PLACE_CATEGORY, STRUCTURED_DATA, PLACE_CATEGORIES, REQUEST_UPLOAD, CONFIRM_UPLOAD, PRESIGNED_PUT, SITE_VIDEOS, manifestFixture, themeWorkspace, presentationReply, presentationSaveReply, FOLDER_SOURCE, draftSummary, pushRoutes, TYPED_PLACE_ID, TYPED_SOURCES, TYPED_MEDIA_MANIFEST, typedCreateRoutes, displayAuthorSource, NAV_PAGES_ROUTE, NAVIGATION_REVISION_AFTER_SAVE, redirectsDocument, VIDEO_ID, FASTSTART, unreadableMp4, formsRoute, formPage, denied, PUBLIC_ORIGIN, deliveryRoutes, HOME_ENTRY, STUDIO_MEDIA_MANIFEST, contentHashOf, wholeWorkspace, BROKEN_PAGES, siteRoutes, cliRun, writes, workspaceWithGeneratedFolder, WORKSPACE_CONTACT_FORM, aboutPlacingForm, TAGGED_ARTICLE_FILE, NEW_TAGGED_ARTICLE_BODY_REVISION, SAVED_ARTICLE_TAG_REVISION, NEW_ARTICLE_TAG_REVISION, TAGGED_ARTICLE_EXPECTATIONS, ARTICLE_TAG_WRITES_ALLOWED, articleWithTags, taggedArticleFixture, committedLostSave, routesHolding, linkedFooterWorkspace, heldImages, JANE, OWNER_MEMBER, authorsRoute, faintHeadings } from "../test-support/verbs-harness.js";


test("validate checks a pulled workspace with no credential or request and reports every problem at once", async (site) => {
  const clean = await fixture(site, wholeWorkspace({ uploaded: true }));
  const passed = await cliRun(clean, ["validate"]);
  assert.equal(passed.exitCode, 0, passed.stderr);
  assert.equal(passed.result.offline, true);
  assert.deepEqual(passed.result.workspace, { manifest: ".taproot-site-manifest.json", settingsOnly: false });
  assert.ok(passed.result.doesNotProve.includes(CHROME_OFFLINE_PAGE_LIMITATION));
  assert.equal(passed.result.validated.pages.total, 2);

  const broken = await fixture(site, wholeWorkspace({
    navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_PAGE", title: "Nowhere", resourceId: resourceIdFor(STORY_PAGE_ID) }],
    files: BROKEN_PAGES,
    uploaded: true,
  }));
  const failed = await cliRun(broken, ["validate"]);
  assert.equal(failed.exitCode, 1);
  const found = failed.result.error.problems.map((problem) => [problem.area, problem.file, problem.code]);
  assert.deepEqual(found, [
    ["navigation", "nav.json", "nav.resource_unknown"],
    ["pages", "pages/bad-path.md", "pages.path_unsupported"],
    ["pages", "pages/missing-media.md", "content.markdown_image"],
  ]);
  assert.equal(failed.result.error.problemCount, 3);
  assert.equal(failed.result.error.code, "nav.resource_unknown");
  for (const [, file] of found) assert.ok(failed.stderr.includes(file), `stderr names ${file}`);
});

test("validate publishes chrome warnings once and reports an unavailable fit", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  faintHeadings(files["settings/taproot-styles.json"].settings.lightTheme);
  const workspace = await fixture(site, files);
  const compare = await cliRun(workspace, ["validate"]);
  const expected = /^chrome: theme\.contrast_text_below_aa; lightTheme; light header brand-text\/rest; /u;
  assert.equal(compare.exitCode, 0, compare.stderr);
  const [warning, ...others] = compare.result.warnings.items.filter((item) => expected.test(item));
  assert.deepEqual(others, []);
  assert.equal(compare.stderr.split("\n").filter((line) => line.includes(`Espalier warning: ${warning}`)).length, 1);

  const unavailable = await cliRun(workspace, ["validate"], undefined, REAL_CONTENT, {
    loadChromeFit: async () => ({ themeFitReportSuite() { throw new Error("could not measure"); } }),
  });
  assert.equal(unavailable.exitCode, 0, unavailable.stderr);
  assert.equal(unavailable.result.warnings.items.filter((item) => item === CHROME_UNAVAILABLE_MESSAGE).length, 1);

  const publishing = files["settings/site-publishing-preferences.json"];
  publishing.settings.footerSettings.showBrand = "invalid";
  await writeFile(workspacePath(workspace, "settings/site-publishing-preferences.json"), JSON.stringify(publishing));
  const refused = await cliRun(workspace, ["validate"]);
  assert.equal(refused.exitCode, 1);
  assert.deepEqual(refused.result.error, { code: "footer.field_invalid", field: "footerSettings.showBrand" });
  assert.ok(!refused.stderr.includes("Espalier warning: chrome:"));
});

test("validate reports footer fit for a full workspace with long brand text", async site => {
  const files = wholeWorkspace({ uploaded: true });
  files["settings/site-header.json"].settings.brandText = "Brand" + "x".repeat(90);
  files["settings/site-publishing-preferences.json"].settings.footerSettings.enabled = true;
  const workspace = await fixture(site, files);
  const checked = await cliRun(workspace, ["validate"]);
  assert.equal(checked.exitCode, 0, checked.stderr);
  assert.equal(checked.result.offline, true);
  const finding = checked.result.findings.items.find(item => item.rule === "footer.word_breaks");
  assert.equal(finding.detail, "desktop:brand");
  assert.equal(finding.file, "settings/site-publishing-preferences.json");
  assert.equal(Object.hasOwn(finding, "path"), false);
  assert.match(checked.stderr, /Widen the brand or shorten its text/u);
});

test("validate distinguishes a collapsed footer button that overflows on a small phone", async (site) => {
  for (const [style, label, detail] of [
    ["button", "Read more from the test kitchen", "small_phone:aside-button"],
    ["bold-link", "Read more from the test kitchen", undefined],
    ["button", "Contact", undefined],
  ]) {
    const files = wholeWorkspace({ uploaded: true });
    Object.assign(files["settings/site-publishing-preferences.json"].settings.footerSettings, {
      enabled: true,
      showBrand: false,
      asideCtaStyle: style,
      asideCta: { id: navId(30), label, externalUrl: "https://example.com/contact" },
    });
    const workspace = await fixture(site, files);
    const checked = await cliRun(workspace, ["validate"]);
    assert.equal(checked.exitCode, 0, checked.stderr);
    const findings = checked.result.findings.items.filter(item => item.rule === "footer.word_breaks");
    assert.deepEqual(findings.map(item => item.detail), detail ? [detail] : []);
    if (detail) assert.match(checked.stderr, /footer button.*may overflow/u);
  }
});

test("validate checks a settings-only workspace footer without claiming page rules ran", async site => {
  const words = Array.from({ length: 15 }, (_, index) => `Word${index}${"x".repeat(48)}`);
  const files = themeWorkspace({ footerSettings: {
    enabled: true,
    showBrand: false,
    asideBodyContent: { paragraphs: [{ runs: [{ text: words.join(" ") }] }] },
  } });
  files[".taproot-site-manifest.json"].authoringSurface = "docs-presentation";
  const workspace = await fixture(site, files, { config: { authoringSurface: "docs-presentation" } });
  const checked = await cliRun(workspace, ["validate"]);
  assert.equal(checked.exitCode, 0, checked.stderr);
  assert.equal(checked.result.offline, true);
  assert.equal(checked.result.workspace.settingsOnly, true);
  assert.equal(checked.result.findings.total, words.length);
  assert.equal(checked.result.findings.warnings, words.length);
  assert.equal(checked.result.findings.items.length, 12);
  assert.deepEqual(checked.result.siteChecks, {
    ranOffline: ["footer.word_breaks", "brand.logo_on_surface"],
    skipped: ["brand.logo_on_surface"],
  });
  assert.match(checked.stderr, /and 3 more footer fit/u);
  assert.equal(Object.hasOwn(checked.result.validated, "pages"), false);
});

test("pages push --dry-run checks every page against the site, lists what it would send, and sends nothing", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  const wire = api(siteRoutes());
  const clean = await cliRun(workspace, ["pages", "push", "--dry-run"], wire);
  assert.equal(clean.exitCode, 0, clean.stderr);
  assert.equal(clean.result.dryRun, true);
  assert.equal(clean.result.pages.wouldCreate, 1);
  assert.equal(clean.result.pages.wouldUpdate, 1);
  assert.deepEqual(clean.result.pages.items.map((item) => [item.path, item.action]), [
    ["about", "created"],
    ["/", "updated"],
  ]);
  assert.deepEqual(writes(wire), []);

  for (const [file, contents] of Object.entries(BROKEN_PAGES)) {
    await writeFile(workspacePath(workspace, file), contents);
  }
  const refused = await cliRun(workspace, ["pages", "push", "--dry-run"], wire);
  assert.equal(refused.exitCode, 1);
  assert.deepEqual(refused.result.error.problems.map((problem) => [problem.file, problem.code]), [
    ["pages/bad-path.md", "pages.path_unsupported"],
    ["pages/missing-media.md", "content.markdown_image"],
  ]);
  // The real push refuses with the same list before sending anything.
  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 1);
  assert.equal(pushed.result.error.problemCount, 2);
  assert.deepEqual(writes(wire), []);
});

test("validate refuses a description over 1000 characters (TR01194)", async (site) => {
  const long = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: { "pages/notes.md": `---\ntitle: Notes\npath: notes\ndescription: ${"x".repeat(1001)}\n---\n\nText.\n` },
  }));
  const refused = await cliRun(long, ["validate"]);
  assert.equal(refused.exitCode, 1);
  const codes = [refused.result.error.code, ...(refused.result.error.problems ?? []).map((problem) => problem.code)];
  assert.ok(codes.includes("pages.description_too_long"), JSON.stringify(refused.result.error));
});

test("validate warns on a description search results will cut off (TR01194)", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: { "pages/notes.md": `---\ntitle: Notes\npath: notes\ndescription: ${"x".repeat(200)}\n---\n\nText.\n` },
  }));
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  assert.deepEqual(validated.result.descriptionWarnings.items.map((item) => [item.file, item.length]), [
    ["pages/notes.md", 200],
  ]);
});

test("validate accepts a pulled generated page and warns on its custom description only (TR01195)", async (site) => {
  const plain = await fixture(site, workspaceWithGeneratedFolder({}));
  const accepted = await cliRun(plain, ["validate"]);
  assert.equal(accepted.exitCode, 0, accepted.stderr);
  // The long description the site derived is not the owner's to shorten.
  assert.equal(accepted.result.descriptionWarnings, undefined);

  const long = await fixture(site, workspaceWithGeneratedFolder({
    customDescription: "x".repeat(200),
    introductionBody: paragraphDocument("Intro."),
  }));
  const warned = await cliRun(long, ["validate"]);
  assert.equal(warned.exitCode, 0, warned.stderr);
  assert.deepEqual(warned.result.descriptionWarnings.items.map((item) => [item.file, item.length]), [[FOLDER_SOURCE, 200]]);

  const refused = await fixture(site, workspaceWithGeneratedFolder({ customDescription: "x".repeat(1001) }));
  const failed = await cliRun(refused, ["validate"]);
  assert.equal(failed.exitCode, 1);
  const codes = [failed.result.error.code, ...(failed.result.error.problems ?? []).map((problem) => problem.code)];
  assert.ok(codes.includes("pages.description_too_long"), JSON.stringify(failed.result.error));
});

test("validate refuses a generated page whose identity was edited, and autolinks in its introduction are warned about (TR01195)", async (site) => {
  const edited = await fixture(site, workspaceWithGeneratedFolder({ kind: "GENERATED_PAGE_KIND_PUBLISHED_INDEX" }));
  const failed = await cliRun(edited, ["validate"]);
  assert.equal(failed.exitCode, 1);
  const codes = [failed.result.error.code, ...(failed.result.error.problems ?? []).map((problem) => problem.code)];
  assert.ok(codes.includes("pages.generated_identity"), JSON.stringify(failed.result.error));

  const linked = await fixture(site, workspaceWithGeneratedFolder({
    introductionBody: {
      type: "doc",
      content: [{
        type: "paragraph",
        content: [{
          type: "text",
          text: "ASP.NET",
          marks: [{ type: "link", attrs: { href: "http://ASP.NET" } }],
        }],
      }],
    },
  }));
  const warned = await cliRun(linked, ["validate"]);
  assert.equal(warned.exitCode, 0, warned.stderr);
  assert.deepEqual(warned.result.linkWarnings.items.map((item) => [item.code, item.file, item.text]), [
    ["content.link_autolinked", FOLDER_SOURCE, "ASP.NET"],
  ]);
});

test("validate and pages push --dry-run warn on an autolink-shaped link without refusing (TR01198)", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: { "pages/notes.md": "---\ntitle: Notes\npath: notes\n---\n\nBuilt on [ASP.NET](http://ASP.NET) Core.\n" },
  }));
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  assert.deepEqual(validated.result.linkWarnings.items.map((item) => [item.code, item.file, item.text]), [
    ["content.link_autolinked", "pages/notes.md", "ASP.NET"],
  ]);
  assert.ok(validated.stderr.includes("looks made by autolinking"));
  const wire = api(siteRoutes());
  const dryRun = await cliRun(workspace, ["pages", "push", "--dry-run"], wire);
  assert.equal(dryRun.exitCode, 0, dryRun.stderr);
  assert.equal(dryRun.result.linkWarnings.total, 1);
  assert.deepEqual(writes(wire), []);
});

test("validate reports a link to a page the workspace lacks as a warning, and names the checks only the site runs (TR01085)", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: {
      "pages/notes.md":
        "---\ntitle: Notes for everyone\npath: notes\ndescription: Notes about the team and its work, projects, and useful references.\n---\n\n# Notes\n\nSee [the team](/team), [this page](/notes) and [the web](https://example.com).\n",
    },
  }));
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  // The fixture's own pages carry page-structure warnings (TR00947); this test is about notes.md.
  const forNotes = (result) => result.findings.items.filter((item) => item.file === "pages/notes.md");
  assert.deepEqual(
    forNotes(validated.result).map((item) => [item.rule, item.severity, item.file, item.subject]),
    [["link.page_missing", "warning", "pages/notes.md", "/team"]],
  );
  assert.equal(validated.result.findings.errors, 0);
  assert.equal(validated.result.findings.warnings, validated.result.findings.total);
  assert.ok(validated.result.siteChecks.ranOffline.includes("link.page_missing"));
  assert.ok(validated.result.siteChecks.checkedBySite.includes("form.archived"));
  assert.ok(validated.result.siteChecks.checkedBySite.includes("image.missing"));
  assert.ok(validated.stderr.includes("pages/notes.md links to /team"));

  const clean = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: {
      "pages/notes.md": "---\ntitle: Notes for everyone\npath: notes\ndescription: Notes about the team and its work, projects, and useful references.\n---\n\n# Notes\n\nSee [this page](/notes).\n",
    },
  }));
  const quiet = await cliRun(clean, ["validate"]);
  assert.equal(quiet.exitCode, 0, quiet.stderr);
  assert.deepEqual(forNotes(quiet.result), []);
});

test("validate warns when a free-form page has no h1, or a banner or earlier heading already claims it (TR00947)", async (site) => {
  const front = (path) => `---\ntitle: A useful page title\npath: ${path}\ndescription: A useful overview of this topic, with enough detail for readers.\n---\n\n`;
  const workspace = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: {
      "pages/bare.md": `${front("bare")}Just text, no heading.\n`,
      "pages/doubled.md": `${front("doubled")}# First\n\nText.\n\n# Second\n\n### Deep\n`,
      "pages/titled.md": `${front("titled")}# Title\n\n## Part\n`,
      "pages/skips.md": `${front("skips")}# Title\n\n### Skipped a level\n`,
    },
  }));
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  assert.deepEqual(
    validated.result.findings.items
      .filter((item) => /^pages\/(bare|doubled|titled|skips)\.md$/u.test(item.file))
      .map((item) => [item.file, item.rule, item.subject, item.detail]),
    [
      ["pages/bare.md", "seo.h1_missing", "", undefined],
      ["pages/doubled.md", "seo.h1_demoted", "Second", "heading"],
      ["pages/skips.md", "seo.heading_renumbered", "Skipped a level", "3>2"],
    ],
  );
  assert.ok(validated.result.siteChecks.ranOffline.includes("seo.h1_missing"));
  assert.ok(validated.result.siteChecks.checkedInEditor.includes("seo.social_image_fallback"));
  assert.ok(validated.stderr.includes("pages/bare.md has no h1"));
  assert.ok(validated.stderr.includes("pages/doubled.md has the title 'Second', which publishes as an h2"));
});

test("validate refuses a form key that no form file in the workspace has, naming the file it expected (TR01081)", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: { "forms/contact.json": WORKSPACE_CONTACT_FORM, "pages/about.md": aboutPlacingForm("contakt") },
  }));
  const failed = await cliRun(workspace, ["validate"]);

  assert.equal(failed.exitCode, 1);
  assert.equal(failed.result.error.code, "pages.form_unknown");
  assert.equal(failed.result.error.rule, "form.key_unknown");
  assert.equal(failed.result.error.field, "pages/about.md");
  assert.match(failed.stderr, /forms\/contakt\.json/u);
});

test("validate accepts a form key a workspace form file has, and a workspace with no form files at all (TR01081)", async (site) => {
  const withFile = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: { "forms/contact.json": WORKSPACE_CONTACT_FORM, "pages/about.md": aboutPlacingForm("contact") },
  }));
  const accepted = await cliRun(withFile, ["validate"]);
  assert.equal(accepted.exitCode, 0, accepted.stderr);

  // A site whose forms were created elsewhere still validates; the site is asked on push.
  const withoutFiles = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: { "pages/about.md": aboutPlacingForm("contakt") },
  }));
  const elsewhere = await cliRun(withoutFiles, ["validate"]);
  assert.equal(elsewhere.exitCode, 0, elsewhere.stderr);
});

test("validate names the form key check as skipped when no form file could be read, and reports the form file's own problem (TR01081)", async (site) => {
  const none = await fixture(site, wholeWorkspace({ uploaded: true, files: { "pages/about.md": aboutPlacingForm("contakt") } }));
  const skipped = await cliRun(none, ["validate"]);
  assert.equal(skipped.exitCode, 0, skipped.stderr);
  assert.deepEqual(skipped.result.siteChecks.skipped, ["a11y.image_default_missing", "seo.share_image_shape", "form.key_unknown", "footer.word_breaks", "brand.logo_on_surface"]);

  const broken = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: {
      "forms/contact.json": WORKSPACE_CONTACT_FORM,
      "forms/other.json": { key: "other" },
      "pages/about.md": aboutPlacingForm("contakt"),
    },
  }));
  const failed = await cliRun(broken, ["validate"]);
  assert.equal(failed.exitCode, 1);
  assert.match(failed.stderr, /forms\/other\.json/u);
  assert.doesNotMatch(failed.stderr, /form\.key_unknown|contakt/u);
});

test("pages push does not read the forms folder unless a placed key is missing from the site (TR01081)", async (site) => {
  const workspace = await fixture(site, {
    ...formPage("contact"),
    "forms/Bad Name.json": WORKSPACE_CONTACT_FORM,
  });
  const wire = api([...pushRoutes(), formsRoute()]);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT });

  const result = await pagesPush(invocation);

  assert.equal(result.pages.created, 1);

  // When the key is missing the hint is simply left out; the refusal itself stands.
  const missing = await fixture(site, { ...formPage("nope"), "forms/Bad Name.json": WORKSPACE_CONTACT_FORM });
  const second = invoke(missing, api([...pushRoutes(), formsRoute()]), { verb: "pages push", content: REAL_CONTENT });
  await assert.rejects(pagesPush(second.invocation), (error) =>
    error?.code === "pages.form_unknown" && !/workspace has no/u.test(error.message));
});

test("validate still refuses a placed form key after the workspace's last form file is deleted (TR01081)", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: { "forms/contact.json": WORKSPACE_CONTACT_FORM, "pages/about.md": aboutPlacingForm("contact") },
  }));
  assert.equal((await cliRun(workspace, ["validate"])).exitCode, 0);
  await rm(path.join(workspace.workspaceDir, "forms", "contact.json"));

  const failed = await cliRun(workspace, ["validate"]);

  assert.equal(failed.exitCode, 1);
  assert.equal(failed.result.error.rule, "form.key_unknown");
  assert.match(failed.stderr, /forms\/contact\.json/u);
});

test("pages push says the workspace has no form file when the site lacks the key too (TR01081)", async (site) => {
  const withFile = await fixture(site, { ...formPage("missing"), "forms/contact.json": WORKSPACE_CONTACT_FORM });
  const wire = api([...pushRoutes(), formsRoute()]);
  const { invocation } = invoke(withFile, wire, { verb: "pages push", content: REAL_CONTENT });
  await assert.rejects(pagesPush(invocation), (error) =>
    error?.code === "pages.form_unknown" && /workspace has no forms\/missing\.json/u.test(error.message));

  // A key whose file exists locally but is not on the site yet is told to push the form.
  const unpushed = await fixture(site, { ...formPage("contact"), "forms/contact.json": WORKSPACE_CONTACT_FORM });
  const emptySite = api([...pushRoutes(), formsRoute([])]);
  const second = invoke(unpushed, emptySite, { verb: "pages push", content: REAL_CONTENT });
  await assert.rejects(pagesPush(second.invocation), (error) =>
    error?.code === "pages.form_unknown" && /forms push/u.test(error.message) && !/workspace has no/u.test(error.message));
});

test("validate calls out a long title and a confirmed empty description (TR01319)", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    uploaded: true,
    files: {
      "pages/long.md": `---\ntitle: ${"A very long title ".repeat(5).trim()}\npath: long\ndescription:\n---\n\n# Long\n`,
    },
  }));
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  assert.deepEqual(
    validated.result.findings.items.filter((item) => item.file === "pages/long.md").map((item) => [item.rule, item.detail]),
    [["seo.title_long", "89"], ["seo.description_missing", undefined]],
  );
});

test("a refusal's problem list stays inside the result bound however many pages fail", async (site) => {
  const files = {};
  for (let index = 0; index < 400; index += 1) {
    files[`pages/broken-${String(index).padStart(3, "0")}.md`] =
      `---\ntitle: Broken ${index}\npath: Broken Page ${index}\n---\n\nText.\n`;
  }
  const workspace = await fixture(site, wholeWorkspace({ files, uploaded: true }));
  const failed = await cliRun(workspace, ["validate"]);
  assert.equal(failed.exitCode, 1);
  assert.deepEqual(failed.stderr.split("\n").filter((line) => line.startsWith("  ") && !line.includes("[pages.path_unsupported]")), []);
  assert.equal(failed.result.error.problemCount, 400);
  assert.equal(failed.result.error.problemsTruncated, true);
  assert.ok(failed.result.error.problems.length > 50);
  assert.ok(failed.result.error.problems.length < 400);
  // stderr carries every one.
  assert.equal(failed.stderr.split("\n").filter((line) => line.startsWith("  pages/broken-")).length, 400);
});

test("plan checks reusable CTA links against new and renamed pages in the same plan", async (site) => {
  const block = (key) => ({ key, name: key, type: "cta", data: { buttonText: "Visit", buttonUrl: "/" + key } });
  const files = wholeWorkspace({ uploaded: true, files: {
    "pages/story.md": "---\ntitle: Story\npath: story\n---\n\nText.\n",
    "settings/reusable-blocks.json": { blocks: [block("about"), block("story")] },
  } });
  const story = pageSummary({ pageId: STORY_PAGE_ID, path: "old-story", title: "Story" });
  files[".taproot-site-manifest.json"].pages.push({ ...story, workspaceMode: "editable", file: "pages/story.md", sourceFormat: "markdown" });
  const workspace = await fixture(site, files);
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: { ...presentationReply(), reusableBlockDefinitions: { blocks: [] } } },
    ...siteRoutes({ live: [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" }), story] }),
  ]);
  const validated = await cliRun(workspace, ["validate"]);
  assert.equal(validated.exitCode, 0, validated.stderr);
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.exitCode, 0, planned.stderr);
  assert.deepEqual(planned.result.problems, []);
  assert.equal(planned.result.steps.find(({ step }) => step === "theme push").status, "ready");
  assert.doesNotMatch(planned.stderr, /missing from the workspace page inventory/u);
  const standalone = await cliRun(workspace, ["theme", "push", "--dry-run"], wire);
  assert.equal(standalone.exitCode, 0, standalone.stderr);
  assert.equal(standalone.result.reusableBlocks.workspace.links, "unresolved");
  assert.deepEqual(standalone.result.reusableBlocks.workspace.unresolvedLinks.items, [
    { key: "about", path: "/about" },
    { key: "story", path: "/story" },
  ]);
  assert.match(standalone.stderr, /missing from the workspace page inventory/u);
  assert.deepEqual(writes(wire), []);
});

test("plan warns about new, replaced and cleared assignments without blocking draft writes", async (site) => {
  const workspace = await fixture(site, wholeWorkspace());
  const wire = api([
    {
      method: "GET", pattern: PRESENTATION,
      reply: presentationReply({ publishing: { legalDocuments: { privacy: ABOUT_PAGE_ID, terms: HOME_PAGE_ID, cookies: STORY_PAGE_ID } },
        footerSettings: themeWorkspace()["settings/site-publishing-preferences.json"].settings.footerSettings }),
    },
    {
      method: "GET", pattern: SETTINGS, reply: (call) => {
        assert.equal(call.query.get("environment"), "SITE_ENVIRONMENT_PRODUCTION");
        return { sitePublishingPreferences: { legalDocuments: { terms: STORY_PAGE_ID, cookies: STORY_PAGE_ID, disclosures: HOME_PAGE_ID } } };
      },
    },
    ...siteRoutes(),
  ]);
  const { result, stderr } = await cliRun(workspace, ["plan"], wire);
  assert.equal(result.ready, true, stderr);
  assert.deepEqual(result.legalMap.undeployedPurposes, ["privacy", "terms", "disclosures"]);
  assert.match(stderr, /CLI staging.*blocked/u);
  assert.deepEqual(writes(wire), []);
});

test("plan orders the remaining steps, binds them to a hash, and writes nothing", async (site) => {
  const files = wholeWorkspace({
    navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Blog", externalUrl: "https://example.com/blog" }],
  });
  faintHeadings(files["settings/taproot-styles.json"].settings.lightTheme);
  const workspace = await fixture(site, files);
  const wire = api(siteRoutes());
  const planned = await cliRun(workspace, ["plan"], wire);

  assert.equal(planned.exitCode, 0, planned.stderr);
  assert.ok(!planned.stderr.includes("theme.contrast_text_below_aa"));
  assert.equal(Object.hasOwn(planned.result, "siteChecks"), false);
  assert.match(planned.result.planHash, /^sha256:[0-9a-f]{64}$/u);
  assert.deepEqual(planned.result.problems, []);
  assert.equal(planned.result.ready, true);
  assert.deepEqual(planned.result.steps.map((entry) => [entry.step, entry.status]), [
    ["media upload", "ready"],
    ["pages push", "ready"],
    ["footer push", "nothing to do"],
    ["theme push", "ready"],
    ["nav push", "ready"],
  ]);
  assert.deepEqual(planned.result.steps[0].items, ["media/studio.png"]);
  assert.equal(planned.result.steps[1].create, 1);
  assert.equal(planned.result.steps[1].update, 1);
  assert.ok(planned.result.steps.every((entry) => typeof entry.reason === "string"));
  assert.deepEqual(writes(wire), []);
  // Nothing in the workspace moved either: the same plan hashes the same.
  const again = await cliRun(workspace, ["plan"], wire);
  assert.equal(again.result.planHash, planned.result.planHash);
});

test("validate warns and pages push refuses a listing tag absent from the pulled catalog", async (site) => {
  const files = wholeWorkspace({ uploaded: true, files: {
    "pages/list.md": [
      "---", "title: Soups", "path: list", "description: Browse the soups.", "---", "", "# Soups", "",
      "```component:latest-posts", '{"count":"all","tags":["Soups"]}', "```", "",
    ].join("\n"),
    "pages/soup.md": [
      "---", "title: A soup", "path: soup", "description: A soup.", "template: article", 'tags: ["Soups"]', "---", "",
      "# A soup", "", "Roast the tomatoes.", "",
    ].join("\n"),
  } });
  files[".taproot-site-manifest.json"].presentation.authoredTagSlugs = [];
  const workspace = await fixture(site, files);
  const wire = api([
    { method: "GET", pattern: TAG_CAPABILITIES_PATH, reply: ARTICLE_TAG_WRITES_ALLOWED },
    ...pushRoutes(),
  ]);
  const push = (pagePaths, dryRun) => pagesPush(invoke(workspace, wire, {
    verb: "pages push", dryRun, pagePaths, content: REAL_CONTENT,
  }).invocation);

  // Unselected workspace files cannot create a tag for a targeted push.
  await assert.rejects(push(["list"], false), (error) =>
    error.code === "pages.latest_posts_tag_unknown" && /pages\/list\.md.*Soups/u.test(error.message));
  const both = await push(["list", "soup"], true);
  assert.equal(both.pages.wouldCreate, 2);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);

  await rm(workspacePath(workspace, "pages/soup.md"));
  const validation = await cliRun(workspace, ["validate"]);
  assert.equal(validation.exitCode, 0, validation.stderr);
  assert.equal(validation.result.latestPostsWarnings.count, 1);
  assert.equal(validation.result.latestPostsWarnings.items[0].file, "pages/list.md");
  assert.match(validation.stderr, /Warning:.*pages\/list\.md.*Soups/u);

  const listPath = workspacePath(workspace, "pages/list.md");
  const unknownTags = Array.from({ length: 100 }, (_, index) => "Missing soup tag " + index);
  await writeFile(listPath, (await readFile(listPath, "utf8")).replace(
    '["Soups"]', JSON.stringify(unknownTags),
  ));
  const bounded = await cliRun(workspace, ["validate"]);
  assert.equal(bounded.exitCode, 0, bounded.stderr);
  const report = bounded.result.latestPostsWarnings;
  assert.equal(report.count, unknownTags.length);
  assert.equal(report.truncated, true);
  assert.ok(report.items.length < report.count);
  assert.match(bounded.stderr, new RegExp("Additional Latest Posts tag warnings: " + (report.count - report.items.length)));
  assert.equal(bounded.stderr.match(/Warning:.*absent from the pulled tag catalog/gu)?.length, report.items.length);
});

test("tagged apply sends the selected version's two tokens and records the confirmed clear", async (site) => {
  const { workspace, wire, storedBaseline } = await taggedArticleFixture(site, { tags: [], baselineSlugs: null });
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.ready, true, planned.stderr);
  assert.equal(wire.matching("GET", TAG_CAPABILITIES_PATH).length, 1);
  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.exitCode, 0, applied.stderr);
  assert.equal(wire.matching("GET", TAG_CAPABILITIES_PATH).length, 2);
  const call = wire.matching("PATCH", PAGE_BY_ID).find((entry) => entry.body.pageId === STORY_PAGE_ID);
  assert.deepEqual(call.body.authoredTags, { names: [] });
  for (const [field, expected] of Object.entries(TAGGED_ARTICLE_EXPECTATIONS)) assert.equal(call.body[field], expected);
  const baseline = await storedBaseline();
  assert.equal(baseline.revision, NEW_TAGGED_ARTICLE_BODY_REVISION);
  assert.equal(baseline.authoredTagRevision, NEW_ARTICLE_TAG_REVISION);
  assert.deepEqual(baseline.authoredTagSlugs, []);
});

test("existing tags with only local spelling or order edits need no tag probe, even after remote drift", async (context) => {
  for (const [name, capabilities] of [
    ["missing grant", { ...ARTICLE_TAG_WRITES_ALLOWED, authoredTagWritesPermitted: false }],
    ["paused rollout", { ...ARTICLE_TAG_WRITES_ALLOWED, authoredTagWritesEnabled: false }],
  ]) {
    await context.test(name, async (site) => {
      const equivalent = ["TRAILS", "CAFE"];
      const { workspace, state, wire, push, storedBaseline } = await taggedArticleFixture(site, { tags: equivalent });
      state.capabilities = capabilities;
      state.tagRevision = NEW_ARTICLE_TAG_REVISION;
      state.entries = [{ ...state.entries[0], name: "Trail running", slug: "trail-running" }];
      const noOp = await push();
      assert.equal(noOp.exitCode, 0, noOp.stderr);
      assert.equal(noOp.result.pages.unchanged, 1);
      assert.deepEqual(writes(wire), []);

      await writeFile(workspacePath(workspace, TAGGED_ARTICLE_FILE), JSON.stringify(articleWithTags(equivalent, "A different body.")));
      const saved = await push();
      assert.equal(saved.exitCode, 0, saved.stderr);
      const [call] = wire.matching("PATCH", PAGE_BY_ID);
      for (const field of ["authoredTags", ...Object.keys(TAGGED_ARTICLE_EXPECTATIONS)]) {
        assert.equal(Object.hasOwn(call.body, field), false);
      }
      assert.equal(wire.matching("GET", TAG_CAPABILITIES_PATH).length, 0);
      assert.equal(wire.matching("GET", PAGE_BY_ID).length, 1);
      assert.equal((await storedBaseline()).authoredTagRevision, SAVED_ARTICLE_TAG_REVISION);
      assert.deepEqual((await storedBaseline()).authoredTagSlugs, ["cafe", "trails"]);
      assert.equal(state.tagRevision, NEW_ARTICLE_TAG_REVISION);
    });
  }
});

test("tag writes with absent or stale baselines, or a legacy set, stop before sending", async (context) => {
  for (const [label, fixtureOptions, alter, expected] of [
    ["missing baseline", { missingBaseline: true }, () => {}, "pages.tag_revision_required"],
    ["remote tag change", {}, (state) => { state.tagRevision = NEW_ARTICLE_TAG_REVISION; }, "pages.tag_revision_conflict"],
    ["remote body change", {}, (state) => { state.bodyRevision = NEW_TAGGED_ARTICLE_BODY_REVISION; }, "pages.tag_body_revision_conflict"],
    ["legacy set with no baseline", { missingBaseline: true }, (state) => { state.entries[0].name = "t".repeat(101); }, "pages.tags_unrepresentable"],
  ]) {
    await context.test(label, async (site) => {
      const { wire, state, push } = await taggedArticleFixture(site, fixtureOptions);
      alter(state);
      const refused = await push();
      assert.equal(refused.result.error?.code, expected, refused.stderr);
      assert.equal(wire.matching("GET", TAG_CAPABILITIES_PATH).length, 1);
      assert.equal(wire.matching("GET", PAGE_BY_ID).length, 1);
      assert.deepEqual(writes(wire), []);
    });
  }
});

test("unavailable authored tag writes block push and plan, and invalidate replay before media", async (context) => {
  for (const [label, tags, denied, expected, remedy] of [
    ["replacement without grant", ["Wildlife"], { ...ARTICLE_TAG_WRITES_ALLOWED, authoredTagWritesPermitted: false }, "pages.tag_grant_required", /site\.tags\.manage/u],
    ["clear without grant", [], { ...ARTICLE_TAG_WRITES_ALLOWED, authoredTagWritesPermitted: false }, "pages.tag_grant_required", /site\.tags\.manage/u],
    ["paused rollout", ["Wildlife"], { ...ARTICLE_TAG_WRITES_ALLOWED, authoredTagWritesEnabled: false }, "pages.tag_writes_paused", /administrator/u],
  ]) {
    await context.test(label, async (site) => {
      const { workspace, state, wire, push } = await taggedArticleFixture(site, { tags });
      const planned = await cliRun(workspace, ["plan"], wire);
      assert.equal(planned.result.ready, true, planned.stderr);
      assert.equal(planned.result.steps.find((entry) => entry.step === "media upload").status, "ready");

      state.capabilities = denied;
      const refused = await push();
      assert.equal(refused.result.error?.code, expected, refused.stderr);
      assert.match(refused.stderr, remedy);
      const blocked = await cliRun(workspace, ["plan"], wire);
      assert.equal(blocked.result.ready, false);
      assert.equal(blocked.result.steps.find((entry) => entry.step === "pages push").status, "blocked");
      assert.ok(blocked.result.problems.some((problem) => problem.code === expected && remedy.test(problem.message)));

      const replay = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
      assert.equal(replay.result.error?.code, "apply.plan_stale", replay.stderr);
      assert.deepEqual(replay.result.error.alternatives, [blocked.result.planHash]);
      assert.ok(replay.result.error.problems.some((problem) => problem.code === expected && remedy.test(problem.message)));
      assert.equal(wire.matching("GET", TAG_CAPABILITIES_PATH).length, 4);
      assert.equal(wire.matching("GET", PAGE_BY_ID).filter(({ pathname }) => pathname.endsWith(STORY_PAGE_ID)).length, 1);
      assert.deepEqual(writes(wire), []);
    });
  }
});

test("an unconfirmed tagged receipt advances neither the body nor tag baselines", async (site) => {
  const { state, wire, push, storedBaseline } = await taggedArticleFixture(site);
  state.receipt = undefined;
  const previous = await storedBaseline();
  const result = await push();
  assert.equal(result.result.error?.code, "api.page_contract", result.stderr);
  assert.deepEqual(result.result.error.completedWrites, ["page tagged: unknown"]);
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
  assert.deepEqual(await storedBaseline(), previous);
});

test("tagged writes report server refusals that occur after preflight", async (context) => {
  for (const [field, code] of [
    ["AuthoredTagWritesPaused", "pages.tag_writes_paused"],
    ["AuthoredTagsPermission", "pages.tag_grant_required"],
    ["ExpectedAuthoredTagRevision", "pages.tag_revision_conflict"],
    ["ExpectedBodyRevision", "pages.tag_body_revision_conflict"],
  ]) {
    await context.test(field, async (site) => {
      const { state, wire, push, storedBaseline } = await taggedArticleFixture(site);
      const previous = await storedBaseline();
      state.refusal = field;
      const result = await push();
      assert.equal(result.result.error?.code, code, result.stderr);
      assert.deepEqual(result.result.error.completedWrites, ["page tagged: failed"]);
      assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 1);
      assert.deepEqual(await storedBaseline(), previous);
    });
  }
});

test("pages push refuses the retired showOnProfile field as an unknown key", async (context) => {
  const key = "showOnProfile";
  const body = paragraphDocument("Once.");
  const articleFile = "pages/story.pm.json";
  const scenarios = [
    {
      name: "article Markdown",
      file: "pages/story.md",
      source: displayAuthorSource(`${key}: false\n`),
      pages: [],
      code: "pages.front_matter_unknown",
      field: key,
    },
    {
      name: "article JSON",
      file: articleFile,
      source: { template: "article", [key]: false, data: { body } },
      pages: [{ file: articleFile, path: "blog/story", title: "Story" }],
      code: "pages.document_shape",
      field: `${articleFile}:document.${key}`,
    },
    {
      name: "free-form JSON wrapper",
      file: HOME_ENTRY.file,
      source: { body, [key]: false },
      pages: [HOME_ENTRY],
      code: "pages.document_shape",
      field: `${HOME_ENTRY.file}:document.${key}`,
    },
    {
      name: "bare free-form JSON",
      file: HOME_ENTRY.file,
      source: { ...body, [key]: false },
      pages: [HOME_ENTRY],
      code: "pages.document_shape",
      field: `${HOME_ENTRY.file}:document.${key}`,
    },
  ];
  for (const { name, file, source, pages, code, field } of scenarios) {
    await context.test(name, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture(pages),
        [file]: source,
      });
      const wire = api(siteRoutes());
      const result = await cliRun(workspace, ["pages", "push"], wire);
      assert.equal(result.exitCode, 1, result.stderr);
      assert.equal(result.result.error?.code, code, result.stderr);
      assert.equal(result.result.error.field, field);
      assert.deepEqual(writes(wire), []);
    });
  }
});

test("the workspace loads a baseline with showOnProfile and keeps the supported fields", async (site) => {
  const file = "pages/story.md";
  const baseline = {
    sourceHash: workspaceContentHash(displayAuthorSource("showOnProfile: false\n")),
    displayAuthor: "jane-doe",
  };
  const manifestFile = ".taproot-site-manifest.json";
  const workspace = await fixture(site, {
    [manifestFile]: manifestFixture([{
      file, pageId: STORY_PAGE_ID, title: "Story", path: "blog/story", baseline: { ...baseline, showOnProfile: false },
    }]),
    [file]: displayAuthorSource(""),
  });
  const stored = await readWorkspaceJson(workspace, manifestFile);
  assert.deepEqual(pageSourceRegistry(stored).get(STORY_PAGE_ID).baseline, baseline);
});

test("pages push still accepts a free-form JSON body wrapper with an explicit template", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ ...HOME_ENTRY, workspaceMode: "editable" }]),
    [HOME_ENTRY.file]: { template: "free-form", body: paragraphDocument("Welcome home.") },
  });
  const wire = api(siteRoutes());
  const result = await cliRun(workspace, ["pages", "push", "--dry-run"], wire);
  assert.equal(result.exitCode, 0, result.stderr);
  assert.deepEqual(writes(wire), []);
});

test("a free-form JSON body wrapper cannot silently drop tags", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ ...HOME_ENTRY, workspaceMode: "editable" }]),
    "pages/index.pm.json": { body: paragraphDocument("Welcome home."), tags: ["Trails"] },
  });
  const wire = api(siteRoutes());
  const result = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(result.result.error?.code, "pages.tags_unsupported", result.stderr);
  assert.equal(result.result.error.field, "tags");
  assert.deepEqual(writes(wire), []);
});

// A dropped displayAuthor would publish the page under the member's own byline, and a dropped
// structuredDataPerson would still publish its Person (TR01402, TR01465).
for (const [key, value] of [["displayAuthor", "jane-doe"], ["structuredDataPerson", false]]) {
  test(`a free-form JSON body wrapper cannot silently drop ${key}`, async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([{ ...HOME_ENTRY, workspaceMode: "editable" }]),
      "pages/index.pm.json": { body: paragraphDocument("Welcome home."), [key]: value },
    });
    const wire = api(siteRoutes());
    const result = await cliRun(workspace, ["pages", "push"], wire);
    assert.equal(result.result.error?.code, "pages.document_shape", result.stderr);
    assert.equal(result.result.error.field, key);
    assert.deepEqual(writes(wire), []);
  });
}

test("plan marks the step a problem blocks, and apply refuses that plan without writing", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_PAGE", title: "Story", resourceId: resourceIdFor(STORY_PAGE_ID) }],
  }));
  const wire = api(siteRoutes());
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.exitCode, 0);
  assert.equal(planned.result.ready, false);
  assert.equal(planned.result.steps.find((entry) => entry.step === "nav push").status, "blocked");
  assert.deepEqual(planned.result.problems.map((problem) => problem.code), ["nav.resource_unknown"]);

  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.exitCode, 1);
  assert.equal(applied.result.error.code, "nav.resource_unknown");
  assert.deepEqual(writes(wire), []);
});

test("plan blocks the navigation step when the tree moved on the site since the pull (TR01231)", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Blog", externalUrl: "https://example.com/blog" }],
  }));
  const wire = api([
    // Someone edited navigation in the app after the pull.
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [], revision: "d".repeat(64) } },
    ...siteRoutes(),
  ]);

  const planned = await cliRun(workspace, ["plan"], wire);

  assert.equal(planned.result.ready, false);
  assert.equal(planned.result.steps.find((entry) => entry.step === "nav push").status, "blocked");
  assert.deepEqual(planned.result.problems.map((problem) => problem.code), ["nav.concurrent_modification"]);
  assert.deepEqual(writes(wire), []);
});

test("plan blocks the navigation step toward pull when the manifest records no navigation revision (TR01231)", async (site) => {
  const files = wholeWorkspace({
    navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Blog", externalUrl: "https://example.com/blog" }],
  });
  const manifest = structuredClone(files[".taproot-site-manifest.json"]);
  manifest.navigation = { file: "nav.json", items: 1 };
  const workspace = await fixture(site, { ...files, ".taproot-site-manifest.json": manifest });
  const wire = api(siteRoutes());

  const planned = await cliRun(workspace, ["plan"], wire);

  assert.equal(planned.result.steps.find((entry) => entry.step === "nav push").status, "blocked");
  assert.deepEqual(planned.result.problems.map((problem) => problem.code), ["nav.pull_required"]);
});

test("plan runs nav push to settle a push whose answer was lost, and apply advances the baseline (TR01231)", async (site) => {
  const navItems = [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Blog", externalUrl: "https://example.com/blog" }];
  const workspace = await fixture(site, wholeWorkspace({ navItems }));
  // The site already holds the file's tree, under a revision the manifest never recorded.
  const wire = api([
    { method: "GET", pattern: NAVIGATION, reply: { navItems, revision: "d".repeat(64) } },
    ...siteRoutes(),
  ]);

  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.steps.find((entry) => entry.step === "nav push").status, "ready");
  assert.deepEqual(planned.result.problems, []);

  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.exitCode, 0, applied.stderr);
  assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.navigation.revision, "d".repeat(64));
});

test("plan leaves an unchanged navigation tree alone when the manifest records no revision (TR01231)", async (site) => {
  const navItems = [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Blog", externalUrl: "https://example.com/blog" }];
  const files = wholeWorkspace({ navItems });
  const manifest = structuredClone(files[".taproot-site-manifest.json"]);
  manifest.navigation = { file: "nav.json", items: 1 };
  const workspace = await fixture(site, { ...files, ".taproot-site-manifest.json": manifest });
  const wire = api([{ method: "GET", pattern: NAVIGATION, reply: { navItems } }, ...siteRoutes()]);

  const planned = await cliRun(workspace, ["plan"], wire);

  assert.deepEqual(planned.result.problems.filter((problem) => problem.area === "navigation"), []);
  assert.equal(planned.result.steps.find((entry) => entry.step === "nav push").status, "nothing to do");
});

test("nav push settles a lost push even when the file pads a title the site stores trimmed (TR01231)", async (site) => {
  const padded = [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: " Blog ", externalUrl: " https://example.com/blog " }];
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "nav.json": { siteId: SITE_ID, navItems: padded },
  });
  const stored = [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Blog", externalUrl: "https://example.com/blog" }];
  const wire = api([
    NAV_PAGES_ROUTE,
    { method: "GET", pattern: NAVIGATION, reply: { navItems: stored, revision: NAVIGATION_REVISION_AFTER_SAVE } },
  ]);

  const result = await navPush(invoke(workspace, wire, { verb: "nav push" }).invocation);

  assert.equal(result.navigation.alreadyApplied, true);
  assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
});

test("apply refuses a plan the workspace has moved past", async (site) => {
  const workspace = await fixture(site, wholeWorkspace());
  const wire = api(siteRoutes());
  const planned = await cliRun(workspace, ["plan"], wire);
  await writeFile(workspacePath(workspace, "pages/about.md"), "---\ntitle: About us\npath: about\n---\n\nRewritten.\n");

  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.exitCode, 1);
  assert.equal(applied.result.error.code, "apply.plan_stale");
  assert.equal(applied.result.error.field, "planHash");
  assert.deepEqual(writes(wire), []);
  const usage = await cliRun(workspace, ["apply"], wire);
  assert.equal(usage.exitCode, 2);
  assert.equal(usage.result.error.code, "apply.plan_required");
});

test("an apply that fails partway reports each step, and the next plan picks up where it stopped", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Blog", externalUrl: "https://example.com/blog" }],
  }));
  const wire = api(siteRoutes({
    presentationSave: () => jsonResponse(violation("StyleSettings", "refused for the test"), 400),
  }));
  const planned = await cliRun(workspace, ["plan"], wire);
  const failed = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);

  assert.equal(failed.exitCode, 1);
  assert.deepEqual(failed.result.error.completedWrites, [
    "media upload: completed",
    "pages push: completed",
    "theme push: failed",
    "nav push: not run",
  ]);
  assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 1);

  // What finished reads as finished; what failed or never ran is still ready.
  const replanned = await cliRun(workspace, ["plan"], wire);
  assert.deepEqual(replanned.result.steps.map((entry) => [entry.step, entry.status]), [
    ["media upload", "nothing to do"],
    ["pages push", "nothing to do"],
    ["footer push", "nothing to do"],
    ["theme push", "ready"],
    ["nav push", "ready"],
  ]);
  assert.notEqual(replanned.result.planHash, planned.result.planHash);
});

test("an unexpected error in an apply step still reports the steps that completed", async (site) => {
  const workspace = await fixture(site, wholeWorkspace());
  const wire = api(siteRoutes());
  // Converts as usual while planning, then fails the way a bug would when the
  // pages step converts again.
  let conversions = 0;
  const content = {
    validateDocument,
    markdownToProseMirror: async (...arguments_) => {
      conversions += 1;
      if (conversions > 2) throw new TypeError("unexpected");
      return await markdownToProseMirror(...arguments_);
    },
  };
  const planned = await cliRun(workspace, ["plan"], wire, content);
  const failed = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire, content);

  assert.equal(failed.exitCode, 1);
  assert.equal(failed.result.error.code, "apply.step_failed");
  assert.match(failed.stderr, /pages push failed unexpectedly \(TypeError\)/u);
  assert.deepEqual(failed.result.error.completedWrites.slice(0, 2), ["media upload: completed", "pages push: failed"]);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("apply never suggests a bare approve when the only draft lost its schedule in an earlier push", async (site) => {
  // Only the home page is left to send.
  const { "pages/about.md": _about, "media/studio.png": _image, ...files } = wholeWorkspace();
  const workspace = await fixture(site, files);
  const home = pageSummary({
    pageId: HOME_PAGE_ID, path: "", title: "Home", status: "PAGE_STATUS_DRAFT", hasDraft: true,
    canceledPublishAt: "2099-01-05T09:00",
  });
  const routes = siteRoutes({ live: [home] }).map((route) =>
    route.method !== "PATCH" ? route : { ...route, reply: () => home });
  const wire = api([
    { method: "GET", pattern: PAGE_SCHEDULES, reply: { schedules: [], timeZone: "UTC", defaultPublishTime: "08:00" } },
    ...routes,
  ]);

  const planned = await cliRun(workspace, ["plan"], wire);
  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);

  assert.equal(applied.exitCode, 0, applied.stderr);
  const command = "taproot-site approve / --publish-at 2099-01-05T09:00";
  assert.equal(applied.result.nextStep, command);
  assert.ok(applied.stderr.includes(`Applied; nothing was deployed. Next: ${command}.`));
});

test("apply runs every ready step in order through the push verbs and reports what it applied", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Blog", externalUrl: "https://example.com/blog" }],
  }));
  // A footer content edit, which footer push owns and theme push refuses to overwrite.
  const publishingFile = "settings/site-publishing-preferences.json";
  const publishing = await readWorkspaceJson(workspace, publishingFile);
  publishing.settings.footerSettings.enabled = true;
  await writeFile(workspacePath(workspace, publishingFile), `${JSON.stringify(publishing, undefined, 2)}\n`);
  const wire = api(siteRoutes());

  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.steps.find((entry) => entry.step === "footer push").status, "ready");
  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);

  assert.equal(applied.exitCode, 0, applied.stderr);
  assert.deepEqual(applied.result.applied.map((entry) => entry.step), [
    "media upload",
    "pages push",
    "footer push",
    "theme push",
    "nav push",
  ]);
  assert.deepEqual(applied.result.skipped, []);
  assert.equal(applied.result.nextStep, "approve");
  assert.deepEqual(applied.result.applied[1].result, { created: 1, updated: 1, unchanged: 0, nextStep: "approve" });
  // The writes reached the site in the plan's order.
  const order = writes(wire).map((call) => {
    if (REQUEST_UPLOAD.test(call.pathname) || CONFIRM_UPLOAD.test(call.pathname) || PRESIGNED_PUT.test(call.pathname)) return "media";
    if (PAGES_COLLECTION.test(call.pathname) || PAGE_BY_ID.test(call.pathname)) return "pages";
    if (FOOTER_SETTINGS.test(call.pathname)) return "footer";
    if (PRESENTATION.test(call.pathname)) return "theme";
    return NAVIGATION.test(call.pathname) ? "nav" : call.pathname;
  });
  assert.deepEqual([...new Set(order)], ["media", "pages", "footer", "theme", "nav"]);
  // Nothing is deployed or approved.
  assert.equal(wire.matching("POST", PUBLISH_DRAFTS).length, 0);
  assert.equal(wire.matching("POST", DEPLOY).length, 0);
});

test("component and section images name a media path the same apply uploads", async (site) => {
  const about = "---\ntitle: About us\npath: about\n---\n\n"
    + "```component:image-banner\n{\"image\":\"media/studio.png\",\"overlayText\":\"Visit\"}\n```\n\n"
    + ":::section {\"background\":{\"image\":\"media/studio.png\"}}\n## Our studio\n:::\n";
  const workspace = await fixture(site, wholeWorkspace({ files: { "pages/about.md": about } }));
  const wire = api(siteRoutes());

  const planned = await cliRun(workspace, ["plan"], wire);
  assert.deepEqual(planned.result.problems, []);
  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.exitCode, 0, applied.stderr);

  // Each path resolves to the record media upload wrote; the server fills the delivery URLs.
  const { imageId } = (await readWorkspaceJson(workspace, ".taproot-site-media.json")).media["media/studio.png"];
  const stored = { imageId, src: "", urls: [], width: 1200, height: 800, alt: "" };
  const body = wire.matching("POST", PAGES_COLLECTION)[0].body.template.freeFormData.body;
  const banner = body.content.find((node) => node.type === "componentBlock");
  assert.deepEqual(JSON.parse(banner.attrs.componentData).image, stored);
  assert.deepEqual(body.content.find((node) => node.type === "section").attrs.background.image, stored);
});

test("apply refuses a plan the site has moved past", async (site) => {
  const workspace = await fixture(site, wholeWorkspace());
  const state = { presentationRevision: PRESENTATION_REVISION };
  const wire = api(siteRoutes({ site: state }));
  const planned = await cliRun(workspace, ["plan"], wire);
  state.presentationRevision = NEXT_PRESENTATION_REVISION;

  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.exitCode, 1);
  assert.equal(applied.result.error.code, "apply.plan_stale");
  assert.deepEqual(writes(wire), []);
});

test("a media file replaced after the plan makes the plan stale", async (site) => {
  const workspace = await fixture(site, wholeWorkspace());
  const wire = api(siteRoutes());
  const planned = await cliRun(workspace, ["plan"], wire);
  await writeFile(workspacePath(workspace, "media/studio.png"), png(1300, 800));

  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.exitCode, 1);
  assert.equal(applied.result.error.code, "apply.plan_stale");
  assert.deepEqual(writes(wire), []);
});

test("plan blocks pages on a manifest whose source registry contradicts itself", async (site) => {
  const files = wholeWorkspace();
  const manifest = structuredClone(files[".taproot-site-manifest.json"]);
  manifest.pages.push({ ...manifest.pages[0], pageId: ABOUT_PAGE_ID, resourceId: resourceIdFor(ABOUT_PAGE_ID), path: "about" });
  const workspace = await fixture(site, { ...files, ".taproot-site-manifest.json": manifest });
  const wire = api(siteRoutes());

  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.ready, false);
  assert.equal(planned.result.steps.find((entry) => entry.step === "pages push").status, "blocked");
  assert.deepEqual(planned.result.problems.map((problem) => [problem.area, problem.code]), [
    ["pages", "workspace.manifest_invalid"],
  ]);
});

test("plan refuses a Docs workspace, which holds its settings only", async (site) => {
  const files = wholeWorkspace();
  const workspace = await fixture(site, {
    ...files,
    ".taproot-site-manifest.json": { ...files[".taproot-site-manifest.json"], authoringSurface: "docs-presentation" },
  });
  const planned = await cliRun(workspace, ["plan"], api(siteRoutes()));
  assert.equal(planned.exitCode, 2);
  assert.equal(planned.result.error.code, "plan.surface_unsupported");
});

test("plan keeps its problem list inside the result bound", async (site) => {
  const files = {};
  for (let index = 0; index < 300; index += 1) {
    files[`pages/broken-${String(index).padStart(3, "0")}.md`] =
      `---\ntitle: Broken ${index}\npath: Broken Page With A Long Name Number ${index}\n---\n\nText.\n`;
  }
  const workspace = await fixture(site, wholeWorkspace({ files }));
  const planned = await cliRun(workspace, ["plan"], api(siteRoutes()));
  assert.equal(planned.exitCode, 0, planned.stderr);
  assert.equal(planned.result.problemCount, 300);
  assert.equal(planned.result.problemsTruncated, true);
  assert.ok(planned.result.problems.length < 300);
});

test("plan counts the problems one source dropped past its own cap", async (site) => {
  const section = ':::section {"decoration":{"image":"media/a.webp","repeat":true}}\nB\n:::';
  const files = { "pages/many.md": `---\ntitle: Many\npath: many\n---\n\n${Array.from({ length: 2_501 }, () => section).join("\n")}\n` };
  const workspace = await fixture(site, wholeWorkspace({ files }));
  const planned = await cliRun(workspace, ["plan"], api(siteRoutes()));
  assert.equal(planned.exitCode, 0, planned.stderr);
  assert.equal(planned.result.problemCount, 5_002);
  assert.equal(planned.result.problemsTruncated, true);
});

test("a stale-plan refusal over a capped problem list reports the full problem count", async (site) => {
  const section = ':::section {"decoration":{"image":"media/a.webp","repeat":true}}\nB\n:::';
  const files = { "pages/many.md": `---\ntitle: Many\npath: many\n---\n\n${Array.from({ length: 2_501 }, () => section).join("\n")}\n` };
  const workspace = await fixture(site, wholeWorkspace({ files }));
  const wire = api(siteRoutes());
  const planned = await cliRun(workspace, ["plan"], wire);
  await writeFile(workspacePath(workspace, "pages/about.md"), "---\ntitle: About us\npath: about\n---\n\nRewritten.\n");
  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.result.error.code, "apply.plan_stale", applied.stderr);
  assert.equal(applied.result.error.problemCount, 5_002);
});

test("validate judges redirect sources against the paths the workspace's own sources will hold", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  const manifest = {
    ...files[".taproot-site-manifest.json"],
    redirects: { file: "redirects.json", revision: REDIRECT_REVISION, entries: 1 },
    pages: [
      ...files[".taproot-site-manifest.json"].pages,
      {
        workspaceMode: "editable",
        pageId: STORY_PAGE_ID,
        resourceId: resourceIdFor(STORY_PAGE_ID),
        path: "old-story",
        title: "Story",
        status: "PAGE_STATUS_PUBLISHED",
        templateType: "TEMPLATE_TYPE_FREE_FORM",
        file: "pages/story.md",
        sourceFormat: "markdown",
      },
    ],
  };
  // The source renames the page, so its old path is free for a redirect.
  const renamed = await fixture(site, {
    ...files,
    ".taproot-site-manifest.json": manifest,
    "pages/story.md": "---\ntitle: Story\npath: story\n---\n\nText.\n",
    "redirects.json": redirectsDocument([{ path: "/old-story", target: "/story" }]),
  });
  const passed = await cliRun(renamed, ["validate"]);
  assert.equal(passed.exitCode, 0, passed.stderr);

  // A new source at a redirect's source path is the collision the site refuses.
  const occupied = await fixture(site, {
    ...files,
    ".taproot-site-manifest.json": { ...manifest, pages: files[".taproot-site-manifest.json"].pages },
    "redirects.json": redirectsDocument([{ path: "/about", target: "/" }]),
  });
  const failed = await cliRun(occupied, ["validate"]);
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.result.error.code, "redirects.path_occupied");
});

test("validate frees a folder index's path for a redirect once no page stays under it (TR01431)", async (site) => {
  const files = wholeWorkspace({ uploaded: true });
  const base = files[".taproot-site-manifest.json"];
  const folder = {
    workspaceMode: "editable",
    pageId: "01a05f35-350c-4778-b58c-1ae45a08e722",
    resourceId: "01a05f35-350c-4778-b58c-1ae45a08e722",
    path: "code",
    title: "Code",
    status: "PAGE_STATUS_PUBLISHED",
    templateType: "TEMPLATE_TYPE_GENERATED",
    isGenerated: true,
    generated: { kind: "GENERATED_PAGE_KIND_FOLDER_INDEX" },
  };
  const child = {
    workspaceMode: "editable",
    pageId: STORY_PAGE_ID,
    resourceId: resourceIdFor(STORY_PAGE_ID),
    path: "code/kept",
    title: "Kept",
    status: "PAGE_STATUS_PUBLISHED",
    templateType: "TEMPLATE_TYPE_FREE_FORM",
  };
  const withPages = async (pages) => await fixture(site, {
    ...files,
    ".taproot-site-manifest.json": {
      ...base,
      redirects: { file: "redirects.json", revision: REDIRECT_REVISION, entries: 1 },
      pages: [...base.pages, ...pages],
    },
    "redirects.json": redirectsDocument([{ path: "/code", target: "https://www.example.test/writings" }]),
  });

  const emptied = await cliRun(await withPages([folder]), ["validate"]);
  assert.equal(emptied.exitCode, 0, emptied.stderr);

  const listing = await cliRun(await withPages([folder, child]), ["validate"]);
  assert.equal(listing.exitCode, 1);
  assert.equal(listing.result.error.code, "redirects.path_occupied");
});

test("plan runs theme push again to settle a save whose answer was lost even when nothing else changed", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  const held = await committedLostSave(workspace);
  const wire = api(routesHolding(held, {
    presentationSave: (call) => presentationSaveReply(call, { applied: false, revision: NEXT_PRESENTATION_REVISION }),
  }));

  const planned = await cliRun(workspace, ["plan"], wire);
  const theme = planned.result.steps.find((entry) => entry.step === "theme push");
  assert.deepEqual(theme.differences, []);
  assert.equal(theme.replaysLostSave, true);
  assert.equal(theme.status, "ready");
});

test("plan refuses only the theme or footer step that would run against a site that moved", async (site) => {
  // A theme that would change, against a revision the site has moved past.
  const moved = await fixture(site, wholeWorkspace({ uploaded: true }));
  const movedPlan = await cliRun(moved, ["plan"], api(siteRoutes({ site: { presentationRevision: NEXT_PRESENTATION_REVISION } })));
  assert.equal(movedPlan.result.steps.find((entry) => entry.step === "theme push").status, "blocked");
  assert.deepEqual(movedPlan.result.problems.map((problem) => problem.code), ["theme.concurrent_modification"]);

  // A theme that would change, from a workspace with no presentation baseline.
  const files = wholeWorkspace({ uploaded: true });
  const { presentation: _presentation, ...unbaselined } = files[".taproot-site-manifest.json"];
  const old = await fixture(site, { ...files, ".taproot-site-manifest.json": unbaselined });
  const oldPlan = await cliRun(old, ["plan"], api(siteRoutes()));
  assert.deepEqual(oldPlan.result.problems.map((problem) => problem.code), ["theme.pull_required"]);

  // A theme with nothing to send is not refused for a moved revision, so a
  // page-only apply goes ahead.
  const unchanged = await fixture(site, wholeWorkspace({ uploaded: true }));
  const held = await committedLostSave(unchanged);
  const manifestFile = workspacePath(unchanged, ".taproot-site-manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  delete manifest.presentation.pending;
  await writeFile(manifestFile, JSON.stringify(manifest));
  const unchangedPlan = await cliRun(unchanged, ["plan"], api(routesHolding(held)));
  assert.deepEqual(unchangedPlan.result.problems, []);
  assert.equal(unchangedPlan.result.steps.find((entry) => entry.step === "theme push").status, "nothing to do");
  assert.equal(unchangedPlan.result.steps.find((entry) => entry.step === "pages push").status, "ready");
  // Nor for a missing baseline: there is nothing to fence.
  delete manifest.presentation;
  await writeFile(manifestFile, JSON.stringify(manifest));
  const unbaselinedPlan = await cliRun(unchanged, ["plan"], api(routesHolding(held)));
  assert.deepEqual(unbaselinedPlan.result.problems, []);
  assert.equal(unbaselinedPlan.result.steps.find((entry) => entry.step === "theme push").status, "nothing to do");

  // A footer content edit whose draft moved on the site since the pull.
  const footer = await fixture(site, wholeWorkspace({ uploaded: true }));
  const publishingFile = workspacePath(footer, "settings/site-publishing-preferences.json");
  const publishing = JSON.parse(await readFile(publishingFile, "utf8"));
  publishing.settings.footerSettings.enabled = true;
  await writeFile(publishingFile, JSON.stringify(publishing));
  const footerManifestFile = workspacePath(footer, ".taproot-site-manifest.json");
  const footerManifest = JSON.parse(await readFile(footerManifestFile, "utf8"));
  footerManifest.footer.expectedDraftHash = "0".repeat(64);
  await writeFile(footerManifestFile, JSON.stringify(footerManifest));
  const footerPlan = await cliRun(footer, ["plan"], api(siteRoutes()));
  assert.equal(footerPlan.result.steps.find((entry) => entry.step === "footer push").status, "blocked");
  assert.ok(footerPlan.result.problems.some((problem) => problem.code === "footer.concurrent_modification"));
});

test("plan blocks media upload on a file the upload would refuse", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ files: { "media/broken.png": Buffer.from("not an image") } }));
  const planned = await cliRun(workspace, ["plan"], api(siteRoutes()));
  assert.equal(planned.result.ready, false);
  assert.equal(planned.result.steps[0].status, "blocked");
  assert.deepEqual(planned.result.problems.map((problem) => [problem.area, problem.file]), [["media", "media/broken.png"]]);
});

test("plan uploads a new or replaced video but not one that still matches its upload, and caps a run's files", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files: { "media/tour.mp4": FASTSTART } }));
  const library = [];
  const wire = api([{ method: "GET", pattern: SITE_VIDEOS, reply: () => ({ videos: library, nextPageToken: "" }) }, ...siteRoutes()]);
  const fresh = await cliRun(workspace, ["plan"], wire);
  assert.equal(fresh.result.ready, true, JSON.stringify(fresh.result.problems));
  assert.deepEqual(fresh.result.steps[0].items, ["media/tour.mp4"]);

  // Recorded at the size and time on disk: done. Recorded at another size: replaced, so pending again.
  const onDisk = await stat(workspacePath(workspace, "media/tour.mp4"));
  const record = (byteLength) => ({
    ...STUDIO_MEDIA_MANIFEST,
    videos: { "media/tour.mp4": { videoId: VIDEO_ID, byteLength, modifiedMilliseconds: Math.floor(onDisk.mtimeMs) } },
  });
  await writeFile(workspacePath(workspace, ".taproot-site-media.json"), JSON.stringify(record(onDisk.size)));
  // Unchanged but deleted from the site's library: uploaded again.
  assert.deepEqual((await cliRun(workspace, ["plan"], wire)).result.steps[0].items, ["media/tour.mp4"]);
  library.push({ videoId: VIDEO_ID });
  assert.equal((await cliRun(workspace, ["plan"], wire)).result.steps[0].status, "nothing to do");
  await writeFile(workspacePath(workspace, ".taproot-site-media.json"), JSON.stringify(record(onDisk.size + 1)));
  assert.deepEqual((await cliRun(workspace, ["plan"], wire)).result.steps[0].items, ["media/tour.mp4"]);

  // A recorded image whose bytes changed is pending too.
  await writeFile(workspacePath(workspace, "media/studio.png"), png(1300, 800));
  assert.deepEqual((await cliRun(workspace, ["plan"], wire)).result.steps[0].items, ["media/studio.png", "media/tour.mp4"]);

  const files = {};
  for (let index = 0; index < 501; index += 1) files[`media/bulk-${String(index).padStart(3, "0")}.png`] = png(10 + index, 10);
  const bulk = await fixture(site, wholeWorkspace({ files }));
  const capped = await cliRun(bulk, ["plan"], api(siteRoutes()));
  assert.equal(capped.result.ready, false);
  assert.deepEqual(capped.result.problems.map((problem) => problem.code), ["media.too_many_files"]);
});

test("a plan with many problems, pages, and pending media still fits the result bound", async (site) => {
  const files = {};
  for (let index = 0; index < 300; index += 1) {
    files[`pages/broken-${String(index).padStart(3, "0")}.md`] =
      `---\ntitle: Broken ${index}\npath: Broken Page With A Long Name Number ${index}\n---\n\nText.\n`;
  }
  // Long names, so the page and media lists alone would pass 64 KiB unbounded.
  const long = "x".repeat(180);
  for (let index = 0; index < 120; index += 1) {
    const name = `fine-${long}-${String(index).padStart(3, "0")}`;
    files[`pages/${name}.md`] = `---\ntitle: Fine ${index}\npath: ${name}\n---\n\nText.\n`;
    files[`media/${long}-${String(index).padStart(3, "0")}.png`] = png(20 + index, 20);
  }
  const workspace = await fixture(site, wholeWorkspace({ files }));
  const planned = await cliRun(workspace, ["plan"], api(siteRoutes()));
  assert.equal(planned.exitCode, 0, planned.stderr);
  assert.equal(planned.result.problemCount, 300);
  assert.equal(planned.result.problemsTruncated, true);
  assert.equal(planned.result.steps[0].itemsTruncated, true);
  assert.equal(planned.result.steps[0].files, 121);
  assert.equal(planned.result.steps[1].itemsTruncated, true);
  assert.equal(planned.result.steps[1].create, 121);
});

test("plan reads a recorded image as done only when the site holds it processed", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  const planWith = async (library) => {
    const routes = [{ method: "GET", pattern: SITE_IMAGES, reply: { images: library, nextPageToken: "" } }, ...siteRoutes()];
    return (await cliRun(workspace, ["plan"], api(routes))).result;
  };
  const held = (processingState) => [{ image: { imageId: IMAGE_ID, processingState }, processingState }];

  assert.equal((await planWith(held("IMAGE_PROCESSING_STATE_COMPLETE"))).steps[0].status, "nothing to do");
  // Still processing, or gone from the library: sent again, which deduplicates and waits.
  assert.deepEqual((await planWith(held("IMAGE_PROCESSING_STATE_PENDING"))).steps[0].items, ["media/studio.png"]);
  assert.deepEqual((await planWith([])).steps[0].items, ["media/studio.png"]);
  const failed = await planWith(held("IMAGE_PROCESSING_STATE_FAILED"));
  assert.equal(failed.steps[0].status, "blocked");
  assert.deepEqual(failed.problems.map((problem) => [problem.file, problem.code]), [["media/studio.png", "media.processing_failed"]]);
});

test("a page that fails partway through the pages step is reported with the pages sent before it", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  const routes = [
    { method: "GET", pattern: SITE_IMAGES, reply: { images: [{ image: { imageId: IMAGE_ID }, processingState: "IMAGE_PROCESSING_STATE_COMPLETE" }], nextPageToken: "" } },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: () => jsonResponse(violation("Title", "refused for the test"), 400) },
    ...siteRoutes(),
  ];
  const wire = api(routes);
  const planned = await cliRun(workspace, ["plan"], wire);
  const failed = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);

  assert.equal(failed.exitCode, 1);
  assert.deepEqual(failed.result.error.completedWrites, [
    "pages push: failed",
    "theme push: not run",
    "page /: failed",
    "page about: created",
  ]);
  // The written page is recorded, so the next plan updates nothing twice.
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.ok(manifest.pages.some((entry) => entry.pageId === NEW_PAGE_ID && entry.file === "pages/about.md"));
});

test("a pages step that fails after many writes still names the failure and the steps not run", async (site) => {
  const files = {};
  for (let index = 0; index < 130; index += 1) {
    files[`pages/page-${String(index).padStart(3, "0")}.md`] = `---\ntitle: Page ${index}\npath: page-${index}\n---\n\nText.\n`;
  }
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files }));
  let creates = 0;
  const routes = [
    { method: "GET", pattern: SITE_IMAGES, reply: { images: [{ image: { imageId: IMAGE_ID }, processingState: "IMAGE_PROCESSING_STATE_COMPLETE" }], nextPageToken: "" } },
    {
      method: "POST",
      pattern: PAGES_COLLECTION,
      reply: (call) => {
        creates += 1;
        if (creates === 111) return jsonResponse(violation("Title", "refused for the test"), 400);
        return draftSummary(`44444444-4444-4444-8444-${String(creates).padStart(12, "0")}`, call.body.path);
      },
    },
    ...siteRoutes(),
  ];
  const wire = api(routes);
  const planned = await cliRun(workspace, ["plan"], wire);
  const failed = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);

  const labels = failed.result.error.completedWrites;
  assert.equal(labels.length, 100);
  assert.deepEqual(labels.slice(0, 2), ["pages push: failed", "theme push: not run"]);
  assert.match(labels[2], /^page page-\d+: failed$/u);
  assert.equal(labels[3], "20 more page(s): not sent");
  assert.match(labels[4], /^page .+: created$/u);
});

test("plan reads recorded images by id, so a large library cannot hide one", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  const routes = [{
    method: "GET",
    pattern: SITE_IMAGES,
    reply: (call) => ({
      images: call.query.getAll("imageIds").map((imageId) => ({
        image: { imageId },
        processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
      })),
      nextPageToken: "",
    }),
  }, ...siteRoutes()];
  const wire = api(routes);
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.steps[0].status, "nothing to do");
  assert.deepEqual(wire.matching("GET", SITE_IMAGES).map((call) => call.query.getAll("imageIds")), [[IMAGE_ID]]);
});

test("a page whose write may have committed is reported as unknown, not failed", async (testContext) => {
  const answers = {
    "an unreadable body": () => new Response(
      new ReadableStream({ start: (controller) => controller.error(new Error("connection reset")) }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
    "a body that is not JSON": () => new Response("<html>", { status: 200, headers: { "content-type": "application/json" } }),
    "a server error": () => jsonResponse({ code: 13, message: "internal" }, 500),
  };
  for (const [label, answer] of Object.entries(answers)) {
    await testContext.test(label, async (site) => {
      const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
      const routes = [{ method: "POST", pattern: PAGES_COLLECTION, reply: answer }, ...siteRoutes()];
      const pushed = await cliRun(workspace, ["pages", "push"], api(routes));
      assert.equal(pushed.exitCode, 1);
      assert.equal(pushed.result.error.completedWrites[0], "page about: unknown");
    });
  }
});

test("pages push --dry-run keeps its page list inside the result bound", async (site) => {
  const files = {};
  const long = "x".repeat(180);
  for (let index = 0; index < 300; index += 1) {
    const name = `fine-${long}-${String(index).padStart(3, "0")}`;
    files[`pages/${name}.md`] = `---\ntitle: Fine ${index}\npath: ${name}\n---\n\nText.\n`;
  }
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files }));
  const dry = await cliRun(workspace, ["pages", "push", "--dry-run"], api(siteRoutes()));
  assert.equal(dry.exitCode, 0, dry.stderr);
  assert.equal(dry.result.pages.wouldCreate, 301);
  assert.equal(dry.result.pages.itemsTruncated, true);
});

test("plan refuses a recorded video a truncated library cannot vouch for, and reads images in batches of 100", async (site) => {
  const media = {};
  for (let index = 0; index < 101; index += 1) {
    media[`media/gone-${index}.png`] = { imageId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}` };
  }
  const workspace = await fixture(site, wholeWorkspace({ files: { "media/tour.mp4": FASTSTART } }));
  const onDisk = await stat(workspacePath(workspace, "media/tour.mp4"));
  await writeFile(workspacePath(workspace, ".taproot-site-media.json"), JSON.stringify({
    mediaManifestVersion: 2,
    siteId: SITE_ID,
    media,
    videos: { "media/tour.mp4": { videoId: VIDEO_ID, byteLength: onDisk.size, modifiedMilliseconds: Math.floor(onDisk.mtimeMs) } },
  }));
  const others = Array.from({ length: 1000 }, (_, index) => ({ videoId: `0a1b2c3d-0a1b-4c3d-8a1b-${String(index).padStart(12, "0")}` }));
  const routes = [
    { method: "GET", pattern: SITE_VIDEOS, reply: { videos: others, nextPageToken: "more" } },
    { method: "GET", pattern: SITE_IMAGES, reply: { images: [], nextPageToken: "" } },
    ...siteRoutes(),
  ];
  const wire = api(routes);
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.steps[0].status, "blocked");
  assert.ok(planned.result.problems.some((problem) => problem.code === "media.video_library_unverifiable"));
  assert.deepEqual(wire.matching("GET", SITE_IMAGES).map((call) => call.query.getAll("imageIds").length), [100, 1]);
});

test("a targeted pages push --dry-run bounds its selected paths too", async (site) => {
  const files = {};
  const paths = [];
  for (let index = 0; index < 60; index += 1) {
    const name = `page-${"y".repeat(180)}-${String(index).padStart(3, "0")}`;
    files[`pages/${name}.md`] = `---\ntitle: Page ${index}\npath: ${name}\n---\n\nText.\n`;
    paths.push(name);
  }
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files }));
  const dry = await cliRun(workspace, ["pages", "push", "--dry-run", ...paths], api(siteRoutes()));
  assert.equal(dry.exitCode, 0, dry.stderr);
  assert.equal(dry.result.pages.selectedPathsTruncated, true);
  assert.ok(dry.result.pages.selectedPaths.length < 60);
});

test("plan blocks a video the upload would refuse before anything is uploaded", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ files: { "media/broken.mp4": unreadableMp4() } }));
  const wire = api(siteRoutes());
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.steps[0].status, "blocked");
  assert.deepEqual(planned.result.problems.map((problem) => [problem.file, problem.code]), [["media/broken.mp4", "media.video_unsupported"]]);
  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.exitCode, 1);
  assert.deepEqual(writes(wire), []);
});

test("plan refuses a footer link to a page the site has deleted since the pull", async (site) => {
  const { files, featureImageId, live, pulled } = linkedFooterWorkspace({ liveAbout: false });
  const workspace = await fixture(site, files);
  const planned = await cliRun(workspace, ["plan"], api([heldImages([IMAGE_ID, featureImageId]), ...siteRoutes({ live, footerSettings: pulled })]));
  assert.equal(planned.result.steps.find((entry) => entry.step === "footer push").status, "blocked");
  assert.deepEqual(planned.result.problems.map((problem) => problem.code), ["footer.page_reference_unknown"]);
  assert.match(planned.result.problems[0].field, /\.pageResourceId$/u);
});

test("plan refuses a footer image the site no longer holds, and passes one it holds", async (site) => {
  const { files, featureImageId, live, pulled } = linkedFooterWorkspace({ liveAbout: true });
  const workspace = await fixture(site, files);
  const missing = await cliRun(workspace, ["plan"], api([heldImages([IMAGE_ID]), ...siteRoutes({ live, footerSettings: pulled })]));
  assert.equal(missing.result.steps.find((entry) => entry.step === "footer push").status, "blocked");
  assert.deepEqual(missing.result.problems.map((problem) => [problem.area, problem.code, problem.field]), [
    ["footer", "plan.image_missing", featureImageId],
  ]);
  const held = await cliRun(workspace, ["plan"], api([heldImages([IMAGE_ID, featureImageId]), ...siteRoutes({ live, footerSettings: pulled })]));
  assert.deepEqual(held.result.problems, []);
  assert.equal(held.result.steps.find((entry) => entry.step === "footer push").status, "ready");
});

test("plan refuses a logo the site no longer holds only when the theme would be saved", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  const stylesFile = workspacePath(workspace, "settings/taproot-styles.json");
  const styles = JSON.parse(await readFile(stylesFile, "utf8"));
  styles.settings.lightLogoId = IMAGE_ID;
  await writeFile(stylesFile, JSON.stringify(styles));
  const planned = await cliRun(workspace, ["plan"], api([heldImages([]), ...siteRoutes()]));
  assert.equal(planned.result.steps.find((entry) => entry.step === "theme push").status, "blocked");
  assert.ok(planned.result.problems.some((problem) => problem.code === "plan.image_missing" && problem.field === IMAGE_ID));
  const held = await cliRun(workspace, ["plan"], api([heldImages([IMAGE_ID]), ...siteRoutes()]));
  assert.equal(held.result.steps.find((entry) => entry.step === "theme push").status, "ready");
});

test("a create whose answer was lost blocks a later push to that path until a pull adopts the page", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true }));
  const live = [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" })];
  const lost = [
    {
      method: "POST",
      pattern: PAGES_COLLECTION,
      reply: (call) => {
        // The page is made; the answer never arrives.
        live.push(draftSummary(NEW_PAGE_ID, call.body.path));
        return new Response(new ReadableStream({ start: (controller) => controller.error(new Error("reset")) }), { status: 200 });
      },
    },
    ...siteRoutes({ live }),
  ];
  const first = await cliRun(workspace, ["pages", "push"], api(lost));
  assert.equal(first.result.error.completedWrites[0], "page about: unknown");
  assert.deepEqual((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).pendingCreates, { about: "pages/about.md" });

  const wire = api(siteRoutes({ live }));
  const planned = await cliRun(workspace, ["plan"], wire);
  assert.equal(planned.result.steps.find((entry) => entry.step === "pages push").status, "blocked");
  assert.ok(planned.result.problems.some((problem) => problem.code === "pages.create_unconfirmed"));
  const again = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(again.result.error.code, "pages.create_unconfirmed");
  assert.equal(wire.matching("PATCH", PAGE_BY_ID).filter((call) => call.body.path === "about").length, 0);
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("a create that is confirmed, or refused outright, leaves no pending-create marker", async (site) => {
  const confirmed = await fixture(site, wholeWorkspace({ uploaded: true }));
  assert.equal((await cliRun(confirmed, ["pages", "push"], api(siteRoutes()))).exitCode, 0);
  assert.equal((await readWorkspaceJson(confirmed, ".taproot-site-manifest.json")).pendingCreates, undefined);

  const refused = await fixture(site, wholeWorkspace({ uploaded: true }));
  const routes = [{ method: "POST", pattern: PAGES_COLLECTION, reply: () => jsonResponse(violation("Path", "taken"), 400) }, ...siteRoutes()];
  assert.equal((await cliRun(refused, ["pages", "push"], api(routes))).exitCode, 1);
  assert.equal((await readWorkspaceJson(refused, ".taproot-site-manifest.json")).pendingCreates, undefined);
});

test("apply sends only the page sources and replaces only the navigation its plan saw", async (testContext) => {
  await testContext.test("a page edited while media uploads is not sent", async (site) => {
    const workspace = await fixture(site, wholeWorkspace());
    const routes = siteRoutes().map((route) => (route.method === "POST" && route.pattern === REQUEST_UPLOAD
      ? {
        ...route,
        reply: async (call, calls) => {
          await writeFile(workspacePath(workspace, "pages/about.md"), "---\ntitle: About us\npath: about\n---\n\nUnreviewed.\n");
          return await route.reply(call, calls);
        },
      }
      : route));
    const wire = api(routes);
    const planned = await cliRun(workspace, ["plan"], wire);
    const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
    assert.equal(applied.exitCode, 1);
    assert.equal(applied.result.error.code, "apply.plan_stale");
    assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
    assert.equal(wire.matching("PATCH", PAGE_BY_ID).length, 0);
  });

  await testContext.test("navigation changed on the site during an earlier step is not replaced", async (site) => {
    const workspace = await fixture(site, wholeWorkspace({
      uploaded: true,
      navItems: [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Blog", externalUrl: "https://example.com/blog" }],
    }));
    const liveNav = [];
    const routes = [
      { method: "GET", pattern: SITE_IMAGES, reply: { images: [{ image: { imageId: IMAGE_ID }, processingState: "IMAGE_PROCESSING_STATE_COMPLETE" }], nextPageToken: "" } },
      { method: "GET", pattern: NAVIGATION, reply: () => ({ navItems: liveNav }) },
      ...siteRoutes().map((route) => (route.method === "POST" && route.pattern === PAGES_COLLECTION
        ? {
          ...route,
          reply: (call, calls) => {
            liveNav.push({ id: navId(9), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Theirs", externalUrl: "https://example.com/theirs" });
            return route.reply(call, calls);
          },
        }
        : route)),
    ];
    const wire = api(routes);
    const planned = await cliRun(workspace, ["plan"], wire);
    const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
    assert.equal(applied.exitCode, 1);
    assert.equal(applied.result.error.code, "apply.plan_stale");
    assert.ok(applied.result.error.completedWrites.includes("nav push: failed"));
    assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
  });
});

test("a page added while an earlier apply step runs is not sent", async (site) => {
  const workspace = await fixture(site, wholeWorkspace());
  const routes = siteRoutes().map((route) => (route.method === "POST" && route.pattern === REQUEST_UPLOAD
    ? {
      ...route,
      reply: async (call, calls) => {
        await writeFile(workspacePath(workspace, "pages/late.md"), "---\ntitle: Late\npath: late\n---\n\nUnreviewed.\n");
        return await route.reply(call, calls);
      },
    }
    : route));
  const wire = api(routes);
  const planned = await cliRun(workspace, ["plan"], wire);
  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
  assert.equal(applied.result.error.code, "apply.plan_stale");
  assert.equal(applied.result.error.field, "pages/late.md");
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});

test("apply refuses footer, theme, navigation, and media edited while an earlier step runs", async (testContext) => {
  const editJson = async (workspace, file, change) => {
    const document_ = JSON.parse(await readFile(workspacePath(workspace, file), "utf8"));
    change(document_);
    await writeFile(workspacePath(workspace, file), JSON.stringify(document_));
  };
  const cases = [
    {
      label: "footer",
      before: (workspace) =>
        editJson(workspace, "settings/site-publishing-preferences.json", (document_) => {
          document_.settings.footerSettings.enabled = true;
        }),
      during: (workspace) =>
        editJson(workspace, "settings/site-publishing-preferences.json", (document_) => {
          document_.settings.footerSettings.showBrand = false;
        }),
      field: "settings/site-publishing-preferences.json",
      unsent: (wire) => wire.matching("POST", FOOTER_SETTINGS).length,
    },
    {
      label: "footer context",
      before: (workspace) =>
        editJson(workspace, "settings/site-publishing-preferences.json", (document_) => {
          document_.settings.footerSettings.enabled = true;
        }),
      during: (workspace) =>
        editJson(workspace, "settings/site-publishing-preferences.json", (document_) => {
          document_.settings.footerSettings.context = "";
        }),
      field: "settings/site-publishing-preferences.json",
      unsent: (wire) => wire.matching("POST", FOOTER_SETTINGS).length,
    },
    {
      label: "page manifest title",
      during: (workspace) =>
        editJson(workspace, ".taproot-site-manifest.json", (document_) => {
          document_.pages[0].title = "Retitled mid-apply";
        }),
      field: ".taproot-site-manifest.json",
      unsent: (wire) => wire.matching("POST", PAGES_COLLECTION).length + wire.matching("PATCH", PAGE_BY_ID).length,
    },
    {
      label: "page media record",
      files: { "media/other.png": png(320, 200) },
      before: (workspace) =>
        writeFile(
          workspacePath(workspace, ".taproot-site-media.json"),
          JSON.stringify({
            mediaManifestVersion: 2,
            siteId: SITE_ID,
            media: {
              "media/other.png": {
                imageId: IMAGE_ID,
                contentHash: contentHashOf(png(320, 200)),
                width: 320,
                height: 200,
                alt: "",
              },
            },
          }),
        ),
      during: (workspace) =>
        editJson(workspace, ".taproot-site-media.json", (document_) => {
          document_.media["media/other.png"].alt = "Changed mid-apply";
        }),
      // While apply re-plans, after it read the media records: the plan's own
      // read is the first navigation read, apply's the second.
      trigger: { method: "GET", pattern: NAVIGATION, occurrence: 2 },
      field: ".taproot-site-media.json",
      unsent: (wire) => wire.matching("POST", PAGES_COLLECTION).length + wire.matching("PATCH", PAGE_BY_ID).length,
    },
    {
      label: "pending media alt text",
      files: { "media/other.png": png(320, 200) },
      before: (workspace) =>
        writeFile(
          workspacePath(workspace, ".taproot-site-media.json"),
          JSON.stringify({
            mediaManifestVersion: 2,
            siteId: SITE_ID,
            // Recorded, but its bytes changed since, so this apply uploads it again.
            media: {
              "media/other.png": { imageId: IMAGE_ID, contentHash: "0".repeat(64), width: 320, height: 200, alt: "" },
            },
          }),
        ),
      during: (workspace) =>
        editJson(workspace, ".taproot-site-media.json", (document_) => {
          document_.media["media/other.png"].alt = "Changed mid-apply";
        }),
      trigger: { method: "GET", pattern: NAVIGATION, occurrence: 2 },
      field: ".taproot-site-media.json",
      unsent: (wire) => wire.matching("POST", PAGES_COLLECTION).length + wire.matching("PATCH", PAGE_BY_ID).length,
    },
    {
      label: "page revision",
      live:
        () => [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home", bodyRevision: "sha256:aaaaaaaaaaaaaaaa" })],
      during: (workspace, live) => {
        live[0] = pageSummary({
          pageId: HOME_PAGE_ID,
          path: "",
          title: "Home",
          bodyRevision: "sha256:bbbbbbbbbbbbbbbb",
        });
      },
      field: "pages/index.pm.json",
      unsent: (wire) => wire.matching("POST", PAGES_COLLECTION).length + wire.matching("PATCH", PAGE_BY_ID).length,
    },
    {
      label: "theme",
      during: (workspace) =>
        editJson(workspace, "settings/site-header.json", (document_) => {
          document_.settings.brandText = "Edited mid-apply";
        }),
      field: "settings/site-header.json",
      unsent: (wire) => wire.matching("POST", PRESENTATION).length,
    },
    {
      label: "navigation",
      during: (workspace) =>
        editJson(workspace, "nav.json", (document_) => {
          document_.navItems[0].title = "Edited mid-apply";
        }),
      field: "nav.json",
      unsent: (wire) => wire.matching("PUT", NAVIGATION).length,
    },
    {
      label: "media",
      files: { "media/zz-second.png": png(640, 480) },
      during: (workspace) => writeFile(workspacePath(workspace, "media/zz-second.png"), png(641, 480)),
      field: "media/zz-second.png",
      unsent: (wire) => wire.matching("POST", REQUEST_UPLOAD).length - 1,
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.label, async (site) => {
      const workspace = await fixture(
        site,
        wholeWorkspace({
          navItems: [{
            id: navId(1),
            kind: "NAV_ITEM_KIND_EXTERNAL_URL",
            title: "Blog",
            externalUrl: "https://example.com/blog",
          }],
          files: scenario.files ?? {},
        }),
      );
      await scenario.before?.(workspace);
      let edited = false;
      const live = scenario.live?.();
      const routes = [
        ...(live === undefined
          ? []
          : [{ method: "GET", pattern: PAGES_LIST, reply: () => ({ pages: live, nextPageToken: "" }) }]),
        {
          method: "GET",
          pattern: SITE_IMAGES,
          reply: {
            images: [{ image: { imageId: IMAGE_ID }, processingState: "IMAGE_PROCESSING_STATE_COMPLETE" }],
            nextPageToken: "",
          },
        },
        ...siteRoutes(),
      ];
      const trigger = scenario.trigger ?? { method: "POST", pattern: REQUEST_UPLOAD, occurrence: 1 };
      let seen = 0;
      const index = routes.findIndex((route) => route.method === trigger.method && route.pattern === trigger.pattern);
      const original = routes[index];
      routes[index] = {
        ...original,
        reply: async (call, calls) => {
          seen += 1;
          if (!edited && seen === trigger.occurrence) {
            edited = true;
            await scenario.during(workspace, live);
          }
          return typeof original.reply === "function" ? await original.reply(call, calls) : original.reply;
        },
      };
      const wire = api(routes);
      const planned = await cliRun(workspace, ["plan"], wire);
      assert.equal(planned.result.ready, true, JSON.stringify(planned.result.problems));
      const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
      assert.equal(applied.result.error?.code, "apply.plan_stale");
      assert.equal(applied.result.error.field, scenario.field);
      assert.equal(scenario.unsent(wire), 0);
    });
  }
});

/**
 * The read ledger's guarantee, over every file the workspace holds rather than
 * the inputs anyone thought to list: a file edited while an earlier apply step
 * runs either stops the step that would read it, naming it, or is never read
 * again, so nothing unreviewed is sent (TR00823).
 */
test("an edit to any workspace file during apply is refused by name, or never read again", async (testContext) => {
  const navItems = [{ id: navId(1), kind: "NAV_ITEM_KIND_EXTERNAL_URL", title: "Blog", externalUrl: "https://example.com/blog" }];
  const probe = await fixture(testContext, wholeWorkspace({ navItems }));
  const files = (await readdir(probe.workspaceDir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(probe.workspaceDir, path.join(entry.parentPath ?? entry.path, entry.name)).split(path.sep).join("/")
    )
    .sort();
  // What the steps after the media upload read: these must refuse. The edit
  // lands during the upload, the first step; the unit tests cover edits to a
  // file apply itself wrote.
  const mustRefuse = [
    ".taproot-site-manifest.json",
    "nav.json",
    "pages/about.md",
    "pages/index.pm.json",
    "settings/brand.json",
    "settings/site-header.json",
    "settings/site-publishing-preferences.json",
    "settings/taproot-styles.json",
  ];
  assert.ok(mustRefuse.every((file) => files.includes(file)), files.join(", "));
  const outcomes = {};
  for (const file of files) {
    await testContext.test(file, async (site) => {
      const workspace = await fixture(site, wholeWorkspace({ navItems }));
      const routes = siteRoutes();
      const index = routes.findIndex((route) => route.method === "POST" && route.pattern === REQUEST_UPLOAD);
      const original = routes[index];
      let edited = false;
      routes[index] = {
        ...original,
        reply: async (call, calls) => {
          if (!edited) {
            edited = true;
            await appendFile(workspacePath(workspace, file), file.endsWith(".png") ? Buffer.from([0]) : "\n");
          }
          return typeof original.reply === "function" ? await original.reply(call, calls) : original.reply;
        },
      };
      const wire = api(routes);
      const planned = await cliRun(workspace, ["plan"], wire);
      assert.equal(planned.result.ready, true, JSON.stringify(planned.result.problems));
      const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);
      assert.ok(edited);
      if (applied.exitCode === 0) {
        outcomes[file] = "not read again";
      } else {
        assert.equal(applied.result.error.code, "apply.plan_stale", applied.stderr);
        assert.equal(applied.result.error.field, file);
        outcomes[file] = "refused";
      }
    });
  }
  for (const file of mustRefuse) assert.equal(outcomes[file], "refused", file);
});

test("plan tells two images it has not uploaded apart, so an unused cover is caught before apply", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({
    files: {
      "media/cover.png": png(800, 600),
      "media/inside.png": png(640, 480),
      "pages/story.md": "---\ntitle: Story\npath: journal/story\ntemplate: article\ncoverImage: media/cover.png\n---\n\n"
        + "Inside.\n\n![Inside](media/inside.png)\n",
    },
  }));
  const planned = await cliRun(workspace, ["plan"], api(siteRoutes()));

  assert.equal(planned.result.ready, false);
  assert.ok(
    planned.result.problems.some((problem) => problem.code === "pages.cover_image_unused" && problem.file === "pages/story.md"),
    JSON.stringify(planned.result.problems),
  );
});

test("plan names a page image the site does not hold, and leaves images this plan uploads to the media step", async (site) => {
  const foreign = "99999999-9999-4999-8999-999999999999";
  const workspace = await fixture(site, wholeWorkspace({
    files: {
      "pages/index.pm.json": {
        type: "doc",
        content: [{ type: "taprootImage", attrs: { imageId: foreign, src: "", urls: [], width: 10, height: 10, alt: "Elsewhere" } }],
      },
    },
  }));
  const wire = api([
    // The library holds only the images it is asked about that are its own.
    {
      method: "GET",
      pattern: SITE_IMAGES,
      reply: (call) => ({
        images: call.query.getAll("imageIds").filter((imageId) => imageId === IMAGE_ID)
          .map((imageId) => ({ image: { imageId }, processingState: "IMAGE_PROCESSING_STATE_COMPLETE" })),
        nextPageToken: "",
      }),
    },
    ...siteRoutes(),
  ]);
  const planned = await cliRun(workspace, ["plan"], wire);

  assert.equal(planned.result.ready, false);
  assert.deepEqual(
    planned.result.problems.map(({ code, file, field }) => [code, file, field]),
    [["plan.page_image_missing", "pages/index.pm.json", foreign]],
  );
  // pages/about.md names media/studio.png, which this plan uploads: not a problem.
  assert.ok(!planned.result.problems.some((problem) => problem.file === "pages/about.md"));
});

test("plan stops at a share image that is not in the site's library (TR01666)", async (site) => {
  const foreign = "99999999-9999-4999-8999-999999999999";
  const workspace = await fixture(site, wholeWorkspace());
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  manifest.pages[0].shareImageId = foreign;
  await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), JSON.stringify(manifest));
  const planned = await cliRun(workspace, ["plan"], api(siteRoutes()));

  assert.equal(planned.result.ready, false);
  assert.deepEqual(
    planned.result.problems.map(({ code, file, field }) => [code, file, field]),
    [["plan.share_image_missing", "pages/index.pm.json", foreign]],
  );
});

test("a planned page that an upload's deduplication leaves unchanged is skipped, not refused", async (site) => {
  const workspace = await fixture(site, wholeWorkspace());
  // The site's presentation revision follows the theme save, as a real site's does.
  const siteState = { presentationRevision: PRESENTATION_REVISION };
  const wire = api(siteRoutes({ site: siteState }));
  const first = await cliRun(workspace, ["plan"], wire);
  const firstApply = await cliRun(workspace, ["apply", "--plan", first.result.planHash], wire);
  assert.equal(firstApply.exitCode, 0, firstApply.stderr);
  siteState.presentationRevision = firstApply.result.applied.find((entry) => entry.step === "theme push").result.revision;
  // The page is pushed with the uploaded image; then its media record is lost,
  // so the next plan uploads the file again and sees the page as changed.
  const media = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  delete media.media["media/studio.png"];
  await writeFile(workspacePath(workspace, ".taproot-site-media.json"), `${JSON.stringify(media, undefined, 2)}\n`);
  const patchesBefore = wire.matching("PATCH", PAGE_BY_ID).length;

  const second = await cliRun(workspace, ["plan"], wire);
  assert.equal(second.result.steps.find((entry) => entry.step === "pages push").status, "ready");
  const applied = await cliRun(workspace, ["apply", "--plan", second.result.planHash], wire);

  // The upload returns the image the page already shows, so the page is
  // unchanged and skipped rather than refused.
  assert.equal(applied.exitCode, 0, applied.stderr);
  assert.equal(applied.result.applied.find((entry) => entry.step === "pages push").result.updated, 0);
  assert.equal(
    wire.matching("PATCH", PAGE_BY_ID).slice(patchesBefore).filter((call) => call.body.path === "about").length,
    0,
  );
});

test("every apply step uses the configuration apply planned with, even if taproot-site.json changes", async (site) => {
  const otherSite = "77777777-7777-4777-8777-777777777777";
  const workspace = await fixture(site, wholeWorkspace());
  const routes = siteRoutes();
  const index = routes.findIndex((route) => route.method === "POST" && route.pattern === REQUEST_UPLOAD);
  const original = routes[index];
  routes[index] = {
    ...original,
    reply: async (call, calls) => {
      const config = JSON.parse(await readFile(workspace.configPath, "utf8"));
      await writeFile(workspace.configPath, `${JSON.stringify({ ...config, siteId: otherSite })}\n`);
      return typeof original.reply === "function" ? await original.reply(call, calls) : original.reply;
    },
  };
  const wire = api(routes);
  const planned = await cliRun(workspace, ["plan"], wire);
  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);

  assert.equal(applied.exitCode, 0, applied.stderr);
  assert.ok(!wire.calls.some((call) => call.pathname.includes(otherSite) || call.query?.toString().includes(otherSite)));
});

test("a planned page whose source is deleted while an earlier apply step runs stops the pages step", async (site) => {
  const workspace = await fixture(site, wholeWorkspace());
  const routes = siteRoutes();
  const index = routes.findIndex((route) => route.method === "POST" && route.pattern === REQUEST_UPLOAD);
  const original = routes[index];
  routes[index] = {
    ...original,
    reply: async (call, calls) => {
      await rm(workspacePath(workspace, "pages/about.md"), { force: true });
      return typeof original.reply === "function" ? await original.reply(call, calls) : original.reply;
    },
  };
  const wire = api(routes);
  const planned = await cliRun(workspace, ["plan"], wire);
  const applied = await cliRun(workspace, ["apply", "--plan", planned.result.planHash], wire);

  assert.equal(applied.result.error.code, "apply.plan_stale");
  assert.equal(applied.result.error.field, "pages/about.md");
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length + wire.matching("PATCH", PAGE_BY_ID).length, 0);
});

test("a 500-file media upload with long delivery URLs reports within the result bound and exits 0", async (site) => {
  const files = {};
  for (let index = 0; index < 500; index += 1) {
    files[`media/batch/photo-with-a-long-descriptive-name-${String(index).padStart(3, "0")}.png`] = png(100 + index, 100);
  }
  const workspace = await fixture(site, files);
  const imageIdFor = (index) => `55555555-5555-4555-8555-${String(index).padStart(12, "0")}`;
  const longUrl = (index, width) => `https://cdn.example.test/${"signed/".repeat(20)}${index}-${width}.webp?X-Amz-Signature=${"a".repeat(256)}`;
  let requested = 0;
  const routes = [
    {
      method: "POST",
      pattern: REQUEST_UPLOAD,
      reply: (call) => {
        requested += 1;
        return {
          presignedUrl: PRESIGNED_URL,
          uploadId: imageIdFor(requested),
          isDuplicate: false,
          requiredHeaders: {
            "Content-Type": call.body.contentType,
            "Content-Length": String(call.body.fileSize),
            "x-amz-meta-original-filename": call.body.fileName,
          },
        };
      },
    },
    { method: "PUT", pattern: PRESIGNED_PUT, reply: () => new Response(null, { status: 200 }) },
    {
      method: "POST",
      pattern: CONFIRM_UPLOAD,
      reply: (call) => ({ image: { imageId: call.body.uploadId, processingState: "IMAGE_PROCESSING_STATE_PENDING" } }),
    },
    {
      method: "GET",
      pattern: SITE_IMAGES,
      // Paged as the library pages, a hundred at a time.
      reply: (call) => {
        const start = Number(call.query.get("pageToken") || 0);
        return {
          images: Array.from({ length: Math.min(100, 500 - start) }, (_, offset) => {
            const index = start + offset;
            return {
              image: {
                imageId: imageIdFor(index + 1),
                url: longUrl(index, 1200),
                responsiveUrls: [320, 640, 960, 1280, 1920].map((width) => ({ minWidth: width, url: longUrl(index, width) })),
                processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
              },
              processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
            };
          }),
          nextPageToken: start + 100 < 500 ? String(start + 100) : "",
        };
      },
    },
  ];
  const uploaded = await cliRun(workspace, ["media", "upload"], api(routes));
  assert.equal(uploaded.exitCode, 0, uploaded.stderr);
  assert.equal(uploaded.result.media.total, 500);
  assert.equal(uploaded.result.media.itemsTruncated, true);
  assert.ok(uploaded.result.media.items.length > 0);
  assert.ok(uploaded.result.media.items.every((item) => !("media" in item) && !("src" in item)));
  assert.ok(Buffer.byteLength(JSON.stringify(uploaded.result), "utf8") <= LIMITS.githubOutputBytes);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-media.json");
  assert.equal(Object.keys(manifest.media).length, 500);
  assert.equal(manifest.media["media/batch/photo-with-a-long-descriptive-name-000.png"].urls.length, 5);
});

test("delivery check's --production --url, --wait and --no-browser reach the check from the command line", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  // The about route is still propagating on the first look, so --wait has something to re-check.
  let aboutReads = 0;
  const routes = deliveryRoutes().map((route) => (route.pattern.source === "^\\/about\\/$"
    ? { ...route, reply: () => (aboutReads++ === 0 ? new Response("", { status: 404 }) : route.reply()) }
    : route));
  const checked = await cliRun(
    workspace,
    ["delivery", "check", "--production", "--url", `${PUBLIC_ORIGIN}/`, "--wait", "1", "--no-browser"],
    api(routes),
  );
  assert.equal(checked.exitCode, 0, checked.stderr);
  assert.equal(checked.result.target.url, `${PUBLIC_ORIGIN}/`);
  assert.equal(checked.result.target.resolvedFrom, "option");
  assert.equal(checked.result.browser.reason, "disabled");
  assertTimeCloseTo(checked.result.propagation.waitedSeconds, 1, "seconds");
  assert.equal(checked.result.verdict, "ok");
});

test("places search and select find the Taproot place a review names, in one billed session", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]) });
  const wire = api([
    {
      method: "GET",
      pattern: PLACES_SEARCH,
      reply: {
        predictions: [
          { googlePlaceId: "ChIJ-blue-bottle", name: "Blue Bottle Coffee", formattedAddress: "300 Webster St, Oakland" },
          // Google ids run past 100 characters; Taproot stores up to 256.
          { googlePlaceId: `ChIJ${"x".repeat(252)}`, name: "Blue Bottle Coffee", formattedAddress: "4270 Broadway, Oakland" },
        ],
      },
    },
    {
      method: "POST",
      pattern: PLACES_SELECT,
      reply: { id: TYPED_PLACE_ID, name: "Blue Bottle Coffee", category: "Cafe", city: "Oakland" },
    },
  ]);
  const searched = await cliRun(workspace, ["places", "search", "Blue", "Bottle", "Oakland"], wire);
  assert.equal(searched.exitCode, 0, searched.stderr);
  assert.equal(searched.result.predictions[0].googlePlaceId, "ChIJ-blue-bottle");
  assert.equal(searched.result.predictions[1].googlePlaceId.length, 256);
  const search = wire.matching("GET", PLACES_SEARCH)[0];
  assert.equal(search.query.get("query"), "Blue Bottle Oakland");
  assert.equal(search.query.get("siteId"), SITE_ID);
  assert.equal(search.query.get("sessionToken"), searched.result.sessionToken);

  const selected = await cliRun(workspace, ["places", "select", "ChIJ-blue-bottle", searched.result.sessionToken], wire);
  assert.equal(selected.exitCode, 0, selected.stderr);
  assert.equal(selected.result.place.placeId, TYPED_PLACE_ID);
  assert.deepEqual(wire.matching("POST", PLACES_SELECT)[0].body, {
    siteId: SITE_ID,
    googlePlaceId: "ChIJ-blue-bottle",
    sessionToken: searched.result.sessionToken,
  });

  const longId = searched.result.predictions[1].googlePlaceId;
  const selectedLong = await cliRun(workspace, ["places", "select", longId, searched.result.sessionToken], wire);
  assert.equal(selectedLong.exitCode, 0, selectedLong.stderr);
  assert.equal(wire.matching("POST", PLACES_SELECT)[1].body.googlePlaceId, longId);

  for (const selection of [
    ["ChIJ-blue-bottle", "not-a-token"],
    ["ChIJ-blue-bottle"],
    ["x".repeat(257), searched.result.sessionToken],
    ["ChIJ.blue bottle", searched.result.sessionToken],
  ]) {
    const usage = await cliRun(workspace, ["places", "select", ...selection], wire);
    assert.equal(usage.exitCode, 2);
    assert.equal(usage.result.error.code, "places.selection_invalid");
  }
  assert.equal(wire.matching("POST", PLACES_SELECT).length, 2);
});

test("structured data files validate offline and use the live target on dry run", async (site) => {
  const workspace = await fixture(site);
  const patch = { url: "https://example.com/restaurant", priceRange: "$$" };
  const file = path.join(workspace.project, "structured-data.json");
  await writeFile(file, JSON.stringify(patch));
  const check = await cliRun(workspace, ["validate", "--structured-data", file, "--target", "site-place"]);
  assert.equal(check.exitCode, 0, check.stderr);
  assert.equal(check.result.offline, true);
  const wire = api([{
    method: "PUT", pattern: STRUCTURED_DATA,
    reply: (call) => ({ patchJson: call.body.patchJson, revision: call.body.validateOnly ? "5" : "6" }),
  }]);
  const dryRun = await cliRun(workspace, ["places", "structured-data", "set", TYPED_PLACE_ID, file, "--dry-run", "--expected-revision", "5"], wire);
  assert.equal(dryRun.exitCode, 0, dryRun.stderr);
  assert.deepEqual(dryRun.result.structuredData, patch);
  assert.deepEqual(writes(wire).map((call) => call.body), [
    { patchJson: JSON.stringify(patch), expectedRevision: "5", validateOnly: true },
  ]);

  await writeFile(file, '{"url":"javascript:alert(1)"}');
  const invalid = await cliRun(workspace, ["validate", "--structured-data", file, "--target", "site-place"]);
  const invalidDryRun = await cliRun(workspace, ["places", "structured-data", "set", TYPED_PLACE_ID, file, "--dry-run"], wire);
  assert.equal(invalid.result.error.code, "structured_data.invalid_value");
  assert.equal(invalid.result.error.field, "structuredData.url");
  assert.deepEqual(invalidDryRun.result.error, invalid.result.error);
  assert.equal(wire.matching("PUT", STRUCTURED_DATA).length, 1);

  const cleared = await cliRun(workspace, ["places", "structured-data", "clear", TYPED_PLACE_ID], wire);
  assert.equal(cleared.exitCode, 0, cleared.stderr);
  assert.deepEqual(wire.matching("PUT", STRUCTURED_DATA).at(-1).body, { patchJson: "{}" });
});

test("authored page overrides use pages push, including on a dry run", async (site) => {
  const workspace = await fixture(site);
  const file = path.join(workspace.project, "page-patch.json");
  await writeFile(file, '{"page":{"keywords":"Tacoma"}}');
  const reason = "Select a persisted generated or integration-managed page. For an authored page, edit structuredData "
    + "in Markdown front matter or the .pm.json file and run pages push.";
  const refused = () => jsonResponse(violation("TargetId", reason), 400);
  const wire = api([
    { method: "GET", pattern: STRUCTURED_DATA, reply: refused },
    { method: "PUT", pattern: STRUCTURED_DATA, reply: (call) => call.body.validateOnly
      ? { patchJson: call.body.patchJson }
      : refused() },
  ]);

  const put = await cliRun(workspace, ["pages", "structured-data", "set", STORY_PAGE_ID, file], wire);
  const dryRun = await cliRun(workspace, ["pages", "structured-data", "set", STORY_PAGE_ID, file, "--dry-run"], wire);
  const get = await cliRun(workspace, ["pages", "structured-data", "get", STORY_PAGE_ID], wire);

  assert.equal(put.result.error.code, "api.request_rejected");
  assert.equal(put.result.error.field, "TargetId");
  for (const result of [put, dryRun, get]) {
    assert.match(result.stderr, /Markdown front matter or the \.pm\.json file and run pages push/u);
  }
  assert.deepEqual(dryRun.result.error, put.result.error);
  assert.deepEqual(get.result.error, put.result.error);
  assert.equal(wire.matching("GET", STRUCTURED_DATA).length, 2);
  assert.equal(wire.matching("PUT", STRUCTURED_DATA).length, 1);
});

test("a persisted page still sends the proposed patch and revision to dry-run validation", async (site) => {
  const workspace = await fixture(site);
  const file = path.join(workspace.project, "page-patch.json");
  const patch = { page: { keywords: "Tacoma" } };
  await writeFile(file, JSON.stringify(patch));
  const wire = api([
    { method: "GET", pattern: STRUCTURED_DATA, reply: { patchJson: '{"page":{"url":"https://reserved.example"}}', revision: "current" } },
    { method: "PUT", pattern: STRUCTURED_DATA, reply: (call) => ({ patchJson: call.body.patchJson, revision: "current" }) },
  ]);

  const dryRun = await cliRun(workspace, [
    "pages", "structured-data", "set", STORY_PAGE_ID, file, "--dry-run", "--expected-revision", "current",
  ], wire);

  assert.equal(dryRun.exitCode, 0, dryRun.stderr);
  assert.deepEqual(dryRun.result.structuredData, patch);
  assert.deepEqual(wire.matching("PUT", STRUCTURED_DATA).map((call) => call.body), [
    { patchJson: JSON.stringify(patch), expectedRevision: "current", validateOnly: true },
  ]);
});

test("structuredData front matter reports a one-line JSON example for empty and continued values", async (site) => {
  const file = "pages/story.md";
  const source = (value) => `---\ntitle: The story\npath: blog/story\ntemplate: article\n${value}\n---\n\nOur visit.\n`;
  const workspace = await fixture(site, wholeWorkspace({ uploaded: true, files: { [file]: source("structuredData:") } }));
  const malformed = [
    "structuredData:",
    "structuredData:\n  page:\n    keywords: tacos",
    'structuredData: {\n  "page": {"keywords":"tacos"}}',
    'structuredData: {\n"page":{"keywords":"tacos"}\n}',
    "structuredData: {\n}",
    'structuredData: {"page":{"keywords":"tacos"}\n}',
  ];

  for (const value of malformed) {
    await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(source(value)));
    const result = await cliRun(workspace, ["validate"]);

    assert.equal(result.result.error.code, "pages.structured_data_inline_json_required");
    assert.equal(result.result.error.field, "structuredData");
    assert.match(result.stderr, /one line of inline JSON/u);
    assert.match(result.stderr, /structuredData: \{"page":\{"keywords":".+"\}\}/u);
  }

  await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(source("structuredData: {}\n  title: An unrelated line")));
  const invalidLine = await cliRun(workspace, ["validate"]);
  assert.equal(invalidLine.result.error.code, "pages.front_matter_invalid");
});

for (const [key, guided] of [
  ["wheelchairAccess", structuredDataCorpus.guidedAmenity],
  ["priceRange", structuredDataCorpus.guidedText],
]) {
  test(`guided place answers update and clear ${key} using the shared fixture`, async (site) => {
    const workspace = await fixture(site);
    const { category, patch: firstPatch, cases } = guided;
    const file = path.join(workspace.project, "answers.json");
    for (const { answer, patch, initialPatch = firstPatch } of cases) {
      const wire = api([
        { method: "POST", pattern: PLACES_SELECT, reply: { id: TYPED_PLACE_ID, name: "Selected place", category: "Other" } },
        { method: "GET", pattern: STRUCTURED_DATA, reply: { patchJson: JSON.stringify(initialPatch), revision: "57", effectivePlaceCategory: category } },
        { method: "PUT", pattern: STRUCTURED_DATA, reply: (call) => ({ patchJson: call.body.patchJson, revision: "58" }) },
      ]);
      await writeFile(file, JSON.stringify({ [key]: answer }));
      const selected = await cliRun(workspace, ["places", "select", "ChIJ-guided-place", TYPED_PLACE_ID, "--answers", file], wire);
      assert.equal(selected.exitCode, 0, selected.stderr);
      assert.equal(selected.result.placeDetails.category, category);
      assert.ok(selected.result.placeDetails.questions.some((question) => question.key === key));
      const saved = wire.matching("PUT", STRUCTURED_DATA)[0].body;
      assert.equal(saved.expectedRevision, "57");
      assert.deepEqual(JSON.parse(saved.patchJson), patch);

      const read = await cliRun(workspace, ["places", "structured-data", "get", TYPED_PLACE_ID], wire);
      assert.equal(read.exitCode, 0, read.stderr);
      assert.deepEqual(read.result.structuredData, initialPatch);
      assert.equal(Object.hasOwn(read.result, "effectivePlaceCategory"), false);
    }
  });
}

test("places select reports the effective category questions without writing answers", async (site) => {
  const workspace = await fixture(site);
  for (const [category, keys] of [
    ["Restaurant", ["url", "servesCuisine", "priceRange"]],
    [" tRaIl ", ["url", "publicAccess"]],
    ["Other", ["url"]],
  ]) {
    const wire = api([
      { method: "POST", pattern: PLACES_SELECT, reply: { id: TYPED_PLACE_ID, name: "Selected place", category: "Other" } },
      { method: "GET", pattern: STRUCTURED_DATA, reply: { patchJson: "{}", effectivePlaceCategory: category } },
    ]);
    const selected = await cliRun(workspace, ["places", "select", "ChIJ-selected-place", TYPED_PLACE_ID], wire);
    assert.equal(selected.exitCode, 0, selected.stderr);
    assert.equal(selected.result.placeDetails.category, category);
    assert.deepEqual(selected.result.placeDetails.questions.map(({ key }) => key), keys);
    assert.equal(wire.matching("PUT", STRUCTURED_DATA).length, 0);
  }
});

test("guided place answers allow only clearing saved values disallowed for the current category", async (site) => {
  const workspace = await fixture(site);
  const firstPatch = { priceRange: "$$", servesCuisine: ["Filipino"], alternateName: "Local café" };
  const wire = api([
    { method: "POST", pattern: PLACES_SELECT, reply: { id: TYPED_PLACE_ID, name: "City Museum", category: "Other" } },
    { method: "GET", pattern: STRUCTURED_DATA, reply: { patchJson: JSON.stringify(firstPatch), revision: "57", effectivePlaceCategory: "Museum" } },
    { method: "PUT", pattern: STRUCTURED_DATA, reply: (call) => ({ patchJson: call.body.patchJson, revision: "58" }) },
  ]);
  const select = ["places", "select", "ChIJ-city-museum", TYPED_PLACE_ID];
  const inspected = await cliRun(workspace, select, wire);
  assert.equal(inspected.exitCode, 0, inspected.stderr);
  assert.deepEqual(inspected.result.placeDetails.questions.map(({ key, inactive, answer }) => [key, inactive, answer]), [
    ["url", undefined, undefined],
    ["wheelchairAccess", undefined, undefined],
    ["servesCuisine", true, ["Filipino"]],
    ["priceRange", true, "$$"],
  ]);

  const file = path.join(workspace.project, "answers.json");
  await writeFile(file, '{"priceRange":"$$$"}');
  const refused = await cliRun(workspace, [...select, "--answers", file], wire);
  assert.equal(refused.result.error.code, "structured_data.answer_invalid");
  assert.equal(refused.result.error.field, "answers.priceRange");
  assert.equal(wire.matching("PUT", STRUCTURED_DATA).length, 0);

  await writeFile(file, '{"priceRange":null}');
  const cleared = await cliRun(workspace, [...select, "--answers", file], wire);
  assert.equal(cleared.exitCode, 0, cleared.stderr);
  assert.deepEqual(wire.matching("PUT", STRUCTURED_DATA)[0].body, {
    patchJson: JSON.stringify({ servesCuisine: ["Filipino"], alternateName: "Local café" }), expectedRevision: "57",
  });
  assert.equal(cleared.result.placeDetails.questions.some(({ key }) => key === "priceRange"), false);
});

test("guided place answers can edit saved values allowed for the current category", async (site) => {
  const workspace = await fixture(site);
  const accessibility = { "@type": "LocationFeatureSpecification", name: "Wheelchair access", value: true };
  const firstPatch = { priceRange: "$$", servesCuisine: ["Filipino"], amenityFeature: [accessibility], publicAccess: false };
  const wire = api([
    { method: "POST", pattern: PLACES_SELECT, reply: { id: TYPED_PLACE_ID, name: "Local café", category: "Other" } },
    { method: "GET", pattern: STRUCTURED_DATA, reply: { patchJson: JSON.stringify(firstPatch), revision: "57", effectivePlaceCategory: " cAfE " } },
    { method: "PUT", pattern: STRUCTURED_DATA, reply: (call) => ({ patchJson: call.body.patchJson, revision: "58" }) },
  ]);
  const select = ["places", "select", "ChIJ-city-cafe", TYPED_PLACE_ID];
  const inspected = await cliRun(workspace, select, wire);
  assert.equal(inspected.exitCode, 0, inspected.stderr);
  assert.deepEqual(inspected.result.placeDetails.questions.map(({ key, inactive, answer }) => [key, inactive, answer]), [
    ["url", undefined, undefined],
    ["servesCuisine", undefined, ["Filipino"]],
    ["priceRange", undefined, "$$"],
    ["wheelchairAccess", undefined, true],
    ["publicAccess", undefined, false],
  ]);

  const file = path.join(workspace.project, "answers.json");
  await writeFile(file, '{"servesCuisine":["Filipino"," "]}');
  const refused = await cliRun(workspace, [...select, "--answers", file], wire);
  assert.equal(refused.result.error.field, "structuredData.servesCuisine");
  assert.equal(wire.matching("PUT", STRUCTURED_DATA).length, 0);

  await writeFile(file, JSON.stringify({
    url: " https://example.com ", priceRange: "  $$$  ", servesCuisine: ["  Filipino ", "Mexican, regional "],
    wheelchairAccess: false, publicAccess: true,
  }));
  const saved = await cliRun(workspace, [...select, "--answers", file], wire);
  assert.equal(saved.exitCode, 0, saved.stderr);
  const [write] = wire.matching("PUT", STRUCTURED_DATA);
  assert.equal(write.body.expectedRevision, "57");
  assert.deepEqual(JSON.parse(write.body.patchJson), {
    url: "https://example.com", priceRange: "$$$", servesCuisine: ["Filipino", "Mexican, regional"],
    amenityFeature: [{ ...accessibility, value: false }], publicAccess: true,
  });
});

test("authored structured data is validated against the proposed place and sent with the page", async (site) => {
  const patch = { page: { alternateName: "Local café" }, place: { priceRange: "$$" } };
  const source = TYPED_SOURCES["pages/cafe.md"].replace("\n---\n", () => `\nstructuredData: ${JSON.stringify(patch)}\n---\n`);
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    "pages/cafe.md": source,
  });
  const wire = api([
    ...typedCreateRoutes(),
    { method: "GET", pattern: PLACE_CATEGORY, reply: jsonResponse(violation("ExternalApiKey", "writes paused"), 503) },
    { method: "GET", pattern: STRUCTURED_DATA, reply: { patchJson: "{}", effectivePlaceCategory: "Restaurant" } },
    { method: "PUT", pattern: STRUCTURED_DATA, reply: (call) => ({ patchJson: call.body.patchJson }) },
  ]);
  const dryRun = await cliRun(workspace, ["pages", "push", "--dry-run"], wire);
  assert.equal(dryRun.exitCode, 0, dryRun.stderr);
  const [validation] = wire.matching("PUT", STRUCTURED_DATA);
  assert.match(validation.pathname, /STRUCTURED_DATA_TARGET_PAGE\/00000000-0000-0000-0000-000000000000$/u);
  assert.deepEqual(validation.body, { patchJson: JSON.stringify(patch), validateOnly: true, proposedPlaceId: TYPED_PLACE_ID });
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
  assert.equal(dryRun.result.placeDetails[0].placeId, TYPED_PLACE_ID);
  assert.equal(dryRun.result.placeDetails[0].category, "Restaurant");
  assert.equal(wire.matching("GET", PLACE_CATEGORY).length, 0);

  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 0, pushed.stderr);
  const [page] = wire.matching("POST", PAGES_COLLECTION);
  assert.deepEqual(JSON.parse(page.body.structuredDataPatchJson), patch);
  assert.equal(page.body.template.placeReviewData.placeId, TYPED_PLACE_ID);
  assert.equal(wire.matching("PUT", STRUCTURED_DATA).every((call) => call.body.validateOnly), true);
});

test("pages push dry-run checks changes to an existing page's bound place override", async (site) => {
  const cases = [
    ["pages/story.md", "blog/story", "TEMPLATE_TYPE_ARTICLE", `place: ${TYPED_PLACE_ID}`, TYPED_PLACE_ID, undefined],
    ["pages/trip.md", "albums/trip", "TEMPLATE_TYPE_ALBUM", 'place: ""', "", undefined],
    ["pages/trip.md", "albums/trip", "TEMPLATE_TYPE_ALBUM", 'place: ""\nstructuredData: {}', "", "{}"],
    ["pages/story.md", "blog/story", "TEMPLATE_TYPE_ARTICLE", "", undefined, undefined],
  ];
  for (const [file, pagePath, templateType, fields, proposedPlaceId, patchJson] of cases) {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      ".taproot-site-media.json": TYPED_MEDIA_MANIFEST,
      [file]: TYPED_SOURCES[file].replace("\n---\n", () => `\n${fields}\n---\n`),
    });
    const summary = pageSummary({ path: pagePath, templateType, bodyRevision: DRAFT_REVISION, hasBoundPlaceStructuredData: true });
    const reason = "structured_data.place_change_requires_patch";
    const wire = api([
      ...typedCreateRoutes([summary]),
      { method: "PUT", pattern: STRUCTURED_DATA, reply: (call) => (
        call.body.proposedPlaceId !== undefined && call.body.patchJson === undefined
          ? jsonResponse(violation("StructuredData.place", reason), 400)
          : { patchJson: "{}", revision: DRAFT_REVISION }
      ) },
    ]);
    const dryRun = await cliRun(workspace, ["pages", "push", "--dry-run"], wire);
    const [validation] = writes(wire);
    assert.equal(writes(wire).length, 1);
    assert.equal(validation.method, "PUT");
    assert.ok(validation.pathname.endsWith(`/STRUCTURED_DATA_TARGET_PAGE/${summary.pageId}`));
    assert.deepEqual(validation.body, {
      expectedRevision: DRAFT_REVISION,
      validateOnly: true,
      ...(proposedPlaceId === undefined ? {} : { proposedPlaceId }),
      ...(patchJson === undefined ? {} : { patchJson }),
    });
    if (proposedPlaceId !== undefined && patchJson === undefined) {
      assert.notEqual(dryRun.exitCode, 0);
      assert.equal(dryRun.result.error.code, reason);
      assert.equal(dryRun.result.error.field, "structuredData.place");
    } else {
      assert.equal(dryRun.exitCode, 0, dryRun.stderr);
    }
  }
});

test("an existing article can patch its attached place without restating it", async (site) => {
  const file = "pages/story.md";
  const patch = { place: { url: "https://example.com/place" } };
  const source = `---\ntitle: The story\npath: blog/story\ntemplate: article\nstructuredData: ${JSON.stringify(patch)}\n---\n\nOur visit.\n`;
  const summary = pageSummary({ path: "blog/story", templateType: "TEMPLATE_TYPE_ARTICLE", bodyRevision: DRAFT_REVISION });
  const files = wholeWorkspace({ uploaded: true, files: { [file]: source } });
  const untracked = await fixture(site, files);
  const newPage = await cliRun(untracked, ["validate"]);
  assert.equal(newPage.result.error.code, "structured_data.place_required");

  files[".taproot-site-manifest.json"].pages.push({ ...summary, file, workspaceMode: "editable" });
  const workspace = await fixture(site, files);
  const offline = await cliRun(workspace, ["validate"]);
  assert.equal(offline.exitCode, 0, offline.stderr);

  const wire = api([
    ...typedCreateRoutes([summary]),
    { method: "PUT", pattern: STRUCTURED_DATA, reply: (call) => ({ patchJson: call.body.patchJson, revision: DRAFT_REVISION }) },
  ]);
  const dryRun = await cliRun(workspace, ["pages", "push", "blog/story", "--dry-run"], wire);
  assert.equal(dryRun.exitCode, 0, dryRun.stderr);
  assert.equal(wire.matching("GET", STRUCTURED_DATA).length, 0);
  assert.deepEqual(wire.matching("PUT", STRUCTURED_DATA).map((call) => call.body), [
    { patchJson: JSON.stringify(patch), expectedRevision: DRAFT_REVISION, validateOnly: true },
  ]);

  await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(source.replace("template: article\n", 'template: article\nplace: ""\n')));
  const detach = await cliRun(workspace, ["validate"]);
  assert.equal(detach.result.error.code, "structured_data.place_required");
});

test("plan and apply validate page structured data before uploading media", async (site) => {
  const file = "pages/cafe.md";
  const patch = { place: { priceRange: "$$" } };
  const source = TYPED_SOURCES[file].replace("\n---\n", () => `\nstructuredData: ${JSON.stringify(patch)}\n---\n`);
  const workspace = await fixture(site, wholeWorkspace({ files: { [file]: source } }));
  const reason = "structured_data.inapplicable";
  let refused = false;
  const wire = api([
    ...siteRoutes(),
    { method: "PUT", pattern: STRUCTURED_DATA, reply: (call) => refused
      ? jsonResponse(violation("StructuredData.place.priceRange", reason), 400)
      : { patchJson: call.body.patchJson } },
  ]);

  const ready = await cliRun(workspace, ["plan"], wire);
  assert.equal(ready.result.ready, true, JSON.stringify(ready.result.problems));
  assert.equal(ready.result.steps.find((step) => step.step === "media upload").status, "ready");

  refused = true;
  const blocked = await cliRun(workspace, ["plan"], wire);
  assert.equal(blocked.result.ready, false);
  assert.equal(blocked.result.steps.find((step) => step.step === "pages push").status, "blocked");
  assert.ok(blocked.result.problems.some((problem) => problem.file === file
    && problem.code === reason && problem.field === "structuredData.place.priceRange"));

  const rejected = await cliRun(workspace, ["apply", "--plan", ready.result.planHash], wire);
  assert.equal(rejected.result.error.code, "apply.plan_stale", rejected.stderr);
  assert.ok(rejected.result.error.problems.some((problem) => problem.file === file && problem.code === reason));
  const validations = wire.matching("PUT", STRUCTURED_DATA);
  assert.equal(validations.length, 3);
  assert.deepEqual(writes(wire), validations);
  assert.ok(validations.every((call) => call.body.validateOnly === true));
});

test("pull round-trips an authored ProseMirror patch and an explicit clear carries the body revision", async (site) => {
  const patch = { page: { alternateName: "Our story" } };
  const structuredDataPatchJson = JSON.stringify(patch);
  const workspace = await fixture(site);
  const revision = DRAFT_REVISION;
  const detail = {
    ...freeFormPageDetail(ABOUT_PAGE_ID, "About our site."),
    path: "about", bodyRevision: revision, structuredDataPatchJson,
  };
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [pageSummary({ bodyRevision: revision, hasBoundPlaceStructuredData: false })] } },
    { method: "GET", pattern: PAGE_BY_ID, reply: detail },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "GET", pattern: SETTINGS, reply: {} },
    { method: "PUT", pattern: STRUCTURED_DATA, reply: (call) => ({ patchJson: call.body.patchJson, revision }) },
    { method: "PATCH", pattern: PAGE_BY_ID, reply: (call) => draftSummary(ABOUT_PAGE_ID, call.body.path, { bodyRevision: revision }) },
  ]);

  const pulled = await cliRun(workspace, ["pull"], wire);
  assert.equal(pulled.exitCode, 0, pulled.stderr);
  const file = "pages/about.pm.json";
  const source = await readWorkspaceJson(workspace, file);
  assert.deepEqual(source.structuredData, patch);
  const unchanged = await cliRun(workspace, ["pages", "push", "--dry-run"], wire);
  assert.equal(unchanged.exitCode, 0, unchanged.stderr);
  assert.equal(unchanged.result.pages.unchanged, 1);
  assert.equal(wire.matching("PUT", STRUCTURED_DATA).length, 0);

  await writeWorkspaceFile(workspace.workspaceDir, file, Buffer.from(JSON.stringify({ ...source, structuredData: {} })));
  const pushed = await cliRun(workspace, ["pages", "push"], wire);
  assert.equal(pushed.exitCode, 0, pushed.stderr);
  const [change] = wire.matching("PATCH", PAGE_BY_ID);
  assert.equal(change.body.expectedBodyRevision, revision);
  assert.equal(change.body.structuredDataPatchJson, "{}");
  assert.equal(change.body.template.freeFormData.body.structuredData, undefined);
});

test("places category set, clear and list change this site's category for one place", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]) });
  const wire = api([
    {
      method: "PUT",
      pattern: PLACE_CATEGORY,
      reply: { siteId: SITE_ID, placeId: TYPED_PLACE_ID, category: "Park", placeCategory: "Other", isOverride: true },
    },
    {
      method: "DELETE",
      pattern: PLACE_CATEGORY,
      reply: { siteId: SITE_ID, placeId: TYPED_PLACE_ID, category: "Other", placeCategory: "Other", isOverride: false },
    },
    {
      method: "GET",
      pattern: PLACE_CATEGORIES,
      reply: { standardTypes: [{ id: "1", name: "Bakery" }, { id: "2", name: "Park" }] },
    },
  ]);

  const set = await cliRun(workspace, ["places", "category", "set", TYPED_PLACE_ID, "park"], wire);
  assert.equal(set.exitCode, 0, set.stderr);
  assert.deepEqual(set.result.placeCategory, {
    placeId: TYPED_PLACE_ID,
    category: "Park",
    placeCategory: "Other",
    isOverride: true,
  });
  const put = wire.matching("PUT", PLACE_CATEGORY)[0];
  assert.equal(put.pathname, `/api/v1/sites/${SITE_ID}/places/${TYPED_PLACE_ID}/category`);
  assert.deepEqual(put.body, { siteId: SITE_ID, placeId: TYPED_PLACE_ID, category: "park" });

  const cleared = await cliRun(workspace, ["places", "category", "clear", TYPED_PLACE_ID], wire);
  assert.equal(cleared.exitCode, 0, cleared.stderr);
  assert.equal(cleared.result.placeCategory.isOverride, false);
  assert.equal(wire.matching("DELETE", PLACE_CATEGORY).length, 1);

  const listed = await cliRun(workspace, ["places", "category", "list"], wire);
  assert.equal(listed.exitCode, 0, listed.stderr);
  assert.deepEqual(listed.result.categories, ["Bakery", "Park"]);
  const list = wire.matching("GET", PLACE_CATEGORIES)[0];
  assert.equal(list.query.get("typeGroup"), "place_category");
});

test("places category set and clear refuse a malformed command before any request", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]) });
  const wire = api([]);
  for (const command of [
    ["set", "not-a-place-id", "Park"],
    ["set", TYPED_PLACE_ID],
    ["set", TYPED_PLACE_ID, "Park", "Trail"],
    ["set", TYPED_PLACE_ID, "x".repeat(101)],
    ["clear"],
    ["clear", "not-a-place-id"],
    ["clear", TYPED_PLACE_ID, "extra"],
  ]) {
    const usage = await cliRun(workspace, ["places", "category", ...command], wire);
    assert.equal(usage.exitCode, 2, command.join(" "));
    assert.equal(usage.result.error.code, "places.category_invalid");
  }
  assert.equal(wire.calls.filter((call) => PLACE_CATEGORY.test(call.pathname)).length, 0);
});

test("places category set reports the server's refusal of a category outside the closed list", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]) });
  const wire = api([{
    method: "PUT",
    pattern: PLACE_CATEGORY,
    reply: jsonResponse({
      code: 3,
      message: "Validation failed.",
      details: [{
        "@type": "type.googleapis.com/google.rpc.BadRequest",
        fieldViolations: [{ field: "Category", description: "Category must be one of: Bakery, Park." }],
      }],
    }, 400),
  }]);

  const refused = await cliRun(workspace, ["places", "category", "set", TYPED_PLACE_ID, "Dive Bar"], wire);

  assert.notEqual(refused.exitCode, 0);
  assert.equal(refused.result.error.code, "api.request_rejected");
  assert.equal(refused.result.error.field, "Category");
  assert.equal(wire.matching("PUT", PLACE_CATEGORY).length, 1);
});

test("places search refuses a prediction whose Google place id Taproot could not store", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]) });
  for (const googlePlaceId of ["x".repeat(257), "ChIJ.blue bottle"]) {
    const wire = api([
      { method: "GET", pattern: PLACES_SEARCH, reply: { predictions: [{ googlePlaceId, name: "Blue Bottle Coffee" }] } },
    ]);
    const searched = await cliRun(workspace, ["places", "search", "Blue", "Bottle"], wire);
    assert.notEqual(searched.exitCode, 0);
    assert.equal(searched.result.error.code, "api.place_contract");
  }
});

test("authors list reports who can be named and refreshes authors.json without any private address", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    authorsRoute({
      // A key is shown the author's own address; it must reach neither the result nor the file.
      authors: [{ ...JANE, email: "jane-private@example.com" }],
      members: [{ displayName: "Olivia Owner", email: "Owner@Example.com" }],
    }),
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "authors list" });

  const result = await VERB_HANDLERS["authors list"](invocation);

  assert.deepEqual(result.authors, { total: 1, items: [JANE] });
  assert.deepEqual(result.members, { total: 1, items: [OWNER_MEMBER] });
  assert.equal(result.authorsFile, "authors.json");
  const file = await readWorkspaceJson(workspace, "authors.json");
  assert.deepEqual(file, {
    siteId: SITE_ID,
    authors: [{ handle: "jane-doe", displayName: "Jane Doe", sameAs: [] }],
    members: [OWNER_MEMBER],
  });
  assert.equal(JSON.stringify(result).includes("jane-private"), false);
  assert.equal(JSON.stringify(file).includes("jane-private"), false);
  assert.ok(progress.some((line) => line.includes("jane-doe: Jane Doe")));
  assert.ok(progress.some((line) => line.includes("owner@example.com: Olivia Owner")));
});

test("authors add folds the handle and address, creates the author, and refreshes authors.json", async (site) => {
  const workspace = await fixture(site);
  const listing = { authors: [], members: [OWNER_MEMBER] };
  const wire = api([
    authorsRoute(listing),
    {
      method: "POST",
      pattern: AUTHORS,
      reply: (call) => {
        listing.authors.push({ handle: call.body.handle, displayName: call.body.displayName, hasEmail: true });
        return { siteAuthorId: NEW_PAGE_ID, siteId: SITE_ID, ...listing.authors.at(-1) };
      },
    },
  ]);

  const run = await cliRun(
    workspace,
    ["authors", "add", "Jane-Doe", "--name", "  Jane Doe ", "--email", "Jane@Example.COM"],
    wire,
  );

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(wire.matching("POST", AUTHORS).map((call) => call.body), [
    { handle: "jane-doe", displayName: "Jane Doe", email: "jane@example.com" },
  ]);
  assert.deepEqual(run.result.author, { ...JANE, sameAs: [] });
  assert.equal(run.result.authorsFile, "authors.json");
  assert.match(run.result.nextStep, /author: jane-doe/u);
  assert.deepEqual((await readWorkspaceJson(workspace, "authors.json")).authors, [
    { handle: "jane-doe", displayName: "Jane Doe", sameAs: [] },
  ]);
});

test("authors add refuses a bad handle, name, or address before any request, and names a taken handle", async (site) => {
  const workspace = await fixture(site);
  const wire = api([authorsRoute()]);
  for (const [args, code] of [
    [["authors", "add", "Not A Handle", "--name", "X"], "authors.handle_invalid"],
    [["authors", "add", "double--hyphen", "--name", "X"], "authors.handle_invalid"],
    [["authors", "add", "jane-doe", "--name", "X", "--email", "nope"], "authors.email_invalid"],
    [["authors", "add", "jane-doe"], "authors.name_missing"],
    [["authors", "add", "--name", "X"], "authors.handle_missing"],
  ]) {
    const run = await cliRun(workspace, args, wire);
    assert.equal(run.exitCode, 2, `${args.join(" ")}: ${run.stderr}`);
    assert.equal(run.result.error.code, code);
  }
  assert.deepEqual(wire.calls, []);

  const taken = api([
    {
      method: "POST",
      pattern: AUTHORS,
      reply: () => jsonResponse(violation("HandleTaken", "A site author with that handle already exists."), 400),
    },
  ]);
  const refused = await cliRun(workspace, ["authors", "add", "jane-doe", "--name", "Jane"], taken);
  assert.equal(refused.exitCode, 1);
  assert.equal(refused.result.error.code, "authors.handle_taken");
});

test("authors add succeeds again for the same author and refuses a different name for a taken handle", async (site) => {
  const workspace = await fixture(site);
  const taken = (listing) =>
    api([
      authorsRoute(listing),
      {
        method: "POST",
        pattern: AUTHORS,
        reply: () => jsonResponse(violation("HandleTaken", "A site author with that handle already exists."), 400),
      },
    ]);

  const repeated = await cliRun(workspace, ["authors", "add", "jane-doe", "--name", "Jane Doe"], taken({
    authors: [JANE],
    members: [OWNER_MEMBER],
  }));
  assert.equal(repeated.exitCode, 0, repeated.stderr);
  assert.equal(repeated.result.existing, true);
  assert.equal(repeated.result.author.handle, "jane-doe");
  assert.equal(repeated.result.authorsFile, "authors.json");

  const renamed = await cliRun(workspace, ["authors", "add", "jane-doe", "--name", "Janet Doe"], taken({
    authors: [JANE],
    members: [],
  }));
  assert.equal(renamed.exitCode, 1);
  assert.equal(renamed.result.error.code, "authors.handle_taken");
  assert.match(renamed.stderr, /Jane Doe/u);

  // A taken handle the list does not show stays the site's own refusal.
  const unexplained = await cliRun(workspace, ["authors", "add", "jane-doe", "--name", "Jane Doe"], taken({
    authors: [],
    members: [],
  }));
  assert.equal(unexplained.exitCode, 1);
  assert.equal(unexplained.result.error.code, "authors.handle_taken");
});