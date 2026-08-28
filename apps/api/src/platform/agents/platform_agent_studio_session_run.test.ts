import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformMemoryService } from "../../core/runtime/platform_runtime_services.js";
import { createPlatformAgentStudioService } from "./platform_agents.js";

const PROJECT_ID = "project-one";
const RESOURCE_ID = "resource-one";
const RESOURCE_TYPE = "runtime-agent";

describe("Agent Studio temporary knowledge session runs", () => {
  it("uses the temporary session boundary for unpublished Studio test runs", async () => {
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => ({
        ok: true,
        query,
        datasetId,
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectId: scope.projectId,
        resourceId: scope.resourceId,
        resourceType: scope.resourceType,
        indexId: scope.indexId,
        retrieval: "keyword" as const,
        results: []
      })
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "studio-draft-session-test",
      defaultModel: "test-model",
      memory,
      chatFactory: () => ({
        async completeWithTools() {
          return { content: "Draft session answer", toolCalls: [] };
        }
      })
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Draft Session Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    assert.equal(created.draft.status, "draft");
    const session = await service.createSession!(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    const run = await service.runSession!(created.draft.agentId, session.session.sessionId, {
      input: "Use this temporary conversation.",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    assert.equal(run.kind, "agent_test_run");
    assert.equal(run.runMode, "test");
    assert.equal(run.answer, "Draft session answer");
  });
});
