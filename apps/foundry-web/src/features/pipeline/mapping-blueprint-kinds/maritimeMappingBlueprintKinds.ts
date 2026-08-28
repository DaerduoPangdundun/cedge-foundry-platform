import {
  array,
  finiteNumber,
  record,
  requiredString,
  type JsonRecord,
  type PipelineMappingBlueprintImportOptions,
  type PipelineMappingBlueprintKindParser,
  type PipelineMappingBlueprintOutput,
  type PipelineMappingBlueprintPreview,
} from "./mappingBlueprintKindContract";

export const MARITIME_MAPPING_BLUEPRINT_KIND_PARSERS: ReadonlyArray<
  readonly [string, PipelineMappingBlueprintKindParser]
> = [
  ["vessel_arrivals", parseVesselArrivals],
  ["vessel_movements", parseVesselMovements],
  ["maritime_reference", parseMaritimeReference],
  ["oceansx_vessel_snapshot", parseOceansxVesselSnapshot],
];

function parseVesselMovements(
  root: JsonRecord,
  options: PipelineMappingBlueprintImportOptions,
): PipelineMappingBlueprintPreview {
  if (requiredString(root.dataClass, "dataClass") !== "licensed") {
    throw new Error(
      "Vessel movements mapping must preserve the licensed data boundary.",
    );
  }
  const freshness = record(root.freshnessPolicy, "freshnessPolicy");
  const maxObservationAgeMinutes = finiteNumber(
    freshness.maxObservationAgeMinutes,
  );
  if (
    !maxObservationAgeMinutes ||
    maxObservationAgeMinutes < 1 ||
    maxObservationAgeMinutes > 43_200 ||
    freshness.timestampField !== "movementStartDateTime" ||
    freshness.onStale !== "block_production_publish"
  ) {
    throw new Error(
      "Vessel movements freshness must block publish using movementStartDateTime.",
    );
  }
  const projectionDefaults = record(
    root.projectionDefaults,
    "projectionDefaults",
  );
  requiredString(projectionDefaults.portId, "projectionDefaults.portId");
  const sourceTimeZoneOffset = requiredString(
    projectionDefaults.sourceTimeZoneOffset,
    "projectionDefaults.sourceTimeZoneOffset",
  );
  if (!/^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(sourceTimeZoneOffset)) {
    throw new Error(
      "projectionDefaults.sourceTimeZoneOffset must be an explicit UTC offset.",
    );
  }
  const rawInputs = array(root.inputs, "inputs");
  if (rawInputs.length !== 1)
    throw new Error(
      "Vessel movements mapping requires exactly one Source input.",
    );
  const input = record(rawInputs[0], "inputs[0]");
  const sourceId = requiredString(input.sourceId, "inputs[0].sourceId");
  const requiredFields = new Set(
    array(input.requiredFields, "inputs[0].requiredFields").map(
      (value, index) =>
        requiredString(value, `inputs[0].requiredFields[${index}]`),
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
    if (!requiredFields.has(field))
      throw new Error(
        `Vessel movements mapping is missing required field ${field}.`,
      );
  }
  const outputs = array(root.outputs, "outputs").map((value, index) => {
    const output = record(value, `outputs[${index}]`);
    if (
      output.sourceId !== sourceId ||
      output.deploymentStatus !== "prepared_not_deployed"
    ) {
      throw new Error(
        "Vessel movements outputs must remain prepared and use the same Source.",
      );
    }
    return {
      sourceId,
      outputName: requiredString(
        output.outputName,
        `outputs[${index}].outputName`,
      ),
      objectTypeId: requiredString(
        output.objectTypeId,
        `outputs[${index}].objectTypeId`,
      ),
      primaryKeyColumnKey: requiredString(
        output.primaryKeyColumnKey,
        `outputs[${index}].primaryKeyColumnKey`,
      ),
      deploymentStatus: "prepared_not_deployed" as const,
    };
  });
  const expected = new Map([
    ["Vessel", "vesselId"],
    ["PortCall", "portCallId"],
    ["PortCallProcessLog", "logId"],
  ]);
  if (
    outputs.length !== expected.size ||
    outputs.some(
      (output) =>
        expected.get(output.objectTypeId) !== output.primaryKeyColumnKey,
    )
  ) {
    throw new Error(
      "Vessel movements mapping must target Vessel, PortCall, and PortCallProcessLog.",
    );
  }
  const existing = options.existingSourceIds
    ? new Set(options.existingSourceIds)
    : null;
  const missingSourceIds =
    existing && !existing.has(sourceId) ? [sourceId] : [];
  return {
    projectId: options.projectId,
    pipelineId: options.pipelineId,
    name: requiredString(root.name, "name"),
    inputs: [{ sourceId }],
    outputs,
    targetObjectTypeId: "Vessel + PortCall + PortCallProcessLog",
    primaryKeyColumnKey: "vesselId + portCallId + logId",
    maxObservationAgeMinutes,
    missingSourceIds,
    canCreateDraft: missingSourceIds.length === 0,
    summary: {
      inputs: 1,
      outputs: 3,
      mappedMetrics: 7,
      commonMappings: 12,
      nullFields: 0,
    },
    warnings: [
      "Import materializes one current process object and an ordered process log from the complete governed movement snapshot.",
      "Subprocess state remains separate; no readiness decision is inferred from vessel movement codes.",
      ...(missingSourceIds.length
        ? [`Missing project Sources: ${missingSourceIds.join(", ")}.`]
        : []),
    ],
  };
}

const OCEANSX_VESSEL_PROJECTIONS = {
  position: {
    objectTypeId: "VesselPositionObservation",
    primaryKeyColumnKey: "positionObservationId",
  },
  movement: {
    objectTypeId: "VesselMovementEvent",
    primaryKeyColumnKey: "movementEventId",
  },
  particulars: { objectTypeId: "Vessel", primaryKeyColumnKey: "vesselId" },
  vessel_type: {
    objectTypeId: "VesselType",
    primaryKeyColumnKey: "vesselTypeCode",
  },
} as const;

function parseOceansxVesselSnapshot(
  root: JsonRecord,
  options: PipelineMappingBlueprintImportOptions,
): PipelineMappingBlueprintPreview {
  if (requiredString(root.dataClass, "dataClass") !== "licensed") {
    throw new Error(
      "OCEANS-X vessel mapping must preserve the licensed data boundary.",
    );
  }
  const markings = array(
    root.requiredSourceMarkings,
    "requiredSourceMarkings",
  ).map((value, index) =>
    requiredString(value, `requiredSourceMarkings[${index}]`),
  );
  if (!markings.includes("licensed") || !markings.includes("oceans-x")) {
    throw new Error(
      "OCEANS-X vessel mapping must require licensed and oceans-x Source markings.",
    );
  }

  const rawInputs = array(root.inputs, "inputs");
  if (rawInputs.length !== 1)
    throw new Error(
      "OCEANS-X vessel mapping requires exactly one Source input.",
    );
  const input = record(rawInputs[0], "inputs[0]");
  const sourceId = requiredString(input.sourceId, "inputs[0].sourceId");
  requiredString(input.sourceContractKey, "inputs[0].sourceContractKey");
  const projectionKind = requiredString(
    input.projectionKind,
    "inputs[0].projectionKind",
  );
  if (!(projectionKind in OCEANSX_VESSEL_PROJECTIONS)) {
    throw new Error(
      `Unsupported OCEANS-X vessel projection ${projectionKind}.`,
    );
  }
  const projection =
    OCEANSX_VESSEL_PROJECTIONS[
      projectionKind as keyof typeof OCEANSX_VESSEL_PROJECTIONS
    ];
  const sourceTimeZoneOffset = requiredString(
    input.sourceTimeZoneOffset,
    "inputs[0].sourceTimeZoneOffset",
  );
  if (!/^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(sourceTimeZoneOffset)) {
    throw new Error(
      "inputs[0].sourceTimeZoneOffset must be an explicit UTC offset.",
    );
  }
  const sampleScope = requiredString(
    input.sampleScope,
    "inputs[0].sampleScope",
  );
  const expectedSampleScope =
    projectionKind === "vessel_type"
      ? "reference_catalog"
      : projectionKind === "position"
        ? "fleet_snapshot"
        : "single_vessel_parameter_sample";
  if (sampleScope !== expectedSampleScope) {
    throw new Error(
      "OCEANS-X vessel sample scope does not match its projection.",
    );
  }
  const maxObservationAgeMinutes = finiteNumber(input.maxAgeMinutes);
  if (
    !Number.isSafeInteger(maxObservationAgeMinutes) ||
    maxObservationAgeMinutes! < 1 ||
    maxObservationAgeMinutes! > 43_200
  ) {
    throw new Error("inputs[0].maxAgeMinutes must be between 1 and 43200.");
  }

  const rawOutputs = array(root.outputs, "outputs");
  if (rawOutputs.length !== 1)
    throw new Error("OCEANS-X vessel mapping requires exactly one output.");
  const output = record(rawOutputs[0], "outputs[0]");
  if (
    output.sourceId !== sourceId ||
    output.objectTypeId !== projection.objectTypeId ||
    output.primaryKeyColumnKey !== projection.primaryKeyColumnKey ||
    output.deploymentStatus !== "prepared_not_deployed"
  ) {
    throw new Error(
      `OCEANS-X ${projectionKind} mapping must target ${projection.objectTypeId}/${projection.primaryKeyColumnKey}.`,
    );
  }
  const outputs: PipelineMappingBlueprintOutput[] = [
    {
      sourceId,
      outputName: requiredString(output.outputName, "outputs[0].outputName"),
      objectTypeId: projection.objectTypeId,
      primaryKeyColumnKey: projection.primaryKeyColumnKey,
      deploymentStatus: "prepared_not_deployed",
    },
  ];
  const publishGuards = array(root.publishGuards, "publishGuards").map(
    (value, index) => requiredString(value, `publishGuards[${index}]`),
  );
  if (!publishGuards.length)
    throw new Error("OCEANS-X vessel mapping must declare publish guards.");

  const existing = options.existingSourceIds
    ? new Set(options.existingSourceIds)
    : null;
  const missingSourceIds =
    existing && !existing.has(sourceId) ? [sourceId] : [];
  return {
    projectId: options.projectId,
    pipelineId: options.pipelineId,
    name: requiredString(root.name, "name"),
    inputs: [{ sourceId }],
    outputs,
    targetObjectTypeId: projection.objectTypeId,
    primaryKeyColumnKey: projection.primaryKeyColumnKey,
    maxObservationAgeMinutes: maxObservationAgeMinutes!,
    missingSourceIds,
    canCreateDraft: missingSourceIds.length === 0,
    summary: {
      inputs: 1,
      outputs: 1,
      mappedMetrics:
        projectionKind === "vessel_type"
          ? 3
          : projectionKind === "particulars"
            ? 14
            : 12,
      commonMappings: 5,
      nullFields: 0,
    },
    warnings: [
      "Import creates an undeployed Pipeline draft; deployment remains an explicit UI operation.",
      sampleScope === "reference_catalog"
        ? "The output preserves the complete governed vessel-type reference catalog."
        : "The output is explicitly bounded to a single-vessel parameter sample and must not be represented as fleet coverage.",
      "Provider codes and source values are preserved without invented labels or units.",
      ...(missingSourceIds.length
        ? [`Missing project Sources: ${missingSourceIds.join(", ")}.`]
        : []),
    ],
  };
}

function parseMaritimeReference(
  root: JsonRecord,
  options: PipelineMappingBlueprintImportOptions,
): PipelineMappingBlueprintPreview {
  if (requiredString(root.dataClass, "dataClass") !== "licensed") {
    throw new Error(
      "Maritime reference mapping must preserve the licensed data boundary.",
    );
  }
  const freshness = record(root.freshnessPolicy, "freshnessPolicy");
  const maxObservationAgeMinutes = finiteNumber(freshness.maxSourceAgeMinutes);
  if (
    !maxObservationAgeMinutes ||
    maxObservationAgeMinutes < 1 ||
    maxObservationAgeMinutes > 129_600 ||
    freshness.timestampField !== "sourceUpdatedAt" ||
    freshness.onStale !== "block_production_publish"
  ) {
    throw new Error(
      "Maritime reference freshness must block publish using sourceUpdatedAt.",
    );
  }
  const rawInputs = array(root.inputs, "inputs");
  if (rawInputs.length !== 1)
    throw new Error(
      "Maritime reference mapping requires exactly one Source input.",
    );
  const rawInput = record(rawInputs[0], "inputs[0]");
  const sourceId = requiredString(rawInput.sourceId, "inputs[0].sourceId");
  const referenceKind = requiredString(
    rawInput.referenceKind,
    "inputs[0].referenceKind",
  );
  if (
    referenceKind !== "port" &&
    referenceKind !== "location" &&
    referenceKind !== "country"
  ) {
    throw new Error(`Unsupported maritime reference kind ${referenceKind}.`);
  }
  const fieldMappings = record(
    rawInput.fieldMappings,
    "inputs[0].fieldMappings",
  );
  const mappingKeys = [
    "id",
    "name",
    "sourceRecordUpdatedAt",
    ...(referenceKind === "country" ? ["nationality"] : []),
  ];
  if (Object.keys(fieldMappings).some((key) => !mappingKeys.includes(key))) {
    throw new Error(
      `Maritime ${referenceKind} mapping has unsupported fields.`,
    );
  }
  for (const key of mappingKeys)
    requiredString(fieldMappings[key], `inputs[0].fieldMappings.${key}`);

  const rawOutputs = array(root.outputs, "outputs");
  if (rawOutputs.length !== 1)
    throw new Error("Maritime reference mapping requires exactly one output.");
  const output = record(rawOutputs[0], "outputs[0]");
  const objectTypeId =
    referenceKind === "port"
      ? "Port"
      : referenceKind === "location"
        ? "MaritimeLocation"
        : "Country";
  const primaryKeyColumnKey =
    referenceKind === "port"
      ? "portId"
      : referenceKind === "location"
        ? "locationId"
        : "countryId";
  if (
    output.sourceId !== sourceId ||
    output.objectTypeId !== objectTypeId ||
    output.primaryKeyColumnKey !== primaryKeyColumnKey ||
    output.deploymentStatus !== "prepared_not_deployed"
  ) {
    throw new Error(
      `Maritime ${referenceKind} mapping must target ${objectTypeId}/${primaryKeyColumnKey}.`,
    );
  }
  const outputs: PipelineMappingBlueprintOutput[] = [
    {
      sourceId,
      outputName: requiredString(output.outputName, "outputs[0].outputName"),
      objectTypeId,
      primaryKeyColumnKey,
      deploymentStatus: "prepared_not_deployed",
    },
  ];
  const existing = options.existingSourceIds
    ? new Set(options.existingSourceIds)
    : null;
  const missingSourceIds =
    existing && !existing.has(sourceId) ? [sourceId] : [];
  return {
    projectId: options.projectId,
    pipelineId: options.pipelineId,
    name: requiredString(root.name, "name"),
    inputs: [{ sourceId, referenceKind }],
    outputs,
    targetObjectTypeId: objectTypeId,
    primaryKeyColumnKey,
    maxObservationAgeMinutes,
    missingSourceIds,
    canCreateDraft: missingSourceIds.length === 0,
    summary: {
      inputs: 1,
      outputs: 1,
      mappedMetrics: mappingKeys.length,
      commonMappings:
        referenceKind === "port" ? 11 : referenceKind === "country" ? 8 : 6,
      nullFields: 0,
    },
    warnings: [
      "Import creates an undeployed Pipeline draft from the complete governed OCEANS-X mirror.",
      "Freshness uses the mirror snapshot timestamp; the provider record timestamp remains provenance evidence.",
      ...(missingSourceIds.length
        ? [`Missing project Sources: ${missingSourceIds.join(", ")}.`]
        : []),
    ],
  };
}

function parseVesselArrivals(
  root: JsonRecord,
  options: PipelineMappingBlueprintImportOptions,
): PipelineMappingBlueprintPreview {
  if (requiredString(root.dataClass, "dataClass") !== "licensed") {
    throw new Error(
      "Vessel arrivals mapping must preserve the licensed data boundary.",
    );
  }
  const freshness = record(root.freshnessPolicy, "freshnessPolicy");
  const maxObservationAgeMinutes = finiteNumber(
    freshness.maxObservationAgeMinutes,
  );
  if (
    !maxObservationAgeMinutes ||
    maxObservationAgeMinutes < 1 ||
    maxObservationAgeMinutes > 43_200 ||
    freshness.timestampField !== "arrivedTime" ||
    freshness.onStale !== "block_production_publish"
  ) {
    throw new Error(
      "Vessel arrivals freshness must block publish using arrivedTime.",
    );
  }
  const projectionDefaults = record(
    root.projectionDefaults,
    "projectionDefaults",
  );
  requiredString(projectionDefaults.portId, "projectionDefaults.portId");
  const sourceTimeZoneOffset = requiredString(
    projectionDefaults.sourceTimeZoneOffset,
    "projectionDefaults.sourceTimeZoneOffset",
  );
  if (!/^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(sourceTimeZoneOffset)) {
    throw new Error(
      "projectionDefaults.sourceTimeZoneOffset must be an explicit UTC offset.",
    );
  }
  requiredString(projectionDefaults.status, "projectionDefaults.status");
  requiredString(
    projectionDefaults.readinessStatus,
    "projectionDefaults.readinessStatus",
  );
  const rawInputs = array(root.inputs, "inputs");
  if (rawInputs.length !== 1)
    throw new Error(
      "Vessel arrivals mapping requires exactly one Source input.",
    );
  const sourceId = requiredString(
    record(rawInputs[0], "inputs[0]").sourceId,
    "inputs[0].sourceId",
  );
  const outputs = array(root.outputs, "outputs").map((value, index) => {
    const output = record(value, `outputs[${index}]`);
    if (output.deploymentStatus !== "prepared_not_deployed") {
      throw new Error(
        `outputs[${index}] must remain prepared_not_deployed until UI deployment.`,
      );
    }
    return {
      sourceId: requiredString(output.sourceId, `outputs[${index}].sourceId`),
      outputName: requiredString(
        output.outputName,
        `outputs[${index}].outputName`,
      ),
      objectTypeId: requiredString(
        output.objectTypeId,
        `outputs[${index}].objectTypeId`,
      ),
      primaryKeyColumnKey: requiredString(
        output.primaryKeyColumnKey,
        `outputs[${index}].primaryKeyColumnKey`,
      ),
      deploymentStatus: "prepared_not_deployed" as const,
    };
  });
  if (
    outputs.length !== 2 ||
    outputs.some((output) => output.sourceId !== sourceId)
  ) {
    throw new Error(
      "Vessel arrivals mapping requires two outputs from the same Source.",
    );
  }
  const vessel = outputs.find((output) => output.objectTypeId === "Vessel");
  const portCall = outputs.find((output) => output.objectTypeId === "PortCall");
  if (
    !vessel ||
    vessel.primaryKeyColumnKey !== "vesselId" ||
    !portCall ||
    portCall.primaryKeyColumnKey !== "portCallId"
  ) {
    throw new Error(
      "Vessel arrivals mapping must target Vessel/vesselId and PortCall/portCallId.",
    );
  }
  const existing = options.existingSourceIds
    ? new Set(options.existingSourceIds)
    : null;
  const missingSourceIds =
    existing && !existing.has(sourceId) ? [sourceId] : [];
  return {
    projectId: options.projectId,
    pipelineId: options.pipelineId,
    name: requiredString(root.name, "name"),
    inputs: [{ sourceId }],
    outputs,
    targetObjectTypeId: "Vessel + PortCall",
    primaryKeyColumnKey: "vesselId + portCallId",
    maxObservationAgeMinutes,
    missingSourceIds,
    canCreateDraft: missingSourceIds.length === 0,
    summary: {
      inputs: 1,
      outputs: 2,
      mappedMetrics: 4,
      commonMappings: 8,
      nullFields: 0,
    },
    warnings: [
      "Import creates an undeployed Pipeline draft; Source sync and ontology publish remain explicit operations.",
      "The API key stays in the Source-scoped Platform Secret and is never copied into the Pipeline blueprint.",
      ...(missingSourceIds.length
        ? [`Missing project Sources: ${missingSourceIds.join(", ")}.`]
        : []),
    ],
  };
}
