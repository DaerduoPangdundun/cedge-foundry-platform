import type {
  AgentAuditResult,
  AskRequest,
  AskResponse,
  PageEnvelope,
  RegisteredToolDescriptor,
  ToolboxDescriptor,
  ToolboxId,
  ToolResultRecord,
  ToolRunRequest,
  ToolRunResponse
} from "#shared";
// CEDGE-RL-PROVENANCE: FP-SDK-91C4E7B3 | Powered by Cedge Research Lab.
import { createProjectContext, type PlatformProjectContextOptions } from "./project_context.js";
import type { DeveloperApplicationRuntimeBindingResponse } from "#shared/developer-applications";
export type { PlatformProjectContext, PlatformProjectContextOptions } from "./project_context.js";
import type {
  AiDesignResponse,
  AiScenarioResponse,
  AiScenariosResponse,
  AiScenarioRunRecord,
  AiScenarioRunRecordResponse,
  AiScenarioRunRequest,
  AiScenarioRunResponse,
  AiScenarioRunsResponse
} from "#shared/ai";
import type {
  PlatformMemoryApprovalRequest,
  PlatformMemoryProposalCursor,
  PlatformMemoryProposalRecord,
  PlatformMemoryProposalRequest,
  PlatformMemoryRejectRequest,
  PlatformMemorySearchResponse,
  PlatformMemorySkillCursor,
  PlatformMemorySkillDescriptor,
  PlatformMemorySkillRecord,
  PlatformMemorySnapshot
} from "#shared/memory";
import type {
  ActionTypeDefinition,
  ActionTypeId,
  ActionTypeRegistryResponse,
  ActionTypeValidationRequest,
  ActionTypeValidationResponse,
  WriteDryRunResponse,
  WriteExecutionRequest,
  WriteExecutionResponse,
  WriteProposalApprovalRequest,
  WriteProposalRecord,
  WriteProposalListQuery,
  WriteProposalRejectRequest,
  WriteProposalRequest,
  WriteProposalResponse,
  WriteProposalTransitionResponse
} from "#shared/actions";
import type {
  DocumentContentBatchJobRecord,
  DocumentContentBatchJobsResponse,
  DocumentContentBatchRequest,
  DocumentContentBatchResponse,
  DocumentContentExtractRequest,
  DocumentContentExtractResponse,
  DocumentContentIndexResponse,
  DocumentContentSearchResponse
} from "#shared/content";
import type {
  DataConnectionOperationRequest,
  DataConnectionOperationResponse,
  DataConnectionOperationsResponse,
  DataConnectionRegistryResponse
} from "#shared/data-connection";
import type { AgentEvidencePackage } from "#shared/evidence";
import type {
  LogicEvalRunRecord,
  LogicEvalRunComparisonResponse,
  LogicEvalRunsResponse,
  LogicEvalSuiteRunRequest,
  LogicEvalSuiteRunResponse,
  LogicFunctionPreviewRequest,
  LogicFunctionPreviewResponse,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest,
  LogicFunctionRunResponse,
  LogicRegistryResponse,
  LogicRunsResponse
} from "#shared/logic";

export {
  PlatformNativeAuth,
  PlatformNativeAuthError
} from "./native_auth.js";
export type {
  PlatformNativeAuthOptions,
  PlatformNativeLoginCredentials,
  PlatformNativeRefreshCredential,
  PlatformNativeTokenStorage
} from "./native_auth.js";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { PlatformAgentSessions } from "./agent_sessions.js";
import type { PlatformAgentRunRequest, PlatformAgentRunResponse } from "#shared/agents";
export { PlatformAgentSessions } from "./agent_sessions.js";
import type {
  DeveloperApplicationAuthorizationClientTokenRequest,
  DeveloperApplicationTokenResponse
} from "#shared/developer-applications";
import type {
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecordResponse
} from "#shared/objects";

export interface PlatformClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  defaultHeaders?: Record<string, string>;
  accessToken?: string;
  tokenProvider?: () => string | Promise<string>;
  applicationToken?: string;
  applicationTokenProvider?: () => string | Promise<string>;
  approvalSecret?: string;
}

export type FoundryPlatformClientOptions = PlatformClientOptions;

export interface PlatformHealthResponse {
  ok: boolean;
  runtime?: string;
  sourceConnector?: string;
  llmConfigured?: boolean;
  approvalGateConfigured?: boolean;
  realWritesEnabled?: boolean;
  persistence?: unknown;
  [key: string]: unknown;
}

export interface PlatformSummaryResponse {
  ok?: boolean;
  kind?: string;
  generatedAt?: string;
  runtime?: string;
  sourceSystem?: string;
  [key: string]: unknown;
}

export interface PlatformToolboxesResponse {
  toolboxes: ToolboxDescriptor[];
}

export interface PlatformToolboxToolsResponse {
  toolbox?: ToolboxDescriptor;
  tools: RegisteredToolDescriptor[];
}

export interface PlatformToolResponse {
  tool: RegisteredToolDescriptor;
}

export interface PlatformOntologyConfigResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  configuration: OntologyRegistryResponse["configuration"];
  governance: OntologyRegistryResponse["governance"];
  gaps: string[];
  nextActions: string[];
}

export interface PlatformOntologyValidationResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  validation: OntologyRegistryResponse["configuration"]["validation"];
  configured: boolean;
  mode: OntologyRegistryResponse["configuration"]["mode"];
  files: OntologyRegistryResponse["configuration"]["files"];
}

export interface PlatformOntologyQueryResponse<T = unknown> {
  value: T;
  query: {
    apiName: string;
    ontologySpaceId: string;
    functionId: string;
    functionVersion: string;
    runId: string;
  };
}

export type FunctionsError<Name extends string, Value = {}> = {
  readonly name: Name;
  readonly value: Value;
};

export type FunctionsResult<
  Output,
  ErrorType extends FunctionsError<string, unknown>
> =
  | { readonly type: "ok"; readonly value: Output }
  | { readonly type: "err"; readonly error: ErrorType };

export function isOk<Output, ErrorType extends FunctionsError<string, unknown>>(
  result: FunctionsResult<Output, ErrorType>
): result is Extract<FunctionsResult<Output, ErrorType>, { type: "ok" }> {
  return result.type === "ok";
}

export function isErr<Output, ErrorType extends FunctionsError<string, unknown>>(
  result: FunctionsResult<Output, ErrorType>
): result is Extract<FunctionsResult<Output, ErrorType>, { type: "err" }> {
  return result.type === "err";
}

export type PlatformOntologyQueryStream<T = unknown> = AsyncGenerator<
  T,
  PlatformOntologyQueryResponse<never>["query"],
  void
>;

export interface PlatformToolResultResponse<T = unknown> {
  record: ToolResultRecord & {
    result: T;
  };
}

export interface PlatformEvidencePackageRequest {
  query: string;
  intent?: string;
  limit?: number;
  requiredEvidence?: string[];
  recommendedActions?: string[];
}

export type PlatformScenarioRunsResponse = AiScenarioRunsResponse;

export interface PlatformDocumentContentJobResponse {
  job: DocumentContentBatchJobRecord;
}

export type PlatformScenarioResponse = AiScenarioResponse;

export interface PlatformActionTypeResponse {
  ok: true;
  generatedAt: string;
  actionType: ActionTypeDefinition;
}

export interface PlatformActionTypeConfigResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  configuration: ActionTypeRegistryResponse["configuration"];
  governance: ActionTypeRegistryResponse["governance"];
  gaps: string[];
  nextActions: string[];
}

export interface PlatformActionTypeRegistryValidationResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  validation: ActionTypeRegistryResponse["configuration"]["validation"];
  configured: boolean;
  mode: ActionTypeRegistryResponse["configuration"]["mode"];
  files: ActionTypeRegistryResponse["configuration"]["files"];
}

export interface PlatformWriteProposalsResponse {
  proposals: WriteProposalRecord[];
}

export interface PlatformWriteProposalResponse {
  proposal: WriteProposalRecord;
}

export type PlatformMemoryProposalsResponse = PageEnvelope<
  PlatformMemoryProposalRecord,
  PlatformMemoryProposalCursor
>;

export interface PlatformMemoryProposalResponse {
  proposal: PlatformMemoryProposalRecord;
}

export type PlatformMemorySkillsResponse = PageEnvelope<
  PlatformMemorySkillDescriptor,
  PlatformMemorySkillCursor
>;

export interface PlatformMemorySkillResponse {
  skill: PlatformMemorySkillRecord;
}

export type FoundryPlatformHealthResponse = PlatformHealthResponse;
export type FoundryPlatformSummaryResponse = PlatformSummaryResponse;
export type FoundryPlatformToolboxesResponse = PlatformToolboxesResponse;
export type FoundryPlatformToolboxToolsResponse = PlatformToolboxToolsResponse;
export type FoundryPlatformToolResponse = PlatformToolResponse;
export type FoundryPlatformOntologyConfigResponse = PlatformOntologyConfigResponse;
export type FoundryPlatformOntologyValidationResponse = PlatformOntologyValidationResponse;
export type FoundryPlatformOntologyQueryResponse<T = unknown> = PlatformOntologyQueryResponse<T>;
export type FoundryPlatformToolResultResponse<T = unknown> = PlatformToolResultResponse<T>;
export type FoundryPlatformEvidencePackageRequest = PlatformEvidencePackageRequest;
export type FoundryPlatformScenarioRunsResponse = PlatformScenarioRunsResponse;
export type FoundryPlatformDocumentContentJobResponse = PlatformDocumentContentJobResponse;
export type FoundryPlatformScenarioResponse = PlatformScenarioResponse;
export type FoundryPlatformActionTypeResponse = PlatformActionTypeResponse;
export type FoundryPlatformActionTypeConfigResponse = PlatformActionTypeConfigResponse;
export type FoundryPlatformActionTypeRegistryValidationResponse = PlatformActionTypeRegistryValidationResponse;
export type FoundryPlatformWriteProposalsResponse = PlatformWriteProposalsResponse;
export type FoundryPlatformWriteProposalResponse = PlatformWriteProposalResponse;
export class PlatformApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly statusText: string,
    readonly body: unknown
  ) {
    super(message);
  }
}

export { PlatformApiError as FoundryPlatformApiError };

export interface PlatformOpenApiDocument {
  openapi: "3.1.0";
  info: { title: string; version: string; description?: string };
  paths: Record<string, Record<string, unknown>>;
  "x-foundry-contract-level": "route-inventory";
  "x-foundry-generated-operation-count": number;
  "x-foundry-unresolved-dynamic-prefix-count": number;
}

function trimBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("PlatformClient baseUrl must be an absolute HTTP(S) URL");
  }
  if (
    !["http:", "https:"].includes(parsed.protocol)
    || parsed.username
    || parsed.password
    || parsed.search
    || parsed.hash
  ) {
    throw new Error("PlatformClient baseUrl must be an absolute HTTP(S) URL without credentials, query, or fragment");
  }
  return trimmed;
}

export function appendQuery(path: string, values: Record<string, string | number | boolean | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function platformApiPath(path: string): string {
  if (!path.startsWith("/api/")) {
    throw new Error("Platform API paths must start with /api/");
  }
  return path;
}

export class PlatformClient {
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly defaultHeaders: Record<string, string>;
  private readonly tokenProvider?: () => string | Promise<string>;
  private readonly applicationTokenProvider?: () => string | Promise<string>;
  private readonly approvalSecret?: string;

  constructor(options: PlatformClientOptions) {
    this.baseUrl = trimBaseUrl(options?.baseUrl ?? "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.defaultHeaders = options.defaultHeaders ?? {};
    this.tokenProvider = options.tokenProvider ?? (options.accessToken ? () => options.accessToken! : undefined);
    this.applicationTokenProvider = options.applicationTokenProvider
      ?? (options.applicationToken ? () => options.applicationToken! : undefined);
    this.approvalSecret = options.approvalSecret;
  }

  project(projectId: string, options: PlatformProjectContextOptions = {}) {
    return createProjectContext(this, projectId, options);
  }

  async resolveApplicationBinding(applicationId: string, semver?: string): Promise<DeveloperApplicationRuntimeBindingResponse["binding"]> {
    if (!applicationId.trim() || (semver !== undefined && !semver.trim()))
      throw new Error("Application and optional version must be non-empty");
    const response = await this.request<DeveloperApplicationRuntimeBindingResponse>(appendQuery(
      `/api/developer-applications/${encodeURIComponent(applicationId)}/runtime-binding`, { semver }
    ));
    const binding = response?.binding;
    if (response?.ok !== true || response.kind !== "developer_application_runtime_binding"
      || !binding || binding.applicationId !== applicationId || (semver && binding.semver !== semver)
      || !binding.projectId || !binding.organizationId || !binding.spaceId
      || !binding.semver || !binding.snapshotSha256 || binding.selection?.scope !== "project")
      throw new Error("Foundry returned an invalid application binding");
    return structuredClone(binding);
  }

  async application(applicationId: string, options: { semver?: string } = {}) {
    const binding = await this.resolveApplicationBinding(applicationId, options.semver);
    for (const alias of binding.selection.resourceAliases ?? []) Object.freeze(alias);
    for (const value of Object.values(binding.selection)) {
      if (Array.isArray(value)) Object.freeze(value);
    }
    Object.freeze(binding.selection);
    Object.freeze(binding);
    const project = this.project(binding.projectId, {
      organizationId: binding.organizationId, spaceId: binding.spaceId,
    });
    return Object.freeze({ ...project, applicationBinding: binding,
      agentBinding(name: string) {
        const alias = binding.selection.resourceAliases?.find(item => item.name === name && item.kind === "agent");
        if (!alias?.agentId) throw new Error(`Published application Agent alias not found: ${name}`);
        const projectBinding = Object.freeze({ projectId: binding.projectId, resourceId: alias.resourceId, resourceType: "runtime-agent" as const });
        return Object.freeze({ ...projectBinding, projectBinding, agentId: alias.agentId,
          organizationId: binding.organizationId, spaceId: binding.spaceId });
      },
      resourceId(name: string, kind: "object_type" | "action_type" | "logic_function") {
        const matches = binding.selection.resourceAliases?.filter(alias => alias.name === name && alias.kind === kind) ?? [];
        if (matches.length !== 1) throw new Error(`Published application resource alias not found: ${name}`);
        return matches[0]!.resourceId;
      },
    });
  }

  async health(): Promise<PlatformHealthResponse> {
    return this.request("/api/health");
  }

  async openApi(): Promise<PlatformOpenApiDocument> {
    return this.request("/api/openapi.json");
  }

  async summary(): Promise<PlatformSummaryResponse> {
    return this.request("/api/summary");
  }

  async ask(request: AskRequest): Promise<AskResponse> {
    return this.request("/api/ask", { method: "POST", body: request });
  }

  async search(query: string, options: { limit?: number; kind?: string } = {}): Promise<{ query: string; results: unknown[] }> {
    return this.request(appendQuery("/api/search", { q: query, limit: options.limit, kind: options.kind }));
  }

  async searchDiagnostics(query: string, options: { limit?: number; kind?: string } = {}): Promise<unknown> {
    return this.request(appendQuery("/api/search/diagnostics", { q: query, limit: options.limit, kind: options.kind }));
  }

  async documentContentIndex(options: { candidateLimit?: number; includeIndexedCandidates?: boolean } = {}): Promise<DocumentContentIndexResponse> {
    return this.request(appendQuery("/api/document-content", {
      candidateLimit: options.candidateLimit,
      includeIndexedCandidates: options.includeIndexedCandidates
    }));
  }

  async extractDocumentContent(request: DocumentContentExtractRequest = {}): Promise<DocumentContentExtractResponse> {
    return this.request("/api/document-content/extract", { method: "POST", body: request });
  }

  async searchDocumentContent(query: string, limit = 8): Promise<DocumentContentSearchResponse> {
    return this.request(appendQuery("/api/document-content/search", { q: query, limit }));
  }

  async batchDocumentContent(request: DocumentContentBatchRequest = {}): Promise<DocumentContentBatchResponse> {
    return this.request("/api/document-content/batch", { method: "POST", body: request });
  }

  async listDocumentContentJobs(limit = 20): Promise<DocumentContentBatchJobsResponse> {
    return this.request(appendQuery("/api/document-content/jobs", { limit }));
  }

  async getDocumentContentJob(jobId: string): Promise<PlatformDocumentContentJobResponse> {
    return this.request(`/api/document-content/jobs/${encodeURIComponent(jobId)}`);
  }

  async ontologyRegistry(): Promise<OntologyRegistryResponse> {
    return this.request("/api/ontology");
  }

  async logicRegistry(): Promise<LogicRegistryResponse> {
    return this.request("/api/logic/functions");
  }

  async listLogicRuns(limit = 20): Promise<LogicRunsResponse> {
    return this.request(appendQuery("/api/logic/runs", { limit }));
  }

  async getLogicRun(runId: string): Promise<{ ok: true; run: LogicFunctionRunRecord }> {
    return this.request(`/api/logic/runs/${encodeURIComponent(runId)}`);
  }

  async runLogicFunction(
    request: LogicFunctionRunRequest,
    scope: Pick<PlatformObjectQueryRequest, "projectId" | "resourceId" | "resourceType"> = {}
  ): Promise<LogicFunctionRunResponse> {
    return this.request(appendQuery("/api/logic/runs", scope), { method: "POST", body: request });
  }

  async previewLogicFunction(request: LogicFunctionPreviewRequest): Promise<LogicFunctionPreviewResponse> {
    return this.request("/api/logic/previews", { method: "POST", body: request });
  }

  async listLogicEvalRuns(limit = 20): Promise<LogicEvalRunsResponse> {
    return this.request(appendQuery("/api/logic/eval-runs", { limit }));
  }

  async getLogicEvalRun(evalRunId: string): Promise<{ ok: true; evalRun: LogicEvalRunRecord }> {
    return this.request(`/api/logic/eval-runs/${encodeURIComponent(evalRunId)}`);
  }

  async compareLogicEvalRuns(candidateEvalRunId: string, baselineEvalRunId: string): Promise<LogicEvalRunComparisonResponse> {
    return this.request(appendQuery(`/api/logic/eval-runs/${encodeURIComponent(candidateEvalRunId)}/compare`, { baselineEvalRunId }));
  }

  async runLogicEvalSuite(request: LogicEvalSuiteRunRequest): Promise<LogicEvalSuiteRunResponse> {
    return this.request("/api/logic/eval-runs", { method: "POST", body: request });
  }

  async dataConnectionRegistry(): Promise<DataConnectionRegistryResponse> {
    return this.request("/api/data-connection");
  }

  async dataConnectionConfig(): Promise<{
    ok: boolean;
    kind: "data_connection_config_health";
    generatedAt: string;
    version: string;
    configuration: DataConnectionRegistryResponse["configuration"];
    governance: DataConnectionRegistryResponse["governance"];
  }> {
    return this.request("/api/data-connection/config");
  }

  async dataConnectionValidation(): Promise<{
    ok: boolean;
    kind: "data_connection_validation";
    generatedAt: string;
    version: string;
    validation: DataConnectionRegistryResponse["configuration"]["validation"];
    gaps: string[];
    nextActions: string[];
  }> {
    return this.request("/api/data-connection/validation");
  }

  async listDataConnectionOperations(limit = 30): Promise<DataConnectionOperationsResponse> {
    return this.request(appendQuery("/api/data-connection/operations", { limit }));
  }

  async runDataConnectionOperation(request: DataConnectionOperationRequest): Promise<DataConnectionOperationResponse> {
    return this.request("/api/data-connection/operations", { method: "POST", body: request });
  }

  async ontologyConfig(): Promise<PlatformOntologyConfigResponse> {
    return this.request("/api/ontology/config");
  }

  async ontologyValidation(): Promise<PlatformOntologyValidationResponse> {
    return this.request("/api/ontology/validation");
  }

  async executeOntologyQuery<T = unknown>(
    ontologySpaceId: string,
    apiName: string,
    parameters: Record<string, unknown>,
    options: { projectId?: string } = {}
  ): Promise<PlatformOntologyQueryResponse<T>> {
    const path = `/api/v2/ontologies/${encodeURIComponent(ontologySpaceId)}/queries/${encodeURIComponent(apiName)}/execute`;
    return this.request(appendQuery(path, { projectId: options.projectId }), {
      method: "POST",
      body: { parameters }
    });
  }

  async *executeStreamingOntologyQuery<T = unknown>(
    ontologySpaceId: string,
    apiName: string,
    parameters: Record<string, unknown>,
    options: { projectId?: string; signal?: AbortSignal } = {}
  ): PlatformOntologyQueryStream<T> {
    const path = `/api/v2/ontologies/${encodeURIComponent(ontologySpaceId)}/queries/${encodeURIComponent(apiName)}/executeStreaming`;
    const headers = await this.createRequestHeaders("text/event-stream");
    headers["content-type"] = "application/json";
    const response = await this.fetchImpl(`${this.baseUrl}${platformApiPath(appendQuery(path, { projectId: options.projectId }))}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ parameters }),
      signal: options.signal
    });
    if (!response.ok) {
      const text = await response.text();
      throw new PlatformApiError(
        `${response.status} ${response.statusText}`,
        response.status,
        response.statusText,
        parseResponseBody(text)
      );
    }
    if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
      throw new Error("Platform returned an invalid streaming Ontology query response");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let expectedIndex = 0;
    let completion: PlatformOntologyQueryResponse<never>["query"] | undefined;
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      buffer += decoder.decode(item.value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const event = parseServerSentEvent(frame);
        if (event.event === "chunk") {
          const chunk = event.data as { index?: unknown; value?: unknown };
          if (!Number.isInteger(chunk?.index) || chunk.index !== expectedIndex) {
            throw new Error("Platform returned an invalid streaming Ontology query sequence");
          }
          expectedIndex += 1;
          yield chunk.value as T;
        } else if (event.event === "complete") {
          const value = event.data as { query?: unknown };
          if (!isOntologyQueryIdentity(value?.query)) {
            throw new Error("Platform returned invalid streaming Ontology query completion evidence");
          }
          completion = value.query;
        } else if (event.event === "error") {
          const value = event.data as { error?: unknown; message?: unknown };
          const message = typeof value?.error === "string"
            ? value.error
            : typeof value?.message === "string"
              ? value.message
              : "Streaming Ontology query failed";
          throw new Error(message);
        }
        boundary = buffer.indexOf("\n\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) throw new Error("Platform returned a truncated streaming Ontology query response");
    if (!completion) throw new Error("Platform streaming Ontology query ended without completion evidence");
    return completion;
  }

  async queryObjects(request: PlatformObjectQueryRequest): Promise<PlatformObjectQueryResponse> {
    return this.request(appendQuery("/api/objects/query", {
      projectId: request.projectId,
      resourceId: request.resourceId,
      resourceType: request.resourceType,
      scope: request.scope
    }), { method: "POST", body: request });
  }

  async exchangeApplicationClientToken(
    applicationId: string,
    clientId: string,
    projectId: string,
    request: DeveloperApplicationAuthorizationClientTokenRequest
  ): Promise<DeveloperApplicationTokenResponse> {
    if (!applicationId.trim() || !clientId.trim() || !projectId.trim()) {
      throw new Error("Application, client and project identifiers are required");
    }
    return this.request(appendQuery(
      `/api/developer-applications/${encodeURIComponent(applicationId)}/authorization-clients/${encodeURIComponent(clientId)}/tokens`,
      { projectId }
    ), { method: "POST", body: request });
  }

  async getObject(
    objectTypeId: string,
    objectId: string,
    scope: Pick<PlatformObjectQueryRequest, "projectId" | "resourceId" | "resourceType" | "scope"> = {}
  ): Promise<PlatformObjectRecordResponse> {
    return this.request(appendQuery(
      `/api/objects/${encodeURIComponent(objectTypeId)}/${encodeURIComponent(objectId)}`,
      scope
    ));
  }

  async aiDesign(): Promise<AiDesignResponse> {
    return this.request("/api/ai/design");
  }

  async listActionTypes(): Promise<ActionTypeRegistryResponse> {
    return this.request("/api/action-types");
  }

  /** Session persistence and execution remain owned by Foundry. */
  async runPublishedAgent(agentId: string, request: PlatformAgentRunRequest): Promise<PlatformAgentRunResponse> {
    return this.request(appendQuery(`/api/agents/${encodeURIComponent(agentId)}/runs`, {
      projectId: request.projectId, resourceId: request.resourceId, resourceType: request.resourceType,
      organizationId: request.organizationId, spaceId: request.spaceId
    }), { method: "POST", body: request });
  }

  readonly agentSessions = new PlatformAgentSessions(<T>(path: string, options?: { method?: string; body?: unknown }) =>
    this.request<T>(path, options)
  );

  async actionTypeConfig(): Promise<PlatformActionTypeConfigResponse> {
    return this.request("/api/action-types/config");
  }

  async actionTypeRegistryValidation(): Promise<PlatformActionTypeRegistryValidationResponse> {
    return this.request("/api/action-types/validation");
  }

  async getActionType(actionTypeId: ActionTypeId | string, scope: Pick<PlatformObjectQueryRequest, "projectId" | "resourceId" | "resourceType"> = {}): Promise<PlatformActionTypeResponse> {
    return this.request(appendQuery(`/api/action-types/${encodeURIComponent(actionTypeId)}`, scope));
  }

  async validateActionType(
    actionTypeId: ActionTypeId | string,
    request: ActionTypeValidationRequest = {},
    scope: Pick<PlatformObjectQueryRequest, "projectId" | "resourceId" | "resourceType"> = {}
  ): Promise<ActionTypeValidationResponse> {
    return this.request(appendQuery(`/api/action-types/${encodeURIComponent(actionTypeId)}/validate`, scope), {
      method: "POST",
      body: request
    });
  }

  async listScenarios(): Promise<AiScenariosResponse> {
    return this.request("/api/ai/scenarios");
  }

  async getScenario(scenarioId: string): Promise<PlatformScenarioResponse> {
    return this.request(`/api/ai/scenarios/${encodeURIComponent(scenarioId)}`);
  }

  async listScenarioRuns(limit = 20): Promise<PlatformScenarioRunsResponse> {
    return this.request(appendQuery("/api/ai/scenario-runs", { limit }));
  }

  async runScenario(request: AiScenarioRunRequest): Promise<AiScenarioRunResponse> {
    return this.request("/api/ai/scenario-runs", { method: "POST", body: request });
  }

  async getScenarioRun(runId: string): Promise<AiScenarioRunRecordResponse> {
    return this.request(`/api/ai/scenario-runs/${encodeURIComponent(runId)}`);
  }

  async listToolboxes(): Promise<PlatformToolboxesResponse> {
    return this.request("/api/toolboxes");
  }

  async listToolboxTools(toolboxId: ToolboxId): Promise<PlatformToolboxToolsResponse> {
    return this.request(`/api/toolboxes/${encodeURIComponent(toolboxId)}/tools`);
  }

  async getTool(toolName: string): Promise<PlatformToolResponse> {
    return this.request(`/api/tools/${encodeURIComponent(toolName)}`);
  }

  async runTool(request: ToolRunRequest): Promise<ToolRunResponse> {
    return this.request("/api/tools/run", { method: "POST", body: request });
  }

  async buildEvidencePackage(request: PlatformEvidencePackageRequest): Promise<ToolRunResponse> {
    return this.runTool({
      name: "agent.evidence_package",
      input: request
    });
  }

  async getToolResult<T = unknown>(resultId: string): Promise<PlatformToolResultResponse<T>> {
    return this.request(`/api/tool-results/${encodeURIComponent(resultId)}`);
  }

  async getEvidencePackageResult(resultId: string): Promise<PlatformToolResultResponse<AgentEvidencePackage>> {
    return this.getToolResult<AgentEvidencePackage>(resultId);
  }

  async memorySnapshot(): Promise<PlatformMemorySnapshot> {
    return this.request("/api/memory");
  }

  async searchMemory(query: string): Promise<PlatformMemorySearchResponse> {
    return this.request(appendQuery("/api/memory/search", { q: query }));
  }

  async listMemorySkills(
    limit = 20,
    cursor?: PlatformMemorySkillCursor
  ): Promise<PlatformMemorySkillsResponse> {
    return this.request(appendQuery("/api/memory/skills", {
      limit,
      ...(cursor ? { cursorName: cursor.name } : {})
    }));
  }

  async getMemorySkill(name: string): Promise<PlatformMemorySkillResponse> {
    return this.request(`/api/memory/skills/${encodeURIComponent(name)}`);
  }

  async listMemoryProposals(
    limit = 20,
    cursor?: PlatformMemoryProposalCursor
  ): Promise<PlatformMemoryProposalsResponse> {
    return this.request(appendQuery("/api/memory/proposals", {
      limit,
      ...(cursor ? {
        cursorCreatedAt: cursor.createdAt,
        cursorProposalId: cursor.proposalId
      } : {})
    }));
  }

  async createMemoryProposal(request: PlatformMemoryProposalRequest): Promise<{ proposal: PlatformMemoryProposalRecord; audit: AgentAuditResult }> {
    return this.request("/api/memory/proposals", { method: "POST", body: request });
  }

  async approveMemoryProposal(
    proposalId: string,
    request: Partial<PlatformMemoryApprovalRequest> = {}
  ): Promise<{ proposal: PlatformMemoryProposalRecord; memory: unknown; audit: AgentAuditResult }> {
    return this.request(`/api/memory/proposals/${encodeURIComponent(proposalId)}/approve`, {
      method: "POST",
      body: {
        attestation: "decide_as_current_principal",
        comment: request.comment
      }
    });
  }

  async rejectMemoryProposal(
    proposalId: string,
    request: PlatformMemoryRejectRequest = {}
  ): Promise<{ proposal: PlatformMemoryProposalRecord; audit: AgentAuditResult }> {
    return this.request(`/api/memory/proposals/${encodeURIComponent(proposalId)}/reject`, {
      method: "POST",
      body: request
    });
  }

  async listWriteProposals(limit = 20, scope: Pick<WriteProposalRequest, "projectId" | "resourceId" | "resourceType" | "organizationId" | "spaceId"> = {}, query?: WriteProposalListQuery): Promise<PlatformWriteProposalsResponse> {
    return this.request(appendQuery("/api/proposals", { limit, ...scope, ...(query ? { query: JSON.stringify(query) } : {}) }));
  }

  async createWriteProposal(request: WriteProposalRequest): Promise<WriteProposalResponse> {
    return this.request(appendQuery("/api/proposals", {
      projectId: request.projectId,
      resourceId: request.resourceId,
      resourceType: request.resourceType
    }), { method: "POST", body: request });
  }

  async getWriteProposal(proposalId: string, scope: Pick<WriteProposalRequest, "projectId" | "resourceId" | "resourceType" | "organizationId" | "spaceId"> = {}): Promise<PlatformWriteProposalResponse> {
    return this.request(appendQuery(`/api/proposals/${encodeURIComponent(proposalId)}`, scope));
  }

  async approveWriteProposal(
    proposalId: string,
    request: Partial<WriteProposalApprovalRequest> = {}
  ): Promise<WriteProposalTransitionResponse> {
    return this.request(`/api/proposals/${encodeURIComponent(proposalId)}/approve`, {
      method: "POST",
      body: {
        approvalSecret: request.approvalSecret ?? this.approvalSecret,
        comment: request.comment
      }
    });
  }

  async rejectWriteProposal(
    proposalId: string,
    request: WriteProposalRejectRequest
  ): Promise<WriteProposalTransitionResponse> {
    return this.request(`/api/proposals/${encodeURIComponent(proposalId)}/reject`, {
      method: "POST",
      body: { ...request, attestation: "decide_as_current_principal" }
    });
  }

  async dryRunWriteProposal(proposalId: string): Promise<WriteDryRunResponse> {
    return this.request(`/api/proposals/${encodeURIComponent(proposalId)}/dry-run`, { method: "POST" });
  }

  async executeWriteProposal(proposalId: string, request: Partial<WriteExecutionRequest> = {}): Promise<WriteExecutionResponse> {
    return this.request(`/api/proposals/${encodeURIComponent(proposalId)}/execute`, {
      method: "POST",
      body: {
        approvalSecret: request.approvalSecret ?? this.approvalSecret,
        confirmRealWrite: request.confirmRealWrite,
        attestation: request.attestation
      }
    });
  }

  protected async request<T>(path: string, options: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
    const headers = await this.createRequestHeaders("application/json", options.headers);
    const init: RequestInit = {
      method: options.method ?? "GET",
      headers
    };
    if (options.body !== undefined) {
      headers["content-type"] ??= "application/json";
      init.body = JSON.stringify(options.body);
    }
    const response = await this.fetchImpl(`${this.baseUrl}${platformApiPath(path)}`, init);
    const text = await response.text();
    const body = parseResponseBody(text);
    if (!response.ok) {
      throw new PlatformApiError(`${response.status} ${response.statusText}`, response.status, response.statusText, body);
    }
    return body as T;
  }

  private async createRequestHeaders(
    accept: string,
    additional: Record<string, string> = {}
  ): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      accept,
      ...this.defaultHeaders,
      ...additional
    };
    const accessToken = await this.tokenProvider?.();
    if (accessToken && !headers.authorization && !headers.Authorization) {
      headers.authorization = `Bearer ${accessToken}`;
    }
    const applicationToken = await this.applicationTokenProvider?.();
    if (applicationToken && !headers["x-foundry-application-token"] && !headers["X-Foundry-Application-Token"]) {
      headers["x-foundry-application-token"] = applicationToken;
    }
    return headers;
  }
}

export class FoundryPlatformClient extends PlatformClient {}

function parseResponseBody(text: string): unknown {
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function parseServerSentEvent(frame: string): { event: string; data: unknown } {
  let event = "message";
  const data: string[] = [];
  for (const line of frame.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
  }
  try {
    return { event, data: JSON.parse(data.join("\n")) };
  } catch {
    throw new Error("Platform returned invalid streaming Ontology query event data");
  }
}

function isOntologyQueryIdentity(
  value: unknown
): value is PlatformOntologyQueryResponse<never>["query"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return [
    "apiName",
    "ontologySpaceId",
    "functionId",
    "functionVersion",
    "runId"
  ].every((key) => typeof candidate[key] === "string" && candidate[key] !== "");
}
