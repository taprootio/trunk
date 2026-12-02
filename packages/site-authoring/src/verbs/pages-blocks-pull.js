import { withRefusalGuidance } from "../api.js";
import { VERB_PAGES_BLOCKS_PULL } from "../constants.js";
import { getSitePageBlockCatalog } from "../page-block-catalog.js";
import { openSession, successResult } from "../session.js";
import { readManifest, writeManifest } from "../workspace.js";

export async function pagesBlocksPull(invocation) {
  const { client, config, siteId, onProgress } = await openSession(invocation);
  const manifest = await readManifest(config.workspaceDir, siteId);
  const catalog = await withRefusalGuidance(
    onProgress, VERB_PAGES_BLOCKS_PULL, () => getSitePageBlockCatalog(client, siteId),
  );
  if (catalog === undefined) delete manifest.pageBlockCatalog;
  else manifest.pageBlockCatalog = catalog;
  await writeManifest(config.workspaceDir, manifest);

  const status = (rows) => rows === undefined ? { status: "unavailable" } : { status: "known", count: rows.length };
  const forms = status(catalog?.forms);
  const definitions = status(catalog?.definitions);
  onProgress(`Page block catalog refreshed. Forms: ${forms.count ?? forms.status}. Reusable blocks: ${definitions.count ?? definitions.status}.`);
  return successResult(VERB_PAGES_BLOCKS_PULL, siteId, { pageBlockCatalog: { forms, definitions } });
}
