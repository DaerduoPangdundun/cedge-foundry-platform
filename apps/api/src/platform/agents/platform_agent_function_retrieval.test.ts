import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformAgentDraftRecord, PlatformAgentRetrievalContextBinding, PlatformAgentRunRequest } from "#shared/agents";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import { loadFunctionRetrievalContext } from "./platform_agent_function_retrieval.js";
import { loadAutomaticRetrievalContext } from "./platform_agent_runtime_retrieval.js";

const definition: LogicFunctionDefinition = {
  id: "retrieval-function",
  title: { default: "Port retrieval" },
  description: { default: "Retrieves port context." },
  version: "1.2.0",
  status: "stable",
  inputs: [
    { id: "messages", label: { default: "Messages" }, type: "array", required: true },
    { id: "selectedPort", label: { default: "Selected port" }, type: "string", required: false }
  ],
  outputs: [{ id: "retrievedPrompt", label: { default: "Retrieved prompt" }, type: "string", required: true }],
  blocks: [],
  toolBindings: [],
  actionBindings: [],
  ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
  execution: { defaultMode: "read_only", allowedModes: ["read_only"], reviewPolicy: "none", auditLevel: "summary" },
  functionInterface: {
    rid: "ri.function-interface.platform.aip-agents-context-retrieval",
    version: "1.0.0",
    decorator: "AipAgentsContextRetrieval",
    inputs: ["messages"],
    outputType: "string"
  },
  evalSuiteIds: [],
  tags: ["retrieval"],
  projectBinding: { projectId: "project-1", resourceId: "logic-1", resourceType: "runtime-logic" },
  updatedAt: "2026-08-02T00:00:00.000Z"
};

const draft = {
  agentId: "agent-1",
  projectId: "project-1",
  resourceId: "agent-resource-1",
  resourceType: "runtime-agent",
  projectBinding: { projectId: "project-1", resourceId: "agent-resource-1", resourceType: "runtime-agent" },
  variables: [{ variableId: "selected-port", kind: "string", name: "Selected port", defaultValue: "Singapore" }]
} as unknown as PlatformAgentDraftRecord;

const request = {
  projectId: "project-1",
  resourceId: "agent-resource-1",
  resourceType: "runtime-agent",
  actor: "user-1",
  organizationId: "org-1",
  spaceId: "space-1"
} as PlatformAgentRunRequest;

function options(run: PlatformLogicService["runFunction"]): Parameters<typeof loadFunctionRetrievalContext>[0]["options"] {
  return {
    runtimeId: "test-runtime",
    logic: {
      getFunction: async () => definition,
      runFunction: run
    } as unknown as PlatformLogicService
  };
}

const context: PlatformAgentRetrievalContextBinding = {
  contextId: "function-context",
  sourceType: "function",
  title: "Port retrieval",
  functionId: definition.id,
  applicationVariableIds: ["selected-port"],
  maxContextChars: 1_000
};

test("runs the published retrieval Function with messages and selected application variables", async () => {
  let observedInput: Record<string, unknown> | undefined;
  const result = await loadFunctionRetrievalContext({
    context,
    draft,
    userInput: "Which port is ready?",
    variables: { "selected-port": "Singapore" },
    request,
    options: options(async (runRequest) => {
      observedInput = runRequest.input;
      return { ok: true, run: {
        runId: "run-1",
        functionId: definition.id,
        status: "completed",
        mode: "read_only",
        startedAt: "2026-08-02T00:00:00.000Z",
        completedAt: "2026-08-02T00:00:01.000Z",
        input: runRequest.input,
        outputs: { retrievedPrompt: "Port Singapore is ready." },
        blocks: [],
        trace: [],
        problems: [],
        proposalRequired: false,
        audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
      } };
    }),
    storage: { namespace: "agent-test" }
  });
  assert.deepEqual(observedInput?.messages, [{ role: "user", content: "Which port is ready?" }]);
  assert.equal(observedInput?.selectedPort, "Singapore");
  assert.equal(result.resultCount, 1);
  assert.equal(result.trace.status, "completed");
  assert.match(result.text ?? "", /Port Singapore is ready/);
});

test("fails closed for a Function without the official retrieval interface", async () => {
  const result = await loadFunctionRetrievalContext({
    context,
    draft,
    userInput: "hello",
    request,
    options: {
      ...options(async () => { throw new Error("must not run"); }),
      logic: {
        getFunction: async () => ({ ...definition, functionInterface: undefined }),
        runFunction: async () => { throw new Error("must not run"); }
      } as unknown as PlatformLogicService
    },
    storage: { namespace: "agent-test" }
  });
  assert.equal(result.resultCount, 0);
  assert.equal(result.trace.status, "failed");
  assert.match(String(result.trace.error), /AipAgentsContextRetrieval/);
});

test("routes Function-backed context through the automatic retrieval orchestrator", async () => {
  const progress: string[] = [];
  const result = await loadAutomaticRetrievalContext({
    draft: {
      ...draft,
      publishSettings: { function: { enabled: false }, retrievalContexts: [context] }
    },
    userInput: "Which port is ready?",
    variables: { "selected-port": "Singapore" },
    request,
    options: options(async (runRequest) => ({
      ok: true,
      run: {
        runId: "run-orchestrated",
        functionId: definition.id,
        status: "completed",
        mode: "read_only",
        startedAt: "2026-08-02T00:00:00.000Z",
        completedAt: "2026-08-02T00:00:01.000Z",
        input: runRequest.input,
        outputs: { retrievedPrompt: "Orchestrated port context." },
        blocks: [],
        trace: [],
        problems: [],
        proposalRequired: false,
        audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
      }
    })),
    storage: { namespace: "agent-test" },
    hooks: {
      progress: async (event) => {
        progress.push(event.status);
      }
    }
  });
  assert.equal(result.resultCount, 1);
  assert.equal(result.errorCount, 0);
  assert.match(result.contextText ?? "", /Orchestrated port context/);
  assert.deepEqual(result.traceContexts.map((trace) => trace.sourceType), ["function"]);
  assert.deepEqual(progress, ["running", "completed"]);
});
