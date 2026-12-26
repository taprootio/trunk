import { randomUUID } from "node:crypto";

import { confirmImageUpload, IMAGE_OWNERSHIP_SCOPE_SITE, normalizeImage, requestImageUpload } from "./api.js";
import { SiteAuthoringError } from "./errors.js";
import { contentHash, inspectImageBytes } from "./image-metadata.js";

/** Checks the upload the API offered for one file, an image or a video. */
export function requireUploadCapability(response, fileName) {
  if (
    typeof response.presignedUrl !== "string"
    || response.presignedUrl === ""
    || typeof response.uploadId !== "string"
    || response.uploadId === ""
  ) {
    throw new SiteAuthoringError(
      "media.upload_capability_invalid",
      `Taproot did not return a usable upload capability for '${fileName}'.`,
      { field: fileName },
    );
  }
  return { url: response.presignedUrl, requiredHeaders: response.requiredHeaders };
}

/**
 * Uploads one image into the site's library and returns its record. It does not wait for processing. The API answers
 * with the image it already has when the same bytes were uploaded before: at the request, or at the confirm when
 * another upload of them finished in between. A new image takes its upload's id, so another id means the second case.
 */
export async function uploadImage(client, siteId, { bytes, fileName, label, onProgress }) {
  const { contentType, width, height } = inspectImageBytes(bytes, label);
  const hash = contentHash(bytes);
  const facts = { contentType, width, height, contentHash: hash };
  onProgress(`Requesting an upload for '${label}' (${contentType}, ${width}x${height}).`);
  const response = await requestImageUpload(client, {
    fileName,
    contentType,
    fileSize: bytes.byteLength,
    contentHash: hash,
    operationKey: randomUUID(),
    width,
    height,
    ownershipScope: IMAGE_OWNERSHIP_SCOPE_SITE,
    siteId,
  });
  if (response.isDuplicate === true) {
    onProgress(`'${label}' matched an existing image by content hash; skipping the upload.`);
    return { image: normalizeImage(response.image), deduplicated: true, ...facts };
  }
  await client.upload(requireUploadCapability(response, label), bytes);
  const image = normalizeImage((await confirmImageUpload(client, response.uploadId)).image);
  onProgress(`Uploaded and confirmed '${label}'.`);
  return { image, deduplicated: image.imageId !== response.uploadId, ...facts };
}
