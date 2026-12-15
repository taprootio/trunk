import { CLI_BINARY_NAME } from "../constants.js";

export const DELIVERY_REFERENCE = Object.freeze({
  title: "Delivery verification",
  summary: "delivery check reads a completed deployment's target the way a visitor does and reports HTTP delivery, runtime compatibility and (optionally) browser behaviour as separate dimensions.",
  usage: `${CLI_BINARY_NAME} delivery check (--staging | --production [--url <origin>]) [--wait <seconds>] [--no-browser]`,
  details: Object.freeze([
    "A completed deployment job proves Taproot wrote what it meant to write, not that a visitor receives it. The "
    + "check verifies the latest completed deployment for the target, and notes when the workspace recorded a "
    + "different one.",
    "Routes are the pages a published site links in the workspace manifest (a saved page id, published or "
    + "approved) plus '/', bounded to 20; run pull after approving pages in the app so their statuses are current. "
    + "Saved pages whose manifest status is another one are omitted from that route sample and listed in "
    + "uncheckedRoutes (path and reason, bounded to 20 with a total and fitted to the output bound, never '/'). "
    + "A stale draft status says nothing about whether the deployed site links the page, so the summary says "
    + "they were left out of the sample because of their manifest status, not that they are unchecked: the "
    + "check may still fetch one as a link from another page. The verdict covers the sampled routes and the checks made from them "
    + "(verdictCovers). verdictCovers and uncheckedRoutes are in every delivery report, a failed one included: uncheckedRoutes has "
    + "no items and a total of 0 when no saved manifest page was left out for its status. With no manifest the sample holds only '/', "
    + "so a total of 0 does not show that the other deployed pages were covered. The 20-route bound is reported separately as "
    + "routes.truncated. Each sampled route must answer 200 text/html "
    + "without redirecting. Internal link targets found in those pages are checked too (bounded to 40). Published assets use their own content type, including application/pdf for legal versions.",
    "Assets are what the home page declares: favicon links, module preloads, the site bundle, and up to six "
    + "images. A 200 is not enough: the content type must match the kind, so an HTML error page served as an "
    + "image fails.",
    "Runtime: the page's bootstrap pins one runtime version, its entry module and the module each declared "
    + "capability resolves to. The entry must load as JavaScript and every declared capability must resolve and "
    + "load. A page whose bootstrap does not pin a runtime version and entry fails the runtime check.",
    "Browser: a fresh and a returning (same-context, cached) load are compared against the page's pinned entry when "
    + "Playwright resolves from the CLI's own install: npm install --global @taprootio/site-authoring@latest "
    + "playwright && npx playwright install chromium, then rerun through the installed taproot-site command (a "
    + "copy run through npx lives in npm's cache and cannot see a global Playwright). A DevTools "
    + "session on the browser fails any document request that would leave the site origin before it is sent "
    + "(redirect hops, frames, script-driven navigations and popups included), so a target that strays is "
    + "reported with offOriginNavigation and is not loaded again; without that session nothing is loaded and "
    + "the dimension is unchecked. Whether "
    + "the returning load really reused the cached runtime entry (memory or disk) is observed through the same "
    + "session and reported as browser.returningCache, unchecked where it cannot be observed. Every URL the "
    + "probe reports passes the same credential withholding as redirect Locations. Without Playwright the "
    + "dimension is reported as unchecked, never as passed; a cache-busted HTTP fetch cannot stand in for it.",
    "Bounds: four concurrent requests, two attempts per request, 15 seconds each; --wait re-checks failures once "
    + "after at most 120 seconds. The report stays truthful after retry exhaustion: attempts and failures are "
    + "listed with observed and expected values and the final URL. Twenty local-only references and forty "
    + "failure lines are kept across the whole run, and the whole report is trimmed (successful items first, "
    + "then failed items, failure lines, local-only references, capability detail, and finally the runtime "
    + "detail down to its verdict counts, each with totals and truncation flags) so it always fits the output bound.",
    "Read-only and bounded: the staging cookie goes only to the staging origin, only same-origin assets and the "
    + "runtime the page's bootstrap declares are fetched (an authored reference to any other host is content, "
    + "not delivery), local-only references (localhost, *.test, *.local) are reported rather than fetched, a "
    + "redirect Location that could reflect a credential is withheld, bodies are read up to a fixed bound, "
    + "member-only content is not exercised, and nothing is purged, republished or rolled back. A staging check "
    + "mints its own handoff, which ends an earlier review link minted with the same key (see 'help preview').",
    "Verdicts: ok (no findings), degraded (every route served and the runtime is compatible, "
    + "but an asset, link or browser load did not match), failed (a route or the runtime did not deliver).",
  ]),
  example: Object.freeze({
    command: `${CLI_BINARY_NAME} delivery check --production --url https://www.example.com/ --wait 30`,
  }),
});
