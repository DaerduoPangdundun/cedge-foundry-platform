import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  ActionTypeRegistryResponse
} from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import {
  validatePlatformActionRegistry,
  validatePlatformActionTypeDefinitions
} from "./platform_action_registry_validation.js";

describe("platform action registry validation", () => {
  it("accepts custom action type ids without requiring operation to match id by default", () => {
    const result = validatePlatformActionTypeDefinitions([
      actionTypeDefinition("SupportRequest.create", "function")
    ], {
      objectTypeIds: ["SupportRequest"]
    });

    assert.equal(result.ok, true);
    assert.equal(result.summary.errors, 0);
    assert.deepEqual(result.issues.filter((issue) => issue.severity === "error"), []);
  });

  it("validates form section membership, columns, and conditional parameter references", () => {
    const action = actionTypeDefinition("SupportRequest.sectioned", "function");
    action.parameters = [
      { id: "status", label: "Status", type: "string", required: true },
      { id: "comment", label: "Comment", type: "string", required: false }
    ];
    action.form = {
      layout: "form",
      contentOrder: ["status", "comment"],
      sections: [{
        id: "details",
        title: "Details",
        columns: 1,
        parameterIds: ["status", "missing"],
        secondColumnParameterIds: ["status"],
        overrides: [{
          id: "show",
          condition: {
            id: "show-condition",
            left: { source: "parameter", parameterId: "unknown" },
            operator: "is",
            right: { source: "static", value: "Open" }
          },
          visibility: "visible"
        }, {
          id: "collapse",
          condition: {
            id: "collapse-condition",
            left: { source: "parameter", parameterId: "status" },
            operator: "is",
            right: { source: "static", value: "Closed" }
          },
          collapsed: true
        }]
      }, {
        id: "more-details",
        title: "More details",
        columns: 1,
        parameterIds: ["status"]
      }]
    };

    const result = validatePlatformActionTypeDefinitions([action]);
    assert.deepEqual(result.issues.filter((item) => item.severity === "error").map((item) => item.message), [
      "ActionType SupportRequest.sectioned assigns parameter status to more than one form section.",
      "ActionType SupportRequest.sectioned form section details references unknown parameter missing.",
      "ActionType SupportRequest.sectioned form section details cannot assign a second column when configured for one column.",
      "ActionType SupportRequest.sectioned form section details override show references an unknown condition parameter.",
      "ActionType SupportRequest.sectioned form section details override collapse may reference only parameters above the section."
    ]);
  });

  it("rejects Action definitions that can edit more than 50 object types", () => {
    const action = actionTypeDefinition("SupportRequest.too-many-types", "function");
    action.ontology.effectObjectTypes = Array.from({ length: 51 }, (_, index) => `ObjectType${index}`);

    const result = validatePlatformActionTypeDefinitions([action]);

    assert.ok(result.issues.some((item) =>
      item.message === "ActionType SupportRequest.too-many-types exceeds the 50 object type edit limit."
    ));
  });

  it("rejects hidden form sections with required parameters that have no governed default", () => {
    const action = actionTypeDefinition("SupportRequest.hidden-required", "function");
    action.parameters = [{
      id: "reason",
      label: "Reason",
      type: "string",
      required: true
    }];
    action.form = {
      layout: "form",
      contentOrder: ["reason"],
      sections: [{
        id: "hidden",
        title: "Hidden",
        columns: 1,
        parameterIds: ["reason"],
        visibility: "hidden"
      }]
    };

    const result = validatePlatformActionTypeDefinitions([action]);

    assert.ok(result.issues.some((item) =>
      item.message === "ActionType SupportRequest.hidden-required form section hidden can hide required parameter reason without a governed default."
    ));
  });

  it("keeps strict id and operation matching available for built-in registries", () => {
    const result = validatePlatformActionTypeDefinitions([
      actionTypeDefinition("SupportRequest.create", "function")
    ], {
      objectTypeIds: ["SupportRequest"],
      requireOperationMatchesId: true
    });

    assert.equal(result.ok, false);
    assert.deepEqual(result.issues.filter((issue) => issue.severity === "error").map((issue) => issue.message), [
      "ActionType SupportRequest.create operation must match id."
    ]);
  });

  it("validates full registries with the open custom action type contract", () => {
    const registry = actionRegistry([
      actionTypeDefinition("SupportRequest.create", "function")
    ]);
    const result = validatePlatformActionRegistry(registry, {
      ontology: {
        ok: true,
        kind: "ontology_registry",
        generatedAt: "2026-06-03T00:00:00.000Z",
        version: "test",
        summary: {
          nodeTypes: 1,
          linkTypes: 0,
          dataSources: 0,
          queryPatterns: 0,
          implementedLinks: 0,
          sampleNodes: 0
        },
        objectTypes: [{
          id: "SupportRequest",
          label: "Support request",
          description: "Support request",
          category: "business_object",
          primaryKey: "id",
          displayField: "id",
          dataSources: [],
          properties: [],
          tools: []
        }],
        links: [],
        dataSources: [],
        sourceMappings: [],
        queryPatterns: [],
        configuration: {
          configured: false,
          root: "",
          mode: "configuration_required",
          files: [],
          validation: { ok: true, errors: [], warnings: ["Ontology configuration is required."] }
        },
        governance: {
          configurable: false,
          graphDatabase: false,
          versionedDefinitions: false,
          approvalRequiredForChanges: false,
          notes: []
        },
        gaps: [],
        nextActions: []
      }
    });

    assert.equal(result.ok, true);
    assert.equal(result.summary.errors, 0);
  });

  it("normalizes Ontology Value Type aliases when validating Struct action parameters", () => {
    const action = actionTypeDefinition("SupportRequest.update-location", "update");
    action.parameters = [{
      id: "location",
      label: "Location",
      type: "struct",
      required: true,
      structTypeId: "struct:location",
      structFields: [{ id: "count", label: "Count", type: "integer", required: true }]
    }];
    const ontology = {
      objectTypes: [{ id: "SupportRequest", properties: [] }],
      interfaces: [],
      valueTypes: [{
        id: "struct:location",
        baseType: "STRUCT",
        constraintDefinitions: [{
          id: "location-fields",
          kind: "struct_fields",
          fieldValueTypeIds: { count: "value-type:int4" }
        }]
      }, {
        id: "value-type:int4",
        baseType: "int4"
      }]
    } as unknown as OntologyRegistryResponse;

    const result = validatePlatformActionRegistry(actionRegistry([action]), { ontology });
    assert.equal(result.ok, true);
    assert.equal(result.summary.errors, 0);
  });

  it("accepts a blocked approval-gated external worker task binding", () => {
    const action = actionTypeDefinition("platform.scale-evidence");
    action.executionMode = "blocked";
    action.approvalRequired = true;
    action.executor = {
      name: "governed-external-task",
      supported: false,
      notes: [],
      governedTaskId: "platform.db-scale-evidence.multi-hour",
      isolation: "external_worker"
    };

    const result = validatePlatformActionTypeDefinitions([action]);

    assert.equal(result.ok, true);
    assert.equal(result.summary.errors, 0);
  });

  it("rejects unsafe external worker task bindings", () => {
    const action = actionTypeDefinition("platform.unsafe-task");
    action.executionMode = "executor_v0";
    action.approvalRequired = false;
    action.executor = {
      name: "unsafe",
      supported: true,
      notes: [],
      governedTaskId: "platform.db-scale-evidence.multi-hour",
      isolation: "external_worker"
    };

    const result = validatePlatformActionTypeDefinitions([action]);

    assert.equal(result.ok, false);
    assert.equal(result.summary.errors, 3);
    assert.deepEqual(result.issues.filter((item) => item.severity === "error").map((item) => item.message), [
      "ActionType platform.unsafe-task uses external_worker isolation and must remain blocked from in-process execution.",
      "ActionType platform.unsafe-task uses external_worker isolation and cannot enable an in-process executor.",
      "ActionType platform.unsafe-task uses external_worker isolation and must require approval."
    ]);
  });

  it("validates structured side effects and rejects multiple writebacks", () => {
    const action = actionTypeDefinition("SupportRequest.update");
    action.effects = ["first", "second"].map((id) => ({
      id,
      kind: "webhook",
      target: id,
      description: id,
      webhook: {
        webhookId: id,
        mode: "writeback",
        inputMappings: []
      }
    }));

    const result = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    });

    assert.equal(result.ok, false);
    assert.deepEqual(result.issues.filter((issue) => issue.severity === "error").map((issue) => issue.message), [
      "ActionType SupportRequest.update may configure only one writeback webhook."
    ]);
  });

  it("requires an earlier writeback response and immutable input Function metadata", () => {
    const action = actionTypeDefinition("SupportRequest.writeback-output");
    action.ontology.effectObjectTypes = ["SupportRequest"];
    action.effects = [{
      id: "writeback",
      kind: "webhook",
      target: "erp",
      description: "Reserve external request",
      webhook: {
        webhookId: "erp",
        mode: "writeback",
        inputMappings: [],
        inputFunctionId: "build-request"
      }
    }, {
      id: "update",
      kind: "update",
      target: "SupportRequest",
      description: "Store external id",
      propertyMappings: [{
        propertyId: "externalId",
        value: {
          source: "writeback_response",
          webhookEffectId: "writeback",
          outputPath: []
        }
      }]
    }];

    const invalid = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    });
    const messages = invalid.issues.filter((issue) => issue.severity === "error").map((issue) => issue.message);
    assert.ok(messages.some((message) => /immutable saved version/.test(message)));
    assert.ok(messages.some((message) => /external-call capability declaration/.test(message)));
    assert.ok(messages.some((message) => /non-empty writeback response output path/.test(message)));

    action.effects[0]!.webhook!.inputFunctionVersion = "1.0.0";
    action.effects[0]!.webhook!.inputFunctionExternalCalls = false;
    action.effects[0]!.webhook!.outputSchema = [{
      id: "externalId",
      path: ["result", "externalId"],
      type: "string",
      required: true
    }];
    action.effects[1]!.propertyMappings![0]!.value.outputPath = ["result", "externalId"];
    const validationOptions = {
      objectTypeIds: ["SupportRequest"],
      objectTypeProperties: new Map([[
        "SupportRequest",
        [{ id: "externalId", label: "External ID", type: "string" as const }]
      ]])
    };
    const valid = validatePlatformActionTypeDefinitions([action], validationOptions);
    assert.deepEqual(valid.issues.filter((issue) => issue.severity === "error"), []);

    action.effects[0]!.webhook!.outputSchema![0]!.type = "integer";
    const incompatible = validatePlatformActionTypeDefinitions([action], validationOptions);
    assert.ok(incompatible.issues.some((issue) => /type integer is incompatible.*type string/.test(issue.message)));
    action.effects[0]!.webhook!.outputSchema![0]!.type = "string";

    action.effects[1]!.propertyMappings![0]!.value.outputPath = ["result", "undeclared"];
    const undeclared = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    });
    assert.ok(undeclared.issues.some((issue) => /undeclared writeback output path/.test(issue.message)));
  });

  it("rejects statically configured notification recipients above official limits", () => {
    const action = actionTypeDefinition("SupportRequest.notify");
    action.effects = [{
      id: "notify",
      kind: "notify",
      target: "foundry-notifications",
      description: "Notify reviewers",
      notification: {
        recipients: [{
          source: "static",
          userIds: Array.from({ length: 51 }, (_, index) => `reviewer-${index}`)
        }],
        contentFunctionId: "render-notification"
      }
    }];

    const result = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    });

    assert.equal(result.ok, false);
    assert.match(
      result.issues.find((issue) => issue.severity === "error")?.message ?? "",
      /51 static recipients.*50 recipient limit/
    );
  });

  it("accepts one versioned Function rule with governed parameter and provenance bindings", () => {
    const action = actionTypeDefinition("SupportRequest.resolve", "function");
    action.parameters = [{ id: "request", label: "Request", type: "object_ref", required: true }];
    action.ontology.effectObjectTypes = ["SupportRequest"];
    action.effects = [{
      id: "function_rule",
      kind: "function",
      target: "logic.resolve-request",
      description: "Resolve request",
      function: {
        functionId: "logic.resolve-request",
        version: "1.2.0",
        autoUpgrade: true,
        inputMappings: [{ functionInputId: "request", parameterId: "request" }],
        provenanceObjectTypeIds: ["SupportRequest"]
      }
    }];

    const result = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.issues.filter((issue) => issue.severity === "error"), []);

  });

  it("requires approved executor_v0 governance before enabling Function writes", () => {
    const action = actionTypeDefinition("SupportRequest.resolve", "function");
    action.parameters = [{ id: "request", label: "Request", type: "object_ref", required: true }];
    action.ontology.effectObjectTypes = ["SupportRequest"];
    action.effects = [{
      id: "function_rule",
      kind: "function",
      target: "logic.resolve-request",
      description: "Resolve request",
      function: {
        functionId: "logic.resolve-request",
        version: "1.2.0",
        autoUpgrade: false,
        inputMappings: [{ functionInputId: "request", parameterId: "request" }],
        provenanceObjectTypeIds: ["SupportRequest"]
      }
    }];
    action.executor = { name: "logic_function", supported: true, notes: [] };

    const blocked = validatePlatformActionTypeDefinitions([action]);
    assert.deepEqual(blocked.issues.filter((issue) => issue.severity === "error").map((issue) => issue.message), [
      "ActionType SupportRequest.resolve supported logic_function executor requires executor_v0 execution mode.",
      "ActionType SupportRequest.resolve production Function writes must require approval."
    ]);

    action.executionMode = "executor_v0";
    action.approvalRequired = true;
    assert.equal(validatePlatformActionTypeDefinitions([action]).ok, true);
  });

  it("accepts governed batch item mappings and rejects mixed or missing mappings", () => {
    const action = actionTypeDefinition("SupportRequest.resolve-batch", "function");
    action.parameters = [{ id: "request", label: "Request", type: "object_ref", required: true }];
    action.effects = [{
      id: "function_rule",
      kind: "function",
      target: "logic.resolve-request-batch",
      description: "Resolve requests",
      function: {
        functionId: "logic.resolve-request-batch",
        version: "1.2.0",
        autoUpgrade: false,
        inputMappings: [],
        provenanceObjectTypeIds: [],
        batchExecution: {
          enabled: true,
          listInputId: "requests",
          itemMappings: [{ fieldId: "request", parameterId: "request" }]
        }
      }
    }];
    action.executionMode = "executor_v0";
    action.approvalRequired = true;
    action.executor = { name: "logic_function", supported: true, notes: [] };

    assert.equal(validatePlatformActionTypeDefinitions([action]).ok, true);

    action.effects[0]!.function!.inputMappings = [{ functionInputId: "requests", parameterId: "request" }];
    action.effects[0]!.function!.batchExecution!.itemMappings = [
      { fieldId: "request", parameterId: "request" },
      { fieldId: "request", parameterId: "missing" }
    ];
    const result = validatePlatformActionTypeDefinitions([action]);
    assert.equal(result.ok, false);
    assert.deepEqual(result.issues.filter((issue) => issue.severity === "error").map((issue) => issue.message), [
      "ActionType SupportRequest.resolve-batch batched Function rule cannot also define top-level Function input mappings.",
      "ActionType SupportRequest.resolve-batch maps batch item field request more than once.",
      "ActionType SupportRequest.resolve-batch batch item field request references unknown parameter missing."
    ]);
  });

  it("rejects mixed Function and Ontology rules and unstable auto-upgrades", () => {
    const action = actionTypeDefinition("SupportRequest.resolve", "function");
    action.parameters = [{ id: "request", label: "Request", type: "object_ref", required: true }];
    action.ontology.effectObjectTypes = ["SupportRequest"];
    action.effects = [{
      id: "function_rule",
      kind: "function",
      target: "logic.resolve-request",
      description: "Resolve request",
      function: {
        functionId: "logic.resolve-request",
        version: "0.3.0",
        autoUpgrade: true,
        inputMappings: [{ functionInputId: "request", parameterId: "request" }],
        provenanceObjectTypeIds: ["SupportRequest"]
      }
    }, {
      id: "update_request",
      kind: "update",
      target: "SupportRequest",
      description: "Update request"
    }];

    const result = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    });

    assert.equal(result.ok, false);
    assert.deepEqual(result.issues.filter((issue) => issue.severity === "error").map((issue) => issue.message), [
      "ActionType SupportRequest.resolve must use exactly one Function rule without other Ontology rules.",
      "ActionType SupportRequest.resolve cannot auto-upgrade Function version 0.3.0."
    ]);
  });

  it("validates governed link rules against endpoint parameters and object types", () => {
    const action = actionTypeDefinition("SupportRequest.assign-owner", "create_link");
    action.objectTypes = ["SupportRequest", "Employee"];
    action.ontology.affectedObjectTypes = ["SupportRequest", "Employee"];
    action.ontology.effectObjectTypes = ["SupportRequest", "Employee"];
    action.parameters = [
      { id: "request", label: "Request", type: "object_ref", objectType: "SupportRequest", required: true },
      { id: "owner", label: "Owner", type: "object_ref", objectType: "Employee", required: true }
    ];
    action.effects = [{
      id: "owner-link",
      kind: "create_link",
      target: "support-request-owner",
      description: "Assign owner",
      link: {
        linkTypeId: "support-request-owner",
        sourceObjectTypeId: "SupportRequest",
        targetObjectTypeId: "Employee",
        sourceObjectParameterId: "request",
        targetObjectParameterId: "owner"
      }
    }];

    const result = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest", "Employee"]
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.issues.filter((issue) => issue.severity === "error"), []);
  });

  it("validates interface rules against interface references and implementations", () => {
    const action = actionTypeDefinition("Ticket.update", "update_interface");
    action.objectTypes = ["Bug", "FeatureRequest"];
    action.ontology.primaryObjectType = "Bug";
    action.ontology.affectedObjectTypes = ["Bug", "FeatureRequest"];
    action.ontology.effectObjectTypes = ["Bug", "FeatureRequest"];
    action.parameters = [{
      id: "ticket",
      label: "Ticket",
      type: "interface_ref",
      interfaceId: "Ticket",
      allowedObjectTypeIds: ["Bug", "FeatureRequest"],
      required: true
    }];
    action.effects = [{
      id: "update-ticket",
      kind: "update_interface",
      target: "Ticket",
      description: "Update ticket",
      interface: {
        interfaceId: "Ticket",
        operation: "update",
        implementingObjectTypeIds: ["Bug", "FeatureRequest"],
        interfaceReferenceParameterId: "ticket"
      }
    }];

    const result = validatePlatformActionTypeDefinitions([action], {
      interfaceIds: ["Ticket"],
      objectTypeIds: ["Bug", "FeatureRequest"]
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.issues.filter((issue) => issue.severity === "error"), []);

    action.executionMode = "executor_v0";
    action.approvalRequired = true;
    action.executor = {
      name: "interface_data_connection_writeback",
      supported: true,
      notes: []
    };
    assert.equal(validatePlatformActionTypeDefinitions([action], {
      interfaceIds: ["Ticket"],
      objectTypeIds: ["Bug", "FeatureRequest"]
    }).ok, true);

    action.executor.name = "data_connection_writeback";
    const wrongExecutor = validatePlatformActionTypeDefinitions([action], {
      interfaceIds: ["Ticket"],
      objectTypeIds: ["Bug", "FeatureRequest"]
    });
    assert.equal(wrongExecutor.ok, false);
    assert.match(
      wrongExecutor.issues.find((item) =>
        item.message.includes("executable Interface rules require")
      )?.message ?? "",
      /executable Interface rules require/
    );
  });

  it("validates interface link endpoint parameters", () => {
    const action = actionTypeDefinition("Ticket.assign-owner", "create_interface_link");
    action.objectTypes = ["Bug", "Employee"];
    action.ontology.primaryObjectType = "Bug";
    action.ontology.affectedObjectTypes = ["Bug", "Employee"];
    action.ontology.effectObjectTypes = ["Bug", "Employee"];
    action.parameters = [{
      id: "ticket_source",
      label: "Ticket",
      type: "interface_ref",
      interfaceId: "Ticket",
      allowedObjectTypeIds: ["Bug"],
      required: true
    }, {
      id: "person_target",
      label: "Person",
      type: "interface_ref",
      interfaceId: "Person",
      allowedObjectTypeIds: ["Employee"],
      required: true
    }];
    action.effects = [{
      id: "assign-owner",
      kind: "create_interface_link",
      target: "Ticket",
      description: "Assign owner",
      interface: {
        interfaceId: "Ticket",
        operation: "create_link",
        implementingObjectTypeIds: ["Bug", "Employee"],
        linkConstraintId: "assignedOwner",
        sourceParameterId: "ticket_source",
        targetParameterId: "person_target"
      }
    }];

    const result = validatePlatformActionTypeDefinitions([action], {
      interfaceIds: ["Ticket", "Person"],
      objectTypeIds: ["Bug", "Employee"]
    });
    assert.equal(result.ok, true);
    assert.deepEqual(result.issues.filter((issue) => issue.severity === "error"), []);

    action.executionMode = "executor_v0";
    action.approvalRequired = true;
    action.executor = {
      name: "interface_data_connection_writeback",
      supported: true,
      notes: []
    };
    assert.equal(validatePlatformActionTypeDefinitions([action], {
      interfaceIds: ["Ticket", "Person"],
      objectTypeIds: ["Bug", "Employee"]
    }).ok, true);
  });

  it("validates project schedule rules and only exposes an earlier run RID to object edits", () => {
    const action = actionTypeDefinition("Part.rebuild", "create");
    action.objectTypes = ["Part"];
    action.ontology = {
      primaryObjectType: "Part",
      affectedObjectTypes: ["Part"],
      effectObjectTypes: ["Part"]
    };
    action.parameters = [{
      id: "partNumber",
      label: "Part number",
      type: "string",
      required: true
    }];
    action.effects = [
      {
        id: "rebuild",
        kind: "schedule",
        target: "ri.scheduler.main.schedule.part",
        description: "Rebuild",
        schedule: {
          scheduleRid: "ri.scheduler.main.schedule.part",
          parameterMappings: [{
            scheduleParameterId: "part_number",
            value: { source: "parameter", parameterId: "partNumber" }
          }]
        }
      },
      {
        id: "create-part",
        kind: "create",
        target: "Part",
        description: "Create part",
        propertyMappings: [{
          propertyId: "buildRunRid",
          value: { source: "schedule_run_rid", scheduleEffectId: "rebuild" }
        }]
      }
    ];
    const valid = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["Part"],
      objectTypeProperties: new Map([[
        "Part",
        [{ id: "buildRunRid", label: "Build run", type: "string" }]
      ]])
    });
    assert.equal(valid.ok, true, JSON.stringify(valid.issues));

    action.effects.reverse();
    const invalid = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["Part"],
      objectTypeProperties: new Map([[
        "Part",
        [{ id: "buildRunRid", label: "Build run", type: "string" }]
      ]])
    });
    assert.equal(invalid.ok, false);
    assert.match(
      invalid.issues.find((candidate) => candidate.value === "buildRunRid")?.message ?? "",
      /earlier schedule rule/
    );
  });

  it("validates official Map geo type classes against their parameter types", () => {
    const action = actionTypeDefinition("create-zone", "create");
    action.parameters = [{
      id: "geometry",
      label: "Geometry",
      type: "string",
      required: true,
      typeClasses: [{ kind: "geo", name: "geojson" }]
    }];
    assert.equal(validatePlatformActionTypeDefinitions([action]).ok, true);

    action.parameters[0]!.type = "number";
    const invalid = validatePlatformActionTypeDefinitions([action]);
    assert.equal(invalid.ok, false);
    assert.match(
      invalid.issues.find((item) => item.severity === "error")?.message ?? "",
      /GeoJSON parameters must use the string type/
    );

    action.parameters = [{
      id: "latitude",
      label: "Latitude",
      type: "string",
      required: true,
      typeClasses: [{ kind: "geo", name: "latitude" }]
    }];
    const invalidCoordinate = validatePlatformActionTypeDefinitions([action]);
    assert.equal(invalidCoordinate.ok, false);
    assert.match(
      invalidCoordinate.issues.find((item) => item.severity === "error")?.message ?? "",
      /latitude and longitude parameters must use the number type/
    );
  });

  it("accepts only explicit approval-gated Data Connection create or update bindings", () => {
    const action = actionTypeDefinition("TrackerItem.update", "update");
    action.executionMode = "executor_v0";
    action.approvalRequired = true;
    action.parameters = [{
      id: "record",
      label: "Record",
      type: "object_ref",
      objectType: "SupportRequest",
      required: true
    }];
    action.effects = [{
      id: "update-record",
      kind: "update",
      target: "SupportRequest",
      targetObjectTypeId: "SupportRequest",
      objectParameterId: "record",
      description: "Update record"
    }];
    action.ontology.effectObjectTypes = ["SupportRequest"];
    action.executor = {
      name: "data_connection_writeback",
      supported: true,
      notes: [],
      dataConnection: {
        sourceTypeId: "codebeamer-rest",
        sourceId: "source-one",
        objectRef: "tracker:4322",
        action: "update",
        objectStorageVersion: "osv2",
        recordIdParameterId: "record"
      }
    };

    const accepted = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    });
    assert.equal(accepted.ok, true);

    action.parameters.push({
      id: "otherRecord",
      label: "Other record",
      type: "object_ref",
      objectType: "SupportRequest",
      required: true
    });
    action.effects.push({
      id: "update-other-record",
      kind: "update",
      target: "SupportRequest",
      targetObjectTypeId: "SupportRequest",
      objectParameterId: "otherRecord",
      description: "Update another record"
    });
    const missingMultiRecordMode = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    });
    assert.ok(missingMultiRecordMode.issues.some((item) =>
      item.message.includes("must declare partial_with_reconciliation")
    ));
    action.executor.dataConnection!.multiRecordWriteMode = "partial_with_reconciliation";
    assert.equal(validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    }).ok, true);
    action.parameters.push({
      id: "revision",
      label: "Revision",
      type: "string",
      required: true
    }, {
      id: "otherRevision",
      label: "Other revision",
      type: "string",
      required: true
    });
    action.executor.dataConnection!.expectedRevisionParameterId = "revision";
    assert.ok(validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    }).issues.some((item) => item.message.includes("revision parameters keyed by object parameter")));
    delete action.executor.dataConnection!.expectedRevisionParameterId;
    action.executor.dataConnection!.expectedRevisionParameterIdsByObjectParameterId = {
      record: "revision"
    };
    assert.ok(validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    }).issues.some((item) => item.message.includes("must cover every updated object parameter")));
    action.executor.dataConnection!.expectedRevisionParameterIdsByObjectParameterId.otherRecord = "otherRevision";
    assert.equal(validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    }).ok, true);
    delete action.executor.dataConnection!.expectedRevisionParameterIdsByObjectParameterId;
    action.parameters.pop();
    action.parameters.pop();
    action.effects.pop();
    action.parameters.pop();
    delete action.executor.dataConnection!.multiRecordWriteMode;

    delete action.executor.dataConnection!.objectStorageVersion;
    const missingStorageVersion = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    });
    assert.equal(missingStorageVersion.ok, false);
    assert.match(
      missingStorageVersion.issues.find((item) => item.severity === "error")?.message ?? "",
      /requires the current object storage/
    );

    action.executor.dataConnection!.objectStorageVersion = "osv2";
    action.approvalRequired = false;
    action.executor.dataConnection!.recordIdParameterId = "missing";
    const rejected = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"]
    });
    assert.equal(rejected.ok, false);
    assert.deepEqual(
      rejected.issues.filter((item) => item.severity === "error").map((item) => item.message),
      [
        "ActionType TrackerItem.update dataConnection writes must require approval.",
        "ActionType TrackerItem.update dataConnection executor references unknown parameter: missing"
      ]
    );
  });

  it("accepts only the two governed Action monitor shapes with positive windows and thresholds", () => {
    const action = actionTypeDefinition("SupportRequest.monitor");
    action.monitoring = {
      rules: [{
        id: "latency",
        kind: "duration_p95",
        windowMinutes: 60,
        thresholdMs: 5_000,
        severity: "warning",
        enabled: true
      }, {
        id: "failures",
        kind: "failures",
        windowMinutes: 15,
        thresholdCount: 2,
        severity: "critical",
        enabled: true
      }]
    };
    assert.equal(validatePlatformActionTypeDefinitions([action]).ok, true);

    const latencyRule = action.monitoring.rules[0]!;
    if (latencyRule.kind !== "duration_p95") throw new Error("Expected duration monitor.");
    action.monitoring.rules = [
      latencyRule,
      { ...latencyRule, thresholdMs: 0 }
    ];
    const rejected = validatePlatformActionTypeDefinitions([action]);
    assert.equal(rejected.ok, false);
    assert.deepEqual(
      rejected.issues.filter((item) => item.field === "monitoring").map((item) => item.message),
      [
        "ActionType SupportRequest.monitor has duplicate monitor rule id: latency",
        "ActionType SupportRequest.monitor monitor latency requires a positive threshold."
      ]
    );
  });

  it("rejects a revert toggle that is not backed by an explicit version-aware executor capability", () => {
    const action = actionTypeDefinition("SupportRequest.revert");
    action.revertButtonAfterSubmission = true;
    action.executor = { name: "generic", supported: true, notes: [] };
    const rejected = validatePlatformActionTypeDefinitions([action]);
    assert.equal(rejected.ok, false);
    assert.deepEqual(
      rejected.issues.filter((item) => item.field === "executor").map((item) => item.message),
      ["ActionType SupportRequest.revert cannot enable Action revert without an explicitly version-aware revert executor."]
    );

    action.executor.revertSupported = true;
    assert.equal(validatePlatformActionTypeDefinitions([action]).ok, true);
  });

  it("validates object-property defaults against their source parameter and Ontology property", () => {
    const action = actionTypeDefinition("SupportRequest.defaults");
    action.parameters = [{
      id: "request",
      label: "Request",
      type: "object_ref",
      objectType: "SupportRequest",
      required: true
    }, {
      id: "summary",
      label: "Summary",
      type: "string",
      required: true,
      defaultValue: {
        kind: "object_property",
        objectParameterId: "request",
        propertyId: "missing_property"
      }
    }];
    const rejected = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"],
      objectTypePropertyIds: new Map([["SupportRequest", ["title"]]])
    });

    assert.equal(rejected.ok, false);
    assert.deepEqual(
      rejected.issues.filter((item) => item.field === "parameters" && item.severity === "error")
        .map((item) => item.message),
      ["ActionType SupportRequest.defaults parameter summary references unknown property SupportRequest.missing_property."]
    );

    action.parameters[1]!.defaultValue = {
      kind: "object_property",
      objectParameterId: "request",
      propertyId: "title"
    };
    assert.equal(validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SupportRequest"],
      objectTypePropertyIds: new Map([["SupportRequest", ["title"]]])
    }).ok, true);
  });

  it("allows parameter overrides to reference only earlier parameters in form order", () => {
    const action = actionTypeDefinition("SupportRequest.override-order");
    action.parameters = [{
      id: "justification",
      label: "Justification",
      type: "string",
      required: false,
      overrides: [{
        id: "depends-on-status",
        version: "expression-v1",
        condition: {
          id: "status-check",
          left: { source: "parameter", parameterId: "status" },
          operator: "is",
          right: { source: "static", value: "Escalated" }
        },
        when: {
          id: "depends-on-status-when",
          kind: "group",
          operator: "all",
          failureMessage: "",
          children: [{
            kind: "condition",
            condition: {
              id: "status-check",
              left: { source: "parameter", parameterId: "status" },
              operator: "is",
              right: { source: "static", value: "Escalated" }
            },
            failureMessage: ""
          }]
        },
        required: true
      }]
    }, {
      id: "status",
      label: "Status",
      type: "enum",
      required: true,
      enumValues: ["Open", "Escalated"]
    }];
    action.form = { layout: "form", contentOrder: ["justification", "status"] };
    const rejected = validatePlatformActionTypeDefinitions([action]);

    assert.equal(rejected.ok, false);
    assert.deepEqual(
      rejected.issues.filter((item) => item.field === "parameters" && item.severity === "error")
        .map((item) => item.message),
      ["ActionType SupportRequest.override-order parameter justification override depends-on-status may reference only parameters above it in the form order."]
    );

    action.form.contentOrder = ["status", "justification"];
    assert.equal(validatePlatformActionTypeDefinitions([action]).ok, true);
  });

  it("rejects legacy single-condition parameter overrides outside the migration parser", () => {
    const action = actionTypeDefinition("SupportRequest.legacy-override");
    action.parameters = [{
      id: "justification",
      label: "Justification",
      type: "string",
      required: false,
      overrides: [{
        id: "legacy-condition",
        condition: {
          id: "always",
          left: { source: "static", value: true },
          operator: "is",
          right: { source: "static", value: true }
        },
        required: true
      }]
    }];

    const result = validatePlatformActionTypeDefinitions([action]);
    assert.equal(result.ok, false);
    assert.ok(result.issues.some((item) =>
      item.message === "ActionType SupportRequest.legacy-override parameter justification override legacy-condition must use expression-v1."
    ));
  });

  it("validates every condition in nested expression-v1 parameter overrides", () => {
    const action = actionTypeDefinition("SupportRequest.override-expression");
    action.parameters = [{
      id: "status",
      label: "Status",
      type: "enum",
      required: true,
      enumValues: ["Open", "Escalated"]
    }, {
      id: "justification",
      label: "Justification",
      type: "string",
      required: false,
      overrides: [{
        id: "conditional-justification",
        version: "expression-v1",
        condition: {
          id: "status-check",
          left: { source: "parameter", parameterId: "status" },
          operator: "is",
          right: { source: "static", value: "Escalated" }
        },
        when: {
          id: "conditional-justification-when",
          kind: "group",
          operator: "all",
          failureMessage: "",
          children: [{
            kind: "condition",
            condition: {
              id: "status-check",
              left: { source: "parameter", parameterId: "status" },
              operator: "is",
              right: { source: "static", value: "Escalated" }
            },
            failureMessage: ""
          }, {
            id: "identity",
            kind: "group",
            operator: "any",
            failureMessage: "",
            children: [{
              kind: "condition",
              condition: {
                id: "manager-check",
                left: { source: "current_user", userAttribute: "group_ids" },
                operator: "includes",
                right: { source: "static", value: "manager" }
              },
              failureMessage: ""
            }]
          }]
        },
        required: true
      }]
    }];
    action.form = { layout: "form", contentOrder: ["status", "justification"] };

    assert.equal(validatePlatformActionTypeDefinitions([action]).ok, true);

    action.parameters[1]!.overrides![0]!.when!.children.push({
      kind: "condition",
      condition: {
        id: "later-parameter-check",
        left: { source: "parameter", parameterId: "justification" },
        operator: "is",
        right: { source: "static", value: "required" }
      },
      failureMessage: ""
    });
    const rejected = validatePlatformActionTypeDefinitions([action]);
    assert.ok(rejected.issues.some((item) => item.message === (
      "ActionType SupportRequest.override-expression parameter justification override conditional-justification may reference only parameters above it in the form order."
    )));
  });

  it("validates type-compatible ordered parameter constraint overrides", () => {
    const action = actionTypeDefinition("SupportRequest.override-constraints");
    action.parameters = [{
      id: "justification",
      label: "Justification",
      type: "string",
      required: false,
      constraints: { maxLength: 500 },
      overrides: [{
        id: "manager-constraints",
        version: "expression-v1",
        condition: {
          id: "manager",
          left: { source: "current_user", userAttribute: "group_ids" },
          operator: "includes",
          right: { source: "static", value: "manager" }
        },
        when: {
          id: "manager-constraints-when",
          kind: "group",
          operator: "all",
          children: [{
            kind: "condition",
            condition: {
              id: "manager",
              left: { source: "current_user", userAttribute: "group_ids" },
              operator: "includes",
              right: { source: "static", value: "manager" }
            },
            failureMessage: ""
          }],
          failureMessage: ""
        },
        constraints: { minLength: 20, pattern: "review", allowedValues: ["reviewed"] }
      }]
    }];

    assert.equal(validatePlatformActionTypeDefinitions([action]).ok, true);
    action.parameters[0]!.overrides![0]!.constraints = { min: 10, max: 1 };
    const rejected = validatePlatformActionTypeDefinitions([action]);
    assert.ok(rejected.issues.some((item) => item.message.includes("min cannot exceed max")));
    assert.ok(rejected.issues.some((item) => item.message.includes("numeric range constraints require a number parameter")));
    action.parameters[0]!.overrides![0]!.constraints = { minItems: 2 };
    assert.ok(validatePlatformActionTypeDefinitions([action]).issues.some((item) =>
      item.message.includes("item-count constraints require a list-capable parameter")
    ));
  });

  it("rejects empty parameter override expression groups", () => {
    const action = actionTypeDefinition("SupportRequest.empty-override-expression");
    action.parameters = [{
      id: "justification",
      label: "Justification",
      type: "string",
      required: false,
      overrides: [{
        id: "empty",
        version: "expression-v1",
        condition: {
          id: "legacy-projection",
          left: { source: "current_user", userAttribute: "id" },
          operator: "is",
          right: { source: "static", value: "manager-1" }
        },
        when: {
          id: "empty-when",
          kind: "group",
          operator: "all",
          children: [],
          failureMessage: ""
        }
      }]
    }];

    const rejected = validatePlatformActionTypeDefinitions([action]);
    assert.ok(rejected.issues.some((item) => item.message.includes("group empty-when must contain at least one condition")));
  });

  it("validates object-set dropdown properties and dependency order", () => {
    const action = actionTypeDefinition("SupportRequest.dropdown");
    action.objectTypes.push("Employee");
    action.ontology.affectedObjectTypes.push("Employee");
    action.parameters = [{
      id: "owner",
      label: "Owner",
      type: "object_ref",
      objectType: "Employee",
      required: true,
      dropdown: {
        source: "object_set",
        objectTypeId: "Employee",
        filters: [{
          id: "same-department",
          propertyId: "department",
          values: [{ source: "parameter", parameterId: "department" }]
        }]
      }
    }, {
      id: "department",
      label: "Department",
      type: "string",
      required: true
    }];
    action.form = { layout: "form", contentOrder: ["owner", "department"] };
    const options = {
      objectTypeIds: ["SupportRequest", "Employee"],
      objectTypePropertyIds: new Map([
        ["SupportRequest", ["title"]],
        ["Employee", ["department"]]
      ])
    };
    const rejected = validatePlatformActionTypeDefinitions([action], options);

    assert.equal(rejected.ok, false);
    assert.deepEqual(
      rejected.issues.filter((item) => item.field === "parameters" && item.severity === "error")
        .map((item) => item.message),
      ["ActionType SupportRequest.dropdown parameter owner dropdown filter same-department may reference only parameters above it in the form order."]
    );

    action.form.contentOrder = ["department", "owner"];
    assert.equal(validatePlatformActionTypeDefinitions([action], options).ok, true);
  });

  it("requires attachment cardinality and Media Set RIDs to match mapped Ontology properties", () => {
    const action = actionTypeDefinition("SupportRequest.binary", "update");
    action.ontology.effectObjectTypes = ["SupportRequest"];
    action.parameters = [{
      id: "evidence",
      label: "Evidence",
      type: "attachment",
      required: true,
      allowMultiple: true
    }, {
      id: "image",
      label: "Image",
      type: "media_reference",
      required: true,
      mediaSourceRid: "ri.mio.main.media-set.support"
    }];
    action.effects = [{
      id: "update-binary",
      kind: "update",
      target: "SupportRequest",
      description: "Update binary properties",
      propertyMappings: [{
        propertyId: "evidence",
        value: { source: "parameter", parameterId: "evidence" }
      }, {
        propertyId: "image",
        value: { source: "parameter", parameterId: "image" }
      }]
    }];
    const objectTypeProperties = new Map([["SupportRequest", [{
      id: "evidence",
      label: "Evidence",
      type: "array",
      arrayItemType: "attachment"
    }, {
      id: "image",
      label: "Image",
      type: "media_reference",
      mediaSourceRid: "ri.mio.main.media-set.support"
    }]]]) as NonNullable<Parameters<typeof validatePlatformActionTypeDefinitions>[1]>["objectTypeProperties"];
    assert.equal(validatePlatformActionTypeDefinitions([action], { objectTypeProperties }).ok, true);

    action.parameters[1]!.mediaSourceRid = "ri.mio.main.media-set.other";
    const rejected = validatePlatformActionTypeDefinitions([action], { objectTypeProperties });
    assert.equal(rejected.ok, false);
    assert.match(
      rejected.issues.find((item) => item.value === "image")?.message ?? "",
      /must match the Media Set RID/
    );

    action.parameters[1]!.mediaSourceRid = "ri.mio.main.media-set.support";
    action.effects[0]!.kind = "create";
    const createRejected = validatePlatformActionTypeDefinitions([action], { objectTypeProperties });
    assert.equal(createRejected.ok, false);
    assert.match(
      createRejected.issues.find((item) =>
        item.value === "evidence" && item.message.includes("authoritative created object ID")
      )?.message ?? "",
      /cannot target a create rule/
    );

    action.executionMode = "executor_v0";
    action.approvalRequired = true;
    action.executor = {
      name: "data_connection_writeback",
      supported: true,
      notes: [],
      dataConnection: {
        sourceTypeId: "governed-source",
        sourceId: "support-source",
        objectRef: "support_requests",
        action: "create",
        createdObjectTypeId: "SupportRequest",
        objectStorageVersion: "osv2"
      }
    };
    assert.equal(validatePlatformActionTypeDefinitions([action], { objectTypeProperties }).ok, true);
  });

  it("requires complete one-to-one Struct mappings that match the Ontology schema", () => {
    const action = actionTypeDefinition("SupportRequest.update-location", "update");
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
    action.ontology.effectObjectTypes = ["SupportRequest"];
    action.effects = [{
      id: "update-location",
      kind: "update",
      target: "SupportRequest",
      description: "Update the complete location struct",
      propertyMappings: [{
        propertyId: "location",
        value: { source: "parameter", parameterId: "location" },
        structFieldMappings: [
          { propertyFieldId: "name", parameterFieldId: "name" },
          { propertyFieldId: "latitude", parameterFieldId: "latitude" }
        ]
      }]
    }];
    const objectTypeProperties = new Map([["SupportRequest", [{
      id: "location",
      label: "Location",
      type: "struct",
      structTypeId: "struct:location"
    }]]]) as NonNullable<Parameters<typeof validatePlatformActionTypeDefinitions>[1]>["objectTypeProperties"];
    const structTypes = new Map([["struct:location", new Map([
      ["name", "string"],
      ["latitude", "double"]
    ])]]) as NonNullable<Parameters<typeof validatePlatformActionTypeDefinitions>[1]>["structTypes"];

    assert.equal(validatePlatformActionTypeDefinitions([action], {
      objectTypeProperties,
      structTypes
    }).ok, true);

    action.effects[0]!.propertyMappings![0]!.structFieldMappings = [{
      propertyFieldId: "name",
      parameterFieldId: "name"
    }];
    const incomplete = validatePlatformActionTypeDefinitions([action], {
      objectTypeProperties,
      structTypes
    });
    assert.equal(incomplete.ok, false);
    assert.match(
      incomplete.issues.find((item) => item.value === "location" && item.field === "effects")?.message ?? "",
      /map every field exactly once/
    );

    action.effects[0]!.propertyMappings![0]!.structFieldMappings = [
      { propertyFieldId: "name", parameterFieldId: "name" },
      { propertyFieldId: "latitude", parameterFieldId: "latitude" }
    ];
    action.parameters[0]!.structFields![1]!.type = "integer";
    const wrongType = validatePlatformActionTypeDefinitions([action], {
      objectTypeProperties,
      structTypes
    });
    assert.equal(wrongType.ok, false);
    assert.match(
      wrongType.issues.find((item) => item.value === "latitude" && item.field === "parameters")?.message ?? "",
      /does not match Ontology type/
    );
  });

  it("accepts a complete Struct mapping through a consistent Interface shared property", () => {
    const action = actionTypeDefinition("Ticket.update-location", "update_interface");
    action.objectTypes = ["Bug"];
    action.ontology.primaryObjectType = "Bug";
    action.ontology.affectedObjectTypes = ["Bug"];
    action.ontology.effectObjectTypes = ["Bug"];
    action.parameters = [{
      id: "ticket",
      label: "Ticket",
      type: "interface_ref",
      interfaceId: "Ticket",
      allowedObjectTypeIds: ["Bug"],
      required: true
    }, {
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
    action.effects = [{
      id: "update-ticket-location",
      kind: "update_interface",
      target: "Ticket",
      description: "Update shared location",
      interface: {
        interfaceId: "Ticket",
        operation: "update",
        implementingObjectTypeIds: ["Bug"],
        interfaceReferenceParameterId: "ticket"
      },
      propertyMappings: [{
        propertyId: "shared-location",
        value: { source: "parameter", parameterId: "location" },
        structFieldMappings: [
          { propertyFieldId: "name", parameterFieldId: "name" },
          { propertyFieldId: "latitude", parameterFieldId: "latitude" }
        ]
      }]
    }];
    const interfaceProperties = new Map([["Ticket", [{
      id: "shared-location",
      label: "Location",
      type: "struct",
      structTypeId: "struct:location"
    }]]]) as NonNullable<Parameters<typeof validatePlatformActionTypeDefinitions>[1]>["interfaceProperties"];
    const structTypes = new Map([["struct:location", new Map([
      ["name", "string"],
      ["latitude", "double"]
    ])]]);

    assert.equal(validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["Bug"],
      interfaceIds: ["Ticket"],
      interfaceProperties,
      structTypes
    }).ok, true);
  });

  it("validates group-based Action authorization with the same rigor as roles", () => {
    const action = actionTypeDefinition("group-governed-action");
    action.authorization = {
      allowedGroups: ["operators", "operators"],
      approvalGroups: ["approvers"]
    };

    const result = validatePlatformActionTypeDefinitions([action]);

    assert.equal(result.ok, false);
    assert.ok(result.issues.some((entry) => entry.message.includes("authorization.allowedGroups has duplicate value: operators")));
    assert.ok(result.issues.some((entry) => entry.message.includes("approval group is not listed in allowedGroups: approvers")));
  });

  it("rejects new Action definitions that restore legacy role authorization", () => {
    const action = actionTypeDefinition("legacy-role-action");
    action.authorization = {
      allowedRoles: ["operator"],
      approvalRoles: ["administrator"],
      deniedRoles: ["viewer"]
    };

    const result = validatePlatformActionTypeDefinitions([action]);

    assert.equal(result.ok, false);
    assert.equal(result.issues.filter((entry) => entry.message.includes("is retired")).length, 3);
  });

  it("rejects Action-defined mandatory marking grants", () => {
    const action = actionTypeDefinition("self-granted-marking-action");
    action.authorization = {
      requiredActorMarkings: ["marking:restricted"],
      actorMarkingGrants: [{
        marking: "marking:restricted",
        groups: ["operators"]
      }]
    };

    const result = validatePlatformActionTypeDefinitions([action]);

    assert.equal(result.ok, false);
    assert.ok(result.issues.some((entry) => (
      entry.value === "actorMarkingGrants"
      && entry.message.includes("verified principal markingIds")
    )));
  });

});

function actionTypeDefinition(id: string, operation: string = id): ActionTypeDefinition {
  return {
    id,
    version: "1.0.0",
    title: id,
    description: id,
    operation,
    objectTypes: ["SupportRequest"],
    ontology: {
      primaryObjectType: "SupportRequest",
      affectedObjectTypes: ["SupportRequest"],
      effectObjectTypes: []
    },
    riskLevel: "low",
    executionMode: "proposal_only",
    approvalRequired: false,
    realWriteEnvironmentFlag: "TEST_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}

function actionRegistry(actionTypes: ActionTypeDefinition[]): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-06-03T00:00:00.000Z",
    version: "test",
    summary: {
      actionTypes: actionTypes.length,
      executorV0Supported: 0,
      blocked: 0,
      approvalRequired: 0,
      roleProtected: 0,
      markingProtected: 0
    },
    actionTypes,
    configuration: {
      configured: true,
      root: "",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: false,
      versionedDefinitions: false,
      approvalRequiredForChanges: false,
      roleBasedAuthorization: false,
      markingBasedAuthorization: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}
