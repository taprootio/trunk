import { SiteAuthoringError } from "./errors.js";
import { STRUCTURED_DATA_TARGETS, parseStructuredData } from "./structured-data.js";
import { ApiError } from "./transport.js";

export const NEW_AUTHORING_PAGE = "00000000-0000-0000-0000-000000000000";

function path(siteId, target, id) {
  return `v1/sites/${encodeURIComponent(siteId)}/structured-data/${STRUCTURED_DATA_TARGETS[target]}/${encodeURIComponent(id)}`;
}

function readState(response, target) {
  if (typeof response?.patchJson !== "string" || (response.revision !== undefined && (typeof response.revision !== "string" || response.revision.length > 256))) {
    throw new SiteAuthoringError("structured_data.response_invalid", "Taproot returned an invalid structured data state.");
  }
  return { structuredData: parseStructuredData(response.patchJson, target), revision: response.revision ?? "" };
}

export async function getStructuredData(client, siteId, target, id) {
  const response = await client.request(path(siteId, target, id));
  const state = readState(response, target);
  const { effectivePlaceCategory } = response;
  return typeof effectivePlaceCategory === "string" && effectivePlaceCategory !== ""
    ? { ...state, effectivePlaceCategory }
    : state;
}

export async function checkPageStructuredDataTarget(client, siteId, id) {
  // GET uses the persisted-page rule. The current patch can be replaced even if the CLI cannot read its values.
  await client.request(path(siteId, "page", id));
}

export async function setStructuredData(client, siteId, target, id, patch, { expectedRevision, validateOnly, proposedPlaceId } = {}) {
  try {
    const response = await client.request(path(siteId, target, id), {
      method: "PUT",
      body: {
        ...(patch === undefined ? {} : { patchJson: JSON.stringify(patch) }),
        ...(expectedRevision === undefined ? {} : { expectedRevision }),
        ...(validateOnly ? { validateOnly: true } : {}),
        ...(proposedPlaceId === undefined ? {} : { proposedPlaceId }),
      },
    });
    return readState(response, target);
  } catch (error) {
    throw translateStructuredDataRefusal(error);
  }
}

export function translateStructuredDataRefusal(error) {
  if (!(error instanceof ApiError)) return error;
  const field = error.fields.find((candidate) => /^StructuredData(?:[.\w@-]|\[\d+\])*$/u.test(candidate));
  if (field === undefined) return error;
  const reason = error.descriptionFor(field);
  if (typeof reason !== "string" || !/^structured_data\.[a-z_]{1,64}$/u.test(reason)) return error;
  return new SiteAuthoringError(reason, "Taproot refused this structured data value.", {
    field: `structuredData${field.slice("StructuredData".length)}`,
    status: error.status,
  });
}
