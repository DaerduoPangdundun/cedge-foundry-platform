import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { RegisteredToolDescriptor, ToolCallRecord } from "#shared";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";
import { readToolResult, writeToolResult } from "./tool_results.js";

const tool: RegisteredToolDescriptor = {
  name: "agent.query_objects",
  description: "Query objects",
  permission: "read",
  category: "agent-studio",
  toolboxId: "platform.agent-studio",
  inputSchema: { type: "object", properties: {} },
  outputHint: "objects"
};

const toolCall: ToolCallRecord = {
  name: tool.name,
  permission: tool.permission,
  input: {},
  resultSummary: "Queried objects"
};

describe("tool result persistence", () => {
  it("stores full tool results in PostgreSQL persistence instead of local files", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "tool-results-pg-"));
    try {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "tool-result-test" };
      const tenant = { organizationId: "org-tool-test", spaceId: "space-tool-test" };
      const stored = await writeToolResult(
        appRoot,
        tool,
        toolCall,
        {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          ...tenant
        },
        { ok: true, rows: [{ id: 1 }] },
        undefined,
        storage,
        persistence,
        {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          ...tenant
        }
      );

      assert.equal(stored.ref.path, `platform://${storage.namespace}/tool-results/${stored.ref.resultId}`);
      assert.equal(existsSync(join(appRoot, ".platform", "runtimes", storage.namespace, "tool-results")), false);

      const read = await readToolResult(appRoot, stored.ref.resultId, storage, persistence, {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent",
        ...tenant
      });
      assert.equal(read?.resultId, stored.ref.resultId);
      assert.deepEqual(read?.result, { ok: true, rows: [{ id: 1 }] });

      const hidden = await readToolResult(appRoot, stored.ref.resultId, storage, persistence, {
        projectId: "project-one",
        resourceId: "resource-two",
        resourceType: "runtime-agent",
        ...tenant
      });
      assert.equal(hidden, null);

      const inputOnly = await writeToolResult(
        appRoot,
        tool,
        toolCall,
        {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        },
        { ok: true },
        undefined,
        storage,
        persistence,
        tenant
      );
      assert.equal(inputOnly.record.projectId, undefined);
      assert.equal(inputOnly.record.resourceId, undefined);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("requires PostgreSQL persistence for tool result reads and writes", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "tool-results-required-"));
    try {
      await assert.rejects(
        () => writeToolResult(appRoot, tool, toolCall, {}, { ok: true }),
        /PostgreSQL persistence is required for tool results/
      );
      await assert.rejects(
        () => readToolResult(appRoot, "00000000-0000-4000-8000-000000000000"),
        /PostgreSQL persistence is required for tool results/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("isolates stored results by organization and space", async () => {
    const persistence = createMemoryPlatformPersistence();
    const persistedBatches: Parameters<typeof persistence.writeBatch>[0][] = [];
    const writeBatch = persistence.writeBatch.bind(persistence);
    persistence.writeBatch = async (operations) => {
      persistedBatches.push(operations);
      await writeBatch(operations);
    };
    const tenantA = { organizationId: "org-tool-a", spaceId: "space-tool-a" };
    const tenantB = { organizationId: "org-tool-b", spaceId: "space-tool-b" };
    const scope = {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      ...tenantA
    };

    const written = await writeToolResult(
      process.cwd(),
      tool,
      toolCall,
      toolCall.input,
      { ok: true, rows: [{ id: "asset-one" }] },
      undefined,
      { namespace: "tool-result-tenant-test" },
      persistence,
      scope
    );

    const visible = await readToolResult(
      process.cwd(),
      written.record.resultId,
      { namespace: "tool-result-tenant-test" },
      persistence,
      scope
    );
    const hidden = await readToolResult(
      process.cwd(),
      written.record.resultId,
      { namespace: "tool-result-tenant-test" },
      persistence,
      { ...scope, ...tenantB }
    );

    assert.equal(visible?.resultId, written.record.resultId);
    assert.equal(hidden, null);
    const createdEvent = persistedBatches[0]?.find((operation) => operation.kind === "event.append");
    assert.equal(createdEvent?.event.organizationId, tenantA.organizationId);
    assert.equal(createdEvent?.event.spaceId, tenantA.spaceId);
  });
});
