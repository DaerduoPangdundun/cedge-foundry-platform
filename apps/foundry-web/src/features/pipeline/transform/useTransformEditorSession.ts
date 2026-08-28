import type { PipelinePreviewColumn } from "#shared/pipeline";
import { useEffect, useState } from "react";
import type {
  PipelineLocalFilePreview,
  PipelineTransformStep
} from "../core/pipelineTypes";
import type {
  AggregateFunctionOption,
  TransformDefinition
} from "./pipelineTransformCatalog";
import {
  compileTransformDraft,
  isExpressionListDraft,
  preferredColumn,
  type ConcatenateExpressionDraft,
  type FilterConditionDraft,
  type TransformDraft
} from "./pipelineTransformDraftModel";
import type { TransformPreviewTab } from "./pipelineTransformEditorPreviewModel";

type BeginTransformInput = {
  activeColumns: PipelinePreviewColumn[];
  columns: PipelinePreviewColumn[];
  kind: TransformDefinition["id"];
  selectedPreviewColumnKey: string;
};

type GenerateSuggestedTransformInput = {
  activeColumns: PipelinePreviewColumn[];
  columns: PipelinePreviewColumn[];
  summary: string;
};

type ApplyDraftInput = {
  activeColumns: PipelinePreviewColumn[];
  columns: PipelinePreviewColumn[];
  jsonMustBeNonEmptyMessage: string;
  rows: string[][];
  sourceFilePreview?: PipelineLocalFilePreview;
};

export function useTransformEditorSession(nodeId: string) {
  const [previewTab, setPreviewTab] = useState<TransformPreviewTab>("input");
  const [query, setQuery] = useState("");
  const [steps, setSteps] = useState<PipelineTransformStep[]>([]);
  const [draft, setDraft] = useState<TransformDraft | null>(null);
  const [appliedSignature, setAppliedSignature] = useState("");
  const [expressionHelpId, setExpressionHelpId] = useState<string | null>(null);
  const [structValidation, setStructValidation] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [jsonExampleCollapsed, setJsonExampleCollapsed] = useState(false);
  const [generationSummary, setGenerationSummary] = useState("");
  const [previewRecomputing, setPreviewRecomputing] = useState(false);

  useEffect(() => {
    setPreviewTab("input");
    setQuery("");
    setSteps([]);
    setDraft(null);
    setAppliedSignature("");
    setExpressionHelpId(null);
    setStructValidation("");
    setSearchFocused(false);
    setJsonExampleCollapsed(false);
    setGenerationSummary("");
    setPreviewRecomputing(false);
  }, [nodeId]);

  useEffect(() => {
    if (!previewRecomputing) return undefined;
    const timer = window.setTimeout(() => setPreviewRecomputing(false), 520);
    return () => window.clearTimeout(timer);
  }, [previewRecomputing]);

  function beginTransform({
    activeColumns,
    columns,
    kind,
    selectedPreviewColumnKey
  }: BeginTransformInput): boolean {
    if (kind === "arrayFlatten" || kind === "joinArray" || kind === "dropDuplicates") return false;
    if (
      kind !== "trimWhitespace"
      && kind !== "cast"
      && kind !== "constructOntologyGeoPoint"
      && kind !== "filterRows"
      && kind !== "flattenStruct"
      && kind !== "concatenateStrings"
      && kind !== "multiplyNumbers"
      && kind !== "aggregate"
      && kind !== "dropColumns"
      && kind !== "selectColumns"
      && kind !== "applyToMultipleColumns"
      && kind !== "explodeArray"
      && kind !== "splitString"
      && kind !== "transformArrayElement"
      && kind !== "arrayElementsToColumns"
      && kind !== "extractJsonRows"
      && kind !== "extractTextFromImage"
      && kind !== "imageToEmbeddings"
    ) return false;
    const availableColumns = activeColumns.length ? activeColumns : columns;
    const selectedColumnKey = availableColumns.some((column) => column.key === selectedPreviewColumnKey)
      ? selectedPreviewColumnKey
      : "";
    const columnKey = kind === "extractJsonRows"
      ? "file"
      : kind === "extractTextFromImage"
        ? preferredColumn(availableColumns, "media_reference") || "media_reference"
      : kind === "imageToEmbeddings"
        ? preferredColumn(availableColumns, "media_reference") || "media_reference"
      : kind === "filterRows"
      ? ""
      : kind === "dropColumns"
        ? ""
      : kind === "selectColumns"
        ? ""
      : kind === "applyToMultipleColumns"
        ? ""
      : kind === "explodeArray"
        ? selectedColumnKey || preferredColumn(availableColumns, "extracted_content")
      : kind === "splitString"
        ? selectedColumnKey || preferredColumn(availableColumns, "content")
      : kind === "transformArrayElement"
        ? selectedColumnKey || preferredColumn(availableColumns, "split_string")
      : kind === "arrayElementsToColumns"
        ? selectedColumnKey || preferredColumn(availableColumns, "transform_array_element")
      : kind === "flattenStruct"
        ? selectedColumnKey || preferredColumn(availableColumns, "address")
      : kind === "concatenateStrings"
        ? selectedColumnKey || preferredColumn(availableColumns, "street")
      : kind === "multiplyNumbers"
          ? selectedColumnKey || preferredColumn(availableColumns, "products_price")
      : kind === "aggregate"
        ? selectedColumnKey || preferredColumn(availableColumns, "customer_id")
        : kind === "cast"
          ? selectedColumnKey
          : preferredColumn(availableColumns, "product_name");
    const firstCondition: FilterConditionDraft = {
      id: `condition-${Date.now()}`,
      columnKey: "",
      expressionQuery: "",
      filterValue: "",
      expressionOpen: false,
      operator: "equals",
      treatEmptyAsNull: true
    };
    setDraft({
      kind,
      columnKey,
      latitudeColumnKey: kind === "constructOntologyGeoPoint" ? preferredColumn(availableColumns, "latitude") : "",
      longitudeColumnKey: kind === "constructOntologyGeoPoint" ? preferredColumn(availableColumns, "longitude") : "",
      ontologyGeoPointOutputColumn: "areaGeoPoint",
      castType: "",
      castTypeOpen: false,
      castTypeQuery: "",
      castFormats: [],
      timeZone: "",
      generationSummary: "",
      previewApplied: false,
      expressionOpen: kind === "flattenStruct",
      expressionQuery: "",
      jsonInputColumnKey: "",
      filterValue: "",
      filterValueOpen: false,
      jsonInputOpen: false,
      operator: "equals",
      filterMode: "keep",
      conditionMode: "all",
      sampleJson: "",
      jsonSchema: "",
      maxDepth: 1,
      columnPrefix: "",
      separator: "_",
      flattenFields: kind === "extractJsonRows" ? [{ key: "", type: "String" }] : [],
      concatenateSeparator: "",
      concatenateExpressions: kind === "concatenateStrings" || kind === "multiplyNumbers"
        ? [
            {
              id: `concat-${Date.now()}-0`,
              kind: "column",
              columnKey: "",
              literalValue: "",
              parameterId: "",
              query: "",
              open: false,
              menuTab: "columns"
            },
            {
              id: `concat-${Date.now()}-1`,
              kind: "column",
              columnKey: "",
              literalValue: "",
              parameterId: "",
              query: "",
              open: false,
              menuTab: "columns"
            }
          ]
        : [],
      concatenateOutputColumn: kind === "multiplyNumbers" ? "multiply" : "concat_strings",
      nullOutputIfAnyInputNull: false,
      aggregateGroupColumnKeys: [],
      aggregateGroupQuery: "",
      aggregateGroupOpen: false,
      aggregateFunction: "",
      aggregateFunctionQuery: "",
      aggregateFunctionOpen: false,
      aggregateFunctionInfoId: "collectArray",
      aggregateColumnKey: "",
      aggregateExpressionQuery: "",
      aggregateExpressionOpen: false,
      aggregateOutputColumn: "",
      dropColumnKeys: kind === "dropColumns" && columnKey ? [columnKey] : [],
      dropColumnQuery: "",
      dropColumnOpen: false,
      multiColumnCastType: kind === "applyToMultipleColumns" ? "Double" : "",
      multiColumnRegexPattern: "",
      multiColumnRegexReplacement: "",
      keepUnmatchedColumns: true,
      explodeOutputColumn: kind === "explodeArray" ? columnKey : "",
      keepEmptyArrays: false,
      splitPattern: "",
      splitLimit: "",
      splitOutputColumn: "split_string",
      arrayElementFunction: "regexReplace",
      arrayElementExpressionColumn: "element",
      arrayElementPattern: "",
      arrayElementReplacement: "",
      arrayElementOutputColumn: "transform_array_element",
      arrayElementsToColumnsOutputColumns: ["column_1"],
      allowJsonMultiline: true,
      imageTextOcrMethod: "layoutAware",
      imageTextErrorHandling: "fail",
      imageTextOutputFormat: "textAndTables",
      imageTextOutputColumn: "extracted_content",
      imageEmbeddingModel: "Google SIGLIP 2",
      imageEmbeddingOutputMode: "simple",
      imageEmbeddingOutputColumn: "embedding",
      conditions: kind === "filterRows" ? [firstCondition] : []
    });
    setJsonExampleCollapsed(false);
    setStructValidation("");
    setGenerationSummary("");
    setPreviewTab("output");
    setQuery("");
    return true;
  }

  function generateSuggestedTransform({
    activeColumns,
    columns,
    summary
  }: GenerateSuggestedTransformInput) {
    const availableColumns = activeColumns.length ? activeColumns : columns;
    const unitsColumnKey = preferredColumn(availableColumns, "units");
    if (!unitsColumnKey) return;
    setDraft({
      kind: "cast",
      columnKey: unitsColumnKey,
      castType: "Double",
      castTypeOpen: false,
      castTypeQuery: "",
      castFormats: [],
      timeZone: "",
      generationSummary: summary,
      previewApplied: true,
      expressionOpen: false,
      expressionQuery: "",
      jsonInputColumnKey: "",
      filterValue: "",
      filterValueOpen: false,
      jsonInputOpen: false,
      operator: "equals",
      filterMode: "keep",
      conditionMode: "all",
      sampleJson: "",
      jsonSchema: "",
      maxDepth: 1,
      columnPrefix: "",
      separator: "_",
      flattenFields: [],
      concatenateSeparator: "",
      concatenateExpressions: [],
      concatenateOutputColumn: "concat_strings",
      nullOutputIfAnyInputNull: false,
      aggregateGroupColumnKeys: [],
      aggregateGroupQuery: "",
      aggregateGroupOpen: false,
      aggregateFunction: "",
      aggregateFunctionQuery: "",
      aggregateFunctionOpen: false,
      aggregateFunctionInfoId: "collectArray",
      aggregateColumnKey: "",
      aggregateExpressionQuery: "",
      aggregateExpressionOpen: false,
      aggregateOutputColumn: "",
      dropColumnKeys: [],
      dropColumnQuery: "",
      dropColumnOpen: false,
      multiColumnCastType: "",
      multiColumnRegexPattern: "",
      multiColumnRegexReplacement: "",
      keepUnmatchedColumns: true,
      explodeOutputColumn: "",
      keepEmptyArrays: false,
      splitPattern: "",
      splitLimit: "",
      splitOutputColumn: "split_string",
      arrayElementFunction: "regexReplace",
      arrayElementExpressionColumn: "element",
      arrayElementPattern: "",
      arrayElementReplacement: "",
      arrayElementOutputColumn: "transform_array_element",
      arrayElementsToColumnsOutputColumns: ["column_1"],
      allowJsonMultiline: true,
      imageTextOcrMethod: "layoutAware",
      imageTextErrorHandling: "fail",
      imageTextOutputFormat: "textAndTables",
      imageTextOutputColumn: "extracted_content",
      imageEmbeddingModel: "Google SIGLIP 2",
      imageEmbeddingOutputMode: "simple",
      imageEmbeddingOutputColumn: "embedding",
      conditions: []
    });
    setGenerationSummary(summary);
    setJsonExampleCollapsed(false);
    setStructValidation("");
    setPreviewTab("output");
    setPreviewRecomputing(true);
    setQuery("");
    setSearchFocused(false);
  }

  function applyDraft({
    activeColumns,
    columns,
    jsonMustBeNonEmptyMessage,
    rows,
    sourceFilePreview
  }: ApplyDraftInput) {
    if (!draft) return null;
    const result = compileTransformDraft({
      activeColumns,
      columns,
      draft,
      rows,
      sourceFilePreview
    });
    if (!result.ok) {
      if (result.validation === "jsonMustBeNonEmpty") setStructValidation(jsonMustBeNonEmptyMessage);
      return null;
    }
    setSteps((current) => [
      ...current,
      result.step
    ]);
    setGenerationSummary("");
    setDraft(null);
    setQuery("");
    setSearchFocused(false);
    setPreviewTab("output");
    if (result.clearStructValidation) setStructValidation("");
    if (result.recomputePreview) setPreviewRecomputing(true);
    return result.step;
  }

  function closeDraft() {
    if (draft?.previewApplied) setPreviewRecomputing(true);
    setDraft(null);
    setGenerationSummary("");
    setQuery("");
    setSearchFocused(false);
    setPreviewTab("output");
  }

  function updateFilterCondition(id: string, patch: Partial<FilterConditionDraft>) {
    setDraft((current) => current && current.kind === "filterRows"
      ? {
          ...current,
          conditions: current.conditions.map((condition) => condition.id === id ? { ...condition, ...patch } : condition)
        }
      : current);
  }

  function addFilterCondition() {
    setDraft((current) => {
      if (!current || current.kind !== "filterRows") return current;
      const lastCondition = current.conditions[current.conditions.length - 1];
      return {
        ...current,
        conditions: [
          ...current.conditions,
          {
            id: `condition-${Date.now()}-${current.conditions.length}`,
            columnKey: lastCondition?.columnKey ?? "",
            expressionQuery: lastCondition?.expressionQuery ?? "",
            filterValue: "",
            expressionOpen: false,
            operator: lastCondition?.operator ?? "isNull",
            treatEmptyAsNull: true
          }
        ]
      };
    });
  }

  function removeFilterCondition(id: string) {
    setDraft((current) => current && current.kind === "filterRows"
      ? { ...current, conditions: current.conditions.length > 1 ? current.conditions.filter((condition) => condition.id !== id) : current.conditions }
      : current);
  }

  function updateConcatenateExpression(id: string, patch: Partial<ConcatenateExpressionDraft>) {
    setDraft((current) => isExpressionListDraft(current)
      ? {
          ...current,
          concatenateExpressions: current.concatenateExpressions.map((expression) => expression.id === id ? { ...expression, ...patch } : expression)
        }
      : current);
  }

  function addConcatenateExpression() {
    setDraft((current) => isExpressionListDraft(current)
      ? {
          ...current,
          concatenateExpressions: [
            ...current.concatenateExpressions,
            {
              id: `concat-${Date.now()}-${current.concatenateExpressions.length}`,
              kind: "column",
              columnKey: "",
              literalValue: "",
              parameterId: "",
              query: "",
              open: true,
              menuTab: "columns"
            }
          ]
        }
      : current);
  }

  function removeConcatenateExpression(id: string) {
    setDraft((current) => isExpressionListDraft(current)
      ? { ...current, concatenateExpressions: current.concatenateExpressions.length > 1 ? current.concatenateExpressions.filter((expression) => expression.id !== id) : current.concatenateExpressions }
      : current);
  }

  function selectDropColumn(columnKey: string) {
    setDraft((current) => current && (current.kind === "dropColumns" || current.kind === "selectColumns" || current.kind === "applyToMultipleColumns")
      ? {
          ...current,
          dropColumnKeys: current.dropColumnKeys.includes(columnKey)
            ? current.dropColumnKeys.filter((currentColumnKey) => currentColumnKey !== columnKey)
            : [...current.dropColumnKeys, columnKey],
          dropColumnQuery: "",
          dropColumnOpen: true
        }
      : current);
  }

  function removeDropColumn(columnKey: string) {
    setDraft((current) => current && (current.kind === "dropColumns" || current.kind === "selectColumns" || current.kind === "applyToMultipleColumns")
      ? { ...current, dropColumnKeys: current.dropColumnKeys.filter((currentColumnKey) => currentColumnKey !== columnKey) }
      : current);
  }

  function selectAggregateGroupColumn(columnKey: string) {
    setDraft((current) => current && current.kind === "aggregate"
      ? {
          ...current,
          aggregateGroupColumnKeys: current.aggregateGroupColumnKeys.includes(columnKey)
            ? current.aggregateGroupColumnKeys.filter((currentColumnKey) => currentColumnKey !== columnKey)
            : [...current.aggregateGroupColumnKeys, columnKey],
          aggregateGroupQuery: "",
          aggregateGroupOpen: true
        }
      : current);
  }

  function removeAggregateGroupColumn(columnKey: string) {
    setDraft((current) => current && current.kind === "aggregate"
      ? { ...current, aggregateGroupColumnKeys: current.aggregateGroupColumnKeys.filter((currentColumnKey) => currentColumnKey !== columnKey), aggregateGroupOpen: true }
      : current);
  }

  function sortAggregateGroupColumns(compareColumnKeys: (left: string, right: string) => number) {
    setDraft((current) => current && current.kind === "aggregate"
      ? {
          ...current,
          aggregateGroupColumnKeys: [...current.aggregateGroupColumnKeys].sort(compareColumnKeys),
          aggregateGroupOpen: false
        }
      : current);
  }

  function selectAggregateFunction(option: AggregateFunctionOption) {
    if (!option.selectable) return;
    setDraft((current) => current && current.kind === "aggregate"
      ? {
          ...current,
          aggregateFunction: option.selectable ?? "",
          aggregateFunctionQuery: option.label,
          aggregateFunctionOpen: false,
          aggregateFunctionInfoId: option.id,
          aggregateGroupOpen: false,
          aggregateOutputColumn: current.aggregateOutputColumn || option.outputColumn || option.selectable || ""
        }
      : current);
  }

  return {
    addConcatenateExpression,
    addFilterCondition,
    appliedSignature,
    applyDraft,
    beginTransform,
    closeDraft,
    draft,
    expressionHelpId,
    generateSuggestedTransform,
    generationSummary,
    jsonExampleCollapsed,
    previewRecomputing,
    previewTab,
    query,
    searchFocused,
    setAppliedSignature,
    setDraft,
    setExpressionHelpId,
    setGenerationSummary,
    setJsonExampleCollapsed,
    setPreviewRecomputing,
    setPreviewTab,
    setQuery,
    setSearchFocused,
    setSteps,
    setStructValidation,
    removeConcatenateExpression,
    removeAggregateGroupColumn,
    removeDropColumn,
    removeFilterCondition,
    selectAggregateFunction,
    selectAggregateGroupColumn,
    selectDropColumn,
    sortAggregateGroupColumns,
    steps,
    structValidation,
    updateConcatenateExpression,
    updateFilterCondition
  };
}
