import { createInterface } from "node:readline/promises";

import { SiteAuthoringError } from "./errors.js";
import { parseJsonWithDuplicateGuard } from "./json-guard.js";
import { getStructuredData, setStructuredData } from "./structured-data-api.js";
import { readJsonFile, structuredDataObject, validateStructuredData } from "./structured-data.js";
import catalogue from "./_shared/place-structured-data-questions.json" with { type: "json" };
import rules from "./_shared/structured-data-rules.json" with { type: "json" };

const ACCESSIBILITY_TYPE = "LocationFeatureSpecification";
const questionsByCategory = new Map(
  Object.entries(catalogue.categories).map(([category, questions]) => [category.toLowerCase(), questions]),
);
const categoryQuestions = [...questionsByCategory.values()].flat();
const propertyCategories = new Map(
  Object.entries(rules.placePropertyCategories).map(([key, categories]) => [
    key,
    new Set(categories.map((category) => category.toLowerCase())),
  ]),
);

function answerId(question) {
  return question.id ?? question.key;
}

function visibleQuestions(questions) {
  return questions.map(({ id, key, ...question }) => ({ key: id ?? key, ...question }));
}

function namedAmenity(question, item) {
  return item?.["@type"] === ACCESSIBILITY_TYPE && item.name === question.name;
}

function amenities(value) {
  return Array.isArray(value) ? value : structuredDataObject(value) ? [value] : [];
}

function questionsFor(category, patch) {
  const normalizedCategory = category.trim().toLowerCase();
  const active = [...catalogue.common, ...(questionsByCategory.get(normalizedCategory) ?? [])];
  const activeIds = new Set(active.map(answerId));
  const describeQuestion = (question) => {
    const answer = question.kind === "amenity"
      ? amenities(patch[question.key]).find((item) => namedAmenity(question, item))?.value
      : patch[question.key];
    const allowedCategories = propertyCategories.get(question.key);
    const inactive = allowedCategories !== undefined && !allowedCategories.has(normalizedCategory);
    return { ...question, ...(answer === undefined ? {} : { answer }), ...(inactive ? { inactive: true } : {}) };
  };
  return [
    ...active.map(describeQuestion),
    ...categoryQuestions.filter((question) => !activeIds.has(answerId(question))).map(describeQuestion)
      .filter(({ answer }) => answer !== undefined),
  ];
}

function invalidAnswer(key) {
  return new SiteAuthoringError("structured_data.answer_invalid", "Use the value type listed for this place question, or null to clear it.", {
    field: key === undefined ? "answers" : `answers.${key}`,
  });
}

function inactiveAnswer(key) {
  return new SiteAuthoringError("structured_data.answer_invalid", "This saved answer is outside the current category. Use null to clear it.", {
    field: `answers.${key}`,
  });
}

function updateAnswers(patch, questions, answers) {
  if (!structuredDataObject(answers)) throw invalidAnswer();
  const byId = new Map(questions.map((question) => [answerId(question), question]));
  const next = { ...patch };
  for (const [id, answer] of Object.entries(answers)) {
    const question = byId.get(id);
    if (question === undefined) throw invalidAnswer();
    if (question.inactive && answer !== null) throw inactiveAnswer(id);
    const { key, kind } = question;
    const valid = answer === null
      || ((kind === "website" || kind === "text") && typeof answer === "string")
      || (kind === "textList" && Array.isArray(answer) && answer.every((item) => typeof item === "string"))
      || ((kind === "boolean" || kind === "amenity") && typeof answer === "boolean");
    if (!valid) throw invalidAnswer(id);
    if (kind === "amenity") {
      const existing = amenities(next[key]);
      const index = existing.findIndex((item) => namedAmenity(question, item));
      if (answer === null && index < 0) continue;
      const siblings = existing.filter((item) => !namedAmenity(question, item));
      if (answer !== null) {
        const named = { ...(existing[index] ?? {}), "@type": ACCESSIBILITY_TYPE, name: question.name, value: answer };
        siblings.splice(index < 0 ? siblings.length : index, 0, named);
      }
      if (siblings.length > 0) next[key] = siblings;
      else if (index >= 0) delete next[key];
    } else if (answer === null) {
      delete next[key];
    } else {
      next[key] = typeof answer === "string" ? answer.trim()
        : Array.isArray(answer) ? answer.map(item => item.trim())
        : answer;
    }
  }
  return validateStructuredData(next, "site-place");
}

async function promptAnswers(questions, invocation) {
  if (invocation.promptPlaceAnswers) return await invocation.promptPlaceAnswers(questions);
  const input = process.stdin;
  const output = invocation.promptOutput ?? process.stderr;
  if (!input.isTTY || !output.isTTY) {
    throw new SiteAuthoringError("structured_data.terminal_required",
      "--interactive needs a terminal. Use --answers with a JSON file in scripts.", { field: "interactive", exitCode: 2 });
  }

  const prompt = createInterface({ input, output });
  const answers = {};
  try {
    for (const { key: id, kind, label, answer, inactive } of questions) {
      const hint = kind === "textList" ? 'one cuisine or a JSON list like ["Filipino","Latin"]'
        : kind === "boolean" || kind === "amenity" ? "yes or no" : "text";
      const current = answer === undefined ? "" : ` (saved: ${JSON.stringify(answer)})`;
      const directions = inactive ? "Enter skips, /clear removes" : `${hint}, Enter skips, /clear removes`;
      const promptLabel = inactive ? `${label} from an earlier category` : label;
      const reply = (await prompt.question(`${promptLabel}${current} [${directions}]: `, { signal: invocation.signal })).trim();
      if (reply === "") continue;
      if (reply === "/clear") answers[id] = null;
      else if (inactive) throw inactiveAnswer(id);
      else if (kind === "textList") {
        try {
          answers[id] = reply.startsWith("[") ? JSON.parse(reply) : [reply];
        } catch {
          throw invalidAnswer(id);
        }
      }
      else if (kind === "boolean" || kind === "amenity") {
        if (!["yes", "no"].includes(reply.toLowerCase())) throw invalidAnswer(id);
        answers[id] = reply.toLowerCase() === "yes";
      } else answers[id] = reply;
    }
  } finally {
    prompt.close();
  }
  return answers;
}

export async function placeDetails(session, placeId, invocation = {}) {
  const { client, siteId } = session;
  const state = await getStructuredData(client, siteId, "site-place", placeId);
  const category = state.effectivePlaceCategory ?? "Other";
  let { structuredData, revision } = state;
  let questions = questionsFor(category, structuredData);
  let answers;
  if (invocation.placeAnswersFile !== undefined) {
    answers = parseJsonWithDuplicateGuard(await readJsonFile(invocation.cwd, invocation.placeAnswersFile), {
      onDuplicate: (key, path) => invalidAnswer(path.length === 1 && questions.some((question) => answerId(question) === key) ? key : undefined),
      onInvalid: () => invalidAnswer(),
    });
  } else if (invocation.placeInteractive) {
    answers = await promptAnswers(visibleQuestions(questions), invocation);
  }
  if (answers !== undefined && (!structuredDataObject(answers) || Object.keys(answers).length > 0)) {
    ({ structuredData, revision } = await setStructuredData(
      client, siteId, "site-place", placeId, updateAnswers(structuredData, questions, answers), { expectedRevision: revision },
    ));
    questions = questionsFor(category, structuredData);
  }
  return {
    placeId,
    category,
    revision,
    questions: visibleQuestions(questions),
  };
}
