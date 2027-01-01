import { assertTimeCloseTo, openSession, assert, mkdir, readFile, symlink, writeFile, path, test, normalizeStagingReviewPath, CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS, CAPABILITY_DESIGN, SITE_AUTHORING_CAPABILITIES, runCli, VERB_CAPABILITIES, VERB_SURFACES, verbCapabilitiesForSurface, EXTERNAL_WRITES_SETTING_KEY, LIMITS, STAGING_REVIEW_SESSION_NOTE, markdownToProseMirror, saveCredential, presentationManifestEntry, failureResult, serializeResult, writeGithubActionsOutput, approve, deliveryCheck, deploy, fitStagingReport, health, VERB_HANDLERS, mediaUpload, navPush, pagesPush, previewPage, previewRevoke, pull, stagingReview, status, themePush, readWorkspaceFile, SITE_ID, TOKEN, HOME_PAGE_ID, ABOUT_PAGE_ID, STORY_PAGE_ID, NEW_PAGE_ID, IMAGE_ID, DEPLOYMENT_ID, STAGING_DEPLOYMENT_ID, SNAPSHOT_ID, HANDOFF_EXPIRES_AT, STAGING_HOST, HANDOFF_TOKEN, BODY_MARKER, PRESIGNED_URL, REAL_CONTENT, png, fixture, workspacePath, readWorkspaceJson, readWorkspaceText, workspaceHas, jsonResponse, violation, api, invoke, paragraphDocument, contentStub, resourceIdFor, navId, pageSummary, freeFormPageDetail, PAGES_LIST, PAGE_BY_ID, TAG_CAPABILITIES_PATH, PUBLISH_DRAFTS, PAGES_COLLECTION, NAVIGATION, REDIRECT_MAP, REDIRECT_REVISION, NEXT_REDIRECT_REVISION, emptyRedirectMap, SETTINGS, SETTING, FOOTER_SETTINGS, PRESENTATION, PRESENTATION_REVISION, READINESS, DEPLOY_REVIEW, STAGING_MINT, STAGING_HANDOFF_URL, DEPLOY, DEPLOYMENTS, STAGING_PREVIEW_STATUS, STAGING_PREVIEW_ROOT, SITE_IMAGES, SITE_HEALTH, PREVIEW_CREATE, PREVIEW_STATUS, TOKEN_EXCHANGE, EXCHANGED_KEY, capabilityDenialBody, capabilityGatedFetch, manifestFixture, presentationSaveReply, trackedAboutEntry, trackedRoutes, pushRoutes, TYPED_MEDIA_MANIFEST, typedCreateRoutes, NAV_TREE, NAV_PAGES_ROUTE, uploadRoutes, OLD_RELEASE, NEW_RELEASE, stagedPageResponse, deploymentRecord, deployRoutes, STAGE_AGAIN_SENTENCE, UPDATE_READINESS_SENTENCE, previewRecord, storedHealthReport, HEALTH_PAGE_FILE, healthWorkspaceFiles, healthPageFinding, healthImageFinding, withHealthTotals, denied, healthRoutes, healthReads, runVerb, sessionWithBrokenHealth, crabId, IMAGE_RULE, libraryImage, imageReadRoute, imageLibraryRoutes, crabMedia, PLAIN_ABOUT, crabWorkspace, undescribed, runSite, pushSizeCase, OTHER_SITE_ID, plantedWorkspace, completeWorkspace, VERB_CASES, LOGIN_DEVICE_CODE, LOGIN_RAW_KEY, LOGIN_USER_CODE, LOGIN_KEY_ID, LOGIN_ACCOUNT_ID, CLI_AUTHORIZATION_START, CLI_AUTHORIZATION_CLAIM, phasedDeployments, GENERATING, DEPLOYING, COMPLETED, docsSettingsRoutes, PUBLIC_ORIGIN, deliveredHtml, deliveryRoutes, linkedPage, DELIVERY_OPTIONS, stagingReviewStatus, REVIEW_ACKNOWLEDGED_DEPLOYMENT_ID, stagingReviewStatusWith, stagingMintRoute, REVIEW_CLOCK_MILLISECONDS, secondsBeforeReviewClock, RECENT_ACKNOWLEDGEMENT, mintReplyForPath, wholeWorkspace, BROKEN_PAGES, writes } from "../test-support/verbs-harness.js";


test("status reports unavailable staging hosting independently from a ready candidate", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    {
      method: "POST",
      pattern: READINESS,
      reply: {
        state: "PAGE_PUBLISHING_READINESS_STATE_READY",
        navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY" },
        blockers: [],
      },
    },
    { method: "GET", pattern: STAGING_PREVIEW_STATUS, reply: { siteId: SITE_ID, hasStagedRelease: false } },
    { method: "GET", pattern: DEPLOYMENTS, reply: { deployments: [] } },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "status" });

  const result = await status(invocation);

  assert.equal(result.readiness.state, "PAGE_PUBLISHING_READINESS_STATE_READY");
  assert.deepEqual(result.readiness.blockers, []);
  assert.equal(result.stagingHosting.ready, false);
  assert.equal(result.stagingHosting.hasStagedRelease, false);
  assert.match(result.stagingHosting.guidance, /^Staging is not available here yet\./u);
  assert.match(result.stagingHosting.guidance, /user-content domain configuration/u);
  assert.ok(progress.includes(result.stagingHosting.guidance));
});

test("status reports the staged release update and omits promotion guidance while waiting", async (site) => {
  const workspace = await fixture(site);
  for (const [name, hasStagedRelease, deploymentId, state, message] of [
    ["absent pointer", false, undefined, "STAGED_RELEASE_UPDATE_STATE_STAGE_AGAIN", STAGE_AGAIN_SENTENCE],
    ["unacknowledged pointer with previous release", true, "", "STAGED_RELEASE_UPDATE_STATE_UPDATING", UPDATE_READINESS_SENTENCE],
    ["acknowledged pointer while updating", true, STAGING_DEPLOYMENT_ID, "STAGED_RELEASE_UPDATE_STATE_UPDATING", UPDATE_READINESS_SENTENCE],
    ["acknowledged pointer without retry eligibility or candidate changes", true, STAGING_DEPLOYMENT_ID, "", ""],
  ]) {
    await site.test(name, async () => {
      const wire = api([
        {
          method: "POST",
          pattern: READINESS,
          reply: { stagedReleaseUpdateState: state, stagedReleaseUpdateMessage: message },
        },
        {
          method: "GET",
          pattern: STAGING_PREVIEW_STATUS,
          reply: {
            siteId: SITE_ID,
            hasStagedRelease,
            currentAcknowledgedStagingDeploymentId: deploymentId,
            suggestAuthoringPromotionRetry: false,
            ...(deploymentId === "" ? { stagingPointerPending: true } : {}),
          },
        },
        {
          method: "GET",
          pattern: DEPLOYMENTS,
          reply: { deployments: [deploymentRecord({ status: "DEPLOYMENT_STATUS_COMPLETED" })] },
        },
      ]);
      const { invocation, progress } = invoke(workspace, wire, { verb: "status" });
      const result = await status(invocation);
      assert.equal(result.readiness.stagedReleaseUpdateState, state || undefined);
      assert.equal(result.readiness.stagedReleaseUpdateMessage, message || undefined);
      if (message !== "") assert.ok(progress.includes(message));
      assert.equal(result.stagingHosting.hasStagedRelease, hasStagedRelease);
      assert.equal(result.stagingHosting.currentAcknowledgedStagingDeploymentId, deploymentId || undefined);
      assert.equal(result.stagingHosting.stagingPointerPending, deploymentId === "" ? true : undefined);
      assert.equal(result.stagingHosting.productionRetryCommand, undefined);
      assert.equal(progress.some((line) => line.includes("Current acknowledged stage:")), Boolean(deploymentId));
      assert.equal(progress.includes("A staging release is awaiting acknowledgement."), deploymentId === "");
    });
  }
});

test("status reports deployments, readiness, image processing and site health", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    {
      method: "GET",
      pattern: TAG_CAPABILITIES_PATH,
      reply: {
        authoredTagWritesEnabled: false,
        authoredTagWritesPermitted: false,
        siteLicense: { tier: "grow", basicAnalytics: true, newsletter: true },
      },
    },
    {
      method: "POST",
      pattern: READINESS,
      reply: {
        state: "PAGE_PUBLISHING_READINESS_STATE_WAITING",
        navigationReadiness: {
          state: "NAVIGATION_PUBLISHING_READINESS_STATE_BLOCKED",
          blockers: [{ title: "Notes", path: "notes", reason: "NAVIGATION_PUBLISHING_READINESS_BLOCKER_REASON_PAGE_NOT_INCLUDED" }],
        },
        approvedPageCount: 3,
        blockedPageCount: 1,
        hasSuccessfulStagingDeployment: true,
        blockers: [{
          imageId: IMAGE_ID,
          uploadedName: "hero.png",
          state: "PAGE_PUBLISHING_READINESS_STATE_WAITING",
          message: "Still processing.",
        }],
      },
    },
    {
      method: "GET",
      pattern: DEPLOYMENTS,
      // proto3 omits the zero-valued enum, so this listing has one queued
      // deployment and one completed one.
      reply: {
        deployments: [
          deploymentRecord({ status: undefined }),
          deploymentRecord({ id: STAGING_DEPLOYMENT_ID, status: "DEPLOYMENT_STATUS_COMPLETED" }),
        ],
        nextPageToken: "",
      },
    },
    {
      method: "GET",
      pattern: SITE_IMAGES,
      reply: {
        images: [
          {
            image: { imageId: IMAGE_ID, uploadedName: "hero.png" },
            processingState: "IMAGE_PROCESSING_STATE_COMPLETE",
          },
          {
            image: { imageId: STORY_PAGE_ID, uploadedName: "broken.png" },
            processingState: "IMAGE_PROCESSING_STATE_FAILED",
            processingFailureReason: "decode failed",
          },
        ],
        nextPageToken: "",
        totalImages: 2,
        processingImages: 0,
      },
    },
    {
      method: "GET",
      pattern: SITE_HEALTH,
      reply: storedHealthReport({
        findings: [{
          ruleId: "link.page_missing",
          severity: "SITE_FINDING_SEVERITY_WARNING",
          pageId: ABOUT_PAGE_ID,
          pageTitle: "About",
          pagePath: "about",
          subject: "/missing",
        }, {
          ruleId: "form.archived",
          severity: "SITE_FINDING_SEVERITY_ERROR",
          pageId: ABOUT_PAGE_ID,
          pageTitle: "About",
          pagePath: "about",
          subject: STORY_PAGE_ID,
          detail: "Contact",
        }],
        errorCount: 1,
        warningCount: 1,
        pageCount: 1,
      }),
    },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "status" });
  const result = await status(invocation);

  assert.deepEqual(result.siteLicense, { tier: "grow", basicAnalytics: true, advancedAnalytics: false, newsletter: true, unlimitedEntitlementOverride: false });
  assert.ok(progress.some((line) => /Grow.*advanced analytics unavailable/u.test(line)));
  assert.equal(result.readiness.state, "PAGE_PUBLISHING_READINESS_STATE_WAITING");
  assert.equal(result.readiness.blockers.length, 1);
  assert.equal(result.readiness.navigationReadiness.state, "NAVIGATION_PUBLISHING_READINESS_STATE_BLOCKED");
  assert.equal(result.readiness.navigationReadiness.blockers[0].title, "Notes");
  assert.ok(progress.some((line) => /Notes.*Include this approved page/u.test(line)));
  assert.equal(result.deployments.items[0].status, "DEPLOYMENT_STATUS_QUEUED");
  assert.equal(result.deployments.items[1].status, "DEPLOYMENT_STATUS_COMPLETED");
  assert.equal(result.images.total, 2);
  assert.equal(result.images.failed, 1);
  assert.equal(result.images.failedItems[0].reason, "decode failed");
  const actualWithTimingFields193 = result.siteHealth;
  assert.deepEqual(actualWithTimingFields193, {
    covered: true,
    status: "complete",
    deploymentId: DEPLOYMENT_ID,
    outputReleaseId: SNAPSHOT_ID,
    inputHash: "a".repeat(64),
    checkedAt: actualWithTimingFields193["checkedAt"],
    ruleVersion: "2",
    coverage: storedHealthReport().coverage,
    assessedPages: 1,
    environment: "production",
    unpublishedChangesAssessed: false,
    imageFindings: [],
    errors: 1,
    warnings: 1,
    pages: 1,
    findings: [
      {
        ruleId: "link.page_missing",
        severity: "warning",
        pageId: ABOUT_PAGE_ID,
        pageTitle: "About",
        pagePath: "about",
        subject: "/missing",
        detail: "",
      },
      {
        ruleId: "form.archived",
        severity: "error",
        pageId: ABOUT_PAGE_ID,
        pageTitle: "About",
        pagePath: "about",
        subject: STORY_PAGE_ID,
        detail: "Contact",
      },
    ],
  });
  assertTimeCloseTo(Date.parse(actualWithTimingFields193["checkedAt"]), Date.parse("2026-11-04T12:00:00.000Z"));
  assert.ok(progress.some((line) => /Site health \(production, checked 2026-11-04T12:00:00\.000Z\): 1 problem\(s\) and 1 warning\(s\)\. Unpublished changes are outside this report/u.test(line)));
});

test("status says when the deployment log it read is only one page", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    { method: "POST", pattern: READINESS, reply: { state: "PAGE_PUBLISHING_READINESS_STATE_READY",
        navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] }, blockers: [] } },
    {
      method: "GET",
      pattern: DEPLOYMENTS,
      reply: { deployments: [deploymentRecord({ status: "DEPLOYMENT_STATUS_COMPLETED" })], nextPageToken: "more" },
    },
    { method: "GET", pattern: SITE_IMAGES, reply: { images: [], nextPageToken: "", totalImages: 0 } },
    { method: "GET", pattern: SITE_HEALTH, reply: { status: "not_checked" } },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "status" });
  const result = await status(invocation);
  // `total` is what this read returned, not the site's deployment history — the
  // log is unbounded and only its recent end is read.
  assert.equal(result.deployments.total, 1);
  assert.equal(result.deployments.listTruncated, true);
  assert.deepEqual(result.siteHealth, {
    covered: false,
    status: "not_checked",
    reason: "Not checked yet; deploy the site to create a report.",
  });
});

test("deploy --staging reports the report of the release it just staged, and marks what is new", async (context) => {
  // Production's staged_deployment_id is empty in one case and names another release in the other; the read
  // always uses the id of the deployment this run created.
  for (const productionStagedId of [undefined, STAGING_DEPLOYMENT_ID]) {
    await context.test(`production names ${productionStagedId ?? "no staged release"}`, async (site) => {
      const workspace = await fixture(site, healthWorkspaceFiles());
      const wire = api([
        ...healthRoutes({
          production: withHealthTotals(storedHealthReport({
            findings: [healthPageFinding()], images: [healthImageFinding()],
            ...(productionStagedId === undefined ? {} : { stagedDeploymentId: productionStagedId }),
            deploymentId: SNAPSHOT_ID,
          })),
          staged: withHealthTotals(storedHealthReport({
            environment: "staging", deploymentId: DEPLOYMENT_ID,
            // The first is unchanged since production; the second is new.
            findings: [healthPageFinding(), healthPageFinding({ ruleId: "link.page_missing", subject: "/gone" })],
            images: [healthImageFinding()],
          })),
        }),
        ...deployRoutes(),
      ]);
      const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
      const result = await deploy(invocation);

      assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
      assert.deepEqual(healthReads(wire), ["production", DEPLOYMENT_ID]);
      const health = result.siteHealth;
      assert.equal(health.available, true);
      assert.equal(health.environment, "staging");
      assert.equal(health.deploymentId, DEPLOYMENT_ID);
      assert.equal(health.unpublishedChangesAssessed, false);
      assert.deepEqual(health.findings.map((finding) => [finding.rule, finding.file, finding.newSinceProduction]), [
        ["seo.description_missing", HEALTH_PAGE_FILE, false],
        ["link.page_missing", HEALTH_PAGE_FILE, true],
      ]);
      // The unchanged image finding stays listed, with the fix its revision and the page's alt text make.
      assert.equal(health.imageFindings[0].newSinceProduction, false);
      assert.equal(health.imageFindings[0].descriptionRevision, "2");
      assert.equal(health.imageFindings[0].suggestedDescription, "Bird in flight");
      assert.deepEqual(health.comparison, { comparedTo: "production", compared: true, newFindings: 1, newImageFindings: 0 });
      // A warning is reported and never fails the deploy; each new one names its fix.
      const warnings = progress.filter((line) => line.startsWith("Warning:") && line.includes("Fix:"));
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /pages\/about\.md/u);
      assert.equal(result.nextStep, "deploy --production");
    });
  }
});

test("deploy --staging flags a new page for an image already named in production", async (site) => {
  const workspace = await fixture(site, healthWorkspaceFiles());
  const [about] = healthImageFinding().affectedPages;
  const oldImage = healthImageFinding();
  const oldUnresolved = {
    imageId: "feace751-113f-4ca1-aa19-f99855b3053f",
    name: "Legacy image",
    affectedPages: [{ pageId: ABOUT_PAGE_ID, title: "About", path: "about" }],
  };
  const stagedImage = healthImageFinding(IMAGE_ID, {
    affectedPages: [about, {
      pageId: NEW_PAGE_ID, resourceId: resourceIdFor(NEW_PAGE_ID), title: "New use", path: "new-use",
    }],
  });
  const wire = api([
    ...healthRoutes({
      production: withHealthTotals(storedHealthReport({
        deploymentId: SNAPSHOT_ID, images: [oldImage, oldUnresolved],
      })),
      staged: withHealthTotals(storedHealthReport({
        environment: "staging", deploymentId: DEPLOYMENT_ID, images: [stagedImage, oldUnresolved],
      })),
    }),
    ...deployRoutes(),
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  const result = await deploy(invocation);
  const health = result.siteHealth;
  assert.equal(health.imageFindings[0].newSinceProduction, true);
  assert.equal(health.imageFindings[0].affectedPageCount, 2);
  assert.equal(Object.hasOwn(health.imageFindings[1], "newSinceProduction"), false);
  assert.deepEqual(health.comparison, {
    comparedTo: "production", compared: true, newFindings: 0, newImageFindings: 1, imageIdentityComplete: false,
  });
  assert.ok(progress.some((line) => line.includes("Some image uses could not be compared with production")));
});

test("deploy --staging warns when a recorded badge destination is missing", async (site) => {
  const resourceId = resourceIdFor(NEW_PAGE_ID);
  const files = healthWorkspaceFiles();
  files[".taproot-site-manifest.json"].presentation = presentationManifestEntry(
    PRESENTATION_REVISION, { soups: resourceId },
  );
  const workspace = await fixture(site, files);
  const wire = api(deployRoutes());
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });

  const result = await deploy(invocation);

  assert.deepEqual(result.tagDestinationWarnings, {
    items: [{ setting: "tagDestinations", name: "soups", resourceId }],
    count: 1,
  });
  assert.ok(progress.some((line) => /soups.*absent.*plain text/u.test(line)));
  assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
});

test("deploy --staging prints a missing place reviewer ahead of title advice", async (site) => {
  const workspace = await fixture(site, healthWorkspaceFiles());
  const ruleId = "seo.place_review_author_missing";
  const titleAdvice = Array.from({ length: 20 }, (_, index) => healthPageFinding({
    ruleId: "seo.title_short", detail: "5", pageId: crabId(index + 1), pagePath: `blog/p${index}`,
  }));
  const wire = api([
    ...healthRoutes({
      production: storedHealthReport({ deploymentId: SNAPSHOT_ID }),
      staged: withHealthTotals(storedHealthReport({
        environment: "staging", deploymentId: DEPLOYMENT_ID,
        findings: [...titleAdvice, healthPageFinding({ ruleId })],
      })),
    }),
    ...deployRoutes(),
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  const result = await deploy(invocation);

  assert.deepEqual(result.siteHealth.findings.map((finding) => finding.rule), [
    ...titleAdvice.map((finding) => finding.ruleId),
    ruleId,
  ]);
  const warnings = progress.filter((line) => line.startsWith("Warning:") && line.includes("Fix:"));
  assert.equal(warnings.length, 20);
  assert.match(warnings[0], /Google review snippets require a reviewer name/u);
  assert.ok(progress.some((line) => /1 more Site Health finding/u.test(line)));
});

test("deploy --staging and health --staging return the same siteHealth for an empty staged report", async (site) => {
  const workspace = await fixture(site, healthWorkspaceFiles());
  const wire = api([
    ...healthRoutes({
      production: storedHealthReport({ deploymentId: SNAPSHOT_ID, stagedDeploymentId: DEPLOYMENT_ID }),
      staged: storedHealthReport({ environment: "staging", deploymentId: DEPLOYMENT_ID }),
    }),
    ...deployRoutes(),
  ]);
  const deployed = await deploy(invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" }).invocation);
  const read = await runVerb(health, workspace, wire, { deployTarget: "staging" });
  const { schemaVersion, ok, cli, verb, siteId, ...body } = read;
  assert.deepEqual(deployed.siteHealth, body);
  assert.deepEqual(deployed.siteHealth, {
    available: true, status: "complete", environment: "staging", deploymentId: DEPLOYMENT_ID,
    outputReleaseId: SNAPSHOT_ID, checkedAt: "2026-11-04T12:00:00.000Z", ruleVersion: "2",
    coverage: storedHealthReport().coverage, assessedPageCount: 1, errorCount: 0, warningCount: 0, truncated: false,
    unpublishedChangesAssessed: false,
    comparison: { comparedTo: "production", compared: true, newFindings: 0, newImageFindings: 0 },
    findingsTotal: 0, imageFindingsTotal: 0, findings: [], imageFindings: [],
  });
});

test("deploy and health keep all three staged legal link findings when their affected-page lists exceed the budget", async (site) => {
  const workspace = await fixture(site, healthWorkspaceFiles());
  const affectedPages = Array.from({ length: 29 }, (_, index) => ({
    pageId: `77777777-7777-4777-8777-${String(index).padStart(12, "0")}`,
    path: `pages/article-${index}`,
    title: `Example article ${index} ${"long title ".repeat(14).trim()}`,
  }));
  const groups = [
    { ruleId: "link.legal_unpublished", subject: "/legal/privacy" },
    { ruleId: "legal.purpose_unresolved", subject: "privacy" },
    { ruleId: "legal.newsletter_privacy_unmapped", subject: "newsletter" },
  ].map((group) => ({ ...group, affectedPages }));
  const wire = api([
    ...healthRoutes({
      production: storedHealthReport({ deploymentId: SNAPSHOT_ID, stagedDeploymentId: DEPLOYMENT_ID }),
      staged: storedHealthReport({
        environment: "staging", deploymentId: DEPLOYMENT_ID, warningCount: groups.length,
        legalLinks: { groups },
      }),
    }),
    ...deployRoutes(),
  ]);
  const deployed = await deploy(invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" }).invocation);
  const read = await runVerb(health, workspace, wire, { deployTarget: "staging" });
  assert.deepEqual(deployed.siteHealth.legalLinks.map(row => row.rule), groups.map(group => group.ruleId));
  assert.equal(deployed.siteHealth.legalLinksTruncated, undefined);
  // Leave room for the other bounded lists even when all are full on the same successful stage.
  const payload = (bytes) => ["x".repeat(bytes - 4)];
  const full = {
    ...deployed,
    stagingPreview: { ...deployed.stagingPreview, url: STAGING_HANDOFF_URL + "p".repeat(2048) },
    deployment: { ...deployed.deployment, phases: Array.from({ length: 32 }, () => ({
      status: "DEPLOYMENT_STATUS_GENERATING", enteredAt: "2026-12-13T12:00:00.000Z", durationMilliseconds: 100,
    })) },
    redirects: { ...deployed.redirects, total: 28, items: Array(28).fill("r".repeat(996)) },
    tagDestinationWarnings: { items: payload(8 * 1024), truncated: true },
    siteHealth: { ...deployed.siteHealth, findings: payload(12 * 1024), imageFindings: payload(8 * 1024) },
  };
  const fitted = JSON.parse(serializeResult(fitStagingReport(full)));
  assert.equal(fitted.redirects.itemsTruncated, true);
  assert.ok(fitted.redirects.items.length < fitted.redirects.total);
  assert.deepEqual(fitted.siteHealth.legalLinks, deployed.siteHealth.legalLinks);
  assert.equal(fitted.stagingPreview.url, full.stagingPreview.url);
  assert.equal(read.legalLinksTotal, groups.length);
  assert.equal(read.legalLinksTruncated, undefined);
  assert.deepEqual(read.legalLinks.map(({ rule }) => rule), groups.map(({ ruleId }) => ruleId));
  for (const row of read.legalLinks) {
    assert.equal(row.totalPages, affectedPages.length);
    assert.deepEqual(row.affectedPages[0], affectedPages[0]);
    assert.ok(row.affectedPages.length < row.totalPages);
  }
});

test("deploy --staging with no stored report says so, points at health, and reads nothing more", async (site) => {
  const workspace = await fixture(site, healthWorkspaceFiles());
  const wire = api(deployRoutes());
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  const result = await deploy(invocation);
  assert.equal(result.siteHealth.available, false);
  assert.equal(result.siteHealth.status, "not_checked");
  assert.match(result.siteHealth.reason, /health --staging/u);
  assert.ok(progress.some((line) => /health --staging/u.test(line)));
  assert.deepEqual(healthReads(wire), ["production", DEPLOYMENT_ID]);
  assert.equal(wire.matching("GET", SITE_IMAGES).length, 0);
});

test("a failed, denied or contract-invalid health read never fails a completed deploy --staging", async (context) => {
  const staged = (value) => withHealthTotals(storedHealthReport({ environment: "staging", deploymentId: DEPLOYMENT_ID, findings: [healthPageFinding()], ...value }));
  const cases = [
    ["a denied staged read", { production: storedHealthReport(), staged: () => denied() }],
    ["a denied production read", { production: () => denied(), staged: staged() }],
    ["a contract-invalid staged read", { production: storedHealthReport(), staged: () => ({ ...staged(), findings: {} }) }],
  ];
  for (const [name, routes] of cases) {
    await context.test(name, async (site) => {
      const workspace = await fixture(site, healthWorkspaceFiles());
      const wire = api([...healthRoutes(routes), ...deployRoutes()]);
      const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
      const result = await deploy(invocation);
      assert.equal(result.ok, true);
      assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
      assert.equal(result.siteHealth.available, false);
      assert.equal(typeof result.siteHealth.reason, "string");
      assert.ok(progress.some((line) => line.startsWith("Warning:") && /health --staging/u.test(line)));
      assert.equal(result.nextStep, "deploy --production");
    });
  }
});

test("a local source that converts but cannot be walked never fails a completed deploy --staging", async (site) => {
  const depth = 20_000;
  const workspace = await fixture(site, {
    ...healthWorkspaceFiles(),
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.pm.json" }]),
    "pages/about.pm.json": `{"type":"doc","content":[{"type":"paragraph","attrs":{"deep":${"[".repeat(depth)}${"]".repeat(depth)}}}]}`,
  });
  const wire = api([
    ...healthRoutes({
      production: storedHealthReport({ deploymentId: SNAPSHOT_ID }),
      staged: withHealthTotals(storedHealthReport({ environment: "staging", deploymentId: DEPLOYMENT_ID, images: [healthImageFinding()] })),
    }),
    ...deployRoutes(),
  ]);
  const result = await deploy(invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" }).invocation);
  assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
  // The page contributes no alt text, and the image is still reported with its fix.
  assert.equal(result.siteHealth.available, true);
  assert.equal(result.siteHealth.imageFindings[0].needsDescription, true);
});

test("an unexpected error inside the health read never fails a completed deploy --staging", async (site) => {
  const workspace = await fixture(site, healthWorkspaceFiles());
  const wire = api(deployRoutes());
  const { invocation, progress } = await sessionWithBrokenHealth(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  const result = await deploy(invocation);
  assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
  assert.equal(result.siteHealth.available, false);
  assert.match(result.siteHealth.reason, /unexpected/u);
  assert.ok(progress.some((line) => line.startsWith("Warning:") && /health --staging/u.test(line)));
  assert.ok(!JSON.stringify(result).includes("private detail") && !progress.join("\n").includes("private detail"));
  assert.equal(result.nextStep, "deploy --production");
});

test("an unexpected error inside the staged health read never fails status", async (site) => {
  const workspace = await fixture(site);
  const productionOnly = api([
    { method: "POST", pattern: READINESS, reply: { state: "PAGE_PUBLISHING_READINESS_STATE_READY", navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] }, blockers: [] } },
    { method: "GET", pattern: DEPLOYMENTS, reply: { deployments: [], nextPageToken: "" } },
    { method: "GET", pattern: SITE_IMAGES, reply: { images: [], nextPageToken: "", totalImages: 0 } },
    ...healthRoutes({ production: storedHealthReport({ stagedDeploymentId: STAGING_DEPLOYMENT_ID }) }),
  ]);
  const { invocation, progress } = invoke(workspace, productionOnly, { verb: "status" });
  const session = await openSession(invocation);
  const client = new Proxy(session.client, {
    get(target, property) {
      if (property === "request") {
        return async (requestPath, options) => {
          if (/\/health\?/u.test(requestPath)) throw new TypeError("unexpected failure");
          return await target.request(requestPath, options);
        };
      }
      const value = target[property];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const result = await status({ ...invocation, resolvedSession: { ...session, client } });
  assert.equal(result.stagedSiteHealth.available, false);
  assert.match(result.stagedSiteHealth.reason, /unexpected/u);
  assert.equal(result.siteHealth.covered, true);
  assert.ok(progress.some((line) => line.startsWith("Warning:")));
});

test("deploy --staging lists every staged warning as not compared when production has no report", async (site) => {
  const workspace = await fixture(site, healthWorkspaceFiles());
  const wire = api([
    ...healthRoutes({
      production: { status: "not_checked" },
      staged: withHealthTotals(storedHealthReport({
        environment: "staging", deploymentId: DEPLOYMENT_ID, findings: [healthPageFinding()], images: [healthImageFinding()],
      })),
    }),
    ...deployRoutes(),
  ]);
  // Production has nothing to name, so the staged id comes from the deployment this run created.
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  const { siteHealth } = await deploy(invocation);
  assert.equal(siteHealth.comparison.compared, false);
  assert.ok([...siteHealth.findings, ...siteHealth.imageFindings].every((item) => !Object.hasOwn(item, "newSinceProduction")));
  assert.ok(progress.some((line) => /not compared/u.test(line)));
  assert.equal(progress.filter((line) => line.startsWith("Warning:") && line.includes("Fix:")).length, 2);
});

test("a maximal staged report with a full redirects block keeps the deploy result under the bound", async (site) => {
  const workspace = await fixture(site, healthWorkspaceFiles());
  const entries = Array.from({ length: 80 }, (_ignored, index) => ({
    path: `/r${index}-${"a".repeat(380)}`, target: `/t${index}-${"b".repeat(380)}`, status: 301,
  }));
  const findings = Array.from({ length: 200 }, (_ignored, index) => healthPageFinding({ subject: `/missing-${index}-${"x".repeat(150)}`, pageTitle: "T".repeat(150) }));
  const images = Array.from({ length: 200 }, (_ignored, index) => healthImageFinding(
    `${String(index + 1).padStart(8, "0")}-0000-4000-8000-000000000000`,
    { name: "N".repeat(150), affectedPages: Array.from({ length: 12 }, (_page, page) => ({ pageId: `${String(page + 1).padStart(8, "1")}-0000-4000-8000-000000000000`, title: "P", path: `p${page}` })) },
  ));
  const wire = api([
    { method: "GET", pattern: REDIRECT_MAP, reply: { siteId: SITE_ID, stagingDeploymentId: DEPLOYMENT_ID, outputReleaseId: NEW_RELEASE, revision: REDIRECT_REVISION, entries } },
    { method: "GET", pattern: /^\/r\d+-a+$/u, reply: () => new Response(null, { status: 301, headers: { location: "/elsewhere" } }) },
    ...healthRoutes({
      production: { ...withHealthTotals(storedHealthReport({ deploymentId: SNAPSHOT_ID })), truncated: false },
      staged: { ...withHealthTotals(storedHealthReport({ environment: "staging", deploymentId: DEPLOYMENT_ID, findings, images })), truncated: true, warningCount: 400 },
      imageRevisions: Object.fromEntries(images.map((image) => [image.imageId, "1"])),
    }),
    ...deployRoutes(),
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  const result = await deploy(invocation);
  assert.equal(result.redirects.itemsTruncated, true);
  assert.equal(result.siteHealth.findingsTruncated, true);
  assert.equal(result.siteHealth.imageFindingsTruncated, true);
  assert.equal(result.siteHealth.findingsTotal, 200);
  assert.ok(Buffer.byteLength(JSON.stringify(result), "utf8") < LIMITS.githubOutputBytes);
  assert.ok(Buffer.byteLength(JSON.stringify(result.siteHealth.findings), "utf8") <= 12 * 1024);
  assert.ok(Buffer.byteLength(JSON.stringify(result.siteHealth.imageFindings), "utf8") <= 8 * 1024);
});

test("deploy --staging on a managed Docs site reports siteHealth as not covered and reads no report", async (site) => {
  const workspace = await fixture(site, {}, { config: { authoringSurface: "docs-presentation" } });
  const wire = api(deployRoutes());
  const result = await deploy(
    invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", surface: "docs-presentation" }).invocation,
  );
  assert.equal(result.siteHealth.covered, false);
  assert.equal(typeof result.siteHealth.reason, "string");
  assert.equal(wire.matching("GET", SITE_HEALTH).length, 0);
});

test("status reports the staged release's report as a summary in each of its four forms", async (context) => {
  const base = (staged) => [
    { method: "POST", pattern: READINESS, reply: { state: "PAGE_PUBLISHING_READINESS_STATE_READY", navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] }, blockers: [] } },
    { method: "GET", pattern: DEPLOYMENTS, reply: { deployments: [], nextPageToken: "" } },
    { method: "GET", pattern: SITE_IMAGES, reply: { images: [], nextPageToken: "", totalImages: 0 } },
    ...healthRoutes(staged),
  ];
  await context.test("a staged report", async (site) => {
    const workspace = await fixture(site);
    const wire = api(base({
      production: storedHealthReport({ stagedDeploymentId: STAGING_DEPLOYMENT_ID }),
      staged: withHealthTotals(storedHealthReport({
        environment: "staging", deploymentId: STAGING_DEPLOYMENT_ID, findings: [healthPageFinding()], images: [healthImageFinding()],
      })),
    }));
    const result = await status(invoke(workspace, wire, { verb: "status" }).invocation);
    assert.deepEqual(healthReads(wire), ["production", STAGING_DEPLOYMENT_ID]);
    assert.equal(result.stagedSiteHealth.available, true);
    assert.equal(result.stagedSiteHealth.status, "complete");
    assert.equal(result.stagedSiteHealth.deploymentId, STAGING_DEPLOYMENT_ID);
    assert.equal(result.stagedSiteHealth.warnings, 2);
    assert.equal(result.stagedSiteHealth.errors, 0);
    assert.match(result.stagedSiteHealth.details, /health --staging/u);
    assert.equal(Object.hasOwn(result.stagedSiteHealth, "findings"), false);
    // The production summary is the one it always was.
    assert.equal(result.siteHealth.covered, true);
  });
  await context.test("no staged report", async (site) => {
    const workspace = await fixture(site);
    const wire = api(base({ production: storedHealthReport() }));
    const result = await status(invoke(workspace, wire, { verb: "status" }).invocation);
    assert.equal(result.stagedSiteHealth.available, false);
    assert.equal(typeof result.stagedSiteHealth.reason, "string");
    assert.deepEqual(healthReads(wire), ["production"]);
  });
  await context.test("a failed staged read", async (site) => {
    const workspace = await fixture(site);
    const wire = api(base({
      production: storedHealthReport({ stagedDeploymentId: STAGING_DEPLOYMENT_ID }),
      staged: () => denied(),
    }));
    const { invocation, progress } = invoke(workspace, wire, { verb: "status" });
    const result = await status(invocation);
    assert.equal(result.stagedSiteHealth.available, false);
    assert.ok(progress.some((line) => line.startsWith("Warning:")));
    assert.equal(result.siteHealth.covered, true);
  });
  await context.test("a managed Docs site", async (site) => {
    const workspace = await fixture(site, {}, { config: { authoringSurface: "docs-presentation" } });
    const wire = api(base({ production: storedHealthReport() }));
    const result = await status(invoke(workspace, wire, { verb: "status", surface: "docs-presentation" }).invocation);
    assert.equal(result.stagedSiteHealth.covered, false);
    assert.equal(wire.matching("GET", SITE_HEALTH).length, 0);
  });
});

test("status bounds the image findings it lists and says so", async (site) => {
  const workspace = await fixture(site);
  const images = Array.from({ length: 200 }, (_ignored, index) => healthImageFinding(
    `${String(index + 1).padStart(8, "0")}-0000-4000-8000-000000000000`,
    { name: "N".repeat(150), affectedPages: Array.from({ length: 12 }, (_page, page) => ({ pageId: `${String(page + 1).padStart(8, "1")}-0000-4000-8000-000000000000`, title: "P".repeat(60), path: `p${page}` })) },
  ));
  const wire = api([
    { method: "POST", pattern: READINESS, reply: { state: "PAGE_PUBLISHING_READINESS_STATE_READY", navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] }, blockers: [] } },
    { method: "GET", pattern: DEPLOYMENTS, reply: { deployments: [], nextPageToken: "" } },
    { method: "GET", pattern: SITE_IMAGES, reply: { images: [], nextPageToken: "", totalImages: 0 } },
    ...healthRoutes({ production: { ...withHealthTotals(storedHealthReport({ images })), truncated: true, warningCount: 300 } }),
  ]);
  const result = await status(invoke(workspace, wire, { verb: "status" }).invocation);
  assert.equal(result.siteHealth.imageFindingsTruncated, true);
  assert.ok(result.siteHealth.imageFindings.length > 0 && result.siteHealth.imageFindings.length < 200);
  assert.ok(Buffer.byteLength(JSON.stringify(result), "utf8") < LIMITS.githubOutputBytes);
});

test("site health precheck: plain validate skips the image rule with a reason, makes no request, and stays offline", async (site) => {
  const workspace = await fixture(site, crabWorkspace());
  const { exitCode, result, stderr } = await runSite(workspace, ["validate"]);
  assert.equal(exitCode, 0, stderr);
  assert.equal(result.offline, true);
  assert.ok(result.siteChecks.ranOffline.includes(IMAGE_RULE));
  assert.ok(!result.siteChecks.checkedBySite.includes(IMAGE_RULE));
  assert.ok(result.siteChecks.skipped.includes(IMAGE_RULE));
  assert.equal(result.siteChecks.imageCheckReason.code, "not_requested");
  assert.match(result.siteChecks.imageCheckReason.message, /validate --site|pages push --dry-run/u);
  assert.equal(Object.hasOwn(result, "imageFindings"), false);
  assert.equal(Object.hasOwn(result, "notInSiteLibrary"), false);
});

test("site health precheck: validate --site skips a decoration-only image and still flags a content image (TR01421)", async (site) => {
  const decorationId = crabId(1);
  const contentId = crabId(2);
  const band = {
    type: "doc",
    content: [
      {
        type: "section",
        attrs: { decoration: { image: { imageId: decorationId, src: "", urls: [], width: 10, height: 10 } } },
        content: [{ type: "paragraph", content: [{ type: "text", text: "A decorated band." }] }],
      },
      { type: "taprootImage", attrs: { imageId: contentId, src: "", urls: [], width: 10, height: 10, alt: "Crab dish" } },
    ],
  };
  const workspace = await fixture(site, crabWorkspace(0, { files: { "pages/index.pm.json": band } }));
  const library = { [decorationId]: {}, [contentId]: {} };
  const { exitCode, result, stderr } = await runSite(workspace, ["validate", "--site"], [imageReadRoute(library)]);
  assert.equal(exitCode, 0, stderr);
  assert.deepEqual(result.imageFindings.items.map((finding) => finding.imageId), [contentId]);
  assert.deepEqual(result.notInSiteLibrary, { total: 0, items: [] });
});

test("site health precheck: validate of a directory gives the directory_argument reason", async (site) => {
  const workspace = await fixture(site, crabWorkspace());
  const { exitCode, result, stderr } = await runSite(workspace, ["validate", workspace.workspaceDir]);
  assert.equal(exitCode, 0, stderr);
  assert.equal(result.siteChecks.imageCheckReason.code, "directory_argument");
  assert.match(result.siteChecks.imageCheckReason.message, /validate --site.*from the workspace|pages push --dry-run/u);
  assert.ok(result.siteChecks.skipped.includes(IMAGE_RULE));
});

test("site health precheck: validate --site reports the nine undescribed Happy Crab images with exact fixes", async (context) => {
  const plain = await runSite(await fixture(context, crabWorkspace()), ["validate"]);
  // Whatever the wire says for an image with no description: an empty text, null, or the field absent.
  for (const [name, defaultDescription] of [["an empty default", ""], ["a null default", null], ["no default field", undefined]]) {
    await context.test(name, async (site) => {
      const workspace = await fixture(site, crabWorkspace());
      const library = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [crabId(index + 1), { defaultDescription }]));
      const { exitCode, result, stderr, wire } = await runSite(workspace, ["validate", "--site"], [imageReadRoute(library)]);
      assert.equal(exitCode, 0, stderr);
      assert.equal(result.offline, false);
      assert.equal(result.imageFindings.total, 9);
      assert.equal(result.imageFindings.items.length, 9);
      assert.equal(Object.hasOwn(result.imageFindings, "truncated"), false);
      assert.deepEqual(result.notInSiteLibrary, { total: 0, items: [] });
      assert.deepEqual(result.imageFindings.items.map((finding) => finding.imageId), Array.from({ length: 9 }, (_, index) => crabId(index + 1)));
      const [first] = result.imageFindings.items;
      assert.deepEqual(first.affectedPages, [{ path: "happy-crab", title: "Happy Crab", file: "pages/crab.md" }]);
      assert.equal(first.suggestedDescription, "Crab dish 1");
      assert.equal(first.fix, `taproot-site media images describe ${crabId(1)} --description='Crab dish 1' --if-missing`);
      // The rule ran, and the findings counts are the offline ones.
      assert.ok(!(result.siteChecks.skipped ?? []).includes(IMAGE_RULE));
      assert.equal(Object.hasOwn(result.siteChecks, "imageCheckReason"), false);
      assert.deepEqual(result.findings, plain.result.findings);
      assert.equal(wire.matching("GET", SITE_IMAGES).length, 1);
      assert.equal(wire.calls.length, 1);
      assert.equal(stderr.split("\n").filter((line) => line.startsWith("Warning: image ")).length, 9);
      assert.match(stderr, /reading the site's image records without mutation/u);
    });
  }
});

test("site health precheck: validate --site leaves out described images and lists ids the site did not return", async (site) => {
  const workspace = await fixture(site, crabWorkspace(9));
  const library = {
    ...undescribed(9),
    [crabId(1)]: { defaultDescription: "Already described" },
    [crabId(2)]: { defaultDescription: "Also described" },
  };
  delete library[crabId(9)];
  const { exitCode, result } = await runSite(workspace, ["validate", "--site"], [imageReadRoute(library)]);
  assert.equal(exitCode, 0);
  assert.deepEqual(result.imageFindings.items.map((finding) => finding.imageId), [3, 4, 5, 6, 7, 8].map(crabId));
  // Not in the library: no finding, and not a failure.
  assert.deepEqual(result.notInSiteLibrary, { total: 1, items: [crabId(9)] });
});

test("site health precheck: a copied video poster is not reported, because the read asks for library images only", async (site) => {
  const posterId = "00000000-0000-4000-8000-0000000000e0";
  const image = (imageId, alt) => ({ type: "taprootImage", attrs: { imageId, src: "", urls: [], alt } });
  const workspace = await fixture(site, wholeWorkspace({
    files: {
      ".taproot-site-media.json": crabMedia(1),
      "pages/about.md": PLAIN_ABOUT,
      // A page pulled after a push copied its video's thumbnail: the poster is an owned image no library lists.
      "pages/video.pm.json": { type: "doc", content: [image(crabId(1), "A crab"), image(posterId, "")] },
    },
  }));
  const manifest = JSON.parse(await readFile(workspacePath(workspace, ".taproot-site-manifest.json"), "utf8"));
  manifest.pages.push({ workspaceMode: "editable", pageId: STORY_PAGE_ID, resourceId: resourceIdFor(STORY_PAGE_ID), path: "video", title: "Video", description: "A page with a video.", status: "PAGE_STATUS_PUBLISHED", templateType: "TEMPLATE_TYPE_FREE_FORM", file: "pages/video.pm.json" });
  await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), `${JSON.stringify(manifest)}\n`);
  // The server's two answers: every purpose by default, the library only when asked.
  const requests = [];
  const route = {
    method: "GET",
    pattern: SITE_IMAGES,
    reply: (call) => {
      requests.push(call.query.get("libraryOnly"));
      const asked = call.query.getAll("imageIds");
      const library = call.query.get("libraryOnly") === "true";
      return {
        images: asked
          .filter((id) => id === crabId(1) || (id === posterId && !library))
          .map((id) => libraryImage(id)),
      };
    },
  };
  const { exitCode, result, stderr } = await runSite(workspace, ["validate", "--site"], [route]);
  assert.equal(exitCode, 0, stderr);
  assert.deepEqual(requests, ["true"]);
  // No finding, and so no describe command the server would refuse, for the poster; it is not in the library.
  assert.deepEqual(result.imageFindings.items.map((finding) => finding.imageId), [crabId(1)]);
  assert.deepEqual(result.notInSiteLibrary, { total: 1, items: [posterId] });
  const push = await runSite(workspace, ["pages", "push", "--dry-run"], [...pushRoutes({ live: [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" }), pageSummary({ pageId: STORY_PAGE_ID, path: "video", title: "Video" })] }), route]);
  assert.equal(push.exitCode, 0, push.stderr);
  assert.deepEqual(push.result.siteHealthPrecheck.imageFindings.items.map((finding) => finding.imageId), [crabId(1)]);
});

test("site health precheck: a failed read skips the rule with read_failed, and partly failed batches report what was read", async (context) => {
  await context.test("every batch failed", async (site) => {
    const workspace = await fixture(site, crabWorkspace(9));
    const { exitCode, result, stderr } = await runSite(workspace, ["validate", "--site"], [imageReadRoute(undescribed(9), { failFirst: 5 })]);
    assert.equal(exitCode, 0, stderr);
    assert.ok(result.siteChecks.skipped.includes(IMAGE_RULE));
    assert.equal(result.siteChecks.imageCheckReason.code, "read_failed");
    assert.equal(Object.hasOwn(result, "imageFindings"), false);
    assert.match(stderr, /^Warning: 9 image\(s\) could not be read/mu);
  });
  await context.test("one batch of two failed", async (site) => {
    const workspace = await fixture(site, crabWorkspace(150));
    const { exitCode, result, stderr } = await runSite(workspace, ["validate", "--site"], [imageReadRoute(undescribed(150), { failFirst: 1 })]);
    assert.equal(exitCode, 0, stderr);
    assert.equal(result.siteChecks.imageCheckReason.code, "read_partly_failed");
    assert.ok(result.siteChecks.skipped.includes(IMAGE_RULE));
    // The 50 images of the batch that was read are reported; the 100 of the failed batch are in neither list.
    assert.equal(result.imageFindings.total, 50);
    assert.equal(result.notInSiteLibrary.total, 0);
  });
});

test("a share image is checked for its size and description by validate --site, and skipped without it (TR01666)", async (site) => {
  const about = "---\ntitle: About us\npath: about\nshareImage: media/crab-1.png\n---\n\nPlain.\n";
  const workspace = await fixture(site, crabWorkspace(1, { files: { "pages/about.md": about, "pages/crab.md": PLAIN_ABOUT.replace("path: about", "path: crab") } }));

  const plain = await runSite(workspace, ["validate"]);
  assert.equal(plain.exitCode, 0, plain.stderr);
  assert.ok(plain.result.siteChecks.skipped.includes("seo.share_image_shape"));

  const { exitCode, result, stderr } = await runSite(workspace, ["validate", "--site"], [imageReadRoute(undescribed(1))]);
  assert.equal(exitCode, 0, stderr);
  assert.ok(result.siteChecks.ranOffline.includes("seo.share_image_shape"));
  assert.equal(result.siteChecks.skipped?.includes("seo.share_image_shape") ?? false, false);
  assert.deepEqual(result.shareImageFindings.items, [
    { rule: "seo.share_image_shape", severity: "warning", file: "pages/about.md", path: "about", imageId: crabId(1), detail: "small" },
  ]);
  // The share image is placed like a cover, so its missing description is reported.
  assert.deepEqual(result.imageFindings.items.map((finding) => finding.imageId), [crabId(1)]);
  assert.match(stderr, /^Warning: pages\/about\.md has a share image smaller than 1200/mu);
});

test("site health precheck: a rejected key fails validate --site with the server's refusal", async (site) => {
  const workspace = await fixture(site, crabWorkspace(3));
  const { exitCode, result } = await runSite(workspace, ["validate", "--site"], [imageReadRoute(undescribed(3), { failFirst: 9, failStatus: 401 })]);
  assert.equal(exitCode, 1);
  assert.equal(result.error.refusal, "credential_rejected");
});

test("site health precheck: validate --site refuses a directory or --init before reading anything", async (site) => {
  const workspace = await fixture(site, crabWorkspace(3));
  for (const [arguments_, field] of [[["validate", "--site", workspace.workspaceDir], "fixturePath"], [["validate", "--site", "--init", "exported"], "init"], [["validate", "--site", "--init"], "init"]]) {
    const { exitCode, result } = await runSite(workspace, arguments_);
    assert.equal(exitCode, 2, arguments_.join(" "));
    assert.equal(result.error.code, "validate.site_needs_workspace");
    assert.equal(result.error.field, field);
  }
});

test("site health precheck: an explicit --config reaches the --site refusal for a directory", async (site) => {
  const workspace = await fixture(site, crabWorkspace(3));
  for (const trailing of [["somewhere"], ["--init", "somewhere"], ["--init"]]) {
    const { exitCode, result } = await runSite(workspace, ["--config", workspace.configPath, "validate", "--site", ...trailing]);
    assert.equal(exitCode, 2, trailing.join(" "));
    assert.equal(result.error.code, "validate.site_needs_workspace");
  }
});

test("site health precheck: validate --site reads the images of the configuration it validated, not a reread one", async (site) => {
  const workspace = await fixture(site, crabWorkspace(3));
  // The selected site is switched while the pages are being converted, as another terminal's `use` would.
  let switched = false;
  const content = {
    ...REAL_CONTENT,
    markdownToProseMirror: async (...arguments_) => {
      if (!switched) {
        switched = true;
        await writeFile(workspace.configPath, `${JSON.stringify({ configVersion: 1, siteId: OTHER_SITE_ID, workspaceDir: "site" })}\n`);
      }
      return await REAL_CONTENT.markdownToProseMirror(...arguments_);
    },
  };
  const { exitCode, result, wire, stderr } = await runSite(workspace, ["validate", "--site"], [imageReadRoute(undescribed(3))], { content });
  assert.equal(exitCode, 0, stderr);
  assert.equal(switched, true);
  assert.equal(result.siteId, SITE_ID);
  assert.equal(result.imageFindings.total, 3);
  const [read] = wire.matching("GET", SITE_IMAGES);
  assert.ok(read.pathname.includes(SITE_ID), read.pathname);
  assert.ok(!read.pathname.includes(OTHER_SITE_ID), read.pathname);
});

test("site health precheck: validate --site fails to open a session with no sign-in, but only after the workspace's own problems", async (site) => {
  const withImages = await fixture(site, crabWorkspace(3));
  const noSignIn = await runSite(withImages, ["validate", "--site"], [imageReadRoute(undescribed(3))], { environment: { TAPROOT_SITE_KEY: undefined } });
  assert.equal(noSignIn.exitCode, 1);
  assert.match(noSignIn.result.error.code, /^auth\./u);
  assert.equal(noSignIn.wire.calls.length, 0);

  // Problems in the workspace are reported first, before any credential error.
  const broken = await fixture(site, wholeWorkspace({ files: { ...BROKEN_PAGES, ".taproot-site-media.json": crabMedia(3) } }));
  const problems = await runSite(broken, ["validate", "--site"], [imageReadRoute(undescribed(3))], { environment: { TAPROOT_SITE_KEY: undefined } });
  assert.equal(problems.exitCode, 1);
  assert.ok(problems.result.error.problems.length > 0);
  assert.doesNotMatch(problems.result.error.code, /^auth\./u);
});

test("site health precheck: a workspace placing no images opens no session and reads nothing", async (site) => {
  const workspace = await fixture(site, wholeWorkspace({ files: { "pages/about.md": PLAIN_ABOUT } }));
  // No wire at all: any request fails the run, and no key is set, so a session could not open either.
  const { exitCode, result, stderr } = await runSite(workspace, ["validate", "--site"], undefined, { environment: { TAPROOT_SITE_KEY: undefined } });
  assert.equal(exitCode, 0, stderr);
  assert.equal(result.offline, true);
  assert.ok(!(result.siteChecks.skipped ?? []).includes(IMAGE_RULE));
  assert.deepEqual(result.imageFindings, { total: 0, items: [] });
  assert.match(stderr, /places no images, so the site was not read/u);
});

test("site health precheck: a managed Docs workspace gets the docs_site reason and no read", async (context) => {
  await context.test("by configuration", async (site) => {
    const workspace = await fixture(site, crabWorkspace(3), { config: { authoringSurface: "docs-presentation" } });
    const { exitCode, result } = await runSite(workspace, ["validate", "--site"], undefined);
    assert.equal(exitCode, 0);
    assert.equal(result.siteChecks.imageCheckReason.code, "docs_site");
    assert.equal(result.offline, true);
  });
  await context.test("by a settings-only manifest the configuration does not describe", async (site) => {
    const files = crabWorkspace(3);
    files[".taproot-site-manifest.json"] = { ...files[".taproot-site-manifest.json"], authoringSurface: "docs-presentation" };
    const workspace = await fixture(site, files);
    const { exitCode, result } = await runSite(workspace, ["validate", "--site"], undefined);
    assert.equal(exitCode, 0);
    assert.equal(result.imageCheckReason.code, "docs_site");
    assert.deepEqual(result.siteChecks, {
      ranOffline: ["footer.word_breaks", "brand.logo_on_surface"],
      skipped: ["footer.word_breaks", "brand.logo_on_surface"],
    });
    assert.equal(result.findings.total, 0);
    assert.equal(result.offline, true);
  });
});

test("site health precheck: only validate --site writes GITHUB_OUTPUT, including when its usage is refused", async (site) => {
  const workspace = await fixture(site, crabWorkspace(3));
  const output = path.join(workspace.root, "github-output.txt");
  await writeFile(output, "");
  const plain = await runSite(workspace, ["validate"], undefined, { environment: { GITHUB_OUTPUT: output } });
  assert.equal(plain.exitCode, 0);
  assert.equal(await readFile(output, "utf8"), "");

  const live = await runSite(workspace, ["validate", "--site"], [imageReadRoute(undescribed(3))], { environment: { GITHUB_OUTPUT: output } });
  assert.equal(live.exitCode, 0, live.stderr);
  const written = await readFile(output, "utf8");
  assert.match(written, /imageFindings/u);
  assert.doesNotMatch(written, /previewUrl/u);

  await writeFile(output, "");
  const refused = await runSite(workspace, ["validate", "--site", "somewhere"], undefined, { environment: { GITHUB_OUTPUT: output } });
  assert.equal(refused.exitCode, 2);
  assert.match(await readFile(output, "utf8"), /validate\.site_needs_workspace/u);
});

test("site health precheck: a result that leaves 2 KiB of headroom still fits with 200 undescribed images, truncated", async (site) => {
  const target = LIMITS.githubOutputBytes - 2048;
  const base = (result) => {
    const copy = structuredClone(result);
    delete copy.imageFindings;
    delete copy.notInSiteLibrary;
    return Buffer.byteLength(JSON.stringify(copy), "utf8");
  };
  // 200 pages with long file names fill `validated.pages.items`, which is bounded by count and not by bytes. A name
  // component is limited by the file system, so the length is spread over two directory names.
  const directoryPrefix = `pages/${"n".repeat(190)}/`;
  const build = async (innerLength, extra = 0) => {
    const files = { ".taproot-site-media.json": crabMedia(200), "pages/about.md": PLAIN_ABOUT };
    for (let index = 1; index <= 200; index += 1) {
      // Numeric prefixes keep the order stable. Spread the remainder across the first reported directories so
      // tuning cannot push one file-system path component over its length limit.
      const directory = `${directoryPrefix}${String(index).padStart(3, "0")}${"m".repeat(innerLength + (index <= extra ? 1 : 0))}`;
      // Every generated page has complete metadata, so these long paths appear only in `validated.pages.items`.
      // Otherwise the byte-capped findings change size as paths grow and invalidate the linear tuning below.
      const metadata = `title: The image gallery page number ${index}\npath: p${index}\n`
        + "description: A complete description of this image gallery page, with enough detail for a useful search preview.";
      files[`${directory}/p-${String(index).padStart(3, "0")}.md`] =
        `---\n${metadata}\n---\n\n# Heading ${index}\n\n![Alt ${index}](media/crab-${index}.png)\n`;
    }
    const workspace = await fixture(site, wholeWorkspace({ files }));
    return await runSite(workspace, ["validate", "--site"], [imageReadRoute(undescribed(200))]);
  };
  // Count the growing entries actually kept by the report; its first 200 include pre-existing workspace pages.
  const measuring = await build(1);
  assert.equal(measuring.exitCode, 0, measuring.stderr);
  const growingEntries = measuring.result.validated.pages.items.filter(item => item.file.startsWith(directoryPrefix)).length;
  assert.ok(growingEntries > 0);
  const innerLength = 1 + Math.floor((target - base(measuring.result)) / growingEntries);
  assert.ok(innerLength > 1 && innerLength < 240, `inner length ${innerLength}`);
  const near = await build(innerLength);
  const remainder = target - base(near.result);
  assert.ok(remainder >= 0 && remainder < growingEntries, `remaining bytes ${remainder}`);
  const tuned = await build(innerLength, remainder);
  assert.equal(tuned.exitCode, 0, tuned.stderr);
  assert.equal(base(tuned.result), target);
  assert.ok(Buffer.byteLength(tuned.stdout, "utf8") <= LIMITS.githubOutputBytes);
  // 200 images with a 12 KiB budget: the findings are cut to what fits, and every total is intact.
  assert.equal(tuned.result.imageFindings.total, 200);
  assert.equal(tuned.result.imageFindings.truncated, true);
  assert.ok(tuned.result.imageFindings.items.length > 0);
});

test("site health precheck: pages push --dry-run and pages push report the same nine undescribed images and exit 0", async (context) => {
  for (const [name, arguments_] of [["dry run", ["pages", "push", "--dry-run"]], ["push", ["pages", "push"]]]) {
    await context.test(name, async (site) => {
      const workspace = await fixture(site, crabWorkspace(9));
      const { exitCode, result, stderr, wire } = await runSite(workspace, arguments_, [...pushRoutes(), imageReadRoute(undescribed(9))]);
      assert.equal(exitCode, 0, stderr);
      const block = result.siteHealthPrecheck;
      assert.equal(block.status, "checked");
      assert.equal(block.checkedPages, result.pages.total);
      assert.deepEqual(block.skipped, []);
      assert.equal(block.imageFindings.total, 9);
      assert.deepEqual(block.imageFindings.items.map((finding) => finding.imageId), Array.from({ length: 9 }, (_, index) => crabId(index + 1)));
      assert.equal(block.imageFindings.items[0].fix,
        `taproot-site media images describe ${crabId(1)} --description='Crab dish 1' --if-missing`);
      assert.deepEqual(block.imageFindings.items[0].affectedPages, [{ path: "happy-crab", title: "Happy Crab", file: "pages/crab.md" }]);
      assert.deepEqual(block.notInSiteLibrary, { total: 0, items: [] });
      // One read for all nine ids, taken once, and a warning is never a refusal.
      assert.equal(wire.matching("GET", SITE_IMAGES).length, 1);
      assert.equal(stderr.split("\n").filter((line) => line.startsWith("Warning: image ")).length, 9);
      if (arguments_.includes("--dry-run")) assert.deepEqual(writes(wire), []);
      else assert.ok(writes(wire).length > 0);
    });
  }
});

test("site health precheck: a second pages push with every page unchanged still reports the images", async (site) => {
  const markdown = "---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\n![Hero](media/hero.png)\n\nHello.\n";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    ".taproot-site-media.json": {
      mediaManifestVersion: 2, siteId: SITE_ID,
      media: { "media/hero.png": { imageId: IMAGE_ID, width: 10, height: 10, alt: "Hero", src: "", urls: [] } },
    },
    "pages/about.md": markdown,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const routes = [...trackedRoutes(state), imageReadRoute({ [IMAGE_ID]: {} })];
  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  const first = await runSite(workspace, ["pages", "push"], routes);
  assert.equal(first.exitCode, 0, first.stderr);
  assert.equal(first.result.siteHealthPrecheck.imageFindings.total, 1);

  await pull(invoke(workspace, api(routes), { verb: "pull" }).invocation);
  const idle = await runSite(workspace, ["pages", "push"], routes);
  assert.equal(idle.result.pages.unchanged, 1);
  assert.equal(idle.result.pages.updated + idle.result.pages.created, 0);
  // The check covers every page the command selected, sent or not.
  assert.equal(idle.result.siteHealthPrecheck.checkedPages, 1);
  assert.equal(idle.result.siteHealthPrecheck.imageFindings.total, 1);
  assert.equal(idle.result.siteHealthPrecheck.imageFindings.items[0].suggestedDescription, "Hero");

  // Under apply the plan already holds the pages, so there is no check and no read.
  const reads = idle.wire.matching("GET", SITE_IMAGES).length;
  const wire = api(routes);
  const { invocation } = invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT, plannedPages: new Map() });
  const applied = await pagesPush(invocation);
  assert.equal(Object.hasOwn(applied, "siteHealthPrecheck"), false);
  assert.equal(wire.matching("GET", SITE_IMAGES).length, 0);
  assert.equal(reads, 1);
});

test("site health precheck: described images report none, and a page never pushed gets the same findings", async (site) => {
  const workspace = await fixture(site, crabWorkspace(9));
  const described = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [crabId(index + 1), { defaultDescription: "Described" }]));
  const none = await runSite(workspace, ["pages", "push", "--dry-run"], [...pushRoutes(), imageReadRoute(described)]);
  assert.equal(none.exitCode, 0, none.stderr);
  assert.equal(none.result.siteHealthPrecheck.imageFindings.total, 0);
  assert.equal(none.result.siteHealthPrecheck.status, "checked");
  // pages/crab.md has no manifest entry (it was never pulled or pushed), and still reports.
  const never = await runSite(workspace, ["pages", "push", "--dry-run"], [...pushRoutes(), imageReadRoute(undescribed(9))]);
  assert.equal(never.result.siteHealthPrecheck.imageFindings.items[0].suggestedDescription, "Crab dish 1");
});

test("site health precheck: a failed read never fails the push; partial and not_checked say what was read", async (context) => {
  await context.test("no batch read", async (site) => {
    const workspace = await fixture(site, crabWorkspace(9));
    const { exitCode, result } = await runSite(workspace, ["pages", "push", "--dry-run"], [...pushRoutes(), imageReadRoute(undescribed(9), { failFirst: 5 })]);
    assert.equal(exitCode, 0);
    const block = result.siteHealthPrecheck;
    assert.equal(block.status, "not_checked");
    assert.deepEqual(block.skipped, [IMAGE_RULE]);
    assert.equal(block.reason.code, "read_failed");
    assert.deepEqual(block.imageFindings, { total: 0, items: [] });
    assert.deepEqual(block.notInSiteLibrary, { total: 0, items: [] });
  });
  await context.test("one batch of two", async (site) => {
    const workspace = await fixture(site, crabWorkspace(150));
    const { exitCode, result } = await runSite(workspace, ["pages", "push", "--dry-run"], [...pushRoutes(), imageReadRoute(undescribed(150), { failFirst: 1 })]);
    assert.equal(exitCode, 0);
    const block = result.siteHealthPrecheck;
    assert.equal(block.status, "partial");
    assert.deepEqual(block.skipped, [IMAGE_RULE]);
    assert.equal(block.reason.code, "read_partly_failed");
    assert.equal(block.imageFindings.total, 50);
    assert.equal(block.notInSiteLibrary.total, 0);
  });
  await context.test("a rejected key does not fail the push either", async (site) => {
    const workspace = await fixture(site, crabWorkspace(3));
    const { exitCode, result } = await runSite(workspace, ["pages", "push", "--dry-run"], [...pushRoutes(), imageReadRoute(undescribed(3), { failFirst: 9, failStatus: 401 })]);
    assert.equal(exitCode, 0);
    assert.equal(result.siteHealthPrecheck.status, "not_checked");
  });
});

test("site health precheck: a refused push or dry run, and a push placing no images, make no image request", async (context) => {
  await context.test("refused", async (site) => {
    const workspace = await fixture(site, crabWorkspace(3, { files: BROKEN_PAGES }));
    for (const arguments_ of [["pages", "push"], ["pages", "push", "--dry-run"]]) {
      const { exitCode, wire } = await runSite(workspace, arguments_, [...pushRoutes(), imageReadRoute(undescribed(3))]);
      assert.equal(exitCode, 1, arguments_.join(" "));
      assert.equal(wire.matching("GET", SITE_IMAGES).length, 0);
    }
  });
  await context.test("no placed images", async (site) => {
    const workspace = await fixture(site, wholeWorkspace({ files: { "pages/about.md": PLAIN_ABOUT } }));
    const { exitCode, result, wire } = await runSite(workspace, ["pages", "push", "--dry-run"], [...pushRoutes(), imageReadRoute({})]);
    assert.equal(exitCode, 0);
    assert.equal(wire.matching("GET", SITE_IMAGES).length, 0);
    assert.equal(result.siteHealthPrecheck.status, "checked");
    assert.deepEqual(result.siteHealthPrecheck.imageFindings, { total: 0, items: [] });
  });
});

test("describe missing images: consistent alts set each default once, in id order, and the same push reports no finding for them", async (site) => {
  const workspace = await fixture(site, crabWorkspace(9));
  const library = undescribed(9);
  const routes = imageLibraryRoutes(library);
  const { exitCode, result, stderr } = await runSite(workspace, ["pages", "push", "--describe-missing-images"], [...pushRoutes(), ...routes]);
  assert.equal(exitCode, 0, stderr);
  assert.deepEqual(routes.writes.map((write) => write.imageId), Array.from({ length: 9 }, (_, index) => crabId(index + 1)));
  assert.deepEqual(routes.writes[0].body, { defaultDescription: "Crab dish 1", expectedRevision: "5", onlyIfMissing: true });
  assert.equal(result.describedImages.set.total, 9);
  assert.deepEqual(result.describedImages.set.items[0], { imageId: crabId(1), description: "Crab dish 1" });
  assert.deepEqual(result.describedImages.skipped, { total: 0, items: [] });
  assert.equal(Object.hasOwn(result.describedImages, "reason"), false);
  // The records were updated in place, so the check that ran before the writes now sees described images.
  assert.equal(result.siteHealthPrecheck.imageFindings.total, 0);
  assert.equal(library[crabId(1)].defaultDescription, "Crab dish 1");
  assert.match(stderr, /Set the default description of 9 image\(s\)\. Deploy to update published usages\./u);
  // Pages were sent and wait for approval.
  assert.equal(result.nextStep, "approve");
});

test("describe missing images: a flagged push over unchanged pages still sets them, and nextStep follows whether a draft waits", async (site) => {
  const markdown = "---\ntitle: About us\npath: about\ndescription: Who we are\n---\n\n![Hero](media/hero.png)\n\nHello.\n";
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([trackedAboutEntry()]),
    ".taproot-site-media.json": {
      mediaManifestVersion: 2, siteId: SITE_ID,
      media: { "media/hero.png": { imageId: IMAGE_ID, width: 10, height: 10, alt: "Hero", src: "", urls: [] } },
    },
    "pages/about.md": markdown,
  });
  const state = { body: paragraphDocument(BODY_MARKER) };
  const flagless = imageLibraryRoutes({ [IMAGE_ID]: {} });
  await pull(invoke(workspace, api([...trackedRoutes(state), ...flagless]), { verb: "pull" }).invocation);
  const first = await runSite(workspace, ["pages", "push"], [...trackedRoutes(state), ...flagless]);
  assert.equal(first.exitCode, 0, first.stderr);
  assert.equal(flagless.writes.length, 0);
  assert.equal(Object.hasOwn(first.result, "describedImages"), false);

  for (const [name, summary, expected] of [["no draft waits", {}, "deploy --staging"], ["a draft waits", { status: "PAGE_STATUS_DRAFT", hasDraft: true }, "approve"]]) {
    await pull(invoke(workspace, api([...trackedRoutes(state), ...imageLibraryRoutes({ [IMAGE_ID]: {} })]), { verb: "pull" }).invocation);
    state.summary = summary;
    const routes = imageLibraryRoutes({ [IMAGE_ID]: {} });
    const flagged = await runSite(workspace, ["pages", "push", "--describe-missing-images"], [...trackedRoutes(state), ...routes]);
    assert.equal(flagged.exitCode, 0, `${name}: ${flagged.stderr}`);
    assert.equal(flagged.result.pages.unchanged, 1, name);
    assert.equal(flagged.result.describedImages.set.total, 1, name);
    assert.equal(flagged.result.nextStep, expected, name);
    assert.match(flagged.stderr, /Deploy to update published usages/u);
  }
});

test("describe missing images: images with no usable alt are skipped with their reason, and an alt only on an unselected page is no alt", async (site) => {
  const long = "x".repeat(1001);
  const media = (count) => crabMedia(count);
  const workspace = await fixture(site, wholeWorkspace({
    files: {
      ".taproot-site-media.json": media(8),
      "pages/about.md": PLAIN_ABOUT,
      "pages/crab.md": "---\ntitle: Happy Crab\npath: happy-crab\ndescription: A place review of a crab shack with a long and useful description.\n---\n\n# Happy Crab\n\n"
        + "![One](media/crab-1.png)\n\n![Other one](media/crab-1.png)\n\n"
        + "![](media/crab-2.png)\n\n"
        + `![${long}](media/crab-3.png)\n\n`
        + "![](media/crab-4.png)\n\n"
        + "![Same](media/crab-5.png)\n\n![  Same ](media/crab-5.png)\n\n"
        + "![Described](media/crab-6.png)\n",
      // Not selected below: its alt for image 4 is nobody's business here.
      "pages/other.md": "---\ntitle: Other\npath: other\ndescription: Another page that is not part of this selection at all, with a description.\n---\n\n![Only elsewhere](media/crab-4.png)\n",
    },
  }));
  const library = { ...undescribed(8), [crabId(6)]: { defaultDescription: "Already described" } };
  const routes = imageLibraryRoutes(library);
  const { exitCode, result, stderr } = await runSite(workspace, ["pages", "push", "--dry-run", "--describe-missing-images", "happy-crab"], [...pushRoutes(), ...routes]);
  assert.equal(exitCode, 0, stderr);
  const described = result.describedImages;
  assert.deepEqual(described.set.items.map((entry) => [entry.imageId, entry.description]), [[crabId(5), "Same"]]);
  assert.deepEqual(described.skipped.items, [
    { imageId: crabId(1), reason: "alts_disagree" },
    { imageId: crabId(2), reason: "no_alt" },
    { imageId: crabId(3), reason: "unusable_alt" },
    { imageId: crabId(4), reason: "no_alt" },
    // Images 7 and 8 are placed by no selected page, so they are not candidates at all.
  ]);
  // The described image is not listed at all, and a dry run wrote nothing.
  assert.ok(!JSON.stringify(described).includes(crabId(6)));
  assert.equal(routes.writes.length, 0);
});

test("describe missing images: an inherited placement's stale alt never restores a default", async (site) => {
  const image = (imageId, extra) => ({ type: "taprootImage", attrs: { imageId, src: "", urls: [], ...extra } });
  const workspace = await fixture(site, wholeWorkspace({
    files: {
      ".taproot-site-media.json": crabMedia(2),
      "pages/about.md": PLAIN_ABOUT,
      "pages/mode.pm.json": { type: "doc", content: [image(crabId(1), { alt: "Stale hydrated default", descriptionMode: "inherit" }), image(crabId(2), { alt: "Decorative", descriptionMode: "decorative" })] },
    },
  }));
  const manifest = JSON.parse(await readFile(workspacePath(workspace, ".taproot-site-manifest.json"), "utf8"));
  manifest.pages.push({ workspaceMode: "editable", pageId: STORY_PAGE_ID, resourceId: resourceIdFor(STORY_PAGE_ID), path: "mode", title: "Mode", description: "A page with inherited placements.", status: "PAGE_STATUS_PUBLISHED", templateType: "TEMPLATE_TYPE_FREE_FORM", file: "pages/mode.pm.json" });
  await writeFile(workspacePath(workspace, ".taproot-site-manifest.json"), `${JSON.stringify(manifest)}\n`);
  const routes = imageLibraryRoutes(undescribed(2));
  const live = [pageSummary({ pageId: HOME_PAGE_ID, path: "", title: "Home" }), pageSummary({ pageId: STORY_PAGE_ID, path: "mode", title: "Mode" })];
  const { exitCode, result } = await runSite(workspace, ["pages", "push", "--dry-run", "--describe-missing-images"], [...pushRoutes({ live }), ...routes]);
  assert.equal(exitCode, 0);
  assert.deepEqual(result.describedImages.set, { total: 0, items: [] });
  assert.deepEqual(result.describedImages.skipped.items.map((entry) => entry.reason), ["no_alt", "no_alt"]);
});

test("describe missing images: a refused write skips only that image with its reason, and an unknown outcome leaves it a finding", async (site) => {
  const workspace = await fixture(site, crabWorkspace(7));
  const answers = {
    [crabId(1)]: () => jsonResponse(violation("ExpectedRevision"), 400),
    [crabId(2)]: () => jsonResponse({ code: 5, message: "Image not found." }, 404),
    [crabId(3)]: () => jsonResponse(violation("DefaultDescription"), 400),
    [crabId(4)]: () => jsonResponse(violation("OnlyIfMissing"), 400),
    [crabId(5)]: () => jsonResponse({ code: 13, message: "boom" }, 502),
  };
  const routes = imageLibraryRoutes(undescribed(7), { failWrite: (index, imageId) => answers[imageId]?.() });
  const { exitCode, result, stderr } = await runSite(workspace, ["pages", "push", "--describe-missing-images"], [...pushRoutes(), ...routes]);
  assert.equal(exitCode, 0, stderr);
  assert.deepEqual(result.describedImages.skipped.items, [
    { imageId: crabId(1), reason: "revision_moved" }, { imageId: crabId(2), reason: "write_failed" },
    { imageId: crabId(3), reason: "invalid_description" }, { imageId: crabId(4), reason: "already_described" },
    { imageId: crabId(5), reason: "write_unknown" },
  ]);
  assert.deepEqual(result.describedImages.set.items.map((entry) => entry.imageId), [crabId(6), crabId(7)]);
  // The images whose write was refused or unclear are still undescribed as far as this run knows.
  assert.deepEqual(result.siteHealthPrecheck.imageFindings.items.map((finding) => finding.imageId), [1, 2, 3, 4, 5].map(crabId));
});

test("describe missing images: a failed read skips every image as not_read, writes nothing, and says why", async (site) => {
  const workspace = await fixture(site, crabWorkspace(9));
  const routes = imageLibraryRoutes(undescribed(9), { failReads: { failFirst: 5 } });
  const { exitCode, result, stderr } = await runSite(workspace, ["pages", "push", "--describe-missing-images"], [...pushRoutes(), ...routes]);
  assert.equal(exitCode, 0, stderr);
  assert.equal(routes.writes.length, 0);
  assert.equal(result.describedImages.set.total, 0);
  assert.equal(result.describedImages.skipped.total, 9);
  assert.ok(result.describedImages.skipped.items.every((entry) => entry.reason === "not_read"));
  assert.equal(result.describedImages.reason.code, "read_failed");
  assert.match(stderr, /^Warning: --describe-missing-images could not read every image record \(read_failed\); 9 image\(s\) were skipped as not_read\./mu);
});

test("describe missing images: a refusal that fails the command leaves the saved pages saved and names what was written", async (context) => {
  const cases = [
    ["cli_outdated", () => jsonResponse(violation("CliUpgradeRequired"), 400)],
    ["platform_paused", () => jsonResponse(violation("SiteAuthoringRollout"), 400)],
    ["credential_rejected", () => jsonResponse({ code: 16, message: "no" }, 401)],
  ];
  for (const [refusal, answer] of cases) {
    await context.test(refusal, async (site) => {
      const workspace = await fixture(site, crabWorkspace(3));
      const routes = imageLibraryRoutes(undescribed(3), { failWrite: (index) => (index === 1 ? answer() : undefined) });
      const { exitCode, result, wire } = await runSite(workspace, ["pages", "push", "--describe-missing-images"], [...pushRoutes(), ...routes]);
      assert.equal(exitCode, 1);
      assert.equal(result.error.refusal, refusal);
      // The home page was updated and the other two created before the images were written, and the command stopped
      // at the second write.
      assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 2);
      assert.equal(routes.writes.length, 2);
      assert.deepEqual(result.error.completedWrites.slice(0, 3), ["1 image(s): set", "0 image(s): unknown", "3 page(s): saved"]);
      assert.equal(result.error.completedWrites[3], `image ${crabId(1)}: set`);
      assert.ok(result.error.completedWrites.includes("page happy-crab: created"));
    });
  }
  await context.test("an unknown write, then a rejected credential, lists the first as unknown", async (site) => {
    const workspace = await fixture(site, crabWorkspace(3));
    const routes = imageLibraryRoutes(undescribed(3), {
      failWrite: (index) => (index === 0 ? jsonResponse({ code: 13, message: "boom" }, 502) : index === 1 ? jsonResponse({ code: 16, message: "no" }, 401) : undefined),
    });
    const { exitCode, result } = await runSite(workspace, ["pages", "push", "--describe-missing-images"], [...pushRoutes(), ...routes]);
    assert.equal(exitCode, 1);
    assert.deepEqual(result.error.completedWrites.slice(0, 4), ["0 image(s): set", "1 image(s): unknown", "3 page(s): saved", `image ${crabId(1)}: unknown`]);
  });
});

test("describe missing images: a dry run lists what it would set, writes nothing and gives no next step", async (site) => {
  const workspace = await fixture(site, crabWorkspace(4));
  const routes = imageLibraryRoutes(undescribed(4));
  const { exitCode, result, stderr } = await runSite(workspace, ["pages", "push", "--dry-run", "--describe-missing-images"], [...pushRoutes(), ...routes]);
  assert.equal(exitCode, 0, stderr);
  assert.equal(result.describedImages.set.total, 4);
  assert.equal(routes.writes.length, 0);
  assert.equal(Object.hasOwn(result, "nextStep"), false);
  assert.doesNotMatch(stderr, /Deploy to update published usages/u);
  // Nothing was set, so the same images are still findings.
  assert.equal(result.siteHealthPrecheck.imageFindings.total, 4);
});

test("describe missing images: describedImages is present with zero totals when nothing qualifies, and absent without the flag", async (site) => {
  const workspace = await fixture(site, crabWorkspace(3));
  const library = Object.fromEntries([1, 2, 3].map((index) => [crabId(index), { defaultDescription: "Described" }]));
  const flagged = await runSite(workspace, ["pages", "push", "--dry-run", "--describe-missing-images"], [...pushRoutes(), ...imageLibraryRoutes(library)]);
  assert.deepEqual(flagged.result.describedImages, { set: { total: 0, items: [] }, skipped: { total: 0, items: [] } });
  const plain = await runSite(workspace, ["pages", "push", "--dry-run"], [...pushRoutes(), ...imageLibraryRoutes(library)]);
  assert.equal(Object.hasOwn(plain.result, "describedImages"), false);
});

test("describe missing images: a refused push writes nothing, and a copied poster is never a candidate", async (context) => {
  await context.test("refused", async (site) => {
    const workspace = await fixture(site, crabWorkspace(3, { files: BROKEN_PAGES }));
    const routes = imageLibraryRoutes(undescribed(3));
    const { exitCode } = await runSite(workspace, ["pages", "push", "--describe-missing-images"], [...pushRoutes(), ...routes]);
    assert.equal(exitCode, 1);
    assert.equal(routes.writes.length, 0);
  });
  await context.test("a poster the library read does not return", async (site) => {
    const posterId = "00000000-0000-4000-8000-0000000000e0";
    const workspace = await fixture(site, crabWorkspace(1, { files: { "pages/poster.md": "---\ntitle: Poster\npath: poster\ndescription: A page placing an owned poster image of a video it embeds.\n---\n\n![A poster](media/poster.png)\n" } }));
    const media = JSON.parse(await readFile(workspacePath(workspace, ".taproot-site-media.json"), "utf8"));
    media.media["media/poster.png"] = { imageId: posterId, src: "", urls: [], width: 10, height: 10 };
    await writeFile(workspacePath(workspace, ".taproot-site-media.json"), `${JSON.stringify(media)}\n`);
    // The poster is an owned image no library lists: only an all-purpose read would return it.
    const library = { ...undescribed(1) };
    const routes = imageLibraryRoutes(library);
    const { result } = await runSite(workspace, ["pages", "push", "--describe-missing-images"], [...pushRoutes(), ...routes]);
    assert.deepEqual(routes.writes.map((write) => write.imageId), [crabId(1)]);
    assert.ok(!JSON.stringify(result.describedImages).includes(posterId));
    assert.deepEqual(result.siteHealthPrecheck.notInSiteLibrary, { total: 1, items: [posterId] });
  });
});

test("site health precheck: a pages push result with exactly 2 KiB of headroom still fits with undescribed images, truncated", async (site) => {
  const { result, count } = await pushSizeCase(site);
  // The 2 KiB left holds a little of the findings: truncated, every total intact.
  const block = result.siteHealthPrecheck;
  assert.equal(block.imageFindings.total, count * 2);
  assert.equal(block.imageFindings.truncated, true);
  assert.equal(block.notInSiteLibrary.total, 0);
});

test("describe missing images: a push result with the real describedImages at its bounds still fits, with every total intact", async (site) => {
  const { result, count } = await pushSizeCase(site, { describe: true });
  // One image per page was set and one skipped for disagreeing alts; both lists are far past their budgets.
  assert.equal(result.describedImages.set.total, count);
  assert.equal(result.describedImages.set.truncated, true);
  assert.equal(result.describedImages.skipped.total, count);
  assert.equal(result.describedImages.skipped.truncated, true);
  // The set images are no longer findings, the skipped ones are.
  assert.equal(result.siteHealthPrecheck.imageFindings.total, count);
  assert.equal(result.siteHealthPrecheck.notInSiteLibrary.total, 0);
  assert.ok(Buffer.byteLength(JSON.stringify(result), "utf8") <= LIMITS.githubOutputBytes);
});

// A workspace is just a directory of files; nothing about it says which site it
// came from except the site each manifest records. Repoint the configuration or
// the key at a second site and every page id, resource id, and image id still
// reads as perfectly valid — so `pages push` would plan one site's content onto
// another, and the stale image ids would only fail once phase two was already
// writing pages.
test("a workspace refuses to serve a site it was not pulled from", async (testContext) => {
  const pagesManifest = (siteId) => ({
    ...manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About", file: "pages/about.md" }]),
    siteId,
  });
  const mediaManifest = (siteId) => ({
    mediaManifestVersion: 2,
    ...(siteId === undefined ? {} : { siteId }),
    media: { "media/hero.png": { imageId: IMAGE_ID, width: 10, height: 10 } },
  });
  const foreignPages = pagesManifest(OTHER_SITE_ID);
  const unboundPages = { ...pagesManifest(SITE_ID), siteId: undefined };

  const cases = [
    {
      name: "pages push / another site's manifest",
      files: {
        ".taproot-site-manifest.json": foreignPages,
        "pages/about.md": "---\ntitle: A\npath: about\n---\n\nHi.\n",
      },
      extra: () => ({ verb: "pages push", content: contentStub().module }),
      run: pagesPush,
    },
    {
      // A manifest predating the binding cannot be proved to belong to this
      // site, so it is treated exactly like one that names another.
      name: "pages push / a manifest that records no site",
      files: { ".taproot-site-manifest.json": unboundPages },
      extra: () => ({ verb: "pages push", content: contentStub().module }),
      run: pagesPush,
    },
    {
      name: "pages push / another site's media manifest",
      files: {
        ".taproot-site-manifest.json": pagesManifest(SITE_ID),
        ".taproot-site-media.json": mediaManifest(OTHER_SITE_ID),
      },
      extra: () => ({ verb: "pages push", content: contentStub().module }),
      run: pagesPush,
    },
    {
      name: "approve / another site's manifest",
      files: { ".taproot-site-manifest.json": foreignPages },
      extra: () => ({ verb: "approve" }),
      run: approve,
    },
    {
      name: "deploy / another site's manifest",
      files: { ".taproot-site-manifest.json": foreignPages },
      extra: () => ({ verb: "deploy", deployTarget: "staging" }),
      run: deploy,
    },
    {
      name: "media upload / another site's media manifest",
      files: { ".taproot-site-media.json": mediaManifest(OTHER_SITE_ID), "media/hero.png": png(10, 10) },
      extra: () => ({ verb: "media upload" }),
      run: mediaUpload,
    },
    {
      name: "media upload / a media manifest that records no site",
      files: { ".taproot-site-media.json": mediaManifest(undefined), "media/hero.png": png(10, 10) },
      extra: () => ({ verb: "media upload" }),
      run: mediaUpload,
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (site) => {
      const workspace = await fixture(site, scenario.files);
      const wire = api([]);
      const { invocation } = invoke(workspace, wire, scenario.extra());
      await assert.rejects(
        scenario.run(invocation),
        (error) =>
          error?.code === "workspace.manifest_site_mismatch"
          && /workspace of its own/u.test(error.message),
      );
      // Checked before anything is planned and before the first request.
      assert.equal(wire.calls.length, 0);
    });
  }

  await testContext.test("a matching site proceeds", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": pagesManifest(SITE_ID),
      ".taproot-site-media.json": mediaManifest(SITE_ID),
      "pages/about.md": "---\ntitle: About\npath: about\n---\n\nHi.\n",
    });
    const wire = api(pushRoutes({ live: [pageSummary({ pageId: ABOUT_PAGE_ID, path: "about" })] }));
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    const result = await pagesPush(invocation);
    assert.equal(result.pages.updated, 1);
  });

  await testContext.test("pull refuses to repoint a workspace at another site", async (site) => {
    const workspace = await fixture(site, { ".taproot-site-manifest.json": pagesManifest(OTHER_SITE_ID) });
    const wire = api([]);
    const { invocation } = invoke(workspace, wire, { verb: "pull" });
    // `pull` overwrites the manifest but not the page files beside it, so the
    // old site's documents would survive untracked and the next push would
    // create them all over again on the new site.
    await assert.rejects(
      pull(invocation),
      (error) => error?.code === "workspace.manifest_site_mismatch",
    );
    assert.equal(wire.calls.length, 0);
  });

  // The dangerous half of the same transplant, and the quieter one. A manifest
  // predating site binding names no site, so `pull` cannot tell whose files sit
  // beside it — and rewriting it would produce a manifest that agrees with
  // itself while the previous site's pages survive untracked, which the next
  // `pages push` would create as new pages here.
  await testContext.test("pull refuses a workspace whose manifest predates site binding", async (site) => {
    const beforeBinding = { manifestVersion: 1, pulledAt: "2026-08-20T00:00:00.000Z", pages: [] };
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": beforeBinding,
      "pages/carried-over.pm.json": paragraphDocument("a page from whichever site this was"),
    });
    const wire = api([]);
    const { invocation } = invoke(workspace, wire, { verb: "pull" });
    await assert.rejects(
      pull(invocation),
      (error) =>
        error?.code === "workspace.manifest_site_mismatch"
        && /predates site binding/u.test(error.message)
        && /fresh directory/u.test(error.message)
        && error?.field === ".taproot-site-manifest.json",
    );
    assert.equal(wire.calls.length, 0);
    // The refusal must leave the workspace exactly as it found it: a rewritten
    // manifest is the transplant, not a side effect of it.
    assert.deepEqual(await readWorkspaceJson(workspace, ".taproot-site-manifest.json"), beforeBinding);
  });

  // A damaged manifest is not exotic and it is not evidence of a fresh
  // workspace. It may predate the atomic writer, come from an external tool, or
  // be manually damaged while every page source survives intact — the
  // transplant with an accident for a cause rather than a repoint.
  await testContext.test("pull refuses a manifest too damaged to establish a site", async (site) => {
    const truncated = "{\"manifestVersion\": 1, \"siteId\": \"aaaa1111-bbbb-4111-8111-cc";
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": truncated,
      "pages/carried-over.pm.json": paragraphDocument("a page from whichever site this was"),
    });
    const wire = api([]);
    const { invocation } = invoke(workspace, wire, { verb: "pull" });
    await assert.rejects(
      pull(invocation),
      (error) =>
        error?.code === "workspace.manifest_site_mismatch"
        && /cannot be read/u.test(error.message)
        && /fresh directory/u.test(error.message),
    );
    assert.equal(wire.calls.length, 0);
    assert.equal(await readWorkspaceText(workspace, ".taproot-site-manifest.json"), truncated);
  });

  // `pull` writes page bodies first and the manifest last, so an interrupted
  // first pull leaves a full pages/ directory and nothing saying whose it is.
  // Page sources carry no per-file binding, so nothing here can clear them.
  await testContext.test("pull refuses page sources left behind with no manifest", async (testContext_) => {
    for (
      const [name, contents] of [
        ["pages/carried-over.pm.json", paragraphDocument("body from whichever site this was")],
        ["pages/carried-over.md", "---\ntitle: Carried over\npath: carried-over\n---\n\nHi.\n"],
      ]
    ) {
      await testContext_.test(name, async (site) => {
        const workspace = await fixture(site, { [name]: contents });
        const wire = api([]);
        const { invocation } = invoke(workspace, wire, { verb: "pull" });
        await assert.rejects(
          pull(invocation),
          (error) =>
            error?.code === "workspace.manifest_site_mismatch"
            && /page source/u.test(error.message)
            && /fresh directory/u.test(error.message),
        );
        assert.equal(wire.calls.length, 0);
      });
    }
  });

  // The flow this clause exists to protect: `media upload` is legitimate in a
  // workspace nobody has pulled into, so a media manifest bound to *this* site
  // with no page sources is a workspace this site already owns.
  await testContext.test("pull proceeds when a media manifest already binds the workspace here", async (site) => {
    const workspace = await fixture(site, { ".taproot-site-media.json": mediaManifest(SITE_ID) });
    const wire = api([
      { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
      { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
      { method: "GET", pattern: SETTINGS, reply: {} },
    ]);
    const { invocation } = invoke(workspace, wire, { verb: "pull" });
    assert.equal((await pull(invocation)).ok, true);
    assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).siteId, SITE_ID);
  });

  await testContext.test("pull refuses when a site-bound artifact names another site", async (testContext_) => {
    for (
      const [name, contents] of [
        [".taproot-site-media.json", mediaManifest(OTHER_SITE_ID)],
        ["nav.json", { siteId: OTHER_SITE_ID, navItems: [] }],
      ]
    ) {
      await testContext_.test(name, async (site) => {
        const workspace = await fixture(site, { [name]: contents });
        const wire = api([]);
        const { invocation } = invoke(workspace, wire, { verb: "pull" });
        await assert.rejects(
          pull(invocation),
          (error) => error?.code === "workspace.manifest_site_mismatch" && error?.field === name,
        );
        assert.equal(wire.calls.length, 0);
      });
    }
  });

  // The other arm of the same loop: an artifact that exists but cannot clear
  // itself. "Belongs to another site" and "cannot say which site" are the same
  // conclusion here — this workspace is not provably ours — and neither may be
  // read as a fresh directory just because the pull manifest is missing.
  await testContext.test("pull refuses an artifact that records no readable site", async (testContext_) => {
    const cases = [
      {
        name: "a media manifest truncated mid-write",
        file: ".taproot-site-media.json",
        contents: "{\"mediaManifestVersion\": 2, \"siteId\": \"aaaa1111-bbbb-4111-8111-cc",
      },
      {
        // A legacy bare array: no wrapper, so no siteId to read.
        name: "a bare-array nav.json",
        file: "nav.json",
        contents: [{ id: navId(1), kind: "NAV_ITEM_KIND_GROUP_HEADER", title: "Company" }],
      },
      {
        name: "a media manifest recording no site",
        file: ".taproot-site-media.json",
        contents: { mediaManifestVersion: 2, media: {} },
      },
    ];
    for (const scenario of cases) {
      await testContext_.test(scenario.name, async (site) => {
        const workspace = await fixture(site, { [scenario.file]: scenario.contents });
        const before = await readWorkspaceText(workspace, scenario.file);
        const wire = api([]);
        const { invocation } = invoke(workspace, wire, { verb: "pull" });
        await assert.rejects(
          pull(invocation),
          (error) =>
            error?.code === "workspace.manifest_site_mismatch"
            && error?.field === scenario.file
            && /does not record a readable site/u.test(error.message)
            && /fresh directory/u.test(error.message),
        );
        assert.equal(wire.calls.length, 0);
        // Nothing rewritten: neither the artifact nor a freshly minted manifest.
        assert.equal(await readWorkspaceText(workspace, scenario.file), before);
        assert.equal(await workspaceHas(workspace, ".taproot-site-manifest.json"), false);
      });
    }
  });

  await testContext.test("pull into an empty workspace still runs", async (site) => {
    const workspace = await fixture(site);
    const wire = api([
      { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
      { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
      { method: "GET", pattern: SETTINGS, reply: {} },
    ]);
    const { invocation } = invoke(workspace, wire, { verb: "pull" });
    assert.equal((await pull(invocation)).ok, true);
    assert.equal((await readWorkspaceJson(workspace, ".taproot-site-manifest.json")).siteId, SITE_ID);
  });

  await testContext.test("pull into a fresh or same-site workspace still runs", async (site) => {
    const workspace = await fixture(site, { ".taproot-site-manifest.json": pagesManifest(SITE_ID) });
    const wire = api([
      { method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } },
      { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
      { method: "GET", pattern: SETTINGS, reply: {} },
    ]);
    const { invocation } = invoke(workspace, wire, { verb: "pull" });
    assert.equal((await pull(invocation)).ok, true);
  });
});

test("nav push requires the navigation file it pulled, bound to this site", async (testContext) => {
  // `nav push` replaces a whole tree in one write fenced by the pulled revision, so a stale
  // `nav.json` is not a partial mistake — it is another site's entire
  // navigation landing on this one.
  const cases = [
    {
      name: "a bare array carries no site at all",
      contents: NAV_TREE,
      code: "nav.file_invalid",
    },
    {
      name: "a wrapper naming another site",
      contents: { siteId: OTHER_SITE_ID, navItems: NAV_TREE },
      code: "nav.file_site_mismatch",
    },
    {
      name: "a wrapper naming no site",
      contents: { navItems: NAV_TREE },
      code: "nav.file_site_mismatch",
    },
  ];
  for (const scenario of cases) {
    await testContext.test(scenario.name, async (site) => {
      const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), "nav.json": scenario.contents });
      const wire = api([]);
      const { invocation } = invoke(workspace, wire, { verb: "nav push" });
      await assert.rejects(navPush(invocation), (error) => error?.code === scenario.code);
      // Refused before validation and before the live re-read.
      assert.equal(wire.calls.length, 0);
    });
  }

  await testContext.test("the pulled wrapper for this site pushes", async (site) => {
    const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture([]), "nav.json": { siteId: SITE_ID, navItems: NAV_TREE } });
    const wire = api([
      NAV_PAGES_ROUTE,
      { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
      { method: "PUT", pattern: NAVIGATION, reply: (call) => ({ navItems: call.body.navItems }) },
    ]);
    const { invocation } = invoke(workspace, wire, { verb: "nav push" });
    assert.equal((await navPush(invocation)).navigation.items, 3);
    assert.equal(wire.matching("PUT", NAVIGATION).length, 1);
  });
});

test("no verb reads through a symlink planted in the workspace", async (testContext) => {
  await testContext.test("pages push refuses a linked walk root", async (site) => {
    const workspace = await plantedWorkspace(site);
    const wire = api(pushRoutes({ live: [] }));
    const { invocation } = invoke(workspace, wire, { verb: "pages push", content: contentStub().module });
    await assert.rejects(
      pagesPush(invocation),
      (error) => error?.code === "workspace.not_directory" && error?.field === "pages",
    );
    // Nothing was created or updated, so no out-of-tree document reached the site.
    assert.equal(wire.calls.length, 0);
  });

  await testContext.test("media upload refuses a positional that reaches through a link", async (site) => {
    const workspace = await plantedWorkspace(site);
    const wire = api(uploadRoutes());
    const { invocation } = invoke(workspace, wire, { verb: "media upload", paths: ["media/link/nested"] });
    await assert.rejects(
      mediaUpload(invocation),
      (error) => error?.code === "workspace.not_directory" && error?.field === "media/link/nested",
    );
    assert.equal(wire.calls.length, 0);
  });

  await testContext.test("media upload refuses the link itself as a positional", async (site) => {
    const workspace = await plantedWorkspace(site);
    const wire = api(uploadRoutes());
    const { invocation } = invoke(workspace, wire, { verb: "media upload", paths: ["media/link"] });
    await assert.rejects(
      mediaUpload(invocation),
      (error) => error?.code === "media.path_invalid" && error?.field === "media/link",
    );
    assert.equal(wire.calls.length, 0);
  });

  await testContext.test("a bare media upload walks past the link instead of descending it", async (site) => {
    const workspace = await plantedWorkspace(site);
    const wire = api(uploadRoutes());
    const { invocation } = invoke(workspace, wire, { verb: "media upload" });
    const result = await mediaUpload(invocation);
    assert.deepEqual(result.media.items.map((item) => item.file), ["media/real.png"]);
    const recorded = await readWorkspaceJson(workspace, ".taproot-site-media.json");
    assert.deepEqual(Object.keys(recorded.media), ["media/real.png"]);
  });

  // A link at the *final* component used to read as absence, because the leaf
  // went through `isFile()`. Absence is the one answer callers act on by
  // carrying on regardless, so each of these got all the way to a side effect
  // before the O_NOFOLLOW write finally refused.
  await testContext.test("a linked manifest is refused, not reported missing", async (testContext_) => {
    async function linkedWorkspace(site, name, files = {}) {
      const workspace = await fixture(site, files);
      const outside = path.join(workspace.project, "outside");
      await mkdir(outside, { recursive: true });
      await writeFile(path.join(outside, "planted.json"), JSON.stringify({ siteId: OTHER_SITE_ID }));
      await symlink(path.join("..", "outside", "planted.json"), workspacePath(workspace, name));
      return workspace;
    }

    // The worst of the set: media upload would otherwise mint an empty manifest,
    // upload, and confirm images against the API, then fail on the write —
    // leaving confirmed images recorded nowhere.
    await testContext_.test("media upload refuses before uploading anything", async (site) => {
      const workspace = await linkedWorkspace(site, ".taproot-site-media.json", { "media/hero.png": png(10, 10) });
      const wire = api(uploadRoutes());
      const { invocation } = invoke(workspace, wire, { verb: "media upload" });
      await assert.rejects(
        mediaUpload(invocation),
        (error) => error?.code === "workspace.not_regular" && error?.field === ".taproot-site-media.json",
      );
      assert.equal(wire.calls.length, 0);
    });

    // Otherwise deploy resolves a staging deployment without the manifest and
    // production promotes one the workspace never recorded.
    await testContext_.test("deploy --production refuses before promoting", async (site) => {
      const workspace = await linkedWorkspace(site, ".taproot-site-manifest.json");
      const wire = api(deployRoutes());
      const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "production" });
      await assert.rejects(
        deploy(invocation),
        (error) => error?.code === "workspace.not_regular" && error?.field === ".taproot-site-manifest.json",
      );
      assert.equal(wire.calls.length, 0);
    });

    await testContext_.test("nav push says not-regular, not missing", async (site) => {
      const workspace = await linkedWorkspace(site, "nav.json");
      const wire = api([]);
      const { invocation } = invoke(workspace, wire, { verb: "nav push" });
      await assert.rejects(
        navPush(invocation),
        (error) => error?.code === "workspace.not_regular" && error?.field === "nav.json",
      );
      assert.equal(wire.calls.length, 0);
    });

    await testContext_.test("pull refuses rather than proceeding then failing at the write", async (site) => {
      const workspace = await linkedWorkspace(site, ".taproot-site-manifest.json");
      const wire = api([]);
      const { invocation } = invoke(workspace, wire, { verb: "pull" });
      await assert.rejects(pull(invocation), (error) => error?.code === "workspace.not_regular");
      assert.equal(wire.calls.length, 0);
    });
  });

  await testContext.test("a read whose parent is a link is refused, not followed", async (site) => {
    const workspace = await plantedWorkspace(site);
    await assert.rejects(
      readWorkspaceFile(workspace.workspaceDir, "pages/escape.md", 1024),
      (error) => error?.code === "workspace.not_directory" && error?.field === "pages/escape.md",
    );
  });
});

test("every verb maps a classified refusal to the behavior it calls for", async (testContext) => {
  const refusals = [
    // Refused at the token exchange, before any verb does its own work: this
    // CLI is behind the only release Taproot accepts (TR00703).
    { name: "cli upgrade", body: violation("CliUpgradeRequired"), httpStatus: 400, refusal: "cli_outdated" },
    { name: "rollout", body: violation("SiteAuthoringRollout"), httpStatus: 503, refusal: "platform_paused" },
    { name: "credential", body: violation("ExternalApiKey"), httpStatus: 401, refusal: "credential_rejected" },
    { name: "throttle", body: { code: 8, message: "slow down" }, httpStatus: 429, refusal: "throttled" },
    {
      name: "capability",
      body: capabilityDenialBody("site.pages.edit_any", [CAPABILITY_DESIGN], [CAPABILITY_CONTENT]),
      httpStatus: 403,
      refusal: "capability_missing",
    },
  ];
  for (const refusal of refusals) {
    for (const verb of VERB_CASES) {
      await testContext.test(`${verb.name} / ${refusal.name}`, async (site) => {
        const workspace = await fixture(site, completeWorkspace());
        const wire = api([
          { method: "GET", pattern: /.*/u, reply: () => jsonResponse(refusal.body, refusal.httpStatus) },
          { method: "POST", pattern: /.*/u, reply: () => jsonResponse(refusal.body, refusal.httpStatus) },
          { method: "PUT", pattern: /.*/u, reply: () => jsonResponse(refusal.body, refusal.httpStatus) },
        ]);
        const { invocation } = invoke(workspace, wire, {
          verb: verb.name,
          ...(typeof verb.extra === "function" ? verb.extra() : verb.extra),
        });
        await assert.rejects(
          verb.run(invocation),
          (error) =>
            typeof error?.refusalKind === "function"
            && error.refusalKind() === refusal.refusal,
        );
      });
    }
  }
});

/**
 * The pre-write warning is a per-verb contract (TR00692): every write verb
 * announces a paused platform before it validates, reads, or sends anything.
 * Pinned across the whole table rather than for one verb, because a call
 * dropped from a single verb, or moved below that verb's first read, would
 * leave every other test green while that verb quietly stopped warning.
 */
test("every write verb announces a paused platform before doing any other work", async (testContext) => {
  const writeVerbs = [
    ...VERB_CASES.filter((verb) => !["pull", "redirects pull", "status"].includes(verb.name)),
    { name: "preview revoke", run: previewRevoke, extra: { previewIds: [ABOUT_PAGE_ID, SNAPSHOT_ID] } },
  ];
  for (const verb of writeVerbs) {
    await testContext.test(verb.name, async (site) => {
      const workspace = await fixture(site, completeWorkspace());
      const paused = () =>
        jsonResponse({ code: 14, details: [{ fieldViolations: [{ field: "SiteAuthoringRollout" }] }] }, 503);
      const wire = api([
        // Listed first, because the first matching route wins: the exchange is
        // the one call that reports the switch, and it must succeed.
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
        { method: "GET", pattern: /.*/u, reply: paused },
        { method: "POST", pattern: /.*/u, reply: paused },
        { method: "PUT", pattern: /.*/u, reply: paused },
        { method: "PATCH", pattern: /.*/u, reply: paused },
        { method: "DELETE", pattern: /.*/u, reply: paused },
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
      const { invocation, progress } = invoke(workspace, wire, {
        verb: verb.name,
        ...(typeof verb.extra === "function" ? verb.extra() : verb.extra),
        // No TAPROOT_SITE_KEY: this run exchanges the stored sign-in, which is
        // what reports the switch.
        environment: { XDG_CONFIG_HOME: workspace.configHome },
      });

      await assert.rejects(
        verb.run(invocation),
        (error) => typeof error?.refusalKind === "function" && error.refusalKind() === "platform_paused",
      );

      // The exchange path prints nothing of its own, so the warning is the
      // first line this verb says: nothing was validated, read, or sent first.
      assert.ok(progress.length > 0, `${verb.name} announced nothing`);
      assert.ok(progress[0].includes(EXTERNAL_WRITES_SETTING_KEY), `${verb.name} did not warn first: ${progress[0]}`);
      assert.equal(wire.calls.findIndex((call) => !TOKEN_EXCHANGE.test(call.pathname)) >= 0, true);
    });
  }
});

test("no verb ever emits the credential, upload capability, or page contents", async (testContext) => {
  const secrets = [TOKEN, PRESIGNED_URL, BODY_MARKER, LOGIN_RAW_KEY, LOGIN_DEVICE_CODE];
  const routes = [
    {
      method: "POST",
      pattern: CLI_AUTHORIZATION_START,
      reply: {
        deviceCode: LOGIN_DEVICE_CODE,
        userCode: LOGIN_USER_CODE,
        expiresInSeconds: 900,
        pollIntervalSeconds: 5,
      },
    },
    {
      method: "POST",
      pattern: CLI_AUTHORIZATION_CLAIM,
      reply: {
        status: "CLI_AUTHORIZATION_CLAIM_STATUS_ISSUED",
        rawKey: LOGIN_RAW_KEY,
        keyId: LOGIN_KEY_ID,
        // The display prefix the API actually mints: eight characters and an
        // ellipsis. It is not a secret, and it is not the key.
        keyPrefix: "tr_live_ab12cd34...",
        // Account-scoped since TR00645: the sign-in names an account, not a
        // site, and the site is chosen afterwards with 'use'.
        accountId: LOGIN_ACCOUNT_ID,
      },
    },
    {
      method: "GET",
      pattern: PAGES_LIST,
      reply: {
        pages: [pageSummary({ pageId: HOME_PAGE_ID, path: "", status: "PAGE_STATUS_APPROVED", hasDraft: true })],
        nextPageToken: "",
      },
    },
    { method: "GET", pattern: PAGE_BY_ID, reply: freeFormPageDetail(HOME_PAGE_ID, BODY_MARKER) },
    { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
    { method: "PUT", pattern: NAVIGATION, reply: (call) => ({ navItems: call.body.navItems }) },
    { method: "GET", pattern: SETTINGS, reply: { sitePublishingPreferences: { footerSettings: {} } } },
    { method: "POST", pattern: FOOTER_SETTINGS, reply: (call) => ({ footerSettings: call.body.footerSettings }) },
    { method: "POST", pattern: SETTING, reply: {} },
    { method: "POST", pattern: PRESENTATION, reply: (call) => presentationSaveReply(call) },
    {
      method: "POST",
      pattern: PAGES_COLLECTION,
      reply: (call) => pageSummary({ pageId: NEW_PAGE_ID, path: call.body.path }),
    },
    {
      method: "PATCH",
      pattern: PAGE_BY_ID,
      reply: (call) => pageSummary({ pageId: call.body.pageId, path: call.body.path }),
    },
    {
      method: "POST",
      pattern: PUBLISH_DRAFTS,
      reply: (call) => ({
        pages: call.body.pageIds.map((pageId) => pageSummary({ pageId, status: "PAGE_STATUS_APPROVED" })),
      }),
    },
    ...uploadRoutes(),
    {
      method: "POST",
      pattern: READINESS,
      reply: { state: "PAGE_PUBLISHING_READINESS_STATE_READY",
        navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] }, hasCandidateChanges: true, blockers: [] },
    },
    {
      method: "POST",
      pattern: DEPLOY,
      reply: (call) => ({
        deployment: deploymentRecord({
          environment: call.body.environment,
          status: "DEPLOYMENT_STATUS_COMPLETED",
        }),
      }),
    },
    {
      method: "GET",
      pattern: DEPLOYMENTS,
      reply: {
        deployments: [deploymentRecord({
          status: "DEPLOYMENT_STATUS_COMPLETED",
          completedAt: "2026-08-20T00:01:00Z",
        })],
        nextPageToken: "",
      },
    },
    { method: "GET", pattern: SITE_HEALTH, reply: {} },
  ];

  const invocations = [
    // login and logout run first: login is the one verb that ever holds a
    // freshly minted secret, and logout runs against the store it wrote.
    ["login"],
    ["logout"],
    ["pull"],
    ["pages", "push"],
    ["nav", "push"],
    ["theme", "push"],
    ["footer", "push"],
    ["media", "upload"],
    ["approve"],
    ["deploy", "--staging", "--handoff"],
    ["status"],
  ];
  for (const verb of invocations) {
    await testContext.test(verb.join(" "), async (site) => {
      const workspace = await fixture(site, completeWorkspace());
      const outputPath = path.join(workspace.root, `github-output-${verb.join("-")}`);
      await writeFile(outputPath, "");
      // A private config home, so `login` writes a real store without touching
      // the one belonging to whoever is running the tests.
      const configHome = path.join(workspace.root, "config-home");
      await mkdir(configHome, { recursive: true });
      const wire = api(routes);
      const content = contentStub().module;
      let stdout = "";
      let stderr = "";
      const exitCode = await runCli({
        arguments_: ["--config", workspace.configPath, ...verb],
        environment: { TAPROOT_SITE_KEY: TOKEN, GITHUB_OUTPUT: outputPath, XDG_CONFIG_HOME: configHome },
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
          "pages push": (invocation) => pagesPush({ ...invocation, content }),
        },
        fetch: wire.fetch,
      });
      assert.equal(exitCode, 0, `${verb.join(" ")} failed: ${stderr}`);
      assert.equal(JSON.parse(stdout).ok, true);
      const emitted = `${stdout}${stderr}${await readFile(outputPath, "utf8")}`;
      for (const secret of secrets) {
        assert.doesNotMatch(emitted, new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u"));
      }
    });
  }
});

test("the verb table declares every capability the verb's own routes need", async (testContext) => {
  // The claim under test is the verb table's own comment: each declared set is
  // the smallest the verb's *requests* need. `nav push` and `deploy` were both
  // one short of it, because both list the site's pages before writing anything
  // and nothing checked reads against the table (TR00691).
  await testContext.test("nav push and deploy declare Content for the page list they read", () => {
    assert.deepEqual(VERB_CAPABILITIES["nav push"], [CAPABILITY_CONTENT, CAPABILITY_DESIGN]);
    assert.deepEqual(
      VERB_CAPABILITIES["deploy"],
      [CAPABILITY_CONTENT, CAPABILITY_DESIGN, CAPABILITY_DEPLOYMENTS],
    );
  });

  // Design is on `deploy` for the promotion, not for a write: --production
  // re-authorizes the promoted candidate's stored settings and navigation.
  await testContext.test("deploy and deployments show declare Design for frozen settings and navigation", () => {
    assert.ok(VERB_CAPABILITIES["deploy"].includes(CAPABILITY_DESIGN));
    // Only these two verbs need all three authoring capabilities.
    const authoring = [CAPABILITY_CONTENT, CAPABILITY_DESIGN, CAPABILITY_DEPLOYMENTS];
    assert.deepEqual(
      Object.entries(VERB_CAPABILITIES)
        .filter(([, capabilities]) => authoring.every((capability) => capabilities.includes(capability)))
        .map(([verb]) => verb),
      ["deploy", "deployments show"],
    );
  });

  await testContext.test("every declared capability is one an exchange can ask for", () => {
    for (const [verb, capabilities] of Object.entries(VERB_CAPABILITIES)) {
      assert.ok(capabilities.length > 0, `${verb} declares an empty set`);
      assert.deepEqual(
        capabilities.filter((capability) => !SITE_AUTHORING_CAPABILITIES.includes(capability)),
        [],
        `${verb} declares a capability outside the site-authoring envelope`,
      );
      assert.deepEqual([...new Set(capabilities)], [...capabilities], `${verb} names a capability twice`);
    }
  });

  // The gate the whole suite now runs behind only proves a declaration is wide
  // enough while it is genuinely enforced. Narrowing one by a capability has to
  // fail, or a set could quietly go stale again.
  await testContext.test("narrowing a declared set by one capability is refused on the wire", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([]),
      "nav.json": {
        siteId: SITE_ID,
        navItems: [{
          id: navId(1),
          kind: "NAV_ITEM_KIND_PAGE",
          title: "About",
          resourceId: resourceIdFor(ABOUT_PAGE_ID),
        }],
      },
    });
    const wire = api([
      { method: "GET", pattern: PAGES_LIST, reply: { pages: [pageSummary()] } },
      { method: "GET", pattern: NAVIGATION, reply: { navItems: [] } },
      { method: "PUT", pattern: NAVIGATION, reply: { navItems: [] } },
    ]);
    // Design alone: exactly what `nav push` declared before this task, and one
    // capability short of the page list it reads.
    const narrowed = capabilityGatedFetch("theme push", wire.fetch);
    const { invocation, progress } = invoke(workspace, wire, { verb: "nav push", fetch: narrowed });
    await assert.rejects(navPush(invocation), (error) => {
      assert.equal(error.code, "api.request_rejected");
      assert.equal(error.status, "grpc:7");
      assert.equal(error.field, "GrantedCapabilities");
      assert.equal(error.refusalKind(), "capability_missing");
      assert.deepEqual(error.capability, {
        permission: "site.pages.edit_any",
        granted: [CAPABILITY_DESIGN],
        required: [CAPABILITY_CONTENT],
      });
      return true;
    });
    // The refusal lands on the read, before anything is replaced.
    assert.equal(wire.matching("PUT", NAVIGATION).length, 0);
    // And the operator is told which capability, and that the verb table — not
    // the credential — is what needs changing.
    const announced = progress.join("\n");
    assert.match(announced, /CAPABILITY MISSING \(refusal=capability_missing, field=GrantedCapabilities\)/u);
    assert.match(announced, /site\.pages\.edit_any/u);
    assert.match(announced, /Carried by: delegation\.content\./u);
    assert.match(announced, /verb table/u);
  });

  // The same proof for the second shortfall, which no route-level gate could
  // have caught: `deploy --production` sends nothing but a staging deployment
  // id, and the server re-authorizes what that deployment stored.
  await testContext.test("narrowing deploy by Design is refused on the promotion", async (site) => {
    const workspace = await fixture(site, {
      ".taproot-site-manifest.json": manifestFixture([], {
        deployments: { staging: { id: STAGING_DEPLOYMENT_ID, status: "DEPLOYMENT_STATUS_COMPLETED" } },
      }),
    });
    const wire = api(deployRoutes());
    // Content plus Deployments: exactly what `deploy` declared before this
    // task, and one capability short of the stored candidate it promotes.
    const narrowed = capabilityGatedFetch("status", wire.fetch);
    const { invocation, progress } = invoke(workspace, wire, {
      verb: "deploy",
      deployTarget: "production",
      fetch: narrowed,
    });
    await assert.rejects(deploy(invocation), (error) => {
      assert.equal(error.code, "api.request_rejected");
      assert.equal(error.refusalKind(), "capability_missing");
      assert.deepEqual(error.capability, {
        permission: "site.theme.manage",
        granted: [CAPABILITY_CONTENT, CAPABILITY_DEPLOYMENTS],
        required: [CAPABILITY_DESIGN],
      });
      return true;
    });
    // Readiness is read before the promotion, so the refusal is the deploy
    // itself and nothing was promoted.
    assert.equal(wire.matching("POST", DEPLOY).length, 0);
    assert.match(progress.join("\n"), /Carried by: delegation\.design\./u);
  });
});

test("status refuses a denied or malformed site-health report instead of claiming a clean site", async (context) => {
  for (
    const [name, reply, code] of [
      ["denied", () => jsonResponse({ code: 7 }, 403), "api.request_rejected"],
      ["invalid findings list", { findings: {} }, "api.site_health_contract"],
      ["a finding with no rule", { findings: [{ severity: "SITE_FINDING_SEVERITY_ERROR" }] }, "api.site_health_contract"],
      ["an unknown severity", { findings: [{ ruleId: "form.archived", severity: "SITE_FINDING_SEVERITY_UNSPECIFIED" }] }, "api.site_health_contract"],
      ["a negative total", { errorCount: -1 }, "api.site_health_contract"],
    ]
  ) {
    await context.test(name, async (child) => {
      const workspace = await fixture(child);
      const wire = api([
        { method: "POST", pattern: READINESS, reply: {} },
        { method: "GET", pattern: DEPLOYMENTS, reply: {} },
        { method: "GET", pattern: SITE_IMAGES, reply: {} },
        { method: "GET", pattern: SITE_HEALTH, reply },
      ]);
      await assert.rejects(
        status(invoke(workspace, wire, { verb: "status" }).invocation),
        (error) => error.code === code,
      );
    });
  }
});

test("status bounds the site-health findings it lists and says so", async (context) => {
  const workspace = await fixture(context);
  const findings = Array.from({ length: 101 }, (_, index) => ({
    ruleId: "link.page_missing",
    severity: "SITE_FINDING_SEVERITY_WARNING",
    pageId: `aaaaaaaa-bbbb-4ccc-8ddd-${String(index).padStart(12, "0")}`,
    pageTitle: `Page ${index}`,
    pagePath: `page-${index}`,
    subject: `/missing-${index}`,
  }));
  const wire = api([
    { method: "POST", pattern: READINESS, reply: {} },
    { method: "GET", pattern: DEPLOYMENTS, reply: {} },
    { method: "GET", pattern: SITE_IMAGES, reply: {} },
    { method: "GET", pattern: SITE_HEALTH, reply: storedHealthReport({ findings, warningCount: 150, pageCount: 150, assessedPageCount: 150, truncated: true }) },
  ]);
  const result = await status(invoke(workspace, wire, { verb: "status" }).invocation);
  assert.equal(result.siteHealth.warnings, 150);
  assert.equal(result.siteHealth.findings.length, 100);
  assert.equal(result.siteHealth.findingsTruncated, true);
});

test("deploy and status select only the release changes shown by the UI", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const selection = { stagedPages: [{ pageId: STORY_PAGE_ID }], settingsChanges: [], navigationChanged: false };
  const wire = api([
    { method: "GET", pattern: DEPLOY_REVIEW, reply: selection },
    ...deployRoutes({ readiness: { hasSuccessfulStagingDeployment: true } }),
    { method: "GET", pattern: SITE_IMAGES, reply: {} },
    { method: "GET", pattern: SITE_HEALTH, reply: {} },
  ]);
  const deployed = await deploy(invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" }).invocation);
  const result = await status(invoke(workspace, wire, { verb: "status" }).invocation);
  const sent = wire.matching("POST", DEPLOY)[0].body;
  assert.deepEqual(sent.stagedPageIds, [STORY_PAGE_ID]);
  assert.deepEqual(sent.selectedSettingsTypes, []);
  assert.equal(sent.includeNavigation, false);
  assert.equal(deployed.readiness.hasSuccessfulStagingDeployment, true);
  assert.equal(Object.hasOwn(result.readiness, "hasSuccessfulStagingDeployment"), false);
  for (const call of wire.matching("POST", READINESS)) {
    assert.deepEqual(call.body.stagedPageIds, [STORY_PAGE_ID]);
    assert.deepEqual(call.body.selectedSettingsTypes ?? [], []);
    assert.equal(call.body.includeNavigation, false);
  }
});

test("status reports the acknowledged settings-only deploy while candidate readiness differs", async (site) => {
  const workspace = await fixture(site);
  const acknowledgedAt = "2023-11-14T22:13:23Z";
  const styles = { settingsType: "SETTING_TYPE_TAPROOT_STYLES", changes: [{ fieldName: "lightTheme" }] };
  const header = { settingsType: "SETTING_TYPE_SITE_HEADER", changes: [{ fieldName: "headerLayout" }] };
  let deploymentAcknowledged = false;
  let settingsChanges = [styles];
  const wire = api([
    {
      method: "GET",
      pattern: DEPLOY_REVIEW,
      reply: () => ({ stagedPages: [], settingsChanges, navigationChanged: false }),
    },
    {
      method: "POST",
      pattern: READINESS,
      reply: ({ body }) => ({
        approvedPageCount: 1,
        selectedPageCount: body.useExactPageSelection === true ? 0 : 1,
        navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] },
        hasCandidateChanges: true,
        hasSuccessfulStagingDeployment: false,
      }),
    },
    {
      method: "GET",
      pattern: STAGING_PREVIEW_STATUS,
      reply: () => ({
        siteId: SITE_ID,
        ready: true,
        stagingUrl: `https://${STAGING_HOST}/`,
        hasStagedRelease: deploymentAcknowledged,
        stagingPointerPending: false,
        ...(deploymentAcknowledged ? {
          currentAcknowledgedStagingDeploymentId: DEPLOYMENT_ID,
          currentAcknowledgedStagingAt: acknowledgedAt,
        } : {}),
      }),
    },
    ...deployRoutes({ servedReleases: [OLD_RELEASE, OLD_RELEASE, NEW_RELEASE, NEW_RELEASE] }),
  ]);
  const deployed = await deploy(invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" }).invocation);
  assert.equal(deployed.stagingServed.state, "served");
  assert.deepEqual(deployed.selection.selectedSettingsTypes, [styles.settingsType]);
  deploymentAcknowledged = true;

  for (const candidateSettings of [[styles], [styles, header]]) {
    settingsChanges = candidateSettings;
    const { invocation, progress } = invoke(workspace, wire, { verb: "status" });
    const staged = await status(invocation);
    assert.equal(staged.readiness.hasCandidateChanges, true);
    assert.equal(Object.hasOwn(staged.readiness, "hasSuccessfulStagingDeployment"), false);
    assert.equal(staged.stagingHosting.hasStagedRelease, true);
    assert.equal(staged.stagingHosting.currentAcknowledgedStagingDeploymentId, deployed.deployment.id);
    assert.equal(staged.stagingHosting.currentAcknowledgedStagingAt, acknowledgedAt);
    assert.equal(staged.stagingHosting.stagingPointerPending, false);
    assert.ok(progress.includes(`Current acknowledged stage: ${deployed.deployment.id}.`));
    assert.ok(!progress.some((line) => line.includes("no matching acknowledged stage")));
    assert.equal(wire.matching("POST", READINESS).at(-1).body.useExactPageSelection, true);
  }
});

test("staging checks record real 301 and 410 responses without following targets or exporting handoffs", async (site) => {
  const workspace = await fixture(site);
  const checked = [
    { path: "/old.html", target: "https://external.example/visit", status: 301 },
    { path: "/gone", kind: "SITE_REDIRECT_KIND_GONE", status: 410 },
  ];
  const wire = api([
    { method: "GET", pattern: REDIRECT_MAP, reply: { siteId: SITE_ID, stagingDeploymentId: DEPLOYMENT_ID, outputReleaseId: NEW_RELEASE, revision: REDIRECT_REVISION, entries: checked } },
    ...deployRoutes(),
    {
      method: "GET",
      pattern: /^\/old\.html$/u,
      reply: new Response(null, { status: 301, headers: { location: checked[0].target } }),
    },
    { method: "GET", pattern: /^\/gone$/u, reply: new Response(null, { status: 410 }) },
  ]);
  const outputPath = path.join(workspace.project, "staging-actions-output");
  await writeFile(outputPath, "");
  let stdout = "";
  let stderr = "";
  // runCli uses the real clock, so mint times follow it in this entry-point check.
  const fetch = async (url, init) => {
    if (STAGING_MINT.test(new URL(url).pathname)) {
      return jsonResponse({
        siteId: SITE_ID,
        stagingUrl: `https://${STAGING_HOST}/`,
        url: STAGING_HANDOFF_URL,
        handoffExpiresAt: new Date(Date.now() + 120_000).toISOString(),
      });
    }
    return wire.fetch(url, init);
  };
  const exitCode = await runCli({
    arguments_: ["--config", workspace.configPath, "redirects", "check", "--handoff"],
    cwd: workspace.project,
    environment: { TAPROOT_SITE_KEY: TOKEN, GITHUB_OUTPUT: outputPath },
    fetch,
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
  });
  assert.equal(exitCode, 0, stderr);
  const result = JSON.parse(stdout);
  assert.equal(result.redirects.verified, true);
  assert.deepEqual(result.redirects.items.map((row) => [row.path, row.status, row.location]), [
    ["/old.html", 301, checked[0].target],
    ["/gone", 410, ""],
  ]);
  assert.equal(result.stagingPreview.url, STAGING_HANDOFF_URL);
  assert.ok(!stderr.includes(HANDOFF_TOKEN));
  assert.ok(!(await readFile(outputPath, "utf8")).includes(HANDOFF_TOKEN));
  for (const call of wire.calls.filter((call) => call.pathname === "/old.html" || call.pathname === "/gone")) {
    assert.equal(call.headers.authorization, undefined);
    assert.match(call.headers.cookie, /^__Host-taproot_staging_preview=/u);
  }
  assert.ok(wire.calls.every((call) => call.pathname !== "/visit"));
});

test("approve's unknown-path refusal fits the result bound through the CLI, however the paths escape (TR01192)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api([{ method: "GET", pattern: PAGES_LIST, reply: { pages: [], nextPageToken: "" } }]);
  const paths = Array.from({ length: 100 }, (_, index) => `${"\"".repeat(500)}${index}`);
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli({
    arguments_: ["--config", workspace.configPath, "approve", ...paths],
    cwd: workspace.project,
    environment: { TAPROOT_SITE_KEY: TOKEN },
    fetch: wire.fetch,
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: (chunk) => { stderr += chunk; } },
  });
  assert.notEqual(exitCode, 0);
  const result = JSON.parse(stdout);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "approve.page_not_found");
  assert.ok(result.error.alternatives.length > 0 && result.error.alternatives.length < 100);
  assert.ok(Buffer.byteLength(stdout, "utf8") <= 64 * 1024);
  // The message is on stderr; JSON carries the code and the bounded list.
  assert.ok(stderr.includes(`The first ${result.error.alternatives.length} are in alternatives`), stderr.slice(-300));
});

test("redirects check reports a check that cannot finish in the same shape (TR01192)", async (site) => {
  const workspace = await fixture(site);
  const wire = api([
    {
      method: "GET",
      pattern: REDIRECT_MAP,
      reply: { siteId: SITE_ID, stagingDeploymentId: DEPLOYMENT_ID, outputReleaseId: NEW_RELEASE, revision: REDIRECT_REVISION, entries: [{ path: "/old", target: "/new", status: 301 }] },
    },
    ...deployRoutes({ stagingProbeResponse: new Response("Site not found", { status: 404 }) }),
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "redirects check", handoff: true });
  const result = await VERB_HANDLERS["redirects check"](invocation);
  assert.equal(result.ok, true);
  assert.equal(result.routeCheck, "unresolved");
  assert.equal(result.redirects.verified, false);
  assert.deepEqual(result.redirects.items, []);
  assert.equal(result.redirects.error.code, "staging.gate_unavailable");
  assert.equal(result.stagingPreview.url, STAGING_HANDOFF_URL);
  assert.ok(progress.some((line) => line.includes("could not finish")));
});

for (const environment of ["current", "changed-stage", "old-edge", "changed-edge"]) {
  test(`redirects check fences a kept folder with ${environment} evidence`, async (site) => {
    const workspace = await fixture(site);
    let reads = 0;
    const acknowledgedRelease = environment === "changed-edge" ? OLD_RELEASE : NEW_RELEASE;
    let edgeRelease = environment === "old-edge" ? OLD_RELEASE : acknowledgedRelease;
    const wire = api([
      {
        method: "GET",
        pattern: REDIRECT_MAP,
        reply: (call) => {
          assert.equal(call.query.get("staging"), "true");
          const changedStage = reads++ > 0 && environment === "changed-stage";
          return {
            siteId: SITE_ID,
            stagingDeploymentId: changedStage ? STAGING_DEPLOYMENT_ID : DEPLOYMENT_ID,
            outputReleaseId: acknowledgedRelease,
            revision: REDIRECT_REVISION,
            pathsWaitingForMove: ["/thoughts"],
            entries: [{ path: "/elsewhere", target: "/new", status: 301 }],
          };
        },
      },
      ...deployRoutes(),
      { method: "GET", pattern: /^\/thoughts$/u, reply: () => stagedPageResponse(edgeRelease) },
      {
        method: "GET",
        pattern: /^\/elsewhere$/u,
        reply: () => {
          if (environment === "changed-edge") edgeRelease = NEW_RELEASE;
          return new Response(null, { status: 301, headers: { location: "/new" } });
        },
      },
    ]);
    const { invocation, progress } = invoke(workspace, wire, { verb: "redirects check" });
    const result = await VERB_HANDLERS["redirects check"](invocation);

    assert.deepEqual(result.redirects.waitingForMove, { total: 1, items: ["/thoughts"] });
    assert.equal(result.redirects.checked, 1);
    assert.equal(result.redirects.failed, 0);
    assert.equal(result.redirects.revisionUnchanged, environment !== "changed-stage");
    assert.equal(result.redirects.stagingReleaseVerified, environment === "current" || environment === "changed-stage");
    assert.equal(result.redirects.verified, environment === "current");
    assert.deepEqual(wire.matching("GET", /^\/(thoughts|elsewhere)$/u).map((call) => call.pathname),
      ["/thoughts", "/elsewhere", "/thoughts"]);
    assert.ok(progress.some((line) => line.includes("Stage the page moves")));
  });
}

test("redirects check reads the canonical not-found page when both / and /404 redirect", async (site) => {
  const workspace = await fixture(site);
  const redirect = () => new Response(null, { status: 301, headers: { location: "/about" } });
  const canonicalNotFound = /^\/404\.html$/u;
  const wire = api([
    {
      method: "GET",
      pattern: REDIRECT_MAP,
      reply: {
        ...emptyRedirectMap(),
        stagingDeploymentId: DEPLOYMENT_ID,
        outputReleaseId: NEW_RELEASE,
        entries: ["/", "/404"].map((path) => ({ path, target: "/about", status: 301 })),
      },
    },
    ...deployRoutes().map((route) => route.pattern === STAGING_PREVIEW_ROOT ? {
      ...route,
      reply: (call) => call.query.size === 0 ? redirect() : route.reply(call),
    } : route),
    { method: "GET", pattern: /^\/404$/u, reply: redirect },
    { method: "GET", pattern: canonicalNotFound, reply: () => stagedPageResponse(NEW_RELEASE, 404) },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "redirects check" });
  const result = await VERB_HANDLERS["redirects check"](invocation);

  assert.equal(result.redirects.stagingReleaseVerified, true);
  assert.equal(result.redirects.verified, true);
  assert.equal(result.redirects.matched, 2);
  assert.equal(wire.matching("GET", canonicalNotFound).length, 2);
});

test("redirect checks refuse gate bounces as proof and report a map revision changed during checks", async (site) => {
  const workspace = await fixture(site);
  let reads = 0;
  const wire = api([
    {
      method: "GET",
      pattern: REDIRECT_MAP,
      reply: () => ({
        siteId: SITE_ID,
        stagingDeploymentId: DEPLOYMENT_ID, outputReleaseId: NEW_RELEASE, revision: reads++ === 0 ? REDIRECT_REVISION : NEXT_REDIRECT_REVISION,
        entries: [{ path: "/old", target: "/new", status: 301 }],
      }),
    },
    ...deployRoutes(),
    {
      method: "GET",
      pattern: /^\/old$/u,
      reply: new Response(null, { status: 302, headers: { location: STAGING_HANDOFF_URL } }),
    },
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "redirects check" });
  const result = await VERB_HANDLERS["redirects check"](invocation);
  assert.equal(result.redirects.verified, false);
  assert.equal(result.redirects.revisionUnchanged, false);
  assert.equal(result.redirects.items[0].location, "[withheld]");
  assert.ok(progress.every((line) => !line.includes(HANDOFF_TOKEN)));
});

test("phase timings retain retries, omit unobserved durations and keep legacy evidence unknown", async () => {
  const { normalizeDeployment } = await import("../src/api.js");
  const record = deploymentRecord({
    phaseHistory: {
      phases: [
        { enteredAt: "2026-09-08T00:00:00Z" },
        { status: "DEPLOYMENT_STATUS_GENERATING", enteredAt: "2026-09-08T00:00:01Z" },
        { status: "DEPLOYMENT_STATUS_DEPLOYING", enteredAt: "2026-09-08T00:00:02Z" },
        { status: "DEPLOYMENT_STATUS_GENERATING", enteredAt: "2026-09-08T00:10:01Z" },
        { status: "DEPLOYMENT_STATUS_COMPLETED", enteredAt: "2026-09-08T00:10:04Z" },
      ],
    },
  });
  const result = normalizeDeployment(record);
  assert.equal(result.phaseTimings.phases.length, 5);
  [1000, 1000, 599000, 3000].forEach((duration, index) => {
    assertTimeCloseTo(result.phaseTimings.phases[index].durationMilliseconds, duration);
  });
  assert.equal(result.phaseTimings.phases[4].durationMilliseconds, undefined);
  assert.equal(result.phaseTimings.phases[3].status, "DEPLOYMENT_STATUS_GENERATING");
  assert.deepEqual(normalizeDeployment(deploymentRecord()).phaseTimings, { known: false });
  record.phaseHistory.phases[1].enteredAt = "2026-09-07T00:00:00Z";
  assert.throws(() => normalizeDeployment(record), (error) => error.code === "api.deployment_phase_contract");
});

test("a deployment wait reports each phase once when entered and once when it ends, then ends the wait", async (site) => {
  const workspace = await fixture(site);
  const routes = deployRoutes().filter((route) => route.pattern !== DEPLOYMENTS);
  const wire = api([
    ...routes,
    phasedDeployments([
      { status: "DEPLOYMENT_STATUS_GENERATING", phases: [GENERATING] },
      { status: "DEPLOYMENT_STATUS_GENERATING", phases: [GENERATING] },
      { status: "DEPLOYMENT_STATUS_DEPLOYING", phases: [GENERATING, DEPLOYING] },
      { status: "DEPLOYMENT_STATUS_DEPLOYING", phases: [GENERATING, DEPLOYING] },
      { status: "DEPLOYMENT_STATUS_COMPLETED", phases: [GENERATING, DEPLOYING, COMPLETED] },
    ]),
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  let waitEnded = 0;
  const onProgress = Object.assign((message, event) => invocation.onProgress(message, event), {
    endWait: () => {
      waitEnded += 1;
    },
  });

  await deploy({ ...invocation, onProgress });

  const phaseLines = progress.filter((line) => line.startsWith("Deployment phase"));
  assert.equal(new Set(phaseLines).size, phaseLines.length, "no phase line repeats");
  const generating = phaseLines.filter((line) => line.includes("DEPLOYMENT_STATUS_GENERATING"));
  assert.equal(generating.length, 2, "once while it runs, once when it ends");
  assert.equal(generating.filter((line) => line.includes("ms until")).length, 1);
  assert.ok(generating.some((line) => line.includes("4000ms until")));
  assert.equal(waitEnded, 1);
});

test("a failed deployment still reports its phases and ends the wait before the failure surfaces", async (site) => {
  const workspace = await fixture(site);
  const routes = deployRoutes().filter((route) => route.pattern !== DEPLOYMENTS);
  const wire = api([
    ...routes,
    phasedDeployments([
      { status: "DEPLOYMENT_STATUS_GENERATING", phases: [GENERATING] },
      { status: "DEPLOYMENT_STATUS_FAILED", errorMessage: "Site Health: An image finding does not match the frozen candidate.", phases: [GENERATING, ["DEPLOYMENT_STATUS_FAILED", "2026-09-08T00:00:03Z"]] },
    ]),
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  let waitEnded = 0;
  const onProgress = Object.assign((message, event) => invocation.onProgress(message, event), {
    endWait: () => {
      waitEnded += 1;
    },
  });

  await assert.rejects(
    deploy({ ...invocation, onProgress }),
    (error) => {
      const { error: result } = failureResult(error);
      assert.equal(result.code, "deploy.failed");
      assert.equal(result.status, "DEPLOYMENT_STATUS_FAILED");
      assert.equal(result.reason, "Site Health: An image finding does not match the frozen candidate.");
      return true;
    },
  );

  assert.ok(progress.some((line) => line.includes("DEPLOYMENT_STATUS_FAILED entered")));
  assert.equal(waitEnded, 1);
});

test("a deployment that never appears in the log ends the wait too", async (site) => {
  const workspace = await fixture(site);
  const routes = deployRoutes().filter((route) => route.pattern !== DEPLOYMENTS);
  const wire = api([...routes, { method: "GET", pattern: DEPLOYMENTS, reply: { deployments: [], nextPageToken: "" } }]);
  const { invocation } = invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" });
  let waitEnded = 0;
  const onProgress = Object.assign((message, event) => invocation.onProgress(message, event), {
    endWait: () => {
      waitEnded += 1;
    },
  });

  await assert.rejects(deploy({ ...invocation, onProgress }), (error) => error.code === "deploy.not_observable");

  assert.equal(waitEnded, 1);
});

test("preview failure reports typed diagnostic context without renderer content", async (site) => {
  const workspace = await fixture(site);
  const diagnostic = {
    errorClass: "preview.revision_mismatch",
    pageId: ABOUT_PAGE_ID,
    nodeType: "inlineFacts",
    attribute: "value",
  };
  const wire = api([
    {
      method: "POST",
      pattern: PREVIEW_CREATE,
      reply: { preview: previewRecord(), storedPreviewCap: 10, storedPreviewCount: 1 },
    },
    {
      method: "GET",
      pattern: PREVIEW_STATUS,
      reply: previewRecord({
        status: "AUTHORING_PREVIEW_STATUS_FAILED",
        failureCode: "preview.render_failed",
        failureDiagnostic: diagnostic,
      }),
    },
  ]);
  await assert.rejects(
    previewPage(invoke(workspace, wire, { verb: "preview page", pageId: ABOUT_PAGE_ID }).invocation),
    (error) => {
      assert.equal(error.code, "preview.render_failed");
      assert.deepEqual(failureResult(error).error.diagnostic, diagnostic);
      assert.ok(error.message.includes("preview.revision_mismatch"));
      return true;
    },
  );
});

test("deploy --staging asks for the estimate with the same failed-preview override it will send", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const wire = api(deployRoutes({ readiness: { plannedPageCount: 3 } }));
  await deploy(invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" }).invocation);
  await deploy(
    invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", allowFailedPreview: true }).invocation,
  );

  assert.equal(wire.matching("POST", READINESS)[0].body.allowFailedPreview, undefined);
  assert.equal(wire.matching("POST", READINESS)[1].body.allowFailedPreview, true);
});

test("deploy names a failed candidate preview and sends its override only when explicit", async (site) => {
  const workspace = await fixture(site);
  const wire = api(deployRoutes({
    deployReply: (call) =>
      call.body.allowFailedPreview
        ? { deployment: deploymentRecord({ status: "DEPLOYMENT_STATUS_COMPLETED" }) }
        : jsonResponse(
          violation("AuthoringPreviewFailed", `Snapshot ${SNAPSHOT_ID} failed for page ${ABOUT_PAGE_ID}.`),
          400,
        ),
  }));
  await assert.rejects(
    deploy(invoke(workspace, wire, { verb: "deploy", deployTarget: "staging" }).invocation),
    (error) => {
      assert.equal(error.code, "deploy.preview_failed");
      assert.ok(error.message.includes(SNAPSHOT_ID));
      assert.ok(error.message.includes("--allow-failed-preview"));
      return true;
    },
  );
  await deploy(
    invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", allowFailedPreview: true }).invocation,
  );
  assert.equal(wire.matching("POST", DEPLOY)[0].body.allowFailedPreview, undefined);
  assert.equal(wire.matching("POST", DEPLOY)[1].body.allowFailedPreview, true);
});

test("pull on a managed Docs site snapshots settings only and records the surface in the manifest", async (site) => {
  const workspace = await fixture(site, {}, { config: { authoringSurface: "docs-presentation" } });
  const wire = api(docsSettingsRoutes());
  const { invocation, progress } = invoke(workspace, wire, { verb: "pull", surface: "docs-presentation" });
  const result = await pull(invocation);

  assert.equal(result.ok, true);
  assert.equal(result.authoringSurface, "docs-presentation");
  assert.equal(result.pages.total, 0);
  assert.equal(result.navigation, undefined);
  assert.equal(result.redirects, undefined);
  assert.deepEqual(result.settings.pulled, [
    "SETTING_TYPE_TAPROOT_STYLES",
    "SETTING_TYPE_BRAND",
    "SETTING_TYPE_SITE_HEADER",
    "SETTING_TYPE_SITE_PUBLISHING_PREFERENCES",
  ]);
  // No page, navigation, or redirect read was made: those are the reads a
  // Docs site refuses, and the wire has no route for them.
  assert.equal(wire.matching("GET", PAGES_LIST).length, 0);
  assert.equal(wire.matching("GET", NAVIGATION).length, 0);
  assert.equal(wire.matching("GET", REDIRECT_MAP).length, 0);
  const manifest = await readWorkspaceJson(workspace, ".taproot-site-manifest.json");
  assert.equal(manifest.authoringSurface, "docs-presentation");
  assert.equal(manifest.navigation, undefined);
  assert.deepEqual(manifest.pages, []);
  await assert.rejects(readWorkspaceJson(workspace, "nav.json"));
  assert.ok(progress.some((line) => /managed Docs site/u.test(line)));
});

test("status on a managed Docs site reports the reads it cannot make as not covered", async (site) => {
  const workspace = await fixture(site, {}, { config: { authoringSurface: "docs-presentation" } });
  const wire = api([
    // The review names pages and navigation the site cannot deploy; readiness
    // is asked about the settings-only candidate deploy would send instead.
    {
      method: "GET",
      pattern: DEPLOY_REVIEW,
      reply: {
        stagedPages: [{ pageId: STORY_PAGE_ID }],
        settingsChanges: [{ settingsType: "SETTING_TYPE_BRAND", changes: [{ path: "faviconId" }] }],
        navigationChanged: true,
      },
    },
    { method: "POST", pattern: READINESS, reply: { state: "PAGE_PUBLISHING_READINESS_STATE_READY",
        navigationReadiness: { state: "NAVIGATION_PUBLISHING_READINESS_STATE_READY", blockers: [] }, blockers: [] } },
    { method: "GET", pattern: DEPLOYMENTS, reply: { deployments: [], nextPageToken: "" } },
  ]);
  const result = await status(invoke(workspace, wire, { verb: "status", surface: "docs-presentation" }).invocation);

  assert.equal(result.authoringSurface, "docs-presentation");
  assert.equal(result.readiness.state, "PAGE_PUBLISHING_READINESS_STATE_READY");
  // Status reports readiness in the same shape deploy does, site-wide change flags included.
  assert.deepEqual(
    [result.readiness.redirectsChanged, result.readiness.formsChanged, result.readiness.videosChanged],
    [false, false, false],
  );
  assert.equal(result.images.covered, false);
  assert.equal(result.images.total, undefined);
  assert.equal(result.siteHealth.covered, false);
  assert.equal(wire.matching("GET", SITE_IMAGES).length, 0);
  assert.equal(wire.matching("GET", SITE_HEALTH).length, 0);
  const readinessCall = wire.matching("POST", READINESS)[0];
  assert.deepEqual((readinessCall.body.stagedPageIds ?? []), []);
  assert.equal(readinessCall.body.includeNavigation, false);
  assert.deepEqual((readinessCall.body.selectedSettingsTypes ?? []), ["SETTING_TYPE_BRAND"]);
});

test("delivery check --production verifies the public origin it is given and reports every dimension", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([linkedPage({ pageId: ABOUT_PAGE_ID, path: "about", title: "About" })], {
      deployments: { production: { id: DEPLOYMENT_ID, status: "DEPLOYMENT_STATUS_COMPLETED", completedAt: "2026-08-20T00:01:00Z" } },
    }),
  });
  const wire = api(deliveryRoutes());
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "delivery check",
    deployTarget: "production",
    deliveryUrl: `${PUBLIC_ORIGIN}/`,
    browser: false,
  });
  const result = await deliveryCheck(invocation);
  assert.equal(result.verb, "delivery check");
  assert.equal(result.environment, "DEPLOYMENT_ENVIRONMENT_PRODUCTION");
  assert.equal(result.verdict, "ok");
  const actualWithTimingFields218 = result.deployment;
  assert.deepEqual(actualWithTimingFields218, { id: DEPLOYMENT_ID, completedAt: actualWithTimingFields218["completedAt"], recordedInWorkspace: true });
  assertTimeCloseTo(Date.parse(actualWithTimingFields218["completedAt"]), Date.parse("2026-08-20T00:01:00Z"));
  assert.equal(result.target.url, `${PUBLIC_ORIGIN}/`);
  assert.equal(result.target.resolvedFrom, "option");
  assert.equal(result.target.stagingAuthorized, false);
  assert.deepEqual(result.routes.items.map((item) => item.path), ["/", "/about/"]);
  assert.equal(result.runtime.compatible, true);
  assert.equal(result.browser.status, "unchecked");
  assert.equal(result.browser.reason, "disabled");
  assert.ok(result.doesNotProve.some((line) => /returning browser/u.test(line)));
  // Read-only: the platform API saw the deployment log and the page list; the public origin saw only GETs.
  assert.deepEqual(wire.calls.filter((call) => call.pathname.startsWith("/api/")).map((call) => `${call.method} ${call.pathname}`), [
    `GET /api/v1/sites/${SITE_ID}/deployments`,
  ]);
  assert.ok(wire.calls.every((call) => call.method === "GET"));
  assert.ok(progress.some((line) => /Delivery verified over HTTP/u.test(line)));
});

test("delivery check spends its route allowance on every template before repeating one", async (site) => {
  const posts = Array.from({ length: 25 }, (_, index) => linkedPage({
    pageId: `7777777${index % 10}-7777-4777-8777-77777777${String(index).padStart(4, "0")}`,
    path: `journal/post-${index}`,
    title: `Post ${index}`,
    templateType: "TEMPLATE_TYPE_ARTICLE",
  }));
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      ...posts,
      linkedPage({ pageId: STORY_PAGE_ID, path: "recipes/lemon-bars", title: "Lemon bars", templateType: "TEMPLATE_TYPE_RECIPE" }),
    ]),
  });
  const html = () => new Response(deliveredHtml(), { status: 200, headers: { "content-type": "text/html" } });
  const wire = api([
    ...deliveryRoutes(),
    { method: "GET", pattern: /^\/(journal\/post-\d+|recipes\/lemon-bars)\/$/u, reply: html },
  ]);
  const { invocation } = invoke(workspace, wire, {
    verb: "delivery check",
    deployTarget: "production",
    deliveryUrl: `${PUBLIC_ORIGIN}/`,
    browser: false,
  });
  const result = await deliveryCheck(invocation);
  const checked = result.routes.items.map((item) => item.path);
  assert.equal(result.routes.truncated, true);
  // The recipe is the last page in the manifest, yet it is among the routes
  // fetched: the first article and the recipe are chosen before the second article.
  assert.deepEqual(checked.slice(0, 3), ["/", "/journal/post-0/", "/recipes/lemon-bars/"]);
});

test("delivery check does not fetch a never-saved page that pull kept (TR01420)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      linkedPage({ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }),
      // Kept pending: a path and a resource id, but no page id and no saved status.
      { resourceId: STORY_PAGE_ID, path: "unsaved", title: "Unsaved", status: "PAGE_STATUS_DRAFT" },
      { path: "also-unsaved", title: "Also unsaved" },
    ]),
  });
  const wire = api(deliveryRoutes());
  const { invocation } = invoke(workspace, wire, {
    verb: "delivery check",
    deployTarget: "production",
    deliveryUrl: `${PUBLIC_ORIGIN}/`,
    browser: false,
  });
  const result = await deliveryCheck(invocation);
  assert.deepEqual(result.routes.items.map((item) => item.path), ["/", "/about/"]);
  assert.equal(wire.calls.some((call) => /unsaved/u.test(call.pathname)), false);
  assert.equal(result.verdict, "ok");
});

test("delivery check reports a saved unapproved page as unchecked instead of fetching it", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      linkedPage({ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }),
      // Saved but not approved: it has a page id and a draft status.
      { resourceId: STORY_PAGE_ID, pageId: STORY_PAGE_ID, path: "draft-story", title: "Draft", status: "PAGE_STATUS_DRAFT" },
      { path: "also-unsaved", title: "Also unsaved" },
      // A stale draft home entry is never listed: '/' is always probed.
      { resourceId: "55555555-5555-4555-8555-555555555555", pageId: "55555555-5555-4555-8555-555555555555", path: "", title: "Home", status: "PAGE_STATUS_DRAFT" },
    ]),
  });
  const wire = api(deliveryRoutes());
  const messages = [];
  const { invocation } = invoke(workspace, wire, {
    verb: "delivery check",
    deployTarget: "production",
    deliveryUrl: `${PUBLIC_ORIGIN}/`,
    browser: false,
  });
  invocation.onProgress = (message) => messages.push(message);
  const result = await deliveryCheck(invocation);
  assert.deepEqual(result.routes.items.map((item) => item.path), ["/", "/about/"]);
  assert.deepEqual(result.uncheckedRoutes.items.map((item) => item.path), ["/draft-story/"]);
  assert.equal(result.uncheckedRoutes.total, 1);
  assert.equal(result.verdictCovers, "sampled routes and the checks made from them");
  assert.match(result.uncheckedRoutes.basis, /manifest/u);
  assert.ok(messages.some((message) => /verdict covers the sampled routes and the checks made from them/u.test(message)));
  assert.equal(wire.calls.some((call) => /draft-story/u.test(call.pathname)), false);
  assert.ok(messages.some((message) => /left out of the authored-route sample.*run pull/u.test(message)));
});

test("delivery check prints the route count it checks, with the home page counted once (TR01428)", async (site) => {
  const html = () => new Response(deliveredHtml(), { status: 200, headers: { "content-type": "text/html" } });
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      // A published home entry with a page id and a resource id: the old count added a second '/' for it.
      linkedPage({ pageId: HOME_PAGE_ID, path: "", title: "Home" }),
      linkedPage({ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }),
      linkedPage({ pageId: STORY_PAGE_ID, path: "contact", title: "Contact" }),
      linkedPage({ pageId: NEW_PAGE_ID, path: "404", title: "Not found" }),
    ]),
  });
  const wire = api([...deliveryRoutes(), { method: "GET", pattern: /^\/(contact|404)\/$/u, reply: html }]);
  const { invocation, progress } = invoke(workspace, wire, DELIVERY_OPTIONS);
  const result = await deliveryCheck(invocation);
  assert.deepEqual(result.routes.items.map((item) => item.path).sort(), ["/", "/404/", "/about/", "/contact/"]);
  const printed = progress.map((line) => /\((\d+) route\(s\), assets, runtime\)/u.exec(line)?.[1]).find((count) => count !== undefined);
  assert.equal(Number(printed), 4);
  assert.equal(result.routes.checked, 4);
});

test("every delivery report carries verdictCovers and uncheckedRoutes, a failed one included (TR01428)", async (site) => {
  const COVERS = "sampled routes and the checks made from them";
  const run = async (pages, routes) => {
    const workspace = await fixture(site, pages === undefined ? {} : { ".taproot-site-manifest.json": manifestFixture(pages) });
    const { invocation } = invoke(workspace, api(routes), DELIVERY_OPTIONS);
    return await deliveryCheck(invocation);
  };
  const clean = await run([linkedPage({ pageId: ABOUT_PAGE_ID, path: "about", title: "About" })], deliveryRoutes());
  assert.equal(clean.verdict, "ok");
  assert.equal(clean.verdictCovers, COVERS);
  assert.deepEqual([clean.uncheckedRoutes.items, clean.uncheckedRoutes.total], [[], 0]);

  const left = await run([
    linkedPage({ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }),
    { resourceId: STORY_PAGE_ID, pageId: STORY_PAGE_ID, path: "draft-story", title: "Draft", status: "PAGE_STATUS_DRAFT" },
  ], deliveryRoutes());
  assert.equal(left.verdictCovers, COVERS);
  assert.deepEqual(left.uncheckedRoutes.items.map((item) => item.path), ["/draft-story/"]);

  // No manifest: the sample holds only '/', and the origin serves nothing, so the verdict is failed.
  const failed = await run(undefined, deliveryRoutes().filter((route) => route.pattern === DEPLOYMENTS));
  assert.equal(failed.verdict, "failed");
  assert.equal(failed.routes.checked, 1);
  assert.equal(failed.verdictCovers, COVERS);
  assert.deepEqual(failed.uncheckedRoutes.items, []);
  assert.equal(failed.uncheckedRoutes.total, 0);
});

test("delivery check fits long unchecked paths and strips control characters from them", async (site) => {
  const long = (index) => `${"é".repeat(200)}-${index}\u0085\u202e`;
  const pages = [linkedPage({ pageId: ABOUT_PAGE_ID, path: "about", title: "About" })];
  for (let index = 0; index < 40; index += 1) {
    const id = `44444444-4444-4444-8444-${String(index).padStart(12, "0")}`;
    pages.push({ resourceId: id, pageId: id, path: long(index), title: "Draft", status: "PAGE_STATUS_DRAFT" });
  }
  const workspace = await fixture(site, { ".taproot-site-manifest.json": manifestFixture(pages) });
  const wire = api(deliveryRoutes());
  const { invocation } = invoke(workspace, wire, {
    verb: "delivery check",
    deployTarget: "production",
    deliveryUrl: `${PUBLIC_ORIGIN}/`,
    browser: false,
  });
  const result = await deliveryCheck(invocation);
  assert.equal(result.uncheckedRoutes.total, 40);
  assert.equal(result.uncheckedRoutes.truncated, true);
  assert.ok(result.uncheckedRoutes.items.length > 0 && result.uncheckedRoutes.items.length < 20);
  assert.ok(Buffer.byteLength(JSON.stringify(result.uncheckedRoutes), "utf8") <= 8 * 1024);
  assert.ok(Buffer.byteLength(JSON.stringify(result), "utf8") < 64 * 1024);
  for (const item of result.uncheckedRoutes.items) assert.doesNotMatch(item.path, /[\u0080-\u009f\u202a-\u202e]/u);
});

test("delivery check fails a page that pins no runtime, with a differing workspace record", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([], {
      deployments: { production: { id: STAGING_DEPLOYMENT_ID, status: "DEPLOYMENT_STATUS_COMPLETED", completedAt: "2026-08-19T00:00:00Z" } },
    }),
  });
  const wire = api(deliveryRoutes({ pinned: false }));
  const { invocation, progress } = invoke(workspace, wire, {
    verb: "delivery check",
    deployTarget: "production",
    deliveryUrl: `${PUBLIC_ORIGIN}/`,
    browser: false,
  });
  const result = await deliveryCheck(invocation);
  assert.equal(result.verdict, "failed");
  assert.equal(result.runtime.pinned, false);
  assert.equal(result.deployment.recordedInWorkspace, false);
  assert.equal(result.deployment.workspaceRecordedId, STAGING_DEPLOYMENT_ID);
  assert.ok(result.failures.some((line) => /does not pin a runtime version and entry/u.test(line)));
  assert.ok(progress.some((line) => /latest completed production deployment is/u.test(line)));
});

test("delivery check refuses without a completed deployment, and production without --url, before touching the target", async (testContext) => {
  await testContext.test("no completed deployment", async (site) => {
    const workspace = await fixture(site);
    const wire = api(deliveryRoutes({ completed: false }));
    await assert.rejects(
      deliveryCheck(invoke(workspace, wire, { verb: "delivery check", deployTarget: "production", deliveryUrl: `${PUBLIC_ORIGIN}/`, browser: false }).invocation),
      (error) => error?.code === "delivery.no_completed_deployment",
    );
    assert.ok(wire.calls.every((call) => call.pathname.startsWith("/api/")));
  });
  await testContext.test("staging refuses --url", async (site) => {
    const workspace = await fixture(site);
    const wire = api(deliveryRoutes({ environment: "DEPLOYMENT_ENVIRONMENT_STAGING" }));
    await assert.rejects(
      deliveryCheck(invoke(workspace, wire, { verb: "delivery check", deployTarget: "staging", deliveryUrl: `${PUBLIC_ORIGIN}/`, browser: false }).invocation),
      (error) => error?.code === "delivery.url_not_for_staging" && error?.exitCode === 2,
    );
    assert.ok(wire.calls.every((call) => call.pathname.startsWith("/api/")));
  });
  await testContext.test("production needs --url", async (site) => {
    const workspace = await fixture(site);
    const wire = api(deliveryRoutes());
    await assert.rejects(
      deliveryCheck(invoke(workspace, wire, { verb: "delivery check", deployTarget: "production", browser: false }).invocation),
      (error) => error?.code === "delivery.production_url_required" && error?.exitCode === 2,
    );
    assert.ok(wire.calls.every((call) => call.pathname.startsWith("/api/")));
  });
});

test("delivery check --staging follows the handoff's host when the acknowledged host moved after the status read", async (site) => {
  const workspace = await fixture(site);
  const movedHost = `moved-${STAGING_HOST}`;
  const cookieValue = "C".repeat(43);
  const routes = deliveryRoutes({ environment: "DEPLOYMENT_ENVIRONMENT_STAGING" }).filter((route) => route.pattern.source !== "^\\/$");
  const wire = api([
    { method: "GET", pattern: STAGING_PREVIEW_STATUS, reply: { siteId: SITE_ID, ready: true, stagingUrl: `https://${STAGING_HOST}/` } },
    {
      method: "POST",
      pattern: STAGING_MINT,
      reply: {
        siteId: SITE_ID,
        stagingUrl: `https://${movedHost}/`,
        url: `https://${movedHost}/?__taproot_preview_handoff=${HANDOFF_TOKEN}`,
        handoffExpiresAt: HANDOFF_EXPIRES_AT,
      },
    },
    {
      method: "GET",
      pattern: STAGING_PREVIEW_ROOT,
      reply: (call) => {
        if (call.query.has("__taproot_preview_handoff")) {
          return new Response("", {
            status: 302,
            headers: {
              location: `https://${movedHost}/?__taproot_preview_check=1`,
              "set-cookie": `__Host-taproot_staging_preview=${cookieValue}; Path=/; Secure; HttpOnly; SameSite=Lax`,
            },
          });
        }
        if (call.query.has("__taproot_preview_check")) return new Response("", { status: 302, headers: { location: `https://${movedHost}/` } });
        return new Response(deliveredHtml([]), { status: 200, headers: { "content-type": "text/html" } });
      },
    },
    ...routes,
  ]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "delivery check", deployTarget: "staging", browser: false });
  const result = await deliveryCheck(invocation);
  assert.equal(result.target.url, `https://${movedHost}/`);
  assert.ok(progress.some((line) => /staging host changed/u.test(line)));
});

test("delivery check --staging keeps a handoff-bearing browser redirect out of the result and GITHUB_OUTPUT, inside the output bound", async (site) => {
  const workspace = await fixture(site);
  const cookieValue = "D".repeat(43);
  const leaked = `https://${STAGING_HOST}/?__taproot_preview_handoff=${HANDOFF_TOKEN}`;
  const routes = deliveryRoutes({ environment: "DEPLOYMENT_ENVIRONMENT_STAGING" }).filter((route) => route.pattern.source !== "^\\/$");
  const wire = api([
    { method: "GET", pattern: STAGING_PREVIEW_STATUS, reply: { siteId: SITE_ID, ready: true, stagingUrl: `https://${STAGING_HOST}/` } },
    { method: "POST", pattern: STAGING_MINT, reply: { siteId: SITE_ID, stagingUrl: `https://${STAGING_HOST}/`, url: STAGING_HANDOFF_URL, handoffExpiresAt: HANDOFF_EXPIRES_AT } },
    {
      method: "GET",
      pattern: STAGING_PREVIEW_ROOT,
      reply: (call) => {
        if (call.query.has("__taproot_preview_handoff")) {
          return new Response("", {
            status: 302,
            headers: {
              location: `https://${STAGING_HOST}/?__taproot_preview_check=1`,
              "set-cookie": `__Host-taproot_staging_preview=${cookieValue}; Path=/; Secure; HttpOnly; SameSite=Lax`,
            },
          });
        }
        if (call.query.has("__taproot_preview_check")) return new Response("", { status: 302, headers: { location: `https://${STAGING_HOST}/` } });
        return new Response(deliveredHtml([]), { status: 200, headers: { "content-type": "text/html" } });
      },
    },
    ...routes,
  ]);
  // A browser whose every navigation lands on a same-origin URL that carries the handoff token.
  const listeners = new Map();
  const fakePlaywright = {
    chromium: {
      launch: async () => ({
        newBrowserCDPSession: async () => ({ send: async () => undefined, on: (event, listener) => listeners.set(event, listener) }),
        newContext: async () => ({
          addCookies: async () => undefined,
          newCDPSession: async () => ({ send: async () => undefined, on: (event, listener) => listeners.set(event, listener) }),
          newPage: async () => ({
            goto: async () => {
              listeners.get("Fetch.requestPaused")?.({ requestId: "r", request: { url: leaked } });
              const first = { url: () => `https://${STAGING_HOST}/` };
              return { request: () => ({ url: () => leaked, redirectedFrom: () => first }) };
            },
            url: () => leaked,
            waitForFunction: async () => undefined,
            evaluate: async () => ({ rootDefined: true, themeReady: true, loadingHeld: false, runtimeEntries: [leaked], capabilitiesDefined: 0 }),
          }),
          close: async () => undefined,
        }),
        close: async () => undefined,
      }),
    },
  };
  const { invocation, progress } = invoke(workspace, wire, { verb: "delivery check", deployTarget: "staging", importPlaywright: async () => fakePlaywright });
  const result = await deliveryCheck(invocation);
  assert.equal(result.browser.status, "checked");
  assert.equal(result.browser.fresh.finalUrl, "[withheld]");
  assert.equal(result.browser.fresh.loadedEntry, "[withheld]");
  assert.equal(result.browser.returning.finalUrl, "[withheld]");
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes(HANDOFF_TOKEN));
  assert.ok(!serialized.includes(cookieValue));
  assert.ok(!progress.some((line) => line.includes(HANDOFF_TOKEN) || line.includes(cookieValue)));
  assert.ok(Buffer.byteLength(serialized, "utf8") <= LIMITS.githubOutputBytes);
  const outputPath = path.join(workspace.project, "github-output.txt");
  await writeFile(outputPath, "");
  await writeGithubActionsOutput(outputPath, result);
  const written = await readFile(outputPath, "utf8");
  assert.ok(written.includes("[withheld]"));
  assert.ok(!written.includes(HANDOFF_TOKEN));
  assert.ok(!written.includes(cookieValue));
});

test("staging review refuses a site with a ready host and no acknowledged staging release", async (site) => {
  const workspace = await fixture(site);
  const wire = api([stagingReviewStatus(false)]);
  const { invocation } = invoke(workspace, wire, { verb: "staging review" });

  await assert.rejects(stagingReview(invocation), (error) =>
    error.code === "staging.deployment_required" && /taproot-site deploy --staging/u.test(error.message));
  assert.equal(wire.matching("POST", STAGING_MINT).length, 0);
});

test("staging review needs positive evidence of a staging release", async (site) => {
  const workspace = await fixture(site);
  for (const staging of [
    { ...stagingReviewStatus(), reply: { siteId: SITE_ID, ready: true, stagingUrl: `https://${STAGING_HOST}/` } },
    { ...stagingReviewStatus(false), reply: { siteId: SITE_ID, ready: false, hasStagedRelease: false } },
  ]) {
    const wire = api([staging]);
    const { invocation } = invoke(workspace, wire, { verb: "staging review" });
    await assert.rejects(stagingReview(invocation), (error) =>
      error.code === (staging.reply.ready ? "staging.release_status_unavailable" : "staging.host_unavailable"));
    assert.equal(wire.matching("POST", STAGING_MINT).length, 0);
  }
});

test("staging review mints a fresh handoff on the presentation surface and reports it only in the result", async (site) => {
  const workspace = await fixture(site, {}, { config: { authoringSurface: "docs-presentation" } });
  const wire = api([stagingReviewStatus(), {
    method: "POST",
    pattern: STAGING_MINT,
    reply: { siteId: SITE_ID, stagingUrl: `https://${STAGING_HOST}/`, url: STAGING_HANDOFF_URL, handoffExpiresAt: HANDOFF_EXPIRES_AT },
  }]);
  const { invocation, progress } = invoke(workspace, wire, { verb: "staging review", surface: "docs-presentation" });
  const result = await stagingReview(invocation);
  assert.equal(result.verb, "staging review");
  assert.equal(result.stagingPreview.url, STAGING_HANDOFF_URL);
  assert.match(result.stagingPreview.review, /light and dark/u);
  assert.ok(result.stagingPreview.review.includes(STAGING_REVIEW_SESSION_NOTE));
  assert.ok(!progress.some((line) => line.includes(HANDOFF_TOKEN)));
  assert.equal(wire.matching("POST", STAGING_MINT).length, 1);
});

for (
  const { name, fields, expected } of [
    {
      name: "a release acknowledged within the ceiling warns with the deadline the fresh link needs",
      fields: { currentAcknowledgedStagingDeploymentId: REVIEW_ACKNOWLEDGED_DEPLOYMENT_ID, currentAcknowledgedStagingAt: RECENT_ACKNOWLEDGEMENT },
      // 30 seconds before the clock plus the 120-second ceiling.
      expected: { state: "unverified", expectedByMilliseconds: REVIEW_CLOCK_MILLISECONDS + 90_000 },
    },
    {
      name: "an older acknowledgement adds nothing",
      fields: {
        currentAcknowledgedStagingDeploymentId: REVIEW_ACKNOWLEDGED_DEPLOYMENT_ID,
        currentAcknowledgedStagingAt: secondsBeforeReviewClock(600),
      },
      expected: undefined,
    },
    {
      name: "a pending newer pointer warns with no deadline, even with no acknowledged deployment",
      fields: { stagingPointerPending: true },
      expected: { state: "pending", expectedByMilliseconds: undefined },
    },
    {
      name: "an older server's acknowledged response with a deployment id and no timestamp mints quietly",
      fields: { currentAcknowledgedStagingDeploymentId: REVIEW_ACKNOWLEDGED_DEPLOYMENT_ID },
      expected: undefined,
    },
    {
      name: "a legacy response with none of the new fields and a staged release mints quietly",
      fields: {},
      expected: undefined,
    },
  ]
) {
  test(`staging review: ${name} (TR01485)`, async (site) => {
    const workspace = await fixture(site);
    const wire = api([stagingReviewStatusWith(fields), stagingMintRoute()]);
    const { invocation, progress } = invoke(workspace, wire, { verb: "staging review" });
    const result = await stagingReview(invocation);

    assert.equal(result.stagingPreview.url, STAGING_HANDOFF_URL);
    const warnings = progress.filter((line) => line.startsWith("Warning:"));
    if (expected === undefined) {
      assert.equal(Object.hasOwn(result.stagingPreview, "propagation"), false);
      assert.deepEqual(warnings, []);
      return;
    }
    const { propagation } = result.stagingPreview;
    assert.equal(propagation.state, expected.state);
    assert.equal(Object.hasOwn(propagation, "expectedBy"), expected.expectedByMilliseconds !== undefined);
    assert.deepEqual(warnings, [`Warning: ${propagation.message}`]);
    // The single-use link is never in progress, and a deadline is named only where one is known.
    assert.ok(!progress.some((line) => line.includes(HANDOFF_TOKEN)));
    if (expected.expectedByMilliseconds !== undefined) {
      assertTimeCloseTo(Date.parse(propagation.expectedBy), expected.expectedByMilliseconds);
      assert.ok(propagation.message.includes(propagation.expectedBy));
    }
  });
}

test("staging review warns from staging status alone, never asking for deployment history (TR01485)", async (site) => {
  const workspace = await fixture(site);
  // A key that can only view staging is refused the deployment log, so the verb must not ask for it.
  const wire = api([
    stagingReviewStatusWith({ currentAcknowledgedStagingAt: RECENT_ACKNOWLEDGEMENT }),
    stagingMintRoute(),
    { method: "GET", pattern: DEPLOYMENTS, reply: () => jsonResponse({ error: "denied" }, 403) },
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "staging review" });
  const result = await stagingReview(invocation);

  assertTimeCloseTo(Date.parse(result.stagingPreview.propagation.expectedBy), REVIEW_CLOCK_MILLISECONDS + 90_000);
  assert.equal(wire.calls.filter(({ pathname }) => DEPLOYMENTS.test(pathname)).length, 0);
});

test("staging review measures the deadline from the server's mint time, not a client clock two minutes fast (TR01485)", async (site) => {
  const workspace = await fixture(site);
  const wire = api([stagingReviewStatusWith({ currentAcknowledgedStagingAt: RECENT_ACKNOWLEDGEMENT }), stagingMintRoute()]);
  // The mint reply expires one handoff lifetime after the server's clock, which is REVIEW_CLOCK_MILLISECONDS.
  const { invocation } = invoke(workspace, wire, { verb: "staging review", now: () => REVIEW_CLOCK_MILLISECONDS + 120_000 });
  const result = await stagingReview(invocation);

  assert.equal(result.stagingPreview.propagation.state, "unverified");
  assertTimeCloseTo(Date.parse(result.stagingPreview.propagation.expectedBy), REVIEW_CLOCK_MILLISECONDS + 90_000);
});

test("staging status refuses a malformed acknowledgement time or pending flag with api.staging_preview_contract (TR01485)", async (site) => {
  const workspace = await fixture(site);
  for (const fields of [
    { currentAcknowledgedStagingAt: "yesterday" },
    { currentAcknowledgedStagingAt: 1_700_000_000 },
    { stagingPointerPending: "true" },
  ]) {
    const wire = api([stagingReviewStatusWith(fields)]);
    const { invocation } = invoke(workspace, wire, { verb: "staging review" });
    await assert.rejects(
      stagingReview(invocation),
      (error) => error?.code === "api.staging_preview_contract",
      JSON.stringify(fields),
    );
    assert.equal(wire.matching("POST", STAGING_MINT).length, 0);
  }
});

test("staging review --path lands the handoff on the requested page (TR01230)", async (testContext) => {
  for (
    const [path, sent, landing] of [
      ["/about", "/about", "/about?"],
      ["/posts/one?draft=true", "/posts/one?draft=true", "/posts/one?draft=true&"],
    ]
  ) {
    await testContext.test(path, async (site) => {
      const workspace = await fixture(site);
      const wire = api([stagingReviewStatus(), { method: "POST", pattern: STAGING_MINT, reply: mintReplyForPath() }]);
      const { invocation } = invoke(workspace, wire, { verb: "staging review", reviewPath: path });
      const result = await stagingReview(invocation);
      assert.equal(wire.matching("POST", STAGING_MINT)[0].body.returnPath, sent);
      assert.equal(result.stagingPreview.url, `https://${STAGING_HOST}${landing}__taproot_preview_handoff=${HANDOFF_TOKEN}`);
    });
  }
});

test("staging review without --path sends no return path and lands on the home page (TR01230)", async (site) => {
  const workspace = await fixture(site);
  const wire = api([stagingReviewStatus(), { method: "POST", pattern: STAGING_MINT, reply: mintReplyForPath() }]);
  const { invocation } = invoke(workspace, wire, { verb: "staging review" });
  const result = await stagingReview(invocation);
  assert.equal(wire.matching("POST", STAGING_MINT)[0].body.returnPath, undefined);
  assert.equal(result.stagingPreview.url, STAGING_HANDOFF_URL);
});

test("staging review refuses a handoff that lands on a different page than the one requested (TR01230)", async (site) => {
  const workspace = await fixture(site);
  const wire = api([stagingReviewStatus(), {
    method: "POST",
    pattern: STAGING_MINT,
    reply: {
      siteId: SITE_ID,
      stagingUrl: `https://${STAGING_HOST}/`,
      url: STAGING_HANDOFF_URL,
      handoffExpiresAt: HANDOFF_EXPIRES_AT,
    },
  }]);
  const { invocation } = invoke(workspace, wire, { verb: "staging review", reviewPath: "/about" });
  await assert.rejects(stagingReview(invocation), (error) => error.code === "api.staging_handoff_contract");
});

test("deploy --staging --handoff passes --review-path to its handoff (TR01230)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const routes = deployRoutes().filter((route) => route.pattern !== STAGING_MINT);
  const wire = api([...routes, { method: "POST", pattern: STAGING_MINT, reply: mintReplyForPath() }]);
  const { invocation } = invoke(workspace, wire, {
    verb: "deploy",
    deployTarget: "staging",
    handoff: true,
    reviewPath: "/about",
  });
  const result = await deploy(invocation);
  assert.equal(result.stagingPreview.url, `https://${STAGING_HOST}/about?__taproot_preview_handoff=${HANDOFF_TOKEN}`);
  // The served-release read and the redirect check mint for the home page; only the reported handoff moves.
  assert.deepEqual(
    wire.matching("POST", STAGING_MINT).map((call) => call.body.returnPath),
    [undefined, undefined, "/about"],
  );
});

test("normalizeStagingReviewPath accepts site paths and refuses what the server would", () => {
  for (
    const [input, expected] of [
      ["about", "/about"],
      ["/about", "/about"],
      ["/", "/"],
      ["posts/one?draft=true&language=en", "/posts/one?draft=true&language=en"],
      ["/%2Fstill-a-path", "/%2Fstill-a-path"],
      ["/search?q=what?", "/search?q=what?"],
    ]
  ) {
    assert.equal(normalizeStagingReviewPath(input), expected);
  }
  for (
    const input of [
      "",
      "//attacker.example/",
      "/.//x",
      "/a/..//x",
      "/search?q=hello ",
      "\\",
      "/\t/",
      " about",
      "/path#fragment",
      "/\\attacker.example",
      "/a\u0000b",
      "/path?__taproot_preview_handoff=token",
      "/path?%5f%5ftaproot_preview_check=1",
      "/path?__TAPROOT_PREVIEW_DENIED=1",
      `/${"a".repeat(2_000)}`,
      // Each '/' in a query is re-encoded to three characters at the edge.
      `/x?q=${"/".repeat(700)}`,
    ]
  ) {
    assert.throws(() => normalizeStagingReviewPath(input), (error) => error.code === "staging.review_path_invalid", input);
  }
});

test("delivery check --staging resolves the acknowledged host, authorizes one preview session, and never reports the cookie", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([{ pageId: ABOUT_PAGE_ID, path: "about", title: "About" }]),
  });
  const cookieValue = "B".repeat(43);
  const routes = deliveryRoutes({ environment: "DEPLOYMENT_ENVIRONMENT_STAGING" }).filter((route) => !/^\/\$$/u.test(String(route.pattern)) && route.pattern.source !== "^\\/$");
  const wire = api([
    { method: "GET", pattern: STAGING_PREVIEW_STATUS, reply: { siteId: SITE_ID, ready: true, stagingUrl: `https://${STAGING_HOST}/` } },
    {
      method: "POST",
      pattern: STAGING_MINT,
      reply: { siteId: SITE_ID, stagingUrl: `https://${STAGING_HOST}/`, url: STAGING_HANDOFF_URL, handoffExpiresAt: HANDOFF_EXPIRES_AT },
    },
    {
      method: "GET",
      pattern: STAGING_PREVIEW_ROOT,
      reply: (call) => {
        if (call.query.has("__taproot_preview_handoff")) {
          return new Response("", {
            status: 302,
            headers: {
              location: `https://${STAGING_HOST}/?__taproot_preview_check=1`,
              "set-cookie": `__Host-taproot_staging_preview=${cookieValue}; Path=/; Secure; HttpOnly; SameSite=Lax`,
            },
          });
        }
        if (call.query.has("__taproot_preview_check")) {
          return new Response("", { status: 302, headers: { location: `https://${STAGING_HOST}/` } });
        }
        // The gated page: served only with the preview cookie.
        return call.headers?.cookie === `__Host-taproot_staging_preview=${cookieValue}`
          ? new Response(deliveredHtml(["/about/"]), { status: 200, headers: { "content-type": "text/html" } })
          : new Response("denied", { status: 403, headers: { "content-type": "text/html" } });
      },
    },
    ...routes,
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "delivery check", deployTarget: "staging", browser: false });
  const result = await deliveryCheck(invocation);
  assert.equal(result.verdict, "ok", JSON.stringify(result.failures));
  assert.equal(result.target.url, `https://${STAGING_HOST}/`);
  assert.equal(result.target.resolvedFrom, "staging-status");
  assert.equal(result.target.stagingAuthorized, true);
  assert.equal(wire.matching("POST", STAGING_MINT).length, 1);
  assert.ok(!JSON.stringify(result).includes(cookieValue));
  assert.ok(!JSON.stringify(result).includes(HANDOFF_TOKEN));
});

test("delivery check --staging leaves out an approved legal page deploy cannot stage, and says why (TR01433)", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([
      { pageId: ABOUT_PAGE_ID, path: "about", title: "About" },
      { pageId: STORY_PAGE_ID, resourceId: resourceIdFor(STORY_PAGE_ID), path: "privacy", title: "Privacy", status: "PAGE_STATUS_APPROVED", templateType: "TEMPLATE_TYPE_LEGAL", neverPublished: true },
    ]),
  });
  const cookieValue = "B".repeat(43);
  const routes = deliveryRoutes({ environment: "DEPLOYMENT_ENVIRONMENT_STAGING" }).filter((route) => !/^\/\$$/u.test(String(route.pattern)) && route.pattern.source !== "^\\/$");
  const wire = api([
    { method: "GET", pattern: STAGING_PREVIEW_STATUS, reply: { siteId: SITE_ID, ready: true, stagingUrl: `https://${STAGING_HOST}/` } },
    {
      method: "POST",
      pattern: STAGING_MINT,
      reply: { siteId: SITE_ID, stagingUrl: `https://${STAGING_HOST}/`, url: STAGING_HANDOFF_URL, handoffExpiresAt: HANDOFF_EXPIRES_AT },
    },
    {
      method: "GET",
      pattern: STAGING_PREVIEW_ROOT,
      reply: (call) => {
        if (call.query.has("__taproot_preview_handoff")) {
          return new Response("", {
            status: 302,
            headers: {
              location: `https://${STAGING_HOST}/?__taproot_preview_check=1`,
              "set-cookie": `__Host-taproot_staging_preview=${cookieValue}; Path=/; Secure; HttpOnly; SameSite=Lax`,
            },
          });
        }
        if (call.query.has("__taproot_preview_check")) {
          return new Response("", { status: 302, headers: { location: `https://${STAGING_HOST}/` } });
        }
        // The gated page: served only with the preview cookie.
        return call.headers?.cookie === `__Host-taproot_staging_preview=${cookieValue}`
          ? new Response(deliveredHtml(["/about/"]), { status: 200, headers: { "content-type": "text/html" } })
          : new Response("denied", { status: 403, headers: { "content-type": "text/html" } });
      },
    },
    ...routes,
  ]);
  const { invocation } = invoke(workspace, wire, { verb: "delivery check", deployTarget: "staging", browser: false });
  const result = await deliveryCheck(invocation);
  assert.equal(result.routes.items.some((item) => item.path === "/privacy/"), false);
  assert.equal(wire.calls.some((call) => /privacy/u.test(call.pathname)), false);
  const unchecked = result.uncheckedRoutes.items.find((item) => item.path === "/privacy/");
  assert.match(unchecked?.reason ?? "", /legal page.*deploy --staging leaves out/u);
});

test("deploy --staging on a managed Docs site stages settings and skips the staging redirect inspection", async (site) => {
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
  const result = await deploy(
    invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", surface: "docs-presentation", handoff: true })
      .invocation,
  );

  assert.equal(result.authoringSurface, "docs-presentation");
  assert.deepEqual(result.selection, {
    stagedPageCount: 0,
    selectedSettingsTypes: ["SETTING_TYPE_TAPROOT_STYLES"],
    includeNavigation: false,
  });
  assert.equal(result.nextStep, "deploy --production");
  // A settings-only stage still returns a usable review handoff (TR00800),
  // minted once after completion and never before the deployment.
  assert.equal(result.stagingPreview.stagingUrl, `https://${STAGING_HOST}/`);
  assert.equal(result.stagingPreview.url, STAGING_HANDOFF_URL);
  assertTimeCloseTo(Date.parse(result.stagingPreview.handoffExpiresAt), Date.parse(HANDOFF_EXPIRES_AT));
  assert.match(result.stagingPreview.review, /light and dark/u);
  assert.ok(result.stagingPreview.review.includes(STAGING_REVIEW_SESSION_NOTE));
  assert.equal(wire.matching("POST", STAGING_MINT).length, 1);
  assert.ok(wire.calls.findIndex((call) => STAGING_MINT.test(call.pathname)) > wire.calls.findIndex((call) => DEPLOY.test(call.pathname)));
  assert.equal(wire.matching("GET", STAGING_PREVIEW_ROOT).length, 0);
  const sent = wire.matching("POST", DEPLOY)[0].body;
  assert.deepEqual(sent.stagedPageIds, []);
  assert.equal(sent.includeNavigation, false);
});

test("deploy --staging on a managed Docs site reports a stable reason when no review handoff can be minted", async (testContext) => {
  for (
    const [name, reply, reason] of [
      ["no acknowledged staging host", () => jsonResponse(violation("Host", "Staging preview is unavailable."), 400), "staging.host_unavailable"],
      ["denied authority", () => jsonResponse({ code: 16, message: "unauthenticated" }, 401), "staging.authority_denied"],
      [
        "missing capability",
        () => jsonResponse(capabilityDenialBody("site.staging.view", ["site.settings.manage"], ["site.staging.view"]), 403),
        "staging.authority_denied",
      ],
      ["source became prebuilt", () => jsonResponse(violation("SiteId", "refused"), 400), "staging.surface_refused"],
      ["server failure", () => jsonResponse({ code: 13, message: "internal" }, 500), "staging.handoff_unavailable"],
    ]
  ) {
    await testContext.test(name, async (site) => {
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
        { method: "POST", pattern: STAGING_MINT, reply },
        ...deployRoutes().filter((route) => route.pattern !== STAGING_MINT),
      ]);
      const { invocation, progress } = invoke(workspace, wire, {
        verb: "deploy",
        deployTarget: "staging",
        surface: "docs-presentation",
        handoff: true,
      });
      const result = await deploy(invocation);
      assert.equal(result.ok, true);
      assert.equal(result.deployment.status, "DEPLOYMENT_STATUS_COMPLETED");
      assert.equal(result.stagingPreview.url, "");
      assert.equal(result.stagingPreview.reason, reason);
      assert.match(result.stagingPreview.recovery, /taproot-site/u);
      assert.doesNotMatch(result.stagingPreview.recovery, /production/u);
      assert.equal(result.nextStep, "staging review");
      assert.doesNotMatch(result.stagingPreview.recovery, /redirects check/u);
      assert.ok(progress.some((line) => line.includes(reason)));
    });
  }
});

test("deploy --staging on a managed Docs site refuses an explicit page or navigation selection before any read", async (context) => {
  for (const [name, extra] of [["pages", { stagedPageIds: [STORY_PAGE_ID] }], ["navigation", { includeNavigation: true }]]) {
    await context.test(name, async (child) => {
      const workspace = await fixture(child, {}, { config: { authoringSurface: "docs-presentation" } });
      const wire = api([]);
      await assert.rejects(
        deploy(
          invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", surface: "docs-presentation", ...extra })
            .invocation,
        ),
        (error) => {
          assert.equal(error.code, "deploy.presentation_only");
          assert.equal(error.exitCode, 2);
          return true;
        },
      );
      assert.equal(wire.calls.length, 0);
    });
  }
});

test("deploy --staging on a managed Docs site with no settings change names the settings-only remedy", async (site) => {
  const workspace = await fixture(site, {}, { config: { authoringSurface: "docs-presentation" } });
  const wire = api([
    { method: "GET", pattern: DEPLOY_REVIEW, reply: { stagedPages: [], settingsChanges: [], navigationChanged: true } },
  ]);
  await assert.rejects(
    deploy(invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", surface: "docs-presentation" }).invocation),
    (error) => {
      assert.equal(error.code, "deploy.empty_selection");
      assert.match(error.message, /stages settings only/u);
      assert.doesNotMatch(error.message, /approve/u);
      return true;
    },
  );
  assert.equal(wire.matching("POST", DEPLOY).length, 0);
});

test("deploy --staging on a managed Docs site ignores the review's page and navigation defaults, like the Deployments page", async (site) => {
  const workspace = await fixture(site, {}, { config: { authoringSurface: "docs-presentation" } });
  // A Docs site's settings-only production manifest makes any draft
  // navigation row read as changed forever; the review is site-type-blind.
  const wire = api([
    {
      method: "GET",
      pattern: DEPLOY_REVIEW,
      reply: {
        stagedPages: [{ pageId: STORY_PAGE_ID }],
        settingsChanges: [{ settingsType: "SETTING_TYPE_BRAND", changes: [{ path: "faviconId" }] }],
        navigationChanged: true,
      },
    },
    ...deployRoutes(),
  ]);
  const result = await deploy(
    invoke(workspace, wire, { verb: "deploy", deployTarget: "staging", surface: "docs-presentation" }).invocation,
  );

  assert.deepEqual(result.selection, {
    stagedPageCount: 0,
    selectedSettingsTypes: ["SETTING_TYPE_BRAND"],
    includeNavigation: false,
  });
  const sent = wire.matching("POST", DEPLOY)[0].body;
  assert.deepEqual(sent.stagedPageIds, []);
  assert.equal(sent.includeNavigation, false);
  assert.deepEqual(sent.selectedSettingsTypes, ["SETTING_TYPE_BRAND"]);
});

test("a content verb on a managed Docs site is refused offline, before any request", async (context) => {
  const cases = [
    { name: "pages push", run: pagesPush, extra: { verb: "pages push" } },
    { name: "nav push", run: navPush, extra: { verb: "nav push" } },
    { name: "approve", run: approve, extra: { verb: "approve" } },
  ];
  for (const { name, run, extra } of cases) {
    await context.test(name, async (child) => {
      const workspace = await fixture(child, {}, { config: { authoringSurface: "docs-presentation" } });
      const wire = api([]);
      await assert.rejects(run(invoke(workspace, wire, { ...extra, surface: "standard" }).invocation), (error) => {
        assert.equal(error.code, "surface.presentation_only");
        assert.equal(error.exitCode, 2);
        assert.match(error.message, new RegExp(`'${name}' does not apply to a managed Docs site`, "u"));
        return true;
      });
      assert.equal(wire.calls.length, 0);
    });
  }
});

test("every site verb on a prebuilt Docs site is refused offline with surface.none", async (context) => {
  for (const [name, run] of [["pull", pull], ["theme push", themePush], ["status", status]]) {
    await context.test(name, async (child) => {
      const workspace = await fixture(child, {}, { config: { authoringSurface: "none" } });
      const wire = api([]);
      await assert.rejects(
        run(invoke(workspace, wire, { verb: name, surface: VERB_SURFACES[name] }).invocation),
        (error) => {
          assert.equal(error.code, "surface.none");
          assert.equal(error.status, "none");
          return true;
        },
      );
      assert.equal(wire.calls.length, 0);
    });
  }
});

test("the verb table declares a surface for exactly the site verbs, and pages-side verbs need a standard site", () => {
  assert.deepEqual(new Set(Object.keys(VERB_SURFACES)), new Set(Object.keys(VERB_CAPABILITIES)));
  for (const verb of ["pages push", "nav push", "redirects check", "redirects pull", "redirects push", "approve", "preview page", "preview revoke", "validate"]) {
    assert.equal(VERB_SURFACES[verb], "standard", verb);
  }
  for (const verb of ["pull", "theme push", "footer push", "media upload", "deploy", "status", "health"]) {
    assert.equal(VERB_SURFACES[verb], "docs-presentation", verb);
  }
  // `health` reads the report and the images under Content; a Docs site holds no Content and reads nothing, so it
  // asks for Deployments there, as `status` narrows to (TR01363).
  assert.deepEqual(VERB_CAPABILITIES["health"], [CAPABILITY_CONTENT]);
  assert.deepEqual(verbCapabilitiesForSurface("health", "standard"), [CAPABILITY_CONTENT]);
  assert.deepEqual(verbCapabilitiesForSurface("health", "docs-presentation"), [CAPABILITY_DEPLOYMENTS]);
});

test("the CLI passes each verb's surface through to its handler", async () => {
  let received;
  const exitCode = await runCli({
    arguments_: ["pages", "push"],
    environment: { TAPROOT_SITE_KEY: TOKEN },
    handlers: {
      "pages push": async (invocation) => {
        received = invocation.surface;
        return { ok: true, verb: "pages push" };
      },
    },
    stdout: { write: () => {} },
    stderr: { write: () => {} },
  });
  assert.equal(exitCode, 0);
  assert.equal(received, "standard");
});

test("no site verb asks its surface for nothing, because an empty request means the whole envelope", () => {
  for (const [verb, surface] of Object.entries(VERB_SURFACES)) {
    const request = verbCapabilitiesForSurface(verb, surface);
    assert.ok(request.length > 0, `${verb} on ${surface}`);
    // Every capability asked for is one the surface offers.
    if (surface === "docs-presentation") {
      assert.ok(!request.includes(CAPABILITY_CONTENT), verb);
    }
  }
  // The one verb that needed its own declaration: Content is what it holds on
  // a standard site, Design is what carries site.media.manage on a Docs site.
  assert.deepEqual(verbCapabilitiesForSurface("media upload", "standard"), [CAPABILITY_CONTENT]);
  assert.deepEqual(verbCapabilitiesForSurface("media upload", "docs-presentation"), [CAPABILITY_DESIGN]);
});

test("a cover image the page does not use stops the whole push before any request is sent", async (site) => {
  const workspace = await fixture(site, {
    ".taproot-site-manifest.json": manifestFixture([]),
    ".taproot-site-media.json": TYPED_MEDIA_MANIFEST,
    "pages/ok.md": "---\ntitle: Fine\npath: journal/fine\ntemplate: article\n---\n\nText.\n",
    "pages/story.md": "---\ntitle: Story\npath: journal/story\ntemplate: article\ncoverImage: media/cover.jpg\n---\n\nNo picture.\n",
  });
  const wire = api(typedCreateRoutes());
  await assert.rejects(
    pagesPush(invoke(workspace, wire, { verb: "pages push", content: REAL_CONTENT }).invocation),
    (error) =>
      error?.code === "pages.cover_image_unused"
      && /The selected cover image must be used by this page\./u.test(error.message),
  );
  assert.equal(wire.matching("POST", PAGES_COLLECTION).length, 0);
});