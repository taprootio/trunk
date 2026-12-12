import { sitePath } from "./api.js";
import { HTTP_NOT_FOUND, REFUSAL_UNCLASSIFIED } from "./constants.js";
import { SiteAuthoringError } from "./errors.js";
import { reusableDefinitionRows, reusableFormRows } from "./reusable-blocks.js";
import { declaredThemeContextNames } from "./_shared/theme-contexts.js";
import { ApiError } from "./transport.js";

const HTTP_METHOD_NOT_ALLOWED = 405;
const HTTP_NOT_IMPLEMENTED = 501;
const GRPC_UNIMPLEMENTED = 12;

function invalidCatalog() {
  return new SiteAuthoringError("api.page_block_catalog", "Taproot returned an invalid page block catalog.", { field: "forms" });
}

export async function getSitePageBlockCatalog(client, siteId) {
  let response;
  try {
    response = await client.request(sitePath(siteId, "page-block-catalog"));
  } catch (error) {
    if (error instanceof ApiError && error.fields.length === 0 && error.refusalKind() === REFUSAL_UNCLASSIFIED) {
      const bareStatus = error.grpcCode === undefined
        && [HTTP_NOT_FOUND, HTTP_METHOD_NOT_ALLOWED, HTTP_NOT_IMPLEMENTED].includes(error.httpStatus);
      if (bareStatus || (error.httpStatus === HTTP_NOT_IMPLEMENTED && error.grpcCode === GRPC_UNIMPLEMENTED)) {
        return undefined;
      }
    }
    throw error;
  }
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
