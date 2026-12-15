import { SiteAuthoringError } from "./errors.js";

// A fragment survives the handoff redirects without entering the credential request.
export function reviewFragment({ themeScheme, structuredDataGraph }) {
  if (themeScheme === undefined) return "";
  if (structuredDataGraph || !["light", "dark"].includes(themeScheme)) {
    throw new SiteAuthoringError("preview.scheme_invalid",
      "Choose light or dark for a browser review. Omit --scheme with --structured-data.",
      { field: "scheme", exitCode: 2 });
  }
  return "#taproot-scheme=" + themeScheme;
}
