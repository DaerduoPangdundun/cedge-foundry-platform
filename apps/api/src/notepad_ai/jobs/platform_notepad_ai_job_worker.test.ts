import assert from "node:assert/strict";
import test from "node:test";
import {
  NOTEPAD_AI_JOB_KIND,
  NOTEPAD_AI_PROTOCOL_VERSION,
  NOTEPAD_AI_PROPOSAL_KIND,
  NOTEPAD_AI_REQUEST_KIND,
  type NotepadAiJobRecord,
  type NotepadAiProposal
} from "#shared/notepad-ai";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import { notepadAiProposalAuditRecord } from "../audit/platform_notepad_ai_audit_repository.js";
import { transitionNotepadAiJob } from "./platform_notepad_ai_job_model.js";
import { createPlatformNotepadAiJobWorker } from "./platform_notepad_ai_job_worker.js";

const scope = { namespace: "foundry-platform", organizationId: "org-a", spaceId: "space-a" };

test("Notepad AI job worker atomically persists proposal audit and success state", async () => {
  const platformPersistence = createMemoryPlatformPersistence();
  const persistence = platformPersistence.notepadAiJobs!;
  await persistence.insertJob(scope, job());
  const order: string[] = [];
  const worker = createPlatformNotepadAiJobWorker({
    persistence,
    reauthorize: async (claimed) => { order.push(`authorize:${claimed.requestedBy}`); },
    generateProposal: async (_job, hooks) => {
      order.push("generate");
      await hooks.progress({ phase: "model", status: "running", message: "Generating." });
      return proposal();
    },
    completeWithProposal: async (claimed, generated, succeeded, expected) => {
      order.push("atomic-complete");
      return persistence.completeJobWithProposal(
        scope,
        succeeded,
        expected,
        notepadAiProposalAuditRecord({
          proposal: generated,
          request: claimed.request,
          actorId: claimed.requestedBy
        }, succeeded.updatedAt)
      );
    }
  });
  const times = timestamps([
    "2026-07-13T03:00:01.000Z",
    "2026-07-13T03:00:02.000Z",
    "2026-07-13T03:00:03.000Z"
  ]);
  const result = await worker.runOnce({ scope, workerId: "worker-a", leaseMs: 60_000, now: times });

  assert.equal(result.status, "succeeded");
  assert.equal(result.job?.proposalId, "proposal-job-a");
  assert.deepEqual(order, ["authorize:user-a", "generate", "atomic-complete"]);
  assert.equal((await persistence.getJob(scope, "job-a"))?.status, "succeeded");
  assert.equal(
    (await platformPersistence.notepadAiAudit?.getProposal(scope, "proposal-job-a"))?.proposal.proposalId,
    "proposal-job-a"
  );
});

test("Notepad AI job worker fails closed when current resource authorization is revoked", async () => {
  const persistence = createMemoryPlatformPersistence().notepadAiJobs!;
  await persistence.insertJob(scope, job());
  let generated = false;
  const worker = createPlatformNotepadAiJobWorker({
    persistence,
    reauthorize: async () => { throw new Error("resource access revoked"); },
    generateProposal: async () => { generated = true; return proposal(); },
    completeWithProposal: async () => true
  });
  const result = await worker.runOnce({ scope, workerId: "worker-a", leaseMs: 60_000, now: timestamps([
    "2026-07-13T03:10:01.000Z", "2026-07-13T03:10:02.000Z"
  ]) });
  assert.equal(result.status, "failed");
  assert.equal(result.job?.error, "resource access revoked");
  assert.equal(generated, false);
});

test("Notepad AI job worker schedules a bounded retry for a configured transient failure", async () => {
  const persistence = createMemoryPlatformPersistence().notepadAiJobs!;
  await persistence.insertJob(scope, { ...job(), maxAttempts: 3 });
  const worker = createPlatformNotepadAiJobWorker({
    persistence,
    reauthorize: async () => undefined,
    generateProposal: async () => { throw new Error("provider temporarily unavailable"); },
    completeWithProposal: async () => true
  });

  const result = await worker.runOnce({
    scope,
    workerId: "worker-a",
    leaseMs: 60_000,
    now: timestamps(["2026-07-13T03:50:01.000Z", "2026-07-13T03:50:02.000Z"])
  });

  assert.equal(result.status, "retryScheduled");
  assert.equal(result.job?.status, "queued");
  assert.equal(result.job?.nextAttemptAt, "2026-07-13T03:50:03.000Z");
  assert.equal(await persistence.claimNextJob(scope, {
    workerId: "worker-b",
    leaseMs: 60_000,
    now: "2026-07-13T03:50:02.500Z"
  }), null);
  assert.equal((await persistence.claimNextJob(scope, {
    workerId: "worker-b",
    leaseMs: 60_000,
    now: "2026-07-13T03:50:03.000Z"
  }))?.attempt, 2);
});

test("Notepad AI job worker observes cooperative cancellation without publishing a proposal", async () => {
  const persistence = createMemoryPlatformPersistence().notepadAiJobs!;
  await persistence.insertJob(scope, job());
  let audited = false;
  const worker = createPlatformNotepadAiJobWorker({
    persistence,
    reauthorize: async () => undefined,
    generateProposal: async (claimed, hooks) => {
      await persistence.requestCancellation(scope, claimed.jobId, "2026-07-13T03:20:02.000Z");
      await hooks.progress({ phase: "model", status: "running", message: "Generating." });
      return proposal();
    },
    completeWithProposal: async () => { audited = true; return true; }
  });
  const result = await worker.runOnce({ scope, workerId: "worker-a", leaseMs: 60_000, now: timestamps([
    "2026-07-13T03:20:01.000Z", "2026-07-13T03:20:03.000Z"
  ]) });
  assert.equal(result.status, "canceled");
  assert.equal(result.job?.status, "canceled");
  assert.equal(audited, false);
});

test("Notepad AI job worker renews its lease during long proposal generation", async () => {
  const persistence = createMemoryPlatformPersistence().notepadAiJobs!;
  await persistence.insertJob(scope, job());
  let scheduledHeartbeat: (() => void) | undefined;
  let renewals = 0;
  const worker = createPlatformNotepadAiJobWorker({
    persistence: {
      ...persistence,
      renewJobLease: async (...args) => {
        renewals += 1;
        return persistence.renewJobLease(...args);
      }
    },
    reauthorize: async () => undefined,
    generateProposal: async () => {
      assert.ok(scheduledHeartbeat);
      scheduledHeartbeat();
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.equal(renewals, 1);
      assert.equal(await persistence.claimNextJob(scope, {
        workerId: "worker-b",
        leaseMs: 60_000,
        now: "2026-07-13T03:41:02.000Z"
      }), null);
      return proposal();
    },
    completeWithProposal: async (_claimed, _generated, succeeded, expected) =>
      persistence.completeJobWithProposal(
        scope,
        succeeded,
        expected,
        notepadAiProposalAuditRecord({
          proposal: proposal(),
          request: job().request,
          actorId: job().requestedBy
        }, succeeded.updatedAt)
      ),
    setTimer: (callback) => {
      scheduledHeartbeat = callback;
      return {} as ReturnType<typeof setTimeout>;
    },
    clearTimer: () => undefined
  });

  const result = await worker.runOnce({
    scope,
    workerId: "worker-a",
    leaseMs: 60_000,
    now: timestamps([
      "2026-07-13T03:40:01.000Z",
      "2026-07-13T03:40:31.000Z",
      "2026-07-13T03:40:32.000Z"
    ])
  });

  assert.equal(result.status, "succeeded");
  assert.equal(renewals, 1);
});

test("Notepad AI atomic completion leaves the leased job running when proposal audit conflicts", async () => {
  const platformPersistence = createMemoryPlatformPersistence();
  const persistence = platformPersistence.notepadAiJobs!;
  await persistence.insertJob(scope, job());
  const claimed = await persistence.claimNextJob(scope, {
    workerId: "worker-a",
    leaseMs: 60_000,
    now: "2026-07-13T03:30:01.000Z"
  });
  assert.ok(claimed?.leaseToken);
  const generated = proposal();
  const audit = notepadAiProposalAuditRecord({
    proposal: generated,
    request: claimed.request,
    actorId: claimed.requestedBy
  }, "2026-07-13T03:30:02.000Z");
  await platformPersistence.notepadAiAudit!.insertProposal(scope, audit);
  const succeeded = transitionNotepadAiJob(claimed, "succeeded", "2026-07-13T03:30:03.000Z", {
    proposalId: generated.proposalId
  });

  await assert.rejects(
    persistence.completeJobWithProposal(scope, succeeded, {
      updatedAt: claimed.updatedAt,
      leaseToken: claimed.leaseToken
    }, audit),
    /audit record already exists/
  );

  assert.equal((await persistence.getJob(scope, claimed.jobId))?.status, "running");
});

function job(): NotepadAiJobRecord {
  return {
    kind: NOTEPAD_AI_JOB_KIND, protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    jobId: "job-a", projectId: "project-a", documentId: "document-a", status: "queued", attempt: 0,
    request: {
      kind: NOTEPAD_AI_REQUEST_KIND, protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      requestId: "request-job-a", projectId: "project-a", documentId: "document-a", runMode: "job",
      intent: "research", instruction: "Research selected policies and prepare a governed bilingual proposal.",
      locale: "zh-CN",
      revision: { editorSchemaVersion: 1, collaborationProtocolVersion: 1, yjsStateVector: "state-a", capturedAt: "2026-07-13T03:00:00.000Z" },
      selection: { yjsField: "default", sectionId: "root", from: 0, to: 0, nodeIds: [], selectedText: "", truncated: false },
      allowedOperations: ["insertBlocks"], allowPlatformTools: false, maxProposalOperations: 8
    },
    requestedBy: "user-a", requestedAt: "2026-07-13T03:00:00.000Z", updatedAt: "2026-07-13T03:00:00.000Z"
  };
}

function proposal(): NotepadAiProposal {
  const request = job().request;
  return {
    kind: NOTEPAD_AI_PROPOSAL_KIND, protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    proposalId: "proposal-job-a", requestId: request.requestId,
    projectId: request.projectId, documentId: request.documentId,
    createdAt: "2026-07-13T03:00:03.000Z", summary: "Review proposal", baseRevision: request.revision,
    operations: [], evidence: [], warnings: [], requiresReview: true
  };
}

function timestamps(values: string[]): () => string {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)]!;
}
