import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SearchResult } from "#shared/evidence";
import type { PlatformToolService } from "../../core/runtime/platform_runtime_services.js";
import { createPlatformCoreAssistantService } from "./platform_core_runtime_assistant.js";

const searchResult: SearchResult = {
  id: "resource-one",
  kind: "project-resource",
  title: "Operations Dashboard",
  context: "Project One",
  text: "Published operational dashboard for Project One.",
  score: 0.94,
  raw: { projectId: "project-one" }
};

describe("platform core assistant", () => {
  it("runs the governed scenario/tool/evidence chain instead of returning the runtime stub", async () => {
    let capturedInput: Record<string, unknown> | undefined;
    const tools = {
      describe: () => ({
        name: "agent.search_platform_context",
        description: "Search governed platform context.",
        permission: "read",
        category: "platform-context",
        toolboxId: "platform.agent-studio"
      }),
      run: async (_name: string, input: unknown) => {
        capturedInput = input as Record<string, unknown>;
        return {
          tool: {} as never,
          call: {
            name: "agent.search_platform_context",
            permission: "read" as const,
            input,
            resultSummary: "Found one result."
          },
          result: { ok: true, results: [searchResult] }
        };
      }
    } as unknown as PlatformToolService;
    const assistant = createPlatformCoreAssistantService({
      runtimeId: "test-runtime",
      sourceConnector: "none",
      sourceSystem: "test",
      presetEnvHint: "PLATFORM_PRESET_ID=test",
      logicVersion: "test-v1"
    }, {
      appRoot: process.cwd(),
      storage: { namespace: "test" },
      tools
    });

    const response = await assistant.answer("Find the operations dashboard", {
      useLlm: true,
      limit: 5,
      scope: {
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        actor: "user-one"
      }
    });

    assert.equal(response.intent, "platform_context_search");
    assert.equal(response.evidence.length, 1);
    assert.equal(response.evidencePackage?.evidence.length, 1);
    assert.match(response.answer, /Operations Dashboard/);
    assert.equal(response.toolCalls[0]?.name, "agent.search_platform_context");
    assert.equal(response.audit?.written, false);
    assert.equal(response.llmUsed, false);
    assert.match(response.llmError ?? "", /No default governed model/);
    assert.equal(capturedInput?.projectId, "project-one");
    assert.equal(capturedInput?.actor, "user-one");
    assert.equal(capturedInput?.scope, "current_project");
  });

  it("returns an explicit evidence gap when governed search has no match", async () => {
    const tools = {
      describe: () => ({
        name: "agent.search_platform_context",
        description: "Search governed platform context.",
        permission: "read",
        category: "platform-context",
        toolboxId: "platform.agent-studio"
      }),
      run: async () => ({
        tool: {} as never,
        call: {
          name: "agent.search_platform_context",
          permission: "read" as const,
          input: {},
          resultSummary: "No result."
        },
        result: { ok: true, results: [] }
      })
    } as unknown as PlatformToolService;
    const assistant = createPlatformCoreAssistantService({
      runtimeId: "test-runtime",
      sourceConnector: "none",
      sourceSystem: "test",
      presetEnvHint: "PLATFORM_PRESET_ID=test",
      logicVersion: "test-v1"
    }, {
      appRoot: process.cwd(),
      storage: { namespace: "test" },
      tools
    });

    const response = await assistant.answer("Unknown resource", {
      useLlm: false,
      limit: 5,
      scope: { projectId: "project-one" }
    });

    assert.equal(response.evidence.length, 0);
    assert.equal(response.evidencePackage?.gaps[0]?.id, "no-visible-context");
    assert.match(response.answer, /No permission-scoped platform context matched/);
  });
});
