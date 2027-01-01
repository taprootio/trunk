import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, truncate, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { LINK_SOURCES } from "../src/marketing-contract.js";
import { SOCIAL_REFERENCE } from "../src/reference/workflow-social.js";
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
  version: "2026-12-26T10:00:00.1234560Z",
  waitReason: "SOCIAL_POST_WAIT_REASON_UNSPECIFIED",
  failureCode: "SOCIAL_POST_FAILURE_CODE_UNSPECIFIED",
  ...overrides,
});

/** What the API does with a change, for the parts that these tests change. */
function changePost(stored, post, { dryRun, expectedVersion, removeImage, removeLink, imageNotUploaded, link, ...named }) {
  const next = { ...post, ...named, ...(removeImage ? { imageId: "", altText: "" } : {}), ...(removeLink ? { link: undefined } : {}) };
  if (link) {
    const { removeImage: noImage, imageNotUploaded: _flag, ...fields } = link;
    next.link = { ...post.link, ...fields, ...(noImage ? { imageId: "", imageAltText: "" } : {}) };
  }
  const differs = (...fields) => fields.some((field) => (next[field] ?? "") !== (post[field] ?? ""));
  const linkDiffers = link?.imageNotUploaded || JSON.stringify(next.link) !== JSON.stringify(post.link);
  const changedParts = [
    ...(differs("text") ? ["SOCIAL_POST_PART_TEXT"] : []),
    ...(differs("localTime", "timeZone") ? ["SOCIAL_POST_PART_TIME"] : []),
    ...(imageNotUploaded || differs("imageId", "altText") ? ["SOCIAL_POST_PART_IMAGE"] : []),
    ...(linkDiffers ? ["SOCIAL_POST_PART_LINK"] : []),
  ];
  if (changedParts.length === 0) return { post, previous: post, changedParts, removesApproval: false };
  if (expectedVersion !== undefined && expectedVersion !== post.version) return jsonResponse(violation("SOCIAL_POST_CHANGED"), 400);
  Object.assign(next, { state: "pending_approval", version: dryRun ? "" : `${post.version}+`, changedAt: dryRun ? "" : "2026-12-28T10:00:00Z" });
  if (!dryRun) stored.set(post.id, next);
  return { post: next, previous: post, changedParts, removesApproval: post.state === "approved" };
}

/** An override that leaves this answer alone, such as the check before an upload. */
const pass = () => undefined;

/** The posts API over a map. `submit` and `update` can replace the answer of one write after the post is stored. */
function socialApi({ posts = [], submit = [], update = [], warnings = [], images = [] } = {}) {
  const stored = new Map(posts.map((post) => [post.id, post]));
  const wire = api([
    ...images,
    {
      method: "POST",
      pattern: SOCIAL_POSTS,
      reply: ({ body }) => {
        const { postId, dryRun, imageNotUploaded: _flag, ...content } = body;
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
    {
      method: "POST",
      pattern: SOCIAL_POST,
      reply: ({ pathname, body }) => {
        const [id, last] = pathname.split("/").slice(-2);
        if (last === "cancel") return { post: { ...stored.get(id), state: "canceled" } };
        const answer = changePost(stored, stored.get(last), body);
        return update.shift()?.() ?? (answer instanceof Response ? answer : { ...answer, warnings });
      },
    },
  ]);
  const bodies = (pattern) => wire.matching("POST", pattern).map((call) => call.body);
  return { ...wire, stored, submits: () => bodies(SOCIAL_POSTS), updates: () => bodies(SOCIAL_POST) };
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
        linkSupport: { linkCard: true, customTitle: true },
      }],
    },
  }]);
  const { exitCode, result } = await runCommand(await site(context), wire, ["social", "status"]);
  assert.equal(exitCode, 0);
  // A missing capability is false.
  const linkSupport = { linkCard: true, customTitle: true, customDescription: false, customImage: false, withPostImage: false };
  assert.deepEqual(result.connections, [{
    network: "linkedin", configured: false, state: "connected", paused: false, dailyLimit: 1, linkSupport, expiresAt: "2027-02-01T00:00:00Z",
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

  const images = socialApi({ images: uploadRoutes({ duplicate: true }) });
  const submitted = await runCommand(workspace, images, [...SUBMIT, "--image", "photo.png"], { githubOutput: path.join(workspace.project, "missing") });
  assert.deepEqual(submitted.result.error.recovery, { postId: images.submits()[0].postId, imageId: IMAGE_ID });
});

test("a changed post and its image are still named when the output file cannot be written", async (context) => {
  const workspace = await site(context);
  const change = async (...options) => {
    const wire = socialApi({ posts: [storedPost({ imageId: "old" })], images: uploadRoutes({ duplicate: true }) });
    const { result } = await runCommand(workspace, wire, [...UPDATE, ...options], { githubOutput: path.join(workspace.project, "missing") });
    assert.equal(result.error.code, "output.github_missing");
    return result.error;
  };
  const withImage = await change("--image", "photo.png");
  assert.deepEqual(withImage.recovery, { postId: POST_ID, imageId: IMAGE_ID });
  assert.match(withImage.nextStep, /The command itself worked/u);
  assert.deepEqual((await change("--text", "New")).recovery, { postId: POST_ID });
  assert.equal((await change("--text", "New", "--dry-run")).recovery, undefined);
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

const UPDATE = ["social", "update", POST_ID];
const VERSION = storedPost().version;

test("each option of social update sends only its own part", async (context) => {
  const workspace = await site(context);
  await writeFile(path.join(workspace.project, "post.txt"), "From a file\n");
  const withImage = storedPost({ imageId: IMAGE_ID, altText: "Old" });
  for (
    const [options, body, changed] of [
      [["--text", "- Hi"], { text: "- Hi" }, "text"],
      [["--text-file", "post.txt"], { text: "From a file" }, "text"],
      [["--at", "2027-01-07T09:15"], { localTime: "2027-01-07T09:15" }, "time"],
      [["--time-zone", "Europe/Paris"], { timeZone: "Europe/Paris" }, "time"],
      [["--image-alt", "New"], { altText: "New" }, "image"],
      [["--image-alt", ""], { altText: "" }, "image"],
      [["--remove-image"], { removeImage: true }, "image"],
    ]
  ) {
    const wire = socialApi({ posts: [withImage] });
    const { exitCode, result, progress } = await runCommand(workspace, wire, [...UPDATE, ...options]);
    assert.deepEqual([exitCode, wire.updates()], [0, [body]], options.join(" "));
    assert.deepEqual([result.changed, result.removesApproval, result.dryRun], [[changed], false, undefined]);
    assert.match(progress, new RegExp(`Changed the ${changed}\\. A manager must approve the post before`, "u"));
  }
  const wire = socialApi({ posts: [storedPost()], images: uploadRoutes() });
  const { result } = await runCommand(workspace, wire, [...UPDATE, "--image", "photo.png", "--at", "2027-01-07T09:15"]);
  const change = { localTime: "2027-01-07T09:15" };
  // The stored post may have a link, so the API is asked before the upload.
  assert.deepEqual(wire.updates(), [{ ...change, imageNotUploaded: true, dryRun: true }, { ...change, imageId: IMAGE_ID }]);
  assert.deepEqual([result.changed, result.post.imageId], [["time", "image"], IMAGE_ID]);
});

test("the version that social show prints is sent unchanged, and the result has both versions", async (context) => {
  const workspace = await site(context);
  const warnings = [{ code: "TIME_REPEATED", message: "That time happens twice.", sendAt: "2027-01-06T17:15:00Z" }];
  const wire = socialApi({ posts: [storedPost({ state: "approved" })], warnings });
  const { version } = (await runCommand(workspace, wire, ["social", "show", POST_ID])).result.post;
  assert.equal(version, VERSION);
  const { result, progress } = await runCommand(workspace, wire, [...UPDATE, "--text", "New", "--expected-version", version]);
  assert.equal(wire.updates()[0].expectedVersion, version);
  assert.deepEqual([result.previous.version, result.post.version], [version, `${version}+`]);
  assert.deepEqual([result.previous.changedAt, result.post.changedAt], [undefined, "2026-12-28T10:00:00Z"]);
  assert.deepEqual([result.removesApproval, result.warnings], [true, warnings]);
  assert.match(progress, /must approve the post again[\s\S]*TIME_REPEATED/u);

  const old = await runCommand(workspace, wire, [...UPDATE, "--text", "Other", "--expected-version", version]);
  assert.deepEqual([old.exitCode, old.result.error.field], [1, "SOCIAL_POST_CHANGED"]);
  assert.equal(old.result.error.nextStep, SOCIAL_POST_REFUSALS.SOCIAL_POST_CHANGED);
});

test("a dry run of social update never says that something changed", async (context) => {
  const workspace = await site(context);
  const wire = socialApi({ posts: [storedPost({ state: "approved" })] });
  const text = await runCommand(workspace, wire, [...UPDATE, "--text", "New", "--dry-run"]);
  assert.deepEqual([text.result.dryRun, text.result.imageChecked, text.result.changed], [true, undefined, ["text"]]);
  assert.deepEqual([text.result.previous.version, text.result.post.version], [VERSION, undefined]);
  assert.match(text.progress, /Would change the text\. Nothing was stored\. A manager would have to approve it again\./u);
  assert.doesNotMatch(text.progress, /Changed/u);

  const image = await runCommand(workspace, wire, [...UPDATE, "--image", "photo.png", "--image-alt", "A photo", "--dry-run"]);
  assert.deepEqual([image.result.dryRun, image.result.imageChecked], [true, false]);
  assert.deepEqual(wire.updates()[1], { altText: "A photo", dryRun: true, imageNotUploaded: true });
  assert.equal(wire.matching("POST", REQUEST_UPLOAD).length, 0);

  const same = await runCommand(workspace, wire, [...UPDATE, "--text", "Hello", "--dry-run"]);
  assert.match(same.progress, /Nothing would change\. Nothing was stored\.\n/u);
  assert.equal(wire.stored.get(POST_ID).text, "Hello");
});

test("a change that changes nothing says what the post is", async (context) => {
  const workspace = await site(context);
  for (const [state, words] of [["approved", "The post is still approved."], ["pending_approval", "Waiting for approval."], ["sent", "Sent."]]) {
    const wire = socialApi({ posts: [storedPost({ state })] });
    const { exitCode, result, progress } = await runCommand(workspace, wire, [...UPDATE, "--text", "Hello"]);
    assert.deepEqual([exitCode, result.changed, result.post.state], [0, [], state]);
    assert.ok(progress.includes(`Nothing changed. ${words}`), progress);
  }
});

test("a lost answer to a change is repeated with a version, and is looked at first without one", async (context) => {
  const workspace = await site(context);
  const change = [...UPDATE, "--text", "New", "--expected-version", VERSION];
  const wire = socialApi({ posts: [storedPost()], update: [lostAnswer] });
  const lost = await runCommand(workspace, wire, change);
  assert.deepEqual([lost.exitCode, lost.result.error.recovery], [1, { postId: POST_ID }]);
  assert.match(lost.result.error.nextStep, /Run the same command again/u);
  const again = await runCommand(workspace, wire, change);
  assert.deepEqual([again.exitCode, again.result.changed, again.result.post.text], [0, [], "New"]);

  const without = await runCommand(workspace, socialApi({ posts: [storedPost()], update: [lostAnswer] }), change.slice(0, -2));
  const { nextStep } = without.result.error;
  const order = [`social show ${POST_ID}' first`, "the change is done", "do not simply repeat", "Read each value that differs", "run the command"];
  assert.deepEqual(order.map((words) => nextStep.indexOf(words)), order.map((words) => nextStep.indexOf(words)).sort((a, b) => a - b));
  assert.ok(order.every((words) => nextStep.includes(words)), nextStep);

  // The library already had this image, so nothing else in the result names it.
  const deduplicated = socialApi({ posts: [storedPost()], images: uploadRoutes({ duplicate: true }), update: [pass, lostAnswer] });
  const { result } = await runCommand(workspace, deduplicated, [...UPDATE, "--image", "photo.png"]);
  assert.deepEqual([result.error.recovery, result.error.completedWrites], [{ postId: POST_ID, imageId: IMAGE_ID }, undefined]);
  assert.match(result.error.nextStep, /error\.recovery\.imageId/u);
});

test("an incomplete answer to a write is treated as lost, because the post may be stored", async (context) => {
  const workspace = await site(context);
  const incomplete = () => ({ post: storedPost() });
  const wire = socialApi({ posts: [storedPost()], images: uploadRoutes({ duplicate: true }), update: [pass, incomplete, incomplete] });
  const change = [...UPDATE, "--image", "photo.png"];
  const { exitCode, result } = await runCommand(workspace, wire, change);
  assert.deepEqual([exitCode, result.error.code], [1, "api.social_contract"]);
  assert.deepEqual(result.error.recovery, { postId: POST_ID, imageId: IMAGE_ID });
  assert.match(result.error.nextStep, /do not simply repeat/u);
  const dryRun = await runCommand(workspace, wire, [...change, "--dry-run"]);
  assert.deepEqual([dryRun.result.error.code, dryRun.result.error.recovery], ["api.social_contract", undefined]);

  const submitted = await runCommand(workspace, socialApi({ submit: [() => ({})] }), [...SUBMIT, "--id", POST_ID]);
  assert.deepEqual([submitted.result.error.code, submitted.result.error.recovery], ["api.social_contract", { postId: POST_ID }]);
});

test("an answer that is malformed or contradicts itself is not a success", async (context) => {
  const workspace = await site(context);
  const [old, next, text] = [storedPost(), storedPost({ version: "two" }), ["SOCIAL_POST_PART_TEXT"]];
  const proposed = storedPost({ version: "" });
  const change = [...UPDATE, "--text", "New", "--expected-version", VERSION];
  const run = (answer, ...more) => runCommand(workspace, socialApi({ posts: [old], update: [() => answer] }), [...change, ...more]);
  for (const answer of [
    { post: next, previous: old },
    { post: next, previous: old, changedParts: "SOCIAL_POST_PART_TEXT" },
    { post: next, previous: old, changedParts: [] },
    { post: old, previous: old, changedParts: text },
    { post: proposed, previous: old, changedParts: text },
    { post: next, previous: proposed, changedParts: text },
    { post: proposed, previous: proposed, changedParts: [] },
    { post: next, previous: old, changedParts: [null] },
    { post: next, previous: old, changedParts: text, warnings: {} },
    { post: next, previous: old, changedParts: text, warnings: [null] },
  ]) {
    const { exitCode, result } = await run(answer);
    assert.deepEqual([exitCode, result.error.code, result.error.recovery], [1, "api.social_contract", { postId: POST_ID }]);
    assert.match(result.error.nextStep, /Run the same command again/u);
  }
  const dryRun = await run({ post: proposed, previous: old, changedParts: text }, "--dry-run");
  assert.deepEqual([dryRun.exitCode, dryRun.result.changed], [0, ["text"]]);
  const contradicts = await run({ post: proposed, previous: old, changedParts: [] }, "--dry-run");
  assert.deepEqual([contradicts.result.error.code, contradicts.result.error.recovery], ["api.social_contract", undefined]);
});

test("the output file has neither the old nor the new image address", async (context) => {
  const workspace = await site(context);
  const githubOutput = path.join(workspace.project, "output");
  await writeFile(githubOutput, "");
  const old = "https://images.example/old.webp";
  const posts = [storedPost({ imageUrl: IMAGE_URL, version: "two" }), storedPost({ imageUrl: old })];
  const wire = api([{ method: "POST", pattern: SOCIAL_POST, reply: { post: posts[0], previous: posts[1], changedParts: ["SOCIAL_POST_PART_IMAGE"] } }]);
  const { result } = await runCommand(workspace, wire, [...UPDATE, "--image-alt", "A photo"], { githubOutput });
  assert.deepEqual([result.post.imageUrl, result.previous.imageUrl], [IMAGE_URL, old]);
  const written = await readFile(githubOutput, "utf8");
  assert.ok(written.includes(POST_ID) && !written.includes(IMAGE_URL) && !written.includes(old));
});

test("a refusal that both commands can get says what each one does", () => {
  const half = (field, command) => SOCIAL_POST_REFUSALS[`SOCIAL_POST_${field}`].split(/(?='social submit'|'social update')/u)
    .find((part) => part.startsWith(`'social ${command}'`));
  for (const field of ["NETWORK_UNAVAILABLE", "TIME_ZONE_INVALID", "IMAGE_NOT_USABLE"]) {
    const [submit, update] = [half(field, "submit"), half(field, "update")];
    assert.ok(submit && update, field);
    assert.ok(!update.includes("--network") && !submit.includes("--remove-image"), field);
  }
  assert.match(half("NETWORK_UNAVAILABLE", "submit"), /--network/u);
  assert.match(half("IMAGE_NOT_USABLE", "update"), /--remove-image/u);
});

test("help social says what to do with a failed post before a new one", () => {
  const text = SOCIAL_REFERENCE.details.join("\n");
  assert.match(text, /For a failed post, read failureCode first\. With duplicate,.*do not submit the same text again/u);
  assert.match(text, /social update <id>/u);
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

test("social list sends the API's page token, with its line break, unchanged", async (context) => {
  const token = `2027-01-21T18:30:00.0000000+00:00\n${POST_ID}`;
  const wire = api([{ method: "GET", pattern: SOCIAL_POSTS, reply: { posts: [] } }]);
  const { exitCode, printed } = await runCommand(await site(context), wire, ["social", "list", "--page-token", token]);
  assert.equal(exitCode, 0, printed);
  const [{ query }] = wire.matching("GET", SOCIAL_POSTS);
  assert.match(query.toString(), /pageToken=[^&]*%0A/u);
  assert.equal(query.get("pageToken"), token);
});

test("each named refusal exits 1 with its next step", async (context) => {
  const workspace = await site(context);
  const cancel = ["social", "cancel", POST_ID];
  const update = [...UPDATE, "--image-alt", "A photo"];
  for (
    const [name, command] of [
      ["NETWORK_UNAVAILABLE", SUBMIT], ["NOT_CONNECTED", SUBMIT], ["DAILY_LIMIT", SUBMIT], ["TIME_NOT_QUARTER_HOUR", SUBMIT], ["ID_USED", SUBMIT],
      ["NOT_CHANGEABLE", cancel], ["NOT_CHANGEABLE", update], ["CHANGED", update], ["ALT_TEXT_WITHOUT_IMAGE", update], ["IMAGE_NOT_USABLE", update],
    ]
  ) {
    const field = `SOCIAL_POST_${name}`;
    const refuse = () => jsonResponse(violation(field, "The API's own words."), 400);
    const wire = api([SOCIAL_POSTS, SOCIAL_POST].map((pattern) => ({ method: "POST", pattern, reply: refuse })));
    const { exitCode, result } = await runCommand(workspace, wire, command);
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
      ["update", POST_ID],
      ["update", POST_ID, "--dry-run", "--expected-version", "one"],
      ["update", "--text", "x"],
      ["update", POST_ID, "--text", "x", "--text-file", "photo.png"],
      ["update", POST_ID, "--at", "2027-01-06"],
      ["update", POST_ID, "--remove-image", "--image", "photo.png"],
      ["update", POST_ID, "--remove-image", "--image-alt", ""],
      ["update", POST_ID, "--text", "x", "--expected-version", ""],
      ["update", POST_ID, "--image", "missing.png"],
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
  const exchange = exchangeReporting({ capabilities: ["delegation.social"], externalWritesEnabled: false });
  const connections = { method: "GET", pattern: SOCIAL_CONNECTIONS, reply: { connections: [] } };
  const wire = api([exchange, connections, { method: "POST", pattern: SOCIAL_POSTS, reply: () => ({ post: storedPost() }) }]);
  const status = await runCommand(workspace, wire, ["social", "status"], { environment });
  assert.equal(status.exitCode, 0, status.printed);
  assert.deepEqual(wire.calls[0].body.capabilities, ["delegation.social"]);
  const submit = await runCommand(workspace, wire, SUBMIT, { environment });
  assert.match(submit.progress, /external site authoring paused/u);
});

test("the social help says how a post gets a picture and a counted link", () => {
  const details = SOCIAL_REFERENCE.details.join(" ");
  for (const option of ["--image ", "--image-alt ", "--source linkedin"]) assert.ok(details.includes(option), option);
  assert.ok(LINK_SOURCES.some((source) => source.key === "linkedin"));
});

// The link card of a post (TR01667).
const LINK_URL = "https://www.example.com/a-page?utm_source=linkedin&utm_medium=social#top";
const LINK = ["--link", LINK_URL];
const LINK_IMAGE = ["--link-image", "photo.png"];
const CARD_IMAGE_URL = "https://images.example/card.webp";
const card = (overrides = {}) => ({ url: LINK_URL, title: "A title", ...overrides });
const refused = (field) => () => jsonResponse(violation(field), 400);

/** The API's refusal of a card together with a post image, from the request or from the stored post. */
function linkImageRefusal(wire) {
  return api([...uploadRoutes(), ...[SOCIAL_POSTS, SOCIAL_POST].map((pattern) => ({
    method: "POST",
    pattern,
    reply: refused("SOCIAL_POST_LINK_WITH_IMAGE"),
  })), ...wire]);
}

test("a link and its options are sent exactly, and a dry run only flags the images", async (context) => {
  const workspace = await site(context);
  const wire = socialApi({ images: uploadRoutes() });
  const command = [...SUBMIT, ...LINK, "--link-title", "- A title", "--link-description", "", "--link-image-alt", ""];
  const link = { url: LINK_URL, title: "- A title", description: "", imageAltText: "" };
  const dry = await runCommand(workspace, wire, [...command, ...LINK_IMAGE, "--image", "photo.png", "--dry-run"]);
  assert.deepEqual([dry.exitCode, dry.result.imageChecked], [0, false]);
  assert.deepEqual([wire.submits()[0].link, wire.submits()[0].imageNotUploaded], [{ ...link, imageNotUploaded: true }, true]);
  assert.equal(wire.matching("POST", REQUEST_UPLOAD).length, 0);

  const real = await runCommand(workspace, wire, [...command, ...LINK_IMAGE]);
  assert.equal(real.exitCode, 0, real.printed);
  const [, check, sent] = wire.submits();
  assert.deepEqual([check.dryRun, check.link], [true, { ...link, imageNotUploaded: true }]);
  assert.deepEqual([sent.dryRun, sent.link], [undefined, { ...link, imageId: IMAGE_ID }]);
  assert.deepEqual(real.result.post.link, { url: LINK_URL, title: "- A title", imageId: IMAGE_ID });

  // A submit without a link asks nothing first.
  await runCommand(workspace, wire, [...SUBMIT, "--image", "photo.png"]);
  assert.equal(wire.submits().length, 4);
});

test("a link with a post image is refused with nothing uploaded, as a dry run and for real", async (context) => {
  const workspace = await site(context);
  const image = ["--image", "photo.png"];
  for (const command of [[...SUBMIT, ...LINK, ...image], [...SUBMIT, ...LINK, ...LINK_IMAGE, ...image], [...UPDATE, ...image]]) {
    for (const dryRun of [[], ["--dry-run"]]) {
      const wire = linkImageRefusal([]);
      const { exitCode, result } = await runCommand(workspace, wire, [...command, ...dryRun]);
      assert.deepEqual([exitCode, result.error.field, result.error.recovery], [1, "SOCIAL_POST_LINK_WITH_IMAGE", undefined]);
      assert.equal(result.error.nextStep, SOCIAL_POST_REFUSALS.SOCIAL_POST_LINK_WITH_IMAGE);
      assert.equal(wire.matching("POST", REQUEST_UPLOAD).length, 0);
    }
  }
});

test("any other answer to the check goes on to the real call, so a stored change is found again", async (context) => {
  const workspace = await site(context);
  const stored = storedPost({ state: "sent", link: card({ imageId: IMAGE_ID }) });
  const wire = socialApi({ posts: [stored], images: uploadRoutes({ duplicate: true }), update: [refused("SOCIAL_POST_NOT_CHANGEABLE")] });
  const { exitCode, result } = await runCommand(workspace, wire, [...UPDATE, ...LINK_IMAGE, "--expected-version", "older"]);
  assert.deepEqual([exitCode, result.changed, result.post.state], [0, [], "sent"]);
  assert.equal(wire.updates().length, 2);
});

test("a check with no answer is a plain failure with nothing uploaded", async (context) => {
  const workspace = await site(context);
  const wire = socialApi({ posts: [storedPost()], images: uploadRoutes(), update: [lostAnswer] });
  const { exitCode, result } = await runCommand(workspace, wire, [...UPDATE, ...LINK_IMAGE]);
  assert.deepEqual([exitCode, result.error.code, result.error.recovery], [1, "transport.network", undefined]);
  assert.equal(wire.matching("POST", REQUEST_UPLOAD).length, 0);
});

test("a lost answer and a failed output name the link's image, also one the library already had", async (context) => {
  const workspace = await site(context);
  const images = uploadRoutes({ duplicate: true });
  const submit = [...SUBMIT, ...LINK, ...LINK_IMAGE, "--id", POST_ID];
  const update = [...UPDATE, ...LINK_IMAGE];
  const named = { postId: POST_ID, linkImageId: IMAGE_ID };

  const lostSubmit = await runCommand(workspace, socialApi({ images, submit: [pass, lostAnswer] }), submit);
  assert.deepEqual(lostSubmit.result.error.recovery, named);
  const lostUpdate = await runCommand(workspace, socialApi({ posts: [storedPost({ link: card() })], images, update: [pass, lostAnswer] }), update);
  assert.deepEqual(lostUpdate.result.error.recovery, named);
  assert.match(lostUpdate.result.error.nextStep, /link\.imageId with error\.recovery\.linkImageId/u);

  const githubOutput = path.join(workspace.project, "missing");
  for (const command of [submit, update]) {
    const wire = socialApi({ posts: command === update ? [storedPost({ link: card() })] : [], images });
    const { result } = await runCommand(workspace, wire, command, { githubOutput });
    assert.deepEqual([result.error.code, result.error.recovery], ["output.github_missing", named]);
  }

  const failed = await runCommand(workspace, socialApi({ images: uploadRoutes(), submit: [pass, refused("SOCIAL_POST_DAILY_LIMIT")] }), submit);
  assert.deepEqual(failed.result.error.completedWrites, [`image:${IMAGE_ID}:uploaded`]);
});

test("a read prints the whole link, and the output file keeps its address and no preview address", async (context) => {
  const workspace = await site(context);
  const githubOutput = path.join(workspace.project, "output");
  const link = card({ description: "About it", imageId: IMAGE_ID, imageUrl: CARD_IMAGE_URL, imageAltText: "A card" });
  const posts = [storedPost({ link, version: "two" }), storedPost({ link: card({ imageUrl: CARD_IMAGE_URL }) })];
  const wire = api([
    { method: "GET", pattern: SOCIAL_POSTS, reply: { posts: [posts[0]] } },
    { method: "GET", pattern: SOCIAL_POST, reply: { post: posts[0] } },
    { method: "POST", pattern: SOCIAL_POST, reply: { post: posts[0], previous: posts[1], changedParts: ["SOCIAL_POST_PART_LINK"] } },
  ]);
  for (const command of [["social", "show", POST_ID], [...UPDATE, "--link-title", "New"]]) {
    await writeFile(githubOutput, "");
    const { result } = await runCommand(workspace, wire, command, { githubOutput });
    assert.deepEqual(result.post.link, link);
    const written = await readFile(githubOutput, "utf8");
    assert.ok(written.includes(LINK_URL) && !written.includes(CARD_IMAGE_URL), command.join(" "));
  }
  const { result } = await runCommand(workspace, wire, ["social", "list"]);
  assert.deepEqual(result.posts.items[0].link, card({ description: "About it", imageId: IMAGE_ID }));
});

test("each link option of social update sends only its own part, and a card warning has no send time", async (context) => {
  const workspace = await site(context);
  const withLink = storedPost({ link: card({ description: "Old", imageId: IMAGE_ID, imageAltText: "Old" }) });
  const warnings = [{ code: "LINK_NO_IMAGE", message: "The link card has no image." }];
  for (
    const [options, body] of [
      [["--link", "https://example.com/b"], { link: { url: "https://example.com/b" } }],
      [["--link", `https://example.com/${"あ".repeat(700)}`], { link: { url: `https://example.com/${"あ".repeat(700)}` } }],
      [["--link-title", "New"], { link: { title: "New" } }],
      [["--link-description", ""], { link: { description: "" } }],
      [["--link-image-alt", ""], { link: { imageAltText: "" } }],
      [["--remove-link-image"], { link: { removeImage: true } }],
      [["--remove-link"], { removeLink: true }],
    ]
  ) {
    const wire = socialApi({ posts: [withLink], warnings });
    const { exitCode, result, progress } = await runCommand(workspace, wire, [...UPDATE, ...options]);
    assert.deepEqual([exitCode, wire.updates(), result.changed], [0, [body], ["link"]], options.join(" "));
    assert.deepEqual(result.warnings, warnings);
    assert.match(progress, /Changed the link[\s\S]*LINK_NO_IMAGE/u);
  }
});

test("link options that contradict each other, or have no link, exit 2 before any request", async (context) => {
  const workspace = await site(context);
  const wire = api([]);
  const submits = ["--link-title", "--link-description", "--link-image", "--link-image-alt"].map((option) => [...SUBMIT, option, "photo.png"]);
  const removals = [
    ...["--link", "--link-title", "--link-description", "--link-image", "--link-image-alt"].map((option) => ["--remove-link", option, "x"]),
    ["--remove-link", "--remove-link-image"],
    ["--remove-link-image", "--link-image", "photo.png"],
    ["--remove-link-image", "--link-image-alt", ""],
  ].map((options) => [...UPDATE, ...options]);
  for (const command of [...submits, ...removals]) {
    const { exitCode } = await runCommand(workspace, wire, command);
    assert.equal(exitCode, 2, command.join(" "));
  }
  assert.equal(wire.calls.length, 0);
});

test("help social explains the link card", () => {
  const details = SOCIAL_REFERENCE.details.join(" ");
  for (const words of ["--link <url>", "--link-title", "--remove-link", "linkSupport", "error.recovery.linkImageId", "6 hours", "LINK_IMAGE_SHAPE"]) {
    assert.ok(details.includes(words), words);
  }
  assert.doesNotMatch(details, /builds no link card/u);
});
