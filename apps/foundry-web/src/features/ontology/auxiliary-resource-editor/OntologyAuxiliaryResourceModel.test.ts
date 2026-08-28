import { describe, expect, it } from "vitest";
import type { LinkType, OntologyCodeRepository, OntologyGroup, OntologyInterface, OntologyRegistryResponse, SharedProperty, ValueType } from "../../../shared/types";
import {
  createOntologyAuxiliaryResourceForm,
  ontologyAuxiliaryResourceDeleteDraftFromResource,
  ontologyAuxiliaryResourceCreateKindFromSelection,
  ontologyAuxiliaryResourceDraftFromForm,
  ontologyAuxiliaryResourceFormCanSubmit,
  ontologyValueTypeFormHasRecursiveConstraint,
  ontologyAuxiliaryResourceKindFromCategory,
  ontologyLinkCreationStepCanContinue,
  ontologyLinkForeignKeyPropertyOptions,
  ontologyLinkObjectTypeOptions,
  ontologyLinkPropertyOptions,
  ontologyLinkSideApiNameIsValid,
  ontologyApiNameFromLabel,
  ontologyAuxiliaryResourceProjectBinding,
  valueTypePreviewValidation,
  type OntologyAuxiliaryResourceForm,
  valueTypeVersionPolicyFromForm
} from "./OntologyAuxiliaryResourceModel";

describe("OntologyAuxiliaryResourceModel", () => {
  it("normalizes acronym-led labels into stable lower-camel API names", () => {
    expect(ontologyApiNameFromLabel("STRAITREP 扇区")).toBe("straitrep");
    expect(ontologyApiNameFromLabel("AI Model")).toBe("aiModel");
    expect(ontologyApiNameFromLabel("OCEANS-X Wind Speed")).toBe("oceansXWindSpeed");
    expect(ontologyApiNameFromLabel("船舶交通信息站")).toBe("");
  });

  it("preserves an edited resource's exact project binding", () => {
    expect(ontologyAuxiliaryResourceProjectBinding(
      { projectId: "project-1", resourceName: "Project one" },
      {
        id: "asset-work-order",
        label: "Asset work order",
        description: "Asset to work order relationship",
        from: "Asset",
        to: "WorkOrder",
        cardinality: "many_to_one",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        projectId: "project-1",
        resourceId: "operations-ontology",
        resourceType: "ontology-object",
        resourceName: "Operations ontology",
        projectBinding: {
          projectId: "project-1",
          resourceId: "operations-ontology",
          resourceType: "ontology-object",
          resourceName: "Operations ontology"
        }
      }
    )).toEqual({
      projectId: "project-1",
      resourceId: "operations-ontology",
      resourceType: "ontology-object",
      resourceName: "Operations ontology"
    });
  });

  it("prefills only the governed source when link creation starts from an object type", () => {
    const form = createOntologyAuxiliaryResourceForm({
      initialObjectTypeId: "WorkOrder",
      kind: "linkType",
      registry: registry(),
      resource: null
    });

    expect(form.fromObjectTypeId).toBe("WorkOrder");
    expect(form.toObjectTypeId).toBe("");
    expect(form.label).toBe("");
    expect(form.id).toBe("");
    expect(form.apiName).toBe("");
  });

  it("starts every new auxiliary resource with blank identity fields", () => {
    const testRegistry = registry();
    for (const kind of ["sharedProperty", "linkType", "group", "interface", "valueType", "ontologyCode"] as const) {
      const form = createOntologyAuxiliaryResourceForm({
        kind,
        registry: testRegistry,
        resource: null,
        spaceId: "space-1"
      });
      expect(form).toMatchObject({
        id: "",
        apiName: "",
        label: ""
      });
      expect(ontologyAuxiliaryResourceFormCanSubmit(form, testRegistry)).toBe(false);
    }
  });

  it("validates link resources before names and identity are entered", () => {
    const testRegistry = registry();
    const form: OntologyAuxiliaryResourceForm = {
      ...createOntologyAuxiliaryResourceForm({
        kind: "linkType",
        registry: testRegistry,
        resource: null
      }),
      fromObjectTypeId: "Asset",
      toObjectTypeId: "WorkOrder",
      joinMethod: "dataset",
      cardinality: "many_to_many",
      datasetJoinMode: "generated",
      datasetJoinFromColumn: "asset_id",
      datasetJoinToColumn: "work_order_id",
      datasetJoinFromProperty: "asset_id",
      datasetJoinToProperty: "work_order_id"
    };

    expect(ontologyLinkCreationStepCanContinue(
      form,
      "resources",
      testRegistry,
      { projectId: "project-1" }
    )).toBe(true);
    expect(ontologyAuxiliaryResourceFormCanSubmit(
      form,
      testRegistry,
      { projectId: "project-1" }
    )).toBe(false);
  });

  it("builds a shared property ontology draft payload from form state", () => {
    const form = createOntologyAuxiliaryResourceForm({
      kind: "sharedProperty",
      registry: registry(),
      resource: null
    });

    const completedForm: OntologyAuxiliaryResourceForm = {
      ...form,
      id: "shared-property:status",
      apiName: "status",
      label: "Status",
      description: "Shared lifecycle state",
      propertyType: "enum",
      objectTypeIds: "Asset, WorkOrder",
      propertyIds: "Asset.status, WorkOrder.status",
      valueTypeId: "value-type:asset-status",
      aliases: "Lifecycle status, State",
      displayVisibility: "prominent",
      required: true,
      renderHints: "searchable, sortable",
      typeClasses: "com.palantir.status",
      requiredCount: "2",
      metadataFields: "visibility, status"
    };
    const draft = ontologyAuxiliaryResourceDraftFromForm(completedForm, {
      projectId: "project-1",
      resourceName: "Operations"
    });

    expect(draft).toEqual({
      kind: "sharedProperty",
      id: "shared-property:status",
      title: "Status",
      payload: {
        projectBinding: {
          projectId: "project-1",
          resourceName: "Operations"
        },
        projectId: "project-1",
        sharedProperties: [{
          id: "shared-property:status",
          apiName: "status",
          label: "Status",
          description: "Shared lifecycle state",
          visibility: "project",
          status: "ready",
          projectBinding: {
            projectId: "project-1",
            resourceName: "Operations"
          },
          projectId: "project-1",
          type: "enum",
          aliases: ["Lifecycle status", "State"],
          objectTypeIds: ["Asset", "WorkOrder"],
          propertyIds: ["Asset.status", "WorkOrder.status"],
          valueTypeId: "value-type:asset-status",
          displayVisibility: "prominent",
          required: true,
          renderHints: ["searchable", "sortable"],
          typeClasses: ["com.palantir.status"],
          requiredCount: 2,
          metadataFields: ["visibility", "status"]
        }]
      }
    });
    expect(ontologyAuxiliaryResourceFormCanSubmit(completedForm)).toBe(true);
  });

  it("builds value type constraint definitions from structured fields", () => {
    const draft = ontologyAuxiliaryResourceDraftFromForm({
      ...createOntologyAuxiliaryResourceForm({ kind: "valueType", registry: registry(), resource: null, spaceId: "space-1" }),
      id: "value-type:asset-status",
      apiName: "assetStatus",
      label: "Asset status",
      description: "Asset lifecycle status",
      propertyType: "enum",
      constraints: "enum:active|retired",
      enumValues: "active, retired",
      rangeMin: "1",
      rangeMax: "9",
      regexPattern: "^[a-z]+$",
      previewValue: "active",
      usedByProperties: "Asset.status"
    }, { projectId: "project-1" });

    expect(draft.payload.valueTypes).toEqual([expect.objectContaining({
      id: "value-type:asset-status",
      apiName: "assetStatus",
      label: "Asset status",
      description: "Asset lifecycle status",
      spaceId: "space-1",
      baseType: "enum",
      constraints: ["enum:active|retired"],
      previewValue: "active",
      usedByProperties: ["Asset.status"],
      constraintDefinitions: [
        { id: "value-type:asset-status:enum", kind: "enum", values: ["active", "retired"] },
        { id: "value-type:asset-status:range", kind: "range", min: 1, max: 9 },
        { id: "value-type:asset-status:regex", kind: "regex", pattern: "^[a-z]+$", fullMatch: false }
      ]
    })]);
    expect(draft.payload).toMatchObject({
      projectId: "project-1",
      projectBinding: { projectId: "project-1" }
    });
    expect((draft.payload.valueTypes as Array<Record<string, unknown>>)[0]).not.toHaveProperty("projectId");
    expect((draft.payload.valueTypes as Array<Record<string, unknown>>)[0]).not.toHaveProperty("projectBinding");
    expect((draft.payload.valueTypes as Array<Record<string, unknown>>)[0]).not.toHaveProperty("visibility");
  });

  it("builds and validates property-owned fields for a shared struct property", () => {
    const form = {
      ...createOntologyAuxiliaryResourceForm({ kind: "sharedProperty", registry: registry(), resource: null }),
      id: "shared-property:address",
      apiName: "address",
      label: "Address",
      propertyType: "struct",
      structFields: [{ id: "street", apiName: "street", label: "Street", type: "string" as const, mainField: true }]
    };

    expect(ontologyAuxiliaryResourceFormCanSubmit(form)).toBe(true);
    expect(ontologyAuxiliaryResourceDraftFromForm(form).payload.sharedProperties).toEqual([
      expect.objectContaining({
        id: "shared-property:address",
        type: "struct",
        structFields: [{ id: "street", apiName: "street", label: "Street", type: "string", mainField: true }]
      })
    ]);

    expect(ontologyAuxiliaryResourceFormCanSubmit({
      ...form,
      structFields: [...form.structFields, { ...form.structFields[0], id: "street-copy" }]
    })).toBe(false);
  });

  it("blocks Value Type self-references in array and struct constraints", () => {
    const baseForm = createOntologyAuxiliaryResourceForm({
      kind: "valueType",
      registry: registry(),
      resource: null,
      spaceId: "space-1"
    });
    const complete = {
      ...baseForm,
      id: "value-type:recursive",
      apiName: "recursive",
      label: "Recursive",
      propertyType: "array"
    };
    expect(ontologyValueTypeFormHasRecursiveConstraint({
      ...complete,
      nestedValueTypeId: "value-type:recursive"
    })).toBe(true);
    expect(ontologyAuxiliaryResourceFormCanSubmit({
      ...complete,
      nestedValueTypeId: "value-type:recursive"
    })).toBe(false);
    expect(ontologyValueTypeFormHasRecursiveConstraint({
      ...complete,
      propertyType: "struct",
      structFieldValueTypes: "parent=value-type:recursive"
    })).toBe(true);
    expect(ontologyValueTypeFormHasRecursiveConstraint({
      ...complete,
      nestedValueTypeId: "value-type:identifier"
    })).toBe(false);
  });

  it("preserves value type constraints that do not yet have wizard fields", () => {
    const resource: ValueType = {
      id: "value-type:identifier",
      apiName: "identifier",
      label: "Identifier",
      description: "Identifier contract",
      version: "1.0.0",
      baseType: "string",
      constraints: ["uuid"],
      constraintDefinitions: [{ id: "value-type:identifier:uuid", kind: "uuid" }],
      usedByProperties: ["Asset.identifier"],
      status: "ready"
    };
    const form = createOntologyAuxiliaryResourceForm({
      kind: "valueType",
      registry: registry(),
      resource,
      spaceId: "space-1"
    });
    const draft = ontologyAuxiliaryResourceDraftFromForm(form, { projectId: "project-1" });

    expect(draft.payload.valueTypes).toEqual([
      expect.objectContaining({
        constraintDefinitions: [{ id: "value-type:identifier:uuid", kind: "uuid" }]
      })
    ]);
  });

  it("round-trips advanced value type constraints through the wizard fields", () => {
    const resource: ValueType = {
      id: "value-type:location",
      apiName: "location",
      label: "Location",
      description: "Location value",
      version: "1.0.0",
      baseType: "struct",
      constraints: ["struct_fields"],
      constraintDefinitions: [{
        id: "location:fields",
        kind: "struct_fields",
        fieldValueTypeIds: {
          latitude: "value-type:latitude",
          longitude: "value-type:longitude"
        }
      }],
      usedByProperties: [],
      status: "ready"
    };
    const form = createOntologyAuxiliaryResourceForm({
      kind: "valueType",
      registry: registry(),
      resource,
      spaceId: "space-1"
    });
    expect(form.structFieldValueTypes).toBe("latitude=value-type:latitude\nlongitude=value-type:longitude");

    const draft = ontologyAuxiliaryResourceDraftFromForm({
      ...form,
      structFieldValueTypes: "longitude=value-type:longitude\nlatitude=value-type:latitude"
    }, { projectId: "project-1" });
    expect(draft.payload.valueTypes).toEqual([
      expect.objectContaining({
        constraintDefinitions: [{
          id: "value-type:location:struct-fields",
          kind: "struct_fields",
          fieldValueTypeIds: {
            longitude: "value-type:longitude",
            latitude: "value-type:latitude"
          }
        }]
      })
    ]);
  });

  it("builds format and array constraints from explicit wizard toggles", () => {
    const form = createOntologyAuxiliaryResourceForm({ kind: "valueType", registry: registry(), resource: null });
    const draft = ontologyAuxiliaryResourceDraftFromForm({
      ...form,
      id: "value-type:identifiers",
      apiName: "identifiers",
      label: "Identifiers",
      propertyType: "array",
      ridConstraintEnabled: true,
      uuidConstraintEnabled: true,
      arrayUniqueConstraintEnabled: true,
      nestedValueTypeId: "value-type:identifier"
    });
    expect(draft.payload.valueTypes).toEqual([
      expect.objectContaining({
        constraintDefinitions: [
          { id: "value-type:identifiers:rid", kind: "rid" },
          { id: "value-type:identifiers:uuid", kind: "uuid" },
          { id: "value-type:identifiers:array-unique", kind: "array_unique" },
          { id: "value-type:identifiers:array-nested", kind: "array_nested", nestedValueTypeId: "value-type:identifier" }
        ]
      })
    ]);
  });

  it("validates Value Type preview values without publishing them", () => {
    const form = createOntologyAuxiliaryResourceForm({ kind: "valueType", registry: registry(), resource: null });
    expect(valueTypePreviewValidation({
      ...form,
      propertyType: "string",
      enumValues: "active, retired",
      regexPattern: "^[a-z]+$",
      previewValue: "BROKEN"
    })).toEqual({ valid: false, issues: ["enum", "regex"] });
    expect(valueTypePreviewValidation({
      ...form,
      propertyType: "array",
      arrayUniqueConstraintEnabled: true,
      previewValue: "[\"a\",\"a\"]"
    })).toEqual({ valid: false, issues: ["arrayUnique"] });
    expect(valueTypePreviewValidation({
      ...form,
      propertyType: "struct",
      structFieldValueTypes: "latitude=value-type:latitude\nlongitude=value-type:longitude",
      previewValue: "{\"latitude\": 1}"
    })).toEqual({ valid: false, issues: ["struct"] });
  });

  it("classifies value type version changes from form state", () => {
    const previous: ValueType = {
      id: "value-type:asset-status",
      apiName: "assetStatus",
      label: "Asset status",
      description: "Asset lifecycle status",
      version: "1.0.0",
      baseType: "enum",
      constraints: ["enum:active|retired"],
      constraintDefinitions: [{ id: "enum", kind: "enum", values: ["active", "retired"] }],
      usedByProperties: ["Asset.status"],
      status: "ready"
    };
    const baseForm = createOntologyAuxiliaryResourceForm({ kind: "valueType", registry: registry(), resource: previous });

    expect(valueTypeVersionPolicyFromForm({
      ...baseForm,
      label: "Asset lifecycle status"
    }, previous)).toMatchObject({
      status: "metadata_only",
      constraintChanged: false,
      consumerCount: 1
    });
    expect(valueTypeVersionPolicyFromForm({
      ...baseForm,
      enumValues: "active, retired, maintenance",
      version: "1.0.0"
    }, previous)).toMatchObject({
      status: "version_required",
      constraintChanged: true,
      versionIncreased: false
    });
    expect(valueTypeVersionPolicyFromForm({
      ...baseForm,
      enumValues: "active, retired, maintenance",
      version: "1.1.0"
    }, previous)).toMatchObject({
      status: "new_version_ready",
      constraintChanged: true,
      versionIncreased: true
    });
    expect(valueTypeVersionPolicyFromForm({
      ...baseForm,
      propertyType: "string",
      version: "2.0.0"
    }, previous)).toMatchObject({
      status: "base_type_blocked",
      baseTypeChanged: true
    });
  });

  it("builds a link type ontology draft payload from form state", () => {
    const draft = ontologyAuxiliaryResourceDraftFromForm({
      ...createOntologyAuxiliaryResourceForm({ kind: "linkType", registry: registry(), resource: null }),
      id: "asset-work-order",
      apiName: "assetWorkOrder",
      label: "Asset work order",
      description: "Asset to work order relationship",
      fromObjectTypeId: "Asset",
      toObjectTypeId: "WorkOrder",
      fromSideDisplayName: "Asset",
      fromSideApiName: "asset",
      toSideDisplayName: "Work order",
      toSidePluralDisplayName: "Work orders",
      toSideApiName: "workOrders",
      joinMethod: "dataset",
      cardinality: "many_to_many",
      dataSourceIds: "work-orders",
      datasetJoinFromColumn: "asset_id",
      datasetJoinToColumn: "work_order_id",
      datasetJoinFromProperty: "asset_id",
      datasetJoinToProperty: "work_order_id",
      resolverToolIds: "work_order.resolve",
      developmentStatus: "example",
      implemented: true
    }, {
      projectId: "project-1"
    });

    expect(draft).toEqual({
      kind: "linkType",
      id: "asset-work-order",
      title: "Asset work order",
      payload: {
        projectBinding: { projectId: "project-1" },
        projectId: "project-1",
        links: [{
          id: "asset-work-order",
          apiName: "assetWorkOrder",
          label: "Asset work order",
          description: "Asset to work order relationship",
          developmentStatus: "example",
          visibility: "project",
          status: "ready",
          projectBinding: { projectId: "project-1" },
          projectId: "project-1",
          from: "Asset",
          fromSide: {
            objectTypeId: "Asset",
            displayName: "Asset",
            apiName: "asset",
            visibility: "normal"
          },
          to: "WorkOrder",
          toSide: {
            objectTypeId: "WorkOrder",
            displayName: "Work order",
            pluralDisplayName: "Work orders",
            apiName: "workOrders",
            visibility: "normal"
          },
          joinMethod: "dataset",
          cardinality: "many_to_many",
          datasetJoin: {
            dataSourceId: "work-orders",
            fromColumn: "asset_id",
            toColumn: "work_order_id",
            fromProperty: "asset_id",
            toProperty: "work_order_id"
          },
          dataSources: ["work-orders"],
          resolverTools: ["work_order.resolve"],
          implemented: true
        }]
      }
    });
  });

  it("builds a generated join table binding without inventing relationship rows", () => {
    const draft = ontologyAuxiliaryResourceDraftFromForm({
      ...createOntologyAuxiliaryResourceForm({ kind: "linkType", registry: registry(), resource: null }),
      id: "AssetToWorkOrder",
      label: "Asset work orders",
      fromObjectTypeId: "Asset",
      toObjectTypeId: "WorkOrder",
      fromSideDisplayName: "Asset",
      fromSidePluralDisplayName: "Assets",
      fromSideApiName: "assets",
      toSideDisplayName: "Work order",
      toSidePluralDisplayName: "Work orders",
      toSideApiName: "workOrders",
      joinMethod: "dataset",
      datasetJoinMode: "generated",
      cardinality: "many_to_many",
      dataSourceIds: "",
      datasetJoinFromColumn: "asset_asset-id",
      datasetJoinToColumn: "work-order_work-order-id",
      datasetJoinFromProperty: "asset_id",
      datasetJoinToProperty: "work_order_id"
    }, { projectId: "project-1" });

    expect(draft.payload.links).toEqual([
      expect.objectContaining({
        dataSources: ["dataset:project-1:ontology-link-asset-to-work-order-join"],
        datasetJoin: {
          dataSourceId: "dataset:project-1:ontology-link-asset-to-work-order-join",
          fromColumn: "asset_asset-id",
          toColumn: "work-order_work-order-id",
          fromProperty: "asset_id",
          toProperty: "work_order_id",
          generatedResource: {
            projectId: "project-1",
            resourceId: "ontology-link-asset-to-work-order-join",
            resourceName: "Asset work orders Join Table"
          }
        }
      })
    ]);
  });

  it("normalizes acronym object labels into stable lower-camel link side API names", () => {
    const testRegistry = registry();
    testRegistry.objectTypes[0] = {
      ...testRegistry.objectTypes[0]!,
      id: "AIModel",
      label: "AI Model"
    };
    testRegistry.objectTypes[1] = {
      ...testRegistry.objectTypes[1]!,
      id: "ModelEndpoint",
      label: "Model Endpoint"
    };

    expect(createOntologyAuxiliaryResourceForm({
      kind: "linkType",
      registry: testRegistry,
      resource: {
        id: "ai-model-endpoint",
        label: "AI model endpoint",
        description: "Connects a model to an endpoint.",
        from: "AIModel",
        to: "ModelEndpoint",
        cardinality: "many_to_one",
        dataSources: [],
        resolverTools: [],
        implemented: false
      }
    })).toMatchObject({
      fromSideApiName: "aiModel",
      toSideApiName: "modelEndpoint"
    });
  });

  it("preserves governed foreign-key properties when editing a link type", () => {
    const existing: LinkType = {
      id: "asset-parent",
      label: "Asset parent",
      description: "Resolves one asset to another asset.",
      from: "Asset",
      to: "Asset",
      cardinality: "many_to_one",
      sourceProperty: "status",
      targetProperty: "status",
      dataSources: [],
      resolverTools: [],
      implemented: true,
      fromSide: {
        objectTypeId: "Asset",
        displayName: "Child asset",
        pluralDisplayName: "Child assets",
        apiName: "children",
        visibility: "normal"
      },
      toSide: {
        objectTypeId: "Asset",
        displayName: "Parent asset",
        apiName: "parent",
        visibility: "normal"
      }
    };
    const form = createOntologyAuxiliaryResourceForm({ kind: "linkType", registry: registry(), resource: existing });

    expect(form).toMatchObject({
      joinMethod: "foreign_key",
      fromSideApiName: "children",
      toSideApiName: "parent",
      sourceProperty: "status",
      targetProperty: "status"
    });
    expect(ontologyAuxiliaryResourceFormCanSubmit(form)).toBe(true);
    expect(ontologyAuxiliaryResourceDraftFromForm(form).payload.links).toEqual([
      expect.objectContaining({ sourceProperty: "status", targetProperty: "status" })
    ]);
    expect(ontologyAuxiliaryResourceFormCanSubmit({ ...form, targetProperty: "" })).toBe(false);
  });

  it("blocks link drafts whose relationship method violates governed cardinality or key rules", () => {
    const testRegistry = registry();
    testRegistry.objectTypes[0]!.properties.push({
      id: "asset_id",
      label: "Asset ID",
      type: "string",
      required: true
    });
    testRegistry.objectTypes[1]!.properties.push({
      id: "work_order_id",
      label: "Work order ID",
      type: "string",
      required: true
    });
    const form = {
      ...createOntologyAuxiliaryResourceForm({ kind: "linkType", registry: testRegistry, resource: null }),
      id: "asset-work-orders",
      apiName: "assetWorkOrders",
      label: "Asset work orders",
      fromObjectTypeId: "Asset",
      toObjectTypeId: "WorkOrder",
      fromSideDisplayName: "Asset",
      fromSidePluralDisplayName: "Assets",
      fromSideApiName: "asset",
      toSideDisplayName: "Work order",
      toSideApiName: "workOrder",
      joinMethod: "foreign_key" as const,
      cardinality: "many_to_one" as const,
      sourceProperty: "asset_id",
      targetProperty: "work_order_id"
    };

    expect(ontologyAuxiliaryResourceFormCanSubmit(form, testRegistry)).toBe(true);
    expect(ontologyAuxiliaryResourceFormCanSubmit({
      ...form,
      cardinality: "one_to_many"
    }, testRegistry)).toBe(false);
    expect(ontologyAuxiliaryResourceFormCanSubmit({
      ...form,
      targetProperty: "status"
    }, testRegistry)).toBe(false);
    expect(ontologyAuxiliaryResourceFormCanSubmit({
      ...form,
      joinMethod: "dataset",
      cardinality: "many_to_many",
      dataSourceIds: "",
      datasetJoinFromColumn: "",
      datasetJoinToColumn: ""
    }, testRegistry)).toBe(false);
    expect(ontologyLinkCreationStepCanContinue(form, "relationship", testRegistry)).toBe(true);
    expect(ontologyLinkCreationStepCanContinue(form, "resources", testRegistry)).toBe(true);
    expect(ontologyLinkCreationStepCanContinue(form, "names", testRegistry)).toBe(true);
    expect(ontologyLinkCreationStepCanContinue({
      ...form,
      fromSidePluralDisplayName: "",
      toSidePluralDisplayName: ""
    }, "names", testRegistry)).toBe(false);
    expect(ontologyLinkCreationStepCanContinue({
      ...form,
      joinMethod: "property",
      cardinality: "many_to_one"
    }, "relationship", testRegistry)).toBe(false);
    expect(ontologyLinkCreationStepCanContinue(form, "save", testRegistry, {
      projectId: "project-1"
    })).toBe(true);
    expect(ontologyLinkForeignKeyPropertyOptions(
      testRegistry,
      "Asset",
      "WorkOrder"
    ).map((option) => option.value)).toEqual(["", "asset_id"]);
    expect(ontologyLinkSideApiNameIsValid("workOrders")).toBe(true);
    expect(ontologyLinkSideApiNameIsValid("Work orders")).toBe(false);
    expect(ontologyLinkSideApiNameIsValid("class")).toBe(false);
  });

  it("requires explicit governed mappings for dataset and backing-object links", () => {
    const testRegistry = registry();
    testRegistry.objectTypes[0]!.properties.push({
      id: "asset_id",
      label: "Asset ID",
      type: "string",
      required: true
    });
    testRegistry.objectTypes[1]!.properties.push({
      id: "work_order_id",
      label: "Work order ID",
      type: "string",
      required: true
    });
    testRegistry.objectTypes.push({
      id: "AssetWorkOrder",
      label: "Asset work order",
      description: "Governed relationship object",
      category: "operations",
      primaryKey: "relationship_id",
      displayField: "relationship_id",
      dataSources: [],
      properties: [
        { id: "relationship_id", label: "Relationship ID", type: "string", required: true },
        { id: "asset_id", label: "Asset ID", type: "string", required: true },
        { id: "work_order_id", label: "Work order ID", type: "string", required: true }
      ],
      tools: []
    });
    testRegistry.dataSources.push({
      id: "asset-work-orders",
      label: "Asset work orders",
      description: "Join table",
      kind: "local_store",
      status: "ready",
      evidence: []
    });
    const base = {
      ...createOntologyAuxiliaryResourceForm({ kind: "linkType", registry: testRegistry, resource: null }),
      id: "asset-work-orders",
      apiName: "assetWorkOrders",
      label: "Asset work orders",
      fromObjectTypeId: "Asset",
      toObjectTypeId: "WorkOrder",
      fromSideDisplayName: "Asset",
      fromSidePluralDisplayName: "Assets",
      fromSideApiName: "assets",
      toSideDisplayName: "Work order",
      toSidePluralDisplayName: "Work orders",
      toSideApiName: "workOrders",
      cardinality: "many_to_many" as const
    };
    const datasetForm = {
      ...base,
      joinMethod: "dataset" as const,
      dataSourceIds: "asset-work-orders",
      datasetJoinFromColumn: "asset_id",
      datasetJoinToColumn: "work_order_id",
      datasetJoinFromProperty: "asset_id",
      datasetJoinToProperty: "work_order_id"
    };
    expect(ontologyAuxiliaryResourceFormCanSubmit(datasetForm, testRegistry)).toBe(true);
    expect(ontologyAuxiliaryResourceFormCanSubmit({
      ...datasetForm,
      datasetJoinToColumn: "asset_id"
    }, testRegistry)).toBe(false);

    const backingObjectForm = {
      ...base,
      joinMethod: "object_type" as const,
      backingObjectTypeId: "AssetWorkOrder",
      backingObjectFromProperty: "asset_id",
      backingObjectToProperty: "work_order_id"
    };
    expect(ontologyAuxiliaryResourceFormCanSubmit(backingObjectForm, testRegistry)).toBe(true);
    expect(ontologyAuxiliaryResourceDraftFromForm(backingObjectForm).payload.links).toEqual([
      expect.objectContaining({
        joinMethod: "object_type",
        backingObject: {
          objectTypeId: "AssetWorkOrder",
          fromProperty: "asset_id",
          toProperty: "work_order_id"
        }
      })
    ]);
  });

  it("builds group and interface ontology draft payloads from form state", () => {
    const emptyGroupForm = createOntologyAuxiliaryResourceForm({ kind: "group", registry: registry(), resource: null });
    expect(emptyGroupForm.objectTypeIds).toBe("");
    expect(ontologyAuxiliaryResourceFormCanSubmit(emptyGroupForm)).toBe(false);
    expect(createOntologyAuxiliaryResourceForm({ kind: "interface", registry: registry(), resource: null })).toMatchObject({
      propertyIds: "",
      implementedBy: ""
    });

    const groupDraft = ontologyAuxiliaryResourceDraftFromForm({
      ...createOntologyAuxiliaryResourceForm({ kind: "group", registry: registry(), resource: null }),
      id: "operations",
      apiName: "operations",
      label: "Operations",
      description: "Operational object model",
      objectTypeIds: "Asset, WorkOrder",
      searchable: true,
      filterable: false
    }, {
      projectId: "project-1"
    });

    expect(groupDraft).toEqual({
      kind: "group",
      id: "operations",
      title: "Operations",
      payload: {
        projectBinding: { projectId: "project-1" },
        projectId: "project-1",
        groups: [{
          id: "operations",
          apiName: "operations",
          label: "Operations",
          description: "Operational object model",
          visibility: "project",
          status: "ready",
          projectBinding: { projectId: "project-1" },
          projectId: "project-1",
          objectTypeIds: ["Asset", "WorkOrder"],
          searchable: true,
          filterable: false
        }]
      }
    });

    const interfaceDraft = ontologyAuxiliaryResourceDraftFromForm({
      ...createOntologyAuxiliaryResourceForm({ kind: "interface", registry: registry(), resource: null }),
      id: "trackable",
      apiName: "trackable",
      label: "Trackable",
      description: "Common trackable resource contract",
      propertyIds: "Asset.status, shared-property:status",
      requiredPropertyIds: "Asset.status",
      implementedBy: "Asset",
      extendsInterfaceIds: "governed-resource",
      actionTypeIds: "inspect-asset",
      linkTypeConstraints: "objectType:Asset:many_to_one:asset-parent|asset-owner"
    });

    expect(interfaceDraft.payload.interfaces).toEqual([{
      id: "trackable",
      apiName: "trackable",
      label: "Trackable",
      description: "Common trackable resource contract",
      visibility: "project",
      status: "ready",
      propertyIds: ["Asset.status", "shared-property:status"],
      propertyRequirements: [
        { propertyId: "Asset.status", required: true },
        { propertyId: "shared-property:status", required: false }
      ],
      linkTypeConstraints: [{
        id: "trackable:link:1",
        targetKind: "objectType",
        targetId: "Asset",
        cardinality: "many_to_one",
        required: false,
        fulfilledByLinkTypeIds: ["asset-parent", "asset-owner"]
      }],
      extendsInterfaceIds: ["governed-resource"],
      actionTypeIds: ["inspect-asset"],
      implementedBy: ["Asset"]
    }]);
  });

  it("builds an Ontology as Code repository draft payload from form state", () => {
    const emptyCodeForm = createOntologyAuxiliaryResourceForm({ kind: "ontologyCode", registry: registry(), resource: null });
    expect(emptyCodeForm).toMatchObject({
      repositoryId: "",
      filePaths: "",
      objectTypeIds: "",
      interfaceIds: ""
    });
    expect(ontologyAuxiliaryResourceFormCanSubmit(emptyCodeForm)).toBe(false);

    const draft = ontologyAuxiliaryResourceDraftFromForm({
      ...createOntologyAuxiliaryResourceForm({ kind: "ontologyCode", registry: registry(), resource: null }),
      id: "ontology-as-code:operations",
      apiName: "operationsOntologyCode",
      label: "Operations ontology code",
      description: "Code repository importing operations ontology entities",
      repositoryId: "operations-ontology",
      branch: "main",
      source: "code_repository",
      filePaths: "src/ontology/asset.ts, src/ontology/work-order.ts",
      objectTypeIds: "Asset, WorkOrder",
      linkTypeIds: "asset-parent",
      interfaceIds: "trackable"
    }, {
      projectId: "project-1"
    });

    expect(draft).toEqual({
      kind: "ontologyCode",
      id: "ontology-as-code:operations",
      title: "Operations ontology code",
      payload: {
        projectBinding: { projectId: "project-1" },
        projectId: "project-1",
        ontologyCodeRepositories: [{
          id: "ontology-as-code:operations",
          apiName: "operationsOntologyCode",
          label: "Operations ontology code",
          description: "Code repository importing operations ontology entities",
          visibility: "project",
          status: "ready",
          projectBinding: { projectId: "project-1" },
          projectId: "project-1",
          repositoryId: "operations-ontology",
          branch: "main",
          source: "code_repository",
          filePaths: ["src/ontology/asset.ts", "src/ontology/work-order.ts"],
          ontologyImports: {
            objectTypeIds: ["Asset", "WorkOrder"],
            linkTypeIds: ["asset-parent"],
            interfaceIds: ["trackable"]
          }
        }]
      }
    });
  });

  it("builds auxiliary ontology delete draft payloads", () => {
    const draft = ontologyAuxiliaryResourceDeleteDraftFromResource({
      kind: "sharedProperty",
      projectBinding: { projectId: "project-1" },
      resource: {
        id: "shared-property:status",
        apiName: "status",
        label: "Status",
        description: "Shared lifecycle state",
        type: "enum",
        objectTypeIds: ["Asset"],
        propertyIds: ["Asset.status"],
        requiredCount: 1,
        status: "ready"
      }
    });

    expect(draft).toEqual({
      kind: "sharedProperty",
      id: "shared-property:status",
      title: "Delete Status",
      payload: {
        projectBinding: { projectId: "project-1" },
        projectId: "project-1",
        sharedProperties: [{
          id: "shared-property:status",
          label: "Status",
          description: "Shared lifecycle state",
          operation: "delete",
          deleted: true,
          projectBinding: { projectId: "project-1" },
          projectId: "project-1"
        }]
      }
    });

    const valueTypeDeleteDraft = ontologyAuxiliaryResourceDeleteDraftFromResource({
      kind: "valueType",
      projectBinding: { projectId: "project-1" },
      resource: {
        id: "value-type:asset-status",
        label: "Asset status",
        description: "Shared lifecycle state",
        baseType: "string",
        constraints: [],
        usedByProperties: [],
        status: "ready",
        spaceId: "space-1"
      }
    });
    expect(valueTypeDeleteDraft.payload).toEqual({
      projectBinding: { projectId: "project-1" },
      projectId: "project-1",
      valueTypes: [{
        id: "value-type:asset-status",
        label: "Asset status",
        description: "Shared lifecycle state",
        operation: "delete",
        deleted: true,
        spaceId: "space-1"
      }]
    });
  });

  it("hydrates edit forms from existing auxiliary resources", () => {
    const linkType: LinkType = {
      id: "asset-work-order",
      label: "Asset work order",
      description: "Asset to work order relationship",
      from: "Asset",
      to: "WorkOrder",
      cardinality: "one_to_many",
      dataSources: ["work-orders"],
      resolverTools: ["work_order.resolve"],
      implemented: true
    };
    const sharedProperty: SharedProperty = {
      id: "shared-property:status",
      apiName: "status",
      label: "Status",
      description: "Shared lifecycle state",
      type: "enum",
      objectTypeIds: ["Asset"],
      propertyIds: ["Asset.status"],
      valueTypeId: "value-type:asset-status",
      requiredCount: 1,
      metadataFields: ["visibility"],
      status: "ready"
    };
    const valueType: ValueType = {
      id: "value-type:asset-status",
      apiName: "assetStatus",
      label: "Asset status",
      description: "Asset lifecycle status",
      baseType: "enum",
      constraints: ["enum:active|retired"],
      constraintDefinitions: [{ id: "enum", kind: "enum", values: ["active", "retired"] }],
      usedByProperties: ["Asset.status"],
      status: "ready"
    };
    const group: OntologyGroup = {
      id: "operations",
      apiName: "operations",
      label: "Operations",
      description: "Operational object model",
      objectTypeIds: ["Asset"],
      searchable: true,
      filterable: false,
      status: "ready"
    };
    const ontologyInterface: OntologyInterface = {
      id: "trackable",
      apiName: "trackable",
      label: "Trackable",
      description: "Common trackable resource contract",
      propertyIds: ["Asset.status"],
      propertyRequirements: [{ propertyId: "Asset.status", required: true }],
      linkTypeConstraints: [{
        id: "trackable:parent",
        targetKind: "objectType",
        targetId: "Asset",
        cardinality: "many_to_one",
        required: false,
        fulfilledByLinkTypeIds: ["asset-parent"]
      }],
      extendsInterfaceIds: ["governed-resource"],
      actionTypeIds: ["inspect-asset"],
      implementedBy: ["Asset"],
      status: "ready"
    };
    const codeRepository: OntologyCodeRepository = {
      id: "ontology-as-code:operations",
      apiName: "operationsOntologyCode",
      label: "Operations ontology code",
      description: "Code repository importing operations ontology entities",
      repositoryId: "operations-ontology",
      branch: "main",
      source: "code_repository",
      filePaths: ["src/ontology/asset.ts"],
      ontologyImports: {
        objectTypeIds: ["Asset"],
        linkTypeIds: ["asset-parent"],
        interfaceIds: ["trackable"]
      },
      status: "ready"
    };

    expect(createOntologyAuxiliaryResourceForm({ kind: "sharedProperty", registry: registry(), resource: sharedProperty })).toMatchObject({
      id: "shared-property:status",
      apiName: "status",
      label: "Status",
      propertyType: "enum",
      objectTypeIds: "Asset",
      propertyIds: "Asset.status",
      valueTypeId: "value-type:asset-status"
    });
    expect(createOntologyAuxiliaryResourceForm({ kind: "linkType", registry: registry(), resource: linkType })).toMatchObject({
      id: "asset-work-order",
      apiName: "assetWorkOrder",
      label: "Asset work order",
      fromObjectTypeId: "Asset",
      toObjectTypeId: "WorkOrder",
      joinMethod: "registry_native",
      cardinality: "one_to_many",
      dataSourceIds: "work-orders",
      resolverToolIds: "work_order.resolve",
      implemented: true,
      fromSidePluralDisplayName: "",
      toSidePluralDisplayName: ""
    });
    expect(createOntologyAuxiliaryResourceForm({ kind: "valueType", registry: registry(), resource: valueType })).toMatchObject({
      id: "value-type:asset-status",
      apiName: "assetStatus",
      label: "Asset status",
      propertyType: "enum",
      enumValues: "active, retired",
      usedByProperties: "Asset.status"
    });
    expect(createOntologyAuxiliaryResourceForm({ kind: "group", registry: registry(), resource: group })).toMatchObject({
      id: "operations",
      apiName: "operations",
      label: "Operations",
      objectTypeIds: "Asset",
      searchable: true,
      filterable: false
    });
    expect(createOntologyAuxiliaryResourceForm({ kind: "interface", registry: registry(), resource: ontologyInterface })).toMatchObject({
      id: "trackable",
      apiName: "trackable",
      label: "Trackable",
      propertyIds: "Asset.status",
      requiredPropertyIds: "Asset.status",
      implementedBy: "Asset",
      extendsInterfaceIds: "governed-resource",
      actionTypeIds: "inspect-asset",
      linkTypeConstraints: "objectType:Asset:many_to_one:asset-parent"
    });
    expect(createOntologyAuxiliaryResourceForm({ kind: "ontologyCode", registry: registry(), resource: codeRepository })).toMatchObject({
      id: "ontology-as-code:operations",
      apiName: "operationsOntologyCode",
      label: "Operations ontology code",
      repositoryId: "operations-ontology",
      branch: "main",
      source: "code_repository",
      filePaths: "src/ontology/asset.ts",
      objectTypeIds: "Asset",
      linkTypeIds: "asset-parent",
      interfaceIds: "trackable"
    });
  });

  it("round-trips registry-managed links without inventing a dataset join", () => {
    const existing: LinkType = {
      id: "supplier-deliveries",
      label: "Supplier deliveries",
      description: "Resolver-managed supplier deliveries",
      from: "Asset",
      to: "WorkOrder",
      cardinality: "one_to_many",
      dataSources: ["deliveries-runtime"],
      resolverTools: ["deliveries.resolve"],
      implemented: true
    };
    const testRegistry = registry();
    const form = createOntologyAuxiliaryResourceForm({
      kind: "linkType",
      registry: testRegistry,
      resource: existing
    });

    expect(form).toMatchObject({
      joinMethod: "registry_native",
      cardinality: "one_to_many",
      fromObjectTypeId: "Asset",
      toObjectTypeId: "WorkOrder",
      dataSourceIds: "deliveries-runtime",
      preservedLink: existing
    });
    expect(ontologyLinkCreationStepCanContinue(form, "relationship", testRegistry)).toBe(true);
    expect(ontologyLinkCreationStepCanContinue(form, "resources", testRegistry)).toBe(true);

    const edited = {
      ...form,
      description: "Updated metadata only",
      toSidePluralDisplayName: "Work orders"
    };
    expect(ontologyAuxiliaryResourceFormCanSubmit(
      edited,
      testRegistry,
      { projectId: "project-1" }
    )).toBe(true);

    const draft = ontologyAuxiliaryResourceDraftFromForm(edited, { projectId: "project-1" });
    const draftLink = (draft.payload.links as Array<Record<string, unknown>>)[0];
    expect(draftLink).toMatchObject({
      id: "supplier-deliveries",
      description: "Updated metadata only",
      from: "Asset",
      to: "WorkOrder",
      cardinality: "one_to_many",
      dataSources: ["deliveries-runtime"],
      resolverTools: ["deliveries.resolve"]
    });
    expect(draftLink).not.toHaveProperty("joinMethod");
    expect(draftLink).not.toHaveProperty("datasetJoin");
    expect(draftLink).not.toHaveProperty("backingObject");
  });

  it("preserves legacy arbitrary-property links without offering them as a new join method", () => {
    const existing: LinkType = {
      id: "asset-status-work-order",
      label: "Asset status work order",
      description: "Legacy relationship",
      from: "Asset",
      to: "WorkOrder",
      joinMethod: "property",
      cardinality: "one_to_many",
      sourceProperty: "status",
      targetProperty: "status",
      dataSources: [],
      resolverTools: [],
      implemented: true
    };
    const testRegistry = registry();
    const form = createOntologyAuxiliaryResourceForm({
      kind: "linkType",
      registry: testRegistry,
      resource: existing
    });

    expect(form.joinMethod).toBe("registry_native");
    expect(form.preservedLink).toBe(existing);
    expect(ontologyLinkCreationStepCanContinue(form, "relationship", testRegistry)).toBe(true);
    expect(ontologyLinkCreationStepCanContinue(form, "resources", testRegistry)).toBe(true);

    const draft = ontologyAuxiliaryResourceDraftFromForm(form, { projectId: "project-1" });
    expect((draft.payload.links as LinkType[])[0]).toMatchObject({
      joinMethod: "property",
      sourceProperty: "status",
      targetProperty: "status"
    });
  });

  it("preserves the governed unresolved-target policy when editing foreign-key link metadata", () => {
    const existing: LinkType = {
      id: "asset-work-order",
      label: "Asset work order",
      description: "Asset to work order relationship",
      from: "Asset",
      to: "WorkOrder",
      joinMethod: "foreign_key",
      cardinality: "many_to_one",
      sourceProperty: "work_order_id",
      targetProperty: "id",
      unresolvedTargetPolicy: "reject",
      dataSources: [],
      resolverTools: [],
      implemented: true
    };
    const form = createOntologyAuxiliaryResourceForm({
      kind: "linkType",
      registry: registry(),
      resource: existing
    });

    const draft = ontologyAuxiliaryResourceDraftFromForm({
      ...form,
      fromSidePluralDisplayName: "Assets"
    }, { projectId: "project-1" });
    const draftLink = (draft.payload.links as Array<Record<string, unknown>>)[0];

    expect(draftLink).toMatchObject({
      id: "asset-work-order",
      joinMethod: "foreign_key",
      sourceProperty: "work_order_id",
      targetProperty: "id",
      unresolvedTargetPolicy: "reject",
      fromSide: {
        pluralDisplayName: "Assets"
      }
    });
  });

  it("detects supported create selections and categories", () => {
    expect(ontologyAuxiliaryResourceCreateKindFromSelection({
      type: "ontologyCreateRequest",
      id: "sharedProperty",
      payload: { kind: "sharedProperty" }
    })).toBe("sharedProperty");
    expect(ontologyAuxiliaryResourceCreateKindFromSelection({
      type: "ontologyCreateRequest",
      id: "linkType",
      payload: { kind: "linkType" }
    })).toBe("linkType");
    expect(ontologyAuxiliaryResourceCreateKindFromSelection({
      type: "ontologyCreateRequest",
      id: "group",
      payload: { kind: "group" }
    })).toBe("group");
    expect(ontologyAuxiliaryResourceCreateKindFromSelection({
      type: "ontologyCreateRequest",
      id: "interface",
      payload: { kind: "interface" }
    })).toBe("interface");
    expect(ontologyAuxiliaryResourceCreateKindFromSelection({
      type: "ontologyCreateRequest",
      id: "ontologyCode",
      payload: { kind: "ontologyCode" }
    })).toBe("ontologyCode");
    expect(ontologyAuxiliaryResourceKindFromCategory("sharedProperties")).toBe("sharedProperty");
    expect(ontologyAuxiliaryResourceKindFromCategory("linkTypes")).toBe("linkType");
    expect(ontologyAuxiliaryResourceKindFromCategory("groups")).toBe("group");
    expect(ontologyAuxiliaryResourceKindFromCategory("interfaces")).toBe("interface");
    expect(ontologyAuxiliaryResourceKindFromCategory("valueTypes")).toBe("valueType");
    expect(ontologyAuxiliaryResourceKindFromCategory("ontologyCode")).toBe("ontologyCode");
  });

  it("deduplicates link endpoints and unions pending overlay properties within the active project", () => {
    const value = registry();
    value.objectTypes.push({
      ...value.objectTypes[0],
      properties: [
        ...value.objectTypes[0].properties,
        { id: "vesselTypeCode", label: "Vessel type code", type: "string", required: false }
      ],
      projectBinding: {
        projectId: "project-1",
        resourceId: "pipeline-overlay"
      }
    }, {
      ...value.objectTypes[0],
      properties: [{ id: "foreignOnly", label: "Foreign only", type: "string", required: false }],
      projectBinding: {
        projectId: "project-2",
        resourceId: "other-project"
      }
    });

    expect(ontologyLinkObjectTypeOptions(value, { projectId: "project-1" })
      .filter((option) => option.value === "Asset")).toHaveLength(1);
    expect(ontologyLinkPropertyOptions(value, "Asset", { projectId: "project-1" })
      .map((option) => option.value)).toEqual(["", "status", "vesselTypeCode"]);
  });
});

function registry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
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
      id: "Asset",
      label: "Asset",
      description: "Asset object",
      category: "operations",
      primaryKey: "asset_id",
      displayField: "asset_id",
      dataSources: [],
      properties: [{
        id: "status",
        label: "Status",
        type: "enum",
        required: true
      }],
      tools: []
    }, {
      id: "WorkOrder",
      label: "Work order",
      description: "Work order object",
      category: "operations",
      primaryKey: "work_order_id",
      displayField: "work_order_id",
      dataSources: [],
      properties: [],
      tools: []
    }],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "config/ontology",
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
      graphDatabase: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}
