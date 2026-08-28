import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RegisteredToolDescriptor, ToolboxDescriptor } from "#shared";
import type { ActionTypeDefinition } from "#shared/actions";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformObjectProviderRegistryResponse, PlatformSavedObjectSetResponse } from "#shared/objects";
import type {
  PlatformActionService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformToolRun,
  PlatformToolService,
  PlatformToolboxTools
} from "../../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";
import { validateAgentDraft } from "./platform_agent_validation.js";

describe("platform agent evidence-first validation", () => {
  it("rejects publish when evidence-first has no evidence binding", async () => {
    const validation = await validateAgentDraft(
      agentDraft({ executionMode: "evidence_first", toolBindings: [], toolNames: [] }),
      undefined,
      undefined,
      undefined,
      undefined,
      "publish"
    );
    assert.equal(validation.ok, false);
    assert.equal(validation.issues.some((issue) => issue.field === "executionMode"), true);
  });
});

const PROJECT_ID = "project-one";
const RESOURCE_ID = "resource-one";
const RESOURCE_TYPE = "runtime-agent";

function verifiedObjectAccess(): PlatformObjectSetAccessRequest {
  return {
    organizationId: "org-agent-validation-test",
    spaceId: "space-agent-validation-test",
    projectId: PROJECT_ID,
    principal: {
      id: "agent-validator",
      roles: ["agent-editor"],
      groups: ["group-agent-editors"],
      permissions: ["ontology:objects:read"],
      source: "verified_session"
    }
  };
}

describe("platform agent validation", () => {
  it("validates saved ObjectSets through the agent runtime resource scope", async () => {
    let capturedAccess: PlatformObjectSetAccessRequest | undefined;
    const objects = objectService(async (_objectSetId, access) => {
      capturedAccess = access;
      return access?.projectId === PROJECT_ID && access.resourceId === RESOURCE_ID
        ? savedObjectSet()
        : null;
    });

    const validation = await validateAgentDraft(agentDraft(), objects, undefined, undefined, undefined, "publish", verifiedObjectAccess());

    assert.equal(validation.ok, true);
    assert.equal(capturedAccess?.projectId, PROJECT_ID);
    assert.equal(capturedAccess?.resourceId, RESOURCE_ID);
    assert.equal(capturedAccess?.resourceType, RESOURCE_TYPE);
  });

  it("rejects saved ObjectSets outside the agent runtime resource scope", async () => {
    const objects = objectService(async (_objectSetId, access) => {
      if (!access?.projectId || !access.resourceId) return savedObjectSet();
      return null;
    });

    const validation = await validateAgentDraft(agentDraft(), objects, undefined, undefined, undefined, "publish", verifiedObjectAccess());

    assert.equal(validation.ok, false);
    assert.equal(validation.summary.errors, 1);
    assert.equal(validation.issues[0]?.field, "savedObjectSet");
  });

  it("rejects publish when registered Agent Studio tool bindings miss required ontology contracts", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        toolNames: ["agent.call_function", "agent.apply_action"],
        toolBindings: [{
          toolName: "agent.call_function",
          config: {}
        }, {
          toolName: "agent.apply_action",
          config: {
            actionTypeId: "action.close-order"
          }
        }]
      }),
      objectService(async () => savedObjectSet()),
      toolService([
        toolDescriptor("agent.call_function", "read"),
        toolDescriptor("agent.apply_action", "write")
      ]),
      undefined,
      undefined,
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, false);
    assert.equal(validation.summary.errors, 2);
    assert.deepEqual(validation.issues.map((issue) => issue.field), ["toolBindings", "toolBindings"]);
    assert.match(validation.issues[0]?.message ?? "", /functionId/);
    assert.match(validation.issues[1]?.message ?? "", /objectTypeId/);
  });

  it("rejects update tool bindings that target a READ_ONLY application variable", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        variables: [{
          variableId: "var-region",
          kind: "string",
          name: "Region",
          accessMode: "READ_ONLY"
        }],
        toolNames: ["agent.update_application_variable"],
        toolBindings: [{
          toolName: "agent.update_application_variable",
          config: { variableId: "var-region" }
        }]
      }),
      undefined,
      toolService([toolDescriptor("agent.update_application_variable", "write")]),
      undefined,
      undefined,
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, false);
    assert.match(validation.issues[0]?.message ?? "", /READ_ONLY/);
  });

  it("rejects publish when configured Agent Studio tools are not registered", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        toolNames: ["agent.call_function"],
        toolBindings: [{
          toolName: "agent.call_function",
          config: {
            functionId: "logic.order-summary"
          }
        }]
      }),
      objectService(async () => savedObjectSet()),
      toolService([]),
      undefined,
      undefined,
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, false);
    assert.equal(validation.summary.errors, 1);
    assert.equal(validation.issues[0]?.field, "toolBindings");
    assert.match(validation.issues[0]?.message ?? "", /not registered/);
  });

  it("rejects publish when configured Logic function is not published or visible", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        toolNames: ["agent.call_function"],
        toolBindings: [{
          toolName: "agent.call_function",
          config: {
            functionId: "logic.published.missing"
          }
        }]
      }),
      objectService(async () => savedObjectSet()),
      toolService([toolDescriptor("agent.call_function", "read")]),
      undefined,
      logicService([]),
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, false);
    assert.equal(validation.summary.errors, 1);
    assert.equal(validation.issues[0]?.field, "toolBindings");
    assert.match(validation.issues[0]?.message ?? "", /not published or is not visible/);
  });

  it("ignores legacy Agent Lite session tool bindings during Studio publish validation", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        toolNames: [
          PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
          PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
          PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME,
          "agent.call_function"
        ],
        toolBindings: [{
          toolName: PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME
        }, {
          toolName: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME
        }, {
          toolName: PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME
        }, {
          toolName: "agent.call_function",
          config: {
            functionId: "logic.order-summary"
          }
        }]
      }),
      objectService(async () => savedObjectSet()),
      toolService([toolDescriptor("agent.call_function", "read")]),
      undefined,
      logicService([logicFunction("logic.order-summary", PROJECT_ID, RESOURCE_ID)]),
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, true);
    assert.equal(validation.issues.some((issue) => issue.id?.includes("_session_") || issue.id?.includes("session")), false);
  });

  it("rejects publish when configured Logic function is outside the agent project resource scope", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        toolNames: ["agent.call_function"],
        toolBindings: [{
          toolName: "agent.call_function",
          config: {
            functionId: "logic.other",
            functionResourceId: "logic-resource-one"
          }
        }]
      }),
      objectService(async () => savedObjectSet()),
      toolService([toolDescriptor("agent.call_function", "read")]),
      undefined,
      logicService([
        logicFunction("logic.other", "project-two", "logic-resource-one")
      ]),
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, false);
    assert.equal(validation.summary.errors, 1);
    assert.equal(validation.issues[0]?.field, "toolBindings");
    assert.match(validation.issues[0]?.message ?? "", /outside the agent project resource scope/);
  });

  it("rejects publish when configured ActionType does not accept the target object type", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        toolNames: ["agent.apply_action"],
        toolBindings: [{
          toolName: "agent.apply_action",
          config: {
            actionTypeId: "action.close-order",
            objectTypeId: "Invoice"
          }
        }]
      }),
      objectService(async () => savedObjectSet()),
      toolService([toolDescriptor("agent.apply_action", "write")]),
      actionService([actionType("action.close-order", "Order")]),
      undefined,
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, false);
    assert.equal(validation.summary.errors, 1);
    assert.equal(validation.issues[0]?.field, "toolBindings");
    assert.match(validation.issues[0]?.message ?? "", /does not accept ontology object type 'Invoice'/);
  });

  it("accepts publish when configured query object type is available in the scoped provider registry", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        toolNames: ["agent.query_objects"],
        toolBindings: [{
          toolName: "agent.query_objects",
          config: {
            objectTypeIds: ["Order"]
          }
        }]
      }),
      objectService(async () => savedObjectSet(), objectProviderRegistry(["Order"])),
      toolService([toolDescriptor("agent.query_objects", "read")]),
      undefined,
      undefined,
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, true);
    assert.equal(validation.issues.some((issue) => issue.field === "toolBindings"), false);
  });

  it("accepts publish when dynamic query object type allowlist is available in the scoped provider registry", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        toolNames: ["agent.query_objects"],
        toolBindings: [{
          toolName: "agent.query_objects",
          config: {
            allowedObjectTypeIds: ["Order", "Invoice"]
          }
        }]
      }),
      objectService(async () => savedObjectSet(), objectProviderRegistry(["Order", "Invoice"])),
      toolService([toolDescriptor("agent.query_objects", "read")]),
      undefined,
      undefined,
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, true);
    assert.equal(validation.issues.some((issue) => issue.field === "toolBindings"), false);
  });

  it("rejects publish when configured query object type is outside the scoped provider registry", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        toolNames: ["agent.query_objects"],
        toolBindings: [{
          toolName: "agent.query_objects",
          config: {
            objectTypeIds: ["Invoice"]
          }
        }]
      }),
      objectService(async () => savedObjectSet(), objectProviderRegistry(["Order"])),
      toolService([toolDescriptor("agent.query_objects", "read")]),
      undefined,
      undefined,
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, false);
    assert.equal(validation.summary.errors, 1);
    assert.equal(validation.issues[0]?.field, "toolBindings");
    assert.match(validation.issues[0]?.message ?? "", /object query type 'Invoice'/);
  });

  it("rejects publish when dynamic query object type allowlist is outside the scoped provider registry", async () => {
    const validation = await validateAgentDraft(
      agentDraft({
        toolNames: ["agent.query_objects"],
        toolBindings: [{
          toolName: "agent.query_objects",
          config: {
            allowedObjectTypeIds: ["Order", "Invoice"]
          }
        }]
      }),
      objectService(async () => savedObjectSet(), objectProviderRegistry(["Order"])),
      toolService([toolDescriptor("agent.query_objects", "read")]),
      undefined,
      undefined,
      "publish",
      verifiedObjectAccess()
    );

    assert.equal(validation.ok, false);
    assert.equal(validation.summary.errors, 1);
    assert.equal(validation.issues[0]?.field, "toolBindings");
    assert.match(validation.issues[0]?.message ?? "", /object query type 'Invoice'/);
  });
});

function objectService(
  getSavedObjectSet: PlatformObjectService["getSavedObjectSet"],
  providerRegistry?: PlatformObjectProviderRegistryResponse
): PlatformObjectService {
  return {
    query: async () => ({ ok: true, kind: "object_query", generatedAt: "", total: 0, items: [], page: { limit: Math.max(1, [].length), nextCursor: null } }),
    objectSet: async () => ({
      ok: true,
      kind: "object_set",
      generatedAt: "",
      objectSetId: "set-empty",
      objectTypeId: "Order",
      total: 0,
      objectIds: [],
      records: []
    }),
    getSavedObjectSet,
    traverse: async () => ({
      ok: true,
      kind: "object_link_traversal",
      generatedAt: "",
      source: null,
      linkTypeId: "",
      direction: "outgoing",
      total: 0,
      objectIds: [],
      missingObjectIds: [],
      records: []
    }),
    search: async () => ({ ok: true, kind: "object_query", generatedAt: "", total: 0, items: [], page: { limit: Math.max(1, [].length), nextCursor: null } }),
    get: async () => null,
    ...(providerRegistry ? {
      providers: async () => providerRegistry
    } : {})
  };
}

function objectProviderRegistry(objectTypeIds: string[]): PlatformObjectProviderRegistryResponse {
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt: "2026-05-31T00:00:00.000Z",
    summary: {
      providers: objectTypeIds.length,
      objectTypes: objectTypeIds.length,
      dataSources: 1,
      links: 0,
      modes: {
        local_store: objectTypeIds.length
      }
    },
    providers: objectTypeIds.map((objectTypeId) => ({
      id: `provider-${objectTypeId}`,
      objectTypeId,
      dataSourceId: "source-orders",
      mode: "local_store",
      primaryKey: "id",
      displayField: "name",
      links: []
    }))
  };
}

function toolDescriptor(name: string, permission: "read" | "write"): RegisteredToolDescriptor {
  return {
    name,
    description: `${name} test tool`,
    permission,
    category: "agent-studio",
    toolboxId: "agent-studio",
    inputSchema: { type: "object", properties: {} },
    outputHint: "Test output"
  };
}

function toolService(descriptors: RegisteredToolDescriptor[]): PlatformToolService {
  const byName = new Map(descriptors.map((descriptor) => [descriptor.name, descriptor]));
  const toolbox: ToolboxDescriptor = {
    id: "agent-studio",
    title: "Agent Studio",
    summary: "Agent Studio test tools",
    permission: "read",
    categories: ["agent-studio"],
    toolCount: descriptors.length,
    toolNames: descriptors.map((descriptor) => descriptor.name),
    keywords: []
  };
  return {
    listToolboxes: () => [toolbox],
    listByToolbox: (toolboxId): PlatformToolboxTools | null => toolboxId === toolbox.id ? { toolbox, tools: descriptors } : null,
    describe: (toolName) => byName.get(toolName) ?? null,
    getResult: async () => null,
    run: async (): Promise<PlatformToolRun | null> => null,
    runAndStore: async () => ({ ok: false, compact: true, error: "not implemented" })
  };
}

function logicService(functions: LogicFunctionDefinition[]): PlatformLogicService {
  return {
    registry: async () => ({
      ok: true,
      generatedAt: "2026-05-31T00:00:00.000Z",
      version: "logic-test",
      functions,
      evalSuites: [],
      gaps: [],
      nextActions: []
    }),
    getFunction: async (functionId) => functions.find((definition) => definition.id === functionId) ?? null,
    updateFunctionPublicationSurfaces: async () => { throw new Error("not implemented"); },
    updateFunctionRuntimeConfiguration: async () => { throw new Error("not implemented"); },
    listDrafts: async () => [],
    getDraft: async () => null,
    upsertDraft: async () => { throw new Error("not implemented"); },
    deleteDraft: async () => { throw new Error("not implemented"); },
    listRuns: async () => [],
    getRun: async () => null,
    listEvalRuns: async () => [],
    getEvalRun: async () => null,
    compareEvalRuns: async () => { throw new Error("not implemented"); },
    previewFunction: async () => { throw new Error("not implemented"); },
    runFunction: async () => { throw new Error("not implemented"); },
    runEvalSuite: async () => { throw new Error("not implemented"); }
  };
}

function actionService(actionTypes: ActionTypeDefinition[]): PlatformActionService {
  return {
    registry: () => ({
      ok: true,
      kind: "action_type_registry",
      generatedAt: "2026-05-31T00:00:00.000Z",
      version: "actions-test",
      summary: {
        actionTypes: actionTypes.length,
        executorV0Supported: 0,
        blocked: 0,
        approvalRequired: actionTypes.length,
        roleProtected: 0,
        markingProtected: 0
      },
      actionTypes,
      configuration: {
        configured: true,
        root: "",
        mode: "configured_overlay",
        files: [],
        validation: {
          ok: true,
          errors: [],
          warnings: []
        }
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
    }),
    validateRegistry: () => ({ ok: true, generatedAt: "", checks: [], issues: [], summary: { actionTypes: 0, errors: 0, warnings: 0 } }),
    get: (actionTypeId) => actionTypes.find((action) => action.id === actionTypeId) ?? actionType(actionTypeId, "Missing"),
    listValidations: async () => [],
    getValidation: async () => { throw new Error("not implemented"); },
    validate: async () => { throw new Error("not implemented"); },
    registryForScope: function () { return this.registry(); },
    validateRegistryForScope: () => ({ ok: true, generatedAt: "", checks: [], issues: [], summary: { actionTypes: 0, errors: 0, warnings: 0 } }),
    getForScope: (actionTypeId) => actionTypes.find((action) => action.id === actionTypeId) ?? null,
    validateRequest: async () => { throw new Error("not implemented"); }
  };
}

function logicFunction(id: string, projectId: string, resourceId: string): LogicFunctionDefinition {
  return {
    id,
    title: { default: id },
    description: { default: id },
    version: "1.0.0",
    status: "stable",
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
    projectBinding: {
      projectId,
      resourceId,
      resourceType: "runtime-logic"
    },
    updatedAt: "2026-05-31T00:00:00.000Z"
  };
}

function actionType(id: string, objectTypeId: string): ActionTypeDefinition {
  return {
    id,
    version: "1.0.0",
    title: id,
    description: id,
    projectId: PROJECT_ID,
    projectBinding: {
      projectId: PROJECT_ID
    },
    objectTypes: [objectTypeId],
    ontology: {
      primaryObjectType: objectTypeId,
      affectedObjectTypes: [objectTypeId],
      effectObjectTypes: [objectTypeId]
    },
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    operation: "update",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "ENABLE_TEST_WRITES",
    riskLevel: "medium",
    authorization: {},
    executor: {
      name: "test",
      supported: true,
      notes: []
    },
    guardrails: []
  };
}

function agentDraft(overrides: Partial<PlatformAgentDraftRecord> = {}): PlatformAgentDraftRecord {
  const timestamp = "2026-05-31T00:00:00.000Z";
  const draft: PlatformAgentDraftRecord = {
    agentId: "agent-one",
    name: "Agent One",
    description: "Scoped validation agent",
    agentType: "standard",
    status: "draft",
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: RESOURCE_TYPE,
    projectBinding: {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE
    },
    locationPath: "/Project One/Agent One",
    createdAt: timestamp,
    updatedAt: timestamp,
    createdBy: "test",
    updatedBy: "test",
    version: 1,
    model: "deepseek-v4-pro",
    temperature: 0,
    instructions: "Use only scoped objects.",
    variables: [{
      variableId: "var-orders",
      kind: "objectSet",
      name: "Orders",
      objectTypeId: "Order",
      savedObjectSetId: "set-orders",
      llmVisible: true
    }],
    toolNames: [],
    toolBindings: [],
    objectSetIds: ["set-orders"],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    }
  };
  return { ...draft, ...overrides };
}

function savedObjectSet(): PlatformSavedObjectSetResponse {
  const timestamp = "2026-05-31T00:00:00.000Z";
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: timestamp,
    objectSet: {
      objectSetId: "set-orders",
      sourceObjectSetId: "source-set-orders",
      name: "Orders",
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE,
      query: { objectTypeId: "Order" },
      objectTypeId: "Order",
      total: 1,
      objectIds: ["order-1"],
      membershipVersion: "v1",
      savedAt: timestamp,
      updatedAt: timestamp
    },
    records: []
  };
}
