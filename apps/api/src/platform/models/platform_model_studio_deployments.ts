import { randomUUID } from "node:crypto";
import type {
  ModelStudioDirectDeploymentRecord,
  ModelStudioModelRecord,
  ModelStudioModelVersionRecord,
  ModelStudioPublishedFunctionReference,
  ModelStudioSchemaField
} from "#shared";
import type {
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest,
  LogicStructFieldDefinition,
  LogicValueType
} from "#shared/logic";
import type {
  ModelStudioRuntimeClient
} from "./platform_model_studio_runtime_submission.js";
import { PlatformModelStudioError } from "./platform_model_studio_errors.js";

const API_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,127}$/;

export function startDirectModelDeployment(
  model: ModelStudioModelRecord,
  version: ModelStudioModelVersionRecord,
  actor: string,
  now: string
): ModelStudioDirectDeploymentRecord {
  if (model.status !== "published" || version.status !== "published") {
    throw new PlatformModelStudioError("direct deployment requires a published model version", 409);
  }
  if (!model.projectBinding) {
    throw new PlatformModelStudioError("direct deployment requires a project-bound model", 409);
  }
  if (!version.artifactUri || !/^[a-f0-9]{64}$/i.test(version.artifactDigest ?? "")) {
    throw new PlatformModelStudioError("direct deployment requires a digest-verified model artifact", 409);
  }
  if (!/^[a-f0-9]{64}$/i.test(version.contractDigest ?? "")) {
    throw new PlatformModelStudioError("direct deployment requires an immutable model API contract", 409);
  }
  const existing = model.deployments?.find((deployment) => deployment.branch === "main");
  const functionReference = existing?.function
    ? {
        ...existing.function,
        version: nextPatchVersion(existing.function.version),
        publishedAt: now,
        publishedBy: actor
      }
    : undefined;
  return {
    deploymentId: existing?.deploymentId ?? `direct-${portableId(model.modelId)}-main`,
    branch: "main",
    modelId: model.modelId,
    modelVersionId: version.versionId,
    modelContractDigest: version.contractDigest!,
    artifactUri: version.artifactUri,
    artifactDigest: version.artifactDigest!,
    status: "running",
    inputSchema: version.inputSchema.map((field) => ({ ...field })),
    outputSchema: version.outputSchema.map((field) => ({ ...field })),
    projectBinding: { ...model.projectBinding },
    createdAt: existing?.createdAt ?? now,
    createdBy: existing?.createdBy ?? actor,
    updatedAt: now,
    ...(functionReference ? { function: functionReference } : {})
  };
}

export function publishDirectDeploymentFunction(
  model: ModelStudioModelRecord,
  deployment: ModelStudioDirectDeploymentRecord,
  input: { functionName?: string; apiName?: string },
  actor: string,
  now: string
): ModelStudioDirectDeploymentRecord {
  if (deployment.status !== "running") {
    throw new PlatformModelStudioError("model Function publication requires a running direct deployment", 409);
  }
  if (deployment.function) return deployment;
  const functionName = input.functionName?.trim() || `${model.name} deployment`;
  const apiName = input.apiName?.trim() || portableApiName(functionName);
  if (!API_NAME_PATTERN.test(apiName)) {
    throw new PlatformModelStudioError("model Function API name must be a portable identifier", 400);
  }
  const stableId = portableId(`${deployment.projectBinding.projectId}-${model.modelId}`);
  const functionReference: ModelStudioPublishedFunctionReference = {
    functionId: `model-function.${stableId}`,
    rid: `ri.function.model.${stableId}`,
    apiName,
    version: "1.0.0",
    publishedAt: now,
    publishedBy: actor
  };
  return {
    ...deployment,
    updatedAt: now,
    function: functionReference
  };
}

export function directDeploymentFunctionDefinition(
  model: ModelStudioModelRecord,
  deployment: ModelStudioDirectDeploymentRecord
): LogicFunctionDefinition | undefined {
  const published = deployment.function;
  if (!published || deployment.status !== "running") return undefined;
  return {
    id: published.functionId,
    familyId: published.functionId,
    rid: published.rid,
    apiName: published.apiName,
    visibility: "visible",
    source: {
      kind: "generated",
      projectId: deployment.projectBinding.projectId,
      resourceId: deployment.deploymentId
    },
    title: { default: `${model.name} deployment` },
    description: {
      default: `Generated wrapper for ${model.name} ${deployment.modelVersionId}.`
    },
    version: published.version,
    status: "stable",
    inputs: [{
      id: "input_df",
      label: { default: "Input records" },
      type: "list",
      elementType: "object",
      structFields: deployment.inputSchema.map(logicStructField),
      required: true
    }],
    outputs: [{
      id: "output_df",
      label: { default: "Model output records" },
      type: "list",
      elementType: "object",
      structFields: deployment.outputSchema.map(logicStructField),
      required: true
    }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    publication: {
      ontologySpaceId: deployment.projectBinding.projectId,
      objectTypeIds: [],
      surfaces: ["api"]
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: [],
    tags: [
      "model-deployment-function",
      `model:${model.modelId}`,
      `deployment:${deployment.deploymentId}`,
      `contract:${deployment.modelContractDigest}`
    ],
    projectBinding: {
      projectId: deployment.projectBinding.projectId,
      resourceId: deployment.projectBinding.resourceId,
      resourceType: deployment.projectBinding.resourceType
    },
    updatedAt: deployment.updatedAt
  };
}

export async function runDirectDeploymentFunction(
  deployment: ModelStudioDirectDeploymentRecord,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  runtimeEndpoint: string | undefined,
  runtimeClient: ModelStudioRuntimeClient
): Promise<LogicFunctionRunRecord> {
  if (!runtimeEndpoint || !runtimeClient.infer) {
    throw new PlatformModelStudioError("model live-inference runtime is not attached", 503);
  }
  if (request.version && request.version !== definition.version) {
    throw new PlatformModelStudioError("requested model Function version is not deployed", 409);
  }
  const records = request.input.input_df;
  if (!Array.isArray(records) || !records.every(isRecord)) {
    throw new PlatformModelStudioError("model Function input_df must be a list of records", 400);
  }
  const startedAt = new Date().toISOString();
  const output = await runtimeClient.infer(runtimeEndpoint, {
    artifactUri: deployment.artifactUri,
    artifactDigest: deployment.artifactDigest,
    inputSchema: deployment.inputSchema,
    outputSchema: deployment.outputSchema,
    records
  });
  const completedAt = new Date().toISOString();
  return {
    runId: randomUUID(),
    functionId: definition.id,
    functionVersion: definition.version,
    projectId: deployment.projectBinding.projectId,
    resourceId: deployment.projectBinding.resourceId,
    status: "completed",
    mode: "read_only",
    actor: request.actor,
    startedAt,
    completedAt,
    input: request.input,
    outputs: { output_df: output },
    blocks: [],
    trace: [{
      id: `${definition.id}:model-inference`,
      kind: "model",
      label: `${deployment.modelId} inference`,
      status: "completed",
      startedAt,
      completedAt,
      durationMs: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
      inputPreview: { records: records.length },
      outputPreview: { records: output.length }
    }],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

function logicStructField(field: ModelStudioSchemaField): LogicStructFieldDefinition {
  return {
    id: field.id,
    name: field.label,
    type: logicType(field.type),
    required: field.required
  };
}

function logicType(type: ModelStudioSchemaField["type"]): LogicValueType {
  if (type === "integer") return "integer";
  if (type === "double") return "double";
  if (type === "boolean") return "boolean";
  if (type === "timestamp") return "timestamp";
  return "string";
}

function portableApiName(value: string): string {
  const result = value
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part, index) => index
      ? `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`
      : `${part.slice(0, 1).toLowerCase()}${part.slice(1)}`)
    .join("");
  return /^[A-Za-z]/.test(result) ? result.slice(0, 128) : `model${result}`.slice(0, 128);
}

function portableId(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return (normalized || "deployment").slice(0, 96);
}

function nextPatchVersion(version: string): string {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)$/);
  return match ? `${match[1]}.${match[2]}.${Number(match[3]) + 1}` : "1.0.0";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
