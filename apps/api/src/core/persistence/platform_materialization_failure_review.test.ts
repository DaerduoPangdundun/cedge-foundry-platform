import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformMaterializationJobRecord } from "./platform_materialization_persistence.js";
import {
  listPlatformMaterializationFailureReviewStates,
  PlatformMaterializationFailureReviewTransitionError,
  transitionPlatformMaterializationFailureReview
} from "./platform_materialization_failure_review.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform materialization failure review", () => {
  it("persists the governed claim, resolve, and reopen lifecycle", async () => {
    const persistence = createMemoryPlatformPersistence();
    const job = failedJob();

    const claimed = await transitionPlatformMaterializationFailureReview(persistence, {
      namespace: "foundry",
      job,
      action: "claim",
      actor: "operator-one",
      recordedAt: "2026-07-15T10:00:00.000Z"
    });
    assert.equal(claimed.previousStatus, "open");
    assert.equal(claimed.state.status, "claimed");
    assert.equal(claimed.state.revision, 1);

    const resolved = await transitionPlatformMaterializationFailureReview(persistence, {
      namespace: "foundry",
      job,
      action: "resolve",
      actor: "operator-one",
      recordedAt: "2026-07-15T10:05:00.000Z",
      resolution: "not_actionable",
      reason: "The project-scoped target requires a dedicated projection."
    });
    assert.equal(resolved.state.status, "resolved");
    assert.equal(resolved.state.resolution, "not_actionable");
    assert.equal(resolved.state.revision, 2);

    const reopened = await transitionPlatformMaterializationFailureReview(persistence, {
      namespace: "foundry",
      job,
      action: "reopen",
      actor: "operator-two",
      recordedAt: "2026-07-15T10:10:00.000Z",
      reason: "A compatible projection is now available."
    });
    assert.equal(reopened.state.status, "open");
    assert.equal(reopened.state.resolution, undefined);
    assert.equal(reopened.state.revision, 3);

    const states = await listPlatformMaterializationFailureReviewStates(persistence, "foundry");
    assert.equal(states.length, 1);
    assert.equal(states[0]?.jobId, job.jobId);
    assert.equal(states[0]?.status, "open");
  });

  it("rejects resolving an unclaimed failure and reviewing a successful job", async () => {
    const persistence = createMemoryPlatformPersistence();
    await assert.rejects(
      transitionPlatformMaterializationFailureReview(persistence, {
        namespace: "foundry",
        job: failedJob(),
        action: "resolve",
        actor: "operator-one",
        recordedAt: "2026-07-15T10:00:00.000Z",
        resolution: "other"
      }),
      (error) => error instanceof PlatformMaterializationFailureReviewTransitionError && error.status === 409
    );
    await assert.rejects(
      transitionPlatformMaterializationFailureReview(persistence, {
        namespace: "foundry",
        job: { ...failedJob(), status: "succeeded" },
        action: "claim",
        actor: "operator-one",
        recordedAt: "2026-07-15T10:00:00.000Z"
      }),
      /Only failed materialization jobs/
    );
  });
});

function failedJob(): PlatformMaterializationJobRecord {
  return {
    jobId: "materialization-job-failed",
    materializationId: "object-index:project:one",
    kind: "object_index_rebuild",
    status: "failed",
    target: { kind: "projection", projectId: "project-one", projectionId: "object-index" },
    trigger: "api",
    requestedAt: "2026-07-15T09:00:00.000Z",
    queuedAt: "2026-07-15T09:00:00.000Z",
    updatedAt: "2026-07-15T09:01:00.000Z",
    finishedAt: "2026-07-15T09:01:00.000Z",
    diagnostics: ["project-scoped object index rebuild requires a dedicated projection"]
  };
}
