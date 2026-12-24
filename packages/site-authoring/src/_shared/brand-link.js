// Generated from shared/brand-link.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * What the header or footer brand link shows (TR01580). A logo stands alone and uses the brand text
 * as its alternative text. Without a logo the brand text shows. With neither, there is no link.
 * Espalier names a logo without alternative text "Site logo".
 */
export function resolveBrandLink(brandText, hasLogo) {
    // Spaces alone paint nothing. A nonbreaking space does, so it counts as text.
    const name = brandText && /[^ \t\r\n\f]/u.test(brandText) ? brandText : "";
    return hasLogo ? { text: "", logoAlt: name } : { text: name, logoAlt: "" };
}
