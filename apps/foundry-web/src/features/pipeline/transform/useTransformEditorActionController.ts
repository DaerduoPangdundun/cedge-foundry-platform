import type { PipelineCustomFunctionDefinition, PipelineParameterDefinition, PipelinePreviewColumn } from "#shared/pipeline";
import { pipelineCustomFunctionsFingerprint } from "#shared/pipeline_custom_functions";
import {
  pipelineParameterReferencesInStep,
  pipelineParametersFingerprint
} from "#shared/pipeline_parameters";
import type { I18nApi } from "../../../i18n";
import { applyPipelineTransformSteps } from "../domain/pipelineTransforms";
import type { PipelineLocalFilePreview, PipelineTransformStep } from "../core/pipelineTypes";
import type { TransformDefinition } from "./pipelineTransformCatalog";
import type { TransformDraft } from "./pipelineTransformDraftModel";
import { pipelineTransformEditorSignature } from "./pipelineTransformEditorPreviewModel";
import type { PipelineTransformEditorCommit } from "./pipelineTransformEditorTypes";

export function pipelineTransformEditorCommitFromSteps({
  columns,
  label,
  name,
  nodeId,
  rows,
  steps,
  tableName,
  parameters = [],
  customFunctions = []
}: {
  columns: PipelinePreviewColumn[];
  label?: string;
  name: string;
  nodeId: string;
  rows: string[][];
  steps: PipelineTransformStep[];
  tableName: string;
  parameters?: PipelineParameterDefinition[];
  customFunctions?: PipelineCustomFunctionDefinition[];
}): PipelineTransformEditorCommit | null {
  if (!steps.length) return null;
  const transformed = applyPipelineTransformSteps(columns, rows, steps, { parameters, customFunctions });
  const parameterized = steps.some((step) => pipelineParameterReferencesInStep(step).length);
  return {
    sourceNodeId: nodeId,
    label: (label ?? name.trim()) || tableName,
    steps,
    columns: transformed.columns,
    rows: transformed.rows,
    rowCount: transformed.rows.length,
    ...(parameterized ? { parameterDigest: pipelineParametersFingerprint(parameters) } : {}),
    ...(steps.some((step) => step.kind === "customFunction")
      ? { customFunctionDigest: pipelineCustomFunctionsFingerprint(customFunctions) }
      : {})
  };
}

export function useTransformEditorActionController({
  activeColumns,
  columns,
  committedTransformed,
  currentSignature,
  draft,
  draftRows,
  i18n,
  isDirty,
  name,
  nodeId,
  rows,
  parameters,
  customFunctions,
  selectedPreviewColumnKey,
  sourceFilePreview,
  steps,
  tableName,
  applyDraft,
  beginTransform,
  generateSuggestedTransform,
  onClose,
  onCommit,
  setAppliedSignature,
  setPreviewRecomputing
}: {
  activeColumns: PipelinePreviewColumn[];
  columns: PipelinePreviewColumn[];
  committedTransformed: {
    columns: PipelinePreviewColumn[];
    rows: string[][];
  };
  currentSignature: string;
  draft: TransformDraft | null;
  draftRows: string[][];
  i18n: I18nApi;
  isDirty: boolean;
  name: string;
  nodeId: string;
  rows: string[][];
  parameters: PipelineParameterDefinition[];
  customFunctions: PipelineCustomFunctionDefinition[];
  selectedPreviewColumnKey: string;
  sourceFilePreview?: PipelineLocalFilePreview;
  steps: PipelineTransformStep[];
  tableName: string;
  applyDraft: (input: {
    activeColumns: PipelinePreviewColumn[];
    columns: PipelinePreviewColumn[];
    jsonMustBeNonEmptyMessage: string;
    rows: string[][];
    sourceFilePreview?: PipelineLocalFilePreview;
  }) => PipelineTransformStep | null;
  beginTransform: (input: {
    activeColumns: PipelinePreviewColumn[];
    columns: PipelinePreviewColumn[];
    kind: TransformDefinition["id"];
    selectedPreviewColumnKey: string;
  }) => boolean;
  generateSuggestedTransform: (input: {
    activeColumns: PipelinePreviewColumn[];
    columns: PipelinePreviewColumn[];
    summary: string;
  }) => void;
  onClose: () => void;
  onCommit: (commit: PipelineTransformEditorCommit) => void;
  setAppliedSignature: (signature: string) => void;
  setPreviewRecomputing: (recomputing: boolean) => void;
}) {
  function openTransform(kind: TransformDefinition["id"]) {
    beginTransform({
      activeColumns,
      columns,
      kind,
      selectedPreviewColumnKey
    });
  }

  function generateTransformSuggestion() {
    generateSuggestedTransform({
      activeColumns,
      columns,
      summary: i18n.t("pipeline.transform.generateUnitsDoubleSummary")
    });
  }

  function applyCurrentDraft() {
    return applyDraft({
      activeColumns,
      columns,
      jsonMustBeNonEmptyMessage: i18n.t("pipeline.transform.jsonMustBeNonEmpty"),
      rows: draftRows,
      sourceFilePreview
    });
  }

  function commitTransform(committedSteps = steps) {
    if (!committedSteps.length) return;
    const commitCandidate = committedSteps === steps
      ? {
          sourceNodeId: nodeId,
          label: name.trim() || tableName,
          steps: committedSteps,
          columns: committedTransformed.columns,
          rows: committedTransformed.rows,
          rowCount: committedTransformed.rows.length,
          ...(committedSteps.some((step) => pipelineParameterReferencesInStep(step).length)
            ? { parameterDigest: pipelineParametersFingerprint(parameters) }
            : {}),
          ...(committedSteps.some((step) => step.kind === "customFunction")
            ? { customFunctionDigest: pipelineCustomFunctionsFingerprint(customFunctions) }
            : {})
        }
      : pipelineTransformEditorCommitFromSteps({
          columns,
          name,
          nodeId,
          rows,
          steps: committedSteps,
          tableName,
          parameters,
          customFunctions
        });
    const commit = commitCandidate?.columns.length || !activeColumns.length
      ? commitCandidate
      : pipelineTransformEditorCommitFromSteps({
          columns: activeColumns,
          name,
          nodeId,
          rows: draftRows,
          steps: committedSteps,
          tableName,
          parameters,
          customFunctions
        });
    if (!commit) return;
    const signature = committedSteps === steps
      ? currentSignature
      : pipelineTransformEditorSignature(name, committedSteps);
    onCommit(commit);
    setAppliedSignature(signature);
    setPreviewRecomputing(true);
  }

  function handleApplyAll() {
    if (draft) {
      const step = applyCurrentDraft();
      if (step) commitTransform([...steps, step]);
      return;
    }
    commitTransform();
  }

  function handleClose() {
    if (steps.length && isDirty) commitTransform();
    onClose();
  }

  return {
    applyCurrentDraft,
    generateTransformSuggestion,
    handleApplyAll,
    handleClose,
    openTransform
  };
}
