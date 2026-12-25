import { query } from "./api.js";
import { LIMITS, REFUSAL_UNCLASSIFIED } from "./constants.js";
import { SiteAuthoringError } from "./errors.js";
import { ApiError } from "./transport.js";

// The gRPC codes the transcoder carries as the `code` of the error body.
const GRPC_INVALID_ARGUMENT = 3;
const GRPC_FAILED_PRECONDITION = 9;

/** The report prints ten pages. The API gives no total, so one more says whether there are others. */
export const TOP_PAGES_SHOWN = 10;

async function readReport(client, siteId, report, period, extra = []) {
  const response = await client.request(
    `v1/analytics/sites/${encodeURIComponent(siteId)}/${report}${
      query([["rangeStart", `${period.from}T00:00:00Z`], ["rangeEnd", `${period.to}T00:00:00Z`], ...extra])
    }`,
    { maximumResponseBytes: LIMITS.analyticsReportResponseBytes },
  );
  if (response === null || typeof response !== "object" || Array.isArray(response)) {
    throw new SiteAuthoringError("api.analytics_contract", "Taproot returned an analytics report this CLI cannot read.", {
      field: report,
    });
  }
  return response;
}

/**
 * The transport keeps only its own words for a refusal that names no field. The command checked the dates before
 * this call, so each code has one cause left and can say what to do.
 */
function withOverviewWording(error) {
  if (!(error instanceof ApiError) || error.fields.length > 0 || error.refusalKind() !== REFUSAL_UNCLASSIFIED) return error;
  const refusals = {
    [GRPC_FAILED_PRECONDITION]: ["analytics.not_in_license", "This site's license does not include analytics."],
    [GRPC_INVALID_ARGUMENT]: [
      "analytics.period_not_kept",
      "This site no longer keeps the first days of that period. Choose a later start with --from and --to, or fewer days "
      + "with --last, such as --last 14.",
    ],
  };
  const refusal = refusals[error.grpcCode];
  if (refusal === undefined) return error;
  const [code, message] = refusal;
  // The JSON result carries a reason and not the message.
  return new SiteAuthoringError(code, message, { reason: message, status: error.status });
}

export async function readTrafficOverview(client, siteId, period, { includePriorPeriod = false } = {}) {
  try {
    return await readReport(client, siteId, "traffic", period, includePriorPeriod ? [["includePriorPeriod", true]] : []);
  } catch (error) {
    throw withOverviewWording(error);
  }
}

export async function readTopPages(client, siteId, period) {
  return await readReport(client, siteId, "top-content", period, [["limit", TOP_PAGES_SHOWN + 1]]);
}

export async function readSources(client, siteId, period) {
  return await readReport(client, siteId, "referrers", period);
}

export async function readCountries(client, siteId, period) {
  return await readReport(client, siteId, "geographic", period);
}

export async function readDevices(client, siteId, period) {
  return await readReport(client, siteId, "devices", period);
}
