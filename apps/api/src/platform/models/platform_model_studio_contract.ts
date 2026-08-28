import { createHash } from "node:crypto";
import type { ModelStudioModelRecord, ModelStudioModelVersionRecord } from "#shared";

export const MODEL_STUDIO_VERSION_CONTRACT_KIND = "model_studio_model_version_contract" as const;
export const MODEL_STUDIO_VERSION_CONTRACT_VERSION = "1.1.0" as const;

export interface ModelStudioVersionContractBasis {
  kind: typeof MODEL_STUDIO_VERSION_CONTRACT_KIND;
  version: typeof MODEL_STUDIO_VERSION_CONTRACT_VERSION;
  modelId: string;
  versionId: string;
  taskType: ModelStudioModelRecord["taskType"];
  framework: ModelStudioModelVersionRecord["framework"];
  artifactUri: string;
  artifactDigest: string | null;
  datasetEvidence: ModelStudioModelVersionRecord["datasetEvidence"] | null;
  adapter: ModelStudioModelVersionRecord["adapter"];
  inputSchema: ModelStudioModelVersionRecord["inputSchema"];
  outputSchema: ModelStudioModelVersionRecord["outputSchema"];
  trainingJobId: string | null;
}

export function modelStudioVersionContractBasis(
  model: Pick<ModelStudioModelRecord, "modelId" | "taskType">,
  version: ModelStudioModelVersionRecord
): ModelStudioVersionContractBasis {
  return {
    kind: MODEL_STUDIO_VERSION_CONTRACT_KIND,
    version: MODEL_STUDIO_VERSION_CONTRACT_VERSION,
    modelId: model.modelId,
    versionId: version.versionId,
    taskType: model.taskType,
    framework: version.framework,
    artifactUri: version.artifactUri,
    artifactDigest: version.artifactDigest ?? null,
    datasetEvidence: version.datasetEvidence
      ? {
          input: { ...version.datasetEvidence.input },
          ...(version.datasetEvidence.evaluation ? { evaluation: { ...version.datasetEvidence.evaluation } } : {})
        }
      : null,
    adapter: {
      kind: version.adapter.kind,
      entrypoint: version.adapter.entrypoint
    },
    inputSchema: version.inputSchema.map(normalizeSchemaField),
    outputSchema: version.outputSchema.map(normalizeSchemaField),
    trainingJobId: version.trainingJobId ?? null
  };
}

export function modelStudioVersionContractDigest(
  model: Pick<ModelStudioModelRecord, "modelId" | "taskType">,
  version: ModelStudioModelVersionRecord
): string {
  return createHash("sha256")
    .update(JSON.stringify(modelStudioVersionContractBasis(model, version)))
    .digest("hex");
}

export function withModelStudioVersionContract(
  model: Pick<ModelStudioModelRecord, "modelId" | "taskType">,
  version: ModelStudioModelVersionRecord
): ModelStudioModelVersionRecord {
  return {
    ...version,
    contractDigest: modelStudioVersionContractDigest(model, version)
  };
}

function normalizeSchemaField(field: ModelStudioModelVersionRecord["inputSchema"][number]) {
  return {
    id: field.id,
    label: field.label,
    type: field.type,
    required: field.required
  };
}
