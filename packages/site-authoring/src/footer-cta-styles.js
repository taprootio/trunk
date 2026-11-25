// Generated from shared/footer-cta-styles.ts by scripts/sync-field-validation.mjs. Do not edit.
export const FOOTER_CTA_STYLES = ["link", "bold-link", "button"];
export const DEFAULT_FOOTER_CTA_STYLE = FOOTER_CTA_STYLES[0];
export function resolveFooterCtaStyle(value) {
    return FOOTER_CTA_STYLES.find(option => option === value) ?? DEFAULT_FOOTER_CTA_STYLE;
}
