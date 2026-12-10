import type {CodeBuildArtifact, CodeBuildRecord, CodeRepository} from "#shared/code";
import type {PlatformRuntimeServices} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../platform/operations/platform_operation_registry.js";
import {resolvePlatformOperationProjectAuthority, platformOperationAuthorityDigest as digest} from "../../platform/operations/platform_operation_project_authority.js";
import type {CodeBuildFunctionRuntimeOptions} from "../runtime/code_build_container_runtime.js";
import {assertPureCodeBuildArtifact} from "../build/code_build_capabilities.js";
export {digest as codeOperationDigest};
export interface CodeOperationServices {
  code(): PlatformRuntimeServices["code"];
  projects(): PlatformRuntimeServices["projects"];
  auth(): PlatformAuthService | undefined;
  persistence(): PlatformRuntimeServices["persistence"];
  namespace?(): string;
  /** Trusted runtime composition only; native worker rejects a missing hardened runtime outside tests. */
  executionRuntime?(artifact: CodeBuildArtifact, entrypoint: string): CodeBuildFunctionRuntimeOptions | undefined;
}
export type CodeOperationInput = Readonly<Record<string, unknown>>;
export const codeOperationUnavailable = () => new PlatformOperationError("code_unavailable", "Code repository, pinned source or current authority is unavailable.", 404);
export const codeProjectContext = (projectId: string) => ({projectId, name: projectId, location: projectId, pathSegments: []});
export async function codeOperationProject(services: CodeOperationServices, context: PlatformOperationContext, write = false) {
  const authority = await resolvePlatformOperationProjectAuthority(services, context, {mode: write ? "write" : "read", requireActiveResource: true});
  const code = services.code()?.forTenant({organizationId: context.organizationId, spaceId: context.spaceId});
  if (!code || !context.access.projectId || !authority.project) throw codeOperationUnavailable();
  return {...authority, code, projectId: context.access.projectId};
}
export async function codeOperationRepository(services: CodeOperationServices, context: PlatformOperationContext, input: CodeOperationInput, write = false) {
  const authority = await codeOperationProject(services, context, write);
  if (!context.access.resourceId || context.access.resourceType !== "code-repository" || authority.resource?.status !== "active") throw codeOperationUnavailable();
  const repo = await authority.code.repositories.getRepository(input.repoId as string, codeProjectContext(authority.projectId));
  const binding = repo.projectBinding;
  if ((repo.projectId ?? binding?.projectId ?? repo.projectContext?.projectId) !== authority.projectId || (repo.resourceId ?? binding?.resourceId) !== context.access.resourceId
    || (repo.resourceType ?? binding?.resourceType) !== "code-repository" || repo.status === "archived") throw codeOperationUnavailable();
  return {...authority, repo, fingerprint: digest({authority: authority.fingerprint, repoId: repo.repoId, resourceId: context.access.resourceId})};
}
export async function codeOperationSnapshot(services: CodeOperationServices, context: PlatformOperationContext, input: CodeOperationInput, write = false) {
  const authority = await codeOperationRepository(services, context, input, write);
  const snapshot = await authority.code.repositories.getCommittedBranchSnapshot(authority.repo.repoId, input.branch as string, input.commitHash as string);
  if (snapshot.commitHash !== input.commitHash || snapshot.sourceDigest !== input.sourceDigest || snapshot.branch !== input.branch) throw codeOperationUnavailable();
  return {...authority, snapshot};
}
export async function codeOperationBuild(services: CodeOperationServices, context: PlatformOperationContext, input: CodeOperationInput, write = false) {
  const authority = await codeOperationSnapshot(services, context, input, write);
  const build = await authority.code.builds.getBuild(input.buildId as string);
  if (build.repoId !== authority.repo.repoId || build.branch !== authority.snapshot.branch || build.sourceCommitHash !== authority.snapshot.commitHash
    || build.artifact && build.artifact.sourceDigest !== authority.snapshot.sourceDigest || !["succeeded", "failed"].includes(build.status)) throw codeOperationUnavailable();
  if (input.artifactSha256 !== undefined && build.artifact?.sha256 !== input.artifactSha256) throw codeOperationUnavailable();
  return {...authority, build};
}
export function publicCodeRepository(repo: CodeRepository) {
  const resourceId = repo.resourceId ?? repo.projectBinding?.resourceId;
  const projectId = repo.projectId ?? repo.projectBinding?.projectId ?? repo.projectContext?.projectId;
  if (!resourceId || !projectId) throw codeOperationUnavailable();
  return {repoId: repo.repoId, projectId, resourceId, resourceType: "code-repository", name: repo.name, branch: repo.branch,
    ...(repo.kind ? {kind: repo.kind} : {}), status: repo.status ?? "active"};
}
export function publicCodeBuild(build: CodeBuildRecord) {
  return {buildId: build.buildId, repoId: build.repoId, branch: build.branch, ...(build.sourceCommitHash ? {commitHash: build.sourceCommitHash} : {}),
    status: build.status, requestedAt: build.requestedAt, completedAt: build.completedAt, durationMs: build.durationMs,
    summary: {...build.summary}, ...(build.artifact ? {artifact: {sha256: build.artifact.sha256, sourceDigest: build.artifact.sourceDigest, sizeBytes: build.artifact.sizeBytes,
      entrypoints: build.artifact.entrypoints, languages: build.artifact.languages, files: build.artifact.files, compiledFiles: build.artifact.compiledFiles}} : {})};
}
export function requirePureCodeArtifact(artifact: CodeBuildArtifact, entrypoint: string) {
  assertPureCodeBuildArtifact(artifact, entrypoint);
}
