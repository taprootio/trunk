import { getSitePrivacyFacts, withRefusalGuidance } from "../api.js";
import { CLI_BINARY_NAME, legalPageChangeSequence, SURFACE_DOCS_PRESENTATION, SURFACE_NONE, VERB_LEGAL_FACTS, VERB_LEGAL_NEW } from "../constants.js";
import { SiteAuthoringError } from "../errors.js";
import { describePrivacyFact } from "../legal-privacy-facts.js";
import { LEGAL_ROLE_OTHER_NOTICE } from "../legal-roles.js";
import { openAnonymousSession, openSession, successResult } from "../session.js";
import { TEMPLATE_LEGAL, typedDocumentFromJson } from "../typed-pages.js";
import {
  deleteWorkspaceFile,
  normalizePagePath,
  PAGE_SOURCE_EXTENSIONS,
  PAGE_SOURCE_FORMAT_MARKDOWN,
  PAGE_SOURCE_FORMAT_PROSEMIRROR,
  PAGE_WORKSPACE_MODE_EDITABLE,
  PAGES_DIRECTORY,
  pageSourceFormat,
  readManifest,
  walkWorkspaceFiles,
  workspaceFileExists,
  writeManifest,
  writeWorkspaceJson,
} from "../workspace.js";
import { readWorkspacePageSource } from "./pages-push.js";

const TYPES = Object.freeze({
  privacy: { title: "Privacy policy", scopes: ["analytics", "forms", "newsletter", "delivery", "browser", "features"] },
  terms: { title: "Terms of use", scopes: ["delivery", "features"] },
  cookies: { title: "Cookie notice", scopes: ["analytics", "browser"] },
  disclosures: { title: "Disclosures", scopes: ["delivery", "features"] },
});

export async function legalFacts(invocation) {
  const { client, siteId, onProgress } = await openSession(invocation);
  const privacy = await withRefusalGuidance(onProgress, VERB_LEGAL_FACTS, () => getSitePrivacyFacts(client, siteId));
  return successResult(VERB_LEGAL_FACTS, siteId, { privacy });
}

function legalType(value) {
  if (typeof value !== "string" || !Object.hasOwn(TYPES, value)) {
    throw new SiteAuthoringError("legal.type_invalid", "Choose one legal document type: privacy, terms, cookies, or disclosures.", {
      field: "type", exitCode: 2,
    });
  }
  return TYPES[value];
}

const paragraph = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const heading = (level, text) => ({ ...paragraph(text), type: "heading", attrs: { level } });

const FACT_GROUPS = {
  known: "Enabled or established",
  inactive: "Disabled or absent",
  unknown: "Unknown or conditional",
};

function factGroup({ key, value }, sending) {
  if (!sending && (key === "newsletter.confirmation" || key === "newsletter.engagement")) return "unknown";
  if (value === "disabled" || value === "none") return "inactive";
  if (value.endsWith("unknown") || value.startsWith("eligible-") || value === "retained-records-may-exist") {
    return "unknown";
  }
  return "known";
}

function starterFacts(privacy, scopes) {
  const content = [heading(2, "Taproot processing to review")];
  if (!privacy.productionAvailable) {
    content.push(paragraph("Taproot has no acknowledged production release for this site. Review the published settings after the first release."));
  }
  const included = privacy.facts.filter((fact) => scopes.includes(fact.key.split(".")[0]));
  const sending = included.some(fact => fact.key === "newsletter.enabled" && fact.value === "enabled");
  const groups = Map.groupBy(included, fact => factGroup(fact, sending));
  for (const [group, title] of Object.entries(FACT_GROUPS)) {
    const facts = groups.get(group);
    if (facts) content.push(heading(3, title), ...facts.map((fact) => paragraph(describePrivacyFact(fact))));
  }
  return content;
}

function legalDraft(type, layout, privacy) {
  const content = [paragraph("Draft for review. Replace this paragraph with your site's policy before approval.")];
  if (privacy !== undefined) content.push(...starterFacts(privacy, layout.scopes));
  return {
    template: TEMPLATE_LEGAL,
    data: {
      documentKey: type,
      documentRole: LEGAL_ROLE_OTHER_NOTICE,
      summaryOfChanges: "Initial draft.",
      material: false,
      ...(privacy === undefined ? {} : { factsHash: privacy.factsHash }),
      body: { type: "doc", content },
    },
  };
}

function conflict(pagePath, file) {
  return new SiteAuthoringError("legal.source_exists", `The workspace already uses '/${pagePath}' or '${file}'. Edit the existing source.`, {
    field: pagePath,
  });
}

function requireUnusedManifestPath(manifest, pagePath, file) {
  if (manifest.pages.some((entry) => normalizePagePath(entry?.path)?.toLowerCase() === pagePath
    || (typeof entry?.file === "string" && entry.file.toLowerCase() === file))) {
    throw conflict(pagePath, file);
  }
}

async function requireNewSource(workspaceDir, manifest, pagePath, file) {
  requireUnusedManifestPath(manifest, pagePath, file);
  if (await workspaceFileExists(workspaceDir, file)) throw conflict(pagePath, file);
  const sources = await walkWorkspaceFiles(workspaceDir, PAGES_DIRECTORY, PAGE_SOURCE_EXTENSIONS);
  for (const sourceFile of sources) {
    if (sourceFile.toLowerCase() === file) throw conflict(pagePath, file);
    if (pageSourceFormat(sourceFile) !== PAGE_SOURCE_FORMAT_MARKDOWN) continue;
    const entry = manifest.pages.find((page) => page?.file === sourceFile);
    const source = await readWorkspacePageSource({ workspaceDir, file: sourceFile, manifestEntry: entry })
      .catch((error) => { if (!(error instanceof SiteAuthoringError)) throw error; });
    if (source?.pagePath?.toLowerCase() === pagePath || source?.pathClaims.some((claim) => claim.toLowerCase() === pagePath)) {
      throw conflict(pagePath, sourceFile);
    }
  }
}

async function saveDraft(workspaceDir, siteId, type, file, draft, title) {
  const lock = ".taproot-site-legal-new.lock";
  try {
    await writeWorkspaceJson(workspaceDir, lock, { file }, { exclusive: true });
  } catch (error) {
    if (error.code !== "workspace.file_exists") throw error;
    throw new SiteAuthoringError("legal.new_busy",
      `Another legal draft is being created. If the earlier command stopped, check the manifest and remove '${lock}' before retrying.`);
  }
  try {
    const current = await readManifest(workspaceDir, siteId);
    requireUnusedManifestPath(current, type, file);
    await writeWorkspaceJson(workspaceDir, file, draft, { exclusive: true });
    current.pages.push({
      file, path: type, title, templateType: "TEMPLATE_TYPE_LEGAL",
      sourceFormat: PAGE_SOURCE_FORMAT_PROSEMIRROR, workspaceMode: PAGE_WORKSPACE_MODE_EDITABLE,
    });
    await writeManifest(workspaceDir, current).catch(error => {
      if (error instanceof SiteAuthoringError) throw error.withCompletedWrites([file]);
      throw error;
    });
  } finally {
    await deleteWorkspaceFile(workspaceDir, lock);
  }
}

export async function legalNew(invocation) {
  const type = invocation.legalType;
  const layout = legalType(type);
  const { config, onProgress } = await openAnonymousSession({ ...invocation, client: null });
  if (config === undefined || config.siteId === undefined) {
    throw new SiteAuthoringError("config.not_found", "Select a Standard site and pull its workspace before starting a legal draft.");
  }
  if ([SURFACE_DOCS_PRESENTATION, SURFACE_NONE].includes(config.authoringSurface)) {
    throw new SiteAuthoringError("legal.site_unsupported", "Legal drafts apply to Standard sites.");
  }
  const { workspaceDir, siteId } = config;
  const file = `${PAGES_DIRECTORY}/${type}.pm.json`;
  const manifest = await readManifest(workspaceDir, siteId);
  await requireNewSource(workspaceDir, manifest, type, file);

  const privacy = invocation.legalStarter === true ? (await legalFacts(invocation)).privacy : undefined;
  const draft = typedDocumentFromJson(legalDraft(type, layout, privacy), file);
  await saveDraft(workspaceDir, siteId, type, file, draft, layout.title);
  const path = `/${type}`;
  const nextStep = `Review the draft, run '${CLI_BINARY_NAME} login --legal-drafts', then ${legalPageChangeSequence(path)}.`;
  onProgress(`Created '${file}'. ${nextStep}`);
  return successResult(VERB_LEGAL_NEW, siteId, {
    page: { path, file, title: layout.title, ...(privacy === undefined ? {} : { factsHash: privacy.factsHash }) },
    nextStep,
  });
}
