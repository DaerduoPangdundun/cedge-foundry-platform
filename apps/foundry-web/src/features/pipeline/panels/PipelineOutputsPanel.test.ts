import { describe, expect, it } from "vitest";
import type { PipelineNode } from "../core/pipelineTypes";
import { pipelineOutputDisplayLabel, pipelineOutputListMetric, pipelineOutputReadinessDetail } from "./PipelineOutputsPanel";
import { pipelineOutputConfigVisibleColumns, pipelineOutputObjectTypeId } from "./PipelineOutputConfigPanel";
import { pipelineDeploymentScopeSummary } from "./pipelineDeploymentPresentation";

function outputNode(patch: Partial<PipelineNode> = {}): PipelineNode {
  return {
    id: "output-1",
    kind: "output",
    label: "Output",
    status: "ready",
    payload: {
      target: "Output",
      syncs: [{ id: "sync-1" }, { id: "sync-2" }]
    },
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    },
    ...patch
  } as PipelineNode;
}

describe("PipelineOutputsPanel helpers", () => {
  it("uses sync contract counts for remote output nodes without local schemas", () => {
    expect(pipelineOutputListMetric(outputNode())).toEqual({ kind: "syncContracts", count: 2 });
  });

  it("uses mirror active rows and synced dataset labels for Data Connection mirror outputs", () => {
    const node = outputNode({
      label: "entityset:DataAdmin/Containers",
      payload: {
        target: "Containers, folders, lifecycle, and type-definition metadata",
        targetDatasetId: "dataset:project:data-connection-mirror",
        targetObjectTypeId: "entityset:DataAdmin/Containers",
        activeRowCount: 7,
        syncs: [{
          id: "sync-windchill-data-admin-metadata",
          sourceId: "source-windchill-wrs-core",
          name: "DataAdmin metadata",
          mode: "incremental",
          status: "ready",
          target: "Containers, folders, lifecycle, and type-definition metadata",
          description: "Windchill metadata",
          schedule: "manual",
          tools: [],
          blockers: []
        }]
      }
    });

    expect(pipelineOutputDisplayLabel(node)).toBe("entityset:DataAdmin/Containers");
    expect(pipelineOutputListMetric(node)).toEqual({ kind: "mirrorRows", count: 7 });
  });

  it("uses mapped columns only for materialized local output previews", () => {
    expect(pipelineOutputListMetric(outputNode({
      localPreview: {
        kind: "tabular",
        fileName: "clean.transform",
        sizeBytes: 128,
        datasetName: "clean",
        columns: [{ key: "Number", label: "Number", type: "String" }],
        rows: [],
        rowCount: 0
      }
    }))).toEqual({ kind: "columns", count: 1 });
  });

  it("explains partial output readiness from missing source object refs", () => {
    const node = outputNode({
      status: "partial",
      payload: {
        target: "DataAdmin metadata",
        syncs: [{
          id: "sync-data-admin",
          sourceId: "source-windchill",
          name: "DataAdmin metadata",
          mode: "incremental",
          status: "partial",
          target: "DataAdmin metadata",
          description: "Windchill DataAdmin metadata",
          schedule: "manual",
          tools: [],
          blockers: [],
          readiness: {
            availableObjectRefs: ["entityset:DataAdmin/Containers", "navigation:DataAdmin/Folders"],
            missingObjectRefs: ["entityset:DataAdmin/LifecycleStates", "entityset:DataAdmin/TypeDefinitions"],
            requiredObjectRefs: [],
            unknownDomains: []
          }
        }]
      }
    });
    const i18n = {
      t: (_key: string, values?: Record<string, string>) => `Missing: ${values?.objectRefs}`
    } as never;

    expect(pipelineOutputReadinessDetail(node, i18n)).toBe(
      "Missing: DataAdmin/LifecycleStates, DataAdmin/TypeDefinitions"
    );
  });

  it("filters output config columns across schema metadata", () => {
    const columns = [
      { key: "Number", label: "Number", type: "CHAR" },
      { key: "LifecycleState", label: "Lifecycle state", type: "TEXT", origin: "Windchill" },
      { key: "Owner", label: "Owner", type: "TEXT", sourceField: "PrincipalMgmt/Users" }
    ];

    expect(pipelineOutputConfigVisibleColumns(columns, "life").map((column) => column.key)).toEqual(["LifecycleState"]);
    expect(pipelineOutputConfigVisibleColumns(columns, "principal").map((column) => column.key)).toEqual(["Owner"]);
    expect(pipelineOutputConfigVisibleColumns(columns, " ").map((column) => column.key)).toEqual(["Number", "LifecycleState", "Owner"]);
  });

  it("resolves the declared object type instead of the pipeline resource for lineage navigation", () => {
    const node = outputNode({
      payload: {
        target: "Port calls",
        syncs: [],
        ontologyOutput: { objectTypeName: "Port call", objectTypeId: "PortCall" }
      }
    });

    expect(pipelineOutputObjectTypeId(node, null)).toBe("PortCall");
    expect(pipelineOutputObjectTypeId(node, {
      id: "output-1",
      sourceNodeId: "source-1",
      targetName: "Port calls",
      createdAt: "2026-08-01T00:00:00.000Z",
      preview: {
        kind: "tabular",
        fileName: "port-calls.csv",
        sizeBytes: 1,
        datasetName: "Port calls",
        columns: [],
        rows: [],
        rowCount: 0
      },
      ontologyOutput: { objectTypeName: "Port call", objectTypeId: "PortCallFromRecord" }
    })).toBe("PortCallFromRecord");
    expect(pipelineOutputObjectTypeId(outputNode(), null)).toBeNull();
  });

  it("summarizes persisted deployment package scope", () => {
    const i18n = {
      number: (value: number) => String(value),
      t: (key: string, values?: Record<string, string>) => `${key}:${values?.outputs ?? ""}:${values?.syncs ?? ""}:${values?.joins ?? ""}`
    } as never;

    expect(pipelineDeploymentScopeSummary({
      mode: "selectedOutputs",
      joinCount: 1,
      joinIds: ["join-1"],
      outputCount: 1,
      outputIds: ["output-1"],
      syncCount: 2,
      syncIds: ["sync-1", "sync-2"]
    }, i18n)).toBe("pipeline.deployPanel.selectedScopeSummary:1:2:1");
  });

});
