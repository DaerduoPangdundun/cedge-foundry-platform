import {
  assertFoundryCodeProposalMergeAllowed,
  commentOnFoundryCodeProposal,
  completeFoundryCodeProposalMerge,
  createFoundryCodeBuild,
  createFoundryCodeProposal,
  getFoundryCodeProposal,
  getFoundryCodeBuild,
  getFoundryCodeLineage,
  FoundryCodeError,
  listFoundryCodeBuilds,
  listFoundryCodeChecks,
  checksForValidationBuild,
  listFoundryCodeProposals,
  listFoundryCodeProposalsForRepositories,
  reviewFoundryCodeProposal
} from "../core/foundry_code.js";
import type { CodeBuildSourceSnapshot } from "../core/foundry_code.js";
import type {CodeBuildAuthorityOptions, CodeBuildDependencyLease, ResolveCodeBuildDependencies} from "./code_build_dependency_contract.js";
import type {RepositoryProvider} from "../repositories/repository_provider.js";
import {codeBuildSourceFiles, codeSourceDigest} from "./code_source_digest.js";
import {assertPureCodeBuildArtifact} from "./code_build_capabilities.js";
import {openCodeBuildArtifactRead,openCodeRepositoryRead} from "./code_build_artifact_read_authority.js";
import {readVerifiedCodeBuildBundle} from "./code_build_artifact.js";
import {createPlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {currentCodeBranch} from "../repositories/code_branch_context.js";
import {isDeepStrictEqual} from "node:util";
import type {
  CodeBuildExecuteRequest,
  CodeBuildExecutionResponse,
  CodeBuildResponse,
  CodeChecksRunRequest,
  CodeDebugCommand,
  CodeDebugEvaluateResponse,
  CodeDebugSession,
  CodeDebugStartRequest,
  CodeNpmDependenciesResponse,
  CodeNpmDependencyInstallRequest,
  CodeNpmDependencyInstallResponse,
  CodeBranchMergeResult,
  CodeBranchComparison,
  CodeProposalCommentRequest,
  CodeProposalCreateRequest,
  CodeProposalMergeRequest,
  CodeProposalMergeResponse,
  CodeProposalResponse,
  CodeProposalReviewRequest,
  CodePreviewRequest,
  CodeRepositorySettings,
  CodeRunChecksResponse,
  CodeResourceImportsResponse,
  CodeResourceImportsUpdateRequest,
  CodeTypescriptV2MigrationPreview,
  FoundryCodeBuildRecord,
  FoundryCodeCheck,
  FoundryCodeLineage,
  FoundryCodePreview
} from "#shared/code";
import {
  executeCodeBuildArtifact,
  type CodeBuildExecutionOptions
} from "./code_build_worker.js";
import { codeBuildArtifactContainerRuntime } from "../runtime/code_build_container_runtime.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import { createFunctionLanguageModelCaller } from "../core/function_language_model_broker.js";
import {
  getFoundryCodeRepo,
  listFoundryCodeBuildFiles,
  saveFoundryCodeFile
} from "../repositories/foundry_code_repositories.js";
import {
  assertNpmDependencyRequest,
  isFoundryBuiltinNpmPackage,
  npmDependencyRegistryStatus,
  resolveNpmDependencyLock
} from "./code_build_npm_dependencies.js";
import {
  buildCodeResourceImportsResponse,
  updateCodeResourceImports
} from "../imports/code_resource_import_catalog.js";
import { previewTypescriptV2Migration } from "../imports/code_typescript_v2_migration.js";
import {
  commandCodeBuildDebugSession,
  evaluateCodeBuildDebugSession,
  getCodeBuildDebugSession,
  startCodeBuildDebugSession
} from "../runtime/code_build_debugger.js";
import type {
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationResponse,
  PlatformObjectSetAccessRequest
} from "#shared/objects";

export type FunctionRuntimeBrokerRequest =
  | {
      kind: "webhook";
      webhookId: string;
      input: Record<string, unknown>;
    }
  | {
      kind: "sourceHttp";
      sourceId: string;
      request: {
        url: string;
        method?: string;
        headers?: Record<string, string>;
        body?: unknown;
      };
    }
  | {
      kind: "model";
      modelId: string;
      operation: "chat.completions.create" | "embeddings.create";
      request: Record<string, unknown>;
    };

function previewRowsFromExecutionOutput(output: unknown): Array<Record<string, unknown>> {
  const values = Array.isArray(output) ? output.slice(0, 100) : [output];
  return values
    .filter((value) => value !== undefined)
    .map((value) => (
      value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : { value }
    ));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseNpmObject(content: string, path: string): Record<string, unknown> {
  try {
    const value = JSON.parse(content) as unknown;
    if (!isRecord(value)) throw new Error("must contain an object");
    return value;
  } catch (error) {
    throw new FoundryCodeError(`Invalid ${path}: ${error instanceof Error ? error.message : String(error)}`, 409);
  }
}

function parseNpmDependencyMap(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new FoundryCodeError("package.json dependencies must contain an object", 409);
  const dependencies: Record<string, string> = {};
  for (const [name, spec] of Object.entries(value)) {
    if (typeof spec !== "string") {
      throw new FoundryCodeError(`package.json dependency ${name} must use a string version`, 409);
    }
    dependencies[name] = spec;
  }
  return dependencies;
}

export class CodeBuildService {
  constructor(
    private readonly appRoot: string,
    private readonly storage: PlatformStorageOptions,
    private readonly persistence: PlatformPersistenceService,
    private readonly tenant: PlatformTenantScope = {},
    private readonly ontology?: () => OntologyRegistryResponse,
    private readonly dataConnections?: () => Promise<DataConnectionRegistryResponse>,
    private readonly dataConnectionOperations?: Pick<DataConnectionService, "runOperation">,
    private readonly modelResources?: Pick<PlatformModelResourceRegistryService, "registry">,
    private readonly objectAggregates?: {
      aggregate(
        request: PlatformObjectAggregationRequest,
        access?: PlatformObjectSetAccessRequest
      ): Promise<PlatformObjectAggregationResponse>;
    },
    private readonly logic?: Pick<PlatformLogicService, "registry" | "runFunction">,
    private readonly native?: {repositories: RepositoryProvider; resolveDependencies?: ResolveCodeBuildDependencies;projects?:PlatformProjectService}
  ) {}

  private async prepareSelectedSource(repoId: string, actor: string, snapshot?: CodeBuildSourceSnapshot, authority?: CodeBuildAuthorityOptions) {
    if (authority?.access && authority.access.principal?.id !== actor) throw new FoundryCodeError("Code requester differs from the original capability", 403);
    const repositories = this.native?.repositories;
    const repo = repositories ? await repositories.getRepository(repoId)
      : await getFoundryCodeRepo(this.appRoot, repoId, undefined, this.storage, this.persistence, this.tenant);
    const selected = snapshot ?? authority?.sourceSnapshot ?? await repositories?.getWorkingBranchSnapshot?.(repoId);
    if (!selected) {
      // Compatibility for explicitly constructed legacy trusted services. The
      // production factory always supplies its real snapshot/dependency ports.
      return undefined;
    }
    const dependency: CodeBuildDependencyLease = this.native?.resolveDependencies
      ? await this.native.resolveDependencies(repo, selected, authority)
      : {ontology: this.ontology?.(), dataConnections: await this.dataConnections?.(), logic: await this.logic?.registry(this.tenant), revalidate: async () => undefined};
    const authorize = async () => {
      authority?.signal?.throwIfAborted();
      if (repositories?.validateBuildSourceSnapshot) await repositories.validateBuildSourceSnapshot(repoId, selected);
      else if (codeSourceDigest(codeBuildSourceFiles(selected.files)) !== selected.sourceDigest)
        throw new FoundryCodeError("Selected Code source digest changed", 409);
      await dependency.revalidate();
      if (repositories?.validateBuildSourceSnapshot) await repositories.validateBuildSourceSnapshot(repoId, selected);
      await dependency.revalidateRequester?.();
      authority?.signal?.throwIfAborted();
    };
    await authorize();
    return {selected, dependency, authorize};
  }

  async authorizeBuildSourceSelection(repoId: string, actor: string, snapshot: CodeBuildSourceSnapshot, authority: CodeBuildAuthorityOptions): Promise<void> {
    await this.prepareSelectedSource(repoId, actor, snapshot, authority);
  }

  private async buildSelectedSource(repoId: string, actor: string, snapshot?: CodeBuildSourceSnapshot, authority?: CodeBuildAuthorityOptions): Promise<CodeBuildResponse> {
    const prepared = await this.prepareSelectedSource(repoId, actor, snapshot, authority);
    if (!prepared) return createFoundryCodeBuild(this.appRoot, repoId, {actor}, this.storage, this.persistence, this.tenant,
      this.ontology?.(), await this.dataConnections?.(), await this.logic?.registry(this.tenant));
    const {dependency, selected, authorize} = prepared;
    return createFoundryCodeBuild(this.appRoot, repoId, {actor}, this.storage, this.persistence, this.tenant,
      dependency.ontology, dependency.dataConnections, dependency.logic, selected, {authorize});
  }

  async resourceImports(repoId: string): Promise<CodeResourceImportsResponse> {
    const { files } = await listFoundryCodeBuildFiles(
      this.appRoot,
      repoId,
      this.storage,
      this.persistence,
      this.tenant
    );
    return buildCodeResourceImportsResponse({
      repoId,
      files,
      ontology: this.ontology?.(),
      dataConnections: await this.dataConnections?.(),
      logic: await this.logic?.registry(this.tenant),
      models: await this.modelResources?.registry(this.tenant)
    });
  }

  async updateResourceImports(
    repoId: string,
    request: CodeResourceImportsUpdateRequest,
    actor: string
  ): Promise<CodeResourceImportsResponse> {
    const current = await this.resourceImports(repoId);
    if (
      request.expectedModifiedAt !== undefined
      && current.file?.modifiedAt !== request.expectedModifiedAt
    ) {
      throw new FoundryCodeError("resources.json changed since Resource Imports loaded it", 409);
    }
    if (
      request.expectedModelImportsModifiedAt !== undefined
      && current.modelImportsFile?.modifiedAt !== request.expectedModelImportsModifiedAt
    ) {
      throw new FoundryCodeError("aliases.json changed since Resource Imports loaded it", 409);
    }
    const updated = updateCodeResourceImports(current, request);
    if (!request.changes?.length || request.changes.some((change) => "collection" in change)) {
      await saveFoundryCodeFile(this.appRoot, repoId, {
        path: "resources.json",
        content: updated.content,
        actor,
        ...(current.file
          ? { expectedModifiedAt: request.expectedModifiedAt ?? current.file.modifiedAt }
          : { createOnly: true })
      }, this.storage, this.persistence, this.tenant);
    }
    if (request.changes?.some((change) => "model" in change || "customAlias" in change)) {
      await saveFoundryCodeFile(this.appRoot, repoId, {
        path: "aliases.json",
        content: updated.modelImportsContent,
        actor,
        ...(current.modelImportsFile
          ? {
              expectedModifiedAt: request.expectedModelImportsModifiedAt
                ?? current.modelImportsFile.modifiedAt
            }
          : { createOnly: true })
      }, this.storage, this.persistence, this.tenant);
    }
    return this.resourceImports(repoId);
  }

  async npmDependencies(repoId: string): Promise<CodeNpmDependenciesResponse> {
    const repository = await getFoundryCodeRepo(
      this.appRoot,
      repoId,
      undefined,
      this.storage,
      this.persistence,
      this.tenant
    );
    if (repository.kind !== "function" || !repository.languages.some((language) => /typescript|javascript/i.test(language))) {
      throw new FoundryCodeError("NPM dependencies require a TypeScript or JavaScript Function repository", 409);
    }
    const { files } = await listFoundryCodeBuildFiles(
      this.appRoot,
      repoId,
      this.storage,
      this.persistence,
      this.tenant
    );
    const manifestFile = files.find((file) => file.path === "package.json");
    const lockFile = files.find((file) => file.path === "package-lock.json");
    const manifest = parseNpmObject(manifestFile?.content ?? "{}", "package.json");
    const dependencies = parseNpmDependencyMap(manifest.dependencies);
    const lock = lockFile ? parseNpmObject(lockFile.content, "package-lock.json") : {};
    const lockPackages = isRecord(lock.packages) ? lock.packages : {};
    const registry = npmDependencyRegistryStatus();
    return {
      ok: true,
      repoId,
      ecosystem: "npm",
      manifestPath: "package.json",
      lockPath: "package-lock.json",
      ...(manifestFile ? { manifestModifiedAt: manifestFile.modifiedAt } : {}),
      ...(lockFile ? { lockModifiedAt: lockFile.modifiedAt } : {}),
      registryEnabled: registry.enabled,
      ...(registry.reason ? { registryReason: registry.reason } : {}),
      dependencies: Object.entries(dependencies).sort(([left], [right]) => left.localeCompare(right)).map(([name, spec]) => {
        const builtin = isFoundryBuiltinNpmPackage(name);
        const lockedPackage = lockPackages[`node_modules/${name}`];
        const resolvedVersion = isRecord(lockedPackage) && typeof lockedPackage.version === "string"
          ? lockedPackage.version
          : undefined;
        return {
          name,
          spec,
          ...(resolvedVersion ? { resolvedVersion } : {}),
          locked: builtin || Boolean(resolvedVersion),
          builtin
        };
      })
    };
  }

  async installNpmDependency(
    repoId: string,
    request: CodeNpmDependencyInstallRequest,
    actor: string
  ): Promise<CodeNpmDependencyInstallResponse> {
    try {
      assertNpmDependencyRequest(request.name, request.spec);
    } catch (error) {
      throw new FoundryCodeError(error instanceof Error ? error.message : String(error), 400);
    }
    const current = await this.npmDependencies(repoId);
    if (
      request.expectedManifestModifiedAt !== undefined
      && request.expectedManifestModifiedAt !== current.manifestModifiedAt
    ) {
      throw new FoundryCodeError("package.json changed since Libraries loaded it", 409);
    }
    if (
      request.expectedLockModifiedAt !== undefined
      && request.expectedLockModifiedAt !== current.lockModifiedAt
    ) {
      throw new FoundryCodeError("package-lock.json changed since Libraries loaded it", 409);
    }
    const { files } = await listFoundryCodeBuildFiles(
      this.appRoot,
      repoId,
      this.storage,
      this.persistence,
      this.tenant
    );
    const manifestFile = files.find((file) => file.path === "package.json");
    const lockFile = files.find((file) => file.path === "package-lock.json");
    const manifest = parseNpmObject(manifestFile?.content ?? JSON.stringify({
      name: repoId,
      private: true,
      version: "1.0.0"
    }), "package.json");
    const dependencies = parseNpmDependencyMap(manifest.dependencies);
    dependencies[request.name] = request.spec;
    manifest.dependencies = Object.fromEntries(Object.entries(dependencies).sort(([left], [right]) => left.localeCompare(right)));
    const manifestContent = `${JSON.stringify(manifest, null, 2)}\n`;
    const externalDependencyNames = Object.keys(dependencies).filter((name) => !isFoundryBuiltinNpmPackage(name));
    let lockResolution: Awaited<ReturnType<typeof resolveNpmDependencyLock>> | undefined;
    if (externalDependencyNames.length) {
      try {
        lockResolution = await resolveNpmDependencyLock(manifestContent, externalDependencyNames);
      } catch (error) {
        throw new FoundryCodeError(error instanceof Error ? error.message : String(error), 422);
      }
      await saveFoundryCodeFile(this.appRoot, repoId, {
        path: "package-lock.json",
        content: lockResolution.lockContent,
        actor,
        ...(lockFile
          ? { expectedModifiedAt: current.lockModifiedAt ?? lockFile.modifiedAt }
          : { createOnly: true })
      }, this.storage, this.persistence, this.tenant);
    }
    await saveFoundryCodeFile(this.appRoot, repoId, {
      path: "package.json",
      content: manifestContent,
      actor,
      ...(manifestFile
        ? { expectedModifiedAt: current.manifestModifiedAt ?? manifestFile.modifiedAt }
        : { createOnly: true })
    }, this.storage, this.persistence, this.tenant);
    const updated = await this.npmDependencies(repoId);
    const installed = updated.dependencies.find((dependency) => dependency.name === request.name);
    if (!installed) throw new FoundryCodeError("installed NPM dependency was not persisted", 500);
    return {
      ...updated,
      installed,
      logs: lockResolution?.logs ?? ["Resolved built-in Foundry Functions package from the runtime."]
    };
  }

  listBuilds(repoId?: string, limit = 20): Promise<FoundryCodeBuildRecord[]> {
    return listFoundryCodeBuilds(this.appRoot, { repoId, limit }, this.storage, this.persistence, this.tenant);
  }

  async getBuild(buildId: string): Promise<FoundryCodeBuildRecord> {
    return getFoundryCodeBuild(this.appRoot, buildId, this.storage, this.persistence, this.tenant);
  }

  async readBuild(buildId:string,authority:CodeBuildAuthorityOptions={}):Promise<FoundryCodeBuildRecord>{
    const session=await this.openBuildRead(buildId,authority);await session.revalidate();return session.build;
  }
  private async openBuildRead(buildId:string,authority:CodeBuildAuthorityOptions){
    if(!this.native)throw new FoundryCodeError("Native Code sensitive artifact reader is unavailable",503);
    const build=structuredClone(await this.getBuild(buildId));
    const repository=await this.native!.repositories.getRepository(build.repoId);
    return openCodeBuildArtifactRead({build,repository,projects:this.native?.projects,authority,resolveDependencies:this.native?.resolveDependencies,
      readBundle:()=>readVerifiedCodeBuildBundle(build.artifact!,createPlatformBlobStore(this.appRoot,this.storage)),currentBuild:()=>this.getBuild(buildId)});
  }
  async readBuilds(repoId:string|undefined,limit:number,authority:CodeBuildAuthorityOptions={}):Promise<FoundryCodeBuildRecord[]>{
    const records=await this.listBuilds(repoId,limit),sessions=[];
    for(const record of records)sessions.push(await this.openBuildRead(record.buildId,authority));
    for(const session of sessions)await session.revalidate();return sessions.map(session=>session.build);
  }
  async readChecks(repoId:string,authority:CodeBuildAuthorityOptions={}):Promise<FoundryCodeCheck[]>{
    const latest=(await listFoundryCodeBuilds(this.appRoot,{repoId,branch:currentCodeBranch(),limit:1},this.storage,this.persistence,this.tenant))[0];
    if(!latest){if(!this.native)throw new FoundryCodeError("Native Code check reader is unavailable",503);const revalidate=await openCodeRepositoryRead(await this.native.repositories.getRepository(repoId),this.native.projects,authority),checks=await this.listChecks(repoId);await revalidate();return checks;}
    const session=await this.openBuildRead(latest.buildId,authority),checks=await checksForValidationBuild(this.appRoot,this.storage,session.build);await session.revalidate();return checks;
  }

  async createBuild(repoId: string, actor: string, authority?: CodeBuildAuthorityOptions): Promise<CodeBuildResponse> {
    return this.buildSelectedSource(repoId, actor, undefined, authority);
  }

  async createValidationBuild(
    repoId: string,
    actor: string,
    sourceSnapshot: CodeBuildSourceSnapshot,
    authority?: CodeBuildAuthorityOptions
  ): Promise<CodeBuildResponse> {
    return this.buildSelectedSource(repoId, actor, sourceSnapshot, authority);
  }

  async executeBuild(
    buildId: string,
    request: CodeBuildExecuteRequest,
    actor?: string,
    options: CodeBuildExecutionOptions = {}
  ): Promise<CodeBuildExecutionResponse> {
    const build = await this.getBuild(buildId);
    if (options.capabilityMode === "pure") {
      if (!build.artifact) throw new FoundryCodeError("Pure execution requires a published artifact", 409);
      assertPureCodeBuildArtifact(build.artifact, request.entrypoint);
    }
    const webhookCaller = this.dataConnectionOperations?.runOperation
      ? async (webhookId: string, input: Record<string, unknown>) => {
          const organizationId = this.tenant.organizationId?.trim();
          const spaceId = this.tenant.spaceId?.trim();
          if (!organizationId || !spaceId) {
            throw new Error("Function webhook execution requires explicit tenant scope.");
          }
          const response = await this.dataConnectionOperations!.runOperation!({
            operationType: "test_webhook",
            targetId: webhookId,
            payload: input,
            dryRun: false,
            ...(actor ? { requestedBy: actor } : {}),
            organizationId,
            spaceId,
            sourceAccessMode: "operate"
          } as Parameters<NonNullable<DataConnectionService["runOperation"]>>[0], {
            signal: options.signal
          });
          const operation = response.operation;
          if (response.ok && operation.status === "completed") {
            return {
              type: "ok",
              value: {
                output: operation.webhookDispatch?.responseBody,
                statusCode: operation.webhookDispatch?.statusCode
              }
            };
          }
          return {
            type: "err",
            error: {
              name: operation.webhookDispatch?.statusCode
                ? "RemoteRestApiReturnedError"
                : "WebhookExecutionFailedToStart",
              message: operation.detail
            }
          };
        }
      : undefined;
    const sourceHttpCaller = this.dataConnectionOperations?.runOperation
      ? async (
          sourceId: string,
          sourceRequest: {
            url: string;
            method?: string;
            headers?: Record<string, string>;
            body?: unknown;
          }
        ) => {
          const organizationId = this.tenant.organizationId?.trim();
          const spaceId = this.tenant.spaceId?.trim();
          if (!organizationId || !spaceId) {
            throw new Error("Function source API calls require explicit tenant scope.");
          }
          const response = await this.dataConnectionOperations!.runOperation!({
            operationType: "function_source_request",
            targetId: sourceId,
            payload: sourceRequest,
            ...(actor ? { requestedBy: actor } : {}),
            organizationId,
            spaceId,
            sourceAccessMode: "operate"
          } as Parameters<NonNullable<DataConnectionService["runOperation"]>>[0], {
            signal: options.signal
          });
          const operation = response.operation;
          const result = operation.sourceRequest;
          if (!result) throw new Error(operation.detail);
          return {
            status: result.statusCode ?? (operation.status === "completed" ? 200 : 502),
            headers: result.responseHeaders ?? {},
            body: result.responseBody,
            text: result.responseText
          };
        }
      : undefined;
    const modelCaller = createFunctionLanguageModelCaller({
      appRoot: this.appRoot,
      storage: this.storage,
      persistence: this.persistence,
      modelResources: this.modelResources,
      tenant: this.tenant,
      actor: options.modelAccess?.actorId ?? actor,
      modelAccess: options.modelAccess,
      signal: options.signal
    });
    const queryCaller = this.logic?.runFunction
      ? async (rid: string, version: string, input: Record<string, unknown>) => {
          const tenant = requiredFunctionBrokerTenant(this.tenant);
          if (!actor?.trim()) {
            throw new Error("Imported query execution requires a verified calling principal.");
          }
          const imported = build.artifact?.queryImports?.queries.find((query) =>
            query.rid === rid && query.version === version
          );
          if (!imported) {
            throw new Error("Function query is not imported by this immutable build.");
          }
          const response = await this.logic!.runFunction({
            functionId: imported.functionId,
            version: imported.version,
            input,
            mode: "read_only",
            actor,
            ...tenant
          }, {
            signal: options.signal,
            modelAccess: options.modelAccess,
            modelPrincipal: options.modelAccess?.principal,
            caller: {
              resourceId: build.repoId,
              resourceType: "code-repository"
            }
          });
          if (response.run.status !== "completed") {
            throw new Error(
              response.run.problems.find((problem) => problem.severity === "error")?.message
              ?? "Imported query execution failed."
            );
          }
          return imported.outputs.length === 1
            ? response.run.outputs[imported.outputs[0]!.id]
            : response.run.outputs;
        }
      : undefined;
    const objectAggregateCaller = this.objectAggregates?.aggregate
      ? async (objectTypeId: string, aggregation: Record<string, unknown>) => {
          const tenant = requiredFunctionBrokerTenant(this.tenant);
          if (!actor?.trim()) {
            throw new Error("Function Object aggregation requires a verified calling principal.");
          }
          const imported = build.artifact?.ontologyImports?.objectTypes.find((item) => item.id === objectTypeId);
          if (!imported) {
            throw new Error("Function Object aggregation type is not imported by this build.");
          }
          const request = validatedBuildObjectAggregation(aggregation, imported.properties);
          return this.objectAggregates!.aggregate({
            ...request,
            objectTypeId
          }, {
            ...tenant,
            mode: "read",
            principal: {
              id: actor,
              displayName: actor,
              roles: [],
              groups: [],
              permissions: [],
              source: "verified_session"
            }
          });
        }
      : undefined;
    return executeCodeBuildArtifact(
      this.appRoot,
      this.storage,
      this.persistence,
      this.tenant,
      build,
      request,
      actor,
      {
        ...options,
        ...(options.webhookCaller
          ? {}
          : webhookCaller
            ? { webhookCaller }
            : {}),
        ...(options.sourceHttpCaller
          ? {}
          : sourceHttpCaller
            ? { sourceHttpCaller }
            : {}),
        ...(options.modelCaller ? {} : { modelCaller }),
        ...(options.queryCaller
          ? {}
          : queryCaller
            ? { queryCaller }
            : {}),
        ...(options.objectAggregateCaller
          ? {}
          : objectAggregateCaller
            ? { objectAggregateCaller }
            : {}),
        ...(options.capabilityMode === "pure" ? {webhookCaller: undefined, sourceHttpCaller: undefined, modelCaller: undefined,
          queryCaller: undefined, objectAggregateCaller: undefined, binaryResources: undefined} : {})
      }
    );
  }

  async executeFunctionRuntimeBroker(
    buildId: string,
    artifactSha256: string,
    request: FunctionRuntimeBrokerRequest,
    actor?: string,
    signal?: AbortSignal,
    modelAccess?: import("../../aip_control/aip_control.js").AipModelAccessContext,
    executionBudgetIdentity?: import("../../platform/model-resources/platform_model_execution_budget.js").ModelExecutionIdentity,
    modelSource?: {publication: import("../../platform/identity/credentials/platform_function_runtime_token.js").PlatformFunctionRuntimeModelPublication; authorize(): Promise<void>}
  ): Promise<unknown> {
    const build = await this.getBuild(buildId);
    const artifact = build.artifact;
    if (!artifact || artifact.sha256 !== artifactSha256) {
      throw new Error("Function runtime broker artifact identity does not match the immutable build.");
    }
    if (request.kind === "webhook") {
      const imported = artifact.sourceImports?.sources.some((source) =>
        source.webhooks.some((webhook) => webhook.id === request.webhookId)
      ) === true;
      if (!imported) throw new Error("Function runtime broker webhook is not imported by this build.");
      if (!this.dataConnectionOperations?.runOperation) {
        throw new Error("Function webhook broker is unavailable.");
      }
      const tenant = requiredFunctionBrokerTenant(this.tenant);
      const response = await this.dataConnectionOperations.runOperation({
        operationType: "test_webhook",
        targetId: request.webhookId,
        payload: request.input,
        dryRun: false,
        ...(actor ? { requestedBy: actor } : {}),
        ...tenant,
        sourceAccessMode: "operate"
      } as Parameters<NonNullable<DataConnectionService["runOperation"]>>[0], { signal });
      const operation = response.operation;
      if (response.ok && operation.status === "completed") {
        return {
          type: "ok",
          value: {
            output: operation.webhookDispatch?.responseBody,
            statusCode: operation.webhookDispatch?.statusCode
          }
        };
      }
      return {
        type: "err",
        error: {
          name: operation.webhookDispatch?.statusCode
            ? "RemoteRestApiReturnedError"
            : "WebhookExecutionFailedToStart",
          message: operation.detail
        }
      };
    }
    if (request.kind === "sourceHttp") {
      const imported = artifact.sourceImports?.sources.some((source) =>
        source.sourceId === request.sourceId
      ) === true;
      if (!imported) throw new Error("Function runtime broker source is not imported by this build.");
      if (!this.dataConnectionOperations?.runOperation) {
        throw new Error("Function source HTTP broker is unavailable.");
      }
      const tenant = requiredFunctionBrokerTenant(this.tenant);
      const response = await this.dataConnectionOperations.runOperation({
        operationType: "function_source_request",
        targetId: request.sourceId,
        payload: request.request,
        ...(actor ? { requestedBy: actor } : {}),
        ...tenant,
        sourceAccessMode: "operate"
      } as Parameters<NonNullable<DataConnectionService["runOperation"]>>[0], { signal });
      const operation = response.operation;
      const result = operation.sourceRequest;
      if (!result) throw new Error(operation.detail);
      return {
        status: result.statusCode ?? (operation.status === "completed" ? 200 : 502),
        headers: result.responseHeaders ?? {},
        body: result.responseBody,
        text: result.responseText
      };
    }
    if (!modelSource || modelSource.publication.buildId !== buildId || modelSource.publication.artifactSha256 !== artifactSha256
      || modelSource.publication.repositoryId !== build.repoId) {
      throw Object.assign(new Error("A verified immutable Function model publication is required."), {status: 403});
    }
    await modelSource.authorize();
    const imported = artifact.aliases?.models.some((model) => model.rid === request.modelId) === true;
    if (!imported) throw Object.assign(new Error("Function runtime broker model is not imported by this build."), {status: 403});
    return createFunctionLanguageModelCaller({
      appRoot: this.appRoot,
      storage: this.storage,
      persistence: this.persistence,
      modelResources: this.modelResources,
      tenant: this.tenant,
      actor: modelAccess?.actorId ?? actor,
      modelAccess,
      executionBudgetIdentity,
      authorizeModelSource: modelSource.authorize,
      signal
    })(request.modelId, request.operation, request.request);
  }

  async listChecks(repoId: string): Promise<FoundryCodeCheck[]> {
    return listFoundryCodeChecks(this.appRoot, repoId, this.storage, this.persistence, this.tenant);
  }

  async runChecks(
    repoId: string,
    actor: string,
    selection: Partial<Pick<CodeChecksRunRequest, "testPath" | "testName">> = {},
    authority?: CodeBuildAuthorityOptions
  ): Promise<CodeRunChecksResponse> {
    const prepared = await this.prepareSelectedSource(repoId, actor, authority?.sourceSnapshot, authority);
    const result = prepared
      ? await createFoundryCodeBuild(this.appRoot, repoId, {actor}, this.storage, this.persistence, this.tenant,
        prepared.dependency.ontology, prepared.dependency.dataConnections, prepared.dependency.logic,
        prepared.selected, {authorize: prepared.authorize})
      : await this.buildSelectedSource(repoId, actor, authority?.sourceSnapshot, authority);
    // Both static checks and actual Function tests consume this exact build,
    // never another concurrently completed build or a later workspace scan.
    const checks = await checksForValidationBuild(this.appRoot, this.storage, result.build, selection);
    await prepared?.authorize();
    return {...result, checks};
  }

  async startDebugSession(
    repoId: string,
    actor: string,
    request: CodeDebugStartRequest,
    authority?: CodeBuildAuthorityOptions
  ): Promise<CodeDebugSession> {
    const result = await this.buildSelectedSource(repoId, actor, undefined, authority);
    return startCodeBuildDebugSession(
      this.appRoot,
      this.storage,
      this.tenant,
      actor,
      repoId,
      result.build,
      request
    );
  }

  getDebugSession(sessionId: string, actor: string): CodeDebugSession {
    return getCodeBuildDebugSession(this.tenant, actor, sessionId);
  }

  commandDebugSession(
    sessionId: string,
    actor: string,
    command: CodeDebugCommand
  ): Promise<CodeDebugSession> {
    return commandCodeBuildDebugSession(this.tenant, actor, sessionId, command);
  }

  evaluateDebugSession(
    sessionId: string,
    actor: string,
    expression: string,
    frameId?: string
  ): Promise<CodeDebugEvaluateResponse> {
    return evaluateCodeBuildDebugSession(this.tenant, actor, sessionId, expression, frameId);
  }

  async previewTypescriptV2Migration(repoId: string): Promise<CodeTypescriptV2MigrationPreview> {
    const source = await listFoundryCodeBuildFiles(
      this.appRoot,
      repoId,
      this.storage,
      this.persistence,
      this.tenant
    );
    if (source.truncated) {
      throw new Error("TypeScript v2 migration preview exceeds the 2,000-file safety limit.");
    }
    return previewTypescriptV2Migration(repoId, source.files);
  }

  async getLineage(repoId: string): Promise<FoundryCodeLineage> {
    return getFoundryCodeLineage(this.appRoot, repoId, this.storage, this.persistence, this.tenant);
  }

  async preview(
    repoId: string,
    actor: string,
    request: CodePreviewRequest = {},
    authority?: CodeBuildAuthorityOptions
  ): Promise<FoundryCodePreview> {
    const repository = await getFoundryCodeRepo(
      this.appRoot,
      repoId,
      undefined,
      this.storage,
      this.persistence,
      this.tenant
    );
    if (repository.kind !== "function") {
      throw new FoundryCodeError(
        "Repository preview requires a Function repository. Dataset transforms must preview a governed source dataset instead of generated sample rows.",
        409
      );
    }
    const readSession = request.buildId && authority ? await this.openBuildRead(request.buildId,authority) : undefined;
    const build = request.buildId
      ? readSession?.build ?? await this.getBuild(request.buildId)
      : (await this.createBuild(repoId, actor, authority)).build;
    if (build.repoId !== repoId) {
      throw new FoundryCodeError("preview build does not belong to this repository", 409);
    }
    if (build.status !== "succeeded" || !build.artifact) {
      throw new FoundryCodeError("repository preview requires a successful immutable build", 409);
    }
    const entrypoint = build.artifact.entrypoints[0];
    if (!entrypoint) {
      throw new FoundryCodeError("repository preview build has no executable entrypoint", 409);
    }
    const execution = await this.executeBuild(build.buildId, {
      entrypoint,
      input: request.input ?? {},
      timeoutMs: 5_000
    }, actor, {
      expectedArtifactSha256: build.artifact.sha256,
      functionRuntime: codeBuildArtifactContainerRuntime(build.artifact, entrypoint)
    });
    if (execution.status !== "succeeded") {
      throw new FoundryCodeError(execution.error || "repository preview execution failed", 422);
    }
    const rows = previewRowsFromExecutionOutput(execution.output);
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    await readSession?.revalidate();
    return {
      ok: true,
      repoId,
      dataset: entrypoint,
      source: "build_execution",
      buildId: execution.buildId,
      artifactSha256: execution.artifactSha256,
      entrypoint,
      generatedAt: execution.completedAt,
      durationMs: execution.durationMs,
      columns,
      rows,
      logs: execution.logs
    };
  }

  async createProposal(
    repoId: string,
    request: CodeProposalCreateRequest,
    branchComparison?: CodeBranchComparison,
    validationBuild?: FoundryCodeBuildRecord,
    authority?:CodeBuildAuthorityOptions
  ): Promise<CodeProposalResponse> {
    if(authority&&validationBuild)await this.readBuild(validationBuild.buildId,authority);
    const result=await createFoundryCodeProposal(
      this.appRoot,
      repoId,
      request,
      this.storage,
      this.persistence,
      this.tenant,
      branchComparison,
      validationBuild
    );
    if(authority)await this.readProposal(repoId,result.proposal.proposalId,authority);return result;
  }

  async listProposals(repoId: string, limit = 100) {
    return listFoundryCodeProposals(this.appRoot, repoId, limit, this.storage, this.persistence, this.tenant);
  }

  async listProposalsForRepositories(repoIds: readonly string[], limit = 500) {
    return listFoundryCodeProposalsForRepositories(
      this.appRoot,
      repoIds,
      limit,
      this.storage,
      this.persistence,
      this.tenant
    );
  }

  async getProposal(repoId: string, proposalId: string) {
    return getFoundryCodeProposal(repoId, proposalId, this.storage, this.persistence, this.tenant);
  }

  private async openProposalRead(repoId:string,proposalId:string,authority:CodeBuildAuthorityOptions){
    if(!this.native)throw new FoundryCodeError("Native Code validation reader is unavailable",503);
    const proposal=structuredClone(await this.getProposal(repoId,proposalId)),authorizeCode=await openCodeRepositoryRead(await this.native.repositories.getRepository(repoId),this.native.projects,authority);
    if(!proposal.validationBuildId&&proposal.checks.length)throw new FoundryCodeError("Historical validation details have no verifiable build; rerun validation under current authority",409);
    const validation=proposal.validationBuildId?await this.openBuildRead(proposal.validationBuildId,authority):undefined;
    if(validation&&(validation.build.repoId!==repoId||validation.build.branch!==proposal.branch||validation.build.sourceCommitHash!==proposal.sourceCommitHash||validation.build.artifact?.sourceDigest!==proposal.validationSourceDigest))throw new FoundryCodeError("Proposal validation differs from its immutable source",409);
    const revalidate=async()=>{await validation?.revalidate();if(!isDeepStrictEqual(await this.getProposal(repoId,proposalId),proposal))throw new FoundryCodeError("Proposal changed during its metadata read",409);await authorizeCode();};
    await revalidate();return{proposal,revalidate};
  }
  async readProposal(repoId:string,proposalId:string,authority:CodeBuildAuthorityOptions={}){
    const session=await this.openProposalRead(repoId,proposalId,authority);await session.revalidate();return session.proposal;
  }
  async readProposals(repoId:string,limit=100,authority:CodeBuildAuthorityOptions={}){
    const proposals=await this.listProposals(repoId,limit),sessions=[];for(const proposal of proposals)sessions.push(await this.openProposalRead(repoId,proposal.proposalId,authority));for(const session of sessions)await session.revalidate();return sessions.map(session=>session.proposal);
  }
  async readProposalsForRepositories(repoIds:readonly string[],limit=500,authority:CodeBuildAuthorityOptions={}){
    const proposals=await this.listProposalsForRepositories(repoIds,limit),sessions=[];for(const proposal of proposals)sessions.push(await this.openProposalRead(proposal.repoId,proposal.proposalId,authority));for(const session of sessions)await session.revalidate();return sessions.map(session=>session.proposal);
  }

  async commentOnProposal(repoId: string, proposalId: string, request: CodeProposalCommentRequest) {
    return commentOnFoundryCodeProposal(repoId, proposalId, request, this.storage, this.persistence, this.tenant);
  }

  async reviewProposal(repoId: string, proposalId: string, request: CodeProposalReviewRequest) {
    return reviewFoundryCodeProposal(repoId, proposalId, request, this.storage, this.persistence, this.tenant);
  }

  assertProposalMergeAllowed(
    proposal: Awaited<ReturnType<CodeBuildService["getProposal"]>>,
    settings: CodeRepositorySettings,
    mode: CodeProposalMergeRequest["mode"]
  ) {
    assertFoundryCodeProposalMergeAllowed(proposal, settings, mode);
  }

  async completeProposalMerge(
    repoId: string,
    proposalId: string,
    request: CodeProposalMergeRequest,
    merge: CodeBranchMergeResult
  ): Promise<CodeProposalMergeResponse> {
    return completeFoundryCodeProposalMerge(
      repoId,
      proposalId,
      request,
      merge,
      this.storage,
      this.persistence,
      this.tenant
    );
  }
}

function requiredFunctionBrokerTenant(tenant: PlatformTenantScope): {
  organizationId: string;
  spaceId: string;
} {
  const organizationId = tenant.organizationId?.trim();
  const spaceId = tenant.spaceId?.trim();
  if (!organizationId || !spaceId) {
    throw new Error("Function runtime broker requires explicit tenant scope.");
  }
  return { organizationId, spaceId };
}

function validatedBuildObjectAggregation(
  value: Record<string, unknown>,
  properties: Array<{ id: string }>
): Omit<PlatformObjectAggregationRequest, "objectTypeId"> {
  const propertyIds = new Set(properties.map((property) => property.id));
  const grouping = (candidate: unknown, name: string) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new Error(`Function Object aggregation ${name} is invalid.`);
    }
    const item = candidate as Record<string, unknown>;
    if (typeof item.propertyId !== "string" || !propertyIds.has(item.propertyId)) {
      throw new Error(`Function Object aggregation ${name} property is not imported.`);
    }
    if (item.kind === "values" && (item.selection === "top" || item.selection === "exact")) {
      return candidate as NonNullable<PlatformObjectAggregationRequest["groupBy"]>;
    }
    if (
      item.kind === "temporal"
      && item.unit === "month"
      && (item.valueType === "date" || item.valueType === "timestamp")
    ) {
      return candidate as NonNullable<PlatformObjectAggregationRequest["groupBy"]>;
    }
    throw new Error(`Function Object aggregation ${name} is unsupported.`);
  };
  const metric = value.metric;
  if (
    !metric
    || typeof metric !== "object"
    || Array.isArray(metric)
    || (metric as Record<string, unknown>).operation !== "sum"
    || typeof (metric as Record<string, unknown>).propertyId !== "string"
    || !propertyIds.has((metric as Record<string, unknown>).propertyId as string)
  ) {
    throw new Error("Function Object aggregation metric is invalid or not imported.");
  }
  return {
    groupBy: grouping(value.groupBy, "groupBy"),
    ...(value.segmentBy ? { segmentBy: grouping(value.segmentBy, "segmentBy") } : {}),
    metric: {
      operation: "sum",
      propertyId: (metric as Record<string, unknown>).propertyId as string
    },
    limit: 1000
  };
}
