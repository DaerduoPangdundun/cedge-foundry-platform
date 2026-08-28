import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformObjectProviderRegistryResponse } from "#shared/objects";
import type { PipelineWorkspaceState } from "#shared/pipeline";
import {
  ontologyRegistryWithPipelineRuntimeMetadata,
  ontologyRegistryWithProviderRuntimeMetadata
} from "./ontology_runtime_metadata.js";

describe("ontology runtime metadata", () => {
  it("projects provider evidence onto query, storage, and schema status", () => {
    const result = ontologyRegistryWithProviderRuntimeMetadata(registry(), {
      ...providerRegistry(),
      providers: [{
        id: "provider-asset",
        objectTypeId: "Asset",
        dataSourceId: "source.assets",
        mode: "dataset",
        primaryKey: "asset_id",
        displayField: "asset_id",
        links: []
      }]
    });

    assert.deepEqual(result.objectTypes[0]?.runtime, {
      recordsPreviewAvailable: true,
      observedAt: "2026-08-02T00:00:00.000Z",
      objectStorageStatus: "ready",
      schemaStatus: "ready"
    });
  });

  it("preserves explicit runtime failures and does not invent storage for tool providers", () => {
    const source = registry();
    source.objectTypes[0]!.runtime = {
      objectStorageStatus: "failed",
      pipelineStages: [{ id: "ingest", status: "running" }]
    };
    const result = ontologyRegistryWithProviderRuntimeMetadata(source, {
      ...providerRegistry(),
      providers: [{
        id: "provider-asset",
        objectTypeId: "Asset",
        dataSourceId: "tool.assets",
        mode: "tool",
        primaryKey: "different_id",
        displayField: "different_label",
        links: []
      }]
    });

    assert.deepEqual(result.objectTypes[0]?.runtime, {
      objectStorageStatus: "failed",
      pipelineStages: [{ id: "ingest", status: "running" }],
      observedAt: "2026-08-02T00:00:00.000Z"
    });
  });

  it("leaves object types without provider evidence unchanged", () => {
    const source = registry();
    const result = ontologyRegistryWithProviderRuntimeMetadata(source, providerRegistry());
    assert.deepEqual(result, source);
  });

  it("projects a successful pipeline deployment onto its ontology output", () => {
    const result = ontologyRegistryWithPipelineRuntimeMetadata(registry(), new Map([
      ["Asset", {
        observedAt: "2026-08-02T01:00:00.000Z",
        workspace: pipelineWorkspace({
          deployment: {
            status: "succeeded",
            deployedAt: "2026-08-02T00:59:00.000Z",
            artifacts: [{
              targetId: "output-assets",
              nodeKind: "localOutput",
              datasetName: "assets",
              materializedAt: "2026-08-02T00:59:00.000Z",
              rowCount: 12,
              columns: [
                { key: "asset_id", label: "Asset id", type: "string" },
                { key: "status", label: "Status", type: "string" }
              ],
              rows: [],
              provenance: { provider: "test", sourceIds: [], syncIds: [], security: { markings: [] }, diagnostics: [] }
            }]
          }
        })
      }]
    ]));

    assert.deepEqual(result.objectTypes[0]?.runtime, {
      pipelineStages: [
        { id: "pipeline", status: "ready" },
        { id: "objectStorageV2", status: "ready" }
      ],
      objectStorageStatus: "ready",
      recordsPreviewAvailable: true,
      schemaStatus: "ready",
      observedAt: "2026-08-02T01:00:00.000Z"
    });
  });

  it("reports an in-progress pipeline without claiming materialized records", () => {
    const source = registry();
    source.objectTypes[0]!.runtime = { objectStorageStatus: "unknown" };
    const result = ontologyRegistryWithPipelineRuntimeMetadata(source, new Map([
      ["Asset", {
        observedAt: "2026-08-02T01:00:00.000Z",
        workspace: pipelineWorkspace({
          deployment: { status: "running" }
        })
      }]
    ]));

    assert.deepEqual(result.objectTypes[0]?.runtime, {
      objectStorageStatus: "unknown",
      pipelineStages: [{ id: "pipeline", status: "running" }],
      observedAt: "2026-08-02T01:00:00.000Z"
    });
  });
});

function pipelineWorkspace(overrides: Partial<PipelineWorkspaceState> = {}): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: { projectId: "project-one", resourceId: "pipeline-resource", resourceType: "data-pipeline" },
    layout: { nodes: [], edges: [], localDeploymentStatus: "idle" },
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [{
      id: "output-assets",
      sourceNodeId: "source-assets",
      targetName: "assets",
      createdAt: "2026-08-02T00:00:00.000Z",
      preview: { columns: [], rows: [] },
      ontologyOutput: { objectTypeName: "Asset", objectTypeId: "Asset" }
    }],
    ...overrides
  } as PipelineWorkspaceState;
}

function providerRegistry(): PlatformObjectProviderRegistryResponse {
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt: "2026-08-02T00:00:00.000Z",
    summary: { providers: 0, objectTypes: 0, dataSources: 0, links: 0, modes: {} },
    providers: []
  };
}

function registry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-08-02T00:00:00.000Z",
    version: "test",
    summary: { nodeTypes: 1, linkTypes: 0, dataSources: 1, queryPatterns: 0, implementedLinks: 0, sampleNodes: 0 },
    objectTypes: [{
      id: "Asset",
      label: "Asset",
      description: "Asset",
      category: "operations",
      primaryKey: "asset_id",
      displayField: "asset_id",
      dataSources: ["source.assets"],
      properties: [{ id: "asset_id", label: "Asset id", type: "string", required: true }],
      tools: []
    }],
    links: [],
    dataSources: [{
      id: "source.assets",
      label: "Assets",
      kind: "dataset",
      status: "ready",
      description: "Assets",
      evidence: []
    }],
    queryPatterns: [],
    sourceMappings: [],
    configuration: {
      configured: false,
      root: "",
      mode: "configuration_required",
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
