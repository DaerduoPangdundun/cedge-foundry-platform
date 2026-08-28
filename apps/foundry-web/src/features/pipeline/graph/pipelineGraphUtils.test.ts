import { describe, expect, it } from "vitest";
import {
  activeNodeRowCount,
  activeNodeOverlayStyles,
  activeNodeLocation,
  curvedEdgePath,
  defaultPipelineLocationLabels,
  isPipelineMaterializedOutputNode,
  pipelineOutputSyncIds
} from "./pipelineGraphUtils";
import type { PipelineNode } from "../core/pipelineTypes";

describe("pipelineGraphUtils", () => {
  it("shows local output nodes under pipeline outputs instead of their upstream preview file", () => {
    const outputNode: PipelineNode = {
      id: "local-output:local-transform:source-1",
      kind: "output",
      label: "clean Orders output",
      subtitle: "Not yet deployed",
      status: "ready",
      target: "clean Orders output",
      x: 70,
      y: 30,
      payload: {
        target: "clean Orders output",
        syncs: []
      },
      localPreview: {
        kind: "tabular",
        fileName: "clean_orders.transform",
        sizeBytes: 128,
        columns: [{ key: "id", label: "ID", type: "String" }],
        rows: [["A-1"]],
        rowCount: 1,
        datasetName: "clean Orders"
      },
      provenance: {
        sourceContract: "local_pipeline_output",
        confidence: "derived"
      }
    };

    expect(activeNodeLocation(outputNode, [], defaultPipelineLocationLabels)).toBe("/Pipeline outputs/clean Orders output");
    expect(isPipelineMaterializedOutputNode(outputNode)).toBe(true);
  });

  it("opens Data Connection output contracts before or after preview materialization", () => {
    const outputNode: PipelineNode = {
      id: "output:Parts",
      kind: "output",
      label: "Parts",
      subtitle: "2 sync contracts",
      status: "ready",
      target: "Parts",
      x: 70,
      y: 30,
      payload: {
        target: "Parts",
        syncs: [
          { id: "sync-a" },
          { id: "sync-b" }
        ]
      },
      localPreview: {
        kind: "tabular",
        fileName: "parts.csv",
        sizeBytes: 128,
        columns: [{ key: "id", label: "ID", type: "String" }],
        rows: [["A-1"]],
        rowCount: 1,
        datasetName: "Parts"
      },
      provenance: {
        sourceContract: "data_connection.sync.target",
        confidence: "derived"
      }
    } as PipelineNode;

    expect(isPipelineMaterializedOutputNode(outputNode)).toBe(true);
    expect(pipelineOutputSyncIds(outputNode)).toEqual(["sync-a", "sync-b"]);
    expect(isPipelineMaterializedOutputNode({ ...outputNode, localPreview: undefined })).toBe(true);
  });

  it("uses mirror active rows as the row count for Data Connection mirror outputs", () => {
    const outputNode: PipelineNode = {
      id: "output:Containers",
      kind: "output",
      label: "entityset:DataAdmin/Containers",
      subtitle: "7 active mirror rows | 1 sync contract",
      status: "ready",
      target: "Containers",
      x: 70,
      y: 30,
      payload: {
        target: "Containers",
        activeRowCount: 7,
        syncs: [{ id: "sync-windchill-data-admin-metadata" }]
      },
      provenance: {
        sourceContract: "data_connection.mirror.active_view",
        confidence: "derived"
      }
    } as PipelineNode;

    expect(activeNodeRowCount(outputNode)).toBe(7);
  });

  it("keeps the active node action menu attached to the right when the collapsed menu fits", () => {
    const node = {
      id: "output:Parts",
      kind: "output",
      label: "Parts",
      subtitle: "1 sync contract",
      status: "ready",
      target: "Parts",
      x: 72,
      y: 20,
      payload: { target: "Parts", syncs: [] },
      provenance: {
        sourceContract: "data_connection.sync.target",
        confidence: "derived"
      }
    } as PipelineNode;

    const styles = activeNodeOverlayStyles(node, {
      left: 202,
      right: 438,
      top: 148,
      bottom: 230,
      centerY: 189
    }, 500);

    expect(styles.menu).toMatchObject({
      left: "446px",
      top: "189px"
    });
    expect(styles.label).toMatchObject({
      left: "320px",
      maxWidth: "220px",
      top: "142px"
    });
  });

  it("uses adaptive cubic curves to keep branched nodes visually separated", () => {
    expect(curvedEdgePath(330, 150, 520, 490)).toBe(
      "M 330 150 C 469.6 150, 380.4 490, 520 490"
    );
    expect(curvedEdgePath(330, 150, 780, 230)).toBe(
      "M 330 150 C 573.6 150, 536.4 230, 780 230"
    );
  });
});
