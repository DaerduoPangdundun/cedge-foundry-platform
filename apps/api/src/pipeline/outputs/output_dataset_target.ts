import type { PipelineDeploymentArtifact, PipelineProjectBinding } from "#shared/pipeline";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";

export const PIPELINE_OUTPUT_OWNERSHIP_CLAIM_METADATA_KEY = "pipelineOutputOwnershipClaim";

type TargetError = Error & { status?: number };

function targetError(message: string, status: number): TargetError {
  const error = new Error(message) as TargetError;
  error.status = status;
  return error;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export async function preparePipelineOutputDatasetTarget(input: {
  projects: PlatformProjectService;
  binding: PipelineProjectBinding;
  artifact: PipelineDeploymentArtifact;
  existing: PlatformProjectResourceRecord;
  actor: string;
  accessOptions: PlatformProjectAccessOptions;
  dataBranchName: string;
  ownershipKey: string;
  ownershipMetadataKey: string;
}): Promise<{
  artifact: PipelineDeploymentArtifact;
  claimRequested: boolean;
  metadata: Record<string, unknown>;
}> {
  const target = input.artifact.datasetTarget;
  if (!target) return {
    artifact: input.artifact,
    claimRequested: false,
    metadata: input.existing.metadata ?? {}
  };
  if (input.dataBranchName !== "main") {
    throw targetError("Overwriting an existing Dataset is only supported on the main data branch.", 422);
  }
  if (input.existing.resourceType !== "dataset" || input.existing.status !== "active") {
    throw targetError(`pipeline output target ${target.resourceId} must be an active Dataset`, 422);
  }
  if (!input.projects.authorizeResource) {
    throw targetError("pipeline output Dataset ownership transfer requires explicit resource authorization", 503);
  }
  await input.projects.authorizeResource(
    input.binding.projectId,
    target.resourceId,
    "update",
    { ...input.accessOptions, actor: input.actor }
  );

  const previousOwnershipKey = typeof input.existing.metadata?.[input.ownershipMetadataKey] === "string"
    ? input.existing.metadata[input.ownershipMetadataKey] as string
    : undefined;
  const storedClaim = record(input.existing.metadata?.[PIPELINE_OUTPUT_OWNERSHIP_CLAIM_METADATA_KEY]);
  const sameClaim = storedClaim?.claimId === target.claimId
    && storedClaim.resourceId === target.resourceId
    && storedClaim.ownershipKey === input.ownershipKey;

  if (target.status === "claimed") {
    if (previousOwnershipKey !== input.ownershipKey || !sameClaim) {
      throw targetError(`pipeline output Dataset ownership claim ${target.claimId} is no longer valid`, 409);
    }
  } else if (!sameClaim && input.existing.updatedAt !== target.expectedUpdatedAt) {
    throw targetError(`pipeline output target ${target.resourceId} changed after overwrite confirmation`, 409);
  }

  const claimedAt = typeof storedClaim?.claimedAt === "string"
    ? storedClaim.claimedAt
    : new Date().toISOString();
  const claimedArtifact: PipelineDeploymentArtifact = {
    ...input.artifact,
    datasetTarget: {
      ...target,
      status: "claimed",
      claimedAt,
      ...(previousOwnershipKey && previousOwnershipKey !== input.ownershipKey
        ? { previousOwnershipKey }
        : {})
    }
  };
  return {
    artifact: claimedArtifact,
    claimRequested: target.status === "requested" && !sameClaim,
    metadata: {
      ...(input.existing.metadata ?? {}),
      [PIPELINE_OUTPUT_OWNERSHIP_CLAIM_METADATA_KEY]: {
        claimId: target.claimId,
        resourceId: target.resourceId,
        ownershipKey: input.ownershipKey,
        requestedAt: target.requestedAt,
        expectedUpdatedAt: target.expectedUpdatedAt,
        claimedAt,
        claimedBy: input.actor,
        ...(previousOwnershipKey ? { previousOwnershipKey } : {})
      }
    }
  };
}
