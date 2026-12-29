// Requests for tasks for AI tools (TR01631), and what the CLI prints of each answer.
import { query, requireObject, sitePath } from "./api.js";
import { present, wireText, wireWord } from "./page-schedules.js";

const CONTRACT = "api.task_contract";
const UNIT_PREFIX = "AGENT_TASK_REPEAT_UNIT_";
const OUTCOME_PREFIX = "AGENT_TASK_OUTCOME_";

function agentTask(value) {
  const task = requireObject(value, CONTRACT, "task");
  const unit = wireWord(task.repeatUnit, UNIT_PREFIX);
  return {
    id: wireText(task.id),
    title: wireText(task.title),
    instructions: wireText(task.instructions),
    writtenBy: wireText(task.writtenByName),
    writtenWithKey: task.writtenWithKey === true,
    state: wireWord(task.state, "AGENT_TASK_STATE_"),
    due: task.due === true,
    paused: task.paused === true,
    pausedByTaproot: task.pausedByTaproot === true,
    unfinishedRuns: task.unfinishedRuns ?? 0,
    dueAt: wireText(task.dueAt),
    localTime: wireText(task.localTime),
    timeZone: wireText(task.timeZone),
    ...(unit === "" ? {} : { repeat: { every: task.repeatCount, unit } }),
    ...present({
      startedAt: wireText(task.startedAt),
      lastCompletedAt: wireText(task.lastCompletedAt),
      lastOutcome: wireWord(task.lastOutcome, OUTCOME_PREFIX),
    }),
    updatedAt: wireText(task.updatedAt),
  };
}

/** What a create and an update both send. A task without a repeat rule sends neither repeat field. */
function draft({ title, instructions, localTime, timeZone, repeat }) {
  return {
    title,
    instructions,
    localTime,
    ...(timeZone === undefined ? {} : { timeZone }),
    ...(repeat === undefined ? {} : { repeatCount: repeat.every, repeatUnit: UNIT_PREFIX + repeat.unit.toUpperCase() }),
  };
}

const taskPath = (siteId, taskId, action = "") => sitePath(siteId, `agent-tasks/${taskId}${action}`);
const post = async (client, path, body) => await client.request(path, { method: "POST", body });

export async function listAgentTasks(client, siteId, { due, pageSize, pageToken }) {
  const search = query([["dueOnly", due], ["pageSize", pageSize], ["pageToken", pageToken]]);
  const response = requireObject(await client.request(sitePath(siteId, `agent-tasks${search}`)), CONTRACT, "tasks");
  return {
    timeZone: wireText(response.timeZone),
    tasks: { items: (response.tasks ?? []).map(agentTask), ...present({ nextPageToken: wireText(response.nextPageToken) }) },
  };
}

export async function getAgentTask(client, siteId, taskId) {
  return agentTask((await client.request(taskPath(siteId, taskId)))?.task);
}

export async function createAgentTask(client, siteId, taskId, task) {
  return agentTask((await post(client, sitePath(siteId, "agent-tasks"), { taskId, ...draft(task) }))?.task);
}

/** `updatedAt` goes back exactly as it was read, so that a newer change is not replaced. */
export async function updateAgentTask(client, siteId, taskId, task) {
  return agentTask((await post(client, taskPath(siteId, taskId), { updatedAt: task.updatedAt, ...draft(task) }))?.task);
}

export async function startAgentTask(client, siteId, taskId) {
  const response = await post(client, taskPath(siteId, taskId, "/start"), {});
  return { task: agentTask(response?.task), startToken: wireText(response?.startToken) };
}

export async function completeAgentTask(client, siteId, taskId, { startToken, failed }) {
  const outcome = `${OUTCOME_PREFIX}${failed ? "FAILED" : "COMPLETED"}`;
  return agentTask((await post(client, taskPath(siteId, taskId, "/complete"), { startToken, outcome }))?.task);
}

/** With no choice, Taproot picks the time. */
export async function postponeAgentTask(client, siteId, taskId, { startToken, until, tomorrow }) {
  const choice = { ...(until === undefined ? {} : { localTime: until }), ...(tomorrow ? { nextDay: true } : {}) };
  const response = await post(client, taskPath(siteId, taskId, "/postpone"), { startToken, ...choice });
  return { task: agentTask(response?.task), runSkipped: response?.runSkipped === true };
}

export async function setAgentTaskPaused(client, siteId, taskId, paused) {
  return agentTask((await post(client, taskPath(siteId, taskId, "/paused"), { paused }))?.task);
}

export async function deleteAgentTask(client, siteId, taskId) {
  await client.request(taskPath(siteId, taskId), { method: "DELETE" });
}
