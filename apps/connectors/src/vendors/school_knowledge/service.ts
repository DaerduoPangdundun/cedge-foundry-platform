import { createHash, randomUUID } from "node:crypto";
import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorManifest,
  DataConnectionConnectorObjectRef,
  DataConnectionSchemaField,
  DataConnectionSyncArtifact,
  DataConnectionSyncArtifactStreamRow,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import type {
  DataConnectionConnectorRunSyncStreamArtifact,
  DataConnectionConnectorRuntime
} from "../../connector_runtime.js";
import { streamSchoolKnowledgeTextChunks } from "./school_knowledge_stream.js";

export const SCHOOL_KNOWLEDGE_CONNECTOR_ID = "platform.school-knowledge";
export const SCHOOL_KNOWLEDGE_SOURCE_TYPE_ID = "school-knowledge-documents";
export const SCHOOL_KNOWLEDGE_SOURCE_ID = "source-school-knowledge-documents";

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_TEXT_BYTES = 2 * 1024 * 1024;
const DEFAULT_CHUNK_CHARS = 2_000;

type ExtractionKind = "html" | "text" | "pdf_with_text";

export interface SchoolKnowledgeDocumentConfig {
  id: string;
  title: string;
  url: string;
  authority: string;
  version: string;
  effectiveDate: string;
  reviewDate?: string;
  audience?: string;
  sensitivity: string;
  status: string;
  citationLabel: string;
  extractionKind: ExtractionKind;
  textUrl?: string;
  contentPath?: string;
  expectedSha256?: string;
  sendCredential: boolean;
}

export interface SchoolKnowledgeConfig {
  documents: SchoolKnowledgeDocumentConfig[];
  authToken?: string;
  authHeader: string;
  authPrefix: string;
  credentialOrigin?: string;
  timeoutMs: number;
  maxSourceBytes: number;
  maxTextBytes: number;
  chunkChars: number;
}

export interface SchoolKnowledgeRuntimeOptions {
  config?: SchoolKnowledgeConfig;
  fetch?: typeof fetch;
}

type KnowledgeRow = Record<string, unknown>;

const KNOWLEDGE_FIELDS: DataConnectionSchemaField[] = [
  field("documentId", "CHAR"),
  field("chunkId", "CHAR"),
  field("title", "TEXT"),
  field("heading", "TEXT"),
  field("content", "TEXT"),
  field("authority", "TEXT"),
  field("version", "CHAR"),
  field("effectiveDate", "DATE"),
  field("reviewDate", "DATE"),
  field("audience", "TEXT"),
  field("sensitivity", "CHAR"),
  field("status", "CHAR"),
  field("citationLabel", "TEXT"),
  field("sourceUri", "URI"),
  field("sourceContentType", "CHAR"),
  field("retrievedAt", "DATETIME"),
  field("evidenceClass", "CHAR"),
  field("synthetic", "BOOLEAN")
];

export function schoolKnowledgeConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: SCHOOL_KNOWLEDGE_CONNECTOR_ID,
    sourceTypeId: SCHOOL_KNOWLEDGE_SOURCE_TYPE_ID,
    name: "School governed knowledge documents",
    vendor: "Source neutral",
    family: "Education policy and school knowledge",
    protocol: "HTTPS document allowlist",
    version: "0.2.0",
    status: "beta",
    capabilities: ["test_connection", "discover_sources", "inspect_schema", "preview_records", "plan_sync", "run_sync"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
    auth: {
      mode: "platform_secret",
      secretRefRequired: false,
      fields: [
        { name: "documentsJson", label: "Approved document manifest", secret: false, required: true },
        { name: "authToken", label: "Optional private-document token", secret: true, required: false },
        { name: "credentialOrigin", label: "Credential-bound origin", secret: false, required: false }
      ]
    },
    runtime: {
      placement: "connector_service",
      adapterId: SCHOOL_KNOWLEDGE_CONNECTOR_ID,
      artifactTransport: "platform_blob_ndjson_v1",
      serviceName: "school-knowledge-connector-service",
      worker: { type: "foundry_worker", isolation: "service_process" },
      network: { egress: ["direct_egress", "agent_proxy"], defaultEgress: "direct_egress", agentProxyRole: "network_only" },
      notes: [
        "Only explicitly configured document and extraction URLs are requested.",
        "HTML and UTF-8 text are decoded incrementally with bounded parser state; whole-document JSON extraction is retired.",
        "PDF sources require a separately governed UTF-8 text extraction URL; the connector never pretends binary PDF bytes are searchable text."
      ]
    },
    tags: ["education", "policy", "fees", "handbook", "knowledge", "citations"],
    governance: {
      dataClassification: ["school-knowledge", "policy", "citation-ready", "versioned"],
      networkPolicy: "Exact administrator-approved HTTPS document URLs only; redirects are rejected and credentials are restricted to one configured origin.",
      writebackPolicy: "Read-only. This connector exposes no document mutation or publication operation.",
      auditEvents: [
        "connector.testConnection",
        "connector.discoverSources",
        "connector.inspectSchema",
        "connector.previewRecords",
        "connector.planSync",
        "connector.runSync"
      ]
    }
  };
}

export function schoolKnowledgeConfigFromEnv(env: NodeJS.ProcessEnv = process.env): SchoolKnowledgeConfig {
  return {
    documents: parseDocuments(env.SCHOOL_KNOWLEDGE_DOCUMENTS_JSON),
    authToken: clean(env.SCHOOL_KNOWLEDGE_AUTH_TOKEN),
    authHeader: clean(env.SCHOOL_KNOWLEDGE_AUTH_HEADER) ?? "Authorization",
    authPrefix: env.SCHOOL_KNOWLEDGE_AUTH_PREFIX?.trim() ?? "Bearer",
    credentialOrigin: optionalOrigin(env.SCHOOL_KNOWLEDGE_CREDENTIAL_ORIGIN),
    timeoutMs: positiveInt(env.SCHOOL_KNOWLEDGE_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    maxSourceBytes: positiveInt(env.SCHOOL_KNOWLEDGE_MAX_SOURCE_BYTES, DEFAULT_MAX_SOURCE_BYTES),
    maxTextBytes: positiveInt(env.SCHOOL_KNOWLEDGE_MAX_TEXT_BYTES, DEFAULT_MAX_TEXT_BYTES),
    chunkChars: bounded(positiveInt(env.SCHOOL_KNOWLEDGE_CHUNK_CHARS, DEFAULT_CHUNK_CHARS), 500, 10_000, DEFAULT_CHUNK_CHARS)
  };
}

export function createSchoolKnowledgeConnectorServiceRuntime(
  options: SchoolKnowledgeRuntimeOptions = {}
): DataConnectionConnectorRuntime {
  const manifest = schoolKnowledgeConnectorManifest();
  const defaultConfig = options.config ?? schoolKnowledgeConfigFromEnv();
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const requestRuntime = (request: { config?: Record<string, unknown> }) => {
    const config = schoolKnowledgeConfigFromRequest(request, defaultConfig);
    return { config, client: new SchoolKnowledgeClient(config, fetchImpl) };
  };
  return {
    manifest,
    testConnection: async (request) => {
      const { config, client } = requestRuntime(request);
      const blockers = configurationBlockers(config);
      if (blockers.length) return connectionResponse(request, "blocked", "School knowledge connector configuration is incomplete.", blockers);
      try {
        await client.verify(config.documents[0]!);
        return connectionResponse(request, "ready", "The first approved knowledge document was fetched, verified, and extracted.", []);
      } catch (error) {
        return connectionResponse(request, "blocked", "The first approved knowledge document could not be verified.", [errorMessage(error)]);
      }
    },
    discoverSources: async (request) => {
      const { config } = requestRuntime(request);
      const query = request.query?.trim().toLowerCase();
      const limit = bounded(request.limit, 1, 500, 100);
      const sources = config.documents
        .map(objectRef)
        .filter((source) => !query || `${source.name} ${source.description ?? ""}`.toLowerCase().includes(query))
        .slice(0, limit);
      return {
        ok: sources.length > 0,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "discoverSources",
        diagnostics: sources.length ? [] : [diagnostic("warning", "school_knowledge.document_manifest_empty", "No approved school knowledge document is configured.")],
        sources
      };
    },
    inspectSchema: async (request) => {
      const { config } = requestRuntime(request);
      const document = documentForRef(config, request.objectRef);
      return {
        ok: Boolean(document),
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "inspectSchema",
        diagnostics: document ? [] : [diagnostic("error", "school_knowledge.document_not_found", `Unknown school knowledge document ${request.objectRef}.`, request.objectRef)],
        schema: document ? cloneFields(KNOWLEDGE_FIELDS) : []
      };
    },
    previewRecords: async (request) => {
      const { config, client } = requestRuntime(request);
      const document = documentForRef(config, request.objectRef);
      if (!document) return previewResponse(request, [], [], [diagnostic("error", "school_knowledge.document_not_found", `Unknown school knowledge document ${request.objectRef}.`, request.objectRef)]);
      try {
        const rows = await client.preview(document, config.chunkChars, bounded(request.limit, 1, 50, 10));
        const fields = selectedFields(KNOWLEDGE_FIELDS, request.fieldNames);
        return previewResponse(request, fields, rows.map((row) => fields.map((schema) => display(row[schema.name]))), []);
      } catch (error) {
        return previewResponse(request, [], [], [diagnostic("error", "school_knowledge.preview_failed", errorMessage(error), request.objectRef)]);
      }
    },
    planSync: (request) => {
      const { config } = requestRuntime(request);
      const selected = requestedDocuments(config, request.objectRefs);
      const blockers = configurationBlockers(config);
      return {
        ok: selected.length > 0 && blockers.length === 0,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "planSync",
        diagnostics: [],
        plans: selected.map((document) => ({
          syncId: syncId(document),
          sourceId: request.sourceId ?? SCHOOL_KNOWLEDGE_SOURCE_ID,
          name: `School knowledge: ${document.title}`,
          mode: request.mode ?? "batch",
          transactionType: request.transactionType ?? "snapshot",
          target: request.targetFolder ?? "School Knowledge/Policy Clauses",
          objectRefs: [objectRef(document).objectRef],
          blockers
        }))
      };
    },
    runSyncStream: async (request) => {
      const { config, client } = requestRuntime(request);
      const selected = requestedDocuments(config, request.objectRefs?.length ? request.objectRefs : request.syncIds);
      const runs: DataConnectionSyncRunRecord[] = [];
      const artifacts: DataConnectionConnectorRunSyncStreamArtifact[] = [];
      for (const document of selected) {
        const prepared = await prepareDocument(config, client, request, document);
        runs.push(prepared.run);
        if (prepared.stream) artifacts.push(prepared.stream);
      }
      return {
        artifacts,
        response: {
          ok: runs.length > 0 && runs.every((run) => run.status === "completed"),
          kind: "data_connection_connector_response",
          generatedAt: new Date().toISOString(),
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "runSync",
          diagnostics: [],
          runs
        }
      };
    }
  };
}

export function schoolKnowledgeConfigFromRequest(
  request: { config?: Record<string, unknown> },
  defaults: SchoolKnowledgeConfig
): SchoolKnowledgeConfig {
  const runtime = request.config?.schoolKnowledgeRuntime;
  if (!isRecord(runtime)) return defaults;
  return {
    documents: parseDocuments(clean(runtime.documentsJson)),
    authToken: clean(runtime.authToken),
    authHeader: headerName(clean(runtime.authHeader) ?? "Authorization"),
    authPrefix: typeof runtime.authPrefix === "string" ? runtime.authPrefix.trim() : "Bearer",
    credentialOrigin: optionalOrigin(clean(runtime.credentialOrigin)),
    timeoutMs: bounded(positiveInt(clean(runtime.timeoutMs), DEFAULT_TIMEOUT_MS), 250, 30_000, DEFAULT_TIMEOUT_MS),
    maxSourceBytes: bounded(positiveInt(clean(runtime.maxSourceBytes), DEFAULT_MAX_SOURCE_BYTES), 1_024, 100 * 1024 * 1024, DEFAULT_MAX_SOURCE_BYTES),
    maxTextBytes: bounded(positiveInt(clean(runtime.maxTextBytes), DEFAULT_MAX_TEXT_BYTES), 1_024, 20 * 1024 * 1024, DEFAULT_MAX_TEXT_BYTES),
    chunkChars: bounded(positiveInt(clean(runtime.chunkChars), DEFAULT_CHUNK_CHARS), 500, 10_000, DEFAULT_CHUNK_CHARS)
  };
}

interface DocumentStreamEvidence {
  sourceContentType?: string;
  sourceChecksumSha256?: string;
  extractedTextChecksumSha256?: string;
  retrievedAt?: string;
  complete: boolean;
}

interface OpenDocumentResponse {
  contentType: string;
  retrievedAt: string;
  bytes: AsyncIterable<Uint8Array>;
}

const SCHOOL_KNOWLEDGE_RESPONSE_CHUNK_MAX_BYTES = 1024 * 1024;

class SchoolKnowledgeClient {
  constructor(private readonly config: SchoolKnowledgeConfig, private readonly fetchImpl: typeof fetch) {}

  assertDocumentAccess(document: SchoolKnowledgeDocumentConfig): void {
    if (!document.sendCredential) return;
    if (!this.config.authToken || !this.config.credentialOrigin) {
      throw new Error("Private school knowledge document requires authToken and credentialOrigin.");
    }
    if (approvedUrl(document.url).origin !== this.config.credentialOrigin) {
      throw new Error("School knowledge credential cannot be sent outside credentialOrigin.");
    }
    if (document.textUrl && approvedUrl(document.textUrl).origin !== this.config.credentialOrigin) {
      throw new Error("School knowledge credential cannot be sent outside credentialOrigin.");
    }
  }

  streamRows(
    document: SchoolKnowledgeDocumentConfig,
    chunkChars: number,
    evidence: DocumentStreamEvidence
  ): AsyncIterable<KnowledgeRow> {
    this.assertDocumentAccess(document);
    return this.streamDocumentRows(document, chunkChars, evidence);
  }

  async verify(document: SchoolKnowledgeDocumentConfig): Promise<void> {
    const evidence: DocumentStreamEvidence = { complete: false };
    for await (const _row of this.streamRows(document, this.config.chunkChars, evidence)) {
      // Drain the complete stream so checksum and extraction evidence are verified.
    }
  }

  async preview(document: SchoolKnowledgeDocumentConfig, chunkChars: number, limit: number): Promise<KnowledgeRow[]> {
    const evidence: DocumentStreamEvidence = { complete: false };
    const rows: KnowledgeRow[] = [];
    for await (const row of this.streamRows(document, chunkChars, evidence)) {
      if (rows.length < limit) rows.push(row);
    }
    return rows;
  }

  private async *streamDocumentRows(
    document: SchoolKnowledgeDocumentConfig,
    chunkChars: number,
    evidence: DocumentStreamEvidence
  ): AsyncGenerator<KnowledgeRow> {
    const source = await this.open(document.url, document.sendCredential, this.config.maxSourceBytes);
    evidence.sourceContentType = source.contentType;
    evidence.retrievedAt = source.retrievedAt;
    const sourceDigest = createHash("sha256");
    let textBytes: AsyncIterable<Uint8Array>;
    let extractionKind: "html" | "text";
    let extractedDigest: ReturnType<typeof createHash> | undefined;
    if (document.extractionKind === "pdf_with_text") {
      for await (const chunk of source.bytes) sourceDigest.update(chunk);
      const sourceChecksum = sourceDigest.digest("hex");
      assertExpectedChecksum(document, sourceChecksum);
      evidence.sourceChecksumSha256 = sourceChecksum;
      if (!document.textUrl) throw new Error(`PDF knowledge document ${document.id} requires textUrl.`);
      const extracted = await this.open(document.textUrl, document.sendCredential, this.config.maxTextBytes);
      extractedDigest = createHash("sha256");
      textBytes = digestingBytes(extracted.bytes, extractedDigest);
      extractionKind = "text";
    } else {
      textBytes = limitTextBytes(digestingBytes(source.bytes, sourceDigest), this.config.maxTextBytes, document.id);
      extractionKind = document.extractionKind;
    }
    let rows = 0;
    for await (const chunk of streamSchoolKnowledgeTextChunks(textBytes, {
      extractionKind,
      contentPath: document.contentPath,
      chunkChars
    })) {
      rows += 1;
      yield knowledgeRow(document, evidence, chunk, rows);
    }
    if (!rows) throw new Error(`School knowledge extraction produced no text for ${document.id}.`);
    if (document.extractionKind === "pdf_with_text") {
      evidence.extractedTextChecksumSha256 = extractedDigest!.digest("hex");
    } else {
      const sourceChecksum = sourceDigest.digest("hex");
      assertExpectedChecksum(document, sourceChecksum);
      evidence.sourceChecksumSha256 = sourceChecksum;
    }
    evidence.complete = true;
  }

  private async open(url: string, sendCredential: boolean, maxBytes: number): Promise<OpenDocumentResponse> {
    const parsed = approvedUrl(url);
    const headers: Record<string, string> = { accept: "text/html,text/plain,application/pdf;q=0.9" };
    if (sendCredential) {
      if (!this.config.authToken || !this.config.credentialOrigin) throw new Error("Private school knowledge document requires authToken and credentialOrigin.");
      if (parsed.origin !== this.config.credentialOrigin) throw new Error("School knowledge credential cannot be sent outside credentialOrigin.");
      headers[this.config.authHeader] = [this.config.authPrefix, this.config.authToken].filter(Boolean).join(" ");
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const response = await this.fetchImpl(parsed, { method: "GET", headers, redirect: "error", signal: controller.signal });
      if (!response.ok) throw new Error(`School knowledge HTTP ${response.status} for ${parsed.toString()}.`);
      const declared = Number(response.headers.get("content-length") ?? "0");
      if (Number.isFinite(declared) && declared > maxBytes) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error(`School knowledge response exceeds ${maxBytes} bytes.`);
      }
      if (!response.body) throw new Error(`School knowledge response body is empty for ${parsed.toString()}.`);
      return {
        contentType: response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() || "application/octet-stream",
        retrievedAt: new Date().toISOString(),
        bytes: boundedResponseBytes(response.body, maxBytes, controller, timeout)
      };
    } catch (error) {
      clearTimeout(timeout);
      throw error;
    }
  }
}

async function* boundedResponseBytes(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
  controller: AbortController,
  timeout: ReturnType<typeof setTimeout>
): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value.byteLength > SCHOOL_KNOWLEDGE_RESPONSE_CHUNK_MAX_BYTES) {
        throw new Error(`School knowledge response chunk exceeds ${SCHOOL_KNOWLEDGE_RESPONSE_CHUNK_MAX_BYTES} bytes.`);
      }
      total += value.byteLength;
      if (total > maxBytes) throw new Error(`School knowledge response exceeds ${maxBytes} bytes.`);
      yield value;
    }
  } catch (error) {
    controller.abort(error);
    await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    clearTimeout(timeout);
    reader.releaseLock();
  }
}

async function* digestingBytes(
  bytes: AsyncIterable<Uint8Array>,
  digest: ReturnType<typeof createHash>
): AsyncGenerator<Uint8Array> {
  for await (const chunk of bytes) {
    digest.update(chunk);
    yield chunk;
  }
}

async function* limitTextBytes(
  bytes: AsyncIterable<Uint8Array>,
  maxBytes: number,
  documentId: string
): AsyncGenerator<Uint8Array> {
  let total = 0;
  for await (const chunk of bytes) {
    total += chunk.byteLength;
    if (total > maxBytes) throw new Error(`School knowledge text for ${documentId} exceeds the configured text limit.`);
    yield chunk;
  }
}

function assertExpectedChecksum(document: SchoolKnowledgeDocumentConfig, actual: string): void {
  if (document.expectedSha256 && actual !== document.expectedSha256) {
    throw new Error(`School knowledge checksum mismatch for ${document.id}.`);
  }
}

async function prepareDocument(
  config: SchoolKnowledgeConfig,
  client: SchoolKnowledgeClient,
  request: Parameters<NonNullable<DataConnectionConnectorRuntime["runSyncStream"]>>[0],
  document: SchoolKnowledgeDocumentConfig
): Promise<{ run: DataConnectionSyncRunRecord; stream?: DataConnectionConnectorRunSyncStreamArtifact }> {
  const startedAt = new Date().toISOString();
  const blockers = configurationBlockers(config);
  if (!blockers.length) {
    try {
      client.assertDocumentAccess(document);
    } catch (error) {
      blockers.push(errorMessage(error));
    }
  }
  const evidence: DocumentStreamEvidence = { complete: false };
  const artifact: DataConnectionSyncArtifact | undefined = blockers.length ? undefined : {
    artifactId: `school-knowledge:${document.id}:${randomUUID()}`,
    kind: "snapshot_table",
    name: `${document.title} citation-ready chunks`,
    entityRef: objectRef(document).objectRef,
    fields: cloneFields(KNOWLEDGE_FIELDS),
    truncated: false,
    generatedAt: new Date().toISOString(),
    security: { policyId: "connector:platform.school-knowledge", markings: ["school-knowledge", document.sensitivity, "citation-ready"] },
    metadata: {
      connectorId: SCHOOL_KNOWLEDGE_CONNECTOR_ID,
      documentId: document.id,
      sourceUri: document.url,
      version: document.version,
      extractionMode: "bounded_stream_v2"
    }
  };
  const runId = `school-knowledge-${randomUUID()}`;
  const run: DataConnectionSyncRunRecord = {
    runId,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    sourceInstanceId: request.sourceId ?? SCHOOL_KNOWLEDGE_SOURCE_ID,
    snapshotId: `snapshot-${runId}`,
    syncId: syncId(document),
    syncName: `School knowledge: ${document.title}`,
    sourceId: request.sourceId ?? SCHOOL_KNOWLEDGE_SOURCE_ID,
    sourceName: "School governed knowledge documents",
    status: blockers.length ? "blocked" : "completed",
    mode: "batch",
    transactionType: request.transactionType ?? "snapshot",
    objectRefs: [objectRef(document).objectRef],
    target: "School Knowledge/Policy Clauses",
    dryRun: request.dryRun ?? true,
    startedAt,
    finishedAt: new Date().toISOString(),
    detail: blockers[0] ?? `Verified ${document.title} and prepared citation chunks for bounded streaming.`,
    blockers,
    toolNames: ["school-knowledge.documents", "school-knowledge.citation-chunks"],
    security: { policyId: "connector:platform.school-knowledge", markings: ["school-knowledge", document.sensitivity, "citation-ready"] },
    ...(artifact ? { artifacts: [artifact] } : {})
  };
  return {
    run,
    ...(artifact ? {
      stream: {
        artifactId: artifact.artifactId,
        runId,
        rows: streamKnowledgeRows(client.streamRows(document, config.chunkChars, evidence)),
        completionMetadata: () => documentCompletionMetadata(document, evidence)
      }
    } : {})
  };
}

function knowledgeRow(
  document: SchoolKnowledgeDocumentConfig,
  evidence: DocumentStreamEvidence,
  chunk: { heading: string; content: string },
  index: number
): KnowledgeRow {
  return {
    documentId: document.id,
    chunkId: `${document.id}:${String(index).padStart(4, "0")}`,
    title: document.title,
    heading: chunk.heading,
    content: chunk.content,
    authority: document.authority,
    version: document.version,
    effectiveDate: document.effectiveDate,
    reviewDate: document.reviewDate ?? "",
    audience: document.audience ?? "",
    sensitivity: document.sensitivity,
    status: document.status,
    citationLabel: `${document.citationLabel} §${index}`,
    sourceUri: document.url,
    sourceContentType: evidence.sourceContentType ?? "",
    retrievedAt: evidence.retrievedAt ?? "",
    evidenceClass: document.status === "approved" ? "approved_document" : "candidate_document",
    synthetic: false
  };
}

async function* streamKnowledgeRows(
  rows: AsyncIterable<KnowledgeRow>
): AsyncGenerator<DataConnectionSyncArtifactStreamRow> {
  for await (const row of rows) {
    yield {
      row: KNOWLEDGE_FIELDS.map((schema) => display(row[schema.name])),
      rowKey: display(row.chunkId)
    };
  }
}

function documentCompletionMetadata(
  document: SchoolKnowledgeDocumentConfig,
  evidence: DocumentStreamEvidence
): Record<string, string> {
  if (!evidence.complete || !evidence.sourceChecksumSha256 || !evidence.sourceContentType || !evidence.retrievedAt) {
    throw new Error(`School knowledge stream evidence is incomplete for ${document.id}.`);
  }
  return {
    sourceChecksumSha256: evidence.sourceChecksumSha256,
    sourceContentType: evidence.sourceContentType,
    retrievedAt: evidence.retrievedAt,
    ...(evidence.extractedTextChecksumSha256
      ? { extractedTextChecksumSha256: evidence.extractedTextChecksumSha256 }
      : {})
  };
}

function parseDocuments(value: string | undefined): SchoolKnowledgeDocumentConfig[] {
  if (!value?.trim()) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) throw new Error("SCHOOL_KNOWLEDGE_DOCUMENTS_JSON must be a JSON array.");
  const documents = parsed.map((entry, index) => parseDocument(entry, index));
  if (new Set(documents.map((document) => document.id)).size !== documents.length) throw new Error("School knowledge document ids must be unique.");
  return documents;
}

function parseDocument(value: unknown, index: number): SchoolKnowledgeDocumentConfig {
  if (!isRecord(value)) throw new Error(`School knowledge document ${index + 1} must be an object.`);
  const required = (fieldName: string): string => {
    const selected = clean(value[fieldName]);
    if (!selected) throw new Error(`School knowledge document ${index + 1} requires ${fieldName}.`);
    return selected;
  };
  const extractionKind = required("extractionKind");
  if (!["html", "text", "pdf_with_text"].includes(extractionKind)) {
    throw new Error(`School knowledge document ${index + 1} has unsupported extractionKind; whole-document JSON extraction is retired.`);
  }
  const url = approvedUrl(required("url")).toString();
  const textUrl = clean(value.textUrl) ? approvedUrl(clean(value.textUrl)!).toString() : undefined;
  if (extractionKind === "pdf_with_text" && !textUrl) throw new Error(`School knowledge PDF document ${index + 1} requires textUrl.`);
  const expectedSha256 = clean(value.expectedSha256)?.toLowerCase();
  if (expectedSha256 && !/^[a-f0-9]{64}$/.test(expectedSha256)) throw new Error(`School knowledge document ${index + 1} expectedSha256 is invalid.`);
  return {
    id: safeId(required("id")),
    title: required("title"),
    url,
    authority: required("authority"),
    version: required("version"),
    effectiveDate: requiredDate(value.effectiveDate, index, "effectiveDate"),
    ...(clean(value.reviewDate) ? { reviewDate: requiredDate(value.reviewDate, index, "reviewDate") } : {}),
    ...(clean(value.audience) ? { audience: clean(value.audience) } : {}),
    sensitivity: required("sensitivity"),
    status: required("status"),
    citationLabel: required("citationLabel"),
    extractionKind: extractionKind as ExtractionKind,
    ...(textUrl ? { textUrl } : {}),
    ...(clean(value.contentPath) ? { contentPath: clean(value.contentPath) } : {}),
    ...(expectedSha256 ? { expectedSha256 } : {}),
    sendCredential: value.sendCredential === true
  };
}

function approvedUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("School knowledge document URLs must use HTTPS.");
  if (url.username || url.password) throw new Error("School knowledge document URLs cannot embed credentials.");
  url.hash = "";
  return url;
}

function optionalOrigin(value: string | undefined): string | undefined {
  const selected = clean(value);
  if (!selected) return undefined;
  const url = approvedUrl(selected);
  if (url.pathname !== "/" || url.search) throw new Error("SCHOOL_KNOWLEDGE_CREDENTIAL_ORIGIN must be an HTTPS origin without path or query.");
  return url.origin;
}

function requiredDate(value: unknown, index: number, fieldName: string): string {
  const selected = clean(value);
  if (!selected || !/^\d{4}-\d{2}-\d{2}$/.test(selected) || Number.isNaN(Date.parse(`${selected}T00:00:00Z`))) {
    throw new Error(`School knowledge document ${index + 1} ${fieldName} must be YYYY-MM-DD.`);
  }
  return selected;
}

function configurationBlockers(config: SchoolKnowledgeConfig): string[] {
  return [
    ...(!config.documents.length ? ["SCHOOL_KNOWLEDGE_DOCUMENTS_JSON must define at least one approved document."] : []),
    ...(config.documents.some((document) => document.sendCredential) && (!config.authToken || !config.credentialOrigin)
      ? ["Private school knowledge documents require authToken and credentialOrigin."]
      : [])
  ];
}

function objectRef(document: SchoolKnowledgeDocumentConfig): DataConnectionConnectorObjectRef {
  return {
    objectRef: `document:${document.id}`,
    syncId: syncId(document),
    name: document.title,
    type: "Governed school knowledge document",
    path: document.url,
    description: `${document.authority}; version ${document.version}; effective ${document.effectiveDate}; ${document.status}.`,
    metadata: { authority: document.authority, version: document.version, effectiveDate: document.effectiveDate, citationLabel: document.citationLabel, sensitivity: document.sensitivity }
  };
}

function documentForRef(config: SchoolKnowledgeConfig, ref: string): SchoolKnowledgeDocumentConfig | undefined {
  const id = ref.startsWith("document:") ? ref.slice("document:".length) : ref.startsWith("sync-school-knowledge-") ? ref.slice("sync-school-knowledge-".length) : ref;
  return config.documents.find((document) => document.id === id);
}

function requestedDocuments(config: SchoolKnowledgeConfig, refs: string[]): SchoolKnowledgeDocumentConfig[] {
  if (!refs.length || refs.includes(SCHOOL_KNOWLEDGE_SOURCE_ID)) return config.documents;
  return Array.from(new Set(refs.map((ref) => documentForRef(config, ref)).filter((value): value is SchoolKnowledgeDocumentConfig => Boolean(value))));
}

function syncId(document: SchoolKnowledgeDocumentConfig): string {
  return `sync-school-knowledge-${document.id}`;
}

function field(name: string, type: DataConnectionSchemaField["type"]): DataConnectionSchemaField {
  return { name, type, origin: "Governed school knowledge document", linked: 0, nullable: false, sourceField: name };
}

function cloneFields(fields: DataConnectionSchemaField[]): DataConnectionSchemaField[] {
  return fields.map((schema) => ({ ...schema }));
}

function selectedFields(fields: DataConnectionSchemaField[], names: string[] | undefined): DataConnectionSchemaField[] {
  if (!names?.length) return cloneFields(fields);
  const selected = new Set(names);
  return cloneFields(fields.filter((schema) => selected.has(schema.name)));
}

function connectionResponse(request: Parameters<NonNullable<DataConnectionConnectorRuntime["testConnection"]>>[0], status: "ready" | "blocked", summary: string, messages: string[]) {
  return { ok: status === "ready", kind: "data_connection_connector_response" as const, generatedAt: new Date().toISOString(), connectorId: request.connectorId, sourceTypeId: request.sourceTypeId, operation: "testConnection" as const, status, summary, diagnostics: messages.map((message) => diagnostic(status === "ready" ? "info" : "error", "school_knowledge.connection", message)) };
}

function previewResponse(request: Parameters<NonNullable<DataConnectionConnectorRuntime["previewRecords"]>>[0], fields: DataConnectionSchemaField[], rows: string[][], diagnostics: DataConnectionConnectorDiagnostic[]) {
  return { ok: diagnostics.every((item) => item.severity !== "error"), kind: "data_connection_connector_response" as const, generatedAt: new Date().toISOString(), connectorId: request.connectorId, sourceTypeId: request.sourceTypeId, operation: "previewRecords" as const, diagnostics, fields, rows, rowCount: rows.length, masked: false };
}

function diagnostic(severity: DataConnectionConnectorDiagnostic["severity"], code: string, message: string, target?: string): DataConnectionConnectorDiagnostic {
  return { severity, code, message, ...(target ? { target } : {}) };
}

function safeId(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!normalized) throw new Error("School knowledge document id is invalid.");
  return normalized;
}

function display(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function bounded(value: number | undefined, min: number, max: number, fallback: number): number {
  const selected = Number.isFinite(value) ? Math.floor(value!) : fallback;
  return Math.max(min, Math.min(max, selected));
}

function clean(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function headerName(value: string): string {
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u.test(value)) {
    throw new Error("School knowledge credential header is invalid.");
  }
  return value;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
