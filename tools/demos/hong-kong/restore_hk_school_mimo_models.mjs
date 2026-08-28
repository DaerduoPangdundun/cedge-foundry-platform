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

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));

const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const providerApiBase = (process.env.MIMO_API_BASE ?? "https://api.xiaomimimo.com/v1").replace(/\/+$/u, "");
const apiKey = process.env.MIMO_API_KEY?.trim() ?? "";
const chatProviderId = "xiaomi-mimo";
const speechProviderId = "xiaomi-mimo-speech";
const chatModelId = "xiaomi-mimo-v2-5";
const speechModelId = "xiaomi-mimo-v2-5-tts";
const now = new Date().toISOString();
const providerConnections = [{
  id: chatProviderId,
  kind: "omni",
  provider: "openai_mimo",
  displayName: "Xiaomi MiMo 2.5 Multimodal",
  status: "enabled",
  apiBase: providerApiBase,
  authMode: "api_key_header",
  notes: "OpenAI-compatible MiMo multimodal endpoint; credential is stored only in the platform secret store.",
  updatedAt: now
}, {
  id: speechProviderId,
  kind: "speech",
  provider: "openai_mimo",
  displayName: "Xiaomi MiMo 2.5 Speech",
  status: "enabled",
  apiBase: providerApiBase,
  authMode: "api_key_header",
  notes: "MiMo chat-completions speech endpoint; credential is stored only in the platform secret store.",
  updatedAt: now
}];
const registeredModels = [{
  id: chatModelId,
  kind: "omni",
  displayName: "Xiaomi MiMo 2.5",
  provider: "openai_mimo",
  providerConnectionId: chatProviderId,
  model: process.env.MIMO_MODEL?.trim() || "mimo-v2.5",
  status: "enabled",
  capabilities: ["chat", "tools", "vision", "audio_input", "video"],
  thinkingMode: "disabled",
  updatedAt: now
}, {
  id: speechModelId,
  kind: "speech",
  displayName: "Xiaomi MiMo 2.5 TTS",
  provider: "openai_mimo",
  providerConnectionId: speechProviderId,
  model: process.env.MIMO_SPEECH_MODEL?.trim() || "mimo-v2.5-tts",
  status: "enabled",
  apiPath: "/chat/completions",
  speech: {
    defaultVoice: process.env.MIMO_VOICE?.trim() || "mimo_default",
    responseFormat: "wav",
    speed: 1
  },
  capabilities: ["speech_synthesis"],
  updatedAt: now
}];

if (!apply) {
  console.log(JSON.stringify({
    ok: true,
    kind: "hk_school_mimo_model_restore_plan",
    apply,
    providerApiBase,
    credentialAvailable: Boolean(apiKey),
    credentialDestination: "platform secret store",
    registeredModels
  }, null, 2));
  process.exit(0);
}
if (!apiKey) {
  throw new Error("MIMO_API_KEY is required for --apply; it will be stored through the platform secret boundary and never printed.");
}

const session = await createPlatformAuthenticatedSession(apiBase);
const current = await request("/api/v1/aip-control/settings");
const settings = current.settings ?? {};
await request("/api/v1/aip-control/settings", {
  method: "PATCH",
  body: {
    aipEnabled: true,
    defaultSpeechModelId: speechModelId,
    providerConnections: mergeById(settings.providerConnections, providerConnections),
    registeredModels: mergeById(settings.registeredModels, registeredModels)
  }
});
for (const provider of providerConnections) {
  await request(`/api/v1/aip-control/providers/${encodeURIComponent(provider.id)}/credential`, {
    method: "PUT",
    body: { apiKey, scope: "platform" }
  });
}

const result = await request("/api/v1/aip-control/settings");
let probeResult = null;
if (probe) {
  probeResult = await request("/api/v1/aip-control/llm/probe", {
    method: "POST",
    body: {
      modelId: chatModelId,
      consumer: "hk-school-mimo-restore",
      prompt: "Reply with the single word READY."
    }
  });
}
const resultSettings = result.settings ?? {};
console.log(JSON.stringify({
  ok: true,
  kind: "hk_school_mimo_models_restored",
  defaultSpeechModelId: resultSettings.defaultSpeechModelId,
  modelIds: array(resultSettings.registeredModels).filter((model) => [chatModelId, speechModelId].includes(model.id)).map((model) => model.id),
  providerCredentialsConfigured: providerConnections.every((provider) =>
    array(resultSettings.providerConnections).find((candidate) => candidate.id === provider.id)
      ?.credentialRefs?.some((credential) => credential.status === "configured") === true),
  ...(probeResult ? { probe: { status: probeResult.status, model: probeResult.model, provider: probeResult.provider } } : {})
}, null, 2));

async function request(route, options = {}) {
  const response = await platformSessionRequestJson(session, route, options);
  if (!response.ok) throw new Error(`${options.method ?? "GET"} ${route} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  return response.body;
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function mergeById(currentItems, additions) {
  const replacementIds = new Set(additions.map((item) => item.id));
  return [...array(currentItems).filter((item) => !replacementIds.has(item?.id)), ...additions];
}
