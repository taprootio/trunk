// Requests for social posts (TR01631), and what the CLI prints of each answer.
import { query, requireObject, sitePath } from "./api.js";
import { safeImagePreviewUrl } from "./image-description-contract.js";
import { present, wireText, wireWord } from "./page-schedules.js";

const CONTRACT = "api.social_contract";

function socialPost(value) {
  const post = requireObject(value, CONTRACT, "social post");
  return {
    id: wireText(post.id),
    network: wireText(post.network),
    state: wireText(post.state),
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
  };
}

export async function getSocialConnections(client, siteId) {
  const response = requireObject(await client.request(sitePath(siteId, "social-connections")), CONTRACT, "social connections");
  return (response.connections ?? []).map((connection) => ({
    network: wireText(connection.network),
    configured: connection.configured === true,
    state: wireText(connection.state),
    paused: connection.paused === true,
    dailyLimit: connection.dailyLimit ?? 0,
    ...present({ connectedAt: wireText(connection.connectedAt), expiresAt: wireText(connection.expiresAt) }),
  }));
}

export async function submitSocialPost(client, siteId, body) {
  const response = requireObject(await client.request(sitePath(siteId, "social-posts"), { method: "POST", body }), CONTRACT, "social post");
  return {
    post: socialPost(response.post),
    warnings: (response.warnings ?? []).map((warning) => ({
      code: wireText(warning.code), message: wireText(warning.message), sendAt: wireText(warning.sendAt),
    })),
  };
}

/** One page. It leaves out each image's address and alt text, which `social show` prints. */
export async function listSocialPosts(client, siteId, { state, pageSize, pageToken }) {
  const search = query([["state", state], ["pageSize", pageSize], ["pageToken", pageToken]]);
  const response = requireObject(await client.request(sitePath(siteId, `social-posts${search}`)), CONTRACT, "social posts");
  return {
    items: (response.posts ?? []).map((post) => {
      const { imageUrl: _imageUrl, altText: _altText, ...listed } = socialPost(post);
      return listed;
    }),
    ...present({ nextPageToken: wireText(response.nextPageToken) }),
  };
}

export async function getSocialPost(client, siteId, postId) {
  return socialPost((await client.request(sitePath(siteId, `social-posts/${postId}`)))?.post);
}

export async function cancelSocialPost(client, siteId, postId) {
  return socialPost((await client.request(sitePath(siteId, `social-posts/${postId}/cancel`), { method: "POST", body: {} }))?.post);
}
