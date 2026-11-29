import { getSiteImageDescription, updateSiteImageDescription } from "./api.js";
import { SiteAuthoringError } from "./errors.js";

export function imageDescriptionExistsError(status) {
  return new SiteAuthoringError("media.image_description_exists", "This image already has a default description; nothing changed.", {
    field: "onlyIfMissing",
    ...(status === undefined ? {} : { status }),
  });
}

/**
 * The one description write (TR01417). A caller that already read the image passes its revision. Without
 * one, the current image is read first: `onlyIfMissing` then refuses text that is already there before any
 * write, and the write carries the revision just read, so a change in between is still refused by the server.
 */
export async function writeImageDescription(client, siteId, imageId, { defaultDescription, onlyIfMissing, expectedRevision }) {
  let revision = expectedRevision;
  if (revision === undefined) {
    const current = await getSiteImageDescription(client, siteId, imageId);
    if (onlyIfMissing && typeof current.defaultDescription === "string" && current.defaultDescription.trim() !== "") {
      throw imageDescriptionExistsError();
    }
    revision = current.descriptionRevision;
  }
  return await updateSiteImageDescription(client, siteId, imageId, { defaultDescription, expectedRevision: revision, onlyIfMissing });
}
