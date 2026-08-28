import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RegisteredToolDescriptor } from "#shared";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import {
  createPlatformAgentRuntimeKernel,
  type PlatformAgentRuntimeKernelPlugin,
  type PlatformAgentRuntimeKernelToolExecution
} from "./platform_agent_runtime_kernel.js";
import {
  createPlatformAgentGovernedWritePolicyPlugin,
  PLATFORM_AGENT_GOVERNED_WRITE_POLICY_PLUGIN_ID
} from "./platform_agent_runtime_kernel_plugins.js";
import { runAgentWithToolRuntime } from "./platform_agent_runtime.js";
import { createPlatformAgentRuntimeSession } from "./platform_agent_runtime_session.js";
import { createPlatformAgentRuntimeProfileRegistry } from "./platform_agent_runtime_profile.js";
import {
  PROJECT_ID,
  RESOURCE_ID,
  RESOURCE_TYPE,
  agentDraft,
  fakeToolService,
  toolDescriptor
} from "./platform_agent_runtime.test_support.js";

const scope = {
  agentId: "agent-kernel-test",
  projectId: PROJECT_ID,
  resourceId: RESOURCE_ID,
  resourceType: RESOURCE_TYPE,
  actor: "kernel-tester",
  organizationId: "org-kernel",
  spaceId: "space-kernel"
} as const;

function execution(
  descriptor: RegisteredToolDescriptor,
  draftPatch: Partial<PlatformAgentDraftRecord> = {}
): Omit<PlatformAgentRuntimeKernelToolExecution, "scope" | "signal"> {
  const draft = agentDraft(draftPatch);
  return {
    draft,
    toolName: descriptor.name,
    providerToolName: descriptor.name.replaceAll(".", "_"),
    toolCallId: "call-kernel-test",
    descriptor,
    binding: { toolName: descriptor.name },
    arguments: {},
    input: {}
  };
}

describe("platform Agent runtime kernel", () => {
  it("mounts dependencies in order and unwinds plugin effects in reverse order", async () => {
    const lifecycle: string[] = [];
    const plugins: PlatformAgentRuntimeKernelPlugin[] = [
      {
        id: "extension",
        requires: ["foundation"],
        setup: (context) => {
          lifecycle.push("mount:extension");
          context.effect(() => {
            lifecycle.push("effect:extension");
          });
          return () => {
            lifecycle.push("dispose:extension");
          };
        }
      },
      {
        id: "foundation",
        setup: (context) => {
          lifecycle.push("mount:foundation");
          context.effect(() => {
            lifecycle.push("effect:foundation");
          });
          return () => {
            lifecycle.push("dispose:foundation");
          };
        }
      }
    ];
    const kernel = await createPlatformAgentRuntimeKernel({ scope, plugins });

    assert.deepEqual(kernel.pluginIds, ["foundation", "extension"]);
    assert.deepEqual(lifecycle, ["mount:foundation", "mount:extension"]);

    await kernel.dispose();
    await kernel.dispose();
    assert.deepEqual(lifecycle, [
      "mount:foundation",
      "mount:extension",
      "dispose:extension",
      "effect:extension",
      "dispose:foundation",
      "effect:foundation"
    ]);
  });

  it("rejects missing dependencies, cycles, and duplicate plugin identities", async () => {
    await assert.rejects(
      () => createPlatformAgentRuntimeKernel({
        scope,
        plugins: [{ id: "consumer", requires: ["missing"], setup: () => undefined }]
      }),
      /requires missing plugin missing/
    );
    await assert.rejects(
      () => createPlatformAgentRuntimeKernel({
        scope,
        plugins: [
          { id: "left", requires: ["right"], setup: () => undefined },
          { id: "right", requires: ["left"], setup: () => undefined }
        ]
      }),
      /dependency cycle/
    );
    await assert.rejects(
      () => createPlatformAgentRuntimeKernel({
        scope,
        plugins: [
          { id: "duplicate", setup: () => undefined },
          { id: "duplicate", setup: () => undefined }
        ]
      }),
      /Duplicate Agent runtime kernel plugin/
    );
  });

  it("rolls back already mounted effects when plugin setup fails", async () => {
    const lifecycle: string[] = [];
    await assert.rejects(
      () => createPlatformAgentRuntimeKernel({
        scope,
        plugins: [
          {
            id: "foundation",
            setup: (context) => {
              context.effect(() => {
                lifecycle.push("dispose:foundation");
              });
            }
          },
          {
            id: "failing",
            setup: (context) => {
              context.effect(() => {
                lifecycle.push("dispose:failing");
              });
              throw new Error("setup failed");
            }
          }
        ]
      }),
      /setup failed/
    );
    assert.deepEqual(lifecycle, ["dispose:failing", "dispose:foundation"]);
  });

  it("fans progress through the kernel and keeps tool guards monotonic", async () => {
    const observed: string[] = [];
    const kernel = await createPlatformAgentRuntimeKernel({
      scope,
      progress: async (event) => {
        observed.push(`host:${event.phase}`);
      },
      plugins: [
        {
          id: "observer",
          setup: (context) => {
            context.observeProgress((event, eventScope) => {
              assert.equal(Object.isFrozen(event), true);
              observed.push(`plugin:${event.phase}:${eventScope.agentId}`);
            });
            context.guardTool(() => undefined);
          }
        },
        {
          id: "restriction",
          setup: (context) => {
            context.guardTool((toolExecution) => {
              assert.equal(Object.isFrozen(toolExecution), true);
              assert.equal(Object.isFrozen(toolExecution.arguments), true);
              assert.equal(Object.isFrozen(toolExecution.input), true);
              return "project policy denied this tool";
            });
            context.guardTool(() => undefined);
          }
        }
      ]
    });

    await kernel.progress({ phase: "tool_call", status: "running", message: "Checking tool." });
    const decision = await kernel.authorizeTool(execution(toolDescriptor("agent.query_objects", "read")));

    assert.deepEqual(observed, ["host:tool_call", "plugin:tool_call:agent-kernel-test"]);
    assert.deepEqual(decision, {
      kind: "deny",
      reason: "project policy denied this tool",
      pluginId: "restriction"
    });
    await kernel.dispose();
  });

  it("fails closed when a tool policy guard throws", async () => {
    const kernel = await createPlatformAgentRuntimeKernel({
      scope,
      plugins: [{
        id: "broken-policy",
        setup: (context) => context.guardTool(() => {
          throw new Error("internal policy detail");
        })
      }]
    });

    assert.deepEqual(
      await kernel.authorizeTool(execution(toolDescriptor("agent.query_objects", "read"))),
      {
        kind: "deny",
        reason: "Agent runtime policy guard broken-policy failed closed.",
        pluginId: "broken-policy"
      }
    );
    await kernel.dispose();
  });

  it("provides typed services and immutable live events within one runtime profile", async () => {
    const session = createPlatformAgentRuntimeSession({
      agentId: scope.agentId,
      projectId: scope.projectId,
      resourceId: scope.resourceId,
      resourceType: scope.resourceType,
      draftVersion: 1
    });
    const observed: string[] = [];
    const kernel = await createPlatformAgentRuntimeKernel({
      scope,
      profileId: "evidence_first",
      plugins: [
        {
          id: "session-provider",
          setup: (context) => context.provide("session.events", session)
        },
        {
          id: "model-observer",
          requires: ["session-provider"],
          setup: (context) => context.on("model/pre-request", (event) => {
            assert.equal(Object.isFrozen(event), true);
            assert.equal(Object.isFrozen(event.configuredToolNames), true);
            observed.push(`${event.turn}:${event.messageCount}`);
          })
        }
      ]
    });

    assert.equal(kernel.profileId, "evidence_first");
    assert.equal(kernel.service("session.events"), session);
    assert.equal(kernel.requireService("session.events"), session);
    await kernel.emit("model/pre-request", {
      turn: 2,
      messageCount: 4,
      configuredToolNames: ["agent.query_objects"],
      stagedToolNames: []
    });
    assert.deepEqual(observed, ["2:4"]);
    await kernel.dispose();
    assert.equal(kernel.service("session.events"), undefined);
  });

  it("rejects duplicate service providers and rolls the first provider back", async () => {
    const session = createPlatformAgentRuntimeSession({
      agentId: scope.agentId,
      projectId: scope.projectId,
      resourceId: scope.resourceId,
      resourceType: scope.resourceType,
      draftVersion: 1
    });
    await assert.rejects(
      () => createPlatformAgentRuntimeKernel({
        scope,
        plugins: [
          { id: "first", setup: (context) => context.provide("session.events", session) },
          { id: "second", setup: (context) => context.provide("session.events", session) }
        ]
      }),
      /service session\.events is already provided by first/
    );
  });

  it("keeps governed proposals executable while denying arbitrary write tools", async () => {
    const kernel = await createPlatformAgentRuntimeKernel({
      scope,
      plugins: [createPlatformAgentGovernedWritePolicyPlugin()]
    });

    assert.deepEqual(
      await kernel.authorizeTool(execution(toolDescriptor("agent.query_objects", "read"))),
      { kind: "allow" }
    );
    assert.deepEqual(
      await kernel.authorizeTool(execution(toolDescriptor("agent.apply_action", "write"))),
      { kind: "allow" }
    );
    assert.deepEqual(
      await kernel.authorizeTool(execution(toolDescriptor("custom.mutate_object", "write"))),
      {
        kind: "deny",
        reason: "write tool requires approval",
        pluginId: PLATFORM_AGENT_GOVERNED_WRITE_POLICY_PLUGIN_ID
      }
    );
    await kernel.dispose();
  });

  it("mounts custom policy for one run, records its decision, and disposes it", async () => {
    const { service, calls } = fakeToolService([toolDescriptor("agent.query_objects", "read")]);
    const lifecycle: string[] = [];
    let modelCalls = 0;
    const executionResult = await runAgentWithToolRuntime(
      agentDraft({
        status: "published",
        toolNames: ["agent.query_objects"],
        toolBindings: [{ toolName: "agent.query_objects" }]
      }),
      "Query the governed objects",
      undefined,
      {
        input: "Query the governed objects",
        actor: "kernel-tester",
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE,
        projectBinding: { projectId: PROJECT_ID, resourceId: RESOURCE_ID, resourceType: RESOURCE_TYPE }
      },
      {
        runtimeId: "platform-agent-kernel-integration-test",
        appRoot: process.cwd(),
        runtimeProfileRegistry: createPlatformAgentRuntimeProfileRegistry([{
          id: "test-policy-profile",
          capabilities: {
            id: "test-policy-profile",
            execution: "custom",
            interaction: "batch",
            durableSession: "required",
            resume: "unsupported",
            writeGovernance: "proposal_only"
          }
        }]),
        runtimeProfile: () => ({
          id: "test-policy-profile",
          plugins: [{
            id: "test.read-policy",
            requires: [PLATFORM_AGENT_GOVERNED_WRITE_POLICY_PLUGIN_ID],
            setup: (context) => {
              lifecycle.push(`mount:${context.scope.agentId}`);
              context.guardTool((toolExecution) =>
                toolExecution.toolName === "agent.query_objects" ? "query blocked by test policy" : undefined
              );
              return () => {
                lifecycle.push(`dispose:${context.scope.agentId}`);
              };
            }
          }]
        }),
        chatFactory: () => ({
          async completeWithTools() {
            modelCalls += 1;
            return modelCalls === 1
              ? {
                  content: "",
                  finishReason: "tool_calls",
                  toolCalls: [{
                    id: "kernel-tool-call",
                    name: "agent_query_objects",
                    arguments: { objectTypeId: "Order", limit: 5 }
                  }]
                }
              : { content: "The query was blocked by policy.", finishReason: "stop", toolCalls: [] };
          }
        })
      },
      { namespace: "platform-agent-kernel-integration-test" },
      undefined,
      service,
      undefined
    );

    assert.equal(executionResult.status, "completed");
    assert.equal(executionResult.toolCalls[0]?.ok, false);
    assert.equal(executionResult.toolCalls[0]?.error, "query blocked by test policy");
    assert.deepEqual(calls, []);
    assert.deepEqual(lifecycle, ["mount:agent-1", "dispose:agent-1"]);
    assert.deepEqual(
      executionResult.runtimeSession?.events
        .filter((event) => event.type === "model/request" || event.type === "tool/call" || event.type === "tool/result" || event.type === "session/end")
        .map((event) => event.type),
      ["model/request", "tool/call", "tool/result", "model/request", "session/end"]
    );
    assert.deepEqual(
      executionResult.runtimeSession?.events.map((event) => event.seq),
      executionResult.runtimeSession?.events.map((_, index) => index + 1)
    );
    const sessionStart = executionResult.runtimeSession?.events[0];
    assert.equal(sessionStart?.type, "session/start");
    assert.equal(
      sessionStart?.type === "session/start" ? sessionStart.payload.runtimeProfileId : undefined,
      "test-policy-profile"
    );
    assert.equal(
      executionResult.trace.some((event) =>
        event.type === "tool_execution" &&
        event.metadata?.policyPluginId === "test.read-policy" &&
        event.metadata?.policyDecision === "deny"
      ),
      true
    );
  });
});
