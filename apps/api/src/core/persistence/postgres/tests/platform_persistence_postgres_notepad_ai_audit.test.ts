import assert from "node:assert/strict";
import { test } from "node:test";
import type pg from "pg";
import type { NotepadAiProposalAuditRecord } from "#shared/notepad-ai";
import { insertPostgresNotepadAiProposalAudit } from "../domains/platform_persistence_postgres_notepad_ai_audit.js";
import { POSTGRES_JSONB_BATCH_MAX_BYTES } from "../platform_persistence_postgres_jsonb_batches.js";

test("Notepad AI rejects an oversized atomic proposal audit before issuing SQL", async () => {
  let queryCount = 0;
  const client = {
    query: async () => {
      queryCount += 1;
      return { rowCount: 1, rows: [] };
    }
  } as unknown as pg.PoolClient;

  await assert.rejects(
    () => insertPostgresNotepadAiProposalAudit(
      client,
      { organizationId: "org-a", spaceId: "space-a" },
      "foundry-platform",
      proposalAuditRecord("x".repeat(POSTGRES_JSONB_BATCH_MAX_BYTES))
    ),
    /Notepad AI proposal audit record is .* exceeds the 8388608-byte value limit/
  );
  assert.equal(queryCount, 0);
});

test("Notepad AI writes bounded proposal and event JSONB parameters", async () => {
  const parameters: unknown[][] = [];
  const client = {
    query: async (_sql: string, params?: unknown[]) => {
      if (params) parameters.push(params);
      return { rowCount: 1, rows: [] };
    }
  } as unknown as pg.PoolClient;

  await insertPostgresNotepadAiProposalAudit(
    client,
    { organizationId: "org-a", spaceId: "space-a" },
    "foundry-platform",
    proposalAuditRecord("bounded text")
  );

  assert.equal(parameters.length, 2);
  assert.ok(parameters.every((params) => (
    params.some((value) => typeof value === "string"
      && value.startsWith("{")
      && Buffer.byteLength(value, "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES)
  )));
});

function proposalAuditRecord(text: string): NotepadAiProposalAuditRecord {
  return {
    proposal: {
      kind: "foundry.notepad.ai.proposal",
      protocolVersion: 1,
      proposalId: "proposal-a",
      requestId: "request-a",
      projectId: "project-a",
      documentId: "document-a",
      createdAt: "2026-08-09T00:00:00.000Z",
      summary: "Proposal summary",
      baseRevision: {
        editorSchemaVersion: 1,
        collaborationProtocolVersion: 1,
        yjsStateVector: "state-a",
        capturedAt: "2026-08-09T00:00:00.000Z"
      },
      operations: [{
        operationId: "operation-a",
        type: "insertBlocks",
        yjsField: "default",
        anchorNodeId: "paragraph-a",
        placement: "after",
        blocks: [{
          type: "paragraph",
          attrs: { nodeId: "paragraph-b" },
          content: [{ type: "text", text }]
        }]
      }],
      evidence: [],
      warnings: [],
      requiresReview: true
    },
    actorId: "user-a",
    intent: "draft",
    instruction: "Draft text",
    allowPlatformTools: false,
    referencedResources: [],
    provider: { toolNames: [] },
    recordedAt: "2026-08-09T00:00:01.000Z"
  };
}
