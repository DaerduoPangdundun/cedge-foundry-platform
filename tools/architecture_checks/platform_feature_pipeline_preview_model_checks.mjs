export function checkPipelinePreviewModelBoundary(file, source, errors) {
  if (file === "apps/foundry-web/src/features/pipeline/controllers/usePipelinePreviewDockController.ts") {
    for (const token of [
      "../preview/pipelinePreviewDockModel",
      "buildPipelinePreviewDockModel",
      "type PreviewFilter",
      "type PreviewSort"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PreviewDock must consume the preview dock model instead of owning table/profile/sidebar projection (${token})`);
      }
    }
    for (const token of [
      "../preview/pipelinePreviewTableUtils",
      "../preview/pipelinePreviewProfileModel",
      "buildPipelinePreviewProfileModel",
      "profileRows",
      "sortRows",
      "valueFrequencies",
      "lengthBuckets",
      "previewColumnIndex",
      "isBlankCell",
      "function columnTypeIcon",
      "graphNodes.reduce",
      "const previewTabs"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: PreviewDock must not import or inline preview dock model projection helpers (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/preview/pipelinePreviewDockModel.ts") {
    for (const token of [
      "buildPipelinePreviewDockModel",
      "PipelinePreviewDockModel",
      "columnTypeIcon",
      "activeNodeLocation",
      "activeNodeRowCount",
      "compactLabel",
      "modelBatchInferenceStep",
      "buildPipelinePreviewProfileModel",
      "profileRows",
      "sortRows",
      "graphSummary",
      "previewTabs",
      "isBatchInferencePreview"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelinePreviewDockModel must own PreviewDock table, profile, sidebar, and tab projection (${token})`);
      }
    }
    for (const token of ["from \"react\"", "@blueprintjs", "navigator.clipboard", "window.", "useMemo", "useState", "useEffect"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelinePreviewDockModel must stay pure and independent from UI/runtime effects (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/transform/useTransformEditorViewController.ts") {
    for (const token of [
      "../preview/pipelinePreviewProfileModel",
      "buildPipelinePreviewProfileModel",
      "./pipelineTransformEditorPreviewModel",
      "buildPipelineTransformEditorPreviewModel"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: TransformEditor must consume preview profile and transform execution projection from split models (${token})`);
      }
    }
    for (const token of [
      "applyPipelineTransformSteps",
      "valueFrequencies",
      "lengthBuckets",
      "previewColumnIndex",
      "isBlankCell",
      "nonBlankPreviewProfileCount",
      "blankPreviewProfileCount",
      "needsTrimPreviewProfileCount",
      "JSON.stringify({",
      "draftPreviewStep",
      "new Map<string, number>()"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: TransformEditor must not import or inline low-level preview profiling, transform execution, or signature helpers (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/transform/pipelineTransformEditorPreviewModel.ts") {
    for (const token of [
      "buildPipelineTransformEditorPreviewModel",
      "pipelineTransformEditorSignature",
      "draftPreviewStepFromDraft",
      "applyPipelineTransformSteps",
      "activeColumns",
      "currentSignature",
      "isDirty"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: pipelineTransformEditorPreviewModel must own TransformEditor transform execution preview and dirty signature projection (${token})`);
      }
    }
    for (const token of ["from \"react\"", "@blueprintjs", "useMemo", "useState", "useEffect", "window.", "navigator.clipboard"]) {
      if (source.includes(token)) {
        errors.push(`${file}: pipelineTransformEditorPreviewModel must stay pure and independent from React, Blueprint, and browser effects (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/model-inference/useModelBatchInferenceEditorController.ts") {
    for (const token of [
      "./modelBatchInferenceModel",
      "./modelBatchInferenceExpressions",
      "modelInputParametersForStep",
      "automaticInputMappings",
      "sortColumnsForBatchInferenceParameter",
      "expressionOptionsForModelParameter"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: ModelBatchInferenceEditor must consume batch inference schema/mapping and expression catalog from split models (${token})`);
      }
    }
    for (const token of [
      "defaultModelInputParameters",
      "stringExpressionOptions",
      "numericExpressionOptions",
      "renameOutputParameters",
      "function modelPath",
      "function previewColumns",
      "function modelInputParametersForStep",
      "function modelOutputParameterIdsForStep",
      "function modelParameterTypeFromSchema",
      "function automaticInputMappings",
      "function columnMatchesParameter",
      "function normalizedColumnType",
      "function modelTypeGlyph",
      "function columnTypeGlyph"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: ModelBatchInferenceEditor must not inline batch inference schema, mapping, expression, or type compatibility helpers (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/model-inference/modelBatchInferenceModel.ts") {
    for (const token of [
      "defaultModelInputParameters",
      "modelBatchInferencePath",
      "previewColumnsForBatchInference",
      "modelInputParametersForStep",
      "modelOutputParameterIdsForStep",
      "automaticInputMappings",
      "sortColumnsForBatchInferenceParameter",
      "columnMatchesParameter",
      "normalizedColumnType"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: modelBatchInferenceModel must own schema, mapping, path, and type compatibility projection (${token})`);
      }
    }
    for (const token of ["from \"react\"", "@blueprintjs", "useMemo", "useState", "useEffect", "window.", "navigator.clipboard"]) {
      if (source.includes(token)) {
        errors.push(`${file}: modelBatchInferenceModel must stay pure and independent from React, Blueprint, and browser effects (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/pipeline/model-inference/modelBatchInferenceExpressions.ts") {
    for (const token of [
      "ModelExpressionOption",
      "stringExpressionOptions",
      "numericExpressionOptions",
      "expressionOptionsForModelParameter"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: modelBatchInferenceExpressions must own batch inference expression catalog (${token})`);
      }
    }
    for (const token of ["from \"react\"", "@blueprintjs", "useMemo", "useState", "useEffect", "window.", "navigator.clipboard"]) {
      if (source.includes(token)) {
        errors.push(`${file}: modelBatchInferenceExpressions must stay pure and independent from React, Blueprint, and browser effects (${token})`);
      }
    }
  }
}
