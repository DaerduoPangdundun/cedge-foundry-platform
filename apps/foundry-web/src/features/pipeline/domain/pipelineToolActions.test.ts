import { describe, expect, it } from "vitest";
import {
  pipelineToolActionIsUnavailable,
  pipelineToolActionPlan,
  pipelineToolActionResetPlan,
  pipelineToolActionSteps
} from "./pipelineToolActions";
import type {
  PipelineLocalFilePreview,
  PipelineNode
} from "../core/pipelineTypes";

describe("pipelineToolActions", () => {
  it("keeps only the active tool surface open during reset", () => {
    expect(pipelineToolActionResetPlan("join")).toEqual({
      closeActionMenu: true,
      closeModelPicker: true,
      closeOutputTypeMenu: true,
      clearJoinState: false,
      clearTransformEditor: true
    });
    expect(pipelineToolActionResetPlan("trainedModel").closeModelPicker).toBe(false);
    expect(pipelineToolActionResetPlan("addOutput").closeOutputTypeMenu).toBe(false);
    expect(pipelineToolActionResetPlan("transform").clearTransformEditor).toBe(false);
  });

  it("plans output actions with the same fallbacks as the builder flow", () => {
    expect(pipelineToolActionSteps({
      actionId: "addOutput",
      hasActiveNode: true,
      origin: "nodeMenu",
      pipelineStarted: true
    })).toEqual([
      { kind: "openOutputTypeMenu" }
    ]);
    expect(pipelineToolActionSteps({
      actionId: "addPipelineOutput",
      hasActiveNode: false,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([
      { kind: "openOutputTypeMenu" }
    ]);
  });

  it("guards active-node actions and maps special actions", () => {
    expect(pipelineToolActionSteps({
      actionId: "select",
      hasActiveNode: true,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "noop" }]);
    expect(pipelineToolActionSteps({
      actionId: "join",
      hasActiveNode: false,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "activeNodeRequiredNotice", actionId: "join" }]);
    expect(pipelineToolActionSteps({
      actionId: "transform",
      hasActiveNode: false,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "activeNodeRequiredNotice", actionId: "transform" }]);
    expect(pipelineToolActionSteps({
      actionId: "remove",
      hasActiveNode: false,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "activeNodeRequiredNotice", actionId: "remove" }]);
    expect(pipelineToolActionSteps({
      actionId: "remove",
      hasActiveNode: true,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "removeActiveNode" }]);
    expect(pipelineToolActionSteps({
      actionId: "transform",
      hasActiveNode: true,
      origin: "overlay",
      pipelineStarted: true
    })).toEqual([
      { kind: "openTransformEditor" },
      { kind: "activeNodeRequiredNotice", actionId: "transform" }
    ]);
    expect(pipelineToolActionSteps({
      actionId: "split",
      hasActiveNode: true,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([
      { kind: "openTransformEditor", initialKind: "splitString" },
      { kind: "activeNodeRequiredNotice", actionId: "split" }
    ]);
    expect(pipelineToolActionSteps({
      actionId: "split",
      hasActiveNode: false,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "activeNodeRequiredNotice", actionId: "split" }]);
    expect(pipelineToolActionSteps({
      actionId: "addData",
      hasActiveNode: false,
      origin: "toolbar",
      pipelineStarted: false
    })).toEqual([{ kind: "startWelcomeFoundryData" }]);
    expect(pipelineToolActionSteps({
      actionId: "addData",
      hasActiveNode: true,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "openDataSelection" }]);
  });

  it("routes visible but unconnected canvas tools to an unavailable notice", () => {
    for (const actionId of ["text", "useLlm", "generate"] as const) {
      expect(pipelineToolActionIsUnavailable(actionId)).toBe(true);
      expect(pipelineToolActionSteps({
        actionId,
        hasActiveNode: true,
        origin: "toolbar",
        pipelineStarted: true
      })).toEqual([{ kind: "toolUnavailableNotice", actionId }]);
    }
    expect(pipelineToolActionIsUnavailable("transform")).toBe(false);
    expect(pipelineToolActionIsUnavailable("join")).toBe(false);
    expect(pipelineToolActionIsUnavailable("union")).toBe(false);
    expect(pipelineToolActionSteps({
      actionId: "union",
      hasActiveNode: true,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([
      { kind: "startUnionDraft" },
      { kind: "activeNodeRequiredNotice", actionId: "union" }
    ]);
    expect(pipelineToolActionIsUnavailable("explain")).toBe(false);
  });

  it("disables add-output action for nodes that cannot produce another output", () => {
    expect(pipelineToolActionIsUnavailable("addOutput", node("source:orders", {
      localPreview: preview()
    }))).toBe(false);
    expect(pipelineToolActionIsUnavailable("addOutput", node("output:orders", {
      kind: "output",
      localPreview: preview()
    }))).toBe(true);
    expect(pipelineToolActionIsUnavailable("addOutput", node("source:doc"))).toBe(true);
  });

  it("routes explain to the runtime assist drawer", () => {
    expect(pipelineToolActionSteps({
      actionId: "explain",
      hasActiveNode: false,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "openAssistExplain" }]);
  });

  it("tries batch inference selection before opening the model picker", () => {
    expect(pipelineToolActionSteps({
      actionId: "trainedModel",
      hasActiveNode: true,
      origin: "nodeMenu",
      pipelineStarted: true
    })).toEqual([
      { kind: "selectBatchInferenceFromActiveNode" },
      { kind: "openModelPicker" }
    ]);
    expect(pipelineToolActionSteps({
      actionId: "trainedModel",
      hasActiveNode: true,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([
      { kind: "selectBatchInferenceFromActiveNode" },
      { kind: "openModelPicker" }
    ]);
    expect(pipelineToolActionSteps({
      actionId: "trainedModel",
      hasActiveNode: false,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "activeNodeRequiredNotice", actionId: "trainedModel" }]);
    expect(pipelineToolActionSteps({
      actionId: "parameters",
      hasActiveNode: true,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "openParametersPanel" }]);
    expect(pipelineToolActionSteps({
      actionId: "customFunctions",
      hasActiveNode: true,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([{ kind: "openCustomFunctionsPanel" }]);
  });

  it("builds a full ordered effect plan before the React adapter runs", () => {
    expect(pipelineToolActionPlan({
      actionId: "join",
      hasActiveNode: true,
      origin: "toolbar",
      pipelineStarted: true
    })).toEqual([
      { kind: "closeActionMenu" },
      { kind: "closeModelPicker" },
      { kind: "closeOutputTypeMenu" },
      { kind: "clearTransformEditor" },
      { kind: "startJoinDraft" },
      { kind: "activeNodeRequiredNotice", actionId: "join" }
    ]);
    expect(pipelineToolActionPlan({
      actionId: "trainedModel",
      hasActiveNode: true,
      origin: "nodeMenu",
      pipelineStarted: true
    })).toEqual([
      { kind: "closeActionMenu" },
      { kind: "closeOutputTypeMenu" },
      { kind: "clearJoinState" },
      { kind: "clearTransformEditor" },
      { kind: "selectBatchInferenceFromActiveNode" },
      { kind: "openModelPicker" }
    ]);
  });
});

function node(id: string, patch: Partial<PipelineNode> = {}): PipelineNode {
  return {
    id,
    kind: "source",
    label: id,
    payload: {},
    status: "ready",
    ...patch
  } as PipelineNode;
}

function preview(): PipelineLocalFilePreview {
  return {
    columns: [],
    datasetName: "orders",
    fileName: "orders.csv",
    kind: "tabular",
    rowCount: 0,
    rows: [],
    sizeBytes: 0
  };
}
