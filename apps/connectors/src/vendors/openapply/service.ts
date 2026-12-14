import { createHash, randomUUID } from "node:crypto";
import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorManifest,
  DataConnectionConnectorObjectRef,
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
  DataConnectionConnectorRuntime
} from "../../connector_runtime.js";
import {
  CONNECTOR_PAGE_RESPONSE_MAX_BYTES,
  readBoundedConnectorResponseJson
} from "../../bounded_http_response.js";

export const OPENAPPLY_CONNECTOR_ID = "platform.openapply";
export const OPENAPPLY_SOURCE_TYPE_ID = "openapply-public-api";
export const OPENAPPLY_SOURCE_ID = "source-openapply-public-api";

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_PREVIEW_LIMIT = 25;
const DEFAULT_SYNC_MAX_RECORDS = 5_000;

export interface OpenApplyResourceConfig {
  id: string;
  name: string;
  path: string;
  description?: string;
  recordsPath?: string;
  idField?: string;
  updatedAtField?: string;
  writebackPathTemplate?: string;
  writebackFields?: string[];
}

export interface OpenApplyConnectorServiceConfig {
  baseUrl?: string;
  apiRoot: string;
  token?: string;
  tokenHeader: string;
  tokenPrefix: string;
  probePath?: string;
  resources: OpenApplyResourceConfig[];
  writebackEnabled: boolean;
  timeoutMs: number;
  previewLimit: number;
  syncMaxRecords: number;
}

export interface OpenApplyRuntimeOptions {
  config?: OpenApplyConnectorServiceConfig;
  fetch?: typeof fetch;
}

type JsonRecord = Record<string, unknown>;

export function openApplyConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: OPENAPPLY_CONNECTOR_ID,
    sourceTypeId: OPENAPPLY_SOURCE_TYPE_ID,
    name: "OpenApply Public API",
    vendor: "Faria Education Group",
    family: "Admissions and school CRM",
    protocol: "REST",
    version: "0.1.0",
    status: "beta",
    capabilities: [
      "test_connection",
      "discover_sources",
      "inspect_schema",
      "preview_records",
      "plan_sync",
      "run_sync",
      "governed_writeback"
    ],
    operations: [
      "testConnection",
      "discoverSources",
      "inspectSchema",
      "previewRecords",
      "planSync",
      "runSync",
      "writeBackRecords"
    ],
    auth: {
      mode: "platform_secret",
      secretRefRequired: true,
      fields: [
        {
          name: "baseUrl",
          label: "OpenApply tenant URL",
          secret: false,
          required: true,
          description: "The exact OpenApply tenant origin approved for connector egress."
        },
        {
          name: "token",
          label: "OpenApply API token",
          secret: true,
          required: true,
          description: "A tenant-issued Public API credential stored by the platform secret service."
        },
        {
          name: "resourceConfigJson",
          label: "Approved API resource contract",
          secret: false,
          required: true,
          description: "Tenant-documentation-derived paths and record mappings. No vendor endpoint is guessed by the connector."
        }
      ]
    },
    runtime: {
      placement: "connector_service",
      adapterId: OPENAPPLY_CONNECTOR_ID,
      artifactTransport: "platform_blob_ndjson_v1",
      serviceName: "openapply-connector-service",
      worker: { type: "foundry_worker", isolation: "service_process" },
      network: { egress: ["direct_egress", "agent_proxy"], defaultEgress: "direct_egress", agentProxyRole: "network_only" },
      notes: [
        "The connector service owns vendor credentials and outbound API calls.",
        "Resource paths must be configured from the tenant's OpenApply Public API documentation."
      ]
    },
    tags: ["education", "admissions", "crm", "student-data"],
    governance: {
      dataClassification: ["personal-data", "student-data", "parent-data", "governed"],
      networkPolicy: "Only the configured OpenApply tenant origin is allowed; redirects and absolute resource paths are rejected.",
      writebackPolicy: "Dry-run by default. Live update requires an approved resource mapping, explicit justification, and OPENAPPLY_ENABLE_WRITEBACK=true.",
      auditEvents: [
        "connector.testConnection",
        "connector.discoverSources",
        "connector.inspectSchema",
        "connector.previewRecords",
        "connector.planSync",
        "connector.runSync",
        "connector.writeBackRecords"
      ]
    }
  };
}

export function openApplyServiceConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env
): OpenApplyConnectorServiceConfig {
  return {
    baseUrl: normalizeBaseUrl(env.OPENAPPLY_BASE_URL),
    apiRoot: normalizeRelativePath(env.OPENAPPLY_API_ROOT ?? "/api"),
    token: clean(env.OPENAPPLY_TOKEN),
    tokenHeader: clean(env.OPENAPPLY_TOKEN_HEADER) ?? "Authorization",
    tokenPrefix: env.OPENAPPLY_TOKEN_PREFIX === undefined ? "Bearer" : env.OPENAPPLY_TOKEN_PREFIX.trim(),
    probePath: env.OPENAPPLY_PROBE_PATH ? normalizeRelativePath(env.OPENAPPLY_PROBE_PATH) : undefined,
    resources: parseResourceConfig(env.OPENAPPLY_RESOURCE_CONFIG_JSON),
    writebackEnabled: truthy(env.OPENAPPLY_ENABLE_WRITEBACK),
    timeoutMs: positiveInt(env.OPENAPPLY_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    previewLimit: positiveInt(env.OPENAPPLY_PREVIEW_LIMIT, DEFAULT_PREVIEW_LIMIT),
    syncMaxRecords: positiveInt(env.OPENAPPLY_SYNC_MAX_RECORDS, DEFAULT_SYNC_MAX_RECORDS)
  };
}

export function createOpenApplyConnectorServiceRuntime(
  options: OpenApplyRuntimeOptions = {}
): DataConnectionConnectorRuntime {
  const manifest = openApplyConnectorManifest();
  const defaultConfig = options.config ?? openApplyServiceConfigFromEnv();
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const requestRuntime = (request: { config?: Record<string, unknown> }) => {
    const config = openApplyServiceConfigFromRequest(request, defaultConfig);
    return { config, client: new OpenApplyClient(config, fetchImpl) };
  };

  return {
    manifest,
    testConnection: async (request) => {
      const { config, client } = requestRuntime(request);
      const blockers = configurationBlockers(config);
      if (blockers.length) return testConnection(request, "blocked", "OpenApply connector configuration is incomplete.", blockers);
      try {
        const probePath = config.probePath ?? config.resources[0]!.path;
        await client.get(probePath);
        return testConnection(request, "ready", "OpenApply Public API accepted the configured credential and resource contract.", []);
      } catch (error) {
        return testConnection(request, "blocked", "OpenApply Public API is not reachable or did not accept the configured credential.", [errorMessage(error)]);
      }
    },
    discoverSources: async (request) => {
      const { config } = requestRuntime(request);
      const query = request.query?.trim().toLowerCase();
      const limit = bounded(request.limit, 1, 200, 50);
      const sources = config.resources
        .map(resourceObjectRef)
        .filter((source) => !query || `${source.name} ${source.description ?? ""} ${source.path ?? ""}`.toLowerCase().includes(query))
        .slice(0, limit);
      return {
        ok: sources.length > 0,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "discoverSources",
        diagnostics: sources.length ? [] : [diagnostic("warning", "openapply.resources_not_configured", "No approved OpenApply resource contract matched the request.")],
        sources
      };
    },
    inspectSchema: async (request) => {
      const { config, client } = requestRuntime(request);
      const resource = resourceFromObjectRef(config, request.objectRef);
      if (!resource) return schemaResponse(request, [], [diagnostic("error", "openapply.resource_not_found", `Unknown OpenApply resource ${request.objectRef}.`, request.objectRef)]);
      try {
        const records = await client.records(resource, 1);
        return schemaResponse(request, inferSchema(records), []);
      } catch (error) {
        return schemaResponse(request, [], [diagnostic("error", "openapply.schema_failed", errorMessage(error), request.objectRef)]);
      }
    },
    previewRecords: async (request) => {
      const { config, client } = requestRuntime(request);
      const resource = resourceFromObjectRef(config, request.objectRef);
      if (!resource) return previewResponse(request, [], [], [diagnostic("error", "openapply.resource_not_found", `Unknown OpenApply resource ${request.objectRef}.`, request.objectRef)]);
      try {
        const limit = bounded(request.limit, 1, config.previewLimit, config.previewLimit);
        const records = (await client.records(resource, limit)).slice(0, limit);
        const fields = selectedSchema(inferSchema(records), request.fieldNames);
        return previewResponse(request, fields, records.map((record) => fields.map((field) => display(fieldValue(record, field.sourceField ?? field.name)))), []);
      } catch (error) {
        return previewResponse(request, [], [], [diagnostic("error", "openapply.preview_failed", errorMessage(error), request.objectRef)]);
      }
    },
    planSync: (request) => {
      const { config } = requestRuntime(request);
      const requested = requestedResources(config, request.objectRefs);
      const blockers = configurationBlockers(config);
      return {
        ok: requested.length > 0 && blockers.length === 0,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "planSync",
        diagnostics: [],
        plans: requested.map((resource) => ({
          syncId: syncId(resource),
          sourceId: request.sourceId ?? OPENAPPLY_SOURCE_ID,
          name: `OpenApply ${resource.name}`,
          mode: request.mode ?? "batch",
          transactionType: request.transactionType ?? "snapshot",
          target: request.targetFolder ?? `OpenApply/${resource.name}`,
          objectRefs: [resourceObjectRef(resource).objectRef],
          blockers
        }))
      };
    },
    runSyncStream: async (request) => {
      const { config, client } = requestRuntime(request);
      const selected = requestedResources(config, request.objectRefs ?? request.syncIds);
      const runs: DataConnectionSyncRunRecord[] = [];
      const artifacts: DataConnectionConnectorRunSyncStreamArtifact[] = [];
      for (const resource of selected) {
        const prepared = await prepareResourceSync(config, client, request, resource);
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
    },
    writeBackRecords: async (request) => {
      const { config, client } = requestRuntime(request);
      return writeBack(config, client, request);
    }
  };
}

export function openApplyServiceConfigFromRequest(
  request: { config?: Record<string, unknown> },
  defaults: OpenApplyConnectorServiceConfig
): OpenApplyConnectorServiceConfig {
  const runtime = request.config?.openApplyRuntime;
  if (!isRecord(runtime)) return defaults;
  return {
    baseUrl: normalizeBaseUrl(clean(runtime.endpoint)),
    apiRoot: normalizeRelativePath(clean(runtime.apiRoot) ?? "/api"),
    token: clean(runtime.token),
    tokenHeader: normalizeHeaderName(clean(runtime.tokenHeader) ?? "Authorization"),
    tokenPrefix: typeof runtime.tokenPrefix === "string" ? runtime.tokenPrefix.trim() : "Bearer",
    probePath: clean(runtime.probePath) ? normalizeRelativePath(clean(runtime.probePath)!) : undefined,
    resources: parseResourceConfig(clean(runtime.resourceConfigJson)),
    // This process-level gate is deliberately not request-configurable.
    writebackEnabled: defaults.writebackEnabled,
    timeoutMs: bounded(positiveInt(clean(runtime.timeoutMs), DEFAULT_TIMEOUT_MS), 250, 30_000, DEFAULT_TIMEOUT_MS),
    previewLimit: bounded(positiveInt(clean(runtime.previewLimit), DEFAULT_PREVIEW_LIMIT), 1, 200, DEFAULT_PREVIEW_LIMIT),
    syncMaxRecords: bounded(positiveInt(clean(runtime.syncMaxRecords), DEFAULT_SYNC_MAX_RECORDS), 1, 100_000, DEFAULT_SYNC_MAX_RECORDS)
  };
}

class OpenApplyPatchError extends Error {}

class OpenApplyClient {
  constructor(
    private readonly config: OpenApplyConnectorServiceConfig,
    private readonly fetchImpl: typeof fetch
  ) {}

  async get(path: string): Promise<unknown> {
    return this.request("GET", path);
  }

  async patch(path: string, body: JsonRecord): Promise<unknown> {
    return this.request("PATCH", path, body);
  }

  async records(resource: OpenApplyResourceConfig, limit: number): Promise<JsonRecord[]> {
    return this.recordPage(resource, limit, 0);
  }

  async recordPage(resource: OpenApplyResourceConfig, limit: number, offset: number): Promise<JsonRecord[]> {
    const response = await this.get(withPagination(resource.path, limit, offset));
    const selected = resource.recordsPath ? atPath(response, resource.recordsPath) : collectionCandidate(response);
    return Array.isArray(selected) ? selected.filter(isRecord) : isRecord(selected) ? [selected] : [];
  }

  private async request(method: "GET" | "PATCH", path: string, body?: JsonRecord): Promise<unknown> {
    if (!this.config.baseUrl) throw new Error("OPENAPPLY_BASE_URL is not configured.");
    if (!this.config.token) throw new Error("OPENAPPLY_TOKEN is not configured.");
    const url = buildUrl(this.config.baseUrl, this.config.apiRoot, path);
    const headers = new Headers({
      accept: "application/json",
      [this.config.tokenHeader]: this.config.tokenPrefix ? `${this.config.tokenPrefix} ${this.config.token}` : this.config.token,
      ...(body ? { "content-type": "application/json" } : {})
    });
    const request = {
      method,
      redirect: "error" as const,
      ...(method === "GET" ? { headers } : singleUseConnectorRequestBody(JSON.stringify(body), headers))
    };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const response = await this.fetchImpl(url, { ...request, signal: controller.signal });
      if (!response.ok) throw new Error(`OpenApply HTTP ${response.status}.`);
      return response.status === 204
        ? {}
        : await readBoundedConnectorResponseJson(
            response,
            CONNECTOR_PAGE_RESPONSE_MAX_BYTES,
            "OpenApply API"
          );
    } catch (error) {
      if (method === "PATCH") throw new OpenApplyPatchError(errorMessage(error), { cause: error });
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}

async function prepareResourceSync(
  config: OpenApplyConnectorServiceConfig,
  client: OpenApplyClient,
  request: Parameters<NonNullable<DataConnectionConnectorRuntime["runSyncStream"]>>[0],
  resource: OpenApplyResourceConfig
): Promise<{ run: DataConnectionSyncRunRecord; stream?: DataConnectionConnectorRunSyncStreamArtifact }> {
  const startedAt = new Date().toISOString();
  const blockers = configurationBlockers(config);
  const pageSize = Math.min(500, config.syncMaxRecords);
  let firstPage: JsonRecord[] = [];
  let detail = "";
  if (!blockers.length) {
    try {
      firstPage = await client.recordPage(resource, pageSize, 0);
      detail = `Prepared bounded OpenApply ${resource.name} pagination with pages of at most ${pageSize} records.`;
    } catch (error) {
      blockers.push(errorMessage(error));
    }
  }
  const fields = inferSchema(firstPage);
  const runId = `openapply-${randomUUID()}`;
  const artifact: DataConnectionSyncArtifact | undefined = blockers.length ? undefined : {
    artifactId: `openapply:${resource.id}:${randomUUID()}`,
    kind: "snapshot_table",
    name: `OpenApply ${resource.name} snapshot`,
    entityRef: resourceObjectRef(resource).objectRef,
    fields,
    truncated: firstPage.length >= pageSize,
    generatedAt: new Date().toISOString(),
    security: { policyId: "connector:platform.openapply", markings: ["personal-data", "student-data", "parent-data"] },
    metadata: {
      connectorId: OPENAPPLY_CONNECTOR_ID,
      resourceId: resource.id,
      resourcePath: resource.path,
      ...(resource.updatedAtField ? { updatedAtField: resource.updatedAtField } : {})
    }
  };
  const run: DataConnectionSyncRunRecord = {
    runId,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    sourceInstanceId: request.sourceId ?? OPENAPPLY_SOURCE_ID,
    snapshotId: `snapshot-${runId}`,
    syncId: syncId(resource),
    syncName: `OpenApply ${resource.name}`,
    sourceId: request.sourceId ?? OPENAPPLY_SOURCE_ID,
    sourceName: "OpenApply Public API",
    status: blockers.length ? "blocked" : "completed",
    mode: "batch",
    transactionType: request.transactionType ?? "snapshot",
    objectRefs: [resourceObjectRef(resource).objectRef],
    target: `OpenApply/${resource.name}`,
    dryRun: request.dryRun ?? true,
    startedAt,
    finishedAt: new Date().toISOString(),
    detail: blockers[0] ?? detail,
    blockers,
    toolNames: ["openapply.public-api", `openapply.resource.${resource.id}`],
    security: { policyId: "connector:platform.openapply", markings: ["personal-data", "student-data", "parent-data"] },
    ...(artifact ? { artifacts: [artifact] } : {})
  };
  return {
    run,
    ...(artifact ? {
      stream: {
        artifactId: artifact.artifactId,
        runId,
        rows: streamOpenApplyRecords(client, resource, firstPage, fields, pageSize, config.syncMaxRecords)
      }
    } : {})
  };
}

async function* streamOpenApplyRecords(
  client: OpenApplyClient,
  resource: OpenApplyResourceConfig,
  firstPage: JsonRecord[],
  fields: DataConnectionSchemaField[],
  pageSize: number,
  maxRecords: number
): AsyncGenerator<DataConnectionSyncArtifactStreamRow> {
  let offset = 0;
  let page = firstPage;
  const pageSignatures = new Set<string>();
  while (page.length && offset < maxRecords) {
    const signature = pageSignature(page, resource.idField);
    if (pageSignatures.has(signature)) {
      throw new Error("OpenApply pagination repeated a page; the configured endpoint did not honor bounded offset pagination.");
    }
    pageSignatures.add(signature);
    const remaining = maxRecords - offset;
    const selected = page.slice(0, remaining);
    for (const record of selected) {
      yield {
        row: fields.map((field) => display(fieldValue(record, field.sourceField ?? field.name))),
        ...(resource.idField ? { rowKey: display(fieldValue(record, resource.idField)) } : {})
      };
    }
    offset += selected.length;
    if (page.length < pageSize || offset >= maxRecords) return;
    page = await client.recordPage(resource, Math.min(pageSize, maxRecords - offset), offset);
  }
}

function pageSignature(records: JsonRecord[], idField: string | undefined): string {
  const identities = idField
    ? records.map((record) => display(fieldValue(record, idField)))
    : records;
  return createHash("sha256").update(JSON.stringify(identities)).digest("hex");
}

async function writeBack(
  config: OpenApplyConnectorServiceConfig,
  client: OpenApplyClient,
  request: DataConnectionConnectorWriteBackRequest
) {
  const resource = resourceFromObjectRef(config, request.objectRef);
  const dryRun = request.dryRun ?? true;
  const writes: DataConnectionConnectorWriteBackResult[] = [];
  for (const record of request.records) {
    const blockers = [
      ...configurationBlockers(config),
      ...(!resource ? [`Unknown OpenApply resource ${request.objectRef}.`] : []),
      ...(request.action !== "update" ? ["OpenApply connector currently permits update proposals only."] : []),
      ...(!record.recordId?.trim() ? ["OpenApply update requires recordId."] : []),
      ...(!resource?.writebackPathTemplate ? ["The approved resource contract does not define writebackPathTemplate."] : []),
      ...(!resource?.writebackFields?.length ? ["The approved resource contract does not define writebackFields."] : []),
      ...(!resource?.updatedAtField ? ["The approved resource contract does not define updatedAtField for optimistic concurrency."] : []),
      ...(record.expectedRevision === undefined ? ["OpenApply update requires expectedRevision."] : []),
      ...Object.keys(record.fields).filter((field) => !resource?.writebackFields?.includes(field)).map((field) => `OpenApply field '${field}' is not approved for writeback.`),
      ...(!dryRun && !config.writebackEnabled ? ["OPENAPPLY_ENABLE_WRITEBACK=true is required for live writes."] : []),
      ...(!dryRun && !request.justification?.trim() ? ["Live OpenApply writeback requires an approval justification."] : [])
    ];
    if (blockers.length) {
      writes.push({ recordId: record.recordId, objectRef: request.objectRef, status: "blocked" as const, dryRun, detail: blockers[0]!, blockers });
      continue;
    }
    const target = resource!.writebackPathTemplate!.replace("{id}", encodeURIComponent(record.recordId!.trim()));
    if (dryRun) {
      writes.push({ recordId: record.recordId, objectRef: request.objectRef, expectedRevision: record.expectedRevision, status: "completed" as const, dryRun: true, detail: `Dry-run OpenApply update prepared for ${target}.`, blockers: [] });
      continue;
    }
    try {
      const current = await client.get(target);
      const currentRevisionValue = atPath(current, resource!.updatedAtField!);
      const currentRevision = currentRevisionValue === undefined || currentRevisionValue === null
        ? undefined
        : String(currentRevisionValue);
      if (currentRevision === undefined) {
        const blocker = `OpenApply current record does not expose revision field '${resource!.updatedAtField!}'.`;
        writes.push({ recordId: record.recordId, objectRef: request.objectRef, expectedRevision: record.expectedRevision, status: "blocked" as const, dryRun: false, detail: blocker, blockers: [blocker] });
        continue;
      }
      if (currentRevision !== String(record.expectedRevision)) {
        const blocker = "OpenApply record revision changed after proposal creation.";
        writes.push({
          recordId: record.recordId,
          objectRef: request.objectRef,
          expectedRevision: record.expectedRevision,
          currentRevision,
          status: "blocked" as const,
          dryRun: false,
          detail: blocker,
          blockers: [blocker]
        });
        continue;
      }
      await client.patch(target, record.fields);
      writes.push({ recordId: record.recordId, objectRef: request.objectRef, expectedRevision: record.expectedRevision, currentRevision, status: "completed" as const, dryRun: false, detail: `OpenApply update completed for ${target}.`, blockers: [] });
    } catch (error) {
      const detail = errorMessage(error);
      writes.push({
        recordId: record.recordId,
        objectRef: request.objectRef,
        status: "blocked",
        dryRun: false,
        detail,
        blockers: [detail],
        ...(error instanceof OpenApplyPatchError ? { outcomeUncertain: true } : {})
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

function testConnection(request: Parameters<NonNullable<DataConnectionConnectorRuntime["testConnection"]>>[0], status: "ready" | "blocked", summary: string, messages: string[]) {
  return {
    ok: status === "ready",
    kind: "data_connection_connector_response" as const,
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "testConnection" as const,
    status,
    summary,
    diagnostics: messages.map((message) => diagnostic(status === "blocked" ? "error" : "info", "openapply.connection", message))
  };
}

function schemaResponse(request: Parameters<NonNullable<DataConnectionConnectorRuntime["inspectSchema"]>>[0], schema: DataConnectionSchemaField[], diagnostics: DataConnectionConnectorDiagnostic[]) {
  return { ok: diagnostics.every((item) => item.severity !== "error"), kind: "data_connection_connector_response" as const, generatedAt: new Date().toISOString(), connectorId: request.connectorId, sourceTypeId: request.sourceTypeId, operation: "inspectSchema" as const, diagnostics, schema };
}

function previewResponse(request: Parameters<NonNullable<DataConnectionConnectorRuntime["previewRecords"]>>[0], fields: DataConnectionSchemaField[], rows: string[][], diagnostics: DataConnectionConnectorDiagnostic[]) {
  return { ok: diagnostics.every((item) => item.severity !== "error"), kind: "data_connection_connector_response" as const, generatedAt: new Date().toISOString(), connectorId: request.connectorId, sourceTypeId: request.sourceTypeId, operation: "previewRecords" as const, diagnostics, fields, rows, rowCount: rows.length, masked: true };
}

function resourceObjectRef(resource: OpenApplyResourceConfig): DataConnectionConnectorObjectRef {
  return {
    objectRef: `resource:${resource.id}`,
    syncId: syncId(resource),
    name: resource.name,
    type: "OpenApply API resource",
    path: resource.path,
    description: resource.description ?? `Configured OpenApply resource ${resource.name}.`,
    metadata: { resourceId: resource.id, recordsPath: resource.recordsPath ?? "root", idField: resource.idField ?? "not configured" }
  };
}

function resourceFromObjectRef(config: OpenApplyConnectorServiceConfig, objectRef: string): OpenApplyResourceConfig | undefined {
  const id = objectRef.startsWith("resource:") ? objectRef.slice("resource:".length) : objectRef.startsWith("sync-openapply-") ? objectRef.slice("sync-openapply-".length) : objectRef;
  return config.resources.find((resource) => resource.id === id);
}

function requestedResources(config: OpenApplyConnectorServiceConfig, refs: string[]): OpenApplyResourceConfig[] {
  if (!refs.length || refs.includes(OPENAPPLY_SOURCE_ID)) return config.resources;
  return Array.from(new Set(refs.map((ref) => resourceFromObjectRef(config, ref)).filter((value): value is OpenApplyResourceConfig => Boolean(value))));
}

function syncId(resource: OpenApplyResourceConfig): string {
  return `sync-openapply-${resource.id}`;
}

function configurationBlockers(config: OpenApplyConnectorServiceConfig): string[] {
  return [
    ...(!config.baseUrl ? ["OPENAPPLY_BASE_URL is not configured."] : []),
    ...(!config.token ? ["OPENAPPLY_TOKEN is not configured."] : []),
    ...(!config.resources.length ? ["OPENAPPLY_RESOURCE_CONFIG_JSON must define at least one approved API resource."] : [])
  ];
}

function parseResourceConfig(value: string | undefined): OpenApplyResourceConfig[] {
  if (!value?.trim()) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) throw new Error("OPENAPPLY_RESOURCE_CONFIG_JSON must be a JSON array.");
  const selected: OpenApplyResourceConfig[] = [];
  for (const entry of parsed) {
    if (!isRecord(entry)) throw new Error("Every OpenApply resource contract must be an object.");
    const id = clean(entry.id);
    const name = clean(entry.name);
    const path = clean(entry.path);
    const writebackFields = stringArray(entry.writebackFields);
    if (!id || !name || !path) throw new Error("Every OpenApply resource contract requires id, name and path.");
    selected.push({
      id: safeId(id),
      name,
      path: normalizeRelativePath(path),
      ...(clean(entry.description) ? { description: clean(entry.description) } : {}),
      ...(clean(entry.recordsPath) ? { recordsPath: clean(entry.recordsPath) } : {}),
      ...(clean(entry.idField) ? { idField: clean(entry.idField) } : {}),
      ...(clean(entry.updatedAtField) ? { updatedAtField: clean(entry.updatedAtField) } : {}),
      ...(clean(entry.writebackPathTemplate) ? { writebackPathTemplate: normalizeRelativeTemplate(clean(entry.writebackPathTemplate)!) } : {}),
      ...(writebackFields.length ? { writebackFields } : {})
    });
  }
  if (new Set(selected.map((resource) => resource.id)).size !== selected.length) throw new Error("OpenApply resource ids must be unique.");
  return selected;
}

function inferSchema(records: JsonRecord[]): DataConnectionSchemaField[] {
  const sample = records.slice(0, 50);
  const names = Array.from(new Set(sample.flatMap((record) => Object.keys(record))));
  return names.map((name) => ({
    name,
    type: inferredType(sample.map((record) => record[name])),
    origin: "OpenApply Public API",
    linked: 0,
    nullable: sample.some((record) => record[name] === null || record[name] === undefined),
    sourceField: name
  }));
}

function inferredType(values: unknown[]): DataConnectionSchemaField["type"] {
  const value = values.find((candidate) => candidate !== undefined && candidate !== null);
  if (typeof value === "boolean") return "BOOLEAN";
  if (typeof value === "number") return Number.isInteger(value) ? "INTEGER" : "DOUBLE";
  if (typeof value === "string" && !Number.isNaN(Date.parse(value)) && /\d{4}-\d{2}-\d{2}/.test(value)) return "DATETIME";
  if (typeof value === "object") return "JSON";
  return "TEXT";
}

function selectedSchema(fields: DataConnectionSchemaField[], names: string[] | undefined): DataConnectionSchemaField[] {
  if (!names?.length) return fields;
  const requested = new Set(names);
  return fields.filter((field) => requested.has(field.name) || requested.has(field.sourceField ?? ""));
}

function fieldValue(record: JsonRecord, path: string): unknown {
  return atPath(record, path);
}

function atPath(value: unknown, path: string): unknown {
  return path.split(".").filter(Boolean).reduce<unknown>((current, segment) => isRecord(current) ? current[segment] : undefined, value);
}

function collectionCandidate(response: unknown): unknown {
  if (Array.isArray(response)) return response;
  if (!isRecord(response)) return response;
  for (const key of ["data", "records", "items", "results", "value"]) if (Array.isArray(response[key])) return response[key];
  return response;
}

function withPagination(path: string, limit: number, offset: number): string {
  const [pathname, query = ""] = path.split("?", 2);
  const parameters = new URLSearchParams(query);
  parameters.set("limit", String(limit));
  parameters.set("offset", String(offset));
  return `${pathname}?${parameters.toString()}`;
}

function buildUrl(baseUrl: string, apiRoot: string, path: string): string {
  const base = new URL(baseUrl);
  const normalized = normalizeRelativePath(path);
  const root = apiRoot === "/" ? "" : apiRoot;
  const url = new URL(`${root}${normalized}`.replace(/\/{2,}/g, "/"), `${base.origin}/`);
  if (url.origin !== base.origin) throw new Error("OpenApply resource URL must stay on the configured tenant origin.");
  return url.toString();
}

function normalizeBaseUrl(value: string | undefined): string | undefined {
  const cleaned = clean(value);
  if (!cleaned) return undefined;
  const url = new URL(cleaned);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("OPENAPPLY_BASE_URL must use HTTP or HTTPS.");
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  return url.origin;
}

function normalizeRelativePath(value: string): string {
  const cleaned = value.trim();
  if (!cleaned || cleaned.includes("://")) throw new Error("OpenApply paths must be relative to the configured tenant origin.");
  return `/${cleaned.replace(/^\/+/, "")}`;
}

function normalizeRelativeTemplate(value: string): string {
  const normalized = normalizeRelativePath(value);
  if (!normalized.includes("{id}")) throw new Error("OpenApply writebackPathTemplate must contain {id}.");
  return normalized;
}

function normalizeHeaderName(value: string): string {
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u.test(value)) {
    throw new Error("OpenApply credential header is invalid.");
  }
  return value;
}

function safeId(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!normalized) throw new Error("OpenApply resource id is invalid.");
  return normalized;
}

function display(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function diagnostic(severity: DataConnectionConnectorDiagnostic["severity"], code: string, message: string, target?: string): DataConnectionConnectorDiagnostic {
  return { severity, code, message, ...(target ? { target } : {}) };
}

function clean(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.flatMap((entry) => clean(entry) ? [clean(entry)!] : [])));
}

function truthy(value: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes(value?.trim().toLowerCase() ?? "");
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
