import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { ActionType, AipControlSettingsResponse, DataSource, LinkType, ObjectType, ObjectTypeConfigForm, OntologySourceMapping, PlatformRuntimeResponse, QueryPattern } from "../../../shared/types";
import {
  automapObjectProperties,
  buildBackingDatasources,
  buildObjectDataTabModel,
  buildObjectOverviewModel,
  buildObjectActionRows,
  buildObjectLinkRows,
  buildObjectProperties,
  buildObjectSourceColumns,
  buildObjectSecurityControls,
  buildObjectUsageModel,
  mappedColumnCount,
  objectConfigReferenceValidation,
  objectPropertyDraftValidation,
  ontologyPropertyTypeAcceptsSourceType,
  objectValidationState
} from "./ObjectTypeDetailModel";
import { buildObjectDetailNavStats } from "../../../shared/ontology-object-detail-model";
import { objectPropertyIcon } from "./ObjectPropertyIcon";
import { vectorPropertySettingsModel } from "./VectorPropertySettings";

const i18n = createI18n("en-US");
const zhI18n = createI18n("zh-CN");

describe("ObjectTypeDetailModel", () => {
  it("keeps the data type visible for primary-key and required properties", () => {
    const { configuredProperties } = buildObjectProperties(partObjectType(), i18n);

    expect(configuredProperties.find((property) => property.id === "part_number")?.role)
      .toBe("string · Primary key");
    expect(configuredProperties.find((property) => property.id === "revision")?.role)
      .toBe("string");
  });

  it("validates config references against registry properties and draft derived signals", () => {
    const items = objectConfigReferenceValidation(partObjectType(), {
      ...defaultConfigForm(),
      primaryKey: "part_number",
      displayField: "risk_score",
      keyProperties: "part_number,\nunknown_property",
      derivedSignals: "risk_score\nquality_score"
    }, i18n);

    expect(items).toEqual([
      {
        severity: "error",
        message: "Key property \"unknown_property\" is not defined on this object type."
      }
    ]);
  });

  it("requires object type identity metadata before a config draft can be saved", () => {
    const items = objectConfigReferenceValidation(partObjectType(), {
      ...defaultConfigForm(),
      name: "  ",
      label: "\t"
    }, i18n);

    expect(items.map((item) => item.message)).toEqual([
      "Object name is required.",
      "Object display label is required."
    ]);
  });

  it("requires governed metadata when an object type is deprecated", () => {
    expect(objectConfigReferenceValidation(partObjectType(), {
      ...defaultConfigForm(),
      developmentStatus: "deprecated"
    }, i18n).map((item) => item.message)).toEqual([
      "A reason is required when an object type is deprecated.",
      "A valid deletion deadline is required when an object type is deprecated."
    ]);

    expect(objectConfigReferenceValidation(partObjectType(), {
      ...defaultConfigForm(),
      developmentStatus: "deprecated",
      deprecationReason: "Superseded by GovernedPart",
      deprecationDeadline: "2026-12-31T23:59:59.999Z",
      replacementObjectTypeId: "GovernedPart"
    }, i18n)).toEqual([]);
  });

  it("reports missing primary key and title property references", () => {
    const items = objectConfigReferenceValidation(partObjectType(), {
      ...defaultConfigForm(),
      primaryKey: "missing_pk",
      displayField: "",
      keyProperties: "owner"
    }, i18n);

    expect(items).toEqual([
      {
        severity: "error",
        message: "Primary key property \"missing_pk\" is not defined on this object type."
      },
      {
        severity: "error",
        message: "Title property is required."
      },
      {
        severity: "error",
        message: "Key property \"owner\" is not defined on this object type."
      }
    ]);
  });

  it("fails closed when a Panel Object View references missing or empty sections", () => {
    const items = objectConfigReferenceValidation(partObjectType(), {
      ...defaultConfigForm(),
      defaultSelectionPanel: "object_view",
      panelObjectView: {
        id: "part-panel",
        sections: [
          { id: "summary", propertyIds: ["missing"] },
          { id: "empty", propertyIds: [] }
        ]
      }
    }, i18n);

    expect(items).toEqual([
      {
        severity: "error",
        message: "Object View section \"summary\" references missing property \"missing\"."
      },
      {
        severity: "error",
        message: "Object View section \"empty\" requires at least one property."
      }
    ]);
  });

  it("blocks unsupported active-property changes and incomplete complex property drafts", () => {
    const original = {
      ...partObjectType(),
      developmentStatus: "active" as const,
      primaryKey: "part_number",
      properties: [
        { id: "part_number", apiName: "partNumber", label: "Part number", type: "string", required: true, developmentStatus: "active" as const },
        { id: "revision", label: "Revision", type: "string", required: false, developmentStatus: "active" as const }
      ]
    };
    const draft = {
      ...original,
      properties: [
        { ...original.properties[0], apiName: "renamedPartNumber" },
        { id: "attachments", label: "Attachments", type: "array", required: false, developmentStatus: "experimental" as const }
      ]
    };

    expect(objectPropertyDraftValidation(original, draft, {
      ...defaultConfigForm(),
      primaryKey: "attachments"
    }, i18n).map((item) => item.message)).toEqual([
      "Property \"attachments\" requires its type-specific configuration.",
      "Active property \"part_number\" cannot change its API name.",
      "Active property \"revision\" cannot be deleted.",
      "The primary key of an active object type cannot be changed."
    ]);
  });

  it("rejects duplicate property API names even when property ids differ", () => {
    const original = partObjectType();
    const draft = {
      ...original,
      properties: [
        { id: "part_number", apiName: "recordId", label: "Part number", type: "string", required: true },
        { id: "display_id", apiName: "recordId", label: "Display ID", type: "string", required: false }
      ]
    };

    expect(objectPropertyDraftValidation(original, draft, defaultConfigForm(), i18n)
      .map((item) => item.message))
      .toContain('Property API name "recordId" must be unique within the object type.');
  });

  it("rejects an explicitly blank property API name", () => {
    const original = partObjectType();
    const draft = {
      ...original,
      properties: [
        { id: "part_number", apiName: " ", label: "Part number", type: "string", required: true }
      ]
    };

    expect(objectPropertyDraftValidation(original, draft, defaultConfigForm(), i18n)
      .map((item) => item.message))
      .toContain("Property API name is required.");
  });

  it("validates physical source types using explicit compatible families", () => {
    expect(ontologyPropertyTypeAcceptsSourceType("string", "varchar")).toBe(true);
    expect(ontologyPropertyTypeAcceptsSourceType("long", "bigint")).toBe(true);
    expect(ontologyPropertyTypeAcceptsSourceType("decimal", "integer")).toBe(true);
    expect(ontologyPropertyTypeAcceptsSourceType("date", "timestamp")).toBe(false);
    expect(ontologyPropertyTypeAcceptsSourceType("boolean", "varchar")).toBe(false);
  });

  it("builds governed source-column choices and excludes ambiguous evidence from automapping", () => {
    const sourceColumns = buildObjectSourceColumns("WeatherObservation", [
      sourceMapping("mapping-current", [
        { sourceField: "observation_id", sourceType: "varchar", targetPropertyId: "observationId" },
        { sourceField: "wind_speed_knots", sourceType: "double" },
        { sourceField: "observed_at", sourceType: "timestamp" }
      ]),
      sourceMapping("mapping-conflict", [
        { sourceField: "wind_speed_knots", sourceType: "varchar" }
      ])
    ]);

    expect(sourceColumns).toEqual([
      expect.objectContaining({ sourceField: "observation_id", sourceType: "varchar", mappedPropertyId: "observationId", ambiguous: false }),
      expect.objectContaining({ sourceField: "observed_at", sourceType: "timestamp", ambiguous: false }),
      expect.objectContaining({ sourceField: "wind_speed_knots", ambiguous: true })
    ]);

    const { properties } = buildObjectProperties({
      ...partObjectType(),
      id: "WeatherObservation",
      properties: [
        { id: "observationId", apiName: "observationId", label: "Observation ID", type: "string", required: true, sourceField: "observation_id" },
        { id: "observedAt", apiName: "observedAt", label: "Observed at", type: "timestamp", required: true },
        { id: "windSpeedKnots", apiName: "windSpeedKnots", label: "Wind speed knots", type: "double", required: false }
      ]
    }, i18n);
    const result = automapObjectProperties(properties, sourceColumns);

    expect(result).toEqual({
      assignments: { observedAt: "observed_at" },
      mappedCount: 1,
      skippedCount: 1
    });
  });

  it("does not expose unbound columns from another backing datasource", () => {
    const matchingBacking = sourceMapping("matching-backing", [
      { sourceField: "wind_speed_knots", sourceType: "double" }
    ]);
    const unrelatedBacking = sourceMapping("unrelated-backing", [
      { sourceField: "secret_column", sourceType: "string" }
    ]);
    delete matchingBacking.targetObjectTypeId;
    delete unrelatedBacking.targetObjectTypeId;
    matchingBacking.dataSourceId = "weather-dataset";
    unrelatedBacking.dataSourceId = "other-dataset";

    expect(buildObjectSourceColumns(
      "WeatherObservation",
      [matchingBacking, unrelatedBacking],
      ["weather-dataset"]
    ).map((column) => column.sourceField)).toEqual(["wind_speed_knots"]);
  });

  it("rejects duplicate source-column assignments in an object type draft", () => {
    const original = partObjectType();
    const draft = {
      ...original,
      properties: [
        { id: "part_number", label: "Part number", type: "string", required: true, sourceField: "part_number" },
        { id: "part_alias", label: "Part alias", type: "string", required: false, sourceField: "part_number" }
      ]
    };

    expect(objectPropertyDraftValidation(original, draft, defaultConfigForm(), i18n)
      .map((item) => item.message))
      .toContain("Source column \"part_number\" cannot back more than one property.");
  });

  it("requires searchable for dependent render hints", () => {
    const original = partObjectType();
    const invalidDraft = {
      ...original,
      properties: original.properties?.map((property) => property.id === "revision"
        ? { ...property, renderHints: ["sortable" as const] }
        : property)
    };
    const validDraft = {
      ...invalidDraft,
      properties: invalidDraft.properties?.map((property) => property.id === "revision"
        ? { ...property, renderHints: ["searchable" as const, "sortable" as const] }
        : property)
    };

    expect(objectPropertyDraftValidation(original, invalidDraft, defaultConfigForm(), i18n)
      .map((item) => item.message))
      .toContain("Property \"revision\" must enable Searchable before using low cardinality, selectable, sortable, leading wildcard, or regex render hints.");
    expect(objectPropertyDraftValidation(original, validDraft, defaultConfigForm(), i18n)
      .map((item) => item.message))
      .not.toContain("Property \"revision\" must enable Searchable before using low cardinality, selectable, sortable, leading wildcard, or regex render hints.");
  });

  it("validates value formatting against the property base type", () => {
    const original = partObjectType();
    const invalidDraft = {
      ...original,
      properties: original.properties?.map((property) => property.id === "revision"
        ? {
            ...property,
            valueFormatting: {
              kind: "numeric" as const,
              style: "currency" as const,
              currencyCode: ""
            }
          }
        : property)
    };
    const validDraft = {
      ...original,
      properties: original.properties?.map((property) => property.id === "revision"
        ? { ...property, valueFormatting: { kind: "foundry_id" as const } }
        : property)
    };

    expect(objectPropertyDraftValidation(original, invalidDraft, defaultConfigForm(), i18n)
      .map((item) => item.message))
      .toContain("Property \"revision\" has invalid value formatting: numeric value formatting is not supported for string.");
    expect(objectPropertyDraftValidation(original, validDraft, defaultConfigForm(), i18n)
      .some((item) => item.message.includes("value formatting"))).toBe(false);
  });

  it("validates conditional formatting property references and colors", () => {
    const original = partObjectType();
    const invalidDraft = {
      ...original,
      properties: original.properties?.map((property) => property.id === "revision"
        ? {
            ...property,
            conditionalFormatting: [{
              id: "revision-format-1",
              kind: "standard" as const,
              propertyId: "missing",
              operator: "equals" as const,
              operand: { kind: "constant" as const, value: "A" },
              formatting: { color: "red" }
            }]
          }
        : property)
    };
    const validDraft = {
      ...original,
      properties: original.properties?.map((property) => property.id === "revision"
        ? {
            ...property,
            conditionalFormatting: [{
              id: "revision-format-1",
              kind: "standard" as const,
              propertyId: "revision",
              operator: "equals" as const,
              operand: { kind: "property" as const, propertyId: "part_number" },
              formatting: { color: "#137CBD", alignment: "right" as const }
            }]
          }
        : property)
    };

    const invalidMessages = objectPropertyDraftValidation(original, invalidDraft, defaultConfigForm(), i18n)
      .map((item) => item.message);
    expect(invalidMessages.some((message) => message.includes("references unknown property missing"))).toBe(true);
    expect(invalidMessages.some((message) => message.includes("has an invalid color"))).toBe(true);
    expect(objectPropertyDraftValidation(original, validDraft, defaultConfigForm(), i18n)
      .some((item) => item.message.includes("conditional formatting"))).toBe(false);
  });

  it("validates type class kind and name pairs", () => {
    const original = partObjectType();
    const invalidDraft = {
      ...original,
      properties: original.properties?.map((property) => property.id === "revision"
        ? {
            ...property,
            typeClasses: [
              { kind: "hubble", name: "" },
              { kind: "timeseries", name: "metric" },
              { kind: "timeseries", name: "metric" }
            ]
          }
        : property)
    };
    const messages = objectPropertyDraftValidation(original, invalidDraft, defaultConfigForm(), i18n)
      .map((item) => item.message);

    expect(messages.some((message) => message.includes("requires kind and name"))).toBe(true);
    expect(messages.some((message) => message.includes("timeseries:metric is duplicated"))).toBe(true);
  });

  it("adds derived signals after configured properties without treating them as title fields", () => {
    const { configuredProperties, properties } = buildObjectProperties({
      ...partObjectType(),
      displayField: "part_number",
      derivedSignals: ["risk_score"]
    }, i18n);

    expect(configuredProperties.map((property) => property.id)).toEqual(["part_number", "revision"]);
    expect(properties.map(({ derived, id, required, title }) => ({ derived, id, required, title }))).toEqual([
      { id: "part_number", required: true, title: true, derived: undefined },
      { id: "revision", required: false, title: false, derived: undefined },
      { id: "risk_score", required: false, title: false, derived: true }
    ]);
    expect(configuredProperties.map(({ id, isMapped, columnLabel, sourceKind }) => ({ id, isMapped, columnLabel, sourceKind }))).toEqual([
      { id: "part_number", isMapped: true, columnLabel: "part_number", sourceKind: "mapped" },
      { id: "revision", isMapped: true, columnLabel: "revision", sourceKind: "mapped" }
    ]);
    expect(properties.at(-1)).toMatchObject({
      id: "risk_score",
      isMapped: false,
      columnLabel: i18n.t("detail.editOnly"),
      sourceKind: "system"
    });
    expect(mappedColumnCount(configuredProperties)).toBe(2);
  });

  it("marks registry-only properties as edit-only instead of mapped columns", () => {
    const { configuredProperties } = buildObjectProperties({
      ...partObjectType(),
      properties: [
        { id: "part_number", label: "Part number", required: true, sourceField: "part_number", type: "string" },
        { id: "owner", label: "Owner", required: false, type: "string" }
      ]
    }, i18n);

    expect(configuredProperties.map(({ id, isMapped, columnLabel, sourceKind }) => ({ id, isMapped, columnLabel, sourceKind }))).toEqual([
      { id: "part_number", isMapped: true, columnLabel: "part_number", sourceKind: "mapped" },
      { id: "owner", isMapped: false, columnLabel: i18n.t("detail.editOnly"), sourceKind: "registry" }
    ]);
    expect(mappedColumnCount(configuredProperties)).toBe(1);
  });

  it("uses property type icons for object detail rows", () => {
    expect(objectPropertyIcon({ type: "vector", primary: false })).toBe("vector");
    expect(objectPropertyIcon({ type: "datetime", primary: false })).toBe("time");
    expect(objectPropertyIcon({ type: "string", primary: true })).toBe("key");
    expect(objectPropertyIcon({ type: "string", primary: false })).toBe("citation");
    expect(objectPropertyIcon({ type: "Derived signal", primary: false, derived: true })).toBe("series-derived");
  });

  it("builds vector property settings for embedding properties", () => {
    const settings = vectorPropertySettingsModel({ type: "vector" }, i18n, aipControlSettings());

    expect(settings).toMatchObject({
      similarityFunction: "Cosine Similarity",
      defaultModelId: "tourgpt-siglip2",
      dimensionIssue: "The dimension of the vector must be between 1 to 4096"
    });
    expect(settings?.modelOptions.map(({ id, model, provider, selected }) => ({ id, model, provider, selected }))).toEqual([
      { id: "tourgpt-siglip2", model: "google/siglip2-base-patch16-224", provider: "local", selected: true },
      { id: "backup-embedding", model: "backup-embedding-model", provider: "openai_compatible", selected: false }
    ]);
    const backupSelected = vectorPropertySettingsModel({ type: "vector" }, i18n, aipControlSettings(), "backup-embedding");
    expect(backupSelected?.modelOptions.find((option) => option.id === "backup-embedding")?.selected).toBe(true);
    expect(vectorPropertySettingsModel({ type: "vector" }, i18n, null)?.modelOptions).toEqual([]);
    expect(vectorPropertySettingsModel({ type: "string" }, i18n)).toBeNull();
  });

  it("builds overview display rows without leaving draft and fallback logic in the tab", () => {
    const objectType: ObjectType = {
      ...partObjectType(),
      description: "",
      localDraft: true,
      objectCountStatus: "ready",
      pluralName: undefined,
      sourceBlueprint: { manualEditsAllowed: false, writeMode: "append_only_governed" }
    };
    const { configuredProperties } = buildObjectProperties(objectType, i18n);
    const model = buildObjectOverviewModel({
      actionRows: [
        { id: "Part.create", title: "Create part", description: "Create a part", generated: true, toolboxes: [] },
        { id: "Part.archive", title: "Archive part", description: "Archive a part", approvalRequired: true, toolboxes: [] }
      ],
      backingDatasources: [],
      configuredProperties,
      displayName: "Part",
      generatedActionCount: 1,
      i18n,
      objectType,
      relatedLinks: [link("part-to-document", "Part", "Document")],
      runtime: runtimeWithPartCapability(),
      validationStatus: "warning"
    });

    expect(model.metaRows.find((row) => row.id === "pluralName")?.value).toBe("Parts");
    expect(model.metaRows.find((row) => row.id === "description")).toMatchObject({
      placeholder: true,
      value: i18n.t("detail.typeHere")
    });
    expect(model.identifierRows).toEqual([
      { id: "identifier", label: i18n.t("detail.identifier"), value: i18n.t("detail.setOnSave") },
      { id: "rid", label: "RID", value: i18n.t("detail.setOnSave") }
    ]);
    expect(model.statusRows.find((row) => row.id === "status")).toMatchObject({
      intentStatus: "warning",
      value: i18n.status("draft")
    });
    expect(model.statusRows.find((row) => row.id === "indexStatus")).toMatchObject({
      icon: "tick-circle",
      intentStatus: "success",
      value: i18n.t("ontology.objectIndex.ready")
    });
    expect(model.stats.map(({ id, value }) => ({ id, value }))).toEqual([
      { id: "properties", value: "2" },
      { id: "actions", value: "2" },
      { id: "data", value: "0" },
      { id: "links", value: "1" }
    ]);
    expect(model.actionReference).toEqual({
      generatedCount: "1",
      label: "References Part",
      totalCount: "2"
    });
    expect(model.businessCapabilities.map((capability) => capability.id)).toEqual(["part-quality"]);
    expect(model.linkRows.map((row) => ({ id: row.id, name: row.name }))).toEqual([
      { id: "part-to-document", name: "part-to-document" }
    ]);
    expect(model.statusRows.find((row) => row.id === "validation")).toMatchObject({
      intentStatus: "warning",
      value: i18n.status("warning")
    });
    expect(model.statusRows.find((row) => row.id === "edits")).toMatchObject({
      intentStatus: "warning",
      value: i18n.t("detail.disabled")
    });
  });

  it("builds data tab conflict and pipeline labels from backing datasources", () => {
    const model = buildObjectDataTabModel([
      {
        id: "source.parts",
        name: "Parts source",
        path: "windchill / source.parts",
        description: "Parts",
        coverageCount: 2,
        status: "ready",
        statusIntent: "success",
        sourceKind: "registered"
      }
    ], "Part", i18n, buildObjectProperties(partObjectType(), i18n).configuredProperties, {
      ...partObjectType(),
      runtime: {
        objectStorageStatus: "ready",
        schemaStatus: "ready",
        pipelineStages: [
          { id: "source", label: "Parts source", status: "ready" },
          { id: "indexing", label: "Indexing", status: "running", progressPercent: 42 }
        ]
      }
    });

    expect(model.conflictSourceName).toBe("Parts source");
    expect(model.conflictSourcePropertiesLabel).toBe("2 properties");
    expect(model.hasRealBackingDatasource).toBe(true);
    expect(model.livePipelineAvailable).toBe(true);
    expect(model.previewLabel).toBe("Schema sample preview");
    expect(model.previewMode).toBe("schema");
    expect(model.storageDataStatus).toBe("Ready");
    expect(model.storageDataStatusIntent).toBe("primary");
    expect(model.storageSchemaStatus).toBe("Ready");
    expect(model.pipelineNodes.map(({ id, label, status, progress }) => ({ id, label, status, progress }))).toEqual([
      { id: "source", label: "Parts source", status: "ready", progress: undefined },
      { id: "indexing", label: "Indexing", status: "running", progress: "42%" }
    ]);
    expect(model.previewColumns.map(({ id, label, type }) => ({ id, label, type }))).toEqual([
      { id: "part_number", label: "part_number", type: "string" },
      { id: "revision", label: "revision", type: "string" }
    ]);
    expect(model.previewRows).toEqual([]);
  });

  it("projects governed object records into the data tab preview", () => {
    const objectType = partObjectType();
    const model = buildObjectDataTabModel(
      [{
        id: "source.parts",
        name: "Parts source",
        path: "windchill / source.parts",
        description: "Parts",
        coverageCount: 2,
        status: "ready",
        statusIntent: "success",
        sourceKind: "registered"
      }],
      "Part",
      i18n,
      buildObjectProperties(objectType, i18n).configuredProperties,
      objectType,
      [{
        objectTypeId: objectType.id,
        objectId: "part-001",
        properties: {
          part_number: "P-001",
          revision: 7
        }
      }]
    );

    expect(model.previewMode).toBe("records");
    expect(model.previewLabel).toBe("Object preview");
    expect(model.previewDescription).toBe("Preview shows object records loaded from the current project.");
    expect(model.previewRows).toEqual([{
      id: `${objectType.id}:part-001`,
      values: {
        part_number: "P-001",
        revision: "7"
      }
    }]);
  });

  it("marks generated backing datasource rows as schema samples without a live pipeline", () => {
    const generatedSources = buildBackingDatasources(partObjectType(), [], i18n);
    const model = buildObjectDataTabModel(generatedSources, "Part", i18n, buildObjectProperties(partObjectType(), i18n).configuredProperties);

    expect(generatedSources[0]).toMatchObject({
      id: "generated:data/part",
      status: "Schema only",
      statusIntent: "warning",
      sourceKind: "generated"
    });
    expect(model.hasRealBackingDatasource).toBe(false);
    expect(model.livePipelineAvailable).toBe(false);
    expect(model.pipelineNodes).toEqual([]);
    expect(model.previewRows).toEqual([]);
    expect(model.previewDescription).toBe("Schema only. Connect a Project Files dataset to preview real records.");
    expect(model.previewMode).toBe("schema");
    expect(model.storageDataStatus).toBe("Unknown");
    expect(model.storageDataStatusIntent).toBe("warning");
    expect(model.storageSchemaStatus).toBe("Unknown");
  });

  it("localizes backing datasource status labels for non-English locales", () => {
    const source = {
      id: "registered-vessel-source",
      label: "Registered vessel source",
      kind: "registry",
      status: "ready",
      description: "Registry source that covers Vessel",
      evidence: [],
      coverage: ["Vessel"]
    } as DataSource;

    expect(buildBackingDatasources(partObjectType(), [source], zhI18n)[0]).toMatchObject({
      status: zhI18n.status("ready"),
      statusIntent: "success"
    });
  });

  it("formats project file dataset backing datasource references", () => {
    const sources = buildBackingDatasources({
      ...partObjectType(),
      projectBinding: {
        projectId: "demo-manufacturing-ops",
        resourceId: "demo-manufacturing-ops-upload-files-dcb38ef6",
        resourceType: "upload-files",
        resourceName: "sales"
      },
      dataSources: ["dataset:demo-manufacturing-ops:demo-manufacturing-ops-upload-files-dcb38ef6"]
    }, [], i18n);

    expect(sources).toEqual([
      {
        id: "dataset:demo-manufacturing-ops:demo-manufacturing-ops-upload-files-dcb38ef6",
        name: "sales",
        path: "/demo-manufacturing-ops/demo-manufacturing-ops-upload-files-dcb38ef6",
        description: "Project Files dataset used as the backing datasource.",
        coverageCount: 2,
        status: "Ready",
        statusIntent: "success",
        sourceKind: "project-dataset"
      }
    ]);
  });

  it("formats related uploaded-dataset sources with project resource names", () => {
    const source: DataSource = {
      id: "dataset:demo-manufacturing-ops:demo-manufacturing-ops-upload-files-dcb38ef6",
      label: "Project file dataset demo-manufacturing-ops-upload-files-dcb38ef6",
      kind: "uploaded-dataset",
      status: "ready",
      description: "Uploaded project file dataset",
      evidence: ["Foundry project Files"],
      coverage: ["order_id", "order_date", "country"]
    };
    const sources = buildBackingDatasources({
      ...partObjectType(),
      projectBinding: {
        projectId: "demo-manufacturing-ops",
        resourceId: "demo-manufacturing-ops-upload-files-dcb38ef6",
        resourceType: "upload-files",
        resourceName: "sales"
      },
      dataSources: [source.id]
    }, [source], i18n);

    expect(sources[0]).toMatchObject({
      name: "sales",
      path: "/demo-manufacturing-ops/demo-manufacturing-ops-upload-files-dcb38ef6",
      description: "Project Files dataset used as the backing datasource.",
      coverageCount: 2,
      sourceKind: "project-dataset"
    });
  });

  it("keeps direct pipeline bindings visible when registry coverage sources also exist", () => {
    const registrySource: DataSource = {
      id: "registered-vessel-source",
      label: "Registered vessel source",
      kind: "registry",
      status: "ready",
      description: "Registry source that covers Vessel",
      evidence: [],
      coverage: ["Vessel"]
    };
    const pipelineDatasourceId = "dataset:project-1:project-1-data-pipeline-particulars";
    const sources = buildBackingDatasources({
      ...partObjectType(),
      id: "Vessel",
      dataSources: [registrySource.id, pipelineDatasourceId],
      projectBinding: {
        projectId: "project-1",
        resourceId: "ontology-resource",
        resourceType: "ontology"
      }
    }, [registrySource], i18n);

    expect(sources.map((source) => source.id)).toEqual([registrySource.id, pipelineDatasourceId]);
    expect(sources[1]).toMatchObject({
      path: "/project-1/project-1-data-pipeline-particulars",
      sourceKind: "project-dataset",
      status: "Ready"
    });
  });

  it("does not treat unscoped uploaded-dataset sources as project file backing datasets", () => {
    const source: DataSource = {
      id: "uploaded-sales",
      label: "Uploaded Sales",
      kind: "uploaded-dataset",
      status: "ready",
      description: "Uploaded dataset without project resource scope",
      evidence: []
    };
    const sources = buildBackingDatasources({
      ...partObjectType(),
      dataSources: [source.id]
    }, [source], i18n);

    expect(sources[0]).toMatchObject({
      id: "uploaded-sales",
      name: "Uploaded Sales",
      path: "uploaded-dataset / uploaded-sales",
      description: "Uploaded dataset without project resource scope",
      sourceKind: "registered"
    });
  });

  it("builds link rows and usage stats from related resources", () => {
    const objectType = partObjectType();
    const relatedLinks = [
      link("part-to-document", "Part", "Document"),
      link("supplier-to-part", "Supplier", "Part"),
      link("part-to-part", "Part", "Part")
    ];
    const linkRows = buildObjectLinkRows(objectType, relatedLinks, i18n);

    expect(linkRows.map(({ direction, directionLabel, id }) => ({ direction, directionLabel, id }))).toEqual([
      { id: "part-to-document", direction: "outgoing", directionLabel: "Outgoing" },
      { id: "supplier-to-part", direction: "incoming", directionLabel: "Incoming" },
      { id: "part-to-part", direction: "self", directionLabel: "Outgoing" }
    ]);
    expect(linkRows.map(({ status }) => status)).toEqual(["Ready", "Ready", "Ready"]);

    const developmentStatusRow = buildObjectLinkRows(objectType, [{
      ...relatedLinks[0]!,
      implemented: false,
      developmentStatus: "active"
    }], i18n)[0];
    expect(developmentStatusRow?.status).toBe("Active");

    const usage = buildObjectUsageModel({
      actionRows: [
        { id: "Part.create", title: "Create part", description: "Create", toolboxes: [] },
        { id: "Part.archive", title: "Archive part", description: "Archive", toolboxes: [] }
      ],
      i18n,
      objectType,
      relatedLinks,
      relatedPatterns: [queryPattern("part-impact", ["Part", "Document"])]
    });

    expect(usage.stats.map(({ id, value }) => ({ id, value }))).toEqual([
      { id: "dependents", value: "6" },
      { id: "outboundLinks", value: "2" },
      { id: "queryPatterns", value: "1" },
      { id: "actionCoverage", value: "2" }
    ]);
    expect(usage.patternRows).toMatchObject([
      { id: "part-impact", name: "Part impact", description: "Impact analysis", traverses: ["Part", "Document"] }
    ]);
  });

  it("builds security controls only from published security metadata", () => {
    const controls = buildObjectSecurityControls({
      ...partObjectType(),
      security: {
        inheritance: "datasource",
        objectPolicies: [{ id: "part-view", label: "Part view", status: "ready" }],
        propertyPolicies: [{ id: "part-sensitive", label: "Part sensitive", status: "partial", propertyIds: ["owner"] }],
        canTestPolicies: true,
        evaluatedAt: "2026-07-25T12:00:00.000Z"
      }
    }, i18n);

    expect(controls.map(({ id, status, value }) => ({ id, status, value }))).toEqual([
      { id: "accessRequirements", status: "ready", value: "Inherited from backing datasources" },
      { id: "objectPolicies", status: "ready", value: "1" },
      { id: "propertyPolicies", status: "partial", value: "1" },
      { id: "policyEvaluation", status: "ready", value: "2026-07-25T12:00:00.000Z" }
    ]);

    expect(buildObjectSecurityControls(partObjectType(), i18n).find((control) => control.id === "accessRequirements")).toMatchObject({
      status: "unknown",
      value: "Unknown"
    });
  });

  it("counts generated actions once and falls back to object datasource references", () => {
    const objectType: ObjectType = {
      ...partObjectType(),
      dataSources: ["source.parts"],
      generatedActionKinds: ["create", "delete"],
      sampleIds: ["sample-only"],
      objectCount: 2,
      objectCountStatus: "ready"
    };

    const stats = buildObjectDetailNavStats({
      objectType,
      links: [
        link("part-to-document", "Part", "Document"),
        link("supplier-to-site", "Supplier", "Site")
      ],
      actionTypes: [
        action("Part.create", "Part"),
        action("Part.archive", "Part"),
        action("Supplier.create", "Supplier")
      ],
      dataSources: []
    });

    expect(stats).toEqual({
      properties: 2,
      links: 1,
      actions: 3,
      dataSources: 1,
      objectCount: 2,
      objectCountStatus: "ready"
    });
  });

  it("attaches generated action payloads for object detail navigation", () => {
    const objectType: ObjectType = {
      ...partObjectType(),
      id: "AgentMemory",
      label: "Agent Memory",
      displayField: "memory_title",
      generatedActionKinds: ["create"],
      properties: [
        { id: "memory_text", label: "Memory Text", type: "string", required: false },
        { id: "embedding", label: "Embedding", type: "vector", required: false },
        { id: "memory_title", label: "Memory Title", type: "string", required: false }
      ]
    };
    const { properties } = buildObjectProperties(objectType, i18n);
    const [createAction] = buildObjectActionRows(objectType, properties, [], i18n);

    expect(createAction).toMatchObject({
      id: "AgentMemory.create",
      generated: true,
      payload: {
        id: "AgentMemory.create",
        actionKind: "create",
        requiredContext: ["AgentMemory"],
        effects: [{ id: "AgentMemory.create.effect", kind: "create", target: "AgentMemory" }]
      }
    });
    expect(createAction?.payload?.parameters?.map(({ id, type }) => ({ id, type }))).toEqual([
      { id: "memory_text", type: "string" },
      { id: "embedding", type: "array" },
      { id: "memory_title", type: "string" }
    ]);
  });

  it("derives validation status from object validation errors and warnings", () => {
    expect(objectValidationState({
      ...partObjectType(),
      validation: {
        ok: false,
        checkedAt: "2026-05-24T00:00:00.000Z",
        errors: ["Primary key is missing."],
        warnings: ["Display field is optional."]
      }
    })).toEqual({
      validationItems: [
        { severity: "error", message: "Primary key is missing." },
        { severity: "warning", message: "Display field is optional." }
      ],
      validationStatus: "error"
    });
  });

  it("projects workspace promotion issues onto the current object type", () => {
    const currentIssue = "Object type Part is missing displayField.";
    const unrelatedIssue = "Link vessel-owner must define metadata for both bidirectional sides.";
    expect(objectValidationState({
      ...partObjectType(),
      validation: {
        ok: true,
        checkedAt: "2026-05-24T00:00:00.000Z",
        errors: [],
        warnings: ["object type is not mapped to tools yet", currentIssue, unrelatedIssue],
        promotion: {
          issues: [
            { severity: "warning", field: "objectTypes", value: "Part", message: currentIssue },
            { severity: "warning", field: "links", value: "vessel-owner", message: unrelatedIssue }
          ]
        } as never
      }
    })).toEqual({
      validationItems: [
        { severity: "warning", message: "object type is not mapped to tools yet" },
        { severity: "warning", message: currentIssue }
      ],
      validationStatus: "warning"
    });
  });

  it("uses the current registry validation for published object types without draft validation", () => {
    expect(objectValidationState(partObjectType(), {
      ok: true,
      checkedAt: "2026-07-31T00:00:00.000Z",
      errors: [],
      warnings: ["Link vessel-owner requires a plural display name."],
      promotion: {
        issues: [
          {
            severity: "warning",
            field: "links",
            value: "vessel-owner",
            message: "Link vessel-owner requires a plural display name."
          }
        ]
      } as never
    })).toEqual({
      validationItems: [],
      validationStatus: "validated"
    });
  });

  it("keeps published object validation unknown when a failed registry check cannot be attributed", () => {
    expect(objectValidationState(partObjectType(), {
      ok: false,
      checkedAt: "2026-07-31T00:00:00.000Z",
      errors: ["Ontology configuration could not be promoted."],
      warnings: []
    })).toEqual({
      validationItems: [],
      validationStatus: "unknown"
    });
  });

  it("projects matching registry validation issues onto published object types", () => {
    const message = "Object type Part is missing displayField.";
    expect(objectValidationState(partObjectType(), {
      ok: false,
      checkedAt: "2026-07-31T00:00:00.000Z",
      errors: [message],
      warnings: [],
      promotion: {
        issues: [
          {
            severity: "error",
            field: "objectTypes",
            value: "Part",
            message
          }
        ]
      } as never
    })).toEqual({
      validationItems: [{ severity: "error", message }],
      validationStatus: "error"
    });
  });
});

function aipControlSettings(): AipControlSettingsResponse {
  const updatedAt = "2026-06-21T00:00:00.000Z";
  return {
    ok: true,
    kind: "aip_control_settings",
    generatedAt: updatedAt,
    settings: {
      version: 1,
      aipEnabled: true,
      palantirModelAccess: { mode: "everyone", groupIds: [] },
      registeredModelAccess: { mode: "everyone", groupIds: [] },
      allowExperimentalModels: false,
      geoRestriction: "US",
      defaultChatModelId: "deepseek-v4-pro",
      defaultEmbeddingModelId: "tourgpt-siglip2",
      defaultSpeechModelId: "",
      providerConnections: [
        {
          id: "deepseek",
          kind: "chat",
          provider: "deepseek",
          displayName: "DeepSeek",
          status: "enabled",
          apiBase: "https://api.deepseek.com",
          updatedAt
        },
        {
          id: "local",
          kind: "embedding",
          provider: "local",
          displayName: "Local runtime",
          status: "enabled",
          apiBase: "http://203.0.113.10:8200",
          updatedAt
        }
      ],
      registeredModels: [
        {
          id: "tourgpt-siglip2",
          kind: "embedding",
          displayName: "TourGPT SigLIP2",
          provider: "local",
          model: "google/siglip2-base-patch16-224",
          status: "enabled",
          apiBase: "http://203.0.113.10:8200",
          apiPath: "/v1/embeddings/text",
          requestFormat: "input_only",
          capabilities: ["embeddings"],
          contextWindow: 768,
          updatedAt
        },
        {
          id: "backup-embedding",
          kind: "embedding",
          displayName: "Backup Embedding",
          provider: "openai_compatible",
          model: "backup-embedding-model",
          status: "disabled",
          apiBase: "https://models.example.test",
          apiPath: "/embeddings",
          requestFormat: "openai",
          capabilities: ["embeddings"],
          updatedAt
        },
        {
          id: "deepseek-v4-pro",
          kind: "chat",
          displayName: "DeepSeek V4 Pro",
          provider: "deepseek",
          model: "deepseek-v4-pro",
          status: "enabled",
          capabilities: ["chat"],
          updatedAt
        }
      ],
      updatedAt
    },
    effective: {
      chatModelOptions: ["deepseek-v4-pro"],
      embeddingModelOptions: ["tourgpt-siglip2"],
      defaultChatModel: "deepseek-v4-pro",
      defaultEmbeddingModel: "tourgpt-siglip2",
      speechModelOptions: [],
      defaultSpeechModel: null,
      providerConnectionCount: 2,
      configuredProviderConnectionCount: 0,
      registeredModelCount: 3,
      enabledModelCount: 2,
      enabledChatModelCount: 1,
      enabledEmbeddingModelCount: 1,
      enabledSpeechModelCount: 0,
      registeredModelAccess: { mode: "everyone", groupIds: [] }
    }
  };
}

function partObjectType(): ObjectType {
  return {
    id: "Part",
    label: "Part",
    name: "Part",
    pluralName: "Parts",
    description: "Part registry",
    category: "engineering",
    primaryKey: "part_number",
    displayField: "part_number",
    dataSources: [],
    tools: [],
    properties: [
      { id: "part_number", label: "Part number", required: true, sourceField: "part_number", type: "string" },
      { id: "revision", label: "Revision", required: false, sourceField: "revision", type: "string" }
    ]
  };
}

function defaultConfigForm(): ObjectTypeConfigForm {
  return {
    name: "Part",
    label: "Part",
    description: "Part registry",
    developmentStatus: "",
    displayVisibility: "",
    primaryKey: "part_number",
    displayField: "part_number",
    keyProperties: "",
    lifecycleStates: "",
    mappedTools: "",
    derivedSignals: "",
    defaultSelectionPanel: "properties"
  };
}

function link(id: string, from: string, to: string): LinkType {
  return {
    id,
    label: id,
    description: id,
    from,
    to,
    cardinality: "one_to_many",
    dataSources: [],
    resolverTools: [],
    implemented: true
  };
}

function action(id: string, objectTypeId: string): ActionType {
  return {
    id,
    version: "v1",
    title: id,
    description: id,
    operation: "create_part",
    objectTypes: [objectTypeId],
    ontology: {
      primaryObjectType: objectTypeId,
      affectedObjectTypes: [],
      effectObjectTypes: []
    },
    riskLevel: "low",
    executionMode: "proposal_only",
    approvalRequired: false,
    realWriteEnvironmentFlag: "disabled",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}

function queryPattern(id: string, traverses: string[]): QueryPattern {
  return {
    id,
    label: "Part impact",
    name: "Part impact",
    description: "Impact analysis",
    startTypes: ["Part"],
    traverses,
    tools: [],
    scenarioIds: [],
    status: "ready"
  };
}

function sourceMapping(
  id: string,
  fields: OntologySourceMapping["fields"]
): OntologySourceMapping {
  return {
    id,
    label: id,
    description: id,
    sourceId: "weather-source",
    artifactId: "weather-artifact",
    entityId: "weather-observation",
    dataSourceId: "weather-dataset",
    fieldFingerprint: `${id}-fingerprint`,
    status: "ready",
    targetObjectTypeId: "WeatherObservation",
    fields,
    evidence: ["test fixture"]
  };
}

function runtimeWithPartCapability(): PlatformRuntimeResponse {
  return {
    businessCapabilities: [
      {
        id: "part-quality",
        title: "Part quality",
        summary: "Track part quality",
        domain: "quality",
        status: "ready",
        demoFit: "current-demo",
        objectTypes: ["Part"],
        links: [],
        dataSources: [],
        toolboxes: [],
        tools: [],
        actionTypes: [],
        scenarios: [],
        marketplaceProducts: [],
        frontendSections: [],
        gaps: [],
        nextActions: []
      }
    ]
  } as unknown as PlatformRuntimeResponse;
}
