import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import { FoundryConfigError, type FoundryConfigDraftRecord } from "./foundry_config_types.js";
import {
  previewObjectTypeDeleteDraft,
  previewObjectTypesDeleteDraft,
  previewOntologyResourcesDeleteDraft
} from "./foundry_config.js";
import {
  assertDraftStatus,
  assertTransitionPreconditions,
  deletedObjectTypeIdsFromPayload,
  deletionPolicyFromImpact,
  draftRevision,
  normalizeCreateRequest,
  objectTypeDeletionImpact,
  payloadTitle,
  uniqueStrings,
  validateDraft
} from "./foundry_config_draft_model.js";

const readyObjectIndex = async () => ({
  state: { status: "ready" as const },
  objectTypes: { Ticket: 3, User: 0 }
});

describe("foundry config draft model", () => {
  it("normalizes draft create requests and revision values", () => {
    assert.deepEqual(normalizeCreateRequest("ontology_object_type", {
      objectType: { id: "Asset", label: "Asset" },
      createdBy: "  alice  ",
      notes: [" first ", "", "second"]
    }), {
      kind: "ontology_object_type",
      title: "Asset",
      payload: { id: "Asset", label: "Asset" },
      createdBy: "alice",
      notes: [" first ", "second"]
    });
    const scoped = normalizeCreateRequest("ontology_object_type", {
      objectType: {
        id: "ScopedAsset",
        label: "Scoped Asset",
        projectBinding: { projectId: "payload-project", source: "datasetPreview" }
      },
      projectId: " project-one ",
      resourceId: " file-one ",
      resourceType: " upload-files ",
      resourceName: " Sales.csv ",
      createdBy: "alice"
    });
    assert.equal(scoped.projectId, "project-one");
    assert.equal(scoped.resourceId, "file-one");
    assert.equal(scoped.resourceType, "upload-files");
    assert.equal(scoped.resourceName, "Sales.csv");
    assert.deepEqual(scoped.payload.projectBinding, {
      projectId: "project-one",
      source: "datasetPreview",
      resourceId: "file-one",
      resourceType: "upload-files",
      resourceName: "Sales.csv"
    });
    assert.equal(payloadTitle("workspace", {}, "Explicit"), "Explicit");
    assert.equal(draftRevision({ ...draft(), revision: 2.8 }), 2);
    assert.deepEqual(uniqueStrings([" a ", "a", "", "b"]), ["a", "b"]);
  });

  it("validates object type and action type drafts", () => {
    assert.deepEqual(validateDraft("ontology_object_type", {
      id: "123-invalid",
      label: ""
    }).errors, [
      "object type id must start with a letter and contain only letters, numbers, dot, underscore, or dash",
      "object type name or label is required"
    ]);

    const actionValidation = validateDraft("action_type", {
      id: "action.createTicket",
      title: "Create ticket"
    });
    assert.equal(actionValidation.ok, true);
    assert.deepEqual(actionValidation.warnings, [
      "action type has no riskLevel",
      "action type has no parameter definitions"
    ]);
  });

  it("accepts only project-scoped eligible inline edit Action property bindings", () => {
    const payload = {
      id: "Ticket",
      label: "Ticket",
      projectId: "project-one",
      properties: [{
        id: "status",
        type: "string",
        inlineEditActionTypeId: "update_ticket"
      }]
    };
    const valid = validateDraft("ontology_object_type", payload, {
      actions: () => inlineEditActions("project-one")
    });
    assert.equal(valid.errors.some((error) => error.includes("inline edit Action")), false);

    const unknown = validateDraft("ontology_object_type", {
      ...payload,
      properties: [{
        id: "status",
        type: "string",
        inlineEditActionTypeId: "missing_action"
      }]
    }, { actions: () => inlineEditActions("project-one") });
    assert.ok(unknown.errors.includes(
      "property status references unknown inline edit Action missing_action"
    ));

    const wrongProperty = validateDraft("ontology_object_type", {
      ...payload,
      properties: [{
        id: "description",
        type: "string",
        inlineEditActionTypeId: "update_ticket"
      }]
    }, { actions: () => inlineEditActions("project-one") });
    assert.ok(wrongProperty.errors.includes(
      "property description inline edit Action update_ticket is not eligible for this object property"
    ));

    const wrongProject = validateDraft("ontology_object_type", payload, {
      actions: () => inlineEditActions("project-two")
    });
    assert.ok(wrongProject.errors.includes(
      "property status inline edit Action update_ticket belongs to another project"
    ));
  });

  it("validates object property mappings against authoritative source evidence", () => {
    const registry = ontology();
    registry.sourceMappings = [{
      id: "weather-mapping",
      label: "Weather mapping",
      description: "Weather mapping",
      sourceId: "weather-source",
      artifactId: "weather-artifact",
      entityId: "weather-observation",
      dataSourceId: "weather-dataset",
      fieldFingerprint: "weather-fields-v1",
      status: "ready",
      targetObjectTypeId: "WeatherObservation",
      fields: [
        { sourceField: "wind_speed", sourceType: "double", targetPropertyId: "windSpeed" },
        { sourceField: "observed_at", sourceType: "timestamp", targetPropertyId: "observedAt" }
      ],
      evidence: ["test fixture"]
    }];
    const validation = validateDraft("ontology_object_type", {
      id: "WeatherObservation",
      label: "Weather observation",
      primaryKey: "windSpeed",
      displayField: "windSpeed",
      properties: [
        { id: "windSpeed", type: "double", required: true, sourceField: "wind_speed" },
        { id: "windAlias", type: "double", required: false, sourceField: "wind_speed" },
        { id: "observedAt", type: "string", required: false, sourceField: "observed_at" },
        { id: "station", type: "string", required: false, sourceField: "missing_station" }
      ]
    }, { ontology: () => registry });

    assert.deepEqual(validation.errors.filter((error) =>
      error.includes("source column") || error.includes("incompatible")
    ), [
      "source column wind_speed cannot back more than one property: windSpeed, windAlias",
      "source column wind_speed is already assigned to windSpeed",
      "property observedAt (string) is incompatible with source column observed_at (timestamp)",
      "property station references unknown source column missing_station"
    ]);
  });

  it("rejects dependent render hints without searchable", () => {
    const invalid = validateDraft("ontology_object_type", {
      id: "WeatherObservation",
      label: "Weather observation",
      properties: [
        { id: "windSpeed", type: "double", renderHints: ["sortable"] }
      ]
    });
    const valid = validateDraft("ontology_object_type", {
      id: "WeatherObservation",
      label: "Weather observation",
      properties: [
        { id: "windSpeed", type: "double", renderHints: ["searchable", "sortable"] }
      ]
    });

    assert.ok(invalid.errors.includes("property windSpeed render hints require searchable"));
    assert.equal(valid.errors.includes("property windSpeed render hints require searchable"), false);
  });

  it("validates value formatting using the property base type", () => {
    const invalid = validateDraft("ontology_object_type", {
      id: "WeatherObservation",
      label: "Weather observation",
      properties: [
        {
          id: "windSpeed",
          type: "double",
          valueFormatting: { kind: "numeric", style: "currency", currencyCode: "" }
        },
        {
          id: "observedAt",
          type: "timestamp",
          valueFormatting: { kind: "foundry_id" }
        }
      ]
    });
    const valid = validateDraft("ontology_object_type", {
      id: "WeatherObservation",
      label: "Weather observation",
      properties: [
        {
          id: "windSpeed",
          type: "double",
          valueFormatting: { kind: "numeric", style: "currency", currencyCode: "USD" }
        },
        {
          id: "observedAt",
          type: "timestamp",
          valueFormatting: { kind: "date_time", style: "date_time_short", timeZone: "viewer" }
        }
      ]
    });

    assert.ok(invalid.errors.includes(
      "property windSpeed has invalid value formatting: currency formatting requires a currency code"
    ));
    assert.ok(invalid.errors.includes(
      "property observedAt has invalid value formatting: foundry_id value formatting is not supported for timestamp"
    ));
    assert.equal(valid.errors.some((error) => error.includes("invalid value formatting")), false);
  });

  it("validates conditional formatting without trusting the client editor", () => {
    const invalid = validateDraft("ontology_object_type", {
      id: "WeatherObservation",
      label: "Weather observation",
      properties: [{
        id: "windSpeed",
        type: "double",
        conditionalFormatting: [{
          id: "wind-format",
          kind: "standard",
          propertyId: "missing",
          operator: "equals",
          operand: { kind: "constant", value: 10 },
          formatting: { color: "blue" }
        }]
      }]
    });
    const valid = validateDraft("ontology_object_type", {
      id: "WeatherObservation",
      label: "Weather observation",
      properties: [{
        id: "windSpeed",
        type: "double",
        conditionalFormatting: [{
          id: "wind-format",
          kind: "standard",
          propertyId: "windSpeed",
          operator: "greater_than",
          operand: { kind: "constant", value: 10 },
          formatting: { intent: "warning", color: "#D9822B", alignment: "right" }
        }]
      }]
    });

    assert.ok(invalid.errors.some((error) => error.includes("references unknown property missing")));
    assert.ok(invalid.errors.some((error) => error.includes("has an invalid color")));
    assert.equal(valid.errors.some((error) => error.includes("invalid conditional formatting")), false);
  });

  it("rejects incomplete and duplicate type classes", () => {
    const validation = validateDraft("ontology_object_type", {
      id: "WeatherObservation",
      label: "Weather observation",
      properties: [{
        id: "windSpeed",
        type: "double",
        typeClasses: [
          { kind: "timeseries", name: "" },
          { kind: "hubble", name: "metric" },
          { kind: "hubble", name: "metric" }
        ]
      }]
    });

    assert.ok(validation.errors.some((error) => error.includes("requires kind and name")));
    assert.ok(validation.errors.some((error) => error.includes("hubble:metric is duplicated")));
  });

  it("builds deletion impact and blocking policy from ontology and action references", () => {
    const impact = objectTypeDeletionImpact("Ticket", ontology(), undefined, {
      actions: () => ({
        ok: true,
        kind: "action_type_registry",
        generatedAt: "2026-05-26T00:00:00.000Z",
        version: "test",
        summary: {
          actionTypes: 1,
          executorV0Supported: 0,
          blocked: 0,
          approvalRequired: 1,
          roleProtected: 0,
          markingProtected: 0
        },
        actionTypes: [{
          id: "create_document",
          version: "0.1.0",
          title: "Escalate",
          description: "Escalate ticket",
          operation: "create_document",
          objectTypes: ["Ticket"],
          ontology: {
            primaryObjectType: "Ticket",
            affectedObjectTypes: [],
            effectObjectTypes: []
          },
          riskLevel: "medium",
          executionMode: "proposal_only",
          approvalRequired: true,
          realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
          parameters: [],
          validationRules: [],
          effects: [],
          requiredToolboxes: [],
          guardrails: []
        }],
        configuration: {
          configured: true,
          root: "",
          mode: "configured_overlay",
          files: [],
          validation: { ok: true, errors: [], warnings: [] }
        },
        governance: {
          configurable: true,
          versionedDefinitions: true,
          approvalRequiredForChanges: true,
          roleBasedAuthorization: true,
          markingBasedAuthorization: true,
          notes: []
        },
        gaps: [],
        nextActions: []
      })
    }, 3);

    assert.equal(impact.objectTypeLabel, "Ticket");
    assert.equal(impact.objectCount, 3);
    assert.deepEqual((impact.links as Array<Record<string, unknown>>).map((item) => item.id), ["TicketUser"]);
    assert.deepEqual((impact.queryPatterns as Array<Record<string, unknown>>).map((item) => item.id), ["TicketTraversal"]);
    assert.equal((impact.deletionPolicy as Record<string, unknown>).canPublish, false);
  });

  it("validates deletion policies from payloads", () => {
    assert.deepEqual(deletedObjectTypeIdsFromPayload({
      deletedObjectTypes: ["Ticket"],
      deletions: { objectTypeIds: ["Ticket", "User"] }
    }), ["Ticket", "User"]);

    const validation = validateDraft("ontology", {
      deletedObjectTypes: ["Ticket"],
      deletionImpact: {
        objectTypeId: "Ticket",
        objectTypeLabel: "Ticket",
        actions: [{ id: "action.escalate", label: "Escalate" }],
        objectCount: 2,
        objectCountStatus: "ready"
      }
    });
    assert.equal(validation.ok, false);
    assert.match(validation.errors[0] ?? "", /blocking runtime dependency/);
    assert.match(validation.warnings[0] ?? "", /object record/);

    assert.equal(deletionPolicyFromImpact({ objectTypeId: "Ticket" }).canPublish, false);
  });

  it("blocks deletion of active object types using authoritative ontology metadata", () => {
    const activeOntology = ontology();
    activeOntology.objectTypes[0]!.developmentStatus = "active";
    const validation = validateDraft("ontology", {
      deletedObjectTypes: ["Ticket"],
      deletionImpact: {
        objectTypeId: "Ticket",
        objectTypeLabel: "Ticket",
        developmentStatus: "experimental",
        objectCount: 0,
        objectCountStatus: "ready"
      }
    }, { ontology: () => activeOntology });

    assert.equal(validation.ok, false);
    assert.match(validation.errors.join("\n"), /blocking runtime dependency/);
    const policy = deletionPolicyFromImpact(objectTypeDeletionImpact("Ticket", activeOntology, undefined, {}, 0));
    assert.equal(policy.canPublish, false);
    assert.equal((policy.blockingDependencies as Array<Record<string, unknown>>)[0]?.kind, "active_object_type");
  });

  it("blocks an active object type even when it is not first in a bulk deletion", async () => {
    const activeOntology = ontology();
    activeOntology.objectTypes[1]!.developmentStatus = "active";
    const preflight = await previewObjectTypesDeleteDraft({
      objectTypeIds: ["Ticket", "User"]
    }, {
      ontology: () => activeOntology,
      objectIndex: { read: readyObjectIndex }
    });

    assert.equal(preflight.canCreateDraft, false);
    assert.match(preflight.validation.errors.join("\n"), /User/);
    const policy = preflight.deletionImpact.deletionPolicy;
    assert.ok(policy);
    const blockers = policy.blockingDependencies;
    assert.ok(blockers);
    assert.equal(blockers.some((item) => item.kind === "active_object_type" && /active development status/.test(item.reason ?? "")), true);
  });

  it("aggregates a multi-object deletion into one preflight contract", async () => {
    const preflight = await previewObjectTypesDeleteDraft({
      objectTypeIds: ["Ticket", "User"]
    }, { ontology, objectIndex: { read: readyObjectIndex } });

    assert.equal(preflight.objectTypes.length, 2);
    assert.deepEqual(preflight.objectTypes.map((item) => item.objectTypeId), ["Ticket", "User"]);
    assert.equal(preflight.deletionImpact.objectTypeCount, 2);
    assert.equal(preflight.deletionImpact.linkTypeCount, 1);
    assert.equal(preflight.deletionImpact.queryPatternCount, 1);
    assert.equal(preflight.canCreateDraft, true, JSON.stringify(preflight.validation));
    assert.deepEqual(preflight.validation.errors, []);
  });

  it("ignores client record counts and blocks deletion while the active index is not ready", async () => {
    const preflight = await previewObjectTypeDeleteDraft("Ticket", {
      deletionImpact: { objectCount: 999, objectCountStatus: "ready" }
    }, {
      ontology,
      objectIndex: {
        read: async () => ({ state: { status: "ready" }, objectTypes: { Ticket: 0 } })
      }
    });
    assert.equal(preflight.deletionImpact.objectCount, 0);
    assert.equal(preflight.deletionImpact.objectCountStatus, "ready");

    await assert.rejects(
      previewObjectTypeDeleteDraft("Ticket", {}, {
        ontology,
        objectIndex: {
          read: async () => ({ state: { status: "indexing" } })
        }
      }),
      (error) => error instanceof FoundryConfigError && error.status === 409
    );
  });

  it("aggregates objects and actions into one ontology deletion proposal preflight", async () => {
    const preflight = await previewOntologyResourcesDeleteDraft({
      objectTypeIds: ["Ticket"],
      actionTypeIds: ["close_ticket"]
    }, { ontology, actions, objectIndex: { read: readyObjectIndex } });

    assert.equal(preflight.kind, "foundry_config_ontology_resources_delete_preflight");
    assert.equal(preflight.deletionImpact.resourceCount, 2);
    assert.equal(preflight.deletionImpact.objectTypeCount, 1);
    assert.equal(preflight.deletionImpact.actionTypeCount, 1);
    assert.equal(preflight.deletionImpact.linkTypeCount, 1);
    assert.deepEqual(preflight.actionTypes, [{
      actionTypeId: "close_ticket",
      actionTypeLabel: "Close ticket",
      objectTypeIds: ["Ticket"]
    }]);
    assert.equal(preflight.canCreateDraft, true, JSON.stringify(preflight.validation));
  });

  it("enforces draft transition preconditions", () => {
    assert.doesNotThrow(() => assertTransitionPreconditions(draft(), {
      expectedStatus: "draft",
      expectedUpdatedAt: "2026-05-26T00:00:00.000Z",
      expectedRevision: 1
    }, "publish"));
    assert.throws(
      () => assertDraftStatus({ ...draft(), status: "published" }, ["draft"], "publish"),
      (error) => error instanceof FoundryConfigError && error.status === 409
    );
    assert.throws(
      () => assertTransitionPreconditions(draft(), { expectedRevision: 2 }, "publish"),
      (error) => error instanceof FoundryConfigError && error.status === 409
    );
  });
});

function draft(): FoundryConfigDraftRecord {
  return {
    draftId: "draft-1",
    kind: "workspace",
    title: "Draft",
    status: "draft",
    revision: 1,
    createdAt: "2026-05-26T00:00:00.000Z",
    updatedAt: "2026-05-26T00:00:00.000Z",
    createdBy: "tester",
    payload: {},
    notes: []
  };
}

function ontology(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-05-26T00:00:00.000Z",
    version: "test",
    summary: {
      nodeTypes: 2,
      linkTypes: 1,
      dataSources: 1,
      queryPatterns: 1,
      implementedLinks: 1,
      sampleNodes: 3
    },
    objectTypes: [{
      id: "Ticket",
      label: "Ticket",
      description: "Ticket",
      category: "operations",
      primaryKey: "id",
      displayField: "name",
      dataSources: ["tickets"],
      properties: [],
      tools: [],
      sampleCount: 3
    }, {
      id: "User",
      label: "User",
      description: "User",
      category: "identity",
      primaryKey: "id",
      displayField: "name",
      dataSources: [],
      properties: [{ id: "id", label: "ID", type: "string", required: true }],
      tools: []
    }],
    links: [{
      id: "TicketUser",
      label: "Ticket user",
      from: "Ticket",
      to: "User",
      cardinality: "many_to_one",
      description: "Ticket user",
      dataSources: [],
      resolverTools: [],
      implemented: true
    }],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [{
      id: "TicketTraversal",
      label: "Ticket traversal",
      description: "Ticket traversal",
      startTypes: ["User"],
      traverses: ["TicketUser"],
      tools: [],
      scenarioIds: [],
      status: "ready"
    }],
    configuration: {
      configured: true,
      root: "",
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
}

function actions(): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-05-26T00:00:00.000Z",
    version: "test",
    summary: { actionTypes: 1, executorV0Supported: 1, blocked: 0, approvalRequired: 1, roleProtected: 0, markingProtected: 0 },
    actionTypes: [{
      id: "close_ticket",
      version: "1",
      title: "Close ticket",
      description: "Close a ticket",
      operation: "update",
      objectTypes: ["Ticket"],
      ontology: { primaryObjectType: "Ticket", affectedObjectTypes: ["Ticket"], effectObjectTypes: ["Ticket"] },
      riskLevel: "medium",
      executionMode: "executor_v0",
      approvalRequired: true,
      realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
      parameters: [],
      validationRules: [],
      effects: [],
      requiredToolboxes: [],
      guardrails: []
    }],
    configuration: { configured: true, mode: "configured_overlay", root: "test", validation: { ok: true, errors: [], warnings: [] }, files: [] },
    governance: { configurable: true, versionedDefinitions: true, approvalRequiredForChanges: true, roleBasedAuthorization: true, markingBasedAuthorization: true, notes: [] },
    gaps: [],
    nextActions: []
  };
}

function inlineEditActions(projectId: string): ActionTypeRegistryResponse {
  const registry = actions();
  return {
    ...registry,
    actionTypes: [{
      ...registry.actionTypes[0]!,
      id: "update_ticket",
      projectId,
      parameters: [
        {
          id: "ticket",
          label: "Ticket",
          type: "object_ref",
          required: true,
          objectType: "Ticket",
          defaultValue: { kind: "current_object" }
        },
        {
          id: "status_value",
          label: "Status",
          type: "string",
          required: true,
          defaultValue: {
            kind: "object_property",
            objectParameterId: "ticket",
            propertyId: "status"
          }
        }
      ],
      effects: [{
        id: "update-ticket",
        kind: "update",
        target: "Ticket",
        targetObjectTypeId: "Ticket",
        description: "Update the current ticket status.",
        objectParameterId: "ticket",
        propertyMappings: [{
          propertyId: "status",
          value: { source: "parameter", parameterId: "status_value" }
        }]
      }]
    }]
  };
}
