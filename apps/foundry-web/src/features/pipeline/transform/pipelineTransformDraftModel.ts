import type {
  PipelinePreviewColumn,
  PipelineTransformExpressionValue
} from "#shared/pipeline";
import type {
  PipelineLocalFilePreview,
  PipelineTransformCastType,
  PipelineTransformStep
} from "../core/pipelineTypes";

export type FilterOperator = "equals" | "notEquals" | "contains" | "startsWith" | "endsWith" | "regexFind" | "regexMatch" | "isNull" | "isNotNull";
export type StructExpressionFunction = "parseJsonString";
export type AggregateFunction = NonNullable<PipelineTransformStep["aggregateFunction"]>;

export type FlattenFieldDraft = {
  key: string;
  type: string;
};

export type ConcatenateExpressionDraft = {
  id: string;
  kind: "column" | "literal" | "parameter";
  columnKey: string;
  literalValue: string;
  parameterId: string;
  query: string;
  open: boolean;
  menuTab: "columns" | "value" | "parameters";
};

export type FilterConditionDraft = {
  id: string;
  columnKey: string;
  expressionQuery: string;
  filterValue: string;
  expressionOpen: boolean;
  operator: FilterOperator;
  treatEmptyAsNull: boolean;
  customFunctionId?: string;
  customFunctionArguments?: Record<string, PipelineTransformExpressionValue>;
};

export type TransformDraft = {
  kind: "trimWhitespace" | "cast" | "constructOntologyGeoPoint" | "filterRows" | "flattenStruct" | "concatenateStrings" | "multiplyNumbers" | "aggregate" | "dropColumns" | "selectColumns" | "applyToMultipleColumns" | "explodeArray" | "splitString" | "transformArrayElement" | "arrayElementsToColumns" | "extractJsonRows" | "extractTextFromImage" | "imageToEmbeddings";
  columnKey: string;
  latitudeColumnKey?: string;
  longitudeColumnKey?: string;
  ontologyGeoPointOutputColumn?: string;
  castType: PipelineTransformCastType | "";
  castTypeOpen: boolean;
  castTypeQuery: string;
  castFormats: string[];
  timeZone: string;
  generationSummary: string;
  previewApplied: boolean;
  expressionOpen: boolean;
  expressionQuery: string;
  expressionFunction?: StructExpressionFunction;
  jsonInputColumnKey: string;
  filterValue: string;
  filterValueOpen: boolean;
  jsonInputOpen: boolean;
  operator: FilterOperator;
  filterMode: "keep" | "remove";
  conditionMode: "all" | "any";
  sampleJson: string;
  jsonSchema: string;
  maxDepth: number;
  columnPrefix: string;
  separator: string;
  flattenFields: FlattenFieldDraft[];
  concatenateSeparator: string;
  concatenateExpressions: ConcatenateExpressionDraft[];
  concatenateOutputColumn: string;
  nullOutputIfAnyInputNull: boolean;
  aggregateGroupColumnKeys: string[];
  aggregateGroupQuery: string;
  aggregateGroupOpen: boolean;
  aggregateFunction: AggregateFunction | "";
  aggregateFunctionQuery: string;
  aggregateFunctionOpen: boolean;
  aggregateFunctionInfoId: string;
  aggregateColumnKey: string;
  aggregateExpressionQuery: string;
  aggregateExpressionOpen: boolean;
  aggregateOutputColumn: string;
  dropColumnKeys: string[];
  dropColumnQuery: string;
  dropColumnOpen: boolean;
  multiColumnCastType: PipelineTransformCastType | "";
  multiColumnRegexPattern: string;
  multiColumnRegexReplacement: string;
  keepUnmatchedColumns: boolean;
  explodeOutputColumn: string;
  keepEmptyArrays: boolean;
  splitPattern: string;
  splitLimit: string;
  splitOutputColumn: string;
  arrayElementFunction: "regexReplace";
  arrayElementExpressionColumn: string;
  arrayElementPattern: string;
  arrayElementReplacement: string;
  arrayElementOutputColumn: string;
  arrayElementsToColumnsOutputColumns: string[];
  allowJsonMultiline: boolean;
  imageTextOcrMethod: "imageOcr" | "layoutAware";
  imageTextErrorHandling: "fail" | "skip";
  imageTextOutputFormat: "text" | "textAndTables" | "fullExtract";
  imageTextOutputColumn: string;
  imageEmbeddingModel: string;
  imageEmbeddingOutputMode: "simple" | "withErrors";
  imageEmbeddingOutputColumn: string;
  conditions: FilterConditionDraft[];
};

export type CompileTransformDraftResult =
  | {
      ok: true;
      step: PipelineTransformStep;
      clearStructValidation?: boolean;
      recomputePreview?: boolean;
    }
  | {
      ok: false;
      validation?: "jsonMustBeNonEmpty";
    };

export function isExpressionListDraft(draft: TransformDraft | null): draft is TransformDraft & { kind: "concatenateStrings" | "multiplyNumbers" } {
  return draft?.kind === "concatenateStrings" || draft?.kind === "multiplyNumbers";
}

export function preferredColumn(columns: PipelinePreviewColumn[], preferredKey: string): string {
  const normalized = preferredKey.trim().toLowerCase();
  return columns.find((column) => column.key === preferredKey || column.label === preferredKey)?.key
    ?? (normalized
      ? columns.find((column) => column.key.toLowerCase().includes(normalized) || column.label.toLowerCase().includes(normalized))?.key
      : undefined)
    ?? columns[0]?.key
    ?? "";
}

export function columnLabel(columns: PipelinePreviewColumn[], key: string): string {
  return columns.find((column) => column.key === key)?.label ?? key;
}

export function parseJsonObject(value: string): Record<string, unknown> | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function fieldTypeFromValue(value: unknown): string {
  if (value === null || value === undefined) return "String";
  if (Array.isArray(value)) return "Array";
  if (typeof value === "number") return Number.isInteger(value) ? "Long" : "Double";
  if (typeof value === "boolean") return "Boolean";
  if (typeof value === "object") return "Struct";
  return "String";
}

export function inferFieldsFromJsonSample(sample: string): FlattenFieldDraft[] {
  const parsed = parseJsonObject(sample);
  if (!parsed) return [];
  return Object.entries(parsed).map(([key, value]) => ({ key, type: fieldTypeFromValue(value) }));
}

export function buildJsonSchema(fields: FlattenFieldDraft[]): string {
  if (!fields.length) return "";
  const properties = fields.reduce<Record<string, { type: string }>>((accumulator, field) => {
    accumulator[field.key] = { type: field.type.toLowerCase() === "long" || field.type.toLowerCase() === "double" ? "number" : field.type.toLowerCase() };
    return accumulator;
  }, {});
  return JSON.stringify({ type: "object", properties }, null, 2);
}

export function firstJsonSample(rows: string[][], columns: PipelinePreviewColumn[], columnKey: string): string {
  const columnIndex = columns.findIndex((column) => column.key === columnKey);
  if (columnIndex < 0) return "";
  return rows.map((row) => row[columnIndex] ?? "").find((value) => Boolean(parseJsonObject(value))) ?? "";
}

function validActiveColumnKeys(columns: PipelinePreviewColumn[]): Set<string> {
  return new Set(columns.map((column) => column.key));
}

export function compileTransformDraft({
  activeColumns,
  columns,
  draft,
  rows,
  sourceFilePreview,
  timestamp = Date.now()
}: {
  activeColumns: PipelinePreviewColumn[];
  columns: PipelinePreviewColumn[];
  draft: TransformDraft;
  rows: string[][];
  sourceFilePreview?: PipelineLocalFilePreview;
  timestamp?: number;
}): CompileTransformDraftResult {
  const stepId = `${draft.kind}-${timestamp}`;
  if (draft.kind === "constructOntologyGeoPoint") {
    const latitudeColumnKey = draft.latitudeColumnKey?.trim() ?? "";
    const longitudeColumnKey = draft.longitudeColumnKey?.trim() ?? "";
    const outputColumnKey = draft.ontologyGeoPointOutputColumn?.trim() ?? "";
    const activeColumnKeys = validActiveColumnKeys(activeColumns);
    if (
      !latitudeColumnKey
      || !longitudeColumnKey
      || latitudeColumnKey === longitudeColumnKey
      || !activeColumnKeys.has(latitudeColumnKey)
      || !activeColumnKeys.has(longitudeColumnKey)
      || !outputColumnKey
    ) return { ok: false };
    return {
      ok: true,
      step: {
        id: stepId,
        kind: "constructOntologyGeoPoint",
        columnKey: latitudeColumnKey,
        latitudeColumnKey,
        longitudeColumnKey,
        outputColumnKey
      },
      recomputePreview: true
    };
  }
  if (draft.kind === "extractTextFromImage") {
    const mediaReferenceColumnKey = draft.columnKey || preferredColumn(activeColumns, "media_reference") || "media_reference";
    return {
      ok: true,
      step: {
        id: stepId,
        kind: "extractTextFromImage",
        columnKey: mediaReferenceColumnKey,
        outputColumnKey: draft.imageTextOutputColumn || "extracted_content",
        ocrMethod: draft.imageTextOcrMethod,
        imageTextOutputFormat: draft.imageTextOutputFormat,
        outputMode: draft.imageTextErrorHandling === "skip" ? "withErrors" : "simple",
        sourceFileName: sourceFilePreview?.fileName,
        mediaMimeType: sourceFilePreview?.mimeType,
        mediaSizeBytes: sourceFilePreview?.sizeBytes,
        ocrBlocks: sourceFilePreview?.ocrBlocks
      },
      recomputePreview: true
    };
  }

  if (draft.kind === "imageToEmbeddings") {
    const mediaReferenceColumnKey = draft.columnKey || preferredColumn(activeColumns, "media_reference") || "media_reference";
    return {
      ok: true,
      step: {
        id: stepId,
        kind: "imageToEmbeddings",
        columnKey: mediaReferenceColumnKey,
        modelId: "google-siglip2",
        modelName: draft.imageEmbeddingModel || "Google SIGLIP 2",
        outputColumnKey: draft.imageEmbeddingOutputColumn || "embedding",
        outputMode: draft.imageEmbeddingOutputMode,
        sourceFileName: sourceFilePreview?.fileName,
        mediaMimeType: sourceFilePreview?.mimeType,
        mediaSizeBytes: sourceFilePreview?.sizeBytes
      },
      recomputePreview: true
    };
  }

  if (draft.kind === "extractJsonRows") {
    const flattenFields = draft.flattenFields.filter((field) => field.key.trim());
    if (!draft.sampleJson.trim() || !flattenFields.length) return { ok: false };
    return {
      ok: true,
      step: {
        id: stepId,
        kind: "extractJsonRows",
        columnKey: sourceFilePreview?.fileName ?? "file",
        sampleJson: draft.sampleJson,
        sourceJsonText: sourceFilePreview?.contentText,
        sourceFileName: sourceFilePreview?.fileName,
        jsonSchema: draft.jsonSchema || buildJsonSchema(flattenFields),
        flattenFields,
        allowJsonMultiline: draft.allowJsonMultiline
      },
      clearStructValidation: true,
      recomputePreview: true
    };
  }

  if (draft.kind === "flattenStruct") {
    if (!draft.jsonInputColumnKey) return { ok: false, validation: "jsonMustBeNonEmpty" };
    const sample = draft.sampleJson || firstJsonSample(rows, columns, draft.jsonInputColumnKey || draft.columnKey);
    const flattenFields = draft.flattenFields.length ? draft.flattenFields : inferFieldsFromJsonSample(sample);
    if (!draft.columnKey || !flattenFields.length) return { ok: false, validation: "jsonMustBeNonEmpty" };
    return {
      ok: true,
      step: {
        id: stepId,
        kind: "flattenStruct",
        columnKey: draft.jsonInputColumnKey,
        expressionFunction: draft.expressionFunction ?? "parseJsonString",
        jsonInputColumnKey: draft.jsonInputColumnKey,
        sampleJson: sample,
        jsonSchema: draft.jsonSchema || buildJsonSchema(flattenFields),
        maxDepth: draft.maxDepth,
        columnPrefix: draft.columnPrefix,
        separator: draft.separator,
        flattenFields
      },
      clearStructValidation: true,
      recomputePreview: true
    };
  }

  if (draft.kind === "concatenateStrings" || draft.kind === "multiplyNumbers") {
    const expressionValues: NonNullable<PipelineTransformStep["expressionValues"]> =
      draft.concatenateExpressions.flatMap<NonNullable<PipelineTransformStep["expressionValues"]>[number]>((expression) => {
      if (expression.kind === "column" && expression.columnKey) {
        return [{ kind: "column", columnKey: expression.columnKey }];
      }
      if (expression.kind === "literal") {
        return [{ kind: "literal", value: expression.literalValue }];
      }
      if (expression.kind === "parameter" && expression.parameterId) {
        return [{ kind: "parameter", parameterId: expression.parameterId }];
      }
      return [];
    });
    if (!expressionValues.length) return { ok: false };
    const sourceColumnKeys = expressionValues.flatMap((expression) =>
      expression.kind === "column" ? [expression.columnKey] : []);
    const kind = draft.kind;
    const fallbackColumnKey = activeColumns[0]?.key ?? columns[0]?.key ?? "";
    if (!sourceColumnKeys.length && !fallbackColumnKey) return { ok: false };
    return {
      ok: true,
      step: {
        id: stepId,
        kind,
        columnKey: sourceColumnKeys[0] ?? fallbackColumnKey,
        ...(kind === "concatenateStrings" ? { separator: draft.concatenateSeparator } : {}),
        sourceColumnKeys,
        expressionValues,
        outputColumnKey: draft.concatenateOutputColumn || (kind === "multiplyNumbers" ? "multiply" : "concat_strings")
      },
      recomputePreview: true
    };
  }

  if (draft.kind === "aggregate") {
    const activeColumnKeys = validActiveColumnKeys(activeColumns);
    const typedGroupColumnKey = draft.aggregateGroupQuery ? preferredColumn(activeColumns, draft.aggregateGroupQuery) : "";
    const groupColumnKeys = Array.from(new Set([
      ...draft.aggregateGroupColumnKeys,
      ...(typedGroupColumnKey ? [typedGroupColumnKey] : [])
    ])).filter((columnKey) => activeColumnKeys.has(columnKey));
    const aggregateColumnKey = draft.aggregateColumnKey || preferredColumn(activeColumns, draft.aggregateExpressionQuery || "revenue");
    if (!groupColumnKeys.length || !aggregateColumnKey) return { ok: false };
    const aggregateFunction = draft.aggregateFunction || "sum";
    const defaultOutputColumnKey = aggregateFunction === "sum" ? aggregateColumnKey : `${aggregateFunction}_${aggregateColumnKey}`;
    return {
      ok: true,
      step: {
        id: stepId,
        kind: "aggregate",
        columnKey: groupColumnKeys[0],
        groupColumnKeys,
        aggregateColumnKey,
        aggregateFunction,
        outputColumnKey: draft.aggregateOutputColumn || defaultOutputColumnKey
      },
      recomputePreview: true
    };
  }

  if (draft.kind === "dropColumns" || draft.kind === "selectColumns" || draft.kind === "applyToMultipleColumns") {
    const activeColumnKeys = validActiveColumnKeys(activeColumns);
    const typedColumnKey = draft.dropColumnQuery ? preferredColumn(activeColumns, draft.dropColumnQuery) : "";
    const selectedColumnKeys = Array.from(new Set([
      ...draft.dropColumnKeys,
      ...(typedColumnKey ? [typedColumnKey] : [])
    ])).filter((columnKey) => activeColumnKeys.has(columnKey));
    if (!selectedColumnKeys.length) return { ok: false };
    if (draft.kind === "applyToMultipleColumns") {
      if (!draft.multiColumnCastType) return { ok: false };
      return {
        ok: true,
        step: {
          id: stepId,
          kind: "applyToMultipleColumns",
          columnKey: selectedColumnKeys[0],
          multiColumnKeys: selectedColumnKeys,
          multiColumnFunction: "cast",
          multiColumnCastType: draft.multiColumnCastType,
          ...(draft.multiColumnRegexPattern ? {
            multiColumnRegexPattern: draft.multiColumnRegexPattern,
            multiColumnRegexReplacement: draft.multiColumnRegexReplacement
          } : {}),
          keepUnmatchedColumns: draft.keepUnmatchedColumns
        },
        recomputePreview: true
      };
    }
    return {
      ok: true,
      step: {
        id: stepId,
        kind: draft.kind,
        columnKey: selectedColumnKeys[0],
        dropColumnKeys: selectedColumnKeys
      }
    };
  }

  if (draft.kind === "explodeArray") {
    const columnKey = draft.columnKey || preferredColumn(activeColumns, "extracted_content");
    if (!columnKey) return { ok: false };
    return {
      ok: true,
      step: {
        id: stepId,
        kind: "explodeArray",
        columnKey,
        outputColumnKey: draft.explodeOutputColumn || columnKey,
        keepEmptyArrays: draft.keepEmptyArrays
      },
      recomputePreview: true
    };
  }

  if (draft.kind === "splitString") {
    const columnKey = draft.columnKey || preferredColumn(activeColumns, draft.expressionQuery || "content");
    if (!columnKey || !draft.splitPattern) return { ok: false };
    const parsedLimit = Number.parseInt(draft.splitLimit, 10);
    return {
      ok: true,
      step: {
        id: stepId,
        kind: "splitString",
        columnKey,
        splitPattern: draft.splitPattern,
        ...(Number.isFinite(parsedLimit) && parsedLimit > 0 ? { splitLimit: parsedLimit } : {}),
        outputColumnKey: draft.splitOutputColumn || "split_string"
      },
      recomputePreview: true
    };
  }

  if (draft.kind === "transformArrayElement") {
    const columnKey = draft.columnKey || preferredColumn(activeColumns, "split_string");
    if (!columnKey || !draft.arrayElementPattern) return { ok: false };
    return {
      ok: true,
      step: {
        id: stepId,
        kind: "transformArrayElement",
        columnKey,
        arrayElementFunction: draft.arrayElementFunction,
        arrayElementPattern: draft.arrayElementPattern,
        arrayElementReplacement: draft.arrayElementReplacement,
        outputColumnKey: draft.arrayElementOutputColumn || "transform_array_element"
      },
      recomputePreview: true
    };
  }

  if (draft.kind === "arrayElementsToColumns") {
    const columnKey = draft.columnKey || preferredColumn(activeColumns, "transform_array_element");
    const outputColumnKeys = draft.arrayElementsToColumnsOutputColumns.map((key) => key.trim()).filter(Boolean);
    if (!columnKey || !outputColumnKeys.length) return { ok: false };
    return {
      ok: true,
      step: {
        id: stepId,
        kind: "arrayElementsToColumns",
        columnKey,
        arrayElementOutputColumnKeys: outputColumnKeys
      },
      recomputePreview: true
    };
  }

  const normalizedConditions = draft.kind === "filterRows"
      ? draft.conditions.map((condition) => {
        if (condition.customFunctionId) {
          return {
            columnKey: "",
            operator: "equals" as const,
            customFunctionId: condition.customFunctionId,
            customFunctionArguments: condition.customFunctionArguments ?? {},
            treatEmptyAsNull: false
          };
        }
        const conditionColumnKey = condition.columnKey || preferredColumn(columns, condition.expressionQuery);
        const conditionColumnIndex = columns.findIndex((column) => column.key === conditionColumnKey);
        const firstNonBlankValue = conditionColumnIndex >= 0
          ? rows.map((row) => row[conditionColumnIndex] ?? "").find((value) => value && value.toLowerCase() !== "null") ?? ""
          : "";
        return {
          columnKey: conditionColumnKey,
          operator: condition.operator,
          value: condition.operator === "isNull" || condition.operator === "isNotNull" ? undefined : condition.filterValue || firstNonBlankValue,
          treatEmptyAsNull: condition.treatEmptyAsNull
        };
      }).filter((condition) => condition.columnKey || condition.customFunctionId)
    : [];
  const columnKey = draft.kind === "filterRows"
    ? normalizedConditions[0]?.columnKey || columns[0]?.key || ""
    : draft.columnKey;
  if (!columnKey) return { ok: false };
  if (draft.kind === "cast" && !draft.castType) return { ok: false };
  return {
    ok: true,
    step: draft.kind === "cast"
      ? {
          id: stepId,
          kind: "cast",
          columnKey,
          castType: draft.castType as PipelineTransformCastType,
          ...(draft.castFormats.length ? { castFormats: draft.castFormats.filter((format) => format.trim()) } : {}),
          ...(draft.castType === "Timestamp" && draft.timeZone ? { timeZone: draft.timeZone } : {})
        }
      : {
          id: stepId,
          kind: draft.kind,
          columnKey,
          ...(draft.kind === "filterRows" ? {
            operator: normalizedConditions[0]?.operator ?? draft.operator,
            value: normalizedConditions[0]?.value,
            filterMode: draft.filterMode,
            conditionMode: draft.conditionMode,
            conditions: normalizedConditions
          } : {})
        }
  };
}
