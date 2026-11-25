import { isGonePage } from "./api.js";
import { boundedByBytes } from "./session.js";

const DESTINATION_SETTINGS = ["tagDestinations", "recipeMetadataDestinations"];

export function tagDestinationEntries(preferences) {
  return DESTINATION_SETTINGS.flatMap((setting) =>
    Object.entries(preferences?.[setting] ?? {})
      .filter(([, resourceId]) => typeof resourceId === "string" && resourceId !== "")
      .map(([name, resourceId]) => ({ setting, name, resourceId })),
  );
}

export function missingTagDestinations(preferences, manifest) {
  if (manifest === undefined || manifest.pagesTruncated === true) return [];
  const knownPages = new Set(manifest.pages.filter((page) => page && !isGonePage(page)).map((page) => page.resourceId));
  return tagDestinationEntries(preferences).filter(({ resourceId }) => !knownPages.has(resourceId));
}

export function reportTagDestinationWarnings(items, onProgress, deletingPath) {
  if (items.length === 0) return undefined;
  const report = { count: items.length, ...boundedByBytes(items, 8 * 1024) };
  const location = deletingPath === undefined
    ? "has a destination page absent from this workspace"
    : "points to '" + deletingPath + "'";
  for (const { setting, name } of report.items) {
    onProgress(
      "Warning: " + setting + " entry " + JSON.stringify(name) + " " + location
        + ". Badges render as plain text when the destination is unavailable. Update the destination in "
        + "settings/site-publishing-preferences.json and run 'taproot-site theme push'.",
    );
  }
  if (report.truncated === true) onProgress("Additional tag destination warnings: " + (report.count - report.items.length) + ".");
  return report;
}
