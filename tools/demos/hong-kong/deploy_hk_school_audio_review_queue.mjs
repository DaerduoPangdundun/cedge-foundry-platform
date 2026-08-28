#!/usr/bin/env node

import { createHash } from "node:crypto";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const PROJECT_ID = "project-item-5d38fcb6";
const QUEUE_RESOURCE_ID = `${PROJECT_ID}-dataset-agent-audio-review-queue`;
const QUEUE_SOURCE = "agent-studio-audio-review-queue";
const EVIDENCE_TEST_ID = "HK-AUDIO-REVIEW-SEED-001";
const apply = process.argv.includes("--apply");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
let resources = await listAllResources();
let queue = resources.find((item) => text(item.resourceId) === QUEUE_RESOURCE_ID || text(record(item.metadata).source) === QUEUE_SOURCE);
let evidence = resources.find((item) => text(record(item.metadata).testId) === EVIDENCE_TEST_ID);

const plan = {
  ok: true,
  kind: "hk_school_audio_review_queue_deployment",
  mode: apply ? "apply" : "plan",
  projectId: PROJECT_ID,
  queueResourceId: text(queue?.resourceId) || QUEUE_RESOURCE_ID,
  existingQueue: Boolean(queue),
  existingSyntheticEvidence: Boolean(evidence),
  proposedStatus: "pending_human_review",
  approvalRequired: true,
  writebackEnabled: false,
  evidenceBoundary: "The seeded WAV is a deterministic non-speech carrier. It is not parent testimony and must not be presented as a real transcription."
};
if (!apply) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

if (!evidence) {
  const audio = syntheticAudioCarrierWav();
  const audioSha256 = createHash("sha256").update(audio).digest("hex");
  const created = await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources`, {
    method: "POST",
    expectedStatus: 201,
    body: {
      name: "Synthetic parent audio review evidence",
      resourceType: "upload-files",
      kind: "file",
      icon: "music",
      status: "active",
      section: "data",
      tags: ["hong-kong-school", "synthetic", "audio-evidence", "human-review"],
      metadata: {
        source: "hk-school-audio-review-queue-seed",
        testId: EVIDENCE_TEST_ID,
        synthetic: true,
        humanReviewRequired: true,
        containsSensitiveEducationData: false,
        evidenceBoundary: "Deterministic non-speech carrier; not parent testimony."
      },
      files: [{
        fileName: "synthetic-non-speech-audio-carrier.wav",
        mimeType: "audio/wav",
        contentBase64: audio.toString("base64")
      }, {
        fileName: "synthetic-transcript-boundary.txt",
        mimeType: "text/plain; charset=utf-8",
        contentBase64: Buffer.from("SYNTHETIC NON-SPEECH AUDIO CARRIER. No spoken parent or student facts are present. Do not infer a transcription.\n", "utf8").toString("base64")
      }, {
        fileName: "synthetic-evidence-manifest.json",
        mimeType: "application/json",
        contentBase64: Buffer.from(`${JSON.stringify({
          schemaVersion: "foundry.hk-school-audio-review-seed/v1",
          testId: EVIDENCE_TEST_ID,
          synthetic: true,
          audioSha256,
          status: "pending_human_review",
          approvalRequired: true,
          writebackEnabled: false,
          evidenceBoundary: "Deterministic non-speech carrier; not parent testimony, identity proof, a CRM update, or a compliance determination."
        }, null, 2)}\n`, "utf8").toString("base64")
      }]
    }
  });
  evidence = record(created.resource);
}

if (!queue) {
  const created = await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources`, {
    method: "POST",
    expectedStatus: 201,
    body: {
      resourceId: QUEUE_RESOURCE_ID,
      name: "Agent audio human-review queue",
      resourceType: "dataset",
      kind: "file",
      icon: "confirm",
      status: "active",
      section: "files",
      tags: ["hong-kong-school", "agent-studio", "audio-evidence", "human-review", "governed"],
      metadata: {
        source: QUEUE_SOURCE,
        schemaVersion: "foundry.agent-audio-review-queue/v1",
        appendOnly: true,
        approvalRequired: true,
        writebackEnabled: false,
        containsSensitiveEducationData: true
      }
    }
  });
  queue = record(created.resource);
}

const queueResourceId = required(queue.resourceId, "queue resource id");
const evidenceResourceId = required(evidence.resourceId, "evidence resource id");
const seedFileName = "audio-review-HK-AUDIO-REVIEW-SEED-001.csv";
let queueFiles = records((await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(queueResourceId)}/files?limit=500`)).files);
if (!queueFiles.some((item) => text(item.fileName) === seedFileName)) {
  const csv = reviewQueueCsv({
    proposalId: "audio-review-HK-AUDIO-REVIEW-SEED-001",
    projectId: PROJECT_ID,
    agentId: "synthetic-seed-no-model-run",
    agentRunId: "not-executed",
    sourceEvidenceResourceId: evidenceResourceId,
    sourceFileName: "synthetic-non-speech-audio-carrier.wav",
    runKind: "synthetic_non_speech_carrier",
    runStatus: "not_transcribed",
    transcriptionAvailable: false,
    transcriptText: "SYNTHETIC NON-SPEECH AUDIO CARRIER. No spoken parent or student facts are present.",
    status: "pending_human_review",
    approvalRequired: true,
    writebackEnabled: false,
    createdAt: "2026-08-10T00:00:00.000Z",
    dataClass: "synthetic",
    synthetic: true,
    evidenceBoundary: "Deterministic non-speech carrier; not parent testimony, identity proof, a CRM update, or a compliance determination."
  });
  await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(queueResourceId)}/files`, {
    method: "POST",
    expectedStatus: 201,
    body: { files: [{ fileName: seedFileName, mimeType: "text/csv; charset=utf-8", contentBase64: Buffer.from(csv, "utf8").toString("base64") }] }
  });
  queueFiles = records((await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(queueResourceId)}/files?limit=500`)).files);
}

const evidenceFiles = records((await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(evidenceResourceId)}/files?limit=20`)).files);
if (evidenceFiles.length !== 3) throw new Error(`Synthetic evidence should contain 3 files, received ${evidenceFiles.length}.`);
if (!queueFiles.some((item) => text(item.fileName) === seedFileName)) throw new Error("Audio review queue seed row was not persisted.");

console.log(JSON.stringify({
  ...plan,
  mode: "apply",
  queue: { resourceId: queueResourceId, fileCount: queueFiles.length, seedFileName },
  syntheticEvidence: { resourceId: evidenceResourceId, fileCount: evidenceFiles.length, fileNames: evidenceFiles.map((item) => text(item.fileName)) }
}, null, 2));

async function listAllResources() {
  const output = [];
  let cursor = "";
  const seen = new Set();
  for (let page = 0; page < 100; page += 1) {
    const query = new URLSearchParams({ limit: "500" });
    if (cursor) query.set("cursor", cursor);
    const response = await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources?${query}`);
    output.push(...records(response.resources));
    const next = text(response.nextCursor);
    if (!next) return output;
    if (seen.has(next)) throw new Error("Project resource cursor did not advance.");
    seen.add(next);
    cursor = next;
  }
  throw new Error("Project resource inventory exceeded the deployment budget.");
}

async function request(path, options = {}) {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {})
  });
  const expectedStatus = options.expectedStatus ?? 200;
  if (!response.ok || response.status !== expectedStatus) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return record(response.body);
}

function reviewQueueCsv(row) {
  const columns = Object.keys(row);
  return `${columns.map(csvCell).join(",")}\r\n${columns.map((column) => csvCell(row[column])).join(",")}\r\n`;
}
function csvCell(value) {
  const rendered = value === undefined || value === null ? "" : String(value);
  return /[",\r\n]/u.test(rendered) ? `"${rendered.replaceAll('"', '""')}"` : rendered;
}
function syntheticAudioCarrierWav() {
  const sampleRate = 8_000;
  const sampleCount = 4_000;
  const dataBytes = sampleCount * 2;
  const output = Buffer.alloc(44 + dataBytes);
  output.write("RIFF", 0, "ascii");
  output.writeUInt32LE(36 + dataBytes, 4);
  output.write("WAVEfmt ", 8, "ascii");
  output.writeUInt32LE(16, 16);
  output.writeUInt16LE(1, 20);
  output.writeUInt16LE(1, 22);
  output.writeUInt32LE(sampleRate, 24);
  output.writeUInt32LE(sampleRate * 2, 28);
  output.writeUInt16LE(2, 32);
  output.writeUInt16LE(16, 34);
  output.write("data", 36, "ascii");
  output.writeUInt32LE(dataBytes, 40);
  for (let index = 0; index < sampleCount; index += 1) {
    const envelope = Math.min(1, index / 160, (sampleCount - index) / 160);
    const sample = Math.round(Math.sin(2 * Math.PI * 440 * index / sampleRate) * 4_000 * envelope);
    output.writeInt16LE(sample, 44 + index * 2);
  }
  return output;
}
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function records(value) { return Array.isArray(value) ? value.map(record) : []; }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
function required(value, label) { const result = text(value); if (!result) throw new Error(`${label} is required.`); return result; }
