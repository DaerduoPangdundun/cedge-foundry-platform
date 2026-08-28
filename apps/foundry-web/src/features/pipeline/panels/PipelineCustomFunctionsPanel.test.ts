import { describe, expect, it } from "vitest";
import type {
  PipelineCustomFunctionDefinition,
  PipelineTransformStep
} from "#shared/pipeline";
import {
  pipelineCustomFunctionDefinitionFromDraft,
  pipelineCustomFunctionDraftFromDefinition,
  pipelineCustomFunctionDraftFromTransformSelection
} from "./PipelineCustomFunctionsPanel";

const savedSteps: PipelineTransformStep[] = [{
  id: "step-trim",
  kind: "trimWhitespace",
  columnKey: "vessel_name"
}];

describe("PipelineCustomFunctionsPanel", () => {
  it("preserves the steps of an existing custom transform when it is edited and saved", () => {
    const definition: PipelineCustomFunctionDefinition = {
      id: "normalize-vessel",
      kind: "transform",
      name: "Normalize vessel",
      description: "Reusable cleanup",
      arguments: [],
      steps: savedSteps
    };

    const draft = pipelineCustomFunctionDraftFromDefinition(definition);
    const saved = pipelineCustomFunctionDefinitionFromDraft({
      ...draft,
      description: "Updated description"
    });

    expect(saved).toEqual({
      ...definition,
      description: "Updated description"
    });
  });

  it("replaces preserved steps only after a source transform is explicitly selected", () => {
    const definition: PipelineCustomFunctionDefinition = {
      id: "normalize-vessel",
      kind: "transform",
      name: "Normalize vessel",
      arguments: [],
      steps: savedSteps
    };
    const replacementSteps: PipelineTransformStep[] = [{
      id: "step-cast",
      kind: "cast",
      columnKey: "imo",
      castType: "String"
    }];

    const saved = pipelineCustomFunctionDefinitionFromDraft(
      {
        ...pipelineCustomFunctionDraftFromDefinition(definition),
        selectedStepIds: replacementSteps.map((step) => step.id)
      },
      replacementSteps
    );

    expect(saved?.kind).toBe("transform");
    if (saved?.kind === "transform") expect(saved.steps).toEqual(replacementSteps);
  });

  it("saves only the selected transform boards while preserving their source order", () => {
    const steps: PipelineTransformStep[] = [{
      id: "step-trim",
      kind: "trimWhitespace",
      columnKey: "vessel_name"
    }, {
      id: "step-cast",
      kind: "cast",
      columnKey: "imo",
      castType: "String"
    }, {
      id: "step-drop",
      kind: "dropColumns",
      columnKey: "",
      dropColumnKeys: ["internal_id"]
    }];
    const draft = pipelineCustomFunctionDraftFromDefinition({
      id: "normalize-vessel",
      kind: "transform",
      name: "Normalize vessel",
      arguments: [],
      steps
    });

    const saved = pipelineCustomFunctionDefinitionFromDraft({
      ...draft,
      selectedStepIds: ["step-drop", "step-trim"]
    }, steps);

    expect(saved?.kind).toBe("transform");
    if (saved?.kind === "transform") {
      expect(saved.steps.map((step) => step.id)).toEqual(["step-trim", "step-drop"]);
    }
  });

  it("prefills a custom transform from selected graph boards in graph order", () => {
    const draft = pipelineCustomFunctionDraftFromTransformSelection([{
      id: "transform-1",
      sourceNodeId: "source",
      label: "Clean",
      createdAt: "2026-07-30T00:00:00.000Z",
      steps: [savedSteps[0]!],
      preview: {
        kind: "tabular",
        fileName: "clean.csv",
        sizeBytes: 0,
        datasetName: "clean",
        columns: [],
        rows: [],
        rowCount: 0
      }
    }, {
      id: "transform-2",
      sourceNodeId: "transform-1",
      label: "Cast",
      createdAt: "2026-07-30T00:00:00.000Z",
      steps: [{
        id: "step-cast",
        kind: "cast",
        columnKey: "imo",
        castType: "String"
      }],
      preview: {
        kind: "tabular",
        fileName: "cast.csv",
        sizeBytes: 0,
        datasetName: "cast",
        columns: [],
        rows: [],
        rowCount: 0
      }
    }]);

    expect(draft.kind).toBe("transform");
    expect(draft.sourceTransformIds).toEqual(["transform-1", "transform-2"]);
    expect(draft.selectedStepIds).toEqual(["step-trim", "step-cast"]);
  });
});
