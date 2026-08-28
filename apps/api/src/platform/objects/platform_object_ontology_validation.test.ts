import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord
} from "../../core/runtime/platform_runtime_services.js";
import { validatePlatformObjectRecordsAgainstOntology } from "./platform_object_ontology_validation.js";

describe("platform object ontology validation", () => {
  it("accepts dynamic Data Connection mirror providers for target ontology object types", () => {
    const records: PlatformObjectRecord[] = [{
      objectTypeId: "platform.AIModel",
      objectId: "source-row-1",
      displayName: "Forecast model",
      properties: {
        sourcePrimaryKey: "source-row-1",
        displayName: "Forecast model"
      },
      source: {
        dataSourceId: "data-connection:mirror:platform.AIModel",
        providerId: "data-connection.mirror.platform.AIModel",
        recordId: "source-row-1"
      }
    }];

    const result = validatePlatformObjectRecordsAgainstOntology(
      records,
      ontologyRegistry(),
      providerRegistry({
        id: "data-connection.mirror.platform.AIModel",
        objectTypeId: "platform.AIModel",
        dataSourceId: "data-connection:mirror:platform.AIModel",
        primaryKey: "sourcePrimaryKey",
        displayField: "displayName"
      })
    );

    assert.equal(result.ok, true);
    assert.equal(result.summary.errors, 0);
    assert.equal(result.summary.warnings, 0);
  });

  it("matches project-scoped dataset providers to the object type that declares their data source", () => {
    const dataSourceId = "dataset:project-one:data-connection-mirror-project-one-windchill-containers";
    const result = validatePlatformObjectRecordsAgainstOntology(
      [{
        objectTypeId: "entityset:DataAdmin/Containers",
        objectId: "container-one",
        displayName: "Container one",
        properties: {
          containerId: "container-one",
          name: "Container one"
        },
        source: {
          dataSourceId,
          providerId: "ontology.dataset.entityset-DataAdmin-Containers.project-one.windchill-containers",
          recordId: "container-one"
        }
      }],
      scopedDatasetOntologyRegistry(),
      providerRegistry({
        id: "ontology.dataset.entityset-DataAdmin-Containers.project-one.windchill-containers",
        objectTypeId: "entityset:DataAdmin/Containers",
        dataSourceId,
        primaryKey: "containerId",
        displayField: "name"
      })
    );

    assert.equal(result.ok, true);
    assert.equal(result.summary.errors, 0);
    assert.equal(result.summary.warnings, 0);
  });

  it("keeps strict data-source declarations for ordinary project datasets", () => {
    const ontology = scopedDatasetOntologyRegistry();
    const ordinaryDataSourceId = "dataset:project-one:ordinary-dataset";
    ontology.dataSources.push({
      id: ordinaryDataSourceId,
      label: "Ordinary dataset",
      kind: "uploaded-dataset",
      status: "ready",
      description: "An ordinary project dataset",
      evidence: ["test"]
    });

    const result = validatePlatformObjectRecordsAgainstOntology(
      [],
      ontology,
      providerRegistry({
        id: "ordinary-project-dataset-provider",
        objectTypeId: "entityset:DataAdmin/Containers",
        dataSourceId: ordinaryDataSourceId,
        primaryKey: "containerId",
        displayField: "name"
      })
    );

    assert.equal(result.ok, true);
    assert.deepEqual(result.issues.map((issue) => issue.field), ["dataSources"]);
  });

  it("keeps strict ontology checks for ordinary providers", () => {
    const result = validatePlatformObjectRecordsAgainstOntology(
      [],
      ontologyRegistry(),
      providerRegistry({
        id: "ordinary-provider",
        objectTypeId: "platform.AIModel",
        dataSourceId: "unknown-source",
        primaryKey: "sourcePrimaryKey",
        displayField: "title"
      })
    );

    assert.equal(result.ok, false);
    assert.deepEqual(result.issues.map((issue) => issue.field), [
      "dataSources",
      "properties",
      "properties",
      "properties",
      "properties"
    ]);
  });
});

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-03T00:00:00.000Z",
    version: "test",
    summary: {
      nodeTypes: 1,
      linkTypes: 0,
      dataSources: 1,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [{
      id: "platform.AIModel",
      label: "AI model",
      description: "Registered AI model",
      category: "platform",
      primaryKey: "assetId",
      displayField: "displayName",
      dataSources: ["platform-model-registry"],
      properties: [
        { id: "assetId", label: "Asset ID", type: "string", required: true },
        { id: "displayName", label: "Display name", type: "string", required: true }
      ],
      tools: []
    }],
    links: [],
    dataSources: [{
      id: "platform-model-registry",
      label: "Platform model registry",
      kind: "registry",
      status: "ready",
      description: "Model metadata registry",
      evidence: ["test"]
    }],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "test",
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
    nextActions: []
  };
}

function scopedDatasetOntologyRegistry(): OntologyRegistryResponse {
  const base = ontologyRegistry();
  const projectOneDataSourceId = "dataset:project-one:data-connection-mirror-project-one-windchill-containers";
  const projectTwoDataSourceId = "dataset:project-two:data-connection-mirror-project-two-windchill-containers";
  return {
    ...base,
    summary: {
      ...base.summary,
      nodeTypes: 2,
      dataSources: 2
    },
    objectTypes: [
      {
        ...base.objectTypes[0]!,
        id: "entityset:DataAdmin/Containers",
        primaryKey: "containerId",
        displayField: "name",
        dataSources: [projectOneDataSourceId],
        properties: [
          { id: "containerId", label: "Container ID", type: "string", required: true },
          { id: "name", label: "Name", type: "string", required: true }
        ],
        projectId: "project-one",
        resourceId: "data-connection-mirror-project-one-windchill-containers",
        resourceType: "dataset",
        projectBinding: {
          projectId: "project-one",
          resourceId: "data-connection-mirror-project-one-windchill-containers",
          resourceType: "dataset"
        }
      },
      {
        ...base.objectTypes[0]!,
        id: "entityset:DataAdmin/Containers",
        primaryKey: "otherContainerId",
        displayField: "otherName",
        dataSources: [projectTwoDataSourceId],
        properties: [
          { id: "otherContainerId", label: "Other container ID", type: "string", required: true },
          { id: "otherName", label: "Other name", type: "string", required: true }
        ],
        projectId: "project-two",
        resourceId: "data-connection-mirror-project-two-windchill-containers",
        resourceType: "dataset",
        projectBinding: {
          projectId: "project-two",
          resourceId: "data-connection-mirror-project-two-windchill-containers",
          resourceType: "dataset"
        }
      }
    ],
    dataSources: [projectOneDataSourceId, projectTwoDataSourceId].map((id) => ({
      id,
      label: id,
      kind: "uploaded-dataset",
      status: "ready" as const,
      description: "Project-scoped mirrored dataset",
      evidence: ["test"]
    }))
  };
}

function providerRegistry(
  provider: Omit<PlatformObjectProviderRegistryResponse["providers"][number], "mode" | "links">
): PlatformObjectProviderRegistryResponse {
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt: "2026-07-03T00:00:00.000Z",
    summary: {
      providers: 1,
      objectTypes: 1,
      dataSources: 1,
      links: 0,
      modes: { dataset: 1 }
    },
    providers: [{
      ...provider,
      mode: "dataset",
      links: []
    }]
  };
}
