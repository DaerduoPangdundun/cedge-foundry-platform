#!/usr/bin/env node
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const apply = process.argv.includes("--apply");
const probe = process.argv.includes("--probe");
const apiBase = (process.env.PLATFORM_API_BASE ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));

const providerApiBase = required("DEEPSEEK_API_BASE");
const apiKey = required("DEEPSEEK_API_KEY");
const configuredDefault = process.env.DEEPSEEK_MODEL?.trim() || "deepseek-v4-pro";
const modelIds = [...new Set([configuredDefault, "deepseek-v4-flash"])];
const now = new Date().toISOString();
const providerConnection = {
  id: "deepseek",
  kind: "chat",
  provider: "deepseek",
  displayName: "DeepSeek",
  status: "enabled",
  apiBase: providerApiBase,
  authMode: "api_key",
  notes: "Restored from deployment environment; credential remains in the platform secret store.",
  updatedAt: now
};
const registeredModels = modelIds.map((model) => ({
  id: model,
  kind: "chat",
  displayName: model === "deepseek-v4-flash" ? "DeepSeek V4 Flash" : "DeepSeek V4 Pro",
  provider: "deepseek",
  providerConnectionId: providerConnection.id,
  model,
  status: "enabled",
  capabilities: ["chat", "tools", "reasoning"],
  maxOutputTokens: numberFromEnv("DEEPSEEK_MAX_TOKENS"),
  temperature: decimalFromEnv("DEEPSEEK_TEMPERATURE"),
  thinkingMode: "disabled",
  updatedAt: now
}));

if (!apply) {
  console.log(JSON.stringify({
    ok: true,
    kind: "hk_school_aip_model_restore_plan",
    apply,
    defaultChatModelId: configuredDefault,
    provider: { ...providerConnection, credential: "environment -> platform secret store" },
    registeredModels
  }, null, 2));
  process.exit(0);
}

const session = await createPlatformAuthenticatedSession(apiBase);
const current = await request("/api/v1/aip-control/settings");
const currentSettings = current.settings ?? {};
await request("/api/v1/aip-control/settings", {
  method: "PATCH",
  body: {
    aipEnabled: true,
    defaultChatModelId: configuredDefault,
    providerConnections: mergeById(currentSettings.providerConnections, [providerConnection]),
    registeredModels: mergeById(currentSettings.registeredModels, registeredModels)
  }
});
await request(`/api/v1/aip-control/providers/${encodeURIComponent(providerConnection.id)}/credential`, {
  method: "PUT",
  body: { apiKey, scope: "platform" }
});

const result = await request("/api/v1/aip-control/settings");
let probeResult = null;
if (probe) {
  probeResult = await request("/api/v1/aip-control/llm/probe", {
    method: "POST",
    body: {
      modelId: "deepseek-v4-flash",
      consumer: "hk-school-demo-bootstrap",
      prompt: "Reply with the single word READY."
    }
  });
}
console.log(JSON.stringify({
  ok: true,
  kind: "hk_school_aip_models_restored",
  defaultChatModelId: result.settings?.defaultChatModelId,
  modelIds: array(result.settings?.registeredModels).map((model) => model.id),
  providerCredentialConfigured: array(result.settings?.providerConnections)
    .find((provider) => provider.id === providerConnection.id)
    ?.credentialRefs?.some((credential) => credential.status === "configured") === true,
  probe: probeResult && {
    status: probeResult.status,
    model: probeResult.model,
    provider: probeResult.provider
  }
}, null, 2));

async function request(route, options = {}) {
  const response = await platformSessionRequestJson(session, route, options);
  if (!response.ok) throw new Error(`${options.method ?? "GET"} ${route} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  return response.body;
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function mergeById(current, additions) {
  const replacementIds = new Set(additions.map((item) => item.id));
  return [...array(current).filter((item) => !replacementIds.has(item?.id)), ...additions];
}

function numberFromEnv(name) {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function decimalFromEnv(name) {
  const value = Number.parseFloat(process.env[name] ?? "");
  return Number.isFinite(value) ? value : undefined;
}
