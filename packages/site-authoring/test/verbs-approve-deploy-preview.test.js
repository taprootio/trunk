import { assertTimeAtLeast, assertTimeBetween, assertTimeCloseTo, assert, readFile, writeFile, path, test, CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS, CAPABILITY_DESIGN, runCli, CLI_VERSION, LIMITS, failureResult, approve, deploy, parseServedStagingRelease, readServedStagingRelease, VERB_HANDLERS, mediaUpload, previewPage, previewRevoke, deploymentsShow, stagingReview, status, themePush, SITE_ID, TOKEN, ABOUT_PAGE_ID, STORY_PAGE_ID, NEW_PAGE_ID, IMAGE_ID, DEPLOYMENT_ID, STAGING_DEPLOYMENT_ID, SNAPSHOT_ID, PREVIEW_CAPTURED_AT, PREVIEW_EXPIRES_AT, HANDOFF_EXPIRES_AT, DRAFT_REVISION, STAGING_HOST, HANDOFF_TOKEN, HANDOFF_URL, png, fixture, workspacePath, readWorkspaceJson, readWorkspaceText, jsonResponse, violation, api, clock, invoke, pageSummary, PAGES_LIST, PUBLISH_DRAFTS, REDIRECT_MAP, REDIRECT_REVISION, emptyRedirectMap, PRESENTATION, READINESS, DEPLOY_REVIEW, STAGING_MINT, STAGING_HANDOFF_URL, DEPLOY, RESET_STAGING, DEPLOYMENTS, STAGING_PREVIEW_STATUS, STAGING_PREVIEW_ROOT, REQUEST_UPLOAD, PREVIEW_CREATE, PREVIEW_STATUS, PREVIEW_MINT, TOKEN_EXCHANGE, manifestFixture, themeWorkspace, presentationReply, presentationSaveReply, OLD_RELEASE, NEW_RELEASE, deploymentRecord, deployRoutes, stagingDeploy, contentsRoute, STAGE_AGAIN_SENTENCE, UPDATE_REFUSAL_SENTENCE, STALE_STAGE_SENTENCE, promotionRefusal, previewRecord, previewRoutes, BATCH_PAGES, batchPreviewRoutes, batchWorkspace, previewCallKinds, stagingReviewStatus, stagingMintRoute, cliRun, signIn, exchangeReporting } from "../test-support/verbs-harness.js";


test("approve narrows to the page paths it was given", async (testContext) => {
  const workspaceFiles = {
    ".taproot-site-manifest.json": manifestFixture([
      { pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md" },
      { pageId: STORY_PAGE_ID, path: "news/story", title: "Story", file: "pages/news/story.md" },
    ]),
  };
  const routes = [
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: {
        pages: [
          pageSummary({ pageId: ABOUT_PAGE_ID, path: "about", status: "PAGE_STATUS_DRAFT", hasDraft: true }),
          pageSummary({ pageId: STORY_PAGE_ID, path: "news/story", status: "PAGE_STATUS_DRAFT", hasDraft: true }),
        ],
        nextPageToken: "",
      },
    },
    {
      method: "POST",
      pattern: PUBLISH_DRAFTS,
      reply: (call) => ({
        pages: call.body.pageIds.map((pageId) => pageSummary({ pageId, status: "PAGE_STATUS_APPROVED" })),
      }),
    },
  ];

  await testContext.test("a named draft is staged and the others are left alone", async (site) => {
    const workspace = await fixture(site, workspaceFiles);
    const wire = api(routes);
    // Written the way a person types it — a leading slash and a trailing one —
    // because that is the same page path.
    const { invocation } = invoke(workspace, wire, { verb: "approve", pagePaths: ["/news/story/"] });
    const result = await approve(invocation);
    assert.deepEqual(wire.matching("POST", PUBLISH_DRAFTS)[0].body, { pageIds: [STORY_PAGE_ID] });
    assert.equal(result.approved.total, 1);
    const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
    assert.equal(manifest.pages.find((entry) => entry.pageId === STORY_PAGE_ID).status, "PAGE_STATUS_APPROVED");
    assert.equal(manifest.pages.find((entry) => entry.pageId === ABOUT_PAGE_ID).status, undefined);
  });

  await testContext.test("the documented '/' spelling narrows to the homepage draft", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([
        { pageId: ABOUT_PAGE_ID, path: "", title: "Home", file: "pages/index.md" },
        { pageId: STORY_PAGE_ID, path: "news/story", title: "Story", file: "pages/news/story.md" },
      ]),
    });
    const wire = api([
      {
        method: "GET",
        pattern: PAGES_LIST,
        reply: {
          pages: [
            pageSummary({ pageId: ABOUT_PAGE_ID, path: "", status: "PAGE_STATUS_DRAFT", hasDraft: true }),
            pageSummary({ pageId: STORY_PAGE_ID, path: "news/story", status: "PAGE_STATUS_DRAFT", hasDraft: true }),
          ],
          nextPageToken: "",
        },
      },
      routes[1],
    ]);
    const { invocation } = invoke(workspace, wire, { verb: "approve", pagePaths: ["/"] });
    const result = await approve(invocation);
    assert.deepEqual(wire.matching("POST", PUBLISH_DRAFTS)[0].body, { pageIds: [ABOUT_PAGE_ID] });
    assert.equal(result.approved.total, 1);
  });

  await testContext.test("an already-approved page is skipped and the rest of the batch is approved (TR01192)", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([
        { pageId: ABOUT_PAGE_ID, path: "", title: "Home", file: "pages/index.md" },
        { pageId: STORY_PAGE_ID, path: "news/story", title: "Story", file: "pages/news/story.md" },
      ]),
    });
    const wire = api([
      {
        method: "GET",
        pattern: PAGES_LIST,
        reply: {
          pages: [
            pageSummary({ pageId: ABOUT_PAGE_ID, path: "", status: "PAGE_STATUS_DRAFT", hasDraft: true }),
            pageSummary({ pageId: STORY_PAGE_ID, path: "news/story", status: "PAGE_STATUS_APPROVED", hasDraft: false }),
          ],
          nextPageToken: "",
        },
      },
      {
        method: "POST",
        pattern: PUBLISH_DRAFTS,
        reply: (call) => ({
          pages: call.body.pageIds.map((pageId) => pageSummary({ pageId, path: "", status: "PAGE_STATUS_APPROVED" })),
        }),
      },
    ]);
    const { invocation, progress } = invoke(workspace, wire, { verb: "approve", pagePaths: ["news/story", "/"] });
    const result = await approve(invocation);
    assert.deepEqual(wire.matching("POST", PUBLISH_DRAFTS)[0].body, { pageIds: [ABOUT_PAGE_ID] });
    assert.equal(result.approved.total, 1);
    // The home page is spelled '/' in results, as plan spells it.
    assert.equal(result.approved.items[0].path, "/");
    assert.deepEqual(result.skipped, {
      total: 1,
      items: [{ pageId: STORY_PAGE_ID, path: "news/story", status: "PAGE_STATUS_APPROVED", reason: "already_approved" }],
    });
    assert.ok(progress.some((line) => line.includes("news/story has no pending draft (already approved)")));
  });

  await testContext.test("a path-scoped approve sends the author to the Deployments page before a bare deploy (TR01485)", async (site) => {
    const guidance = /^check the selected pages, settings groups and navigation on the site's Deployments page, then run deploy --staging only when that whole default selection is wanted/u;
    const workspace = await fixture(site, workspaceFiles);

    // Success: the named draft is approved, and the next step is the check, not a bare deploy.
    const approvedWire = api(routes);
    const approved = invoke(workspace, approvedWire, { verb: "approve", pagePaths: ["/news/story/"] });
    const result = await approve(approved.invocation);
    assert.match(result.nextStep, guidance);
    assert.ok(approved.progress.some((line) => line.includes(result.nextStep)), approved.progress.join("\n"));

    // Already approved: nothing to send, and the same guidance, since the page may still be waiting to be staged.
    const settledWire = api([
      {
        method: "GET",
        pattern: PAGES_LIST,
        reply: {
          pages: [pageSummary({ pageId: STORY_PAGE_ID, path: "news/story", status: "PAGE_STATUS_APPROVED", hasDraft: false })],
          nextPageToken: "",
        },
      },
    ]);
    const settled = invoke(workspace, settledWire, { verb: "approve", pagePaths: ["news/story"] });
    const none = await approve(settled.invocation);
    assert.equal(none.approved.total, 0);
    assert.match(none.nextStep, guidance);
    assert.ok(settled.progress.some((line) => line.includes(none.nextStep)), settled.progress.join("\n"));
  });

  await testContext.test("an untracked path still refuses the batch, naming every one (TR01192)", async (site) => {
    const workspace = await fixture(site, workspaceFiles);
    const wire = api(routes);
    const { invocation } = invoke(workspace, wire, { verb: "approve", pagePaths: ["zeta", "alpha"] });
    await assert.rejects(
      approve(invocation),
      (error) => error?.code === "approve.page_not_found" && error?.field === "alpha"
        && error.message.includes("'alpha', 'zeta'") && error.alternatives.join() === "alpha,zeta",
    );
    assert.equal(wire.matching("POST", PUBLISH_DRAFTS).length, 0);
  });

  await testContext.test("a long batch of unknown paths is listed on progress and in alternatives (TR01192)", async (site) => {
    const workspace = await fixture(site, workspaceFiles);
    const wire = api(routes);
    const paths = Array.from({ length: 120 }, (_, index) => `missing/${"x".repeat(40)}-${String(index).padStart(3, "0")}`);
    const { invocation, progress } = invoke(workspace, wire, { verb: "approve", pagePaths: paths });
    await assert.rejects(approve(invocation), (error) => {
      assert.equal(error.code, "approve.page_not_found");
      assert.match(error.message, /^120 requested path\(s\)/u);
      assert.equal(error.alternatives.length, 100);
      return true;
    });
    for (const value of paths) assert.ok(progress.some((line) => line.includes(`'${value}'`)), value);
    assert.equal(wire.matching("POST", PUBLISH_DRAFTS).length, 0);
  });

  await testContext.test("a path with no approvable draft is named rather than ignored", async (site) => {
    const workspace = await fixture(site, workspaceFiles);
    const wire = api(routes);
    const { invocation } = invoke(workspace, wire, { verb: "approve", pagePaths: ["nowhere"] });
    await assert.rejects(
      approve(invocation),
      (error) => error?.code === "approve.page_not_found" && error?.field === "nowhere",
    );
    assert.equal(wire.matching("POST", PUBLISH_DRAFTS).length, 0);
  });

  await testContext.test("the '/' spelling with no homepage draft keeps its field in the contract", async (site) => {
    // The empty normalized root path would be dropped as falsy by the result
    // emitters, so the error names the documented spelling instead.
    const workspace = await fixture(site, workspaceFiles);
    const wire = api(routes);
    const { invocation } = invoke(workspace, wire, { verb: "approve", pagePaths: ["/"] });
    await assert.rejects(
      approve(invocation),
      (error) => error?.code === "approve.page_not_found" && error?.field === "/",
    );
    assert.equal(wire.matching("POST", PUBLISH_DRAFTS).length, 0);
  });

  // A path this CLI cannot use must never be dropped: the selection would
  // narrow — here, to nothing — and the verb would exit 0 reporting the work
  // done, telling an agent that asked to stage a page that it had been staged.
  await testContext.test("an unusable path is refused by name, not silently dropped", async (testContext_) => {
    for (const pagePath of ["a/../b", "a//b", "back\\slash", "x".repeat(513)]) {
      await testContext_.test(JSON.stringify(pagePath.slice(0, 24)), async (site) => {
        const workspace = await fixture(site, workspaceFiles);
        const wire = api(routes);
        const { invocation } = invoke(workspace, wire, { verb: "approve", pagePaths: [pagePath] });
        await assert.rejects(
          approve(invocation),
          (error) =>
            error?.code === "approve.page_path_invalid"
            && error?.field === pagePath
            && error?.exitCode === 2,
        );
        assert.equal(wire.calls.length, 0);
      });
    }
  });
});

test("approve succeeds without calling publish_drafts when nothing carries a draft", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api([
    { method: "GET", pattern: PAGES_LIST, reply: { pages: [pageSummary({ hasDraft: false })], nextPageToken: "" } },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "approve" });
  const result = await approve(invocation);
  assert.equal(result.approved.total, 0);
  assert.equal(wire.matching("POST", PUBLISH_DRAFTS).length, 0);
});

test("deploy --staging checks readiness, sends the candidate, and polls to completion", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({ statuses: ["DEPLOYMENT_STATUS_GENERATING", "DEPLOYMENT_STATUS_COMPLETED"], pagesGenerated: 7 }));
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", handoff: true });
  const result = await deploy(invocation);
  // TR01420: the rendered count is its own field, apart from the authored pageCount.
  assert.equal(result.deployment.pagesGenerated, 7);
  assert.equal(result.deployment.pageCount, 1);

  const readiness = wire.matching("POST", READINESS)[0];
  assert.deepEqual((readiness.body.stagedPageIds ?? []), [ABOUT_PAGE_ID]);
  assert.deepEqual((readiness.body.selectedSettingsTypes ?? []), ["SETTING_TYPE_SITE_HEADER"]);
  assert.equal(readiness.body.includeNavigation, true);

  const sent = wire.matching("POST", DEPLOY)[0];
  assert.deepEqual(sent.body, {
    siteId: SITE_ID,
    environment: "DEPLOYMENT_ENVIRONMENT_STAGING",
    stagedPageIds: [ABOUT_PAGE_ID],
    selectedSettingsTypes: ["SETTING_TYPE_SITE_HEADER"],
    includeNavigation: true,
  });
  assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
  assert.equal(result.environment, "DEPLOYMENT_ENVIRONMENT_STAGING");
  assert.equal(result.nextStep, "deploy --production");
  assert.equal(result.stagingPreview.url, STAGING_HANDOFF_URL);
  assert.equal(result.routeCheck, "resolved");
  assert.equal(result.redirects.verified, true);
  // The served-release read before the deploy, the redirect check, and the handoff.
  assert.equal(wire.matching("POST", STAGING_MINT).length, 3);
  assert.ok(progress.some((line) => line.includes("DEPLOYMENT_STATUS_GENERATING")));
  assert.ok(progress.every((line) => !line.includes(HANDOFF_TOKEN)));
  const stagingProbe = wire.matching("GET", STAGING_PREVIEW_ROOT)[0];
  assert.equal(stagingProbe.headers.authorization, undefined);

  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.deployments.staging.id, DEPLOYMENT_ID);
  assert.equal(manifest.deployments.staging.status, "DEPLOYMENT_STATUS_COMPLETED");
});

test("deploy --staging guides a Standard site with an unverified domain to restage before publishing", async (site) => {
  const { result } = await stagingDeploy(site, { readiness: { productionDomainVerified: false } });

  assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
  assert.equal(result.redirects.verified, true);
  assert.match(result.nextStep, /connect and verify a custom domain, then run deploy --staging again before publishing/u);
});

test("deploy --staging reports served only once a different release answers twice in a row", async (site) => {
  // The first read is the release served before the deploy. A new release seen once and then
  // the old one again is a second cached copy of the route, not a finished switch.
  const { result, progress, servedReads } = await stagingDeploy(site, {
    servedReleases: [OLD_RELEASE, OLD_RELEASE, NEW_RELEASE, OLD_RELEASE, NEW_RELEASE, NEW_RELEASE],
  });

  assert.equal(result.stagingServed.state, "served");
  assertTimeCloseTo(result.stagingServed.ceilingSeconds, 120, "seconds");
  assert.equal(servedReads().length, 6);
  assertTimeCloseTo(result.stagingServed.servedAfterSeconds, 12, "seconds");
  assert.ok(progress.some((line) => line.includes("Staging serves the new release")));
  assert.ok(!progress.some((line) => line.startsWith("Warning: The CLI could not confirm")));
  assert.equal(result.nextStep, "deploy --production");
});

test("deploy --staging on a first deployment to a host with no route yet waits for the first release", async (site) => {
  // A derived address mints a handoff before any deployment, but the Worker has no route to consume it.
  const { result, progress } = await stagingDeploy(site, {
    previousCompletedAt: null,
    gateFailures: 1,
    servedReleases: [NEW_RELEASE],
  });

  assert.equal(result.stagingServed.state, "served");
  assert.ok(!progress.some((line) => line.startsWith("Warning: The CLI could not confirm")));
});

test("deploy --staging reads the previous deployment's age against the propagation ceiling", async (site) => {
  const clockStart = 1_700_000_000_000;
  for (
    const [name, offsetMilliseconds, expected] of [
      ["just inside the ceiling", -(LIMITS.stagingPropagationCeilingSeconds * 1000 - 1000), "unverified"],
      ["just outside the ceiling", -(LIMITS.stagingPropagationCeilingSeconds * 1000 + 1000), "served"],
      ["ahead of this machine's clock", 30_000, "unverified"],
    ]
  ) {
    const { result } = await stagingDeploy(site, {
      previousCompletedAt: new Date(clockStart + offsetMilliseconds).toISOString(),
      servedReleases: [OLD_RELEASE, OLD_RELEASE, NEW_RELEASE],
    });
    assert.equal(result.stagingServed.state, expected, name);
  }
});

test("deploy --staging judges the previous deployment's age before it reads what staging serves", async (site) => {
  // Judged after the read, a deployment that settles in between would qualify a stale read.
  const { wire, servedReads } = await stagingDeploy(site, { servedReleases: [OLD_RELEASE, NEW_RELEASE] });

  const listed = wire.calls.findIndex((call) => DEPLOYMENTS.test(call.pathname) && call.query.get("pageSize") === "5");
  const read = wire.calls.indexOf(servedReads()[0]);
  assert.ok(listed >= 0 && read > listed, `listed ${listed}, read ${read}`);
});

test("deploy --staging cannot attribute a change while another staging deployment is under way", async (site) => {
  const { result } = await stagingDeploy(site, {
    pendingStagingDeployment: true,
    servedReleases: [OLD_RELEASE, OLD_RELEASE, NEW_RELEASE],
  });

  assert.equal(result.stagingServed.state, "unverified");
});

test("deploy --staging does not claim a release another terminal's deployment may have moved the edge to", async (site) => {
  // B completes after the baseline listing and before this request is sent; the edge then shows B's release.
  const { result } = await stagingDeploy(site, {
    interveningStagingDeployment: true,
    servedReleases: [OLD_RELEASE, OLD_RELEASE, NEW_RELEASE],
  });

  assert.equal(result.stagingServed.state, "unverified");
  assert.match(result.stagingServed.message, /Another staging deployment ran around this one/u);
});

test("deploy --staging cannot confirm anything when the previous deployment's age cannot be read", async (site) => {
  const { result } = await stagingDeploy(site, {
    previousCompletedAt: "not a time",
    servedReleases: [OLD_RELEASE, NEW_RELEASE],
  });

  assert.equal(result.stagingServed.state, "unverified");
});

test("deploy --staging ends a wait whose handoff mint outlasts the wait's budget", async (site) => {
  // The mint after the deploy burns longer than the whole budget. Were the budget not passed to it,
  // the mint would succeed and the wait would go on to read a page and report the previous release.
  const { result } = await stagingDeploy(site, {
    servedReleases: [OLD_RELEASE],
    burnOnMint: (number, timing) => {
      if (number === 2) timing.advance(LIMITS.stagingServedMilliseconds + 20_000);
    },
  });

  assert.equal(result.stagingServed.state, "unverified");
});

test("a staged page's stamp is found across body chunks, and a stamp past the read bound is not", async () => {
  const stamp = `<details data-review-identity="${JSON.stringify(["staging", NEW_RELEASE]).replaceAll("\"", "&quot;")}">`;
  const chunked = (text, size) =>
    new Response(
      new ReadableStream({
        start(controller) {
          for (let index = 0; index < text.length; index += size) {
            controller.enqueue(new TextEncoder().encode(text.slice(index, index + size)));
          }
          controller.close();
        },
      }),
    );

  assert.equal(await readServedStagingRelease(chunked(`<body>${stamp}</body>`, 7)), NEW_RELEASE);
  assert.equal(await readServedStagingRelease(chunked(`${"x".repeat(200)}${stamp}`, 50), 100), null);
});

test("deploy --staging cannot attribute a change when the previous staging deployment completed moments ago", async (site) => {
  // The edge may still be moving to the previous release, so a change from what it served before is not this deploy's.
  const { result, progress, servedReads } = await stagingDeploy(site, {
    previousCompletedAt: new Date(1_700_000_000_000 - 30_000).toISOString(),
    servedReleases: [OLD_RELEASE, NEW_RELEASE],
  });

  assert.equal(result.stagingServed.state, "unverified");
  assert.equal(servedReads().length, 1);
  assert.ok(progress.some((line) => line.includes("completed moments ago")));
});

test("deploy --staging does not claim a release was served when a request joined a deployment already under way", async (site) => {
  const { result } = await stagingDeploy(site, {
    servedReleases: [OLD_RELEASE, NEW_RELEASE],
    deployReply: (call) => ({
      deployment: deploymentRecord({ environment: call.body.environment, status: undefined }),
      outcome: "DEPLOYMENT_REQUEST_OUTCOME_COALESCED",
    }),
  });

  assert.equal(result.stagingServed.state, "unverified");
  assert.match(result.stagingServed.message, /already under way/u);
});

test("deploy --staging says unverified, not propagating, when the new release answered once and later reads failed", async (site) => {
  // "Still the previous release" needs the last read to say so; an earlier read of another release does not.
  const { result, progress } = await stagingDeploy(site, { servedReleases: [OLD_RELEASE, NEW_RELEASE, null] });

  assert.equal(result.stagingServed.state, "unverified");
  assertTimeAtLeast(result.stagingServed.waitedSeconds, 180, "seconds");
  assert.ok(!progress.some((line) => line.includes("still serving the previous release")));
});

test("deploy --staging says unverified, not propagating, when no staged page is ever read", async (site) => {
  // A page without the review notice (no home page, an odd body) never names a release, whatever the edge serves.
  const { result, progress } = await stagingDeploy(site, { servedReleases: [OLD_RELEASE, null] });

  assert.equal(result.stagingServed.state, "unverified");
  assert.ok(!progress.some((line) => line.includes("still serving the previous release")));
});

test("deploy --staging cannot compare against a baseline it could not read on a site that has served a release", async (site) => {
  // A transient unstamped answer before the deploy must not make the old release look new afterwards.
  const { result } = await stagingDeploy(site, { servedReleases: [null, OLD_RELEASE, OLD_RELEASE] });

  assert.equal(result.stagingServed.state, "unverified");
});

test("deploy --staging holds the wait to its bound when handoffs keep failing", async (site) => {
  const { result, elapsed } = await stagingDeploy(site, {
    previousCompletedAt: null,
    servedReleases: [OLD_RELEASE],
    mintRefusals: 1000,
  });

  // The first deployment has no host, so every read is "nothing served yet" and none ever names a release.
  assert.equal(result.stagingServed.state, "unverified");
  assertTimeBetween(elapsed, 180_000, 190_000);
});

test("deploy --staging stops waiting at a bound and says staging still serves the previous release", async (site) => {
  const { result, progress, elapsed, servedReads } = await stagingDeploy(site, { servedReleases: [OLD_RELEASE] });

  assert.equal(result.stagingServed.state, "propagating");
  assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
  assert.ok(progress.some((line) => line.startsWith("Warning: Staging was still serving the previous release")));
  // One read before the deploy, then a read every three seconds inside a 180-second budget.
  assert.ok(servedReads().length <= 1 + Math.ceil(180_000 / 3_000) + 2, `reads: ${servedReads().length}`);
  assertTimeBetween(elapsed, 180_000, 190_000);
});

test("deploy --staging on a first deployment accepts the first release the new host serves", async (site) => {
  // No staging host exists to mint a handoff for before the first deploy, so nothing was served.
  const { result, wire } = await stagingDeploy(site, {
    previousCompletedAt: null,
    mintRefusals: 1,
    servedReleases: [null, NEW_RELEASE],
  });

  assert.equal(result.stagingServed.state, "served");
  // The refused read before the deploy, the wait's own handoff, and the redirect check's. A review
  // handoff would be a fourth, but deploy mints it only with --handoff (TR01233).
  assert.equal(wire.matching("POST", STAGING_MINT).length, 3);
  assert.equal(result.stagingPreview.url, "");
});

test("deploy --staging cannot confirm the release when the host cannot be read, and gives the ceiling", async (site) => {
  // The default double answers every staging read with a redirect, as a gate that refuses the cookie does.
  const { result, progress, servedReads } = await stagingDeploy(site, {});

  assert.equal(result.stagingServed.state, "unverified");
  assertTimeCloseTo(result.stagingServed.ceilingSeconds, 120, "seconds");
  assert.match(result.stagingServed.expectedBy, /^\d{4}-\d\d-\d\dT/u);
  assert.equal(servedReads().length, 1);
  assert.ok(
    progress.some((line) => line.startsWith("Warning: The CLI could not confirm that staging serves the new release")),
  );
});

test("a staged page names the release it was served from, and nothing else counts", () => {
  const stamp = (identity) => `<details data-review-identity="${identity}">`;
  const escape = (value) => JSON.stringify(value).replaceAll("\"", "&quot;");
  assert.equal(parseServedStagingRelease(stamp(escape(["staging", NEW_RELEASE]))), NEW_RELEASE);
  assert.equal(parseServedStagingRelease("<body>no stamp</body>"), null);
  assert.equal(parseServedStagingRelease(stamp(escape(["production", NEW_RELEASE]))), null);
  assert.equal(parseServedStagingRelease(stamp(escape(["staging", "not-a-release"]))), null);
  assert.equal(parseServedStagingRelease(stamp("{broken")), null);
});

test("deploy --staging plans the candidate in pages before it sends anything (TR01201)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({
    readiness: {
      plannedPageCount: 74,
      pagesGeneratedLimit: 1000,
      pagesGeneratedRemaining: 940,
      pagesGeneratedPeriodEnd: "2026-11-01T00:00:00Z",
    },
  }));
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  const result = await deploy(invocation);

  assert.equal(wire.matching("POST", READINESS)[0].body.includePageEstimate, true);
  assert.ok(progress.includes(
    "This will generate 74 pages · 940 of 1,000 left this period (resets 2026-11-01T00:00:00.000Z)",
  ));
  assert.deepEqual(result.readiness.pageEstimate, {
    plannedPageCount: 74,
    pagesGeneratedLimit: 1000,
    pagesGeneratedRemaining: 940,
    periodEnd: "2026-11-01T00:00:00.000Z",
    exceedsAllowance: false,
  });
  assert.equal(wire.matching("POST", DEPLOY).length, 1);
  // The number shown is the number the server must not exceed.
  assert.equal(wire.matching("POST", DEPLOY)[0].body.expectedPageCount, 74);
});

test("deploy --staging tells the user to confirm again when the plan grew after the estimate", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({
    readiness: { plannedPageCount: 74 },
    deployReply: () =>
      jsonResponse(
        violation("ExpectedPageCount", "This publish now generates 80 pages, more than the 74 you were shown."),
        400,
      ),
  }));
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  await assert.rejects(deploy(invocation), (error) => {
    assert.equal(error.code, "deploy.page_estimate_changed");
    assert.match(error.message, /now generates 80 pages, more than the 74 you were shown/u);
    assert.match(error.message, /Nothing was staged; run the command again/u);
    return true;
  });
});

test("deploy --staging shows Taproot's reason when it cannot stage a page (TR01430)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const reason = "Taproot no longer generates the page 'Coding notes' at /articles (ID 01a22807-10d3-4de3-9601-de09b7534c2e), "
    + "because no page in this release is listed on it.";
  const wire = api(deployRoutes({
    readiness: { plannedPageCount: 22 },
    deployReply: () => jsonResponse(violation("StagedPageIds", reason), 400),
  }));
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  await assert.rejects(deploy(invocation), (error) => {
    assert.equal(error.code, "deploy.page_not_stageable");
    assert.equal(error.field, "StagedPageIds");
    assert.match(error.message, /at \/articles \(ID 01a22807-10d3-4de3-9601-de09b7534c2e\)/u);
    return true;
  });
});

test("deploy --staging reports one page in the singular and an unlimited license without a limit", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({ readiness: { plannedPageCount: 1 } }));
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  const result = await deploy(invocation);

  assert.ok(progress.includes("This will generate 1 page"));
  assert.equal(result.readiness.pageEstimate.pagesGeneratedLimit, null);
  assert.equal(result.readiness.pageEstimate.periodEnd, null);
});

test("deploy --staging retries a staging that used the last pages, because the server reports no new charge", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({
    readiness: { plannedPageCount: 5, pagesGeneratedLimit: 5, pagesGeneratedRemaining: 0 },
  }));
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  await deploy(invocation);

  assert.equal(wire.matching("POST", DEPLOY).length, 1);
  assert.equal(wire.matching("POST", DEPLOY)[0].body.expectedPageCount, 5);
});

test("deploy --staging sends no expected page count when the server could not plan the candidate", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes());
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  await deploy(invocation);

  assert.ok(progress.every((line) => !line.includes("This will generate")));
  assert.equal(wire.matching("POST", DEPLOY)[0].body.expectedPageCount, undefined);
});

test("deploy --staging stops before sending when the planned pages do not fit, naming the pages", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({
    readiness: {
      plannedPageCount: 74,
      pagesGeneratedLimit: 1000,
      pagesGeneratedRemaining: 40,
      pagesGeneratedPeriodEnd: "2026-11-01T00:00:00Z",
      plannedPagesExceedAllowance: true,
    },
  }));
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  await assert.rejects(deploy(invocation), (error) => {
    assert.equal(error.code, "deploy.page_allowance_exceeded");
    assert.match(
      error.message,
      /generates 74 pages but the site has 40 left for this billing period \(it resets 2026-11-01T00:00:00\.000Z\)/u,
    );
    assert.doesNotMatch(error.message, /deployment/u);
    return true;
  });
  assert.equal(wire.matching("POST", DEPLOY).length, 0);
});

test("deploy --production neither asks for nor shows a page estimate, because a promotion generates nothing", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({ readiness: { plannedPageCount: 74, pagesGeneratedLimit: 1, pagesGeneratedRemaining: 0 } }));
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "deploy",
    deployTarget: "production",
    stagingDeploymentId: DEPLOYMENT_ID,
  });

  const result = await deploy(invocation);
  assert.equal(result.contents.available, false);
  assert.equal(result.contents.retry, "taproot-site deployments show " + result.deployment.id);

  assert.equal(wire.matching("POST", READINESS)[0].body.includePageEstimate, undefined);
  assert.ok(progress.every((line) => !line.includes("This will generate")));
});

test("deploy --staging reports no review URL unless --handoff is passed (TR01233)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({ servedReleases: [OLD_RELEASE, OLD_RELEASE, NEW_RELEASE, NEW_RELEASE] }));
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  const result = await deploy(invocation);

  assert.equal(result.routeCheck, "resolved");
  // Not minting a review handoff does not skip the wait for the served release (TR01236).
  assert.equal(result.stagingServed.state, "served");
  assert.equal(result.nextStep, "deploy --production");
  assert.equal(result.stagingPreview.url, "");
  assert.equal(result.stagingPreview.stagingUrl, `https://${STAGING_HOST}/`);
  assert.equal(result.stagingPreview.reason, "staging.handoff_not_requested");
  assert.match(result.stagingPreview.recovery, /taproot-site staging review/u);
  assert.equal(result.stagingPreview.handoffExpiresAt, undefined);
  // Three mints, none of them a review handoff: the read before the deploy, the wait's own, and the
  // redirect check's, each consumed by the CLI.
  assert.equal(wire.matching("POST", STAGING_MINT).length, 3);
  assert.ok(!JSON.stringify(result).includes(HANDOFF_TOKEN));
  assert.ok(progress.every((line) => !line.includes(HANDOFF_TOKEN)));
  assert.ok(progress.some((line) => line.includes("taproot-site staging review")));
});

test("deploy --staging on a managed Docs site mints no handoff by default and points at staging review (TR01233)", async (site) => {
  const workspace = await fixture(site, {}, { config: { authoringSurface: "docs-presentation" } });
  const wire = api([
    {
      method: "GET",
      pattern: DEPLOY_REVIEW,
      reply: {
        stagedPages: [],
        settingsChanges: [{ settingsType: "SETTING_TYPE_TAPROOT_STYLES", changes: [{ path: "lightTheme" }] }],
        navigationChanged: false,
      },
    },
    ...deployRoutes(),
  ]);
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "deploy",
    deployTarget: "staging",
    surface: "docs-presentation",
  });
  const result = await deploy(invocation);

  assert.equal(result.stagingPreview.url, "");
  assert.equal(result.stagingPreview.reason, "staging.handoff_not_requested");
  assert.equal(result.nextStep, "staging review");
  assert.equal(wire.matching("POST", STAGING_MINT).length, 0);
  assert.ok(!JSON.stringify(result).includes(HANDOFF_TOKEN));
  assert.ok(progress.some((line) => line.includes("taproot-site staging review")));
});

test("redirects check reports no review URL unless --handoff is passed (TR01233)", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    {
      method: "GET",
      pattern: REDIRECT_MAP,
      reply: { siteId: SITE_ID, stagingDeploymentId: DEPLOYMENT_ID, outputReleaseId: NEW_RELEASE, revision: REDIRECT_REVISION, entries: [{ path: "/old", target: "/new", status: 301 }] },
    },
    ...deployRoutes({ stagingProbeResponse: new Response("Site not found", { status: 404 }) }),
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects check" });
  const result = await VERB_HANDLERS["redirects check"](invocation);

  assert.equal(result.stagingPreview.url, "");
  assert.equal(result.stagingPreview.reason, "staging.handoff_not_requested");
  assert.equal(wire.matching("POST", STAGING_MINT).length, 1);
  assert.ok(!JSON.stringify(result).includes(HANDOFF_TOKEN));
});

test("deploy --staging refuses redirect proof for a different acknowledged deployment", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api([
    {
      method: "GET",
      pattern: REDIRECT_MAP,
      reply: { ...emptyRedirectMap(), stagingDeploymentId: STAGING_DEPLOYMENT_ID, outputReleaseId: NEW_RELEASE },
    },
    ...deployRoutes(),
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  const result = await deploy(invocation);

  assert.equal(result.deployment.id, DEPLOYMENT_ID);
  assert.equal(result.redirects.verified, false);
  assert.equal(result.redirects.error.code, "staging.release_changed");
});

test("deploy --staging warns without failing when the configured host does not resolve to the site", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({
    readiness: { productionDomainVerified: false },
    stagingProbeResponse: new Response("Site not found", { status: 404 }),
  }));
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", handoff: true });

  const result = await deploy(invocation);

  assert.equal(result.ok, true);
  assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
  assert.equal(result.stagingPreview.url, STAGING_HANDOFF_URL);
  assert.equal(result.routeCheck, "unresolved");
  assert.equal(result.redirects.verified, false);
  // A check that cannot finish keeps the result's shape and says why.
  assert.deepEqual(result.redirects.items, []);
  assert.match(result.redirects.error.code, /^[a-z0-9_.]+$/u);
  assert.equal(result.nextStep, "redirects check");
  assert.equal(result.stagingPreview.routeCheck, undefined);
  assert.ok(progress.some((line) => line.startsWith("Warning: ")));
});

test("deploy --staging names a foreign check failure without echoing its text (TR01192)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({
    stagingProbeError: new TypeError("fetch failed https://evil.example/?token=secret\u202e"),
  }));
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  const result = await deploy(invocation);

  assert.equal(result.ok, true);
  assert.equal(result.routeCheck, "unresolved");
  assert.deepEqual(result.redirects.error, {
    code: "redirects.check_failed",
    message: "The redirect check could not finish (TypeError).",
  });
  assert.ok(!JSON.stringify(result).includes("token=secret"));
});

test("deploy --staging refuses an empty candidate before it reaches the API", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    {
      method: "GET",
      pattern: DEPLOY_REVIEW,
      reply: {},
    },
    // Nothing selected, and Taproot sees no other change (no edited redirect map).
    {
      method: "POST",
      pattern: READINESS,
      reply: { state: "PAGE_PUBLISHING_READINESS_STATE_READY",
        navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] }, hasCandidateChanges: false, blockers: [] },
    },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  await assert.rejects(
    deploy(invocation),
    (error) =>
      error?.code === "deploy.empty_selection"
      && error?.field === "Candidate"
      && /approve/u.test(error.message)
      && /taproot-site deploy --reset-staging/u.test(error.message)
      && error.nextStep === "taproot-site deploy --reset-staging",
  );
  assert.equal(wire.matching("POST", DEPLOY).length, 0);
});

test("deploy --staging stages an edited redirect map when nothing else is selected", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: DEPLOY_REVIEW, reply: {} },
    ...deployRoutes({ readiness: { selectedPageCount: 0, approvedPageCount: 0, hasCandidateChanges: true } })
      .filter((route) => route.pattern !== PAGES_LIST),
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  const result = await deploy(invocation);

  assert.equal(result.ok, true);
  assert.equal(wire.matching("POST", READINESS)[0].body.useExactPageSelection, true);
  assert.equal(wire.matching("POST", DEPLOY).length, 1);
  assert.deepEqual(wire.matching("POST", DEPLOY)[0].body.stagedPageIds ?? [], []);
  // Readiness here names no site-wide change, so the generic line is the fallback.
  assert.ok(progress.includes("Your site has changed since the last release. Staging publishes the change."));
});

test("deploy --staging excludes a deselected failed-media page from redirect readiness", async (site) => {
  const workspace = await fixture(site);
  const routes = deployRoutes().map((route) => route.pattern !== READINESS ? route : {
    ...route,
    reply: (call) => call.body.useExactPageSelection === true
      ? { state: "PAGE_PUBLISHING_READINESS_STATE_READY",
        navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] }, approvedPageCount: 1, selectedPageCount: 0,
        hasCandidateChanges: true, redirectsChanged: true, blockers: [] }
      : { state: "PAGE_PUBLISHING_READINESS_STATE_FAILED", hasCandidateChanges: true,
        blockers: [{ imageId: IMAGE_ID, uploadedName: "unselected.jpg",
          state: "PAGE_PUBLISHING_READINESS_STATE_FAILED", message: "Processing failed." }] },
  });
  const wire = api([
    { method: "GET", pattern: DEPLOY_REVIEW,
      reply: { stagedPages: [{ pageId: ABOUT_PAGE_ID }], settingsChanges: [], navigationChanged: false } },
    ...routes,
  ]);
  const { invocation } = invoke(workspace, wire, {
    verb: "deploy", deployTarget: "staging", stagedPageIds: [], selectedSettingsTypes: [], includeNavigation: false,
  });

  const result = await deploy(invocation);

  assert.equal(result.ok, true);
  const readiness = wire.matching("POST", READINESS)[0];
  assert.equal(readiness.body.useExactPageSelection, true);
  assert.deepEqual((readiness.body.stagedPageIds ?? []), []);
  assert.deepEqual(wire.matching("POST", DEPLOY)[0].body.stagedPageIds ?? [], []);
});

test("deploy --staging plans a large page selection exactly, not every approved page", async (site) => {
  const workspace = await fixture(site);
  const pageIds = Array.from({ length: 101 }, (_, index) =>
    `00000000-0000-4000-8000-${index.toString().padStart(12, "0")}`);
  // Approved pages the owner did not select must stay out of the estimate.
  const wire = api([
    { method: "GET", pattern: DEPLOY_REVIEW,
      reply: { stagedPages: pageIds.map(pageId => ({ pageId })), settingsChanges: [], navigationChanged: false } },
    ...deployRoutes({ readiness: { approvedPageCount: 160, selectedPageCount: 101 } }),
  ]);
  const { invocation } = invoke(workspace, wire, {
    verb: "deploy", deployTarget: "staging", stagedPageIds: pageIds, selectedSettingsTypes: [], includeNavigation: false,
  });

  const result = await deploy(invocation);

  assert.equal(result.ok, true);
  const readiness = wire.matching("POST", READINESS)[0];
  assert.deepEqual(readiness.body.stagedPageIds, pageIds);
  assert.equal(readiness.body.useExactPageSelection, false);
  assert.deepEqual(wire.matching("POST", DEPLOY)[0].body.stagedPageIds, pageIds);
});

test("deploy --staging names the site-wide changes it publishes when nothing else is selected", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "GET", pattern: DEPLOY_REVIEW, reply: {} },
    ...deployRoutes({
      readiness: { selectedPageCount: 0, approvedPageCount: 0, hasCandidateChanges: true, videosChanged: true, formsChanged: true },
    }).filter((route) => route.pattern !== PAGES_LIST),
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  const result = await deploy(invocation);

  assert.equal(result.ok, true);
  assert.ok(progress.some((line) => line === "Staging publishes what changed since the last release: a form, a video's caption or poster."));
  assert.deepEqual(
    [result.readiness.redirectsChanged, result.readiness.formsChanged, result.readiness.videosChanged],
    [false, true, true],
  );
});

for (const navigationReadiness of [
  { state: "NAVIGATION_PUBLISHING_READINESS_STATE_UNKNOWN", blockers: [] },
  { state: "NAVIGATION_PUBLISHING_READINESS_STATE_BLOCKED", blockers: [] },
  { state: "NAVIGATION_PUBLISHING_READINESS_STATE_BLOCKED", blockers: [{
    pageId: ABOUT_PAGE_ID, title: "Jelly", path: "jelly", reason: "NAVIGATION_PUBLISHING_READINESS_BLOCKER_REASON_FOLDER_NEEDS_RELEASED_CONTENT",
  }] },
]) {
  test(`deploy --staging refuses navigation independently of media: ${JSON.stringify(navigationReadiness)}`, async (site) => {
    const workspace = await fixture(site);
    const wire = api(deployRoutes({ readiness: {
      navigationReadiness,
      blockers: [{ imageId: IMAGE_ID, state: "PAGE_PUBLISHING_READINESS_STATE_WAITING", message: "Still processing." }],
    } }));
    const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
    await assert.rejects(deploy(invocation), (error) =>
      error?.code === "deploy.navigation_blocked" && error?.field === "Navigation"
      && /media blocker/u.test(error.message)
      && (navigationReadiness.blockers.length === 0 || /Jelly.*qualifying page under this path/u.test(error.message)));
    assert.equal(wire.matching("POST", DEPLOY).length, 0);
  });
}

test("deploy --staging refuses a candidate Taproot reports media blockers on", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({
    readiness: {
      state: "PAGE_PUBLISHING_READINESS_STATE_FAILED",
      blockers: [{
        imageId: IMAGE_ID,
        uploadedName: "hero.png",
        state: "PAGE_PUBLISHING_READINESS_STATE_FAILED",
        message: "Processing failed.",
      }],
    },
  }));
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  await assert.rejects(
    deploy(invocation),
    (error) => error?.code === "deploy.media_blocked" && /hero\.png/u.test(error.message),
  );
  assert.equal(wire.matching("POST", DEPLOY).length, 0);
});

test("deploy --staging explains a Hosting refusal even when the candidate is ready", async (site) => {
  const workspace = await fixture(site);
  const serverDetail = "Staging is not available here yet.";
  const wire = api(deployRoutes({
    deployReply: jsonResponse({
      code: 3,
      details: [{ field: "Hosting", description: serverDetail }],
    }, 400),
  }));
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  await assert.rejects(deploy(invocation), (error) =>
    error.code === "deploy.hosting_unavailable" && error.field === "Hosting"
    && error.message.startsWith(serverDetail) && /user-content domain configuration/u.test(error.message));
  assert.equal(wire.matching("POST", DEPLOY).length, 1);
});

test("deploy --staging names the undeployed legal map and gives the app deployment as the next step", async (site) => {
  const workspace = await fixture(site);
  const wire = api(deployRoutes({
    deployReply: jsonResponse({
      code: 3,
      details: [{ field: "LegalMapUndeployed" }],
    }, 400),
  }));
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  await assert.rejects(deploy(invocation), (error) =>
    error.code === "legal.map_undeployed" && error.field === "legalDocuments"
    && error.nextStep.includes("legal map <purpose> clear")
    && /legal document manager.*Taproot app.*Stage changes.*Site preferences.*choose Stage.*Deploy to production.*retry CLI staging/u.test(error.nextStep));
  assert.equal(wire.matching("POST", DEPLOY).length, 1);
});

test("deployments show exchanges for settings access and returns frozen revisions and removals", async (site) => {
  const workspace = await fixture(site, {});
  const { environment } = await signIn(workspace);
  const home = { revision: "home-revision", publishedVersion: 2 };
  const wire = api([exchangeReporting(), {
    ...contentsRoute, reply: { ...contentsRoute.reply, pages: [home, contentsRoute.reply.pages[1]] },
  }]);
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli({
    arguments_: ["--config", workspace.configPath, "deployments", "show", DEPLOYMENT_ID,
      "--page-size", "2", "--page-token", "previous"],
    environment,
    cwd: workspace.project,
    stdout: { write: chunk => { stdout += chunk; } },
    stderr: { write: chunk => { stderr += chunk; } },
    fetch: wire.fetch,
    handlers: { "deployments show": invocation => deploymentsShow({ ...invocation, now: clock().now }) },
  });
  assert.equal(exitCode, 0, stderr);
  assert.deepEqual(wire.matching("POST", TOKEN_EXCHANGE)[0].body.capabilities,
    [CAPABILITY_CONTENT, CAPABILITY_DESIGN, CAPABILITY_DEPLOYMENTS]);
  assert.deepEqual(JSON.parse(stdout).contents, {
    ...contentsRoute.reply,
    pages: [{ ...home, path: "", bodyRevision: null }, contentsRoute.reply.pages[1]],
  });
  assert.equal(wire.matching("GET", contentsRoute.pattern)[0].query.get("pageToken"), "previous");
});

test("deploy --production promotes a staging deployment and never carries a selection", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([], {
      deployments: { staging: { id: STAGING_DEPLOYMENT_ID, status: "DEPLOYMENT_STATUS_COMPLETED" } },
    }),
  });
  const wire = api([...deployRoutes(), contentsRoute]);
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "production" });
  const result = await deploy(invocation);

  assert.deepEqual(result.contents, contentsRoute.reply);
  const sent = wire.matching("POST", DEPLOY)[0];
  assert.deepEqual(sent.body, {
    siteId: SITE_ID,
    environment: "DEPLOYMENT_ENVIRONMENT_PRODUCTION",
    stagingDeploymentId: STAGING_DEPLOYMENT_ID,
  });
  // Production is a promotion: there is nothing to enumerate and nothing to
  // select, so the page list is never even read.
  assert.equal(wire.matching("GET", PAGES_LIST).length, 0);
  assert.equal(result.promotedStagingDeploymentId, STAGING_DEPLOYMENT_ID);
  assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
  // A promotion renders nothing, so the server sends no count and the field is null, not 0.
  assert.equal(result.deployment.pagesGenerated, null);
});

test("deploy --reset-staging restores production independently of the saved promotion candidate", async (site) => {
  for (const unchanged of [false, true]) {
    await site.test(unchanged ? "already matches" : "new reset", async (scenario) => {
      const workspace = await fixture(scenario, {
        ".taproot-site-manifest.json": manifestFixture([], { deployments: { staging: { id: STAGING_DEPLOYMENT_ID } } }),
      });
      const oldManifest = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
      const wire = api([
        { method: "POST", pattern: RESET_STAGING, reply: {
          deployment: deploymentRecord({ status: unchanged ? "DEPLOYMENT_STATUS_COMPLETED" : undefined, stagingReset: !unchanged }),
          outcome: unchanged ? "DEPLOYMENT_REQUEST_OUTCOME_UNCHANGED" : "DEPLOYMENT_REQUEST_OUTCOME_ACCEPTED",
        } },
        ...deployRoutes({ servedReleases: unchanged ? [OLD_RELEASE] : [OLD_RELEASE, NEW_RELEASE, NEW_RELEASE] }),
      ]);
      const result = await cliRun(workspace, ["deploy", "--reset-staging"], wire);
      assert.equal(result.exitCode, 0, result.stderr);
      assert.equal(result.result.resetStatus, unchanged ? "unchanged" : "reset");
      assert.equal(result.result.deployment.id, DEPLOYMENT_ID);
      assert.equal(result.result.nextStep, "staging review");
      assert.deepEqual(wire.matching("POST", RESET_STAGING).map(({ body }) => body), [{ siteId: SITE_ID }]);
      assert.equal(wire.matching("POST", READINESS).length, 0);
      assert.equal(wire.matching("POST", DEPLOY).length, 0);
      assert.equal(wire.matching("GET", REDIRECT_MAP).length, 0);
      assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), oldManifest);
    });
  }
});

test("deploy --reset-staging --handoff returns a review URL only for the acknowledged reset", async (site) => {
  for (const currentId of [DEPLOYMENT_ID, STAGING_DEPLOYMENT_ID]) {
    await site.test(currentId === DEPLOYMENT_ID ? "reset is current" : "staging moved", async (scenario) => {
      const workspace = await fixture(scenario);
      const wire = api([
        { method: "POST", pattern: RESET_STAGING, reply: {
          deployment: deploymentRecord({ stagingReset: true, status: "DEPLOYMENT_STATUS_COMPLETED" }),
          outcome: "DEPLOYMENT_REQUEST_OUTCOME_UNCHANGED",
        } },
        { method: "GET", pattern: STAGING_PREVIEW_STATUS, reply: {
          siteId: SITE_ID,
          ready: true,
          stagingUrl: `https://${STAGING_HOST}/`,
          hasStagedRelease: true,
          currentAcknowledgedStagingDeploymentId: currentId,
        } },
        ...deployRoutes(),
      ]);
      const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "reset-staging", handoff: true });
      const result = await deploy(invocation);
      assert.equal(result.stagingPreview.url, currentId === DEPLOYMENT_ID ? STAGING_HANDOFF_URL : "");
      if (currentId !== DEPLOYMENT_ID) assert.equal(result.stagingPreview.reason, "staging.release_changed");
      assert.equal(wire.matching("GET", REDIRECT_MAP).length, 0);
      const reviewMint = wire.calls.findLastIndex(({ method, pathname }) => method === "POST" && STAGING_MINT.test(pathname));
      const releaseCheck = wire.calls.findLastIndex(({ method, pathname }) => method === "GET" && STAGING_PREVIEW_STATUS.test(pathname));
      assert.ok(reviewMint >= 0 && releaseCheck > reviewMint);
    });
  }
});

test("deploy reports reset-specific refusals for only the deployment error domain", async (site) => {
  for (const [reason, expected, target, domain] of [
    ["STAGING_RESET_UNSUPPORTED", "deploy.reset_unsupported", "--reset-staging"],
    ["STAGING_RESET_NO_PRODUCTION", "deploy.reset_no_production", "--reset-staging"],
    ["STAGING_RESET_NOT_PROMOTABLE", "deploy.reset_not_promotable", "--production"],
    ["STAGING_RESET_ROLLOUT", "deploy.reset_unavailable", "--reset-staging"],
    ["STAGING_RESET_NO_PRODUCTION", "api.request_rejected", "--reset-staging", "other.taproot.io"],
  ]) {
    await site.test(expected, async (scenario) => {
      const workspace = await fixture(scenario, {
        ".taproot-site-manifest.json": manifestFixture([], { deployments: { staging: { id: STAGING_DEPLOYMENT_ID } } }),
      });
      const refusal = () => promotionRefusal("This release cannot be used for this action.", reason, domain);
      const wire = api([
        { method: "POST", pattern: RESET_STAGING, reply: refusal },
        ...deployRoutes({ deployReply: refusal }),
      ]);
      const result = await cliRun(workspace, ["deploy", target], wire);
      assert.notEqual(result.exitCode, 0);
      assert.equal(result.result.error.code, expected);
    });
  }
});

test("deploy refuses known unsupported reset surfaces and stops at reset history for promotion", async (site) => {
  for (const authoringSurface of ["docs-presentation", "none"]) {
    const unsupportedSite = await fixture(site, {}, { config: { authoringSurface } });
    const wire = api([]);
    const unsupported = await cliRun(unsupportedSite, ["deploy", "--reset-staging"], wire);
    assert.equal(unsupported.result.error.code, "deploy.reset_unsupported");
    assert.equal(wire.calls.length, 0);
  }

  const standard = await fixture(site);
  const wire = api([{ method: "GET", pattern: DEPLOYMENTS, reply: {
    deployments: [
      deploymentRecord({ stagingReset: true, status: "DEPLOYMENT_STATUS_COMPLETED" }),
      deploymentRecord({ id: STAGING_DEPLOYMENT_ID, status: "DEPLOYMENT_STATUS_COMPLETED" }),
    ],
  } }]);
  const refused = await cliRun(standard, ["deploy", "--production"], wire);
  assert.equal(refused.result.error.code, "deploy.reset_not_promotable");
  assert.equal(wire.matching("POST", DEPLOY).length, 0);
});

test("deploy --production distinguishes staged release refusals through the CLI result", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([], { deployments: { staging: { id: STAGING_DEPLOYMENT_ID } } }),
  });
  const originalManifest = await readWorkspaceText(workspace, ".taproot-site-manifest.json");
  const scenarios = [
    {
      name: "tool stage needs a fresh staging deployment",
      reason: "STAGED_RELEASE_STAGE_AGAIN",
      message: STAGE_AGAIN_SENTENCE,
      code: "deploy.stage_again",
      stageAgainReason: "staged_by_tool",
      nextStep: /taproot-site deploy --staging.*review.*taproot-site deploy --production/u,
    },
    {
      name: "automatic update is in progress",
      reason: "STAGED_RELEASE_UPDATING",
      message: UPDATE_REFUSAL_SENTENCE,
      code: "deploy.stage_updating",
      nextStep: /taproot-site status.*finished.*[Rr]eview the current acknowledged stage.*no command.*taproot-site deploy --staging.*taproot-site deploy --production/u,
    },
    {
      name: "ordinary stale target on the same field",
      message: STALE_STAGE_SENTENCE,
      code: "api.request_rejected",
    },
    {
      name: "another domain uses the same reason name",
      reason: "STAGED_RELEASE_STAGE_AGAIN",
      domain: "other.taproot.io",
      message: STALE_STAGE_SENTENCE,
      code: "api.request_rejected",
    },
  ];
  for (const scenario of scenarios) {
    await site.test(scenario.name, async () => {
      const { message, reason, domain, code, stageAgainReason, nextStep } = scenario;
      const wire = api(deployRoutes({ deployReply: () => promotionRefusal(message, reason, domain) }));
      const { exitCode, result, stderr } = await cliRun(workspace, ["deploy", "--production"], wire);
      assert.equal(exitCode, 1);
      assert.equal(result.error.code, code);
      assert.equal(result.error.field, "StagingDeploymentId");
      assert.equal(result.error.status, "grpc:3");
      assert.equal(result.error.reason, message);
      assert.equal(result.error.stageAgainReason, stageAgainReason);
      if (nextStep === undefined) {
        assert.equal(result.error.nextStep, undefined);
      } else {
        assert.match(result.error.nextStep, nextStep);
        assert.match(stderr, nextStep);
      }
      assert.ok(stderr.includes(message));
      assert.deepEqual(wire.matching("POST", DEPLOY).map(({ body }) => body.stagingDeploymentId), [STAGING_DEPLOYMENT_ID]);
      assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), originalManifest);
    });
  }
});

test("deploy --production keeps a saved stage selected until a reviewed current ID is passed explicitly", async (site) => {
  for (const [name, currentId] of [["updated stage", OLD_RELEASE], ["unrelated stage", NEW_RELEASE]]) {
    await site.test(name, async (scenario) => {
      const workspace = await fixture(scenario, {
        ".taproot-site-manifest.json": manifestFixture([], { deployments: { staging: { id: STAGING_DEPLOYMENT_ID } } }),
      });
      const wire = api([
        {
          method: "GET",
          pattern: STAGING_PREVIEW_STATUS,
          reply: { siteId: SITE_ID, hasStagedRelease: true, currentAcknowledgedStagingDeploymentId: currentId, suggestAuthoringPromotionRetry: true },
        },
        ...deployRoutes({
          deployReply: ({ body }) => body.stagingDeploymentId === currentId
            ? { deployment: deploymentRecord({ environment: body.environment, status: "DEPLOYMENT_STATUS_QUEUED" }) }
            : promotionRefusal(STALE_STAGE_SENTENCE),
        }),
      ]);

      const stale = await cliRun(workspace, ["deploy", "--production"], wire);
      assert.equal(stale.exitCode, 1);
      assert.equal(stale.result.error.code, "api.request_rejected");

      const current = await cliRun(workspace, ["status"], wire);
      assert.equal(current.exitCode, 0);
      assert.equal(current.result.stagingHosting.currentAcknowledgedStagingDeploymentId, currentId);
      assert.match(current.stderr, /Current acknowledged stage/u);
      const command = current.result.stagingHosting.productionRetryCommand;
      assert.equal(command, `taproot-site deploy --production --staging-deployment-id ${currentId}`);
      assert.ok(current.stderr.includes(`After reviewing the current acknowledged stage, you can promote it with '${command}'`));

      const explicit = await cliRun(workspace, command.split(" ").slice(1), wire);
      assert.equal(explicit.exitCode, 0);
      assert.equal(explicit.result.promotedStagingDeploymentId, currentId);
      assert.deepEqual(wire.matching("POST", DEPLOY).map(({ body }) => body.stagingDeploymentId), [
        STAGING_DEPLOYMENT_ID,
        currentId,
      ]);
      const saved = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
      assert.equal(saved.deployments.staging.id, STAGING_DEPLOYMENT_ID);
    });
  }
});

test("deploy --production refuses an explicit selection alongside the promotion", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([], {
      deployments: { staging: { id: STAGING_DEPLOYMENT_ID } },
    }),
  });
  for (
    const selection of [
      { stagedPageIds: [ABOUT_PAGE_ID] },
      { selectedSettingsTypes: ["SETTING_TYPE_SITE_HEADER"] },
      { includeNavigation: true },
    ]
  ) {
    const wire = api(deployRoutes());
    const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "production", ...selection });
    await assert.rejects(
      deploy(invocation),
      (error) => error?.code === "deploy.production_selection" && error?.exitCode === 2,
    );
    assert.equal(wire.matching("POST", DEPLOY).length, 0);
  }
});

test("deploy --production refuses when there is no completed staging deployment to promote", async (site) => {
  const workspace = await fixture(site);
  const wire = api([{ method: "GET", pattern: DEPLOYMENTS, reply: { deployments: [], nextPageToken: "" } }]);
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "production" });
  await assert.rejects(
    deploy(invocation),
    (error) => error?.code === "deploy.staging_required" && /--staging/u.test(error.message),
  );
});

test("deploy surfaces a plan-limit refusal prominently and keeps it classified", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({
    deployReply: () => jsonResponse(violation("UpgradePrompt", "This plan allows 20 published pages."), 400),
  }));
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  await assert.rejects(
    deploy(invocation),
    (error) =>
      error?.code === "api.request_rejected"
      && error?.field === "UpgradePrompt"
      && error.refusalKind() === "plan_limit",
  );
  const announcement = progress.join("\n");
  assert.match(announcement, /PLAN LIMIT \(refusal=plan_limit, field=UpgradePrompt\)/u);
  assert.match(announcement, /Upgrade the site's plan/u);
  assert.match(announcement, /refused this deploy against a plan ceiling/u);
  assert.match(announcement, /run the deploy again/u);
  // The server's own violation description is surfaced verbatim — it names
  // the remedy, and the CLI must not paraphrase policy it does not own.
  assert.match(announcement, /This plan allows 20 published pages\./u);
  // The CLI never invents the numeric ceiling it was not told.
  assert.doesNotMatch(announcement, /\b\d+ pages? remaining\b/u);
});

test("deploy names the plan limit and its reset when refused for the pages allowance or bandwidth", async (site) => {
  const refusal = (reason) => ({
    code: 9,
    message: "server sentence",
    details: [{
      "@type": "type.googleapis.com/google.rpc.ErrorInfo",
      reason,
      domain: "sites.taproot.io",
      metadata: { resets_at: "2026-11-01T00:00:00.0000000Z", requested_pages: "74", remaining_pages: "40" },
    }],
  });
  for (
    const [reason, wording] of [
      ["DEPLOYMENT_PERIOD_ALLOWANCE_EXCEEDED", /it generates 74 pages and the site has 40 left for this billing period/u],
      ["BANDWIDTH_ALLOWANCE_EXCEEDED", /bandwidth was over its monthly allowance for two months in a row/u],
    ]
  ) {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
    });
    const wire = api(deployRoutes({ deployReply: () => jsonResponse(refusal(reason), 400) }));
    const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
    await assert.rejects(
      deploy(invocation),
      (error) => error?.refusalKind() === "plan_limit" && error.planLimit?.reason === reason,
    );
    const announcement = progress.join("\n");
    assert.match(announcement, new RegExp(`PLAN LIMIT \\(refusal=plan_limit, reason=${reason}\\)`, "u"));
    assert.match(announcement, wording);
    if (reason === "BANDWIDTH_ALLOWANCE_EXCEEDED") {
      // Not an unconditional reset: the instant is only the earliest it can lift.
      assert.match(announcement, /resume after a month ends under the allowance \(no earlier than 2026-11-01T00:00:00\.000Z\)/u);
      assert.doesNotMatch(announcement, /Resets at:/u);
    } else {
      assert.match(announcement, /Resets at: 2026-11-01T00:00:00\.000Z\./u);
    }
  }
});

test("a plan limit names the operation that was actually refused", async (site) => {
  // `UpgradePrompt` is not deploy's alone — the image-upload handlers raise it
  // too, and telling someone whose upload was rejected to "run the deploy
  // again" sends them to the wrong command entirely.
  const workspace = await fixture(site, { "media/hero.png": png(10, 10) });
  const wire = api([
    {
      method: "POST",
      pattern: REQUEST_UPLOAD,
      reply: () => jsonResponse(violation("UpgradePrompt", "This plan is out of image storage."), 400),
    },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "media upload" });
  await assert.rejects(
    mediaUpload(invocation),
    (error) => error?.field === "UpgradePrompt" && error.refusalKind() === "plan_limit",
  );
  const announcement = progress.join("\n");
  assert.match(announcement, /refused this upload against a plan ceiling/u);
  assert.match(announcement, /run the upload again/u);
  assert.match(announcement, /This plan is out of image storage\./u);
  assert.doesNotMatch(announcement, /deploy/u);
});

test("deploy bounds the completion poll and the deployment-log observation", async (testContext) => {
  await testContext.test("a deployment that never leaves a pending state", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
    });
    const wire = api(deployRoutes({ statuses: ["DEPLOYMENT_STATUS_QUEUED"] }));
    const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
    await assert.rejects(deploy(invocation), (error) => error?.code === "deploy.timeout");
  });

  await testContext.test("a deployment the log never lists", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
    });
    const wire = api([
      ...deployRoutes().filter((route) => route.pattern !== DEPLOYMENTS),
      { method: "GET", pattern: DEPLOYMENTS, reply: { deployments: [], nextPageToken: "" } },
    ]);
    const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
    await assert.rejects(deploy(invocation), (error) => error?.code === "deploy.not_observable");
  });

  await testContext.test("a deployment that fails", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
    });
    const wire = api(deployRoutes({ statuses: ["DEPLOYMENT_STATUS_FAILED"] }));
    const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
    await assert.rejects(
      deploy(invocation),
      (error) => error?.code === "deploy.failed" && error?.status === "DEPLOYMENT_STATUS_FAILED",
    );
  });
});

test("preview page creates once, polls status, then mints and returns the stable capability result", async (site) => {
  const workspace = await fixture(site, {
    // An invalid manifest proves the preview handler does not parse workspace
    // content to choose its page or presentation state.
    ".taproot-site-manifest.json": "not json\n",
  });
  const before = await readFile(workspacePath(workspace, ".taproot-site-manifest.json"), "utf8");
  const wire = api(previewRoutes({
    statuses: ["AUTHORING_PREVIEW_STATUS_RENDERING", "AUTHORING_PREVIEW_STATUS_READY"],
  }));
  const { invocation, progress } = invoke(workspace, wire, { verb: "preview page", pageId: ABOUT_PAGE_ID });
  const result = await previewPage(invocation);

  assert.deepEqual(wire.calls.map((call) => call.method), ["POST", "GET", "GET", "POST"]);
  assert.deepEqual(wire.matching("POST", PREVIEW_CREATE)[0].body, {
    siteId: SITE_ID,
    pageId: ABOUT_PAGE_ID,
  });
  assert.deepEqual(wire.matching("POST", PREVIEW_MINT)[0].body, {
    siteId: SITE_ID,
    pageId: ABOUT_PAGE_ID,
    snapshotId: SNAPSHOT_ID,
  });
  const actualWithTimingFields188 = result;
  assert.deepEqual(actualWithTimingFields188, {
    schemaVersion: 1,
    ok: true,
    cli: { name: "@taprootio/site-authoring", version: CLI_VERSION },
    verb: "preview page",
    siteId: SITE_ID,
    pageId: ABOUT_PAGE_ID,
    snapshotId: SNAPSHOT_ID,
    status: "AUTHORING_PREVIEW_STATUS_READY",
    revision: "draft",
    draftRevision: DRAFT_REVISION,
    capturedAt: actualWithTimingFields188["capturedAt"],
    stagingHost: STAGING_HOST,
    url: HANDOFF_URL,
    expiresAt: actualWithTimingFields188["expiresAt"],
    handoffExpiresAt: actualWithTimingFields188["handoffExpiresAt"],
    storedPreviewCap: 10,
    storedPreviewCount: 1,
    evictedPreviews: [],
  });
  assertTimeCloseTo(Date.parse(actualWithTimingFields188["capturedAt"]), Date.parse(PREVIEW_CAPTURED_AT));
  assertTimeCloseTo(Date.parse(actualWithTimingFields188["expiresAt"]), Date.parse(PREVIEW_EXPIRES_AT));
  assertTimeCloseTo(Date.parse(actualWithTimingFields188["handoffExpiresAt"]), Date.parse(HANDOFF_EXPIRES_AT));
  assert.ok(progress.some((line) => line.includes("AUTHORING_PREVIEW_STATUS_RENDERING")));
  assert.ok(progress.some((line) => line.includes(`pageId=${ABOUT_PAGE_ID}`)));
  assert.ok(progress.some((line) => line.includes(`snapshotId=${SNAPSHOT_ID}`)));
  assert.ok(progress.some((line) => line.includes("storedPreviews=1/10")));
  assert.doesNotMatch(progress.join("\n"), /handoff=/u);
  assert.doesNotMatch(progress.join("\n"), new RegExp(HANDOFF_TOKEN, "u"));
  assert.equal(await readFile(workspacePath(workspace, ".taproot-site-manifest.json"), "utf8"), before);
});

test("both review links carry the choice outside the private request", async (site) => {
  const workspace = await fixture(site);
  const wire = api([...previewRoutes(), stagingReviewStatus(), stagingMintRoute()]);
  const preview = invoke(workspace, wire, { verb: "preview page", pageId: ABOUT_PAGE_ID, themeScheme: "light" });
  const stage = invoke(workspace, wire, { verb: "staging review", themeScheme: "dark" });
  const draft = await previewPage(preview.invocation);
  const { stagingPreview } = await stagingReview(stage.invocation);
  assert.equal(draft.url, HANDOFF_URL + "#taproot-scheme=light");
  assert.equal(draft.scheme, "light");
  assert.equal(stagingPreview.url, STAGING_HANDOFF_URL + "#taproot-scheme=dark");
  assert.equal(stagingPreview.scheme, "dark");
  assert.doesNotMatch([...preview.progress, ...stage.progress].join("\n"), /handoff=|#taproot-scheme=/u);
});

test("preview page returns the actual graph without staging or a handoff", async (site) => {
  const workspace = await fixture(site);
  const graph = { "@context": "https://schema.org", "@graph": [{ "@id": "https://production.example/about#page" }] };
  const diagnostics = ["structured_data.inapplicable:place.servesCuisine"];
  const wire = api([
    {
      method: "POST", pattern: PREVIEW_CREATE,
      reply: {
        preview: previewRecord({ graphOnly: true, status: "AUTHORING_PREVIEW_STATUS_QUEUED", stagingHost: undefined }),
        storedPreviewCap: 10, storedPreviewCount: 1,
      },
    },
    {
      method: "GET", pattern: PREVIEW_STATUS,
      reply: previewRecord({
        graphOnly: true, structuredDataJson: JSON.stringify(graph), structuredDataDiagnostics: diagnostics, stagingHost: undefined,
      }),
    },
  ]);
  const result = await previewPage(invoke(workspace, wire, {
    verb: "preview page", pageId: ABOUT_PAGE_ID, structuredDataGraph: true,
  }).invocation);

  assert.deepEqual(wire.matching("POST", PREVIEW_CREATE)[0].body, { siteId: SITE_ID, pageId: ABOUT_PAGE_ID, graphOnly: true });
  assert.deepEqual(result.structuredData, graph);
  assert.deepEqual(result.structuredDataDiagnostics, diagnostics);
  assert.equal(wire.matching("POST", PREVIEW_MINT).length, 0);
  assert.equal(result.url, undefined);
});

test("preview page reports all same-authority evictions when a lowered cap requires more than its size", async (site) => {
  const workspace = await fixture(site);
  const evicted = [
    {
      pageId: STORY_PAGE_ID,
      snapshotId: STAGING_DEPLOYMENT_ID,
      capturedAt: "2023-11-14T20:00:00.000Z",
    },
    {
      pageId: ABOUT_PAGE_ID,
      snapshotId: DEPLOYMENT_ID,
      capturedAt: "2023-11-14T20:01:00.000Z",
    },
    {
      pageId: STORY_PAGE_ID,
      snapshotId: NEW_PAGE_ID,
      capturedAt: "2023-11-14T20:02:00.000Z",
    },
  ];
  const wire = api(previewRoutes({
    createReply: {
      preview: previewRecord({ status: "AUTHORING_PREVIEW_STATUS_QUEUED" }),
      storedPreviewCap: 2,
      storedPreviewCount: 2,
      evictedPreviews: evicted,
    },
  }));
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "preview page",
    pageId: ABOUT_PAGE_ID,
  });

  const result = await previewPage(invocation);

  assert.equal(result.storedPreviewCap, 2);
  assert.equal(result.storedPreviewCount, 2);
  assert.deepEqual(result.evictedPreviews, evicted);
  assert.ok(progress.some((line) =>
    line.includes(`evicted at the stored-preview cap: pageId=${STORY_PAGE_ID}`)
    && line.includes(`snapshotId=${STAGING_DEPLOYMENT_ID}`)
  ));
  assert.equal(progress.filter((line) => line.includes("evicted at the stored-preview cap:")).length, 3);
});

test("preview page resolves a human page path through the pulled manifest", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      { pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md" },
    ]),
  });
  const wire = api(previewRoutes());
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "preview page",
    pageSelector: "/about/",
  });

  const result = await previewPage(invocation);

  assert.equal(result.pageId, ABOUT_PAGE_ID);
  assert.equal(wire.matching("POST", PREVIEW_CREATE)[0].body.pageId, ABOUT_PAGE_ID);
  assert.ok(progress.some((line) => line.includes("Resolved page path 'about'")));
});

test("preview page resolves the homepage by the documented '/' spelling through the pulled manifest", async (site) => {
  // The manifest records the homepage with an empty path. The route doubles
  // reply for ABOUT_PAGE_ID, so that id plays the root page here; the second
  // entry proves the selector chose the empty-path entry rather than matching
  // loosely.
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      { pageId: ABOUT_PAGE_ID, path: "", title: "Home", file: "pages/index.md" },
      { pageId: STORY_PAGE_ID, path: "about", title: "About", file: "pages/about.md" },
    ]),
  });
  const wire = api(previewRoutes());
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "preview page",
    pageSelector: "/",
  });

  const result = await previewPage(invocation);

  assert.equal(result.pageId, ABOUT_PAGE_ID);
  assert.equal(wire.matching("POST", PREVIEW_CREATE)[0].body.pageId, ABOUT_PAGE_ID);
  assert.ok(progress.some((line) => line.includes(`to pageId=${ABOUT_PAGE_ID}`)));
});

test("preview page keeps the stable not-found contract for unknown paths", async (testContext) => {
  const cases = [
    {
      name: "an unknown non-root path",
      pages: [{ pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md" }],
      pageSelector: "missing",
      field: "missing",
    },
    {
      // The empty normalized path would be dropped as falsy by the result
      // emitters, so the error names the documented spelling instead.
      name: "the '/' spelling when the manifest has no root page",
      pages: [{ pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md" }],
      pageSelector: "/",
      field: "/",
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (site) => {
      const workspace = await fixture(site, {
        ".taproot-site-manifest.json": manifestFixture(scenario.pages),
      });
      const wire = api(previewRoutes());
      const { invocation } = invoke(workspace, wire, {
        verb: "preview page",
        pageSelector: scenario.pageSelector,
      });
      await assert.rejects(
        previewPage(invocation),
        (error) => error?.code === "preview.page_not_found" && error?.field === scenario.field,
      );
      assert.equal(wire.calls.length, 0);
    });
  }
});

test("preview page emits the '/' field through the serialized not-found contract", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      { pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md" },
    ]),
  });
  const wire = api(previewRoutes());
  let stdout = "";
  const exitCode = await runCli({
    arguments_: ["preview", "page", "/"],
    environment: { TAPROOT_SITE_KEY: TOKEN, XDG_CONFIG_HOME: site.configHome },
    cwd: workspace.project,
    stdout: {
      write: (chunk) => {
        stdout += chunk;
      },
    },
    stderr: { write: () => {} },
    fetch: wire.fetch,
  });

  assert.equal(exitCode, 1);
  const result = JSON.parse(stdout);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "preview.page_not_found");
  assert.equal(result.error.field, "/");
  assert.equal(wire.calls.length, 0);
});

test("preview page maps terminal preview states and bounded waiting to stable errors", async (testContext) => {
  const cases = [
    {
      name: "render failed",
      status: "AUTHORING_PREVIEW_STATUS_FAILED",
      failureCode: "preview.render_failed",
      code: "preview.render_failed",
    },
    {
      name: "render lane never claimed",
      status: "AUTHORING_PREVIEW_STATUS_FAILED",
      failureCode: "preview.render_unclaimed",
      code: "preview.render_unclaimed",
    },
    {
      name: "artifact missing",
      status: "AUTHORING_PREVIEW_STATUS_FAILED",
      failureCode: "preview.artifact_missing",
      code: "preview.render_failed",
    },
    {
      name: "expired",
      status: "AUTHORING_PREVIEW_STATUS_EXPIRED",
      failureCode: "preview.expired",
      code: "preview.expired",
    },
    {
      name: "revoked",
      status: "AUTHORING_PREVIEW_STATUS_REVOKED",
      failureCode: "preview.revoked",
      code: "preview.revoked",
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (site) => {
      const workspace = await fixture(site);
      const routes = previewRoutes();
      routes[1] = {
        method: "GET",
        pattern: PREVIEW_STATUS,
        reply: previewRecord({ status: scenario.status, failureCode: scenario.failureCode }),
      };
      const wire = api(routes);
      const { invocation } = invoke(workspace, wire, { verb: "preview page", pageId: ABOUT_PAGE_ID });
      await assert.rejects(
        previewPage(invocation),
        (error) => error?.code === scenario.code && error?.status === scenario.status,
      );
      assert.equal(wire.matching("POST", PREVIEW_CREATE).length, 1);
      assert.equal(wire.matching("POST", PREVIEW_MINT).length, 0);
    });
  }

  await testContext.test("bounded pending wait", async (site) => {
    const workspace = await fixture(site);
    const wire = api(previewRoutes({ statuses: ["AUTHORING_PREVIEW_STATUS_QUEUED"] }));
    const { invocation, progress } = invoke(
      workspace,
      wire,
      { verb: "preview page", pageId: ABOUT_PAGE_ID },
    );
    await assert.rejects(
      previewPage(invocation),
      (error) => {
        assert.equal(error?.code, "preview.timeout");
        assert.equal(error?.status, "AUTHORING_PREVIEW_STATUS_QUEUED");
        assert.match(error?.message ?? "", /render service has not claimed this job/u);
        const actualWithTimingFields190 = error?.previewRecovery;
        assert.deepEqual(actualWithTimingFields190, {
          siteId: SITE_ID,
          pageId: ABOUT_PAGE_ID,
          snapshotId: SNAPSHOT_ID,
          expiresAt: actualWithTimingFields190["expiresAt"],
          revision: "draft",
        });
        assertTimeCloseTo(Date.parse(actualWithTimingFields190["expiresAt"]), Date.parse(PREVIEW_EXPIRES_AT));
        return true;
      },
    );
    assert.ok(progress.some((line) => line.includes(`pageId=${ABOUT_PAGE_ID}`)));
    assert.ok(progress.some((line) => line.includes(`snapshotId=${SNAPSHOT_ID}`)));
    assert.equal(wire.matching("POST", PREVIEW_CREATE).length, 1);
    assert.equal(wire.matching("POST", PREVIEW_MINT).length, 0);
  });

  await testContext.test("plain post-create failure", async (site) => {
    const workspace = await fixture(site);
    const wire = api(previewRoutes({ statuses: ["AUTHORING_PREVIEW_STATUS_QUEUED"] }));
    const { invocation } = invoke(workspace, wire, {
      verb: "preview page",
      pageId: ABOUT_PAGE_ID,
      sleep: async () => {
        throw new Error("the injected scheduler failed");
      },
    });

    await assert.rejects(
      previewPage(invocation),
      (error) => {
        assert.equal(error?.code, "site.failed");
        const actualWithTimingFields191 = error?.previewRecovery;
        assert.deepEqual(actualWithTimingFields191, {
          siteId: SITE_ID,
          pageId: ABOUT_PAGE_ID,
          snapshotId: SNAPSHOT_ID,
          expiresAt: actualWithTimingFields191["expiresAt"],
          revision: "draft",
        });
        assertTimeCloseTo(Date.parse(actualWithTimingFields191["expiresAt"]), Date.parse(PREVIEW_EXPIRES_AT));
        return true;
      },
    );
    assert.equal(wire.matching("POST", PREVIEW_CREATE).length, 1);
    assert.equal(wire.matching("POST", PREVIEW_MINT).length, 0);
  });
});

test("preview page maps domain validation fields without erasing credential refusals", async (testContext) => {
  const cases = [
    { field: "AuthoringPreviewDraft", code: "preview.no_draft" },
    { field: "AuthoringPreviewStaging", code: "preview.staging_unavailable" },
    { field: "AuthoringPreviewExpiry", code: "preview.expired" },
    { field: "AuthoringPreviewReadiness", code: "preview.not_ready" },
    { field: "AuthoringPreviewRollout", code: "preview.temporarily_unavailable" },
    { field: "AuthoringPreviewCapacity", code: "preview.site_capacity" },
    { field: "AuthoringPreviewAuthorityCapacity", code: "preview.authority_capacity" },
    { field: "AuthoringPreviewManifest", code: "preview.snapshot_too_large" },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.field, async (site) => {
      const workspace = await fixture(site);
      const wire = api([{
        method: "POST",
        pattern: PREVIEW_CREATE,
        reply: () => jsonResponse(violation(scenario.field), 400),
      }]);
      const { invocation } = invoke(workspace, wire, { verb: "preview page", pageId: ABOUT_PAGE_ID });
      await assert.rejects(
        previewPage(invocation),
        (error) => {
          assert.equal(error?.code, scenario.code);
          assert.equal(error?.field, scenario.field);
          assert.equal("previewRecovery" in error, false);
          return true;
        },
      );
    });
  }

  await testContext.test("wrong-site or revoked credential remains classified", async (site) => {
    const workspace = await fixture(site);
    const wire = api([{
      method: "POST",
      pattern: PREVIEW_CREATE,
      reply: () => jsonResponse({ code: 16, message: "unauthenticated" }, 401),
    }]);
    const { invocation } = invoke(workspace, wire, { verb: "preview page", pageId: ABOUT_PAGE_ID });
    await assert.rejects(
      previewPage(invocation),
      (error) => error?.code === "api.request_rejected" && error.refusalKind() === "credential_rejected",
    );
  });

  await testContext.test("authority capacity preserves exact revoke guidance", async (site) => {
    const workspace = await fixture(site);
    const revokes = Array.from({ length: 16 }, (_, index) => {
      const snapshotId = `bbbbbbbb-bbbb-4bbb-8bbb-${String(index + 1).padStart(12, "0")}`;
      return `taproot-site preview revoke ${ABOUT_PAGE_ID} ${snapshotId}`;
    });
    const description = `The configured stored-preview cap is zero. Blocking snapshots: ${revokes.join(" | ")}`;
    assert.ok(description.length < 2_000);
    const wire = api([{
      method: "POST",
      pattern: PREVIEW_CREATE,
      reply: () =>
        jsonResponse(
          violation("AuthoringPreviewAuthorityCapacity", description),
          400,
        ),
    }]);
    const { invocation } = invoke(workspace, wire, { verb: "preview page", pageId: ABOUT_PAGE_ID });

    await assert.rejects(
      previewPage(invocation),
      (error) =>
        error?.code === "preview.authority_capacity"
        && error.message === description
        && revokes.every((revoke) => error.message.includes(revoke)),
    );
  });

  await testContext.test("site capacity preserves render-lane guidance", async (site) => {
    const workspace = await fixture(site);
    const description = "This site already has the maximum number of queued or rendering authoring previews.";
    const wire = api([{
      method: "POST",
      pattern: PREVIEW_CREATE,
      reply: () =>
        jsonResponse(
          violation("AuthoringPreviewCapacity", description),
          400,
        ),
    }]);
    const { invocation } = invoke(workspace, wire, { verb: "preview page", pageId: ABOUT_PAGE_ID });

    await assert.rejects(
      previewPage(invocation),
      (error) => error?.code === "preview.site_capacity" && error.message === description,
    );
  });
});

test("preview page accepts a valid server handoff when the client clock is five minutes behind", async (site) => {
  const workspace = await fixture(site);
  const wire = api(previewRoutes());
  const { invocation } = invoke(workspace, wire, {
    verb: "preview page",
    pageId: ABOUT_PAGE_ID,
    now: () => 1_699_999_700_000,
  });

  const result = await previewPage(invocation);

  assert.equal(result.url, HANDOFF_URL);
  assertTimeCloseTo(Date.parse(result.handoffExpiresAt), Date.parse(HANDOFF_EXPIRES_AT));
});

test("preview page accepts a valid server handoff when the client clock is five minutes ahead", async (site) => {
  const workspace = await fixture(site);
  const wire = api(previewRoutes());
  const { invocation } = invoke(workspace, wire, {
    verb: "preview page",
    pageId: ABOUT_PAGE_ID,
    now: () => 1_700_000_300_000,
  });

  const result = await previewPage(invocation);

  assert.equal(result.url, HANDOFF_URL);
  assertTimeCloseTo(Date.parse(result.handoffExpiresAt), Date.parse(HANDOFF_EXPIRES_AT));
});

test("preview page previews several pages: every snapshot first, every render awaited, every handoff minted last", async (site) => {
  const workspace = await batchWorkspace(site);
  const wire = api(batchPreviewRoutes());
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "preview page",
    pageSelectors: ["pricing", BATCH_PAGES[0].pageId, "/story/"],
  });

  const result = await previewPage(invocation);

  // Selectors keep the order given: pricing, about by id, then story by path.
  assert.deepEqual(result.previews.map((entry) => entry.pageId), [
    BATCH_PAGES[2].pageId,
    BATCH_PAGES[0].pageId,
    BATCH_PAGES[1].pageId,
  ]);
  assert.deepEqual(result.previews.map((entry) => entry.revision), ["published", "draft", "approved"]);
  assert.deepEqual(result.previews.map((entry) => entry.storedPreviewCount), [1, 2, 3]);
  for (const entry of result.previews) {
    const page = BATCH_PAGES.find((candidate) => candidate.pageId === entry.pageId);
    assert.equal(entry.snapshotId, page.snapshotId);
    assert.equal(entry.status, "AUTHORING_PREVIEW_STATUS_READY");
    assert.equal(entry.url, `https://${STAGING_HOST}/_taproot/preview/pages/${page.pageId}/${page.snapshotId}?handoff=${page.token}`);
    assert.deepEqual(entry.evictedPreviews, []);
    assert.equal(entry.storedPreviewCap, 10);
  }
  // No flat fields beside previews[]: a batch is read from the array alone.
  for (const field of ["pageId", "snapshotId", "url", "revision"]) assert.equal(field in result, false);
  // Minting last is the point: every create and status read comes before the first mint.
  assert.deepEqual(previewCallKinds(wire), [
    "create", "create", "create", "status", "status", "status", "mint", "mint", "mint",
  ]);
  assert.ok(progress.some((line) => line.startsWith("[2/3] Authoring preview created")));
  assert.doesNotMatch(progress.join("\n"), /handoff=/u);
});

test("preview page with one selector keeps the flat result and adds only the frozen revision", async (site) => {
  const workspace = await batchWorkspace(site);
  const wire = api(batchPreviewRoutes());
  const { invocation } = invoke(workspace, wire, { verb: "preview page", pageSelectors: ["story"] });

  const result = await previewPage(invocation);

  assert.equal(result.pageId, BATCH_PAGES[1].pageId);
  assert.equal(result.revision, "approved");
  assert.equal("previews" in result, false);
});

test("preview page refuses a bad batch before it creates any snapshot", async (testContext) => {
  const sixPages = [
    ...BATCH_PAGES.map((page) => page.pageId),
    "55555555-5555-4555-8555-555555555555",
    "66666666-6666-4666-8666-666666666666",
    "77777777-7777-4777-8777-777777777777",
  ];
  const cases = [
    { name: "a sixth page", extra: { pageSelectors: sixPages }, code: "preview.too_many_pages" },
    {
      name: "one page named by path and by id",
      extra: { pageSelectors: ["about", ABOUT_PAGE_ID] },
      code: "preview.page_duplicate",
    },
    {
      name: "one page named twice by path",
      extra: { pageSelectors: ["about", "/about/"] },
      code: "preview.page_duplicate",
    },
    {
      name: "the same id twice",
      extra: { pageSelectors: [ABOUT_PAGE_ID, ABOUT_PAGE_ID] },
      code: "preview.page_duplicate",
    },
    {
      name: "several pages with --structured-data",
      extra: { pageSelectors: ["about", "story"], structuredDataGraph: true },
      code: "preview.structured_data_single_page",
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (site) => {
      const workspace = await batchWorkspace(site);
      const wire = api(batchPreviewRoutes());
      const { invocation } = invoke(workspace, wire, { verb: "preview page", ...scenario.extra });

      await assert.rejects(previewPage(invocation), (error) => error?.code === scenario.code);
      assert.equal(wire.matching("POST", PREVIEW_CREATE).length, 0);
    });
  }
});

test("preview page names every snapshot already created when a later render fails, and no handoff URL", async (site) => {
  const workspace = await batchWorkspace(site);
  const wire = api(batchPreviewRoutes({ failRenderFor: BATCH_PAGES[1].pageId }));
  const { invocation } = invoke(workspace, wire, {
    verb: "preview page",
    pageSelectors: ["about", "story", "pricing"],
  });

  await assert.rejects(previewPage(invocation), (error) => {
    assert.equal(error?.code, "preview.render_failed");
    const recovery = failureResult(error).error;
    assert.deepEqual(
      recovery.previews.map((entry) => [entry.pageId, entry.snapshotId, entry.revision]),
      BATCH_PAGES.map((page) => [page.pageId, page.snapshotId, page.revision ?? "draft"]),
    );
    assert.equal("preview" in recovery, false);
    assert.doesNotMatch(JSON.stringify(recovery), /handoff=|[EI]{43}/u);
    return true;
  });
  // The failure stopped the command before any handoff existed.
  assert.equal(wire.matching("POST", PREVIEW_MINT).length, 0);
});

test("preview page names the snapshots made before a later create is refused", async (site) => {
  const workspace = await batchWorkspace(site);
  const routes = batchPreviewRoutes();
  const create = routes[0].reply;
  routes[0].reply = (call) => call.pathname.includes(BATCH_PAGES[2].pageId)
    ? jsonResponse({
      code: 9,
      message: "capacity",
      details: [{ fieldViolations: [{ field: "AuthoringPreviewCapacity", description: "full" }] }],
    }, 400)
    : create(call);
  const wire = api(routes);
  const { invocation } = invoke(workspace, wire, {
    verb: "preview page",
    pageSelectors: ["about", "story", "pricing"],
  });

  await assert.rejects(previewPage(invocation), (error) => {
    assert.equal(error?.code, "preview.site_capacity");
    assert.deepEqual(
      failureResult(error).error.previews.map((entry) => entry.snapshotId),
      [BATCH_PAGES[0].snapshotId, BATCH_PAGES[1].snapshotId],
    );
    return true;
  });
});

test("the design loop saves the draft theme and previews a page with no deploy in between", async (site) => {
  const workspace = await fixture(site, themeWorkspace({}));
  const wire = api([
    { method: "GET", pattern: PRESENTATION, reply: presentationReply({}) },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call, {}) },
    ...previewRoutes(),
  ]);

  const push = await themePush(invoke(workspace, wire, { verb: "theme push" }).invocation);
  const preview = await previewPage(
    invoke(workspace, wire, { verb: "preview page", pageSelectors: [ABOUT_PAGE_ID] }).invocation,
  );

  assert.equal(push.applied, true);
  assert.equal(preview.revision, "draft");
  assert.deepEqual(previewCallKinds(wire), ["other", "other", "create", "status", "mint"]);
  // The loop never touches a deployment: the preview reads the draft theme the push just saved.
  assert.equal(wire.calls.some((call) => /deployments?/u.test(call.pathname)), false);
});

test("preview page starts every mint together and recovers when an earlier handoff died before the last mint returned", async (site) => {
  const workspace = await batchWorkspace(site);
  const routes = batchPreviewRoutes();
  const mint = routes[2].reply;
  let timing;
  let minted = 0;
  let allStarted;
  const started = new Promise((resolve) => {
    allStarted = resolve;
  });
  routes[2].reply = async (call) => {
    minted += 1;
    if (minted === BATCH_PAGES.length) allStarted();
    // The first answer waits for the last request to start, so serial minting would never finish.
    if (call.pathname.includes(BATCH_PAGES[0].pageId)) await started;
    if (call.pathname.includes(BATCH_PAGES[2].pageId)) {
      // The last mint answers slowly: by then every request has started and the earlier answers are in.
      assert.equal(minted, BATCH_PAGES.length);
      await new Promise((resolve) => setImmediate(resolve));
      timing.advance(130_000);
    }
    return mint(call);
  };
  const wire = api(routes);
  const invoked = invoke(workspace, wire, { verb: "preview page", pageSelectors: ["about", "story", "pricing"] });
  timing = invoked.timing;

  await assert.rejects(previewPage(invoked.invocation), (error) => {
    assert.equal(error?.code, "preview.expired");
    const recovery = failureResult(error).error;
    assert.deepEqual(recovery.previews.map((entry) => entry.snapshotId), BATCH_PAGES.map((page) => page.snapshotId));
    return true;
  });
  assert.equal(wire.matching("POST", PREVIEW_MINT).length, BATCH_PAGES.length);
});

test("preview page keeps a single page's recovery under preview, not previews", async (site) => {
  const workspace = await batchWorkspace(site);
  const wire = api(batchPreviewRoutes({ failRenderFor: BATCH_PAGES[0].pageId }));
  const { invocation } = invoke(workspace, wire, { verb: "preview page", pageSelectors: ["about"] });

  await assert.rejects(previewPage(invocation), (error) => {
    const recovery = failureResult(error).error;
    assert.equal(recovery.preview.snapshotId, BATCH_PAGES[0].snapshotId);
    assert.equal("previews" in recovery, false);
    return true;
  });
});

test("preview revoke frees an active snapshot without reading workspace content", async (site) => {
  const workspace = await fixture(site, { ".taproot-site-manifest.json": "not json\n" });
  const wire = api([{
    method: "DELETE",
    pattern: PREVIEW_STATUS,
    reply: previewRecord({ status: "AUTHORING_PREVIEW_STATUS_REVOKED", failureCode: "preview.revoked", revision: "draft" }),
  }]);
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "preview revoke",
    previewIds: [ABOUT_PAGE_ID, SNAPSHOT_ID],
  });

  const result = await previewRevoke(invocation);

  const revokeRequests = wire.matching("DELETE", PREVIEW_STATUS);
  assert.equal(revokeRequests.length, 1);
  assert.equal(
    revokeRequests[0].pathname,
    `/api/v1/sites/${SITE_ID}/authoring-previews/pages/${ABOUT_PAGE_ID}/${SNAPSHOT_ID}`,
  );
  const actualWithTimingFields192 = result;
  assert.deepEqual(actualWithTimingFields192, {
    schemaVersion: 1,
    ok: true,
    cli: { name: "@taprootio/site-authoring", version: CLI_VERSION },
    verb: "preview revoke",
    siteId: SITE_ID,
    pageId: ABOUT_PAGE_ID,
    snapshotId: SNAPSHOT_ID,
    revision: "draft",
    status: "AUTHORING_PREVIEW_STATUS_REVOKED",
    expiresAt: actualWithTimingFields192["expiresAt"],
  });
  assertTimeCloseTo(Date.parse(actualWithTimingFields192["expiresAt"]), Date.parse(PREVIEW_EXPIRES_AT));
  assert.ok(progress.some((line) => line.includes("scheduling its artifacts for cleanup")));
});

test("preview revoke validates programmatic identities before configuration or network access", async () => {
  for (
    const scenario of [
      { previewIds: ["NOT-A-UUID", SNAPSHOT_ID], field: "pageId" },
      { previewIds: [ABOUT_PAGE_ID, "NOT-A-UUID"], field: "snapshotId" },
    ]
  ) {
    await assert.rejects(
      previewRevoke({
        previewIds: scenario.previewIds,
        cwd: "/path/that/must/not-be-read",
        environment: {},
        fetch: () => {
          throw new Error("network must not be reached");
        },
      }),
      (error) => error?.code === "preview.identity_invalid" && error?.field === scenario.field,
    );
  }
});

test("preview revoke reports a missing or unavailable snapshot as preview.not_found, never as a draft outcome", async (testContext) => {
  for (
    const [name, reply, field] of [
      ["NotFound status", () => jsonResponse({ code: 5, message: "AuthoringPreview 'x' not found." }, 404), undefined],
      ["in-transaction unavailability", () => jsonResponse(violation("AuthoringPreview", "unavailable"), 400), "snapshotId"],
    ]
  ) {
    await testContext.test(name, async (site) => {
      const workspace = await fixture(site);
      const wire = api([{ method: "DELETE", pattern: PREVIEW_STATUS, reply }]);
      const { invocation } = invoke(workspace, wire, {
        verb: "preview revoke",
        previewIds: [ABOUT_PAGE_ID, SNAPSHOT_ID],
      });
      await assert.rejects(previewRevoke(invocation), (error) => {
        assert.equal(error.code, "preview.not_found");
        assert.equal(error.field, field);
        assert.doesNotMatch(error.message, /draft/u);
        return true;
      });
    });
  }
});

test("preview revoke keeps the draft, authorization and unclassified refusals distinct from a missing snapshot", async (testContext) => {
  for (
    const [name, reply, code, refusal] of [
      ["no persisted draft on create-only paths", () => jsonResponse(violation("AuthoringPreviewDraft"), 400), "preview.no_draft", undefined],
      ["rejected credential", () => jsonResponse({ code: 16, message: "unauthenticated" }, 401), "api.request_rejected", "credential_rejected"],
      ["server failure", () => jsonResponse({ code: 13, message: "internal" }, 500), "api.request_rejected", "unclassified"],
    ]
  ) {
    await testContext.test(name, async (site) => {
      const workspace = await fixture(site);
      const wire = api([{ method: "DELETE", pattern: PREVIEW_STATUS, reply }]);
      const { invocation } = invoke(workspace, wire, {
        verb: "preview revoke",
        previewIds: [ABOUT_PAGE_ID, SNAPSHOT_ID],
      });
      await assert.rejects(previewRevoke(invocation), (error) => {
        assert.equal(error.code, code);
        if (refusal !== undefined) assert.equal(error.refusalKind(), refusal);
        return true;
      });
    });
  }
});

test("preview revoke refuses a non-revoked server response", async (site) => {
  const workspace = await fixture(site);
  const wire = api([{
    method: "DELETE",
    pattern: PREVIEW_STATUS,
    reply: previewRecord({ status: "AUTHORING_PREVIEW_STATUS_READY" }),
  }]);
  const { invocation } = invoke(workspace, wire, {
    verb: "preview revoke",
    previewIds: [ABOUT_PAGE_ID, SNAPSHOT_ID],
  });

  await assert.rejects(
    previewRevoke(invocation),
    (error) => error?.code === "preview.status_contract" && error?.field === "status",
  );
});

test("preview page rejects identity, status, and handoff contract drift before releasing a URL", async (testContext) => {
  const statusCases = [
    { name: "changed snapshot", mutate: (value) => ({ ...value, snapshotId: STAGING_DEPLOYMENT_ID }) },
    { name: "changed staging host", mutate: (value) => ({ ...value, stagingHost: "other.taproot.test" }) },
    { name: "unspecified status", mutate: ({ status: _status, ...value }) => value },
    { name: "noncanonical revision", mutate: (value) => ({ ...value, draftRevision: `sha256:${"A".repeat(64)}` }) },
    {
      name: "overlong preview lifetime",
      mutate: (value) => ({ ...value, expiresAt: "2023-11-15T00:13:20.000Z" }),
    },
    {
      name: "failure on ready response",
      mutate: (value) => ({ ...value, failureCode: "preview.render_failed" }),
    },
    // The frozen revision never changes after create, so a status that reports another one is contract drift.
    { name: "changed frozen revision", mutate: (value) => ({ ...value, revision: "approved" }) },
    { name: "unsupported frozen revision", mutate: (value) => ({ ...value, revision: "staged" }) },
  ];
  for (const scenario of statusCases) {
    await testContext.test(`status / ${scenario.name}`, async (site) => {
      const workspace = await fixture(site);
      const routes = previewRoutes();
      routes[1] = { method: "GET", pattern: PREVIEW_STATUS, reply: scenario.mutate(previewRecord()) };
      const wire = api(routes);
      const { invocation } = invoke(workspace, wire, { verb: "preview page", pageId: ABOUT_PAGE_ID });
      await assert.rejects(previewPage(invocation), (error) => error?.code === "preview.status_contract");
      assert.equal(wire.matching("POST", PREVIEW_MINT).length, 0);
    });
  }

  const handoffCases = [
    {
      name: "wrong host",
      mutate: (value) => ({ ...value, url: value.url.replace(STAGING_HOST, "other.taproot.test") }),
    },
    { name: "extra query", mutate: (value) => ({ ...value, url: `${value.url}&extra=1` }) },
    {
      name: "noncanonical token",
      mutate: (value) => ({ ...value, url: value.url.replace(HANDOFF_TOKEN, "B".repeat(43)) }),
    },
    {
      name: "handoff beyond preview",
      mutate: (value) => ({ ...value, handoffExpiresAt: "2023-11-15T00:13:20.000Z" }),
    },
    {
      name: "handoff beyond client skew allowance",
      mutate: (value) => ({ ...value, handoffExpiresAt: "2023-11-14T22:20:21.000Z" }),
    },
    {
      name: "nested preview mismatch",
      mutate: (value) => ({ ...value, preview: previewRecord({ draftRevision: `sha256:${"b".repeat(64)}` }) }),
    },
    {
      name: "nested frozen revision mismatch",
      mutate: (value) => ({ ...value, preview: previewRecord({ revision: "published" }) }),
    },
  ];
  for (const scenario of handoffCases) {
    await testContext.test(`handoff / ${scenario.name}`, async (site) => {
      const workspace = await fixture(site);
      const original = previewRoutes()[2].reply;
      const wire = api(previewRoutes({ mintReply: scenario.mutate(structuredClone(original)) }));
      const { invocation, progress } = invoke(workspace, wire, { verb: "preview page", pageId: ABOUT_PAGE_ID });
      await assert.rejects(
        previewPage(invocation),
        (error) => error?.code === "preview.handoff_contract" && !error.message.includes(HANDOFF_TOKEN),
      );
      assert.doesNotMatch(progress.join("\n"), /handoff=/u);
    });
  }
});

test("preview page validates a programmatic page ID before config or network access", async () => {
  await assert.rejects(
    previewPage({
      pageId: "NOT-A-UUID",
      cwd: "/path/that/must/not/be-read",
      environment: {},
      fetch: () => {
        throw new Error("network must not be reached");
      },
    }),
    (error) =>
      error?.code === "preview.page_id_invalid"
      && error?.field === "pageId"
      && error?.exitCode === 2,
  );
});

test("preview page reports uppercase UUID selectors as casing errors before reading the manifest", async () => {
  await assert.rejects(
    previewPage({
      pageSelector: SITE_ID.toUpperCase(),
      cwd: "/path/that/must/not-be-read",
      environment: {},
      fetch: () => {
        throw new Error("network must not be reached");
      },
    }),
    (error) =>
      error?.code === "preview.page_selector_invalid"
      && error?.field === "pageSelector"
      && error?.exitCode === 2
      && /lowercase/u.test(error.message),
  );
});

test("preview page reports non-string programmatic selectors as typed usage errors", async (site) => {
  const workspace = await fixture(site);
  const wire = api([]);
  const { invocation } = invoke(workspace, wire, {
    pageSelector: 42,
    pageId: ABOUT_PAGE_ID,
    verb: "preview page",
  });

  await assert.rejects(
    previewPage(invocation),
    (error) =>
      error?.code === "preview.page_selector_invalid"
      && error?.field === "pageSelector"
      && error?.exitCode === 2,
  );
  assert.equal(wire.calls.length, 0);
});

test("a rejected preview handoff never leaks its bearer through failure or progress output", async (site) => {
  const workspace = await fixture(site);
  const outputPath = path.join(workspace.root, "preview-github-output");
  await writeFile(outputPath, "");
  const rawToken = "C".repeat(43);
  const rawUrl = `https://other.taproot.test/_taproot/preview/pages/${ABOUT_PAGE_ID}/${SNAPSHOT_ID}`
    + `?handoff=${rawToken}`;
  const mintReply = structuredClone(previewRoutes()[2].reply);
  mintReply.url = rawUrl;
  const wire = api(previewRoutes({ mintReply }));
  const timing = clock();
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli({
    arguments_: ["--config", workspace.configPath, "preview", "page", ABOUT_PAGE_ID, "--json"],
    environment: { TAPROOT_SITE_KEY: TOKEN, GITHUB_OUTPUT: outputPath },
    cwd: workspace.project,
    stdout: {
      write: (chunk) => {
        stdout += chunk;
      },
    },
    stderr: {
      write: (chunk) => {
        stderr += chunk;
      },
    },
    handlers: {
      ...VERB_HANDLERS,
      "preview page": (invocation) =>
        previewPage({
          ...invocation,
          sleep: timing.sleep,
          now: timing.now,
          timeoutSignal: () => new AbortController().signal,
        }),
    },
    fetch: wire.fetch,
  });

  assert.equal(exitCode, 1);
  assert.equal(JSON.parse(stdout).error.code, "preview.handoff_contract");
  const emitted = `${stdout}${stderr}${await readFile(outputPath, "utf8")}`;
  assert.doesNotMatch(emitted, new RegExp(rawToken, "u"));
  assert.doesNotMatch(emitted, /handoff=/u);
  assert.doesNotMatch(emitted, new RegExp(TOKEN, "u"));
});