import { encodeTheme } from "@taprootio/espalier/shared/theme";

import { APPEARANCE_FILES } from "./appearance-contract.js";
import { normalizeContentInset } from "./_shared/content-inset.js";
import { resolveFooterLogoPairs } from "./_shared/footer-branding.js";
import { buildFooterFitInput } from "./_shared/footer-fit.js";
import { logoInputsFromSettings } from "./logo-inputs.js";
import { SETTINGS_TYPE_SITE_HEADER, SETTINGS_TYPE_TAPROOT_STYLES } from "./settings-catalog.js";
import { readWorkspaceJson, WORKSPACE_LIMITS } from "./workspace.js";

async function optionalSettings(workspaceDir, settingsType) {
  try {
    const document = await readWorkspaceJson(workspaceDir, APPEARANCE_FILES[settingsType], WORKSPACE_LIMITS.settingsBytes);
    return document?.settings;
  } catch {
    return undefined;
  }
}

/** Optional files are independent: losing the header must not discard a known logo, or the reverse. */
export async function readFooterBrandInputs(workspaceDir, footerSettings) {
  const [header, styles] = await readFooterAppearance(workspaceDir);
  return footerBrandInputsFromSettings(header, styles, footerSettings);
}

export async function readFooterFitInput(workspaceDir, footerSettings) {
  const [header, styles] = await readFooterAppearance(workspaceDir);
  return footerFitInputFromSettings(header, styles, footerSettings);
}

async function readFooterAppearance(workspaceDir) {
  return Promise.all([
    optionalSettings(workspaceDir, SETTINGS_TYPE_SITE_HEADER),
    optionalSettings(workspaceDir, SETTINGS_TYPE_TAPROOT_STYLES),
  ]);
}

export function footerFitInputFromSettings(header, styles, footerSettings) {
  const light = styles?.lightTheme;
  const lightTheme = light && typeof light === "object" ? encodeTheme(light) : "";
  return buildFooterFitInput(footerSettings, footerBrandInputsFromSettings(header, styles, footerSettings),
    undefined, { contentInset: normalizeContentInset(styles?.contentInset), lightTheme });
}

export function footerBrandInputsFromSettings(header, styles, footerSettings) {
  const pair = resolveFooterLogoPairs({ ...logoInputsFromSettings(styles, footerSettings), logoVariant: footerSettings?.logoVariant });
  return {
    brandText: typeof header?.brandText === "string" ? header.brandText : "",
    hasLogo: Boolean(pair.light.url || pair.dark.url),
  };
}
