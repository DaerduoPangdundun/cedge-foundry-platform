import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi, MessageKey } from "../../../i18n";
import type { PipelineTransformStep } from "../core/pipelineTypes";
import { aggregateFunctionOptions, type AggregateFunctionOption } from "./pipelineTransformCatalog";
import { columnLabel, type AggregateFunction, type TransformDraft } from "./pipelineTransformDraftModel";

export function transformStepTitle(step: PipelineTransformStep, i18n: I18nApi): string {
  if (step.kind === "trimWhitespace") return i18n.t("pipeline.transform.function.trimWhitespace");
  if (step.kind === "constructOntologyGeoPoint") return i18n.t("pipeline.transform.function.constructOntologyGeoPoint");
  if (step.kind === "dropColumns") return i18n.t("pipeline.transform.function.dropColumns");
  if (step.kind === "selectColumns") return i18n.t("pipeline.transform.function.selectColumns");
  if (step.kind === "applyToMultipleColumns") return i18n.t("pipeline.transform.function.applyToMultipleColumns");
  if (step.kind === "filterRows") {
    return step.filterMode === "remove"
      ? i18n.t("pipeline.transform.filterRemoveSummary")
      : i18n.t("pipeline.transform.filterKeepSummary");
  }
  if (step.kind === "flattenStruct") return i18n.t("pipeline.transform.flattenStructSummary");
  if (step.kind === "concatenateStrings") return i18n.t("pipeline.transform.function.concatenateStrings");
  if (step.kind === "multiplyNumbers") return i18n.t("pipeline.transform.function.multiplyNumbers");
  if (step.kind === "aggregate") return i18n.t("pipeline.transform.function.aggregate");
  if (step.kind === "explodeArray") return i18n.t("pipeline.transform.function.explodeArray");
  if (step.kind === "splitString") return i18n.t("pipeline.transform.function.splitString");
  if (step.kind === "transformArrayElement") return i18n.t("pipeline.transform.function.transformArrayElement");
  if (step.kind === "arrayElementsToColumns") return i18n.t("pipeline.transform.function.arrayElementsToColumns");
  if (step.kind === "extractJsonRows") return i18n.t("pipeline.transform.function.extractJsonRows");
  if (step.kind === "extractTextFromImage") return i18n.t("pipeline.transform.function.extractTextFromImage");
  if (step.kind === "imageToEmbeddings") return i18n.t("pipeline.transform.function.imageToEmbeddings");
  if (step.kind === "batchInference") return "Batch inference";
  return i18n.t("pipeline.transform.castToType", { type: step.castType ?? "String" });
}

export function transformStepTargetLabel(step: PipelineTransformStep, activeColumns: PipelinePreviewColumn[], tableName: string): string {
  if (step.kind === "concatenateStrings") return step.outputColumnKey ?? "concat_strings";
  if (step.kind === "constructOntologyGeoPoint") return step.outputColumnKey ?? "ontologyGeoPoint";
  if (step.kind === "multiplyNumbers") return step.outputColumnKey ?? "multiply";
  if (step.kind === "aggregate") return step.outputColumnKey ?? `sum_${step.aggregateColumnKey ?? "rows"}`;
  if (step.kind === "explodeArray") return step.outputColumnKey ?? step.columnKey;
  if (step.kind === "splitString") return step.outputColumnKey ?? "split_string";
  if (step.kind === "transformArrayElement") return step.outputColumnKey ?? "transform_array_element";
  if (step.kind === "arrayElementsToColumns") return step.arrayElementOutputColumnKeys?.[0] ?? step.columnKey;
  if (step.kind === "extractJsonRows") return tableName;
  if (step.kind === "extractTextFromImage") return step.outputColumnKey ?? "extracted_content";
  if (step.kind === "imageToEmbeddings") return step.outputColumnKey ?? "embedding";
  if (step.kind === "batchInference") return step.modelName ?? "Model";
  return columnLabel(activeColumns, step.columnKey);
}

export function formattedTransformColumnList(columnKeys: string[], activeColumns: PipelinePreviewColumn[], i18n: I18nApi): string {
  const labels = columnKeys.map((columnKey) => columnLabel(activeColumns, columnKey));
  if (labels.length <= 2) return labels.join(labels.length === 2 ? ` ${i18n.t("pipeline.transform.and")} ` : "");
  return `${labels.slice(0, -1).join(", ")}, ${i18n.t("pipeline.transform.and")} ${labels[labels.length - 1]}`;
}

export function transformAggregateFunctionOption(id: string): AggregateFunctionOption {
  return aggregateFunctionOptions.find((option) => option.id === id) ?? aggregateFunctionOptions[0];
}

export function filterTransformAggregateFunctionOptions(query: string): AggregateFunctionOption[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return aggregateFunctionOptions;
  return aggregateFunctionOptions.filter((option) =>
    option.label.toLowerCase().includes(trimmed)
    || option.keywords.some((keyword) => keyword.includes(trimmed))
  );
}

export function transformAggregateFunctionLabel(value: AggregateFunction | ""): string {
  return aggregateFunctionOptions.find((option) => option.selectable === value)?.label ?? "";
}

export function sortAggregateExpressionColumns(activeColumns: PipelinePreviewColumn[]): PipelinePreviewColumn[] {
  return [...activeColumns].sort((left, right) => {
    const leftNumeric = left.type === "Double" || left.type === "Integer" || left.type === "Long";
    const rightNumeric = right.type === "Double" || right.type === "Integer" || right.type === "Long";
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    return left.label.localeCompare(right.label);
  });
}

export function aggregateOutputMode(activeColumns: PipelinePreviewColumn[], outputColumn: string): MessageKey {
  return activeColumns.some((column) => column.key === outputColumn) ? "pipeline.transform.replace" : "pipeline.transform.newColumn";
}

export function transformSchemaSummary(step: PipelineTransformStep): string {
  const fields = step.flattenFields ?? [];
  if (!fields.length) return "Struct{}";
  return `Struct{${fields.map((field) => `${field.key}: ${field.type}`).join(", ")}}`;
}

export function transformDraftTitle(draft: TransformDraft | null, i18n: I18nApi): string {
  if (!draft) return "";
  if (draft.kind === "trimWhitespace") return i18n.t("pipeline.transform.function.trimWhitespace");
  if (draft.kind === "constructOntologyGeoPoint") return i18n.t("pipeline.transform.function.constructOntologyGeoPoint");
  if (draft.kind === "filterRows") return i18n.t("pipeline.transform.function.filterRows");
  if (draft.kind === "flattenStruct") return i18n.t("pipeline.transform.function.flattenStruct");
  if (draft.kind === "concatenateStrings") return i18n.t("pipeline.transform.function.concatenateStrings");
  if (draft.kind === "multiplyNumbers") return i18n.t("pipeline.transform.function.multiplyNumbers");
  if (draft.kind === "aggregate") return i18n.t("pipeline.transform.function.aggregate");
  if (draft.kind === "dropColumns") return i18n.t("pipeline.transform.function.dropColumns");
  if (draft.kind === "selectColumns") return i18n.t("pipeline.transform.function.selectColumns");
  if (draft.kind === "applyToMultipleColumns") return i18n.t("pipeline.transform.function.applyToMultipleColumns");
  if (draft.kind === "explodeArray") return i18n.t("pipeline.transform.function.explodeArray");
  if (draft.kind === "splitString") return i18n.t("pipeline.transform.function.splitString");
  if (draft.kind === "transformArrayElement") return i18n.t("pipeline.transform.function.transformArrayElement");
  if (draft.kind === "arrayElementsToColumns") return i18n.t("pipeline.transform.function.arrayElementsToColumns");
  if (draft.kind === "extractJsonRows") return i18n.t("pipeline.transform.function.extractJsonRows");
  if (draft.kind === "extractTextFromImage") return i18n.t("pipeline.transform.function.extractTextFromImage");
  if (draft.kind === "imageToEmbeddings") return i18n.t("pipeline.transform.function.imageToEmbeddings");
  if (!draft.castType) return i18n.t("pipeline.transform.function.cast");
  return draft.castType === "Date"
    ? i18n.t("pipeline.transform.castToDate")
    : i18n.t("pipeline.transform.castToType", { type: draft.castType });
}
