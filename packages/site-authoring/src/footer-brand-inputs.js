import { encodeTheme } from "@taprootio/espalier/shared/theme";

import { APPEARANCE_FILES } from "./appearance-contract.js";
import { normalizeContentInset } from "./_shared/content-inset.js";
import { resolveFooterLogoPairs } from "./_shared/footer-branding.js";
import { buildFooterFitInput, footerLogoAspectRatio } from "./_shared/footer-fit.js";
import { logoInputsFromSettings } from "./logo-inputs.js";
import { SETTINGS_TYPE_SITE_HEADER, SETTINGS_TYPE_TAPROOT_STYLES } from "./settings-catalog.js";
import { MEDIA_MANIFEST_FILE_NAME, readWorkspaceJson, WORKSPACE_LIMITS } from "./workspace.js";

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
  const [header, styles, media] = await readFooterAppearance(workspaceDir);
  return footerBrandInputsFromSettings(header, styles, media, footerSettings);
}

export async function readFooterFitInput(workspaceDir, footerSettings) {
  const [header, styles, media] = await readFooterAppearance(workspaceDir);
  return footerFitInputFromSettings(header, styles, media, footerSettings);
}

async function readFooterAppearance(workspaceDir) {
  return Promise.all([
    optionalSettings(workspaceDir, SETTINGS_TYPE_SITE_HEADER),
    optionalSettings(workspaceDir, SETTINGS_TYPE_TAPROOT_STYLES),
    readWorkspaceJson(workspaceDir, MEDIA_MANIFEST_FILE_NAME, WORKSPACE_LIMITS.manifestBytes).then(value => value?.media ?? {}).catch(() => ({})),
  ]);
}

export function footerFitInputFromSettings(header, styles, media, footerSettings) {
  const light = styles?.lightTheme;
  const lightTheme = light && typeof light === "object" ? encodeTheme(light) : "";
  return buildFooterFitInput(footerSettings, footerBrandInputsFromSettings(header, styles, media, footerSettings),
    undefined, { contentInset: normalizeContentInset(styles?.contentInset), lightTheme });
}

export function footerBrandInputsFromSettings(header, styles, media, footerSettings) {
  const pair = resolveFooterLogoPairs({ ...logoInputsFromSettings(styles, footerSettings, media), logoVariant: footerSettings?.logoVariant });
  const visible = [pair.light, pair.dark].filter(value => value.url !== "");
  const ratios = visible.map(value => Number(value.aspectRatio));
  const knownRatios = visible.length > 0 && ratios.every(value => Number.isFinite(value) && value > 0);
  return {
    brandText: typeof header?.brandText === "string" ? header.brandText : "",
    hasLogo: visible.length > 0,
    ...(knownRatios ? { logoAspectRatio: footerLogoAspectRatio(ratios) } : {}),
  };
}
