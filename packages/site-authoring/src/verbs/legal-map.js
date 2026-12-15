import { getSettingsGroup, requireObject, SITE_ENVIRONMENT_PRODUCTION, sitePath, withRefusalGuidance } from "../api.js";
import { LEGAL_MAP_DEPLOYMENT, VERB_LEGAL_MAP } from "../constants.js";
import { isCanonicalUuid, SiteAuthoringError } from "../errors.js";
import { openSession, successResult } from "../session.js";
import { SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES } from "../settings-catalog.js";
import { isLegalTemplateType } from "../typed-pages.js";
import { normalizePagePath, readManifest } from "../workspace.js";

const PURPOSES = ["privacy", "terms", "cookies", "disclosures"];

async function targetPage(config, siteId, path) {
  if (path === "clear") return "";
  const manifest = await readManifest(config.workspaceDir, siteId);
  const target = normalizePagePath(path);
  const page = manifest.pages.find((candidate) => normalizePagePath(candidate.path) === target);
  if (target === undefined || !isCanonicalUuid(page?.pageId) || !isLegalTemplateType(page.templateType)) {
    throw new SiteAuthoringError("legal.map_target", "Pull the site and choose a saved legal page.", { field: "path" });
  }
  return page.pageId;
}

function assignments(preferences) {
  const map = requireObject(preferences, "api.settings_contract", "publishing preferences").legalDocuments ?? {};
  requireObject(map, "api.settings_contract", "legal map");
  return Object.fromEntries(PURPOSES.filter((key) => isCanonicalUuid(map[key])).map((key) => [key, map[key]]));
}

async function readMap({ client, siteId }, environment) {
  const settings = await getSettingsGroup(client, siteId, SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES, environment);
  return assignments(settings.sitePublishingPreferences);
}

function deploymentStatus(draft, published, onProgress, proposed = false) {
  const undeployedPurposes = PURPOSES.filter((key) => draft[key] !== published[key]);
  if (!undeployedPurposes.length) return { undeployedPurposes };
  const effect = proposed ? "would be blocked" : "is blocked";
  onProgress?.(`Warning: Undeployed legal assignments (${undeployedPurposes.join(", ")}). `
    + `CLI staging that includes site preferences ${effect}. ${LEGAL_MAP_DEPLOYMENT}`);
  return { undeployedPurposes, nextStep: LEGAL_MAP_DEPLOYMENT };
}

// A draft can still be saved. Only staging the changed preferences needs a legal document manager.
export async function planLegalMap(session, preferences) {
  const draft = preferences === undefined ? await readMap(session) : assignments(preferences);
  const published = await readMap(session, SITE_ENVIRONMENT_PRODUCTION);
  const status = deploymentStatus(draft, published, session.onProgress);
  return status.undeployedPurposes.length ? { legalMap: status } : {};
}

function proposedMap(current, purpose, pageId) {
  const proposed = { ...current };
  if (pageId) proposed[purpose] = pageId;
  else delete proposed[purpose];
  return proposed;
}

export async function legalMap(invocation) {
  const args = invocation.legalMapArguments ?? [];
  if (args.length && (args.length !== 2 || !PURPOSES.includes(args[0]))) {
    throw new SiteAuthoringError("legal.map_usage", "Choose privacy, terms, cookies or disclosures, then a page path or clear.", { exitCode: 2 });
  }
  const session = await openSession({ ...invocation, legalDrafts: true, legalMap: true });
  const { client, config, siteId, onProgress } = session;
  return withRefusalGuidance(onProgress, VERB_LEGAL_MAP, async () => {
    const [purpose, path] = args;
    const pageId = purpose && await targetPage(config, siteId, path);
    const publishedLegalDocuments = await readMap(session, SITE_ENVIRONMENT_PRODUCTION);
    const current = await readMap(session);
    const proposed = purpose ? proposedMap(current, purpose, pageId) : current;
    const status = deploymentStatus(proposed, publishedLegalDocuments, onProgress, Boolean(purpose));
    const payload = { legalDocuments: proposed, publishedLegalDocuments, ...status };
    if (invocation.dryRun) {
      onProgress("Preview only. Nothing was saved.");
      return successResult(VERB_LEGAL_MAP, siteId, { ...payload, dryRun: true, currentLegalDocuments: current });
    }
    if (!purpose) return successResult(VERB_LEGAL_MAP, siteId, payload);

    const saved = assignments(await client.request(sitePath(siteId, "legal-map"), { method: "POST", body: { siteId, purpose, pageId } }));
    return successResult(VERB_LEGAL_MAP, siteId, {
      legalDocuments: saved,
      publishedLegalDocuments,
      ...deploymentStatus(saved, publishedLegalDocuments),
    });
  });
}
