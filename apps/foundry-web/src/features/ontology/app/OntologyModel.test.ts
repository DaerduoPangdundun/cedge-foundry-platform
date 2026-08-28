import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { ActionType, LinkType, LogicFunctionDefinition, ObjectType, OntologyRegistryResponse } from "../../../shared/types";
import { buildFunctionCatalogRowModel } from "../../../shared/ontology-function-model";
import {
  buildOntologyAuxiliaryUsageModel,
  buildOntologyCatalogRowModel,
  buildOntologyViewState,
  catalogObjectStatus,
  filterOntologyObjectTypes,
  linkConnectsObjectTypes,
  ontologyAuxiliaryResourceIsEditable
} from "./OntologyModel";
import {
  isOntologyResourceCategory,
  isOntologyResourceSelection,
  ontologyResourceCategoryForSelection,
  selectedActionTypeForSelection,
  selectedFunctionForSelection,
  selectedObjectTypeForSelection
} from "../../../shared/selection-model";

const i18n = createI18n("en-US");

describe("OntologyModel", () => {
  it("keeps the derived active Ontology as Code registry read-only", () => {
    expect(ontologyAuxiliaryResourceIsEditable({
      category: "ontologyCode",
      payload: { source: "foundry_config" }
    })).toBe(false);
    expect(ontologyAuxiliaryResourceIsEditable({
      category: "ontologyCode",
      payload: { source: "generated" }
    })).toBe(false);
    expect(ontologyAuxiliaryResourceIsEditable({
      category: "ontologyCode",
      payload: { source: "code_repository" }
    })).toBe(true);
    expect(ontologyAuxiliaryResourceIsEditable({
      category: "interfaces",
      payload: {}
    })).toBe(true);
  });

  it("filters object types, visible links, and selected object from registry state", () => {
    const part = objectType("Part", { name: "Part" });
    const line = objectType("Line", { name: "Line" });
    const supplier = objectType("Supplier", { name: "Supplier" });
    const data = registry({
      objectTypes: [part, line, supplier],
      links: [
        link("part-line", "Part", "Line"),
        link("part-supplier", "Part", "Supplier"),
        link("supplier-line", "Supplier", "Line")
      ]
    });

    const state = buildOntologyViewState({
      catalog: {
        canonicalObjectTypes: data.objectTypes,
        draftObjectTypes: [],
        sourceMappings: [],
        healthIssues: [],
        links: data.links
      } as never,
      query: "part",
      selection: { type: "objectType", id: "Line", payload: line }
    });

    expect(state.allObjectTypes.map((item) => item.id)).toEqual(["Part", "Line", "Supplier"]);
    expect(state.objectTypes.map((item) => item.id)).toEqual(["Part"]);
    expect(state.visibleLinks).toEqual([]);
    expect(state.selectedObjectType?.id).toBe("Line");
  });

  it("keeps only links whose endpoints are visible object types", () => {
    const objectTypes = [objectType("Part"), objectType("Line")];

    expect(linkConnectsObjectTypes(link("part-line", "Part", "Line"), objectTypes)).toBe(true);
    expect(linkConnectsObjectTypes(link("part-supplier", "Part", "Supplier"), objectTypes)).toBe(false);
  });

  it("returns null selection for non-object or missing object selections", () => {
    const objectTypes = [objectType("Part")];

    expect(selectedObjectTypeForSelection(objectTypes, null)).toBeNull();
    expect(selectedObjectTypeForSelection(objectTypes, { type: "link", id: "part-line", payload: {} })).toBeNull();
    expect(selectedObjectTypeForSelection(objectTypes, { type: "objectType", id: "Missing", payload: {} })).toBeNull();
    expect(selectedObjectTypeForSelection(objectTypes, { type: "objectType", id: "Missing", payload: objectType("Missing") })).toBeNull();
    expect(selectedObjectTypeForSelection(objectTypes, { type: "objectType", id: "Part", payload: {} })?.id).toBe("Part");
  });

  it("can use Pipeline Builder object payloads before they are present in the registry", () => {
    const hauntedHouse = objectType("haunted-house", {
      name: "Haunted House",
      primaryKey: "House Id",
      displayField: "Name",
      properties: [
        { id: "Embedding", label: "Embedding", type: "vector", required: false },
        { id: "House Id", label: "House Id", type: "string", required: true },
        { id: "Name", label: "Name", type: "string", required: false }
      ]
    });

    expect(selectedObjectTypeForSelection([], {
      type: "objectType",
      id: "haunted-house",
      payload: {
        source: "pipeline-output",
        objectType: hauntedHouse
      }
    })).toEqual(hauntedHouse);
    expect(selectedObjectTypeForSelection([], {
      type: "objectType",
      id: "haunted-house",
      payload: {
        source: "manual",
        objectType: hauntedHouse
      }
    })).toBeNull();
  });

  it("matches object selections by project identity without treating pipeline resource bindings as object identity", () => {
    const projectDraft = objectType("Part", { projectBinding: { projectId: "project-one" }, localDraft: true });
    const anotherProject = objectType("Part", { projectBinding: projectBinding("project-two", "resource-two") });

    expect(selectedObjectTypeForSelection([projectDraft, anotherProject], {
      type: "objectType",
      id: "Part",
      payload: objectType("Part", { projectBinding: projectBinding("project-one", "resource-two") })
    })).toBe(projectDraft);

    expect(selectedObjectTypeForSelection([projectDraft, anotherProject], {
      type: "objectType",
      id: "Part",
      payload: objectType("Part", { projectBinding: projectBinding("project-missing", "resource-one") })
    })).toBeNull();
  });

  it("returns action selections only from the current registry", () => {
    const actionTypes = [actionType("Part.create")];

    expect(selectedActionTypeForSelection(actionTypes, null)).toBeNull();
    expect(selectedActionTypeForSelection(actionTypes, { type: "objectType", id: "Part", payload: {} })).toBeNull();
    expect(selectedActionTypeForSelection(actionTypes, { type: "actionType", id: "Missing", payload: actionType("Missing") })).toBeNull();
    expect(selectedActionTypeForSelection(actionTypes, { type: "actionType", id: "Part.create", payload: {} })?.id).toBe("Part.create");
  });

  it("matches action selections by project resource scope when the payload is scoped", () => {
    const resourceOne = actionType("Part.create", { projectBinding: projectBinding("project-one", "resource-one") });
    const resourceTwo = actionType("Part.create", { projectBinding: projectBinding("project-one", "resource-two") });

    expect(selectedActionTypeForSelection([resourceOne, resourceTwo], {
      type: "actionType",
      id: "Part.create",
      payload: actionType("Part.create", { projectBinding: projectBinding("project-one", "resource-two") })
    })).toBe(resourceTwo);

    expect(selectedActionTypeForSelection([resourceOne, resourceTwo], {
      type: "actionType",
      id: "Part.create",
      payload: actionType("Part.create", { projectBinding: projectBinding("project-two", "resource-two") })
    })).toBeNull();
  });

  it("returns function selections from the logic registry or published function payload", () => {
    const registryFunction = logicFunction("checkHospitalPartners", {
      projectBinding: projectBinding("project-one", "logic-resource-one")
    });
    const publishedPayload = logicFunction("agentPublishedFunction", {
      projectBinding: projectBinding("project-one", "agent-resource-one")
    });

    expect(selectedFunctionForSelection([registryFunction], null)).toBeNull();
    expect(selectedFunctionForSelection([registryFunction], { type: "actionType", id: registryFunction.id, payload: {} })).toBeNull();
    expect(selectedFunctionForSelection([registryFunction], {
      type: "function",
      id: registryFunction.id,
      payload: logicFunction(registryFunction.id, { projectBinding: projectBinding("project-one", "logic-resource-one") })
    })).toBe(registryFunction);
    expect(selectedFunctionForSelection([registryFunction], {
      type: "function",
      id: "agentPublishedFunction",
      payload: publishedPayload
    })).toEqual(publishedPayload);
  });

  it("identifies ontology resource selections that must not survive project switches", () => {
    expect(isOntologyResourceSelection(null)).toBe(false);
    expect(isOntologyResourceSelection({ type: "businessCapability", id: "quality", payload: {} })).toBe(false);
    expect(isOntologyResourceSelection({ type: "objectType", id: "Part", payload: {} })).toBe(true);
    expect(isOntologyResourceSelection({ type: "actionType", id: "Part.create", payload: {} })).toBe(true);
    expect(isOntologyResourceSelection({ type: "ontologySharedProperty", id: "shared-property:status", payload: {} })).toBe(true);
    expect(isOntologyResourceSelection({ type: "ontologyGroup", id: "engineering", payload: {} })).toBe(true);
    expect(isOntologyResourceSelection({ type: "ontologyInterface", id: "part-resource", payload: {} })).toBe(true);
    expect(isOntologyResourceSelection({ type: "ontologyValueType", id: "value-type:part-status", payload: {} })).toBe(true);
    expect(isOntologyResourceSelection({ type: "ontologyCodeRepository", id: "ontology-as-code:active-registry", payload: {} })).toBe(true);
    expect(isOntologyResourceSelection({ type: "function", id: "logic-1", payload: {} })).toBe(true);
    expect(isOntologyResourceSelection({ type: "ontologyResourceCategory", id: "functions", payload: {} })).toBe(true);
    expect(isOntologyResourceSelection({ type: "sourceMapping", id: "mapping-one", payload: {} })).toBe(true);
    expect(isOntologyResourceSelection({ type: "foundryConfigDraft", id: "draft-1", payload: {} })).toBe(true);
  });

  it("derives ontology resource categories from selections", () => {
    expect(isOntologyResourceCategory("sharedProperties")).toBe(true);
    expect(isOntologyResourceCategory("groups")).toBe(true);
    expect(isOntologyResourceCategory("interfaces")).toBe(true);
    expect(isOntologyResourceCategory("valueTypes")).toBe(true);
    expect(isOntologyResourceCategory("ontologyCode")).toBe(true);
    expect(isOntologyResourceCategory("code")).toBe(false);
    expect(ontologyResourceCategoryForSelection(null)).toBeNull();
    expect(ontologyResourceCategoryForSelection({ type: "ontologyResourceCategory", id: "functions", payload: {} })).toBe("functions");
    expect(ontologyResourceCategoryForSelection({ type: "ontologyResourceCategory", id: "sourceMappings", payload: {} })).toBe("sourceMappings");
    expect(ontologyResourceCategoryForSelection({ type: "ontologyResourceCategory", id: "health", payload: {} })).toBe("health");
    expect(ontologyResourceCategoryForSelection({ type: "objectType", id: "Part", payload: {} })).toBe("objectTypes");
    expect(ontologyResourceCategoryForSelection({ type: "sourceMapping", id: "mapping-one", payload: {} })).toBe("sourceMappings");
    expect(ontologyResourceCategoryForSelection({ type: "actionType", id: "Part.create", payload: {} })).toBe("actionTypes");
    expect(ontologyResourceCategoryForSelection({ type: "ontologySharedProperty", id: "shared-property:status", payload: {} })).toBe("sharedProperties");
    expect(ontologyResourceCategoryForSelection({ type: "ontologyGroup", id: "engineering", payload: {} })).toBe("groups");
    expect(ontologyResourceCategoryForSelection({ type: "ontologyInterface", id: "part-resource", payload: {} })).toBe("interfaces");
    expect(ontologyResourceCategoryForSelection({ type: "ontologyValueType", id: "value-type:part-status", payload: {} })).toBe("valueTypes");
    expect(ontologyResourceCategoryForSelection({ type: "ontologyCodeRepository", id: "ontology-as-code:active-registry", payload: {} })).toBe("ontologyCode");
    expect(ontologyResourceCategoryForSelection({
      type: "ontologyCreateRequest",
      id: "create-value-type",
      payload: { category: "valueTypes" }
    })).toBe("valueTypes");
    expect(ontologyResourceCategoryForSelection({ type: "function", id: "supportTriage", payload: {} })).toBe("functions");
    expect(ontologyResourceCategoryForSelection({ type: "ontologyResourceCategory", id: "code", payload: {} })).toBeNull();
  });

  it("builds catalog row labels and status without UI dependencies", () => {
    const part = objectType("Part", {
      description: "Part registry",
      sampleIds: ["sample-only"],
      objectCount: 2,
      objectCountStatus: "ready"
    });

    expect(buildOntologyCatalogRowModel({
      i18n,
      links: [link("part-line", "Part", "Line"), link("supplier-line", "Supplier", "Line")],
      objectType: part
    })).toEqual({
      description: "Part registry",
      displayName: "Part",
      linkLabel: i18n.t("ontology.discover.dependents", { count: i18n.number(1) }),
      propertyLabel: i18n.t("common.properties", { count: i18n.number(1) }),
      sampleLabel: i18n.t("common.objects", { count: i18n.number(2) }),
      status: "ready"
    });
  });

  it("explains that draft catalog rows are not indexed before publication", () => {
    const row = buildOntologyCatalogRowModel({
      i18n,
      links: [],
      objectType: objectType("Draft", { localDraft: true, objectCountStatus: "unavailable" })
    });
    expect(row.sampleLabel).toBe(i18n.t("ontology.objectIndex.pendingPublication"));
  });

  it("derives catalog object status from draft and property state", () => {
    expect(catalogObjectStatus(objectType("Draft", { localDraft: true, draftStatus: "validated" }))).toBe("validated");
    expect(catalogObjectStatus(objectType("NoProperties", { primaryKey: undefined, properties: [] }))).toBe("planned");
    expect(catalogObjectStatus(objectType("Part"))).toBe("ready");
  });

  it("filters object types by lifecycle, datasource backing, and current index state", () => {
    const values = [
      objectType("Ready", { dataSources: ["source-a"], objectCountStatus: "ready" }),
      objectType("Multi", { dataSources: ["source-a", "source-b"], objectCountStatus: "stale" }),
      objectType("Draft", { localDraft: true, draftStatus: "validated", objectCountStatus: "unavailable" }),
      objectType("Planned", { properties: [], primaryKey: undefined, dataSources: [], objectCountStatus: "unavailable" })
    ];

    expect(filterOntologyObjectTypes(values, { backing: "multi", index: "all", status: "all" }).map((item) => item.id)).toEqual(["Multi"]);
    expect(filterOntologyObjectTypes(values, { backing: "all", index: "stale", status: "all" }).map((item) => item.id)).toEqual(["Multi"]);
    expect(filterOntologyObjectTypes(values, { backing: "all", index: "all", status: "draft" }).map((item) => item.id)).toEqual(["Draft"]);
    expect(filterOntologyObjectTypes(values, { backing: "unbacked", index: "all", status: "planned" }).map((item) => item.id)).toEqual(["Planned"]);
  });

  it("builds function catalog row labels from logic metadata", () => {
    expect(buildFunctionCatalogRowModel({
      definition: logicFunction("calculateRevenue", {
        inputs: [
          logicParameter("region", "string"),
          logicParameter("country", "string")
        ],
        outputs: [logicParameter("total", "number")],
        publication: {
          ontologySpaceId: "manufacturing",
          objectTypeIds: ["SalesOrder"],
          surfaces: ["api", "agent_tool"]
        }
      }),
      i18n
    })).toEqual({
      description: "calculateRevenue description",
      displayName: "calculateRevenue",
      inputLabel: i18n.t("ontology.functionInputs", { count: i18n.number(2) }),
      objectLabel: i18n.t("ontology.functionObjectTypes", { count: i18n.number(1) }),
      outputLabel: i18n.t("ontology.functionOutputs", { count: i18n.number(1) }),
      status: "stable",
      surfaceLabel: i18n.t("ontology.functionSurfaces", { count: i18n.number(2) }),
      versionLabel: i18n.t("ontology.functionVersion", { version: "1.0.0" })
    });
  });

  it("builds auxiliary ontology usage rows from registry references", () => {
    const asset = objectType("Asset", {
      groups: ["operations"],
      interfaces: ["trackable"],
      properties: [
        { id: "asset_id", label: "Asset id", required: true, sourceField: "asset_id", type: "string" },
        {
          id: "status",
          label: "Status",
          required: true,
          sourceField: "status",
          type: "string",
          sharedPropertyId: "status",
          valueTypeId: "value-type:asset-status"
        }
      ]
    });
    const partLink = link("asset-parent", "Asset", "Asset");
    const data = registry({
      objectTypes: [asset],
      links: [partLink],
      queryPatterns: [{
        id: "asset-impact",
        label: "Asset impact",
        description: "Impact traversal",
        startTypes: ["Asset"],
        traverses: ["asset-parent"],
        tools: [],
        scenarioIds: [],
        status: "ready"
      }],
      sharedProperties: [{
        id: "shared-property:status",
        apiName: "status",
        label: "Status",
        description: "Lifecycle status",
        type: "string",
        objectTypeIds: ["Asset"],
        propertyIds: ["Asset.status"],
        valueTypeId: "value-type:asset-status",
        requiredCount: 1,
        status: "ready"
      }],
      groups: [{
        id: "operations",
        apiName: "operations",
        label: "Operations",
        description: "Operations taxonomy",
        objectTypeIds: ["Asset"],
        status: "ready"
      }],
      interfaces: [{
        id: "trackable",
        apiName: "trackable",
        label: "Trackable",
        description: "Trackable contract",
        propertyIds: ["Asset.status"],
        propertyRequirements: [{
          propertyId: "Asset.status",
          required: true,
          sharedPropertyId: "status",
          valueTypeId: "value-type:asset-status"
        }],
        linkTypeConstraints: [{
          id: "trackable-parent",
          targetKind: "interface",
          targetId: "trackable",
          cardinality: "many_to_one",
          required: false,
          fulfilledByLinkTypeIds: ["asset-parent"]
        }],
        actionTypeIds: ["inspect-asset"],
        implementedBy: ["Asset"],
        status: "ready"
      }],
      valueTypes: [{
        id: "value-type:asset-status",
        apiName: "assetStatus",
        label: "Asset status",
        description: "Asset status value contract",
        baseType: "string",
        constraints: ["enum"],
        usedByProperties: ["Asset.status"],
        status: "ready"
      }],
      ontologyCodeRepositories: [{
        id: "ontology-as-code:operations",
        apiName: "operationsCode",
        label: "Operations code",
        description: "Code imports",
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
      }]
    });

    expect(buildOntologyAuxiliaryUsageModel({
      category: "sharedProperties",
      id: "shared-property:status",
      i18n,
      payload: data.sharedProperties?.[0],
      registry: data
    }).rows.map((row) => row.id)).toEqual(["object:Asset", "interface:trackable", "value-type:value-type:asset-status"]);
    expect(buildOntologyAuxiliaryUsageModel({
      category: "valueTypes",
      id: "value-type:asset-status",
      i18n,
      payload: data.valueTypes?.[0],
      registry: data
    }).rows.map((row) => row.id)).toEqual(["object:Asset", "shared-property:status", "interface:trackable"]);
    expect(buildOntologyAuxiliaryUsageModel({
      category: "linkTypes",
      id: "asset-parent",
      i18n,
      payload: partLink,
      registry: data
    }).rows.map((row) => row.id)).toEqual([
      "endpoint:Asset:Asset",
      "query-pattern:asset-impact",
      "interface:trackable",
      "ontology-code:ontology-as-code:operations"
    ]);
    expect(buildOntologyAuxiliaryUsageModel({
      category: "ontologyCode",
      id: "ontology-as-code:operations",
      i18n,
      payload: data.ontologyCodeRepositories?.[0],
      registry: data
    }).rows.map((row) => row.id)).toEqual([
      "object:Asset",
      "link:asset-parent",
      "interface:trackable",
      "file:src/ontology/asset.ts"
    ]);

    const dottedObjectType = objectType("platform.AIModel", {
      properties: [{
        id: "assetId",
        label: "Asset ID",
        required: true,
        type: "string"
      }]
    });
    expect(buildOntologyAuxiliaryUsageModel({
      category: "properties",
      id: "platform.AIModel.assetId",
      i18n,
      payload: {
        objectTypeId: dottedObjectType.id,
        property: dottedObjectType.properties[0]
      },
      registry: registry({ objectTypes: [dottedObjectType] })
    }).rows.map((row) => row.id)).toEqual(["object:platform.AIModel"]);
  });
});

function registry(overrides: Partial<OntologyRegistryResponse> = {}): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-05-24T00:00:00.000Z",
    version: "test",
    summary: {
      nodeTypes: 0,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [],
    links: [],
    dataSources: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "/workspace",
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
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: false,
      notes: []
    },
    gaps: [],
    nextActions: [],
    ...overrides,
    sourceMappings: overrides.sourceMappings ?? []
  };
}

function objectType(id: string, overrides: Partial<ObjectType> = {}): ObjectType {
  return {
    id,
    label: id,
    name: id,
    description: `${id} registry`,
    category: "engineering",
    primaryKey: `${id.toLowerCase()}_id`,
    displayField: `${id.toLowerCase()}_id`,
    dataSources: [],
    tools: [],
    properties: [
      { id: `${id.toLowerCase()}_id`, label: `${id} id`, required: true, sourceField: `${id.toLowerCase()}_id`, type: "string" }
    ],
    ...overrides
  };
}

function actionType(id: string, overrides: Partial<ActionType> = {}): ActionType {
  return {
    id,
    version: "v1",
    title: id,
    description: id,
    operation: "unknown",
    objectTypes: ["Part"],
    ontology: {
      primaryObjectType: "Part",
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
    guardrails: [],
    ...overrides
  };
}

function logicFunction(id: string, overrides: Partial<LogicFunctionDefinition> = {}): LogicFunctionDefinition {
  return {
    id,
    title: { default: id },
    description: { default: `${id} description` },
    version: "1.0.0",
    status: "stable",
    inputs: [logicParameter("input", "string")],
    outputs: [logicParameter("output", "string")],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["Part"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "proposal",
      allowedModes: ["proposal"],
      reviewPolicy: "approval_required",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-24T00:00:00.000Z",
    ...overrides
  };
}

function logicParameter(id: string, type: LogicFunctionDefinition["inputs"][number]["type"]): LogicFunctionDefinition["inputs"][number] {
  return {
    id,
    label: { default: id },
    type,
    required: true
  };
}

function projectBinding(projectId: string, resourceId: string) {
  return {
    projectId,
    resourceId,
    resourceType: "ontology-object"
  };
}

function link(id: string, from: string, to: string, overrides: Partial<LinkType> = {}): LinkType {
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
