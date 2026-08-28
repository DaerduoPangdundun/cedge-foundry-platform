import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import {
  structExpressionDefinitions,
  type StructExpressionDefinition
} from "./pipelineTransformCatalog";
import {
  buildJsonSchema,
  columnLabel,
  firstJsonSample,
  inferFieldsFromJsonSample,
  type FilterConditionDraft,
  type TransformDraft
} from "./pipelineTransformDraftModel";

export function useTransformEditorDraftController({
  activeColumns,
  columns,
  draft,
  rows,
  setDraft,
  setJsonExampleCollapsed,
  setStructValidation,
  sortAggregateGroupColumns
}: {
  activeColumns: PipelinePreviewColumn[];
  columns: PipelinePreviewColumn[];
  draft: TransformDraft | null;
  rows: string[][];
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
  setJsonExampleCollapsed: (collapsed: boolean) => void;
  setStructValidation: (validation: string) => void;
  sortAggregateGroupColumns: (compare: (left: string, right: string) => number) => void;
}) {
  function filterExpressionColumns(condition: FilterConditionDraft) {
    const trimmed = condition.expressionQuery.trim().toLowerCase();
    if (!trimmed) return columns;
    return columns.filter((column) =>
      column.key.toLowerCase().includes(trimmed) || column.label.toLowerCase().includes(trimmed)
    );
  }

  function filteredStructExpressions() {
    const trimmed = draft?.expressionQuery.trim().toLowerCase() ?? "";
    if (!trimmed) {
      return structExpressionDefinitions.filter((definition) => !definition.id.startsWith("parse"));
    }
    return structExpressionDefinitions.filter((definition) =>
      definition.label.toLowerCase().includes(trimmed)
      || definition.keywords.some((keyword) => keyword.includes(trimmed))
    );
  }

  function selectStructExpression(definition: StructExpressionDefinition) {
    if (!definition.selectable) return;
    setDraft((current) => {
      if (!current || current.kind !== "flattenStruct") return current;
      return {
        ...current,
        expressionFunction: definition.selectable,
        expressionOpen: false,
        expressionQuery: "",
        sampleJson: "",
        jsonSchema: "",
        flattenFields: []
      };
    });
  }

  function pasteJsonSample() {
    setDraft((current) => {
      if (!current || current.kind !== "flattenStruct") return current;
      const sample = firstJsonSample(rows, columns, current.jsonInputColumnKey || current.columnKey);
      const fields = inferFieldsFromJsonSample(sample);
      return {
        ...current,
        sampleJson: sample,
        flattenFields: fields.length ? fields : current.flattenFields,
        jsonSchema: fields.length ? buildJsonSchema(fields) : current.jsonSchema
      };
    });
  }

  function generateJsonSchema() {
    const collapseExampleAfterGenerate = draft?.kind === "extractJsonRows";
    setDraft((current) => {
      if (!current || (current.kind !== "flattenStruct" && current.kind !== "extractJsonRows")) return current;
      const sample = current.sampleJson || (current.kind === "flattenStruct" ? firstJsonSample(rows, columns, current.jsonInputColumnKey || current.columnKey) : "");
      const fields = inferFieldsFromJsonSample(sample);
      return {
        ...current,
        sampleJson: current.sampleJson || sample,
        flattenFields: fields.length ? fields : current.flattenFields,
        jsonSchema: fields.length ? buildJsonSchema(fields) : current.jsonSchema
      };
    });
    if (collapseExampleAfterGenerate) setJsonExampleCollapsed(true);
  }

  function prettifyJsonSample() {
    setDraft((current) => {
      if (!current || current.kind !== "extractJsonRows") return current;
      try {
        return { ...current, sampleJson: JSON.stringify(JSON.parse(current.sampleJson), null, 2) };
      } catch {
        return current;
      }
    });
  }

  function sortAggregateGroupsByLabel() {
    sortAggregateGroupColumns((left, right) =>
      columnLabel(activeColumns, left).localeCompare(columnLabel(activeColumns, right))
    );
  }

  function selectJsonInputColumn(columnKey: string) {
    const sample = firstJsonSample(rows, columns, columnKey);
    const fields = inferFieldsFromJsonSample(sample);
    setDraft((current) => current && current.kind === "flattenStruct"
      ? {
          ...current,
          jsonInputColumnKey: columnKey,
          jsonInputOpen: false,
          sampleJson: current.sampleJson || sample,
          flattenFields: current.flattenFields.length ? current.flattenFields : fields,
          jsonSchema: current.jsonSchema || (fields.length ? buildJsonSchema(fields) : current.jsonSchema)
        }
      : current);
    setStructValidation("");
  }

  return {
    filteredStructExpressions,
    filterExpressionColumns,
    generateJsonSchema,
    pasteJsonSample,
    prettifyJsonSample,
    selectJsonInputColumn,
    selectStructExpression,
    sortAggregateGroupsByLabel
  };
}
