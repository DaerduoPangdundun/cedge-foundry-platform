import type {
  DeveloperApplicationAuthorizationClientCreateRequest,
  DeveloperApplicationAuthorizationClientCredentialApiResponse,
  DeveloperApplicationAuthorizationClientResponse,
  DeveloperApplicationAuthorizationClientsResponse,
  DeveloperApplicationArchiveRequest,
  DeveloperApplicationBindingsResponse,
  DeveloperApplicationBindingCreateRequest,
  DeveloperApplicationBindingResponse,
  DeveloperApplicationCreateRequest,
  DeveloperApplicationLongLivedTokenCreateRequest,
  DeveloperApplicationLongLivedTokenCredentialApiResponse,
  DeveloperApplicationLongLivedTokenResponse,
  DeveloperApplicationLongLivedTokensResponse,
  DeveloperApplicationMarketplacePackage,
  DeveloperApplicationHostingAssetResponse,
  DeveloperApplicationHostingAssetsResponse,
  DeveloperApplicationRecord,
  DeveloperApplicationResourceSelection,
  DeveloperApplicationResponse,
  DeveloperApplicationTokenIssueRequest,
  DeveloperApplicationTokenResponse,
  DeveloperApplicationUpdateRequest,
  DeveloperApplicationsResponse,
  DeveloperApplicationValidationResponse,
  DeveloperApplicationUsageResponse,
  OsdkGenerationResponse,
  OsdkCompatibilityAuditResponse,
  OsdkVersionsResponse
} from "#shared/developer-applications";
import type { CodeProjectContext, CodeRepositoryCreateResult } from "#shared/code";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { LogicRegistryResponse } from "#shared/logic";
import type { McpToolSurfaceResponse } from "#shared/mcp";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformProjectListResponse, PlatformProjectRecord, PlatformProjectResponse } from "#shared/projects";
import { ApiError, apiDelete, apiFetch, apiGet, apiPatch, apiPost, apiPut } from "../../shared/api";
import { loadPlatformMcpTools } from "../../shared/platform-mcp";
import { collectCursorPages } from "../../shared/cursorPagination";
import { mapWithConcurrency } from "../../shared/mapWithConcurrency";

const DEVELOPER_CONSOLE_PROJECT_PAGE_LIMIT = 100;
const DEVELOPER_CONSOLE_PROJECT_MAX_ITEMS = 10_000;
const DEVELOPER_CONSOLE_PROJECT_CONCURRENCY = 8;
const DEVELOPER_APPLICATION_PAGE_LIMIT = 500;

export type DeveloperConsoleCatalog = {
  applications: DeveloperApplicationRecord[];
  projects: PlatformProjectRecord[];
  unavailableProjectIds: string[];
};

export type DeveloperApplicationOperations = {
  bindings: DeveloperApplicationBindingsResponse["bindings"];
  clients: DeveloperApplicationAuthorizationClientsResponse["clients"];
  longLivedTokens: DeveloperApplicationLongLivedTokensResponse["tokens"];
  hostingAssets: DeveloperApplicationHostingAssetsResponse["assets"];
  usage: DeveloperApplicationUsageResponse["usage"];
  versions: OsdkVersionsResponse["versions"];
};

export type DeveloperApplicationResourceCatalog = {
  actions: ActionTypeRegistryResponse;
  logic: LogicRegistryResponse;
  ontology: OntologyRegistryResponse;
};

export async function loadDeveloperConsoleCatalog(signal?: AbortSignal, projectId?: string): Promise<DeveloperConsoleCatalog> {
  let projects: PlatformProjectRecord[];
  if (projectId) {
    const response = await apiGet<PlatformProjectResponse>(`/api/projects/${encodeURIComponent(projectId)}`, { signal });
    if (!response.project || response.project.projectId !== projectId) {
      throw new Error(`Project ${projectId} was not found`);
    }
    projects = [response.project];
  } else {
    const projectDirectory = await collectCursorPages<PlatformProjectListResponse, string, PlatformProjectRecord>({
      context: "Developer Console project directory",
      cursorKey: (cursor) => cursor,
      itemKey: (project) => project.projectId,
      items: (page) => page.items,
      loadPage: (cursor, requestSignal) => {
        const query = new URLSearchParams({
          limit: String(DEVELOPER_CONSOLE_PROJECT_PAGE_LIMIT),
          status: "active"
        });
        if (cursor) query.set("cursor", cursor);
        return apiGet<PlatformProjectListResponse>(`/api/projects?${query.toString()}`, {
          signal: requestSignal
        });
      },
      maxItems: DEVELOPER_CONSOLE_PROJECT_MAX_ITEMS,
      nextCursor: (page) => page.page.nextCursor,
      signal
    });
    projects = projectDirectory.items;
  }
  const results = await mapWithConcurrency(
    projects,
    DEVELOPER_CONSOLE_PROJECT_CONCURRENCY,
    async (project) => {
      try {
        const response = await apiGet<DeveloperApplicationsResponse>(
          `/api/developer-applications?projectId=${encodeURIComponent(project.projectId)}&limit=${DEVELOPER_APPLICATION_PAGE_LIMIT}`,
          { signal }
        );
        const incomplete = response.total > response.applications.length
          || response.applications.length >= DEVELOPER_APPLICATION_PAGE_LIMIT;
        return { incomplete, response } as const;
      } catch (error) {
        signal?.throwIfAborted();
        return { error } as const;
      }
    }
  );
  const unavailableProjectIds: string[] = [];
  const applications = results.flatMap((result, index) => {
    const response = "response" in result ? result.response : undefined;
    if (!response) {
      unavailableProjectIds.push(projects[index]?.projectId ?? "unknown");
      return [];
    }
    if (result.incomplete) unavailableProjectIds.push(projects[index]?.projectId ?? "unknown");
    return response.applications.filter((application) => application.projectId === projects[index]?.projectId);
  });
  applications.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  return { applications, projects, unavailableProjectIds };
}

export async function createDeveloperApplication(input: DeveloperApplicationCreateRequest): Promise<DeveloperApplicationRecord> {
  const response = await apiPost<DeveloperApplicationResponse>("/api/developer-applications", input);
  if (!response.application) throw new Error("Developer Application creation returned no application");
  return response.application;
}

export async function loadDeveloperApplicationOperations(
  application: DeveloperApplicationRecord,
  signal?: AbortSignal
): Promise<DeveloperApplicationOperations> {
  const query = `projectId=${encodeURIComponent(application.projectId)}`;
  const base = `/api/developer-applications/${encodeURIComponent(application.applicationId)}`;
  const [versions, clients, bindings, longLivedTokens, hostingAssets, usage] = await Promise.all([
    apiGet<OsdkVersionsResponse>(`${base}/sdk-versions?${query}&limit=100`, { signal }),
    apiGet<DeveloperApplicationAuthorizationClientsResponse>(`${base}/authorization-clients?${query}&limit=100`, { signal }),
    apiGet<DeveloperApplicationBindingsResponse>(`${base}/bindings?${query}&limit=100`, { signal }),
    apiGet<DeveloperApplicationLongLivedTokensResponse>(`${base}/long-lived-tokens?${query}&limit=100`, { signal }),
    apiGet<DeveloperApplicationHostingAssetsResponse>(`${base}/hosting-assets?${query}&limit=100`, { signal }),
    apiGet<DeveloperApplicationUsageResponse>(`${base}/usage?${query}&limit=100`, { signal })
  ]);
  return {
    bindings: bindings.bindings,
    clients: clients.clients,
    longLivedTokens: longLivedTokens.tokens,
    hostingAssets: hostingAssets.assets,
    usage: usage.usage,
    versions: versions.versions
  };
}

export async function loadDeveloperApplicationResourceCatalog(
  application: DeveloperApplicationRecord,
  signal?: AbortSignal
): Promise<DeveloperApplicationResourceCatalog> {
  return loadDeveloperApplicationResourceCatalogForProject(application.projectId, signal);
}

export async function loadDeveloperApplicationResourceCatalogForProject(
  projectIdValue: string,
  signal?: AbortSignal
): Promise<DeveloperApplicationResourceCatalog> {
  const projectId = encodeURIComponent(projectIdValue);
  const [ontology, actions, logic] = await Promise.all([
    apiGet<OntologyRegistryResponse>(`/api/ontology?projectId=${projectId}`, { signal }),
    apiGet<ActionTypeRegistryResponse>(`/api/action-types?projectId=${projectId}`, { signal }),
    apiGet<LogicRegistryResponse>(`/api/logic/functions?projectId=${projectId}`, { signal })
  ]);
  return { actions, logic, ontology };
}

export function loadDeveloperApplicationMcpTools(
  application: DeveloperApplicationRecord,
  signal?: AbortSignal
): Promise<McpToolSurfaceResponse> {
  return loadPlatformMcpTools(application.projectId, signal);
}

export async function replaceDeveloperApplicationResources(
  application: DeveloperApplicationRecord,
  resources: DeveloperApplicationResourceSelection
): Promise<DeveloperApplicationRecord> {
  const response = await apiPut<DeveloperApplicationResponse>(
    `${developerApplicationBasePath(application)}/resources?${developerApplicationProjectQuery(application)}`,
    { expectedRevision: application.revision, resources }
  );
  if (!response.application) throw new Error("Developer Application resource update returned no application");
  return response.application;
}

export async function updateDeveloperApplication(
  application: DeveloperApplicationRecord,
  input: Omit<DeveloperApplicationUpdateRequest, "expectedRevision">
): Promise<DeveloperApplicationRecord> {
  const response = await apiPatch<DeveloperApplicationResponse>(
    `${developerApplicationBasePath(application)}?${developerApplicationProjectQuery(application)}`,
    { expectedRevision: application.revision, ...input }
  );
  if (!response.application) throw new Error("Developer Application update returned no application");
  return response.application;
}

export async function archiveDeveloperApplication(
  application: DeveloperApplicationRecord
): Promise<DeveloperApplicationRecord> {
  const request: DeveloperApplicationArchiveRequest = { expectedRevision: application.revision };
  const response = await apiPost<DeveloperApplicationResponse>(
    `${developerApplicationBasePath(application)}/archive?${developerApplicationProjectQuery(application)}`,
    request
  );
  if (!response.application) throw new Error("Developer Application archive returned no application");
  return response.application;
}

export async function validateDeveloperApplication(
  application: DeveloperApplicationRecord
): Promise<DeveloperApplicationValidationResponse["validation"]> {
  const path = `${developerApplicationBasePath(application)}/validate?${developerApplicationProjectQuery(application)}`;
  try {
    return (await apiPost<DeveloperApplicationValidationResponse>(path)).validation;
  } catch (error) {
    if (error instanceof ApiError && isDeveloperApplicationValidationResponse(error.body)) {
      return error.body.validation;
    }
    throw error;
  }
}

export async function generateDeveloperApplicationSdk(
  application: DeveloperApplicationRecord,
  semver: string
): Promise<NonNullable<OsdkGenerationResponse["generation"]>> {
  const response = await apiPost<OsdkGenerationResponse>(
    `${developerApplicationBasePath(application)}/sdk-generations?${developerApplicationProjectQuery(application)}`,
    {
      semver,
      expectedApplicationRevision: application.revision,
      idempotencyKey: `developer-console-${application.applicationId}-${semver}-${Date.now()}`
    }
  );
  if (!response.generation) throw new Error("OSDK generation returned no generation record");
  return response.generation;
}

export async function createDeveloperApplicationAuthorizationClient(
  application: DeveloperApplicationRecord,
  input: DeveloperApplicationAuthorizationClientCreateRequest
): Promise<DeveloperApplicationAuthorizationClientCredentialApiResponse["credential"]> {
  const response = await apiPost<DeveloperApplicationAuthorizationClientCredentialApiResponse>(
    `${developerApplicationBasePath(application)}/authorization-clients?${developerApplicationProjectQuery(application)}`,
    input
  );
  return response.credential;
}

export async function createDeveloperApplicationCodeRepository(
  application: DeveloperApplicationRecord,
  input: { name: string; templateId: string; projectContext: CodeProjectContext }
): Promise<{ binding: DeveloperApplicationBindingResponse["binding"]; repository: CodeRepositoryCreateResult["repo"] }> {
  const repositoryResult = await apiPost<CodeRepositoryCreateResult>("/api/code/repos", {
    kind: "application",
    name: input.name,
    templateId: input.templateId,
    projectContext: input.projectContext
  });
  try {
    const bindingInput: DeveloperApplicationBindingCreateRequest = {
      kind: "code_repository",
      targetResourceId: repositoryResult.repo.resourceId ?? repositoryResult.repo.repoId
    };
    const bindingResponse = await apiPost<DeveloperApplicationBindingResponse>(
      `${developerApplicationBasePath(application)}/bindings?${developerApplicationProjectQuery(application)}`,
      bindingInput
    );
    return { binding: bindingResponse.binding, repository: repositoryResult.repo };
  } catch (error) {
    throw new Error(`Code repository was created but could not be bound to the application: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

export async function createDeveloperApplicationBinding(
  application: DeveloperApplicationRecord,
  input: DeveloperApplicationBindingCreateRequest
): Promise<DeveloperApplicationBindingResponse["binding"]> {
  const response = await apiPost<DeveloperApplicationBindingResponse>(
    `${developerApplicationBasePath(application)}/bindings?${developerApplicationProjectQuery(application)}`,
    input
  );
  return response.binding;
}

export async function removeDeveloperApplicationBinding(
  application: DeveloperApplicationRecord,
  bindingId: string
): Promise<DeveloperApplicationBindingResponse["binding"]> {
  const response = await apiDelete<DeveloperApplicationBindingResponse>(
    `${developerApplicationBasePath(application)}/bindings/${encodeURIComponent(bindingId)}?${developerApplicationProjectQuery(application)}`
  );
  return response.binding;
}

export async function issueDeveloperApplicationToken(
  application: DeveloperApplicationRecord,
  input: DeveloperApplicationTokenIssueRequest = {}
): Promise<DeveloperApplicationTokenResponse["token"]> {
  const response = await apiPost<DeveloperApplicationTokenResponse>(
    `${developerApplicationBasePath(application)}/tokens?${developerApplicationProjectQuery(application)}`,
    input
  );
  return response.token;
}

export async function createDeveloperApplicationLongLivedToken(
  application: DeveloperApplicationRecord,
  input: DeveloperApplicationLongLivedTokenCreateRequest
): Promise<DeveloperApplicationLongLivedTokenCredentialApiResponse["credential"]> {
  const response = await apiPost<DeveloperApplicationLongLivedTokenCredentialApiResponse>(
    `${developerApplicationBasePath(application)}/long-lived-tokens?${developerApplicationProjectQuery(application)}`,
    input
  );
  return response.credential;
}

export async function revokeDeveloperApplicationLongLivedToken(
  application: DeveloperApplicationRecord,
  tokenId: string
): Promise<DeveloperApplicationLongLivedTokenResponse["token"]> {
  const response = await apiDelete<DeveloperApplicationLongLivedTokenResponse>(
    `${developerApplicationBasePath(application)}/long-lived-tokens/${encodeURIComponent(tokenId)}?${developerApplicationProjectQuery(application)}`
  );
  return response.token;
}

export async function uploadDeveloperApplicationHostingAsset(
  application: DeveloperApplicationRecord,
  file: File
): Promise<DeveloperApplicationHostingAssetResponse["asset"]> {
  const path = `${developerApplicationBasePath(application)}/hosting-assets?${developerApplicationProjectQuery(application)}`;
  const formData = new FormData();
  formData.append("file", file, file.name);
  const response = await apiFetch(path, {
    method: "POST",
    body: formData
  });
  const responseBody = await response.json() as DeveloperApplicationHostingAssetResponse | { error?: string };
  if (!response.ok) throw new ApiError("error" in responseBody && responseBody.error ? responseBody.error : `${path} returned ${response.status}`, response.status, responseBody);
  return (responseBody as DeveloperApplicationHostingAssetResponse).asset;
}

export async function deployDeveloperApplicationHostingAsset(
  application: DeveloperApplicationRecord,
  assetId: string
): Promise<DeveloperApplicationHostingAssetResponse["asset"]> {
  const response = await apiPost<DeveloperApplicationHostingAssetResponse>(
    `${developerApplicationBasePath(application)}/hosting-assets/${encodeURIComponent(assetId)}/deploy?${developerApplicationProjectQuery(application)}`
  );
  return response.asset;
}

export function exportDeveloperApplicationMarketplacePackage(
  application: DeveloperApplicationRecord
): Promise<DeveloperApplicationMarketplacePackage> {
  return apiGet<DeveloperApplicationMarketplacePackage>(
    `${developerApplicationBasePath(application)}/marketplace-package?${developerApplicationProjectQuery(application)}`
  );
}

export async function auditDeveloperApplicationCompatibility(
  application: DeveloperApplicationRecord,
  semver: string
): Promise<OsdkCompatibilityAuditResponse["audit"]> {
  const response = await apiPost<OsdkCompatibilityAuditResponse>(
    `${developerApplicationBasePath(application)}/sdk-versions/${encodeURIComponent(semver)}/compatibility-audits?${developerApplicationProjectQuery(application)}`
  );
  return response.audit;
}

export function developerApplicationHostingPreviewUrl(
  application: DeveloperApplicationRecord,
  assetId: string
): string {
  return `${developerApplicationBasePath(application)}/hosting-assets/${encodeURIComponent(assetId)}/files?${developerApplicationProjectQuery(application)}&path=index.html`;
}

export async function approveDeveloperApplicationHostingDomain(
  application: DeveloperApplicationRecord
): Promise<DeveloperApplicationRecord> {
  const response = await apiPost<DeveloperApplicationResponse>(
    `${developerApplicationBasePath(application)}/hosting-domain/approve?${developerApplicationProjectQuery(application)}`
  );
  if (!response.application) throw new Error("Domain approval returned no application");
  return response.application;
}

export async function rotateDeveloperApplicationAuthorizationClient(
  application: DeveloperApplicationRecord,
  clientId: string
): Promise<DeveloperApplicationAuthorizationClientCredentialApiResponse["credential"]> {
  const response = await apiPost<DeveloperApplicationAuthorizationClientCredentialApiResponse>(
    `${developerApplicationBasePath(application)}/authorization-clients/${encodeURIComponent(clientId)}/rotate?${developerApplicationProjectQuery(application)}`
  );
  return response.credential;
}

export async function revokeDeveloperApplicationAuthorizationClient(
  application: DeveloperApplicationRecord,
  clientId: string
): Promise<DeveloperApplicationAuthorizationClientResponse["client"]> {
  const response = await apiDelete<DeveloperApplicationAuthorizationClientResponse>(
    `${developerApplicationBasePath(application)}/authorization-clients/${encodeURIComponent(clientId)}?${developerApplicationProjectQuery(application)}`
  );
  return response.client;
}

export function developerApplicationArtifactPath(
  application: DeveloperApplicationRecord,
  semver: string,
  language: "typescript" | "python" | "java"
): string {
  return `/api/developer-applications/${encodeURIComponent(application.applicationId)}/sdk-versions/${encodeURIComponent(semver)}/artifacts/${language}?projectId=${encodeURIComponent(application.projectId)}`;
}

function developerApplicationBasePath(application: DeveloperApplicationRecord): string {
  return `/api/developer-applications/${encodeURIComponent(application.applicationId)}`;
}

function developerApplicationProjectQuery(application: DeveloperApplicationRecord): string {
  return `projectId=${encodeURIComponent(application.projectId)}`;
}

function isDeveloperApplicationValidationResponse(value: unknown): value is DeveloperApplicationValidationResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<DeveloperApplicationValidationResponse>;
  return candidate.kind === "developer_application_validation" && Boolean(candidate.validation);
}
