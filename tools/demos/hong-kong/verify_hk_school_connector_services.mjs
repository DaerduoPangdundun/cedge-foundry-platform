#!/usr/bin/env node
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const requireReady = process.argv.includes("--require-ready");
const projectId = option("--project-id") || "project-item-5d38fcb6";

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const session = await createPlatformAuthenticatedSession(apiBase);
const registry = await platformRequest(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
const configuredSources = Array.isArray(registry.sources) ? registry.sources : [];
const services = [
  {
    name: "OpenApply",
    url: process.env.OPENAPPLY_CONNECTOR_SERVICE_URL ?? "http://127.0.0.1:8861",
    connectorId: "platform.openapply",
    sourceTypeId: "openapply-public-api",
    requiredOperations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"]
  },
  {
    name: "Microsoft Graph Education",
    url: process.env.MICROSOFT_GRAPH_CONNECTOR_SERVICE_URL ?? "http://127.0.0.1:8862",
    connectorId: "platform.microsoft-graph-education",
    sourceTypeId: "microsoft-graph-education",
    requiredOperations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"]
  },
  {
    name: "School Knowledge",
    url: process.env.SCHOOL_KNOWLEDGE_CONNECTOR_SERVICE_URL ?? "http://127.0.0.1:8863",
    connectorId: "platform.school-knowledge",
    sourceTypeId: "school-knowledge-documents",
    requiredOperations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"]
  },
  {
    name: "Personal Gmail",
    url: process.env.GMAIL_CONNECTOR_SERVICE_URL ?? "http://127.0.0.1:8864",
    connectorId: "platform.gmail-personal",
    sourceTypeId: "gmail-personal",
    requiredOperations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"]
  }
];

const results = [];
for (const service of services) {
  const health = await jsonRequest(service, "/health");
  const manifestEnvelope = await jsonRequest(service, "/manifest");
  const manifest = manifestEnvelope.manifest ?? {};
  const connection = await jsonRequest(service, "/dispatch", {
    method: "POST",
    body: {
      connectorId: service.connectorId,
      sourceTypeId: service.sourceTypeId,
      operation: "testConnection"
    }
  });
  const operations = Array.isArray(health.operations) ? health.operations : [];
  const missingOperations = service.requiredOperations.filter((operation) => !operations.includes(operation));
  const identityOk = health.connectorId === service.connectorId
    && health.sourceTypeId === service.sourceTypeId
    && manifest.id === service.connectorId
    && manifest.sourceTypeId === service.sourceTypeId;
  const connectionStatus = typeof connection.status === "string" ? connection.status : "unknown";
  const matchingSources = configuredSources.filter((source) =>
    source?.sourceTypeId === service.sourceTypeId || source?.kind === service.sourceTypeId || source?.sourceType?.id === service.sourceTypeId);
  const projectConnectionTests = [];
  for (const source of matchingSources) {
    try {
      const tested = await platformRequest(`/api/v1/data-connection/operations?projectId=${encodeURIComponent(projectId)}`, {
        method: "POST",
        body: { operationType: "test_source", targetId: source.id }
      });
      projectConnectionTests.push({
        sourceId: source.id,
        status: tested.operation?.status ?? "unknown",
        detail: tested.operation?.detail ?? ""
      });
    } catch (error) {
      projectConnectionTests.push({ sourceId: source.id, status: "blocked", detail: error instanceof Error ? error.message : String(error) });
    }
  }
  const projectConnectionStatus = projectConnectionTests.some((test) => test.status === "completed")
    ? "ready"
    : matchingSources.length === 0 ? "not_configured" : "blocked";
  const acceptedConnectionState = !requireReady || projectConnectionStatus === "ready";
  results.push({
    name: service.name,
    url: service.url,
    connectorId: service.connectorId,
    sourceTypeId: service.sourceTypeId,
    processHealth: health.status,
    identityOk,
    missingOperations,
    environmentFallbackConnectionStatus: connectionStatus,
    environmentFallbackSummary: connection.summary,
    environmentFallbackBlockers: Array.isArray(connection.diagnostics)
      ? connection.diagnostics.map((item) => item?.message).filter(Boolean)
      : [],
    projectConnectionStatus,
    projectSources: projectConnectionTests,
    verified: health.ok === true && identityOk && missingOperations.length === 0 && acceptedConnectionState
  });
}

const ok = results.every((result) => result.verified);
console.log(JSON.stringify({
  ok,
  kind: "hk_school_connector_service_verification",
  generatedAt: new Date().toISOString(),
  projectId,
  requireReady,
  summary: {
    services: results.length,
    processHealthy: results.filter((result) => result.processHealth === "ready").length,
    projectReady: results.filter((result) => result.projectConnectionStatus === "ready").length,
    projectBlocked: results.filter((result) => result.projectConnectionStatus === "blocked").length,
    projectNotConfigured: results.filter((result) => result.projectConnectionStatus === "not_configured").length
  },
  services: results
}, null, 2));
if (!ok) process.exitCode = 1;

async function jsonRequest(service, path, options = {}) {
  const response = await fetch(`${service.url.replace(/\/+$/u, "")}${path}`, {
    method: options.method ?? "GET",
    headers: {
      Accept: "application/json",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" })
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000)
  });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!response.ok) throw new Error(`${service.name} ${path} returned HTTP ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

async function platformRequest(path, options = {}) {
  const response = await platformSessionRequestJson(session, path, options);
  if (!response.ok) throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  return response.body ?? {};
}

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? String(process.argv[index + 1] ?? "").trim() : "";
}
