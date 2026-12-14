import { createHash, randomUUID } from "node:crypto";
import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorHealthEvidence,
  DataConnectionConnectorManifest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionConnectorWriteBackRequest,
  DataConnectionConnectorWriteBackResult,
  DataConnectionSchemaField,
  DataConnectionSyncArtifact,
  DataConnectionSyncArtifactStreamRow,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import { singleUseConnectorRequestBody } from "#shared/data-connection";
import type {
  DataConnectionConnectorRunSyncStreamArtifact,
  DataConnectionConnectorRunSyncStreamResult,
  DataConnectionConnectorRuntime
} from "../../connector_runtime.js";
import {
  CONNECTOR_CONTROL_RESPONSE_MAX_BYTES,
  CONNECTOR_PAGE_RESPONSE_MAX_BYTES,
  readBoundedConnectorResponseJson
} from "../../bounded_http_response.js";
import {
  communicationEvidencePolicyBlockers,
  createCommunicationEvidenceEnvelope,
  type CommunicationEvidencePolicy
} from "../communication_evidence.js";

export const GMAIL_PERSONAL_CONNECTOR_ID = "platform.gmail-personal";
export const GMAIL_PERSONAL_SOURCE_TYPE_ID = "gmail-personal";
export const GMAIL_PERSONAL_SOURCE_ID = "source-gmail-personal";

const GMAIL_ORIGIN = "https://gmail.googleapis.com";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API_ROOT = "/gmail/v1";
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_PREVIEW_LIMIT = 10;
const DEFAULT_SYNC_MAX_RECORDS = 500;
const DEFAULT_MAX_BODY_CHARS = 200_000;
const CHECKPOINT_PREFIX = "gmail-history-v1:";

type JsonRecord = Record<string, unknown>;

export interface GmailPersonalConfig {
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  userId: string;
  labelIds: string[];
  mailScope: "approved_labels" | "all_mail";
  includeSpamTrash: boolean;
  query?: string;
  timeoutMs: number;
  previewLimit: number;
  syncMaxRecords: number;
  maxBodyChars: number;
  downloadAttachments: boolean;
  maxAttachmentBytes: number;
  maxTotalAttachmentBytes: number;
  draftWritebackEnabled: boolean;
  sendWritebackEnabled: boolean;
  mailboxMutationEnabled: boolean;
  permanentDeleteEnabled: boolean;
  evidencePolicy: CommunicationEvidencePolicy;
}

export interface GmailPersonalRuntimeOptions {
  config?: GmailPersonalConfig;
  fetch?: typeof fetch;
  clock?: () => number;
}

const MESSAGE_FIELDS: DataConnectionSchemaField[] = [
  field("id", "CHAR"),
  field("threadId", "CHAR"),
  field("historyId", "CHAR"),
  field("changeType", "CHAR"),
  field("internalDate", "DATETIME"),
  field("labelIds", "JSON"),
  field("messageId", "CHAR"),
  field("inReplyTo", "CHAR"),
  field("references", "TEXT"),
  field("from", "TEXT"),
  field("to", "TEXT"),
  field("cc", "TEXT"),
  field("subject", "TEXT"),
  field("sentDate", "TEXT"),
  field("snippet", "TEXT"),
  field("textBody", "TEXT"),
  field("htmlBody", "TEXT"),
  field("bodyTruncated", "BOOLEAN"),
  field("attachments", "JSON"),
  field("webLink", "URI")
];

const EVIDENCE_FIELDS: DataConnectionSchemaField[] = [
  field("evidenceId", "CHAR"),
  field("evidenceVersion", "CHAR"),
  field("evidenceContentSha256", "CHAR"),
  field("evidenceSourceUri", "URI"),
  field("evidenceCapturedAt", "DATETIME"),
  field("evidencePolicyId", "CHAR"),
  field("evidenceRetentionPolicyId", "CHAR"),
  field("evidenceCollectionAuthority", "CHAR"),
  field("evidenceResidency", "CHAR"),
  field("evidenceImmutable", "BOOLEAN")
];

export function gmailPersonalConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: GMAIL_PERSONAL_CONNECTOR_ID,
    sourceTypeId: GMAIL_PERSONAL_SOURCE_TYPE_ID,
    name: "Personal Gmail communications",
    vendor: "Google",
    family: "Mail communications",
    protocol: "Gmail REST / OAuth 2.0",
    version: "0.1.0",
    status: "beta",
    capabilities: ["test_connection", "discover_sources", "inspect_schema", "preview_records", "plan_sync", "run_sync", "governed_writeback"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"],
    auth: {
      mode: "platform_secret",
      secretRefRequired: true,
      fields: [
        { name: "clientId", label: "Google OAuth client ID", secret: false, required: true },
        { name: "clientSecret", label: "Google OAuth client secret", secret: true, required: true },
        { name: "refreshToken", label: "Google OAuth refresh token", secret: true, required: true },
        { name: "mailScope", label: "Mailbox scope (approved_labels or all_mail)", secret: false, required: true },
        { name: "labelIds", label: "Approved Gmail labels", secret: false, required: false },
        { name: "evidencePolicyId", label: "Communication evidence policy ID", secret: false, required: true },
        { name: "evidenceRetentionPolicyId", label: "Evidence retention policy ID", secret: false, required: true },
        { name: "evidenceCollectionAuthority", label: "Configured collection authority", secret: false, required: true },
        { name: "evidenceResidency", label: "Configured evidence residency", secret: false, required: true }
      ]
    },
    runtime: {
      placement: "connector_service",
      adapterId: GMAIL_PERSONAL_CONNECTOR_ID,
      artifactTransport: "platform_blob_ndjson_v1",
      serviceName: "gmail-personal-connector-service",
      worker: { type: "foundry_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: [
        "Uses a user-approved OAuth refresh token and an explicit approved-label or all-mail scope.",
        "Mailbox writes are dry-run by default and split across process-owned draft, send, mutation, and permanent-delete gates."
      ]
    },
    tags: ["education", "gmail", "email", "personal-account"],
    governance: {
      dataClassification: ["personal-data", "student-data", "parent-data", "communications"],
      networkPolicy: "OAuth requests are restricted to oauth2.googleapis.com and mail requests to gmail.googleapis.com; redirects are rejected.",
      writebackPolicy: "Read-only by default. Drafts, sending, mailbox mutation, and permanent deletion use separate process-owned gates, dry-run defaults, explicit justification, and audit records; permanent deletion also requires an exact per-record confirmation.",
      auditEvents: [
        "connector.testConnection", "connector.discoverSources", "connector.inspectSchema", "connector.previewRecords",
        "connector.planSync", "connector.runSync", "connector.writeBackRecords"
      ]
    }
  };
}

export function gmailPersonalConfigFromEnv(env: NodeJS.ProcessEnv = process.env): GmailPersonalConfig {
  return {
    clientId: clean(env.GMAIL_OAUTH_CLIENT_ID),
    clientSecret: clean(env.GMAIL_OAUTH_CLIENT_SECRET),
    refreshToken: clean(env.GMAIL_OAUTH_REFRESH_TOKEN),
    userId: clean(env.GMAIL_USER_ID) ?? "me",
    labelIds: uniqueList(env.GMAIL_LABEL_IDS ?? "INBOX"),
    mailScope: env.GMAIL_MAIL_SCOPE === "all_mail" ? "all_mail" : "approved_labels",
    includeSpamTrash: truthy(env.GMAIL_INCLUDE_SPAM_TRASH),
    query: clean(env.GMAIL_QUERY),
    timeoutMs: positiveInt(env.GMAIL_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    previewLimit: positiveInt(env.GMAIL_PREVIEW_LIMIT, DEFAULT_PREVIEW_LIMIT),
    syncMaxRecords: positiveInt(env.GMAIL_SYNC_MAX_RECORDS, DEFAULT_SYNC_MAX_RECORDS),
    maxBodyChars: positiveInt(env.GMAIL_MAX_BODY_CHARS, DEFAULT_MAX_BODY_CHARS),
    downloadAttachments: truthy(env.GMAIL_DOWNLOAD_ATTACHMENTS),
    maxAttachmentBytes: positiveInt(env.GMAIL_MAX_ATTACHMENT_BYTES, 5_000_000),
    maxTotalAttachmentBytes: positiveInt(env.GMAIL_MAX_TOTAL_ATTACHMENT_BYTES, 10_000_000),
    draftWritebackEnabled: truthy(env.GMAIL_ENABLE_DRAFT_WRITEBACK),
    sendWritebackEnabled: truthy(env.GMAIL_ENABLE_SEND_WRITEBACK),
    mailboxMutationEnabled: truthy(env.GMAIL_ENABLE_MAILBOX_MUTATION),
    permanentDeleteEnabled: truthy(env.GMAIL_ENABLE_PERMANENT_DELETE),
    evidencePolicy: {
      policyId: clean(env.GMAIL_EVIDENCE_POLICY_ID) ?? "",
      retentionPolicyId: clean(env.GMAIL_EVIDENCE_RETENTION_POLICY_ID) ?? "",
      collectionAuthority: clean(env.GMAIL_EVIDENCE_COLLECTION_AUTHORITY) ?? "",
      residency: clean(env.GMAIL_EVIDENCE_RESIDENCY) ?? ""
    }
  };
}

export function gmailPersonalConfigFromRequest(
  request: { config?: Record<string, unknown> },
  defaults: GmailPersonalConfig
): GmailPersonalConfig {
  const runtime = request.config?.gmailPersonalRuntime;
  if (!isRecord(runtime)) return defaults;
  return {
    clientId: clean(runtime.clientId),
    clientSecret: clean(runtime.clientSecret),
    refreshToken: clean(runtime.refreshToken),
    userId: clean(runtime.userId) ?? "me",
    labelIds: uniqueList(clean(runtime.labelIds) ?? "INBOX"),
    mailScope: clean(runtime.mailScope) === "all_mail" ? "all_mail" : "approved_labels",
    includeSpamTrash: truthy(runtime.includeSpamTrash),
    query: clean(runtime.query),
    timeoutMs: bounded(positiveInt(clean(runtime.timeoutMs), DEFAULT_TIMEOUT_MS), 250, 30_000, DEFAULT_TIMEOUT_MS),
    previewLimit: bounded(positiveInt(clean(runtime.previewLimit), DEFAULT_PREVIEW_LIMIT), 1, 100, DEFAULT_PREVIEW_LIMIT),
    syncMaxRecords: bounded(positiveInt(clean(runtime.syncMaxRecords), DEFAULT_SYNC_MAX_RECORDS), 1, 10_000, DEFAULT_SYNC_MAX_RECORDS),
    maxBodyChars: bounded(positiveInt(clean(runtime.maxBodyChars), DEFAULT_MAX_BODY_CHARS), 1_000, 2_000_000, DEFAULT_MAX_BODY_CHARS),
    downloadAttachments: truthy(runtime.downloadAttachments),
    maxAttachmentBytes: bounded(positiveInt(clean(runtime.maxAttachmentBytes), 5_000_000), 1, 25_000_000, 5_000_000),
    maxTotalAttachmentBytes: bounded(positiveInt(clean(runtime.maxTotalAttachmentBytes), 10_000_000), 1, 50_000_000, 10_000_000),
    // A project request cannot enable a process-owned external-write gate.
    draftWritebackEnabled: defaults.draftWritebackEnabled,
    sendWritebackEnabled: defaults.sendWritebackEnabled,
    mailboxMutationEnabled: defaults.mailboxMutationEnabled,
    permanentDeleteEnabled: defaults.permanentDeleteEnabled,
    evidencePolicy: {
      policyId: clean(runtime.evidencePolicyId) ?? "",
      retentionPolicyId: clean(runtime.evidenceRetentionPolicyId) ?? "",
      collectionAuthority: clean(runtime.evidenceCollectionAuthority) ?? "",
      residency: clean(runtime.evidenceResidency) ?? ""
    }
  };
}

export function createGmailPersonalConnectorServiceRuntime(
  options: GmailPersonalRuntimeOptions = {}
): DataConnectionConnectorRuntime {
  const manifest = gmailPersonalConnectorManifest();
  const defaults = options.config ?? gmailPersonalConfigFromEnv();
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const clock = options.clock ?? Date.now;
  const scoped = (request: { config?: Record<string, unknown> }) => {
    const config = gmailPersonalConfigFromRequest(request, defaults);
    return { config, client: new GmailPersonalClient(config, fetchImpl, clock) };
  };
  return {
    manifest,
    testConnection: async (request) => {
      const { config, client } = scoped(request);
      const blockers = configBlockers(config);
      if (blockers.length) return connectionResponse(request, "blocked", "Gmail connector configuration is incomplete.", blockers);
      try {
        const profile = await client.profile();
        const summary = `Gmail accepted OAuth access for ${clean(profile.emailAddress) ?? "the configured user"}.`;
        return connectionResponse(request, "ready", summary, [], gmailHealthEvidence(request, config, summary));
      } catch (error) {
        return connectionResponse(request, "blocked", "Gmail did not accept the configured OAuth credential.", [errorMessage(error)]);
      }
    },
    discoverSources: async (request) => {
      const { config } = scoped(request);
      const source = objectRef(config);
      const query = request.query?.trim().toLowerCase();
      const sources = !query || `${source.name} ${source.description ?? ""}`.toLowerCase().includes(query) ? [source] : [];
      return {
        ok: sources.length > 0,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "discoverSources",
        diagnostics: sources.length ? [] : [diagnostic("warning", "gmail.scope_missing", "The configured Gmail scope did not match the query.")],
        sources
      };
    },
    inspectSchema: async (request) => {
      const { config } = scoped(request);
      const known = request.objectRef === objectRef(config).objectRef || request.objectRef === syncId(config);
      return {
        ok: known,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "inspectSchema",
        diagnostics: known ? [] : [diagnostic("error", "gmail.resource_not_found", `Unknown Gmail resource ${request.objectRef}.`, request.objectRef)],
        schema: known ? schemaFields() : []
      };
    },
    previewRecords: async (request) => {
      const { config, client } = scoped(request);
      if (request.objectRef !== objectRef(config).objectRef && request.objectRef !== syncId(config)) {
        return previewResponse(request, [], [], [diagnostic("error", "gmail.resource_not_found", `Unknown Gmail resource ${request.objectRef}.`, request.objectRef)]);
      }
      try {
        const records = await client.snapshot(bounded(request.limit, 1, config.previewLimit, config.previewLimit));
        const fields = selectedFields(schemaFields(), request.fieldNames);
        return previewResponse(request, fields, records.records.map((record) => fields.map((schema) => display(record[schema.sourceField ?? schema.name]))), []);
      } catch (error) {
        return previewResponse(request, [], [], [diagnostic("error", "gmail.preview_failed", errorMessage(error), request.objectRef)]);
      }
    },
    planSync: (request) => {
      const { config } = scoped(request);
      const selected = !request.objectRefs.length || request.objectRefs.some((ref) => ref === objectRef(config).objectRef || ref === syncId(config));
      const blockers = configBlockers(config);
      return {
        ok: selected && blockers.length === 0,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "planSync",
        diagnostics: [],
        plans: selected ? [{
          syncId: syncId(config),
          sourceId: request.sourceId ?? GMAIL_PERSONAL_SOURCE_ID,
          name: "Personal Gmail approved messages",
          mode: request.mode ?? "batch",
          transactionType: request.transactionType ?? "update",
          target: request.targetFolder ?? "Gmail/messages",
          objectRefs: [objectRef(config).objectRef],
          blockers
        }] : []
      };
    },
    runSyncStream: async (request) => {
      const { config, client } = scoped(request);
      const selected = !request.objectRefs?.length || request.objectRefs.some((ref) => ref === objectRef(config).objectRef || ref === syncId(config))
        || request.syncIds.includes(syncId(config));
      const prepared = selected ? await runMessagesStream(config, client, request) : undefined;
      const runs = prepared ? [prepared.run] : [];
      return {
        artifacts: prepared?.stream ? [prepared.stream] : [],
        response: {
          ok: runs.length === 1 && runs[0]!.status === "completed",
          kind: "data_connection_connector_response",
          generatedAt: new Date().toISOString(),
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "runSync",
          diagnostics: [],
          runs
        }
      };
    },
    writeBackRecords: async (request) => {
      const { config, client } = scoped(request);
      return governedMailboxWrite(config, client, request);
    }
  };
}

type SnapshotPlan = { ids: string[]; checkpointAfter: string; truncated: boolean };
type SnapshotResult = { records: JsonRecord[]; checkpointAfter: string; truncated: boolean };
type IncrementalChange = { id: string; operation: "upsert" | "delete"; threadId?: string; historyId: string };
type IncrementalPlan = { changes: IncrementalChange[]; checkpointAfter: string };

class GmailMutationError extends Error {}

class GmailPersonalClient {
  private token?: { value: string; expiresAt: number };
  constructor(
    private readonly config: GmailPersonalConfig,
    private readonly fetchImpl: typeof fetch,
    private readonly clock: () => number
  ) {}

  async profile(): Promise<JsonRecord> {
    return this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/profile`);
  }

  async snapshot(limit: number): Promise<SnapshotResult> {
    const plan = await this.planSnapshot(limit);
    const records: JsonRecord[] = [];
    for await (const record of this.snapshotRecords(plan.ids)) records.push(record);
    return { records, checkpointAfter: plan.checkpointAfter, truncated: plan.truncated };
  }

  async planSnapshot(limit: number): Promise<SnapshotPlan> {
    const profile = await this.profile();
    const historyId = requiredString(profile.historyId, "Gmail profile historyId");
    const ids: string[] = [];
    let pageToken: string | undefined;
    let truncated = false;
    do {
      const query = new URLSearchParams({ maxResults: String(Math.min(500, limit - ids.length)) });
      if (this.config.mailScope === "approved_labels") for (const label of this.config.labelIds) query.append("labelIds", label);
      if (this.config.query) query.set("q", this.config.query);
      if (this.config.includeSpamTrash) query.set("includeSpamTrash", "true");
      if (pageToken) query.set("pageToken", pageToken);
      const page = await this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/messages?${query}`);
      for (const item of array(page.messages).filter(isRecord)) {
        const id = clean(item.id);
        if (id && !ids.includes(id)) ids.push(id);
        if (ids.length >= limit) break;
      }
      pageToken = clean(page.nextPageToken);
      if (ids.length >= limit && pageToken) truncated = true;
    } while (pageToken && ids.length < limit);
    return { ids, checkpointAfter: encodeCheckpoint(this.config, historyId), truncated };
  }

  async planIncremental(checkpointValue: string, limit: number): Promise<IncrementalPlan> {
    const checkpoint = decodeCheckpoint(checkpointValue, this.config);
    const changes = new Map<string, { operation: "upsert" | "delete"; threadId?: string; historyId: string }>();
    let pageToken: string | undefined;
    let checkpointHistoryId = checkpoint.historyId;
    do {
      const query = new URLSearchParams({ startHistoryId: checkpoint.historyId, maxResults: "500" });
      if (this.config.mailScope === "approved_labels" && this.config.labelIds.length === 1) query.set("labelId", this.config.labelIds[0]!);
      if (pageToken) query.set("pageToken", pageToken);
      const page = await this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/history?${query}`);
      for (const history of array(page.history).filter(isRecord)) {
        const historyId = clean(history.id) ?? checkpoint.historyId;
        for (const entry of array(history.messagesAdded).filter(isRecord)) setHistoryChange(changes, entry.message, "upsert", historyId);
        for (const entry of array(history.labelsAdded).filter(isRecord)) {
          if (this.config.mailScope === "all_mail" || matchesLabels(entry.labelIds, this.config.labelIds)) setHistoryChange(changes, entry.message, "upsert", historyId);
        }
        for (const entry of array(history.messagesDeleted).filter(isRecord)) setHistoryChange(changes, entry.message, "delete", historyId);
        for (const entry of array(history.labelsRemoved).filter(isRecord)) {
          if (this.config.mailScope === "approved_labels" && matchesLabels(entry.labelIds, this.config.labelIds)) setHistoryChange(changes, entry.message, "delete", historyId);
        }
      }
      if (changes.size > limit) throw new Error(`Gmail incremental change count exceeded the configured ${limit}-record safety limit; checkpoint was not advanced.`);
      checkpointHistoryId = clean(page.historyId) ?? checkpointHistoryId;
      pageToken = clean(page.nextPageToken);
    } while (pageToken);
    return {
      changes: [...changes].map(([id, change]) => ({ id, ...change })),
      checkpointAfter: encodeCheckpoint(this.config, checkpointHistoryId)
    };
  }

  async *snapshotRecords(ids: Iterable<string>): AsyncGenerator<JsonRecord> {
    for (const id of ids) yield await this.message(id, "snapshot");
  }

  async *incrementalRecords(changes: Iterable<IncrementalChange>): AsyncGenerator<{
    record: JsonRecord;
    operation: "update" | "delete";
  }> {
    for (const change of changes) {
      const { id } = change;
      if (change.operation === "delete") {
        yield {
          record: { id, threadId: change.threadId ?? "", historyId: change.historyId, changeType: "deleted" },
          operation: "delete"
        };
        continue;
      }
      const record = await this.message(id, "updated");
      if (!this.matchesConfiguredLabels(record.labelIds)) {
        yield {
          record: { id, threadId: clean(record.threadId) ?? change.threadId ?? "", historyId: change.historyId, changeType: "deleted" },
          operation: "delete"
        };
      } else {
        yield { record, operation: "update" };
      }
    }
  }

  async createDraft(fields: JsonRecord): Promise<JsonRecord> {
    const raw = draftRaw(fields);
    const body: JsonRecord = { message: { raw, ...(clean(fields.threadId) ? { threadId: clean(fields.threadId) } : {}) } };
    return this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/drafts`, { method: "POST", body });
  }

  async updateDraft(draftId: string, fields: JsonRecord): Promise<JsonRecord> {
    return this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/drafts/${encodeURIComponent(draftId)}`, {
      method: "PUT", body: { message: { raw: draftRaw(fields), ...(clean(fields.threadId) ? { threadId: clean(fields.threadId) } : {}) } }
    });
  }

  async sendMessage(fields: JsonRecord): Promise<JsonRecord> {
    return this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/messages/send`, {
      method: "POST", body: { raw: draftRaw(fields), ...(clean(fields.threadId) ? { threadId: clean(fields.threadId) } : {}) }
    });
  }

  async sendDraft(draftId: string): Promise<JsonRecord> {
    return this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/drafts/send`, { method: "POST", body: { id: draftId } });
  }

  async modifyMessage(messageId: string, addLabelIds: string[], removeLabelIds: string[]): Promise<JsonRecord> {
    return this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/messages/${encodeURIComponent(messageId)}/modify`, {
      method: "POST", body: { addLabelIds, removeLabelIds }
    });
  }

  async trashMessage(messageId: string, untrash = false): Promise<JsonRecord> {
    return this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/messages/${encodeURIComponent(messageId)}/${untrash ? "untrash" : "trash"}`, { method: "POST" });
  }

  async permanentlyDeleteMessage(messageId: string): Promise<JsonRecord> {
    return this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/messages/${encodeURIComponent(messageId)}`, { method: "DELETE" });
  }

  private async message(id: string, changeType: string): Promise<JsonRecord> {
    const raw = await this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/messages/${encodeURIComponent(id)}?format=full`);
    const payload = isRecord(raw.payload) ? raw.payload : {};
    const headers = headerMap(payload.headers);
    const bodies = collectBodies(payload);
    if (this.config.downloadAttachments) {
      let total = 0;
      for (const attachment of bodies.attachments) {
        const attachmentId = clean(attachment.attachmentId);
        const inlineData = clean(attachment.inlineDataBase64Url);
        delete attachment.inlineDataBase64Url;
        const declaredSize = typeof attachment.size === "number" ? attachment.size : 0;
        const inlineSize = inlineData ? Buffer.from(inlineData, "base64url").byteLength : 0;
        const boundedSize = Math.max(declaredSize, inlineSize);
        if (boundedSize > this.config.maxAttachmentBytes || total + boundedSize > this.config.maxTotalAttachmentBytes) {
          attachment.downloaded = false;
          attachment.downloadBlocker = "attachment exceeds the configured bounded-download policy";
          continue;
        }
        if (inlineData) {
          attachment.dataBase64Url = inlineData;
          attachment.downloaded = true;
          total += boundedSize;
          continue;
        }
        if (!attachmentId) {
          attachment.downloaded = false;
          attachment.downloadBlocker = "attachment content is unavailable from the Gmail message payload";
          continue;
        }
        const downloaded = await this.gmailJson(`/users/${encodeURIComponent(this.config.userId)}/messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`);
        const data = clean(downloaded.data);
        if (data) {
          attachment.dataBase64Url = data;
          attachment.downloaded = true;
          total += declaredSize;
        }
      }
    }
    for (const attachment of bodies.attachments) delete attachment.inlineDataBase64Url;
    const textBody = truncate(bodies.text.join("\n\n"), this.config.maxBodyChars);
    const htmlBody = truncate(bodies.html.join("\n\n"), this.config.maxBodyChars);
    const internalDateMs = Number(clean(raw.internalDate));
    const normalized: JsonRecord = {
      id,
      threadId: clean(raw.threadId) ?? "",
      historyId: clean(raw.historyId) ?? "",
      changeType,
      internalDate: Number.isFinite(internalDateMs) ? new Date(internalDateMs).toISOString() : "",
      labelIds: array(raw.labelIds).filter((value): value is string => typeof value === "string"),
      messageId: headers.get("message-id") ?? "",
      inReplyTo: headers.get("in-reply-to") ?? "",
      references: headers.get("references") ?? "",
      from: headers.get("from") ?? "",
      to: headers.get("to") ?? "",
      cc: headers.get("cc") ?? "",
      subject: headers.get("subject") ?? "",
      sentDate: headers.get("date") ?? "",
      snippet: clean(raw.snippet) ?? "",
      textBody: textBody.value,
      htmlBody: htmlBody.value,
      bodyTruncated: textBody.truncated || htmlBody.truncated,
      attachments: bodies.attachments,
      webLink: `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(id)}`
    };
    return {
      ...normalized,
      ...createCommunicationEvidenceEnvelope({
        sourceSystemId: GMAIL_PERSONAL_CONNECTOR_ID,
        sourceScopeId: objectRef(this.config).objectRef,
        sourceRecordId: id,
        sourceVersion: clean(raw.historyId) ?? clean(raw.internalDate) ?? id,
        sourceUri: gmailRecordUrl(this.config.userId, id),
        capturedAt: new Date(this.clock()).toISOString(),
        content: normalized,
        policy: this.config.evidencePolicy
      })
    };
  }

  private matchesConfiguredLabels(value: unknown): boolean {
    if (this.config.mailScope === "all_mail") return true;
    if (!this.config.labelIds.length) return true;
    const labels = new Set(array(value).filter((item): item is string => typeof item === "string"));
    return this.config.labelIds.every((label) => labels.has(label));
  }

  private async gmailJson(path: string, init: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: JsonRecord } = {}): Promise<JsonRecord> {
    const token = await this.accessToken();
    const url = gmailUrl(path);
    const method = init.method ?? "GET";
    const headers = new Headers({
      accept: "application/json",
      authorization: `Bearer ${token}`,
      ...(init.body ? { "content-type": "application/json" } : {})
    });
    const request = {
      method,
      redirect: "error" as const,
      ...(method === "GET" ? { headers } : singleUseConnectorRequestBody(init.body ? JSON.stringify(init.body) : "", headers))
    };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const response = await this.fetchImpl(url, { ...request, signal: controller.signal });
      if (!response.ok) {
        const failure = await readBoundedConnectorResponseJson(
          response,
          CONNECTOR_CONTROL_RESPONSE_MAX_BYTES,
          "Gmail API error"
        ).catch(() => undefined);
        const apiError = isRecord(failure) && isRecord(failure.error) ? failure.error : {};
        const apiMessage = clean(apiError.message);
        const apiReason = array(apiError.errors).filter(isRecord).map((item) => clean(item.reason)).find(Boolean);
        const reason = response.status === 404 && path.includes("/history?")
          ? "Gmail history checkpoint expired or is invalid; run a reviewed full snapshot before advancing the checkpoint."
          : `Gmail API HTTP ${response.status}${apiReason ? ` (${apiReason})` : ""}${apiMessage ? `: ${apiMessage}` : "."}`;
        throw new Error(reason);
      }
      if (response.status === 204) return {};
      const parsed = await readBoundedConnectorResponseJson(
        response,
        CONNECTOR_PAGE_RESPONSE_MAX_BYTES,
        "Gmail API"
      );
      return isRecord(parsed) ? parsed : { value: parsed };
    } catch (error) {
      if (method !== "GET") throw new GmailMutationError(errorMessage(error), { cause: error });
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - 60_000 > this.clock()) return this.token.value;
    if (!this.config.clientId || !this.config.clientSecret || !this.config.refreshToken) throw new Error("Gmail OAuth credential is incomplete.");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const response = await this.fetchImpl(TOKEN_URL, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
          refresh_token: this.config.refreshToken,
          grant_type: "refresh_token"
        }).toString(),
        redirect: "error",
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`Google OAuth token endpoint HTTP ${response.status}.`);
      const parsed = await readBoundedConnectorResponseJson(
        response,
        CONNECTOR_CONTROL_RESPONSE_MAX_BYTES,
        "Google OAuth token"
      );
      if (!isRecord(parsed) || !clean(parsed.access_token)) throw new Error("Google OAuth token endpoint did not return access_token.");
      const expiresIn = typeof parsed.expires_in === "number" ? parsed.expires_in : 3600;
      this.token = { value: clean(parsed.access_token)!, expiresAt: this.clock() + Math.max(60, expiresIn) * 1000 };
      return this.token.value;
    } finally {
      clearTimeout(timeout);
    }
  }
}

async function runMessagesStream(
  config: GmailPersonalConfig,
  client: GmailPersonalClient,
  request: Parameters<NonNullable<DataConnectionConnectorRuntime["runSyncStream"]>>[0]
): Promise<{ run: DataConnectionSyncRunRecord; stream?: DataConnectionConnectorRunSyncStreamArtifact }> {
  const startedAt = new Date().toISOString();
  const blockers = configBlockers(config);
  const checkpointBefore = request.checkpointBefore ?? request.sourceCursor;
  let streamRows: AsyncIterable<DataConnectionSyncArtifactStreamRow> | undefined;
  let rowCount = 0;
  let checkpointAfter: string | undefined;
  let truncated = false;
  if (checkpointBefore && config.query) {
    blockers.push(
      "Gmail history incremental sync cannot preserve an arbitrary Gmail query scope. Remove query for incremental sync or run a reviewed snapshot."
    );
  }
  if (!blockers.length) {
    try {
      if (checkpointBefore) {
        const result = await client.planIncremental(checkpointBefore, config.syncMaxRecords);
        rowCount = result.changes.length;
        streamRows = incrementalArtifactRows(client, result.changes, schemaFields());
        checkpointAfter = result.checkpointAfter;
      } else {
        const result = await client.planSnapshot(config.syncMaxRecords);
        rowCount = result.ids.length;
        streamRows = snapshotArtifactRows(client, result.ids, schemaFields());
        checkpointAfter = result.checkpointAfter;
        truncated = result.truncated;
      }
    } catch (error) {
      blockers.push(errorMessage(error));
    }
  }
  const fields = schemaFields();
  const artifact: DataConnectionSyncArtifact | undefined = blockers.length ? undefined : {
    artifactId: `gmail:messages:${randomUUID()}`,
    kind: checkpointBefore ? "change_events" : "snapshot_table",
    name: checkpointBefore ? "Gmail message changes" : "Gmail message snapshot",
    entityRef: objectRef(config).objectRef,
    fields,
    rowCount,
    truncated,
    generatedAt: new Date().toISOString(),
    security: { policyId: "connector:platform.gmail-personal", markings: ["personal-data", "student-data", "parent-data", "communications"] },
    metadata: {
      connectorId: GMAIL_PERSONAL_CONNECTOR_ID,
      userScope: config.userId,
      mailScope: config.mailScope,
      labelScope: config.labelIds.join(","),
      includeSpamTrash: String(config.includeSpamTrash),
      evidencePolicyId: config.evidencePolicy.policyId,
      evidenceRetentionPolicyId: config.evidencePolicy.retentionPolicyId,
      evidenceIntegrity: "sha256",
      evidenceImmutable: "true",
      checkpointContract: "gmail-history-v1"
    }
  };
  const runId = `gmail-${randomUUID()}`;
  const run: DataConnectionSyncRunRecord = {
    runId,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    sourceInstanceId: request.sourceId ?? GMAIL_PERSONAL_SOURCE_ID,
    snapshotId: `snapshot-${runId}`,
    syncId: syncId(config),
    syncName: "Personal Gmail approved messages",
    sourceId: request.sourceId ?? GMAIL_PERSONAL_SOURCE_ID,
    sourceName: "Personal Gmail communications",
    status: blockers.length ? "blocked" : "completed",
    mode: "batch",
    transactionType: request.transactionType ?? (checkpointBefore ? "update" : "snapshot"),
    objectRefs: [objectRef(config).objectRef],
    ...(checkpointBefore ? { checkpointBefore } : {}),
    ...(checkpointAfter ? { checkpointAfter, sourceCursor: checkpointAfter } : {}),
    target: "Gmail/messages",
    dryRun: request.dryRun ?? true,
    ...(blockers.length ? {} : { rows: rowCount }),
    startedAt,
    finishedAt: new Date().toISOString(),
    detail: blockers[0] ?? `Prepared ${rowCount} governed Gmail message record(s) for bounded streaming.`,
    blockers,
    toolNames: ["gmail.users.messages", ...(checkpointBefore ? ["gmail.users.history"] : [])],
    security: { policyId: "connector:platform.gmail-personal", markings: ["personal-data", "student-data", "parent-data", "communications"] },
    ...(artifact ? { artifacts: [artifact] } : {})
  };
  return {
    run,
    ...(artifact && streamRows ? {
      stream: { artifactId: artifact.artifactId, runId, rows: streamRows }
    } : {})
  };
}

async function* snapshotArtifactRows(
  client: GmailPersonalClient,
  ids: Iterable<string>,
  fields: DataConnectionSchemaField[]
): AsyncGenerator<DataConnectionSyncArtifactStreamRow> {
  for await (const record of client.snapshotRecords(ids)) {
    yield {
      row: fields.map((schema) => display(record[schema.sourceField ?? schema.name])),
      rowKey: display(record.id)
    };
  }
}

async function* incrementalArtifactRows(
  client: GmailPersonalClient,
  changes: Iterable<IncrementalChange>,
  fields: DataConnectionSchemaField[]
): AsyncGenerator<DataConnectionSyncArtifactStreamRow> {
  for await (const { record, operation } of client.incrementalRecords(changes)) {
    yield {
      row: fields.map((schema) => display(record[schema.sourceField ?? schema.name])),
      rowKey: display(record.id),
      changeOperation: operation
    };
  }
}

type GmailMailboxOperation =
  | "createDraft" | "updateDraft" | "sendDraft" | "sendMessage" | "replyMessage"
  | "modifyLabels" | "markRead" | "markUnread" | "archive" | "moveToInbox"
  | "star" | "unstar" | "trash" | "untrash" | "permanentlyDelete";

async function governedMailboxWrite(config: GmailPersonalConfig, client: GmailPersonalClient, request: DataConnectionConnectorWriteBackRequest) {
  const dryRun = request.dryRun ?? true;
  const writes: DataConnectionConnectorWriteBackResult[] = [];
  for (const record of request.records) {
    const operation = gmailOperation(record.fields, request.action);
    const blockers = [
      ...configBlockers(config),
      ...(request.objectRef !== objectRef(config).objectRef ? [`Unknown Gmail resource ${request.objectRef}.`] : []),
      ...operationBlockers(operation, record.fields),
      ...(!dryRun ? operationGateBlocker(config, operation) : []),
      ...(!dryRun && !request.justification?.trim() ? ["Live Gmail writeback requires an approval justification."] : []),
      ...(!dryRun && operation === "permanentlyDelete" && clean(record.fields.confirmPermanentDelete) !== `PERMANENTLY_DELETE:${clean(record.fields.messageId)}`
        ? [`Permanent deletion requires confirmPermanentDelete exactly equal to PERMANENTLY_DELETE:${clean(record.fields.messageId) ?? "<messageId>"}.`] : [])
    ];
    if (blockers.length) {
      writes.push({ recordId: record.recordId, objectRef: request.objectRef, status: "blocked" as const, dryRun, detail: blockers[0]!, blockers });
      continue;
    }
    if (dryRun) {
      writes.push({ recordId: record.recordId, objectRef: request.objectRef, status: "completed" as const, dryRun: true, detail: `Dry-run Gmail ${operation} proposal validated; no mailbox change was made.`, blockers: [] });
      continue;
    }
    try {
      const result = await executeGmailOperation(client, operation, {
        ...record.fields,
        ...(request.idempotencyKey ? { foundryIdempotencyKey: request.idempotencyKey } : {})
      });
      const resultId = clean(result.id) ?? clean(result.messageId) ?? clean(record.fields.messageId) ?? record.recordId;
      writes.push({ recordId: resultId, objectRef: request.objectRef, status: "completed" as const, dryRun: false, detail: `Gmail ${operation} completed under the governed writeback gate.`, blockers: [] });
    } catch (error) {
      const detail = errorMessage(error);
      writes.push({
        recordId: record.recordId,
        objectRef: request.objectRef,
        status: "blocked",
        dryRun: false,
        detail,
        blockers: [detail],
        ...(error instanceof GmailMutationError ? { outcomeUncertain: true } : {})
      });
    }
  }
  return {
    ok: writes.length > 0 && writes.every((write) => write.status === "completed"),
    kind: "data_connection_connector_response" as const,
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "writeBackRecords" as const,
    diagnostics: [],
    action: request.action,
    dryRun,
    writes
  };
}

function gmailOperation(fields: JsonRecord, action: DataConnectionConnectorWriteBackRequest["action"]): GmailMailboxOperation {
  const selected = clean(fields.operation);
  if (selected) return selected as GmailMailboxOperation;
  return action === "create" ? "createDraft" : action === "delete" ? "trash" : "modifyLabels";
}

function isComposeOperation(operation: GmailMailboxOperation): boolean {
  return ["createDraft", "updateDraft", "sendMessage", "replyMessage"].includes(operation);
}

function operationBlockers(operation: GmailMailboxOperation, fields: JsonRecord): string[] {
  const allowed: GmailMailboxOperation[] = ["createDraft", "updateDraft", "sendDraft", "sendMessage", "replyMessage", "modifyLabels", "markRead", "markUnread", "archive", "moveToInbox", "star", "unstar", "trash", "untrash", "permanentlyDelete"];
  if (!allowed.includes(operation)) return [`Unsupported Gmail mailbox operation '${operation}'.`];
  if (isComposeOperation(operation)) return [
    ...draftBlockers(fields),
    ...(operation === "updateDraft" && !clean(fields.draftId) ? ["updateDraft requires draftId."] : []),
    ...(operation === "replyMessage" && !clean(fields.threadId) ? ["replyMessage requires threadId."] : [])
  ];
  if (operation === "sendDraft") return clean(fields.draftId) ? [] : ["sendDraft requires draftId."];
  const messageId = clean(fields.messageId);
  if (!messageId) return [`${operation} requires messageId.`];
  if (operation === "modifyLabels" && !stringList(fields.addLabelIds).length && !stringList(fields.removeLabelIds).length) {
    return ["modifyLabels requires addLabelIds or removeLabelIds."];
  }
  return [];
}

function operationGateBlocker(config: GmailPersonalConfig, operation: GmailMailboxOperation): string[] {
  if (["createDraft", "updateDraft"].includes(operation) && !config.draftWritebackEnabled) return ["GMAIL_ENABLE_DRAFT_WRITEBACK=true is required for live draft writeback."];
  if (["sendDraft", "sendMessage", "replyMessage"].includes(operation) && !config.sendWritebackEnabled) return ["GMAIL_ENABLE_SEND_WRITEBACK=true is required for live sending."];
  if (operation === "permanentlyDelete" && !config.permanentDeleteEnabled) return ["GMAIL_ENABLE_PERMANENT_DELETE=true is required for live permanent deletion."];
  if (!["createDraft", "updateDraft", "sendDraft", "sendMessage", "replyMessage", "permanentlyDelete"].includes(operation) && !config.mailboxMutationEnabled) {
    return ["GMAIL_ENABLE_MAILBOX_MUTATION=true is required for live mailbox mutation."];
  }
  return [];
}

async function executeGmailOperation(client: GmailPersonalClient, operation: GmailMailboxOperation, fields: JsonRecord): Promise<JsonRecord> {
  if (operation === "createDraft") return client.createDraft(fields);
  if (operation === "updateDraft") return client.updateDraft(requiredString(fields.draftId, "draftId"), fields);
  if (operation === "sendDraft") return client.sendDraft(requiredString(fields.draftId, "draftId"));
  if (operation === "sendMessage" || operation === "replyMessage") return client.sendMessage(fields);
  const messageId = requiredString(fields.messageId, "messageId");
  if (operation === "trash") return client.trashMessage(messageId);
  if (operation === "untrash") return client.trashMessage(messageId, true);
  if (operation === "permanentlyDelete") return client.permanentlyDeleteMessage(messageId);
  const labels = operationLabels(operation, fields);
  return client.modifyMessage(messageId, labels.add, labels.remove);
}

function operationLabels(operation: GmailMailboxOperation, fields: JsonRecord): { add: string[]; remove: string[] } {
  if (operation === "modifyLabels") return { add: stringList(fields.addLabelIds), remove: stringList(fields.removeLabelIds) };
  if (operation === "markRead") return { add: [], remove: ["UNREAD"] };
  if (operation === "markUnread") return { add: ["UNREAD"], remove: [] };
  if (operation === "archive") return { add: [], remove: ["INBOX"] };
  if (operation === "moveToInbox") return { add: ["INBOX"], remove: [] };
  if (operation === "star") return { add: ["STARRED"], remove: [] };
  return { add: [], remove: ["STARRED"] };
}

function draftBlockers(fields: JsonRecord): string[] {
  const recipients = [...addressList(fields.to), ...addressList(fields.cc), ...addressList(fields.bcc)];
  const attachments = composeAttachments(fields.attachments);
  return [
    ...(!addressList(fields.to).length ? ["Gmail draft requires at least one To recipient."] : []),
    ...(!clean(fields.subject) ? ["Gmail draft requires subject."] : []),
    ...(!clean(fields.bodyText) && !clean(fields.bodyHtml) ? ["Gmail draft requires bodyText or bodyHtml."] : []),
    ...recipients.filter((value) => !emailAddress(value)).map((value) => `Invalid Gmail draft recipient '${value}'.`),
    ...["subject", "inReplyTo", "references"].filter((name) => /[\r\n]/u.test(clean(fields[name]) ?? "")).map((name) => `Gmail draft ${name} contains a prohibited line break.`),
    ...attachmentBlockers(fields.attachments, attachments)
  ];
}

function draftRaw(fields: JsonRecord): string {
  const boundary = `foundry_${randomUUID().replaceAll("-", "")}`;
  const alternativeBoundary = `foundry_alt_${randomUUID().replaceAll("-", "")}`;
  const idempotencyHash = clean(fields.foundryIdempotencyKey)
    ? createHash("sha256").update(clean(fields.foundryIdempotencyKey)!, "utf8").digest("hex")
    : undefined;
  const headers = [
    `To: ${addressList(fields.to).join(", ")}`,
    ...(addressList(fields.cc).length ? [`Cc: ${addressList(fields.cc).join(", ")}`] : []),
    ...(addressList(fields.bcc).length ? [`Bcc: ${addressList(fields.bcc).join(", ")}`] : []),
    `Subject: ${clean(fields.subject)}`,
    ...(idempotencyHash ? [`Message-ID: <foundry-${idempotencyHash.slice(0, 32)}@foundry.local>`, `X-Foundry-Idempotency-Key-SHA256: ${idempotencyHash}`] : []),
    ...(clean(fields.inReplyTo) ? [`In-Reply-To: ${clean(fields.inReplyTo)}`] : []),
    ...(clean(fields.references) ? [`References: ${clean(fields.references)}`] : []),
    "MIME-Version: 1.0"
  ];
  const text = clean(fields.bodyText);
  const html = clean(fields.bodyHtml);
  const attachments = composeAttachments(fields.attachments);
  let mime: string;
  if (attachments.length) {
    const bodyPart = text && html
      ? [
          `Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`,
          "",
          `--${alternativeBoundary}`,
          "Content-Type: text/plain; charset=UTF-8",
          "Content-Transfer-Encoding: 8bit",
          "",
          text,
          `--${alternativeBoundary}`,
          "Content-Type: text/html; charset=UTF-8",
          "Content-Transfer-Encoding: 8bit",
          "",
          html,
          `--${alternativeBoundary}--`
        ]
      : [
          `Content-Type: ${html ? "text/html" : "text/plain"}; charset=UTF-8`,
          "Content-Transfer-Encoding: 8bit",
          "",
          html ?? text ?? ""
        ];
    mime = [
      ...headers,
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      ...bodyPart,
      ...attachments.flatMap((attachment) => [
        `--${boundary}`,
        `Content-Type: ${attachment.mimeType}; name="${safeAttachmentFileName(attachment.filename)}"`,
        `Content-Disposition: attachment; filename="${safeAttachmentFileName(attachment.filename)}"`,
        "Content-Transfer-Encoding: base64",
        "",
        wrapBase64(attachment.contentBase64)
      ]),
      `--${boundary}--`,
      ""
    ].join("\r\n");
  } else if (text && html) {
    mime = [
      ...headers,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      text,
      `--${boundary}`,
      "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      html,
      `--${boundary}--`,
      ""
    ].join("\r\n");
  } else {
    mime = [...headers, `Content-Type: ${html ? "text/html" : "text/plain"}; charset=UTF-8`, "Content-Transfer-Encoding: 8bit", "", html ?? text ?? ""].join("\r\n");
  }
  return Buffer.from(mime, "utf8").toString("base64url");
}

interface GmailComposeAttachment {
  filename: string;
  mimeType: string;
  contentBase64: string;
}

function composeAttachments(value: unknown): GmailComposeAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!isRecord(item)) return [];
    const filename = clean(item.filename);
    const mimeType = clean(item.mimeType)?.toLowerCase();
    const contentBase64 = clean(item.contentBase64);
    return filename && mimeType && contentBase64 ? [{ filename, mimeType, contentBase64 }] : [];
  });
}

function attachmentBlockers(value: unknown, attachments: GmailComposeAttachment[]): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return ["Gmail draft attachments must be an array."];
  const blockers: string[] = [];
  if (value.length > 5) blockers.push("Gmail draft supports at most 5 governed attachments.");
  if (attachments.length !== value.length) blockers.push("Every Gmail attachment requires filename, mimeType and contentBase64.");
  let totalBytes = 0;
  for (const attachment of attachments) {
    if (/[/\\\r\n]/u.test(attachment.filename) || attachment.filename.length > 180) {
      blockers.push(`Gmail attachment filename '${attachment.filename}' is not a safe bounded filename.`);
    }
    if (!/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/iu.test(attachment.mimeType)) {
      blockers.push(`Gmail attachment MIME type '${attachment.mimeType}' is invalid.`);
    }
    if (!validBase64(attachment.contentBase64)) {
      blockers.push(`Gmail attachment '${attachment.filename}' contentBase64 is invalid.`);
      continue;
    }
    const bytes = Buffer.from(attachment.contentBase64, "base64").length;
    totalBytes += bytes;
    if (bytes > 5 * 1024 * 1024) blockers.push(`Gmail attachment '${attachment.filename}' exceeds 5 MiB.`);
  }
  if (totalBytes > 10 * 1024 * 1024) blockers.push("Gmail draft attachments exceed the 10 MiB total limit.");
  return blockers;
}

function validBase64(value: string): boolean {
  if (!value || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(value)) return false;
  return Buffer.from(value, "base64").toString("base64") === value;
}

function safeAttachmentFileName(value: string): string {
  return value.replace(/["\\]/gu, "_");
}

function wrapBase64(value: string): string {
  return value.match(/.{1,76}/gu)?.join("\r\n") ?? "";
}

function collectBodies(payload: JsonRecord): { text: string[]; html: string[]; attachments: JsonRecord[] } {
  const text: string[] = [];
  const html: string[] = [];
  const attachments: JsonRecord[] = [];
  const visit = (part: JsonRecord) => {
    const mimeType = clean(part.mimeType)?.toLowerCase();
    const filename = clean(part.filename);
    const body = isRecord(part.body) ? part.body : {};
    const data = clean(body.data);
    const attachmentId = clean(body.attachmentId);
    if (filename || attachmentId) attachments.push({
      filename: filename ?? "",
      mimeType: mimeType ?? "application/octet-stream",
      size: typeof body.size === "number" ? body.size : 0,
      attachmentId: attachmentId ?? "",
      ...(data && mimeType !== "text/plain" && mimeType !== "text/html" ? { inlineDataBase64Url: data } : {})
    });
    if (data && mimeType === "text/plain") text.push(decodeBase64Url(data));
    if (data && mimeType === "text/html") html.push(decodeBase64Url(data));
    for (const child of array(part.parts).filter(isRecord)) visit(child);
  };
  visit(payload);
  return { text, html, attachments };
}

function headerMap(value: unknown): Map<string, string> {
  const result = new Map<string, string>();
  for (const item of array(value).filter(isRecord)) {
    const name = clean(item.name)?.toLowerCase();
    const selected = clean(item.value);
    if (name && selected && !result.has(name)) result.set(name, selected);
  }
  return result;
}

function setHistoryChange(changes: Map<string, { operation: "upsert" | "delete"; threadId?: string; historyId: string }>, value: unknown, operation: "upsert" | "delete", historyId: string) {
  if (!isRecord(value) || !clean(value.id)) return;
  changes.set(clean(value.id)!, { operation, ...(clean(value.threadId) ? { threadId: clean(value.threadId) } : {}), historyId });
}

function matchesLabels(value: unknown, configured: string[]): boolean {
  if (!configured.length) return true;
  const labels = new Set(array(value).filter((item): item is string => typeof item === "string"));
  return configured.some((label) => labels.has(label));
}

function encodeCheckpoint(config: GmailPersonalConfig, historyId: string): string {
  return `${CHECKPOINT_PREFIX}${Buffer.from(JSON.stringify({ userId: config.userId, mailScope: config.mailScope, labelIds: [...config.labelIds].sort(), includeSpamTrash: config.includeSpamTrash, historyId }), "utf8").toString("base64url")}`;
}

function decodeCheckpoint(value: string, config: GmailPersonalConfig): { historyId: string } {
  if (!value.startsWith(CHECKPOINT_PREFIX)) throw new Error("Gmail checkpoint does not use gmail-history-v1.");
  let parsed: unknown;
  try { parsed = JSON.parse(Buffer.from(value.slice(CHECKPOINT_PREFIX.length), "base64url").toString("utf8")); }
  catch { throw new Error("Gmail checkpoint is malformed."); }
  if (!isRecord(parsed) || clean(parsed.userId) !== config.userId || requiredString(parsed.historyId, "Gmail checkpoint historyId") === "") throw new Error("Gmail checkpoint does not match the configured user scope.");
  const expected = [...config.labelIds].sort();
  const actual = array(parsed.labelIds).filter((item): item is string => typeof item === "string").sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("Gmail checkpoint does not match the configured label scope.");
  if (clean(parsed.mailScope) !== config.mailScope || parsed.includeSpamTrash !== config.includeSpamTrash) throw new Error("Gmail checkpoint does not match the configured mailbox scope.");
  return { historyId: requiredString(parsed.historyId, "Gmail checkpoint historyId") };
}

function objectRef(config: GmailPersonalConfig) {
  return {
    objectRef: `gmail:${safeId(config.userId)}:messages`,
    syncId: syncId(config),
    name: `Gmail messages (${config.userId})`,
    type: "Gmail messages",
    path: `/users/${encodeURIComponent(config.userId)}/messages`,
    description: config.mailScope === "all_mail" ? "All mail, including spam and trash only when explicitly configured." : `Approved labels: ${config.labelIds.join(", ")}.`,
    metadata: { userId: config.userId, mailScope: config.mailScope, labelIds: config.labelIds.join(","), includeSpamTrash: String(config.includeSpamTrash) }
  };
}

function syncId(config: GmailPersonalConfig): string { return `sync-gmail-messages-${safeId(config.userId)}`; }
function gmailRecordUrl(userId: string, id: string): string { return gmailUrl(`/users/${encodeURIComponent(userId)}/messages/${encodeURIComponent(id)}`); }
function gmailUrl(path: string): string {
  if (!path.startsWith("/") || path.includes("://")) throw new Error("Gmail API path must be relative.");
  const url = new URL(`${API_ROOT}${path}`.replace(/\/{2,}/gu, "/"), `${GMAIL_ORIGIN}/`);
  if (url.origin !== GMAIL_ORIGIN) throw new Error("Gmail API path must stay on gmail.googleapis.com.");
  return url.toString();
}

function configBlockers(config: GmailPersonalConfig): string[] {
  return [
    ...(!config.clientId ? ["GMAIL_OAUTH_CLIENT_ID is not configured."] : []),
    ...(!config.clientSecret ? ["GMAIL_OAUTH_CLIENT_SECRET is not configured."] : []),
    ...(!config.refreshToken ? ["GMAIL_OAUTH_REFRESH_TOKEN is not configured."] : []),
    ...(config.mailScope === "approved_labels" && !config.labelIds.length ? ["At least one approved Gmail label is required for approved_labels scope."] : []),
    ...communicationEvidencePolicyBlockers(config.evidencePolicy)
  ];
}

function schemaFields(): DataConnectionSchemaField[] { return [...MESSAGE_FIELDS, ...EVIDENCE_FIELDS].map((item) => ({ ...item })); }
function field(name: string, type: DataConnectionSchemaField["type"]): DataConnectionSchemaField { return { name, type, origin: "Gmail", linked: 0, nullable: true, sourceField: name }; }
function selectedFields(fields: DataConnectionSchemaField[], names: string[] | undefined): DataConnectionSchemaField[] { return names?.length ? fields.filter((item) => new Set(names).has(item.name)) : fields; }
function previewResponse(request: Parameters<NonNullable<DataConnectionConnectorRuntime["previewRecords"]>>[0], fields: DataConnectionSchemaField[], rows: string[][], diagnostics: DataConnectionConnectorDiagnostic[]) { return { ok: diagnostics.every((item) => item.severity !== "error"), kind: "data_connection_connector_response" as const, generatedAt: new Date().toISOString(), connectorId: request.connectorId, sourceTypeId: request.sourceTypeId, operation: "previewRecords" as const, diagnostics, fields, rows, rowCount: rows.length, masked: true }; }
function connectionResponse(
  request: Parameters<NonNullable<DataConnectionConnectorRuntime["testConnection"]>>[0],
  status: "ready" | "blocked",
  summary: string,
  messages: string[],
  healthEvidence?: DataConnectionConnectorTestConnectionResponse["healthEvidence"]
): DataConnectionConnectorTestConnectionResponse {
  return {
    ok: status === "ready",
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "testConnection",
    status,
    summary,
    diagnostics: messages.map((message) => diagnostic(status === "blocked" ? "error" : "info", "gmail.connection", message)),
    ...(healthEvidence ? { healthEvidence } : {})
  };
}

function gmailHealthEvidence(
  request: Parameters<NonNullable<DataConnectionConnectorRuntime["testConnection"]>>[0],
  config: GmailPersonalConfig,
  summary: string
): DataConnectionConnectorHealthEvidence {
  const ref = objectRef(config).objectRef;
  return {
    checkedAt: new Date().toISOString(),
    sourceTypeId: request.sourceTypeId,
    connectorSourceId: request.sourceId ?? GMAIL_PERSONAL_SOURCE_ID,
    source: { status: "ready", configured: true, summary, diagnostics: [] },
    syncs: [{
      syncId: syncId(config),
      status: "ready",
      objectRefs: [ref],
      blockers: [],
      readiness: {
        requiredObjectRefs: [ref],
        availableObjectRefs: [ref],
        missingObjectRefs: [],
        unknownDomains: []
      }
    }],
    agents: []
  };
}
function diagnostic(severity: DataConnectionConnectorDiagnostic["severity"], code: string, message: string, target?: string): DataConnectionConnectorDiagnostic { return { severity, code, message, ...(target ? { target } : {}) }; }
function display(value: unknown): string { return value === undefined || value === null ? "" : typeof value === "string" ? value : JSON.stringify(value); }
function decodeBase64Url(value: string): string { try { return Buffer.from(value, "base64url").toString("utf8"); } catch { return ""; } }
function truncate(value: string, limit: number): { value: string; truncated: boolean } { return { value: value.slice(0, limit), truncated: value.length > limit }; }
function addressList(value: unknown): string[] { return Array.isArray(value) ? value.map(clean).filter((item): item is string => Boolean(item)) : typeof value === "string" ? value.split(",").map((item) => item.trim()).filter(Boolean) : []; }
function emailAddress(value: string): boolean { return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u.test(value.trim()); }
function safeId(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "") || "me"; }
function uniqueList(value: string | undefined): string[] { return Array.from(new Set((value ?? "").split(",").map((item) => item.trim()).filter(Boolean))); }
function stringList(value: unknown): string[] {
  if (Array.isArray(value)) return Array.from(new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)));
  return uniqueList(clean(value));
}
function truthy(value: unknown): boolean { return ["1", "true", "yes", "on"].includes(String(value ?? "").trim().toLowerCase()); }
function positiveInt(value: unknown, fallback: number): number { const parsed = Number.parseInt(String(value ?? ""), 10); return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback; }
function bounded(value: unknown, min: number, max: number, fallback: number): number { const parsed = Number(value); return Number.isFinite(parsed) ? Math.max(min, Math.min(max, Math.trunc(parsed))) : fallback; }
function clean(value: unknown): string | undefined { return typeof value === "string" && value.trim() ? value.trim() : undefined; }
function requiredString(value: unknown, label: string): string { const selected = clean(String(value ?? "")); if (!selected) throw new Error(`${label} is required.`); return selected; }
function array(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function isRecord(value: unknown): value is JsonRecord { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }
