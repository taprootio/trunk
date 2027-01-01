// What `social`, `tasks` and `notify` send, compared with the API's own document (TR01657).
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { SOCIAL_POST_REASONS } from "../src/social-posts.js";
import { takeVerbOptions } from "../src/verb-options.js";
import { VERB_HANDLERS } from "../src/verbs/index.js";
import {
  AGENT_TASK,
  AGENT_TASKS,
  AI_TOOL_MESSAGES,
  api,
  fixture,
  png,
  runCommand,
  SOCIAL_CONNECTIONS,
  SOCIAL_POST,
  SOCIAL_POSTS,
  uploadRoutes,
} from "../test-support/verbs-harness.js";
import { MONOREPO_ONLY, monorepoPath } from "./monorepo.js";

const ID = "14141414-3434-4656-8787-909090909090";
const post = { id: ID, network: "linkedin", state: "approved", text: "Hello", localTime: "2027-01-06T09:15", sendAt: "2027-01-06T17:15:00Z" };
const update = {
  post: { ...post, version: "two", changedAt: "2026-12-28T10:00:00.123456Z" },
  previous: { ...post, version: "one" },
  changedParts: ["SOCIAL_POST_PART_TIME"],
  removesApproval: true,
};
/** A dry run stores nothing, so the post that it proposes has no version yet. */
const proposed = { ...update, post: { ...post, version: "" } };
const task = {
  id: ID, title: "Check links", instructions: "Open each page.", state: "AGENT_TASK_STATE_SCHEDULED", localTime: "2027-01-04T09:00",
  timeZone: "America/Los_Angeles", dueAt: "2027-01-04T17:00:00Z", updatedAt: "2026-12-26T10:00:00.123456Z",
};
const SUBMIT = ["social", "submit", "--network", "linkedin", "--at", "2027-01-06T09:15", "--time-zone", "America/Los_Angeles", "--text", "Hello"];
const UPDATE = [
  "social", "update", ID, "--text", "Hello", "--at", "2027-01-07T09:15", "--time-zone", "Europe/Paris", "--expected-version", "one",
];
const IMAGE = ["--image", "photo.png", "--image-alt", "A photo"];
const LINK = [
  "--link", "https://example.com/a", "--link-title", "A title", "--link-description", "About it", "--link-image", "photo.png",
  "--link-image-alt", "A photo",
];
const PAGE = ["--page-size", "5", "--page-token", "next"];
const REPEAT = ["--every", "2", "--unit", "month"];

/** Each command with every option that it sends. A new command must be added here. */
const COMMANDS = [
  ["social", "status"],
  [...SUBMIT, ...IMAGE],
  [...SUBMIT, ...IMAGE, "--dry-run"],
  [...SUBMIT, ...LINK],
  [...SUBMIT, ...LINK, ...IMAGE, "--dry-run"],
  [...UPDATE, ...LINK],
  [...UPDATE, ...LINK, "--dry-run"],
  ["social", "update", ID, "--remove-link"],
  ["social", "update", ID, "--remove-link-image"],
  [...UPDATE, ...IMAGE],
  [...UPDATE, ...IMAGE, "--dry-run"],
  ["social", "update", ID, "--remove-image"],
  ["social", "list", "--state", "approved", ...PAGE],
  ["social", "show", ID],
  ["social", "cancel", ID],
  ["tasks", "list", "--due", ...PAGE],
  ["tasks", "show", ID],
  ["tasks", "add", "--title", "Check links", "--instructions", "Look.", "--at", "2027-01-04T09:00", "--time-zone", "Europe/Paris", ...REPEAT],
  ["tasks", "update", ID, "--title", "Check pages", ...REPEAT],
  ["tasks", "start", ID],
  ["tasks", "complete", ID, "--token", "token"],
  ["tasks", "complete", ID, "--token", "token", "--failed"],
  ["tasks", "postpone", ID, "--token", "token"],
  ["tasks", "postpone", ID, "--token", "token", "--until", "2027-01-05T09:00"],
  ["tasks", "postpone", ID, "--token", "token", "--tomorrow"],
  ["tasks", "pause", ID],
  ["tasks", "resume", ID],
  ["tasks", "delete", ID],
  ["notify", "--title", "Check", "--text", "Line one"],
  ["notify", "--title", "Check", "--text-file", "report.txt"],
];

const routes = () => [
  ...uploadRoutes(),
  { method: "GET", pattern: SOCIAL_CONNECTIONS, reply: { connections: [] } },
  { method: "GET", pattern: SOCIAL_POSTS, reply: { posts: [post] } },
  { method: "POST", pattern: SOCIAL_POSTS, reply: { post } },
  { method: "GET", pattern: SOCIAL_POST, reply: { post } },
  { method: "POST", pattern: SOCIAL_POST, reply: ({ pathname, body }) => {
    if (pathname.endsWith("/cancel")) return { post };
    return body.dryRun ? proposed : update;
  } },
  { method: "GET", pattern: AGENT_TASKS, reply: { tasks: [task], timeZone: "America/Los_Angeles" } },
  { method: "POST", pattern: AGENT_TASKS, reply: { task } },
  { method: "GET", pattern: AGENT_TASK, reply: { task } },
  { method: "POST", pattern: AGENT_TASK, reply: { task, startToken: "token" } },
  { method: "DELETE", pattern: AGENT_TASK, reply: {} },
  { method: "POST", pattern: AI_TOOL_MESSAGES, reply: { remainingToday: 1 } },
];

const readDocument = async () => JSON.parse(await readFile(monorepoPath("ux", "openapi", "v1.json"), "utf8"));

/** The document's own description of a request: its query parameters and the properties of its body, by name. */
function operationFor(document, { method, pathname }) {
  const [template] = Object.keys(document.paths).filter((candidate) =>
    document.paths[candidate][method.toLowerCase()] !== undefined
    && new RegExp(`^/api${candidate.replace(/\{[^}]+\}/gu, "[^/]+")}$`, "u").test(pathname));
  assert.ok(template, `${method} ${pathname} is not in the API`);
  const { parameters = [], requestBody } = document.paths[template][method.toLowerCase()];
  const reference = requestBody?.content["application/json"].schema;
  return {
    query: Object.fromEntries(parameters.filter((each) => each.in === "query").map((each) => [each.name, each.schema])),
    body: reference === undefined ? {} : resolve(document, reference).properties,
  };
}

const resolve = (document, schema) => schema.$ref === undefined ? schema : document.components.schemas[schema.$ref.split("/").at(-1)];

function assertDeclared(document, sent, declared, where) {
  for (const [name, value] of sent) {
    assert.ok(Object.hasOwn(declared, name), `${where} sends '${name}', which the API does not declare`);
    const { enum: allowed } = resolve(document, declared[name]);
    if (allowed !== undefined) assert.ok(allowed.includes(value), `${where} sends ${name}: ${value}`);
  }
}

test("only a page token may have a line feed, and it keeps the other value limits", () => {
  const refused = (verb, option, value) =>
    assert.throws(() => takeVerbOptions(verb, [option, value]), { code: "cli.option_value" }, JSON.stringify(value.slice(0, 20)));
  for (const verb of ["social list", "tasks list"]) {
    refused(verb, "--page-token", "a\n\tb");
    refused(verb, "--page-token", "a\r\nb");
    refused(verb, "--page-token", `${"a".repeat(2_047)}\nb`);
  }
  refused("tasks complete", "--token", "a\nb");
});

test("every social, tasks and notify request is one that the API declares", { skip: MONOREPO_ONLY }, async (context) => {
  const document = await readDocument();
  const workspace = await fixture(context);
  await writeFile(path.join(workspace.project, "photo.png"), png(1200, 800));
  await writeFile(path.join(workspace.project, "report.txt"), "Line one\n");
  for (const command of COMMANDS) {
    const wire = api(routes());
    const { exitCode, printed } = await runCommand(workspace, wire, command);
    const where = command.join(" ");
    assert.equal(exitCode, 0, `${where}: ${printed}`);
    const requests = wire.calls.filter(({ pathname }) => /\/(?:social-connections|social-posts|agent-tasks|ai-tool-messages)(?:\/|$)/u.test(pathname));
    assert.notEqual(requests.length, 0, where);
    for (const request of requests) {
      const operation = operationFor(document, request);
      assertDeclared(document, request.query, operation.query, where);
      assertDeclared(document, Object.entries(request.body ?? {}), operation.body, where);
      if (request.body?.link !== undefined) {
        assertDeclared(document, Object.entries(request.body.link), resolve(document, operation.body.link).properties, where);
      }
    }
  }
});

test("the commands above are every social, tasks and notify command", () => {
  const verbs = Object.keys(VERB_HANDLERS).filter((verb) => /^(?:social|tasks) |^notify$/u.test(verb));
  const used = COMMANDS.map(([first, second]) => first === "notify" ? first : `${first} ${second}`);
  assert.deepEqual([...new Set(used)].sort(), verbs.sort());
});

test("the help explains every wait reason and failure code", { skip: MONOREPO_ONLY }, async () => {
  const { schemas } = (await readDocument()).components;
  const codes = (name, prefix) => schemas[name].enum.map((value) => value.replace(prefix, "").toLowerCase());
  const all = new Set([
    ...codes("SocialPostWaitReason", "SOCIAL_POST_WAIT_REASON_"),
    ...codes("SocialPostFailureCode", "SOCIAL_POST_FAILURE_CODE_"),
  ]);
  all.delete("unspecified");
  assert.deepEqual(Object.keys(SOCIAL_POST_REASONS).sort(), [...all].sort());
});
