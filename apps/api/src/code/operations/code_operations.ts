import {createHash} from "node:crypto";
import type {CodeRepository, CodeBuildRecord} from "#shared/code";
import type {CodeCommittedBranchSnapshot} from "../repositories/repository_provider.js";
import type {PlatformOperationTarget, PlatformOperationSdkAuthoritySnapshot} from "#shared/platform-operations";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution} from "../../platform/operations/platform_operation_registry.js";
import {codeBuildArtifactContainerRuntime} from "../runtime/code_build_container_runtime.js";
import {runWithCodeBranch} from "../repositories/code_branch_context.js";
import {createCodeOperationBuild} from "./code_operation_build.js";
import {codeOperationProject, codeOperationRepository, codeOperationSnapshot, codeOperationBuild, codeProjectContext,
  publicCodeRepository, publicCodeBuild, requirePureCodeArtifact, codeOperationDigest as digest, codeOperationUnavailable, type CodeOperationServices, type CodeOperationInput} from "./code_operation_authority.js";
import {CODE_OPERATIONS, codePinnedActions, codeOperationInput, codeOperationOutput, codeOperationTitles, type CodeOperationAction} from "./code_operation_contract.js";
export {CODE_OPERATIONS};
export type {CodeOperationServices};
export const CODE_OPERATION_OWNER = {kind: "platform" as const, id: "code", version: "1.0.0"};
const fileSha = (content: string) => createHash("sha256").update(content).digest("hex");
async function guarded<T>(task: () => Promise<T>) {
  try {return await task();} catch (error) {if (error instanceof PlatformOperationError) throw error;
    const status = (error as {status?:number})?.status;
    throw new PlatformOperationError("code_unavailable", "Code request or its current native authority is unavailable.", status && status >= 400 && status < 600 ? status : 503);}
}
export function codeOperationContributions(services: CodeOperationServices) {
  type Prepared = Awaited<ReturnType<typeof codeOperationProject>> & {repo?: CodeRepository; snapshot?: CodeCommittedBranchSnapshot; build?: CodeBuildRecord};
  async function prepare(action: CodeOperationAction, input: CodeOperationInput, context: PlatformOperationContext): Promise<Prepared> {
    if (action === "repositories") return codeOperationProject(services, context);
    if (["build", "artifact", "execute"].includes(action)) return codeOperationBuild(services, context, input, action === "execute");
    return codePinnedActions.has(action) ? codeOperationSnapshot(services, context, input, action === "compile") : codeOperationRepository(services, context, input);
  }
  async function read(action: CodeOperationAction, input: CodeOperationInput, context: PlatformOperationContext): Promise<unknown> {
    const authority = await prepare(action, input, context), repositories = authority.code.repositories;
    if (action === "repositories") {
      const candidates = await repositories.listRepositories(codeProjectContext(authority.projectId));
      const items = [];
      for (const repo of candidates.slice(0, 1000)) {
        try {
          const value = publicCodeRepository(repo);
          await codeOperationRepository(services, {...context, access: {...context.access, resourceId: value.resourceId, resourceType: "code-repository"}}, {repoId: repo.repoId});
          items.push(value);
        } catch (error) {if ((error as {status?:number}).status !== 403 && (error as {status?:number}).status !== 404) throw error;}
      }
      return {items};
    }
    if (!authority.repo) throw codeOperationUnavailable();
    const repoId = authority.repo.repoId;
    if (action === "repository") return publicCodeRepository(authority.repo);
    if (action === "branches") return {items: (await repositories.listBranches(authority.repo.repoId, codeProjectContext(authority.projectId))).map(branch => ({name: branch.name,
      current: branch.current, protected: branch.protected, ...(branch.lastCommitAt ? {lastCommitAt: branch.lastCommitAt} : {})}))};
    if (action === "commits") return runWithCodeBranch(input.branch as string, async () => ({items: (await repositories.listCommits(repoId, 100)).map(commit => ({hash: commit.hash, shortHash: commit.shortHash, committedAt: commit.committedAt, message: commit.message}))}));
    if (action === "source") {
      const source = await repositories.getCommittedBranchSnapshot(authority.repo.repoId, input.branch as string);
      return {repoId: source.repoId, branch: source.branch, commitHash: source.commitHash, sourceDigest: source.sourceDigest, files: source.files.length};
    }
    if (!authority.snapshot) throw codeOperationUnavailable();
    const source = authority.snapshot;
    if (action === "tree") return {items: source.files.slice(0, 1000).map(file => ({path: file.path, language: file.language, size: file.size, sha256: fileSha(file.content)})), truncated: source.files.length > 1000};
    if (action === "file") {
      const path = input.path as string;
      if (path.includes("\\") || path.startsWith("/") || path.split("/").some(part => !part || part === "." || part === "..")) throw new PlatformOperationError("code_path_invalid", "A relative committed file path is required.", 400);
      const file = source.files.find(file => file.path === path); if (!file) throw codeOperationUnavailable();
      if (Buffer.byteLength(file.content, "utf8") > 128 * 1024) throw new PlatformOperationError("code_file_too_large", "This committed source file exceeds the public read limit.", 413);
      return {path: file.path, language: file.language, content: file.content, sha256: fileSha(file.content), size: file.size};
    }
    if (action === "builds") return {items: (await authority.code.builds.listBuilds(authority.repo.repoId, 100)).filter(build => build.branch === source.branch && build.sourceCommitHash === source.commitHash
      && (!build.artifact || build.artifact.sourceDigest === source.sourceDigest)).map(publicCodeBuild)};
    if (!authority.build) throw codeOperationUnavailable();
    if (action === "build") return publicCodeBuild(authority.build);
    if (action === "artifact") return publicCodeBuild(authority.build).artifact ?? null;
    throw codeOperationUnavailable();
  }
  async function sdkGrant(action: CodeOperationAction, target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    const project = await codeOperationProject(services, context);
    if (action === "repositories") {
      if (target.kind !== "project" || context.access.resourceId) throw codeOperationUnavailable();
      const snapshot = {provider: "platform.code.project.v1", revision: digest({projectId: project.projectId}), values: {projectId: project.projectId}};
      if (requested && digest(requested) !== digest(snapshot)) throw codeOperationUnavailable(); return snapshot;
    }
    if (target.kind !== "project_resource" || target.resourceType !== "code-repository" || target.resourceId !== context.access.resourceId) throw codeOperationUnavailable();
    const repoId = project.resource?.metadata?.repoId;
    if (typeof repoId !== "string") throw codeOperationUnavailable();
    const authority = await codeOperationRepository(services, context, {repoId});
    const branch = requested?.values.branch ?? authority.repo.settings?.defaultBranch ?? authority.repo.branch;
    if (typeof branch !== "string") throw codeOperationUnavailable();
    const pinned = codePinnedActions.has(action);
    const source = pinned ? await authority.code.repositories.getCommittedBranchSnapshot(repoId, branch, requested?.values.commitHash as string | undefined) : undefined;
    const values = {repoId, ...(["source", "commits"].includes(action) || pinned ? {branch} : {}), ...(source ? {commitHash: source.commitHash, sourceDigest: source.sourceDigest} : {})};
    const snapshot = {provider: "platform.code.repository.v1", revision: digest({projectId: project.projectId, resourceId: target.resourceId, ...values}), values};
    if (requested && digest(requested) !== digest(snapshot)) throw codeOperationUnavailable(); return snapshot;
  }
  const operations: PlatformOperationContribution[] = (Object.keys(CODE_OPERATIONS) as CodeOperationAction[]).map(action => {
    const mutation = action === "compile" || action === "execute";
    const pinProperties = codeOperationInput(action).properties as Record<string,unknown>;
    const requestPins: Record<string,string> = {};
    for (const key of ["repoId", "branch", "commitHash", "sourceDigest"]) if (Object.hasOwn(pinProperties, key)) requestPins[key] = key;
    const provider = action === "compile" ? "platform.code.build.v1" : "platform.code.artifact-execution.v1";
    return {definition: {operationId: CODE_OPERATIONS[action].replace(/\.v1$/u, ""), apiName: CODE_OPERATIONS[action], version: "1.0.0", owner: CODE_OPERATION_OWNER,
      title: codeOperationTitles[action], description: mutation ? "Native synchronous command with an exact committed source and current repository permissions. It returns only after the domain command finishes; no background job is claimed."
        : "Read actual native repository or committed build data under current project/resource permissions. Editable working trees and private host paths are excluded.",
      scope: "project", ...((action !== "repositories") ? {resourceTypes: ["code-repository"]} : {}), effect: mutation ? "execute" : "read", execution: "sync",
      projectAccess: mutation ? "write" : "read", resultAccess: "custom", requiredPermissions: action === "execute" ? ["platform.admin"] : [],
      allowedPrincipalSources: mutation ? ["verified_session"] : ["verified_session", "api_key", "function_runtime", "mcp_oauth"], surfaces: mutation ? ["http", "mcp"] : ["http", "mcp", "agent", "workflow", "application"],
      ...(mutation ? {nativeCommand: {provider, action: action === "compile" ? "build" : "execute", statuses: ["succeeded", "failed"]}}
        : {sdk: {target: action === "repositories" ? "project" : "project_resource", authority: {provider: action === "repositories" ? "platform.code.project.v1" : "platform.code.repository.v1"}, requestPins}}),
      inputSchema: codeOperationInput(action), outputSchema: codeOperationOutput(action)},
      isReady: () => Boolean(services.code() && services.auth() && services.projects()),
      ...(!mutation ? {authorizeTarget: async (target, context) => {await sdkGrant(action, target, undefined, context);}, resolveSdkGrant: (target, requested, context) => sdkGrant(action, target, requested, context)} : {}),
      authorize: (input, context) => guarded(async () => {
        await prepare(action, input, context);
        if (action === "execute") {
          const current = await codeOperationBuild(services, context, input, true);
          if (!current.principal.permissions?.includes("platform.admin") || !current.build.artifact) throw codeOperationUnavailable();
          requirePureCodeArtifact(current.build.artifact, input.entrypoint as string);
        }
      }),
      execute: (input, context) => guarded(async () => {
        const authority = await prepare(action, input, context);
        const base = {authorityFingerprint: authority.fingerprint, requestFingerprint: digest({action, input, actor: context.actor, tenant: [context.organizationId, context.spaceId], scope: context.access.projectId, resource: context.access.resourceId})};
        if (action === "compile") {
          const build = await createCodeOperationBuild(services, context, input);
          return {...base, value: publicCodeBuild(build), command: {provider, action: "build", receiptId: build.buildId, status: build.status, occurredAt: build.completedAt}};
        }
        if (action === "execute") {
          const current = await codeOperationBuild(services, context, input, true);
          if (!current.principal.permissions?.includes("platform.admin") || !current.build.artifact) throw codeOperationUnavailable();
          const entrypoint = input.entrypoint as string; requirePureCodeArtifact(current.build.artifact, entrypoint);
          const runtime = services.executionRuntime ? services.executionRuntime(current.build.artifact, entrypoint) : codeBuildArtifactContainerRuntime(current.build.artifact, entrypoint);
          const executionOptions = {capabilityMode: "pure" as const, expectedArtifactSha256: input.artifactSha256 as string, ...(runtime ? {functionRuntime: runtime} : {}), signal: context.signal};
          const execution = await current.code.builds.executeBuild(current.build.buildId, {entrypoint, input: input.input ?? {}, timeoutMs: input.timeoutMs as number | undefined}, context.actor, executionOptions);
          if (execution.stagedEdits?.length || execution.binaryUploads?.length) throw new PlatformOperationError("code_execution_capability_denied", "Unexpected write capabilities cannot be returned by this pure artifact command.", 403);
          return {...base, value: {buildId: execution.buildId, artifactSha256: execution.artifactSha256, entrypoint: execution.entrypoint, status: execution.status,
            startedAt: execution.startedAt, completedAt: execution.completedAt, durationMs: execution.durationMs, ...(execution.status === "succeeded" ? {output: execution.output ?? null} : {failureType: execution.failureType ?? "runtime"})},
            command: {provider, action: "execute", receiptId: execution.buildId, status: execution.status, occurredAt: execution.completedAt}};
        }
        return {...base, value: await read(action, input, context)};
      }),
      authorizeResult: (input, data, context) => guarded(async () => {
        const current = await prepare(action, input, context), saved = data as {authorityFingerprint?: string; requestFingerprint?:string; value?: any};
        if (saved.authorityFingerprint !== current.fingerprint || saved.requestFingerprint !== digest({action, input, actor: context.actor, tenant: [context.organizationId, context.spaceId], scope: context.access.projectId, resource: context.access.resourceId})) throw codeOperationUnavailable();
        if (action === "compile") {
          const native = await codeOperationBuild(services, context, {...input, buildId: saved.value.buildId});
          if (digest(publicCodeBuild(native.build)) !== digest(saved.value)) throw codeOperationUnavailable();
        } else if (action !== "execute" && digest(await read(action, input, context)) !== digest(saved.value)) throw codeOperationUnavailable();
        else if (action === "execute") {
          const native = await codeOperationBuild(services, context, input);
          if (!native.principal.permissions?.includes("platform.admin") || !native.build.artifact) throw codeOperationUnavailable();
          requirePureCodeArtifact(native.build.artifact, input.entrypoint as string);
        }
      })};
  });
  return {owner: CODE_OPERATION_OWNER, operations};
}
