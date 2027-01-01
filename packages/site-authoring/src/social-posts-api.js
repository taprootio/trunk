// Requests for social posts (TR01631), and what the CLI prints of each answer.
import { query, requireObject, sitePath } from "./api.js";
import { SiteAuthoringError } from "./errors.js";
import { safeImagePreviewUrl } from "./image-description-contract.js";
import { present, wireText, wireWord } from "./page-schedules.js";

const CONTRACT = "api.social_contract";

function socialLink(value) {
  const link = requireObject(value, CONTRACT, "social post");
  return {
    url: wireText(link.url),
    title: wireText(link.title),
    ...present({
      description: wireText(link.description),
      imageId: wireText(link.imageId),
      imageUrl: safeImagePreviewUrl(link.imageUrl),
      imageAltText: wireText(link.imageAltText),
    }),
  };
}

function socialPost(value) {
  const post = requireObject(value, CONTRACT, "social post");
  return {
    id: wireText(post.id),
    network: wireText(post.network),
    state: wireText(post.state),
    ...present({ version: wireText(post.version), changedAt: wireText(post.changedAt) }),
    text: wireText(post.text),
    localTime: wireText(post.localTime),
    timeZone: wireText(post.timeZone),
    sendAt: wireText(post.sendAt),
    submittedBy: wireText(post.submittedByName),
    submittedWithKey: post.submittedWithKey === true,
    ...present({
      submittedAt: wireText(post.submittedAt),
      decidedAt: wireText(post.decidedAt),
      rejectionReason: wireText(post.rejectionReason),
      waitReason: wireWord(post.waitReason, "SOCIAL_POST_WAIT_REASON_"),
      failureCode: wireWord(post.failureCode, "SOCIAL_POST_FAILURE_CODE_"),
      sentAt: wireText(post.sentAt),
      publicAddress: wireText(post.publicAddress),
      imageId: wireText(post.imageId),
      imageUrl: safeImagePreviewUrl(post.imageUrl),
      altText: wireText(post.altText),
    }),
    ...(post.link ? { link: socialLink(post.link) } : {}),
  };
}

const LINK_SUPPORT = ["linkCard", "customTitle", "customDescription", "customImage", "withPostImage"];
const linkSupport = (value) => Object.fromEntries(LINK_SUPPORT.map((name) => [name, value?.[name] === true]));

export async function getSocialConnections(client, siteId) {
  const response = requireObject(await client.request(sitePath(siteId, "social-connections")), CONTRACT, "social connections");
  return (response.connections ?? []).map((connection) => ({
    network: wireText(connection.network),
    configured: connection.configured === true,
    state: wireText(connection.state),
    paused: connection.paused === true,
    dailyLimit: connection.dailyLimit ?? 0,
    linkSupport: linkSupport(connection.linkSupport),
    ...present({ connectedAt: wireText(connection.connectedAt), expiresAt: wireText(connection.expiresAt) }),
  }));
}

const warningsOf = (response) =>
  (response.warnings ?? []).map((value) => {
    const warning = requireObject(value, CONTRACT, "social post");
    // Only a warning about the time has a send time.
    return { code: wireText(warning.code), message: wireText(warning.message), ...present({ sendAt: wireText(warning.sendAt) }) };
  });

const invalidAnswer = () => new SiteAuthoringError(CONTRACT, "Taproot returned an invalid social post response.");

/**
 * Sends a write and reads its answer. The write may be stored by then, so whatever goes wrong while reading is one
 * error, which the commands treat as a lost answer (TR01659).
 */
async function writePost(client, path, body, read) {
  const response = await client.request(path, { method: "POST", body });
  try {
    return read(response);
  } catch {
    throw invalidAnswer();
  }
}

export function submitSocialPost(client, siteId, body) {
  return writePost(client, sitePath(siteId, "social-posts"), body, (response) => ({
    post: socialPost(response.post), warnings: warningsOf(response),
  }));
}

const PART_PREFIX = "SOCIAL_POST_PART_";
const PARTS = ["TEXT", "TIME", "IMAGE", "LINK"].map((part) => PART_PREFIX + part);

function changedPart(part) {
  if (!PARTS.includes(part)) throw invalidAnswer();
  return wireWord(part, PART_PREFIX);
}

/** An answer that contradicts itself does not say what is stored, so it is not a success (TR01659). */
function requireConsistentChange({ post, previous, changed }, dryRun) {
  const differs = changed.length > 0;
  // A dry run stores nothing, so the post that it proposes has no version yet.
  const hasVersions = previous.version && (post.version || (dryRun && differs));
  if (!hasVersions || differs !== (post.version !== previous.version)) throw invalidAnswer();
}

/** Changes a post, and gives it as it was and as it is now (TR01659). `changed` is empty when nothing changed. */
export function updateSocialPost(client, siteId, postId, body) {
  return writePost(client, sitePath(siteId, `social-posts/${postId}`), body, (response) => {
    const update = {
      post: socialPost(response.post),
      previous: socialPost(response.previous),
      changed: response.changedParts.map(changedPart),
      removesApproval: response.removesApproval === true,
      warnings: warningsOf(response),
    };
    requireConsistentChange(update, body.dryRun === true);
    return update;
  });
}

/** A post without each image's address and alt text, which `social show` prints. */
function listedPost(value) {
  const { imageUrl: _imageUrl, altText: _altText, link, ...post } = socialPost(value);
  if (link === undefined) return post;
  const { imageUrl: _linkImageUrl, imageAltText: _linkImageAltText, ...card } = link;
  return { ...post, link: card };
}

/** One page. */
export async function listSocialPosts(client, siteId, { state, pageSize, pageToken }) {
  const search = query([["state", state], ["pageSize", pageSize], ["pageToken", pageToken]]);
  const response = requireObject(await client.request(sitePath(siteId, `social-posts${search}`)), CONTRACT, "social posts");
  return {
    items: (response.posts ?? []).map(listedPost),
    ...present({ nextPageToken: wireText(response.nextPageToken) }),
  };
}

export async function getSocialPost(client, siteId, postId) {
  return socialPost((await client.request(sitePath(siteId, `social-posts/${postId}`)))?.post);
}

export function cancelSocialPost(client, siteId, postId) {
  return writePost(client, sitePath(siteId, `social-posts/${postId}/cancel`), {}, (response) => socialPost(response.post));
}
