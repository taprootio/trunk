// What to do about each refusal of a task for AI tools (TR01631). The help topic prints this table.
import { CLI_BINARY_NAME } from "./constants.js";

const run = (command) => `'${CLI_BINARY_NAME} ${command}'`;

/** The next step for each refusal, by the API's error field. */
export const AGENT_TASK_REFUSALS = Object.freeze({
  AGENT_TASK_NOT_DUE: `Do not do the task yet. dueAt in ${run("tasks show <id>")} says when it can be started.`,
  AGENT_TASK_PAUSED: `Do not do the task. Run ${run("tasks show <id>")} and read task.pausedByTaproot. When it is true, tell the owner, `
    + `with ${run("notify")} when nobody is at the computer, ` + "and do not resume the task or change its time unless the owner asks.",
  AGENT_TASK_ALREADY_STARTED: "Another tool has this task. Do not do it. Start another task that is due.",
  AGENT_TASK_WRONG_TOKEN: "Use the token that your last start of this task printed. If you did, this run is over: the task was "
    + "completed, put back, reset, changed or started again. Do not start it only to complete it.",
  AGENT_TASK_CHANGED: `Read the task with ${run("tasks show <id>")}, then decide again what to change.`,
  AGENT_TASK_IN_PROGRESS: "Wait until the tool that started the task completes it or puts it back, or ask a manager to reset the task in the app.",
  AGENT_TASK_COMPLETED: `This one-time task is done. Add a new one with ${run("tasks add")} to do it again.`,
  AGENT_TASK_TIME_PAST: "Give --at a later time.",
  AGENT_TASK_TIME_INVALID: "Give --at or --until a real date and time as YYYY-MM-DDTHH:mm.",
  AGENT_TASK_POSTPONE_TIME_RANGE: "Give --until a time from 15 minutes to 30 days from now, on the clock of the task's timeZone.",
  AGENT_TASK_TIME_ZONE_INVALID: "Give --time-zone a name such as America/New_York, or leave it out: a new task uses the site's "
    + "time zone, and a changed task keeps its own.",
  AGENT_TASK_REPEAT_INVALID: "Give --every a smaller number.",
  AGENT_TASK_TITLE_INVALID: "Give a title of 1 to 80 characters, with no NUL character.",
  AGENT_TASK_INSTRUCTIONS_INVALID: "Give instructions of 1 to 500 characters, with no NUL character.",
  AGENT_TASK_ID_USED: `Look at the task with ${run("tasks show <id>")}. If it is not this one, leave out --id to add a new task.`,
  AGENT_TASK_OPEN_LIMIT: "Wait until a one-time task is completed, or delete a task that is not completed and not needed with "
    + `${run("tasks delete <id>")}.`,
  AGENT_TASK_NOT_FOUND: `Find the task's id with ${run("tasks list")}.`,
  AGENT_TASK_NOT_SUPPORTED: "Tasks for AI tools need a Standard site.",
  AGENT_TASK_CREDENTIAL_HAS_NO_PERSON: "Set TAPROOT_SITE_KEY to a new site authoring key that a person made, or unset it and run "
    + `${run("login")}.`,
});
