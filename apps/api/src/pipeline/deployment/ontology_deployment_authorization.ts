import type {
  PipelineDeploymentScope,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { PlatformPipelineOntologyAuthorization } from "../../core/runtime/platform_runtime_services.js";

export class PipelineOntologyAuthorizationError extends Error {
  readonly status = 403;
}

export function pipelineDeploymentRequiresOntologyPublication(
  workspace: PipelineWorkspaceState,
  scope: PipelineDeploymentScope | undefined,
  branchName: string
): boolean {
  if (branchName !== "main") return false;
  const selectedOutputIds = scope?.mode === "selectedOutputs" ? new Set(scope.outputIds) : undefined;
  const objectTypeOutput = workspace.localOutputs.some((output) =>
    Boolean(output.ontologyOutput) && (!selectedOutputIds || selectedOutputIds.has(output.id))
  );
  if (objectTypeOutput) return true;
  return (workspace.ontologyLinkOutputs ?? []).some((link) =>
    !selectedOutputIds
    || (
      selectedOutputIds.has(link.fromOutputId)
      && selectedOutputIds.has(link.toOutputId)
      && (link.joinMethod !== "dataset" || selectedOutputIds.has(link.backingOutputId))
    )
  );
}

export function requirePipelineOntologyAuthorization(
  deployedBy: unknown,
  authorization: PlatformPipelineOntologyAuthorization | undefined
): void {
  const actor = typeof deployedBy === "string" ? deployedBy.trim() : "";
  if (
    !actor
    || !authorization
    || authorization.principalId !== actor
    || (authorization.source !== "verified_session" && authorization.source !== "api_key")
    || !authorization.capabilities.edit
    || !authorization.capabilities.review
    || !authorization.capabilities.publish
  ) {
    throw new PipelineOntologyAuthorizationError(
      "pipeline main-branch ontology publication requires verified ontology edit, review, and publish capabilities"
    );
  }
}
