// Generated from shared/compact-panel.ts by scripts/sync-field-validation.mjs. Do not edit.
import limits from "./form-placement-presentation.json" with { type: "json" };
export const COMPACT_PANEL_MAX = "768px";
export const COMPACT_PANEL_BORDER_MAX = limits.compactPanelBorderMax;
function isBorderWidth(value) {
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= COMPACT_PANEL_BORDER_MAX;
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function isCompactPanelPlacement(value) {
    return isRecord(value)
        && Object.keys(value).every(key => key === "edgeToEdge" || key === "borderWidth")
        && (value.edgeToEdge === undefined || typeof value.edgeToEdge === "boolean")
        && (value.borderWidth === undefined || isBorderWidth(value.borderWidth));
}
export function compactPanelPaint(value) {
    const attributes = {};
    const styles = [];
    if (isCompactPanelPlacement(value)) {
        if (value.edgeToEdge)
            attributes["data-compact-panel-edge"] = "";
        if (value.borderWidth !== undefined) {
            attributes["data-compact-panel-border"] = "";
            styles.push(`--taproot-compact-panel-border: ${value.borderWidth}px`);
        }
    }
    if (Object.keys(attributes).length > 0)
        attributes.class = "taproot-panel-appearance";
    return { attributes, styles };
}
