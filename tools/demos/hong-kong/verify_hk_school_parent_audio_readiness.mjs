#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const PROJECT_ID = "project-item-5d38fcb6";
const CHAT_MODEL_ID = "xiaomi-mimo-v2-5";
const SPEECH_MODEL_ID = "xiaomi-mimo-v2-5-tts";
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const [settingsResponse, agentsResponse, composerSource, archiveSource] = await Promise.all([
  request("/api/v1/aip-control/settings"),
  request(`/api/v1/agents?${new URLSearchParams({ projectId: PROJECT_ID, resourceType: "runtime-agent", limit: "100" })}`),
  readFile(resolve(process.cwd(), "apps/foundry-web/src/features/agent-studio/editor/AgentAudioComposer.tsx"), "utf8"),
  readFile(resolve(process.cwd(), "apps/foundry-web/src/features/agent-studio/services/agentAudioArchive.ts"), "utf8")
]);

const settings = record(settingsResponse.settings);
const models = records(settings.registeredModels);
const providers = records(settings.providerConnections);
const chatModel = models.find((item) => text(item.id) === CHAT_MODEL_ID);
const speechModel = models.find((item) => text(item.id) === SPEECH_MODEL_ID);
const chatProvider = providers.find((item) => text(item.id) === text(chatModel?.providerConnectionId));
const speechProvider = providers.find((item) => text(item.id) === text(speechModel?.providerConnectionId));
const audioAgent = records(agentsResponse.agents).find((item) => text(item.model) === CHAT_MODEL_ID);
const credentialConfigured = (provider) => records(provider?.credentialRefs)
  .some((item) => text(item.status) === "configured");
const capabilities = (model) => array(model?.capabilities).map(text).filter(Boolean);

const checks = {
  uploadPickerAcceptsAudio: composerSource.includes("audio/*") && composerSource.includes(".wav") && composerSource.includes(".mp3"),
  uploadPickerAcceptsMp4Recording: composerSource.includes(".mp4") && composerSource.includes("video/mp4"),
  uploadCreatesMultimodalPart: composerSource.includes('type: "input_audio"'),
  mp4UsesVideoInputPart: composerSource.includes('type: "video_url"') && composerSource.includes("data:${attachment.mimeType};base64"),
  uploadArchivesBeforeRun: composerSource.includes("archiveAgentAudioAttachment") && archiveSource.includes("upload-files"),
  analysisAppendedToEvidence: composerSource.includes("appendAgentAudioAnalysis")
    && archiveSource.includes("sourceEvidenceResourceId")
    && archiveSource.includes("agentRunId"),
  reviewProposalRequiresApproval: archiveSource.includes('status: "pending_human_review"')
    && archiveSource.includes("approvalRequired: true")
    && archiveSource.includes("writebackEnabled: false"),
  chatModelRegistered: Boolean(chatModel)
    && text(chatModel.status) === "enabled"
    && capabilities(chatModel).includes("audio_input")
    && capabilities(chatModel).includes("video"),
  speechModelRegistered: Boolean(speechModel) && text(speechModel.status) === "enabled" && capabilities(speechModel).includes("speech_synthesis"),
  chatCredentialConfigured: credentialConfigured(chatProvider),
  speechCredentialConfigured: credentialConfigured(speechProvider),
  audioAgentPrepared: Boolean(audioAgent)
};
const transcriptionBlockers = [];
if (!checks.chatModelRegistered) transcriptionBlockers.push("mimo_chat_model_not_registered");
if (!checks.chatCredentialConfigured) transcriptionBlockers.push("mimo_chat_credential_not_configured");
const ttsBlockers = [];
if (!checks.speechModelRegistered) ttsBlockers.push("mimo_speech_model_not_registered");
if (!checks.speechCredentialConfigured) ttsBlockers.push("mimo_speech_credential_not_configured");
const localFailures = Object.entries(checks)
  .filter(([name, ok]) => !ok && !name.includes("ModelRegistered") && !name.includes("CredentialConfigured"))
  .map(([name]) => name);
const readyForLiveTranscriptionE2E = localFailures.length === 0 && transcriptionBlockers.length === 0;
const readyForLiveTtsE2E = checks.speechModelRegistered && checks.speechCredentialConfigured;

console.log(JSON.stringify({
  ok: localFailures.length === 0,
  kind: "hk_school_parent_audio_readiness",
  projectId: PROJECT_ID,
  checks,
  localFailures,
  transcriptionBlockers,
  ttsBlockers,
  readyForLiveTranscriptionE2E,
  readyForLiveTtsE2E,
  readyForLiveE2E: readyForLiveTranscriptionE2E,
  nextCommand: readyForLiveTranscriptionE2E
    ? "npm run demo:hk-school:parent-audio:mimo:e2e -- --audio-file <wav-path>"
    : "npm run demo:hk-school:mimo:restore -- --apply --probe"
}, null, 2));
if (localFailures.length) process.exitCode = 2;

async function request(path) {
  const response = await platformSessionRequestJson(session, path);
  if (!response.ok) throw new Error(`GET ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  return record(response.body);
}
function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function records(value) { return array(value).map(record).filter((item) => Object.keys(item).length); }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
