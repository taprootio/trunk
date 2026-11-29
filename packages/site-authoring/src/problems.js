import { SiteAuthoringError } from "./errors.js";

/**
 * Collecting problems instead of stopping at the first (TR01002, TR00823).
 *
 * A check that runs over a whole workspace reports every refusal it finds, so
 * an importer fixing hundreds of converted pages learns them all in one run.
 * Only `SiteAuthoringError`s are collected: anything else is a defect, and
 * hiding it inside a list would turn a crash into a refusal.
 */

/** The parts of a workspace a check reports a problem against. */
export const CHECK_AREA = Object.freeze({
  media: "media",
  pages: "pages",
  presentation: "presentation",
  footer: "footer",
  navigation: "navigation",
  redirects: "redirects",
  forms: "forms",
});

// Kept off the JSON so a problem serializes as plain data, but remembered so a
// single refusal can be rethrown exactly as it was raised.
const SOURCE = Symbol("source error");

function withContext(problem, context, error) {
  const located = {
    ...(context.area === undefined ? {} : { area: context.area }),
    ...(context.file === undefined || problem.file !== undefined ? {} : { file: context.file }),
    ...problem,
  };
  if (located.field === located.file) delete located.field;
  Object.defineProperty(located, SOURCE, { value: error });
  return located;
}

/** The problems one refusal stands for: its own list when it carries one, otherwise itself. */
export function problemsOf(error, context = {}) {
  const own = Array.isArray(error.problems) && error.problems.length > 0
    ? error.problems
    : [{
      code: error.code,
      ...(error.field === undefined ? {} : { field: error.field }),
      ...(error.rule === undefined ? {} : { rule: error.rule }),
      ...(Number.isSafeInteger(error.markdownLine) ? { line: error.markdownLine } : {}),
      message: error.message,
    }];
  return own.map((problem) => withContext(problem, context, error));
}

/**
 * Names `file` on every problem the refusal carries that has no file yet, so a lone bad page is rethrown as raised
 * and still says where it is. The pre-truncation count survives: `withProblems` resets it to the kept length.
 * Returns the error unchanged when it carries no list.
 */
export function attachProblemsFile(error, file) {
  if (!(error instanceof SiteAuthoringError) || !Array.isArray(error.problems) || error.problems.length === 0) return error;
  const count = error.problemCount;
  error.withProblems(error.problems.map((problem) => (problem.file === undefined ? { ...problem, file } : problem)));
  if (Number.isSafeInteger(count) && count > error.problems.length) error.problemCount = count;
  return error;
}

// A workspace-wide list stops keeping rows at this many; the rest are only counted. It matches the per-error cap in
// errors.js, so a realistic workspace's output is unchanged and a huge one stays bounded in memory.
const MAXIMUM_RETAINED_PROBLEMS = 5_000;

// What a list dropped past the cap: how many rows, how many distinct refusals only the dropped rows came from (and
// the rows those refusals dropped past their own cap), and each file's first code. Refusals are never held, so the
// digest stays small however large the workspace is.
const OMITTED = Symbol("omitted problems");

function omittedOf(list) {
  if (list[OMITTED] === undefined) {
    Object.defineProperty(list, OMITTED, {
      value: { count: 0, sourceCount: 0, sourceExtra: 0, seen: new WeakSet(), retained: undefined, firstCodes: new Map(), areas: new Set() },
    });
  }
  return list[OMITTED];
}

function keyOf(problem) {
  return problem.file ?? problem.area ?? "";
}

/** The files and refusals the list's retained rows already stand for. Built when the first row is dropped. */
function retainedOf(list, omitted) {
  if (omitted.retained === undefined) {
    const keys = new Set();
    const sources = new WeakSet();
    for (const problem of list) {
      keys.add(keyOf(problem));
      if (problem[SOURCE] !== undefined) sources.add(problem[SOURCE]);
    }
    omitted.retained = { keys, sources };
  }
  return omitted.retained;
}

function noteOmitted(list, problem) {
  const omitted = omittedOf(list);
  const retained = retainedOf(list, omitted);
  omitted.count += 1;
  if (problem.area !== undefined) omitted.areas.add(problem.area);
  const source = problem[SOURCE];
  if (source !== undefined && !retained.sources.has(source) && !omitted.seen.has(source)) {
    omitted.seen.add(source);
    omitted.sourceCount += 1;
    omitted.sourceExtra += sourceOmissions(source);
  }
  const key = keyOf(problem);
  if (!retained.keys.has(key) && !omitted.firstCodes.has(key)) {
    omitted.firstCodes.set(key, { code: problem.code, area: problem.area, file: problem.file });
  }
}

/** The rows one refusal dropped past its own cap. */
function sourceOmissions(source) {
  const kept = Array.isArray(source?.problems) ? source.problems.length : 0;
  return Number.isSafeInteger(source?.problemCount) && source.problemCount > kept ? source.problemCount - kept : 0;
}

/** Appends one problem, or counts it once the list holds the cap. */
function addProblem(target, item) {
  if (target.length < MAXIMUM_RETAINED_PROBLEMS) target.push(item);
  else noteOmitted(target, item);
}

/**
 * Appends every item of `items` to `target`, keeping at most the cap and counting the rest. Looping rather than
 * spreading also avoids the RangeError a spread push throws past a few hundred thousand arguments. Whatever
 * `items` had already dropped carries over.
 */
export function appendAll(target, items) {
  for (const item of items) addProblem(target, item);
  const carried = items[OMITTED];
  if (carried !== undefined) {
    const omitted = omittedOf(target);
    const keys = new Set(target.map(keyOf));
    omitted.count += carried.count;
    omitted.sourceCount += carried.sourceCount;
    omitted.sourceExtra += carried.sourceExtra;
    for (const area of carried.areas) omitted.areas.add(area);
    for (const [key, entry] of carried.firstCodes) {
      if (!keys.has(key) && !omitted.firstCodes.has(key)) omitted.firstCodes.set(key, entry);
    }
  }
  return target;
}

/** The first code of every file whose problems the list dropped, for a digest that notices them change. */
export function omittedProblemDigest(list) {
  return [...(list[OMITTED]?.firstCodes ?? [])].map(([key, entry]) => [key, entry.code]);
}

/** The areas any dropped row belonged to, so a step blocked only by dropped rows is still blocked. */
export function omittedAreas(list) {
  return list[OMITTED]?.areas ?? new Set();
}

/** The first code and area of each file the list dropped every problem of, for a check that reports per file. */
export function omittedFileCodes(list) {
  return [...(list[OMITTED]?.firstCodes ?? [])].map(([, entry]) => entry).filter((entry) => entry.file !== undefined);
}

/** How many distinct refusals the list stands for, retained or dropped. */
function sourceTotal(list) {
  const retained = new Set(list.map((problem) => problem[SOURCE]).filter((source) => source !== undefined));
  return retained.size + (list[OMITTED]?.sourceCount ?? 0);
}

/**
 * How many problems the list stands for: its rows, the rows it dropped past the cap, and the rows each refusal
 * dropped past its own cap.
 */
export function problemTotal(list) {
  const retained = new Set(list.map((problem) => problem[SOURCE]).filter((source) => source !== undefined));
  let omitted = (list[OMITTED]?.count ?? 0) + (list[OMITTED]?.sourceExtra ?? 0);
  for (const source of retained) omitted += sourceOmissions(source);
  return list.length + omitted;
}

/** Attaches `problems` to `error` with the full count, not the retained length. */
export function withFullProblems(error, problems) {
  error.withProblems(problems);
  error.problemCount = problemTotal(problems);
  return error;
}

/**
 * Runs `action`, adding its refusal to `problems` instead of throwing. Returns
 * the action's value, or undefined when it refused.
 */
export async function collectProblems(problems, context, action) {
  try {
    return await action();
  } catch (error) {
    if (!(error instanceof SiteAuthoringError)) throw error;
    appendAll(problems, problemsOf(error, context));
    return undefined;
  }
}

/**
 * One refusal for a list of problems. When they all came from one refusal it
 * is rethrown as raised, alternatives and differences included, so a check
 * that finds one problem fails exactly as it did before problems were
 * collected. Otherwise the code, message and field are the first refusal's and
 * `error.problems` lists every problem.
 */
export function problemsError(problems, summary) {
  const [first] = problems;
  if (sourceTotal(problems) === 1 && problems.every((problem) => problem[SOURCE] === first[SOURCE])) {
    return first[SOURCE];
  }
  const total = problemTotal(problems);
  const merged = new SiteAuthoringError(
    first[SOURCE]?.code ?? first.code,
    `${summary}: ${total} problems. First: ${first[SOURCE]?.message ?? first.message}`,
    { field: first[SOURCE]?.field ?? first.field ?? first.file },
  ).withProblems(problems);
  merged.problemCount = total;
  return merged;
}

// A whole-workspace check can find thousands of problems. A JSON result keeps
// as many as fit well inside its 64 KiB bound; stderr lists them all.
const PROBLEM_BUDGET_BYTES = 40 * 1024;

/** The leading items whose JSON fits `budget` bytes. */
export function withinByteBudget(items, budget) {
  const kept = [];
  let bytes = 0;
  for (const item of items) {
    bytes += Buffer.byteLength(JSON.stringify(item), "utf8") + 1;
    if (bytes > budget) break;
    kept.push(item);
  }
  return kept;
}

/** The leading problems that fit the result's byte budget, or a smaller one. */
export function problemsWithinBudget(problems, budget = PROBLEM_BUDGET_BYTES) {
  return withinByteBudget(problems, Math.min(budget, PROBLEM_BUDGET_BYTES));
}

/**
 * Under `apply`, a step refuses to send what its plan did not list: an input
 * edited, or a site state changed, while an earlier step ran was never reviewed.
 */
export function planStale(subject, field) {
  return new SiteAuthoringError(
    "apply.plan_stale",
    `${subject} changed after the plan was made, so this step stopped before sending it. Run 'taproot-site plan' again and `
      + "apply the new planHash.",
    { field },
  );
}

/** Throws when `problems` is not empty. */
export function refuseProblems(problems, summary) {
  if (problems.length > 0) throw problemsError(problems, summary);
}
