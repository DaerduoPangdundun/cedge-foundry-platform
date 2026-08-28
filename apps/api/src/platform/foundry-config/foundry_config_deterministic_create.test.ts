import assert from "node:assert/strict";
import test from "node:test";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  createFoundryConfigDraft,
  createFoundryConfigDrafts,
  getFoundryConfigWorkspace,
  listFoundryConfigDrafts,
  planFoundryConfigDraftCreation
} from "./foundry_config.js";

test("plans a deterministic draft without mutating persistence", async () => {
  const persistence = createMemoryPlatformPersistence();
  const plan = await planFoundryConfigDraftCreation(
    "unused",
    {
      kind: "workspace",
      title: "Planned draft",
      createdBy: "installer",
      projectId: "project-one",
      payload: { installationId: "installation-one" }
    },
    {},
    persistence,
    {},
    { deterministicDraftId: "marketplace-draft-planned-one" }
  );

  assert.equal(plan.reused, false);
  assert.equal((await listFoundryConfigDrafts(
    "unused", { projectId: "project-one" }, {}, persistence
  )).length, 0);

  await persistence.writeBatch(plan.operations);
  assert.equal((await listFoundryConfigDrafts(
    "unused", { projectId: "project-one" }, {}, persistence
  )).length, 1);
});

test("replays a deterministic draft create without duplicating audit state", async () => {
  const persistence = createMemoryPlatformPersistence();
  const request = {
    kind: "workspace" as const,
    title: "Deterministic draft",
    createdBy: "installer",
    projectId: "project-one",
    payload: { installationId: "installation-one", value: 1 },
    notes: ["Created by a resumable operation."]
  };
  const options = { deterministicDraftId: "marketplace-draft-stable-one" };

  const first = await createFoundryConfigDraft(
    "unused", request, {}, persistence, {}, options
  );
  const replay = await createFoundryConfigDraft(
    "unused", request, {}, persistence, {}, options
  );

  assert.equal(replay.draft.draftId, first.draft.draftId);
  assert.equal((await listFoundryConfigDrafts(
    "unused", { projectId: "project-one" }, {}, persistence
  )).length, 1);
});

test("creates a batch of governed drafts in one persistence write", async () => {
  const persistence = createMemoryPlatformPersistence();
  const writeBatch = persistence.writeBatch.bind(persistence);
  let writes = 0;
  let operationCount = 0;
  persistence.writeBatch = async (operations) => {
    writes += 1;
    operationCount = operations.length;
    await writeBatch(operations);
  };
  const result = await createFoundryConfigDrafts(
    "unused",
    ["one", "two"].map((suffix) => ({
      kind: "workspace" as const,
      title: `Batch draft ${suffix}`,
      createdBy: "batch-importer",
      projectId: "project-one",
      payload: { suffix }
    })),
    {},
    persistence
  );
  assert.equal(result.drafts.length, 2);
  assert.equal(writes, 1);
  assert.equal(operationCount, 4);
  assert.equal((await listFoundryConfigDrafts(
    "unused", { projectId: "project-one" }, {}, persistence
  )).length, 2);
});

test("rejects a deterministic draft ID reused for different content", async () => {
  const persistence = createMemoryPlatformPersistence();
  const options = { deterministicDraftId: "marketplace-draft-stable-conflict" };
  const request = {
    kind: "workspace" as const,
    title: "Deterministic draft",
    createdBy: "installer",
    projectId: "project-one",
    payload: { installationId: "installation-one", value: 1 }
  };

  await createFoundryConfigDraft("unused", request, {}, persistence, {}, options);

  await assert.rejects(
    createFoundryConfigDraft(
      "unused",
      { ...request, payload: { ...request.payload, value: 2 } },
      {},
      persistence,
      {},
      options
    ),
    /already bound to a different request/
  );
});

test("workspace includes more than the legacy twenty-draft authoring window", async () => {
  const persistence = createMemoryPlatformPersistence();
  for (let index = 0; index < 25; index += 1) {
    await createFoundryConfigDraft("unused", {
      kind: "workspace",
      title: `Large ontology draft ${index}`,
      createdBy: "ontology-author",
      projectId: "project-large-ontology",
      payload: { index }
    }, {}, persistence);
  }

  const workspace = await getFoundryConfigWorkspace(
    "unused",
    {},
    persistence,
    { projectId: "project-large-ontology" }
  );

  assert.equal(workspace.drafts.length, 25);
  assert.equal(workspace.summary.total, 25);
  assert.deepEqual(
    new Set(workspace.drafts.map((draft) => draft.payload.index)),
    new Set(Array.from({ length: 25 }, (_, index) => index))
  );
});
