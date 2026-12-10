import type {PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../platform/operations/platform_operation_registry.js";
import {codeOperationDigest as digest, codeOperationSnapshot, type CodeOperationServices, type CodeOperationInput} from "./code_operation_authority.js";

/** Native synchronous build admission, locked across API instances; there is no background job fiction. */
export async function createCodeOperationBuild(services: CodeOperationServices, context: PlatformOperationContext, input: CodeOperationInput) {
  const persistence = services.persistence();
  if (!persistence?.withAdvisoryLock) throw new PlatformOperationError("code_lock_unavailable", "Native Code admission locking is unavailable.", 503);
  const namespace = services.namespace?.() ?? "platform-code-operations";
  const keyDigest = digest({namespace, organizationId: context.organizationId, spaceId: context.spaceId, projectId: context.access.projectId,
    resourceId: context.access.resourceId, actor: context.actor, repoId: input.repoId, key: input.idempotencyKey});
  const requestDigest = digest({repoId: input.repoId, branch: input.branch, commitHash: input.commitHash, sourceDigest: input.sourceDigest});
  const buildId = `code-build-request-${keyDigest}`;
  return persistence.withAdvisoryLock(`code-operation-build:${keyDigest}`, async () => {
    const authority = await codeOperationSnapshot(services, context, input, true);
    try {
      const existing = await authority.code.builds.getBuild(buildId);
      if (existing.operationAdmission?.keyDigest !== keyDigest || existing.operationAdmission?.requestDigest !== requestDigest || existing.requestedBy !== context.actor
        || existing.repoId !== input.repoId || existing.sourceCommitHash !== input.commitHash || existing.branch !== input.branch) throw new PlatformOperationError("code_build_conflict", "The build request key is already bound to another source selection.", 409);
      await authority.code.builds.authorizeBuildSourceSelection?.(authority.repo.repoId, context.actor, authority.snapshot,
        {access: context.access, signal: context.signal});
      return existing;
    } catch (error) {if ((error as {status?: number}).status !== 404) throw error;}
    const response = await authority.code.builds.createValidationBuild(authority.repo.repoId, context.actor,
      {...authority.snapshot, admission: {buildId, keyDigest, requestDigest}}, {access: context.access, signal: context.signal});
    if (response.build.buildId !== buildId || response.build.operationAdmission?.requestDigest !== requestDigest) throw new PlatformOperationError("code_build_admission_invalid", "Native build did not retain its admission identity.", 503);
    return response.build;
  });
}
