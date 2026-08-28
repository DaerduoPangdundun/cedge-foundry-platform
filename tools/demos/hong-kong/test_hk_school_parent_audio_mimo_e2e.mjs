#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequest,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";
import { ensureProjectDeploymentMembership } from "./hk_school_deployment_helpers.mjs";

const PROJECT_ID = "project-item-5d38fcb6";
const RESOURCE_NAME = "Hong Kong School Parent Audio Transcription Agent";
const AGENT_NAME = "香港学校家长录音转写助手（MiMo）";
const MODEL = "xiaomi-mimo-v2-5";
const SPEECH_MODEL = "xiaomi-mimo-v2-5-tts";
const AGENT_INSTRUCTIONS = [
  "你是香港学校内部的家长录音转写助手。处理上传音频时，忠实转写可听内容，并标记听不清或不确定的片段，不得补写。",
  "输出必须说明这是 synthetic self-test，不是真实家长或学生档案；不得据此诊断学生、作出录取或课程决定，也不得直接写入 CRM/SIS。",
  "如果用户请求生成合成测试录音，请只生成明确标为测试数据的短句。"
].join("\n");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const testId = randomUUID();
const prepareOnly = process.argv.includes("--prepare-only");
const audioFilePath = argumentValue("--audio-file");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
await ensureProjectDeploymentMembership(request, PROJECT_ID);

const listed = await request(`/api/v1/agents?${new URLSearchParams({ projectId: PROJECT_ID, resourceType: "runtime-agent", limit: "100" })}`);
let agent = records(listed.agents).find((item) => text(item.name) === AGENT_NAME)
  ?? records(listed.agents).find((item) => text(item.model) === MODEL);
if (!agent) {
  const resources = await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources?limit=500`);
  let resource = records(resources.resources).find((item) => text(item.resourceType) === "runtime-agent" && text(item.name) === RESOURCE_NAME);
  if (!resource) {
    const createdResource = await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources`, {
      method: "POST",
      expectedStatus: 201,
      body: {
        name: RESOURCE_NAME,
        kind: "workspace",
        resourceType: "runtime-agent",
        icon: "microphone",
        status: "draft",
        section: "agentStudio",
        metadata: { source: "hk-school-parent-audio-mimo-e2e", schemaVersion: "v1" }
      }
    });
    resource = record(createdResource.resource);
  }
  const resourceId = required(resource.resourceId, "MiMo runtime-agent resource id");
  const createScope = {
    projectId: PROJECT_ID,
    resourceId,
    resourceType: "runtime-agent",
    projectBinding: { projectId: PROJECT_ID, resourceId, resourceType: "runtime-agent" }
  };
  const created = await request(`/api/v1/agents?${new URLSearchParams({ projectId: PROJECT_ID, resourceId, resourceType: "runtime-agent" })}`, {
    method: "POST",
    expectedStatus: 201,
    body: {
      ...createScope,
      name: AGENT_NAME,
      agentType: "standard",
      model: MODEL,
      temperature: 0,
      instructions: AGENT_INSTRUCTIONS
    }
  });
  agent = record(created.draft);
}

const agentId = required(agent.agentId, "MiMo Agent id");
const resourceId = required(agent.resourceId, "MiMo Agent resource id");
const scope = {
  projectId: PROJECT_ID,
  resourceId,
  resourceType: "runtime-agent",
  projectBinding: { projectId: PROJECT_ID, resourceId, resourceType: "runtime-agent" }
};
const scopeQuery = new URLSearchParams({ projectId: PROJECT_ID, resourceId, resourceType: "runtime-agent" });
const loaded = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/draft?${scopeQuery}`);
const draft = record(loaded.draft);
const updated = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/draft?${scopeQuery}`, {
  method: "PUT",
  body: {
    ...draft,
    ...scope,
    name: AGENT_NAME,
    description: "使用 MiMo 多模态模型处理家长录音，输出转写稿；原音频、转写和处理清单保存为项目证据。",
    model: MODEL,
    speechModel: audioFilePath ? "" : SPEECH_MODEL,
    temperature: 0,
    instructions: AGENT_INSTRUCTIONS,
    toolNames: [],
    toolBindings: [],
    variables: [],
    objectSetIds: [],
    governance: { citationsRequired: false, approvalRequiredForWrites: true, feedbackEnabled: true }
  }
});
if (record(updated.validation).ok === false) throw new Error(`MiMo Agent validation failed: ${JSON.stringify(updated.validation)}`);

if (prepareOnly) {
  console.log(JSON.stringify({
    ok: true,
    kind: "hk_school_parent_audio_mimo_agent_prepared",
    liveProviderCallAttempted: false,
    agent: { agentId, resourceId, model: MODEL, speechModel: SPEECH_MODEL },
    governance: { syntheticOnly: true, humanReviewRequired: true, crmWriteback: false }
  }, null, 2));
  process.exit(0);
}

let synthesis = null;
let audioBytes;
let audioContentType = "audio/wav";
let audioBlobRef = "";
let audioFileName;
if (audioFilePath) {
  if (extname(audioFilePath).toLowerCase() !== ".wav") throw new Error("--audio-file currently requires a WAV file.");
  audioBytes = await readFile(resolve(audioFilePath));
  audioFileName = basename(audioFilePath);
} else {
  synthesis = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/test-run?${scopeQuery}`, {
    method: "POST",
    body: {
      ...scope,
      input: `请原样回复这段合成测试文本，不要增删：这是学校家长沟通的合成录音测试，测试编号 ${testId}。家长希望学校记录粤语为家庭语言，并提供英语过渡支持。此内容不是真实家长资料。`,
      speech: { modelId: SPEECH_MODEL, responseFormat: "wav" },
      runtimeBudget: { maxModelTurns: 2, maxProviderCalls: 2, maxToolCalls: 0, maxWallClockMs: 90_000 }
    }
  });
  const artifact = records(synthesis.mediaOutputs).find((item) => text(item.kind) === "audio");
  if (text(synthesis.status) !== "completed" || !artifact) throw new Error(`Synthetic audio generation failed: ${JSON.stringify(synthesis)}`);
  audioContentType = required(artifact.contentType, "audio content type");
  audioBlobRef = required(artifact.blobRef, "audio blobRef");
  const mediaPath = `/api/v1/agents/${encodeURIComponent(agentId)}/voice-media?${new URLSearchParams({
    projectId: PROJECT_ID,
    resourceId,
    resourceType: "runtime-agent",
    blobRef: audioBlobRef,
    contentType: audioContentType
  })}`;
  const mediaResponse = await platformSessionRequest(session, mediaPath, { accept: audioContentType });
  if (!mediaResponse.ok) throw new Error(`Audio download returned HTTP ${mediaResponse.status}.`);
  audioBytes = Buffer.from(await mediaResponse.arrayBuffer());
  if (createHash("sha256").update(audioBytes).digest("hex") !== text(artifact.sha256)) {
    throw new Error("Downloaded audio digest does not match the stored media artifact.");
  }
  audioFileName = `synthetic-parent-audio-${testId}.wav`;
}
const audioSha256 = createHash("sha256").update(audioBytes).digest("hex");
const created = await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources`, {
  method: "POST",
  expectedStatus: 201,
  body: {
    name: `Synthetic parent audio evidence ${testId}`,
    resourceType: "upload-files",
    kind: "file",
    status: "active",
    section: "data",
    metadata: {
      source: "hk-school-parent-audio-mimo-e2e",
      synthetic: true,
      humanReviewRequired: true,
      modelId: MODEL,
      ...(synthesis ? { speechModelId: SPEECH_MODEL } : {}),
      testId
    },
    files: [{ fileName: audioFileName, mimeType: audioContentType, contentBase64: audioBytes.toString("base64") }]
  }
});
const evidenceResource = record(created.resource);
const evidenceResourceId = required(evidenceResource.resourceId, "audio evidence resource id");

const transcription = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/test-run?${scopeQuery}`, {
  method: "POST",
  body: {
    ...scope,
    input: "请逐字转写上传的合成家长录音。输出简体中文转写，并明确列出不确定片段；不要推断任何未说出的家长或学生事实。",
    contentParts: [{ type: "input_audio", input_audio: { data: audioBytes.toString("base64"), format: "wav" } }],
    interactionMode: "text",
    runtimeBudget: { maxModelTurns: 2, maxProviderCalls: 2, maxToolCalls: 0, maxWallClockMs: 90_000 }
  }
});
if (text(transcription.status) !== "completed" || !text(transcription.answer)) {
  throw new Error(`MiMo transcription failed: ${JSON.stringify(transcription)}`);
}

const manifest = {
  schemaVersion: "foundry.hk-school-parent-audio-evidence/v1",
  testId,
  synthetic: true,
  humanReviewRequired: true,
  crmWriteback: false,
  projectId: PROJECT_ID,
  resourceId: evidenceResourceId,
  audio: { fileName: audioFileName, sha256: audioSha256, bytes: audioBytes.length, blobRef: audioBlobRef || null },
  synthesis: synthesis ? { agentId, runId: synthesis.runId, modelId: MODEL, speechModelId: SPEECH_MODEL } : null,
  transcription: { agentId, runId: transcription.runId, modelId: MODEL },
  reviewProposal: {
    proposalType: "admissions_communication_review",
    status: "pending_human_review",
    approvalRequired: true,
    writebackEnabled: false,
    proposedChanges: [],
    nextStep: "Verify identity, transcription and extracted facts before creating a CRM/SIS field-change proposal."
  },
  evidenceBoundary: "Synthetic self-test only; not identity proof, a real parent record, a CRM update, or a compliance determination."
};
await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(evidenceResourceId)}/files`, {
  method: "POST",
  body: {
    files: [{
      fileName: `transcript-${testId}.txt`,
      mimeType: "text/plain; charset=utf-8",
      contentBase64: Buffer.from(text(transcription.answer), "utf8").toString("base64")
    }, {
      fileName: `manifest-${testId}.json`,
      mimeType: "application/json",
      contentBase64: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8").toString("base64")
    }]
  }
});

const readback = await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(evidenceResourceId)}/files?limit=20`);
const files = records(readback.files);
if (files.length !== 3) throw new Error(`Expected 3 persisted evidence files, received ${files.length}.`);

console.log(JSON.stringify({
  ok: true,
  kind: "hk_school_parent_audio_mimo_e2e",
  testId,
  agent: { agentId, resourceId, model: MODEL, speechModel: synthesis ? SPEECH_MODEL : null },
  synthesis: synthesis
    ? { runId: synthesis.runId, audioBytes: audioBytes.length, audioSha256 }
    : { skipped: true, source: "provided_audio_file", audioBytes: audioBytes.length, audioSha256 },
  transcription: { runId: transcription.runId, answer: transcription.answer },
  persistence: { evidenceResourceId, fileNames: files.map((item) => text(item.fileName)), fileCount: files.length }
}, null, 2));

async function request(path, options = {}) {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {})
  });
  if (!response.ok || (options.expectedStatus !== undefined && response.status !== options.expectedStatus)) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return record(response.body);
}
function required(value, label) { const result = text(value); if (!result) throw new Error(`${label} is required.`); return result; }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function records(value) { return Array.isArray(value) ? value.map(record).filter((item) => Object.keys(item).length) : []; }
function argumentValue(name) { const index = process.argv.indexOf(name); return index >= 0 ? text(process.argv[index + 1]) : ""; }
