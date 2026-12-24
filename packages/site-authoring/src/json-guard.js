import { parseJsonWithDuplicateGuard as parseGuarded } from "./_shared/json-duplicate-guard.js";
import { SiteAuthoringError } from "./errors.js";

/**
 * The duplicate-name guard shared with the app (`shared/json-duplicate-guard.ts`). Only this CLI's own refusals pass
 * through it; anything else reads as invalid JSON.
 */
export function parseJsonWithDuplicateGuard(text, options) {
  return parseGuarded(text, { ...options, isRefusal: (error) => error instanceof SiteAuthoringError });
}
