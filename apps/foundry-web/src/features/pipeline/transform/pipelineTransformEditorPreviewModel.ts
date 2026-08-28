import type { PipelineCustomFunctionDefinition, PipelineParameterDefinition, PipelinePreviewColumn } from "#shared/pipeline";
import { applyPipelineTransformSteps } from "../domain/pipelineTransforms";
import type { PipelineTransformStep } from "../core/pipelineTypes";
import type { TransformDraft } from "./pipelineTransformDraftModel";

export type TransformPreviewTab = "input" | "output";

export type PipelineTransformEditorPreviewDraft = Pick<
  TransformDraft,
  "castFormats" | "castType" | "columnKey" | "kind" | "latitudeColumnKey" | "longitudeColumnKey" | "ontologyGeoPointOutputColumn" | "previewApplied" | "timeZone"
>;

export type PipelineTransformEditorPreviewModel = {
  activeColumns: PipelinePreviewColumn[];
  activeRows: string[][];
  committedTransformed: {
    columns: PipelinePreviewColumn[];
    rows: string[][];
  };
  currentSignature: string;
  isDirty: boolean;
  transformed: {
    columns: PipelinePreviewColumn[];
    rows: string[][];
  };
};

function draftPreviewStepFromDraft(draft: PipelineTransformEditorPreviewDraft | null): PipelineTransformStep | null {
  if (!draft?.previewApplied || draft.kind !== "cast" || !draft.columnKey || !draft.castType) return null;
  return {
    id: `draft-${draft.kind}`,
    kind: "cast",
    columnKey: draft.columnKey,
    castType: draft.castType,
    ...(draft.castFormats.length ? { castFormats: draft.castFormats.filter((format) => format.trim()) } : {}),
    ...(draft.castType === "Timestamp" && draft.timeZone ? { timeZone: draft.timeZone } : {})
  };
}

export function pipelineTransformEditorSignature(name: string, steps: PipelineTransformStep[]): string {
  return JSON.stringify({
    name: name.trim(),
    steps: steps.map((step) => ({
      kind: step.kind,
      columnKey: step.columnKey,
      latitudeColumnKey: step.latitudeColumnKey ?? null,
      longitudeColumnKey: step.longitudeColumnKey ?? null,
      castType: step.castType ?? null,
      castFormats: step.castFormats ?? null,
      timeZone: step.timeZone ?? null,
      operator: step.operator ?? null,
      value: step.value ?? null,
      filterMode: step.filterMode ?? null,
      conditionMode: step.conditionMode ?? null,
      expressionValues: step.expressionValues ?? null,
      expressionFunction: step.expressionFunction ?? null,
      jsonInputColumnKey: step.jsonInputColumnKey ?? null,
      sourceFileName: step.sourceFileName ?? null,
      maxDepth: step.maxDepth ?? null,
      columnPrefix: step.columnPrefix ?? null,
      separator: step.separator ?? null,
      sourceColumnKeys: step.sourceColumnKeys ?? null,
      outputColumnKey: step.outputColumnKey ?? null,
      groupColumnKeys: step.groupColumnKeys ?? null,
      aggregateColumnKey: step.aggregateColumnKey ?? null,
      aggregateFunction: step.aggregateFunction ?? null,
      dropColumnKeys: step.dropColumnKeys ?? null,
      multiColumnKeys: step.multiColumnKeys ?? null,
      multiColumnFunction: step.multiColumnFunction ?? null,
      multiColumnCastType: step.multiColumnCastType ?? null,
      multiColumnRegexPattern: step.multiColumnRegexPattern ?? null,
      multiColumnRegexReplacement: step.multiColumnRegexReplacement ?? null,
      keepUnmatchedColumns: step.keepUnmatchedColumns ?? null,
      keepEmptyArrays: step.keepEmptyArrays ?? null,
      splitPattern: step.splitPattern ?? null,
      splitLimit: step.splitLimit ?? null,
      arrayElementFunction: step.arrayElementFunction ?? null,
      arrayElementPattern: step.arrayElementPattern ?? null,
      arrayElementReplacement: step.arrayElementReplacement ?? null,
      arrayElementOutputColumnKeys: step.arrayElementOutputColumnKeys ?? null,
      allowJsonMultiline: step.allowJsonMultiline ?? null,
      modelId: step.modelId ?? null,
      modelName: step.modelName ?? null,
      outputMode: step.outputMode ?? null,
      mediaMimeType: step.mediaMimeType ?? null,
      mediaSizeBytes: step.mediaSizeBytes ?? null,
      flattenFields: step.flattenFields ?? null,
      conditions: step.conditions ?? null
    }))
  });
}

export function buildPipelineTransformEditorPreviewModel({
  appliedSignature,
  columns,
  draft,
  name,
  previewTab,
  rows,
  steps,
  parameters = [],
  customFunctions = []
}: {
  appliedSignature: string;
  columns: PipelinePreviewColumn[];
  draft: PipelineTransformEditorPreviewDraft | null;
  name: string;
  previewTab: TransformPreviewTab;
  rows: string[][];
  steps: PipelineTransformStep[];
  parameters?: PipelineParameterDefinition[];
  customFunctions?: PipelineCustomFunctionDefinition[];
}): PipelineTransformEditorPreviewModel {
  const draftPreviewStep = draftPreviewStepFromDraft(draft);
  const previewSteps = draftPreviewStep ? [...steps, draftPreviewStep] : steps;
  const committedTransformed = applyPipelineTransformSteps(columns, rows, steps, { parameters, customFunctions });
  const transformed = applyPipelineTransformSteps(columns, rows, previewSteps, { parameters, customFunctions });
  const currentSignature = pipelineTransformEditorSignature(name, steps);
  return {
    activeColumns: previewTab === "output" ? transformed.columns : columns,
    activeRows: previewTab === "output" ? transformed.rows : rows,
    committedTransformed,
    currentSignature,
    isDirty: Boolean((draft && !draft.previewApplied) || (steps.length && appliedSignature !== currentSignature)),
    transformed
  };
}
