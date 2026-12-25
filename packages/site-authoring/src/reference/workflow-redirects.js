import { CLI_BINARY_NAME, LIMITS } from "../constants.js";
import {
  DEFAULT_REDIRECT_STATUS,
  GONE_STATUS,
  REDIRECTS_FILE_NAME,
  REDIRECT_LIMITS,
  REDIRECT_STATUSES,
} from "../redirects-contract.js";

export const REDIRECTS_REFERENCE = Object.freeze({
  title: "Redirect map workspace contract",
  summary: `${REDIRECTS_FILE_NAME} is the site's whole redirect map. 'redirects push' replaces it, fenced by the `
    + "revision 'redirects pull' recorded, so a stale write is refused rather than deleting an entry a page "
    + "rename added.",
  usage: `${CLI_BINARY_NAME} redirects pull | ${CLI_BINARY_NAME} redirects push | ${CLI_BINARY_NAME} redirects check`,
  details: Object.freeze([
    "Run 'redirects check' after staging, or read deploy --staging's automatic check. The Node CLI consumes "
    + "a separate staging handoff and checks the acknowledged staging release's frozen map at the edge. "
    + "It reports each path, HTTP status and Location without following targets.",
    "The result carries routeCheck (resolved or unresolved) and redirects: { revision, revisionUnchanged, stagingReleaseVerified, "
    + "verified, total, checked, matched, failed, items: [{ path, status, location, expectedStatus, matches, "
    + "error? }], itemsTruncated? }, at the top level of both redirects check and deploy --staging. An entry "
    + "whose request failed carries error: \"request_failed\". A check that cannot finish at all reports "
    + "verified: false, an empty items list and redirects.error { code, message }.",
    "verified is true when the edge showed the acknowledged output before and after the checks, every frozen entry matched, and the stage stayed the same. "
    + "redirects.waitingForMove lists authored sources whose folder indexes still serve in this stage. "
    + "Stage the page moves to activate those redirects. They are outside the mismatch count. "
    + "Requests are bounded to 90 seconds, eight at a time. Large lists are truncated explicitly, "
    + "with failed entries first. Progress output reports every entry on stderr; --quiet hides it.",
    "redirects check and deploy --staging report no review URL unless you pass --handoff; the check "
    + "authenticates with its own handoff either way. With --handoff, stagingPreview.url is a fresh, single-use "
    + "two-minute handoff, minted after checks. It is emitted only in final JSON, excluded from progress and "
    + "GITHUB_OUTPUT; keep it private. Without it, stagingPreview.reason is staging.handoff_not_requested and "
    + "'staging review' mints one after the first successful staging deployment. Check stagingHosting in status "
    + "for the staging address and acknowledged release separately from candidate readiness. The staging cookie lasts "
    + "five minutes and remains subject to current "
    + "site/host/credential permission. Each run mints its own handoff, which ends an earlier review link "
    + "minted with the same key (see 'help preview').",
    `${REDIRECTS_FILE_NAME} is { siteId, revision, entries }, not a bare array. 'redirects pull' writes it and `
    + "records the revision in .taproot-site-manifest.json; 'pull' writes it too.",
    "An entry is { path, kind, target, status }. kind is 'redirect' (the default) or 'gone'; a gone entry "
    + `carries no target and serves ${GONE_STATUS}.`,
    `status defaults to ${DEFAULT_REDIRECT_STATUS} and accepts ${REDIRECT_STATUSES.join(", ")}. A migration `
    + `wants ${DEFAULT_REDIRECT_STATUS}: it is what tells search engines the old URL has moved for good.`,
    "path is normalized exactly as the published-site edge normalizes a request: a leading slash is added, "
    + "trailing slashes are stripped, and nothing else changes — so a legacy source keeps its suffix and "
    + "'/faqs.html' is a real, representable path. It carries no query string, fragment, or host.",
    "Write a path — and the path part of a site-relative target — in the percent-encoded spelling a browser "
    + "sends ('/caf%C3%A9', '/old%20page'), never the raw one: the edge keys on the encoded pathname, so a raw "
    + "space or non-ASCII character is stored under a key no request matches, and a raw target beside an "
    + "encoded source is the self-loop loop detection cannot see.",
    "target is a site-relative path such as '/classes', or an absolute credential-free http(s) URL. A "
    + "site-relative target keeps its trailing slash: it is a Location a browser follows, not a route key.",
    "A path, or the path part of a site-relative target, is refused when any segment is '.' or '..', when two "
    + "slashes run together, or when a dot or slash is percent-encoded ('%2e', '%2f'); a target's query string "
    + "may carry any of those. The edge and the generator resolve "
    + "those away, so '/x/../visit' would be checked as itself and served as '/visit' — past the occupancy, "
    + "chain, and loop rules that were asked about a different path. Write the resolved path instead.",
    "origin is reported by the site and ignored on push: 'authored' is what you declared, 'path_history' is "
    + "what a page rename recorded. Pull the map, edit it, push the whole thing back — an entry you "
    + "did not change keeps its origin.",
    "Refused, offline and again at the site, each naming the entry index: a chain (a target that is itself a "
    + "source in the same map); a loop (an entry targeting itself); a duplicate path; a gone entry carrying a "
    + "target; and a status outside the allowed set. A chain or loop is judged on the target's path alone, so "
    + "'/b?x=1' and '/b' are the same destination to it.",
    "Refused by the site, which alone knows what it serves: a path a live page, Docs resource, or generated "
    + "resource already occupies. '/' is such a path while the site's home page is served there — and a "
    + "usable source once the home page has moved, which is the entry a home-page rename records. A page you "
    + "deleted ('pages delete', which stages a live page's removal) no longer occupies its path, and neither "
    + "does a folder index once every page under it is deleted, so the redirect goes live in the release that "
    + "removes the page. If the page is kept or restored, it takes its path back and the redirect is dropped. "
    + "An approved move can also empty a folder. Add the old folder redirect yourself and stage the move in "
    + "the same selection. Approving a rename does not publish its redirect. Staging previews the page's "
    + "automatic redirect, and production promotion makes it live and records its path history.",
    "Moving pages to another site: on the old site, point navigation items at the new site's URLs (kind "
    + "NAV_ITEM_KIND_EXTERNAL_URL with externalUrl, and no resourceId) and 'nav push', which the next staging deploy "
    + "carries; change links in pages that stay, 'pages push' and 'approve' them; 'pages "
    + "delete' each moved page; add one entry per old path with the absolute target ('https://new.example/path', in the "
    + "spelling the new site serves) and repoint every entry whose target was a moved page, path_history "
    + "entries included (a changed entry becomes authored; an unchanged one would now be a chain); "
    + "'validate', 'redirects push', 'deploy --staging', then 'redirects check' (delivery check may report a "
    + "removed folder index as degraded, since its path now answers 301). Promoting that release removes "
    + "the pages and starts the redirects at once. Generated lists, the archive and sitemap.xml drop the pages "
    + "with that release.",
    `Bounded: at most ${REDIRECT_LIMITS.entries} entries, ${REDIRECT_LIMITS.pathBytes} bytes of path, and `
    + `${REDIRECT_LIMITS.targetBytes} bytes of target, matching the edge's own key and value limits.`,
    `The ${REDIRECT_LIMITS.pathBytes}-byte path bound governs what you declare, not what the site already `
    + "holds. A page may sit at a longer path, and renaming it records a path_history entry there that "
    + "'redirects pull' returns; such an entry passes 'validate' and pushes back unchanged. The site is the "
    + "authority on that — it alone knows whether a push introduces the path or carries it back — so a push "
    + "that lengthens or changes one is still refused there.",
    `The ${REDIRECT_LIMITS.entries}-entry bound is scoped the same way: a pulled map already holding more `
    + "than that validates and pushes back unchanged, and only a document holding more entries than both the "
    + "bound and the count the last pull recorded is refused — so accumulated path history never has to be "
    + "deleted to make a push land.",
    "A push whose recorded revision predates a page rename is refused as redirects.concurrent_modification. "
    + `Run 'redirects pull', reconcile ${REDIRECTS_FILE_NAME}, and retry; nothing was written.`,
    "Converting an engagement's CSV into this file is the agent's job. The CLI's contract is JSON, on "
    + "purpose: a real migration list needs judgement about which old URLs still deserve a destination and "
    + "which are simply gone.",
    "Entries take effect on the next deploy, staging first. Each is a file inside that release, so it goes live "
    + "exactly when the release does: staging with the staged release, production when it is promoted. The edge "
    + `can keep serving the previous release for up to ${LIMITS.stagingPropagationCeilingSeconds} seconds after a deployment completes, so an entry a `
    + "check does not see may belong to a release the edge has not switched to yet; deploy --staging waits for "
    + "staging to serve the new release and reports stagingServed.",
    "A source cannot name a file the site generates: '/index.html' or any page's own 'index.html', '/404.html', "
    + "'/sitemap.xml', '/robots.txt', '/feed.xml', '/favicon.ico', the published archive's data files ('/published/months.json' "
    + "and '/published/<year>/<month>.json'), the map page's data file ('/map/places.json'), a path under any of those names, or the "
    + "search-engine key file Taproot publishes when a site tells search engines about its releases (32 "
    + "lowercase hexadecimal characters followed by '.txt', in any capitals). Nothing under "
    + "'/taproot/<version>/' (for example '/taproot/5.0.62/manifest.json') can be a source either: the platform "
    + "serves the published-site runtime there before any redirect. The platform "
    + "already redirects every '…/index.html' address to its directory, so no entry is needed for one. A source "
    + "that could not be stored as a file (a dot-prefixed segment, a reserved device name, an escaped percent "
    + "sign) is refused too. 'validate' names the entry and the reason.",
  ]),
  example: Object.freeze({
    siteId: "<site-uuid>",
    revision: "<revision-recorded-by-redirects-pull>",
    entries: Object.freeze([
      Object.freeze({ path: "/faqs.html", kind: "redirect", target: "/faq", status: 301 }),
      Object.freeze({ path: "/old-blog", kind: "redirect", target: "/journal", status: 301 }),
      Object.freeze({
        path: "/book",
        kind: "redirect",
        target: "https://booking.example.test/riverbend",
        status: 302,
      }),
      Object.freeze({ path: "/summer-2019-retreat.html", kind: "gone" }),
    ]),
  }),
});
