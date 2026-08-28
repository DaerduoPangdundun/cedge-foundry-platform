import { randomUUID } from "node:crypto";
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
import {
  CONNECTOR_CONTROL_RESPONSE_MAX_BYTES,
  CONNECTOR_DOCUMENT_RESPONSE_MAX_BYTES,
  CONNECTOR_PAGE_RESPONSE_MAX_BYTES,
  readBoundedConnectorResponseJson,
  readBoundedConnectorResponseText
} from "../../bounded_http_response.js";
import {
  communicationEvidencePolicyBlockers,
  createCommunicationEvidenceEnvelope,
  type CommunicationEvidencePolicy
} from "../communication_evidence.js";

export const MICROSOFT_GRAPH_EDUCATION_CONNECTOR_ID = "platform.microsoft-graph-education";
export const MICROSOFT_GRAPH_EDUCATION_SOURCE_TYPE_ID = "microsoft-graph-education";
export const MICROSOFT_GRAPH_EDUCATION_SOURCE_ID = "source-microsoft-graph-education";

const GRAPH_ORIGIN = "https://graph.microsoft.com";
const DEFAULT_GRAPH_API_ROOT = "/v1.0";
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_PREVIEW_LIMIT = 10;
const DEFAULT_SYNC_MAX_RECORDS = 500;

export interface MicrosoftGraphMeetingConfig {
  organizerUserId: string;
  meetingId: string;
  label?: string;
}

export interface MicrosoftGraphEducationConfig {
  tenantId?: string;
  clientId?: string;
  clientSecret?: string;
  graphApiRoot: string;
  mailboxUserIds: string[];
  mailFolderId: string;
  meetings: MicrosoftGraphMeetingConfig[];
  timeoutMs: number;
  previewLimit: number;
  syncMaxRecords: number;
  transcriptContentMaxChars: number;
  evidencePolicy: CommunicationEvidencePolicy;
}

export interface MicrosoftGraphEducationRuntimeOptions {
  config?: MicrosoftGraphEducationConfig;
  fetch?: typeof fetch;
  clock?: () => number;
}

type JsonRecord = Record<string, unknown>;

const MAIL_FIELDS: DataConnectionSchemaField[] = [
  field("id", "CHAR"),
  field("internetMessageId", "CHAR"),
  field("conversationId", "CHAR"),
  field("subject", "TEXT"),
  field("from", "JSON"),
  field("toRecipients", "JSON"),
  field("receivedDateTime", "DATETIME"),
  field("lastModifiedDateTime", "DATETIME"),
  field("bodyPreview", "TEXT"),
  field("body", "JSON"),
  field("hasAttachments", "BOOLEAN"),
  field("webLink", "URI")
];

const TRANSCRIPT_FIELDS: DataConnectionSchemaField[] = [
  field("id", "CHAR"),
  field("meetingId", "CHAR"),
  field("organizerUserId", "CHAR"),
  field("createdDateTime", "DATETIME"),
  field("endDateTime", "DATETIME"),
  field("transcriptContentUrl", "URI"),
  field("content", "TEXT"),
  field("contentTruncated", "BOOLEAN")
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

export function microsoftGraphEducationConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: MICROSOFT_GRAPH_EDUCATION_CONNECTOR_ID,
    sourceTypeId: MICROSOFT_GRAPH_EDUCATION_SOURCE_TYPE_ID,
    name: "Microsoft Graph for school communications",
    vendor: "Microsoft",
    family: "Mail and meeting communications",
    protocol: "Microsoft Graph REST",
    version: "0.1.0",
    status: "beta",
    capabilities: ["test_connection", "discover_sources", "inspect_schema", "preview_records", "plan_sync", "run_sync"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
    auth: {
      mode: "platform_secret",
      secretRefRequired: true,
      fields: [
        { name: "tenantId", label: "Microsoft Entra tenant ID", secret: false, required: true },
        { name: "clientId", label: "Application client ID", secret: false, required: true },
        { name: "clientSecret", label: "Application client secret", secret: true, required: true },
        { name: "mailboxUserIds", label: "Approved mailbox user IDs", secret: false, required: false },
        { name: "meetingsJson", label: "Approved meeting scope", secret: false, required: false },
        { name: "evidencePolicyId", label: "Communication evidence policy ID", secret: false, required: true },
        { name: "evidenceRetentionPolicyId", label: "Evidence retention policy ID", secret: false, required: true },
        { name: "evidenceCollectionAuthority", label: "Configured collection authority", secret: false, required: true },
        { name: "evidenceResidency", label: "Configured evidence residency", secret: false, required: true }
      ]
    },
    runtime: {
      placement: "connector_service",
      adapterId: MICROSOFT_GRAPH_EDUCATION_CONNECTOR_ID,
      artifactTransport: "platform_blob_ndjson_v1",
      serviceName: "microsoft-graph-education-connector-service",
      worker: { type: "foundry_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: [
        "Uses application permissions and project-scoped secrets.",
        "Mail and transcript scopes must be restricted by tenant administrator policy."
      ]
    },
    tags: ["education", "outlook", "teams", "email", "meeting-transcript"],
    governance: {
      dataClassification: ["personal-data", "student-data", "parent-data", "communications"],
      networkPolicy: "OAuth token requests are restricted to the configured Entra tenant and data requests to graph.microsoft.com; redirects are rejected.",
      writebackPolicy: "Read-only ingestion. Reply/send and mailbox mutation operations are not exposed.",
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

export function microsoftGraphEducationConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env
): MicrosoftGraphEducationConfig {
  return {
    tenantId: clean(env.MICROSOFT_GRAPH_TENANT_ID),
    clientId: clean(env.MICROSOFT_GRAPH_CLIENT_ID),
    clientSecret: clean(env.MICROSOFT_GRAPH_CLIENT_SECRET),
    graphApiRoot: relativePath(env.MICROSOFT_GRAPH_API_ROOT ?? DEFAULT_GRAPH_API_ROOT),
    mailboxUserIds: uniqueList(env.MICROSOFT_GRAPH_MAILBOX_USER_IDS),
    mailFolderId: clean(env.MICROSOFT_GRAPH_MAIL_FOLDER_ID) ?? "inbox",
    meetings: parseMeetings(env.MICROSOFT_GRAPH_MEETINGS_JSON),
    timeoutMs: positiveInt(env.MICROSOFT_GRAPH_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    previewLimit: positiveInt(env.MICROSOFT_GRAPH_PREVIEW_LIMIT, DEFAULT_PREVIEW_LIMIT),
    syncMaxRecords: positiveInt(env.MICROSOFT_GRAPH_SYNC_MAX_RECORDS, DEFAULT_SYNC_MAX_RECORDS),
    transcriptContentMaxChars: positiveInt(env.MICROSOFT_GRAPH_TRANSCRIPT_MAX_CHARS, 200_000),
    evidencePolicy: {
      policyId: clean(env.MICROSOFT_GRAPH_EVIDENCE_POLICY_ID) ?? "",
      retentionPolicyId: clean(env.MICROSOFT_GRAPH_EVIDENCE_RETENTION_POLICY_ID) ?? "",
      collectionAuthority: clean(env.MICROSOFT_GRAPH_EVIDENCE_COLLECTION_AUTHORITY) ?? "",
      residency: clean(env.MICROSOFT_GRAPH_EVIDENCE_RESIDENCY) ?? ""
    }
  };
}

export function createMicrosoftGraphEducationConnectorServiceRuntime(
  options: MicrosoftGraphEducationRuntimeOptions = {}
): DataConnectionConnectorRuntime {
  const manifest = microsoftGraphEducationConnectorManifest();
  const defaultConfig = options.config ?? microsoftGraphEducationConfigFromEnv();
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const clock = options.clock ?? Date.now;
  const requestRuntime = (request: { config?: Record<string, unknown> }) => {
    const config = microsoftGraphEducationConfigFromRequest(request, defaultConfig);
    return { config, client: new MicrosoftGraphEducationClient(config, fetchImpl, clock) };
  };

  return {
    manifest,
    testConnection: async (request) => {
      const { config, client } = requestRuntime(request);
      const blockers = configBlockers(config);
      if (blockers.length) return connectionResponse(request, "blocked", "Microsoft Graph education connector configuration is incomplete.", blockers);
      const first = resources(config)[0]!;
      try {
        await client.records(first, 1, false);
        return connectionResponse(request, "ready", "Microsoft Graph accepted the application credential for an approved communication scope.", []);
      } catch (error) {
        return connectionResponse(request, "blocked", "Microsoft Graph did not accept the credential or approved resource scope.", [errorMessage(error)]);
      }
    },
    discoverSources: async (request) => {
      const { config } = requestRuntime(request);
      const query = request.query?.trim().toLowerCase();
      const limit = bounded(request.limit, 1, 200, 50);
      const sources = resources(config)
        .map(objectRef)
        .filter((source) => !query || `${source.name} ${source.type} ${source.description ?? ""}`.toLowerCase().includes(query))
        .slice(0, limit);
      return {
        ok: sources.length > 0,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "discoverSources",
        diagnostics: sources.length ? [] : [diagnostic("warning", "microsoft_graph.scope_missing", "No approved mailbox or meeting transcript scope is configured.")],
        sources
      };
    },
    inspectSchema: async (request) => {
      const { config } = requestRuntime(request);
      const resource = resourceForRef(config, request.objectRef);
      const diagnostics = resource ? [] : [diagnostic("error", "microsoft_graph.resource_not_found", `Unknown Microsoft Graph resource ${request.objectRef}.`, request.objectRef)];
      return {
        ok: Boolean(resource), kind: "data_connection_connector_response", generatedAt: new Date().toISOString(), connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId, operation: "inspectSchema", diagnostics, schema: resource ? resourceFields(resource.kind) : []
      };
    },
    previewRecords: async (request) => {
      const { config, client } = requestRuntime(request);
      const resource = resourceForRef(config, request.objectRef);
      if (!resource) return previewResponse(request, [], [], [diagnostic("error", "microsoft_graph.resource_not_found", `Unknown Microsoft Graph resource ${request.objectRef}.`, request.objectRef)]);
      try {
        const limit = bounded(request.limit, 1, config.previewLimit, config.previewLimit);
        const records = await client.records(resource, limit, resource.kind === "transcript");
        const fields = selectedFields(resourceFields(resource.kind), request.fieldNames);
        return previewResponse(request, fields, records.map((record) => fields.map((schema) => display(record[schema.sourceField ?? schema.name]))), []);
      } catch (error) {
        return previewResponse(request, [], [], [diagnostic("error", "microsoft_graph.preview_failed", errorMessage(error), request.objectRef)]);
      }
    },
    planSync: (request) => {
      const { config } = requestRuntime(request);
      const selected = requestedResources(config, request.objectRefs);
      const blockers = configBlockers(config);
      return {
        ok: selected.length > 0 && blockers.length === 0,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "planSync",
        diagnostics: [],
        plans: selected.map((resource) => ({
          syncId: resource.syncId,
          sourceId: request.sourceId ?? MICROSOFT_GRAPH_EDUCATION_SOURCE_ID,
          name: resource.name,
          mode: request.mode ?? "batch",
          transactionType: request.transactionType ?? "snapshot",
          target: request.targetFolder ?? `Microsoft Graph/${resource.kind}`,
          objectRefs: [resource.objectRef],
          blockers
        }))
      };
    },
    runSyncStream: async (request) => {
      const { config, client } = requestRuntime(request);
      const selected = requestedResources(config, request.objectRefs?.length ? request.objectRefs : request.syncIds);
      const runs: DataConnectionSyncRunRecord[] = [];
      const artifacts: DataConnectionConnectorRunSyncStreamArtifact[] = [];
      for (const resource of selected) {
        const prepared = await prepareResource(config, client, request, resource);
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

export function microsoftGraphEducationConfigFromRequest(
  request: { config?: Record<string, unknown> },
  defaults: MicrosoftGraphEducationConfig
): MicrosoftGraphEducationConfig {
  const runtime = request.config?.microsoftGraphEducationRuntime;
  if (!isRecord(runtime)) return defaults;
  return {
    tenantId: clean(runtime.tenantId),
    clientId: clean(runtime.clientId),
    clientSecret: clean(runtime.clientSecret),
    graphApiRoot: relativePath(clean(runtime.graphApiRoot) ?? DEFAULT_GRAPH_API_ROOT),
    mailboxUserIds: uniqueList(clean(runtime.mailboxUserIds)),
    mailFolderId: clean(runtime.mailFolderId) ?? "inbox",
    meetings: parseMeetings(clean(runtime.meetingsJson)),
    timeoutMs: bounded(positiveInt(clean(runtime.timeoutMs), DEFAULT_TIMEOUT_MS), 250, 30_000, DEFAULT_TIMEOUT_MS),
    previewLimit: bounded(positiveInt(clean(runtime.previewLimit), DEFAULT_PREVIEW_LIMIT), 1, 100, DEFAULT_PREVIEW_LIMIT),
    syncMaxRecords: bounded(positiveInt(clean(runtime.syncMaxRecords), DEFAULT_SYNC_MAX_RECORDS), 1, 10_000, DEFAULT_SYNC_MAX_RECORDS),
    transcriptContentMaxChars: bounded(positiveInt(clean(runtime.transcriptContentMaxChars), 200_000), 1_000, 2_000_000, 200_000),
    evidencePolicy: {
      policyId: clean(runtime.evidencePolicyId) ?? "",
      retentionPolicyId: clean(runtime.evidenceRetentionPolicyId) ?? "",
      collectionAuthority: clean(runtime.evidenceCollectionAuthority) ?? "",
      residency: clean(runtime.evidenceResidency) ?? ""
    }
  };
}

type GraphResource = {
  kind: "mail" | "transcript";
  objectRef: string;
  syncId: string;
  name: string;
  path: string;
  mailboxUserId?: string;
  organizerUserId?: string;
  meetingId?: string;
};

type GraphRecordPage = { records: JsonRecord[]; nextLink?: string };

class MicrosoftGraphEducationClient {
  private token?: { value: string; expiresAt: number };
  constructor(
    private readonly config: MicrosoftGraphEducationConfig,
    private readonly fetchImpl: typeof fetch,
    private readonly clock: () => number
  ) {}

  async records(resource: GraphResource, limit: number, includeTranscriptContent: boolean): Promise<JsonRecord[]> {
    return (await this.firstPage(resource, limit, includeTranscriptContent)).records;
  }

  async firstPage(resource: GraphResource, limit: number, includeTranscriptContent: boolean): Promise<GraphRecordPage> {
    const separator = resource.path.includes("?") ? "&" : "?";
    return this.recordPage(resource, `${resource.path}${separator}$top=${bounded(limit, 1, 999, 25)}`, includeTranscriptContent);
  }

  async nextPage(resource: GraphResource, nextLink: string, includeTranscriptContent: boolean): Promise<GraphRecordPage> {
    return this.recordPage(resource, nextLink, includeTranscriptContent);
  }

  private async recordPage(resource: GraphResource, path: string, includeTranscriptContent: boolean): Promise<GraphRecordPage> {
    const result = await this.graphJson(path);
    const rows = Array.isArray(result.value) ? result.value.filter(isRecord) : [];
    if (resource.kind === "mail") {
      return {
        records: rows.map((row) => this.withEvidence(resource, row, clean(row.lastModifiedDateTime) ?? clean(row.receivedDateTime) ?? "unknown")),
        ...(clean(result["@odata.nextLink"]) ? { nextLink: clean(result["@odata.nextLink"]) } : {})
      };
    }
    const selected: JsonRecord[] = [];
    for (const row of rows) {
      let content = "";
      let contentTruncated = false;
      if (includeTranscriptContent && clean(row.id)) {
        const raw = await this.graphText(`${resource.path}/${encodeURIComponent(clean(row.id)!)}\/content`.replace("\\/", "/"), "text/vtt");
        contentTruncated = raw.length > this.config.transcriptContentMaxChars;
        content = raw.slice(0, this.config.transcriptContentMaxChars);
      }
      const transcript = {
        ...row,
        meetingId: resource.meetingId,
        organizerUserId: resource.organizerUserId,
        content,
        contentTruncated
      };
      selected.push(this.withEvidence(
        resource,
        transcript,
        clean(row.endDateTime) ?? clean(row.createdDateTime) ?? "unknown"
      ));
    }
    return {
      records: selected,
      ...(clean(result["@odata.nextLink"]) ? { nextLink: clean(result["@odata.nextLink"]) } : {})
    };
  }

  private withEvidence(resource: GraphResource, record: JsonRecord, sourceVersion: string): JsonRecord {
    const recordId = clean(record.id);
    if (!recordId) throw new Error("Microsoft Graph communication record does not expose id.");
    return {
      ...record,
      ...createCommunicationEvidenceEnvelope({
        sourceSystemId: MICROSOFT_GRAPH_EDUCATION_CONNECTOR_ID,
        sourceScopeId: resource.objectRef,
        sourceRecordId: recordId,
        sourceVersion,
        sourceUri: graphRecordUrl(this.config.graphApiRoot, resource.path, recordId),
        capturedAt: new Date(this.clock()).toISOString(),
        content: record,
        policy: this.config.evidencePolicy
      })
    };
  }

  private async graphJson(path: string): Promise<JsonRecord> {
    const parsed = await this.graphRequest(path, "application/json", (response) =>
      readBoundedConnectorResponseJson(
        response,
        CONNECTOR_PAGE_RESPONSE_MAX_BYTES,
        "Microsoft Graph API"
      ));
    return isRecord(parsed) ? parsed : { value: parsed };
  }

  private async graphText(path: string, accept: string): Promise<string> {
    return this.graphRequest(path, accept, (response) =>
      readBoundedConnectorResponseText(
        response,
        CONNECTOR_DOCUMENT_RESPONSE_MAX_BYTES,
        "Microsoft Graph document"
      ));
  }

  private async graphRequest<T>(
    path: string,
    accept: string,
    consume: (response: Response) => Promise<T>
  ): Promise<T> {
    const token = await this.accessToken();
    const url = graphUrl(this.config.graphApiRoot, path);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers: { accept, authorization: `Bearer ${token}` },
        redirect: "error",
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`Microsoft Graph HTTP ${response.status}.`);
      return await consume(response);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - 60_000 > this.clock()) return this.token.value;
    if (!this.config.tenantId || !this.config.clientId || !this.config.clientSecret) throw new Error("Microsoft Graph application credential is incomplete.");
    const url = `https://login.microsoftonline.com/${encodeURIComponent(this.config.tenantId)}/oauth2/v2.0/token`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: this.config.clientId, client_secret: this.config.clientSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }).toString(),
        redirect: "error",
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`Microsoft identity platform HTTP ${response.status}.`);
      const parsed = await readBoundedConnectorResponseJson(
        response,
        CONNECTOR_CONTROL_RESPONSE_MAX_BYTES,
        "Microsoft identity platform token"
      );
      if (!isRecord(parsed) || !clean(parsed.access_token)) throw new Error("Microsoft identity platform did not return access_token.");
      const expiresIn = typeof parsed.expires_in === "number" ? parsed.expires_in : 3600;
      this.token = { value: clean(parsed.access_token)!, expiresAt: this.clock() + Math.max(60, expiresIn) * 1000 };
      return this.token.value;
    } finally {
      clearTimeout(timeout);
    }
  }
}

async function prepareResource(
  config: MicrosoftGraphEducationConfig,
  client: MicrosoftGraphEducationClient,
  request: Parameters<NonNullable<DataConnectionConnectorRuntime["runSyncStream"]>>[0],
  resource: GraphResource
): Promise<{ run: DataConnectionSyncRunRecord; stream?: DataConnectionConnectorRunSyncStreamArtifact }> {
  const startedAt = new Date().toISOString();
  const blockers = configBlockers(config);
  let firstPage: GraphRecordPage = { records: [] };
  if (!blockers.length) {
    try {
      firstPage = await client.firstPage(resource, Math.min(config.syncMaxRecords, 999), resource.kind === "transcript");
    } catch (error) {
      blockers.push(errorMessage(error));
    }
  }
  const fields = resourceFields(resource.kind);
  const artifact: DataConnectionSyncArtifact | undefined = blockers.length ? undefined : {
    artifactId: `microsoft-graph:${resource.kind}:${randomUUID()}`,
    kind: "snapshot_table",
    name: `${resource.name} snapshot`,
    entityRef: resource.objectRef,
    fields,
    truncated: Boolean(firstPage.nextLink),
    generatedAt: new Date().toISOString(),
    security: { policyId: "connector:platform.microsoft-graph-education", markings: ["personal-data", "student-data", "parent-data", "communications"] },
    metadata: {
      connectorId: MICROSOFT_GRAPH_EDUCATION_CONNECTOR_ID,
      resourceKind: resource.kind,
      graphPath: resource.path,
      evidencePolicyId: config.evidencePolicy.policyId,
      evidenceRetentionPolicyId: config.evidencePolicy.retentionPolicyId,
      evidenceIntegrity: "sha256",
      evidenceImmutable: "true"
    }
  };
  const runId = `microsoft-graph-${randomUUID()}`;
  const run: DataConnectionSyncRunRecord = {
    runId,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    sourceInstanceId: request.sourceId ?? MICROSOFT_GRAPH_EDUCATION_SOURCE_ID,
    snapshotId: `snapshot-${runId}`,
    syncId: resource.syncId,
    syncName: resource.name,
    sourceId: request.sourceId ?? MICROSOFT_GRAPH_EDUCATION_SOURCE_ID,
    sourceName: "Microsoft Graph school communications",
    status: blockers.length ? "blocked" : "completed",
    mode: "batch",
    transactionType: request.transactionType ?? "snapshot",
    objectRefs: [resource.objectRef],
    target: `Microsoft Graph/${resource.kind}`,
    dryRun: request.dryRun ?? true,
    startedAt,
    finishedAt: new Date().toISOString(),
    detail: blockers[0] ?? `Prepared bounded Microsoft Graph ${resource.kind} continuation streaming.`,
    blockers,
    toolNames: resource.kind === "mail" ? ["microsoft-graph.mail.messages"] : ["microsoft-graph.online-meeting.transcripts"],
    security: { policyId: "connector:platform.microsoft-graph-education", markings: ["personal-data", "student-data", "parent-data", "communications"] },
    ...(artifact ? { artifacts: [artifact] } : {})
  };
  return {
    run,
    ...(artifact ? {
      stream: {
        artifactId: artifact.artifactId,
        runId,
        rows: streamGraphRecords(client, resource, firstPage, fields, config.syncMaxRecords)
      }
    } : {})
  };
}

async function* streamGraphRecords(
  client: MicrosoftGraphEducationClient,
  resource: GraphResource,
  firstPage: GraphRecordPage,
  fields: DataConnectionSchemaField[],
  maxRecords: number
): AsyncGenerator<DataConnectionSyncArtifactStreamRow> {
  let page = firstPage;
  let emitted = 0;
  const continuationLinks = new Set<string>();
  while (emitted < maxRecords) {
    for (const record of page.records) {
      if (emitted >= maxRecords) return;
      yield {
        row: fields.map((schema) => display(record[schema.sourceField ?? schema.name])),
        rowKey: display(record.id)
      };
      emitted += 1;
    }
    if (!page.nextLink) return;
    if (continuationLinks.has(page.nextLink)) {
      throw new Error("Microsoft Graph repeated an @odata.nextLink continuation URL.");
    }
    continuationLinks.add(page.nextLink);
    page = await client.nextPage(resource, page.nextLink, resource.kind === "transcript");
  }
}

function resources(config: MicrosoftGraphEducationConfig): GraphResource[] {
  return [
    ...config.mailboxUserIds.map((userId) => ({
      kind: "mail" as const,
      objectRef: `mailbox:${userId}`,
      syncId: `sync-microsoft-graph-mail-${safeId(userId)}`,
      name: `Outlook mailbox ${userId}`,
      mailboxUserId: userId,
      path: `/users/${encodeURIComponent(userId)}/mailFolders/${encodeURIComponent(config.mailFolderId)}/messages?$select=id,internetMessageId,conversationId,subject,from,toRecipients,receivedDateTime,lastModifiedDateTime,bodyPreview,body,hasAttachments,webLink`
    })),
    ...config.meetings.map((meeting, index) => ({
      kind: "transcript" as const,
      objectRef: `meeting-transcripts:${index}`,
      syncId: `sync-microsoft-graph-transcripts-${index}`,
      name: meeting.label?.trim() || `Teams meeting transcripts ${index + 1}`,
      organizerUserId: meeting.organizerUserId,
      meetingId: meeting.meetingId,
      path: `/users/${encodeURIComponent(meeting.organizerUserId)}/onlineMeetings/${encodeURIComponent(meeting.meetingId)}/transcripts`
    }))
  ];
}

function objectRef(resource: GraphResource): DataConnectionConnectorObjectRef {
  return {
    objectRef: resource.objectRef,
    syncId: resource.syncId,
    name: resource.name,
    type: resource.kind === "mail" ? "Outlook messages" : "Teams meeting transcripts",
    path: resource.path,
    description: resource.kind === "mail" ? "Approved mailbox and folder scope." : "Approved meeting transcript scope.",
    metadata: { kind: resource.kind, ...(resource.mailboxUserId ? { mailboxUserId: resource.mailboxUserId } : {}), ...(resource.meetingId ? { meetingId: resource.meetingId } : {}) }
  };
}

function resourceForRef(config: MicrosoftGraphEducationConfig, ref: string): GraphResource | undefined {
  return resources(config).find((resource) => resource.objectRef === ref || resource.syncId === ref);
}

function requestedResources(config: MicrosoftGraphEducationConfig, refs: string[]): GraphResource[] {
  const available = resources(config);
  if (!refs.length || refs.includes(MICROSOFT_GRAPH_EDUCATION_SOURCE_ID)) return available;
  return available.filter((resource) => refs.includes(resource.objectRef) || refs.includes(resource.syncId));
}

function configBlockers(config: MicrosoftGraphEducationConfig): string[] {
  return [
    ...(!config.tenantId ? ["MICROSOFT_GRAPH_TENANT_ID is not configured."] : []),
    ...(!config.clientId ? ["MICROSOFT_GRAPH_CLIENT_ID is not configured."] : []),
    ...(!config.clientSecret ? ["MICROSOFT_GRAPH_CLIENT_SECRET is not configured."] : []),
    ...(!resources(config).length ? ["At least one approved mailbox or meeting transcript scope is required."] : []),
    ...communicationEvidencePolicyBlockers(config.evidencePolicy)
  ];
}

function parseMeetings(value: string | undefined): MicrosoftGraphMeetingConfig[] {
  if (!value?.trim()) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) throw new Error("MICROSOFT_GRAPH_MEETINGS_JSON must be an array.");
  return parsed.map((entry) => {
    if (!isRecord(entry) || !clean(entry.organizerUserId) || !clean(entry.meetingId)) throw new Error("Every meeting scope requires organizerUserId and meetingId.");
    return { organizerUserId: clean(entry.organizerUserId)!, meetingId: clean(entry.meetingId)!, ...(clean(entry.label) ? { label: clean(entry.label) } : {}) };
  });
}

function graphUrl(apiRoot: string, path: string): string {
  if (/^https?:\/\//iu.test(path)) {
    const absolute = new URL(path);
    if (absolute.origin !== GRAPH_ORIGIN || absolute.protocol !== "https:") {
      throw new Error("Microsoft Graph continuation URL must stay on graph.microsoft.com over HTTPS.");
    }
    return absolute.toString();
  }
  const normalized = relativePath(path);
  const url = new URL(`${apiRoot}${normalized}`.replace(/\/{2,}/g, "/"), `${GRAPH_ORIGIN}/`);
  if (url.origin !== GRAPH_ORIGIN) throw new Error("Microsoft Graph path must stay on graph.microsoft.com.");
  return url.toString();
}

function graphRecordUrl(apiRoot: string, collectionPath: string, recordId: string): string {
  const path = collectionPath.split("?", 1)[0]!.replace(/\/+$/, "");
  return graphUrl(apiRoot, `${path}/${encodeURIComponent(recordId)}`);
}

function relativePath(value: string): string {
  const cleaned = value.trim();
  if (!cleaned || cleaned.includes("://")) throw new Error("Microsoft Graph paths must be relative.");
  return `/${cleaned.replace(/^\/+/, "")}`;
}

function field(name: string, type: DataConnectionSchemaField["type"]): DataConnectionSchemaField {
  return { name, type, origin: "Microsoft Graph", linked: 0, nullable: true, sourceField: name };
}

function cloneFields(fields: DataConnectionSchemaField[]): DataConnectionSchemaField[] {
  return fields.map((schema) => ({ ...schema }));
}

function selectedFields(fields: DataConnectionSchemaField[], names: string[] | undefined): DataConnectionSchemaField[] {
  if (!names?.length) return cloneFields(fields);
  const requested = new Set(names);
  return cloneFields(fields.filter((schema) => requested.has(schema.name)));
}

function resourceFields(kind: GraphResource["kind"]): DataConnectionSchemaField[] {
  return cloneFields(kind === "mail"
    ? [...MAIL_FIELDS, ...EVIDENCE_FIELDS]
    : [...TRANSCRIPT_FIELDS, ...EVIDENCE_FIELDS]);
}

function connectionResponse(request: Parameters<NonNullable<DataConnectionConnectorRuntime["testConnection"]>>[0], status: "ready" | "blocked", summary: string, messages: string[]) {
  return { ok: status === "ready", kind: "data_connection_connector_response" as const, generatedAt: new Date().toISOString(), connectorId: request.connectorId, sourceTypeId: request.sourceTypeId, operation: "testConnection" as const, status, summary, diagnostics: messages.map((message) => diagnostic(status === "blocked" ? "error" : "info", "microsoft_graph.connection", message)) };
}

function previewResponse(request: Parameters<NonNullable<DataConnectionConnectorRuntime["previewRecords"]>>[0], fields: DataConnectionSchemaField[], rows: string[][], diagnostics: DataConnectionConnectorDiagnostic[]) {
  return { ok: diagnostics.every((item) => item.severity !== "error"), kind: "data_connection_connector_response" as const, generatedAt: new Date().toISOString(), connectorId: request.connectorId, sourceTypeId: request.sourceTypeId, operation: "previewRecords" as const, diagnostics, fields, rows, rowCount: rows.length, masked: true };
}

function diagnostic(severity: DataConnectionConnectorDiagnostic["severity"], code: string, message: string, target?: string): DataConnectionConnectorDiagnostic {
  return { severity, code, message, ...(target ? { target } : {}) };
}

function uniqueList(value: string | undefined): string[] {
  return Array.from(new Set((value ?? "").split(",").map((entry) => entry.trim()).filter(Boolean)));
}

function safeId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
}

function display(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function clean(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function bounded(value: number | undefined, min: number, max: number, fallback: number): number {
  const selected = Number.isFinite(value) ? Math.floor(value!) : fallback;
  return Math.max(min, Math.min(max, selected));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
