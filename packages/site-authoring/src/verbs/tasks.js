// `tasks list|show|add|update|start|complete|postpone|pause|resume|delete` (TR01631). The API owns every rule.
import { randomUUID } from "node:crypto";

import {
  completeAgentTask,
  createAgentTask,
  deleteAgentTask,
  getAgentTask,
  listAgentTasks,
  postponeAgentTask,
  setAgentTaskPaused,
  startAgentTask,
  updateAgentTask,
} from "../agent-tasks-api.js";
import { withRefusalGuidance } from "../api.js";
import {
  VERB_TASKS_ADD,
  VERB_TASKS_COMPLETE,
  VERB_TASKS_DELETE,
  VERB_TASKS_LIST,
  VERB_TASKS_PAUSE,
  VERB_TASKS_POSTPONE,
  VERB_TASKS_RESUME,
  VERB_TASKS_SHOW,
  VERB_TASKS_START,
  VERB_TASKS_UPDATE,
} from "../constants.js";
import { outcomeUnknown, SiteAuthoringError } from "../errors.js";
import { readTextFile } from "../option-files.js";
import { readFittingPage } from "../output.js";
import { localNow } from "../page-schedules.js";
import { openSession, successResult, warnIfExternalWritesPaused } from "../session.js";
import { DEFAULT_TASK_PAGE_SIZE } from "../social-task-options.js";

/** Opens the session, says so when writes are paused, and shapes the result. */
async function change(invocation, verb, work) {
  const session = await openSession(invocation);
  warnIfExternalWritesPaused(session, verb);
  const { client, siteId, onProgress } = session;
  return successResult(verb, siteId, await withRefusalGuidance(onProgress, verb, () => work(client, siteId)));
}

const instructionsOf = async ({ cwd, instructions, instructionsFile }) =>
  instructionsFile === undefined ? instructions : await readTextFile(cwd, "--instructions-file", instructionsFile);

const repeatOf = ({ every, unit }) => every === undefined ? undefined : { every, unit };

export async function tasksList(invocation) {
  const { due, pageSize = DEFAULT_TASK_PAGE_SIZE, pageToken } = invocation;
  const { client, siteId, onProgress } = await openSession(invocation);
  return await withRefusalGuidance(onProgress, VERB_TASKS_LIST, () =>
    readFittingPage(async () => successResult(VERB_TASKS_LIST, siteId, await listAgentTasks(client, siteId, { due, pageSize, pageToken }))));
}

export async function tasksShow(invocation) {
  const { client, siteId, onProgress } = await openSession(invocation);
  const task = await withRefusalGuidance(onProgress, VERB_TASKS_SHOW, () => getAgentTask(client, siteId, invocation.taskId));
  return successResult(VERB_TASKS_SHOW, siteId, { task });
}

export async function tasksAdd(invocation) {
  const { title, at, timeZone, createId } = invocation;
  const instructions = await instructionsOf(invocation);
  const taskId = createId ?? randomUUID();
  return await change(invocation, VERB_TASKS_ADD, async (client, siteId) => {
    try {
      return { task: await createAgentTask(client, siteId, taskId, { title, instructions, localTime: at, timeZone, repeat: repeatOf(invocation) }) };
    } catch (error) {
      if (error instanceof SiteAuthoringError && outcomeUnknown(error)) {
        error.withRecovery({ taskId }, `The task may be stored. Run the same command again with --id ${taskId}, which does not add it twice.`);
      }
      throw error;
    }
  });
}

/** A repeated task keeps its first time, which can be long past, so a task that stops repeating takes its next one. */
const keptTime = (stored, noRepeat) => noRepeat && stored.repeat ? localNow(stored.timeZone, stored.dueAt) : stored.localTime;

export async function tasksUpdate(invocation) {
  const { taskId, title, at, timeZone, noRepeat } = invocation;
  const instructions = await instructionsOf(invocation);
  return await change(invocation, VERB_TASKS_UPDATE, async (client, siteId) => {
    const stored = await getAgentTask(client, siteId, taskId);
    return {
      task: await updateAgentTask(client, siteId, taskId, {
        updatedAt: stored.updatedAt,
        title: title ?? stored.title,
        instructions: instructions ?? stored.instructions,
        localTime: at ?? keptTime(stored, noRepeat),
        timeZone: timeZone ?? stored.timeZone,
        repeat: noRepeat ? undefined : repeatOf(invocation) ?? stored.repeat,
      }),
    };
  });
}

export async function tasksStart(invocation) {
  return await change(invocation, VERB_TASKS_START, (client, siteId) => startAgentTask(client, siteId, invocation.taskId));
}

export async function tasksComplete(invocation) {
  const { taskId, startToken, failed = false } = invocation;
  return await change(invocation, VERB_TASKS_COMPLETE, async (client, siteId) => ({
    task: await completeAgentTask(client, siteId, taskId, { startToken, failed }),
  }));
}

export async function tasksPostpone(invocation) {
  const { taskId, startToken, until, tomorrow } = invocation;
  return await change(invocation, VERB_TASKS_POSTPONE, (client, siteId) => postponeAgentTask(client, siteId, taskId, { startToken, until, tomorrow }));
}

const setPaused = (verb, paused) => async (invocation) =>
  await change(invocation, verb, async (client, siteId) => ({
    task: await setAgentTaskPaused(client, siteId, invocation.taskId, paused),
  }));

export const tasksPause = setPaused(VERB_TASKS_PAUSE, true);
export const tasksResume = setPaused(VERB_TASKS_RESUME, false);

export async function tasksDelete(invocation) {
  return await change(invocation, VERB_TASKS_DELETE, async (client, siteId) => {
    await deleteAgentTask(client, siteId, invocation.taskId);
    return { deletedTaskId: invocation.taskId };
  });
}
