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

export type CadDrawingEvidenceInput = {
  sourceId: string;
  syncId: string;
  targetObjectTypeId: "CadTakeoffSummary";
  output: {
    outputName: string;
    objectTypeId: string;
    objectTypeName: string;
    objectTypePluralName: string;
    primaryKeyColumnKey: "evidenceId";
  };
};

export type CadDrawingEvidenceParsedMappingBlueprint = {
  kind: "cad_drawing_evidence";
  inputs: CadDrawingEvidenceInput[];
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

export type CadDrawingEvidenceMappingBlueprintDependencies = {
  materializationError(message: string, status?: number): Error;
  record(value: unknown, label: string): JsonRecord;
  array(value: unknown, label: string): unknown[];
  string(value: unknown, label: string): string;
};

const OUTPUT_FIELDS: Array<{ key: string; label: string; type: string; required: boolean }> = [
  { key: "evidenceId", label: "Evidence ID", type: "String", required: true },
  { key: "drawingId", label: "Drawing ID", type: "String", required: true },
  { key: "drawingSourceSha256", label: "Drawing SHA-256", type: "String", required: true },
  { key: "aggregateCount", label: "Evidence aggregate count", type: "Double", required: true },
  { key: "layersJson", label: "Observed CAD layers", type: "String", required: true },
  { key: "entityTypesJson", label: "Observed CAD entity types", type: "String", required: true },
  { key: "metricKindsJson", label: "Observed metric kinds", type: "String", required: true },
  { key: "summaryIdsJson", label: "CAD summary IDs", type: "String", required: true },
  { key: "evidenceRowsJson", label: "Complete bounded CAD evidence aggregates", type: "String", required: true },
  { key: "truncatedAggregateCount", label: "Aggregates with truncated entity ID lists", type: "Double", required: true },
  { key: "interpretationStatus", label: "Interpretation status", type: "String", required: true },
  { key: "sourceId", label: "Data Connection source ID", type: "String", required: true },
  { key: "sourceUpdatedAt", label: "Source synchronized at", type: "Timestamp", required: true }
];

const SOURCE_FIELDS = [
  "summaryId", "drawingId", "drawingSourceSha256", "layer", "entityType", "metricKind",
  "sourceUnitCode", "normalizedUnit", "itemCount", "sourceValue", "normalizedValue",
  "evidenceCount", "evidenceEntityIdsJson", "evidenceTruncated", "calculation"
];

export function createCadDrawingEvidenceMappingBlueprintKindHandler(
  dependencies: CadDrawingEvidenceMappingBlueprintDependencies
) {
  const { materializationError, record, array, string } = dependencies;
  return {
    kind: "cad_drawing_evidence" as const,
    requiresCompleteGovernedMirror: true as const,
    parse(
      root: JsonRecord,
      draft: PipelineMappingBlueprintDraft,
      workspace: PipelineWorkspaceState
    ): CadDrawingEvidenceParsedMappingBlueprint {
      if (root.schemaVersion !== 1 || root.mappingKind !== "cad_drawing_evidence") {
        throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsupported CAD evidence schema`);
      }
      if (root.projectId !== workspace.projectBinding.projectId || root.pipelineId !== workspace.projectBinding.resourceId) {
        throw materializationError(`pipeline mapping blueprint ${draft.id} is outside the active project Pipeline scope`, 403);
      }
      if (root.dataClass !== "engineering" || "union" in root) {
        throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsafe engineering data class`);
      }
      const freshness = record(root.freshnessPolicy, "freshnessPolicy");
      if (!Number.isFinite(freshness.maxSourceAgeMinutes)
        || Number(freshness.maxSourceAgeMinutes) < 1
        || Number(freshness.maxSourceAgeMinutes) > 525_600
        || freshness.timestampField !== "sourceUpdatedAt"
        || freshness.onStale !== "block_production_publish") {
        throw materializationError(`pipeline mapping blueprint ${draft.id} has an invalid freshness policy`);
      }
      const outputs = array(root.outputs, "outputs").map((value) => record(value, "output"));
      if (outputs.length !== 1) throw materializationError("CAD drawing evidence mapping must declare exactly one output");
      const output = outputs[0]!;
      if (output.deploymentStatus !== "prepared_not_deployed" || output.primaryKeyColumnKey !== "evidenceId") {
        throw materializationError("CAD drawing evidence output must be prepared and keyed by evidenceId");
      }
      const inputs = array(root.inputs, "inputs").map((value): CadDrawingEvidenceInput => {
        const input = record(value, "input");
        const sourceId = string(input.sourceId, "input.sourceId");
        if (output.sourceId !== sourceId) throw materializationError(`CAD drawing source ${sourceId} has no matching output`);
        if (string(input.targetObjectTypeId, "input.targetObjectTypeId") !== "CadTakeoffSummary") {
          throw materializationError("CAD drawing evidence mapping must consume CadTakeoffSummary");
        }
        return {
          sourceId,
          syncId: string(input.syncId, "input.syncId"),
          targetObjectTypeId: "CadTakeoffSummary",
          output: {
            outputName: string(output.outputName, "output.outputName"),
            objectTypeId: string(output.objectTypeId, "output.objectTypeId"),
            objectTypeName: string(output.objectTypeName, "output.objectTypeName"),
            objectTypePluralName: string(output.objectTypePluralName, "output.objectTypePluralName"),
            primaryKeyColumnKey: "evidenceId"
          }
        };
      });
      if (inputs.length !== 1) throw materializationError("CAD drawing evidence mapping requires exactly one governed summary input");
      return { kind: "cad_drawing_evidence", inputs, maxAgeMinutes: Number(freshness.maxSourceAgeMinutes) };
    },
    materialize(input: CadDrawingEvidenceInput, context: MaterializationContext): PipelineLocalOutputRecord[] {
      const { preview, syncId, workspace, now, materialization } = context;
      const sourceIndexes = new Map(preview.fields.map((field, index) => [field.name, index]));
      const missing = SOURCE_FIELDS.filter((field) => !sourceIndexes.has(field));
      if (missing.length) throw materializationError(`CAD takeoff summary is missing fields: ${missing.join(", ")}`);
      if (!preview.rows.length || preview.rows.length !== preview.rowCount) {
        throw materializationError("CAD drawing evidence requires a complete non-empty governed summary mirror");
      }
      const outputIndexes = new Map(OUTPUT_FIELDS.map((field, index) => [field.key, index]));
      const value = (row: string[], field: string) => row[sourceIndexes.get(field)!] ?? "";
      const evidenceRows = preview.rows.map((row, rowIndex) => {
        const summaryId = value(row, "summaryId").trim();
        const drawingId = value(row, "drawingId").trim();
        const sha256 = value(row, "drawingSourceSha256").trim();
        const layer = value(row, "layer").trim();
        const entityType = value(row, "entityType").trim();
        const metricKind = value(row, "metricKind").trim();
        const itemCount = Number(value(row, "itemCount"));
        const evidenceCount = Number(value(row, "evidenceCount"));
        if (!summaryId || !drawingId || !/^[a-f0-9]{64}$/iu.test(sha256) || !layer || !entityType || !metricKind
          || !Number.isSafeInteger(itemCount) || itemCount < 0
          || !Number.isSafeInteger(evidenceCount) || evidenceCount < itemCount) {
          throw materializationError(`CAD drawing evidence row ${rowIndex + 1} has invalid identity, metric, or evidence parity`);
        }
        const evidence = {
          summaryId,
          drawingId,
          drawingSourceSha256: sha256,
          layer,
          entityType,
          metricKind,
          sourceUnitCode: Number(value(row, "sourceUnitCode")),
          normalizedUnit: value(row, "normalizedUnit"),
          itemCount,
          sourceValue: Number(value(row, "sourceValue")),
          normalizedValue: value(row, "normalizedValue") === "" ? null : Number(value(row, "normalizedValue")),
          evidenceCount,
          evidenceTruncated: value(row, "evidenceTruncated") === "true",
          calculation: value(row, "calculation")
        };
        return {
          ...evidence,
          displayLine: [
            summaryId, layer, entityType, metricKind,
            `itemCount=${itemCount}`,
            `sourceValue=${evidence.sourceValue}`,
            `normalizedValue=${evidence.normalizedValue ?? ""}`,
            `normalizedUnit=${evidence.normalizedUnit}`,
            `evidenceCount=${evidenceCount}`,
            `evidenceTruncated=${evidence.evidenceTruncated}`,
            `calculation=${evidence.calculation}`
          ].join(" | ")
        };
      });
      if (new Set(evidenceRows.map((row) => row.summaryId)).size !== evidenceRows.length) {
        throw materializationError("CAD drawing evidence contains duplicate summary IDs");
      }
      const drawingIds = [...new Set(evidenceRows.map((row) => row.drawingId))];
      const drawingHashes = [...new Set(evidenceRows.map((row) => row.drawingSourceSha256))];
      if (drawingIds.length !== 1 || drawingHashes.length !== 1) {
        throw materializationError("CAD drawing evidence profile must resolve to one immutable drawing");
      }
      const byLayer = new Map<string, typeof evidenceRows>();
      for (const row of evidenceRows) byLayer.set(row.layer, [...(byLayer.get(row.layer) ?? []), row]);
      const rows = [...byLayer.entries()].map(([layer, layerRows]) => {
        const target = Array<string>(OUTPUT_FIELDS.length).fill("");
        const set = (key: string, item: string | number | boolean) => { target[outputIndexes.get(key)!] = String(item); };
        set("evidenceId", `cad-evidence-layer:${drawingIds[0]}:${layer}`);
        set("drawingId", drawingIds[0]!);
        set("drawingSourceSha256", drawingHashes[0]!);
        set("aggregateCount", layerRows.length);
        set("layersJson", JSON.stringify([layer]));
        set("entityTypesJson", JSON.stringify([...new Set(layerRows.map((row) => row.entityType))]));
        set("metricKindsJson", JSON.stringify([...new Set(layerRows.map((row) => row.metricKind))]));
        set("summaryIdsJson", JSON.stringify(layerRows.map((row) => row.summaryId)));
        set("evidenceRowsJson", JSON.stringify(layerRows.map((row) => row.displayLine)));
        set("truncatedAggregateCount", layerRows.filter((row) => row.evidenceTruncated).length);
        set("interpretationStatus", "evidence_only_review_required");
        set("sourceId", input.sourceId);
        set("sourceUpdatedAt", now);
        return target;
      });
      const columns: PipelinePreviewColumn[] = OUTPUT_FIELDS.map((field) => ({ ...field, sourceId: input.sourceId }));
      return [{
        id: `local-output:mapping:${input.sourceId}:cad-drawing-evidence`,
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
              type: field.type === "Double" ? "double"
                : field.type === "Boolean" ? "boolean"
                  : field.type === "Timestamp" ? "timestamp" : "string",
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
          dataClass: "governed",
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
            `Partitioned ${evidenceRows.length} connector-produced CAD evidence aggregate(s) into ${rows.length} layer-scoped evidence profile(s) without business classification.`,
            "CAD parsing, geometry, unit normalization, and evidence aggregation remain in the heavy connector.",
            "The platform projection is evidence-only and requires human review before takeoff or BOQ use."
          ]
        }
      }];
    }
  };
}
