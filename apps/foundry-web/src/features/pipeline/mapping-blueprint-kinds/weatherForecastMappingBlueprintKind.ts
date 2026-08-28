import {
  array,
  finiteNumber,
  record,
  requiredString,
  unique,
  type PipelineMappingBlueprintImportOptions,
  type PipelineMappingBlueprintKindParser
} from "./mappingBlueprintKindContract";

const MODES = new Set(["array_items", "object", "array_map_entries"]);
const REQUIRED_TARGETS = ["forecastKind", "areaName", "validFrom", "issuedAt", "forecastText", "sourceUpdatedAt"];

export const parseWeatherForecastMappingBlueprint: PipelineMappingBlueprintKindParser = (root, options) => {
  if (requiredString(root.dataClass, "dataClass") !== "licensed") {
    throw new Error("Weather forecast mapping must retain licensed classification.");
  }
  const markings = array(root.requiredSourceMarkings, "requiredSourceMarkings")
    .map((value, index) => requiredString(value, `requiredSourceMarkings[${index}]`));
  unique(markings, "required Source marking");
  if (!markings.includes("licensed")) throw new Error("Weather forecast mapping must require the licensed Source marking.");

  const inputs = array(root.inputs, "inputs").map((value, inputIndex) => {
    const input = record(value, `inputs[${inputIndex}]`);
    const maxAgeMinutes = finiteNumber(input.maxAgeMinutes);
    if (!Number.isSafeInteger(maxAgeMinutes) || maxAgeMinutes! < 1 || maxAgeMinutes! > 1_440) {
      throw new Error(`inputs[${inputIndex}].maxAgeMinutes must be between 1 and 1440.`);
    }
    if (input.expectedRowCount !== undefined && input.allowedRowCounts !== undefined) {
      throw new Error(`inputs[${inputIndex}] must declare either expectedRowCount or allowedRowCounts.`);
    }
    const allowedRowCounts = input.allowedRowCounts === undefined
      ? [finiteNumber(input.expectedRowCount)]
      : array(input.allowedRowCounts, `inputs[${inputIndex}].allowedRowCounts`).map(finiteNumber);
    if (allowedRowCounts.some((rowCount) =>
      !Number.isSafeInteger(rowCount) || rowCount! < 1 || rowCount! > 10_000)
      || new Set(allowedRowCounts).size !== allowedRowCounts.length) {
      throw new Error(`inputs[${inputIndex}] has an invalid allowed row-count contract.`);
    }
    const jsonFields = array(input.jsonFields, `inputs[${inputIndex}].jsonFields`)
      .map((field, index) => requiredString(field, `inputs[${inputIndex}].jsonFields[${index}]`));
    if (!jsonFields.length) throw new Error(`inputs[${inputIndex}] must declare JSON fields.`);
    unique(jsonFields, "JSON field");
    const projections = array(input.projections, `inputs[${inputIndex}].projections`);
    if (!projections.length) throw new Error(`inputs[${inputIndex}] must declare projections.`);
    for (const [projectionIndex, value] of projections.entries()) {
      const projection = record(value, `inputs[${inputIndex}].projections[${projectionIndex}]`);
      if (!MODES.has(requiredString(projection.mode, "projection.mode"))) {
        throw new Error(`inputs[${inputIndex}] has an unsupported forecast projection mode.`);
      }
      const mappings = record(projection.mappings, "projection.mappings");
      const requiredTargets = array(projection.requiredTargets, "projection.requiredTargets")
        .map((target, index) => requiredString(target, `projection.requiredTargets[${index}]`));
      for (const target of REQUIRED_TARGETS) {
        if (!requiredTargets.includes(target) || !(target in mappings)) {
          throw new Error(`inputs[${inputIndex}] projection is missing required target ${target}.`);
        }
      }
    }
    return { sourceId: requiredString(input.sourceId, `inputs[${inputIndex}].sourceId`) };
  });
  if (!inputs.length) throw new Error("Weather forecast mapping must declare inputs.");
  unique(inputs.map((input) => input.sourceId), "input sourceId");

  const outputs = array(root.outputs, "outputs").map((value, index) => {
    const output = record(value, `outputs[${index}]`);
    if (output.deploymentStatus !== "prepared_not_deployed") {
      throw new Error(`outputs[${index}] must remain prepared_not_deployed.`);
    }
    if (output.ontologyOutput === undefined) {
      throw new Error(`outputs[${index}] must declare its ontologyOutput; inherited object-type fallbacks are not allowed.`);
    }
    const ontologyOutput = record(output.ontologyOutput, `outputs[${index}].ontologyOutput`);
    if (requiredString(ontologyOutput.primaryKeyColumnKey, `outputs[${index}].ontologyOutput.primaryKeyColumnKey`) !== "weatherForecastId") {
      throw new Error(`outputs[${index}] must use weatherForecastId as its primary key.`);
    }
    return {
      sourceId: requiredString(output.sourceId, `outputs[${index}].sourceId`),
      outputName: requiredString(output.outputName, `outputs[${index}].outputName`),
      objectTypeId: requiredString(ontologyOutput.objectTypeId, `outputs[${index}].ontologyOutput.objectTypeId`),
      deploymentStatus: "prepared_not_deployed" as const
    };
  });
  unique(outputs.map((output) => output.sourceId), "output sourceId");
  unique(outputs.map((output) => output.outputName), "output name");
  const inputIds = new Set(inputs.map((input) => input.sourceId));
  if (inputs.length !== outputs.length || outputs.some((output) => !inputIds.has(output.sourceId))) {
    throw new Error("Weather forecast mapping must declare exactly one output per Source.");
  }

  const targetObjectTypeIds = [...new Set(outputs.map((output) => output.objectTypeId))];
  const existing = options.existingSourceIds ? new Set(options.existingSourceIds) : null;
  const missingSourceIds = existing ? inputs.map((input) => input.sourceId).filter((sourceId) => !existing.has(sourceId)) : [];
  return {
    projectId: options.projectId,
    pipelineId: options.pipelineId,
    name: requiredString(root.name, "name"),
    inputs,
    outputs,
    targetObjectTypeId: targetObjectTypeIds.join(" + "),
    primaryKeyColumnKey: "weatherForecastId",
    maxObservationAgeMinutes: Math.max(...array(root.inputs, "inputs").map((value) =>
      finiteNumber(record(value, "input").maxAgeMinutes) ?? 0)),
    missingSourceIds,
    canCreateDraft: missingSourceIds.length === 0,
    summary: {
      inputs: inputs.length,
      outputs: outputs.length,
      mappedMetrics: array(root.inputs, "inputs").reduce<number>((sum, value) =>
        sum + array(record(value, "input").projections, "input.projections").length, 0),
      commonMappings: 6,
      nullFields: 2
    },
    warnings: [
      "Import creates a dirty, undeployed forecast Pipeline draft; it does not publish Ontology changes.",
      "Nested provider JSON is parsed losslessly and invalid or truncated JSON blocks materialization.",
      "Wind-speed units and absent validity boundaries remain null unless supplied by the provider.",
      ...(missingSourceIds.length ? [`Missing project Sources: ${missingSourceIds.join(", ")}.`] : [])
    ]
  };
};
