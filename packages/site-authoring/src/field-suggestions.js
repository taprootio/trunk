// The matching rule is shared, so the app's theme checks suggest the same names.
export { closeFieldMatch } from "./_shared/theme-checks.js";

export function unknownFieldHint(nearest, helpTopic = "theme") {
  return nearest === undefined
    ? ` See 'taproot-site help ${helpTopic}' for the supported fields.`
    : ` Did you mean '${nearest}'?`;
}
