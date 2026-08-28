import assert from "node:assert/strict";
import test from "node:test";
import {
  NOTEPAD_AI_JOB_KIND,
  NOTEPAD_AI_PROTOCOL_VERSION,
  NOTEPAD_AI_REQUEST_KIND,
  type NotepadAiJobRecord
} from "#shared/notepad-ai";
import { claimNotepadAiJob, retryNotepadAiJob, transitionNotepadAiJob } from "./platform_notepad_ai_job_model.js";

test("Notepad AI durable job state machine requires explicit terminal evidence", () => {
  const queued = job();
  const running = transitionNotepadAiJob(queued, "running", "2026-07-13T01:00:01.000Z", {
    progress: { phase: "context", status: "running", message: "Reading bounded document context." },
    workerId: "worker-a",
    leaseToken: "lease-a",
    leaseUntil: "2026-07-13T01:01:01.000Z"
  });
  assert.equal(running.startedAt, "2026-07-13T01:00:01.000Z");
  const succeeded = transitionNotepadAiJob(running, "succeeded", "2026-07-13T01:00:02.000Z", {
    proposalId: "proposal-job-1",
    progress: { phase: "complete", status: "completed", message: "Proposal is ready for review." }
  });
  assert.equal(succeeded.proposalId, "proposal-job-1");
  assert.throws(
    () => transitionNotepadAiJob(running, "succeeded", "2026-07-13T01:00:02.000Z"),
    /missing required terminal evidence/u
  );
  assert.throws(
    () => transitionNotepadAiJob(succeeded, "running", "2026-07-13T01:00:03.000Z"),
    /cannot transition/u
  );
});

test("Notepad AI durable job claim can recover only an expired lease", () => {
  const first = claimNotepadAiJob(
    job(),
    "worker-a",
    "lease-a",
    "2026-07-13T01:00:01.000Z",
    "2026-07-13T01:01:01.000Z"
  );
  assert.equal(first.attempt, 1);
  assert.throws(
    () => claimNotepadAiJob(first, "worker-b", "lease-b", "2026-07-13T01:00:30.000Z", "2026-07-13T01:01:30.000Z"),
    /not claimable/u
  );
  const recovered = claimNotepadAiJob(
    first,
    "worker-b",
    "lease-b",
    "2026-07-13T01:01:02.000Z",
    "2026-07-13T01:02:02.000Z"
  );
  assert.equal(recovered.attempt, 2);
  assert.equal(recovered.workerId, "worker-b");
});

test("Notepad AI durable job retries with bounded backoff and preserves the claim attempt as its fence", () => {
  const claimed = claimNotepadAiJob(
    job(),
    "worker-a",
    "lease-a",
    "2026-07-13T01:00:01.000Z",
    "2026-07-13T01:01:01.000Z"
  );
  const retry = retryNotepadAiJob(claimed, "2026-07-13T01:00:02.000Z", "provider unavailable");

  assert.equal(retry.status, "queued");
  assert.equal(retry.attempt, 1);
  assert.equal(retry.nextAttemptAt, "2026-07-13T01:00:03.000Z");
  assert.equal(retry.leaseToken, undefined);
  assert.throws(
    () => claimNotepadAiJob(retry, "worker-b", "lease-b", "2026-07-13T01:00:02.500Z", "2026-07-13T01:01:02.500Z"),
    /retry is not due/u
  );
  assert.equal(
    claimNotepadAiJob(retry, "worker-b", "lease-b", retry.nextAttemptAt!, "2026-07-13T01:01:03.000Z").attempt,
    2
  );
});

function job(): NotepadAiJobRecord {
  return {
    kind: NOTEPAD_AI_JOB_KIND,
    protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
    jobId: "notepad-job-1",
    projectId: "project-a",
    documentId: "document-a",
    status: "queued",
    attempt: 0,
    maxAttempts: 3,
    request: {
      kind: NOTEPAD_AI_REQUEST_KIND,
      protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
      requestId: "request-job-1",
      projectId: "project-a",
      documentId: "document-a",
      runMode: "job",
      intent: "research",
      instruction: "Research the selected policies and propose a bilingual review summary.",
      locale: "zh-CN",
      revision: {
        editorSchemaVersion: 1,
        collaborationProtocolVersion: 1,
        yjsStateVector: "state-a",
        capturedAt: "2026-07-13T01:00:00.000Z"
      },
      selection: {
        yjsField: "default", sectionId: "root", from: 0, to: 0,
        nodeIds: [], selectedText: "", truncated: false
      },
      allowedOperations: ["insertBlocks"],
      allowPlatformTools: true,
      maxProposalOperations: 8
    },
    requestedBy: "user-a",
    requestedAt: "2026-07-13T01:00:00.000Z",
    updatedAt: "2026-07-13T01:00:00.000Z"
  };
}
