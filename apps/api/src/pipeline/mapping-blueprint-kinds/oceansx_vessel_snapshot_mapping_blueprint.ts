import type {
  PipelineLocalOutputRecord,
  PipelineMappingBlueprintDraft,
  PipelinePreviewColumn,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { DataConnectionSourcePreviewResponse } from "#shared/data-connection";
import type { DataConnectionService } from "../../data_connection/service_contract.js";

type JsonRecord = Record<string, unknown>;
type ProjectionKind =
  | "position"
  | "position_identity"
  | "arrival_identity"
  | "movement"
  | "movement_identity"
  | "particulars"
  | "vessel_type";
type Field = { key: string; label: string; type: string; required: boolean };
type GovernedSourceMaterialization = {
  preview: DataConnectionSourcePreviewResponse;
  snapshotIds: string[];
  activeViewTransactionIds: string[];
};

export type OceansXVesselSnapshotInput = {
  sourceId: string;
  outputName: string;
  projectionKind: ProjectionKind;
  objectTypeId: string;
  primaryKey: string;
  sourceTimeZoneOffset: string;
  sampleScope:
    | "fleet_snapshot"
    | "arrival_snapshot"
    | "single_vessel_parameter_sample"
    | "reference_catalog";
  maxAgeMinutes: number;
  requiredSourceMarkings: string[];
};

export type OceansXVesselSnapshotParsedMappingBlueprint = {
  kind: "oceansx_vessel_snapshot";
  inputs: OceansXVesselSnapshotInput[];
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

export type OceansXVesselSnapshotMappingBlueprintDependencies = {
  materializationError(message: string, status?: number): Error;
  record(value: unknown, label: string): JsonRecord;
  array(value: unknown, label: string): unknown[];
  string(value: unknown, label: string): string;
  finiteNumber(value: unknown, label: string): number;
  safeId(value: string): string;
};

const POSITION_FIELDS: Field[] = [
  field("positionObservationId", "Position observation ID", "String", true),
  field("vesselId", "Vessel ID", "String", true),
  field("imoNumber", "IMO number", "String"),
  field("callSign", "Call sign", "String"),
  field("mmsiNumber", "MMSI number", "String"),
  field("vesselName", "Vessel name", "String", true),
  field("vesselTypeCode", "Vessel type code", "String"),
  field("flagCode", "Flag code", "String"),
  field("observedAt", "Observed at", "Timestamp", true),
  field("latitudeDegrees", "Latitude (degrees)", "Double", true),
  field("longitudeDegrees", "Longitude (degrees)", "Double", true),
  field("latitudeSourceValue", "Latitude source value", "String"),
  field("longitudeSourceValue", "Longitude source value", "String"),
  field("speedSourceValue", "Speed source value", "Double"),
  field("courseDegrees", "Course (degrees)", "Double"),
  field("headingDegrees", "Heading (degrees)", "Double"),
  field("dimensionA", "Dimension A source value", "Double"),
  field("dimensionB", "Dimension B source value", "Double"),
  field("grossTonnageSourceValue", "Gross tonnage source value", "Double"),
  ...governanceFields()
];

const VESSEL_IDENTITY_FIELDS: Field[] = [
  field("vesselId", "Vessel ID", "String", true),
  field("name", "Vessel name", "String", true),
  field("imoNumber", "IMO number", "String"),
  field("flag", "Flag", "String"),
  field("status", "Status", "String"),
  field("vesselType", "Vessel type", "String"),
  field("flagCode", "Flag code", "String"),
  field("loaMeters", "Length overall (m)", "Double"),
  field("beamMeters", "Beam (m)", "Double"),
  field("currentDraftMeters", "Current draft (m)", "Double"),
  field("callSign", "Call sign", "String"),
  ...governanceFields()
];

const MOVEMENT_FIELDS: Field[] = [
  field("movementEventId", "Movement event ID", "String", true),
  field("vesselId", "Vessel ID", "String", true),
  field("imoNumber", "IMO number", "String"),
  field("callSign", "Call sign", "String"),
  field("vesselName", "Vessel name", "String", true),
  field("flagCode", "Flag code", "String"),
  field("movementTypeCode", "Movement type code", "String", true),
  field("movementStatusCode", "Movement status code", "String", true),
  field("locationFromId", "Location from", "String", true),
  field("locationToId", "Location to", "String", true),
  field("startAt", "Movement start", "Timestamp", true),
  field("endAt", "Movement end", "Timestamp"),
  field("draftSourceValue", "Draft source value", "Double"),
  field("heightSourceValue", "Height source value", "Double"),
  ...governanceFields()
];

const PARTICULARS_FIELDS: Field[] = [
  field("vesselId", "Vessel ID", "String", true),
  field("imoNumber", "IMO number", "String"),
  field("callSign", "Call sign", "String"),
  field("mmsiNumber", "MMSI number", "String"),
  field("name", "Vessel name", "String", true),
  field("vesselTypeCode", "Vessel type code", "String"),
  field("flagCode", "Flag code", "String"),
  field("yearBuilt", "Year built", "String"),
  field("vesselRecordId", "Provider vessel record ID", "String"),
  field("lengthSourceValue", "Length source value", "Double"),
  field("breadthSourceValue", "Breadth source value", "Double"),
  field("depthSourceValue", "Depth source value", "Double"),
  field("grossTonnageSourceValue", "Gross tonnage source value", "Double"),
  field("netTonnageSourceValue", "Net tonnage source value", "Double"),
  field("deadweightSourceValue", "Deadweight source value", "Double"),
  ...governanceFields()
];

const VESSEL_TYPE_FIELDS: Field[] = [
  field("vesselTypeCode", "Vessel type code", "String", true),
  field("description", "Description", "String", true),
  field("sourceRecordUpdatedAt", "Source record updated at", "Timestamp", true),
  ...governanceFields()
];

function vesselIdentityProjectionContract() {
  return {
    fields: VESSEL_IDENTITY_FIELDS,
    objectTypeId: "Vessel",
    primaryKey: "vesselId",
    objectTypeName: "Vessel",
    objectTypePluralName: "Vessels"
  };
}

const PROJECTION_CONTRACTS: Record<ProjectionKind, {
  fields: Field[];
  objectTypeId: string;
  primaryKey: string;
  objectTypeName: string;
  objectTypePluralName: string;
}> = {
  position: {
    fields: POSITION_FIELDS,
    objectTypeId: "VesselPositionObservation",
    primaryKey: "positionObservationId",
    objectTypeName: "Vessel position observation",
    objectTypePluralName: "Vessel position observations"
  },
  position_identity: vesselIdentityProjectionContract(),
  arrival_identity: vesselIdentityProjectionContract(),
  movement: {
    fields: MOVEMENT_FIELDS,
    objectTypeId: "VesselMovementEvent",
    primaryKey: "movementEventId",
    objectTypeName: "Vessel movement event",
    objectTypePluralName: "Vessel movement events"
  },
  movement_identity: vesselIdentityProjectionContract(),
  particulars: {
    fields: PARTICULARS_FIELDS,
    objectTypeId: "Vessel",
    primaryKey: "vesselId",
    objectTypeName: "Vessel",
    objectTypePluralName: "Vessels"
  },
  vessel_type: {
    fields: VESSEL_TYPE_FIELDS,
    objectTypeId: "VesselType",
    primaryKey: "vesselTypeCode",
    objectTypeName: "Vessel type",
    objectTypePluralName: "Vessel types"
  }
};

export function createOceansXVesselSnapshotMappingBlueprintKindHandler(
  dependencies: OceansXVesselSnapshotMappingBlueprintDependencies
) {
  const { materializationError, record, array, string, finiteNumber, safeId } = dependencies;

  function parse(
    root: JsonRecord,
    draft: PipelineMappingBlueprintDraft,
    workspace: PipelineWorkspaceState
  ): OceansXVesselSnapshotParsedMappingBlueprint {
    if (root.schemaVersion !== 1 || root.mappingKind !== "oceansx_vessel_snapshot") {
      throw materializationError(`pipeline mapping blueprint ${draft.id} has an unsupported schema or mapping kind`);
    }
    if (root.projectId !== workspace.projectBinding.projectId
      || root.pipelineId !== workspace.projectBinding.resourceId
      || root.resourceType !== workspace.projectBinding.resourceType) {
      throw materializationError(`pipeline mapping blueprint ${draft.id} is outside the active project Pipeline scope`, 403);
    }
    if (root.dataClass !== "licensed" || "union" in root) {
      throw materializationError(`pipeline mapping blueprint ${draft.id} must preserve the licensed data boundary`);
    }
    const requiredSourceMarkings = array(root.requiredSourceMarkings, "requiredSourceMarkings")
      .map((value) => string(value, "requiredSourceMarkings[]"));
    if (!requiredSourceMarkings.includes("licensed") || !requiredSourceMarkings.includes("oceans-x")
      || new Set(requiredSourceMarkings).size !== requiredSourceMarkings.length) {
      throw materializationError(`pipeline mapping blueprint ${draft.id} has an invalid Source marking contract`);
    }
    const rawInputs = array(root.inputs, "inputs");
    const rawOutputs = array(root.outputs, "outputs");
    if (rawInputs.length !== rawOutputs.length) {
      throw materializationError("OCEANS-X Vessel snapshot mapping requires one governed output per input");
    }
    const outputsBySource = new Map(rawOutputs.map((value, index) => {
      const output = record(value, `outputs[${index}]`);
      return [string(output.sourceId, `outputs[${index}].sourceId`), output] as const;
    }));
    if (outputsBySource.size !== rawOutputs.length) {
      throw materializationError("OCEANS-X Vessel snapshot output source bindings must be unique");
    }
    const inputs = rawInputs.map((value, index): OceansXVesselSnapshotInput => {
      const input = record(value, `inputs[${index}]`);
      const sourceId = string(input.sourceId, `inputs[${index}].sourceId`);
      const output = outputsBySource.get(sourceId);
      if (!output) throw materializationError(`OCEANS-X Vessel input ${sourceId} has no governed output`);
      const projectionKind = string(input.projectionKind, `inputs[${index}].projectionKind`) as ProjectionKind;
      const contract = PROJECTION_CONTRACTS[projectionKind];
      if (!contract) throw materializationError(`unsupported OCEANS-X Vessel projection kind ${projectionKind}`);
      const sourceTimeZoneOffset = string(input.sourceTimeZoneOffset, `inputs[${index}].sourceTimeZoneOffset`);
      if (!/^[+-](?:0\d|1[0-4]):[0-5]\d$/u.test(sourceTimeZoneOffset)) {
        throw materializationError("OCEANS-X Vessel sourceTimeZoneOffset is invalid");
      }
      const sampleScope = string(
        input.sampleScope,
        `inputs[${index}].sampleScope`
      ) as OceansXVesselSnapshotInput["sampleScope"];
      const expectedScope = projectionKind === "position" || projectionKind === "position_identity"
        ? "fleet_snapshot"
        : projectionKind === "arrival_identity"
          ? "arrival_snapshot"
          : projectionKind === "vessel_type"
            ? "reference_catalog"
            : "single_vessel_parameter_sample";
      if (sampleScope !== expectedScope) {
        throw materializationError(`OCEANS-X Vessel ${projectionKind} must declare sampleScope ${expectedScope}`);
      }
      const maxAgeMinutes = finiteNumber(input.maxAgeMinutes, `inputs[${index}].maxAgeMinutes`);
      if (!Number.isSafeInteger(maxAgeMinutes) || maxAgeMinutes < 1 || maxAgeMinutes > 43_200) {
        throw materializationError("OCEANS-X Vessel maxAgeMinutes is invalid");
      }
      if (output.deploymentStatus !== "prepared_not_deployed"
        || output.objectTypeId !== contract.objectTypeId
        || output.primaryKeyColumnKey !== contract.primaryKey) {
        throw materializationError(`OCEANS-X Vessel ${projectionKind} output violates its Ontology contract`);
      }
      return {
        sourceId,
        outputName: string(output.outputName, `outputs[${index}].outputName`),
        projectionKind,
        objectTypeId: contract.objectTypeId,
        primaryKey: contract.primaryKey,
        sourceTimeZoneOffset,
        sampleScope,
        maxAgeMinutes,
        requiredSourceMarkings
      };
    });
    if (new Set(inputs.map((input) => input.sourceId)).size !== inputs.length
      || new Set(inputs.map((input) => input.outputName)).size !== inputs.length) {
      throw materializationError("OCEANS-X Vessel snapshot inputs and outputs must be uniquely bound");
    }
    return {
      kind: "oceansx_vessel_snapshot",
      inputs,
      maxAgeMinutes: Math.max(...inputs.map((input) => input.maxAgeMinutes))
    };
  }

  function materialize(
    input: OceansXVesselSnapshotInput,
    context: MaterializationContext
  ): PipelineLocalOutputRecord[] {
    const { preview } = context;
    const markings = preview.provenance.security?.markings ?? [];
    if (input.requiredSourceMarkings.some((marking) => !markings.includes(marking))) {
      throw materializationError(`pipeline mapping source ${input.sourceId} lost required licensed/oceans-x markings`);
    }
    if (!preview.rows.length || preview.rowCount !== preview.rows.length) {
      throw materializationError(`pipeline mapping source ${input.sourceId} is empty or incomplete`);
    }
    const fields = new Map(preview.fields.map((sourceField, index) => [sourceField.name, index]));
    const sourceRows = preview.rows.map((row) =>
      Object.fromEntries(preview.fields.map((sourceField, index) => [sourceField.name, row[index] ?? ""]))
    );
    const contract = PROJECTION_CONTRACTS[input.projectionKind];
    const projectedRows = sourceRows.map(
      (row, index) => projectRow(input, row, fields, index + 1, preview, context.now)
    );
    const primaryKeyIndex = contract.fields.findIndex((fieldValue) => fieldValue.key === contract.primaryKey);
    const rows = isIdentityProjection(input.projectionKind)
      ? consolidateIdentityRows(projectedRows, primaryKeyIndex)
      : projectedRows;
    if (new Set(rows.map((row) => row[primaryKeyIndex])).size !== rows.length) {
      throw materializationError(`pipeline mapping source ${input.sourceId} produced duplicate ${contract.primaryKey} values`);
    }
    const columns: PipelinePreviewColumn[] = contract.fields.map((fieldValue) => ({
      ...fieldValue,
      sourceId: input.sourceId
    }));
    return [{
      id: `local-output:mapping:${safeId(input.outputName)}`,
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
          schema: contract.fields.map((fieldValue) => ({
            id: fieldValue.key,
            label: fieldValue.label,
            type: fieldValue.type === "Double"
              ? "double"
              : fieldValue.type === "Timestamp" ? "timestamp" : "string",
            required: fieldValue.required
          }))
        }
      },
      ontologyOutput: {
        objectTypeId: contract.objectTypeId,
        objectTypeName: contract.objectTypeName,
        objectTypePluralName: contract.objectTypePluralName,
        primaryKeyColumnKey: contract.primaryKey,
        fields: contract.fields.map((fieldValue) => ({
          columnKey: fieldValue.key,
          displayName: fieldValue.label,
          type: fieldValue.type,
          ...(fieldValue.key === contract.primaryKey ? { primaryKey: true } : {})
        }))
      },
      governance: {
        dataClass: "licensed",
        requiredForDeploy: true,
        freshness: {
          timestampColumnKey: input.projectionKind === "position"
            ? "observedAt"
            : "sourceUpdatedAt",
          maxAgeMinutes: input.maxAgeMinutes
        }
      },
      materializationProvenance: {
        provider: "governed_mapping_blueprint",
        sourceIds: [input.sourceId],
        syncIds: [context.syncId],
        snapshotIds: context.materialization.snapshotIds,
        activeViewTransactionIds: context.materialization.activeViewTransactionIds,
        security: preview.provenance.security ?? { markings: [] },
        diagnostics: [
          `Projected ${rows.length} ${input.projectionKind} row(s) from a complete governed OCEANS-X mirror.`,
          input.sampleScope === "reference_catalog"
            ? "Reference-catalog scope preserved."
            : input.sampleScope === "fleet_snapshot"
              ? "Fleet-snapshot scope preserved."
              : input.sampleScope === "arrival_snapshot"
                ? "Arrival-snapshot scope preserved."
                : "Single-vessel parameter sample scope preserved; this output is not a fleet-wide feed.",
          "Provider codes and source values were preserved without inferred labels or units."
        ]
      }
    }];
  }

  function isIdentityProjection(projectionKind: ProjectionKind): boolean {
    return projectionKind === "position_identity"
      || projectionKind === "arrival_identity"
      || projectionKind === "movement_identity";
  }

  function consolidateIdentityRows(rows: string[][], primaryKeyIndex: number): string[][] {
    const consolidated = new Map<string, string[]>();
    for (const row of rows) {
      const primaryKey = row[primaryKeyIndex] ?? "";
      const existing = consolidated.get(primaryKey);
      if (!existing) {
        consolidated.set(primaryKey, row);
        continue;
      }
      const rowScore = row.filter(Boolean).length;
      const existingScore = existing.filter(Boolean).length;
      const rowWins = rowScore > existingScore
        || (rowScore === existingScore && JSON.stringify(row).localeCompare(JSON.stringify(existing)) < 0);
      const preferred = rowWins ? row : existing;
      const alternate = rowWins ? existing : row;
      consolidated.set(primaryKey, preferred.map((value, index) => value || alternate[index] || ""));
    }
    return [...consolidated.values()];
  }

  function projectRow(
    input: OceansXVesselSnapshotInput,
    row: Record<string, string>,
    fields: Map<string, number>,
    rowNumber: number,
    preview: DataConnectionSourcePreviewResponse,
    now: string
  ): string[] {
    const contract = PROJECTION_CONTRACTS[input.projectionKind];
    const values = new Map<string, string>();
    const source = (name: string, required = false) => {
      if (!fields.has(name)) throw materializationError(`${input.projectionKind} source is missing field ${name}`);
      const value = String(row[name] ?? "").trim();
      if (required && !value) throw materializationError(`${input.projectionKind} row ${rowNumber} has no ${name}`);
      return value;
    };
    const set = (key: string, value: string) => values.set(key, value);
    const sampledAt = preview.sampledAt || preview.generatedAt || now;
    const setGovernance = () => {
      set("sampleScope", input.sampleScope);
      set("dataClass", "licensed");
      set("sourceId", input.sourceId);
      set("sourceUpdatedAt", validTimestamp(sampledAt, "source snapshot timestamp"));
    };

    if (
      input.projectionKind === "position_identity"
      || input.projectionKind === "arrival_identity"
      || input.projectionKind === "movement_identity"
    ) {
      const particulars = jsonRecord(
        source("vesselParticulars", true),
        `${input.projectionKind} row ${rowNumber} vesselParticulars`
      );
      const identity = vesselIdentity(particulars, {
        allowNameAndFlagFallback: input.projectionKind === "arrival_identity"
      });
      set("vesselId", identity.vesselId);
      set("name", requiredString(
        particulars.vesselName,
        `${input.projectionKind} row ${rowNumber} vesselName`
      ));
      set("imoNumber", identity.imoNumber);
      set("flag", "");
      set("status", "");
      set("vesselType", optionalString(particulars.vesselType));
      set("flagCode", optionalString(particulars.flag));
      set("loaMeters", "");
      set("beamMeters", "");
      set("currentDraftMeters", "");
      set("callSign", identity.callSign);
      setGovernance();
    } else if (input.projectionKind === "position") {
      const particulars = jsonRecord(source("vesselParticulars", true), `position row ${rowNumber} vesselParticulars`);
      const identity = vesselIdentity(particulars);
      const observedAt = sourceTimestamp(source("timeStamp", true), input.sourceTimeZoneOffset, `position row ${rowNumber} timeStamp`);
      set("vesselId", identity.vesselId);
      set("imoNumber", identity.imoNumber);
      set("callSign", identity.callSign);
      set("mmsiNumber", optionalString(particulars.mmsiNumber));
      set("vesselName", requiredString(particulars.vesselName, `position row ${rowNumber} vesselName`));
      set("vesselTypeCode", optionalString(particulars.vesselType));
      set("flagCode", optionalString(particulars.flag));
      set("observedAt", observedAt);
      set("latitudeDegrees", sourceNumber(source("latitudeDegrees", true), "latitudeDegrees"));
      set("longitudeDegrees", sourceNumber(source("longitudeDegrees", true), "longitudeDegrees"));
      set("latitudeSourceValue", source("latitude"));
      set("longitudeSourceValue", source("longitude"));
      set("speedSourceValue", sourceNumber(source("speed"), "speed", true));
      set("courseDegrees", sourceNumber(source("course"), "course", true));
      set("headingDegrees", sourceNumber(source("heading"), "heading", true));
      set("dimensionA", sourceNumber(source("dimA"), "dimA", true));
      set("dimensionB", sourceNumber(source("dimB"), "dimB", true));
      set(
        "grossTonnageSourceValue",
        sourceNumber(
          optionalString(particulars.grossTonnage),
          "vesselParticulars.grossTonnage",
          true
        )
      );
      set("positionObservationId", `${input.sourceId}:${identity.vesselId}:${observedAt}`);
      setGovernance();
    } else if (input.projectionKind === "movement") {
      const particulars = jsonRecord(source("vesselParticulars", true), `movement row ${rowNumber} vesselParticulars`);
      const identity = vesselIdentity(particulars);
      const startAt = sourceTimestamp(source("movementStartDateTime", true), input.sourceTimeZoneOffset, `movement row ${rowNumber} start`);
      const endRaw = source("movementEndDateTime");
      const locationFrom = source("locationFrom", true);
      const locationTo = source("locationTo", true);
      const movementType = source("movementType", true);
      const movementStatus = source("movementStatus", true);
      set("vesselId", identity.vesselId);
      set("imoNumber", identity.imoNumber);
      set("callSign", identity.callSign);
      set("vesselName", requiredString(particulars.vesselName, `movement row ${rowNumber} vesselName`));
      set("flagCode", optionalString(particulars.flag));
      set("movementTypeCode", movementType);
      set("movementStatusCode", movementStatus);
      set("locationFromId", locationFrom);
      set("locationToId", locationTo);
      set("startAt", startAt);
      set("endAt", endRaw ? sourceTimestamp(endRaw, input.sourceTimeZoneOffset, `movement row ${rowNumber} end`) : "");
      set("draftSourceValue", sourceNumber(source("movementDraft"), "movementDraft", true));
      set("heightSourceValue", sourceNumber(source("movementHeight"), "movementHeight", true));
      set("movementEventId", [
        input.sourceId, identity.vesselId, startAt, locationFrom, locationTo, movementType
      ].join(":"));
      setGovernance();
    } else if (input.projectionKind === "particulars") {
      const particulars: JsonRecord = Object.fromEntries(Object.keys(row).map((key) => [key, source(key)]));
      const identity = vesselIdentity(particulars);
      set("vesselId", identity.vesselId);
      set("imoNumber", identity.imoNumber);
      set("callSign", identity.callSign);
      set("mmsiNumber", optionalString(particulars.mmsiNumber));
      set("name", requiredString(particulars.vesselName, `particulars row ${rowNumber} vesselName`));
      set("vesselTypeCode", optionalString(particulars.vesselType));
      set("flagCode", optionalString(particulars.flag));
      set("yearBuilt", optionalString(particulars.yearBuilt));
      set("vesselRecordId", optionalString(particulars.vesselRecordId));
      for (const [target, sourceField] of [
        ["lengthSourceValue", "vesselLength"],
        ["breadthSourceValue", "vesselBreadth"],
        ["depthSourceValue", "vesselDepth"],
        ["grossTonnageSourceValue", "grossTonnage"],
        ["netTonnageSourceValue", "netTonnage"],
        ["deadweightSourceValue", "deadweight"]
      ]) set(target, sourceNumber(source(sourceField), sourceField, true));
      setGovernance();
    } else {
      set("vesselTypeCode", source("vesselTypeCode", true));
      set("description", source("vesselTypeDescription", true));
      set("sourceRecordUpdatedAt", sourceTimestamp(
        source("timeStamp", true),
        input.sourceTimeZoneOffset,
        `vessel type row ${rowNumber} timeStamp`
      ));
      setGovernance();
    }
    return contract.fields.map((fieldValue) => values.get(fieldValue.key) ?? "");
  }

  function jsonRecord(value: string, label: string): JsonRecord {
    try {
      return record(JSON.parse(value), label);
    } catch {
      throw materializationError(`${label} is not valid JSON`);
    }
  }

  function vesselIdentity(
    particulars: JsonRecord,
    options: { allowNameAndFlagFallback?: boolean } = {}
  ) {
    const imoNumber = normalizedImoNumber(particulars.imoNumber);
    const callSign = normalizedCallSign(particulars.callSign);
    const mmsiNumber = optionalString(particulars.mmsiNumber);
    if (imoNumber) return { vesselId: `imo:${imoNumber}`, imoNumber, callSign };
    if (callSign) return { vesselId: `callsign:${callSign}`, imoNumber, callSign };
    if (mmsiNumber) return { vesselId: `mmsi:${mmsiNumber}`, imoNumber, callSign };
    if (options.allowNameAndFlagFallback) {
      const name = safeId(optionalString(particulars.vesselName));
      if (name) {
        return {
          vesselId: `name:${name}:${safeId(optionalString(particulars.flag)) || "unknown-flag"}`,
          imoNumber,
          callSign
        };
      }
    }
    throw materializationError("OCEANS-X Vessel record has no stable IMO, call-sign, or MMSI identity");
  }

  function validTimestamp(value: string, label: string): string {
    if (!Number.isFinite(Date.parse(value))) throw materializationError(`${label} is invalid`);
    return value;
  }

  function sourceTimestamp(value: string, offset: string, label: string): string {
    const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?$/u.exec(value);
    return validTimestamp(local ? `${local[1]}T${local[2]}${offset}` : value, label);
  }

  function sourceNumber(value: string, label: string, optional = false): string {
    if (!value && optional) return "";
    const number = Number(value);
    if (!Number.isFinite(number)) throw materializationError(`${label} is not a finite provider value`);
    return String(number);
  }

  return {
    kind: "oceansx_vessel_snapshot" as const,
    requiresCompleteGovernedMirror: true as const,
    parse,
    materialize
  };
}

function field(key: string, label: string, type: string, required = false): Field {
  return { key, label, type, required };
}

function governanceFields(): Field[] {
  return [
    field("sampleScope", "Sample scope", "String", true),
    field("dataClass", "Data class", "String", true),
    field("sourceId", "Source ID", "String", true),
    field("sourceUpdatedAt", "Source synchronized at", "Timestamp", true)
  ];
}

function optionalString(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

function requiredString(value: unknown, label: string): string {
  const result = optionalString(value);
  if (!result) throw new Error(`${label} is required`);
  return result;
}

function normalizedImoNumber(value: unknown): string {
  const candidate = optionalString(value).replace(/^IMO\s*/iu, "");
  return /^\d{7}$/u.test(candidate) && !/^0+$/u.test(candidate) ? candidate : "";
}

function normalizedCallSign(value: unknown): string {
  const candidate = optionalString(value).toUpperCase();
  return candidate && !/^(?:0+|N\/?A|UNKNOWN|NULL|-)$/u.test(candidate) ? candidate : "";
}
