import structuredDataRules from "../_shared/structured-data-rules.json" with { type: "json" };
import { CLI_BINARY_NAME } from "../constants.js";
import { STRUCTURED_DATA_FRONT_MATTER_EXAMPLE } from "../structured-data.js";

export const STRUCTURED_DATA_REFERENCE = Object.freeze({
  title: "JSON-LD overrides",
  summary: "Add Schema.org properties to the structured data Taproot publishes.",
  usage: `${CLI_BINARY_NAME} help structured-data [--json]`,
  details: Object.freeze([
    `Markdown front matter takes one line of inline JSON, such as '${STRUCTURED_DATA_FRONT_MATTER_EXAMPLE}'.`,
    'In .pm.json, put "structuredData" at the root beside template and data for a typed page, or beside type and content for free-form. Use the page target for the primary node and place for the attached place on an article, album or place review.',
    "Saving structuredData replaces the entire saved patch. Omit the field to preserve it or use {} to clear it. When Taproot renders the graph, objects merge by property, arrays replace, and null removes a property. A page's place patch takes precedence over the site's shared place patch. Clear or replace the page's place patch when changing its attachment.",
    `The protected page keys are ${structuredDataRules.protectedPage.join(", ")}.`,
    `The protected place keys are ${structuredDataRules.protectedPlace.join(", ")}. This applies to site-place and page-place patches.`,
    `Taproot protects ${structuredDataRules.protectedNested.join(", ")} at every level. Taproot also owns @type of direct ${structuredDataRules.protectedDirectObjectTypes.join(" and ")} objects.`,
    `Use recognized Schema.org properties and supported nested types. Limit the whole patch to ${structuredDataRules.limits.maxBytes} UTF-8 bytes and each target to ${structuredDataRules.limits.maxDepth} object or array levels.`,
    "Use 'validate' to check a workspace offline, 'pages push <path> --dry-run' to check the proposed patch and attachment on the site, then 'pages push <path>' to save them. Use 'preview page <path> --structured-data' to inspect the saved page's rendered graph.",
    "Use 'places structured-data get|set|clear' for a site-place patch. The patch file is the place object itself. Use 'pages structured-data get|set|clear' for a persisted generated or integration-managed page. Those files take the page target only.",
    "Check a standalone JSON file offline with 'validate --structured-data <file> --target <site-place|page>'. Add --dry-run to set to check the live target and patch. Use clear or set with a file containing {} to clear the saved override.",
    "Legal drafts require the site's legal grant. Managed pages require the site's managed grant. Run 'login --managed-structured-data' for the selected site, then pass --managed-structured-data before the verb.",
  ]),
  example: Object.freeze({ structuredData: { page: { keywords: "Filipino food, Tacoma" }, place: { priceRange: null } } }),
});
