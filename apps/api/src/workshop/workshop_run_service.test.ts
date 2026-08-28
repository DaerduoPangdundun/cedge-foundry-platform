import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  ActionTypeRegistryResponse,
  WriteProposalRequest
} from "#shared/actions";
import type { LogicFunctionDefinition, LogicFunctionRunRequest, LogicFunctionRunResponse } from "#shared/logic";
import { normalizeWorkshopDraftPayload, type WorkshopDraftRecord } from "#shared/workshop";
import type {
  PlatformActionService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformWriteProposalService,
  PlatformWorkshopService
} from "../core/runtime/platform_runtime_services.js";
import { runWorkshopWidget, WorkshopRunError } from "./workshop_run_service.js";

describe("workshop run service", () => {
  it("submits the Action through the governed proposal service instead of presenting a Logic preview as execution", async () => {
    const action = actionType();
    let submitted: WriteProposalRequest | undefined;
    const result = await runWorkshopWidget(
      "draft-1",
      {
        widgetId: "button-create-report",
        actionId: action.id,
        actor: "tester",
        mode: "submit",
        input: { reportText: "Governed Workshop submission" }
      },
      { projectId: "project-1" },
      {
        workshop: workshopService(draftRecord()),
        actions: actionService(action),
        principal: { id: "tester", groups: [], permissions: [] },
        targetPolicy: {
          requireSavedObjectSet: false,
          source: "explicit_env",
          realWritesEnabled: false,
          configuredValue: false,
          envFlag: "PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS"
        },
        proposals: proposalService((request) => {
          submitted = request;
        })
      }
    );

    assert.equal(result.logicRun, undefined);
    assert.equal(result.proposal?.proposalId, "proposal-workshop-1");
    assert.equal(result.runtimeObject.runId, "proposal-workshop-1");
    assert.equal(submitted?.actionTypeId, action.id);
    assert.deepEqual(submitted?.parameters, { reportText: "Governed Workshop submission" });
    assert.equal(submitted?.requestedBy, "tester");
  });

  it("runs button group action widgets and returns an output runtime object", async () => {
    const action = actionType();
    const result = await runWorkshopWidget(
      "draft-1",
      {
        widgetId: "button-create-report",
        actionId: action.id,
        actor: "tester",
        input: {
          reportText: "Engine vibration during climb."
        }
      },
      { projectId: "project-1" },
      {
        workshop: workshopService(draftRecord()),
        actions: actionService(action),
        logic: logicService()
      }
    );

    assert.equal(result.ok, true);
    assert.equal(result.outputVariable.id, "reports-output");
    assert.equal(result.runtimeObject.widgetId, "button-create-report");
    assert.equal(result.runtimeObject.objectTypeId, "IncidentReport");
    assert.equal(result.runtimeObject.properties["Report Text"], "Engine vibration during climb.");
    assert.equal(result.logicRun?.functionId, "logic.create-report");
  });

  it("applies governed widget defaults and rejects user overrides for read-only parameters", async () => {
    const action = actionType();
    action.parameters[0] = {
      ...action.parameters[0],
      inputMode: "read_only",
      defaultValue: { kind: "static", value: "global default" }
    };
    const draft = draftRecord();
    draft.payload.widgets[0]!.configuration.parameterDefaults = {
      reportText: "workshop default"
    };

    const result = await runWorkshopWidget(
      "draft-1",
      {
        widgetId: "button-create-report",
        actor: "tester",
        input: { reportText: "untrusted override" }
      },
      { projectId: "project-1" },
      {
        workshop: workshopService(draft),
        actions: actionService(action),
        logic: logicService()
      }
    );

    assert.equal(result.logicRun?.input.reportText, "workshop default");
  });

  it("fails closed when required or enumerated parameters are invalid", async () => {
    const action = actionType();
    action.parameters[0] = {
      ...action.parameters[0],
      enumValues: ["Allowed"]
    };

    await assert.rejects(
      () => runWorkshopWidget(
        "draft-1",
        {
          widgetId: "button-create-report",
          actor: "tester",
          input: { reportText: "Not allowed" }
        },
        { projectId: "project-1" },
        {
          workshop: workshopService(draftRecord()),
          actions: actionService(action),
          logic: logicService()
        }
      ),
      (error: unknown) => error instanceof WorkshopRunError && error.status === 422
    );
  });

  it("enforces submission criteria with the verified principal before Logic runs", async () => {
    const action = actionType();
    action.submissionCriteria = {
      logic: "all",
      conditions: [
        {
          id: "current-user",
          left: { source: "current_user", userAttribute: "id" },
          operator: "is",
          right: { source: "static", value: "authorized-user" }
        }
      ],
      failureMessage: "Only the authorized user can submit."
    };

    await assert.rejects(
      () => runWorkshopWidget(
        "draft-1",
        {
          widgetId: "button-create-report",
          actor: "tester",
          input: { reportText: "Engine vibration." }
        },
        { projectId: "project-1" },
        {
          workshop: workshopService(draftRecord()),
          actions: actionService(action),
          logic: logicService(),
          principal: {
            id: "different-user",
            roles: [],
            groups: [],
            permissions: [],
            source: "verified_session"
          }
        }
      ),
      (error: unknown) => error instanceof WorkshopRunError
        && error.status === 422
        && error.message === "Only the authorized user can submit."
    );
  });

  it("resolves a hidden current-object parameter only after authoritative project lookup", async () => {
    const action = actionType();
    action.parameters.unshift({
      id: "vessel",
      label: "Vessel",
      type: "object_ref",
      objectType: "Vessel",
      required: true,
      inputMode: "read_only",
      visibility: "hidden",
      defaultValue: { kind: "current_object" }
    });
    const draft = draftRecord();
    draft.payload.variables.push({
      id: "vessels",
      name: "Vessels",
      type: { kind: "object_set", objectTypeIds: ["Vessel"] },
      definition: { kind: "ontology_object_set", objectTypeIds: ["Vessel"] }
    });
    draft.payload.widgets[0]!.inputs.objects = { variableId: "vessels" };

    const result = await runWorkshopWidget(
      "draft-1",
      {
        widgetId: "button-create-report",
        actor: "tester",
        currentObject: { objectTypeId: "Vessel", objectId: "vessel-7" },
        input: {
          reportText: "Engine vibration.",
          vessel: { objectTypeId: "Vessel", objectId: "forged" }
        }
      },
      { projectId: "project-1" },
      {
        workshop: workshopService(draft),
        actions: actionService(action),
        logic: logicService(),
        objects: objectService("Vessel", "vessel-7"),
        objectAccess: { projectId: "project-1" } as never
      }
    );

    assert.deepEqual(result.logicRun?.input.vessel, {
      objectTypeId: "Vessel",
      objectId: "vessel-7"
    });
  });

  it("rejects a current object that is absent from authoritative project scope", async () => {
    const action = actionType();
    action.parameters.unshift({
      id: "vessel",
      label: "Vessel",
      type: "object_ref",
      objectType: "Vessel",
      required: true,
      inputMode: "read_only",
      visibility: "hidden",
      defaultValue: { kind: "current_object" }
    });
    const draft = draftRecord();
    draft.payload.variables.push({
      id: "vessels",
      name: "Vessels",
      type: { kind: "object_set", objectTypeIds: ["Vessel"] },
      definition: { kind: "ontology_object_set", objectTypeIds: ["Vessel"] }
    });
    draft.payload.widgets[0]!.inputs.objects = { variableId: "vessels" };

    await assert.rejects(
      () => runWorkshopWidget(
        "draft-1",
        {
          widgetId: "button-create-report",
          actor: "tester",
          currentObject: { objectTypeId: "Vessel", objectId: "forged" },
          input: { reportText: "Engine vibration." }
        },
        { projectId: "project-1" },
        {
          workshop: workshopService(draft),
          actions: actionService(action),
          logic: logicService(),
          objects: objectService(),
          objectAccess: { projectId: "project-1" } as never
        }
      ),
      (error: unknown) => error instanceof WorkshopRunError
        && error.status === 422
        && error.message.includes("verified project scope")
    );
  });
});

function draftRecord(): WorkshopDraftRecord {
  return {
    draftId: "draft-1",
    appId: "workshop",
    projectId: "project-1",
    title: "Workshop app",
    purpose: "Run button group actions.",
    payload: normalizeWorkshopDraftPayload({
      schemaVersion: 1,
      id: "workshop-app",
      name: "Workshop app",
      description: "Run button group actions.",
      variables: [
        {
          id: "reports-output",
          name: "Button Group 1 Output object set",
          type: { kind: "object_set", objectTypeIds: ["IncidentReport"] },
          definition: {
            kind: "widget_output",
            widgetId: "button-create-report",
            outputId: "affected_objects"
          }
        }
      ],
      widgets: [
        {
          id: "button-create-report",
          kind: "buttonGroup",
          name: "Create report",
          inputs: {},
          outputs: { affected_objects: { variableId: "reports-output" } },
          configuration: { actionTypeId: "create-report" }
        }
      ],
      layout: {
        pages: [{
          id: "main",
          title: "Main",
          externalId: "main",
          root: {
            id: "main:root",
            kind: "container",
            direction: "columns",
            children: [{
              id: "button-create-report:slot",
              kind: "widget",
              widgetId: "button-create-report"
            }]
          }
        }],
        overlays: []
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true },
        theme: "system"
      }
    }),
    createdAt: "2026-06-18T00:00:00.000Z",
    updatedAt: "2026-06-18T00:00:00.000Z",
    savedBy: "tester",
    version: 1
  };
}

function actionType(): ActionTypeDefinition {
  return {
    id: "create-report",
    version: "1",
    title: "Create Incident Report",
    description: "",
    operation: "create_document",
    objectTypes: ["IncidentReport"],
    ontology: {
      primaryObjectType: "IncidentReport",
      affectedObjectTypes: ["IncidentReport"],
      effectObjectTypes: ["IncidentReport"]
    },
    riskLevel: "low",
    executionMode: "executor_v0",
    approvalRequired: false,
    realWriteEnvironmentFlag: "",
    parameters: [
      {
        id: "reportText",
        label: "Report Text",
        type: "string",
        required: true
      }
    ],
    validationRules: [],
    effects: [
      {
        id: "create-report-effect",
        kind: "create",
        target: "IncidentReport",
        description: "Create report"
      }
    ],
    requiredToolboxes: [],
    executor: {
      name: "logic",
      supported: true,
      notes: [],
      function: { functionId: "logic.create-report" }
    } as ActionTypeDefinition["executor"] & { function: { functionId: string } },
    guardrails: []
  };
}

function actionRegistry(action: ActionTypeDefinition): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-06-18T00:00:00.000Z",
    version: "test",
    summary: {
      actionTypes: 1,
      executorV0Supported: 1,
      blocked: 0,
      approvalRequired: 0,
      roleProtected: 0,
      markingProtected: 0
    },
    actionTypes: [action],
    configuration: {
      configured: true,
      root: "test",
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
      approvalRequiredForChanges: false,
      roleBasedAuthorization: false,
      markingBasedAuthorization: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function actionService(action: ActionTypeDefinition): PlatformActionService {
  return {
    registry: () => actionRegistry(action)
  } as unknown as PlatformActionService;
}

function logicFunction(): LogicFunctionDefinition {
  return {
    id: "logic.create-report",
    title: { default: "Create report" },
    description: { default: "" },
    version: "1",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["IncidentReport"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "auto_execute",
      allowedModes: ["auto_execute"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: {
      projectId: "project-1",
      resourceId: "logic-resource",
      resourceType: "runtime-logic"
    },
    updatedAt: "2026-06-18T00:00:00.000Z"
  };
}

function logicRun(input: Record<string, unknown>): LogicFunctionRunResponse {
  return {
    ok: true,
    run: {
      runId: "logic-run-1",
      functionId: "logic.create-report",
      projectId: "project-1",
      status: "completed",
      mode: "auto_execute",
      actor: "tester",
      startedAt: "2026-06-18T00:00:00.000Z",
      completedAt: "2026-06-18T00:00:01.000Z",
      input,
      outputs: {
        summary: "Incident report created"
      },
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
}

function logicService(): PlatformLogicService {
  return {
    getFunction: async () => logicFunction(),
    runFunction: async (request: LogicFunctionRunRequest) => logicRun(request.input)
  } as unknown as PlatformLogicService;
}

function workshopService(draft: WorkshopDraftRecord): PlatformWorkshopService {
  return {
    getDraft: async () => draft
  } as unknown as PlatformWorkshopService;
}

function proposalService(
  onCreate: (request: WriteProposalRequest) => void
): PlatformWriteProposalService {
  return {
    create: async (request: WriteProposalRequest) => {
      onCreate(request);
      return {
        ok: true,
        kind: "write_proposal",
        proposal: {
          proposalId: "proposal-workshop-1",
          projectId: request.projectId,
          organizationId: request.organizationId,
          spaceId: request.spaceId,
          requestedBy: request.requestedBy,
          createdAt: "2026-07-25T00:00:00.000Z",
          status: "draft",
          mode: "write_proposed",
          riskLevel: "medium",
          title: "Create incident report",
          question: request.question,
          operation: "unknown",
          actionTypeId: request.actionTypeId,
          target: request.target ?? "IncidentReport",
          parameters: request.parameters,
          rationale: request.rationale ?? "",
          actions: [],
          approvalRequired: true,
          requiredChecks: [],
          evidence: [],
          blockedReason: ""
        },
        audit: { written: true }
      };
    }
  } as unknown as PlatformWriteProposalService;
}

function objectService(
  objectTypeId?: string,
  objectId?: string
): PlatformObjectService {
  return {
    get: async () => objectTypeId && objectId
      ? { objectTypeId, objectId }
      : null
  } as unknown as PlatformObjectService;
}
