import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { AskResponse } from "#shared";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";
import { appendAgentAudit, listAgentSessions } from "./audit.js";

describe("agent audit persistence", () => {
  it("stores agent sessions in PostgreSQL persistence instead of local jsonl files", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "agent-audit-pg-"));
    try {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "agent-audit-test" };
      const audit = await appendAgentAudit(appRoot, askResponse("session-one"), storage, persistence, {
        projectId: "project-one",
        organizationId: "platform",
        spaceId: "platform-default"
      });

      assert.equal(audit.written, true);
      assert.equal(audit.path, "platform://agent-audit-test/audit/agent-session/session-one");
      assert.equal(existsSync(join(appRoot, ".platform", "runtimes", storage.namespace, "audit")), false);

      const sessions = await listAgentSessions(appRoot, 10, storage, persistence);
      assert.equal(sessions.length, 1);
      assert.equal(sessions[0]?.sessionId, "session-one");
      assert.equal(sessions[0]?.projectId, "project-one");
      assert.equal(sessions[0]?.organizationId, "platform");
      assert.equal(sessions[0]?.spaceId, "platform-default");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("requires PostgreSQL persistence for audit reads and writes", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "agent-audit-required-"));
    try {
      await assert.rejects(
        () => appendAgentAudit(appRoot, askResponse("session-one")),
        /PostgreSQL persistence is required for agent audit/
      );
      await assert.rejects(
        () => listAgentSessions(appRoot),
        /PostgreSQL persistence is required for agent audit sessions/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function askResponse(sessionId: string): AskResponse {
  return {
    sessionId,
    createdAt: "2026-06-06T00:00:00.000Z",
    mode: "read_only",
    intent: "inspect",
    riskLevel: "low",
    question: "What happened?",
    answer: "Nothing.",
    llmUsed: false,
    llmError: null,
    evidence: [],
    toolCalls: [],
    plan: [],
    nextActions: []
  };
}
