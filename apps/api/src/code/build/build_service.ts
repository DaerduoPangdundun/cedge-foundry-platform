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
  listFoundryCodeProposals,
  previewFoundryCodeDataset,
  reviewFoundryCodeProposal
} from "../core/foundry_code.js";
import type {
  CodeBuildExecuteRequest,
  CodeBuildExecutionResponse,
  CodeBuildResponse,
  CodeChecksRunRequest,
  CodeDebugCommand,
  CodeDebugEvaluateResponse,
  CodeDebugSession,
  CodeDebugStartRequest,
  CodeBranchMergeResult,
  CodeBranchComparison,
  CodeProposalCommentRequest,
  CodeProposalCreateRequest,
  CodeProposalMergeRequest,
  CodeProposalMergeResponse,
  CodeProposalResponse,
  CodeProposalReviewRequest,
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
  listFoundryCodeBuildFiles,
  saveFoundryCodeFile
} from "../repositories/foundry_code_repositories.js";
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
    private readonly logic?: Pick<PlatformLogicService, "registry" | "runFunction">
  ) {}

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

  listBuilds(repoId?: string, limit = 20): Promise<FoundryCodeBuildRecord[]> {
    return listFoundryCodeBuilds(this.appRoot, { repoId, limit }, this.storage, this.persistence, this.tenant);
  }

  async getBuild(buildId: string): Promise<FoundryCodeBuildRecord> {
    return getFoundryCodeBuild(this.appRoot, buildId, this.storage, this.persistence, this.tenant);
  }

  async createBuild(repoId: string, actor: string): Promise<CodeBuildResponse> {
    return createFoundryCodeBuild(
      this.appRoot,
      repoId,
      { actor },
      this.storage,
      this.persistence,
      this.tenant,
      this.ontology?.(),
      await this.dataConnections?.(),
      await this.logic?.registry(this.tenant)
    );
  }

  async executeBuild(
    buildId: string,
    request: CodeBuildExecuteRequest,
    actor?: string,
    options: CodeBuildExecutionOptions = {}
  ): Promise<CodeBuildExecutionResponse> {
    const build = await this.getBuild(buildId);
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
      actor,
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
            : {})
      }
    );
  }

  async executeFunctionRuntimeBroker(
    buildId: string,
    artifactSha256: string,
    request: FunctionRuntimeBrokerRequest,
    actor?: string,
    signal?: AbortSignal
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
    const imported = artifact.aliases?.models.some((model) => model.rid === request.modelId) === true;
    if (!imported) throw new Error("Function runtime broker model is not imported by this build.");
    return createFunctionLanguageModelCaller({
      appRoot: this.appRoot,
      storage: this.storage,
      persistence: this.persistence,
      modelResources: this.modelResources,
      tenant: this.tenant,
      actor,
      signal
    })(request.modelId, request.operation, request.request);
  }

  async listChecks(repoId: string): Promise<FoundryCodeCheck[]> {
    return listFoundryCodeChecks(this.appRoot, repoId, this.storage, this.persistence, this.tenant);
  }

  async runChecks(
    repoId: string,
    actor: string,
    selection: Partial<Pick<CodeChecksRunRequest, "testPath" | "testName">> = {}
  ): Promise<CodeRunChecksResponse> {
    const result = await createFoundryCodeBuild(
      this.appRoot,
      repoId,
      { actor },
      this.storage,
      this.persistence,
      this.tenant,
      this.ontology?.(),
      await this.dataConnections?.()
    );
    return {
      ...result,
      checks: await listFoundryCodeChecks(
        this.appRoot,
        repoId,
        this.storage,
        this.persistence,
        this.tenant,
        selection
      )
    };
  }

  async startDebugSession(
    repoId: string,
    actor: string,
    request: CodeDebugStartRequest
  ): Promise<CodeDebugSession> {
    const result = await createFoundryCodeBuild(
      this.appRoot,
      repoId,
      { actor },
      this.storage,
      this.persistence,
      this.tenant,
      this.ontology?.(),
      await this.dataConnections?.()
    );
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

  async preview(repoId: string, dataset?: string): Promise<FoundryCodePreview> {
    return previewFoundryCodeDataset(this.appRoot, repoId, dataset, this.storage, this.persistence, this.tenant);
  }

  async createProposal(
    repoId: string,
    request: CodeProposalCreateRequest,
    branchComparison?: CodeBranchComparison
  ): Promise<CodeProposalResponse> {
    return createFoundryCodeProposal(
      this.appRoot,
      repoId,
      request,
      this.storage,
      this.persistence,
      this.tenant,
      branchComparison
    );
  }

  async listProposals(repoId: string, limit = 100) {
    return listFoundryCodeProposals(this.appRoot, repoId, limit, this.storage, this.persistence, this.tenant);
  }

  async getProposal(repoId: string, proposalId: string) {
    return getFoundryCodeProposal(repoId, proposalId, this.storage, this.persistence, this.tenant);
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
