import { MARITIME_MAPPING_BLUEPRINT_KIND_PARSERS } from "../mapping-blueprint-kinds/maritimeMappingBlueprintKinds";
import { parseWeatherForecastMappingBlueprint } from "../mapping-blueprint-kinds/weatherForecastMappingBlueprintKind";
import {
  array,
  finiteNumber as number,
  record,
  requiredString,
  unique,
  type JsonRecord,
  type PipelineMappingBlueprintImportOptions,
  type PipelineMappingBlueprintKindParser,
  type PipelineMappingBlueprintOutput,
  type PipelineMappingBlueprintPreview
} from "../mapping-blueprint-kinds/mappingBlueprintKindContract";

export type {
  PipelineMappingBlueprintInput,
  PipelineMappingBlueprintOutput,
  PipelineMappingBlueprintPreview
} from "../mapping-blueprint-kinds/mappingBlueprintKindContract";

const MAX_BLUEPRINT_BYTES = 2 * 1024 * 1024;
const ALLOWED_METRICS = new Set([
  "windSpeedKnots",
  "windDirectionDegrees",
  "rainfallMm",
  "airTemperatureCelsius"
]);

const PIPELINE_MAPPING_BLUEPRINT_KIND_REGISTRY = new Map<string, PipelineMappingBlueprintKindParser>([
  ["station_observation", parseStationObservation],
  ["monthly_port_statistic", parseMonthlyPortStatistic],
  ["weather_forecast", parseWeatherForecastMappingBlueprint],
  ...MARITIME_MAPPING_BLUEPRINT_KIND_PARSERS
]);

export function parsePipelineMappingBlueprintImport(
  text: string,
  options: PipelineMappingBlueprintImportOptions
): PipelineMappingBlueprintPreview {
  if (new TextEncoder().encode(text).byteLength > MAX_BLUEPRINT_BYTES) {
    throw new Error("Pipeline mapping blueprint exceeds the 2 MiB limit.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Pipeline mapping blueprint must be valid JSON.");
  }
  const root = record(parsed, "Pipeline mapping blueprint");
  if (number(root.schemaVersion) !== 1) throw new Error("Pipeline mapping blueprint schemaVersion must be 1.");
  const mappingKind = requiredString(root.mappingKind, "mappingKind");
  const projectId = requiredString(root.projectId, "projectId");
  const pipelineId = requiredString(root.pipelineId, "pipelineId");
  if (projectId !== options.projectId) throw new Error(`Pipeline mapping blueprint belongs to project ${projectId}.`);
  if (pipelineId !== options.pipelineId) throw new Error(`Pipeline mapping blueprint belongs to pipeline ${pipelineId}.`);
  if ("union" in root) throw new Error("Pipeline mapping blueprint union plans are not supported by this import contract.");
  const parser = PIPELINE_MAPPING_BLUEPRINT_KIND_REGISTRY.get(mappingKind);
  if (!parser) throw new Error("Pipeline mapping blueprint mappingKind is not supported.");
  return parser(root, { projectId, pipelineId, existingSourceIds: options.existingSourceIds });
}

function parseStationObservation(
  root: JsonRecord,
  options: PipelineMappingBlueprintImportOptions
): PipelineMappingBlueprintPreview {
  const { projectId, pipelineId } = options;
  const dataClass = requiredString(root.dataClass, "dataClass");
  if (!["public", "licensed"].includes(dataClass)) {
    throw new Error("Pipeline mapping blueprint dataClass must be public or licensed.");
  }
  const requiredSourceMarkings = root.requiredSourceMarkings === undefined
    ? []
    : array(root.requiredSourceMarkings, "requiredSourceMarkings")
      .map((value, index) => requiredString(value, `requiredSourceMarkings[${index}]`));
  unique(requiredSourceMarkings, "required Source marking");
  if (dataClass === "licensed" && !requiredSourceMarkings.includes("licensed")) {
    throw new Error("Licensed station observations must require the licensed Source marking.");
  }

  const freshness = record(root.freshnessPolicy, "freshnessPolicy");
  const maxObservationAgeMinutes = number(freshness.maxObservationAgeMinutes);
  if (!maxObservationAgeMinutes || maxObservationAgeMinutes < 1 || maxObservationAgeMinutes > 43_200) {
    throw new Error("freshnessPolicy.maxObservationAgeMinutes must be between 1 and 43200.");
  }
  if (requiredString(freshness.timestampField, "freshnessPolicy.timestampField") !== "observedAt"
    || requiredString(freshness.onStale, "freshnessPolicy.onStale") !== "block_production_publish") {
    throw new Error("Pipeline mapping blueprint must block production publish using observedAt freshness.");
  }

  const inputs = array(root.inputs, "inputs").map((value, index) => {
    const input = record(value, `inputs[${index}]`);
    const metric = requiredString(input.metric, `inputs[${index}].metric`);
    if (!ALLOWED_METRICS.has(metric)) throw new Error(`inputs[${index}] has unsupported metric ${metric}.`);
    return {
      sourceId: requiredString(input.sourceId, `inputs[${index}].sourceId`),
      metric,
      expectedReadingType: requiredString(input.expectedReadingType, `inputs[${index}].expectedReadingType`),
      expectedUnit: requiredString(input.expectedUnit, `inputs[${index}].expectedUnit`)
    };
  });
  if (!inputs.length) throw new Error("Pipeline mapping blueprint must declare at least one input.");
  unique(inputs.map((input) => input.sourceId), "input sourceId");
  unique(inputs.map((input) => input.metric), "input metric");

  const normalization = record(root.normalization, "normalization");
  if (normalization.doNotJoinOnTimestamp !== true) {
    throw new Error("normalization.doNotJoinOnTimestamp must be true.");
  }
  const commonMappings = record(normalization.commonMappings, "normalization.commonMappings");
  for (const field of ["weatherObservationId", "areaName", "observationType", "validFrom", "dataClass", "sourceId", "sourceUpdatedAt"]) {
    if (!(field in commonMappings)) throw new Error(`normalization.commonMappings is missing ${field}.`);
  }
  const metricMappings = record(normalization.metricMappings, "normalization.metricMappings");
  for (const input of inputs) {
    const mapping = record(metricMappings[input.sourceId], `normalization.metricMappings.${input.sourceId}`);
    if (mapping[input.metric] !== "value") {
      throw new Error(`${input.sourceId} must map value to ${input.metric}.`);
    }
  }
  const nullFields = array(normalization.nullFields, "normalization.nullFields").map((value, index) =>
    requiredString(value, `normalization.nullFields[${index}]`));
  unique(nullFields, "null field");

  const outputContract = record(root.outputContract, "outputContract");
  const primaryKeyColumnKey = "weatherObservationId";
  const governance = record(outputContract.governance, "outputContract.governance");
  const outputFreshness = record(governance.freshness, "outputContract.governance.freshness");
  if (governance.dataClass !== dataClass || governance.requiredForDeploy !== true
    || outputFreshness.timestampColumnKey !== "validFrom"
    || number(outputFreshness.maxAgeMinutes) !== maxObservationAgeMinutes) {
    throw new Error("Output governance must require public non-empty rows with matching validFrom freshness.");
  }

  const outputs = array(root.outputs, "outputs").map((value, index) => {
    const output = record(value, `outputs[${index}]`);
    const deploymentStatus = requiredString(output.deploymentStatus, `outputs[${index}].deploymentStatus`);
    if (deploymentStatus !== "prepared_not_deployed") {
      throw new Error(`outputs[${index}] must remain prepared_not_deployed until UI deployment.`);
    }
    if (output.ontologyOutput === undefined) {
      throw new Error(`outputs[${index}] must declare its ontologyOutput; inherited object-type fallbacks are not allowed.`);
    }
    const outputOntology = record(output.ontologyOutput, `outputs[${index}].ontologyOutput`);
    if (requiredString(outputOntology.primaryKeyColumnKey, `outputs[${index}].ontologyOutput.primaryKeyColumnKey`) !== "weatherObservationId") {
      throw new Error(`outputs[${index}] must use weatherObservationId as its primary key.`);
    }
    return {
      sourceId: requiredString(output.sourceId, `outputs[${index}].sourceId`),
      outputName: requiredString(output.outputName, `outputs[${index}].outputName`),
      objectTypeId: requiredString(outputOntology.objectTypeId, `outputs[${index}].ontologyOutput.objectTypeId`),
      deploymentStatus: "prepared_not_deployed" as const
    };
  });
  unique(outputs.map((output) => output.sourceId), "output sourceId");
  unique(outputs.map((output) => output.outputName), "output name");
  const inputIds = new Set(inputs.map((input) => input.sourceId));
  const outputIds = new Set(outputs.map((output) => output.sourceId));
  if (inputs.length !== outputs.length || inputs.some((input) => !outputIds.has(input.sourceId))
    || outputs.some((output) => !inputIds.has(output.sourceId))) {
    throw new Error("Pipeline mapping blueprint must declare exactly one output for every input source.");
  }

  const existingSourceIds = options.existingSourceIds ? new Set(options.existingSourceIds) : null;
  const missingSourceIds = existingSourceIds
    ? inputs.map((input) => input.sourceId).filter((sourceId) => !existingSourceIds.has(sourceId))
    : [];
  const targetObjectTypeIds = [...new Set(outputs.map((output) => output.objectTypeId))];
  return {
    projectId,
    pipelineId,
    name: requiredString(root.name, "name"),
    inputs,
    outputs,
    targetObjectTypeId: targetObjectTypeIds.join(" + "),
    primaryKeyColumnKey,
    maxObservationAgeMinutes,
    missingSourceIds,
    canCreateDraft: missingSourceIds.length === 0,
    summary: {
      inputs: inputs.length,
      outputs: outputs.length,
      mappedMetrics: inputs.length,
      commonMappings: Object.keys(commonMappings).length,
      nullFields: nullFields.length
    },
    warnings: [
      "Import creates a dirty, undeployed Pipeline draft; it does not run Source syncs or publish ontology changes.",
      "Each output remains independently timestamped; no cross-source timestamp join is performed.",
      ...(requiredSourceMarkings.length
        ? [`Materialization requires Source security markings: ${requiredSourceMarkings.join(", ")}.`]
        : []),
      ...(missingSourceIds.length ? [`Missing project Sources: ${missingSourceIds.join(", ")}.`] : [])
    ]
  };
}

function parseMonthlyPortStatistic(
  root: JsonRecord,
  options: { projectId: string; pipelineId: string; existingSourceIds?: Iterable<string> }
): PipelineMappingBlueprintPreview {
  if (requiredString(root.dataClass, "dataClass") !== "public") {
    throw new Error("Pipeline mapping blueprint dataClass must be public for these official open-data feeds.");
  }
  const freshness = record(root.freshnessPolicy, "freshnessPolicy");
  const maxObservationAgeMinutes = number(freshness.maxSourceAgeMinutes);
  if (!maxObservationAgeMinutes || maxObservationAgeMinutes < 1 || maxObservationAgeMinutes > 129_600
    || freshness.timestampField !== "sourceUpdatedAt" || freshness.onStale !== "block_production_publish") {
    throw new Error("Monthly port statistic freshness must block publish using sourceUpdatedAt within 129600 minutes.");
  }
  const inputs = array(root.inputs, "inputs").map((value, index) => {
    const input = record(value, `inputs[${index}]`);
    const mappings = record(input.valueMappings, `inputs[${index}].valueMappings`);
    if (!Object.keys(mappings).length) throw new Error(`inputs[${index}].valueMappings must not be empty.`);
    for (const [target, source] of Object.entries(mappings)) {
      if (!["numberOfVessels", "grossTonnage", "containerThroughput", "bunkerSales"].includes(target)
        || typeof source !== "string" || !source.trim()) {
        throw new Error(`inputs[${index}] has an unsupported value mapping.`);
      }
    }
    return { sourceId: requiredString(input.sourceId, `inputs[${index}].sourceId`) };
  });
  if (!inputs.length) throw new Error("Pipeline mapping blueprint must declare at least one input.");
  unique(inputs.map((input) => input.sourceId), "input sourceId");
  const outputs = array(root.outputs, "outputs").map((value, index) => {
    const output = record(value, `outputs[${index}]`);
    if (output.deploymentStatus !== "prepared_not_deployed") {
      throw new Error(`outputs[${index}] must remain prepared_not_deployed until UI deployment.`);
    }
    return {
      sourceId: requiredString(output.sourceId, `outputs[${index}].sourceId`),
      outputName: requiredString(output.outputName, `outputs[${index}].outputName`),
      deploymentStatus: "prepared_not_deployed" as const
    };
  });
  unique(outputs.map((output) => output.sourceId), "output sourceId");
  unique(outputs.map((output) => output.outputName), "output name");
  const inputIds = new Set(inputs.map((input) => input.sourceId));
  if (inputs.length !== outputs.length || outputs.some((output) => !inputIds.has(output.sourceId))) {
    throw new Error("Pipeline mapping blueprint must declare exactly one output for every input source.");
  }
  const ontologyOutput = record(record(root.outputContract, "outputContract").ontologyOutput, "outputContract.ontologyOutput");
  if (ontologyOutput.objectTypeId !== "PortTrafficStatistic" || ontologyOutput.primaryKeyColumnKey !== "statisticId") {
    throw new Error("Monthly port statistic mapping must target PortTrafficStatistic using statisticId.");
  }
  const existing = options.existingSourceIds ? new Set(options.existingSourceIds) : null;
  const missingSourceIds = existing ? inputs.map((input) => input.sourceId).filter((id) => !existing.has(id)) : [];
  return {
    projectId: options.projectId,
    pipelineId: options.pipelineId,
    name: requiredString(root.name, "name"),
    inputs,
    outputs,
    targetObjectTypeId: "PortTrafficStatistic",
    primaryKeyColumnKey: "statisticId",
    maxObservationAgeMinutes,
    missingSourceIds,
    canCreateDraft: missingSourceIds.length === 0,
    summary: { inputs: inputs.length, outputs: outputs.length, mappedMetrics: inputs.length, commonMappings: 12, nullFields: 0 },
    warnings: [
      "Import creates an undeployed Pipeline draft from governed monthly snapshots; it does not publish ontology changes.",
      "Source numeric values are preserved without unit conversion or synthetic fallback.",
      ...(missingSourceIds.length ? [`Missing project Sources: ${missingSourceIds.join(", ")}.`] : [])
    ]
  };
}
