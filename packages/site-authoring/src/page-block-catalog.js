import { sitePath } from "./api.js";
import { SiteAuthoringError } from "./errors.js";
import { reusableDefinitionRows, reusableFormRows } from "./reusable-blocks.js";
import { declaredThemeContextNames } from "./_shared/theme-contexts.js";

function invalidCatalog() {
  return new SiteAuthoringError("api.page_block_catalog", "Taproot returned an invalid page block catalog.", { field: "forms" });
}

export async function getSitePageBlockCatalog(client, siteId) {
  const response = await client.request(sitePath(siteId, "page-block-catalog"));
  if (response === null || typeof response !== "object" || Array.isArray(response)) throw invalidCatalog();
  if (response.placementWritesEnabled !== undefined && typeof response.placementWritesEnabled !== "boolean") throw invalidCatalog();
  const { formPlacementPresentationWritesEnabled, formPlacementContextNames } = response;
  if (formPlacementPresentationWritesEnabled !== undefined && typeof formPlacementPresentationWritesEnabled !== "boolean") {
    throw invalidCatalog();
  }
  if (formPlacementContextNames !== undefined && (!Array.isArray(formPlacementContextNames)
    || formPlacementContextNames.some((name) => typeof name !== "string" || name !== name.trim())
    || declaredThemeContextNames({ contexts: Object.fromEntries(formPlacementContextNames.map((name) => [name, {}])) }).length
      !== formPlacementContextNames.length)) {
    throw invalidCatalog();
  }
  const forms = reusableFormRows(response.forms, "forms");
  const definitions = reusableDefinitionRows(response.definitions, { preview: true });
  return {
    ...(response.placementWritesEnabled === undefined ? {} : { placementWritesEnabled: response.placementWritesEnabled }),
    ...(formPlacementPresentationWritesEnabled === undefined ? {} : { formPlacementPresentationWritesEnabled }),
    // Protobuf omits an empty list. The rollout flag tells us this server has the context projection.
    ...(formPlacementContextNames !== undefined || formPlacementPresentationWritesEnabled !== undefined
      ? { formPlacementContextNames: formPlacementContextNames ?? [] }
      : {}),
    ...(forms === undefined ? {} : { forms }),
    ...(definitions === undefined ? {} : { definitions }),
  };
}
