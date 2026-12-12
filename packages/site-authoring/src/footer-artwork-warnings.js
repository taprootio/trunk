import { parseFooterArtwork } from "./_shared/footer-artwork.js";

// footerArtwork draws only above an enabled footer, so layers beside a disabled one are a note, never a refusal (TR01481).

/** True when layers are configured and the footer they sit above is off. A missing footer document is not judged. */
export function inertFooterArtwork(footerArtwork, footerSettings) {
  if (footerSettings === null || typeof footerSettings !== "object" || Array.isArray(footerSettings)) return false;
  const parsed = parseFooterArtwork(footerArtwork);
  return parsed.ok && parsed.layers.length > 0 && footerSettings.enabled !== true;
}

/** A non-blocking note; the save still goes ahead. */
export function reportInertFooterArtwork(footerArtwork, footerSettings, onProgress) {
  if (!inertFooterArtwork(footerArtwork, footerSettings)) return false;
  onProgress(
    "Warning (appearance.footer_artwork_inert): footerArtwork does nothing while the footer is off "
      + "(footerSettings.enabled in settings/site-publishing-preferences.json).",
  );
  return true;
}

/** The layers the site will hold after a push: a workspace without the key keeps the site's, and `[]` clears them. */
export function effectiveFooterArtwork(style, current) {
  return Object.hasOwn(style ?? {}, "footerArtwork") ? style.footerArtwork : current?.styleSettings?.footerArtwork;
}
