// Generated from shared/design-resources.ts by scripts/sync-field-validation.mjs. Do not edit.
import { fontFaceRequestKey } from "@taprootio/espalier/shared/font-plan";
import { checked, fail, identifier, list, object, record, unique } from "./design-checks.js";
import { DESIGN_VERSION } from "./design-seed.js";
export const DESIGN_RESOURCE_MANIFEST = "source-manifest.json";
const FILE_FIELDS = ["file", "notice"];
const FACE_FIELDS = [...FILE_FIELDS, "family", "weight", "style"];
const FAMILY = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} -]*(?![\s\S])/u;
const WEIGHT = /^[1-9]00(?![\s\S])/u;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/iu;
function invalidSegment(segment) {
    return segment === "" || /[. ]$/u.test(segment) || WINDOWS_DEVICE.test(segment.split(".")[0].trimEnd());
}
function relativeFile(value, field) {
    if (typeof value !== "string" || /[\\:<>"|?*\p{Cc}]/u.test(value) || value.split("/").some(invalidSegment)) {
        fail(field, "Use a relative file path beneath the catalogue directory.");
    }
}
function checkFiles(data, field) {
    relativeFile(data.file, `${field}.file`);
    if (data.notice !== null)
        relativeFile(data.notice, `${field}.notice`);
}
function checkFont(data, field, seen) {
    const font = object(data, field, FACE_FIELDS);
    if (typeof font.family !== "string" || !FAMILY.test(font.family) || font.family.trim() !== font.family) {
        fail(`${field}.family`, "Use one unquoted family name without a fallback.");
    }
    if (typeof font.weight !== "string" || !WEIGHT.test(font.weight)) {
        fail(`${field}.weight`, "Use a font weight string from 100 to 900 in steps of 100.");
    }
    if (font.style !== "normal" && font.style !== "italic")
        fail(`${field}.style`, "Use normal or italic.");
    checkFiles(font, field);
    unique(seen, fontFaceRequestKey(font.family, Number(font.weight), font.style), field);
}
function checkRasters(value) {
    for (const [key, value_] of Object.entries(record(value, "rasters"))) {
        identifier(key, "rasters");
        const field = `rasters.${key}`;
        checkFiles(object(value_, field, FILE_FIELDS), field);
    }
}
export function readDesignResources(value) {
    // The source catalogue also carries demo content and rights. Only packaging reads those.
    const result = checked(value, () => {
        const manifest = object(value, "", ["version", "rasters", "fonts"], [
            "photos", "rights", "publication", "slots", "fixtures",
        ]);
        if (manifest.version !== DESIGN_VERSION) {
            fail("version", "Unsupported design resource manifest version.", "version");
        }
        checkRasters(manifest.rasters);
        const seen = new Set();
        list(manifest.fonts, "fonts", 0).forEach((font, index) => checkFont(font, `fonts[${index}]`, seen));
    });
    if (!result.ok)
        return result;
    const { version, rasters, fonts } = result.value;
    return { ok: true, value: { version, rasters, fonts } };
}
