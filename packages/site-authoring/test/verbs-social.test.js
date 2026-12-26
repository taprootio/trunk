import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, truncate, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { SOCIAL_POST_REFUSALS } from "../src/social-posts.js";
import {
  api,
  capabilityDenied,
  CONFIRM_UPLOAD,
  exchangeReporting,
  fixture,
  IMAGE_ID,
  jsonResponse,
  lostAnswer,
  pageOf,
  png,
  PRESIGNED_PUT,
  REQUEST_UPLOAD,
  runCommand,
  signIn,
  SITE_IMAGES,
  SOCIAL_CONNECTIONS,
  SOCIAL_POST,
  SOCIAL_POSTS,
  uploadRoutes,
  violation,
} from "../test-support/verbs-harness.js";

const POST_ID = "12121212-3434-4656-8787-909090909090";
const IMAGE_URL = "https://images.example/post.webp";
const AT = ["--network", "linkedin", "--at", "2027-01-06T09:15"];
const SUBMIT = ["social", "submit", ...AT, "--text", "Hello"];
const idOf = (number) => `12121212-3434-4656-8787-${String(number).padStart(12, "0")}`;

const storedPost = (overrides = {}) => ({
  id: POST_ID,
  network: "linkedin",
  state: "pending_approval",
  text: "Hello",
  localTime: "2027-01-06T09:15",
  timeZone: "America/Los_Angeles",
  sendAt: "2027-01-06T17:15:00Z",
  submittedByName: "Ada",
  submittedWithKey: true,
  submittedAt: "2026-12-26T10:00:00Z",
  waitReason: "SOCIAL_POST_WAIT_REASON_UNSPECIFIED",
  failureCode: "SOCIAL_POST_FAILURE_CODE_UNSPECIFIED",
  ...overrides,
});

/** The posts API over a map. `submit` can replace the answer of one submit after the post is stored. */
function socialApi({ posts = [], submit = [], warnings = [], images = [] } = {}) {
  const stored = new Map(posts.map((post) => [post.id, post]));
  const wire = api([
    ...images,
    {
      method: "POST",
      pattern: SOCIAL_POSTS,
      reply: ({ body }) => {
        const { postId, dryRun, ...content } = body;
        const post = stored.get(postId) ?? storedPost({ id: postId, ...content });
        if (!dryRun) stored.set(postId, post);
        return submit.shift()?.() ?? { post, warnings };
      },
    },
    {
      method: "GET",
      pattern: SOCIAL_POSTS,
      reply: ({ query }) => {
        const state = query.get("state");
        const { rows, nextPageToken } = pageOf([...stored.values()].filter((post) => state === null || post.state === state), query, state);
        return { posts: rows, nextPageToken };
      },
    },
    {
      method: "GET",
      pattern: SOCIAL_POST,
      reply: ({ pathname }) => {
        const post = stored.get(pathname.split("/").at(-1));
        return post ? { post } : jsonResponse(violation("SOCIAL_POST_NOT_FOUND"), 404);
      },
    },
    { method: "POST", pattern: SOCIAL_POST, reply: ({ pathname }) => ({ post: { ...stored.get(pathname.split("/").at(-2)), state: "canceled" } }) },
  ]);
  return { ...wire, stored, submits: () => wire.matching("POST", SOCIAL_POSTS).map((call) => call.body) };
}

const site = async (context) => {
  const workspace = await fixture(context);
  await writeFile(path.join(workspace.project, "photo.png"), png(1200, 800));
  return workspace;
};

test("social status reports a connected network that is switched off", async (context) => {
  const wire = api([{
    method: "GET",
    pattern: SOCIAL_CONNECTIONS,
    reply: {
      connections: [{
        network: "linkedin", configured: false, state: "connected", paused: false, dailyLimit: 1, expiresAt: "2027-02-01T00:00:00Z",
      }],
    },
  }]);
  const { exitCode, result } = await runCommand(await site(context), wire, ["social", "status"]);
  assert.equal(exitCode, 0);
  assert.deepEqual(result.connections, [{
    network: "linkedin", configured: false, state: "connected", paused: false, dailyLimit: 1, expiresAt: "2027-02-01T00:00:00Z",
  }]);
});

test("social status says what a site without social posts needs", async (context) => {
  const refuse = () => jsonResponse({ code: 9, message: "This site's license does not include connections." }, 400);
  const wire = api([{ method: "GET", pattern: SOCIAL_CONNECTIONS, reply: refuse }]);
  const { exitCode, result } = await runCommand(await site(context), wire, ["social", "status"]);
  assert.deepEqual([exitCode, result.error.nextStep], [1, SOCIAL_POST_REFUSALS.SOCIAL_POST_NOT_SUPPORTED]);
});

test("social submit makes an id, prints the send time and its warning, and repeats with that id", async (context) => {
  const workspace = await site(context);
  const wire = socialApi({ warnings: [{ code: "TIME_REPEATED", message: "That time happens twice.", sendAt: "2027-01-06T17:15:00Z" }] });
  const first = await runCommand(workspace, wire, SUBMIT);
  assert.equal(first.exitCode, 0);
  const { post, warnings } = first.result;
  assert.deepEqual([post.sendAt, post.timeZone, post.submittedBy, post.submittedWithKey], ["2027-01-06T17:15:00Z", "America/Los_Angeles", "Ada", true]);
  assert.equal(post.waitReason, undefined);
  assert.equal(warnings[0].code, "TIME_REPEATED");
  assert.match(first.progress, /TIME_REPEATED/u);
  assert.deepEqual(wire.submits()[0], { postId: post.id, network: "linkedin", text: "Hello", localTime: "2027-01-06T09:15" });

  const again = await runCommand(workspace, wire, [...SUBMIT, "--id", post.id]);
  assert.equal(again.result.post.id, post.id);
  assert.equal(wire.stored.size, 1);
});

test("a post can start with a hyphen and have lines, and its file loses only the last line break", async (context) => {
  const workspace = await site(context);
  const wire = socialApi();
  await writeFile(path.join(workspace.project, "post.txt"), "Línea 1\n\nLine 2\n");
  await runCommand(workspace, wire, ["social", "submit", ...AT, "--text", "--> one\ntwo", "--time-zone", "Europe/Paris"]);
  await runCommand(workspace, wire, ["social", "submit", ...AT, "--text-file", "post.txt"]);
  assert.deepEqual(wire.submits().map((body) => body.text), ["--> one\ntwo", "Línea 1\n\nLine 2"]);
  assert.equal(wire.submits()[0].timeZone, "Europe/Paris");
});

test("a dry run sends no image and says that it was not checked", async (context) => {
  const workspace = await site(context);
  const wire = socialApi();
  const withImage = await runCommand(workspace, wire, [...SUBMIT, "--image", "photo.png", "--image-alt", "A photo", "--dry-run"]);
  const textOnly = await runCommand(workspace, wire, [...SUBMIT, "--dry-run"]);
  assert.equal(withImage.result.imageChecked, false);
  assert.equal(textOnly.result.imageChecked, undefined);
  const [image, text] = wire.submits();
  assert.deepEqual([image.dryRun, image.text, image.altText, image.imageId], [true, "Hello", "A photo", undefined]);
  assert.equal(text.dryRun, true);
  assert.equal(wire.stored.size, 0);
  assert.equal(wire.matching("POST", REQUEST_UPLOAD).length, 0);
});

test("a video is refused before any request, and is not named as accepted", async (context) => {
  const workspace = await site(context);
  await writeFile(path.join(workspace.project, "clip.mp4"), Buffer.from("\0\0\0\x18ftypmp42\0\0\0\0mp42isom", "latin1"));
  const wire = api([]);
  const { exitCode, result, progress } = await runCommand(workspace, wire, [...SUBMIT, "--image", "clip.mp4", "--dry-run"]);
  assert.deepEqual([exitCode, result.error.code, wire.calls.length], [1, "media.unsupported_format", 0]);
  assert.match(progress, /cannot have a video/u);
});

test("the image is uploaded and processed before the post is submitted", async (context) => {
  const images = uploadRoutes({ states: ["IMAGE_PROCESSING_STATE_PENDING", "IMAGE_PROCESSING_STATE_COMPLETE"] });
  const wire = socialApi({ images });
  const { exitCode } = await runCommand(await site(context), wire, [...SUBMIT, "--image", "photo.png", "--image-alt", "A photo"]);
  assert.equal(exitCode, 0);
  assert.deepEqual([wire.submits()[0].imageId, wire.submits()[0].altText], [IMAGE_ID, "A photo"]);
  const reads = wire.matching("GET", SITE_IMAGES);
  assert.equal(reads.length, 2);
  // By id, because the library list can leave the image out.
  assert.deepEqual(reads[0].query.getAll("imageIds"), [IMAGE_ID]);
  assert.ok(wire.calls.indexOf(reads[1]) < wire.calls.findIndex((call) => SOCIAL_POSTS.test(call.pathname)));
});

test("a failure after the upload names a new image, and never one the library already had", async (context) => {
  const workspace = await site(context);
  const command = [...SUBMIT, "--image", "photo.png"];
  const uploaded = [`image:${IMAGE_ID}:uploaded`];
  const refuse = () => jsonResponse(violation("SOCIAL_POST_DAILY_LIMIT"), 400);
  const fromConfirm = uploadRoutes({ uploadId: "56565656-5555-4555-8555-555555555555" });
  for (
    const [label, images, code, completedWrites] of [
      ["refused", uploadRoutes(), "api.request_rejected", uploaded],
      ["failed", uploadRoutes({ states: ["IMAGE_PROCESSING_STATE_FAILED"] }), "media.processing_failed", uploaded],
      ["slow", uploadRoutes({ states: ["IMAGE_PROCESSING_STATE_PENDING"] }), "media.processing_timeout", uploaded],
      ["duplicate at the request", uploadRoutes({ duplicate: true }), "api.request_rejected", undefined],
      ["duplicate at the confirm", fromConfirm, "api.request_rejected", undefined],
    ]
  ) {
    const wire = socialApi({ images, submit: [refuse] });
    const { exitCode, result } = await runCommand(workspace, wire, command);
    assert.equal(exitCode, 1, label);
    assert.equal(result.error.code, code, label);
    assert.deepEqual(result.error.completedWrites, completedWrites, label);
    assert.deepEqual(wire.matching("GET", SITE_IMAGES)[0].query.getAll("imageIds"), [IMAGE_ID], label);
    assert.equal(wire.submits().length, code === "api.request_rejected" ? 1 : 0, label);
  }
});

test("a lost answer gives the id, which finds the post without another upload", async (context) => {
  const workspace = await site(context);
  const wire = socialApi({ images: uploadRoutes(), submit: [lostAnswer] });
  const lost = await runCommand(workspace, wire, [...SUBMIT, "--image", "photo.png"]);
  assert.equal(lost.exitCode, 1);
  const { postId } = lost.result.error.recovery;
  assert.match(lost.result.error.nextStep, new RegExp(`social show ${postId}`, "u"));
  const shown = await runCommand(workspace, wire, ["social", "show", postId]);
  assert.equal(shown.result.post.id, postId);
  assert.equal(wire.matching("PUT", PRESIGNED_PUT).length, 1);
  assert.equal(wire.matching("POST", CONFIRM_UPLOAD).length, 1);

  const textOnly = socialApi({ submit: [lostAnswer] });
  const first = await runCommand(workspace, textOnly, SUBMIT);
  const again = await runCommand(workspace, textOnly, [...SUBMIT, "--id", first.result.error.recovery.postId]);
  assert.deepEqual([again.exitCode, again.result.post.id], [0, first.result.error.recovery.postId]);
  assert.equal(textOnly.stored.size, 1);
});

test("a stored post's id survives an output file that cannot be written", async (context) => {
  const workspace = await site(context);
  const wire = socialApi();
  const { exitCode, result } = await runCommand(workspace, wire, SUBMIT, { githubOutput: path.join(workspace.project, "missing") });
  assert.equal(exitCode, 1);
  assert.equal(result.error.code, "output.github_missing");
  assert.deepEqual(result.error.recovery, { postId: wire.submits()[0].postId });
});

test("social show prints a safe image address, and keeps it out of the output file", async (context) => {
  const workspace = await site(context);
  const githubOutput = path.join(workspace.project, "output");
  await writeFile(githubOutput, "");
  const wire = socialApi({
    posts: [
      storedPost({ imageId: IMAGE_ID, imageUrl: IMAGE_URL, altText: "A photo", state: "failed", failureCode: "SOCIAL_POST_FAILURE_CODE_DUPLICATE" }),
      storedPost({ id: idOf(2), imageUrl: "javascript:alert(1)" }),
    ],
  });
  const { result } = await runCommand(workspace, wire, ["social", "show", POST_ID], { githubOutput });
  assert.deepEqual([result.post.imageUrl, result.post.altText, result.post.failureCode], [IMAGE_URL, "A photo", "duplicate"]);
  const written = await readFile(githubOutput, "utf8");
  assert.ok(written.includes(POST_ID) && !written.includes(IMAGE_URL));
  const unsafe = await runCommand(workspace, wire, ["social", "show", idOf(2)]);
  assert.equal(unsafe.result.post.imageUrl, undefined);
});

test("social cancel returns the canceled post", async (context) => {
  const { exitCode, result } = await runCommand(await site(context), socialApi({ posts: [storedPost()] }), ["social", "cancel", POST_ID]);
  assert.deepEqual([exitCode, result.post.id, result.post.state], [0, POST_ID, "canceled"]);
});

test("social list prints pages of five without image details, and a page too large is read again smaller", async (context) => {
  const workspace = await site(context);
  // The third page is too large to print at the default size. Real posts are shorter.
  const posts = Array.from({ length: 15 }, (_, number) =>
    storedPost({
      id: idOf(number),
      state: number % 5 === 4 ? "sent" : "approved",
      text: number >= 6 ? '語"\n'.repeat(3_000) : "short",
      imageUrl: IMAGE_URL,
      altText: "A photo",
    }));
  const wire = socialApi({ posts });
  const list = async (...extra) => await runCommand(workspace, wire, ["social", "list", "--state", "approved", ...extra]);
  const first = await list();
  const { items, nextPageToken } = first.result.posts;
  assert.equal(items.length, 5);
  assert.deepEqual([items[0].imageUrl, items[0].altText], [undefined, undefined]);

  const tooLarge = await list("--page-token", nextPageToken);
  assert.deepEqual([tooLarge.exitCode, tooLarge.result.error.code], [1, "output.too_large"]);
  assert.match(tooLarge.result.error.nextStep, /smaller --page-size/u);

  const ids = items.map((post) => post.id);
  for (let token = nextPageToken; token !== undefined;) {
    const { result } = await list("--page-token", token, "--page-size", "1");
    ids.push(...result.posts.items.map((post) => post.id));
    token = result.posts.nextPageToken;
  }
  assert.deepEqual(ids, posts.filter((post) => post.state === "approved").map((post) => post.id));
});

test("each named refusal exits 1 with its next step", async (context) => {
  const workspace = await site(context);
  const fields = ["NETWORK_UNAVAILABLE", "NOT_CONNECTED", "DAILY_LIMIT", "TIME_NOT_QUARTER_HOUR", "NOT_CHANGEABLE"];
  for (const field of fields.map((name) => `SOCIAL_POST_${name}`)) {
    const refuse = () => jsonResponse(violation(field, "The API's own words."), 400);
    const cancels = field.endsWith("NOT_CHANGEABLE");
    const wire = cancels ? api([{ method: "POST", pattern: SOCIAL_POST, reply: refuse }]) : socialApi({ submit: [refuse] });
    const { exitCode, result } = await runCommand(workspace, wire, cancels ? ["social", "cancel", POST_ID] : SUBMIT);
    assert.equal(exitCode, 1);
    assert.deepEqual([result.error.field, result.error.nextStep], [field, SOCIAL_POST_REFUSALS[field]]);
    assert.ok(result.error.nextStep.length > 0 && result.error.recovery === undefined);
  }
});

test("a wrong command or file exits 2 before any request", async (context) => {
  const workspace = await site(context);
  const inProject = (name) => path.join(workspace.project, name);
  for (const name of ["large.png", "large.txt"]) {
    await writeFile(inProject(name), "");
    await truncate(inProject(name), 33 * 1024 * 1024);
  }
  await writeFile(inProject("latin1.txt"), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
  // Windows has no mkfifo. There the path is a missing file, which is refused too.
  if (process.platform !== "win32") execFileSync("mkfifo", [inProject("pipe")]);
  const wire = api([]);
  for (
    const arguments_ of [
      ["submit", "--network", "linkedin", "--at", "2027-01-06", "--text", "x"],
      ["submit", "--network", "linkedin", "--text", "x"],
      ["submit", ...AT],
      ["submit", ...AT, "--text", "x", "--text-file", "photo.png"],
      ["submit", ...AT, "--text", "--dry-run"],
      ["submit", ...AT, "--text", "x", "--image-alt", "No image"],
      ["submit", ...AT, "--text", "x", "--id", "not-a-uuid"],
      ["submit", ...AT, "--text", "x", "--image", "large.png"],
      ["submit", ...AT, "--text", "x", "--image", "pipe"],
      ["submit", ...AT, "--text", "x", "--image", "missing.png"],
      ["submit", ...AT, "--text-file", "large.txt"],
      ["submit", ...AT, "--text-file", "pipe"],
      ["submit", ...AT, "--text-file", "missing.txt"],
      ["submit", ...AT, "--text-file", "latin1.txt"],
      ["list", "--state", "waiting"],
      ["list", "--page-size", "0"],
      ["show"],
      ["cancel", "nope"],
    ]
  ) assert.equal((await runCommand(workspace, wire, ["social", ...arguments_])).exitCode, 2, arguments_.join(" "));
  assert.equal(wire.calls.length, 0);
});

test("a credential without the Social capability is told which one it needs", async (context) => {
  const refuse = () => capabilityDenied("site.social.posts.submit", ["delegation.content"], ["delegation.social"]);
  const wire = api([{ method: "GET", pattern: SOCIAL_CONNECTIONS, reply: refuse }]);
  const { exitCode, result, progress } = await runCommand(await site(context), wire, ["social", "status"]);
  assert.deepEqual([exitCode, result.error.refusal], [1, "capability_missing"]);
  assert.match(progress, /delegation\.social/u);
});

test("a sign-in gets the Social capability, and a paused platform is said before the write", async (context) => {
  const workspace = await site(context);
  const signedIn = await signIn(workspace);
  const environment = { ...signedIn.environment, TAPROOT_SITE_KEY: undefined };
  const exchange = exchangeReporting(undefined, { capabilities: ["delegation.social"], externalWritesEnabled: false });
  const connections = { method: "GET", pattern: SOCIAL_CONNECTIONS, reply: { connections: [] } };
  const wire = api([exchange, connections, { method: "POST", pattern: SOCIAL_POSTS, reply: () => ({ post: storedPost() }) }]);
  const status = await runCommand(workspace, wire, ["social", "status"], { environment });
  assert.equal(status.exitCode, 0, status.printed);
  assert.deepEqual(wire.calls[0].body.capabilities, ["delegation.social"]);
  const submit = await runCommand(workspace, wire, SUBMIT, { environment });
  assert.match(submit.progress, /external site authoring paused/u);
});
