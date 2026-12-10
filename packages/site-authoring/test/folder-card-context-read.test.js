import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { GENERATED_PAGE_KIND_FOLDER_INDEX } from "../src/typed-pages.js";
import { SiteAuthoringError } from "../src/errors.js";
import { readWorkspaceFolderCardContexts } from "../src/workspace-context-usage.js";
import { recordWorkspaceReads } from "../src/workspace-ledger.js";

const FILE = "pages/recipes/index.json";

async function workspace(contents) {
  const dir = await mkdtemp(path.join(tmpdir(), "folder-card-"));
  await mkdir(path.join(dir, "pages/recipes"), { recursive: true });
  await writeFile(path.join(dir, FILE), contents);
  return dir;
}

const manifest = { pages: [{ file: FILE, path: "/recipes", generated: { kind: GENERATED_PAGE_KIND_FOLDER_INDEX } }] };

test("an unreadable folder source names nothing instead of failing the run", async () => {
  const dir = await workspace("not json");
  try {
    assert.deepEqual(await readWorkspaceFolderCardContexts(dir, manifest), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a folder source that moves while the plan reads it still fails the plan", async () => {
  const dir = await workspace(JSON.stringify({ data: { cardContext: "warm" } }));
  try {
    await assert.rejects(
      recordWorkspaceReads(async () => {
        await readWorkspaceFolderCardContexts(dir, manifest);
        await writeFile(path.join(dir, FILE), JSON.stringify({ data: { cardContext: "cool" } }));
        await readWorkspaceFolderCardContexts(dir, manifest);
      }),
      (error) => error instanceof SiteAuthoringError && error.code === "plan.workspace_changed",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
