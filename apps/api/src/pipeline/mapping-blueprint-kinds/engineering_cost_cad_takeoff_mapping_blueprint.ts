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

export type EngineeringCostCadTakeoffMetricKind = "count" | "length" | "area";

export type EngineeringCostCadTakeoffRule = {
  ruleId: string;
  layerPattern: string;
  sourceLayerLabel?: string;
  entityType?: string;
  metricKind: EngineeringCostCadTakeoffMetricKind;
  specialty: string;
  componentCategory: string;
  componentName: string;
  decision: "include" | "exclude";
  unitsPerPosition: number;
  outputUnit: string;
  ruleReference: string;
  ruleDescription: string;
  confidence: number;
  reviewRequired: boolean;
};

export type EngineeringCostCadTakeoffInput = {
  sourceId: string;
  syncId: string;
  targetObjectTypeId: "CadTakeoffSummary";
  rules: EngineeringCostCadTakeoffRule[];
  englishSafeUnmatchedLabels: boolean;
  output: {
    outputName: string;
    objectTypeId: string;
    objectTypeName: string;
    objectTypePluralName: string;
    primaryKeyColumnKey: "candidateId";
  };
};

export type EngineeringCostCadTakeoffParsedMappingBlueprint = {
  kind: "engineering_cost_cad_takeoff";
  inputs: EngineeringCostCadTakeoffInput[];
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

export type EngineeringCostCadTakeoffMappingBlueprintDependencies = {
  materializationError(message: string, status?: number): Error;
  record(value: unknown, label: string): JsonRecord;
  array(value: unknown, label: string): unknown[];
  string(value: unknown, label: string): string;
  finiteNumber(value: unknown, label: string): number;
  safeId(value: string): string;
};

const OUTPUT_FIELDS: Array<{ key: string; label: string; type: string; required: boolean }> = [
  { key: "candidateId", label: "Candidate ID", type: "String", required: true },
  { key: "summaryId", label: "CAD summary ID", type: "String", required: true },
  { key: "drawingId", label: "Drawing ID", type: "String", required: true },
  { key: "drawingSourceSha256", label: "Drawing SHA-256", type: "String", required: true },
  { key: "specialty", label: "Specialty", type: "String", required: true },
  { key: "componentCategory", label: "Component category", type: "String", required: true },
  { key: "componentName", label: "Component name", type: "String", required: true },
  { key: "decision", label: "Takeoff decision", type: "String", required: true },
  { key: "positionCount", label: "Position count", type: "Double", required: true },
  { key: "unitsPerPosition", label: "Units per position", type: "Double", required: true },
  { key: "measurementValue", label: "Connector measured value", type: "Double", required: true },
  { key: "metricKind", label: "Metric kind", type: "String", required: true },
  { key: "quantity", label: "Quantity", type: "Double", required: true },
  { key: "unit", label: "Unit", type: "String", required: true },
  { key: "sourceLayer", label: "Source CAD layer", type: "String", required: true },
  { key: "sourceEntityType", label: "Source entity type", type: "String", required: true },
  { key: "ruleReference", label: "Rule reference", type: "String", required: true },
  { key: "ruleDescription", label: "Rule description", type: "String", required: true },
  { key: "evidenceCount", label: "Evidence count", type: "Double", required: true },
  { key: "evidenceEntityIdsJson", label: "Evidence entity IDs", type: "String", required: true },
  { key: "confidence", label: "Confidence", type: "Double", required: true },
  { key: "reviewStatus", label: "Review status", type: "String", required: true },
  { key: "boqMappingStatus", label: "BOQ mapping status", type: "String", required: true },
  { key: "sourceId", label: "Data Connection source ID", type: "String", required: true },
  { key: "sourceUpdatedAt", label: "Source synchronized at", type: "Timestamp", required: true }
];

const REQUIRED_SOURCE_FIELDS = [
  "summaryId", "drawingId", "drawingSourceSha256", "layer", "entityType", "metricKind",
  "itemCount", "evidenceCount", "evidenceEntityIdsJson", "normalizedValue", "normalizedUnit"
];

const DEFAULT_OUTPUT_UNITS: Record<EngineeringCostCadTakeoffMetricKind, string> = {
  count: "count",
  length: "m",
  area: "m2"
};

export function createEngineeringCostCadTakeoffMappingBlueprintKindHandler(
  dependencies: EngineeringCostCadTakeoffMappingBlueprintDependencies
) {
  const { materializationError, record, array, string, finiteNumber, safeId } = dependencies;
  return {
    kind: "engineering_cost_cad_takeoff" as const,
    requiresCompleteGovernedMirror: true as const,
    parse(
      root: JsonRecord,
      draft: PipelineMappingBlueprintDraft,
      workspace: PipelineWorkspaceState
    ): EngineeringCostCadTakeoffParsedMappingBlueprint {
      if (root.schemaVersion !== 1 || root.mappingKind !== "engineering_cost_cad_takeoff") {
        throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsupported engineering cost CAD schema`);
      }
      if (root.projectId !== workspace.projectBinding.projectId || root.pipelineId !== workspace.projectBinding.resourceId) {
        throw materializationError(`pipeline mapping blueprint ${draft.id} is outside the active project Pipeline scope`, 403);
      }
      if (root.dataClass !== "engineering" || "union" in root) {
        throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsafe engineering data class`);
      }
      const freshness = record(root.freshnessPolicy, "freshnessPolicy");
      const maxAgeMinutes = finiteNumber(freshness.maxSourceAgeMinutes, "maxSourceAgeMinutes");
      if (maxAgeMinutes < 1 || maxAgeMinutes > 525_600
        || freshness.timestampField !== "sourceUpdatedAt"
        || freshness.onStale !== "block_production_publish") {
        throw materializationError(`pipeline mapping blueprint ${draft.id} has an invalid freshness policy`);
      }
      const outputs = array(root.outputs, "outputs").map((value) => record(value, "output"));
      if (outputs.length !== 1) throw materializationError("engineering cost CAD mapping must declare exactly one output");
      const output = outputs[0]!;
      if (output.deploymentStatus !== "prepared_not_deployed" || output.primaryKeyColumnKey !== "candidateId") {
        throw materializationError("engineering cost CAD output must be prepared and keyed by candidateId");
      }
      const inputs = array(root.inputs, "inputs").map((value): EngineeringCostCadTakeoffInput => {
        const input = record(value, "input");
        const sourceId = string(input.sourceId, "input.sourceId");
        if (outputs.length !== 1 || output.sourceId !== sourceId) {
          throw materializationError(`engineering cost CAD source ${sourceId} has no matching output`);
        }
        const targetObjectTypeId = string(input.targetObjectTypeId, "input.targetObjectTypeId");
        if (targetObjectTypeId !== "CadTakeoffSummary") {
          throw materializationError("engineering cost CAD mapping must consume CadTakeoffSummary");
        }
        const rules = array(input.rules, "input.rules").map((ruleValue): EngineeringCostCadTakeoffRule => {
          const rule = record(ruleValue, "rule");
          const layerPattern = string(rule.layerPattern, "rule.layerPattern");
          if (layerPattern.length > 160 || !layerPattern.startsWith("^") || !layerPattern.endsWith("$")
            || /\\[1-9]|\(\?[=!<]/.test(layerPattern)) {
            throw materializationError("engineering cost CAD layer patterns must be bounded anchored regexes without backreferences or lookarounds");
          }
          try { new RegExp(layerPattern, "u"); } catch { throw materializationError(`invalid engineering cost CAD layer pattern ${layerPattern}`); }
          const metricKind = string(rule.metricKind, "rule.metricKind");
          if (metricKind !== "count" && metricKind !== "length" && metricKind !== "area") {
            throw materializationError("engineering cost CAD business rules accept count, length, and area primitives only");
          }
          const decision = string(rule.decision, "rule.decision");
          if (decision !== "include" && decision !== "exclude") throw materializationError("engineering cost CAD decision must be include or exclude");
          const unitsPerPosition = finiteNumber(rule.unitsPerPosition, "rule.unitsPerPosition");
          const confidence = finiteNumber(rule.confidence, "rule.confidence");
          if (!Number.isSafeInteger(unitsPerPosition) || unitsPerPosition < 1 || unitsPerPosition > 100
            || confidence < 0 || confidence > 1 || typeof rule.reviewRequired !== "boolean") {
            throw materializationError("engineering cost CAD rule has invalid multiplicity, confidence, or review gate");
          }
          return {
            ruleId: string(rule.ruleId, "rule.ruleId"),
            layerPattern,
            ...(rule.sourceLayerLabel === undefined ? {} : { sourceLayerLabel: string(rule.sourceLayerLabel, "rule.sourceLayerLabel") }),
            ...(rule.entityType === undefined ? {} : { entityType: string(rule.entityType, "rule.entityType") }),
            metricKind,
            specialty: string(rule.specialty, "rule.specialty"),
            componentCategory: string(rule.componentCategory, "rule.componentCategory"),
            componentName: string(rule.componentName, "rule.componentName"),
            decision,
            unitsPerPosition,
            outputUnit: string(rule.outputUnit, "rule.outputUnit"),
            ruleReference: string(rule.ruleReference, "rule.ruleReference"),
            ruleDescription: string(rule.ruleDescription, "rule.ruleDescription"),
            confidence,
            reviewRequired: rule.reviewRequired
          };
        });
        if (new Set(rules.map((rule) => rule.ruleId)).size !== rules.length) {
          throw materializationError("engineering cost CAD rule IDs must be unique");
        }
        return {
          sourceId,
          syncId: string(input.syncId, "input.syncId"),
          targetObjectTypeId: "CadTakeoffSummary",
          rules,
          englishSafeUnmatchedLabels: input.englishSafeUnmatchedLabels === true,
          output: {
            outputName: string(output.outputName, "output.outputName"),
            objectTypeId: string(output.objectTypeId, "output.objectTypeId"),
            objectTypeName: string(output.objectTypeName, "output.objectTypeName"),
            objectTypePluralName: string(output.objectTypePluralName, "output.objectTypePluralName"),
            primaryKeyColumnKey: "candidateId"
          }
        };
      });
      if (inputs.length !== 1) throw materializationError("engineering cost CAD mapping requires exactly one governed summary input");
      return { kind: "engineering_cost_cad_takeoff", inputs, maxAgeMinutes };
    },
    materialize(input: EngineeringCostCadTakeoffInput, context: MaterializationContext): PipelineLocalOutputRecord[] {
      const { preview, syncId, workspace, now, materialization } = context;
      const indexes = new Map(preview.fields.map((field, index) => [field.name, index]));
      const missing = REQUIRED_SOURCE_FIELDS.filter((field) => !indexes.has(field));
      if (missing.length) throw materializationError(`CAD takeoff summary is missing fields: ${missing.join(", ")}`);
      if (!preview.rows.length || preview.rows.length !== preview.rowCount) {
        throw materializationError("CAD takeoff mapping requires a complete non-empty governed summary mirror");
      }
      const value = (row: string[], field: string) => row[indexes.get(field)!] ?? "";
      const outputIndexes = new Map(OUTPUT_FIELDS.map((field, index) => [field.key, index]));
      const declaredMetricKinds = new Set(input.rules.map((rule) => rule.metricKind));
      const rows = preview.rows
        .filter((row) => {
          const metricKind = value(row, "metricKind").trim();
          return metricKind === "count" || declaredMetricKinds.has(metricKind as EngineeringCostCadTakeoffMetricKind);
        })
        .map((row, rowIndex) => {
          const summaryId = value(row, "summaryId").trim();
          const layer = value(row, "layer").trim();
          const entityType = value(row, "entityType").trim();
          const metricKind = value(row, "metricKind").trim() as EngineeringCostCadTakeoffMetricKind;
          const positionCount = Number(value(row, "itemCount"));
          const evidenceCount = Number(value(row, "evidenceCount"));
          const normalizedRaw = value(row, "normalizedValue").trim();
          const normalizedUnit = value(row, "normalizedUnit").trim();
          if (!summaryId || !layer || !entityType || !Number.isSafeInteger(positionCount) || positionCount < 0
            || !Number.isSafeInteger(evidenceCount) || evidenceCount < positionCount) {
            throw materializationError(`CAD takeoff summary row ${rowIndex + 1} has invalid identity, counts, or evidence parity`);
          }
          const measurementValue = metricKind === "count" ? positionCount : Number(normalizedRaw);
          if (metricKind !== "count"
            && (!normalizedRaw || normalizedUnit !== DEFAULT_OUTPUT_UNITS[metricKind]
              || !Number.isFinite(measurementValue) || measurementValue < 0)) {
            throw materializationError(`CAD takeoff summary row ${rowIndex + 1} has no scale-calibrated ${metricKind} measurement for governed takeoff`);
          }
          const rule = input.rules.find((candidate) => candidate.metricKind === metricKind
            && new RegExp(candidate.layerPattern, "u").test(layer)
            && (!candidate.entityType || candidate.entityType === entityType));
          const decision = rule?.decision ?? "review";
          const unitsPerPosition = rule?.unitsPerPosition ?? 1;
          const quantity = decision === "exclude" ? 0 : measurementValue * unitsPerPosition;
          const ruleId = rule?.ruleId ?? "unmatched-cad-layer";
          const target = Array<string>(OUTPUT_FIELDS.length).fill("");
          const set = (key: string, item: string | number) => { target[outputIndexes.get(key)!] = String(item); };
          set("candidateId", `engineering-quantity:${safeId(summaryId)}:${safeId(ruleId)}`);
          set("summaryId", summaryId);
          set("drawingId", value(row, "drawingId"));
          set("drawingSourceSha256", value(row, "drawingSourceSha256"));
          set("specialty", rule?.specialty ?? "unclassified");
          set("componentCategory", rule?.componentCategory ?? "unclassified");
          set("componentName", rule?.componentName ?? (input.englishSafeUnmatchedLabels ? "Unclassified CAD component" : layer));
          set("decision", decision);
          set("positionCount", positionCount);
          set("unitsPerPosition", unitsPerPosition);
          set("measurementValue", measurementValue);
          set("metricKind", metricKind);
          set("quantity", quantity);
          set("unit", rule?.outputUnit ?? DEFAULT_OUTPUT_UNITS[metricKind]);
          set("sourceLayer", rule?.sourceLayerLabel ?? (input.englishSafeUnmatchedLabels ? "UNMATCHED_CAD_LAYER_REVIEW_GATE" : layer));
          set("sourceEntityType", entityType);
          set("ruleReference", rule?.ruleReference ?? "UNMATCHED_LAYER_REVIEW_GATE");
          set("ruleDescription", rule?.ruleDescription ?? "No approved project rule matched this CAD layer; human classification is required.");
          set("evidenceCount", evidenceCount);
          set("evidenceEntityIdsJson", value(row, "evidenceEntityIdsJson"));
          set("confidence", rule?.confidence ?? 0);
          set("reviewStatus", rule?.reviewRequired === false ? "auto_reviewed" : "review_required");
          set("boqMappingStatus", "candidate_required");
          set("sourceId", input.sourceId);
          set("sourceUpdatedAt", now);
          return target;
        });
      if (!rows.length) throw materializationError("CAD takeoff summary produced no governed takeoff candidates");
      if (new Set(rows.map((row) => row[0])).size !== rows.length) throw materializationError("CAD takeoff mapping produced duplicate candidate IDs");
      const columns: PipelinePreviewColumn[] = OUTPUT_FIELDS.map((field) => ({ ...field, sourceId: input.sourceId }));
      return [{
        id: `local-output:mapping:${safeId(input.sourceId)}:engineering-cost`,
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
            `Mapped ${rows.length} governed CAD takeoff candidate(s) across count/length/area primitives.`,
            "Kept CAD parsing and quantity primitives in the heavy connector; applied only project business rules in Pipeline Builder.",
            "BOQ codes were intentionally left unresolved for governed candidate review."
          ]
        }
      }];
    }
  };
}
