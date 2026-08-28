import type {
  PipelineLocalOutputRecord,
  PipelineMappingBlueprintDraft,
  PipelinePreviewColumn,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type {
  DataConnectionSecurityMarkings,
  DataConnectionSourcePreviewResponse
} from "#shared/data-connection";
import type { DataConnectionService } from "../../data_connection/service_contract.js";

type JsonRecord = Record<string, unknown>;
type GovernedSourceMaterialization = {
  preview: DataConnectionSourcePreviewResponse;
  snapshotIds: string[];
  activeViewTransactionIds: string[];
};

type ValueExpression = {
  scope: "source" | "item" | "map_key" | "map_value" | "literal";
  path?: string;
  value?: string;
};

type ForecastProjection = {
  mode: "array_items" | "object" | "array_map_entries";
  arrayPath?: string;
  objectPath?: string;
  mapPath?: string;
  mappings: Record<string, ValueExpression>;
  requiredTargets: string[];
  unitContracts: Array<{ expression: ValueExpression; expected: string; targets: string[] }>;
};

export type WeatherForecastInput = {
  sourceId: string;
  outputName: string;
  ontologyOutput: {
    objectTypeId: string;
    objectTypeName: string;
    objectTypePluralName: string;
    primaryKeyColumnKey: "weatherForecastId";
  };
  jsonFields: string[];
  projections: ForecastProjection[];
  maxAgeMinutes: number;
  allowedRowCounts: number[];
  requiredSourceMarkings: string[];
};

export type WeatherForecastParsedMappingBlueprint = {
  kind: "weather_forecast";
  inputs: WeatherForecastInput[];
  maxAgeMinutes: number;
};

type MaterializationContext = {
  preview: NonNullable<Awaited<ReturnType<NonNullable<DataConnectionService["syncPreview"]>>>>;
  syncId: string;
  workspace: PipelineWorkspaceState;
  maxAgeMinutes: number;
  now: string;
  materialization: GovernedSourceMaterialization;
};

export type WeatherForecastMappingBlueprintDependencies = {
  materializationError(message: string, status?: number): Error;
  record(value: unknown, label: string): JsonRecord;
  array(value: unknown, label: string): unknown[];
  string(value: unknown, label: string): string;
  finiteNumber(value: unknown, label: string): number;
  safeId(value: string): string;
};

const OUTPUT_FIELDS: Array<{ key: string; label: string; type: string; required: boolean }> = [
  { key: "weatherForecastId", label: "Weather forecast ID", type: "String", required: true },
  { key: "forecastKind", label: "Forecast kind", type: "String", required: true },
  { key: "areaName", label: "Area name", type: "String", required: true },
  { key: "validFrom", label: "Valid from", type: "Timestamp", required: true },
  { key: "validTo", label: "Valid to", type: "Timestamp", required: false },
  { key: "issuedAt", label: "Issued at", type: "Timestamp", required: true },
  { key: "forecastText", label: "Forecast", type: "String", required: true },
  { key: "forecastCode", label: "Forecast code", type: "String", required: false },
  { key: "summary", label: "Summary", type: "String", required: false },
  { key: "temperatureLowC", label: "Temperature low (C)", type: "Double", required: false },
  { key: "temperatureHighC", label: "Temperature high (C)", type: "Double", required: false },
  { key: "relativeHumidityLowPct", label: "Relative humidity low (%)", type: "Double", required: false },
  { key: "relativeHumidityHighPct", label: "Relative humidity high (%)", type: "Double", required: false },
  { key: "windDirection", label: "Wind direction", type: "String", required: false },
  { key: "windSpeedLowSourceValue", label: "Wind speed low (source value)", type: "Double", required: false },
  { key: "windSpeedHighSourceValue", label: "Wind speed high (source value)", type: "Double", required: false },
  { key: "windSpeedUnit", label: "Wind speed unit", type: "String", required: false },
  { key: "dataClass", label: "Data class", type: "String", required: true },
  { key: "sourceId", label: "Source ID", type: "String", required: true },
  { key: "sourceUpdatedAt", label: "Source updated at", type: "Timestamp", required: true }
];

const OUTPUT_KEYS = new Set(OUTPUT_FIELDS.map((field) => field.key));
const NUMERIC_TARGETS = new Set(OUTPUT_FIELDS.filter((field) => field.type === "Double").map((field) => field.key));
const TIMESTAMP_TARGETS = new Set(OUTPUT_FIELDS.filter((field) => field.type === "Timestamp").map((field) => field.key));

export function createWeatherForecastMappingBlueprintKindHandler(
  dependencies: WeatherForecastMappingBlueprintDependencies
) {
  const { materializationError, record, array, string, finiteNumber, safeId } = dependencies;

  function expression(value: unknown, label: string): ValueExpression {
    const candidate = record(value, label);
    const scope = string(candidate.scope, `${label}.scope`) as ValueExpression["scope"];
    if (!["source", "item", "map_key", "map_value", "literal"].includes(scope)) {
      throw materializationError(`${label}.scope is unsupported`);
    }
    if (scope === "literal") return { scope, value: string(candidate.value, `${label}.value`) };
    if (scope === "map_key") return { scope };
    const path = candidate.path === undefined ? "" : string(candidate.path, `${label}.path`);
    return { scope, ...(path ? { path } : {}) };
  }

  function parse(
    root: JsonRecord,
    draft: PipelineMappingBlueprintDraft,
    workspace: PipelineWorkspaceState
  ): WeatherForecastParsedMappingBlueprint {
    if (root.schemaVersion !== 1 || root.mappingKind !== "weather_forecast") {
      throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsupported schema or mapping kind`);
    }
    if (root.projectId !== workspace.projectBinding.projectId || root.pipelineId !== workspace.projectBinding.resourceId) {
      throw materializationError(`pipeline mapping blueprint ${draft.id} is outside the active project Pipeline scope`, 403);
    }
    if (root.dataClass !== "licensed" || "union" in root) {
      throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsafe data class or a union plan unsupported by this materializer`);
    }
    const requiredSourceMarkings = array(root.requiredSourceMarkings, "requiredSourceMarkings")
      .map((value) => string(value, "requiredSourceMarkings[]"));
    if (!requiredSourceMarkings.includes("licensed") || new Set(requiredSourceMarkings).size !== requiredSourceMarkings.length) {
      throw materializationError(`pipeline mapping blueprint ${draft.id} has an invalid required Source marking contract`);
    }
    const outputs = array(root.outputs, "outputs").map((value) => record(value, "output"));
    const outputBySource = new Map(outputs.map((output) => [string(output.sourceId, "output.sourceId"), output]));
    const outputContract = record(root.outputContract, "outputContract");
    const defaultOntologyOutput = outputContract.ontologyOutput === undefined
      ? null
      : record(outputContract.ontologyOutput, "outputContract.ontologyOutput");
    if (defaultOntologyOutput && defaultOntologyOutput.primaryKeyColumnKey !== "weatherForecastId") {
      throw materializationError("weather forecast mapping must use weatherForecastId as its primary key");
    }
    const inputs = array(root.inputs, "inputs").map((value, inputIndex): WeatherForecastInput => {
      const input = record(value, `inputs[${inputIndex}]`);
      const sourceId = string(input.sourceId, `inputs[${inputIndex}].sourceId`);
      const output = outputBySource.get(sourceId);
      if (!output || output.deploymentStatus !== "prepared_not_deployed") {
        throw materializationError(`pipeline mapping source ${sourceId} is missing a prepared output`);
      }
      const ontologyOutput = output.ontologyOutput === undefined
        ? defaultOntologyOutput
        : record(output.ontologyOutput, `outputs[${inputIndex}].ontologyOutput`);
      if (!ontologyOutput) {
        throw materializationError(
          `pipeline mapping source ${sourceId} must declare its ontologyOutput; no generic object-type fallback is configured`
        );
      }
      if (ontologyOutput.primaryKeyColumnKey !== "weatherForecastId") {
        throw materializationError(
          `pipeline mapping source ${sourceId} must target weatherForecastId as its primary key`
        );
      }
      const maxAgeMinutes = finiteNumber(input.maxAgeMinutes, `inputs[${inputIndex}].maxAgeMinutes`);
      if (!Number.isSafeInteger(maxAgeMinutes) || maxAgeMinutes < 1 || maxAgeMinutes > 1_440) {
        throw materializationError(`pipeline mapping source ${sourceId} has an invalid freshness threshold`);
      }
      if (input.expectedRowCount !== undefined && input.allowedRowCounts !== undefined) {
        throw materializationError(`pipeline mapping source ${sourceId} must declare either expectedRowCount or allowedRowCounts`);
      }
      const allowedRowCounts = (input.allowedRowCounts === undefined
        ? [finiteNumber(input.expectedRowCount, `inputs[${inputIndex}].expectedRowCount`)]
        : array(input.allowedRowCounts, `inputs[${inputIndex}].allowedRowCounts`)
          .map((value, rowCountIndex) =>
            finiteNumber(value, `inputs[${inputIndex}].allowedRowCounts[${rowCountIndex}]`)))
        .sort((left, right) => left - right);
      if (allowedRowCounts.some((rowCount) =>
        !Number.isSafeInteger(rowCount) || rowCount < 1 || rowCount > 10_000)
        || new Set(allowedRowCounts).size !== allowedRowCounts.length) {
        throw materializationError(`pipeline mapping source ${sourceId} has an invalid allowed row-count contract`);
      }
      const jsonFields = array(input.jsonFields, `inputs[${inputIndex}].jsonFields`)
        .map((field) => string(field, `inputs[${inputIndex}].jsonFields[]`));
      if (new Set(jsonFields).size !== jsonFields.length) {
        throw materializationError(`pipeline mapping source ${sourceId} has duplicate JSON fields`);
      }
      const projections = array(input.projections, `inputs[${inputIndex}].projections`)
        .map((projectionValue, projectionIndex): ForecastProjection => {
          const projection = record(projectionValue, `inputs[${inputIndex}].projections[${projectionIndex}]`);
          const mode = string(projection.mode, "projection.mode") as ForecastProjection["mode"];
          if (!["array_items", "object", "array_map_entries"].includes(mode)) {
            throw materializationError(`pipeline mapping source ${sourceId} has an unsupported projection mode`);
          }
          const mappings = Object.fromEntries(Object.entries(record(projection.mappings, "projection.mappings"))
            .map(([target, mapping]) => {
              if (!OUTPUT_KEYS.has(target) || ["weatherForecastId", "dataClass", "sourceId"].includes(target)) {
                throw materializationError(`pipeline mapping source ${sourceId} has unsupported target ${target}`);
              }
              return [target, expression(mapping, `projection.mappings.${target}`)];
            }));
          const requiredTargets = array(projection.requiredTargets, "projection.requiredTargets")
            .map((target) => string(target, "projection.requiredTargets[]"));
          for (const target of ["forecastKind", "areaName", "validFrom", "issuedAt", "forecastText", "sourceUpdatedAt"]) {
            if (!requiredTargets.includes(target) || !(target in mappings)) {
              throw materializationError(`pipeline mapping source ${sourceId} projection is missing required target ${target}`);
            }
          }
          const unitContracts = projection.unitContracts === undefined ? [] : array(projection.unitContracts, "projection.unitContracts")
            .map((contractValue): ForecastProjection["unitContracts"][number] => {
              const contract = record(contractValue, "projection.unitContract");
              const targets = array(contract.targets, "projection.unitContract.targets")
                .map((target) => string(target, "projection.unitContract.targets[]"));
              if (targets.some((target) => !NUMERIC_TARGETS.has(target) || !(target in mappings))) {
                throw materializationError(`pipeline mapping source ${sourceId} unit contract has an unsupported target`);
              }
              return {
                expression: expression(contract.expression, "projection.unitContract.expression"),
                expected: string(contract.expected, "projection.unitContract.expected"),
                targets
              };
            });
          return {
            mode,
            ...(projection.arrayPath === undefined ? {} : { arrayPath: string(projection.arrayPath, "projection.arrayPath") }),
            ...(projection.objectPath === undefined ? {} : { objectPath: string(projection.objectPath, "projection.objectPath") }),
            ...(projection.mapPath === undefined ? {} : { mapPath: string(projection.mapPath, "projection.mapPath") }),
            mappings,
            requiredTargets,
            unitContracts
          };
        });
      return {
        sourceId,
        outputName: string(output.outputName, "output.outputName"),
        ontologyOutput: {
          objectTypeId: string(
            ontologyOutput.objectTypeId,
            `outputs[${inputIndex}].ontologyOutput.objectTypeId`
          ),
          objectTypeName: string(
            ontologyOutput.objectTypeName,
            `outputs[${inputIndex}].ontologyOutput.objectTypeName`
          ),
          objectTypePluralName: string(
            ontologyOutput.objectTypePluralName,
            `outputs[${inputIndex}].ontologyOutput.objectTypePluralName`
          ),
          primaryKeyColumnKey: "weatherForecastId"
        },
        jsonFields,
        projections,
        maxAgeMinutes,
        allowedRowCounts,
        requiredSourceMarkings
      };
    });
    if (inputs.length !== outputs.length || new Set(inputs.map((input) => input.sourceId)).size !== inputs.length) {
      throw materializationError("pipeline mapping blueprint must have one unique output per input");
    }
    return { kind: "weather_forecast", inputs, maxAgeMinutes: Math.max(...inputs.map((input) => input.maxAgeMinutes)) };
  }

  function atPath(value: unknown, path = ""): unknown {
    if (!path) return value;
    return path.split(".").reduce<unknown>((current, part) => {
      if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
      return (current as JsonRecord)[part];
    }, value);
  }

  function evaluate(expression: ValueExpression, source: JsonRecord, item: unknown, mapKey?: string, mapValue?: unknown): unknown {
    if (expression.scope === "literal") return expression.value;
    if (expression.scope === "map_key") return mapKey;
    const base = expression.scope === "source" ? source : expression.scope === "item" ? item : mapValue;
    return atPath(base, expression.path);
  }

  function outputValue(value: unknown, target: string, label: string): string {
    if (value === null || value === undefined || value === "") return "";
    if (NUMERIC_TARGETS.has(target)) {
      if (typeof value !== "number" || !Number.isFinite(value)) throw materializationError(`${label} must be a finite source number`);
      return String(value);
    }
    if (TIMESTAMP_TARGETS.has(target)) {
      if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw materializationError(`${label} must be a valid source timestamp`);
      return value;
    }
    if (typeof value !== "string" || !value.trim()) throw materializationError(`${label} must be a non-empty source string`);
    return value.trim();
  }

  function materialize(input: WeatherForecastInput, context: MaterializationContext): PipelineLocalOutputRecord[] {
    const { preview } = context;
    const sourceMarkings = preview.provenance.security?.markings ?? [];
    const missingMarkings = input.requiredSourceMarkings.filter((marking) => !sourceMarkings.includes(marking));
    if (missingMarkings.length) {
      throw materializationError(`pipeline mapping source ${input.sourceId} is missing required security markings: ${missingMarkings.join(", ")}`);
    }
    if (!preview.rows.length || preview.rowCount !== preview.rows.length) {
      throw materializationError(`pipeline mapping source ${input.sourceId} does not expose a complete non-empty governed snapshot`);
    }
    const indexes = new Map(preview.fields.map((field, index) => [field.name, index]));
    const missingJsonFields = input.jsonFields.filter((field) => !indexes.has(field));
    if (missingJsonFields.length) throw materializationError(`pipeline mapping source ${input.sourceId} is missing JSON fields: ${missingJsonFields.join(", ")}`);
    const outputIndexes = new Map(OUTPUT_FIELDS.map((field, index) => [field.key, index]));
    const rows: string[][] = [];
    for (const [sourceRowIndex, sourceRow] of preview.rows.entries()) {
      const source: JsonRecord = Object.fromEntries(preview.fields.map((field, index) => [field.name, sourceRow[index] ?? ""]));
      for (const field of input.jsonFields) {
        try {
          source[field] = JSON.parse(String(source[field]));
        } catch {
          throw materializationError(`pipeline mapping source ${input.sourceId} row ${sourceRowIndex + 1} has invalid or truncated JSON in ${field}`);
        }
      }
      for (const [projectionIndex, projection] of input.projections.entries()) {
        const contexts: Array<{ item: unknown; mapKey?: string; mapValue?: unknown }> = [];
        if (projection.mode === "object") {
          const item = atPath(source, projection.objectPath);
          if (!item || typeof item !== "object" || Array.isArray(item)) throw materializationError(`projection ${projectionIndex + 1} objectPath is not an object`);
          contexts.push({ item });
        } else {
          const items = atPath(source, projection.arrayPath);
          if (!Array.isArray(items) || !items.length) throw materializationError(`projection ${projectionIndex + 1} arrayPath is not a non-empty array`);
          for (const item of items) {
            if (projection.mode === "array_items") contexts.push({ item });
            else {
              const map = atPath(item, projection.mapPath);
              if (!map || typeof map !== "object" || Array.isArray(map) || !Object.keys(map).length) {
                throw materializationError(`projection ${projectionIndex + 1} mapPath is not a non-empty object`);
              }
              for (const [mapKey, mapValue] of Object.entries(map as JsonRecord)) contexts.push({ item, mapKey, mapValue });
            }
          }
        }
        for (const rowContext of contexts) {
          for (const contract of projection.unitContracts) {
            if (evaluate(contract.expression, source, rowContext.item, rowContext.mapKey, rowContext.mapValue) !== contract.expected) {
              throw materializationError(`pipeline mapping source ${input.sourceId} changed a declared source unit contract`);
            }
          }
          const target = Array<string>(OUTPUT_FIELDS.length).fill("");
          const set = (key: string, value: string) => { target[outputIndexes.get(key)!] = value; };
          for (const [key, mapping] of Object.entries(projection.mappings)) {
            set(key, outputValue(evaluate(mapping, source, rowContext.item, rowContext.mapKey, rowContext.mapValue), key, `${input.sourceId}.${key}`));
          }
          for (const required of projection.requiredTargets) {
            if (!target[outputIndexes.get(required)!]) throw materializationError(`pipeline mapping source ${input.sourceId} produced an empty required ${required}`);
          }
          set("dataClass", "licensed");
          set("sourceId", input.sourceId);
          set("weatherForecastId", [
            input.sourceId,
            target[outputIndexes.get("forecastKind")!],
            target[outputIndexes.get("areaName")!],
            target[outputIndexes.get("validFrom")!]
          ].join(":"));
          rows.push(target);
        }
      }
    }
    const primaryKeyIndex = outputIndexes.get("weatherForecastId")!;
    if (new Set(rows.map((row) => row[primaryKeyIndex])).size !== rows.length) {
      throw materializationError(`pipeline mapping source ${input.sourceId} produced duplicate WeatherForecast primary keys`);
    }
    if (!input.allowedRowCounts.includes(rows.length)) {
      throw materializationError(
        `pipeline mapping source ${input.sourceId} produced ${rows.length} WeatherForecast rows; allowed counts are ${input.allowedRowCounts.join(", ")}`
      );
    }
    const latestSourceUpdatedAt = Math.max(...rows.map((row) => Date.parse(row[outputIndexes.get("sourceUpdatedAt")!])));
    if (!Number.isFinite(latestSourceUpdatedAt)
      || Date.parse(context.now) - latestSourceUpdatedAt > input.maxAgeMinutes * 60_000) {
      throw materializationError(`pipeline mapping source ${input.sourceId} exceeds its declared forecast freshness threshold`);
    }
    const columns: PipelinePreviewColumn[] = OUTPUT_FIELDS.map((field) => ({ ...field, sourceId: input.sourceId }));
    return [{
      id: `local-output:mapping:${safeId(input.sourceId)}`,
      sourceNodeId: `sync:${context.syncId}`,
      targetName: input.outputName,
      createdAt: context.now,
      preview: {
        kind: "tabular",
        fileName: `${input.outputName}.json`,
        sizeBytes: new TextEncoder().encode(JSON.stringify(rows)).byteLength,
        columns,
        rows,
        rowCount: rows.length,
        datasetName: input.outputName,
        datasetReference: {
          datasetId: input.outputName,
          name: input.outputName,
          sourceId: input.sourceId,
          projectId: context.workspace.projectBinding.projectId,
          resourceId: context.workspace.projectBinding.resourceId,
          resourceType: context.workspace.projectBinding.resourceType,
          schema: OUTPUT_FIELDS.map((field) => ({
            id: field.key,
            label: field.label,
            type: field.type === "Double" ? "double" : field.type === "Timestamp" ? "timestamp" : "string",
            required: field.required
          }))
        }
      },
      ontologyOutput: {
        objectTypeId: input.ontologyOutput.objectTypeId,
        objectTypeName: input.ontologyOutput.objectTypeName,
        objectTypePluralName: input.ontologyOutput.objectTypePluralName,
        primaryKeyColumnKey: "weatherForecastId",
        fields: OUTPUT_FIELDS.map((field) => ({
          columnKey: field.key,
          displayName: field.label,
          type: field.type,
          ...(field.key === "weatherForecastId" ? { primaryKey: true } : {})
        }))
      },
      governance: {
        dataClass: "licensed",
        requiredForDeploy: true,
        freshness: { timestampColumnKey: "sourceUpdatedAt", maxAgeMinutes: input.maxAgeMinutes }
      },
      materializationProvenance: {
        provider: "governed_mapping_blueprint",
        sourceIds: [input.sourceId],
        syncIds: [context.syncId],
        snapshotIds: context.materialization.snapshotIds,
        activeViewTransactionIds: context.materialization.activeViewTransactionIds,
        security: preview.provenance.security ?? { markings: [] },
        diagnostics: [
          `Expanded ${rows.length} forecast row(s) from lossless governed JSON fields.`,
          "Preserved provider wind-speed values without inventing a unit."
        ]
      }
    }];
  }

  return {
    kind: "weather_forecast" as const,
    requiresCompleteGovernedMirror: true as const,
    parse,
    materialize
  };
}
