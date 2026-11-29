// Generated from shared/button-styles.ts by scripts/sync-field-validation.mjs. Do not edit.
/**
 * The look an author gives a hero action or a call-to-action button (TR01418). One owner for the values, their
 * defaults and the Espalier button attribute each one maps to, read by the CLI table, the renderer, the client
 * elements and the editors.
 */
export const BUTTON_STYLES = ["solid", "outline", "text"];
/** What each style looks like, for the CLI's described value lists and the editors' picker help. */
export const BUTTON_STYLE_DESCRIPTIONS = {
    solid: "A filled button, the theme's button look.",
    outline: "A transparent button with a link-colored border and label. A theme outline fill fills it and fits the resting label and border to the fill; a theme border color sets the resting border with or without a fill. Hover and focus keep the link-hover colors. It casts the theme shadow only when the theme sets --esp-button-outline-background in componentProperties; the link-hover fill an unfilled outline button shows on hover or focus does not enable it.",
    text: "A borderless, transparent button that reads as a text link.",
};
export const HERO_PRIMARY_ACTION_STYLE_DEFAULT = "solid";
export const HERO_SECONDARY_ACTION_STYLE_DEFAULT = "outline";
export const CTA_BUTTON_STYLE_DEFAULT = "solid";
export function isButtonStyle(value) {
    return BUTTON_STYLES.some(style => style === value);
}
/** The stored style, or the fallback for an absent or unknown one. */
export function resolveButtonStyle(value, fallback) {
    return isButtonStyle(value) ? value : fallback;
}
/** The Espalier `esp-button` attributes a style sets: `outline` for outline, `incognito` for text. */
export function buttonStyleAttributes(style) {
    return { outline: style === "outline", incognito: style === "text" };
}
