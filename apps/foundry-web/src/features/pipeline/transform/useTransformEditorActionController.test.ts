import { describe, expect, it } from "vitest";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { PipelineTransformStep } from "../core/pipelineTypes";
import { pipelineTransformEditorCommitFromSteps } from "./useTransformEditorActionController";

const columns: PipelinePreviewColumn[] = [
  { key: "oid", label: "Object ID", type: "CHAR" },
  { key: "number", label: "Number", type: "CHAR" }
];

describe("useTransformEditorActionController helpers", () => {
  it("builds a commit from the supplied steps instead of stale preview state", () => {
    const steps: PipelineTransformStep[] = [{
      id: "select-number",
      kind: "selectColumns",
      columnKey: "number",
      dropColumnKeys: ["number"]
    }];

    const commit = pipelineTransformEditorCommitFromSteps({
      columns,
      name: "clean WTPart snapshots",
      nodeId: "output:windchill-parts",
      rows: [
        ["OR:wt.part.WTPart:1", "PRT-001"],
        ["OR:wt.part.WTPart:2", "PRT-002"]
      ],
      steps,
      tableName: "WTPart snapshots"
    });

    expect(commit).toMatchObject({
      sourceNodeId: "output:windchill-parts",
      label: "clean WTPart snapshots",
      rowCount: 2
    });
    expect(commit?.columns).toEqual([{ key: "number", label: "Number", type: "CHAR" }]);
    expect(commit?.rows).toEqual([["PRT-001"], ["PRT-002"]]);
  });
});
