import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  OntologyRegistryResponse,
  OntologyStorageKernelMetadata,
  OntologyStorageReadSurfaceSource
} from "#shared/ontology";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelMetadataFromOntologyProjection
} from "#shared/platform-dataset-kernel";
import { PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION } from "#shared/platform-storage-kernel";
import {
  buildOntologyConfigurationRouteResponse,
  buildOntologyCodeRepositoriesRouteResponse,
  buildOntologyGroupsRouteResponse,
  buildOntologyInterfacesRouteResponse,
  buildOntologyLinksRouteResponse,
  buildOntologyObjectTypeRouteResponse,
  buildOntologyObjectTypesRouteResponse,
  buildOntologySharedPropertiesRouteResponse,
  buildOntologyValidationRouteResponse,
  buildOntologyValueTypesRouteResponse,
  findOntologyObjectType,
  ontologyValidationStatus,
  scopeOntologyRegistryForGlobalDefinitions,
  scopeOntologyRegistryForProject
} from "./registry_route_model.js";
import { ontologyProjectDatasetDataSourceId } from "./platform_ontology_dataset_sources.js";

describe("ontology registry route model", () => {
  it("builds configuration and validation route responses without HTTP concerns", () => {
    const ontology = ontologyRegistry({
      validationOk: false
    });

    assert.deepEqual(buildOntologyConfigurationRouteResponse(ontology), {
      ok: false,
      generatedAt: "2026-05-24T00:00:00.000Z",
      version: "test-v1",
      configuration: ontology.configuration,
      governance: ontology.governance,
      gaps: ["Missing document relationship."],
      nextActions: ["Review ontology overlays."]
    });
    assert.deepEqual(buildOntologyValidationRouteResponse(ontology), {
      ok: false,
      generatedAt: "2026-05-24T00:00:00.000Z",
      version: "test-v1",
      validation: ontology.configuration.validation,
      configured: true,
      mode: "configured_overlay",
      files: ontology.configuration.files
    });
    assert.equal(ontologyValidationStatus(ontology), 409);
    assert.equal(ontologyValidationStatus(ontologyRegistry({ validationOk: true })), 200);
  });

  it("builds object and link route responses from the active registry", () => {
    const ontology = ontologyRegistry();
    const objectType = findOntologyObjectType(ontology, "Part");

    assert.equal(objectType?.id, "Part");
    assert.equal(findOntologyObjectType(ontology, "Missing"), undefined);
    const objectTypes = buildOntologyObjectTypesRouteResponse(ontology);
    assert.equal(objectTypes.ok, true);
    assert.equal(objectTypes.generatedAt, "2026-05-24T00:00:00.000Z");
    assert.equal(objectTypes.version, "test-v1");
    assert.deepEqual(objectTypes.objectTypes, ontology.objectTypes);
    assert.equal(objectTypes.kernel?.adapters?.[0]?.provider, "ontology_projection");
    assert.deepEqual(objectTypes.kernel?.lineage?.downstream.map((ref) => ref.objectTypeId), ["Part"]);
    assertOntologyReadSurface(objectTypes.storage, {
      source: "ontology_object_types_projection",
      surfaceId: "ontology.object-types.projection",
      readerId: "ontology.object-types.read"
    });

    const objectTypeResponse = buildOntologyObjectTypeRouteResponse(ontology, objectType!);
    assert.equal(objectTypeResponse.ok, true);
    assert.equal(objectTypeResponse.generatedAt, "2026-05-24T00:00:00.000Z");
    assert.equal(objectTypeResponse.version, "test-v1");
    assert.deepEqual(objectTypeResponse.objectType, objectType);
    assert.deepEqual(objectTypeResponse.kernel?.lineage?.downstream.map((ref) => ref.objectTypeId), ["Part"]);
    assertOntologyReadSurface(objectTypeResponse.storage, {
      source: "ontology_object_type_projection",
      surfaceId: "ontology.object-type.projection",
      readerId: "ontology.object-type.read"
    });

    const links = buildOntologyLinksRouteResponse(ontology);
    assert.equal(links.ok, true);
    assert.equal(links.generatedAt, "2026-05-24T00:00:00.000Z");
    assert.equal(links.version, "test-v1");
    assert.deepEqual(links.links, ontology.links);
    assert.equal(links.kernel?.adapters?.[0]?.provider, "ontology_projection");
    assert.deepEqual(links.kernel?.lineage?.evidence, ["ontology-link:part-to-document"]);
    assertOntologyReadSurface(links.storage, {
      source: "ontology_links_projection",
      surfaceId: "ontology.links.projection",
      readerId: "ontology.links.read"
    });
  });

  it("attaches persisted ontology projection active views to registry read surfaces", () => {
    const activeView = platformDatasetKernelActiveView({
      dataset: { datasetId: "ontology-projection" },
      viewId: "ontology-projection:active-view",
      transactionId: "ontology-projection:snapshot-one",
      transactionCommittedAt: "2026-05-24T00:00:00.000Z",
      rowCount: 3,
      contentDigest: "ontology-digest-one",
      generatedAt: "2026-05-24T00:00:00.000Z"
    });
    const ontology = scopeOntologyRegistryForGlobalDefinitions(ontologyRegistry(), { activeView });

    assert.equal(ontology.kernel?.activeView?.transactionId, "ontology-projection:snapshot-one");
    assert.equal(ontology.storage?.activeView?.viewId, "ontology-projection:active-view");

    const objectTypes = buildOntologyObjectTypesRouteResponse(ontology, { activeView });
    assert.equal(objectTypes.kernel?.activeView?.dataset.datasetId, "ontology-projection");
    assert.equal(objectTypes.storage?.activeView?.rowCount, 3);

    const objectType = findOntologyObjectType(ontology, "Part");
    const objectTypeResponse = buildOntologyObjectTypeRouteResponse(ontology, objectType!, { activeView });
    assert.equal(objectTypeResponse.kernel?.activeView?.transactionId, "ontology-projection:snapshot-one");
    assert.equal(objectTypeResponse.storage?.activeView?.contentDigest, "ontology-digest-one");

    const links = buildOntologyLinksRouteResponse(ontology, { activeView });
    assert.equal(links.kernel?.activeView?.viewId, "ontology-projection:active-view");
    assert.equal(links.storage?.activeView?.dataset.datasetId, "ontology-projection");
  });

  it("builds auxiliary resource route responses from the active registry", () => {
    const ontology: OntologyRegistryResponse = {
      ...ontologyRegistry(),
      sharedProperties: [{
        id: "shared-property:status",
        label: "Status",
        description: "Shared lifecycle state.",
        type: "enum",
        objectTypeIds: ["Part"],
        propertyIds: ["Part.status"],
        requiredCount: 1,
        status: "ready"
      }],
      groups: [{
        id: "engineering",
        label: "Engineering",
        description: "Engineering ontology group.",
        objectTypeIds: ["Part"],
        status: "ready"
      }],
      interfaces: [{
        id: "part-resource",
        label: "Part resource",
        description: "Part resource interface.",
        propertyIds: ["part_number"],
        actionTypeIds: [],
        implementedBy: ["Part"],
        status: "ready"
      }],
      valueTypes: [{
        id: "value-type:part-status",
        label: "Part status",
        description: "Part status value type.",
        baseType: "enum",
        constraints: ["enum:active|retired"],
        usedByProperties: ["Part.status"],
        status: "ready"
      }],
      ontologyCodeRepositories: [{
        id: "ontology-as-code:active-registry",
        label: "Active ontology registry",
        description: "Loaded ontology registry files.",
        repositoryId: "config/ontology",
        branch: "main",
        source: "foundry_config",
        filePaths: ["object-types/Part.json"],
        status: "ready"
      }]
    };

    assert.deepEqual(buildOntologySharedPropertiesRouteResponse(ontology).sharedProperties, ontology.sharedProperties);
    assert.deepEqual(buildOntologyGroupsRouteResponse(ontology).groups, ontology.groups);
    assert.deepEqual(buildOntologyInterfacesRouteResponse(ontology).interfaces, ontology.interfaces);
    assert.deepEqual(buildOntologyValueTypesRouteResponse(ontology).valueTypes, ontology.valueTypes);
    assert.deepEqual(buildOntologyCodeRepositoriesRouteResponse(ontology).repositories, ontology.ontologyCodeRepositories);
  });

  it("prefers the most specific scoped object type when duplicate ids are visible", () => {
    const ontology: OntologyRegistryResponse = {
      ...ontologyRegistry(),
      objectTypes: [
        objectType("Asset", "source.global", 1),
        objectType("Asset", ontologyProjectDatasetDataSourceId("project-one", "project"), 2, "project-one"),
        objectType("Asset", ontologyProjectDatasetDataSourceId("project-one", "resource-one"), 3, "project-one", "resource-one"),
        objectType("Asset", ontologyProjectDatasetDataSourceId("project-one", "resource-two"), 4, "project-one", "resource-two"),
        objectType("Asset", ontologyProjectDatasetDataSourceId("project-two", "resource-one"), 5, "project-two", "resource-one")
      ]
    };
    const projectScoped = scopeOntologyRegistryForProject(ontology, "project-one");
    const resourceScoped = scopeOntologyRegistryForProject(ontology, "project-one", { resourceId: "resource-two" });

    assert.equal(findOntologyObjectType(projectScoped, "Asset", { projectId: "project-one" })?.projectBinding?.resourceId, undefined);
    assert.equal(
      findOntologyObjectType(resourceScoped, "Asset", { projectId: "project-one", resourceId: "resource-two" })?.projectBinding?.resourceId,
      "resource-two"
    );
    assert.equal(findOntologyObjectType(scopeOntologyRegistryForGlobalDefinitions(ontology), "Asset")?.projectBinding, undefined);
  });

  it("scopes object types, links, datasources, query patterns, and summary by project", () => {
    const projectOneSource = ontologyProjectDatasetDataSourceId("project-one", "orders");
    const projectOneOtherSource = ontologyProjectDatasetDataSourceId("project-one", "returns");
    const projectTwoSource = ontologyProjectDatasetDataSourceId("project-two", "orders");
    const projectOneGeneratedSource = "generated:/project-one/generated-orders";
    const unboundGeneratedSource = "generated:/unbound/generated-orders";
    const ontology: OntologyRegistryResponse = {
      ...ontologyRegistry(),
      summary: {
        nodeTypes: 6,
        linkTypes: 3,
        dataSources: 6,
        queryPatterns: 3,
        implementedLinks: 3,
        sampleNodes: 24
      },
      objectTypes: [
        objectType("Order", projectOneSource, 7),
        objectType("Line", projectOneSource, 4),
        objectType("OtherResourceOrder", projectOneOtherSource, 8),
        objectType("HiddenOrder", projectTwoSource, 5),
        objectType("GlobalReference", "source.global", 2),
        objectType("GeneratedOrder", projectOneGeneratedSource, 6, "project-one"),
        objectType("UnboundGeneratedOrder", unboundGeneratedSource, 4)
      ],
      links: [
        link("order-line", "Order", "Line", projectOneSource),
        link("hidden-line", "HiddenOrder", "Line", projectTwoSource),
        link("order-global", "Order", "GlobalReference", "source.global")
      ],
      dataSources: [
        dataSource(projectOneSource),
        dataSource(projectOneOtherSource),
        dataSource(projectTwoSource),
        dataSource(projectOneGeneratedSource),
        dataSource(unboundGeneratedSource),
        dataSource("source.global"),
        dataSource("source.unused-global")
      ],
      queryPatterns: [
        queryPattern("order-traversal", ["Order"], ["order-line"]),
        queryPattern("hidden-traversal", ["HiddenOrder"], ["hidden-line"]),
        queryPattern("global-traversal", ["Order"], ["order-global"])
      ]
    };

    const scoped = scopeOntologyRegistryForProject(ontology, "project-one");

    assert.deepEqual(scoped.objectTypes.map((item) => item.id), ["Order", "Line", "OtherResourceOrder", "GlobalReference", "GeneratedOrder"]);
    assert.deepEqual(scoped.links.map((item) => item.id), ["order-line", "order-global"]);
    assert.deepEqual(scoped.dataSources.map((item) => item.id), [projectOneSource, projectOneOtherSource, projectOneGeneratedSource, "source.global"]);
    assert.deepEqual(scoped.queryPatterns.map((item) => item.id), ["order-traversal", "global-traversal"]);
    assert.deepEqual(scoped.summary, {
      nodeTypes: 5,
      linkTypes: 2,
      dataSources: 4,
      queryPatterns: 2,
      implementedLinks: 2,
      sampleNodes: 27,
      sharedProperties: 0,
      groups: 1,
      interfaces: 1,
      valueTypes: 0,
      ontologyCodeRepositories: 1
    });
    assert.equal(scoped.kernel?.adapters?.[0]?.provider, "ontology_projection");
    assert.ok(scoped.kernel?.adapters?.[0]?.capabilities.includes("read_model"));
    assertOntologyReadSurface(scoped.storage, {
      source: "ontology_registry_projection",
      surfaceId: "ontology.registry.projection",
      readerId: "ontology.registry.read"
    });
    assert.deepEqual(
      Array.from(new Set(scoped.kernel?.lineage?.downstream.map((ref) => ref.objectTypeId).filter(Boolean))).sort(),
      ["GeneratedOrder", "GlobalReference", "Line", "Order", "OtherResourceOrder"]
    );

    const resourceScoped = scopeOntologyRegistryForProject(ontology, "project-one", { resourceId: "orders" });

    assert.deepEqual(resourceScoped.objectTypes.map((item) => item.id), ["Order", "Line", "GlobalReference", "GeneratedOrder"]);
    assert.deepEqual(resourceScoped.links.map((item) => item.id), ["order-line", "order-global"]);
    assert.deepEqual(resourceScoped.dataSources.map((item) => item.id), [projectOneSource, projectOneGeneratedSource, "source.global"]);
    assert.deepEqual(resourceScoped.queryPatterns.map((item) => item.id), ["order-traversal", "global-traversal"]);
    assert.deepEqual(resourceScoped.summary, {
      nodeTypes: 4,
      linkTypes: 2,
      dataSources: 3,
      queryPatterns: 2,
      implementedLinks: 2,
      sampleNodes: 19,
      sharedProperties: 0,
      groups: 1,
      interfaces: 1,
      valueTypes: 0,
      ontologyCodeRepositories: 1
    });
    assert.deepEqual(
      Array.from(new Set(resourceScoped.kernel?.lineage?.downstream.map((ref) => ref.objectTypeId).filter(Boolean))).sort(),
      ["GeneratedOrder", "GlobalReference", "Line", "Order"]
    );
    assertOntologyReadSurface(resourceScoped.storage, {
      source: "ontology_registry_projection",
      surfaceId: "ontology.registry.projection",
      readerId: "ontology.registry.read"
    });

    const global = scopeOntologyRegistryForGlobalDefinitions(ontology);

    assert.deepEqual(global.objectTypes.map((item) => item.id), ["GlobalReference"]);
    assert.deepEqual(global.links.map((item) => item.id), []);
    assert.deepEqual(global.dataSources.map((item) => item.id), ["source.global"]);
    assert.deepEqual(global.queryPatterns.map((item) => item.id), []);
    assert.deepEqual(global.summary, {
      nodeTypes: 1,
      linkTypes: 0,
      dataSources: 1,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 2,
      sharedProperties: 0,
      groups: 1,
      interfaces: 1,
      valueTypes: 0,
      ontologyCodeRepositories: 1
    });
    assert.deepEqual(
      global.kernel?.lineage?.downstream.map((ref) => ref.objectTypeId).filter(Boolean),
      ["GlobalReference"]
    );
    assertOntologyReadSurface(global.storage, {
      source: "ontology_registry_projection",
      surfaceId: "ontology.registry.projection",
      readerId: "ontology.registry.read"
    });
  });

  it("canonicalizes duplicate datasource contributors without hiding degraded status or provenance", () => {
    const projectId = "project-one";
    const pipelineId = "orders-pipeline";
    const datasetId = ontologyProjectDatasetDataSourceId(projectId, pipelineId);
    const exactPipelineDefinition = {
      ...dataSource(datasetId),
      label: "Orders Pipeline",
      kind: "uploaded-dataset" as const,
      status: "ready" as const,
      evidence: ["pipeline:orders"],
      projectId,
      resourceId: pipelineId,
      resourceType: "data-pipeline",
      projectBinding: { projectId, resourceId: pipelineId, resourceType: "data-pipeline" }
    };
    const projectDefinition = {
      ...dataSource(datasetId),
      label: "Project orders Pipeline",
      kind: "pipeline_output" as const,
      status: "partial" as const,
      evidence: ["deployment:partial"],
      projectId,
      projectBinding: { projectId }
    };
    const ontologyContributor = {
      ...dataSource(datasetId),
      label: "Ontology contributor",
      kind: "project_pipeline" as const,
      status: "ready" as const,
      evidence: ["ontology:orders"],
      projectId,
      resourceId: "orders-ontology",
      resourceType: "ontology-object",
      projectBinding: { projectId, resourceId: "orders-ontology", resourceType: "ontology-object" }
    };
    const ontology: OntologyRegistryResponse = {
      ...ontologyRegistry(),
      objectTypes: [objectType("Order", datasetId, 3, projectId)],
      links: [],
      dataSources: [ontologyContributor, projectDefinition, exactPipelineDefinition],
      queryPatterns: []
    };

    const scoped = scopeOntologyRegistryForProject(ontology, projectId);

    assert.equal(scoped.dataSources.length, 1);
    assert.equal(scoped.summary.dataSources, 1);
    assert.equal(scoped.dataSources[0]?.label, "Orders Pipeline");
    assert.equal(scoped.dataSources[0]?.resourceId, pipelineId);
    assert.equal(scoped.dataSources[0]?.resourceType, "data-pipeline");
    assert.equal(scoped.dataSources[0]?.status, "partial");
    assert.deepEqual(scoped.dataSources[0]?.evidence, ["ontology:orders", "deployment:partial", "pipeline:orders"]);
  });
});

function assertOntologyReadSurface(
  storage: OntologyStorageKernelMetadata | undefined,
  expected: {
    source: OntologyStorageReadSurfaceSource;
    surfaceId: string;
    readerId: string;
  }
): void {
  assert.equal(storage?.readSurface.kind, "platform_storage_kernel_read_surface_contract");
  assert.equal(storage?.readSurface.source, expected.source);
  assert.equal(storage?.readSurface.surfaceId, expected.surfaceId);
  assert.equal(storage?.readSurface.readerId, expected.readerId);
  assert.equal(storage?.readSurface.contractVersion, PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION);
  assert.equal(storage?.readSurface.proofChainInternalsExposed, false);
}

function objectType(
  id: string,
  dataSource: string,
  sampleCount = 0,
  projectId?: string,
  resourceId?: string
): OntologyRegistryResponse["objectTypes"][number] {
  return {
    id,
    label: id,
    description: `${id} description`,
    category: "test",
    primaryKey: `${id.toLowerCase()}_id`,
    displayField: `${id.toLowerCase()}_id`,
    dataSources: [dataSource],
    properties: [
      { id: `${id.toLowerCase()}_id`, label: `${id} id`, type: "string", required: true, sourceField: `${id.toLowerCase()}_id` }
    ],
    tools: [],
    sampleCount,
    kernel: platformDatasetKernelMetadataFromOntologyProjection({
      datasetId: dataSource,
      objectTypeId: id,
      sourceId: id,
      sourceSystem: "ontology_registry_test",
      evidence: [`ontology-object-type:${id}`]
    }),
    ...(projectId
      ? {
          projectId,
          ...(resourceId ? { resourceId, resourceType: "ontology-object" } : {}),
          projectBinding: {
            projectId,
            ...(resourceId ? { resourceId, resourceType: "ontology-object" } : {})
          }
        }
      : {})
  };
}

function link(id: string, from: string, to: string, dataSource: string): OntologyRegistryResponse["links"][number] {
  return {
    id,
    label: id,
    from,
    to,
    cardinality: "one_to_many",
    description: `${id} description`,
    dataSources: [dataSource],
    resolverTools: [],
    implemented: true,
    kernel: platformDatasetKernelMetadataFromOntologyProjection({
      datasetId: dataSource,
      objectTypeId: from,
      sourceId: id,
      sourceSystem: "ontology_registry_test",
      evidence: [`ontology-link:${id}`]
    })
  };
}

function dataSource(id: string): OntologyRegistryResponse["dataSources"][number] {
  return {
    id,
    label: id,
    kind: id.startsWith("dataset:") ? "uploaded-dataset" : "windchill",
    status: "ready",
    description: `${id} description`,
    evidence: [],
    kernel: platformDatasetKernelMetadataFromOntologyProjection({
      datasetId: id,
      sourceId: id,
      sourceSystem: "ontology_registry_test",
      evidence: [`ontology-data-source:${id}`]
    })
  };
}

function queryPattern(
  id: string,
  startTypes: string[],
  traverses: string[]
): OntologyRegistryResponse["queryPatterns"][number] {
  return {
    id,
    label: id,
    description: `${id} description`,
    startTypes,
    traverses,
    tools: [],
    scenarioIds: [],
    status: "ready"
  };
}

function ontologyRegistry({
  validationOk = true
}: {
  validationOk?: boolean;
} = {}): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-05-24T00:00:00.000Z",
    version: "test-v1",
    summary: {
      nodeTypes: 1,
      linkTypes: 1,
      dataSources: 1,
      queryPatterns: 0,
      implementedLinks: 1,
      sampleNodes: 3
    },
    objectTypes: [
      {
        id: "Part",
        label: "Part",
        description: "Part registry",
        category: "engineering",
        primaryKey: "part_number",
        displayField: "part_number",
        dataSources: ["source.parts"],
        properties: [
          { id: "part_number", label: "Part number", type: "string", required: true, sourceField: "part_number" }
        ],
        tools: [],
        sampleCount: 3,
        kernel: platformDatasetKernelMetadataFromOntologyProjection({
          datasetId: "source.parts",
          objectTypeId: "Part",
          sourceId: "Part",
          sourceSystem: "ontology_registry_test",
          evidence: ["ontology-object-type:Part"]
        })
      }
    ],
    links: [
      {
        id: "part-to-document",
        label: "Part to document",
        from: "Part",
        to: "Document",
        cardinality: "one_to_many",
        description: "Part documents",
        dataSources: ["source.parts"],
        resolverTools: [],
        implemented: true,
        kernel: platformDatasetKernelMetadataFromOntologyProjection({
          datasetId: "source.parts",
          objectTypeId: "Part",
          sourceId: "part-to-document",
          sourceSystem: "ontology_registry_test",
          evidence: ["ontology-link:part-to-document"]
        })
      }
    ],
    dataSources: [
      {
        id: "source.parts",
        label: "Parts",
        kind: "windchill",
        status: "ready",
        description: "Parts source",
        evidence: []
      }
    ],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "config/ontology",
      mode: "configured_overlay",
      files: [
        { path: "object-types/Part.json", loaded: true, bytes: 100 }
      ],
      validation: {
        ok: validationOk,
        errors: validationOk ? [] : ["Missing relationship target."],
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
    gaps: ["Missing document relationship."],
    nextActions: ["Review ontology overlays."]
  };
}
