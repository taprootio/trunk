import { withRefusalGuidance } from "../api.js";
import { VERB_VALIDATE } from "../constants.js";
import { SiteAuthoringError } from "../errors.js";
import { openSession, successResult } from "../session.js";
import { checkPageStructuredDataTarget, getStructuredData, NEW_AUTHORING_PAGE, setStructuredData } from "../structured-data-api.js";
import { readStructuredDataFile, STRUCTURED_DATA_TARGETS } from "../structured-data.js";
import { PLACE_ID } from "./places.js";

export async function validateStructuredDataFile(invocation) {
  if (!Object.hasOwn(STRUCTURED_DATA_TARGETS, invocation.structuredDataTarget)) {
    throw new SiteAuthoringError("structured_data.target_invalid", "Choose --target site-place or --target page.",
      { field: "target", exitCode: 2 });
  }
  const { structuredDataFile, structuredDataTarget } = invocation;
  await readStructuredDataFile(invocation.cwd, structuredDataFile, structuredDataTarget);
  return successResult(VERB_VALIDATE, undefined, { target: structuredDataTarget, file: structuredDataFile, valid: true, offline: true });
}

export async function structuredDataCommand(invocation) {
  const target = invocation.verb.startsWith("places ") ? "site-place" : "page";
  const action = invocation.verb.split(" ").at(-1);
  const [id, file, ...extra] = invocation.patchArguments ?? [];
  if (typeof id !== "string" || !PLACE_ID.test(id) || id === NEW_AUTHORING_PAGE
    || extra.length !== 0 || (action === "set" ? typeof file !== "string" || file === "" : file !== undefined)) {
    throw new SiteAuthoringError("structured_data.arguments_invalid",
      action === "set" ? "Supply a canonical lowercase UUID and a JSON file." : "Supply one canonical lowercase UUID.",
      { field: "targetId", exitCode: 2 });
  }
  const patch = action === "set" ? await readStructuredDataFile(invocation.cwd, file, target) : {};
  const { client, siteId, onProgress } = await openSession(invocation);
  return await withRefusalGuidance(onProgress, "structured data", async () => {
    if (target === "page" && invocation.dryRun) {
      await checkPageStructuredDataTarget(client, siteId, id);
    }
    const { structuredData, revision } = action === "get"
      ? await getStructuredData(client, siteId, target, id)
      : await setStructuredData(client, siteId, target, id, patch, {
        expectedRevision: invocation.patchRevision, validateOnly: invocation.dryRun,
      });
    return successResult(invocation.verb, siteId, {
      target, targetId: id, structuredData, revision, ...(invocation.dryRun ? { dryRun: true } : {}),
    });
  });
}
