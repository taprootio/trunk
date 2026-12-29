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
function checkImage(bytes, file) {
  try {
    inspectImageBytes(bytes, file);
  } catch (error) {
    if (error.code !== "media.unsupported_format") throw error;
    throw new SiteAuthoringError(error.code, `'${file}' is not a PNG, JPEG, GIF or WebP image. A post cannot have a video.`, {
      field: "image",
    });
  }
}

/** Everything the command reads from this computer, before it opens a session. */
async function readPost({ cwd, text, textFile, imageFile }) {
  const image = imageFile === undefined ? undefined : await readImageFile(cwd, imageFile);
  if (image !== undefined) checkImage(image.bytes, imageFile);
  return { text: textFile === undefined ? text : await readTextFile(cwd, "--text-file", textFile), image };
}

/** Uploads the image, waits for it, and hands its id on. A new image is named in the error when a later step fails. */
async function withUploadedImage({ client, siteId, now, onProgress }, image, label, submit) {
  const { image: { imageId }, deduplicated } = await uploadImage(client, siteId, { ...image, label, onProgress });
  try {
    const observed = await waitForProcessing(client, siteId, [imageId], { onProgress, now, byId: true });
    const state = observed.get(imageId)?.processingState;
    if (state !== IMAGE_PROCESSING_STATE_COMPLETE) {
      throw new SiteAuthoringError("media.processing_failed", `Taproot could not process '${label}'. Use another image.`, {
        field: "image",
        status: state,
      });
    }
    return await submit(imageId);
  } catch (unknownError) {
    const error = asSiteAuthoringError(unknownError);
    throw deduplicated ? error : error.withCompletedWrites([`image:${imageId}:uploaded`]);
  }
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

const send = (client, siteId, body) =>
  sendWrite(
    () => submitSocialPost(client, siteId, body),
    body,
    { postId: body.postId },
    `The post may be stored. Run '${CLI_BINARY_NAME} social show ${body.postId}'. If it is not found, run the same `
      + `command again with --id ${body.postId}.`,
  );

/** Without a version, a repeat could undo what another person changed meanwhile (TR01659). */
function lostChange(postId, { expectedVersion, imageId }) {
  if (expectedVersion !== undefined) return "The change may be stored. Run the same command again, with the same --expected-version.";
  return `The change may be stored. Run '${CLI_BINARY_NAME} social show ${postId}' first. If the post has your values, the change is done. `
    + (imageId === undefined ? "" : "For the image, compare its imageId with error.recovery.imageId. ")
    + "If a value differs, do not simply repeat the command, because your change may have been stored and then changed again by "
    + "another person. Read each value that differs, decide which one is right, and only then run the command, with the version from "
    + "'social show' as --expected-version.";
}

const sendChange = (client, siteId, postId, body) =>
  sendWrite(
    () => updateSocialPost(client, siteId, postId, body),
    body,
    { postId, ...(body.imageId === undefined ? {} : { imageId: body.imageId }) },
    lostChange(postId, body),
  );

const postBody = ({ network, at, timeZone, imageAlt, dryRun, createId }, text) => ({
  postId: createId ?? randomUUID(),
  network,
  text,
  localTime: at,
  ...(timeZone === undefined ? {} : { timeZone }),
  ...(imageAlt === undefined ? {} : { altText: imageAlt }),
  ...(dryRun ? { dryRun: true } : {}),
});

export async function socialSubmit(invocation) {
  const { imageFile, dryRun } = invocation;
  const { text, image } = await readPost(invocation);
  const session = await openSession(invocation);
  if (!dryRun) warnIfExternalWritesPaused(session, VERB_SOCIAL_SUBMIT);
  const { client, siteId, onProgress } = session;
  const body = postBody(invocation, text);
  const { post, warnings } = await withRefusalGuidance(onProgress, VERB_SOCIAL_SUBMIT, () =>
    image === undefined || dryRun
      ? send(client, siteId, body)
      : withUploadedImage(session, image, imageFile, (imageId) => send(client, siteId, { ...body, imageId })));
  onProgress(`${dryRun ? "Checked, and stored nothing" : "Submitted"}: ${post.localTime} ${post.timeZone}, which is ${post.sendAt}.`);
  for (const warning of warnings) onProgress(`warning [${warning.code}] ${warning.message}`);
  return successResult(VERB_SOCIAL_SUBMIT, siteId, {
    ...(dryRun ? { dryRun: true } : {}),
    // The API cannot check an image that was not uploaded.
    ...(dryRun && image !== undefined ? { imageChecked: false } : {}),
    post,
    warnings,
  });
}

const changeBody = ({ at, timeZone, imageAlt, removeImage, expectedVersion, dryRun }, text) => ({
  ...(text === undefined ? {} : { text }),
  ...(at === undefined ? {} : { localTime: at }),
  ...(timeZone === undefined ? {} : { timeZone }),
  ...(imageAlt === undefined ? {} : { altText: imageAlt }),
  ...(removeImage ? { removeImage } : {}),
  ...(expectedVersion === undefined ? {} : { expectedVersion }),
  ...(dryRun ? { dryRun: true } : {}),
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
  const { postId, imageFile, dryRun } = invocation;
  const { text, image } = await readPost(invocation);
  const session = await openSession(invocation);
  if (!dryRun) warnIfExternalWritesPaused(session, VERB_SOCIAL_UPDATE);
  const { client, siteId, onProgress } = session;
  const body = changeBody(invocation, text);
  const change = (withImage) => sendChange(client, siteId, postId, { ...body, ...withImage });
  const update = await withRefusalGuidance(onProgress, VERB_SOCIAL_UPDATE, () => {
    if (image === undefined) return change({});
    return dryRun ? change({ imageNotUploaded: true }) : withUploadedImage(session, image, imageFile, (imageId) => change({ imageId }));
  });
  onProgress(changeWords(update, dryRun));
  for (const warning of update.warnings) onProgress(`warning [${warning.code}] ${warning.message}`);
  return successResult(VERB_SOCIAL_UPDATE, siteId, {
    ...(dryRun ? { dryRun: true } : {}),
    ...(dryRun && image !== undefined ? { imageChecked: false } : {}),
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
