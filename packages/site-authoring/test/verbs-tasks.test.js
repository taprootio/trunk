import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { truncate, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { AGENT_TASK_REFUSALS } from "../src/agent-tasks.js";
import { UNATTENDED_RUN } from "../src/reference/unattended-run.js";
import {
  AGENT_TASK,
  AGENT_TASKS,
  api,
  exchangeReporting,
  fixture,
  jsonResponse,
  lostAnswer,
  pageOf,
  runCommand,
  signIn,
  violation,
} from "../test-support/verbs-harness.js";

const TASK_ID = "13131313-3434-4656-8787-909090909090";
// A real token is base64url, so it can start with a hyphen.
const START_TOKEN = "--due-Yk3v_token";
// More digits than a JavaScript date holds: the CLI must send the text back as it came.
const UPDATED_AT = "2026-12-26T10:00:00.123456Z";
const ADD = ["tasks", "add", "--title", "Check links", "--instructions", "Open each page.", "--at", "2027-01-04T09:00"];
// Version 7 UUIDs, because the API takes any version and other tools may make them.
const idOf = (number) => `13131313-3434-7656-8787-${String(number).padStart(12, "0")}`;

const storedTask = (overrides = {}) => ({
  id: TASK_ID,
  title: "Check links",
  instructions: "Open each page.",
  writtenByName: "Ada",
  writtenWithKey: false,
  state: "AGENT_TASK_STATE_SCHEDULED",
  due: true,
  paused: false,
  dueAt: "2027-01-04T17:00:00Z",
  localTime: "2027-01-04T09:00",
  timeZone: "America/Los_Angeles",
  repeatUnit: "AGENT_TASK_REPEAT_UNIT_UNSPECIFIED",
  lastOutcome: "AGENT_TASK_OUTCOME_UNSPECIFIED",
  updatedAt: UPDATED_AT,
  ...overrides,
});

const refused = (name) => jsonResponse(violation(`AGENT_TASK_${name}`), 400);

/** The tasks API over a map, with the start and complete rules that the loop depends on. */
function tasksApi({ tasks = [], create = [] } = {}) {
  const stored = new Map(tasks.map((task) => [task.id, task]));
  const save = (task, changes) => {
    const next = { ...task, ...changes };
    stored.set(next.id, next);
    return { task: next };
  };
  const actions = {
    start: (task) =>
      task.state === "AGENT_TASK_STATE_IN_PROGRESS"
        ? refused("ALREADY_STARTED")
        : { ...save(task, { state: "AGENT_TASK_STATE_IN_PROGRESS", due: false }), startToken: START_TOKEN },
    complete: (task, { startToken, outcome }) =>
      startToken !== START_TOKEN || task.state !== "AGENT_TASK_STATE_IN_PROGRESS"
        ? refused("WRONG_TOKEN")
        : save(task, { state: "AGENT_TASK_STATE_COMPLETED", lastOutcome: outcome }),
    paused: (task, { paused }) => save(task, { paused }),
  };
  const wire = api([
    {
      method: "POST",
      pattern: AGENT_TASKS,
      reply: ({ body: { taskId, ...content } }) => {
        const result = save(stored.get(taskId) ?? storedTask({ id: taskId, ...content }), {});
        return create.shift()?.() ?? result;
      },
    },
    {
      method: "GET",
      pattern: AGENT_TASKS,
      reply: ({ query }) => {
        const due = query.get("dueOnly");
        const { rows, nextPageToken } = pageOf([...stored.values()].filter((task) => due !== "true" || task.due), query, due);
        return { tasks: rows, nextPageToken, timeZone: "America/Los_Angeles" };
      },
    },
    { method: "GET", pattern: AGENT_TASK, reply: ({ pathname }) => ({ task: stored.get(pathname.split("/").at(-1)) }) },
    {
      method: "POST",
      pattern: AGENT_TASK,
      reply: ({ pathname, body }) => {
        const [id, action] = pathname.split("/agent-tasks/")[1].split("/");
        const task = stored.get(id);
        if (action !== undefined) return actions[action](task, body);
        const { updatedAt, ...content } = body;
        if (updatedAt !== task.updatedAt) return refused("CHANGED");
        // These tests change times only in the winter of Los Angeles.
        const dueAt = new Date(`${content.localTime}:00-08:00`).toISOString();
        return save(task, { repeatCount: undefined, repeatUnit: undefined, ...content, dueAt });
      },
    },
    {
      method: "DELETE",
      pattern: AGENT_TASK,
      reply: ({ pathname }) => {
        stored.delete(pathname.split("/").at(-1));
        return {};
      },
    },
  ]);
  return { ...wire, stored };
}

const site = async (context) => await fixture(context);

test("a due task is listed, started, and completed with the token that start printed", async (context) => {
  const workspace = await site(context);
  const wire = tasksApi({ tasks: [storedTask(), storedTask({ id: idOf(1), due: false })] });
  const listed = await runCommand(workspace, wire, ["tasks", "list", "--due"]);
  assert.deepEqual(listed.result.tasks.items.map((task) => task.id), [TASK_ID]);
  assert.equal(listed.result.timeZone, "America/Los_Angeles");
  assert.equal(listed.result.tasks.items[0].state, "scheduled");
  assert.deepEqual([listed.result.tasks.items[0].writtenBy, listed.result.tasks.items[0].writtenWithKey], ["Ada", false]);

  const started = await runCommand(workspace, wire, ["tasks", "start", TASK_ID]);
  assert.deepEqual([started.result.startToken, started.result.task.state], [START_TOKEN, "in_progress"]);
  assert.deepEqual([started.result.task.writtenBy, started.result.task.writtenWithKey], ["Ada", false]);
  const second = await runCommand(workspace, wire, ["tasks", "start", TASK_ID]);
  assert.deepEqual([second.exitCode, second.result.error.nextStep], [1, AGENT_TASK_REFUSALS.AGENT_TASK_ALREADY_STARTED]);
  assert.ok(!second.printed.includes(START_TOKEN));

  const completed = await runCommand(workspace, wire, ["tasks", "complete", TASK_ID, "--token", started.result.startToken]);
  assert.deepEqual([completed.exitCode, completed.result.task.state, completed.result.task.lastOutcome], [0, "completed", "completed"]);
  const late = await runCommand(workspace, wire, ["tasks", "complete", TASK_ID, "--token", START_TOKEN]);
  assert.deepEqual([late.exitCode, late.result.error.nextStep], [1, AGENT_TASK_REFUSALS.AGENT_TASK_WRONG_TOKEN]);
});

test("--failed reports the failed outcome", async (context) => {
  const wire = tasksApi({ tasks: [storedTask({ state: "AGENT_TASK_STATE_IN_PROGRESS" })] });
  const { result } = await runCommand(await site(context), wire, ["tasks", "complete", TASK_ID, "--failed", "--token", START_TOKEN]);
  assert.equal(result.task.lastOutcome, "failed");
});

test("the start token and the added id survive an output file that cannot be written", async (context) => {
  const workspace = await site(context);
  const wire = tasksApi({ tasks: [storedTask()] });
  const githubOutput = path.join(workspace.project, "missing");
  const started = await runCommand(workspace, wire, ["tasks", "start", TASK_ID], { githubOutput });
  assert.equal(started.exitCode, 1);
  assert.deepEqual([started.result.error.recovery.startToken, started.result.error.recovery.task.id], [START_TOKEN, TASK_ID]);
  const added = await runCommand(workspace, wire, ADD, { githubOutput });
  assert.deepEqual(added.result.error.recovery, { taskId: wire.matching("POST", AGENT_TASKS)[0].body.taskId });
});

test("tasks add sends its repeat rule, and a lost answer is repeated with the same id", async (context) => {
  const workspace = await site(context);
  await writeFile(path.join(workspace.project, "work.txt"), "- Open each page.\n- Fix it.\n");
  const wire = tasksApi({ create: [lostAnswer] });
  const command = [
    ...["tasks", "add", "--title", "Check links", "--instructions-file", "work.txt", "--at", "2027-01-04T09:00"],
    ...["--time-zone", "Europe/Paris", "--every", "2", "--unit", "week"],
  ];
  const lost = await runCommand(workspace, wire, command);
  const { taskId } = lost.result.error.recovery;
  const again = await runCommand(workspace, wire, [...command, "--id", taskId]);
  assert.deepEqual([again.exitCode, again.result.task.id, wire.stored.size], [0, taskId, 1]);
  assert.deepEqual(again.result.task.repeat, { every: 2, unit: "week" });
  assert.deepEqual(wire.matching("POST", AGENT_TASKS)[1].body, {
    taskId,
    title: "Check links",
    instructions: "- Open each page.\n- Fix it.",
    localTime: "2027-01-04T09:00",
    timeZone: "Europe/Paris",
    repeatCount: 2,
    repeatUnit: "AGENT_TASK_REPEAT_UNIT_WEEK",
  });
});

test("tasks update keeps what is not named, and adds, keeps, replaces and removes the repeat", async (context) => {
  const workspace = await site(context);
  const wire = tasksApi({ tasks: [storedTask()] });
  const update = async (...arguments_) => {
    const { exitCode, printed } = await runCommand(workspace, wire, ["tasks", "update", TASK_ID, ...arguments_]);
    assert.equal(exitCode, 0, printed);
    return wire.matching("POST", AGENT_TASK).at(-1).body;
  };
  const kept = {
    updatedAt: UPDATED_AT,
    title: "New title",
    instructions: "Open each page.",
    localTime: "2027-01-04T09:00",
    timeZone: "America/Los_Angeles",
  };
  assert.deepEqual(await update("--title", "New title"), kept);
  const weekly = { ...kept, repeatCount: 1, repeatUnit: "AGENT_TASK_REPEAT_UNIT_WEEK" };
  assert.deepEqual(await update("--every", "1", "--unit", "week"), weekly);
  assert.deepEqual(await update("--at", "2027-01-05T10:30"), { ...weekly, localTime: "2027-01-05T10:30" });
  assert.equal((await update("--every", "3", "--unit", "month")).repeatUnit, "AGENT_TASK_REPEAT_UNIT_MONTH");
  assert.deepEqual(await update("--no-repeat"), { ...kept, localTime: "2027-01-05T10:30" });
});

test("a repeated task that has run stops repeating at its next time", async (context) => {
  const repeated = storedTask({ id: idOf(7), repeatCount: 1, repeatUnit: "AGENT_TASK_REPEAT_UNIT_WEEK", due: false, dueAt: "2027-03-15T16:00:00Z" });
  const wire = tasksApi({ tasks: [repeated] });
  await runCommand(await site(context), wire, ["tasks", "update", idOf(7), "--no-repeat"]);
  const { localTime, repeatUnit } = wire.matching("POST", AGENT_TASK)[0].body;
  // Summer time has begun, and the local hour stays.
  assert.deepEqual([localTime, repeatUnit], ["2027-03-15T09:00", undefined]);
});

test("a task that changed after it was read is refused with its next step", async (context) => {
  const wire = api([
    { method: "GET", pattern: AGENT_TASK, reply: { task: storedTask() } },
    { method: "POST", pattern: AGENT_TASK, reply: () => refused("CHANGED") },
  ]);
  const { exitCode, result } = await runCommand(await site(context), wire, ["tasks", "update", TASK_ID, "--title", "New"]);
  assert.deepEqual([exitCode, result.error.nextStep], [1, AGENT_TASK_REFUSALS.AGENT_TASK_CHANGED]);
});

test("a task is shown, paused, resumed and deleted", async (context) => {
  const workspace = await site(context);
  const wire = tasksApi({ tasks: [storedTask({ repeatCount: 1, repeatUnit: "AGENT_TASK_REPEAT_UNIT_DAY" })] });
  const run = async (verb) => (await runCommand(workspace, wire, ["tasks", verb, TASK_ID])).result;
  const { task } = await run("show");
  assert.deepEqual([task.repeat, task.writtenBy, task.writtenWithKey], [{ every: 1, unit: "day" }, "Ada", false]);
  assert.equal((await run("pause")).task.paused, true);
  assert.equal((await run("resume")).task.paused, false);
  assert.equal((await run("delete")).deletedTaskId, TASK_ID);
  assert.equal(wire.stored.size, 0);
});

test("tasks list walks every page once", async (context) => {
  const workspace = await site(context);
  const wire = tasksApi({ tasks: Array.from({ length: 23 }, (_, number) => storedTask({ id: idOf(number) })) });
  const first = await runCommand(workspace, wire, ["tasks", "list"]);
  assert.equal(first.result.tasks.items.length, 20);
  const second = await runCommand(workspace, wire, ["tasks", "list", "--page-token", first.result.tasks.nextPageToken]);
  assert.equal(second.result.tasks.nextPageToken, undefined);
  const ids = [...first.result.tasks.items, ...second.result.tasks.items].map((task) => task.id);
  assert.deepEqual(ids, [...wire.stored.keys()]);
});

test("a due page too large to print is read again smaller, with the same token and filter", async (context) => {
  const workspace = await site(context);
  // Real instructions are at most 500 characters. The page is made too large with longer ones.
  const tasks = Array.from({ length: 44 }, (_, number) =>
    storedTask({ id: idOf(number), due: number % 11 !== 10, instructions: number >= 22 ? '語"\n'.repeat(800) : "short" }));
  const wire = tasksApi({ tasks });
  const list = async (...extra) => await runCommand(workspace, wire, ["tasks", "list", "--due", ...extra]);
  const { items, nextPageToken } = (await list()).result.tasks;
  const tooLarge = await list("--page-token", nextPageToken);
  assert.deepEqual([tooLarge.exitCode, tooLarge.result.error.code], [1, "output.too_large"]);
  assert.match(tooLarge.result.error.nextStep, /smaller --page-size/u);
  const ids = items.map((task) => task.id);
  for (let token = nextPageToken; token !== undefined;) {
    const { result } = await list("--page-token", token, "--page-size", "5");
    ids.push(...result.tasks.items.map((task) => task.id));
    token = result.tasks.nextPageToken;
  }
  assert.deepEqual(ids, tasks.filter((task) => task.due).map((task) => task.id));
});

test("not due and paused tasks are refused with their next step", async (context) => {
  const workspace = await site(context);
  for (const name of ["NOT_DUE", "PAUSED"]) {
    const wire = api([{ method: "POST", pattern: AGENT_TASK, reply: () => refused(name) }]);
    const { exitCode, result } = await runCommand(workspace, wire, ["tasks", "start", TASK_ID]);
    assert.deepEqual([exitCode, result.error.nextStep], [1, AGENT_TASK_REFUSALS[`AGENT_TASK_${name}`]]);
  }
});

test("a sign-in gets the Tasks capability", async (context) => {
  const workspace = await site(context);
  const signedIn = await signIn(workspace);
  const exchange = exchangeReporting(undefined, { capabilities: ["delegation.tasks"] });
  const wire = api([exchange, { method: "GET", pattern: AGENT_TASKS, reply: { tasks: [], timeZone: "UTC" } }]);
  const { exitCode, printed } = await runCommand(workspace, wire, ["tasks", "list"], {
    environment: { ...signedIn.environment, TAPROOT_SITE_KEY: undefined },
  });
  assert.equal(exitCode, 0, printed);
  assert.deepEqual(wire.calls[0].body.capabilities, ["delegation.tasks"]);
});

test("the configuration that help shows is one that the CLI reads", async (context) => {
  const workspace = await site(context);
  await writeFile(workspace.configPath, UNATTENDED_RUN.match(/\{.*\}/u)[0]);
  const wire = tasksApi();
  assert.equal((await runCommand(workspace, wire, ["tasks", "list"])).exitCode, 0);
});

test("a wrong tasks command exits 2 before any request", async (context) => {
  const workspace = await site(context);
  await writeFile(path.join(workspace.project, "large.txt"), "");
  await truncate(path.join(workspace.project, "large.txt"), 65 * 1024);
  // Windows has no mkfifo. There the path is a missing file, which is refused too.
  if (process.platform !== "win32") execFileSync("mkfifo", [path.join(workspace.project, "pipe")]);
  const fromFile = (file) => ["add", "--title", "x", "--at", "2027-01-04T09:00", "--instructions-file", file];
  const wire = api([]);
  for (
    const arguments_ of [
      ["add", "--title", "x", "--instructions", "x", "--at", "2027-01-04"],
      ["add", "--instructions", "x", "--at", "2027-01-04T09:00"],
      ["add", "--title", "x", "--at", "2027-01-04T09:00"],
      [...ADD.slice(1), "--every", "2"],
      [...ADD.slice(1), "--unit", "week"],
      [...ADD.slice(1), "--every", "0", "--unit", "week"],
      [...ADD.slice(1), "--every", "2", "--unit", "year"],
      fromFile("large.txt"),
      fromFile("pipe"),
      fromFile("missing.txt"),
      ["update", TASK_ID],
      ["update", TASK_ID, "--instructions", "x", "--instructions-file", "work.txt"],
      ["update", TASK_ID, "--every", "1"],
      ["update", TASK_ID, "--unit", "day"],
      ["update", TASK_ID, "--no-repeat", "--every", "1"],
      ["update", TASK_ID, "--no-repeat", "--unit", "day"],
      ["update", TASK_ID, "--no-repeat", "--every", "1", "--unit", "day"],
      ["complete", TASK_ID],
      ["start"],
      ["list", "--page-size", "101"],
    ]
  ) assert.equal((await runCommand(workspace, wire, ["tasks", ...arguments_])).exitCode, 2, arguments_.join(" "));
  assert.equal(wire.calls.length, 0);
});
