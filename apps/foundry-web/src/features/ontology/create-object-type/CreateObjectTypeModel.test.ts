import type { OntologyObjectTypeCreationPreviewResponse } from "#shared/ontology";
import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { DataSource, OntologySourceMapping } from "../../../shared/types";
import { formatActionObjectName, pluralizeObjectName } from "../../../shared/ontology-model";
import { createObjectTypeInitialStateFromSelection } from "../../../shared/create-object-type-model";
import {
  buildBackingDatasetSaveDraftUpdate,
  buildCreationPreviewRequest,
  buildCreateObjectTypeDatasourceOptions,
  buildSubmitterScopeOptions,
  buildStepIssues,
  buildStepValidity,
  createObjectTypeStepClassName,
  createObjectTypeStepTitleKey,
  createValueFromPreview,
  createObjectTypePropertiesFromSourceFields,
  datasourceSchemaForObjectType,
  defaultCreateObjectTypePropertiesForName,
  defaultObjectTypeIconColor,
  deriveBackingDatasetSaveUpdate,
  deriveNamePreviewStateUpdate,
  formatCreateObjectTypePropertyType,
  formatGeneratedActionPropertySummary,
  maxCreateObjectTypeStepIndex,
  normalizeObjectTypeIconColor,
  isUnsupportedObjectTypeBackingFieldType,
  objectTypeIconOptions,
  selectSubmitterScopeOption,
  selectedCreateObjectTypeDatasourceLabel,
  slugifyObjectTypeId,
  slugifyPropertyId,
  steps
} from "./CreateObjectTypeModel";

const i18n = createI18n("en-US");

describe("CreateObjectTypeModel", () => {
  it("normalizes object type and property identifiers", () => {
    expect(slugifyObjectTypeId("Change Request")).toBe("ChangeRequest");
    expect(slugifyObjectTypeId(" part-number ")).toBe("PartNumber");
    expect(slugifyObjectTypeId("")).toBe("NewObjectType");
    expect(slugifyPropertyId("Part Number")).toBe("Part_Number");
    expect(slugifyPropertyId("")).toBe("property");
    expect(formatCreateObjectTypePropertyType("datetime")).toBe("Datetime");
    expect(formatCreateObjectTypePropertyType(undefined)).toBe("");
    expect(formatGeneratedActionPropertySummary(["Aircraft id", "Owner id", "Date", "Display name"], i18n))
      .toBe("Aircraft id, Owner id, Date, and 1 more property");
    expect(normalizeObjectTypeIconColor("#D45087")).toBe("#d45087");
    expect(normalizeObjectTypeIconColor("blue")).toBe(defaultObjectTypeIconColor);
    expect(pluralizeObjectName("Agent Memory")).toBe("Agent Memories");
    expect(pluralizeObjectName("STRAITREP 扇区")).toBe("STRAITREP 扇区");
    expect(pluralizeObjectName("港口")).toBe("港口");
    expect(pluralizeObjectName("Port 2")).toBe("Port 2");
    expect(pluralizeObjectName("Access")).toBe("Accesses");
    expect(formatActionObjectName("Windchill Part")).toBe("Windchill Part");
    expect(objectTypeIconOptions).toContain("learning");
    expect(defaultCreateObjectTypePropertiesForName("Agent Memory")).toEqual([
      { id: "Memory ID", label: "Memory ID", required: true, sourceField: "primary-key", type: "string" }
    ]);
  });

  it("builds step validity from wizard state", () => {
    expect(buildStepValidity({
      backingMode: "generated",
      generatedActionKinds: ["create"],
      hasBackingDataset: true,
      hasDuplicatePropertyIds: false,
      hasPrimaryKeyProperty: true,
      hasSelectedDatasource: false,
      hasTitleProperty: true,
      hasSaveLocation: true,
      id: "Part",
      name: "Part",
      pluralName: "Parts"
    })).toEqual([true, true, true, true, true]);

    expect(buildStepValidity({
      backingMode: "existing",
      generatedActionKinds: [],
      hasBackingDataset: true,
      hasDuplicatePropertyIds: true,
      hasPrimaryKeyProperty: true,
      hasSelectedDatasource: false,
      hasTitleProperty: false,
      hasSaveLocation: false,
      id: "",
      name: "",
      pluralName: ""
    })).toEqual([false, false, false, true, false]);
    expect(maxCreateObjectTypeStepIndex).toBe(steps.length - 1);
  });

  it("reports validation issues for the active step", () => {
    expect(buildStepIssues({
      activeStep: 0,
      backingMode: "existing",
      generatedActionKinds: ["create"],
      hasBackingDataset: true,
      hasDuplicatePropertyIds: false,
      hasPrimaryKeyProperty: true,
      hasSelectedDatasource: false,
      hasTitleProperty: true,
      hasSaveLocation: true,
      i18n,
      id: "Part",
      name: "Part",
      pluralName: "Parts",
      propertyCount: 1
    })).toEqual(["Select an existing datasource."]);

    expect(buildStepIssues({
      activeStep: 2,
      backingMode: "generated",
      generatedActionKinds: ["create"],
      hasBackingDataset: true,
      hasDuplicatePropertyIds: true,
      hasPrimaryKeyProperty: false,
      hasSelectedDatasource: true,
      hasTitleProperty: false,
      hasSaveLocation: true,
      i18n,
      id: "Part",
      name: "Part",
      pluralName: "Parts",
      propertyCount: 0
    })).toEqual([
      "Add at least one property.",
      "Choose a primary key property.",
      "Choose a title property.",
      "Property API names must be unique."
    ]);

    expect(buildStepIssues({
      activeStep: 3,
      backingMode: "existing",
      generatedActionKinds: [],
      hasBackingDataset: true,
      hasDuplicatePropertyIds: false,
      hasPrimaryKeyProperty: true,
      hasSelectedDatasource: true,
      hasTitleProperty: true,
      hasSaveLocation: true,
      i18n,
      id: "QueueSnapshot",
      name: "Queue snapshot",
      pluralName: "Queue snapshots",
      propertyCount: 2
    })).toEqual([]);
  });

  it("derives step display metadata for the dialog shell", () => {
    expect(createObjectTypeStepTitleKey(-1)).toBe("objectWizard.datasourceTitle");
    expect(createObjectTypeStepTitleKey(1)).toBe("objectWizard.metadataTitle");
    expect(createObjectTypeStepTitleKey(99)).toBe("objectWizard.saveLocationTitle");
    expect(createObjectTypeStepClassName({
      activeStep: 2,
      canNavigate: true,
      index: 1,
      valid: true
    })).toBe("object-wizard-step complete");
    expect(createObjectTypeStepClassName({
      activeStep: 2,
      canNavigate: false,
      index: 3,
      valid: false
    })).toBe("object-wizard-step blocked");
    expect(createObjectTypeStepClassName({
      activeStep: 2,
      canNavigate: true,
      index: 2,
      valid: false
    })).toBe("object-wizard-step active needs-attention");
  });

  it("builds datasource options for the datasource step without view-level foundry dependencies", () => {
    const options = buildCreateObjectTypeDatasourceOptions([
      datasource("source.parts", "Windchill parts"),
      datasource("source.documents")
    ], i18n);

    expect(options).toEqual([
      {
        columnCount: 0,
        description: undefined,
        id: "source.documents",
        kind: "windchill",
        label: "source.documents",
        projectId: undefined,
        resourceName: undefined,
        schemaStatus: "unavailable",
        status: "ready",
        unsupportedFieldCount: 0
      },
      {
        columnCount: 0,
        description: undefined,
        id: "source.parts",
        kind: "windchill",
        label: "Windchill parts",
        projectId: undefined,
        resourceName: undefined,
        schemaStatus: "unavailable",
        status: "ready",
        unsupportedFieldCount: 0
      }
    ]);
    expect(selectedCreateObjectTypeDatasourceLabel(options, "source.parts", i18n)).toBe("Windchill parts");
    expect(selectedCreateObjectTypeDatasourceLabel(options, "missing", i18n)).toBe("No datasource selected");
  });

  it("maps live datasource fields to properties and rejects MapType or StructType columns", () => {
    const mapping = sourceMapping([
      { sourceField: "asset_id", sourceType: "VARCHAR", nullable: false },
      { sourceField: "weight", sourceType: "DOUBLE", nullable: true },
      { sourceField: "attributes", sourceType: "MapType<string,string>", nullable: true }
    ]);
    const schema = datasourceSchemaForObjectType([mapping], "source.parts");

    expect(schema.unsupportedFields.map((field) => field.sourceField)).toEqual(["attributes"]);
    expect(createObjectTypePropertiesFromSourceFields(schema.fields.slice(0, 2))).toEqual([
      { id: "asset_id", label: "asset_id", required: true, sourceField: "asset_id", type: "string" },
      { id: "weight", label: "weight", required: false, sourceField: "weight", type: "double" }
    ]);
    expect(isUnsupportedObjectTypeBackingFieldType("struct<name:string>")).toBe(true);
    expect(isUnsupportedObjectTypeBackingFieldType("array<string>")).toBe(false);
  });

  it("builds preview requests without leaking existing datasource state into generated mode", () => {
    const request = buildCreationPreviewRequest({
      backingDatasetLocation: "data",
      backingDatasetName: "parts",
      backingMode: "generated",
      datasourceId: "source.parts",
      description: "Part registry",
      developmentStatus: "experimental",
      displayVisibility: "normal",
      generatedActionKinds: ["create", "modify"],
      groupIds: ["maritime"],
      icon: "cube",
      iconColor: "#d45087",
      id: "Part",
      interfaceIds: ["platform-governed-resource"],
      name: "Part",
      permissionDatasetLocation: "data/parts",
      pluralName: "Parts",
      primaryKeyId: "part_number",
      properties: [{ id: "part_number", label: "Part Number", required: true, sourceField: "part_number", type: "string" }],
      submitterPrincipalId: "platform-org",
      submitterScope: "organization",
      titlePropertyId: "part_number"
    });

    expect(request.datasourceId).toBeUndefined();
    expect(request.backingMode).toBe("generated");
    expect(request.iconColor).toBe("#d45087");
    expect(request.developmentStatus).toBe("experimental");
    expect(request.displayVisibility).toBe("normal");
    expect(request.actionSubmission).toEqual({ scope: "organization", principalId: "platform-org" });
    expect(request.primaryKey).toBe("part_number");
  });

  it("derives name preview updates without overwriting fields the user touched", () => {
    const preview = creationPreview({
      backingDatasetName: "part_registry",
      id: "Part",
      name: "Part",
      permissionDatasetLocation: "data/part_registry",
      pluralName: "Parts"
    });

    expect(deriveNamePreviewStateUpdate(preview, {
      apiNameTouched: false,
      backingDatasetName: "platform_object_type",
      backingDatasetTouched: false,
      creationPreview: null,
      pluralNameTouched: false
    })).toEqual({
      backingDatasetName: "part_registry",
      id: "Part",
      permissionDatasetLocation: "data/part_registry",
      pluralName: "Parts"
    });

    expect(deriveNamePreviewStateUpdate(preview, {
      apiNameTouched: true,
      backingDatasetName: "custom_parts",
      backingDatasetTouched: true,
      creationPreview: null,
      pluralNameTouched: true
    })).toEqual({});
  });

  it("builds action submitters only from verified runtime principals", () => {
    const preview = creationPreview({
      id: "Part",
      name: "Part",
      pluralName: "Parts",
      submitterScopes: []
    });
    const options = buildSubmitterScopeOptions(preview, [
      { scope: "organization", principalId: "org-foundry", label: "Foundry" },
      { scope: "user", principalId: "user-ada", label: "Ada" },
      { scope: "group", principalId: "group-operators", label: "Operators" }
    ]);

    expect(options.map((option) => option.scope)).toEqual(["organization", "group", "user"]);
    expect(options[0]).toMatchObject({ icon: "office", principalId: "org-foundry" });
    expect(selectSubmitterScopeOption(options, "group")).toMatchObject({
      scope: "group",
      principalId: "group-operators",
      labelKey: "objectWizard.submitterGroup"
    });
    expect(buildSubmitterScopeOptions(preview)).toEqual([]);
    expect(selectSubmitterScopeOption([], "user")).toBeUndefined();
  });

  it("normalizes backing dataset save drafts and preview updates in one model path", () => {
    const draft = buildBackingDatasetSaveDraftUpdate({
      backingDatasetLocation: "",
      backingDatasetName: "Part Dataset",
      id: "Part",
      name: "Part"
    });

    expect(draft).toEqual({
      backingDatasetLocation: "data",
      backingDatasetName: "part_dataset",
      permissionDatasetLocation: "data/part_dataset"
    });

    expect(deriveBackingDatasetSaveUpdate(creationPreview({
      backingDatasetLocation: "ontology",
      backingDatasetName: "parts",
      id: "Part",
      name: "Part",
      permissionDatasetLocation: "ontology/parts",
      pluralName: "Parts"
    }), draft)).toEqual({
      backingDatasetLocation: "ontology",
      backingDatasetName: "parts",
      permissionDatasetLocation: "ontology/parts"
    });
  });

  it("maps preview responses to wizard create values", () => {
    const value = createValueFromPreview(creationPreview({
      backingMode: "existing",
      datasourceId: "source.parts",
      id: "Part",
      name: "Part",
      pluralName: "Parts"
    }));

    expect(value).toMatchObject({
      backingMode: "existing",
      datasourceId: "source.parts",
      id: "Part",
      actionIds: ["Part.create"]
    });
  });

  it("extracts object wizard initial state from a dataset create selection", () => {
    const initialState = createObjectTypeInitialStateFromSelection({
      type: "datasetObjectCreateRequest",
      id: "resource-1",
      payload: {
        kind: "objectType",
        title: "sales",
        datasource: datasource("dataset:project-1:resource-1", "sales"),
        properties: [
          { id: "order_id", label: "order_id", required: true, sourceField: "order_id", type: "string" },
          { id: "product_name", label: "product_name", required: false, sourceField: "product_name", type: "string" }
        ],
        generatedActionKinds: [],
        primaryKey: "order_id",
        titleProperty: "product_name"
      }
    });

    expect(initialState).toMatchObject({
      backingMode: "existing",
      datasourceId: "dataset:project-1:resource-1",
      id: "Sales",
      name: "sales",
      pluralName: "sales",
      generatedActionKinds: [],
      primaryKey: "order_id",
      titleProperty: "product_name"
    });
    expect(initialState?.properties?.map((property) => property.id)).toEqual(["order_id", "product_name"]);
  });

  it("derives singular object defaults from plural Windchill dataset titles", () => {
    const initialState = createObjectTypeInitialStateFromSelection({
      type: "datasetObjectCreateRequest",
      id: "windchill-parts",
      payload: {
        kind: "objectType",
        title: "Windchill Parts",
        datasource: datasource("dataset:project-demo-3149a44b:windchill_wrs_core_entityset_prodmgmt_parts", "Windchill Parts"),
        properties: [
          { id: "ID", label: "ID", required: true, sourceField: "ID", type: "string" },
          { id: "Name", label: "Name", required: false, sourceField: "Name", type: "string" }
        ],
        primaryKey: "ID",
        titleProperty: "Name"
      }
    });

    expect(initialState).toMatchObject({
      backingMode: "existing",
      datasourceId: "dataset:project-demo-3149a44b:windchill_wrs_core_entityset_prodmgmt_parts",
      id: "WindchillPart",
      name: "Windchill Part",
      pluralName: "Windchill Parts",
      primaryKey: "ID",
      titleProperty: "Name"
    });
  });
});

function datasource(id: string, label?: string): DataSource {
  return {
    id,
    label: label ?? "",
    kind: "windchill",
    status: "ready",
    description: "",
    evidence: []
  };
}

function sourceMapping(fields: OntologySourceMapping["fields"]): OntologySourceMapping {
  return {
    id: "mapping.parts",
    label: "Parts mapping",
    description: "",
    sourceId: "source.parts",
    artifactId: "artifact.parts",
    entityId: "parts",
    dataSourceId: "source.parts",
    fieldFingerprint: "parts-v1",
    status: "ready",
    fields,
    evidence: []
  };
}

function creationPreview({
  backingDatasetLocation = "data",
  backingDatasetName = "part_dataset",
  backingMode = "generated",
  datasourceId,
  id,
  name,
  permissionDatasetLocation = "data/part_dataset",
  pluralName,
  submitterScopes = [{ scope: "organization" as const, icon: "office", principalId: "platform-org" }]
}: {
  backingDatasetLocation?: string;
  backingDatasetName?: string;
  backingMode?: "generated" | "existing";
  datasourceId?: string;
  id: string;
  name: string;
  permissionDatasetLocation?: string;
  pluralName: string;
  submitterScopes?: OntologyObjectTypeCreationPreviewResponse["defaults"]["submitterScopes"];
}): OntologyObjectTypeCreationPreviewResponse {
  return {
    ok: true,
    kind: "ontology_object_type_creation_preview",
    generatedAt: "2026-05-24T00:00:00.000Z",
    defaults: {
      properties: [],
      backingDatasetName: "platform_object_type",
      backingDatasetLocation: "data",
      backingDatasetLocations: ["data"],
      developmentStatus: "experimental",
      displayVisibility: "normal",
      groupIds: [],
      interfaceIds: [],
      generatedActionKinds: ["create"],
      submitterScopes
    },
    normalized: {
      backingMode,
      datasourceId,
      backingDatasetName: backingMode === "generated" ? backingDatasetName : undefined,
      backingDatasetLocation: backingMode === "generated" ? backingDatasetLocation : undefined,
      permissionDatasetLocation: backingMode === "generated" ? permissionDatasetLocation : undefined,
      name,
      pluralName,
      icon: "cube",
      iconColor: defaultObjectTypeIconColor,
      developmentStatus: "experimental",
      displayVisibility: "normal",
      groupIds: [],
      id,
      description: "",
      properties: [{ id: "part_number", required: true, type: "string" }],
      primaryKey: "part_number",
      titleProperty: "part_number",
      interfaceIds: [],
      generatedActionKinds: ["create"],
      actionSubmission: { scope: "organization", principalId: "platform-org" },
      actionIds: [`${id}.create`]
    },
    generatedActions: [],
    provenance: {
      provider: "ontology_creation_policy",
      diagnostics: []
    }
  };
}
