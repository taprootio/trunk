// `social status|submit|update|list|show|cancel` (TR01631). The API owns every rule. A manager approves each post in the app.
import { randomUUID } from "node:crypto";

import { IMAGE_PROCESSING_STATE_COMPLETE, withRefusalGuidance } from "../api.js";
import {
  CLI_BINARY_NAME,
  VERB_SOCIAL_CANCEL,
  VERB_SOCIAL_LIST,
  VERB_SOCIAL_SHOW,
  VERB_SOCIAL_STATUS,
  VERB_SOCIAL_SUBMIT,
  VERB_SOCIAL_UPDATE,
} from "../constants.js";
import { asSiteAuthoringError, outcomeUnknown, SiteAuthoringError } from "../errors.js";
import { inspectImageBytes } from "../image-metadata.js";
import { uploadImage } from "../image-upload.js";
import { readImageFile, readTextFile } from "../option-files.js";
import { readFittingPage } from "../output.js";
import { openSession, successResult, warnIfExternalWritesPaused } from "../session.js";
import {
  cancelSocialPost,
  getSocialConnections,
  getSocialPost,
  listSocialPosts,
  submitSocialPost,
  updateSocialPost,
} from "../social-posts-api.js";
import { SOCIAL_POST_REFUSALS, SOCIAL_POST_STATES } from "../social-posts.js";
import { DEFAULT_POST_PAGE_SIZE } from "../social-task-options.js";
import { waitForProcessing } from "./media-upload.js";

/** The connections read refuses a site without social posts and names no field, so the next step is added here. */
async function readConnections(client, siteId) {
  try {
    return await getSocialConnections(client, siteId);
  } catch (error) {
    if (error?.status === "grpc:9" && error.field === undefined) error.nextStep ??= SOCIAL_POST_REFUSALS.SOCIAL_POST_NOT_SUPPORTED;
    throw error;
  }
}

export async function socialStatus(invocation) {
  const { client, siteId, onProgress } = await openSession(invocation);
  const connections = await withRefusalGuidance(onProgress, VERB_SOCIAL_STATUS, () => readConnections(client, siteId));
  for (const { network, configured, state, paused } of connections) {
    onProgress(`${network}: ${configured ? "switched on" : "not switched on"}, ${state}${paused ? ", paused" : ""}.`);
  }
  return successResult(VERB_SOCIAL_STATUS, siteId, { connections });
}

/** The shared check also names the videos that `media upload` takes. A post takes only an image. */
function checkImage(bytes, file, field) {
  try {
    inspectImageBytes(bytes, file);
  } catch (error) {
    if (error.code !== "media.unsupported_format") throw error;
    throw new SiteAuthoringError(error.code, `'${file}' is not a PNG, JPEG, GIF or WebP image. A post cannot have a video.`, {
      field,
    });
  }
}

async function readImage(cwd, file, option) {
  if (file === undefined) return undefined;
  const image = await readImageFile(cwd, file, option);
  checkImage(image.bytes, file, option.slice(2));
  return image;
}

/** Everything the command reads from this computer, before it opens a session. */
async function readPost({ cwd, text, textFile, imageFile, linkImageFile }) {
  const image = await readImage(cwd, imageFile, "--image");
  const linkImage = await readImage(cwd, linkImageFile, "--link-image");
  return { text: textFile === undefined ? text : await readTextFile(cwd, "--text-file", textFile), image, linkImage };
}

/** The images that the command names, and how each one enters the request: by its id, or in a dry run by a flag. */
function uploadsOf({ imageFile, linkImageFile }, { image, linkImage }) {
  return [
    {
      image,
      label: imageFile,
      field: "image",
      add: (body, imageId) => ({ ...body, imageId }),
      flag: (body) => ({ ...body, imageNotUploaded: true }),
    },
    {
      image: linkImage,
      label: linkImageFile,
      field: "link-image",
      add: (body, imageId) => ({ ...body, link: { ...body.link, imageId } }),
      flag: (body) => ({ ...body, link: { ...body.link, imageNotUploaded: true } }),
    },
  ].filter((upload) => upload.image !== undefined);
}

/** Uploads the image, waits for it, and hands its id on. A new image is named in the error when a later step fails. */
async function withUploadedImage({ client, siteId, now, onProgress }, { image, label, field }, submit) {
  const { image: { imageId }, deduplicated } = await uploadImage(client, siteId, { ...image, label, onProgress });
  try {
    const observed = await waitForProcessing(client, siteId, [imageId], { onProgress, now, byId: true });
    const state = observed.get(imageId)?.processingState;
    if (state !== IMAGE_PROCESSING_STATE_COMPLETE) {
      throw new SiteAuthoringError("media.processing_failed", `Taproot could not process '${label}'. Use another image.`, {
        field,
        status: state,
      });
    }
    return await submit(imageId);
  } catch (unknownError) {
    const error = asSiteAuthoringError(unknownError);
    // A later upload may have named its own image already.
    throw deduplicated ? error : error.withCompletedWrites([...(error.completedWrites ?? []), `image:${imageId}:uploaded`]);
  }
}

/** The refusals that would leave an uploaded image with no post to hold it (TR01667). */
const REFUSED_BEFORE_UPLOAD = new Set(["SOCIAL_POST_LINK_WITH_IMAGE", "SOCIAL_POST_LINK_NOT_SUPPORTED"]);

/**
 * Asks the API, as a dry run, before anything is uploaded. Any other refusal is left to the real call, which also knows
 * a change that was already stored. With no answer at all, nothing was uploaded or stored, so it is not a lost write.
 */
async function checkLinkFits(dryRun) {
  try {
    await dryRun();
  } catch (error) {
    if (error.code === "transport.mutation_ambiguous") {
      throw new SiteAuthoringError("transport.network", "The check before the upload got no answer. Nothing was uploaded or stored.");
    }
    if (REFUSED_BEFORE_UPLOAD.has(error.field) || /^(?:transport\.|site\.cancelled$)/u.test(error.code)) throw error;
  }
}

/** Makes a write with its images. A dry run only flags them. A real write uploads each one first. */
async function writeWithImages(session, { uploads, body, dryRun, linked }, write) {
  const flagged = () => uploads.reduce((next, upload) => upload.flag(next), body);
  if (dryRun) return write(flagged());
  if (linked && uploads.length > 0) await checkLinkFits(() => write({ ...flagged(), dryRun: true }));
  const uploadFrom = (index, next) =>
    index === uploads.length
      ? write(next)
      : withUploadedImage(session, uploads[index], (imageId) => uploadFrom(index + 1, uploads[index].add(next, imageId)));
  return uploadFrom(0, body);
}

/** Makes a write. When its answer is lost, the error says what may be stored and what to do. */
async function sendWrite(write, { dryRun }, recovery, nextStep) {
  try {
    return await write();
  } catch (error) {
    if (dryRun !== true && error instanceof SiteAuthoringError && outcomeUnknown(error)) error.withRecovery(recovery, nextStep);
    throw error;
  }
}

const defined = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

const send = (client, siteId, body) =>
  sendWrite(
    () => submitSocialPost(client, siteId, body),
    body,
    defined({ postId: body.postId, linkImageId: body.link?.imageId }),
    `The post may be stored. Run '${CLI_BINARY_NAME} social show ${body.postId}'. If it is not found, run the same `
      + `command again with --id ${body.postId}.`,
  );

/** Which value of the stored post to compare with the id of each image that was sent. */
const imageComparisons = ({ imageId, link }) =>
  (imageId === undefined ? "" : "For the image, compare its imageId with error.recovery.imageId. ")
  + (link?.imageId === undefined ? "" : "For the link's image, compare link.imageId with error.recovery.linkImageId. ");

/** Without a version, a repeat could undo what another person changed meanwhile (TR01659). */
function lostChange(postId, body) {
  if (body.expectedVersion !== undefined) return "The change may be stored. Run the same command again, with the same --expected-version.";
  return `The change may be stored. Run '${CLI_BINARY_NAME} social show ${postId}' first. If the post has your values, the change is done. `
    + imageComparisons(body)
    + "If a value differs, do not simply repeat the command, because your change may have been stored and then changed again by "
    + "another person. Read each value that differs, decide which one is right, and only then run the command, with the version from "
    + "'social show' as --expected-version.";
}

const sendChange = (client, siteId, postId, body) =>
  sendWrite(
    () => updateSocialPost(client, siteId, postId, body),
    body,
    defined({ postId, imageId: body.imageId, linkImageId: body.link?.imageId }),
    lostChange(postId, body),
  );

/** The fields of a request and the option that names each one. Only the options that were given are sent. */
const LINK_FIELDS = [["url", "link"], ["title", "linkTitle"], ["description", "linkDescription"], ["imageAltText", "linkImageAlt"]];
const CHANGE_FIELDS = [
  ["localTime", "at"], ["timeZone", "timeZone"], ["altText", "imageAlt"], ["removeImage", "removeImage"], ["removeLink", "removeLink"],
  ["expectedVersion", "expectedVersion"],
];
const named = (values, fields) => defined(Object.fromEntries(fields.map(([field, option]) => [field, values[option]])));

/** The link of a request, when an option names something of it. An image file alone needs the object for its id. */
function linkBody(values) {
  const link = { ...named(values, LINK_FIELDS), ...(values.removeLinkImage ? { removeImage: true } : {}) };
  return Object.keys(link).length === 0 && values.linkImageFile === undefined ? {} : { link };
}

const postBody = (invocation, text) => {
  const { network, at, timeZone, imageAlt, dryRun, createId } = invocation;
  return {
    postId: createId ?? randomUUID(),
    network,
    text,
    localTime: at,
    ...(timeZone === undefined ? {} : { timeZone }),
    ...(imageAlt === undefined ? {} : { altText: imageAlt }),
    ...linkBody(invocation),
    ...(dryRun ? { dryRun: true } : {}),
  };
};

/** The API cannot check an image that was not uploaded. */
const unchecked = (dryRun, uploads) => dryRun && uploads.length > 0 ? { imageChecked: false } : {};

export async function socialSubmit(invocation) {
  const { link, dryRun } = invocation;
  const read = await readPost(invocation);
  const session = await openSession(invocation);
  if (!dryRun) warnIfExternalWritesPaused(session, VERB_SOCIAL_SUBMIT);
  const { client, siteId, onProgress } = session;
  const uploads = uploadsOf(invocation, read);
  const request = { uploads, body: postBody(invocation, read.text), dryRun, linked: link !== undefined };
  const { post, warnings } = await withRefusalGuidance(onProgress, VERB_SOCIAL_SUBMIT, () =>
    writeWithImages(session, request, (body) => send(client, siteId, body)));
  onProgress(`${dryRun ? "Checked, and stored nothing" : "Submitted"}: ${post.localTime} ${post.timeZone}, which is ${post.sendAt}.`);
  for (const warning of warnings) onProgress(`warning [${warning.code}] ${warning.message}`);
  return successResult(VERB_SOCIAL_SUBMIT, siteId, {
    ...(dryRun ? { dryRun: true } : {}),
    ...unchecked(dryRun, uploads),
    post,
    warnings,
  });
}

const changeBody = (invocation, text) => ({
  ...(text === undefined ? {} : { text }),
  ...named(invocation, CHANGE_FIELDS),
  ...linkBody(invocation),
  ...(invocation.dryRun ? { dryRun: true } : {}),
});

const listed = (parts) => parts.map((part) => `the ${part}`).join(", ").replace(/, ([^,]*)$/u, " and $1");

/** The result in words. A dry run never says that something changed. */
function changeWords({ post, changed, removesApproval }, dryRun) {
  if (dryRun) {
    const would = changed.length === 0 ? "Nothing would change." : `Would change ${listed(changed)}.`;
    return `${would} Nothing was stored.${removesApproval ? " A manager would have to approve it again." : ""}`;
  }
  if (changed.length === 0) {
    return `Nothing changed. ${post.state === "approved" ? "The post is still approved" : SOCIAL_POST_STATES[post.state] ?? post.state}.`;
  }
  return `Changed ${listed(changed)}. A manager must approve the post${removesApproval ? " again" : ""} before its time, ${post.sendAt}.`;
}

/** Changes a post that was submitted (TR01659). */
export async function socialUpdate(invocation) {
  const { postId, dryRun } = invocation;
  const read = await readPost(invocation);
  const session = await openSession(invocation);
  if (!dryRun) warnIfExternalWritesPaused(session, VERB_SOCIAL_UPDATE);
  const { client, siteId, onProgress } = session;
  const uploads = uploadsOf(invocation, read);
  // The stored post may have a link already, so every upload is checked first.
  const request = { uploads, body: changeBody(invocation, read.text), dryRun, linked: true };
  const update = await withRefusalGuidance(onProgress, VERB_SOCIAL_UPDATE, () =>
    writeWithImages(session, request, (body) => sendChange(client, siteId, postId, body)));
  onProgress(changeWords(update, dryRun));
  for (const warning of update.warnings) onProgress(`warning [${warning.code}] ${warning.message}`);
  return successResult(VERB_SOCIAL_UPDATE, siteId, {
    ...(dryRun ? { dryRun: true } : {}),
    ...unchecked(dryRun, uploads),
    ...update,
  });
}

export async function socialList(invocation) {
  const { state, pageSize = DEFAULT_POST_PAGE_SIZE, pageToken } = invocation;
  const { client, siteId, onProgress } = await openSession(invocation);
  return await withRefusalGuidance(onProgress, VERB_SOCIAL_LIST, () =>
    readFittingPage(async () =>
      successResult(VERB_SOCIAL_LIST, siteId, { posts: await listSocialPosts(client, siteId, { state, pageSize, pageToken }) })));
}

export async function socialShow(invocation) {
  const { client, siteId, onProgress } = await openSession(invocation);
  const post = await withRefusalGuidance(onProgress, VERB_SOCIAL_SHOW, () => getSocialPost(client, siteId, invocation.postId));
  return successResult(VERB_SOCIAL_SHOW, siteId, { post });
}

export async function socialCancel(invocation) {
  const session = await openSession(invocation);
  warnIfExternalWritesPaused(session, VERB_SOCIAL_CANCEL);
  const { client, siteId, onProgress } = session;
  const post = await withRefusalGuidance(onProgress, VERB_SOCIAL_CANCEL, () => cancelSocialPost(client, siteId, invocation.postId));
  return successResult(VERB_SOCIAL_CANCEL, siteId, { post });
}
