import { describe, expect, it } from "vitest";
import type { ActionType, LogicFunctionDefinition } from "../../../shared/types";
import {
  actionTypeFunctionLabel,
  actionTypeInterfaceRuleRevisionPayload,
  actionTypeLinkRuleRevisionPayload,
  actionTypeFunctionRuleRevisionPayload,
  actionTypeScheduleRuleRevisionPayload,
  actionTypeSelectableFunctions,
  actionTypeRuleRevisionPayload,
  moveActionTypeRuleRevisionPayload,
  removeActionTypeRuleRevisionPayload
} from "./ActionTypeRuleModel";

describe("ActionTypeRuleModel", () => {
  it("offers only executable published Logic functions in deterministic label order", () => {
    const functions = [
      { id: "draft-function", title: "Draft", status: "draft", version: "0.1.0" },
      { id: "stable-function", title: { default: "Zulu stable" }, status: "stable", version: "1.0.0" },
      { id: "deprecated-function", title: "Deprecated", status: "deprecated", version: "1.0.0" },
      { id: "beta-function", title: "Alpha beta", status: "beta", version: "0.9.0" }
    ] as LogicFunctionDefinition[];

    const selectable = actionTypeSelectableFunctions(functions);

    expect(selectable.map((definition) => definition.id)).toEqual(["beta-function", "stable-function"]);
    expect(actionTypeFunctionLabel(selectable[1]!)).toBe("Zulu stable");
  });

  it("creates a modify rule and generates its object and property parameters", () => {
    const payload = actionTypeRuleRevisionPayload(actionType(), {
      kind: "update",
      target: "DemoTicket",
      description: "Change ticket priority",
      propertyIds: ["priority"]
    });

    expect(payload.effects).toEqual([expect.objectContaining({
      kind: "update",
      target: "DemoTicket",
      objectParameterId: "demoticket_object",
      propertyMappings: [{
        propertyId: "priority",
        value: { source: "parameter", parameterId: "priority" }
      }]
    })]);
    expect(payload.parameters).toEqual([
      expect.objectContaining({ id: "demoticket_object", type: "object_ref", objectType: "DemoTicket" }),
      expect.objectContaining({ id: "priority", inputMode: "user_input", visibility: "visible" })
    ]);
    expect(payload.form).toEqual({
      layout: "form",
      contentOrder: ["demoticket_object", "priority"]
    });
  });

  it("removes parameters generated only for the removed rule", () => {
    const created = actionTypeRuleRevisionPayload(actionType(), {
      kind: "update",
      target: "DemoTicket",
      description: "Change ticket priority",
      propertyIds: ["priority"]
    }) as ActionType;
    const payload = removeActionTypeRuleRevisionPayload({
      ...actionType(),
      effects: created.effects,
      parameters: created.parameters,
      form: created.form
    }, created.effects[0]!.id);

    expect(payload.effects).toEqual([]);
    expect(payload.parameters).toEqual([]);
  });

  it("preserves governed static, principal, time, and object-property mapping sources", () => {
    const payload = actionTypeRuleRevisionPayload(actionType(), {
      kind: "update",
      target: "DemoTicket",
      description: "Stamp ticket audit fields",
      mappings: [
        { propertyId: "priority", source: "static", value: "High" },
        { propertyId: "updatedBy", source: "current_user" },
        { propertyId: "updatedAt", source: "current_time" },
        { propertyId: "previousOwner", source: "object_parameter_property", objectPropertyId: "owner" }
      ]
    });

    expect(payload.effects).toEqual([expect.objectContaining({
      propertyMappings: [
        { propertyId: "priority", value: { source: "static", value: "High" } },
        { propertyId: "updatedBy", value: { source: "current_user" } },
        { propertyId: "updatedAt", value: { source: "current_time" } },
        {
          propertyId: "previousOwner",
          value: {
            source: "object_parameter_property",
            objectParameterId: "demoticket_object",
            objectPropertyId: "owner"
          }
        }
      ]
    })]);
    expect(payload.parameters).toEqual([
      expect.objectContaining({ id: "demoticket_object", type: "object_ref" })
    ]);
  });

  it("persists an explicit writeback response path for a subsequent object rule", () => {
    const action = actionType();
    action.effects = [{
      id: "reserve-external",
      kind: "webhook",
      target: "erp",
      description: "Reserve external record",
      webhook: { webhookId: "erp", mode: "writeback", inputMappings: [] }
    }];
    const payload = actionTypeRuleRevisionPayload(action, {
      kind: "update",
      target: "DemoTicket",
      description: "Store external id",
      mappings: [{
        propertyId: "externalId",
        source: "writeback_response",
        webhookEffectId: "reserve-external",
        outputPath: ["result", "externalId"]
      }]
    });
    expect((payload.effects as ActionType["effects"])[1]?.propertyMappings).toEqual([{
      propertyId: "externalId",
      value: {
        source: "writeback_response",
        webhookEffectId: "reserve-external",
        outputPath: ["result", "externalId"]
      }
    }]);
  });

  it("edits a rule in place because rule order changes the compiled object edit", () => {
    const action = actionType();
    action.effects = [{
      id: "set-priority",
      kind: "update",
      target: "DemoTicket",
      description: "Set priority"
    }, {
      id: "set-status",
      kind: "update",
      target: "DemoTicket",
      description: "Set status"
    }];

    const payload = actionTypeRuleRevisionPayload(action, {
      id: "set-priority",
      kind: "update",
      target: "DemoTicket",
      description: "Set priority first",
      mappings: [{ propertyId: "priority", source: "static", value: "High" }]
    });
    expect((payload.effects as ActionType["effects"])?.map((effect) => effect.id)).toEqual([
      "set-priority", "set-status"
    ]);
  });

  it("reorders only visible rules across unordered side effects and protects dependencies", () => {
    const action = actionType();
    action.effects = [{
      id: "reserve-external",
      kind: "webhook",
      target: "erp",
      description: "Reserve external record",
      webhook: { webhookId: "erp", mode: "writeback", inputMappings: [] }
    }, {
      id: "store-external-id",
      kind: "update",
      target: "DemoTicket",
      description: "Store external id",
      propertyMappings: [{
        propertyId: "externalId",
        value: {
          source: "writeback_response",
          webhookEffectId: "reserve-external",
          outputPath: ["id"]
        }
      }]
    }, {
      id: "notify-owner",
      kind: "notify",
      target: "owner",
      description: "Notify owner"
    }, {
      id: "set-priority",
      kind: "update",
      target: "DemoTicket",
      description: "Set priority"
    }];

    const moved = moveActionTypeRuleRevisionPayload(action, "set-priority", "up");
    expect((moved.effects as ActionType["effects"])?.map((effect) => effect.id)).toEqual([
      "reserve-external", "set-priority", "notify-owner", "store-external-id"
    ]);

    const scheduled = actionType();
    scheduled.effects = [{
      id: "rebuild",
      kind: "schedule",
      target: "ri.scheduler.main.schedule.rebuild",
      description: "Rebuild",
      schedule: { scheduleRid: "ri.scheduler.main.schedule.rebuild", parameterMappings: [] }
    }, {
      id: "store-run",
      kind: "update",
      target: "DemoTicket",
      description: "Store run RID",
      propertyMappings: [{
        propertyId: "runRid",
        value: { source: "schedule_run_rid", scheduleEffectId: "rebuild" }
      }]
    }];
    expect(() => moveActionTypeRuleRevisionPayload(scheduled, "store-run", "up"))
      .toThrow("must remain after its dependency 'rebuild'");
  });

  it("maps one existing Struct parameter field-for-field without generating a scalar duplicate", () => {
    const action = actionType();
    action.parameters = [{
      id: "location",
      label: "Location",
      type: "struct",
      required: true,
      structTypeId: "struct:location",
      structFields: [
        { id: "name", label: "Name", type: "string", required: true },
        { id: "latitude", label: "Latitude", type: "double", required: true }
      ]
    }];
    const payload = actionTypeRuleRevisionPayload(action, {
      kind: "update",
      target: "DemoTicket",
      description: "Update location",
      mappings: [{
        propertyId: "location",
        source: "parameter",
        parameterId: "location",
        structFieldMappings: [
          { propertyFieldId: "name", parameterFieldId: "name" },
          { propertyFieldId: "latitude", parameterFieldId: "latitude" }
        ]
      }]
    });

    expect(payload.effects).toEqual([expect.objectContaining({
      propertyMappings: [{
        propertyId: "location",
        structFieldMappings: [
          { propertyFieldId: "name", parameterFieldId: "name" },
          { propertyFieldId: "latitude", parameterFieldId: "latitude" }
        ],
        value: { source: "parameter", parameterId: "location" }
      }]
    })]);
    expect((payload.parameters as ActionType["parameters"])?.filter((parameter) =>
      parameter.id.startsWith("location")
    )).toEqual([expect.objectContaining({ id: "location", type: "struct" })]);
  });

  it("prevents mixing a Function rule with Ontology rules", () => {
    const action = actionType();
    action.effects = [{
      id: "function_rule",
      kind: "function",
      target: "logic.resolve-ticket",
      description: "Resolve ticket",
      function: {
        functionId: "logic.resolve-ticket",
        version: "1.0.0",
        autoUpgrade: false,
        inputMappings: [],
        provenanceObjectTypeIds: ["DemoTicket"]
      }
    }];

    expect(() => actionTypeRuleRevisionPayload(action, {
      kind: "update",
      target: "DemoTicket",
      description: "Update ticket"
    })).toThrow("A Function rule cannot be combined");
  });

  it("creates and removes a link rule with generated endpoint parameters", () => {
    const payload = actionTypeLinkRuleRevisionPayload(actionType(), {
      kind: "create_link",
      linkTypeId: "ticket-owner",
      sourceObjectTypeId: "DemoTicket",
      targetObjectTypeId: "Employee",
      description: "Assign ticket owner"
    });

    expect(payload.effects).toEqual([expect.objectContaining({
      kind: "create_link",
      target: "ticket-owner",
      link: {
        linkTypeId: "ticket-owner",
        sourceObjectTypeId: "DemoTicket",
        targetObjectTypeId: "Employee",
        sourceObjectParameterId: "demoticket_source",
        targetObjectParameterId: "employee_target"
      }
    })]);
    expect(payload.parameters).toEqual([
      expect.objectContaining({ id: "demoticket_source", objectType: "DemoTicket" }),
      expect.objectContaining({ id: "employee_target", objectType: "Employee" })
    ]);
    expect(payload.ontology).toEqual(expect.objectContaining({
      effectObjectTypes: ["DemoTicket", "Employee"]
    }));

    const removed = removeActionTypeRuleRevisionPayload({
      ...actionType(),
      effects: payload.effects as ActionType["effects"],
      parameters: payload.parameters as ActionType["parameters"]
    }, (payload.effects as ActionType["effects"])[0]!.id);
    expect(removed.parameters).toEqual([]);
  });

  it("creates an interface rule and keeps interface ids out of object type bindings", () => {
    const payload = actionTypeInterfaceRuleRevisionPayload(actionType(), {
      kind: "update_interface",
      interfaceId: "Ticket",
      implementingObjectTypeIds: ["Bug", "FeatureRequest"],
      description: "Update ticket",
      propertyIds: ["title"]
    });

    expect(payload.objectTypes).toEqual(["DemoTicket", "Bug", "FeatureRequest"]);
    expect(payload.ontology).toEqual(expect.objectContaining({
      effectObjectTypes: ["Bug", "FeatureRequest"]
    }));
    expect(payload.effects).toEqual([expect.objectContaining({
      target: "Ticket",
      interface: {
        interfaceId: "Ticket",
        operation: "update",
        implementingObjectTypeIds: ["Bug", "FeatureRequest"],
        interfaceReferenceParameterId: "ticket_object"
      }
    })]);
    expect(payload.parameters).toEqual([
      expect.objectContaining({ id: "ticket_object", type: "interface_ref", interfaceId: "Ticket" }),
      expect.objectContaining({ id: "title", type: "string" })
    ]);
  });

  it("creates an interface link rule from a governed constraint", () => {
    const payload = actionTypeInterfaceRuleRevisionPayload(actionType(), {
      kind: "create_interface_link",
      interfaceId: "Ticket",
      implementingObjectTypeIds: ["Bug", "FeatureRequest"],
      description: "Assign ticket owner",
      propertyIds: [],
      linkConstraintId: "assignedOwner",
      targetKind: "interface",
      targetId: "Person",
      targetObjectTypeIds: ["Employee", "Contractor"]
    });

    expect(payload.ontology).toEqual(expect.objectContaining({
      effectObjectTypes: ["Bug", "FeatureRequest", "Employee", "Contractor"]
    }));
    expect(payload.parameters).toEqual([
      expect.objectContaining({ id: "ticket_source", type: "interface_ref", interfaceId: "Ticket" }),
      expect.objectContaining({ id: "person_target", type: "interface_ref", interfaceId: "Person" })
    ]);
    expect(payload.effects).toEqual([expect.objectContaining({
      kind: "create_interface_link",
      target: "Ticket",
      interface: {
        interfaceId: "Ticket",
        operation: "create_link",
        implementingObjectTypeIds: ["Bug", "FeatureRequest", "Employee", "Contractor"],
        linkConstraintId: "assignedOwner",
        sourceParameterId: "ticket_source",
        targetParameterId: "person_target"
      }
    })]);
  });

  it("updates the pinned Function version without losing governed input or provenance bindings", () => {
    const action = actionType();
    action.parameters = [{ id: "ticket", label: "Ticket", type: "string", required: true }];
    action.ontology.effectObjectTypes = ["DemoTicket"];
    action.effects = [{
      id: "function_rule",
      kind: "function",
      target: "logic.resolve-ticket",
      description: "Resolve ticket",
      function: {
        functionId: "logic.resolve-ticket",
        version: "1.0.0",
        autoUpgrade: false,
        inputMappings: [{ functionInputId: "ticket", parameterId: "ticket" }],
        provenanceObjectTypeIds: ["DemoTicket"]
      }
    }];

    const payload = actionTypeFunctionRuleRevisionPayload(action, "function_rule", {
      functionId: "logic.resolve-ticket",
      version: "1.2.0",
      versionRange: "^1.2.0",
      autoUpgrade: true
    });

    expect((payload.effects as ActionType["effects"])[0]?.function).toEqual({
      functionId: "logic.resolve-ticket",
      version: "1.2.0",
      versionRange: "^1.2.0",
      autoUpgrade: true,
      inputMappings: [{ functionInputId: "ticket", parameterId: "ticket" }],
      provenanceObjectTypeIds: ["DemoTicket"]
    });
  });

  it("creates a governed Function rule with explicit Action input and provenance bindings", () => {
    const action = actionType();
    action.parameters = [{
      id: "ticket",
      label: "Ticket",
      type: "object_ref",
      required: true,
      objectType: "DemoTicket"
    }];
    action.ontology.effectObjectTypes = ["DemoTicket"];
    action.effects = [{
      id: "notify-owner",
      kind: "notify",
      target: "owner",
      description: "Notify owner"
    }];

    const payload = actionTypeFunctionRuleRevisionPayload(action, "", {
      functionId: "logic.resolve-ticket",
      version: "1.2.0",
      autoUpgrade: false,
      description: "Resolve ticket",
      inputMappings: [{ functionInputId: "ticket", parameterId: "ticket" }],
      provenanceObjectTypeIds: ["DemoTicket"]
    });

    expect(payload.effects).toEqual([
      expect.objectContaining({ id: "notify-owner", kind: "notify" }),
      expect.objectContaining({
        id: "function_logic_resolve_ticket",
        kind: "function",
        target: "logic.resolve-ticket",
        description: "Resolve ticket",
        function: {
          functionId: "logic.resolve-ticket",
          version: "1.2.0",
          autoUpgrade: false,
          inputMappings: [{ functionInputId: "ticket", parameterId: "ticket" }],
          provenanceObjectTypeIds: ["DemoTicket"]
        }
      })
    ]);
  });

  it("rejects invalid Function input and provenance bindings", () => {
    const action = actionType();
    action.parameters = [{ id: "ticket", label: "Ticket", type: "string", required: true }];
    action.ontology.effectObjectTypes = ["DemoTicket"];

    expect(() => actionTypeFunctionRuleRevisionPayload(action, "", {
      functionId: "logic.resolve-ticket",
      version: "1.0.0",
      autoUpgrade: false,
      inputMappings: [{ functionInputId: "ticket", parameterId: "missing" }]
    })).toThrow("unknown Action parameter 'missing'");

    expect(() => actionTypeFunctionRuleRevisionPayload(action, "", {
      functionId: "logic.resolve-ticket",
      version: "1.0.0",
      autoUpgrade: false,
      provenanceObjectTypeIds: ["SecretTicket"]
    })).toThrow("outside the Action effect object types");

    expect(() => actionTypeFunctionRuleRevisionPayload(action, "", {
      functionId: "logic.resolve-ticket",
      version: "1.0.0",
      autoUpgrade: false,
      inputMappings: [{ functionInputId: "score", parameterId: "ticket" }],
      functionInputs: [{ id: "score", label: "Score", type: "double", required: true }]
    })).toThrow("type double is incompatible with Action parameter 'ticket' type string");
  });

  it("derives a caret range for auto upgrade and removes it when the rule is pinned", () => {
    const action = actionType();
    action.ontology.effectObjectTypes = ["DemoTicket"];
    action.effects = [{
      id: "function_rule",
      kind: "function",
      target: "logic.resolve-ticket",
      description: "Resolve ticket",
      function: {
        functionId: "logic.resolve-ticket",
        version: "1.2.0",
        versionRange: "^1.2.0",
        autoUpgrade: true,
        inputMappings: [],
        provenanceObjectTypeIds: ["DemoTicket"]
      }
    }];

    const pinned = actionTypeFunctionRuleRevisionPayload(action, "function_rule", {
      functionId: "logic.resolve-ticket",
      version: "1.3.0",
      autoUpgrade: false
    });

    expect((pinned.effects as ActionType["effects"])[0]?.function).not.toHaveProperty("versionRange");
  });

  it("rejects unsupported Function version range syntax", () => {
    const action = actionType();
    action.effects = [{
      id: "function_rule",
      kind: "function",
      target: "logic.resolve-ticket",
      description: "Resolve ticket",
      function: {
        functionId: "logic.resolve-ticket",
        version: "1.0.0",
        autoUpgrade: false,
        inputMappings: [],
        provenanceObjectTypeIds: ["DemoTicket"]
      }
    }];

    expect(() => actionTypeFunctionRuleRevisionPayload(action, "function_rule", {
      functionId: "logic.resolve-ticket",
      version: "1.2.0",
      versionRange: ">=1.2.0",
      autoUpgrade: true
    })).toThrow("stable caret range");
  });
  it("creates a project schedule rule and preserves its position when edited", () => {
    const action = actionType();
    action.parameters = [{
      id: "ticket_id",
      label: "Ticket ID",
      type: "string",
      required: true
    }];
    const created = actionTypeScheduleRuleRevisionPayload(action, {
      scheduleRid: "ri.scheduler.main.schedule.ticket",
      description: "Rebuild ticket",
      parameterMappings: [{
        scheduleParameterId: "ticket_id",
        value: { source: "parameter", parameterId: "ticket_id" }
      }]
    });
    const schedule = (created.effects as ActionType["effects"])[0]!;
    expect(schedule).toMatchObject({
      kind: "schedule",
      target: "ri.scheduler.main.schedule.ticket",
      schedule: {
        scheduleRid: "ri.scheduler.main.schedule.ticket",
        parameterMappings: [{
          scheduleParameterId: "ticket_id",
          value: { source: "parameter", parameterId: "ticket_id" }
        }]
      }
    });

    const withObjectRule = {
      ...action,
      effects: [
        schedule,
        {
          id: "update-ticket",
          kind: "update",
          target: "DemoTicket",
          description: "Update ticket"
        }
      ]
    } as ActionType;
    const edited = actionTypeScheduleRuleRevisionPayload(withObjectRule, {
      id: schedule.id,
      scheduleRid: "ri.scheduler.main.schedule.ticket-v2",
      description: "Rebuild ticket v2",
      parameterMappings: []
    });
    expect((edited.effects as ActionType["effects"]).map((effect) => effect.kind))
      .toEqual(["schedule", "update"]);
  });
});

function actionType(): ActionType {
  return {
    id: "change_ticket_priority",
    version: "1.0.0",
    title: "Change ticket priority",
    description: "",
    operation: "update",
    objectTypes: ["DemoTicket"],
    ontology: {
      primaryObjectType: "DemoTicket",
      affectedObjectTypes: ["DemoTicket"],
      effectObjectTypes: []
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}
