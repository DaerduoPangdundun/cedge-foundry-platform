import { describe, expect, it } from "vitest";
import type { ActionType, ValueType } from "../../../shared/types";
import {
  actionStructParameterFields,
  actionStructValueTypeOptions,
  actionTypeParameterRevisionPayload,
  moveActionTypeParameterRevisionPayload,
  orderedActionTypeParameters
} from "./ActionTypeParameterModel";

describe("ActionTypeParameterModel", () => {
  it("persists multiple-choice constraints, defaults, visibility, and form layout", () => {
    const payload = actionTypeParameterRevisionPayload(actionType(), {
      id: "priority",
      label: "Priority",
      description: "New ticket priority",
      type: "string",
      required: true,
      inputMode: "multiple_choice",
      visibility: "visible",
      enumValues: ["P0", "P1", "P2"],
      defaultValue: "P2"
    }, "table");

    expect(payload.parameters).toEqual([expect.objectContaining({
      id: "priority",
      type: "enum",
      inputMode: "multiple_choice",
      enumValues: ["P0", "P1", "P2"],
      defaultValue: { kind: "static", value: "P2" }
    })]);
    expect(payload.form).toEqual({ layout: "table", contentOrder: ["priority"] });
    expect(payload.formContentOrder).toEqual(["priority"]);
  });

  it("persists a current-object environment default for a hidden object parameter", () => {
    const payload = actionTypeParameterRevisionPayload(actionType(), {
      label: "Ticket",
      description: "",
      type: "object_ref",
      required: true,
      inputMode: "read_only",
      visibility: "hidden",
      enumValues: [],
      defaultValueDefinition: { kind: "current_object" }
    });

    expect(payload.parameters).toEqual([
      expect.objectContaining({
        id: "ticket",
        type: "object_ref",
        visibility: "hidden",
        defaultValue: { kind: "current_object" }
      })
    ]);
  });

  it("persists an Ontology object-set dropdown contract", () => {
    const payload = actionTypeParameterRevisionPayload(actionType(), {
      label: "Owner",
      description: "",
      type: "object_ref",
      objectType: "Employee",
      required: true,
      inputMode: "multiple_choice",
      visibility: "visible",
      enumValues: [],
      dropdown: {
        source: "object_set",
        objectTypeId: "Employee",
        filters: [{
          id: "active-employees",
          propertyId: "status",
          values: [{ source: "static", value: ["Active"] }]
        }]
      }
    });

    expect(payload.parameters).toEqual([expect.objectContaining({
      id: "owner",
      objectType: "Employee",
      dropdown: expect.objectContaining({
        objectTypeId: "Employee",
        filters: [expect.objectContaining({ propertyId: "status" })]
      })
    })]);
  });

  it("persists an interface reference with governed implementation scope", () => {
    const payload = actionTypeParameterRevisionPayload(actionType(), {
      label: "Ticket",
      description: "",
      type: "interface_ref",
      interfaceId: "Ticket",
      allowedObjectTypeIds: ["Bug", "FeatureRequest", "Bug"],
      required: true,
      inputMode: "user_input",
      visibility: "visible",
      enumValues: []
    });

    expect(payload.parameters).toEqual([expect.objectContaining({
      id: "ticket",
      type: "interface_ref",
      interfaceId: "Ticket",
      allowedObjectTypeIds: ["Bug", "FeatureRequest"]
    })]);
  });

  it("persists official attachment and Media Set parameter contracts", () => {
    const attachment = actionTypeParameterRevisionPayload(actionType(), {
      label: "Evidence",
      description: "",
      type: "attachment",
      required: true,
      inputMode: "user_input",
      visibility: "visible",
      enumValues: [],
      allowMultiple: true
    });
    expect(attachment.parameters).toEqual([expect.objectContaining({
      id: "evidence",
      type: "attachment",
      allowMultiple: true
    })]);

    const media = actionTypeParameterRevisionPayload(actionType(), {
      label: "Inspection image",
      description: "",
      type: "media_reference",
      required: false,
      inputMode: "user_input",
      visibility: "visible",
      enumValues: [],
      mediaSourceRid: "ri.mio.main.media-set.inspections"
    });
    expect(media.parameters).toEqual([expect.objectContaining({
      id: "inspection_image",
      type: "media_reference",
      mediaSourceRid: "ri.mio.main.media-set.inspections"
    })]);
  });

  it("persists official Map geographic parameter type classes", () => {
    const point = actionTypeParameterRevisionPayload(actionType(), {
      label: "Location",
      description: "",
      type: "string",
      required: true,
      inputMode: "read_only",
      visibility: "hidden",
      enumValues: [],
      typeClasses: [{ kind: "geo", name: "geopoint" }]
    });
    expect(point.parameters).toEqual([expect.objectContaining({
      id: "location",
      type: "string",
      typeClasses: [{ kind: "geo", name: "geopoint" }]
    })]);
  });

  it("derives and persists a complete first-class Struct parameter from Ontology Value Types", () => {
    const valueTypes = [{
      id: "struct:location",
      baseType: "struct",
      constraintDefinitions: [{
        id: "location-fields",
        kind: "struct_fields",
        fieldValueTypeIds: {
          name: "type:string",
          latitude: "type:double"
        }
      }]
    }, {
      id: "type:string",
      baseType: "string"
    }, {
      id: "type:double",
      baseType: "double"
    }] as unknown as ValueType[];
    const schema = actionStructParameterFields(valueTypes, "struct:location");
    expect(schema.blockers).toEqual([]);
    expect(schema.fields).toEqual([
      { id: "name", label: "Name", type: "string", required: true },
      { id: "latitude", label: "Latitude", type: "double", required: true }
    ]);

    const payload = actionTypeParameterRevisionPayload(actionType(), {
      label: "Location",
      description: "",
      type: "struct",
      required: true,
      inputMode: "user_input",
      visibility: "visible",
      enumValues: [],
      structTypeId: "struct:location",
      structFields: schema.fields
    });
    expect(payload.parameters).toEqual([expect.objectContaining({
      id: "location",
      type: "struct",
      structTypeId: "struct:location",
      structFields: schema.fields
    })]);
  });

  it("normalizes Value Type aliases for Struct parameters and keeps only Struct options", () => {
    const valueTypes = [{
      id: "struct:location",
      baseType: "STRUCT",
      constraintDefinitions: [{
        id: "location-fields",
        kind: "struct_fields",
        fieldValueTypeIds: { count: "type:int4" }
      }]
    }, {
      id: "type:int4",
      baseType: "int4"
    }, {
      id: "value-type:text",
      baseType: "text"
    }] as unknown as ValueType[];

    expect(actionStructValueTypeOptions(valueTypes).map((valueType) => valueType.id)).toEqual([
      "struct:location"
    ]);
    expect(actionStructParameterFields(valueTypes, "struct:location")).toEqual({
      fields: [{ id: "count", label: "Count", type: "integer", required: true }],
      blockers: []
    });
  });

  it("edits a parameter in place without changing form order or dropping overrides", () => {
    const action = actionType();
    action.parameters = [{
      id: "status",
      label: "Status",
      type: "string",
      required: true
    }, {
      id: "justification",
      label: "Justification",
      type: "string",
      required: false,
      overrides: [{
        id: "required-for-escalation",
        condition: {
          id: "escalated",
          left: { source: "parameter", parameterId: "status" },
          operator: "is",
          right: { source: "static", value: "Escalated" }
        },
        required: true
      }]
    }, {
      id: "assignee",
      label: "Assignee",
      type: "string",
      required: false
    }];
    action.form = { layout: "form", contentOrder: ["status", "justification", "assignee"] };

    const payload = actionTypeParameterRevisionPayload(action, {
      id: "justification",
      label: "Manager justification",
      description: "",
      type: "string",
      required: false,
      inputMode: "user_input",
      visibility: "visible",
      enumValues: []
    });

    expect((payload.parameters as ActionType["parameters"])?.map((parameter) => parameter.id)).toEqual([
      "status", "justification", "assignee"
    ]);
    expect((payload.parameters as ActionType["parameters"])?.[1]?.overrides).toHaveLength(1);
    expect((payload.form as ActionType["form"])?.contentOrder).toEqual(["status", "justification", "assignee"]);
  });

  it("moves parameters explicitly and keeps the parameter array synchronized with form hierarchy", () => {
    const action = actionType();
    action.parameters = [
      { id: "status", label: "Status", type: "string", required: true },
      { id: "justification", label: "Justification", type: "string", required: false },
      { id: "assignee", label: "Assignee", type: "string", required: false }
    ];
    action.form = { layout: "form", contentOrder: ["status", "justification", "assignee"] };

    const payload = moveActionTypeParameterRevisionPayload(action, "justification", "down");
    expect((payload.parameters as ActionType["parameters"])?.map((parameter) => parameter.id)).toEqual([
      "status", "assignee", "justification"
    ]);
    expect((payload.form as ActionType["form"])?.contentOrder).toEqual([
      "status", "assignee", "justification"
    ]);
    expect(() => moveActionTypeParameterRevisionPayload(action, "status", "up")).toThrow("cannot move up");
  });

  it("resolves form hierarchy ahead of incidental parameter storage order", () => {
    const action = actionType();
    action.parameters = [
      { id: "assignee", label: "Assignee", type: "string", required: false },
      { id: "status", label: "Status", type: "string", required: true },
      { id: "justification", label: "Justification", type: "string", required: false }
    ];
    action.form = { layout: "form", contentOrder: ["status", "justification"] };

    expect(orderedActionTypeParameters(action).map((parameter) => parameter.id)).toEqual([
      "status", "justification", "assignee"
    ]);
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
      effectObjectTypes: ["DemoTicket"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [],
    form: { layout: "form", contentOrder: [] },
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}
