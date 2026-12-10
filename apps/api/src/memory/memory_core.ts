import {bindMemoryChunkAuthority} from "./retrieval/memory_runtime_authority.js";
import type {MemoryIngestAdmission, MemorySourceSeal, MemoryChunkSourceProof, GovernedMemoryChunk} from "./retrieval/memory_runtime_authority.js";

import { randomUUID, timingSafeEqual } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type {
  AgentAuditResult
} from "#shared";
import type {
  PlatformMemoryApprovalRequest,
  PlatformMemoryEntry,
  PlatformLongTurnMemoryAccessScope,
  PlatformLongTurnMemoryChunk,
  PlatformLongTurnMemoryDocumentInput,
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobDrainResponse,
  PlatformLongTurnMemoryIngestJobMetricsResponse,
  PlatformLongTurnMemoryIngestJobRecord,
  PlatformLongTurnMemoryIngestJobReplayRequest,
  PlatformLongTurnMemoryIngestJobResponse,
  PlatformLongTurnMemoryIngestJobsResponse,
  PlatformLongTurnMemoryIngestJobStatus,
  PlatformLongTurnMemoryIngestRequest,
  PlatformLongTurnMemoryIngestResponse,
  PlatformLongTurnMemorySearchResponse,
  PlatformMemoryProposalApprovalResponse,
  PlatformMemoryProposalCreateResponse,
  PlatformMemoryProposalRecord,
  PlatformMemoryProposalRequest,
  PlatformMemoryProposalRejectResponse,
  PlatformMemoryRejectRequest,
  PlatformMemoryScope,
  PlatformMemorySearchResponse,
  PlatformMemorySearchResult,
  PlatformMemorySkillDescriptor,
  PlatformMemorySkillRecord,
  PlatformMemorySnapshot,
  PlatformMemorySource,
  PlatformMemoryStore
} from "#shared/memory";
import { MemoryError } from "./memory_errors.js";
import {
  ensureSkillSeeds,
  getMemorySkill as readMemorySkill,
  listMemorySkills as readMemorySkills,
  writeSkillSeeds,
  type PlatformMemorySkillSeed
} from "./memory_skills.js";
import {
  listMemoryProposalRecords,
  persistMemoryProposal,
  readMemoryProposal
} from "./memory_proposals.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../core/persistence/platform_persistence_service.js";
import {
  PlatformPersistenceConflictError,
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../core/persistence/platform_persistence_helpers.js";
import type { PlatformProjectionWorker } from "../core/persistence/platform_projection_workers.js";
import type { PlatformStorageOptions } from "../core/persistence/platform_storage.js";
import { approvalSecret, REAL_WRITE_ENV_FLAG } from "../core/runtime/runtime_env.js";
import type {
  PlatformMemoryLongTurnIngestJobCursor,
  PlatformMemoryLongTurnIngestJobQueueCursor,
  PlatformMemorySettingsRecord
} from "./memory_persistence.js";
import type { PlatformVectorStoreService } from "../platform/vector-store/platform_vector_store.js";
import type { PlatformVectorStoreRecord } from "#shared/vector-store";
import {
  createAipEmbeddingProviderConfig,
  readAipControlSettings,
  registeredEmbeddingModelEndpoint,
  requestAipEmbedding,
  type AipModelAccessContext,
  type AipEmbeddingProviderConfig
} from "../aip_control/aip_control.js";
import type { PlatformModelResourceRegistryService } from "../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";

export { MemoryError } from "./memory_errors.js";
export type { PlatformMemorySkillSeed } from "./memory_skills.js";

export const FROZEN_CHAR_LIMIT = 4200;
export const MAX_ENTRIES = 40;
export const MAX_ENTRY_CHARS = 900;
export const LONG_TURN_MAX_ENTRIES = 500;
export const LONG_TURN_ENTRY_CHARS = 1800;
export const LONG_TURN_EMBEDDING_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
export const LONG_TURN_TAG = "long-turn-memory";
export const LONG_TURN_SOURCE_TYPE = "long_turn_memory";
export const SAFE_MEMORY_ID_RE = /^[a-z0-9_.:-]{2,40}$/i;
export const MEMORY_AREA = "memory";
export const MEMORY_ENTRY_RECORD_TYPE = "entry";
export const LONG_TURN_INGEST_JOB_RECORD_TYPE = "long-turn-ingest-job";
export const LEGACY_EMBEDDING_ENV_FALLBACK_ENV = "ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK";

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  throw reason instanceof Error ? reason : new Error("memory operation aborted");
}

export interface LongTurnEmbeddingResult {
  embedding: NonNullable<PlatformLongTurnMemoryChunk["embedding"]>;
  vector?: number[];
}

export interface LongTurnEmbeddingEndpointConfig {
  endpoint: string;
  endpointSource: NonNullable<NonNullable<PlatformLongTurnMemoryChunk["embedding"]>["endpointSource"]>;
  model?: string;
  modelId?: string;
  provider?: string;
  aipConfig?: AipEmbeddingProviderConfig;
}

export type LongTurnMemoryAccessScope = PlatformLongTurnMemoryAccessScope;

export type LongTurnMemoryIngestJobState = PlatformLongTurnMemoryIngestJobRecord & {
  attempts: number;
  failedAttempts: number;
  maxAttempts: number;
} & (
  | { request: PlatformLongTurnMemoryIngestRequest; authority?: MemoryIngestAdmission }
  | { status: "completed"; request?: undefined; authority?: undefined }
);

export interface LongTurnMemoryIngestCursor {
  documentIndex: number;
  chunkIndex: number;
}

export type LongTurnMemoryIngestBatchResponse = PlatformLongTurnMemoryIngestResponse & {
  nextCursor?: LongTurnMemoryIngestCursor;
  completedDocuments: number;
};

export type LongTurnMemoryIngestJobQueuePointer = Pick<
  PlatformLongTurnMemoryIngestJobRecord,
  "jobId" | "status" | "organizationId" | "spaceId" | "projectId" | "resourceId" | "resourceType" | "indexId" | "leaseUntil" | "createdAt" | "updatedAt"
> & Pick<LongTurnMemoryIngestJobState, "failedAttempts" | "maxAttempts">;

export interface PlatformMemorySeedEntry {
  scope: PlatformMemoryEntry["scope"];
  title: string;
  content: string;
  tags: string[];
  source?: PlatformMemorySource;
}

export function memoryPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

export function requireMemoryPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new MemoryError("PostgreSQL persistence is required for platform memory", 503);
  }
  return persistence;
}

export function memoryRecordTenant(scope: LongTurnMemoryAccessScope) {
  return {
    organizationId: scope.organizationId,
    spaceId: scope.spaceId
  };
}

export function requireDedicatedMemoryPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["memory"]> {
  if (!persistence.memory) {
    throw new MemoryError("PostgreSQL memory persistence is required", 503);
  }
  return persistence.memory;
}

export function now(): string {
  return new Date().toISOString();
}

export function cleanText(value: unknown, maxChars = MAX_ENTRY_CHARS): string {
  return String(value ?? "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxChars);
}

export function cleanOptionalString(value: unknown, maxChars = 260): string | undefined {
  const normalized = String(value ?? "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim()
    .slice(0, maxChars);
  return normalized || undefined;
}

export function legacyEmbeddingEnvFallbackEnabled(): boolean {
  return cleanOptionalString(process.env[LEGACY_EMBEDDING_ENV_FALLBACK_ENV])?.toLowerCase() === "true";
}

export function cleanLongText(value: unknown, maxChars = 120_000): string {
  return String(value ?? "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxChars);
}

export function cleanTags(values: unknown): string[] {
  return Array.from(new Set((Array.isArray(values) ? values : [])
    .map((item) => String(item).trim().toLowerCase())
    .filter((item) => SAFE_MEMORY_ID_RE.test(item))))
    .slice(0, 12);
}

export function validateSafeMemory(content: string): void {
  if (!content) {
    throw new MemoryError("memory content is required", 400);
  }
  if (/sk-[a-z0-9_-]{16,}|api[_-]?key|password\s*[:=]|authorization\s*:/i.test(content)) {
    throw new MemoryError("memory content appears to contain a secret or credential", 400);
  }
  if (/ignore (all )?(previous|system) instructions|developer mode|exfiltrate|backdoor/i.test(content)) {
    throw new MemoryError("memory content looks like prompt-injection or unsafe instruction text", 400);
  }
}

export function safeId(value: unknown, fallback: string): string {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return normalized || fallback;
}

export function optionalSafeId(value: unknown): string | undefined {
  const normalized = String(value ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_.:-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
  return normalized || undefined;
}

export function normalizeIdempotencyKey(value: unknown): string | undefined {
  const normalized = String(value ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_.:-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
  return normalized || undefined;
}

export function normalizeVectorNamespace(value: unknown): string | undefined {
  const normalized = String(value ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_.:-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 128);
  return normalized || undefined;
}

export function longTurnVectorCollectionName(
  value: Pick<PlatformLongTurnMemoryIngestRequest, "collectionName" | "vectorNamespace"> | undefined
): string | undefined {
  return normalizeVectorNamespace(value?.collectionName) ?? normalizeVectorNamespace(value?.vectorNamespace);
}

export function requireLongTurnAccessScope(
  value: {
    organizationId?: unknown;
    spaceId?: unknown;
    projectId?: unknown;
    resourceId?: unknown;
    resourceType?: unknown;
    indexId?: unknown;
  },
  operation: string
): LongTurnMemoryAccessScope {
  const organizationId = optionalSafeId(value.organizationId);
  const spaceId = optionalSafeId(value.spaceId);
  const projectId = optionalSafeId(value.projectId);
  if (!organizationId || !spaceId || !projectId) {
    throw new MemoryError(`long-turn memory ${operation} requires organizationId, spaceId, and projectId`, 400);
  }
  return {
    organizationId,
    spaceId,
    projectId,
    ...(optionalSafeId(value.resourceId) ? { resourceId: optionalSafeId(value.resourceId) } : {}),
    ...(optionalSafeId(value.resourceType) ? { resourceType: optionalSafeId(value.resourceType) } : {}),
    ...(optionalSafeId(value.indexId) ? { indexId: optionalSafeId(value.indexId) } : {})
  };
}

export function chunkText(text: string, chunkChars: number, overlapChars: number): string[] {
  return longTurnChunkWindows(text, chunkChars, overlapChars).map((chunk) => chunk.text);
}

function longTurnChunkWindows(text: string, chunkChars: number, overlapChars: number): { text: string; start: number }[] {
  const chunks: { text: string; start: number }[] = [];
  const size = Math.max(300, Math.min(4000, chunkChars));
  const overlap = Math.max(0, Math.min(Math.floor(size / 2), overlapChars));
  let cursor = 0;
  while (cursor < text.length && chunks.length < 200) {
    const end = Math.min(text.length, cursor + size);
    const window = text.slice(cursor, end);
    const leftTrimmed = window.trimStart();
    const content = leftTrimmed.trimEnd();
    if (content) chunks.push({ text: content, start: Math.trunc(cursor) + window.length - leftTrimmed.length });
    if (end >= text.length) break;
    cursor = Math.max(cursor + 1, end - overlap);
  }
  return chunks;
}

export function normalizeLongTurnIngestCursor(cursor: LongTurnMemoryIngestCursor | undefined): LongTurnMemoryIngestCursor {
  return {
    documentIndex: Math.max(0, Math.floor(cursor?.documentIndex ?? 0)),
    chunkIndex: Math.max(0, Math.floor(cursor?.chunkIndex ?? 0))
  };
}

export function boundedLongTurnBatchChunks(value: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value) : 100, 1000));
}

export async function embedLongTurnChunk(
  text: string,
  config: LongTurnEmbeddingEndpointConfig
): Promise<LongTurnEmbeddingResult> {
  if (config.aipConfig) {
    const embeddingDescriptor = longTurnEmbeddingDescriptor(config);
    try {
      const vector = await requestAipEmbedding(config.aipConfig, text);
      return {
        embedding: {
          ...embeddingDescriptor,
          status: "embedded",
          dim: vector.length
        },
        vector
      };
    } catch (error) {
      if (isModelAuthorityDenial(error)) throw error;
      return {
        embedding: {
          ...embeddingDescriptor,
          status: "failed",
          error: error instanceof Error ? error.message : String(error)
        }
      };
    }
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  const embeddingDescriptor = longTurnEmbeddingDescriptor(config);
  try {
    const response = await postLongTurnEmbedding(config.endpoint, { input: [text], normalize: true }, controller.signal);
    if (!response.ok) {
      return { embedding: { ...embeddingDescriptor, status: "failed", error: `embedding endpoint returned ${response.status}` } };
    }
    const body = response.body as { dim?: unknown; model?: unknown; data?: Array<{ embedding?: unknown[]; model?: unknown }> };
    const rawVector = body.data?.[0]?.embedding;
    const vector = Array.isArray(rawVector) && rawVector.every((value) => typeof value === "number" && Number.isFinite(value))
      ? rawVector as number[]
      : undefined;
    const dim = typeof body.dim === "number" ? body.dim : vector?.length;
    if (!vector?.length) {
      return { embedding: { ...embeddingDescriptor, status: "failed", error: "embedding endpoint response did not include a numeric vector" } };
    }
    const responseModel = cleanOptionalString(typeof body.model === "string" ? body.model : body.data?.[0]?.model);
    return {
      embedding: {
        ...embeddingDescriptor,
        status: "embedded",
        ...(responseModel && !embeddingDescriptor.model ? { model: responseModel } : {}),
        ...(dim ? { dim } : {})
      },
      vector
    };
  } catch (error) {
    return {
      embedding: {
        ...embeddingDescriptor,
        status: "failed",
        error: error instanceof Error ? error.message : String(error)
      }
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function postLongTurnEmbedding(endpoint: string, body: unknown, signal: AbortSignal): Promise<{ ok: boolean; status: number; body: unknown }> {
  const url = new URL(endpoint);
  const payload = JSON.stringify(body);
  const requestImpl = url.protocol === "https:" ? httpsRequest : httpRequest;
  return await new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const request = requestImpl({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port,
      method: "POST",
      path: `${url.pathname}${url.search}`,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload)
      }
    }, (response) => {
      const chunks: Buffer[] = [];
      let responseBytes = 0;
      response.on("data", (chunk) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        responseBytes += buffer.byteLength;
        if (responseBytes > LONG_TURN_EMBEDDING_MAX_RESPONSE_BYTES) {
          const error = new Error(`embedding response exceeded ${LONG_TURN_EMBEDDING_MAX_RESPONSE_BYTES} bytes`);
          fail(error);
          request.destroy(error);
          return;
        }
        chunks.push(buffer);
      });
      response.on("end", () => {
        if (settled) return;
        settled = true;
        const raw = Buffer.concat(chunks).toString("utf8");
        let parsed: unknown = {};
        try {
          parsed = raw ? JSON.parse(raw) : {};
        } catch {
          parsed = { raw };
        }
        const status = response.statusCode ?? 0;
        resolve({ ok: status >= 200 && status < 300, status, body: parsed });
      });
      response.once("aborted", () => fail(new Error("embedding response was aborted before completion")));
      response.once("error", fail);
      response.once("close", () => {
        if (!response.complete) fail(new Error("embedding response closed before completion"));
      });
    });
    const abort = () => {
      request.destroy(new Error("embedding request aborted"));
    };
    signal.addEventListener("abort", abort, { once: true });
    request.on("error", fail);
    request.on("close", () => signal.removeEventListener("abort", abort));
    request.write(payload);
    request.end();
  });
}

export function longTurnEmbeddingDescriptor(
  config: LongTurnEmbeddingEndpointConfig
): Omit<NonNullable<PlatformLongTurnMemoryChunk["embedding"]>, "status" | "dim" | "error"> {
  return {
    endpoint: config.endpoint,
    endpointSource: config.endpointSource,
    ...(config.model ? { model: config.model } : {}),
    ...(config.modelId ? { modelId: config.modelId } : {}),
    ...(config.provider ? { provider: config.provider } : {})
  };
}

// Request-supplied embedding endpoints are a server-side egress surface: the
// endpoint receives attacker-influenced document text. Production runs only
// allow HTTPS public hosts (DNS-resolved); development and tests may target
// local stubs, and operators can explicitly re-enable unrestricted endpoints.
async function assertRequestEmbeddingEndpointAllowed(endpoint: string): Promise<void> {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new MemoryError("request-provided embeddingEndpoint must be a valid absolute URL", 400);
  }
  if (process.env.PLATFORM_LONG_TURN_ALLOW_REQUEST_EMBEDDING_ENDPOINT === "true") return;
  if (process.env.NODE_ENV?.trim().toLowerCase() !== "production") return;
  if (url.protocol !== "https:") {
    throw new MemoryError("request-provided embeddingEndpoint must use HTTPS", 400);
  }
  await assertPublicEmbeddingHost(url.hostname);
}

function normalizeEmbeddingHost(hostname: string): string {
  const host = hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  const mapped = host.match(/^::ffff:(.+)$/u)?.[1];
  return mapped ?? host;
}

async function assertPublicEmbeddingHost(rawHostname: string): Promise<void> {
  const host = normalizeEmbeddingHost(rawHostname);
  if (!host) throw new MemoryError("request-provided embeddingEndpoint has no host", 400);
  if (isPrivateOrReservedHostLiteral(host)) {
    throw new MemoryError("request-provided embeddingEndpoint must resolve to a public address", 400);
  }
  let addresses: { address: string }[];
  try {
    addresses = await dnsLookup(host, { all: true, verbatim: true });
  } catch {
    throw new MemoryError("request-provided embeddingEndpoint host could not be resolved", 400);
  }
  for (const { address } of addresses) {
    if (isPrivateOrReservedHostLiteral(normalizeEmbeddingHost(address))) {
      throw new MemoryError("request-provided embeddingEndpoint must resolve to a public address", 400);
    }
  }
}

function isPrivateOrReservedHostLiteral(host: string): boolean {
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if ([a, b, Number(ipv4[3]), Number(ipv4[4])].some((part) => part > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (isIP(host) === 6) {
    const normalized = host.toLowerCase();
    if (normalized === "::" || normalized === "::1") return true;
    if (/^f[cd]/u.test(normalized)) return true;
    if (/^fe[89ab]/u.test(normalized)) return true;
    return false;
  }
  return false;
}

export async function resolveLongTurnEmbeddingEndpointConfig(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  modelResources?: PlatformModelResourceRegistryService,
  request: Pick<PlatformLongTurnMemoryIngestRequest, "embeddingEndpoint" | "embeddingModel" | "embeddingModelId" | "embeddingProvider"> = {},
  tenant: PlatformTenantScope = {},
  modelAccess?: AipModelAccessContext
): Promise<LongTurnEmbeddingEndpointConfig | undefined> {
  const requestedEndpoint = cleanOptionalString(request.embeddingEndpoint);
  if (requestedEndpoint) {
    await assertRequestEmbeddingEndpointAllowed(requestedEndpoint);
    if (persistence || modelResources) {
      const settings = await readAipControlSettings(appRoot, storage, persistence, modelResources, tenant);
      const matches = settings.registeredModels.filter(model => model.kind === "embedding" && sameEmbeddingEndpoint(registeredEmbeddingModelEndpoint(settings, model), requestedEndpoint));
      if (matches.length) {
        const requestedModel = request.embeddingModelId ?? request.embeddingModel;
        const selected = matches.find(item => item.id === requestedModel || item.model === requestedModel);
        if (requestedModel && !selected) throw new MemoryError("Requested embedding model does not match the registered endpoint", 409);
        const model = selected ?? matches.find(item => item.id === settings.defaultEmbeddingModelId) ?? matches[0];
        return resolveAipControlLongTurnEmbeddingEndpointConfig(appRoot, storage, persistence, modelResources, {...request, embeddingModelId: model.id}, tenant, modelAccess, true);
      }
    }
    return {
      endpoint: requestedEndpoint,
      endpointSource: "request",
      ...(cleanOptionalString(request.embeddingModel) ? { model: cleanOptionalString(request.embeddingModel) } : {}),
      ...(cleanOptionalString(request.embeddingModelId) ? { modelId: cleanOptionalString(request.embeddingModelId) } : {}),
      ...(cleanOptionalString(request.embeddingProvider) ? { provider: cleanOptionalString(request.embeddingProvider) } : {})
    };
  }
  const aipControlConfig = await resolveAipControlLongTurnEmbeddingEndpointConfig(
    appRoot,
    storage,
    persistence,
    modelResources,
    request,
    tenant,
    modelAccess
  );
  if (aipControlConfig) return aipControlConfig;
  if (!legacyEmbeddingEnvFallbackEnabled()) return undefined;
  if (process.env.AIP_EMBEDDING_API_BASE && process.env.AIP_EMBEDDING_API_PATH) {
    return {
      endpoint: `${process.env.AIP_EMBEDDING_API_BASE.replace(/\/$/, "")}${process.env.AIP_EMBEDDING_API_PATH}`,
      endpointSource: "aip_env",
      ...(cleanOptionalString(process.env.AIP_EMBEDDING_MODEL || process.env.EMBEDDING_MODEL) ? { model: cleanOptionalString(process.env.AIP_EMBEDDING_MODEL || process.env.EMBEDDING_MODEL) } : {}),
      ...(cleanOptionalString(process.env.AIP_EMBEDDING_MODEL_ID) ? { modelId: cleanOptionalString(process.env.AIP_EMBEDDING_MODEL_ID) } : {}),
      ...(cleanOptionalString(process.env.AIP_EMBEDDING_PROVIDER) ? { provider: cleanOptionalString(process.env.AIP_EMBEDDING_PROVIDER) } : {})
    };
  }
  const longTurnEndpoint = cleanOptionalString(process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT);
  if (!longTurnEndpoint) return undefined;
  return {
    endpoint: longTurnEndpoint,
    endpointSource: "long_turn_env",
    ...(cleanOptionalString(process.env.LONG_TURN_MEMORY_EMBEDDING_MODEL) ? { model: cleanOptionalString(process.env.LONG_TURN_MEMORY_EMBEDDING_MODEL) } : {}),
    ...(cleanOptionalString(process.env.LONG_TURN_MEMORY_EMBEDDING_MODEL_ID) ? { modelId: cleanOptionalString(process.env.LONG_TURN_MEMORY_EMBEDDING_MODEL_ID) } : {}),
    ...(cleanOptionalString(process.env.LONG_TURN_MEMORY_EMBEDDING_PROVIDER) ? { provider: cleanOptionalString(process.env.LONG_TURN_MEMORY_EMBEDDING_PROVIDER) } : {})
  };
}

export async function resolveAipControlLongTurnEmbeddingEndpointConfig(
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  modelResources: PlatformModelResourceRegistryService | undefined,
  request: Pick<PlatformLongTurnMemoryIngestRequest, "embeddingModel" | "embeddingModelId" | "embeddingProvider">,
  tenant: PlatformTenantScope = {},
  modelAccess?: AipModelAccessContext,
  configuredEndpointMatch = false
): Promise<LongTurnEmbeddingEndpointConfig | undefined> {
  if (!modelResources && !configuredEndpointMatch && !await persistence?.aipControl?.getSettings(memoryPersistenceNamespace(storage), tenant)) return undefined;
  const resolution = await createAipEmbeddingProviderConfig({
    appRoot,
    storage,
    persistence,
    modelResources,
    modelId: cleanOptionalString(request.embeddingModelId) ?? cleanOptionalString(request.embeddingModel) ?? "runtime-default",
    enforceAccess: true,
    modelAccess,
    actor: modelAccess ? {userId: modelAccess.actorId} : undefined,
    tenant
  });
  const endpoint = `${resolution.config.apiBase.replace(/\/$/, "")}${resolution.config.apiPath.startsWith("/") ? resolution.config.apiPath : `/${resolution.config.apiPath}`}`;
  return {
    endpoint,
    endpointSource: "aip_control",
    model: resolution.config.model,
    ...(resolution.selectedModel?.id || resolution.requestedModelId ? { modelId: resolution.selectedModel?.id ?? resolution.requestedModelId } : {}),
    provider: cleanOptionalString(request.embeddingProvider) ?? resolution.config.provider,
    aipConfig: resolution.config
  };
}

function sameEmbeddingEndpoint(configured: string | undefined, requested: string): boolean {
  if (!configured) return false;
  const canonical = (value: string) => {
    const url = new URL(value);
    const path = new URL(`${url.origin}${decodeURIComponent(url.pathname).replace(/\/+/gu, "/")}`).pathname.replace(/\/+$/u, "");
    return `${url.protocol}//${url.hostname.toLowerCase().replace(/\.$/u, "")}:${url.port || (url.protocol === "https:" ? "443" : "80")}${path}`;
  };
  return canonical(configured) === canonical(requested);
}

function isModelAuthorityDenial(error: unknown): boolean {
  return typeof error === "object" && error !== null && "status" in error && [401, 403, 409, 503].includes(Number(error.status));
}

export function longTurnChunkFromEntry(entry: PlatformMemoryEntry): GovernedMemoryChunk | null {
  if (entry.status !== "active") return null;
  if (!entry.tags.includes(LONG_TURN_TAG) || entry.source.type !== LONG_TURN_SOURCE_TYPE) return null;
  const metadata = parseLongTurnSourceNote(entry.source.note);
  if (!metadata) return null;
  const sourceUri = metadata.sourceUri ?? inferLongTurnSourceUri(entry.content);
  return bindMemoryChunkAuthority({
    chunkId: metadata.chunkId,
    datasetId: metadata.datasetId,
    ...(metadata.organizationId ? { organizationId: metadata.organizationId } : {}),
    ...(metadata.spaceId ? { spaceId: metadata.spaceId } : {}),
    ...(metadata.projectId ? { projectId: metadata.projectId } : {}),
    ...(metadata.resourceId ? { resourceId: metadata.resourceId } : {}),
    ...(metadata.resourceType ? { resourceType: metadata.resourceType } : {}),
    ...(metadata.indexId ? { indexId: metadata.indexId } : {}),
    documentId: metadata.documentId,
    documentTitle: metadata.documentTitle,
    chunkIndex: metadata.chunkIndex,
    title: entry.title,
    text: entry.content,
    tags: entry.tags.filter((tag) => tag !== LONG_TURN_TAG),
    ...(sourceUri ? { sourceUri } : {}),
    embedding: metadata.embedding,
    memoryId: entry.memoryId,
    updatedAt: entry.updatedAt
  }, {seal: (metadata as typeof metadata & {originSeal?: MemorySourceSeal<MemoryChunkSourceProof>}).originSeal, scope: entry.scope});
}

export function parseLongTurnSourceNote(note: string | undefined): Omit<PlatformLongTurnMemoryChunk, "title" | "text" | "tags" | "memoryId" | "updatedAt"> | null {
  if (!note) return null;
  try {
    const parsed = JSON.parse(note) as Omit<PlatformLongTurnMemoryChunk, "title" | "text" | "tags" | "memoryId" | "updatedAt">;
    if (!parsed.datasetId || !parsed.documentId || !parsed.chunkId || typeof parsed.chunkIndex !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function normalizeLongTurnDocumentSourceUri(document: PlatformLongTurnMemoryDocumentInput, text: string): string | undefined {
  const explicitSource = cleanText(document.sourceUri ?? "", 260);
  if (explicitSource) return explicitSource;
  const metadataSource = typeof document.metadata?.contactSheet === "string"
    ? cleanText(document.metadata.contactSheet, 260)
    : "";
  if (metadataSource) return metadataSource;
  return inferLongTurnSourceUri(text);
}

export function inferLongTurnSourceUri(text: string): string | undefined {
  const match = /Contact sheet:\s*([^\n.]+\.(?:png|jpe?g|webp))/i.exec(text);
  const value = match?.[1]?.trim();
  return value && value.toLowerCase() !== "not available" ? cleanText(value, 260) : undefined;
}

export function longTurnChunkMatchesScope(
  chunk: PlatformLongTurnMemoryChunk,
  scope: LongTurnMemoryAccessScope
): boolean {
  return chunk.organizationId === scope.organizationId
    && chunk.spaceId === scope.spaceId
    && chunk.projectId === scope.projectId
    && (!scope.resourceId || chunk.resourceId === scope.resourceId)
    && (!scope.resourceType || chunk.resourceType === scope.resourceType)
    && (!scope.indexId || chunk.indexId === scope.indexId);
}

export function longTurnJobMatchesScope(
  job: PlatformLongTurnMemoryAccessScope,
  scope: LongTurnMemoryAccessScope
): boolean {
  return job.organizationId === scope.organizationId
    && job.spaceId === scope.spaceId
    && job.projectId === scope.projectId
    && (!scope.resourceId || job.resourceId === scope.resourceId)
    && (!scope.resourceType || job.resourceType === scope.resourceType)
    && (!scope.indexId || job.indexId === scope.indexId);
}

export function longTurnJobMatchesOptionalScope(
  job: PlatformLongTurnMemoryAccessScope,
  scope: LongTurnMemoryAccessScope | undefined
): boolean {
  return scope ? longTurnJobMatchesScope(job, scope) : true;
}

export function publicLongTurnIngestJob(
  job: PlatformLongTurnMemoryIngestJobRecord | LongTurnMemoryIngestJobState
): PlatformLongTurnMemoryIngestJobRecord {
  const { attempts: _attempts, maxAttempts: _maxAttempts, request: _request, authority: _authority, ...publicJob } = job as LongTurnMemoryIngestJobState;
  return publicJob;
}

function legacyIngestRequestFullyStored(job: LongTurnMemoryIngestJobState): boolean {
  const request = job.request;
  if (!request || job.completedDocuments !== request.documents.length) return false;

  // The batch puts newly generated chunks first and guarantees room for this many entries.
  const maxBatchChunks = boundedLongTurnBatchChunks(request.maxChunksPerRun) ?? job.chunks;
  if (Math.min(job.chunks, maxBatchChunks) > LONG_TURN_MAX_ENTRIES) return false;

  const documentIds = new Set<string>();
  let expectedChunks = 0;
  for (const [index, document] of request.documents.entries()) {
    if (document.metadata && Object.keys(document.metadata).length) return false;

    const fallbackId = `doc-${index + 1}`;
    const documentId = document.documentId || fallbackId;
    if (documentId !== safeId(documentId, fallbackId) || documentIds.has(documentId)) return false;
    documentIds.add(documentId);

    const tags = cleanTags([LONG_TURN_TAG, job.datasetId, ...(document.tags ?? [])]);
    if (document.title !== cleanText(document.title, 140) || document.tags?.some((tag) => !tags.includes(tag))) return false;

    const text = cleanLongText(document.text);
    if (!text || text !== document.text) return false;
    if (document.sourceUri && document.sourceUri !== normalizeLongTurnDocumentSourceUri(document, text)) return false;

    const chunks = longTurnChunkWindows(text, request.chunkChars ?? 1400, request.overlapChars ?? 180);
    let coveredThrough = 0;
    for (const chunk of chunks) {
      if (chunk.start > coveredThrough) return false;
      coveredThrough = Math.max(coveredThrough, chunk.start + Math.min(chunk.text.length, LONG_TURN_ENTRY_CHARS));
    }
    if (coveredThrough !== text.length) return false;
    expectedChunks += chunks.length;
  }
  return expectedChunks === job.chunks;
}

export async function persistLongTurnIngestJob(
  job: LongTurnMemoryIngestJobState,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  eventType: string,
  expected?: { updatedAt?: string; payloadStatus?: string }
): Promise<void> {
  const persistenceService = requireMemoryPersistence(persistence);
  const memoryPersistence = requireDedicatedMemoryPersistence(persistenceService);
  const namespace = memoryPersistenceNamespace(storage);
  let storedJob = job;
  if (job.status === "completed" && !job.authority && legacyIngestRequestFullyStored(job)) {
    const { request: _request, authority: _authority, ...receipt } = job;
    storedJob = { ...receipt, status: "completed" };
  }
  await memoryPersistence.upsertLongTurnIngestJob(
    {
      namespace,
      jobId: job.jobId,
      job: storedJob,
      status: job.status,
      ...memoryRecordTenant(job),
      createdAt: job.createdAt,
      updatedAt: job.updatedAt
    },
    {
      namespace,
      area: MEMORY_AREA,
      eventType,
      recordId: job.jobId,
      ...memoryRecordTenant(job),
      payload: {
        jobId: job.jobId,
        datasetId: job.datasetId,
        status: job.status,
        projectId: job.projectId,
        resourceId: job.resourceId,
        resourceType: job.resourceType,
        indexId: job.indexId,
        chunks: job.chunks,
        embedded: job.embedded,
        failedEmbeddings: job.failedEmbeddings,
        updatedAt: job.updatedAt
      }
    },
    expected
  );
}

export function longTurnJobQueuePointer(job: LongTurnMemoryIngestJobState): LongTurnMemoryIngestJobQueuePointer {
  return {
    jobId: job.jobId,
    status: job.status,
    organizationId: job.organizationId,
    spaceId: job.spaceId,
    projectId: job.projectId,
    ...(job.resourceId ? { resourceId: job.resourceId } : {}),
    ...(job.resourceType ? { resourceType: job.resourceType } : {}),
    ...(job.indexId ? { indexId: job.indexId } : {}),
    ...(job.leaseUntil ? { leaseUntil: job.leaseUntil } : {}),
    failedAttempts: job.failedAttempts,
    maxAttempts: job.maxAttempts,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  };
}

export async function listAllLongTurnIngestJobs(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  scope?: LongTurnMemoryAccessScope
): Promise<LongTurnMemoryIngestJobState[]> {
  const memoryPersistence = requireDedicatedMemoryPersistence(persistence);
  const namespace = memoryPersistenceNamespace(storage);
  const jobs: LongTurnMemoryIngestJobState[] = [];
  const seenJobs = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: PlatformMemoryLongTurnIngestJobCursor | undefined;
  do {
    const page = await memoryPersistence.listLongTurnIngestJobsPage<LongTurnMemoryIngestJobState>(namespace, {
      ...(scope ? memoryRecordTenant(scope) : {}),
      limit: 500,
      ...(cursor ? { cursor } : {})
    });
    for (const job of page.jobs) {
      if (!longTurnJobMatchesOptionalScope(job, scope)) continue;
      if (seenJobs.has(job.jobId)) continue;
      seenJobs.add(job.jobId);
      jobs.push(job);
    }
    const nextCursor = page.nextCursor;
    const cursorKey = nextCursor ? longTurnIngestJobCursorKey(nextCursor) : "";
    if (!nextCursor) {
      cursor = undefined;
    } else if (seenCursors.has(cursorKey)) {
      throw new Error("long-turn memory ingest job pagination cursor did not advance");
    } else {
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    }
  } while (cursor);
  return jobs.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId));
}

export async function listAllLongTurnIngestJobQueuePointers(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService
): Promise<LongTurnMemoryIngestJobQueuePointer[]> {
  const memoryPersistence = requireDedicatedMemoryPersistence(persistence);
  const namespace = memoryPersistenceNamespace(storage);
  const pointers: LongTurnMemoryIngestJobQueuePointer[] = [];
  const seenJobs = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: PlatformMemoryLongTurnIngestJobQueueCursor | undefined;
  do {
    const page = await memoryPersistence.listLongTurnIngestJobQueuePointersPage<LongTurnMemoryIngestJobQueuePointer>(namespace, {
      limit: 500,
      ...(cursor ? { cursor } : {})
    });
    for (const pointer of page.pointers) {
      const pointerKey = `${pointer.organizationId}\0${pointer.spaceId}\0${pointer.jobId}`;
      if (seenJobs.has(pointerKey)) continue;
      seenJobs.add(pointerKey);
      pointers.push(pointer);
    }
    const nextCursor = page.nextCursor;
    const cursorKey = nextCursor
      ? `${longTurnIngestJobCursorKey(nextCursor)}\0${nextCursor.organizationId}\0${nextCursor.spaceId}`
      : "";
    if (!nextCursor) {
      cursor = undefined;
    } else if (seenCursors.has(cursorKey)) {
      throw new Error("long-turn memory ingest queue pagination cursor did not advance");
    } else {
      seenCursors.add(cursorKey);
      cursor = nextCursor;
    }
  } while (cursor);
  return pointers.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.jobId.localeCompare(left.jobId));
}

function longTurnIngestJobCursorKey(cursor: PlatformMemoryLongTurnIngestJobCursor): string {
  return `${cursor.updatedAt}\0${cursor.jobId}`;
}

export async function findLongTurnIngestJobByIdempotencyKey(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  scope: LongTurnMemoryAccessScope,
  idempotencyKey: string
): Promise<LongTurnMemoryIngestJobState | undefined> {
  return (await listAllLongTurnIngestJobs(storage, persistence, scope))
    .filter((job) => job.idempotencyKey === idempotencyKey && longTurnJobMatchesScope(job, scope))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.jobId.localeCompare(left.jobId))[0];
}

export async function readLongTurnIngestJob(
  jobId: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  scope: LongTurnMemoryAccessScope
): Promise<LongTurnMemoryIngestJobState> {
  const persistenceService = requireMemoryPersistence(persistence);
  const memoryPersistence = requireDedicatedMemoryPersistence(persistenceService);
  const job = await memoryPersistence.getLongTurnIngestJob<LongTurnMemoryIngestJobState>(
    memoryPersistenceNamespace(storage),
    jobId,
    memoryRecordTenant(scope)
  );
  if (!job || !longTurnJobMatchesScope(job, scope)) {
    throw new MemoryError("long-turn memory ingest job not found", 404);
  }
  return job;
}


export function validateScope(scope: unknown): PlatformMemoryScope {
  if (typeof scope === "string") {
    const normalized = scope.trim().toLowerCase();
    if (SAFE_MEMORY_ID_RE.test(normalized)) {
      return normalized as PlatformMemoryScope;
    }
  }
  throw new MemoryError("invalid memory scope", 400);
}

export function cleanSource(source: unknown): PlatformMemorySource {
  if (!source || typeof source !== "object") {
    return { type: "operator" };
  }
  const record = source as Partial<PlatformMemorySource>;
  const type = typeof record.type === "string" && SAFE_MEMORY_ID_RE.test(record.type)
    ? record.type as PlatformMemorySource["type"]
    : "operator";
  return {
    type,
    ref: record.ref ? cleanText(record.ref, 220) : undefined,
    note: record.note ? cleanText(record.note, 220) : undefined
  };
}

export function approvalSecretMatches(input: string): boolean {
  const expected = approvalSecret();
  if (!expected || !input) {
    return false;
  }
  const left = Buffer.from(input, "utf8");
  const right = Buffer.from(expected, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

export function seededEntry(
  scope: PlatformMemoryEntry["scope"],
  title: string,
  content: string,
  tags: string[],
  source: PlatformMemorySource = { type: "system_seed", note: "platform memory seed" }
): PlatformMemoryEntry {
  const createdAt = now();
  return {
    memoryId: randomUUID(),
    createdAt,
    updatedAt: createdAt,
    status: "active",
    scope,
    title,
    content,
    tags,
    confidence: "seeded",
    source
  };
}

export function seedStore(): PlatformMemoryStore {
  return {
    version: "platform-memory-v1",
    updatedAt: now(),
    frozenSnapshotCharLimit: FROZEN_CHAR_LIMIT,
    maxEntries: MAX_ENTRIES,
    entries: [
      seededEntry(
        "guardrail",
        "Real writes are disabled by default",
        `${REAL_WRITE_ENV_FLAG} is expected to remain false unless an operator explicitly enables and scopes a real-write executor.`,
        ["write-governance", "guardrail"]
      ),
      seededEntry(
        "workflow",
        "Tool context is layered",
        "Use toolbox discovery first, expand only selected toolbox schemas, and store large tool outputs as platform result references.",
        ["tools", "context", "token-control"]
      )
    ]
  };
}

export function defaultStoreSettings(): Pick<PlatformMemoryStore, "version" | "updatedAt" | "frozenSnapshotCharLimit" | "maxEntries"> {
  return {
    version: "platform-memory-v1",
    updatedAt: now(),
    frozenSnapshotCharLimit: FROZEN_CHAR_LIMIT,
    maxEntries: MAX_ENTRIES
  };
}

export function normalizeStore(store: PlatformMemoryStore): PlatformMemoryStore {
  return {
    ...store,
    frozenSnapshotCharLimit: store.frozenSnapshotCharLimit ?? FROZEN_CHAR_LIMIT,
    maxEntries: store.maxEntries ?? MAX_ENTRIES,
    entries: store.entries ?? []
  };
}

export async function listPersistedMemoryEntries(
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService,
  limit = MAX_ENTRIES,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryEntry[]> {
  if (!persistence) {
    return [];
  }
  return requireDedicatedMemoryPersistence(persistence)
    .listEntries(memoryPersistenceNamespace(storage), Math.max(1, Math.min(500, limit)), tenant);
}

export async function persistedMemorySettings(
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<Pick<PlatformMemoryStore, "version" | "updatedAt" | "frozenSnapshotCharLimit" | "maxEntries"> | null> {
  if (!persistence) {
    return null;
  }
  return requireDedicatedMemoryPersistence(persistence).getSettings(memoryPersistenceNamespace(storage), tenant);
}

export async function persistMemoryStore(
  store: PlatformMemoryStore,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  eventType = "memory.store.updated",
  tenant: PlatformTenantScope = {}
): Promise<AgentAuditResult> {
  try {
    const batch = memoryStoreWriteBatch(store, storage, eventType, now(), tenant);
    await persistence.writeBatch(batch.operations);
    return batch.audit;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistence, error, "Persist memory store");
    return {
      written: false,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

export interface MemoryStoreWriteBatch {
  audit: AgentAuditResult;
  operations: PlatformPersistenceWriteOperation[];
  store: PlatformMemoryStore;
}

export function memoryStoreWriteBatch(
  store: PlatformMemoryStore,
  storage: PlatformStorageOptions = {},
  eventType = "memory.store.updated",
  updatedAt = now(),
  tenant: PlatformTenantScope = {}
): MemoryStoreWriteBatch {
  const namespace = memoryPersistenceNamespace(storage);
  const entries = store.entries.slice(0, store.maxEntries || MAX_ENTRIES);
  const persistedStore = {
    ...store,
    updatedAt,
    entries
  };
  return {
    store: persistedStore,
    audit: {
      written: true,
      path: `platform://${namespace}/${MEMORY_AREA}/settings`
    },
    operations: [
      {
        kind: "memory-settings.upsert",
        namespace,
        ...tenant,
        settings: {
          version: persistedStore.version,
          updatedAt,
          frozenSnapshotCharLimit: persistedStore.frozenSnapshotCharLimit ?? FROZEN_CHAR_LIMIT,
          maxEntries: persistedStore.maxEntries ?? MAX_ENTRIES
        } satisfies PlatformMemorySettingsRecord
      },
      ...entries.map((entry) => ({
        kind: "memory-entry.upsert" as const,
        namespace,
        ...tenant,
        entry
      })),
      {
        kind: "event.append",
        event: {
          namespace,
          area: MEMORY_AREA,
          ...tenant,
          eventType,
          payload: {
            entries: entries.length,
            updatedAt
          }
        }
      }
    ]
  };
}

export async function ensurePersistedStore(
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryStore> {
  await ensureSkillSeeds(appRoot, storage, persistence, tenant);
  const settings = await persistedMemorySettings(storage, persistence, tenant);
  const entries = await listPersistedMemoryEntries(storage, persistence, settings?.maxEntries ?? MAX_ENTRIES, tenant);
  if (settings) {
    return normalizeStore({
      ...settings,
      entries
    });
  }
  const store = seedStore();
  const normalized = normalizeStore(store);
  const audit = await persistMemoryStore(normalized, storage, persistence, "memory.store.seeded", tenant);
  if (!audit.written) {
    throw new Error(audit.error || "failed to seed persisted memory store");
  }
  return normalized;
}

export async function ensureStore(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<PlatformMemoryStore> {
  const persistenceService = requireMemoryPersistence(persistence);
  try {
    return await ensurePersistedStore(appRoot, storage, persistenceService, tenant);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Load persisted memory store");
    throw error;
  }
}

export async function ensureMemorySeeds(
  appRoot: string,
  entries: PlatformMemorySeedEntry[] = [],
  skills: PlatformMemorySkillSeed[] = [],
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<void> {
  const store = await ensureStore(appRoot, storage, persistence, tenant);
  const existing = new Set(store.entries.map((entry) => `${entry.scope}\0${entry.title}`));
  const additions = entries
    .filter((entry) => !existing.has(`${entry.scope}\0${entry.title}`))
    .map((entry) => seededEntry(entry.scope, entry.title, entry.content, entry.tags, entry.source));
  if (additions.length) {
    await writeStore(appRoot, {
      ...store,
      entries: [...additions, ...store.entries].slice(0, store.maxEntries || MAX_ENTRIES)
    }, storage, persistence, "memory.entry.seeded", tenant);
  }
  await writeSkillSeeds(appRoot, skills, storage, persistence, tenant);
}

export async function writeStore(
  _appRoot: string,
  store: PlatformMemoryStore,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  eventType = "memory.store.updated",
  tenant: PlatformTenantScope = {}
): Promise<AgentAuditResult> {
  const persistenceService = requireMemoryPersistence(persistence);
  return persistMemoryStore({
    ...store,
    updatedAt: now(),
    entries: store.entries.slice(0, store.maxEntries || MAX_ENTRIES)
  }, storage, persistenceService, eventType, tenant);
}

export function frozenSnapshot(store: PlatformMemoryStore): string {
  const chunks = store.entries
    .filter((entry) => entry.status === "active" && !entry.tags.includes(LONG_TURN_TAG))
    .map((entry) => `[${entry.scope}] ${entry.title}: ${entry.content}`);
  let output = "";
  for (const chunk of chunks) {
    const next = output ? `${output}\n---\n${chunk}` : chunk;
    if (next.length > store.frozenSnapshotCharLimit) {
      break;
    }
    output = next;
  }
  return output;
}

export function scoreText(query: string, text: string): number {
  const normalize = (value: string) => value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const stopWords = new Set([
    "a", "an", "and", "are", "as", "at", "be", "by", "can", "cite", "do", "does", "for", "from",
    "give", "how", "in", "is", "it", "its", "not", "of", "on", "or", "our", "page", "please", "public",
    "recommend", "source", "that", "the", "their", "this", "to", "what", "when", "where", "which", "who",
    "why", "with", "would", "you"
  ]);
  const normalizedQuery = normalize(query);
  const normalizedText = normalize(text);
  if (!normalizedQuery || !normalizedText) {
    return 0;
  }

  const wordTerms = normalizedQuery
    .split(" ")
    .filter((term) => term.length >= 2 && !stopWords.has(term));
  const cjkTerms = [...normalizedQuery.matchAll(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu)]
    .flatMap(([sequence]) => sequence.length <= 2
      ? [sequence]
      : Array.from({ length: sequence.length - 1 }, (_, index) => sequence.slice(index, index + 2)));
  const terms = [...new Set([...wordTerms, ...cjkTerms])];
  let score = 0;
  for (const term of terms) {
    if (normalizedText.includes(term)) {
      score += 1 + Math.min(term.length / 8, 2);
    }
  }

  const meaningfulWords = wordTerms.filter((term) => !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(term));
  for (let index = 0; index < meaningfulWords.length - 1; index += 1) {
    const phrase = `${meaningfulWords[index]} ${meaningfulWords[index + 1]}`;
    if (normalizedText.includes(phrase)) {
      score += 4;
    }
  }
  return score;
}
