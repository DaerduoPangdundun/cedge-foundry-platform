import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MCP_PNG_IMAGE_MIME_TYPE,
  type McpCallToolImageContent,
  type McpCallToolResult,
  type McpJsonRpcResponse
} from "#shared/mcp-protocol";
import type { LogicFunctionRunResponse, LogicRegistryResponse } from "#shared/logic";
import type { McpToolSurfaceResponse } from "#shared/mcp";
import type { PlatformLogicService, PlatformMcpService } from "../../core/runtime/platform_runtime_services.js";
import { handlePlatformMcpJsonRpc } from "./platform_mcp_protocol.js";

const ONE_PIXEL_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";

describe("platform MCP protocol", () => {
  it("rejects oversized JSON-RPC batches before dispatch", async () => {
    let toolSurfaceCalls = 0;
    const response = await handlePlatformMcpJsonRpc(
      Array.from({ length: 101 }, (_value, index) => ({
        jsonrpc: "2.0",
        id: index,
        method: "tools/list"
      })),
      {
        mcp: {
          toolSurface: async () => {
            toolSurfaceCalls += 1;
            return mcpService().toolSurface();
          }
        }
      }
    );

    assert.equal(response.status, 400);
    assert.equal(toolSurfaceCalls, 0);
    assert.ok(response.body && !Array.isArray(response.body) && "error" in response.body);
    assert.equal(response.body.error.code, -32600);
    assert.match(response.body.error.message, /batch exceeds the 100 request limit/);
  });

  it("bounds JSON-RPC batch dispatch concurrency while preserving response order", async () => {
    let active = 0;
    let maxActive = 0;
    let toolSurfaceCalls = 0;
    const baseMcp = mcpService();
    const response = await handlePlatformMcpJsonRpc(
      Array.from({ length: 24 }, (_value, index) => ({
        jsonrpc: "2.0",
        id: index,
        method: "tools/list"
      })),
      {
        mcp: {
          toolSurface: async (options) => {
            toolSurfaceCalls += 1;
            active += 1;
            maxActive = Math.max(maxActive, active);
            await new Promise((resolve) => setTimeout(resolve, 2));
            try {
              return await baseMcp.toolSurface(options);
            } finally {
              active -= 1;
            }
          }
        }
      }
    );

    assert.equal(response.status, 200);
    assert.equal(toolSurfaceCalls, 24);
    assert.equal(maxActive, 8);
    assert.ok(Array.isArray(response.body));
    assert.deepEqual(response.body.map((item) => item.id), Array.from({ length: 24 }, (_value, index) => index));
  });

  it("returns compressed inline PNG image content for Logic function outputs", async () => {
    const requests: Parameters<PlatformLogicService["runFunction"]>[0][] = [];
    const response = await handlePlatformMcpJsonRpc(toolCallRequest(), {
      mcp: mcpService(),
      logic: logicService({
        answer: "Chart ready.",
        chart: {
          name: "chart.png",
          mimeType: MCP_PNG_IMAGE_MIME_TYPE,
          data: ONE_PIXEL_PNG_BASE64
        }
      }, requests),
      actor: {
        userId: "mcp-user",
        username: "mcp-user@example.com",
        displayName: "MCP User",
        organizationId: "org-mcp",
        spaceId: "space-mcp"
      }
    });

    const result = callToolResult(response.body);
    const image = result.content.find((item): item is McpCallToolImageContent => item.type === "image");
    assert.equal(result.content[0]?.type, "text");
    assert.equal(image?.mimeType, MCP_PNG_IMAGE_MIME_TYPE);
    assert.ok(Buffer.from(image?.data ?? "", "base64").length > 0);
    const outputs = result.structuredContent?.outputs as Record<string, unknown>;
    const chart = outputs.chart as Record<string, unknown>;
    assert.equal(chart.data, undefined);
    assert.equal((chart.mcpImage as Record<string, unknown>).inlined, true);
    assert.equal(Array.isArray((result.structuredContent?.mcp as Record<string, unknown>).images), true);
    assert.deepEqual(requests[0], {
      functionId: "agent-function:chart",
      input: { question: "show chart" },
      mode: "read_only",
      actor: "mcp-user",
      credentialActor: {
        userId: "mcp-user",
        username: "mcp-user@example.com",
        displayName: "MCP User",
        organizationId: "org-mcp",
        spaceId: "space-mcp"
      },
      organizationId: "org-mcp",
      spaceId: "space-mcp"
    });
  });

  it("omits inline PNG content when the compressed image exceeds the MCP size cap", async () => {
    const response = await handlePlatformMcpJsonRpc(toolCallRequest(), {
      mcp: mcpService(),
      logic: logicService({
        answer: "Chart ready.",
        chart: {
          mimeType: MCP_PNG_IMAGE_MIME_TYPE,
          data: ONE_PIXEL_PNG_BASE64
        }
      }),
      contentOptions: {
        maxInlineImageBytes: 16
      }
    });

    const result = callToolResult(response.body);
    assert.equal(result.content.some((item) => item.type === "image"), false);
    const outputs = result.structuredContent?.outputs as Record<string, unknown>;
    const chart = outputs.chart as Record<string, unknown>;
    const imageMetadata = chart.mcpImage as Record<string, unknown>;
    assert.equal(chart.data, undefined);
    assert.equal(imageMetadata.inlined, false);
    assert.equal(imageMetadata.omittedReason, "too_large");
  });
});

function toolCallRequest() {
  return {
    jsonrpc: "2.0" as const,
    id: 1,
    method: "tools/call",
    params: {
      name: "agent.function.chart",
      arguments: {
        question: "show chart"
      }
    }
  };
}

function callToolResult(body: McpJsonRpcResponse | McpJsonRpcResponse[] | undefined): McpCallToolResult {
  assert.ok(body && !Array.isArray(body));
  assert.equal("error" in body, false);
  return (body as Extract<McpJsonRpcResponse, { result: unknown }>).result as McpCallToolResult;
}

function mcpService(): PlatformMcpService {
  return {
    toolSurface: async (): Promise<McpToolSurfaceResponse> => ({
      ok: true,
      kind: "mcp_tool_surface",
      generatedAt: "2026-06-09T00:00:00.000Z",
      version: "mcp-test-v1",
      summary: {
        total: 1,
        ontologyObjectQueries: 0,
        ontologyActions: 0,
        logicFunctions: 0,
        agentFunctions: 1,
        runtimeTools: 0,
        readOnly: 1,
        writeCapable: 0
      },
      tools: [{
        id: "mcp.agent.function.chart",
        name: "agent.function.chart",
        title: { default: "Chart Agent Function" },
        description: { default: "Returns a chart." },
        kind: "agent_function",
        source: {
          kind: "agent_studio",
          id: "agent-function:chart",
          functionId: "agent-function:chart"
        },
        schema: {
          inputs: [],
          outputs: [{
            id: "answer",
            label: { default: "Answer" },
            type: "string",
            required: true
          }]
        },
        governance: {
          permission: "read",
          executionMode: "read_only",
          readPolicy: "current_user",
          auditLevel: "summary",
          approvalRequired: false,
          destructive: false
        },
        endpoints: [{ method: "POST", path: "/api/logic/runs" }],
        tags: ["agent-studio"]
      }],
      gaps: [],
      nextActions: []
    })
  };
}

function logicService(
  outputs: Record<string, unknown>,
  requests: Parameters<PlatformLogicService["runFunction"]>[0][] = []
): PlatformLogicService {
  return {
    runFunction: async (request): Promise<LogicFunctionRunResponse> => {
      requests.push(request);
      return {
        ok: true,
        run: {
          runId: "run-chart-1",
          functionId: "agent-function:chart",
          status: "completed",
          mode: "read_only",
          actor: "tester",
          startedAt: "2026-06-09T00:00:00.000Z",
          completedAt: "2026-06-09T00:00:01.000Z",
          input: { question: "show chart" },
          outputs,
          blocks: [],
          trace: [],
          problems: [],
          proposalRequired: false,
          audit: {
            toolCalls: 0,
            actionProposals: 0,
            llmBlocks: 0
          }
        }
      };
    },
    registry: async (): Promise<LogicRegistryResponse> => ({
      ok: true,
      generatedAt: "2026-06-09T00:00:00.000Z",
      version: "logic-test-v1",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: []
    }),
    getFunction: async () => null,
    updateFunctionPublicationSurfaces: async () => {
      throw new Error("not used");
    },
    updateFunctionRuntimeConfiguration: async () => {
      throw new Error("not used");
    },
    listDrafts: async () => [],
    getDraft: async () => null,
    upsertDraft: async () => {
      throw new Error("not used");
    },
    deleteDraft: async () => {
      throw new Error("not used");
    },
    listRuns: async () => [],
    getRun: async () => null,
    listEvalRuns: async () => [],
    getEvalRun: async () => null,
    compareEvalRuns: async () => {
      throw new Error("not used");
    },
    previewFunction: async () => {
      throw new Error("not used");
    },
    runEvalSuite: async () => {
      throw new Error("not used");
    }
  };
}
