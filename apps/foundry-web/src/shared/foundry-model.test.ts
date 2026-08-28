import { describe, expect, it } from "vitest";
import { draftObjectsFromWorkspace, mergeObjectTypesWithDrafts, objectTypeFromFoundryDraft } from "./foundry-draft-model";
import { isRelatedLink } from "./ontology-relations";
import type { ActionType, DataSource, LinkType, ObjectType, QueryPattern } from "./types";
import {
  applyObjectTypeConfigForm,
  isRelatedAction,
  isRelatedPattern,
  isRelatedSource,
  objectTypeConfigForm,
  objectTypeDraftPayload
} from "./foundry-model";

describe("foundry model relationships", () => {
  it("round-trips advanced legacy object metadata through a current draft", () => {
    const source = objectType("LegacyAsset", {
      sourceBlueprint: { kind: "pipeline_output", outputName: "legacy-output" },
      event: { startTimePropertyId: "observedAt" },
      properties: [{
        id: "status",
        label: "Status",
        type: "enum",
        required: false,
        enumValues: ["open", "closed"],
        sharedPropertyId: "shared-property:status",
        valueTypeId: "value-type:status",
        inlineEditActionTypeId: "EditStatus"
      }]
    });
    const payload = objectTypeDraftPayload(source);
    const restored = objectTypeFromFoundryDraft({
      draftId: "draft-legacy",
      kind: "ontology_object_type",
      title: "Legacy asset",
      status: "draft",
      createdAt: "2026-08-13T00:00:00.000Z",
      updatedAt: "2026-08-13T00:00:00.000Z",
      createdBy: "author-1",
      notes: [],
      payload
    });

    expect(payload.sourceBlueprint).toEqual(source.sourceBlueprint);
    expect(payload.event).toEqual(source.event);
    expect(payload.properties?.[0]).toMatchObject({
      enumValues: ["open", "closed"],
      sharedPropertyId: "shared-property:status",
      valueTypeId: "value-type:status",
      inlineEditActionTypeId: "EditStatus"
    });
    expect(restored?.sourceBlueprint).toEqual(source.sourceBlueprint);
    expect(restored?.properties[0]).toMatchObject(payload.properties?.[0] ?? {});
  });

  it("keeps same-id object types isolated by project while merging resource-bound legacy objects", () => {
    const runtimeProjectOne = objectType("SalesOrder", {
      name: "Project one runtime",
      projectBinding: projectBinding("project-one", "resource-one")
    });
    const runtimeProjectTwo = objectType("SalesOrder", {
      name: "Project two runtime",
      projectBinding: projectBinding("project-two", "resource-two")
    });
    const draftProjectTwo = objectType("SalesOrder", {
      name: "Project two draft",
      draftId: "draft-project-two",
      localDraft: true,
      projectBinding: projectBinding("project-two", "resource-two")
    });

    expect(mergeObjectTypesWithDrafts([runtimeProjectOne, runtimeProjectTwo], [draftProjectTwo])).toEqual([
      expect.objectContaining({
        id: "SalesOrder",
        name: "Project one runtime",
        projectBinding: projectBinding("project-one", "resource-one")
      }),
      expect.objectContaining({
        id: "SalesOrder",
        name: "Project two draft",
        draftId: "draft-project-two",
        projectBinding: projectBinding("project-two", "resource-two")
      })
    ]);
  });

  it("merges a project-scoped draft over the same legacy object regardless of pipeline resource binding", () => {
    const runtime = objectType("PortCallProcessLog", {
      name: "Published object",
      projectBinding: projectBinding("project-one", "pipeline-output-one")
    });
    const draft = objectType("PortCallProcessLog", {
      name: "Updated draft",
      draftId: "draft-one",
      localDraft: true,
      projectBinding: { projectId: "project-one" }
    });

    expect(mergeObjectTypesWithDrafts([runtime], [draft])).toEqual([
      expect.objectContaining({
        id: "PortCallProcessLog",
        name: "Updated draft",
        draftId: "draft-one"
      })
    ]);
  });

  it("keeps object detail relations inside the selected project resource scope", () => {
    const selectedObject = objectType("SalesOrder", {
      projectBinding: projectBinding("project-one", "resource-one")
    });
    const visibleScopes = [
      {},
      { projectBinding: { projectId: "project-one" } },
      { projectBinding: projectBinding("project-one", "resource-one") }
    ];
    const hiddenScopes = [
      { projectBinding: projectBinding("project-one", "resource-two") },
      { projectBinding: projectBinding("project-two", "resource-one") }
    ];

    const visibleActionScopes = [
      ...visibleScopes,
      { projectBinding: projectBinding("project-one", "resource-two") }
    ];
    const hiddenActionScopes = [
      { projectBinding: projectBinding("project-two", "resource-one") },
      { resourceId: "resource-two", resourceType: "action-type" }
    ];

    expect(visibleActionScopes.map((scope) => isRelatedAction(selectedObject, actionType({
      id: `visible-action-${visibleActionScopes.indexOf(scope)}`,
      objectTypes: ["SalesOrder"],
      ontology: { primaryObjectType: "SalesOrder", affectedObjectTypes: [], effectObjectTypes: [] },
      ...scope
    })))).toEqual([true, true, true, true]);
    expect(hiddenActionScopes.map((scope) => isRelatedAction(selectedObject, actionType({
      id: `hidden-action-${hiddenActionScopes.indexOf(scope)}`,
      objectTypes: ["SalesOrder"],
      ontology: { primaryObjectType: "SalesOrder", affectedObjectTypes: [], effectObjectTypes: [] },
      ...scope
    })))).toEqual([false, false]);

    expect(visibleScopes.map((scope) => isRelatedLink(selectedObject, linkType("link", "SalesOrder", "Customer", scope)))).toEqual([true, true, true]);
    expect(hiddenScopes.map((scope) => isRelatedLink(selectedObject, linkType("link", "SalesOrder", "Customer", scope)))).toEqual([false, false]);
    expect(visibleScopes.map((scope) => isRelatedSource(selectedObject, dataSource("source", ["SalesOrder"], scope)))).toEqual([true, true, true]);
    expect(hiddenScopes.map((scope) => isRelatedSource(selectedObject, dataSource("source", ["SalesOrder"], scope)))).toEqual([false, false]);
    expect(visibleScopes.map((scope) => isRelatedPattern(selectedObject, queryPattern("pattern", ["SalesOrder"], scope)))).toEqual([true, true, true]);
    expect(hiddenScopes.map((scope) => isRelatedPattern(selectedObject, queryPattern("pattern", ["SalesOrder"], scope)))).toEqual([false, false]);
  });

  it("preserves official object and property metadata through config drafts", () => {
    const source = objectType("SalesOrder", {
      apiName: "salesOrder",
      rid: "ri.ontology.main.object-type.sales-order",
      developmentStatus: "active",
      displayVisibility: "prominent",
      properties: [{
        id: "orderId",
        apiName: "orderId",
        rid: "ri.ontology.main.property.order-id",
        label: "Order ID",
        type: "string",
        required: true,
        developmentStatus: "experimental",
        displayVisibility: "normal"
      }, {
        id: "media",
        apiName: "media",
        label: "Media",
        type: "media_reference",
        mediaSourceRid: "ri.mio.main.media-set.sales-order",
        required: false,
        developmentStatus: "experimental",
        displayVisibility: "normal"
      }],
      spatial: {
        pointBindings: [],
        shapeBindings: [{
          bindingId: "boundary-shape",
          propertyId: "boundary",
          spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
        }]
      },
      defaultSelectionPanel: "object_view",
      panelObjectView: {
        id: "sales-order-panel",
        title: "Order overview",
        sections: [{
          id: "summary",
          propertyIds: ["orderId"],
          columns: 1
        }]
      },
      security: {
        inheritance: "override",
        canTestPolicies: true,
        evaluatedAt: "2026-08-11T00:00:00.000Z",
        objectPolicies: [{
          id: "owned-orders",
          label: "Owned orders",
          status: "ready",
          markingIds: ["SALES"],
          condition: {
            kind: "comparison",
            left: { kind: "object_property", propertyId: "ownerId" },
            operator: "equals",
            right: { kind: "principal", attribute: "employeeId" }
          }
        }],
        propertyPolicies: [{
          id: "sensitive-orders",
          label: "Sensitive orders",
          status: "ready",
          propertyIds: ["media"],
          principalRequirements: { permissionIds: ["orders.sensitive.read"] }
        }]
      }
    });
    const form = objectTypeConfigForm(source);

    expect(form).toMatchObject({
      developmentStatus: "active",
      displayVisibility: "prominent",
      defaultSelectionPanel: "object_view",
      panelObjectView: {
        id: "sales-order-panel",
        sections: [{ id: "summary", propertyIds: ["orderId"] }]
      }
    });
    expect(applyObjectTypeConfigForm(source, {
      ...form,
      developmentStatus: "deprecated",
      deprecationReason: "Replaced by governed orders",
      deprecationDeadline: "2026-12-31T23:59:59.999Z",
      replacementObjectTypeId: "governed-order",
      displayVisibility: "hidden"
    })).toMatchObject({
      developmentStatus: "deprecated",
      deprecation: {
        reason: "Replaced by governed orders",
        deadline: "2026-12-31T23:59:59.999Z",
        replacementObjectTypeId: "governed-order"
      },
      displayVisibility: "hidden"
    });
    expect(objectTypeDraftPayload(source)).toMatchObject({
      apiName: "salesOrder",
      rid: "ri.ontology.main.object-type.sales-order",
      developmentStatus: "active",
      displayVisibility: "prominent",
      defaultSelectionPanel: "object_view",
      panelObjectView: {
        id: "sales-order-panel",
        sections: [{ id: "summary", propertyIds: ["orderId"] }]
      },
      security: {
        inheritance: "override",
        objectPolicies: [expect.objectContaining({ id: "owned-orders" })],
        propertyPolicies: [expect.objectContaining({ id: "sensitive-orders", propertyIds: ["media"] })]
      },
      properties: [expect.objectContaining({
        apiName: "orderId",
        rid: "ri.ontology.main.property.order-id",
        developmentStatus: "experimental",
        displayVisibility: "normal"
      }), expect.objectContaining({
        apiName: "media",
        mediaSourceRid: "ri.mio.main.media-set.sales-order"
      })],
      spatial: {
        pointBindings: [],
        shapeBindings: [{
          bindingId: "boundary-shape",
          propertyId: "boundary",
          spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
        }]
      }
    });
    expect(objectTypeDraftPayload(source).security).not.toHaveProperty("canTestPolicies");
    expect(objectTypeDraftPayload(source).security).not.toHaveProperty("evaluatedAt");
  });

  it("projects Panel Object View metadata from an object type draft", () => {
    const objectType = objectTypeFromFoundryDraft({
      draftId: "draft-vessel",
      kind: "ontology_object_type",
      status: "draft",
      title: "Vessel",
      updatedAt: "2026-07-28T00:00:00.000Z",
      payload: {
        id: "Vessel",
        label: "Vessel",
        properties: [
          { id: "vesselId", label: "Vessel ID", type: "string", required: true },
          { id: "status", label: "Status", type: "string" }
        ],
        panelObjectView: {
          id: "vessel-panel",
          sections: [{ id: "summary", propertyIds: ["status"], columns: 2 }]
        },
        defaultSelectionPanel: "object_view"
      }
    } as never);

    expect(objectType).toMatchObject({
      id: "Vessel",
      defaultSelectionPanel: "object_view",
      panelObjectView: {
        id: "vessel-panel",
        sections: [{ id: "summary", propertyIds: ["status"], columns: 2 }]
      }
    });
  });

  it("exposes object types nested in a governed ontology draft for cross-object authoring", () => {
    const drafts = draftObjectsFromWorkspace({
      drafts: [{
        draftId: "draft-hk-education",
        kind: "ontology",
        status: "draft",
        title: "Hong Kong education blueprint",
        updatedAt: "2026-08-08T00:00:00.000Z",
        projectId: "project-hk",
        payload: {
          projectId: "project-hk",
          objectTypes: [{
            id: "HongKongRegisteredSchool",
            name: "Registered school",
            label: "Registered school",
            primaryKey: "schoolNumber",
            displayField: "schoolName",
            projectBinding: { projectId: "project-hk" },
            properties: [
              { id: "schoolNumber", label: "School number", type: "string", required: true },
              { id: "schoolName", label: "School name", type: "string", required: true }
            ]
          }, {
            id: "HongKongRegisteredSchoolPremises",
            name: "School premises",
            label: "School premises",
            primaryKey: "premisesNumber",
            displayField: "premisesName",
            projectBinding: { projectId: "project-hk" },
            properties: [
              { id: "premisesNumber", label: "Premises number", type: "string", required: true },
              { id: "schoolNumber", label: "School number", type: "string", required: true }
            ]
          }]
        }
      }]
    } as never);

    expect(drafts.map((draft) => draft.id)).toEqual([
      "HongKongRegisteredSchool",
      "HongKongRegisteredSchoolPremises"
    ]);
    expect(drafts.every((draft) => draft.localDraft && draft.draftId === "draft-hk-education")).toBe(true);
    expect(drafts[0]?.projectBinding).toEqual({ projectId: "project-hk" });
  });

  it("round-trips governed object and property metadata from an object type draft", () => {
    const objectType = objectTypeFromFoundryDraft({
      draftId: "draft-weather",
      kind: "ontology_object_type",
      status: "draft",
      title: "Weather forecast",
      updatedAt: "2026-07-30T00:00:00.000Z",
      payload: {
        id: "WeatherForecast",
        apiName: "WeatherForecast",
        rid: "ri.ontology.main.object-type.weather-forecast",
        developmentStatus: "promoted",
        displayVisibility: "normal",
        name: "Weather forecast",
        properties: [{
          id: "forecastKind",
          apiName: "forecastKind",
          rid: "ri.ontology.main.property.forecast-kind",
          developmentStatus: "example",
          displayVisibility: "prominent",
          label: "Forecast kind",
          type: "string",
          required: true
        }],
        spatial: {
          pointBindings: [{
            bindingId: "forecast-point",
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude"
          }]
        },
        coordinateTransforms: [{
          id: "local-grid-to-wgs84",
          kind: "projected_point",
          source: {
            srid: 2326,
            proj4Definition: "+proj=tmerc +lat_0=22.31213333333334 +lon_0=114.1785555555556 +k=1 +x_0=836694.05 +y_0=819069.8 +ellps=intl +units=m +no_defs",
            eastingPropertyId: "easting",
            northingPropertyId: "northing",
            axisOrder: "easting_northing"
          },
          target: {
            srid: 4326,
            longitudePropertyId: "longitude",
            latitudePropertyId: "latitude",
            axisOrder: "longitude_latitude"
          }
        }]
      }
    } as never);

    expect(objectType).toMatchObject({
      apiName: "WeatherForecast",
      rid: "ri.ontology.main.object-type.weather-forecast",
      developmentStatus: "promoted",
      displayVisibility: "normal",
      properties: [{
        apiName: "forecastKind",
        rid: "ri.ontology.main.property.forecast-kind",
        developmentStatus: "example",
        displayVisibility: "prominent"
      }],
      spatial: {
        pointBindings: [{ bindingId: "forecast-point" }]
      },
      coordinateTransforms: [{
        id: "local-grid-to-wgs84",
        source: { srid: 2326, eastingPropertyId: "easting" },
        target: { srid: 4326, longitudePropertyId: "longitude" }
      }]
    });
    if (!objectType) throw new Error("Expected the object type draft to be projected.");
    expect(objectTypeDraftPayload(objectType).coordinateTransforms?.[0]).toMatchObject({
      id: "local-grid-to-wgs84",
      source: { srid: 2326, eastingPropertyId: "easting" },
      target: { srid: 4326, longitudePropertyId: "longitude" }
    });
  });

  it("round-trips H3 bindings through the editable object configuration", () => {
    const current = objectType("PondReading", {
      properties: [{ id: "h3Cell", label: "H3 cell", type: "string", required: false }],
      spatial: {
        pointBindings: [],
        h3Bindings: [{ bindingId: "observation-grid", propertyId: "h3Cell" }]
      }
    });
    const form = objectTypeConfigForm(current);
    expect(form.h3Bindings).toEqual([
      { bindingId: "observation-grid", propertyId: "h3Cell" }
    ]);
    const next = applyObjectTypeConfigForm(current, {
      ...form,
      h3Bindings: [{ bindingId: " water-grid ", propertyId: " h3Cell " }]
    });
    expect(next.spatial?.h3Bindings).toEqual([
      { bindingId: "water-grid", propertyId: "h3Cell" }
    ]);
    expect(objectTypeDraftPayload(next).spatial?.h3Bindings).toEqual([
      { bindingId: "water-grid", propertyId: "h3Cell" }
    ]);
  });

  it("round-trips the governed Map radius property through draft publication", () => {
    const current = objectType("ShrimpPond", {
      properties: [
        { id: "latitude", label: "Latitude", type: "double", required: true },
        { id: "longitude", label: "Longitude", type: "double", required: true },
        { id: "radiusMeters", label: "Radius", type: "double", required: false }
      ],
      spatial: {
        pointBindings: [{
          bindingId: "pond-location",
          latitudePropertyId: "latitude",
          longitudePropertyId: "longitude"
        }],
        radiusPropertyId: "radiusMeters"
      }
    });
    const form = objectTypeConfigForm(current);
    expect(form.radiusPropertyId).toBe("radiusMeters");
    const next = applyObjectTypeConfigForm(current, form);
    expect(next.spatial?.radiusPropertyId).toBe("radiusMeters");
    expect(objectTypeDraftPayload(next).spatial?.radiusPropertyId).toBe("radiusMeters");
  });

  it("round-trips governed Search Around link merge capability", () => {
    const current = objectType("Inspection", {
      searchAround: {
        incomingLinkTypeIdsToMerge: ["pond-inspection"],
        outgoingLinkTypeIdsToMerge: ["inspection-finding"]
      }
    });
    const form = objectTypeConfigForm(current);
    expect(form.searchAround).toEqual({
      incomingLinkTypeIdsToMerge: ["pond-inspection"],
      outgoingLinkTypeIdsToMerge: ["inspection-finding"]
    });
    const next = applyObjectTypeConfigForm(current, {
      ...form,
      searchAround: { linkMergeAlways: true }
    });
    expect(objectTypeDraftPayload(next).searchAround).toEqual({
      linkMergeAlways: true,
      incomingLinkTypeIdsToMerge: [],
      outgoingLinkTypeIdsToMerge: []
    });
  });
});

function actionType(overrides: Partial<ActionType> = {}): ActionType {
  return {
    id: "support_triage",
    version: "1.0.0",
    title: "Support triage",
    description: "",
    operation: "unknown",
    objectTypes: [],
    ontology: {
      primaryObjectType: "",
      affectedObjectTypes: [],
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
    guardrails: [],
    ...overrides
  };
}

function objectType(id: string, overrides: Partial<ObjectType> = {}): ObjectType {
  const defaults: ObjectType = {
    id,
    label: id,
    name: id,
    pluralName: `${id}s`,
    description: "",
    category: "test",
    groups: [],
    interfaces: [],
    primaryKey: "id",
    displayField: "id",
    properties: [],
    dataSources: [],
    tools: [],
    lifecycleStates: [],
    keyProperties: [],
    sampleIds: [],
    mappedTools: [],
    derivedSignals: []
  };
  return {
    ...defaults,
    ...overrides,
    label: overrides.label ?? defaults.label,
    description: overrides.description ?? defaults.description,
    tools: overrides.tools ?? defaults.tools
  };
}

function projectBinding(projectId: string, resourceId: string) {
  return {
    projectId,
    resourceId,
    resourceType: "ontology-object"
  };
}

function linkType(id: string, from: string, to: string, overrides: Partial<LinkType> = {}): LinkType {
  return {
    id,
    label: id,
    description: id,
    from,
    to,
    cardinality: "one_to_many",
    dataSources: [],
    resolverTools: [],
    implemented: true,
    ...overrides
  };
}

function dataSource(id: string, coverage: string[], overrides: Partial<DataSource> = {}): DataSource {
  return {
    id,
    label: id,
    kind: "uploaded-dataset",
    status: "ready",
    description: id,
    evidence: [],
    coverage,
    ...overrides
  };
}

function queryPattern(id: string, traverses: string[], overrides: Partial<QueryPattern> = {}): QueryPattern {
  return {
    id,
    label: id,
    description: id,
    startTypes: traverses,
    traverses,
    tools: [],
    scenarioIds: [],
    status: "ready",
    ...overrides
  };
}
