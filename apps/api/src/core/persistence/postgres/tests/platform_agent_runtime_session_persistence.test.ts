import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { PlatformAgentSessionRecord } from "#shared/agents";
import type { PlatformAgentRuntimeSessionFileRecord } from "../../../../platform/agents/platform_agent_persistence.js";
import { PostgresPlatformAgentPersistence } from "../domains/platform_persistence_postgres_agents_repository.js";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const runtimeSchema = readConsolidatedBaselineModule("81_database_hardening.sql");
const schemaApply = readFileSync(
  new URL("../../../../../../../tools/database/apply_foundry_platform_db_schema.mjs", import.meta.url),
  "utf8"
);

describe("Agent runtime session persistence", () => {
  it("defines a tenant-isolated runtime session table with cleanup and project indexes", () => {
    assert.match(runtimeSchema, /create table platform_agent_runtime_sessions\b/);
    assert.match(runtimeSchema, /platform_agent_runtime_sessions_agent_updated_idx/);
    assert.match(runtimeSchema, /platform_agent_runtime_sessions_cleanup_idx/);
    assert.match(runtimeSchema, /where status <> 'deleted'/);
    assert.match(runtimeSchema, /platform_agent_runtime_sessions_project_updated_idx/);
    assert.match(runtimeSchema, /create table platform_agent_runtime_session_files\b/);
    assert.match(runtimeSchema, /platform_agent_runtime_session_files_session_updated_idx/);
    assert.match(runtimeSchema, /references platform_agent_runtime_sessions/);
    assert.match(runtimeSchema, /create policy platform_agent_runtime_sessions_tenant_isolation/);
    assert.match(runtimeSchema, /alter table platform_agent_runtime_sessions enable row level security/);
    assert.match(runtimeSchema, /alter table platform_agent_runtime_sessions force row level security/);
    assert.match(runtimeSchema, /create policy platform_agent_runtime_session_files_tenant_isolation/);
    assert.match(runtimeSchema, /alter table platform_agent_runtime_session_files force row level security/);
    assert.match(runtimeSchema, /alter table platform_agent_runtime_sessions set/);
    assert.match(runtimeSchema, /alter table platform_agent_runtime_session_files set/);
    assert.match(schemaApply, /"platform_agent_runtime_session_files"/);
    assert.match(schemaApply, /"platform_agent_runtime_sessions"/);
  });

  it("upserts and reads runtime sessions through tenant and resource scoped SQL", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const session = runtimeSession();
    const file = runtimeSessionFile();
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select payload") && sql.includes("from platform_agent_runtime_session_files")) {
          return { rows: [{ payload: file }], rowCount: 1 };
        }
        if (sql.includes("select payload") && sql.includes("from platform_agent_runtime_sessions")) {
          return { rows: [{ payload: session }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence({
      connect: async () => client
    } as never, async () => undefined);

    await persistence.upsertAgentRuntimeSession("foundry", session);
    const loaded = await persistence.getAgentRuntimeSession("foundry", session.agentId, session.sessionId, {
      organizationId: session.organizationId,
      spaceId: session.spaceId,
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType
    });
    const listed = await persistence.listAgentRuntimeSessions("foundry", 10, {
      organizationId: session.organizationId,
      spaceId: session.spaceId,
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType
    });
    const cleanupCandidates = await persistence.listAgentRuntimeSessionCleanupCandidates(
      "foundry",
      "2026-07-22T03:00:00.000Z",
      10,
      {
        organizationId: session.organizationId,
        spaceId: session.spaceId,
        projectId: session.projectId,
        resourceId: session.resourceId,
        resourceType: session.resourceType
      }
    );
    await persistence.upsertAgentRuntimeSessionFiles("foundry", [file]);
    const files = await persistence.listAgentRuntimeSessionFiles("foundry", session.agentId, session.sessionId, {
      organizationId: session.organizationId,
      spaceId: session.spaceId,
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType
    });

    assert.equal(loaded?.sessionId, session.sessionId);
    assert.equal(listed[0]?.sessionId, session.sessionId);
    assert.equal(cleanupCandidates[0]?.sessionId, session.sessionId);
    assert.equal(files[0]?.fileId, file.fileId);
    const sql = queries.map((query) => query.sql).join("\n");
    assert.match(sql, /insert into platform_agent_runtime_sessions/);
    assert.match(sql, /on conflict \(organization_id, space_id, namespace, session_id\)/);
    assert.match(sql, /agent_id = \$4/);
    assert.match(sql, /session_id = \$5/);
    assert.match(sql, /project_id = \$6/);
    assert.match(sql, /resource_id = \$7/);
    assert.match(sql, /resource_type = \$8/);
    assert.match(sql, /order by updated_at desc, session_id desc/);
    assert.match(sql, /status in \('closing', 'cleanup_failed', 'expired'\)/);
    assert.match(sql, /status = 'active' and expires_at <= \$4::timestamptz/);
    assert.match(sql, /order by expires_at asc, session_id asc/);
    assert.match(sql, /insert into platform_agent_runtime_session_files/);
    assert.match(sql, /on conflict \(organization_id, space_id, namespace, session_id, file_id\)/);
    assert.match(sql, /from platform_agent_runtime_session_files/);
    assert.match(sql, /order by updated_at desc, file_id desc/);
    const sessionFileLock = queries.find((query) => query.sql.includes("pg_advisory_xact_lock"));
    assert.equal(String(sessionFileLock?.params?.[0]).includes("\0"), false);
  });

  it("rolls back the complete runtime session file batch when one upsert fails", async () => {
    const commands: string[] = [];
    let fileWrites = 0;
    const client = {
      query: async (sql: string) => {
        commands.push(sql.trim().toLowerCase());
        if (sql.includes("insert into platform_agent_runtime_session_files") && ++fileWrites === 2) {
          throw new Error("second file rejected");
        }
        return { rows: [], rowCount: 1 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence({
      connect: async () => client
    } as never, async () => undefined);
    const first = runtimeSessionFile();
    const second = { ...first, fileId: "file-two" };

    await assert.rejects(
      persistence.upsertAgentRuntimeSessionFiles("foundry", [first, second]),
      /second file rejected/
    );

    assert.equal(commands.filter((command) => command === "begin").length, 1);
    assert.equal(commands.filter((command) => command === "rollback").length, 1);
    assert.equal(commands.filter((command) => command === "commit").length, 0);
  });

  it("serializes session file writers and rolls back batches above session capacity", async () => {
    const commands: string[] = [];
    const client = {
      query: async (sql: string) => {
        commands.push(sql.trim().toLowerCase());
        if (sql.includes("count(*)::text as total")) {
          return { rows: [{ total: "101" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence({
      connect: async () => client
    } as never, async () => undefined);

    await assert.rejects(
      persistence.upsertAgentRuntimeSessionFiles("foundry", [runtimeSessionFile()]),
      (error: unknown) => error instanceof Error
        && error.message === "agent session accepts at most 100 files"
        && (error as Error & { status?: number }).status === 413
    );

    assert.equal(commands.some((command) => command.includes("pg_advisory_xact_lock")), true);
    assert.equal(commands.includes("set local lock_timeout = '5000ms'"), true);
    assert.equal(commands.includes("set local idle_in_transaction_session_timeout = '15000ms'"), true);
    assert.equal(commands.filter((command) => command === "rollback").length, 1);
    assert.equal(commands.filter((command) => command === "commit").length, 0);
  });
});

function runtimeSession(): PlatformAgentSessionRecord {
  return {
    sessionId: "session-one",
    agentId: "agent-one",
    status: "active",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    organizationId: "org-one",
    spaceId: "space-one",
    createdAt: "2026-07-22T00:00:00.000Z",
    updatedAt: "2026-07-22T00:00:00.000Z",
    createdBy: "runner",
    updatedBy: "runner",
    lastHeartbeatAt: "2026-07-22T00:00:00.000Z",
    expiresAt: "2026-07-22T02:00:00.000Z",
    ttlSeconds: 7200,
    datasetId: "agent-session:session-one",
    knowledgeResourceId: "agent-session:agent-one:session-one",
    knowledgeResourceType: "runtime-agent-session",
    indexId: "platform_long_turn_memory",
    vectorIsolation: "dataset",
    vectorCollectionName: "agent_ephemeral_kb"
  };
}

function runtimeSessionFile(): PlatformAgentRuntimeSessionFileRecord {
  return {
    sessionId: "session-one",
    agentId: "agent-one",
    fileId: "file-one",
    fileName: "evidence.bin",
    mimeType: "application/octet-stream",
    sizeBytes: 4,
    sha256: "a".repeat(64),
    status: "skipped",
    createdAt: "2026-07-22T00:00:00.000Z",
    updatedAt: "2026-07-22T00:00:00.000Z",
    createdBy: "runner",
    updatedBy: "runner",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    organizationId: "org-one",
    spaceId: "space-one",
    datasetId: "agent-session:session-one",
    contentBlobRef: "local://platform-blobs/foundry/agent-session-files/aa/bb/blob"
  };
}
