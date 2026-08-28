import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  ActionTypeRegistryResponse
} from "#shared/actions";
import type {
  LogicFunctionDefinition,
  LogicRegistryResponse
} from "#shared/logic";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { RegisteredToolDescriptor, ToolboxDescriptor } from "#shared";
import type {
  PlatformActionService,
  PlatformLogicService,
  PlatformOntologyService,
  PlatformToolService
} from "../../core/runtime/platform_runtime_services.js";
import { buildPlatformMcpToolSurface } from "./platform_mcp_projection.js";

describe("platform MCP tool-surface projection", () => {
  it("keeps governed ontology/action/function surfaces separate from internal runtime tools", async () => {
    const surface = await buildPlatformMcpToolSurface(testServices(), {
      projectId: "project-one"
    });

    assert.equal(surface.kind, "mcp_tool_surface");
    assert.equal(surface.summary.ontologyObjectQueries, 1);
    assert.equal(surface.summary.ontologyActions, 1);
    assert.equal(surface.summary.agentFunctions, 1);
    assert.equal(surface.summary.runtimeTools, 0);
    assert.equal(surface.tools.some((tool) => tool.name === "platform.echo"), false);
    assert.equal(surface.tools.some((tool) => tool.kind === "logic_function"), false);
    const agentTool = surface.tools.find((tool) => tool.kind === "agent_function");
    assert.equal(agentTool?.name, "agent.function.microportagent");
    assert.equal(agentTool?.projectBinding?.resourceId, "agent-resource-one");

    const diagnosticSurface = await buildPlatformMcpToolSurface(testServices(), {
      projectId: "project-one",
      includeRuntimeTools: true
    });

    assert.equal(diagnosticSurface.summary.runtimeTools, 1);
    assert.equal(diagnosticSurface.tools.some((tool) => tool.name === "platform.echo"), true);
  });
});

function testServices() {
  return {
    ontology: ontologyService(),
    actions: actionService(),
    logic: logicService(),
    tools: toolService()
  };
}

function ontologyService(): PlatformOntologyService {
  const registry: OntologyRegistryResponse = {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-06-09T00:00:00.000Z",
    version: "ontology-test-v1",
    summary: {
      nodeTypes: 1,
      linkTypes: 0,
      dataSources: 1,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [{
      id: "microport",
      label: { default: "Microport" },
      description: { default: "Hospital collaboration orders." },
      category: "sales",
      primaryKey: "id",
      displayField: "hospital_name",
      dataSources: ["sales-hospitals"],
      properties: [{
        id: "hospital_name",
        label: { default: "Hospital name" },
        type: "string"
      }],
      tools: [],
      projectBinding: {
        projectId: "project-one",
        resourceId: "dataset-resource-one",
        resourceType: "dataset"
      }
    }],
    links: [],
    dataSources: [{
      id: "sales-hospitals",
      label: { default: "Sales hospitals" },
      kind: "dataset",
      status: "ready",
      description: { default: "Demo hospital sales." },
      evidence: [],
      projectBinding: {
        projectId: "project-one",
        resourceId: "dataset-resource-one",
        resourceType: "dataset"
      }
    }],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "memory",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
  return {
    registry: () => registry
  };
}

function actionService(): PlatformActionService {
  const action: ActionTypeDefinition = {
    id: "microport.update_forecast",
    version: "1.0.0",
    title: "Update forecast",
    description: "Create a governed forecast update proposal.",
    projectId: "project-one",
    resourceId: "agent-resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "agent-resource-one",
      resourceType: "runtime-agent"
    },
    operation: "update_document",
    objectTypes: ["microport"],
    ontology: {
      primaryObjectType: "microport",
      affectedObjectTypes: ["microport"],
      effectObjectTypes: []
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "disabled",
    parameters: [{
      id: "hospital",
      label: "Hospital",
      type: "string",
      required: true
    }],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
  const registry: ActionTypeRegistryResponse = {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-06-09T00:00:00.000Z",
    version: "action-test-v1",
    summary: {
      actionTypes: 1,
      executorV0Supported: 0,
      blocked: 0,
      approvalRequired: 1,
      roleProtected: 0,
      markingProtected: 0
    },
    actionTypes: [action],
    configuration: {
      configured: true,
      root: "memory",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      roleBasedAuthorization: false,
      markingBasedAuthorization: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
  return {
    registry: () => registry,
    registryForScope: () => registry,
    validateRegistry: () => ({ ok: true, errors: [], warnings: [], issues: [] }) as never,
    validateRegistryForScope: () => ({ ok: true, errors: [], warnings: [], issues: [] }) as never,
    get: () => action,
    getForScope: () => action,
    listValidations: async () => [],
    getValidation: async () => {
      throw new Error("not used");
    },
    validate: async () => {
      throw new Error("not used");
    },
    validateRequest: async () => {
      throw new Error("not used");
    }
  };
}

function logicService(): PlatformLogicService {
  const registry: LogicRegistryResponse = {
    ok: true,
    generatedAt: "2026-06-09T00:00:00.000Z",
    version: "logic-test-v1",
    functions: [
      agentFunction(),
      logicFunctionWithoutMcpServerSurface()
    ],
    evalSuites: [],
    gaps: [],
    nextActions: []
  };
  return {
    registry: async () => registry,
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
    runFunction: async () => {
      throw new Error("not used");
    },
    runEvalSuite: async () => {
      throw new Error("not used");
    }
  };
}

function agentFunction(): LogicFunctionDefinition {
  return {
    id: "agent-function:agent-one:microport",
    title: { default: "Microport Function" },
    description: { default: "Published Agent Studio function." },
    version: "1.0.0",
    status: "beta",
    inputs: [{
      id: "question",
      label: { default: "Question" },
      type: "string",
      required: true
    }],
    outputs: [{
      id: "answer",
      label: { default: "Answer" },
      type: "string",
      required: true
    }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["microport"],
      readPolicy: "current_user"
    },
    publication: {
      ontologySpaceId: "demo",
      objectTypeIds: ["microport"],
      surfaces: ["api", "agent_tool", "workshop", "mcp_server"]
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: ["agent-published-function", "api:microportAgent"],
    projectBinding: {
      projectId: "project-one",
      resourceId: "agent-resource-one",
      resourceType: "runtime-agent"
    },
    updatedAt: "2026-06-09T00:00:00.000Z"
  };
}

function logicFunctionWithoutMcpServerSurface(): LogicFunctionDefinition {
  return {
    ...agentFunction(),
    id: "logic.internal.hidden",
    title: { default: "Hidden internal logic" },
    publication: {
      ontologySpaceId: "demo",
      objectTypeIds: ["microport"],
      surfaces: ["api", "agent_tool", "workshop"]
    },
    tags: []
  };
}

function toolService(): PlatformToolService {
  const toolbox: ToolboxDescriptor = {
    id: "platform.core",
    title: "Platform core",
    summary: "Internal runtime tools.",
    permission: "read",
    categories: ["debug"],
    toolCount: 1,
    toolNames: ["platform.echo"],
    keywords: ["debug"]
  };
  const tool: RegisteredToolDescriptor = {
    name: "platform.echo",
    description: "Internal echo tool.",
    permission: "read",
    category: "debug",
    toolboxId: "platform.core",
    inputSchema: { type: "object" },
    outputHint: "echo"
  };
  return {
    listToolboxes: () => [toolbox],
    listByToolbox: () => ({ toolbox, tools: [tool] }),
    describe: () => tool,
    getResult: async () => null,
    run: async () => null,
    runAndStore: async () => ({ ok: false, compact: true, error: "not used" })
  };
}
