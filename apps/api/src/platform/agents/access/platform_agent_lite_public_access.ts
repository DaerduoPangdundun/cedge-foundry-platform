import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  PlatformAgentLiteAccessResponse,
  PlatformAgentLiteAppResponse,
  PlatformAgentLiteRunResponse,
  PlatformAgentLiteSessionFileRecord,
  PlatformAgentLiteSessionFilesResponse,
  PlatformAgentLiteSessionIngestJobResponse,
  PlatformAgentLiteSessionIngestJobSummary,
  PlatformAgentLiteSessionRecord,
  PlatformAgentLiteSessionResponse,
  PlatformAgentPublishedAppSummary,
  PlatformAgentRunRequest,
  PlatformAgentRunResponse,
  PlatformAgentSessionFileRecord,
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionIngestJobResponse,
  PlatformAgentSessionIngestJobSummary,
  PlatformAgentSessionRecord,
  PlatformAgentSessionResponse
} from "#shared/agents";
import {
  envValue,
  PLATFORM_AGENT_LITE_ACCESS_SECRET_ENV_FLAG
} from "../../../core/runtime/runtime_env.js";
import { configurePlatformAuthSessionSecret } from "../../identity/sessions/platform_auth_session_model.js";

export const PLATFORM_AGENT_LITE_ACCESS_TOKEN_HEADER = "x-agent-lite-access-token";
export const PLATFORM_AGENT_LITE_VISITOR_TOKEN_HEADER = "x-agent-lite-visitor-token";

const AGENT_LITE_ACCESS_TOKEN_PREFIX = "falt_v1_";
const AGENT_LITE_VISITOR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,256}$/;
const PUBLIC_AGENT_LITE_REQUEST = Symbol("platform-agent-lite-public-request");

export interface PlatformAgentLiteTenantScope {
  organizationId: string;
  spaceId: string;
}

type PublicAgentLiteRequestMarker = {
  [PUBLIC_AGENT_LITE_REQUEST]?: true;
};

function accessSecret(): string {
  return envValue(PLATFORM_AGENT_LITE_ACCESS_SECRET_ENV_FLAG)
    ?? configurePlatformAuthSessionSecret();
}

function accessTokenPayload(
  app: PlatformAgentPublishedAppSummary,
  tenantScope: PlatformAgentLiteTenantScope
): string {
  return JSON.stringify([
    "agent-lite-access",
    1,
    tenantScope.organizationId,
    tenantScope.spaceId,
    app.agentId,
    app.projectId,
    app.resourceId,
    app.resourceType,
    app.publishedBy,
    app.publishedAt
  ]);
}

export function platformAgentLiteAccessToken(
  app: PlatformAgentPublishedAppSummary,
  tenantScope: PlatformAgentLiteTenantScope,
  secret = accessSecret()
): string {
  const signature = createHmac("sha256", secret)
    .update(accessTokenPayload(app, tenantScope))
    .digest("base64url");
  return `${AGENT_LITE_ACCESS_TOKEN_PREFIX}${signature}`;
}

export function verifyPlatformAgentLiteAccessToken(
  app: PlatformAgentPublishedAppSummary,
  token: string | undefined,
  tenantScope: PlatformAgentLiteTenantScope,
  secret = accessSecret()
): boolean {
  const provided = token?.trim() ?? "";
  if (!provided.startsWith(AGENT_LITE_ACCESS_TOKEN_PREFIX) || provided.length > 256) return false;
  const expectedBuffer = Buffer.from(platformAgentLiteAccessToken(app, tenantScope, secret));
  const providedBuffer = Buffer.from(provided);
  return expectedBuffer.length === providedBuffer.length
    && timingSafeEqual(expectedBuffer, providedBuffer);
}

export function platformAgentLiteVisitorActor(
  app: PlatformAgentPublishedAppSummary,
  accessToken: string,
  visitorToken: string | undefined
): string | null {
  const visitor = visitorToken?.trim() ?? "";
  if (!AGENT_LITE_VISITOR_TOKEN_PATTERN.test(visitor)) return null;
  const digest = createHmac("sha256", accessToken)
    .update(JSON.stringify([app.agentId, app.projectId, app.resourceId, visitor]))
    .digest("hex")
    .slice(0, 32);
  return `agent-lite-public:${digest}`;
}

export function platformAgentLitePublisherCredentialActor(
  app: PlatformAgentPublishedAppSummary,
  tenantScope: PlatformAgentLiteTenantScope
): NonNullable<PlatformAgentRunRequest["credentialActor"]> {
  return {
    userId: app.publishedBy,
    organizationId: tenantScope.organizationId,
    spaceId: tenantScope.spaceId
  };
}

export function markPlatformAgentLitePublicRequest<T extends object>(request: T): T {
  Object.defineProperty(request, PUBLIC_AGENT_LITE_REQUEST, {
    configurable: false,
    enumerable: false,
    value: true,
    writable: false
  });
  return request;
}

export function isPlatformAgentLitePublicRequest(value: unknown): boolean {
  return Boolean(value)
    && typeof value === "object"
    && (value as PublicAgentLiteRequestMarker)[PUBLIC_AGENT_LITE_REQUEST] === true;
}

export function platformAgentLiteAccessResponse(
  app: PlatformAgentPublishedAppSummary,
  tenantScope: PlatformAgentLiteTenantScope,
  accessToken = platformAgentLiteAccessToken(app, tenantScope)
): PlatformAgentLiteAccessResponse {
  const liteUrl = `/foundry/?${new URLSearchParams({
    section: "agentStudio",
    agentView: "run",
    agentId: app.agentId,
    projectId: app.projectId,
    resourceId: app.resourceId,
    resourceType: app.resourceType,
    organizationId: tenantScope.organizationId,
    spaceId: tenantScope.spaceId
  }).toString()}#${new URLSearchParams({ accessToken }).toString()}`;
  return {
    ok: true,
    kind: "agent_lite_access",
    generatedAt: new Date().toISOString(),
    agentId: app.agentId,
    projectId: app.projectId,
    resourceId: app.resourceId,
    resourceType: app.resourceType,
    accessToken,
    liteUrl
  };
}

export function platformAgentLiteAppResponse(
  app: PlatformAgentPublishedAppSummary
): PlatformAgentLiteAppResponse {
  return {
    ok: true,
    kind: "agent_lite_app",
    generatedAt: new Date().toISOString(),
    app: {
      agentId: app.agentId,
      title: app.title,
      description: app.description,
      publishedAt: app.publishedAt
    }
  };
}

function platformAgentLiteSessionRecord(
  session: PlatformAgentSessionRecord
): PlatformAgentLiteSessionRecord {
  return {
    sessionId: session.sessionId,
    status: session.status,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    lastHeartbeatAt: session.lastHeartbeatAt,
    expiresAt: session.expiresAt,
    ttlSeconds: session.ttlSeconds
  };
}

function platformAgentLiteSessionFileRecord(
  file: PlatformAgentSessionFileRecord
): PlatformAgentLiteSessionFileRecord {
  return {
    fileId: file.fileId,
    fileName: file.fileName,
    ...(file.mimeType ? { mimeType: file.mimeType } : {}),
    sizeBytes: file.sizeBytes,
    status: file.status,
    createdAt: file.createdAt,
    updatedAt: file.updatedAt,
    ...(file.ingestJobId ? { ingestJobId: file.ingestJobId } : {}),
    ...(file.skippedReason ? { skippedReason: file.skippedReason } : {})
  };
}

function platformAgentLiteIngestJobSummary(
  job: PlatformAgentSessionIngestJobSummary
): PlatformAgentLiteSessionIngestJobSummary {
  const failed = Boolean(job.error || job.vectorStore?.error);
  return {
    jobId: job.jobId,
    status: job.status,
    requestedDocuments: job.requestedDocuments,
    ...(job.completedDocuments === undefined ? {} : { completedDocuments: job.completedDocuments }),
    ...(job.chunks === undefined ? {} : { chunks: job.chunks }),
    ...(job.embedded === undefined ? {} : { embedded: job.embedded }),
    ...(job.failedEmbeddings === undefined ? {} : { failedEmbeddings: job.failedEmbeddings }),
    ...(failed ? { error: "File indexing failed." } : {}),
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  };
}

export function platformAgentLiteSessionResponse(
  response: PlatformAgentSessionResponse
): PlatformAgentLiteSessionResponse {
  return {
    ok: true,
    kind: "agent_lite_session",
    generatedAt: response.generatedAt,
    agentId: response.agentId,
    session: platformAgentLiteSessionRecord(response.session)
  };
}

export function platformAgentLiteSessionFilesResponse(
  response: PlatformAgentSessionFilesResponse
): PlatformAgentLiteSessionFilesResponse {
  return {
    ok: true,
    kind: "agent_lite_session_files",
    generatedAt: response.generatedAt,
    agentId: response.agentId,
    sessionId: response.sessionId,
    session: platformAgentLiteSessionRecord(response.session),
    files: response.files.map(platformAgentLiteSessionFileRecord),
    total: response.total,
    queued: response.queued,
    skipped: response.skipped,
    ...(response.job ? { job: platformAgentLiteIngestJobSummary(response.job) } : {})
  };
}

export function platformAgentLiteSessionIngestJobResponse(
  response: PlatformAgentSessionIngestJobResponse
): PlatformAgentLiteSessionIngestJobResponse {
  return {
    ok: true,
    kind: "agent_lite_session_ingest_job",
    generatedAt: response.generatedAt,
    agentId: response.agentId,
    sessionId: response.sessionId,
    session: platformAgentLiteSessionRecord(response.session),
    job: platformAgentLiteIngestJobSummary(response.job)
  };
}

export function platformAgentLiteRunResponse(
  response: PlatformAgentRunResponse
): PlatformAgentLiteRunResponse {
  return {
    ok: true,
    kind: "agent_lite_run",
    generatedAt: response.generatedAt,
    runId: response.runId,
    status: response.status,
    answer: response.status === "completed"
      ? response.answer
      : "This Agent could not complete the request. Please try again later."
  };
}
