import { describe, expect, it } from "vitest";
import {
  pipelineOutputDatasetResource,
  pipelineOutputObjectType,
  pipelineOutputObjectTypeCreateRequest,
  pipelinePreviewTableFromLocalPreview
} from "./pipelineOutputResourceAdapter";
import type { PipelineLocalOutputRecord } from "../core/pipelineTypes";

const output: PipelineLocalOutputRecord = {
  id: "local-output:join/orders",
  sourceNodeId: "join-1",
  targetName: "joined_orders",
  createdAt: "2026-06-02T00:00:00.000Z",
  preview: {
    kind: "tabular",
    fileName: "joined_orders.csv",
    sizeBytes: 64,
    columns: [
      { key: "order_id", label: "Order ID", type: "String" },
      { key: "amount", label: "Amount", type: "Double" },
      { key: "created_at", label: "Created At", type: "Timestamp" }
    ],
    rows: [["A-1", "42.5", "2026-06-02T00:00:00Z"]],
    rowCount: 1,
    datasetName: "joined_orders"
  }
};

describe("pipelineOutputResourceAdapter", () => {
  it("converts local pipeline previews into DatasetPreview tables", () => {
    expect(pipelinePreviewTableFromLocalPreview(output.preview)).toEqual({
      columns: [
        { id: "order_id", label: "Order ID", type: "string" },
        { id: "amount", label: "Amount", type: "double" },
        { id: "created_at", label: "Created At", type: "date" }
      ],
      rows: [{
        order_id: "A-1",
        amount: "42.5",
        created_at: "2026-06-02T00:00:00Z"
      }],
      totalRows: 1
    });
  });

  it("projects deployed local outputs into dataset resources", () => {
    const resource = pipelineOutputDatasetResource({
      output,
      pipelineName: "Orders pipeline",
      projectId: "project-1"
    });

    expect(resource).toMatchObject({
      resourceId: "ri.foundry.main.dataset.local-output-join-orders",
      projectId: "project-1",
      name: "joined_orders",
      resourceType: "upload-files",
      section: "datasetPreview",
      metadata: {
        source: "pipeline-output",
        sourcePipelineOutputId: output.id,
        updatedViaDisplay: "Orders pipeline"
      }
    });
    expect(resource?.files?.map((file) => file.fileName)).toEqual(["joined_orders.csv", "_schema.json"]);
    expect(pipelineOutputDatasetResource({ output, pipelineName: "Orders pipeline", projectId: null })).toBeNull();
  });

  it("does not fabricate a calculated row count for trained model outputs", () => {
    const resource = pipelineOutputDatasetResource({
      output,
      pipelineName: "Crop Yield Inference",
      projectId: "project-1",
      trainedModelOutput: true
    });

    expect(resource?.metadata?.calculatedRowCount).toBeUndefined();
  });

  it("projects ontology outputs into object types that can open in Ontology Manager", () => {
    const objectType = pipelineOutputObjectType({
      output: {
        ...output,
        preview: {
          ...output.preview,
          columns: [
            { key: "Embedding", label: "Embedding", type: "vector" },
            { key: "House Id", label: "House Id", type: "String" },
            { key: "Name", label: "Name", type: "String" }
          ],
          rows: [["vector", "H-1", "A-1"]]
        },
        ontologyOutput: {
          objectTypeName: "Haunted House",
          objectTypePluralName: "Haunted Houses",
          objectTypeId: "bdb3dd9c-302c-4290-8789-b565e9b6190c",
          icon: "office",
          color: "#d64b8a",
          primaryKeyColumnKey: "House Id",
          fields: [
            { columnKey: "Embedding", displayName: "Embedding", type: "vector" },
            { columnKey: "House Id", displayName: "House Id", type: "String", primaryKey: true },
            { columnKey: "Name", displayName: "Name", type: "String" }
          ]
        }
      },
      pipelineName: "Haunted House Data Cleaning",
      projectId: "demo-project"
    });

    expect(objectType).toMatchObject({
      id: "bdb3dd9c-302c-4290-8789-b565e9b6190c",
      name: "Haunted House",
      pluralName: "Haunted Houses",
      icon: "office",
      iconColor: "#d64b8a",
      primaryKey: "House Id",
      displayField: "Name",
      dataSources: ["dataset:demo-project:ri.foundry.main.dataset.local-output-join-orders"],
      sampleCount: 1,
      sampleIds: ["A-1"],
      projectBinding: {
        projectId: "demo-project",
        resourceType: "upload-files",
        source: "pipeline-output"
      }
    });
    expect(objectType?.properties.map((property) => [property.id, property.type, property.required])).toEqual([
      ["Embedding", "vector", false],
      ["House Id", "string", true],
      ["Name", "string", false]
    ]);
  });

  it("opens a concrete deployed output in the object wizard with its complete schema", () => {
    const request = pipelineOutputObjectTypeCreateRequest({
      output: {
        ...output,
        preview: {
          ...output.preview,
          columns: [
            { key: "snapshot_id", label: "Snapshot ID", type: "String" },
            { key: "queue_length", label: "Queue length", type: "Integer" }
          ],
          rows: [["S-1", "12"]]
        },
        ontologyOutput: {
          objectTypeName: "Queue snapshot",
          objectTypePluralName: "Queue snapshots",
          objectTypeId: "QueueSnapshot",
          primaryKeyColumnKey: "snapshot_id",
          fields: [
            { columnKey: "snapshot_id", displayName: "Snapshot ID", type: "String", primaryKey: true },
            { columnKey: "queue_length", displayName: "Queue length", type: "Integer" }
          ]
        }
      },
      pipelineName: "Singapore port readiness",
      projectId: "project-singapore",
      pipelineResourceId: "pipeline-vessel-positions",
      pipelineResourceType: "data-pipeline"
    });

    expect(request).toMatchObject({
      kind: "objectType",
      id: "QueueSnapshot",
      title: "Queue snapshot",
      pluralName: "Queue snapshots",
      primaryKey: "snapshot_id",
      generatedActionKinds: [],
      datasource: {
        id: "dataset:project-singapore:pipeline-vessel-positions",
        label: "joined_orders",
        status: "ready",
        coverage: ["snapshot_id", "queue_length"]
      },
      projectBinding: {
        projectId: "project-singapore",
        resourceId: "pipeline-vessel-positions",
        resourceType: "data-pipeline",
        resourceName: "Singapore port readiness",
        source: "pipeline-output"
      }
    });
    expect((request?.properties as Array<{ id: string }>).map((property) => property.id)).toEqual([
      "snapshot_id",
      "queue_length"
    ]);
  });

  it("uses valid original camelCase labels for auto-generated ontology properties", () => {
    const objectType = pipelineOutputObjectType({
      output: {
        ...output,
        preview: {
          ...output.preview,
          columns: [
            { key: "farmid", label: "farmId", type: "String" },
            { key: "countrycode", label: "countryCode", type: "String" },
            { key: "updatedat", label: "updatedAt", type: "Timestamp" }
          ],
          rows: [["DEMO-FARM-1", "SG", "2026-07-21T08:00:00Z"]]
        },
        ontologyOutput: {
          objectTypeName: "Farm",
          objectTypeId: "AquacultureFarm",
          primaryKeyColumnKey: "farmid"
        }
      },
      pipelineName: "Lim Shrimp demo",
      projectId: "project-singapore"
    });

    expect(objectType).toMatchObject({
      primaryKey: "farmId",
      properties: [
        { id: "farmId", sourceField: "farmId", required: true },
        { id: "countryCode", sourceField: "countryCode", required: false },
        { id: "updatedAt", sourceField: "updatedAt", required: false }
      ]
    });
  });
});
