
import {
  projectSettingsGroup as projectStoredGroup,
  SettingReadError,
  SETTINGS_GROUPS,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "./_shared/site-settings-fields.js";
import { SiteAuthoringError } from "./errors.js";
import { closeFieldMatch, unknownFieldHint } from "./field-suggestions.js";
import { projectFooterSettingsForWorkspace } from "./footer-contract.js";
import { projectPulledTheme } from "./theme-projection.js";

export {
  SETTINGS_GROUPS,
  SETTINGS_TYPE_BRAND,
  SETTINGS_TYPE_SITE_HEADER,
  SETTINGS_TYPE_SITE_PUBLISHING_PREFERENCES,
  SETTINGS_TYPE_TAPROOT_STYLES,
} from "./_shared/site-settings-fields.js";

/**
 * The settings surface the authoring CLI covers.
 *
 * `GetSettings` answers with a oneof-shaped envelope: one property per group,
 * and — because proto3 omits zero values — a field the site has never set is
 * simply absent rather than present-and-default. A snapshot that inherited that
 * omission would be unreadable: an agent could not tell "unset" from "not part
 * of this group", and a later diff would churn. So the projection below
 * materializes every in-scope field at its zero value, which is exactly what
 * the server would answer with.
 *
 * Scope (TR00604's refinement):
 * - The four theme-gated groups are covered. `SETTING_TYPE_SITE_RUNTIME_PREFERENCES`
 *   is not: it is gated on `site.settings.manage` rather than theme management,
 *   promotes immediately rather than through staging, and is site administration
 *   rather than authored presentation.
 * - `lightTheme` and `darkTheme` are decoded into readable JSON objects and
 *   projected to the complete effective theme (`theme-projection.js`). Theme
 *   push validates and re-encodes them only at the wire boundary.
 * - `footerSettings` is snapshotted as its structured document. Theme push
 *   owns its context through the atomic presentation save; footer push owns
 *   its content through the optimistic-concurrency footer endpoint.
 * - `membershipsEnabled` is excluded. It appears in the publishing-preferences
 *   message but not in the group's settable field set: it is a plan-derived
 *   flag the server computes, not site configuration a workspace owns.
 *
 * The field list itself is `shared/site-settings-fields.ts`, which the app's
 * Advanced settings dialog reads too.
 */

export const CANDIDATE_SELECTABLE_SETTINGS_TYPES = Object.freeze(
  SETTINGS_GROUPS.filter((group) => group.candidateSelectable).map((group) => group.settingsType),
);

const READ_REFUSALS = Object.freeze({
  artwork: ["api.setting_contract", "Taproot returned invalid artwork."],
  theme: ["api.theme_contract", "Taproot returned a non-empty theme that could not be decoded."],
  header_height: ["api.setting_contract", "Taproot returned an invalid header height multiplier."],
});

/** Projects one `GetSettings` response the way `pull` writes it. */
export function projectSettingsGroup(group, response) {
  try {
    return projectStoredGroup(group, response, {
      projectFooter: projectFooterSettingsForWorkspace,
      completeTheme: projectPulledTheme,
    });
  } catch (error) {
    if (!(error instanceof SettingReadError)) throw error;
    const [code, message] = READ_REFUSALS[error.reason];
    throw new SiteAuthoringError(code, message, { field: error.field });
  }
}

/** Validate against the pull projection, including fields that only the server writes. */
export function requireKnownAppearanceSettings(documents) {
  const problems = [];
  let alternatives;
  for (const group of SETTINGS_GROUPS) {
    const type = group.settingsType;
    const names = group.fields.map(({ name }) => name);
    const helpTopic = type === SETTINGS_TYPE_TAPROOT_STYLES ? "appearance" : "settings";
    for (const key of Object.keys(documents[type])) {
      if (names.includes(key)) continue;
      const nearest = closeFieldMatch(key, names);
      const field = group.file.slice(0, -".json".length) + "." + key;
      if (problems.length === 0 && nearest !== undefined) alternatives = [nearest];
      problems.push({
        code: "theme.setting_unknown",
        file: "settings/" + group.file,
        field,
        message: `Unknown setting '${field}'.${unknownFieldHint(nearest, helpTopic)}`,
      });
    }
  }
  if (problems.length === 0) return;
  const first = problems[0];
  throw new SiteAuthoringError(first.code, first.message, {
    field: first.field, alternatives,
  }).withProblems(problems);
}
