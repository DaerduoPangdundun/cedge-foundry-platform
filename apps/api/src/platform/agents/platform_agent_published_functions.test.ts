import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentDraftRecord, PlatformAgentRunRecord } from "#shared/agents";
import type { LogicFunctionDefinition } from "#shared/logic";
import {
  agentFunctionInputText,
  agentFunctionSession,
  agentFunctionVariables,
  agentPublishedFunctionDefinition,
  logicRunRecordFromAgentRun
} from "./platform_agent_published_functions.js";

const GENERATED_AT = "2026-07-01T00:00:00.000Z";

function logicDefinition(): LogicFunctionDefinition {
  return {
    id: "agent-function:demo-agent:runDemoAgent",
    title: { default: "Run demo agent" },
    description: { default: "Runs the published demo agent." },
    version: "1",
    status: "beta",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: GENERATED_AT
  };
}

function agentRun(status: PlatformAgentRunRecord["status"], llmError?: string): PlatformAgentRunRecord {
  return {
    ok: true,
    kind: "agent_run",
    generatedAt: GENERATED_AT,
    createdAt: GENERATED_AT,
    runId: `run-${status}`,
    conversationId: "ri.aip-agents..session.123e4567-e89b-42d3-a456-426614174000",
    agentId: "demo-agent",
    projectId: "demo-project",
    resourceId: "agent-resource",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "demo-project",
      resourceId: "agent-resource",
      resourceType: "runtime-agent"
    },
    status,
    input: "Compare the uploaded files.",
    answer: status === "completed" ? "Comparison complete." : "Agent run did not complete.",
    toolCalls: [],
    trace: [],
    validation: {
      ok: true,
      generatedAt: GENERATED_AT,
      summary: {
        variables: 0,
        objectSetVariables: 0,
        savedObjectSets: 0,
        errors: 0,
        warnings: 0
      },
      issues: []
    },
    llm: {
      used: status === "completed",
      dryRun: false,
      model: "deepseek-v4-pro",
      ...(llmError ? { error: llmError } : {})
    },
    audit: {
      actor: "tester",
      persisted: true,
      variables: 0,
      objectSets: 0,
      toolCalls: 0,
      resultRefs: []
    }
  };
}

describe("published agent function run records", () => {
  it("projects the official chatbot function signature and application variables", () => {
    const definition = agentPublishedFunctionDefinition(publishedAgentDraft());

    assert.ok(definition);
    assert.deepEqual(definition.inputs.map(({ id, type, required }) => ({ id, type, required })), [
      { id: "userInput", type: "string", required: true },
      { id: "sessionRid", type: "string", required: false },
      { id: "region", type: "string", required: false },
      { id: "shipments", type: "object_set", required: false }
    ]);
    assert.deepEqual(definition.outputs.map(({ id, type, required }) => ({ id, type, required })), [
      { id: "markdownResponse", type: "string", required: true },
      { id: "sessionRid", type: "string", required: true },
      { id: "region", type: "string", required: false },
      { id: "shipments", type: "object_set", required: false }
    ]);
    assert.equal(definition.blocks[0]?.outputKey, "markdownResponse");
    assert.deepEqual(definition.evalSuiteIds, [
      "agent-eval:agent-function:demo-agent:portReadiness"
    ]);
  });

  it("prefers userInput while retaining legacy input aliases and scoped variables", () => {
    const variables = publishedAgentDraft().variables;
    assert.equal(agentFunctionInputText({ userInput: "Official input", query: "Legacy input" }), "Official input");
    assert.equal(agentFunctionInputText({ query: "Legacy input" }), "Legacy input");
    assert.deepEqual(agentFunctionVariables({
      userInput: "Do not expose as state",
      region: "Singapore",
      ignored: "not configured",
      variables: { legacyState: "kept" }
    }, variables), {
      legacyState: "kept",
      region: "Singapore"
    });
  });

  it("creates official session RIDs and validates continuation RIDs", () => {
    const created = agentFunctionSession({ sessionRid: null });
    assert.match(created.sessionRid, /^ri\.aip-agents\.\.session\.[0-9a-f-]{36}$/);
    assert.equal(created.continuing, false);
    assert.deepEqual(agentFunctionSession({ sessionRid: created.sessionRid }), {
      sessionRid: created.sessionRid,
      continuing: true
    });
    assert.throws(() => agentFunctionSession({ sessionRid: "" }), /sessionRid must use the format/);
  });

  it("maps incomplete agent runs to failed Logic runs with visible problem details", () => {
    const run = logicRunRecordFromAgentRun(
      logicDefinition(),
      {
        functionId: "agent-function:demo-agent:runDemoAgent",
        input: { query: "Compare the uploaded files." },
        mode: "read_only",
        actor: "tester"
      },
      agentRun("incomplete", "Model did not produce a final answer after tool execution.")
    );

    assert.equal(run.status, "failed");
    assert.equal(run.blocks[0]?.status, "failed");
    assert.equal(run.trace[0]?.status, "failed");
    assert.equal(run.trace[1]?.status, "failed");
    assert.equal(run.problems.length, 1);
    assert.equal(run.problems[0]?.code, "agent_run_incomplete");
    assert.match(run.problems[0]?.message ?? "", /Model did not produce a final answer/);
    assert.deepEqual(run.problems[0]?.details, {
      agentRunId: "run-incomplete",
      agentRunStatus: "incomplete"
    });
  });

  it("keeps completed agent runs as completed Logic runs", () => {
    const run = logicRunRecordFromAgentRun(
      logicDefinition(),
      {
        functionId: "agent-function:demo-agent:runDemoAgent",
        input: { query: "Compare the uploaded files." },
        mode: "read_only",
        actor: "tester"
      },
      {
        ...agentRun("completed"),
        parameterUpdates: {
          region: { type: "string", value: "Singapore" }
        }
      }
    );

    assert.equal(run.status, "completed");
    assert.equal(run.blocks[0]?.status, "completed");
    assert.equal(run.blocks[0]?.outputKey, "markdownResponse");
    assert.equal(run.outputs.markdownResponse, "Comparison complete.");
    assert.equal(run.outputs.sessionRid, "ri.aip-agents..session.123e4567-e89b-42d3-a456-426614174000");
    assert.equal(run.outputs.region, "Singapore");
    assert.equal(run.outputs.answer, "Comparison complete.");
    assert.equal(run.problems.length, 0);
  });
});

function publishedAgentDraft(): PlatformAgentDraftRecord {
  return {
    agentId: "demo-agent",
    name: "Port readiness chatbot",
    description: "Answers port readiness questions.",
    agentType: "standard",
    status: "published",
    projectId: "demo-project",
    resourceId: "agent-resource",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "demo-project",
      resourceId: "agent-resource",
      resourceType: "runtime-agent"
    },
    locationPath: "/Projects/Demo/Chatbots/agent-resource",
    createdAt: GENERATED_AT,
    updatedAt: GENERATED_AT,
    createdBy: "tester",
    updatedBy: "tester",
    version: 1,
    model: "deepseek-v4-pro",
    temperature: 0,
    instructions: "Answer with governed evidence.",
    variables: [
      { variableId: "region", kind: "string", name: "Region", accessMode: "READ_WRITE" },
      { variableId: "shipments", kind: "objectSet", name: "Shipments", accessMode: "READ_ONLY" },
      { variableId: "sessionRid", kind: "string", name: "Reserved collision" }
    ],
    toolNames: [],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    },
    publishedAt: GENERATED_AT,
    publishedBy: "tester",
    publishedFunction: {
      functionId: "agent-function:demo-agent:portReadiness",
      agentId: "demo-agent",
      ontologyId: "ontology-main",
      functionName: "Port readiness chatbot",
      apiName: "portReadiness",
      description: "Answers port readiness questions.",
      version: "1",
      projectId: "demo-project",
      resourceId: "agent-resource",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "demo-project",
        resourceId: "agent-resource",
        resourceType: "runtime-agent"
      },
      publicationSurfaces: ["api"],
      publishedAt: GENERATED_AT,
      publishedBy: "tester"
    }
  };
}
