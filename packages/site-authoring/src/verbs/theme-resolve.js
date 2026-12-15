import { AA_LARGE_RATIO, AA_TEXT_RATIO, SEMANTIC_COLOR_NAMES } from "@taprootio/espalier/shared/theme";

import { getNavigation, getSitePresentation, isGonePage, listSitePages, withRefusalGuidance } from "../api.js";
import { appearanceImageIds, footerPresentationOverlay, validateAppearanceScalarGroup } from "../appearance-contract.js";
import { ARTWORK_LIBRARY_FIELD } from "../_shared/artwork.js";
import { FOOTER_ARTWORK_FIELD } from "../_shared/footer-artwork.js";
import { ARTWORK_FIELDS } from "../_shared/breadcrumb-artwork.js";
import { CAPABILITY_CONTENT } from "../capabilities.js";
import { addUsageFields, boundSkippedLinks } from "../chrome-additions.js";
import { captureChromeResources } from "../chrome-input.js";
import { displayChromeContext, displayChromeRatio, indexChromePaint } from "../chrome-output.js";
import { completeChromeReport, RECIPE_TAG_ICON_CONTRAST } from "../chrome-report.js";
import { LIMITS, SURFACE_DOCS_PRESENTATION, SURFACE_STANDARD, VERB_THEME_RESOLVE } from "../constants.js";
import { SiteAuthoringError } from "../errors.js";
import { resolveOutFile, writeOutFile } from "../out-file.js";
import { capSkippedLinks, capUsageScan } from "../report-caps.js";
import { footerImageIds, validateFooterDocument } from "../footer-contract.js";
import { appearanceResourceIds } from "../footer-workspace.js";
import { CHECK_AREA, collectProblems, refuseProblems } from "../problems.js";
import { boundedByBytes, openAnonymousSession, openSession, successResult } from "../session.js";
import {
  projectSettingsGroup,
  SETTINGS_GROUPS,
  SETTINGS_TYPE_SITE_HEADER,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "../settings-catalog.js";
import { readReusableWorkspace } from "../reusable-blocks.js";
import { contextUsageSettings, projectContextUsage, readWorkspaceContextUsage } from "../workspace-context-usage.js";
import {
  contextScopedNames,
  notCountedLine,
  statusPaintFields,
  TEXT_USED_IN,
  statusWarningPaints,
  usageUnavailableLine,
  usedInOf,
  warningUsageByteReserve,
  withoutUsedIn,
} from "../status-warning-paints.js";
import { sharedThemeContextNames } from "../content/free-form-sections.js";
import { CONTEXT_USAGE_OMITTED_LINE, resolveThemePair, TEXT_CHROME_LOWERED, TEXT_CONTEXT_USAGE, THEME_STYLES_FILE } from "../theme-resolve.js";
import { abbreviateThemeContext } from "../theme-validation.js";
import { buildTokenPaintCatalog } from "../token-reach.js";
import { readManifest, readMediaManifest } from "../workspace.js";
import { validateNavigationWorkspaceDocument } from "./nav-push.js";
import { missingThemeSettings, readBoundSettingsDocument, readSettingsDocument, requireNoMissingSettings } from "./theme-push.js";

// Bound variable diagnostics before budgeting complete surfaces against the real result.
const FLAG_BYTE_BUDGET = 10 * 1024;
const NAME_LIST_BYTE_BUDGET = 6 * 1024;
// The chrome catalog contract keeps the maximal fixture within this ceiling. TR01485 F8 grew it from 13 KiB with the
// derived grounds: each card's `grounds` indexes, `chromeCatalog.groundColors` and `chromeCatalog.derivations`. The
// witness gives every ground its own longest color, so a real report, where colors repeat, is far smaller.
// Resolve charges each command for the cards it actually returns.
export const CHROME_BYTE_BUDGET = 23 * 1024;

const STYLES_GROUP = SETTINGS_GROUPS.find((group) => group.settingsType === SETTINGS_TYPE_TAPROOT_STYLES);
const HEADER_GROUP = SETTINGS_GROUPS.find((group) => group.settingsType === SETTINGS_TYPE_SITE_HEADER);
const PUBLISHING_GROUP = SETTINGS_GROUPS.find((group) => group.settingsType === SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES);

/** The workspace's pair, read the way theme push reads it; or the site's, projected the way pull writes it. */
async function readThemes(invocation) {
  if (invocation.fromSite === true) {
    const session = await openSession(invocation);
    const presentation = await withRefusalGuidance(session.onProgress, "theme resolve", async () =>
      await getSitePresentation(session.client, session.siteId));
    const projected = projectSettingsGroup(STYLES_GROUP, presentation);
    return { siteId: session.siteId, source: "site", style: projected, session, presentation };
  }
  const { config } = await openAnonymousSession({ ...invocation, client: null });
  if (config === undefined) {
    throw new SiteAuthoringError(
      "config.not_found",
      "No taproot-site.json was found. theme resolve reads the pulled workspace it names; use --site to read the site instead.",
    );
  }
  if (!config.siteId) {
    throw new SiteAuthoringError(
      "config.site_missing",
      "No site is selected. Run 'taproot-site use <site>' to choose one, or set siteId in taproot-site.json.",
    );
  }
  const { settings } = await readBoundSettingsDocument(config.workspaceDir, config.siteId, SETTINGS_TYPE_TAPROOT_STYLES);
  const style = { ...settings };
  // Artwork does not affect the colors or chrome this report measures. The raw file reads here skip file import, so a
  // library entry that points at a file would otherwise reach the scalar check unresolved.
  for (const field of [...ARTWORK_FIELDS, ARTWORK_LIBRARY_FIELD, FOOTER_ARTWORK_FIELD, "surfaceStyles"]) delete style[field];
  // The same preflight push and validate run, so a stale workspace gets the same code and the full path list.
  requireNoMissingSettings(missingThemeSettings(style));
  return { siteId: config.siteId, source: "workspace", style, config };
}

async function optionalEvidence(read) {
  try {
    return await read();
  } catch {
    return undefined;
  }
}

async function siteNavigation(session) {
  const capabilities = session.exchanged?.capabilities;
  if (session.surface !== SURFACE_STANDARD || !Array.isArray(capabilities) || !capabilities.includes(CAPABILITY_CONTENT)) {
    return undefined;
  }
  return await optionalEvidence(async () => {
    const { navItems } = await getNavigation(session.client, session.siteId, { requireEvidence: true });
    return validateNavigationWorkspaceDocument({ siteId: session.siteId, navItems }, session.siteId);
  });
}

/** The site's page inventory, so approved and draft pages resolve as staging renders them. */
async function sitePageInventory(session) {
  const capabilities = session.exchanged?.capabilities;
  if (session.surface !== SURFACE_STANDARD || !Array.isArray(capabilities) || !capabilities.includes(CAPABILITY_CONTENT)) {
    return undefined;
  }
  return await optionalEvidence(async () => {
    const { pages, truncated } = await listSitePages(session.client, session.siteId);
    return { pages: pages.filter((page) => !isGonePage(page)), truncated };
  });
}

async function readReportEvidence({ siteId, style, config, session, presentation }, content, readWorkspaceUsage) {
  let header;
  let publishing;
  let resources;
  let readUsage;
  let manifestReason;
  if (session) {
    const [navigation, pageInventory, projectedHeader, projectedPublishing] = await Promise.all([
      siteNavigation(session),
      sitePageInventory(session),
      optionalEvidence(() => presentation.headerSettings === undefined ? undefined : projectSettingsGroup(HEADER_GROUP, presentation)),
      optionalEvidence(() => presentation.sitePublishingPreferences === undefined
        ? undefined
        : projectSettingsGroup(PUBLISHING_GROUP, presentation)),
    ]);
    header = projectedHeader;
    publishing = projectedPublishing;
    resources = {
      source: "site",
      presentation,
      navigation,
      pageInventory,
      settingsOnly: session.surface === SURFACE_DOCS_PRESENTATION,
      knownImageIds: new Set([
        ...appearanceImageIds({ [SETTINGS_TYPE_TAPROOT_STYLES]: style }),
        ...footerImageIds(publishing?.footerSettings),
      ]),
    };
  } else {
    const { workspaceDir } = config;
    const [manifestRead, mediaManifest, authoredHeader, authoredPublishing] = await Promise.all([
      readManifest(workspaceDir, siteId).then(
        (manifest) => ({ manifest }),
        (error) => ({ reason: error instanceof SiteAuthoringError ? error.code : "site.failed" }),
      ),
      optionalEvidence(() => readMediaManifest(workspaceDir, siteId)),
      optionalEvidence(() => readSettingsDocument(workspaceDir, siteId, SETTINGS_TYPE_SITE_HEADER)),
      optionalEvidence(() => readSettingsDocument(workspaceDir, siteId, SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES)),
    ]);
    const { manifest, reason } = manifestRead;
    manifestReason = reason;
    header = authoredHeader;
    publishing = authoredPublishing;
    resources = await captureChromeResources({
      workspaceDir,
      siteId,
      manifest,
      mediaManifest,
      settingsOnly: manifest?.settingsOnly === true || config.authoringSurface === SURFACE_DOCS_PRESENTATION
        || manifest?.authoringSurface === SURFACE_DOCS_PRESENTATION,
      ...appearanceResourceIds(manifest, mediaManifest),
    });
    // Each workspace resolve with named contexts pays for one conversion and validation of each page.
    if (manifest !== undefined && !resources.settingsOnly) {
      readUsage = async (contexts, themeContexts, { complete = false } = {}) => await optionalEvidence(async () => readWorkspaceUsage({
        workspaceDir,
        complete,
        siteId,
        // The theme being evaluated, not the styles file on disk, so a context only this theme defines still counts.
        themeContexts,
        reusableDefinitions: await optionalEvidence(() => readReusableWorkspace(workspaceDir, {
          style, mediaManifest, authoringSurface: config.authoringSurface ?? manifest.authoringSurface,
          knownImageIds: resources.knownImageIds,
        })),
        manifest,
        mediaManifest,
        header,
        footerSettings: publishing?.footerSettings,
        listingCardContext: publishing?.listingCardContext,
        placeCardContext: publishing?.placeCardContext,
        placeVerdictContext: publishing?.placeVerdictContext,
        saveButtonContext: publishing?.saveButtonContext,
        content,
        contexts,
      }));
    }
  }

  const acceptedHeader = header === undefined ? undefined : await optionalEvidence(() =>
    validateAppearanceScalarGroup(SETTINGS_TYPE_SITE_HEADER, header, resources.knownImageIds));
  const acceptedStyle = await optionalEvidence(() =>
    validateAppearanceScalarGroup(SETTINGS_TYPE_TAPROOT_STYLES, style, resources.knownImageIds));
  const footerSettings = await optionalEvidence(() => {
    footerPresentationOverlay(publishing?.footerSettings);
    // Page targets are classified by the page inventory, so one absent page cannot discard the footer.
    return validateFooterDocument(publishing.footerSettings, { knownImageIds: resources.knownImageIds });
  });
  return {
    appearance: {
      style: acceptedStyle ?? { lightTheme: style.lightTheme, darkTheme: style.darkTheme },
      header: acceptedHeader,
      publishing,
    },
    resources: { ...resources, footerSettings },
    contextSettingsInput: session ? {
      header: presentation.headerSettings,
      publishing: presentation.sitePublishingPreferences,
    } : { header, publishing },
    manifestReason,
    readUsage,
  };
}

/** Status warnings for the scheme and context the report was asked about. */
function selectedWarnings(warnings, { themeScheme, themeContext }) {
  return warnings.filter((warning) => (themeScheme === undefined || warning.startsWith(`${themeScheme}: `))
    && (themeContext === undefined || warning.includes(`: contexts.${themeContext}: `)));
}

/** The selected status warnings and their paint records, selected before the records are capped. */
function statusPaintsFor(completeWarnings, selection) {
  const warnings = selectedWarnings(completeWarnings, selection);
  return { warnings, records: statusWarningPaints(warnings) };
}

/** `complete` (TR01477) keeps every skipped link, for the report written to a file. */
function selectChrome(report, { themeScheme, themeContext }, { complete = false } = {}) {
  const matchesContext = (entry) => themeContext === undefined || entry.context === themeContext;
  const entries = Object.fromEntries(Object.entries(report.entries)
    .filter(([scheme]) => themeScheme === undefined || themeScheme === scheme)
    .map(([scheme, surfaces]) => [scheme, surfaces.filter(matchesContext)]));
  const flags = report.flags.filter((flag) => Object.hasOwn(entries, flag.scheme) && matchesContext(flag));
  const badgePairs = Object.keys(entries).flatMap(scheme => report.badges[scheme].filter(matchesContext).flatMap(({ pairs }) => pairs.filter(({ kind }) => kind === "ring")));
  return {
    ...indexChromePaint(entries),
    unavailable: report.unavailable,
    navigationUnavailable: report.navigationUnavailable,
    // TR01420: this report skips fitChromeAdditions, so bound the list here.
    skippedNavigationLinks: report.skippedNavigationLinks === undefined || complete
      ? report.skippedNavigationLinks
      : boundSkippedLinks(report.skippedNavigationLinks),
    flags: flags.map((flag) => ({ ...flag, context: displayChromeContext(flag.context).context })),
    contrast: { pairs: Object.values(entries).flat().reduce((count, entry) => count + entry.pairs.length, badgePairs.length), belowAa: flags.filter(({ code }) => code !== RECIPE_TAG_ICON_CONTRAST).length },
  };
}

function footerLinkOnLayer2(report, scheme, surface) {
  return surface.footerInks === undefined && surface.tokens.some(({ token, adjusted }) => token === "link" && adjusted)
    && report.entries[scheme]?.some(({ role, context, pairs }) =>
      role === "footer" && context === surface.context && pairs.some(({ element, state, foreground, background }) =>
        element === "footer-link" && state === "rest" && foreground === "link" && background === "layer2"
      )
    );
}

function resultBytes(result) {
  return Buffer.byteLength(JSON.stringify(result), "utf8");
}

/**
 * The skipped-link detail cut to its count, an empty list and its truncation marker. Surface fitting sizes every
 * candidate with this, so long draft-link paths cannot turn a fitting surface into
 * `theme.resolve_surface_too_large`; the rows are fitted only after the surfaces are chosen, from the bytes they
 * leave.
 */
export function skippedLinkSkeleton(skipped) {
  return { ...skipped, items: [], truncated: true };
}

function reportContrast(entries, chrome) {
  const contrast = { pairs: chrome.pairs, belowAa: chrome.belowAa, belowApca: 0 };
  for (const { surface } of entries) {
    for (const pair of surface.pairs) {
      contrast.pairs += 1;
      contrast.belowAa += Number(!pair.aa);
      contrast.belowApca += Number(!pair.apcaMet);
    }
    for (const ink of surface.footerInks ?? []) contrast.belowApca += Number(ink.resolvedLc < ink.targetLc);
  }
  return contrast;
}

/**
 * The report's shared fields. The bounded result carries `outFile` when the complete report was also written; the
 * complete report (`complete`) keeps every flag and every skipped link and names no file.
 */
function reportEnvelope(siteId, source, contexts, entries, semanticFlags, chrome, statusPaints, { complete = false, outFile } = {}) {
  const allFlags = [...semanticFlags, ...chrome.flags];
  const flags = { ...(complete ? { items: allFlags } : boundedByBytes(allFlags, FLAG_BYTE_BUDGET)), count: allFlags.length };
  const contrast = reportContrast(entries, chrome.contrast);
  return successResult(VERB_THEME_RESOLVE, siteId, {
    source,
    ...(outFile === undefined ? {} : { outFile }),
    thresholds: { textRatio: AA_TEXT_RATIO, largeRatio: AA_LARGE_RATIO },
    contexts,
    chrome: chrome.chrome,
    chromeCatalog: chrome.chromeCatalog,
    ...(chrome.unavailable ? { chromeUnavailable: true } : {}),
    ...(chrome.navigationUnavailable ? { chromeNavigationUnavailable: true } : {}),
    ...(chrome.skippedNavigationLinks?.count > 0
      ? { skippedNavigationLinks: complete ? chrome.skippedNavigationLinks : skippedLinkSkeleton(chrome.skippedNavigationLinks) }
      : {}),
    ...statusPaintFields(statusPaints.warnings, statusPaints.records),
    contrast,
    flags,
  });
}

function tokenCandidates(entries) {
  const selected = new Set();
  for (const { surface } of entries) {
    for (const { token, origin, adjusted } of surface.tokens) {
      if (origin !== "compiled" || adjusted) selected.add(token);
    }
  }
  return SEMANTIC_COLOR_NAMES.filter((name) => selected.has(name));
}

function paintsForReport(candidates, shown = []) {
  const omittedTokens = candidates.filter((name) => !shown.includes(name));
  return {
    ...(shown.length > 0 ? buildTokenPaintCatalog(shown) : { tokens: {} }),
    ...(omittedTokens.length > 0 ? { omittedTokens, omittedTokensHelp: "taproot-site help tokens" } : {}),
  };
}

function assembleReport(envelope, entries, omissions, paints) {
  const byScheme = new Map();
  for (const { scheme, surface, footerLinkOnLayer2, badgePaint } of entries) {
    if (!byScheme.has(scheme)) byScheme.set(scheme, []);
    byScheme.get(scheme).push({
      ...surface,
      ...(footerLinkOnLayer2 ? { footerLinkOnLayer2 } : {}),
      ...(badgePaint?.length ? { badgePaint } : {}),
    });
  }
  const schemes = [...byScheme].map(([scheme, surfaces]) => ({ scheme, surfaces }));
  const oversizedCount = omissions.filter(({ reason }) => reason === "surface_too_large").length;
  const retryRootSchemes = omissions.filter(({ context, reason }) => context === null && reason === undefined)
    .map(({ scheme }) => scheme);
  return {
    ...envelope,
    schemes,
    ...paints,
    ...(omissions.length > 0 ? {
      omittedSurfaces: {
        ...boundedByBytes(omissions, NAME_LIST_BYTE_BUDGET),
        count: omissions.length,
        ...(oversizedCount > 0 ? { oversizedCount } : {}),
        ...(retryRootSchemes.length > 0 ? { retryRootSchemes } : {}),
      },
    } : {}),
  };
}

function omission(entry, contextPositions, tooLarge) {
  const { scheme, surface: { context } } = entry;
  const label = context === null ? null : abbreviateThemeContext(context, LIMITS.diagnosticScalars, contextPositions.get(context));
  return { scheme, context: label, ...(tooLarge ? { reason: "surface_too_large" } : {}) };
}

function canShowAfterNarrowing(entry, { resolution, entries, contexts, chromeReport, contextPositions, siteId, source, oversized, canReadUsage, outFile }) {
  const { scheme, surface } = entry;
  // Root retry keeps the named contexts and chrome in the same scheme.
  const context = surface.context ?? undefined;
  const matches = (row, rowContext) => row.scheme === scheme && (context === undefined || rowContext === context);
  const narrowed = entries.filter((row) => matches(row, row.surface.context));
  const flags = resolution.flags.filter((flag) => matches(flag, flag.context));
  const chrome = selectChrome(chromeReport, { themeScheme: scheme, themeContext: context });
  const narrowedPaints = statusPaintsFor(resolution.encoded.completeWarnings, { themeScheme: scheme, themeContext: context });
  const envelope = reportEnvelope(siteId, source, contexts, narrowed, flags, chrome, narrowedPaints, { outFile });
  const paints = paintsForReport(tokenCandidates(narrowed));
  const otherOmissions = narrowed.filter((row) => row !== entry)
    .map((row) => omission(row, contextPositions, oversized.has(row)));
  const bytes = (candidate) =>
    resultBytes(assembleReport(envelope, [{ ...entry, surface: candidate }], otherOmissions, paints));
  const budget = LIMITS.githubOutputBytes - (canReadUsage ? warningUsageByteReserve(narrowedPaints.records) : 0);
  const unexpanded = bytes(surface);
  if (unexpanded > budget) return false;
  if (unexpanded + resolution.passingStopByteBound(surface) <= budget) return true;
  return bytes(resolution.enrichSurface(scheme, surface)) <= budget;
}

/** The destination `--out` names, checked before the command reads anything; undefined when no file was asked for. */
async function requestedOutFile(invocation) {
  if (invocation.outFile === undefined) return undefined;
  const { config } = await openAnonymousSession({ ...invocation, client: null });
  return await resolveOutFile(invocation.outFile, { cwd: invocation.cwd ?? process.cwd(), config });
}

/**
 * The report with nothing left out (TR01477): every scheme and context with its enriched surface, every token paint,
 * flag and skipped link, each status warning's record with the uses behind it, and the context usage. The evidence
 * is the complete collection, before any of the bounded result's caps.
 */
function completeReport({ invocation, siteId, source, resolution, chromeReport, entries, scan, contextUsage }) {
  const chrome = selectChrome(chromeReport, invocation, { complete: true });
  const contexts = { items: resolution.contexts, count: resolution.contexts.length };
  const warnings = selectedWarnings(resolution.encoded.completeWarnings, invocation);
  const statusPaints = { warnings, records: statusWarningPaints(warnings, { complete: true }) };
  const envelope = reportEnvelope(siteId, source, contexts, entries, resolution.flags, chrome, statusPaints, { complete: true });
  const candidates = tokenCandidates(entries);
  const shown = entries.map((entry) => ({ ...entry, surface: resolution.enrichSurface(entry.scheme, entry.surface) }));
  const result = assembleReport(envelope, shown, [], paintsForReport(candidates, candidates));
  const names = contextScopedNames(warnings, { complete: true });
  const read = names.size > 0 ? scan : undefined;
  const usage = read?.usage === undefined ? undefined : new Map([...read.usage].filter(([name]) => names.has(name)));
  const listed = statusWarningPaints(warnings, { usage, complete: true });
  if (listed.length > 0) result.statusWarningPaints = listed;
  if (scan?.skipped !== undefined) result.contextUsageSkipped = scan.skipped;
  if (contextUsage !== undefined) result.contextUsage = contextUsage;
  return result;
}

function contextUsageUnavailableReason(source, settingsOnly, manifestReason, scan) {
  if (source === "site" || settingsOnly) return undefined;
  return manifestReason ?? (scan === undefined ? "site.failed" : scan.unavailable?.code);
}

/**
 * `theme resolve` — what Espalier compiles from the stored light and dark
 * themes: every semantic color per scheme and context, and the contrast of
 * each ink-on-surface pairing. Offline from the pulled workspace by default;
 * `--site` reads the site's own theme instead (and needs a credential).
 * `--out` also writes the complete report to a file (TR01477); the result is
 * the same bounded report plus `outFile`.
 */
export async function themeResolve(invocation, { readWorkspaceUsage = readWorkspaceContextUsage, ...chromeDependencies } = {}) {
  const outPath = await requestedOutFile(invocation);
  const complete = outPath !== undefined;
  const input = await readThemes(invocation);
  const { siteId, source, style: { lightTheme, darkTheme } } = input;
  const problems = [];
  const { readUsage, contextSettingsInput, manifestReason, ...reported } =
    await readReportEvidence(input, invocation.content, readWorkspaceUsage);
  const footer = reported.resources.footerSettings;
  const resolution = await collectProblems(
    problems,
    { area: CHECK_AREA.presentation, file: THEME_STYLES_FILE },
    async () => await resolveThemePair(lightTheme, darkTheme, {
      scheme: invocation.themeScheme,
      context: invocation.themeContext,
      footerContext: footer?.enabled === true ? footer.context || null : undefined,
      deferPassingStops: true,
    }),
  );
  refuseProblems(problems, "theme resolve");
  const requestedContexts = new Set(invocation.themeContext === undefined ? resolution.contexts : [invocation.themeContext]);
  const themeContexts = requestedContexts.size === 0 ? [] : sharedThemeContextNames(lightTheme, darkTheme);
  const settings = contextUsageSettings(contextSettingsInput, new Set(themeContexts));
  const completeScan = requestedContexts.size > 0 ? await readUsage?.(requestedContexts, themeContexts, { complete }) : undefined;
  // The bounded result sees the lists the capped sources would have kept.
  const scan = complete ? capUsageScan(completeScan) : completeScan;
  const contextUsage = projectContextUsage({
    scope: source,
    contexts: requestedContexts,
    settingsOnly: reported.resources.settingsOnly,
    settings,
    usage: scan?.usage,
    skipped: scan?.skipped,
    reason: contextUsageUnavailableReason(source, reported.resources.settingsOnly, manifestReason, scan),
  });
  const warningContexts = contextScopedNames(selectedWarnings(resolution.encoded.completeWarnings, invocation));
  const warningRead = warningContexts.size > 0 ? scan : undefined;
  const usage = warningRead?.usage === undefined
    ? undefined
    : new Map([...warningRead.usage].filter(([name]) => warningContexts.has(name)));
  const evidence = { ...reported, usage };

  const fullChromeReport = await completeChromeReport(
    { ...evidence, themes: resolution.encoded, completeSkippedLinks: complete },
    chromeDependencies,
  );
  const chromeReport = complete
    ? { ...fullChromeReport, skippedNavigationLinks: capSkippedLinks(fullChromeReport.skippedNavigationLinks) }
    : fullChromeReport;
  const chrome = selectChrome(chromeReport, invocation);
  const contexts = { ...boundedByBytes(resolution.contexts, NAME_LIST_BYTE_BUDGET), count: resolution.contexts.length };
  const contextPositions = new Map(resolution.contexts.map((name, index) => [name, index + 1]));
  const entries = resolution.schemes.flatMap(({ scheme, surfaces }) => surfaces.map((surface) => ({
    scheme,
    surface,
    footerLinkOnLayer2: footerLinkOnLayer2(chromeReport, scheme, surface),
    badgePaint: chromeReport.badges[scheme].find(entry => entry.context === surface.context)?.pairs
      .map(({ ratio, required, ...pair }) => ({ ...pair, ratio: displayChromeRatio(ratio, required), required })),
  })));
  const outFile = complete
    ? await writeOutFile(outPath, `${JSON.stringify(completeReport({
      invocation, siteId, source, resolution, chromeReport: fullChromeReport, entries, scan: completeScan, contextUsage,
    }))}\n`)
    : undefined;
  const candidates = tokenCandidates(entries);
  const emptyPaints = paintsForReport(candidates);
  const statusPaints = statusPaintsFor(resolution.encoded.completeWarnings, invocation);
  const canReadUsage = readUsage !== undefined;
  const budget = LIMITS.githubOutputBytes - (canReadUsage ? warningUsageByteReserve(statusPaints.records) : 0);
  const envelope = reportEnvelope(siteId, source, contexts, entries, resolution.flags, chrome, statusPaints, { outFile });
  const oversized = new Set();
  const narrowingInputs = { resolution, entries, contexts, chromeReport, contextPositions, siteId, source, oversized, canReadUsage, outFile };
  // A scheme-only root retry includes omissions for that scheme's named contexts.
  const named = entries.filter(({ surface }) => surface.context !== null);
  const roots = entries.filter(({ surface }) => surface.context === null);
  for (const entry of [...named, ...roots]) {
    if (!canShowAfterNarrowing(entry, narrowingInputs)) oversized.add(entry);
  }
  const possibleOmissions = entries.map((entry) => omission(entry, contextPositions, oversized.has(entry)));
  const shown = [];
  const omitted = [];
  for (const [index, entry] of entries.entries()) {
    const labels = [...omitted, ...possibleOmissions.slice(index + 1)];
    const bytes = (candidate) => resultBytes(assembleReport(envelope, [...shown, candidate], labels, emptyPaints));
    if (bytes(entry) <= budget) {
      const surface = resolution.enrichSurface(entry.scheme, entry.surface);
      const expanded = { ...entry, surface };
      if (bytes(expanded) <= budget) {
        shown.push(expanded);
        continue;
      }
    }
    omitted.push(possibleOmissions[index]);
  }
  const allOversized = shown.length === 0 && omitted.length > 0 && omitted.every(({ reason }) => reason === "surface_too_large");
  // With the complete report saved, a selection too big to print is a compact summary that names the file.
  if (allOversized && !complete) {
    const [{ scheme, context }] = omitted;
    const field = context === null ? `${scheme}Theme` : `${scheme}Theme.contexts.${context}`;
    throw new SiteAuthoringError(
      "theme.resolve_surface_too_large",
      "The selected theme report exceeds the output budget. Shorten long component property values or context names for the affected surfaces, then run theme resolve again.",
      { field },
    );
  }
  let result = assembleReport(envelope, shown, omitted, emptyPaints);
  const paintNames = [];
  for (const name of allOversized ? [] : candidates) {
    const trial = assembleReport(envelope, shown, omitted, paintsForReport(candidates, [...paintNames, name]));
    if (resultBytes(trial) <= budget) {
      paintNames.push(name);
      result = trial;
    }
  }
  const listed = statusWarningPaints(statusPaints.warnings, { usage: evidence.usage });
  if (listed.length > 0) result.statusWarningPaints = withoutUsedIn(listed);
  const fitted = withFittedSkippedLinks(result, chrome.skippedNavigationLinks);
  const usedIn = usedInOf(listed);
  const withUsage = addUsageFields(fitted, { usedIn, skipped: warningRead?.skipped });
  // The table prints the skipped pages from the result; when the JSON could not hold them, the progress text does.
  const onProgress = invocation.onProgress ?? (() => {});
  if (warningRead?.skipped !== undefined && withUsage.contextUsageSkipped === undefined) {
    for (const line of notCountedLine(warningRead.skipped)) onProgress(line);
  }
  for (const line of usageUnavailableLine(warningRead?.unavailable)) onProgress(line);
  const withContextUsage = withFittedContextUsage(withUsage, contextUsage, invocation.themeContext, onProgress);
  Object.defineProperty(withContextUsage, TEXT_USED_IN, { value: usedIn });
  // The flag cap can cut a chrome flag; the table still needs its lowered target.
  Object.defineProperty(withContextUsage, TEXT_CHROME_LOWERED, { value: chrome.flags.filter(({ targetFrom }) => targetFrom !== undefined) });
  return withContextUsage;
}

/** Fit context counts from the bytes left by the complete report and its warning details. */
export function withFittedContextUsage(result, report, context, onProgress) {
  if (report === undefined) return result;
  const room = LIMITS.githubOutputBytes - resultBytes(result);
  const fits = (contextUsage) => resultBytes({ contextUsage }) - 1 <= room;
  if (fits(report)) return { ...result, contextUsage: report };

  const narrowWith = context === undefined
    ? `taproot-site theme resolve${report.scope === "site" ? " --site" : ""} --context <name>`
    : undefined;
  const contexts = [];
  const fitted = { ...report, contexts, omitted: report.contexts.length };
  const fittedResult = { ...result };
  if (fits(fitted)) {
    if (narrowWith !== undefined && fits({ ...fitted, narrowWith })) fitted.narrowWith = narrowWith;
    for (const row of report.contexts) {
      contexts.push(row);
      fitted.omitted -= 1;
      if (!fits(fitted)) {
        contexts.pop();
        fitted.omitted += 1;
      }
    }
    fittedResult.contextUsage = fitted;
  } else if (resultBytes({ contextUsageOmitted: true }) - 1 <= room) {
    fittedResult.contextUsageOmitted = true;
  } else {
    onProgress(CONTEXT_USAGE_OMITTED_LINE);
  }
  Object.defineProperty(fittedResult, TEXT_CONTEXT_USAGE, {
    value: { ...report, omitted: fitted.omitted, narrowWith },
  });
  return fittedResult;
}

/** Puts as many skipped-link rows back as the finished report has room for, keeping the count and truncation. */
export function withFittedSkippedLinks(result, skipped) {
  if (!(skipped?.count > 0)) return result;
  const skeletonBytes = resultBytes(skippedLinkSkeleton(skipped));
  const room = skeletonBytes + LIMITS.githubOutputBytes - resultBytes(result);
  return { ...result, skippedNavigationLinks: boundSkippedLinks(skipped, Math.max(room, 0)) };
}
