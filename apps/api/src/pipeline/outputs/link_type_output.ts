import { createHash } from "node:crypto";
import type {
  PipelineDeploymentArtifact,
  PipelineLocalOutputRecord,
  PipelineOntologyLinkOutputDefinition,
  PipelineProjectBinding
} from "#shared/pipeline";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";

type LinkOutputError = Error & { status?: number };

export interface PipelineLinkContract {
  contractDigest: string;
  fromObjectTypeId: string;
  linkTypeId: string;
  payload: Record<string, unknown>;
  toObjectTypeId: string;
}

function linkOutputError(message: string, status = 422): LinkOutputError {
  const error = new Error(message) as LinkOutputError;
  error.status = status;
  return error;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function requiredId(value: string, subject: string): string {
  const id = value.trim();
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(id)) {
    throw linkOutputError(`${subject} requires an explicit valid ID`);
  }
  return id;
}

function requiredApiName(value: string, subject: string): string {
  const apiName = value.trim();
  if (!/^[a-z][A-Za-z0-9]{0,99}$/.test(apiName)) {
    throw linkOutputError(`${subject} API name must begin with a lowercase letter and contain only alphanumeric characters`);
  }
  return apiName;
}

function requiredLabel(value: string, subject: string): string {
  const label = value.trim();
  if (!label) throw linkOutputError(`${subject} requires a display name`);
  return label;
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

function outputById(
  outputs: PipelineLocalOutputRecord[],
  outputId: string,
  linkTypeId: string,
  side: "from" | "to"
): PipelineLocalOutputRecord {
  const output = outputs.find((candidate) => candidate.id === outputId);
  if (!output?.ontologyOutput) {
    throw linkOutputError(`pipeline Link type output ${linkTypeId} ${side} endpoint must reference an Object type output in the same pipeline`);
  }
  return output;
}

function artifactByOutputId(
  artifacts: PipelineDeploymentArtifact[],
  outputId: string,
  linkTypeId: string
): PipelineDeploymentArtifact {
  const artifact = artifacts.find((candidate) => candidate.targetId === outputId);
  if (!artifact || (artifact.nodeKind !== "output" && artifact.nodeKind !== "localOutput")) {
    throw linkOutputError(`pipeline Link type output ${linkTypeId} backing Dataset must reference an output in the same pipeline`);
  }
  if (!artifact.datasetResourceId) {
    throw linkOutputError(`pipeline Link type output ${linkTypeId} backing Dataset has no governed Dataset resource`);
  }
  return artifact;
}

export function pipelineLinkTypeContract(
  binding: PipelineProjectBinding,
  definition: PipelineOntologyLinkOutputDefinition,
  outputs: PipelineLocalOutputRecord[],
  artifacts: PipelineDeploymentArtifact[] = []
): PipelineLinkContract {
  const linkTypeId = requiredId(definition.id, "pipeline Link type output");
  if (definition.fromOutputId === definition.toOutputId) {
    throw linkOutputError(`pipeline Link type output ${linkTypeId} endpoints must be distinct outputs`);
  }
  const fromOutput = outputById(outputs, definition.fromOutputId, linkTypeId, "from");
  const toOutput = outputById(outputs, definition.toOutputId, linkTypeId, "to");
  const fromObjectTypeId = requiredId(fromOutput.ontologyOutput!.objectTypeId ?? "", `pipeline Link type output ${linkTypeId} from endpoint`);
  const toObjectTypeId = requiredId(toOutput.ontologyOutput!.objectTypeId ?? "", `pipeline Link type output ${linkTypeId} to endpoint`);
  let relationshipPayload: Record<string, unknown>;
  if (definition.joinMethod === "foreign_key") {
    if (definition.cardinality !== "one_to_one" && definition.cardinality !== "many_to_one") {
      throw linkOutputError(`pipeline Link type output ${linkTypeId} foreign-key relationship requires one-to-one or many-to-one cardinality`);
    }
    const sourceProperty = definition.sourcePropertyColumnKey.trim();
    const targetProperty = definition.targetPropertyColumnKey.trim();
    const targetPrimaryKey = toOutput.ontologyOutput!.primaryKeyColumnKey?.trim() ?? "";
    if (targetProperty !== targetPrimaryKey) {
      throw linkOutputError(`pipeline Link type output ${linkTypeId} target property must be the target Object type primary key ${targetPrimaryKey}`);
    }
    const sourceColumn = fromOutput.preview.columns.find((column) => column.key === sourceProperty);
    const targetColumn = toOutput.preview.columns.find((column) => column.key === targetProperty);
    if (!sourceColumn) throw linkOutputError(`pipeline Link type output ${linkTypeId} source property ${sourceProperty} is not in the from output schema`);
    if (!targetColumn) throw linkOutputError(`pipeline Link type output ${linkTypeId} target property ${targetProperty} is not in the to output schema`);
    if (physicalType(sourceColumn.type) !== physicalType(targetColumn.type)) {
      throw linkOutputError(`pipeline Link type output ${linkTypeId} foreign-key property types must match`);
    }
    const targetIndex = toOutput.preview.columns.findIndex((column) => column.key === targetProperty);
    const targetKeys = new Set(toOutput.preview.rows.map((row) => (row[targetIndex] ?? "").trim()).filter(Boolean));
    if ((definition.unresolvedTargetPolicy ?? "reject") === "reject") {
      const sourceIndex = fromOutput.preview.columns.findIndex((column) => column.key === sourceProperty);
      const unresolved = fromOutput.preview.rows
        .map((row) => (row[sourceIndex] ?? "").trim())
        .find((value) => value && !targetKeys.has(value));
      if (unresolved) throw linkOutputError(`pipeline Link type output ${linkTypeId} contains unresolved target key ${unresolved}`);
    }
    relationshipPayload = {
      joinMethod: "foreign_key",
      cardinality: definition.cardinality,
      sourceProperty,
      targetProperty,
      unresolvedTargetPolicy: definition.unresolvedTargetPolicy ?? "reject",
      dataSources: []
    };
  } else {
    if (definition.cardinality !== "many_to_many") {
      throw linkOutputError(`pipeline Link type output ${linkTypeId} Dataset join requires many-to-many cardinality`);
    }
    if (definition.backingOutputId === definition.fromOutputId || definition.backingOutputId === definition.toOutputId) {
      throw linkOutputError(`pipeline Link type output ${linkTypeId} backing Dataset must be distinct from both endpoint outputs`);
    }
    const backing = artifactByOutputId(artifacts, definition.backingOutputId, linkTypeId);
    const fromProperty = definition.fromPropertyColumnKey.trim();
    const toProperty = definition.toPropertyColumnKey.trim();
    const fromPrimaryKey = fromOutput.ontologyOutput!.primaryKeyColumnKey?.trim() ?? "";
    const toPrimaryKey = toOutput.ontologyOutput!.primaryKeyColumnKey?.trim() ?? "";
    if (fromProperty !== fromPrimaryKey || toProperty !== toPrimaryKey) {
      throw linkOutputError(`pipeline Link type output ${linkTypeId} Dataset join properties must map to both endpoint Object type primary keys`);
    }
    const fromColumnKey = definition.fromColumnKey.trim();
    const toColumnKey = definition.toColumnKey.trim();
    if (!fromColumnKey || !toColumnKey || fromColumnKey === toColumnKey) {
      throw linkOutputError(`pipeline Link type output ${linkTypeId} Dataset join requires two distinct mapping columns`);
    }
    const fromJoinColumn = backing.columns.find((column) => column.key === fromColumnKey);
    const toJoinColumn = backing.columns.find((column) => column.key === toColumnKey);
    const fromKeyColumn = fromOutput.preview.columns.find((column) => column.key === fromProperty);
    const toKeyColumn = toOutput.preview.columns.find((column) => column.key === toProperty);
    if (!fromJoinColumn || !toJoinColumn) {
      throw linkOutputError(`pipeline Link type output ${linkTypeId} Dataset join mapping columns are not in the backing Dataset schema`);
    }
    if (!fromKeyColumn || !toKeyColumn
      || physicalType(fromJoinColumn.type) !== physicalType(fromKeyColumn.type)
      || physicalType(toJoinColumn.type) !== physicalType(toKeyColumn.type)) {
      throw linkOutputError(`pipeline Link type output ${linkTypeId} Dataset join mapping column types must match endpoint primary keys`);
    }
    const keys = (output: PipelineLocalOutputRecord, key: string) => {
      const index = output.preview.columns.findIndex((column) => column.key === key);
      return new Set(output.preview.rows.map((row) => (row[index] ?? "").trim()).filter(Boolean));
    };
    const fromKeys = keys(fromOutput, fromProperty);
    const toKeys = keys(toOutput, toProperty);
    const fromIndex = backing.columns.findIndex((column) => column.key === fromColumnKey);
    const toIndex = backing.columns.findIndex((column) => column.key === toColumnKey);
    const unresolved = backing.rows.find((row) => {
      const fromKey = (row[fromIndex] ?? "").trim();
      const toKey = (row[toIndex] ?? "").trim();
      return !fromKey || !toKey || !fromKeys.has(fromKey) || !toKeys.has(toKey);
    });
    if (unresolved) {
      throw linkOutputError(`pipeline Link type output ${linkTypeId} backing Dataset contains blank or unresolved endpoint keys`);
    }
    const dataSourceId = `dataset:${binding.projectId}:${backing.datasetResourceId}`;
    relationshipPayload = {
      joinMethod: "dataset",
      cardinality: "many_to_many",
      dataSources: [dataSourceId],
      datasetJoin: { dataSourceId, fromColumn: fromColumnKey, toColumn: toColumnKey, fromProperty, toProperty }
    };
  }
  const label = definition.label.trim();
  if (!label) throw linkOutputError(`pipeline Link type output ${linkTypeId} requires a label`);
  const payload = {
    id: linkTypeId,
    label,
    description: `Link type managed by Pipeline Builder ${binding.resourceId}.`,
    from: fromObjectTypeId,
    to: toObjectTypeId,
    fromSide: {
      objectTypeId: fromObjectTypeId,
      displayName: requiredLabel(definition.fromSide.displayName, `pipeline Link type output ${linkTypeId} from side`),
      ...(definition.fromSide.pluralDisplayName?.trim()
        ? { pluralDisplayName: definition.fromSide.pluralDisplayName.trim() }
        : {}),
      apiName: requiredApiName(definition.fromSide.apiName, `pipeline Link type output ${linkTypeId} from side`),
      visibility: "normal"
    },
    toSide: {
      objectTypeId: toObjectTypeId,
      displayName: requiredLabel(definition.toSide.displayName, `pipeline Link type output ${linkTypeId} to side`),
      ...(definition.toSide.pluralDisplayName?.trim()
        ? { pluralDisplayName: definition.toSide.pluralDisplayName.trim() }
        : {}),
      apiName: requiredApiName(definition.toSide.apiName, `pipeline Link type output ${linkTypeId} to side`),
      visibility: "normal"
    },
    ...relationshipPayload,
    resolverTools: [],
    implemented: true,
    // Foundry Config normalizes newly published Link Types to experimental.
    // Emit that default explicitly so a subsequent declarative Pipeline deploy
    // does not look like an attempt to remove the active development status.
    developmentStatus: "experimental",
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    resourceType: binding.resourceType
  };
  const contractDigest = createHash("sha256").update(canonical(payload)).digest("hex");
  return { contractDigest, fromObjectTypeId, linkTypeId, payload, toObjectTypeId };
}

export function validatePipelineLinkTypeOutputs(
  binding: PipelineProjectBinding,
  definitions: PipelineOntologyLinkOutputDefinition[],
  outputs: PipelineLocalOutputRecord[],
  branchName: string,
  foundryConfig?: PlatformFoundryConfigService,
  artifacts: PipelineDeploymentArtifact[] = []
): void {
  if (definitions.length && branchName === "main" && !foundryConfig) {
    throw linkOutputError("pipeline Link type outputs require Foundry Config", 503);
  }
  const ids = new Set<string>();
  for (const definition of definitions) {
    const contract = pipelineLinkTypeContract(binding, definition, outputs, artifacts);
    if (ids.has(contract.linkTypeId)) throw linkOutputError(`pipeline deploy contains duplicate Link type output ${contract.linkTypeId}`);
    ids.add(contract.linkTypeId);
  }
}
