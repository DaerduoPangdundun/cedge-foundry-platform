import type {
  PipelineLocalOutputRecord,
  PipelineMappingBlueprintDraft,
  PipelinePreviewColumn,
  PipelineWorkspaceState,
} from "#shared/pipeline";
import type {
  DataConnectionSecurityMarkings,
  DataConnectionSourcePreviewResponse,
} from "#shared/data-connection";
import type { DataConnectionService } from "../../data_connection/service_contract.js";

type JsonRecord = Record<string, unknown>;
type GovernedSourceMaterialization = {
  preview: DataConnectionSourcePreviewResponse;
  snapshotIds: string[];
  activeViewTransactionIds: string[];
};

export type VesselArrivalInput = {
  sourceId: string;
  vesselOutputName: string;
  portCallOutputName: string;
  projectionDefaults: {
    portId: string;
    sourceTimeZoneOffset: string;
    status: string;
    readinessStatus: string;
    dataClass: "licensed";
    nonLinkableLocationValues: string[];
  };
};

export type VesselMovementInput = {
  sourceId: string;
  vesselOutputName: string;
  portCallOutputName: string;
  processLogOutputName: string;
  projectionDefaults: {
    portId: string;
    sourceTimeZoneOffset: string;
    dataClass: "licensed";
  };
};

export type MaritimeReferenceKind = "port" | "location" | "country";
export type MaritimeReferenceOutputField = {
  key: string;
  label: string;
  type: string;
  required: boolean;
};
export type MaritimeReferenceOutputContract = {
  outputName: string;
  objectTypeId: string;
  objectTypeName: string;
  objectTypePluralName: string;
  primaryKey: string;
  fields: MaritimeReferenceOutputField[];
  identityPattern: string;
  bindings: {
    idPropertyId: string;
    namePropertyId: string;
    sourceRecordUpdatedAtPropertyId: string;
    dataClassPropertyId: string;
    sourceIdPropertyId: string;
    sourceUpdatedAtPropertyId: string;
  };
  portCodeClassification?: {
    sourceCodePropertyId: string;
    unlocodePropertyId: string;
    countryCodePrefixPropertyId: string;
    standardPropertyId: string;
    qualityPropertyId: string;
    sourcePattern: string;
    unlocodePattern: string;
    unlocodeStandardValue: string;
    providerStandardValue: string;
    standardQualityValue: string;
    nonStandardQualityValue: string;
  };
  nationalityCompleteness?: {
    valuePropertyId: string;
    qualityPropertyId: string;
    presentValue: string;
    missingValue: string;
  };
};
export type MaritimeReferenceInput = {
  sourceId: string;
  referenceKind: MaritimeReferenceKind;
  fieldMappings: {
    id: string;
    name: string;
    sourceRecordUpdatedAt: string;
    nationality?: string;
  };
  output: MaritimeReferenceOutputContract;
};

export type MaritimeParsedMappingBlueprint =
  | {
      kind: "vessel_arrivals";
      inputs: VesselArrivalInput[];
      maxAgeMinutes: number;
    }
  | {
      kind: "vessel_movements";
      inputs: VesselMovementInput[];
      maxAgeMinutes: number;
    }
  | {
      kind: "maritime_reference";
      inputs: MaritimeReferenceInput[];
      maxAgeMinutes: number;
    };

export type MaritimeMappingBlueprintMaterializationContext = {
  preview: NonNullable<
    Awaited<ReturnType<NonNullable<DataConnectionService["syncPreview"]>>>
  >;
  syncId: string;
  workspace: PipelineWorkspaceState;
  maxAgeMinutes: number;
  now: string;
  materialization: GovernedSourceMaterialization;
};

export type MaritimeMappingBlueprintKindHandler =
  | {
      kind: "vessel_arrivals";
      requiresCompleteGovernedMirror: true;
      parse(
        root: JsonRecord,
        draft: PipelineMappingBlueprintDraft,
        workspace: PipelineWorkspaceState,
      ): Extract<MaritimeParsedMappingBlueprint, { kind: "vessel_arrivals" }>;
      materialize(
        input: VesselArrivalInput,
        context: MaritimeMappingBlueprintMaterializationContext,
      ): PipelineLocalOutputRecord[];
    }
  | {
      kind: "vessel_movements";
      requiresCompleteGovernedMirror: true;
      parse(
        root: JsonRecord,
        draft: PipelineMappingBlueprintDraft,
        workspace: PipelineWorkspaceState,
      ): Extract<MaritimeParsedMappingBlueprint, { kind: "vessel_movements" }>;
      materialize(
        input: VesselMovementInput,
        context: MaritimeMappingBlueprintMaterializationContext,
      ): PipelineLocalOutputRecord[];
    }
  | {
      kind: "maritime_reference";
      requiresCompleteGovernedMirror: true;
      parse(
        root: JsonRecord,
        draft: PipelineMappingBlueprintDraft,
        workspace: PipelineWorkspaceState,
      ): Extract<
        MaritimeParsedMappingBlueprint,
        { kind: "maritime_reference" }
      >;
      materialize(
        input: MaritimeReferenceInput,
        context: MaritimeMappingBlueprintMaterializationContext,
      ): PipelineLocalOutputRecord[];
    };

export type MaritimeMappingBlueprintDependencies = {
  materializationError(message: string, status?: number): Error;
  record(value: unknown, label: string): JsonRecord;
  array(value: unknown, label: string): unknown[];
  string(value: unknown, label: string): string;
  finiteNumber(value: unknown, label: string): number;
  safeId(value: string): string;
  mergeCompatibleSecurity(
    label: string,
    values: Array<DataConnectionSecurityMarkings | undefined>,
  ): DataConnectionSecurityMarkings | undefined;
};

export function createMaritimeMappingBlueprintKindHandlers(
  dependencies: MaritimeMappingBlueprintDependencies,
): readonly MaritimeMappingBlueprintKindHandler[] {
  const {
    materializationError,
    record,
    array,
    string,
    finiteNumber,
    safeId,
    mergeCompatibleSecurity,
  } = dependencies;

  const VESSEL_OUTPUT_FIELDS: Array<{
    key: string;
    label: string;
    type: string;
  }> = [
    { key: "vesselId", label: "Vessel ID", type: "String" },
    { key: "imoNumber", label: "IMO number", type: "String" },
    { key: "callSign", label: "Call sign", type: "String" },
    { key: "name", label: "Vessel name", type: "String" },
    { key: "vesselType", label: "Vessel type", type: "String" },
    { key: "flagCode", label: "Flag code", type: "String" },
    { key: "loaMeters", label: "Length overall (m)", type: "Double" },
    { key: "beamMeters", label: "Beam (m)", type: "Double" },
    { key: "currentDraftMeters", label: "Current draft (m)", type: "Double" },
    { key: "dataClass", label: "Data class", type: "String" },
    { key: "sourceId", label: "Source ID", type: "String" },
    {
      key: "sourceUpdatedAt",
      label: "Source synchronized at",
      type: "Timestamp",
    },
  ];

  const PORT_CALL_OUTPUT_FIELDS: Array<{
    key: string;
    label: string;
    type: string;
  }> = [
    { key: "portCallId", label: "Port call ID", type: "String" },
    { key: "vesselId", label: "Vessel ID", type: "String" },
    { key: "vesselName", label: "Vessel name", type: "String" },
    { key: "portId", label: "Port ID", type: "String" },
    {
      key: "originLocationId",
      label: "Origin maritime location ID",
      type: "String",
    },
    {
      key: "destinationLocationId",
      label: "Destination maritime location ID",
      type: "String",
    },
    { key: "terminalId", label: "Terminal ID", type: "String" },
    { key: "berthId", label: "Berth ID", type: "String" },
    { key: "voyageNumber", label: "Voyage number", type: "String" },
    { key: "callPurpose", label: "Call purpose", type: "String" },
    { key: "eta", label: "Estimated arrival", type: "Timestamp" },
    { key: "ata", label: "Actual arrival", type: "Timestamp" },
    { key: "locationFrom", label: "Location from", type: "String" },
    { key: "locationTo", label: "Location to", type: "String" },
    { key: "status", label: "Status", type: "String" },
    { key: "readinessStatus", label: "Readiness status", type: "String" },
    { key: "readinessScore", label: "Readiness score", type: "Double" },
    { key: "openConflictCount", label: "Open conflict count", type: "Double" },
    {
      key: "predictedWaitMinutes",
      label: "Predicted wait (min)",
      type: "Double",
    },
    { key: "riskLevel", label: "Risk level", type: "String" },
    { key: "longitude", label: "Longitude", type: "Double" },
    { key: "latitude", label: "Latitude", type: "Double" },
    { key: "lastUpdatedAt", label: "Last updated at", type: "Timestamp" },
    { key: "dataClass", label: "Data class", type: "String" },
    { key: "sourceId", label: "Source ID", type: "String" },
  ];

  const PROCESS_LOG_OUTPUT_FIELDS: Array<{
    key: string;
    label: string;
    type: string;
  }> = [
    { key: "logId", label: "Log ID", type: "String" },
    { key: "portCallId", label: "Port call ID", type: "String" },
    { key: "oldState", label: "Old state", type: "String" },
    { key: "newState", label: "New state", type: "String" },
    { key: "occurredAt", label: "Timestamp", type: "Timestamp" },
    { key: "isLatest", label: "Is latest", type: "Boolean" },
    { key: "durationMillis", label: "Duration (ms)", type: "Double" },
    { key: "path", label: "Path", type: "String" },
    { key: "actionTypeRid", label: "Action Type RID", type: "String" },
    { key: "owningRid", label: "Owning RID", type: "String" },
    { key: "dataClass", label: "Data class", type: "String" },
    { key: "sourceId", label: "Source ID", type: "String" },
  ];

  const MARITIME_REFERENCE_FIELDS: Record<
    MaritimeReferenceKind,
    Array<{ key: string; label: string; type: string }>
  > = {
    port: [
      { key: "portId", label: "Port ID", type: "String" },
      { key: "name", label: "Port name", type: "String" },
      {
        key: "sourcePortCode",
        label: "OCEANS-X source port code",
        type: "String",
      },
      { key: "unlocode", label: "UN/LOCODE", type: "String" },
      {
        key: "countryCodePrefix",
        label: "Country-code prefix",
        type: "String",
      },
      {
        key: "codeStandard",
        label: "Code syntax classification",
        type: "String",
      },
      {
        key: "codeQualityStatus",
        label: "Code syntax quality",
        type: "String",
      },
      {
        key: "sourceRecordUpdatedAt",
        label: "Source record updated at",
        type: "Timestamp",
      },
      { key: "dataClass", label: "Data class", type: "String" },
      { key: "sourceId", label: "Source ID", type: "String" },
      {
        key: "sourceUpdatedAt",
        label: "Source synchronized at",
        type: "Timestamp",
      },
    ],
    location: [
      { key: "locationId", label: "Maritime location ID", type: "String" },
      { key: "name", label: "Maritime location name", type: "String" },
      {
        key: "sourceRecordUpdatedAt",
        label: "Source record updated at",
        type: "Timestamp",
      },
      { key: "dataClass", label: "Data class", type: "String" },
      { key: "sourceId", label: "Source ID", type: "String" },
      {
        key: "sourceUpdatedAt",
        label: "Source synchronized at",
        type: "Timestamp",
      },
    ],
    country: [
      { key: "countryId", label: "Country ID", type: "String" },
      { key: "name", label: "Country name", type: "String" },
      { key: "nationality", label: "Nationality", type: "String" },
      {
        key: "nationalityQualityStatus",
        label: "Nationality quality status",
        type: "String",
      },
      {
        key: "sourceRecordUpdatedAt",
        label: "Source record updated at",
        type: "Timestamp",
      },
      { key: "dataClass", label: "Data class", type: "String" },
      { key: "sourceId", label: "Source ID", type: "String" },
      {
        key: "sourceUpdatedAt",
        label: "Source synchronized at",
        type: "Timestamp",
      },
    ],
  };

  function legacyReferenceOutputContract(
    kind: MaritimeReferenceKind,
    outputName: string,
  ): MaritimeReferenceOutputContract {
    const primaryKey =
      kind === "port"
        ? "portId"
        : kind === "location"
          ? "locationId"
          : "countryId";
    const required = new Set([
      primaryKey,
      "name",
      "sourceRecordUpdatedAt",
      "dataClass",
      "sourceId",
      "sourceUpdatedAt",
      ...(kind === "port"
        ? ["sourcePortCode", "codeStandard", "codeQualityStatus"]
        : []),
      ...(kind === "country" ? ["nationalityQualityStatus"] : []),
    ]);
    return {
      outputName,
      objectTypeId:
        kind === "port"
          ? "Port"
          : kind === "location"
            ? "MaritimeLocation"
            : "Country",
      objectTypeName:
        kind === "port"
          ? "Port"
          : kind === "location"
            ? "Maritime location"
            : "Country",
      objectTypePluralName:
        kind === "port"
          ? "Ports"
          : kind === "location"
            ? "Maritime locations"
            : "Countries",
      primaryKey,
      fields: MARITIME_REFERENCE_FIELDS[kind].map((field) => ({
        ...field,
        required: required.has(field.key),
      })),
      identityPattern: "^[A-Z0-9]{2,12}$",
      bindings: {
        idPropertyId: primaryKey,
        namePropertyId: "name",
        sourceRecordUpdatedAtPropertyId: "sourceRecordUpdatedAt",
        dataClassPropertyId: "dataClass",
        sourceIdPropertyId: "sourceId",
        sourceUpdatedAtPropertyId: "sourceUpdatedAt",
      },
      ...(kind === "port"
        ? {
            portCodeClassification: {
              sourceCodePropertyId: "sourcePortCode",
              unlocodePropertyId: "unlocode",
              countryCodePrefixPropertyId: "countryCodePrefix",
              standardPropertyId: "codeStandard",
              qualityPropertyId: "codeQualityStatus",
              sourcePattern: "^[A-Z0-9]{5}$",
              unlocodePattern: "^[A-Z]{2}[A-Z0-9]{3}$",
              unlocodeStandardValue: "UNLOCODE_SYNTAX",
              providerStandardValue: "OCEANS-X",
              standardQualityValue: "standard_syntax",
              nonStandardQualityValue: "non_standard",
            },
          }
        : {}),
      ...(kind === "country"
        ? {
            nationalityCompleteness: {
              valuePropertyId: "nationality",
              qualityPropertyId: "nationalityQualityStatus",
              presentValue: "present",
              missingValue: "missing_at_source",
            },
          }
        : {}),
    };
  }

  function licensedOceansXSecurity(
    label: string,
    value: DataConnectionSecurityMarkings | undefined,
  ): DataConnectionSecurityMarkings {
    const merged = mergeCompatibleSecurity(label, [value]);
    return {
      ...(merged?.policyId ? { policyId: merged.policyId } : {}),
      markings: [
        ...new Set([...(merged?.markings ?? []), "licensed", "oceans-x"]),
      ],
    };
  }

  function outputFromMaritimeReferencePreview(
    input: MaritimeReferenceInput,
    preview: DataConnectionSourcePreviewResponse,
    syncId: string,
    workspace: PipelineWorkspaceState,
    maxAgeMinutes: number,
    now: string,
    materialization: GovernedSourceMaterialization,
  ): PipelineLocalOutputRecord {
    const indexes = new Map(
      preview.fields.map((field, index) => [field.name, index]),
    );
    const requiredSourceFields = [
      input.fieldMappings.id,
      input.fieldMappings.name,
      input.fieldMappings.sourceRecordUpdatedAt,
      ...(input.output.nationalityCompleteness
        ? [input.fieldMappings.nationality!]
        : []),
    ];
    const missing = requiredSourceFields.filter((field) => !indexes.has(field));
    if (missing.length) {
      throw materializationError(
        `pipeline mapping source ${input.sourceId} is missing fields: ${missing.join(", ")}`,
      );
    }
    if (!preview.rows.length || preview.rowCount !== preview.rows.length) {
      throw materializationError(
        `pipeline mapping source ${input.sourceId} governed maritime reference snapshot is incomplete or empty`,
      );
    }
    const fields = input.output.fields;
    const outputIndexes = new Map(
      fields.map((field, index) => [field.key, index]),
    );
    const {
      primaryKey,
      objectTypeId,
      objectTypeName,
      objectTypePluralName,
      bindings,
    } = input.output;
    const identityPattern = new RegExp(input.output.identityPattern);
    const sourceValue = (row: string[], sourceField: string) =>
      row[indexes.get(sourceField)!]?.trim() ?? "";
    const rows = preview.rows.map((row, rowIndex) => {
      const sourceIdValue = sourceValue(row, input.fieldMappings.id);
      const id = sourceIdValue.toUpperCase();
      const name = sourceValue(row, input.fieldMappings.name);
      const sourceRecordUpdatedAt = sourceValue(
        row,
        input.fieldMappings.sourceRecordUpdatedAt,
      );
      if (
        !identityPattern.test(id) ||
        !name ||
        !Number.isFinite(Date.parse(sourceRecordUpdatedAt))
      ) {
        throw materializationError(
          `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has invalid reference identity, name, or timestamp`,
        );
      }
      const target = Array<string>(fields.length).fill("");
      const set = (field: string, value: string) => {
        target[outputIndexes.get(field)!] = value;
      };
      set(bindings.idPropertyId, id);
      set(bindings.namePropertyId, name);
      set(bindings.sourceRecordUpdatedAtPropertyId, sourceRecordUpdatedAt);
      set(bindings.dataClassPropertyId, "licensed");
      set(bindings.sourceIdPropertyId, input.sourceId);
      set(
        bindings.sourceUpdatedAtPropertyId,
        preview.sampledAt || preview.generatedAt,
      );
      const portCode = input.output.portCodeClassification;
      if (portCode) {
        if (!new RegExp(portCode.sourcePattern).test(id)) {
          throw materializationError(
            `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has invalid OCEANS-X port code ${sourceIdValue}`,
          );
        }
        const isUnlocode = new RegExp(portCode.unlocodePattern).test(id);
        set(portCode.sourceCodePropertyId, sourceIdValue);
        set(
          portCode.standardPropertyId,
          isUnlocode
            ? portCode.unlocodeStandardValue
            : portCode.providerStandardValue,
        );
        set(
          portCode.qualityPropertyId,
          isUnlocode
            ? portCode.standardQualityValue
            : portCode.nonStandardQualityValue,
        );
        if (isUnlocode) {
          set(portCode.unlocodePropertyId, id);
          set(portCode.countryCodePrefixPropertyId, id.slice(0, 2));
        }
      }
      const nationalityContract = input.output.nationalityCompleteness;
      if (nationalityContract) {
        const nationality = sourceValue(row, input.fieldMappings.nationality!);
        set(nationalityContract.valuePropertyId, nationality);
        set(
          nationalityContract.qualityPropertyId,
          nationality
            ? nationalityContract.presentValue
            : nationalityContract.missingValue,
        );
      }
      return target;
    });
    if (
      new Set(rows.map((row) => row[outputIndexes.get(primaryKey)!])).size !==
      rows.length
    ) {
      throw materializationError(
        `pipeline mapping source ${input.sourceId} produced duplicate ${objectTypeId} primary keys`,
      );
    }
    const columns: PipelinePreviewColumn[] = fields.map(
      ({ required: _required, ...field }) => ({
        ...field,
        sourceId: input.sourceId,
      }),
    );
    const requiredTargetFields = new Set(
      fields.filter((field) => field.required).map((field) => field.key),
    );
    return {
      id: `local-output:mapping:${safeId(input.output.outputName)}`,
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
          schema: columns.map((column) => ({
            id: column.key,
            label: column.label,
            type: column.type === "Timestamp" ? "timestamp" : "string",
            required: requiredTargetFields.has(column.key),
          })),
        },
      },
      ontologyOutput: {
        objectTypeId,
        objectTypeName,
        objectTypePluralName,
        primaryKeyColumnKey: primaryKey,
        fields: fields.map((field) => ({
          columnKey: field.key,
          displayName: field.label,
          type: field.type,
          ...(field.key === primaryKey ? { primaryKey: true } : {}),
        })),
      },
      governance: {
        dataClass: "licensed",
        requiredForDeploy: true,
        freshness: {
          timestampColumnKey: bindings.sourceUpdatedAtPropertyId,
          maxAgeMinutes,
        },
      },
      materializationProvenance: {
        provider: "governed_mapping_blueprint",
        sourceIds: [input.sourceId],
        syncIds: [syncId],
        snapshotIds: materialization.snapshotIds,
        activeViewTransactionIds: materialization.activeViewTransactionIds,
        security: licensedOceansXSecurity(
          `pipeline mapping source ${input.sourceId}`,
          preview.provenance.security,
        ),
        diagnostics: [
          `Projected ${rows.length} ${objectTypeId} row(s) from the complete governed OCEANS-X reference mirror.`,
          `Used snapshot-level sourceUpdatedAt for freshness; source record timestamps remain descriptive evidence.`,
          ...(input.output.portCodeClassification
            ? [
                `Classified ${rows.filter((row) => row[outputIndexes.get(input.output.portCodeClassification!.qualityPropertyId)!] === input.output.portCodeClassification!.nonStandardQualityValue).length} non-standard OCEANS-X port code(s) without mutating or mislabelling them as UN/LOCODE.`,
              ]
            : []),
          ...(input.output.nationalityCompleteness
            ? [
                `Preserved ${rows.filter((row) => row[outputIndexes.get(input.output.nationalityCompleteness!.qualityPropertyId)!] === input.output.nationalityCompleteness!.missingValue).length} source country row(s) with missing nationality as explicit data-quality state.`,
              ]
            : []),
        ],
      },
    };
  }

  function parseMaritimeReferenceBlueprint(
    root: JsonRecord,
    draft: PipelineMappingBlueprintDraft,
    workspace: PipelineWorkspaceState,
  ): Extract<MaritimeParsedMappingBlueprint, { kind: "maritime_reference" }> {
    const schemaVersion = root.schemaVersion as number;
    if (
      ![1, 2].includes(schemaVersion) ||
      root.projectId !== workspace.projectBinding.projectId ||
      root.pipelineId !== workspace.projectBinding.resourceId
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} is outside the active project Pipeline scope`,
        403,
      );
    }
    if (
      schemaVersion === 2 &&
      root.resourceType !== workspace.projectBinding.resourceType
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has the wrong project resource type`,
        403,
      );
    }
    if (root.dataClass !== "licensed" || "union" in root) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} must preserve the licensed maritime reference boundary`,
      );
    }
    const freshness = record(root.freshnessPolicy, "freshnessPolicy");
    const maxAgeMinutes = finiteNumber(
      freshness.maxSourceAgeMinutes,
      "maxSourceAgeMinutes",
    );
    if (
      maxAgeMinutes < 1 ||
      maxAgeMinutes > 129_600 ||
      freshness.timestampField !== "sourceUpdatedAt" ||
      freshness.onStale !== "block_production_publish"
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has an invalid maritime reference freshness policy`,
      );
    }
    const rawInputs = array(root.inputs, "inputs");
    if (rawInputs.length !== 1)
      throw materializationError(
        "maritime reference mapping requires exactly one Source input",
      );
    const rawInput = record(rawInputs[0], "input");
    const referenceKind = string(
      rawInput.referenceKind,
      "input.referenceKind",
    ) as MaritimeReferenceKind;
    if (!["port", "location", "country"].includes(referenceKind)) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has unsupported maritime reference kind ${referenceKind}`,
      );
    }
    const sourceId = string(rawInput.sourceId, "input.sourceId");
    const outputs = array(root.outputs, "outputs");
    if (outputs.length !== 1)
      throw materializationError(
        "maritime reference mapping requires exactly one output",
      );
    const output = record(outputs[0], "output");
    if (
      output.sourceId !== sourceId ||
      output.deploymentStatus !== "prepared_not_deployed"
    ) {
      throw materializationError(
        "maritime reference mapping output must preserve its declared Source binding",
      );
    }
    let outputContract: MaritimeReferenceOutputContract;
    if (schemaVersion === 1) {
      const expectedObjectTypeId =
        referenceKind === "port"
          ? "Port"
          : referenceKind === "location"
            ? "MaritimeLocation"
            : "Country";
      const expectedPrimaryKey =
        referenceKind === "port"
          ? "portId"
          : referenceKind === "location"
            ? "locationId"
            : "countryId";
      if (
        output.objectTypeId !== expectedObjectTypeId ||
        output.primaryKeyColumnKey !== expectedPrimaryKey
      ) {
        throw materializationError(
          `maritime ${referenceKind} mapping must target ${expectedObjectTypeId}/${expectedPrimaryKey} from the declared Source`,
        );
      }
      outputContract = legacyReferenceOutputContract(
        referenceKind,
        string(output.outputName, "output.outputName"),
      );
    } else {
      outputContract = parseReferenceOutputContract(output, draft);
    }
    const fieldMappings = record(rawInput.fieldMappings, "input.fieldMappings");
    const expectedMappingKeys = new Set([
      "id",
      "name",
      "sourceRecordUpdatedAt",
      ...(outputContract.nationalityCompleteness ? ["nationality"] : []),
    ]);
    if (
      Object.keys(fieldMappings).some((key) => !expectedMappingKeys.has(key)) ||
      [...expectedMappingKeys].some((key) => !(key in fieldMappings))
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has an invalid ${referenceKind} field mapping contract`,
      );
    }
    return {
      kind: "maritime_reference",
      inputs: [
        {
          sourceId,
          referenceKind,
          fieldMappings: {
            id: string(fieldMappings.id, "input.fieldMappings.id"),
            name: string(fieldMappings.name, "input.fieldMappings.name"),
            sourceRecordUpdatedAt: string(
              fieldMappings.sourceRecordUpdatedAt,
              "input.fieldMappings.sourceRecordUpdatedAt",
            ),
            ...(referenceKind === "country"
              ? {
                  nationality: string(
                    fieldMappings.nationality,
                    "input.fieldMappings.nationality",
                  ),
                }
              : {}),
          },
          output: outputContract,
        },
      ],
      maxAgeMinutes,
    };
  }

  function parseReferenceOutputContract(
    output: JsonRecord,
    draft: PipelineMappingBlueprintDraft,
  ): MaritimeReferenceOutputContract {
    if (output.role !== "reference_identity") {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} must declare one reference_identity output`,
      );
    }
    const fields = array(output.schema, "output.schema").map(
      (value, index): MaritimeReferenceOutputField => {
        const field = record(value, `output.schema[${index}]`);
        const type = string(field.type, `output.schema[${index}].type`);
        if (
          !["String", "Timestamp"].includes(type) ||
          typeof field.required !== "boolean"
        ) {
          throw materializationError(
            `pipeline mapping blueprint ${draft.id} has an unsupported reference output field`,
          );
        }
        return {
          key: string(field.id, `output.schema[${index}].id`),
          label: string(field.label, `output.schema[${index}].label`),
          type,
          required: field.required,
        };
      },
    );
    const fieldIds = fields.map((field) => field.key);
    if (!fields.length || new Set(fieldIds).size !== fields.length) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has duplicate or empty reference output schema`,
      );
    }
    const primaryKey = string(
      output.primaryKeyColumnKey,
      "output.primaryKeyColumnKey",
    );
    if (!fields.some((field) => field.key === primaryKey && field.required)) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} primary key must be a required output field`,
      );
    }
    const operational = record(
      output.operationalContract,
      "output.operationalContract",
    );
    if (
      operational.requireMirrorRowParity !== true ||
      operational.identityNormalization !== "uppercase_ascii"
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has an unsafe reference operational contract`,
      );
    }
    const identityPattern = validatedPattern(
      operational.identityPattern,
      "operationalContract.identityPattern",
      draft,
    );
    const rawBindings = record(
      operational.bindings,
      "operationalContract.bindings",
    );
    const bindingKeys = [
      "idPropertyId",
      "namePropertyId",
      "sourceRecordUpdatedAtPropertyId",
      "dataClassPropertyId",
      "sourceIdPropertyId",
      "sourceUpdatedAtPropertyId",
    ] as const;
    const bindings = Object.fromEntries(
      bindingKeys.map((key) => [
        key,
        string(rawBindings[key], `operationalContract.bindings.${key}`),
      ]),
    ) as MaritimeReferenceOutputContract["bindings"];
    if (
      Object.values(bindings).some(
        (propertyId) => !fieldIds.includes(propertyId),
      )
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} binds an unknown reference output property`,
      );
    }
    const portCodeClassification = outputClassificationContract(
      operational.portCodeClassification,
      fieldIds,
      draft,
    );
    const nationalityCompleteness = nationalityCompletenessContract(
      operational.nationalityCompleteness,
      fieldIds,
      draft,
    );
    if (portCodeClassification && nationalityCompleteness) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} cannot combine incompatible reference classifiers`,
      );
    }
    return {
      outputName: string(output.outputName, "output.outputName"),
      objectTypeId: string(output.objectTypeId, "output.objectTypeId"),
      objectTypeName: string(output.objectTypeName, "output.objectTypeName"),
      objectTypePluralName: string(
        output.objectTypePluralName,
        "output.objectTypePluralName",
      ),
      primaryKey,
      fields,
      identityPattern,
      bindings,
      ...(portCodeClassification ? { portCodeClassification } : {}),
      ...(nationalityCompleteness ? { nationalityCompleteness } : {}),
    };
  }

  function validatedPattern(
    value: unknown,
    label: string,
    draft: PipelineMappingBlueprintDraft,
  ): string {
    const pattern = string(value, label);
    if (
      pattern.length > 128 ||
      !pattern.startsWith("^") ||
      !pattern.endsWith("$")
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has an unbounded reference identity pattern`,
      );
    }
    if (
      /[()|]/u.test(pattern) ||
      /\\[1-9]/u.test(pattern) ||
      /\(\?[=!<:]/u.test(pattern)
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has an unsafe reference identity pattern`,
      );
    }
    try {
      new RegExp(pattern);
    } catch {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has an invalid reference identity pattern`,
      );
    }
    return pattern;
  }

  function outputClassificationContract(
    value: unknown,
    fieldIds: string[],
    draft: PipelineMappingBlueprintDraft,
  ): MaritimeReferenceOutputContract["portCodeClassification"] {
    if (value === undefined) return undefined;
    const contract = record(
      value,
      "operationalContract.portCodeClassification",
    );
    const propertyKeys = [
      "sourceCodePropertyId",
      "unlocodePropertyId",
      "countryCodePrefixPropertyId",
      "standardPropertyId",
      "qualityPropertyId",
    ] as const;
    const valueKeys = [
      "unlocodeStandardValue",
      "providerStandardValue",
      "standardQualityValue",
      "nonStandardQualityValue",
    ] as const;
    const parsed = {
      ...Object.fromEntries(
        propertyKeys.map((key) => [
          key,
          string(contract[key], `portCodeClassification.${key}`),
        ]),
      ),
      sourcePattern: validatedPattern(
        contract.sourcePattern,
        "portCodeClassification.sourcePattern",
        draft,
      ),
      unlocodePattern: validatedPattern(
        contract.unlocodePattern,
        "portCodeClassification.unlocodePattern",
        draft,
      ),
      ...Object.fromEntries(
        valueKeys.map((key) => [
          key,
          string(contract[key], `portCodeClassification.${key}`),
        ]),
      ),
    } as NonNullable<MaritimeReferenceOutputContract["portCodeClassification"]>;
    if (propertyKeys.some((key) => !fieldIds.includes(parsed[key]))) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} classifies an unknown reference output property`,
      );
    }
    return parsed;
  }

  function nationalityCompletenessContract(
    value: unknown,
    fieldIds: string[],
    draft: PipelineMappingBlueprintDraft,
  ): MaritimeReferenceOutputContract["nationalityCompleteness"] {
    if (value === undefined) return undefined;
    const contract = record(
      value,
      "operationalContract.nationalityCompleteness",
    );
    const parsed = {
      valuePropertyId: string(
        contract.valuePropertyId,
        "nationalityCompleteness.valuePropertyId",
      ),
      qualityPropertyId: string(
        contract.qualityPropertyId,
        "nationalityCompleteness.qualityPropertyId",
      ),
      presentValue: string(
        contract.presentValue,
        "nationalityCompleteness.presentValue",
      ),
      missingValue: string(
        contract.missingValue,
        "nationalityCompleteness.missingValue",
      ),
    };
    if (
      !fieldIds.includes(parsed.valuePropertyId) ||
      !fieldIds.includes(parsed.qualityPropertyId)
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} binds an unknown nationality output property`,
      );
    }
    return parsed;
  }

  function parseVesselArrivalsBlueprint(
    root: JsonRecord,
    draft: PipelineMappingBlueprintDraft,
    workspace: PipelineWorkspaceState,
  ): Extract<MaritimeParsedMappingBlueprint, { kind: "vessel_arrivals" }> {
    if (
      ![1, 2].includes(root.schemaVersion as number) ||
      root.projectId !== workspace.projectBinding.projectId ||
      root.pipelineId !== workspace.projectBinding.resourceId
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} is outside the active project Pipeline scope`,
        403,
      );
    }
    if (root.dataClass !== "licensed" || "union" in root) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} must preserve the licensed data boundary`,
      );
    }
    const freshness = record(root.freshnessPolicy, "freshnessPolicy");
    const maxAgeMinutes = finiteNumber(
      freshness.maxObservationAgeMinutes,
      "maxObservationAgeMinutes",
    );
    if (
      maxAgeMinutes < 1 ||
      maxAgeMinutes > 43_200 ||
      freshness.timestampField !== "arrivedTime" ||
      freshness.onStale !== "block_production_publish"
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has an invalid vessel arrival freshness policy`,
      );
    }
    const projectionDefaults = record(
      root.projectionDefaults,
      "projectionDefaults",
    );
    const sourceTimeZoneOffset = string(
      projectionDefaults.sourceTimeZoneOffset,
      "projectionDefaults.sourceTimeZoneOffset",
    );
    const nonLinkableLocationValues =
      projectionDefaults.nonLinkableLocationValues === undefined
        ? []
        : array(
            projectionDefaults.nonLinkableLocationValues,
            "projectionDefaults.nonLinkableLocationValues",
          ).map((value) =>
            string(value, "projectionDefaults.nonLinkableLocationValues[]"),
          );
    if (
      new Set(nonLinkableLocationValues).size !==
      nonLinkableLocationValues.length
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has duplicate non-linkable location values`,
      );
    }
    if (!/^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(sourceTimeZoneOffset)) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has an invalid vessel arrival source time-zone offset`,
      );
    }
    const rawInputs = array(root.inputs, "inputs");
    if (rawInputs.length !== 1)
      throw materializationError(
        "vessel arrivals mapping requires exactly one Source input",
      );
    const sourceId = string(
      record(rawInputs[0], "input").sourceId,
      "input.sourceId",
    );
    const input = record(rawInputs[0], "input");
    const outputs = array(root.outputs, "outputs").map((value) =>
      record(value, "output"),
    );
    if (
      outputs.length !== 2 ||
      outputs.some(
        (output) =>
          output.sourceId !== sourceId ||
          output.deploymentStatus !== "prepared_not_deployed",
      )
    ) {
      throw materializationError(
        "vessel arrivals mapping requires two prepared outputs from the same Source",
      );
    }
    const schemaVersion = root.schemaVersion as number;
    if (
      schemaVersion === 2 &&
      root.resourceType !== workspace.projectBinding.resourceType
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has the wrong project resource type`,
        403,
      );
    }
    const vessel =
      schemaVersion === 2
        ? outputs.find((output) => output.role === "vessel_identity")
        : outputs.find((output) => output.objectTypeId === "Vessel");
    const portCall =
      schemaVersion === 2
        ? outputs.find((output) => output.role === "port_call_facts")
        : outputs.find((output) => output.objectTypeId === "PortCall");
    if (
      !vessel ||
      vessel.primaryKeyColumnKey !== "vesselId" ||
      !portCall ||
      portCall.primaryKeyColumnKey !== "portCallId"
    ) {
      throw materializationError(
        "vessel arrivals mapping must target Vessel/vesselId and PortCall/portCallId",
      );
    }
    if (
      vessel.objectTypeId !== "Vessel" ||
      portCall.objectTypeId !== "PortCall"
    ) {
      throw materializationError(
        "vessel arrivals output roles must preserve their governed Ontology targets",
      );
    }
    if (schemaVersion === 2)
      validateVesselArrivalOperationalContract(root, input, portCall, draft);
    return {
      kind: "vessel_arrivals",
      inputs: [
        {
          sourceId,
          vesselOutputName: string(vessel.outputName, "Vessel outputName"),
          portCallOutputName: string(
            portCall.outputName,
            "PortCall outputName",
          ),
          projectionDefaults: {
            portId: string(
              projectionDefaults.portId,
              "projectionDefaults.portId",
            ),
            sourceTimeZoneOffset,
            status: string(
              projectionDefaults.status,
              "projectionDefaults.status",
            ),
            readinessStatus: string(
              projectionDefaults.readinessStatus,
              "projectionDefaults.readinessStatus",
            ),
            dataClass: root.dataClass,
            nonLinkableLocationValues,
          },
        },
      ],
      maxAgeMinutes,
    };
  }

  function parseVesselMovementsBlueprint(
    root: JsonRecord,
    draft: PipelineMappingBlueprintDraft,
    workspace: PipelineWorkspaceState,
  ): Extract<MaritimeParsedMappingBlueprint, { kind: "vessel_movements" }> {
    if (
      root.schemaVersion !== 1 ||
      root.projectId !== workspace.projectBinding.projectId ||
      root.pipelineId !== workspace.projectBinding.resourceId ||
      root.resourceType !== workspace.projectBinding.resourceType
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} is outside the active project Pipeline scope`,
        403,
      );
    }
    if (root.dataClass !== "licensed" || "union" in root) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} must preserve the licensed data boundary`,
      );
    }
    const freshness = record(root.freshnessPolicy, "freshnessPolicy");
    const maxAgeMinutes = finiteNumber(
      freshness.maxObservationAgeMinutes,
      "maxObservationAgeMinutes",
    );
    if (
      maxAgeMinutes < 1 ||
      maxAgeMinutes > 43_200 ||
      freshness.timestampField !== "movementStartDateTime" ||
      freshness.onStale !== "block_production_publish"
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has an invalid vessel movement freshness policy`,
      );
    }
    const projectionDefaults = record(
      root.projectionDefaults,
      "projectionDefaults",
    );
    const sourceTimeZoneOffset = string(
      projectionDefaults.sourceTimeZoneOffset,
      "projectionDefaults.sourceTimeZoneOffset",
    );
    if (!/^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(sourceTimeZoneOffset)) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has an invalid vessel movement source time-zone offset`,
      );
    }
    const rawInputs = array(root.inputs, "inputs");
    if (rawInputs.length !== 1)
      throw materializationError(
        "vessel movements mapping requires exactly one Source input",
      );
    const input = record(rawInputs[0], "input");
    const sourceId = string(input.sourceId, "input.sourceId");
    const requiredFields = new Set(
      array(input.requiredFields, "input.requiredFields").map((value) =>
        string(value, "input.requiredFields[]"),
      ),
    );
    for (const field of [
      "vesselParticulars",
      "movementStartDateTime",
      "movementEndDateTime",
      "movementStatus",
      "movementType",
      "locationFrom",
      "locationTo",
    ]) {
      if (!requiredFields.has(field)) {
        throw materializationError(
          `pipeline mapping blueprint ${draft.id} is missing required movement field ${field}`,
        );
      }
    }
    const outputs = array(root.outputs, "outputs").map((value) =>
      record(value, "output"),
    );
    if (
      outputs.length !== 3 ||
      outputs.some(
        (output) =>
          output.sourceId !== sourceId ||
          output.deploymentStatus !== "prepared_not_deployed",
      )
    ) {
      throw materializationError(
        "vessel movements mapping requires three prepared outputs from the same Source",
      );
    }
    const expected = [
      {
        role: "vessel_identity",
        objectTypeId: "Vessel",
        primaryKey: "vesselId",
      },
      {
        role: "port_call_process",
        objectTypeId: "PortCall",
        primaryKey: "portCallId",
      },
      {
        role: "process_log",
        objectTypeId: "PortCallProcessLog",
        primaryKey: "logId",
      },
    ] as const;
    const byRole = new Map(outputs.map((output) => [output.role, output]));
    for (const contract of expected) {
      const output = byRole.get(contract.role);
      if (
        !output ||
        output.objectTypeId !== contract.objectTypeId ||
        output.primaryKeyColumnKey !== contract.primaryKey
      ) {
        throw materializationError(
          `vessel movements mapping must target ${contract.objectTypeId}/${contract.primaryKey} for ${contract.role}`,
        );
      }
    }
    return {
      kind: "vessel_movements",
      inputs: [
        {
          sourceId,
          vesselOutputName: string(
            byRole.get("vessel_identity")!.outputName,
            "Vessel outputName",
          ),
          portCallOutputName: string(
            byRole.get("port_call_process")!.outputName,
            "PortCall outputName",
          ),
          processLogOutputName: string(
            byRole.get("process_log")!.outputName,
            "Process log outputName",
          ),
          projectionDefaults: {
            portId: string(
              projectionDefaults.portId,
              "projectionDefaults.portId",
            ),
            sourceTimeZoneOffset,
            dataClass: "licensed",
          },
        },
      ],
      maxAgeMinutes,
    };
  }

  function validateVesselArrivalOperationalContract(
    root: JsonRecord,
    input: JsonRecord,
    portCall: JsonRecord,
    draft: PipelineMappingBlueprintDraft,
  ): void {
    const contract = record(
      portCall.operationalContract,
      "port-call operationalContract",
    );
    if (contract.requireMirrorRowParity !== true) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} must require mirror row parity`,
      );
    }
    const availableColumns = new Set(
      PORT_CALL_OUTPUT_FIELDS.map((field) => field.key),
    );
    const requiredColumns = array(
      contract.requiredColumns,
      "operationalContract.requiredColumns",
    ).map((value) => string(value, "operationalContract.requiredColumns[]"));
    if (
      !requiredColumns.length ||
      new Set(requiredColumns).size !== requiredColumns.length ||
      requiredColumns.some((column) => !availableColumns.has(column))
    ) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} has invalid required operational columns`,
      );
    }
    const requiredColumnSet = new Set(requiredColumns);
    const projectionDefaults = record(
      root.projectionDefaults,
      "projectionDefaults",
    );
    const sourceFields = new Set(
      array(input.requiredFields, "input.requiredFields").map((value) =>
        string(value, "input.requiredFields[]"),
      ),
    );
    const assertions = array(
      contract.projectionAssertions,
      "operationalContract.projectionAssertions",
    ).map((value) => record(value, "projection assertion"));
    if (!assertions.length) {
      throw materializationError(
        `pipeline mapping blueprint ${draft.id} must declare operational projection assertions`,
      );
    }
    const targetProperties = new Set<string>();
    for (const assertion of assertions) {
      const propertyId = string(
        assertion.propertyId,
        "projection assertion propertyId",
      );
      if (
        !requiredColumnSet.has(propertyId) ||
        targetProperties.has(propertyId)
      ) {
        throw materializationError(
          `pipeline mapping blueprint ${draft.id} has an invalid projection assertion target`,
        );
      }
      targetProperties.add(propertyId);
      if (assertion.kind === "projection_default") {
        const defaultKey = string(
          assertion.defaultKey,
          "projection assertion defaultKey",
        );
        if (!(defaultKey in projectionDefaults)) {
          throw materializationError(
            `pipeline mapping blueprint ${draft.id} references an unknown projection default`,
          );
        }
      } else if (assertion.kind === "source_property") {
        const sourcePropertyId = string(
          assertion.sourcePropertyId,
          "projection assertion sourcePropertyId",
        );
        if (!sourceFields.has(sourcePropertyId)) {
          throw materializationError(
            `pipeline mapping blueprint ${draft.id} references an undeclared source property`,
          );
        }
      } else {
        throw materializationError(
          `pipeline mapping blueprint ${draft.id} has an unsupported projection assertion kind`,
        );
      }
    }
  }

  function outputsFromVesselArrivalPreview(
    input: VesselArrivalInput,
    preview: Awaited<
      ReturnType<NonNullable<DataConnectionService["syncPreview"]>>
    >,
    syncId: string,
    workspace: PipelineWorkspaceState,
    maxAgeMinutes: number,
    now: string,
    materialization: GovernedSourceMaterialization,
  ): PipelineLocalOutputRecord[] {
    if (!preview)
      throw materializationError(
        `pipeline mapping source ${input.sourceId} preview disappeared`,
      );
    const indexes = new Map(
      preview.fields.map((field, index) => [field.name, index]),
    );
    const requiredFields = [
      "vesselParticulars",
      "arrivedTime",
      "locationFrom",
      "locationTo",
    ];
    const missing = requiredFields.filter((field) => !indexes.has(field));
    if (missing.length)
      throw materializationError(
        `pipeline mapping source ${input.sourceId} is missing fields: ${missing.join(", ")}`,
      );
    if (!preview.rows.length)
      throw materializationError(
        `pipeline mapping source ${input.sourceId} snapshot contains no rows`,
      );
    if (preview.rowCount !== preview.rows.length) {
      throw materializationError(
        `pipeline mapping source ${input.sourceId} snapshot preview is incomplete: ${preview.rows.length}/${preview.rowCount} rows`,
      );
    }
    const value = (row: string[], field: string) =>
      row[indexes.get(field)!] ?? "";
    const vesselIndexes = new Map(
      VESSEL_OUTPUT_FIELDS.map((field, index) => [field.key, index]),
    );
    const portCallIndexes = new Map(
      PORT_CALL_OUTPUT_FIELDS.map((field, index) => [field.key, index]),
    );
    const vesselById = new Map<string, string[]>();
    const portCallRows: string[][] = [];
    const nonLinkableLocations = new Set(
      input.projectionDefaults.nonLinkableLocationValues,
    );
    for (const [rowIndex, row] of preview.rows.entries()) {
      const particulars = jsonRecord(
        value(row, "vesselParticulars"),
        `row ${rowIndex + 1} vesselParticulars`,
      );
      const name = optionalString(particulars.vesselName);
      const imoNumber = normalizedImoNumber(particulars.imoNumber);
      const callSign = normalizedCallSign(particulars.callSign);
      const flagCode = optionalString(particulars.flag);
      if (!name)
        throw materializationError(
          `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has no vessel name`,
        );
      const vesselId = vesselIdentity(imoNumber, callSign, name, flagCode);
      const arrivedAt = sourceDateTime(
        value(row, "arrivedTime"),
        rowIndex + 1,
        input.projectionDefaults.sourceTimeZoneOffset,
      );
      const locationFrom = value(row, "locationFrom").trim();
      const locationTo = value(row, "locationTo").trim();
      if (!locationFrom)
        throw materializationError(
          `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has no locationFrom`,
        );
      if (!locationTo)
        throw materializationError(
          `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has no locationTo`,
        );

      const vesselRow = Array<string>(VESSEL_OUTPUT_FIELDS.length).fill("");
      const setVessel = (field: string, fieldValue: string) => {
        vesselRow[vesselIndexes.get(field)!] = fieldValue;
      };
      setVessel("vesselId", vesselId);
      setVessel("imoNumber", imoNumber);
      setVessel("callSign", callSign);
      setVessel("name", name);
      setVessel("flagCode", flagCode);
      setVessel("dataClass", input.projectionDefaults.dataClass);
      setVessel("sourceId", input.sourceId);
      setVessel("sourceUpdatedAt", preview.sampledAt || preview.generatedAt);
      const existingVessel = vesselById.get(vesselId);
      if (
        existingVessel &&
        JSON.stringify(existingVessel) !== JSON.stringify(vesselRow)
      ) {
        throw materializationError(
          `pipeline mapping source ${input.sourceId} has conflicting particulars for ${vesselId}`,
        );
      }
      vesselById.set(vesselId, vesselRow);

      const portCallRow = Array<string>(PORT_CALL_OUTPUT_FIELDS.length).fill(
        "",
      );
      const setPortCall = (field: string, fieldValue: string) => {
        portCallRow[portCallIndexes.get(field)!] = fieldValue;
      };
      setPortCall(
        "portCallId",
        `${vesselId}:${arrivedAt}:${input.projectionDefaults.portId}:${locationTo}`,
      );
      setPortCall("vesselId", vesselId);
      setPortCall("vesselName", name);
      setPortCall("portId", input.projectionDefaults.portId);
      setPortCall(
        "originLocationId",
        nonLinkableLocations.has(locationFrom) ? "" : locationFrom,
      );
      setPortCall(
        "destinationLocationId",
        nonLinkableLocations.has(locationTo) ? "" : locationTo,
      );
      setPortCall("ata", arrivedAt);
      setPortCall("locationFrom", locationFrom);
      setPortCall("locationTo", locationTo);
      setPortCall("status", input.projectionDefaults.status);
      setPortCall("readinessStatus", input.projectionDefaults.readinessStatus);
      setPortCall("lastUpdatedAt", preview.sampledAt || preview.generatedAt);
      setPortCall("dataClass", input.projectionDefaults.dataClass);
      setPortCall("sourceId", input.sourceId);
      portCallRows.push(portCallRow);
    }
    if (
      new Set(
        portCallRows.map((row) => row[portCallIndexes.get("portCallId")!]),
      ).size !== portCallRows.length
    ) {
      throw materializationError(
        `pipeline mapping source ${input.sourceId} produced duplicate PortCall primary keys`,
      );
    }
    const vesselRows = [...vesselById.values()];
    return [
      arrivalOutputRecord(
        input.vesselOutputName,
        "Vessel",
        "vesselId",
        VESSEL_OUTPUT_FIELDS,
        vesselRows,
        input,
        syncId,
        preview,
        workspace,
        maxAgeMinutes,
        now,
        materialization,
      ),
      arrivalOutputRecord(
        input.portCallOutputName,
        "PortCall",
        "portCallId",
        PORT_CALL_OUTPUT_FIELDS,
        portCallRows,
        input,
        syncId,
        preview,
        workspace,
        maxAgeMinutes,
        now,
        materialization,
      ),
    ];
  }

  function arrivalOutputRecord(
    outputName: string,
    objectTypeId: "Vessel" | "PortCall",
    primaryKeyColumnKey: "vesselId" | "portCallId",
    fields: Array<{ key: string; label: string; type: string }>,
    rows: string[][],
    input: VesselArrivalInput,
    syncId: string,
    preview: NonNullable<
      Awaited<ReturnType<NonNullable<DataConnectionService["syncPreview"]>>>
    >,
    workspace: PipelineWorkspaceState,
    maxAgeMinutes: number,
    now: string,
    materialization: GovernedSourceMaterialization,
  ): PipelineLocalOutputRecord {
    const columns: PipelinePreviewColumn[] = fields.map((field) => ({
      ...field,
      sourceId: input.sourceId,
    }));
    const required =
      objectTypeId === "Vessel"
        ? ["vesselId", "name", "dataClass", "sourceId", "sourceUpdatedAt"]
        : [
            "portCallId",
            "vesselId",
            "vesselName",
            "portId",
            "originLocationId",
            "destinationLocationId",
            "ata",
            "status",
            "readinessStatus",
            "lastUpdatedAt",
            "dataClass",
            "sourceId",
          ];
    return {
      id: `local-output:mapping:${safeId(outputName)}`,
      sourceNodeId: `sync:${syncId}`,
      targetName: outputName,
      createdAt: now,
      preview: {
        kind: "tabular",
        fileName: `${outputName}.json`,
        sizeBytes: new TextEncoder().encode(JSON.stringify(rows)).byteLength,
        columns,
        rows,
        rowCount: rows.length,
        datasetName: outputName,
        datasetReference: {
          datasetId: outputName,
          name: outputName,
          sourceId: input.sourceId,
          projectId: workspace.projectBinding.projectId,
          resourceId: workspace.projectBinding.resourceId,
          resourceType: workspace.projectBinding.resourceType,
          schema: columns.map((column) => ({
            id: column.key,
            label: column.label,
            type:
              column.type === "Double"
                ? "double"
                : column.type === "Timestamp"
                  ? "timestamp"
                  : "string",
            required: required.includes(column.key),
          })),
        },
      },
      ontologyOutput: {
        objectTypeId,
        objectTypeName: objectTypeId === "Vessel" ? "Vessel" : "Port call",
        objectTypePluralName:
          objectTypeId === "Vessel" ? "Vessels" : "Port calls",
        primaryKeyColumnKey,
        fields: fields.map((field) => ({
          ...field,
          columnKey: field.key,
          displayName: field.label,
          ...(field.key === primaryKeyColumnKey ? { primaryKey: true } : {}),
        })),
      },
      governance: {
        dataClass: input.projectionDefaults.dataClass,
        requiredForDeploy: true,
        freshness: {
          timestampColumnKey:
            objectTypeId === "Vessel" ? "sourceUpdatedAt" : "ata",
          maxAgeMinutes,
        },
      },
      materializationProvenance: {
        provider: "governed_mapping_blueprint",
        sourceIds: [input.sourceId],
        syncIds: [syncId],
        snapshotIds: materialization.snapshotIds,
        activeViewTransactionIds: materialization.activeViewTransactionIds,
        security: licensedOceansXSecurity(
          `pipeline mapping source ${input.sourceId}`,
          preview.provenance.security,
        ),
        diagnostics: [
          `Projected ${rows.length} ${objectTypeId} row(s) from the governed vessel-arrivals snapshot without copying credentials.`,
        ],
      },
    };
  }

  type NormalizedMovement = {
    vesselId: string;
    vesselName: string;
    imoNumber: string;
    callSign: string;
    flagCode: string;
    occurredAt: string;
    endedAt: string;
    state: "at_anchor" | "berthed" | "departed";
    movementType: "A" | "I" | "D";
    locationFrom: string;
    locationTo: string;
  };

  function outputsFromVesselMovementPreview(
    input: VesselMovementInput,
    preview: DataConnectionSourcePreviewResponse,
    syncId: string,
    workspace: PipelineWorkspaceState,
    maxAgeMinutes: number,
    now: string,
    materialization: GovernedSourceMaterialization,
  ): PipelineLocalOutputRecord[] {
    const indexes = new Map(
      preview.fields.map((field, index) => [field.name, index]),
    );
    const requiredFields = [
      "vesselParticulars",
      "movementStartDateTime",
      "movementEndDateTime",
      "movementStatus",
      "movementType",
      "locationFrom",
      "locationTo",
    ];
    const missing = requiredFields.filter((field) => !indexes.has(field));
    if (missing.length)
      throw materializationError(
        `pipeline mapping source ${input.sourceId} is missing fields: ${missing.join(", ")}`,
      );
    if (!preview.rows.length || preview.rowCount !== preview.rows.length) {
      throw materializationError(
        `pipeline mapping source ${input.sourceId} governed movement snapshot is incomplete or empty`,
      );
    }
    const value = (row: string[], field: string) =>
      row[indexes.get(field)!] ?? "";
    const stateByMovementType = {
      A: "at_anchor",
      I: "berthed",
      D: "departed",
    } as const;
    const movements = preview.rows
      .map((row, rowIndex): NormalizedMovement => {
        const particulars = jsonRecord(
          value(row, "vesselParticulars"),
          `row ${rowIndex + 1} vesselParticulars`,
        );
        const vesselName = optionalString(particulars.vesselName);
        const imoNumber = normalizedImoNumber(particulars.imoNumber);
        const callSign = normalizedCallSign(particulars.callSign);
        const flagCode = optionalString(particulars.flag);
        if (!vesselName)
          throw materializationError(
            `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has no vessel name`,
          );
        const vesselId = vesselIdentity(
          imoNumber,
          callSign,
          vesselName,
          flagCode,
        );
        const movementType = optionalString(
          value(row, "movementType"),
        ).toUpperCase() as keyof typeof stateByMovementType;
        const state = stateByMovementType[movementType];
        if (!state)
          throw materializationError(
            `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} has unsupported movementType ${movementType}`,
          );
        const movementStatus = optionalString(
          value(row, "movementStatus"),
        ).toUpperCase();
        if (movementStatus !== "C") {
          throw materializationError(
            `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} is not a completed movement`,
          );
        }
        const occurredAt = movementDateTime(
          value(row, "movementStartDateTime"),
          rowIndex + 1,
          input.projectionDefaults.sourceTimeZoneOffset,
        );
        const endedAt = movementDateTime(
          value(row, "movementEndDateTime"),
          rowIndex + 1,
          input.projectionDefaults.sourceTimeZoneOffset,
        );
        if (Date.parse(endedAt) < Date.parse(occurredAt)) {
          throw materializationError(
            `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} ends before it starts`,
          );
        }
        const locationFrom = optionalString(value(row, "locationFrom"));
        const locationTo = optionalString(value(row, "locationTo"));
        if (!locationFrom || !locationTo) {
          throw materializationError(
            `pipeline mapping source ${input.sourceId} row ${rowIndex + 1} is missing movement locations`,
          );
        }
        return {
          vesselId,
          vesselName,
          imoNumber,
          callSign,
          flagCode,
          occurredAt,
          endedAt,
          state,
          movementType,
          locationFrom,
          locationTo,
        };
      })
      .sort(
        (left, right) =>
          left.vesselId.localeCompare(right.vesselId) ||
          Date.parse(left.occurredAt) - Date.parse(right.occurredAt) ||
          left.movementType.localeCompare(right.movementType),
      );

    const vesselIndexes = new Map(
      VESSEL_OUTPUT_FIELDS.map((field, index) => [field.key, index]),
    );
    const vesselById = new Map<string, string[]>();
    for (const movement of movements) {
      const row = Array<string>(VESSEL_OUTPUT_FIELDS.length).fill("");
      const set = (field: string, fieldValue: string) => {
        row[vesselIndexes.get(field)!] = fieldValue;
      };
      set("vesselId", movement.vesselId);
      set("imoNumber", movement.imoNumber);
      set("callSign", movement.callSign);
      set("name", movement.vesselName);
      set("flagCode", movement.flagCode);
      set("dataClass", input.projectionDefaults.dataClass);
      set("sourceId", input.sourceId);
      set("sourceUpdatedAt", preview.sampledAt || preview.generatedAt);
      vesselById.set(movement.vesselId, row);
    }

    const calls: Array<{
      portCallId: string;
      movements: NormalizedMovement[];
    }> = [];
    const openCallByVessel = new Map<
      string,
      { portCallId: string; movements: NormalizedMovement[] }
    >();
    for (const movement of movements) {
      let call = openCallByVessel.get(movement.vesselId);
      if (!call || movement.movementType === "A") {
        call = {
          portCallId: `oceansx:${movement.vesselId}:${movement.occurredAt}:${input.projectionDefaults.portId}`,
          movements: [],
        };
        calls.push(call);
        openCallByVessel.set(movement.vesselId, call);
      }
      call.movements.push(movement);
      if (movement.movementType === "D")
        openCallByVessel.delete(movement.vesselId);
    }

    const portCallIndexes = new Map(
      PORT_CALL_OUTPUT_FIELDS.map((field, index) => [field.key, index]),
    );
    const processLogIndexes = new Map(
      PROCESS_LOG_OUTPUT_FIELDS.map((field, index) => [field.key, index]),
    );
    const portCallRows: string[][] = [];
    const processLogRows: string[][] = [];
    const actionByState = {
      at_anchor: "sg.maritime.port_call.record-anchor",
      berthed: "sg.maritime.port_call.assign-berth",
      departed: "sg.maritime.port_call.clear-departure",
    } as const;
    for (const call of calls) {
      const first = call.movements[0]!;
      const latest = call.movements.at(-1)!;
      const portCallRow = Array<string>(PORT_CALL_OUTPUT_FIELDS.length).fill(
        "",
      );
      const setPortCall = (field: string, fieldValue: string) => {
        portCallRow[portCallIndexes.get(field)!] = fieldValue;
      };
      setPortCall("portCallId", call.portCallId);
      setPortCall("vesselId", first.vesselId);
      setPortCall("vesselName", first.vesselName);
      setPortCall("portId", input.projectionDefaults.portId);
      setPortCall("originLocationId", first.locationFrom);
      setPortCall("destinationLocationId", latest.locationTo);
      setPortCall(
        "terminalId",
        call.movements.find((movement) => movement.movementType === "I")
          ?.locationTo ?? "",
      );
      setPortCall("ata", first.occurredAt);
      setPortCall("locationFrom", first.locationFrom);
      setPortCall("locationTo", latest.locationTo);
      setPortCall("status", latest.state);
      setPortCall("readinessStatus", "unknown");
      setPortCall("lastUpdatedAt", latest.endedAt);
      setPortCall("dataClass", input.projectionDefaults.dataClass);
      setPortCall("sourceId", input.sourceId);
      portCallRows.push(portCallRow);

      const path: string[] = [];
      for (const [index, movement] of call.movements.entries()) {
        path.push(movement.state);
        const next = call.movements[index + 1];
        const logRow = Array<string>(PROCESS_LOG_OUTPUT_FIELDS.length).fill("");
        const setLog = (field: string, fieldValue: string) => {
          logRow[processLogIndexes.get(field)!] = fieldValue;
        };
        setLog(
          "logId",
          `${call.portCallId}:${movement.occurredAt}:${movement.movementType}`,
        );
        setLog("portCallId", call.portCallId);
        setLog("oldState", index ? call.movements[index - 1]!.state : "");
        setLog("newState", movement.state);
        setLog("occurredAt", movement.occurredAt);
        setLog("isLatest", next ? "false" : "true");
        setLog(
          "durationMillis",
          next
            ? String(
                Date.parse(next.occurredAt) - Date.parse(movement.occurredAt),
              )
            : "",
        );
        setLog("path", JSON.stringify(path));
        setLog("actionTypeRid", actionByState[movement.state]);
        setLog("owningRid", input.sourceId);
        setLog("dataClass", input.projectionDefaults.dataClass);
        setLog("sourceId", input.sourceId);
        processLogRows.push(logRow);
      }
    }
    return [
      movementOutputRecord(
        input.vesselOutputName,
        "Vessel",
        "vesselId",
        VESSEL_OUTPUT_FIELDS,
        [...vesselById.values()],
        input,
        syncId,
        preview,
        workspace,
        maxAgeMinutes,
        now,
        materialization,
      ),
      movementOutputRecord(
        input.portCallOutputName,
        "PortCall",
        "portCallId",
        PORT_CALL_OUTPUT_FIELDS,
        portCallRows,
        input,
        syncId,
        preview,
        workspace,
        maxAgeMinutes,
        now,
        materialization,
      ),
      movementOutputRecord(
        input.processLogOutputName,
        "PortCallProcessLog",
        "logId",
        PROCESS_LOG_OUTPUT_FIELDS,
        processLogRows,
        input,
        syncId,
        preview,
        workspace,
        maxAgeMinutes,
        now,
        materialization,
      ),
    ];
  }

  function movementOutputRecord(
    outputName: string,
    objectTypeId: "Vessel" | "PortCall" | "PortCallProcessLog",
    primaryKeyColumnKey: "vesselId" | "portCallId" | "logId",
    fields: Array<{ key: string; label: string; type: string }>,
    rows: string[][],
    input: VesselMovementInput,
    syncId: string,
    preview: DataConnectionSourcePreviewResponse,
    workspace: PipelineWorkspaceState,
    maxAgeMinutes: number,
    now: string,
    materialization: GovernedSourceMaterialization,
  ): PipelineLocalOutputRecord {
    const columns: PipelinePreviewColumn[] = fields.map((field) => ({
      ...field,
      sourceId: input.sourceId,
    }));
    const requiredByType = {
      Vessel: ["vesselId", "name", "dataClass", "sourceId", "sourceUpdatedAt"],
      PortCall: [
        "portCallId",
        "vesselId",
        "vesselName",
        "portId",
        "status",
        "lastUpdatedAt",
        "dataClass",
        "sourceId",
      ],
      PortCallProcessLog: [
        "logId",
        "portCallId",
        "newState",
        "occurredAt",
        "isLatest",
        "path",
        "dataClass",
        "sourceId",
      ],
    } as const;
    const required = requiredByType[objectTypeId] as readonly string[];
    return {
      id: `local-output:mapping:${safeId(outputName)}`,
      sourceNodeId: `sync:${syncId}`,
      targetName: outputName,
      createdAt: now,
      preview: {
        kind: "tabular",
        fileName: `${outputName}.json`,
        sizeBytes: new TextEncoder().encode(JSON.stringify(rows)).byteLength,
        columns,
        rows,
        rowCount: rows.length,
        datasetName: outputName,
        datasetReference: {
          datasetId: outputName,
          name: outputName,
          sourceId: input.sourceId,
          projectId: workspace.projectBinding.projectId,
          resourceId: workspace.projectBinding.resourceId,
          resourceType: workspace.projectBinding.resourceType,
          schema: columns.map((column) => ({
            id: column.key,
            label: column.label,
            type:
              column.type === "Double"
                ? "double"
                : column.type === "Timestamp"
                  ? "timestamp"
                  : column.type === "Boolean"
                    ? "boolean"
                    : "string",
            required: required.includes(column.key),
          })),
        },
      },
      ontologyOutput: {
        objectTypeId,
        objectTypeName:
          objectTypeId === "PortCallProcessLog"
            ? "Port call process log"
            : objectTypeId === "PortCall"
              ? "Port call"
              : "Vessel",
        objectTypePluralName:
          objectTypeId === "PortCallProcessLog"
            ? "Port call process logs"
            : objectTypeId === "PortCall"
              ? "Port calls"
              : "Vessels",
        primaryKeyColumnKey,
        fields: fields.map((field) => ({
          ...field,
          columnKey: field.key,
          displayName: field.label,
          ...(field.key === primaryKeyColumnKey ? { primaryKey: true } : {}),
        })),
      },
      governance: {
        dataClass: input.projectionDefaults.dataClass,
        requiredForDeploy: true,
        freshness: {
          timestampColumnKey:
            objectTypeId === "Vessel"
              ? "sourceUpdatedAt"
              : objectTypeId === "PortCall"
                ? "lastUpdatedAt"
                : "occurredAt",
          maxAgeMinutes,
        },
      },
      materializationProvenance: {
        provider: "governed_mapping_blueprint",
        sourceIds: [input.sourceId],
        syncIds: [syncId],
        snapshotIds: materialization.snapshotIds,
        activeViewTransactionIds: materialization.activeViewTransactionIds,
        security: licensedOceansXSecurity(
          `pipeline mapping source ${input.sourceId}`,
          preview.provenance.security,
        ),
        diagnostics: [
          `Projected ${rows.length} ${objectTypeId} row(s) from the complete governed vessel-movements snapshot.`,
        ],
      },
    };
  }

  function movementDateTime(
    value: string,
    rowNumber: number,
    sourceTimeZoneOffset: string,
  ): string {
    const normalized = value.trim();
    const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?$/.exec(
      normalized,
    );
    const timestamp = local
      ? `${local[1]}T${local[2]}${sourceTimeZoneOffset}`
      : normalized;
    if (!Number.isFinite(Date.parse(timestamp))) {
      throw materializationError(
        `vessel movement row ${rowNumber} has an invalid timestamp`,
      );
    }
    return timestamp;
  }

  function jsonRecord(value: string, label: string): JsonRecord {
    try {
      const parsed = JSON.parse(value) as unknown;
      return record(parsed, label);
    } catch {
      throw materializationError(`${label} is not valid JSON`);
    }
  }

  function optionalString(value: unknown): string {
    return typeof value === "string"
      ? value.trim()
      : typeof value === "number"
        ? String(value)
        : "";
  }

  function normalizedImoNumber(value: unknown): string {
    const candidate = optionalString(value)
      .replace(/^IMO\s*/i, "")
      .trim();
    // OCEANS-X uses 0/all-zero values for unknown IMO numbers. IMO ship
    // identification numbers are seven digits, so shorter placeholders must
    // never collapse unrelated vessels into the synthetic identity imo:0.
    return /^\d{7}$/.test(candidate) && !/^0+$/.test(candidate)
      ? candidate
      : "";
  }

  function normalizedCallSign(value: unknown): string {
    const candidate = optionalString(value).toUpperCase();
    return candidate && !/^(?:0+|N\/?A|UNKNOWN|NULL|-)$/.test(candidate)
      ? candidate
      : "";
  }

  function vesselIdentity(
    imoNumber: string,
    callSign: string,
    name: string,
    flagCode: string,
  ): string {
    if (imoNumber) return `imo:${imoNumber}`;
    if (callSign) return `callsign:${callSign}`;
    const slug = safeId(name);
    if (!slug)
      throw materializationError(
        "vessel arrival record cannot derive a stable vessel identity",
      );
    return `name:${slug}:${safeId(flagCode) || "unknown-flag"}`;
  }

  function sourceDateTime(
    value: string,
    rowNumber: number,
    sourceTimeZoneOffset: string,
  ): string {
    const normalized = value.trim();
    const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?$/.exec(
      normalized,
    );
    const timestamp = local
      ? `${local[1]}T${local[2]}${sourceTimeZoneOffset}`
      : normalized;
    if (!Number.isFinite(Date.parse(timestamp)))
      throw materializationError(
        `vessel arrival row ${rowNumber} has invalid arrivedTime`,
      );
    return timestamp;
  }

  return [
    {
      kind: "vessel_arrivals",
      requiresCompleteGovernedMirror: true,
      parse: parseVesselArrivalsBlueprint,
      materialize(input, context) {
        return outputsFromVesselArrivalPreview(
          input,
          context.preview,
          context.syncId,
          context.workspace,
          context.maxAgeMinutes,
          context.now,
          context.materialization,
        );
      },
    },
    {
      kind: "vessel_movements",
      requiresCompleteGovernedMirror: true,
      parse: parseVesselMovementsBlueprint,
      materialize(input, context) {
        return outputsFromVesselMovementPreview(
          input,
          context.preview,
          context.syncId,
          context.workspace,
          context.maxAgeMinutes,
          context.now,
          context.materialization,
        );
      },
    },
    {
      kind: "maritime_reference",
      requiresCompleteGovernedMirror: true,
      parse: parseMaritimeReferenceBlueprint,
      materialize(input, context) {
        return [
          outputFromMaritimeReferencePreview(
            input,
            context.preview,
            context.syncId,
            context.workspace,
            context.maxAgeMinutes,
            context.now,
            context.materialization,
          ),
        ];
      },
    },
  ];
}
