import { readFileSync } from "node:fs";

let tokenManifest;
let settableComponentProperties;

export function getEspalierTokenManifest() {
  if (tokenManifest === undefined) {
    const manifestUrl = new URL(import.meta.resolve("@taprootio/espalier/espalier.token-manifest.json"));
    tokenManifest = JSON.parse(readFileSync(manifestUrl, "utf8"));
  }
  return tokenManifest;
}

export function getSettableComponentProperties() {
  if (settableComponentProperties === undefined) {
    settableComponentProperties = Object.freeze(getEspalierTokenManifest().tokens.filter((entry) => entry.settable === true));
  }
  return settableComponentProperties;
}

export const BADGE_FOCUS_RING = "--esp-badge-link-focus-ring-color";

export function supportsBadgeFocusRing() {
  return getSettableComponentProperties().some(({ name }) => name === BADGE_FOCUS_RING);
}

/**
 * An Espalier module that sits beside the exported theme module but is not
 * exported itself (the fit report, the color engine). Its package root
 * re-exports every component module, which registers custom elements as it
 * loads, so these are loaded from beside the theme module instead, sharing its
 * instance. The exact Espalier pin and this package's tests catch a release
 * that moves them.
 */
export function loadEspalierShared(file) {
  return import(new URL(`./${file}`, import.meta.resolve("@taprootio/espalier/shared/theme")).href);
}
