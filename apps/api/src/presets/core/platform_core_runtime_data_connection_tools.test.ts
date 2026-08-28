import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformDataConnectionService } from "../../core/runtime/platform_runtime_services.js";
import { bindVerifiedAgentObjectAccess } from "../../platform/agents/platform_agent_object_access.js";
import { DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS } from "./platform_core_runtime_model.js";
import { createPlatformCoreToolService } from "./platform_core_runtime_tools.js";

describe("Agent governed Data Connection record tool", () => {
  it("selects only an allowlisted governed connection alias", async () => {
    const scopes: Array<Record<string, unknown>> = [];
    const dataConnection = {
      registry: async () => { throw new Error("not used"); },
      queryGovernedDataset: async (_limit: number, scope: Record<string, unknown>) => {
        scopes.push(scope);
        return {
          ok: true,
          items: [{
            rowId: "application-row-1",
            sourceId: scope.sourceId,
            sourcePrimaryKey: "SYN-OA-APP-1048",
            targetDatasetId: scope.targetDatasetId,
            contentDigest: "application-digest",
            payload: { applicationId: "SYN-OA-APP-1048", familyId: "SYN-FAM-1048" },
            updatedAt: "2026-08-09T00:00:00.000Z",
            provenance: { provider: "source_mirror", sourceSystem: "REST API" }
          }],
          page: { limit: 100, nextCursor: null },
          governance: { health: { status: "healthy" }, summary: {} },
          kernel: {}
        };
      }
    } as unknown as PlatformDataConnectionService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "agent-governed-multi-connection-test" },
      undefined,
      { dataConnection: () => dataConnection }
    );
    const toolConfig = {
      defaultConnectionId: "mailbox",
      connections: [{
        id: "mailbox",
        sourceId: "gmail-source",
        targetDatasetId: "dataset:project-one:gmail",
        datasetResourceId: "gmail-resource"
      }, {
        id: "applications",
        sourceId: "application-source",
        targetDatasetId: "dataset:project-one:applications",
        datasetResourceId: "application-resource"
      }]
    };

    const selected = await service.run("agent.query_connection_records", verifiedInput({
      projectId: "project-one",
      connectionId: "applications",
      mode: "search",
      query: "SYN-OA-APP-1048",
      toolConfig
    }));
    const selectedResult = selected?.result as { ok?: boolean; connectionId?: string };
    assert.equal(selectedResult.ok, true);
    assert.equal(selectedResult.connectionId, "applications");
    assert.match(selected?.call.resultSummary ?? "", /受治理连接 \[applications\]/u);
    assert.equal(scopes[0]?.sourceId, "application-source");
    assert.equal(scopes[0]?.resourceId, "application-resource");

    const rejected = await service.run("agent.query_connection_records", {
      projectId: "project-one",
      connectionId: "unapproved",
      toolConfig
    });
    assert.equal((rejected?.result as { ok?: boolean }).ok, false);
    assert.match(String((rejected?.result as { error?: string }).error), /not configured/u);
    assert.equal(scopes.length, 1);
  });

  it("reads only the configured persisted dataset and applies a bounded text filter", async () => {
    const scopes: unknown[] = [];
    const dataConnection = {
      registry: async () => { throw new Error("not used"); },
      queryGovernedDataset: async (_limit: number, scope: unknown) => {
        scopes.push(scope);
        return {
          ok: true,
          items: [{
            rowId: "gmail-row-1",
            sourceId: "gmail-source",
            sourcePrimaryKey: "message-1",
            targetDatasetId: "dataset:project-one:gmail-evidence",
            contentDigest: "digest-1",
            payload: {
              subject: "Parent support request",
              textBody: "Please update the home language.",
              internalSecret: "must-not-reach-agent",
              attachments: JSON.stringify([{
                filename: "parent-recording.wav",
                mimeType: "audio/wav",
                dataBase64Url: "UklGRg=="
              }])
            },
            updatedAt: "2026-08-09T00:00:00.000Z",
            security: { policyId: "family-evidence", markings: ["parent-data"] },
            provenance: { provider: "source_mirror", sourceSystem: "platform.gmail-personal" }
          }, {
            rowId: "gmail-row-2",
            sourceId: "gmail-source",
            sourcePrimaryKey: "message-2",
            targetDatasetId: "dataset:project-one:gmail-evidence",
            contentDigest: "digest-2",
            payload: { subject: "Unrelated newsletter" },
            updatedAt: "2026-08-09T00:00:00.000Z",
            provenance: { provider: "source_mirror", sourceSystem: "platform.gmail-personal" }
          }],
          page: { limit: 100, nextCursor: null },
          governance: { health: { status: "healthy" }, summary: {} },
          kernel: {}
        };
      }
    } as unknown as PlatformDataConnectionService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "agent-governed-data-connection-test" },
      undefined,
      { dataConnection: () => dataConnection }
    );

    const run = await service.run("agent.query_connection_records", verifiedInput({
      projectId: "project-one",
      mode: "search",
      query: "home language",
      limit: 5,
      actor: "operator-one",
      toolConfig: {
        sourceId: "gmail-source",
        targetDatasetId: "dataset:project-one:gmail-evidence",
        datasetResourceId: "gmail-evidence",
        datasetResourceType: "dataset",
        previewFields: ["subject", "textBody", "attachments"]
      }
    }));

    const result = run?.result as {
      ok?: boolean;
      matched?: number;
      rows?: Array<{ sourcePrimaryKey?: string; payload?: Record<string, unknown> }>;
    };
    assert.equal(run?.tool.name, "agent.query_connection_records");
    assert.equal(result.ok, true);
    assert.equal(result.matched, 1);
    assert.equal(result.rows?.[0]?.sourcePrimaryKey, "message-1");
    assert.equal(result.rows?.[0]?.payload?.internalSecret, undefined);
    assert.deepEqual(result.rows?.[0]?.payload?.attachments, [{
      filename: "parent-recording.wav",
      mimeType: "audio/wav",
      dataBase64Url: { omitted: true, encoding: "base64", characters: 8 }
    }]);
    assert.deepEqual(scopes, [{
      actor: "operator-one",
      organizationId: "org-one",
      projectId: "project-one",
      resourceId: "gmail-evidence",
      resourceType: "dataset",
      sourceId: "gmail-source",
      spaceId: "space-one",
      targetDatasetId: "dataset:project-one:gmail-evidence",
      active: true,
      staleAfterSeconds: 300
    }]);
  });

  it("returns recent records without treating the user's natural-language question as a literal search term", async () => {
    const dataConnection = {
      registry: async () => { throw new Error("not used"); },
      queryGovernedDataset: async () => ({
        ok: true,
        items: [{
          rowId: "older",
          sourceId: "gmail-source",
          sourcePrimaryKey: "older-message",
          targetDatasetId: "dataset:project-one:gmail-evidence",
          contentDigest: "older-digest",
          payload: { subject: "Earlier email", internalDate: "2026-08-08T00:00:00.000Z" },
          updatedAt: "2026-08-08T00:00:00.000Z",
          provenance: { provider: "source_mirror", sourceSystem: "platform.gmail-personal" }
        }, {
          rowId: "newer",
          sourceId: "gmail-source",
          sourcePrimaryKey: "newer-message",
          targetDatasetId: "dataset:project-one:gmail-evidence",
          contentDigest: "newer-digest",
          payload: { subject: "Latest email", internalDate: "2026-08-09T00:00:00.000Z" },
          updatedAt: "2026-08-09T00:00:00.000Z",
          provenance: { provider: "source_mirror", sourceSystem: "platform.gmail-personal" }
        }],
        page: { limit: 100, nextCursor: null },
        governance: { health: { status: "healthy" }, summary: {} },
        kernel: {}
      })
    } as unknown as PlatformDataConnectionService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "agent-governed-data-connection-recent-test" },
      undefined,
      { dataConnection: () => dataConnection }
    );
    const run = await service.run("agent.query_connection_records", verifiedInput({
      projectId: "project-one",
      mode: "recent",
      message: "我刚才收到了哪些邮件？",
      limit: 5,
      toolConfig: {
        sourceId: "gmail-source",
        targetDatasetId: "dataset:project-one:gmail-evidence",
        datasetResourceId: "gmail-evidence",
        timestampFields: ["internalDate"]
      }
    }));
    const result = run?.result as { mode?: string; matched?: number; rows?: Array<{ sourcePrimaryKey?: string }> };
    assert.equal(result.mode, "recent");
    assert.equal(result.matched, 2);
    assert.deepEqual(result.rows?.map((row) => row.sourcePrimaryKey), ["newer-message", "older-message"]);
  });

  it("fails closed without an explicit persisted dataset binding", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "agent-governed-data-connection-missing-binding-test" }
    );
    const run = await service.run("agent.query_connection_records", { projectId: "project-one" });
    assert.equal((run?.result as { ok?: boolean }).ok, false);
    assert.match(String((run?.result as { error?: string }).error), /binding is incomplete/i);
  });
});

function verifiedInput<T extends object>(input: T): T {
  return bindVerifiedAgentObjectAccess(input, {
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one",
    principal: { id: "operator-one", groups: [], roles: [], source: "verified_session" }
  });
}
