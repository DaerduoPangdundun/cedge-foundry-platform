import { describe, expect, it } from "vitest";
import type { ActionType, LogicDraftRecord, LogicFunctionDefinition, ObjectType } from "../../../shared/types";
import { actionTypeCreateRequestFromSelection } from "../../../shared/ontology-action-type-model";
import {
  actionTypeCreateBackdropSelection,
  actionTypeDraftPayload,
  actionTypeDraftNameFromRequest,
  actionTypeFunctionOptionsFromProjectDrafts,
  mergeActionTypeFunctionOptions,
  actionTypeInitialTab,
  actionTypeWizardStepClassName
} from "./CreateActionTypeModel";

describe("CreateActionTypeModel", () => {
  it("extracts action type create requests from selection", () => {
    const request = {
      kind: "actionType" as const,
      source: "aipLogicPublishedFunction" as const,
      publishedFunction: {
        functionId: "logic.published.draft-1",
        title: "Support triage",
        version: "0.1.0",
        objectTypeIds: ["SupportRequest"]
      }
    };

    expect(actionTypeCreateRequestFromSelection({
      type: "ontologyActionTypeCreateRequest",
      id: "new-action",
      payload: request
    })).toEqual(request);
    expect(actionTypeInitialTab(request)).toBe("function");
  });

  it("keeps create-menu action requests blank", () => {
    const request = actionTypeCreateRequestFromSelection({
      type: "ontologyCreateRequest",
      id: "actionType",
      payload: { kind: "actionType", title: "Action type" }
    });

    expect(request).toEqual({
      kind: "actionType",
      source: "createMenu",
      title: "Action type"
    });
    expect(actionTypeInitialTab(request)).toBe("object");
  });

  it("keeps the source object as the backdrop for contextual action creation", () => {
    const objectType = supportRequestObjectType();
    const selection = {
      type: "ontologyActionTypeCreateRequest",
      id: "new-action",
      payload: {
        kind: "actionType" as const,
        source: "createMenu" as const,
        initialObjectTypeId: objectType.id
      }
    };

    expect(actionTypeCreateBackdropSelection(selection, [objectType])).toEqual({
      type: "objectType",
      id: objectType.id,
      payload: objectType
    });
    expect(actionTypeCreateBackdropSelection(selection, [])).toBeNull();
    expect(actionTypeCreateBackdropSelection({
      ...selection,
      payload: { kind: "actionType", source: "createMenu" }
    }, [objectType])).toBeNull();
  });

  it("marks action type wizard step state", () => {
    expect(actionTypeWizardStepClassName(0, 1)).toBe("object-wizard-step complete");
    expect(actionTypeWizardStepClassName(1, 1)).toBe("object-wizard-step active");
    expect(actionTypeWizardStepClassName(2, 1)).toBe("object-wizard-step");
  });

  it("derives the draft action type name from the launch source", () => {
    expect(actionTypeDraftNameFromRequest({
      kind: "actionType",
      source: "aipLogicPublishedFunction",
      publishedFunction: {
        functionId: "logic.published.draft-1",
        title: "Support triage",
        version: "1.0.0",
        objectTypeIds: ["SupportRequest"]
      }
    }, "New action")).toBe("Support triage");
    expect(actionTypeDraftNameFromRequest({
      kind: "actionType",
      source: "createMenu",
      title: "New action"
    }, "Fallback")).toBe("New action");
  });

  it("lists only published project logic drafts as function options", () => {
    const options = actionTypeFunctionOptionsFromProjectDrafts([
      logicDraft({ status: "validated", publishedFunctionId: undefined }),
      logicDraft({
        draftId: "draft-published",
        publishedFunctionId: "logic.published.draft-published",
        status: "publish_ready"
      })
    ]);

    expect(options).toEqual([expect.objectContaining({
      draftId: "draft-published",
      functionId: "logic.published.draft-published",
      objectTypeIds: ["SupportRequest"],
      inputs: [
        { id: "supportRequestText", label: "Support Request Text", type: "string", required: true }
      ],
      projectId: "project-1",
      title: "Support triage",
      version: "1.0.0"
    })]);
  });

  it("prefers project-loaded function options over request fallbacks with no inputs", () => {
    const merged = mergeActionTypeFunctionOptions(
      [{
        functionId: "logic.published.draft-1",
        title: "Fallback",
        version: "1.0.0",
        objectTypeIds: [],
        inputs: []
      }],
      [{
        functionId: "logic.published.draft-1",
        title: "Project function",
        version: "1.0.0",
        objectTypeIds: ["SupportRequest"],
        inputs: [{ id: "text", label: "Text", type: "string", required: true }]
      }]
    );

    expect(merged[0]).toEqual(expect.objectContaining({
      title: "Project function",
      objectTypeIds: ["SupportRequest"],
      inputs: [{ id: "text", label: "Text", type: "string", required: true }]
    }));
  });

  it("builds a backend action type draft payload from the wizard state", () => {
    const payload = actionTypeDraftPayload({
      actionName: "Create and Triage Hotel Support",
      activeTab: "function",
      autoUpgrade: true,
      description: "Route support requests.",
      request: {
        kind: "actionType",
        source: "aipLogicPublishedFunction",
        publishedFunction: {
          functionId: "logic.published.support-triage",
          title: "Support triage",
          version: "1.0.0",
          objectTypeIds: ["SupportRequest"]
        }
      },
      selectedFunction: {
        functionId: "logic.published.support-triage",
        title: "Support triage",
        version: "1.0.0",
        objectTypeIds: ["SupportRequest"],
        inputs: [{ id: "supportRequestText", label: "Support Request Text", type: "string", required: true }]
      }
    });

    expect(payload).toEqual(expect.objectContaining({
      id: "create_and_triage_hotel_support",
      title: "Create and Triage Hotel Support",
      actionKind: "function",
      executionMode: "executor_v0",
      objectTypes: ["SupportRequest"],
      revertButtonAfterSubmission: false,
      form: {
        layout: "form",
        contentOrder: ["supportRequestText"]
      },
      formContentOrder: ["supportRequestText"],
      ontology: {
        primaryObjectType: "SupportRequest",
        affectedObjectTypes: ["SupportRequest"],
        effectObjectTypes: ["SupportRequest"]
      },
      parameters: [{ id: "supportRequestText", label: "Support Request Text", type: "string", required: true }]
    }));
    expect(payload.executor).toEqual(expect.objectContaining({
      name: "logic_function",
      supported: true
    }));
    expect(payload.effects).toEqual([expect.objectContaining({
      kind: "function",
      target: "logic.published.support-triage",
      function: {
        functionId: "logic.published.support-triage",
        version: "1.0.0",
        versionRange: "^1.0.0",
        autoUpgrade: true,
        inputMappings: [{
          functionInputId: "supportRequestText",
          parameterId: "supportRequestText"
        }],
        provenanceObjectTypeIds: ["SupportRequest"]
      }
    })]);
    expect(payload.submissionCriteria).toEqual({
      logic: "all",
      conditions: [],
      failureMessage: "",
      scope: "organization",
      submitterMode: "everyone_in_scope",
      submittingActions: "visible_to_submitters"
    });
    expect(payload.guardrails).toEqual([
      "submission_criteria_required",
      "submitter_scope:organization",
      "submitter_mode:everyone_in_scope"
    ]);
  });

  it("maps one list-of-structs Function input to governed batch item parameters", () => {
    const payload = actionTypeDraftPayload({
      actionName: "Resolve support requests",
      activeTab: "function",
      autoUpgrade: false,
      batchExecution: true,
      description: "",
      request: { kind: "actionType" },
      selectedFunction: {
        functionId: "logic.resolve-support-batch",
        title: "Resolve support batch",
        version: "2.0.0",
        objectTypeIds: ["SupportRequest"],
        inputs: [{
          id: "requests",
          label: "Requests",
          type: "object_set",
          required: true,
          structFields: [
            { id: "request", name: "Request", type: "object", required: true },
            { id: "resolution", name: "Resolution", type: "string", required: true }
          ]
        }]
      }
    });

    expect(payload.parameters).toEqual([
      { id: "request", label: "Request", type: "object_ref", required: true },
      { id: "resolution", label: "Resolution", type: "string", required: true }
    ]);
    expect(payload.formContentOrder).toEqual(["request", "resolution"]);
    expect(payload).toEqual(expect.objectContaining({
      executionMode: "executor_v0",
      executor: expect.objectContaining({
        name: "logic_function",
        supported: true
      })
    }));
    expect(payload.effects).toEqual([expect.objectContaining({
      function: expect.objectContaining({
        inputMappings: [],
        batchExecution: {
          enabled: true,
          listInputId: "requests",
          itemMappings: [
            { fieldId: "request", parameterId: "request" },
            { fieldId: "resolution", parameterId: "resolution" }
          ]
        }
      })
    })]);
  });

  it("rejects batch execution for Functions without one list-of-structs input", () => {
    expect(() => actionTypeDraftPayload({
      actionName: "Invalid batch",
      activeTab: "function",
      autoUpgrade: false,
      batchExecution: true,
      description: "",
      request: { kind: "actionType" },
      selectedFunction: {
        functionId: "logic.invalid-batch",
        title: "Invalid batch",
        version: "1.0.0",
        objectTypeIds: [],
        inputs: [{ id: "request", label: "Request", type: "object", required: true }]
      }
    })).toThrow("Batched execution requires exactly one Function input containing a list of structs.");
  });

  it("persists selected submission criteria in the action type payload", () => {
    const payload = actionTypeDraftPayload({
      actionName: "Escalate support issue",
      activeTab: "function",
      autoUpgrade: false,
      description: "",
      request: {
        kind: "actionType",
        source: "aipLogicPublishedFunction",
        publishedFunction: {
          functionId: "logic.published.support-triage",
          title: "Support triage",
          version: "1.0.0",
          objectTypeIds: ["SupportRequest"]
        }
      },
      selectedFunction: null,
      submissionScope: "group",
      submitterMode: "specific_submitters"
    });

    expect(payload.submissionCriteria).toEqual(expect.objectContaining({
      scope: "group",
      submitterMode: "specific_submitters"
    }));
    expect(payload.guardrails).toEqual(expect.arrayContaining([
      "submitter_scope:group",
      "submitter_mode:specific_submitters"
    ]));
  });

  it("uses the official caret boundary for 0.x Function auto upgrades", () => {
    const payload = actionTypeDraftPayload({
      actionName: "Resolve ticket",
      activeTab: "function",
      autoUpgrade: true,
      description: "",
      request: { kind: "actionType", source: "createMenu" },
      selectedFunction: {
        functionId: "logic.resolve-ticket",
        title: "Resolve ticket",
        version: "0.4.0",
        objectTypeIds: ["DemoTicket"],
        inputs: []
      }
    });

    expect((payload.effects as ActionType["effects"])[0]?.function).toEqual(expect.objectContaining({
      version: "0.4.0",
      versionRange: "^0.4.0",
      autoUpgrade: true
    }));
  });

  it("creates an ontology modify rule and generated form parameters from live object metadata", () => {
    const payload = actionTypeDraftPayload({
      actionName: "Update support priority",
      activeTab: "object",
      autoUpgrade: false,
      description: "Update the governed priority.",
      request: {
        kind: "actionType",
        source: "createMenu"
      },
      selectedFunction: null,
      objectRule: {
        kind: "update",
        objectType: supportRequestObjectType(),
        propertyIds: ["priority"]
      }
    });

    expect(payload).toEqual(expect.objectContaining({
      actionKind: "object",
      executionMode: "proposal_only",
      objectTypes: ["SupportRequest"],
      ontology: {
        primaryObjectType: "SupportRequest",
        affectedObjectTypes: ["SupportRequest"],
        effectObjectTypes: ["SupportRequest"]
      },
      parameters: [
        expect.objectContaining({
          id: "supportrequest_object",
          type: "object_ref",
          objectType: "SupportRequest",
          required: true
        }),
        expect.objectContaining({
          id: "priority",
          type: "enum",
          enumValues: ["Low", "High"],
          inputMode: "multiple_choice"
        })
      ],
      effects: [
        expect.objectContaining({
          kind: "update",
          target: "SupportRequest",
          objectParameterId: "supportrequest_object",
          propertyMappings: [{
            propertyId: "priority",
            value: { source: "parameter", parameterId: "priority" }
          }]
        })
      ]
    }));
    expect(payload.executor).toEqual(expect.objectContaining({
      name: "ontology_rules",
      supported: false
    }));
  });

  it("creates a governed link rule with both endpoint object parameters", () => {
    const payload = actionTypeDraftPayload({
      actionName: "Assign request owner",
      activeTab: "link",
      autoUpgrade: false,
      description: "",
      request: { kind: "actionType", source: "createMenu" },
      selectedFunction: null,
      linkRule: {
        kind: "create_link",
        linkType: {
          id: "support-request-owner",
          label: "Request owner",
          description: "",
          from: "SupportRequest",
          to: "Employee",
          cardinality: "many_to_one",
          dataSources: [],
          resolverTools: [],
          implemented: true
        }
      }
    });

    expect(payload).toEqual(expect.objectContaining({
      actionKind: "link",
      executionMode: "proposal_only",
      objectTypes: ["SupportRequest", "Employee"],
      ontology: {
        primaryObjectType: "SupportRequest",
        affectedObjectTypes: ["SupportRequest", "Employee"],
        effectObjectTypes: ["SupportRequest", "Employee"]
      },
      parameters: [
        expect.objectContaining({ id: "supportrequest_source", objectType: "SupportRequest", type: "object_ref" }),
        expect.objectContaining({ id: "employee_target", objectType: "Employee", type: "object_ref" })
      ],
      effects: [{
        id: "create_link_support_request_owner",
        kind: "create_link",
        target: "support-request-owner",
        description: "Create Request owner",
        link: {
          linkTypeId: "support-request-owner",
          sourceObjectTypeId: "SupportRequest",
          targetObjectTypeId: "Employee",
          sourceObjectParameterId: "supportrequest_source",
          targetObjectParameterId: "employee_target"
        }
      }]
    }));
  });

  it("creates a governed interface modify rule with an interface reference parameter", () => {
    const payload = actionTypeDraftPayload({
      actionName: "Update ticket title",
      activeTab: "interface",
      autoUpgrade: false,
      description: "",
      request: { kind: "actionType", source: "createMenu" },
      selectedFunction: null,
      interfaceRule: {
        kind: "update_interface",
        ontologyInterface: {
          id: "Ticket",
          label: "Ticket",
          description: "",
          propertyIds: ["title"],
          propertyRequirements: [{ propertyId: "title", required: true }],
          actionTypeIds: [],
          implementedBy: ["Bug", "FeatureRequest"],
          status: "ready"
        },
        propertyIds: ["title"],
        propertyTypes: { title: "string" }
      }
    });

    expect(payload).toEqual(expect.objectContaining({
      actionKind: "interface",
      executionMode: "proposal_only",
      objectTypes: ["Bug", "FeatureRequest"],
      ontology: {
        primaryObjectType: "Bug",
        affectedObjectTypes: ["Bug", "FeatureRequest"],
        effectObjectTypes: ["Bug", "FeatureRequest"]
      },
      parameters: [
        expect.objectContaining({
          id: "ticket_object",
          type: "interface_ref",
          interfaceId: "Ticket",
          allowedObjectTypeIds: ["Bug", "FeatureRequest"]
        }),
        expect.objectContaining({ id: "title", type: "string" })
      ],
      effects: [{
        id: "update_interface_ticket",
        kind: "update_interface",
        target: "Ticket",
        description: "update Ticket",
        interface: {
          interfaceId: "Ticket",
          operation: "update",
          implementingObjectTypeIds: ["Bug", "FeatureRequest"],
          interfaceReferenceParameterId: "ticket_object"
        },
        propertyMappings: [{
          propertyId: "title",
          value: { source: "parameter", parameterId: "title" }
        }]
      }]
    }));
  });
});

function supportRequestObjectType(): ObjectType {
  return {
    id: "SupportRequest",
    label: "Support request",
    description: "",
    category: "support",
    primaryKey: "id",
    displayField: "title",
    dataSources: [],
    tools: [],
    properties: [
      {
        id: "priority",
        label: "Priority",
        type: "enum",
        enumValues: ["Low", "High"]
      }
    ]
  };
}

function logicDraft(patch: Partial<LogicDraftRecord> = {}): LogicDraftRecord {
  const definition = logicDefinition();
  return {
    draftId: "draft-1",
    projectId: "project-1",
    resourceId: "resource-1",
    status: "publish_ready",
    title: "Support triage",
    definition,
    inputDrafts: {},
    validationProblems: [],
    createdAt: "2026-05-26T00:00:00.000Z",
    updatedAt: "2026-05-26T00:00:01.000Z",
    publishedFunctionId: "logic.published.draft-1",
    publishedAt: "2026-05-26T00:00:01.000Z",
    ...patch
  };
}

function logicDefinition(): LogicFunctionDefinition {
  return {
    id: "supportTriage",
    title: "Support triage",
    description: "",
    version: "1.0.0",
    status: "draft",
    inputs: [
      { id: "supportRequestText", label: "Support Request Text", type: "string", required: true }
    ],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["SupportRequest"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "proposal",
      allowedModes: ["proposal"],
      reviewPolicy: "proposal_required",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-26T00:00:01.000Z"
  };
}
