import {
  spatialGeometry,
  spatialGeometryAreaSquareMeters,
  spatialGeometryPositionCount
} from "#shared/spatial";
import type {
  PipelineLocalOutputRecord,
  PipelineMappingBlueprintDraft,
  PipelinePreviewColumn,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { DataConnectionSourcePreviewResponse } from "#shared/data-connection";

type JsonRecord = Record<string, unknown>;
type GovernedSourceMaterialization = {
  preview: DataConnectionSourcePreviewResponse;
  snapshotIds: string[];
  activeViewTransactionIds: string[];
};

export type GeoBoundaryInput = {
  sourceId: string;
  fieldMappings: {
    sourceType: string;
    sourceId: string;
    name: string;
    category: string;
    boundaryType: string;
    boundingBox: string;
    geometry: string;
  };
  output: {
    outputName: string;
    objectTypeId: string;
    objectTypeName: string;
    objectTypePluralName: string;
    primaryKeyColumnKey: "regionId";
    sourceAttribution: string;
    requiredSourceMarkings: string[];
    maxGeometryPositions: number;
  };
};

export type GeoBoundaryParsedMappingBlueprint = {
  kind: "geo_boundary";
  inputs: GeoBoundaryInput[];
  maxAgeMinutes: number;
};

type MaterializationContext = {
  preview: DataConnectionSourcePreviewResponse;
  syncId: string;
  workspace: PipelineWorkspaceState;
  maxAgeMinutes: number;
  now: string;
  materialization: GovernedSourceMaterialization;
};

export type GeoBoundaryMappingBlueprintDependencies = {
  materializationError(message: string, status?: number): Error;
  record(value: unknown, label: string): JsonRecord;
  array(value: unknown, label: string): unknown[];
  string(value: unknown, label: string): string;
  finiteNumber(value: unknown, label: string): number;
  safeId(value: string): string;
};

const OUTPUT_FIELDS: Array<{ key: string; label: string; type: string; required: boolean }> = [
  { key: "regionId", label: "Region ID", type: "String", required: true },
  { key: "name", label: "Region name", type: "String", required: true },
  { key: "sourceType", label: "Source object type", type: "String", required: true },
  { key: "sourceObjectId", label: "Source object ID", type: "String", required: true },
  { key: "category", label: "Boundary category", type: "String", required: true },
  { key: "boundaryType", label: "Boundary type", type: "String", required: true },
  { key: "boundingBox", label: "Bounding box", type: "String", required: true },
  { key: "geometry", label: "Boundary geometry", type: "String", required: true },
  { key: "geometryType", label: "Geometry type", type: "String", required: true },
  { key: "geometryPositionCount", label: "Geometry position count", type: "Double", required: true },
  { key: "areaSquareKm", label: "Area (square kilometres)", type: "Double", required: true },
  { key: "sourceAttribution", label: "Source attribution", type: "String", required: true },
  { key: "dataClass", label: "Data class", type: "String", required: true },
  { key: "sourceId", label: "Data Connection source ID", type: "String", required: true },
  { key: "sourceUpdatedAt", label: "Source synchronized at", type: "Timestamp", required: true }
];

export function createGeoBoundaryMappingBlueprintKindHandler(
  dependencies: GeoBoundaryMappingBlueprintDependencies
) {
  const { materializationError, record, array, string, finiteNumber, safeId } = dependencies;

  return {
    kind: "geo_boundary" as const,
    requiresCompleteGovernedMirror: true as const,
    parse(
      root: JsonRecord,
      draft: PipelineMappingBlueprintDraft,
      workspace: PipelineWorkspaceState
    ): GeoBoundaryParsedMappingBlueprint {
      if (root.schemaVersion !== 1 || root.mappingKind !== "geo_boundary") {
        throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsupported geo boundary schema`);
      }
      if (root.projectId !== workspace.projectBinding.projectId
        || root.pipelineId !== workspace.projectBinding.resourceId) {
        throw materializationError(
          `pipeline mapping blueprint ${draft.id} is outside the active project Pipeline scope`,
          403
        );
      }
      if (root.dataClass !== "public" || "union" in root) {
        throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsafe geo boundary data class`);
      }
      const freshness = record(root.freshnessPolicy, "freshnessPolicy");
      const maxAgeMinutes = finiteNumber(freshness.maxSourceAgeMinutes, "maxSourceAgeMinutes");
      if (maxAgeMinutes < 1 || maxAgeMinutes > 525_600
        || freshness.timestampField !== "sourceUpdatedAt"
        || freshness.onStale !== "block_production_publish") {
        throw materializationError(`pipeline mapping blueprint ${draft.id} has an invalid freshness policy`);
      }
      const outputs = array(root.outputs, "outputs").map((value) => record(value, "output"));
      const outputBySource = new Map(outputs.map((output) => [string(output.sourceId, "output.sourceId"), output]));
      const inputs = array(root.inputs, "inputs").map((value): GeoBoundaryInput => {
        const input = record(value, "input");
        const sourceId = string(input.sourceId, "input.sourceId");
        const output = outputBySource.get(sourceId);
        if (!output || output.deploymentStatus !== "prepared_not_deployed") {
          throw materializationError(`geo boundary source ${sourceId} is missing a prepared output`);
        }
        if (output.primaryKeyColumnKey !== "regionId") {
          throw materializationError(`geo boundary output ${sourceId} must use regionId as its primary key`);
        }
        const fieldMappings = record(input.fieldMappings, "input.fieldMappings");
        const expectedMappingKeys = [
          "sourceType", "sourceId", "name", "category", "boundaryType", "boundingBox", "geometry"
        ];
        if (Object.keys(fieldMappings).length !== expectedMappingKeys.length
          || expectedMappingKeys.some((key) => !(key in fieldMappings))) {
          throw materializationError(`geo boundary source ${sourceId} must declare the exact field mapping contract`);
        }
        const operational = record(output.operationalContract, "output.operationalContract");
        const requiredSourceMarkings = array(
          operational.requiredSourceMarkings,
          "operationalContract.requiredSourceMarkings"
        ).map((marking) => string(marking, "requiredSourceMarkings[]"));
        const maxGeometryPositions = finiteNumber(
          operational.maxGeometryPositions,
          "operationalContract.maxGeometryPositions"
        );
        if (!Number.isSafeInteger(maxGeometryPositions)
          || maxGeometryPositions < 4
          || maxGeometryPositions > 500_000) {
          throw materializationError("geo boundary maxGeometryPositions must be an integer between 4 and 500000");
        }
        return {
          sourceId,
          fieldMappings: Object.fromEntries(expectedMappingKeys.map((key) => [
            key,
            string(fieldMappings[key], `input.fieldMappings.${key}`)
          ])) as GeoBoundaryInput["fieldMappings"],
          output: {
            outputName: string(output.outputName, "output.outputName"),
            objectTypeId: string(output.objectTypeId, "output.objectTypeId"),
            objectTypeName: string(output.objectTypeName, "output.objectTypeName"),
            objectTypePluralName: string(output.objectTypePluralName, "output.objectTypePluralName"),
            primaryKeyColumnKey: "regionId",
            sourceAttribution: string(operational.sourceAttribution, "operationalContract.sourceAttribution"),
            requiredSourceMarkings: [...new Set(requiredSourceMarkings)],
            maxGeometryPositions
          }
        };
      });
      if (!inputs.length || inputs.length !== outputs.length
        || new Set(inputs.map((input) => input.sourceId)).size !== inputs.length) {
        throw materializationError("geo boundary mapping must have one unique output per input");
      }
      return { kind: "geo_boundary", inputs, maxAgeMinutes };
    },
    materialize(input: GeoBoundaryInput, context: MaterializationContext): PipelineLocalOutputRecord[] {
      const { preview, now, syncId, workspace, materialization } = context;
      const sourceMarkings = preview.provenance.security?.markings ?? [];
      const missingMarkings = input.output.requiredSourceMarkings.filter(
        (marking) => !sourceMarkings.includes(marking)
      );
      if (missingMarkings.length) {
        throw materializationError(
          `geo boundary source ${input.sourceId} is missing required security markings: ${missingMarkings.join(", ")}`
        );
      }
      const indexes = new Map(preview.fields.map((field, index) => [field.name, index]));
      const requiredFields = Object.values(input.fieldMappings);
      const missingFields = requiredFields.filter((field) => !indexes.has(field));
      if (missingFields.length) {
        throw materializationError(
          `geo boundary source ${input.sourceId} is missing fields: ${missingFields.join(", ")}`
        );
      }
      if (!preview.rows.length || preview.rowCount !== preview.rows.length) {
        throw materializationError(
          `geo boundary source ${input.sourceId} requires a complete non-empty governed mirror`
        );
      }
      const outputIndexes = new Map(OUTPUT_FIELDS.map((field, index) => [field.key, index]));
      const rows = preview.rows.map((row, rowIndex) => {
        const sourceValue = (mapping: keyof GeoBoundaryInput["fieldMappings"]) =>
          row[indexes.get(input.fieldMappings[mapping])!] ?? "";
        const sourceType = sourceValue("sourceType").trim().toLowerCase();
        const sourceObjectId = sourceValue("sourceId").trim();
        const name = sourceValue("name").trim();
        const category = sourceValue("category").trim();
        const boundaryType = sourceValue("boundaryType").trim();
        if (!/^[a-z][a-z0-9_-]{0,31}$/.test(sourceType)
          || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(sourceObjectId)
          || !name || !category || !boundaryType) {
          throw materializationError(`geo boundary row ${rowIndex + 1} has invalid source identity or labels`);
        }
        const geometry = spatialGeometry(sourceValue("geometry"));
        if (!geometry || geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") {
          throw materializationError(`geo boundary row ${rowIndex + 1} must contain Polygon or MultiPolygon geometry`);
        }
        const positionCount = spatialGeometryPositionCount(geometry);
        if (positionCount > input.output.maxGeometryPositions) {
          throw materializationError(
            `geo boundary row ${rowIndex + 1} exceeds ${input.output.maxGeometryPositions} geometry positions`
          );
        }
        const areaSquareMeters = spatialGeometryAreaSquareMeters(geometry);
        if (areaSquareMeters === null || areaSquareMeters <= 0) {
          throw materializationError(`geo boundary row ${rowIndex + 1} has a zero or invalid polygon area`);
        }
        const boundingBox = normalizedBoundingBox(sourceValue("boundingBox"), rowIndex);
        const target = Array<string>(OUTPUT_FIELDS.length).fill("");
        const set = (key: string, value: string | number) => {
          target[outputIndexes.get(key)!] = String(value);
        };
        set("regionId", `${sourceType}:${sourceObjectId}`);
        set("name", name);
        set("sourceType", sourceType);
        set("sourceObjectId", sourceObjectId);
        set("category", category);
        set("boundaryType", boundaryType);
        set("boundingBox", JSON.stringify(boundingBox));
        set("geometry", JSON.stringify(geometry));
        set("geometryType", geometry.type);
        set("geometryPositionCount", positionCount);
        set("areaSquareKm", areaSquareMeters / 1_000_000);
        set("sourceAttribution", input.output.sourceAttribution);
        set("dataClass", "public");
        set("sourceId", input.sourceId);
        set("sourceUpdatedAt", now);
        return target;
      });
      if (new Set(rows.map((row) => row[0])).size !== rows.length) {
        throw materializationError(`geo boundary source ${input.sourceId} produced duplicate regionId values`);
      }
      const columns: PipelinePreviewColumn[] = OUTPUT_FIELDS.map((field) => ({
        ...field,
        sourceId: input.sourceId
      }));
      return [{
        id: `local-output:mapping:${safeId(input.sourceId)}`,
        sourceNodeId: `sync:${syncId}`,
        targetName: input.output.outputName,
        createdAt: now,
        preview: {
          kind: "tabular",
          fileName: `${input.output.outputName}.json`,
          sizeBytes: new TextEncoder().encode(JSON.stringify(rows)).byteLength,
          columns,
          rows,
          rowCount: rows.length,
          datasetName: input.output.outputName,
          datasetReference: {
            datasetId: input.output.outputName,
            name: input.output.outputName,
            sourceId: input.sourceId,
            projectId: workspace.projectBinding.projectId,
            resourceId: workspace.projectBinding.resourceId,
            resourceType: workspace.projectBinding.resourceType,
            schema: OUTPUT_FIELDS.map((field) => ({
              id: field.key,
              label: field.label,
              type: field.type === "Double" ? "double" : field.type === "Timestamp" ? "timestamp" : "string",
              required: field.required
            }))
          }
        },
        ontologyOutput: {
          objectTypeId: input.output.objectTypeId,
          objectTypeName: input.output.objectTypeName,
          objectTypePluralName: input.output.objectTypePluralName,
          primaryKeyColumnKey: input.output.primaryKeyColumnKey,
          fields: OUTPUT_FIELDS.map((field) => ({
            columnKey: field.key,
            displayName: field.label,
            type: field.type,
            ...(field.key === input.output.primaryKeyColumnKey ? { primaryKey: true } : {})
          }))
        },
        governance: {
          dataClass: "public",
          requiredForDeploy: true,
          freshness: { timestampColumnKey: "sourceUpdatedAt", maxAgeMinutes: context.maxAgeMinutes }
        },
        materializationProvenance: {
          provider: "governed_mapping_blueprint",
          sourceIds: [input.sourceId],
          syncIds: [syncId],
          snapshotIds: materialization.snapshotIds,
          activeViewTransactionIds: materialization.activeViewTransactionIds,
          security: preview.provenance.security ?? { markings: [] },
          diagnostics: [
            `Validated ${rows.length} governed polygon boundary row(s).`,
            "Derived polygon area through the shared WGS84 spatial calculation capability.",
            `Preserved source attribution: ${input.output.sourceAttribution}.`
          ]
        }
      }];
    }
  };

  function normalizedBoundingBox(value: string, rowIndex: number): [number, number, number, number] {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (!Array.isArray(parsed) || parsed.length !== 4) throw new Error("expected four values");
      const values = parsed.map(Number);
      if (!values.every(Number.isFinite)) throw new Error("values must be finite");
      const [south, north, west, east] = values;
      if (south! < -90 || north! > 90 || west! < -180 || east! > 180 || south! > north!) {
        throw new Error("values are outside WGS84 bounds");
      }
      return [south!, north!, west!, east!];
    } catch {
      throw materializationError(`geo boundary row ${rowIndex + 1} has an invalid bounding box`);
    }
  }
}
