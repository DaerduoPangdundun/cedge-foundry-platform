import assert from "node:assert/strict";
import test from "node:test";
import {
  NOTEPAD_AI_JOB_KIND,
  NOTEPAD_AI_PROTOCOL_VERSION,
  NOTEPAD_AI_REQUEST_KIND,
  type NotepadAiJobRecord
} from "#shared/notepad-ai";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";

const scope = { namespace: "foundry-platform", organizationId: "org-a", spaceId: "space-a" };

test("Notepad AI job persistence claims atomically, recovers expired leases and rejects stale writes", async () => {
  const persistence = createMemoryPlatformPersistence().notepadAiJobs!;
  await persistence.insertJob(scope, job("job-a", "2026-07-13T01:00:00.000Z"));
  await assert.rejects(() => persistence.insertJob(scope, job("job-a", "2026-07-13T01:00:00.000Z")), /already exists/u);

  const first = await persistence.claimNextJob(scope, {
    workerId: "worker-a", leaseMs: 60_000, now: "2026-07-13T01:00:01.000Z"
  });
  assert.equal(first?.attempt, 1);
  assert.equal(first?.workerId, "worker-a");
  assert.equal(await persistence.claimNextJob(scope, {
    workerId: "worker-b", leaseMs: 60_000, now: "2026-07-13T01:00:30.000Z"
  }), null);

  const recovered = await persistence.claimNextJob(scope, {
    workerId: "worker-b", leaseMs: 60_000, now: "2026-07-13T01:01:02.000Z"
  });
  assert.equal(recovered?.attempt, 2);
  assert.equal(recovered?.workerId, "worker-b");
  assert.equal(await persistence.updateJob(scope, {
    ...recovered!, updatedAt: "2026-07-13T01:01:03.000Z"
  }, { updatedAt: first!.updatedAt, leaseToken: first!.leaseToken }), false);
  assert.equal(await persistence.updateJob(scope, {
    ...recovered!, updatedAt: "2026-07-13T01:01:03.000Z"
  }, { updatedAt: recovered!.updatedAt, leaseToken: recovered!.leaseToken }), true);
  assert.equal(await persistence.updateJob(scope, {
    ...recovered!, updatedAt: "2026-07-13T01:02:03.000Z"
  }, { updatedAt: "2026-07-13T01:01:03.000Z", leaseToken: recovered!.leaseToken }), false);
});

test("Notepad AI job persistence renews only the current running lease", async () => {
  const persistence = createMemoryPlatformPersistence().notepadAiJobs!;
  await persistence.insertJob(scope, job("job-renew", "2026-07-13T01:10:00.000Z"));
  const claimed = await persistence.claimNextJob(scope, {
    workerId: "worker-a", leaseMs: 60_000, now: "2026-07-13T01:10:01.000Z"
  });
  assert.ok(claimed?.leaseToken);

  assert.equal(await persistence.renewJobLease(scope, {
    jobId: claimed.jobId,
    workerId: "worker-b",
    leaseToken: claimed.leaseToken,
    leaseMs: 60_000,
    now: "2026-07-13T01:10:31.000Z"
  }), null);
  const renewed = await persistence.renewJobLease(scope, {
    jobId: claimed.jobId,
    workerId: "worker-a",
    leaseToken: claimed.leaseToken,
    leaseMs: 60_000,
    now: "2026-07-13T01:10:31.000Z"
  });
  assert.equal(renewed?.leaseUntil, "2026-07-13T01:11:31.000Z");
  assert.equal(renewed?.updatedAt, claimed.updatedAt);
  assert.equal(await persistence.renewJobLease(scope, {
    jobId: claimed.jobId,
    workerId: "worker-a",
    leaseToken: claimed.leaseToken,
    leaseMs: 60_000,
    now: "2026-07-13T01:11:32.000Z"
  }), null);
});

test("Notepad AI job cancellation is terminal before claim and cooperative while running", async () => {
  const persistence = createMemoryPlatformPersistence().notepadAiJobs!;
  await persistence.insertJob(scope, job("job-queued", "2026-07-13T02:00:00.000Z"));
  const queuedCanceled = await persistence.requestCancellation(scope, "job-queued", "2026-07-13T02:00:01.000Z");
  assert.equal(queuedCanceled?.status, "canceled");
  assert.equal(queuedCanceled?.finishedAt, "2026-07-13T02:00:01.000Z");

  await persistence.insertJob(scope, job("job-running", "2026-07-13T02:01:00.000Z"));
  const running = await persistence.claimNextJob(scope, {
    workerId: "worker-a", leaseMs: 60_000, now: "2026-07-13T02:01:01.000Z"
  });
  const cancelRequested = await persistence.requestCancellation(scope, running!.jobId, "2026-07-13T02:01:02.000Z");
  assert.equal(cancelRequested?.status, "running");
  assert.equal(cancelRequested?.cancellationRequestedAt, "2026-07-13T02:01:02.000Z");
  assert.equal(await persistence.claimNextJob(scope, {
    workerId: "worker-b", leaseMs: 60_000, now: "2026-07-13T02:02:02.000Z"
  }), null);
});

function job(jobId: string, requestedAt: string): NotepadAiJobRecord {
  return {
    kind: NOTEPAD_AI_JOB_KIND,
    protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    jobId,
    projectId: "project-a",
    documentId: "document-a",
    status: "queued",
    attempt: 0,
    maxAttempts: 3,
    request: {
      kind: NOTEPAD_AI_REQUEST_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      requestId: `request-${jobId}`,
      projectId: "project-a",
      documentId: "document-a",
      runMode: "job",
      intent: "research",
      instruction: "Research selected policies and prepare a governed bilingual proposal.",
      locale: "zh-CN",
      revision: {
        editorSchemaVersion: 1,
        collaborationProtocolVersion: 1,
        yjsStateVector: "state-a",
        capturedAt: requestedAt
      },
      selection: { yjsField: "default", sectionId: "root", from: 0, to: 0, nodeIds: [], selectedText: "", truncated: false },
      allowedOperations: ["insertBlocks"],
      allowPlatformTools: true,
      maxProposalOperations: 8
    },
    requestedBy: "user-a",
    requestedAt,
    updatedAt: requestedAt
  };
}
