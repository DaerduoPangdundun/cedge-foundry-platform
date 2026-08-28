import type { DataConnectionConnectorManifest, DataConnectionConnectorRequest } from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "../adapter.js";
import { connectorManifest } from "../connector_adapter_helpers.js";
import { createConnectorServiceHttpDispatch } from "../connector_service_transport.js";
import { createConnectorServiceClientAdapter } from "../service_client_adapter.js";

export interface GmailPersonalConfiguredRuntime {
  sourceId: string;
  configuration: Record<string, string>;
  clientSecret: string;
  refreshToken: string;
}

export function createGmailPersonalConnectorAdapter(options: {
  runtime?: GmailPersonalConfiguredRuntime;
  endpoint?: string;
  fetchImpl?: typeof fetch;
} = {}): DataConnectionConnectorAdapter {
  const endpoint = options.endpoint ?? process.env.GMAIL_CONNECTOR_SERVICE_URL
    ?? process.env.PLATFORM_GMAIL_CONNECTOR_SERVICE_URL;
  const manifest = gmailPersonalConnectorManifest();
  // Gmail may need one bounded OAuth token exchange followed by an API call.
  // Keep this transport budget above the connector's own per-request timeout
  // so the service can return a useful upstream error instead of being cut off.
  const serviceTimeoutMs = positiveInt(process.env.GMAIL_CONNECTOR_SERVICE_TIMEOUT_MS, 60_000);
  const serviceDispatch = endpoint?.trim()
    ? createConnectorServiceHttpDispatch({
        endpoint,
        expectedManifest: manifest,
        fetchImpl: options.fetchImpl,
        timeoutMs: serviceTimeoutMs,
        maxTimeoutMs: 120_000
      })
    : async (_request: DataConnectionConnectorRequest) => { throw new Error("Gmail personal connector service is required"); };
  const adapter = createConnectorServiceClientAdapter({
    manifest,
    dispatch: (request, executionOptions) => serviceDispatch(options.runtime ? {
      ...request,
      sourceId: options.runtime.sourceId,
      config: {
        gmailPersonalRuntime: {
          ...options.runtime.configuration,
          clientSecret: options.runtime.clientSecret,
          refreshToken: options.runtime.refreshToken
        }
      }
    } : request, executionOptions)
  });
  return options.runtime ? { ...adapter, sourceIds: [options.runtime.sourceId] } : adapter;
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function gmailPersonalConnectorManifest(): DataConnectionConnectorManifest {
  return connectorManifest({
    id: "platform.gmail-personal",
    sourceTypeId: "gmail-personal",
    name: "Personal Gmail communications",
    vendor: "Google",
    family: "Mail communications",
    protocol: "Gmail REST / OAuth 2.0",
    status: "beta",
    authMode: "platform_secret",
    tags: ["education", "gmail", "email", "personal-account"],
    networkPolicy: "Direct egress is restricted to Google OAuth and Gmail API endpoints.",
    writebackPolicy: "Read-only by default. Governed Gmail writes are dry-run by default and require separate process-owned gates for drafts, sending, mailbox mutation, and permanent deletion.",
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"],
    capabilities: ["test_connection", "discover_sources", "inspect_schema", "preview_records", "plan_sync", "run_sync", "governed_writeback"],
    runtime: {
      placement: "connector_service",
      adapterId: "platform.gmail-personal",
      serviceName: "gmail-personal-connector-service",
      worker: { type: "foundry_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: ["OAuth secrets remain project-scoped; mailbox scope is explicitly configured as approved labels or all mail."]
    }
  });
}
