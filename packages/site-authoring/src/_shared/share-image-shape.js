// Generated from shared/share-image-shape.ts by scripts/sync-field-validation.mjs. Do not edit.
import imagePolicy from "./image-processing.json" with { type: "json" };
/** The site check that warns about a share image which a link preview would crop or scale up (TR01666). */
export const RULE_SHARE_IMAGE_SHAPE = "seo.share_image_shape";
/** What is wrong with the image's size, or undefined when nothing is or the size is not known. */
export function shareImageShapeProblem(width, height) {
    if (!width || !height)
        return undefined;
    const { minWidth, minHeight, minAspectRatio, maxAspectRatio } = imagePolicy.shareImage;
    if (width < minWidth || height < minHeight)
        return "small";
    const ratio = width / height;
    return ratio < minAspectRatio || ratio > maxAspectRatio ? "shape" : undefined;
}
/** The smallest recommended size, for the words of a warning. */
export const SHARE_IMAGE_MINIMUM = Object.freeze({
    width: imagePolicy.shareImage.minWidth,
    height: imagePolicy.shareImage.minHeight,
});
