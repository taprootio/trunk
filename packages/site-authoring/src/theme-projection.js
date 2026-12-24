import { missingThemeFields, projectPulledTheme as projectStoredTheme } from "./_shared/theme-checks.js";
import { SiteAuthoringError } from "./errors.js";

export { effectiveThemeBase } from "./_shared/theme-checks.js";

/** The shared projection (`shared/theme-checks.ts`), refused when it still lacks a required field. */
export function projectPulledTheme(stored, scheme) {
  const projected = projectStoredTheme(stored, scheme);
  requireProjectedThemeComplete(projected, scheme);
  return projected;
}

/**
 * The refusal for a projection that still lacks required fields. Reachable
 * only when Espalier's defaults and the server response together omit a key
 * this CLI requires — a contract drift between releases, never a stale
 * workspace — so the remedy is a report, not another pull. Exported so the
 * refusal itself is testable without an incomplete default to hand.
 */
export function requireProjectedThemeComplete(projected, scheme) {
  const missing = missingThemeFields(projected, scheme);
  if (missing.length === 0) return;
  throw new SiteAuthoringError(
    "theme.projection_incomplete",
    "Taproot's settings response and the Espalier defaults this CLI ships still omit required theme fields. "
      + "This is a contract problem between the server projection and this CLI release, not a stale workspace: "
      + "repeating taproot-site pull cannot supply them. Report the listed paths with the CLI and server versions.",
    { field: missing[0], alternatives: missing },
  );
}
