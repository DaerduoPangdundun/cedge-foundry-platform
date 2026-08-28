import { describe, expect, it } from "vitest";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import {
  buildPipelineTransformEditorPreviewModel,
  pipelineTransformEditorSignature
} from "./pipelineTransformEditorPreviewModel";
import type { PipelineTransformStep } from "../core/pipelineTypes";

const columns: PipelinePreviewColumn[] = [
  { key: "amount", label: "Amount", type: "String" }
];

describe("pipelineTransformEditorPreviewModel", () => {
  it("builds committed and draft preview outputs while tracking dirty state", () => {
    const steps: PipelineTransformStep[] = [{
      id: "trim-amount",
      kind: "trimWhitespace",
      columnKey: "amount"
    }];
    const appliedSignature = pipelineTransformEditorSignature("Clean Orders", steps);

    const model = buildPipelineTransformEditorPreviewModel({
      appliedSignature,
      columns,
      draft: {
        kind: "cast",
        columnKey: "amount",
        castType: "Double",
        castFormats: [],
        previewApplied: true,
        timeZone: ""
      },
      name: "Clean Orders",
      previewTab: "output",
      rows: [[" 12.5 "], [" 7 "]],
      steps
    });

    expect(model.committedTransformed.rows).toEqual([["12.5"], ["7"]]);
    expect(model.transformed.columns[0]).toMatchObject({
      key: "amount",
      type: "Double"
    });
    expect(model.activeRows).toEqual(model.transformed.rows);
    expect(model.isDirty).toBe(false);
  });

  it("marks unpreviewed drafts and unapplied steps dirty", () => {
    const steps: PipelineTransformStep[] = [{
      id: "trim-amount",
      kind: "trimWhitespace",
      columnKey: "amount"
    }];

    expect(buildPipelineTransformEditorPreviewModel({
      appliedSignature: "",
      columns,
      draft: null,
      name: "Clean Orders",
      previewTab: "input",
      rows: [[" 12.5 "]],
      steps
    }).isDirty).toBe(true);
    expect(buildPipelineTransformEditorPreviewModel({
      appliedSignature: pipelineTransformEditorSignature("Clean Orders", []),
      columns,
      draft: {
        kind: "cast",
        columnKey: "amount",
        castType: "Double",
        castFormats: [],
        previewApplied: false,
        timeZone: ""
      },
      name: "Clean Orders",
      previewTab: "input",
      rows: [[" 12.5 "]],
      steps: []
    }).isDirty).toBe(true);
  });

  it("includes configurable array and split transform fields in the dirty signature", () => {
    const firstSignature = pipelineTransformEditorSignature("Parse table", [
      {
        id: "split-cells",
        kind: "splitString",
        columnKey: "content",
        splitPattern: "</td><td>",
        outputColumnKey: "split_string"
      },
      {
        id: "clean-cells",
        kind: "transformArrayElement",
        columnKey: "split_string",
        arrayElementFunction: "regexReplace",
        arrayElementPattern: "<td>",
        arrayElementReplacement: "",
        outputColumnKey: "transform_array_element"
      }
    ]);
    const secondSignature = pipelineTransformEditorSignature("Parse table", [
      {
        id: "split-cells",
        kind: "splitString",
        columnKey: "content",
        splitPattern: "</td><td>",
        outputColumnKey: "split_string"
      },
      {
        id: "clean-cells",
        kind: "transformArrayElement",
        columnKey: "split_string",
        arrayElementFunction: "regexReplace",
        arrayElementPattern: "</td>.*$",
        arrayElementReplacement: "",
        outputColumnKey: "transform_array_element"
      }
    ]);

    expect(firstSignature).not.toEqual(secondSignature);
  });

  it("includes both coordinate bindings in the dirty signature", () => {
    const step: PipelineTransformStep = {
      id: "point",
      kind: "constructOntologyGeoPoint",
      columnKey: "lat",
      latitudeColumnKey: "lat",
      longitudeColumnKey: "lon",
      outputColumnKey: "areaGeoPoint"
    };
    const changed = { ...step, longitudeColumnKey: "alternateLon" };
    expect(pipelineTransformEditorSignature("Geo", [step]))
      .not.toEqual(pipelineTransformEditorSignature("Geo", [changed]));
  });
});
