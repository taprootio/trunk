import { CLI_BINARY_NAME, PREVIEW_DESIGN_LOOP_NOTE, STAGING_REVIEW_SESSION_NOTE } from "../constants.js";

export const PREVIEW_REFERENCE = Object.freeze({
  title: "Authoring preview workflow",
  summary: "The no-deploy design loop: render up to five pages under the draft theme, with limits and recovery.",
  usage: `${CLI_BINARY_NAME} preview page <page-path-or-id> [<page-path-or-id>...]`,
  details: Object.freeze([
    `${PREVIEW_DESIGN_LOOP_NOTE} Each preview opens in a browser through a staging handoff.`,
    "Use --scheme light or --scheme dark on preview page or staging review to override the saved scheme on the landing page. Reload keeps it. Following an unmarked link resumes the saved choice. Omit --scheme for a structured-data preview.",
    "Access: theme push needs Design access, and preview page needs Content access with edit permission for each "
    + "selected page, so a credential with Design access alone can save a theme and then be refused by preview page.",
    "Which revision: a page previews its draft if it has one, otherwise its approved revision, otherwise its "
    + "published one. The result's revision field says which (draft, approved or published) and stays the same "
    + "for that snapshot even after the page changes. Every revision renders under the site's draft settings and "
    + "theme, which is what makes this a design loop. A page with none of the three answers preview.no_draft.",
    "Several pages: pass up to five paths or ids. Every selector is resolved to a page first; a sixth page "
    + "answers preview.too_many_pages and naming one page twice (by path and by id) answers preview.page_duplicate, "
    + "both before anything is created. One page returns the flat result; several return previews[], one entry per "
    + "page in the order given, each with its own url, revision, storedPreviewCount, storedPreviewCap and "
    + "evictedPreviews. The command waits for every render and then mints every handoff together, so the "
    + "two-minute links are as fresh as possible; open them straight away. --structured-data takes one page.",
    "Lifetimes: a snapshot lasts one hour. Previewing a page again adds a new snapshot and the earlier one "
    + "keeps working; run preview revoke on it to stop its links. A handoff works once and expires two minutes after it is minted. No command reopens an existing "
    + "snapshot: preview the page again for a fresh handoff. Only at the stored cap is a "
    + "snapshot evicted; evictedPreviews lists them.",
    "Browsers: each snapshot has its own preview cookie, so several previews of one host can stay open in one "
    + "browser profile, and opening a fresh handoff for a different snapshot leaves the others open while their "
    + "snapshots are active. evictedPreviews in the result tells a tab whose snapshot was evicted apart from one whose "
    + "cookie was replaced. A "
    + "handoff works once: reopening a link that was already opened returns 404. To get another link, run preview "
    + "page again; it creates a new snapshot with a new handoff.",
    "If a render or handoff fails after some snapshots exist, the error carries preview (one page) or previews "
    + "(several) with the siteId, pageId, snapshotId, expiresAt and revision of every snapshot already created, and "
    + "never a handoff URL; revoke each with preview revoke, or preview the pages again.",
    "Preview failures carry safe error class, page ID, and node/attribute labels when known. Raw renderer "
    + "messages and page content are not returned. A deploy refuses a retained failed preview matching a "
    + "selected page's content until a newer matching preview is ready, the content changes, or the operator "
    + "explicitly supplies --allow-failed-preview. Pending retries do not clear a known failure; previews "
    + "remain optional and old snapshots without content identity do not block deployment.",
    "deploy --staging and redirects check report no review URL by default, because it is a live single-use "
    + "credential and their JSON is often saved to logs (stagingPreview.reason staging.handoff_not_requested). Run "
    + "staging review for one, or pass --handoff to get a fresh single-use handoff in stagingPreview.url, minted "
    + "after the headless redirect checks. staging review --path <page> (and --review-path <page> beside --handoff) "
    + "opens the review on that page instead of the home page. Handoffs never go to GITHUB_OUTPUT.",
    `Review session: ${STAGING_REVIEW_SESSION_NOTE} Once the session has ended, run staging review again for a `
    + "fresh link, or stay signed in to the Taproot app in a browser whose account can preview the site, to review longer.",
    "A Standard site can stage and review changes privately before a custom domain is connected and verified. "
    + "If you staged before verification, review the preview and address any redirect follow-ups, then connect "
    + "and verify the custom domain and run deploy --staging again before publishing.",
    "For a Standard site, deploy --reset-staging restores the current production release on staging without making it eligible for promotion. Use deploy --staging for your later candidate.",
    "To identify the release Taproot acknowledged, compare status stagingHosting.currentAcknowledgedStagingDeploymentId "
    + "with deploy --staging deployment.id. status stagingHosting.stagingPointerPending reports an update awaiting "
    + "acknowledgement. The deploy's stagingServed reports edge delivery.",
    "On a managed Docs site deploy --staging stages settings only: run staging review (or deploy --staging "
    + "--handoff) and open the URL once, then use the site's theme toggle to review both schemes; no page draft is "
    + "needed to preview a presentation change. When a requested handoff can't be minted the result carries "
    + "stagingPreview.reason "
    + "(staging.host_unavailable, staging.authority_denied, staging.surface_refused, or staging.handoff_unavailable) "
    + "and a recovery step; run staging review to mint another (it works on every surface). Never verify a theme "
    + "on production instead.",
    "Right after a deployment the edge can still serve the previous release. staging review then adds "
    + "stagingPreview.propagation, read from the staging status alone: state unverified with expectedBy (open the "
    + "link promptly, it works once, and reload the staging page after expectedBy, or run staging review again "
    + "after it), or state pending with a message and no expectedBy while a newer release awaits acknowledgement, "
    + "because no deadline is known then. An absent propagation field means no warning was emitted, not that the "
    + "edge is verified: an older server that omits both status fields adds none even during propagation.",
    "A preview uses the site's private staging address, <siteId>.ontaproot.io in production and "
    + "<siteId>.ontaproot.test locally. Run 'deploy --staging' once to make the address live for page previews. "
    + "If preview.staging_unavailable persists, check stagingHosting in status. The result's stagingHost field "
    + "names the address and every handoff uses it. Authors with only Content permission can read stagingHost "
    + "in the preview result. Reading stagingHosting.url in status requires Deployments permission.",
    "A page path resolves through .taproot-site-manifest.json; a canonical page UUID works directly.",
    "The homepage's manifest path is empty; address it as '/', which resolves to that empty root path.",
    "A draft-backed snapshot ends when approve consumes its draft; an approved or published page's snapshot stays readable while you can still edit the page. Any snapshot stays revocable by its ids.",
    "Creation prints pageId, snapshotId, and expiresAt before the bounded render wait starts.",
    "The default stored-preview cap is 10 per authoring key and site; operators can tune it.",
    "Success returns READY with url, snapshotId, revision, expiresAt, storedPreviewCap, storedPreviewCount, and evictedPreviews.",
    "The url is a single-use handoff that expires two minutes after it is minted: opening it consumes it, and a reused, shared, or bookmarked URL answers Not found. Run preview page again for another. Handoffs never go to GITHUB_OUTPUT, including every previews[] url.",
    "At the configured cap, creation revokes the oldest snapshot for the same page first, then the oldest snapshot held by the same key.",
    `A stalled preview can be released with ${CLI_BINARY_NAME} preview revoke <page-id> <snapshot-id>. Revocation addresses the snapshot, not the draft: it works after approve has consumed the draft, revoking an already revoked snapshot succeeds again with status REVOKED, and an unknown, expired-and-cleaned-up, or other-page snapshot answers preview.not_found without revealing whether it exists elsewhere.`,
  ]),
  example: Object.freeze({ command: `${CLI_BINARY_NAME} preview page classes about` }),
});
