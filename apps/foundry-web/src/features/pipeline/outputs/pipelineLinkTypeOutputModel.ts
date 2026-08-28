import type {
  PipelineLocalOutputRecord,
  PipelineOntologyLinkOutputDefinition
} from "#shared/pipeline";

export function pipelineObjectTypeOutputs(
  outputs: PipelineLocalOutputRecord[]
): PipelineLocalOutputRecord[] {
  return outputs.filter((output) => Boolean(output.ontologyOutput));
}

export function pipelineLinkBackingOutputs(
  outputs: PipelineLocalOutputRecord[],
  definition: Pick<PipelineOntologyLinkOutputDefinition, "fromOutputId" | "toOutputId">
): PipelineLocalOutputRecord[] {
  return outputs.filter((output) => output.id !== definition.fromOutputId && output.id !== definition.toOutputId);
}

function physicalType(value: string): string {
  const type = value.trim().toLowerCase();
  if (["string", "str", "text", "varchar"].includes(type)) return "string";
  if (["integer", "int", "long", "short", "byte"].includes(type)) return "integer";
  if (["double", "float", "decimal", "number"].includes(type)) return "number";
  if (["boolean", "bool"].includes(type)) return "boolean";
  if (["date", "timestamp", "datetime"].includes(type)) return "temporal";
  return type;
}

export function newPipelineLinkTypeOutput(
  outputs: PipelineLocalOutputRecord[]
): PipelineOntologyLinkOutputDefinition | null {
  const [fromOutput, toOutput] = pipelineObjectTypeOutputs(outputs);
  if (!fromOutput || !toOutput) return null;
  return {
    id: "",
    label: "",
    fromOutputId: fromOutput.id,
    toOutputId: toOutput.id,
    fromSide: { displayName: "", apiName: "" },
    toSide: { displayName: "", apiName: "" },
    joinMethod: "foreign_key",
    cardinality: "many_to_one",
    sourcePropertyColumnKey: "",
    targetPropertyColumnKey: toOutput.ontologyOutput?.primaryKeyColumnKey ?? "",
    unresolvedTargetPolicy: "reject"
  };
}

export function pipelineLinkTypeOutputIssues(
  definition: PipelineOntologyLinkOutputDefinition,
  outputs: PipelineLocalOutputRecord[]
): string[] {
  const issues: string[] = [];
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(definition.id.trim())) issues.push("id");
  if (!definition.label.trim()) issues.push("label");
  const fromOutput = outputs.find((output) => output.id === definition.fromOutputId && output.ontologyOutput);
  const toOutput = outputs.find((output) => output.id === definition.toOutputId && output.ontologyOutput);
  if (!fromOutput) issues.push("fromOutput");
  if (!toOutput) issues.push("toOutput");
  if (definition.fromOutputId === definition.toOutputId) issues.push("distinctEndpoints");
  if (!definition.fromSide.displayName.trim()) issues.push("fromDisplayName");
  if (!definition.toSide.displayName.trim()) issues.push("toDisplayName");
  if (!/^[a-z][A-Za-z0-9]{0,99}$/.test(definition.fromSide.apiName.trim())) issues.push("fromApiName");
  if (!/^[a-z][A-Za-z0-9]{0,99}$/.test(definition.toSide.apiName.trim())) issues.push("toApiName");
  if (definition.joinMethod === "foreign_key") {
    const sourceColumn = fromOutput?.preview.columns.find((column) => column.key === definition.sourcePropertyColumnKey);
    const targetColumn = toOutput?.preview.columns.find((column) => column.key === definition.targetPropertyColumnKey);
    if (!sourceColumn) issues.push("sourceProperty");
    if (!targetColumn || definition.targetPropertyColumnKey !== toOutput?.ontologyOutput?.primaryKeyColumnKey) {
      issues.push("targetProperty");
    }
    if (sourceColumn && targetColumn && physicalType(sourceColumn.type) !== physicalType(targetColumn.type)) {
      issues.push("propertyType");
    }
  } else {
    const backing = pipelineLinkBackingOutputs(outputs, definition).find((output) => output.id === definition.backingOutputId);
    if (!backing) issues.push("backingOutput");
    if (definition.cardinality !== "many_to_many") issues.push("cardinality");
    const fromColumn = backing?.preview.columns.find((column) => column.key === definition.fromColumnKey);
    const toColumn = backing?.preview.columns.find((column) => column.key === definition.toColumnKey);
    const fromProperty = fromOutput?.preview.columns.find((column) => column.key === definition.fromPropertyColumnKey);
    const toProperty = toOutput?.preview.columns.find((column) => column.key === definition.toPropertyColumnKey);
    if (!fromColumn || !definition.fromColumnKey.trim()) issues.push("fromColumn");
    if (!toColumn || !definition.toColumnKey.trim() || definition.fromColumnKey === definition.toColumnKey) issues.push("toColumn");
    if (!fromProperty || definition.fromPropertyColumnKey !== fromOutput?.ontologyOutput?.primaryKeyColumnKey) issues.push("fromProperty");
    if (!toProperty || definition.toPropertyColumnKey !== toOutput?.ontologyOutput?.primaryKeyColumnKey) issues.push("toProperty");
    if (fromColumn && fromProperty && physicalType(fromColumn.type) !== physicalType(fromProperty.type)) issues.push("fromPropertyType");
    if (toColumn && toProperty && physicalType(toColumn.type) !== physicalType(toProperty.type)) issues.push("toPropertyType");
  }
  return [...new Set(issues)];
}

export function pipelineLinkTypeOutputsAreValid(
  definitions: PipelineOntologyLinkOutputDefinition[],
  outputs: PipelineLocalOutputRecord[]
): boolean {
  const ids = new Set<string>();
  return definitions.every((definition) => {
    const id = definition.id.trim();
    if (ids.has(id)) return false;
    ids.add(id);
    return pipelineLinkTypeOutputIssues(definition, outputs).length === 0;
  });
}
