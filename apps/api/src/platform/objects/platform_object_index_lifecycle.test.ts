import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { ontologyVersionActivationOperation } from "../../ontology/lifecycle/ontology_lifecycle_model.js";
import {
  ontologyObjectIndexRebuildJobId,
  readActiveOntologyObjectIndex,
  reconcileActiveOntologyObjectIndex
} from "./platform_object_index_lifecycle.js";

describe("ontology Object Index lifecycle", () => {
  it("reconciles a missing version-bound rebuild idempotently", async () => {
    const persistence = createMemoryPlatformPersistence();
    const activation = activeOntologyOperation();
    await persistence.writeBatch([activation]);

    assert.equal(await reconcileActiveOntologyObjectIndex(persistence, {
      namespace: "foundry",
      actor: "runtime",
      now: "2026-07-22T00:01:00.000Z"
    }), "queued");
    assert.equal(await reconcileActiveOntologyObjectIndex(persistence, {
      namespace: "foundry",
      actor: "runtime",
      now: "2026-07-22T00:02:00.000Z"
    }), "queued");

    const job = await persistence.materializations?.getMaterializationJob(
      "foundry",
      ontologyObjectIndexRebuildJobId(activation.version.versionId)
    );
    assert.equal(job?.status, "queued");
    assert.equal(job?.inputSnapshotId, activation.version.versionId);
    assert.equal((await readActiveOntologyObjectIndex(persistence, {
      namespace: "foundry"
    })).state.status, "indexing");
  });

  it("returns exact scoped counts only after the active version is indexed", async () => {
    const persistence = createMemoryPlatformPersistence();
    const activation = activeOntologyOperation();
    await persistence.writeBatch([
      activation,
      {
        kind: "object-index.replace",
        namespace: "foundry",
        indexedAt: "2026-07-22T00:05:00.000Z",
        providers: [],
        objects: [{
          objectTypeId: "Vessel",
          objectId: "vessel-1",
          displayName: "Vessel 1",
          properties: {},
          source: {
            dataSourceId: "dataset:project-one:vessels",
            providerId: "vessels"
          },
          updatedAt: "2026-07-22T00:05:00.000Z"
        }],
        links: [],
        snapshot: {
          snapshotId: "objects-v1",
          ontologyVersionId: activation.version.versionId,
          indexedAt: "2026-07-22T00:05:00.000Z",
          totalObjects: 1,
          totalLinks: 0,
          objectTypes: { Vessel: 1 }
        }
      }
    ]);

    const result = await readActiveOntologyObjectIndex(persistence, {
      namespace: "foundry",
      options: { projectId: "project-one", scope: "project" }
    });
    assert.equal(result.state.status, "ready");
    assert.deepEqual(result.objectTypes, { Vessel: 1 });
    assert.equal(await reconcileActiveOntologyObjectIndex(persistence, {
      namespace: "foundry",
      actor: "runtime"
    }), "ready");
  });
});

function activeOntologyOperation() {
  return ontologyVersionActivationOperation({
    draft: {
      draftId: "ontology-v1",
      kind: "ontology",
      title: "Ontology v1",
      status: "published",
      revision: 1,
      createdAt: "2026-07-22T00:00:00.000Z",
      updatedAt: "2026-07-22T00:00:00.000Z",
      createdBy: "author",
      payload: { objectTypes: [{ id: "Vessel" }] },
      ontologyWorkingState: {
        baseVersion: "registry-v0",
        affectedResources: [{ kind: "object_type", id: "Vessel", resourceId: "Vessel" }],
        baseSnapshots: []
      },
      notes: []
    },
    publishedVersion: "foundry-config-v1",
    publishedAt: "2026-07-22T00:00:00.000Z",
    publishedBy: "reviewer",
    namespace: "foundry"
  });
}
