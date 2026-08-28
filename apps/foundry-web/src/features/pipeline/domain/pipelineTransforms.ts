import type {
  PipelineCustomFunctionDefinition,
  PipelineParameterDefinition,
  PipelinePreviewColumn,
  PipelineTransformExpressionValue
} from "#shared/pipeline";
import {
  materializePipelineCustomTransformSteps,
  normalizePipelineCustomFunctions
} from "#shared/pipeline_custom_functions";
import { analyzeCalculationExpression, evaluateCalculation, ontologyGeoPointText } from "#shared";
import {
  normalizePipelineParameters,
  pipelineParameterValueText
} from "#shared/pipeline_parameters";
import type { PipelineTransformStep } from "../core/pipelineTypes";
import {
  inferPipelineFieldType,
  inferPipelineFlattenFields,
  normalizePipelineFieldKey,
  parsePipelineJsonObject,
  parsePipelineJsonRecords,
  stringifyPipelineFlattenedValue,
  uniquePipelineColumnKey
} from "./pipelineTransformJsonModel";
import {
  formatPipelineNumericCell,
  pipelineCastCell,
  pipelineGroupKeyForRow,
  pipelineNumericCell
} from "./pipelineTransformValueModel";

function hashText(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededUnit(seed: number, index: number): number {
  const value = Math.sin(seed + index * 101.13) * 10000;
  return value - Math.floor(value);
}

function embeddingVectorForMedia(value: string, dimensions = 8): number[] {
  const seed = hashText(value || "media-reference");
  const vector = Array.from({ length: dimensions }, (_, index) => Number((seededUnit(seed, index) * 2 - 1).toFixed(4)));
  const magnitude = Math.sqrt(vector.reduce((sum, item) => sum + item * item, 0)) || 1;
  return vector.map((item) => Number((item / magnitude).toFixed(4)));
}

function compactVector(vector: number[]): string {
  return `[${vector.map((item) => Number(item.toFixed(4))).join(", ")}]`;
}

function normalizedColumnIdentifier(value: string | undefined): string {
  return normalizePipelineFieldKey(value ?? "").toLowerCase();
}

function columnMatchesIdentifier(column: PipelinePreviewColumn, identifier: string): boolean {
  const normalizedIdentifier = normalizedColumnIdentifier(identifier);
  return column.key === identifier
    || column.label === identifier
    || column.key.toLowerCase() === identifier.toLowerCase()
    || column.label.toLowerCase() === identifier.toLowerCase()
    || normalizedColumnIdentifier(column.key) === normalizedIdentifier
    || normalizedColumnIdentifier(column.label) === normalizedIdentifier;
}

function resolvedColumnIndex(columns: PipelinePreviewColumn[], identifier: string): number {
  return columns.findIndex((column) => columnMatchesIdentifier(column, identifier));
}

function resolvedColumnIndexSet(columns: PipelinePreviewColumn[], identifiers: string[]): Set<number> {
  return new Set(identifiers.flatMap((identifier) => {
    const index = resolvedColumnIndex(columns, identifier);
    return index >= 0 ? [index] : [];
  }));
}

function mediaRid(value: string): string {
  return `ri.media-item.${hashText(value).toString(16).padStart(8, "0")}`;
}

function fallbackOcrBlocks(sourceFileName: string | undefined): Array<Record<string, unknown>> {
  return [{
    block_index: 0,
    block_type: "Pending",
    content: `OCR extraction is pending for ${sourceFileName ?? "image"}.`,
    languages: [],
    confidence: null
  }];
}

function ocrBlocksForOutput(
  blocks: Array<Record<string, unknown>> | undefined,
  format: PipelineTransformStep["imageTextOutputFormat"],
  sourceFileName: string | undefined
): string {
  const sourceBlocks = blocks?.length ? blocks : fallbackOcrBlocks(sourceFileName);
  const filteredBlocks = format === "text"
    ? sourceBlocks.filter((block) => String(block.block_type ?? "").toLowerCase() === "text")
    : sourceBlocks;
  return JSON.stringify(filteredBlocks.length ? filteredBlocks : sourceBlocks);
}

function parseJsonArrayCell(value: string): unknown[] | null {
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === "object" && Array.isArray((parsed as { blocks?: unknown }).blocks)) {
      return (parsed as { blocks: unknown[] }).blocks;
    }
  } catch {
    return null;
  }
  return null;
}

function splitStringCell(value: string, pattern: string, limit: number | undefined): string[] {
  const effectiveLimit = limit && limit > 0 ? limit : undefined;
  if (!pattern) return [value];
  try {
    return value.split(new RegExp(pattern), effectiveLimit);
  } catch {
    return value.split(pattern, effectiveLimit);
  }
}

function matchesRegex(value: string, pattern: string, exact: boolean): boolean {
  try {
    const regex = new RegExp(pattern);
    const match = value.match(regex);
    if (!match) return false;
    return exact ? match[0] === value : true;
  } catch {
    return false;
  }
}

function regexReplaceValue(value: string, pattern: string, replacement: string): string {
  try {
    return value.replace(new RegExp(pattern, "g"), replacement);
  } catch {
    return value;
  }
}

function explodedColumnType(sourceType: string | undefined): string {
  const normalized = sourceType?.toLowerCase() ?? "";
  if (normalized.includes("struct")) return "Struct";
  if (normalized.includes("double") || normalized.includes("float")) return "Double";
  if (normalized.includes("integer") || normalized.includes("long")) return "Long";
  if (normalized.includes("boolean")) return "Boolean";
  return "String";
}

export function applyPipelineTransformSteps(
  inputColumns: PipelinePreviewColumn[],
  inputRows: string[][],
  steps: PipelineTransformStep[],
  options: {
    argumentValues?: Record<string, PipelineTransformExpressionValue>;
    customFunctions?: PipelineCustomFunctionDefinition[];
    functionStack?: string[];
    parameters?: PipelineParameterDefinition[];
  } = {}
): { columns: PipelinePreviewColumn[]; rows: string[][] } {
  let outputColumns = inputColumns.map((column) => ({ ...column }));
  let outputRows = inputRows.map((row) => [...row]);
  const parameterById = new Map(
    normalizePipelineParameters(options.parameters).map((parameter) => [parameter.id, parameter])
  );
  const customFunctionById = new Map(
    normalizePipelineCustomFunctions(options.customFunctions).map((definition) => [definition.id, definition])
  );

  function resolvedExpressionValue(
    expression: PipelineTransformExpressionValue,
    seen = new Set<string>()
  ): PipelineTransformExpressionValue {
    if (expression.kind !== "argument") return expression;
    if (seen.has(expression.argumentId)) return { kind: "literal", value: "" };
    const bound = options.argumentValues?.[expression.argumentId];
    if (!bound) return { kind: "literal", value: "" };
    return resolvedExpressionValue(bound, new Set([...seen, expression.argumentId]));
  }

  function expressionCellValue(
    expression: NonNullable<PipelineTransformStep["expressionValues"]>[number],
    row: string[]
  ): string {
    expression = resolvedExpressionValue(expression);
    if (expression.kind === "literal") return expression.value;
    if (expression.kind === "parameter") {
      const parameter = parameterById.get(expression.parameterId);
      if (!parameter) return "";
      if (parameter.kind === "column") {
        const parameterColumnKey = pipelineParameterValueText(parameter);
        const sourceIndex = parameterColumnKey
          ? outputColumns.findIndex((column) =>
              column.key === parameterColumnKey || column.label === parameterColumnKey)
          : -1;
        return sourceIndex >= 0 ? row[sourceIndex] ?? "" : "";
      }
      return parameter.kind === "constant" ? pipelineParameterValueText(parameter) ?? "" : "";
    }
    if (expression.kind === "argument") return "";
    const sourceIndex = outputColumns.findIndex((column) => column.key === expression.columnKey);
    return sourceIndex >= 0 ? row[sourceIndex] ?? "" : "";
  }

  steps.forEach((step) => {
    if (step.kind === "batchInference") return;
    if (step.kind === "constructOntologyGeoPoint") {
      const latitudeColumnKey = step.latitudeColumnKey || step.columnKey;
      const longitudeColumnKey = step.longitudeColumnKey || "";
      const latitudeColumnIndex = outputColumns.findIndex((column) => column.key === latitudeColumnKey);
      const longitudeColumnIndex = outputColumns.findIndex((column) => column.key === longitudeColumnKey);
      if (latitudeColumnIndex < 0 || longitudeColumnIndex < 0) return;
      const requestedOutputColumnKey = step.outputColumnKey?.trim() || "ontologyGeoPoint";
      const existingOutputColumnIndex = outputColumns.findIndex((column) => column.key === requestedOutputColumnKey);
      const values = outputRows.map((row) => ontologyGeoPointText(
        row[latitudeColumnIndex] ?? "",
        row[longitudeColumnIndex] ?? ""
      ) ?? "");
      if (existingOutputColumnIndex >= 0) {
        outputColumns[existingOutputColumnIndex] = {
          ...outputColumns[existingOutputColumnIndex],
          label: requestedOutputColumnKey,
          type: "OntologyGeoPoint",
          origin: `${latitudeColumnKey},${longitudeColumnKey}`
        };
        outputRows = outputRows.map((row, rowIndex) => {
          const next = [...row];
          next[existingOutputColumnIndex] = values[rowIndex] ?? "";
          return next;
        });
        return;
      }
      const outputColumnKey = uniquePipelineColumnKey(requestedOutputColumnKey, outputColumns);
      outputColumns.push({
        key: outputColumnKey,
        label: outputColumnKey,
        type: "OntologyGeoPoint",
        origin: `${latitudeColumnKey},${longitudeColumnKey}`
      });
      outputRows = outputRows.map((row, rowIndex) => [...row, values[rowIndex] ?? ""]);
      return;
    }
    if (step.kind === "customFunction") {
      const definition = step.customFunctionId
        ? customFunctionById.get(step.customFunctionId)
        : undefined;
      if (!definition || (options.functionStack ?? []).includes(definition.id)) return;
      const argumentValues = Object.fromEntries(
        Object.entries(step.customFunctionArguments ?? {}).map(([argumentId, value]) => [
          argumentId,
          resolvedExpressionValue(value)
        ])
      );
      if (definition.kind === "expression") {
        const requestedOutputColumnKey = step.outputColumnKey || definition.name;
        const existingOutputColumnIndex = outputColumns.findIndex(
          (column) => column.key === requestedOutputColumnKey
        );
        const outputValues = outputRows.map((row) => {
          const inputs = Object.fromEntries(definition.arguments.map((argument) => {
            const raw = expressionCellValue(argumentValues[argument.id] ?? { kind: "literal", value: "" }, row);
            return [argument.name, customFunctionInputValue(raw, argument.valueType)];
          }));
          const evaluated = evaluateCalculation(definition.definition.expression, inputs);
          return evaluated.ok ? calculationValueText(evaluated.value) : "";
        });
        const outputType = calculationPipelineColumnType(
          analyzeCalculationExpression(definition.definition.expression).inferredType
        );
        if (existingOutputColumnIndex >= 0) {
          const [existingColumn] = outputColumns.splice(existingOutputColumnIndex, 1);
          outputColumns.unshift({
            ...existingColumn,
            label: requestedOutputColumnKey,
            type: outputType,
            origin: definition.name
          });
          outputRows = outputRows.map((row, rowIndex) => {
            const next = [...row];
            next.splice(existingOutputColumnIndex, 1);
            next.unshift(outputValues[rowIndex] ?? "");
            return next;
          });
          return;
        }
        const outputColumnKey = uniquePipelineColumnKey(requestedOutputColumnKey, outputColumns);
        outputColumns.push({
          key: outputColumnKey,
          label: outputColumnKey,
          type: outputType,
          origin: definition.name
        });
        outputRows = outputRows.map((row, rowIndex) => [...row, outputValues[rowIndex] ?? ""]);
        return;
      }
      const nestedSteps = materializePipelineCustomTransformSteps(
        definition.steps,
        Object.fromEntries(Object.entries(argumentValues).map(([argumentId, value]) => [
          argumentId,
          transformArgumentText(value, parameterById)
        ]))
      );
      const result = applyPipelineTransformSteps(outputColumns, outputRows, nestedSteps, {
        argumentValues,
        customFunctions: options.customFunctions,
        functionStack: [...(options.functionStack ?? []), definition.id],
        parameters: options.parameters
      });
      outputColumns = result.columns;
      outputRows = result.rows;
      return;
    }
    if (step.kind === "extractTextFromImage") {
      const mediaColumnIndex = outputColumns.findIndex((column) => column.key === step.columnKey);
      const pathColumnIndex = outputColumns.findIndex((column) => column.key === "path" || column.key === "_file" || column.label.toLowerCase() === "path");
      const sourceRows = outputRows.length
        ? outputRows
        : [[step.sourceFileName ?? "image.png"]];
      const origin = step.sourceFileName ?? step.columnKey;
      const outputColumnKey = step.outputColumnKey || "extracted_content";
      outputColumns = [
        { key: outputColumnKey, label: outputColumnKey, type: "Array<Struct>", origin },
        { key: "timestamp", label: "timestamp", type: "Timestamp", origin },
        { key: "path", label: "path", type: "String", origin },
        { key: "media_reference", label: "media_reference", type: "media_reference", origin },
        { key: "_error", label: "_error", type: "String", origin }
      ];
      outputRows = sourceRows.map((row, index) => {
        const path = pathColumnIndex >= 0
          ? row[pathColumnIndex] ?? ""
          : step.sourceFileName ?? `image-${index + 1}.png`;
        const mediaReference = mediaColumnIndex >= 0
          ? row[mediaColumnIndex] ?? path
          : `media://${path}`;
        return [
          ocrBlocksForOutput(step.ocrBlocks, step.imageTextOutputFormat ?? "textAndTables", step.sourceFileName),
          `2025-10-01T12:${String(index).padStart(2, "0")}:00.000Z`,
          path,
          mediaReference,
          "null"
        ];
      });
      return;
    }
    if (step.kind === "explodeArray") {
      const columnIndex = outputColumns.findIndex((column) => column.key === step.columnKey);
      if (columnIndex < 0) return;
      const explodedRows: string[][] = [];
      outputRows.forEach((row) => {
        const items = parseJsonArrayCell(row[columnIndex] ?? "");
        if (!items?.length) {
          if (step.keepEmptyArrays) explodedRows.push([...row]);
          return;
        }
        items.forEach((item) => {
          const next = [...row];
          next[columnIndex] = typeof item === "string" ? item : JSON.stringify(item);
          explodedRows.push(next);
        });
      });
      outputRows = explodedRows;
      const requestedOutputColumnKey = step.outputColumnKey || step.columnKey;
      const existingOutputColumnIndex = outputColumns.findIndex((column) => column.key === requestedOutputColumnKey);
      const itemType = explodedColumnType(outputColumns[columnIndex]?.type);
      if (existingOutputColumnIndex >= 0 && existingOutputColumnIndex !== columnIndex) {
        outputColumns = outputColumns.map((column, index) => {
          if (index === existingOutputColumnIndex) return { ...column, type: itemType, label: requestedOutputColumnKey };
          return column;
        });
        outputRows = outputRows.map((row) => {
          const next = [...row];
          next[existingOutputColumnIndex] = row[columnIndex] ?? "";
          return next;
        });
        return;
      }
      outputColumns = outputColumns.map((column, index) => index === columnIndex
        ? { ...column, key: requestedOutputColumnKey, type: itemType, label: requestedOutputColumnKey }
        : column);
      return;
    }
    if (step.kind === "splitString") {
      const columnIndex = outputColumns.findIndex((column) => column.key === step.columnKey);
      if (columnIndex < 0 || !step.splitPattern) return;
      const sourceColumn = outputColumns[columnIndex];
      const requestedOutputColumnKey = step.outputColumnKey || "split_string";
      const existingOutputColumnIndex = outputColumns.findIndex((column) => column.key === requestedOutputColumnKey);
      const splitRows = outputRows.map((row) => JSON.stringify(splitStringCell(row[columnIndex] ?? "", step.splitPattern ?? "", step.splitLimit)));
      if (existingOutputColumnIndex >= 0) {
        const [existingColumn] = outputColumns.splice(existingOutputColumnIndex, 1);
        outputColumns.unshift({ ...existingColumn, label: requestedOutputColumnKey, type: "Array<String>", origin: sourceColumn?.origin });
        outputRows = outputRows.map((row, rowIndex) => {
          const next = [...row];
          next.splice(existingOutputColumnIndex, 1);
          next.unshift(splitRows[rowIndex] ?? "[]");
          return next;
        });
        return;
      }
      const outputColumnKey = uniquePipelineColumnKey(requestedOutputColumnKey, outputColumns);
      outputColumns = [
        ...outputColumns,
        {
          key: outputColumnKey,
          label: outputColumnKey,
          type: "Array<String>",
          origin: sourceColumn?.origin
        }
      ];
      outputRows = outputRows.map((row, rowIndex) => [
        ...row,
        splitRows[rowIndex] ?? "[]"
      ]);
      return;
    }
    if (step.kind === "transformArrayElement") {
      const columnIndex = outputColumns.findIndex((column) => column.key === step.columnKey);
      if (columnIndex < 0 || !step.arrayElementPattern) return;
      const sourceColumn = outputColumns[columnIndex];
      const requestedOutputColumnKey = step.outputColumnKey || "transform_array_element";
      const existingOutputColumnIndex = outputColumns.findIndex((column) => column.key === requestedOutputColumnKey);
      const transformedRows = outputRows.map((row) => {
        const items = parseJsonArrayCell(row[columnIndex] ?? "");
        if (!items) return "[]";
        return JSON.stringify(items.map((item) => regexReplaceValue(
          typeof item === "string" ? item : JSON.stringify(item),
          step.arrayElementPattern ?? "",
          step.arrayElementReplacement ?? ""
        )));
      });
      if (existingOutputColumnIndex >= 0) {
        const [existingColumn] = outputColumns.splice(existingOutputColumnIndex, 1);
        outputColumns.unshift({ ...existingColumn, label: requestedOutputColumnKey, type: "Array<String>", origin: sourceColumn?.origin });
        outputRows = outputRows.map((row, rowIndex) => {
          const next = [...row];
          next.splice(existingOutputColumnIndex, 1);
          next.unshift(transformedRows[rowIndex] ?? "[]");
          return next;
        });
        return;
      }
      const outputColumnKey = uniquePipelineColumnKey(requestedOutputColumnKey, outputColumns);
      outputColumns = [
        ...outputColumns,
        {
          key: outputColumnKey,
          label: outputColumnKey,
          type: "Array<String>",
          origin: sourceColumn?.origin
        }
      ];
      outputRows = outputRows.map((row, rowIndex) => [
        ...row,
        transformedRows[rowIndex] ?? "[]"
      ]);
      return;
    }
    if (step.kind === "arrayElementsToColumns") {
      const columnIndex = outputColumns.findIndex((column) => column.key === step.columnKey);
      const outputColumnKeys = (step.arrayElementOutputColumnKeys ?? []).map((key) => key.trim()).filter(Boolean);
      if (columnIndex < 0 || !outputColumnKeys.length) return;
      const sourceColumn = outputColumns[columnIndex];
      const targetIndexes = outputColumnKeys.map((requestedKey) => {
        const existingIndex = outputColumns.findIndex((column) => column.key === requestedKey);
        if (existingIndex >= 0) {
          outputColumns[existingIndex] = {
            ...outputColumns[existingIndex],
            label: requestedKey,
            type: "String",
            origin: sourceColumn?.origin
          };
          return existingIndex;
        }
        const outputColumnKey = uniquePipelineColumnKey(requestedKey, outputColumns);
        outputColumns.push({
          key: outputColumnKey,
          label: outputColumnKey,
          type: "String",
          origin: sourceColumn?.origin
        });
        return outputColumns.length - 1;
      });
      outputRows = outputRows.map((row) => {
        const items = parseJsonArrayCell(row[columnIndex] ?? "") ?? [];
        const next = [...row];
        targetIndexes.forEach((targetIndex, itemIndex) => {
          const item = items[itemIndex];
          next[targetIndex] = item == null
            ? ""
            : typeof item === "string"
              ? item
              : JSON.stringify(item);
        });
        return next;
      });
      return;
    }
    if (step.kind === "imageToEmbeddings") {
      const mediaColumnIndex = outputColumns.findIndex((column) => column.key === step.columnKey);
      const pathColumnIndex = outputColumns.findIndex((column) => column.key === "path" || column.key === "_file" || column.label.toLowerCase() === "path");
      const sourceRows = outputRows.length
        ? outputRows
        : [[step.sourceFileName ?? "media-item.jpeg"]];
      outputColumns = [
        { key: step.outputColumnKey || "embedding", label: step.outputColumnKey || "embedding", type: "embeddedvector", origin: step.sourceFileName ?? step.columnKey },
        { key: "timestamp", label: "timestamp", type: "Timestamp", origin: step.sourceFileName ?? step.columnKey },
        { key: "path", label: "path", type: "String", origin: step.sourceFileName ?? step.columnKey },
        { key: "media_reference", label: "media_reference", type: "media_reference", origin: step.sourceFileName ?? step.columnKey },
        { key: "media_item_rid", label: "media_item_rid", type: "String", origin: step.sourceFileName ?? step.columnKey }
      ];
      outputRows = sourceRows.map((row, index) => {
        const path = pathColumnIndex >= 0
          ? row[pathColumnIndex] ?? ""
          : step.sourceFileName ?? `media-item-${index + 1}.jpeg`;
        const mediaReference = mediaColumnIndex >= 0
          ? row[mediaColumnIndex] ?? path
          : `media://${path}`;
        return [
          compactVector(embeddingVectorForMedia(`${mediaReference}:${step.modelId ?? step.modelName ?? "image-model"}`)),
          `2025-10-01T12:${String(index).padStart(2, "0")}:00.000Z`,
          path,
          mediaReference,
          mediaRid(mediaReference)
        ];
      });
      return;
    }
    if (step.kind === "extractJsonRows") {
      const entries = parsePipelineJsonRecords(step.sourceJsonText || step.sampleJson || "");
      const records = entries.map((entry) => entry.record).filter((record): record is Record<string, unknown> => Boolean(record));
      const fields = step.flattenFields?.length
        ? step.flattenFields
        : Array.from(records.reduce<Map<string, string>>((fieldsByKey, record) => {
            Object.entries(record).forEach(([key, value]) => {
              if (!fieldsByKey.has(key)) fieldsByKey.set(key, inferPipelineFieldType(value));
            });
            return fieldsByKey;
          }, new Map()), ([key, type]) => ({ key, type }));
      const origin = step.sourceFileName ?? step.columnKey;
      outputColumns = [
        ...fields.map((field) => ({
          key: normalizePipelineFieldKey(field.key),
          label: field.key,
          type: field.type,
          origin
        })),
        { key: "_error", label: "_error", type: "String", origin },
        { key: "_file", label: "_file", type: "String", origin }
      ];
      outputRows = entries.map((entry, index) => [
        ...fields.map((field) => stringifyPipelineFlattenedValue(entry.record?.[field.key])),
        entry.error ?? "null",
        `foundry://waypoint-${String(index + 1).padStart(4, "0")}/${origin}`
      ]);
      return;
    }
    if (step.kind === "dropColumns") {
      const dropColumnIndexes = resolvedColumnIndexSet(outputColumns, step.dropColumnKeys?.length ? step.dropColumnKeys : [step.columnKey]);
      if (!dropColumnIndexes.size) return;
      const keptColumnIndexes = outputColumns
        .map((column, index) => ({ column, index }))
        .filter(({ index }) => !dropColumnIndexes.has(index));
      if (keptColumnIndexes.length === outputColumns.length) return;
      outputColumns = keptColumnIndexes.map(({ column }) => column);
      outputRows = outputRows.map((row) => keptColumnIndexes.map(({ index }) => row[index] ?? ""));
      return;
    }
    if (step.kind === "selectColumns") {
      const selectedColumnKeys = step.dropColumnKeys?.length ? step.dropColumnKeys : [step.columnKey];
      const selectedColumnIndexes = selectedColumnKeys
        .map((columnKey) => {
          const index = resolvedColumnIndex(outputColumns, columnKey);
          return index >= 0 ? { column: outputColumns[index], index } : null;
        })
        .filter((item): item is { column: PipelinePreviewColumn; index: number } => Boolean(item));
      if (!selectedColumnIndexes.length) return;
      outputColumns = selectedColumnIndexes.map(({ column }) => column);
      outputRows = outputRows.map((row) => selectedColumnIndexes.map(({ index }) => row[index] ?? ""));
      return;
    }
    if (step.kind === "applyToMultipleColumns") {
      const targetIndexSet = resolvedColumnIndexSet(outputColumns, step.multiColumnKeys?.length ? step.multiColumnKeys : [step.columnKey]);
      if (!targetIndexSet.size || step.multiColumnFunction !== "cast") return;
      const castType = step.multiColumnCastType ?? step.castType ?? "String";
      const hasRegexCleanup = Boolean(step.multiColumnRegexPattern);
      outputColumns = outputColumns.map((column, index) => targetIndexSet.has(index)
        ? { ...column, type: castType === "String" ? "String" : castType }
        : column);
      outputRows = outputRows.map((row) => row.map((cell, index) => {
        if (!targetIndexSet.has(index)) return cell;
        const cleanedCell = hasRegexCleanup
          ? regexReplaceValue(cell, step.multiColumnRegexPattern ?? "", step.multiColumnRegexReplacement ?? "")
          : cell;
        return pipelineCastCell(cleanedCell, castType);
      }));
      if (step.keepUnmatchedColumns === false) {
        const keptColumnIndexes = outputColumns
          .map((column, index) => ({ column, index }))
          .filter(({ index }) => targetIndexSet.has(index));
        outputColumns = keptColumnIndexes.map(({ column }) => column);
        outputRows = outputRows.map((row) => keptColumnIndexes.map(({ index }) => row[index] ?? ""));
      }
      return;
    }
    const columnIndex = outputColumns.findIndex((column) => column.key === step.columnKey);
    if (columnIndex < 0) return;
    if (step.kind === "trimWhitespace") {
      outputRows = outputRows.map((row) => row.map((cell, index) => index === columnIndex ? cell.trim() : cell));
      return;
    }
    if (step.kind === "filterRows") {
      const conditions = step.conditions?.length
        ? step.conditions
        : [{ columnKey: step.columnKey, operator: step.operator ?? "equals", value: step.value, treatEmptyAsNull: true }];
      const matchesCondition = (row: string[], condition: NonNullable<PipelineTransformStep["conditions"]>[number]) => {
        if (condition.customFunctionId) {
          const definition = customFunctionById.get(condition.customFunctionId);
          if (!definition || definition.kind !== "expression") return false;
          const argumentValues = condition.customFunctionArguments ?? {};
          const inputs = Object.fromEntries(definition.arguments.map((argument) => {
            const raw = expressionCellValue(
              argumentValues[argument.id] ?? { kind: "literal", value: "" },
              row
            );
            return [argument.name, customFunctionInputValue(raw, argument.valueType)];
          }));
          const evaluated = evaluateCalculation(definition.definition.expression, inputs);
          return evaluated.ok && evaluated.value === true;
        }
        const conditionColumnIndex = outputColumns.findIndex((column) => column.key === condition.columnKey);
        if (conditionColumnIndex < 0) return false;
        const value = row[conditionColumnIndex] ?? "";
        const isNullish = value.toLowerCase() === "null" || (condition.treatEmptyAsNull !== false && value.trim() === "");
        if (condition.operator === "isNull") {
          return isNullish;
        }
        if (condition.operator === "isNotNull") return !isNullish;
        const expected = condition.value ?? "";
        if (!expected) return true;
        const normalizedValue = value.toLowerCase();
        const normalizedExpected = expected.toLowerCase();
        if (condition.operator === "notEquals") return value !== expected;
        if (condition.operator === "contains") return normalizedValue.includes(normalizedExpected);
        if (condition.operator === "startsWith") return normalizedValue.startsWith(normalizedExpected);
        if (condition.operator === "endsWith") return normalizedValue.endsWith(normalizedExpected);
        if (condition.operator === "regexFind") return matchesRegex(value, expected, false);
        if (condition.operator === "regexMatch") return matchesRegex(value, expected, true);
        return value === expected;
      };
      outputRows = outputRows.filter((row) => {
        const matches = step.conditionMode === "any"
          ? conditions.some((condition) => matchesCondition(row, condition))
          : conditions.every((condition) => matchesCondition(row, condition));
        return step.filterMode === "remove" ? !matches : matches;
      });
      return;
    }
    if (step.kind === "flattenStruct") {
      const jsonColumnIndex = outputColumns.findIndex((column) => column.key === (step.jsonInputColumnKey ?? step.columnKey));
      if (jsonColumnIndex < 0) return;
      const flattenFields = inferPipelineFlattenFields(outputRows, jsonColumnIndex, step.flattenFields);
      if (!flattenFields.length) return;
      const generatedColumns: PipelinePreviewColumn[] = [];
      const sourceColumn = outputColumns[jsonColumnIndex];
      const columnPrefix = step.columnPrefix ?? "";
      const separator = step.separator ?? "_";
      flattenFields.forEach((field) => {
        const normalizedFieldKey = normalizePipelineFieldKey(field.key);
        const baseKey = columnPrefix ? `${normalizePipelineFieldKey(columnPrefix)}${separator}${normalizedFieldKey}` : normalizedFieldKey;
        const key = uniquePipelineColumnKey(baseKey, [...outputColumns, ...generatedColumns]);
        generatedColumns.push({ key, label: key, type: field.type, origin: sourceColumn?.origin });
      });
      outputColumns = [
        ...generatedColumns,
        ...outputColumns
      ];
      outputRows = outputRows.map((row) => {
        const parsed = parsePipelineJsonObject(row[jsonColumnIndex] ?? "");
        const flattenedValues = flattenFields.map((field) => stringifyPipelineFlattenedValue(parsed?.[field.key]));
        return [
          ...flattenedValues,
          ...row
        ];
      });
      return;
    }
    if (step.kind === "concatenateStrings") {
      const expressionValues = (step.expressionValues?.length
        ? step.expressionValues
        : (step.sourceColumnKeys?.length ? step.sourceColumnKeys : [step.columnKey]).map((columnKey) => ({ kind: "column" as const, columnKey })))
        .map((expression) => resolvedExpressionValue(expression));
      const hasRowSource = expressionValues.some((expression) =>
        expression.kind === "column"
          ? outputColumns.some((column) => column.key === expression.columnKey)
          : expression.kind === "parameter" && parameterById.get(expression.parameterId)?.kind === "column");
      if (!hasRowSource && !expressionValues.some((expression) =>
        expression.kind === "literal"
        || (expression.kind === "parameter" && parameterById.get(expression.parameterId)?.kind === "constant"))) return;
      const requestedOutputColumnKey = step.outputColumnKey || "concat_strings";
      const existingOutputColumnIndex = outputColumns.findIndex((column) => column.key === requestedOutputColumnKey);
      const concatenatedRows = outputRows.map((row) =>
        expressionValues.map((expression) => expressionCellValue(expression, row)).join(step.separator ?? ""));
      if (existingOutputColumnIndex >= 0) {
        const [existingColumn] = outputColumns.splice(existingOutputColumnIndex, 1);
        outputColumns.unshift({ ...existingColumn, type: "String", label: requestedOutputColumnKey });
        outputRows = outputRows.map((row, rowIndex) => {
          const next = [...row];
          next.splice(existingOutputColumnIndex, 1);
          next.unshift(concatenatedRows[rowIndex] ?? "");
          return next;
        });
        return;
      }
      const outputColumnKey = uniquePipelineColumnKey(requestedOutputColumnKey, outputColumns);
      const firstSourceColumnKey = expressionValues.flatMap((expression) => {
        if (expression.kind === "column") return [expression.columnKey];
        if (expression.kind !== "parameter") return [];
        const parameter = parameterById.get(expression.parameterId);
        return parameter?.kind === "column" && parameter.value ? [parameter.value] : [];
      })[0];
      outputColumns = [
        ...outputColumns,
        {
          key: outputColumnKey,
          label: outputColumnKey,
          type: "String",
          origin: outputColumns.find((column) => column.key === firstSourceColumnKey)?.origin
        }
      ];
      outputRows = outputRows.map((row, rowIndex) => [
        ...row,
        concatenatedRows[rowIndex] ?? ""
      ]);
      return;
    }
    if (step.kind === "multiplyNumbers") {
      const expressionValues = (step.expressionValues?.length
        ? step.expressionValues
        : (step.sourceColumnKeys?.length ? step.sourceColumnKeys : [step.columnKey])
          .map((columnKey) => ({ kind: "column" as const, columnKey })))
        .map((expression) => resolvedExpressionValue(expression));
      if (!expressionValues.length) return;
      const requestedOutputColumnKey = step.outputColumnKey || "multiply";
      const existingOutputColumnIndex = outputColumns.findIndex((column) => column.key === requestedOutputColumnKey);
      const multipliedRows = outputRows.map((row) => {
        let product = 1;
        for (const expression of expressionValues) {
          const numeric = pipelineNumericCell(expressionCellValue(expression, row));
          if (numeric === null) return "";
          product *= numeric;
        }
        return formatPipelineNumericCell(product);
      });
      if (existingOutputColumnIndex >= 0) {
        const [existingColumn] = outputColumns.splice(existingOutputColumnIndex, 1);
        outputColumns.unshift({ ...existingColumn, type: "Double", label: requestedOutputColumnKey });
        outputRows = outputRows.map((row, rowIndex) => {
          const next = [...row];
          next.splice(existingOutputColumnIndex, 1);
          next.unshift(multipliedRows[rowIndex] ?? "");
          return next;
        });
        return;
      }
      const outputColumnKey = uniquePipelineColumnKey(requestedOutputColumnKey, outputColumns);
      const firstSourceColumnKey = expressionValues.flatMap((expression) => {
        if (expression.kind === "column") return [expression.columnKey];
        if (expression.kind !== "parameter") return [];
        const parameter = parameterById.get(expression.parameterId);
        return parameter?.kind === "column" && parameter.value ? [parameter.value] : [];
      })[0];
      outputColumns = [
        {
          key: outputColumnKey,
          label: outputColumnKey,
          type: "Double",
          origin: outputColumns.find((column) => column.key === firstSourceColumnKey)?.origin
        },
        ...outputColumns
      ];
      outputRows = outputRows.map((row, rowIndex) => [
        multipliedRows[rowIndex] ?? "",
        ...row
      ]);
      return;
    }
    if (step.kind === "aggregate") {
      const groupColumnKeys = step.groupColumnKeys?.length ? step.groupColumnKeys : [step.columnKey];
      const groupIndexes = groupColumnKeys
        .map((groupKey) => outputColumns.findIndex((column) => column.key === groupKey))
        .filter((index) => index >= 0);
      if (!groupIndexes.length) return;
      const aggregateColumnIndex = step.aggregateColumnKey
        ? outputColumns.findIndex((column) => column.key === step.aggregateColumnKey)
        : -1;
      const aggregateFunction = step.aggregateFunction ?? (aggregateColumnIndex >= 0 ? "sum" : "count");
      const groupColumns = groupIndexes.map((index) => ({ ...outputColumns[index] }));
      const outputColumnKey = uniquePipelineColumnKey(
        step.outputColumnKey || `${aggregateFunction}_${step.aggregateColumnKey || "rows"}`,
        groupColumns
      );
      const grouped = new Map<string, { values: string[]; sum: number; count: number }>();
      outputRows.forEach((row) => {
        const key = pipelineGroupKeyForRow(row, groupIndexes);
        const existing = grouped.get(key) ?? { values: groupIndexes.map((index) => row[index] ?? ""), sum: 0, count: 0 };
        if (aggregateFunction === "count" || aggregateColumnIndex < 0) {
          existing.count += 1;
        } else {
          const numeric = pipelineNumericCell(row[aggregateColumnIndex] ?? "");
          if (numeric !== null) {
            existing.sum += numeric;
            existing.count += 1;
          }
        }
        grouped.set(key, existing);
      });
      outputColumns = [
        ...groupColumns,
        {
          key: outputColumnKey,
          label: outputColumnKey,
          type: aggregateFunction === "count" ? "Long" : "Double",
          origin: aggregateColumnIndex >= 0 ? outputColumns[aggregateColumnIndex]?.origin : undefined
        }
      ];
      outputRows = Array.from(grouped.values(), (group) => {
        const aggregateValue = aggregateFunction === "count"
          ? String(group.count)
          : aggregateFunction === "average"
            ? group.count ? formatPipelineNumericCell(group.sum / group.count) : ""
            : formatPipelineNumericCell(group.sum);
        return [...group.values, aggregateValue];
      });
      return;
    }
    const castType = step.castType ?? "String";
    outputColumns = outputColumns.map((column, index) => index === columnIndex
      ? { ...column, type: castType === "String" ? "String" : castType }
      : column);
    outputRows = outputRows.map((row) => row.map((cell, index) => index === columnIndex ? pipelineCastCell(cell, castType) : cell));
    const [castColumn] = outputColumns.splice(columnIndex, 1);
    outputColumns.unshift(castColumn);
    outputRows = outputRows.map((row) => {
      const next = [...row];
      const [castValue] = next.splice(columnIndex, 1);
      next.unshift(castValue ?? "");
      return next;
    });
  });

  return { columns: outputColumns, rows: outputRows };
}

function customFunctionInputValue(
  value: string,
  valueType: PipelineCustomFunctionDefinition["arguments"][number]["valueType"]
): string | number | boolean | null {
  if (valueType === "Boolean") return value.trim().toLocaleLowerCase() === "true";
  if (["Integer", "Long", "Double"].includes(valueType)) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return value;
}

function calculationValueText(value: string | number | boolean | null): string {
  return value === null ? "" : String(value);
}

function transformArgumentText(
  value: PipelineTransformExpressionValue,
  parameterById: Map<string, PipelineParameterDefinition>
): string {
  if (value.kind === "column") return value.columnKey;
  if (value.kind === "literal") return value.value;
  if (value.kind === "parameter") {
    const parameter = parameterById.get(value.parameterId);
    return parameter ? pipelineParameterValueText(parameter) ?? "" : "";
  }
  return "";
}

function calculationPipelineColumnType(
  inferredType: ReturnType<typeof analyzeCalculationExpression>["inferredType"]
): string {
  if (inferredType === "number") return "Double";
  if (inferredType === "boolean") return "Boolean";
  if (inferredType === "date") return "Date";
  if (inferredType === "timestamp") return "Timestamp";
  return "String";
}
