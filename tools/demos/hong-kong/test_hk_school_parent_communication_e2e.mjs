#!/usr/bin/env node
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const projectId = "project-item-5d38fcb6";
const sourceId = `data-connection-${projectId}-source-gmail-personal-owner`;
const apiBase = (process.env.PLATFORM_API_BASE ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const testRecipient = requiredText(process.env.HK_SCHOOL_TEST_RECIPIENT, "HK_SCHOOL_TEST_RECIPIENT");
const keepMessage = process.argv.includes("--keep-message");
const includeAudioAttachment = process.argv.includes("--include-audio-attachment");
const reuseTestId = argumentValue("--reuse-test-id");
const session = await createPlatformAuthenticatedSession(apiBase);
const testId = reuseTestId || randomUUID();
const subject = `Foundry synthetic parent communication ${testId}`;
const audioBytes = includeAudioAttachment ? syntheticAudioCarrierWav() : undefined;
const audioSha256 = audioBytes ? createHash("sha256").update(audioBytes).digest("hex") : undefined;
let messageId = "";
let originalConfiguration;
let syncRun;

try {
  const registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
  const source = array(registry.sources).find((candidate) => text(candidate.id) === sourceId);
  if (!source) throw new Error(`Gmail source ${sourceId} was not found.`);
  const binding = record(array(source.projectBindings).find((candidate) => record(candidate).origin === "configured_source"));
  const resourceId = text(binding.resourceId) || sourceId;
  const resourceType = text(binding.resourceType) || "data-connection-source";
  originalConfiguration = record(binding.configuration);
  const syncId = requiredText(array(source.syncIds).map(text).find(Boolean), "Gmail sync id");

  if (!reuseTestId) {
    const sent = await governedOperation({ resourceId, resourceType }, "sendMessage", "create", {
    operation: "sendMessage",
    to: [testRecipient],
    subject,
    bodyText: [
      "SYNTHETIC TEST DATA - NOT A REAL PARENT RECORD.",
      `Test ID: ${testId}`,
      "Fixture version: hk-school-synthetic-application-v3",
      "Simulated parent name: Annie Chan",
      `Simulated parent email: ${testRecipient} (self-test owner account)`,
      "Simulated family ID: SYN-FAM-1048",
      "Simulated student ID: SYN-STUDENT-8816",
      "Simulated student name: Lucas Chan",
      "Simulated application ID: SYN-OA-APP-1048",
      "Applying for year group: Year 1",
      "Requested entry term: 2027-2028 August",
      "Home language: Cantonese",
      "Additional language: English",
      "Curriculum interest: IB PYP",
      "Application status: submitted",
      "Document completeness: 55 percent; staff verification required.",
      "Declared visa route: dependant visa; unverified and requires human evidence review.",
      "Fee status: current official Fees Certificate check required; no fee amount is stated.",
      "Support request: English language transition support and a campus visit.",
      "Parent communication preference: Email in Traditional Chinese, with an English copy.",
      "Consent status: NOT COLLECTED - DEMO VALUE ONLY.",
      "This message must create reviewable evidence and a CRM update proposal only; it must not automatically change a student record.",
      ...(audioBytes ? [
        "Attachment note: synthetic-parent-recording.wav is a deterministic non-speech audio carrier fixture for testing governed email attachment transport and archive integrity; it is not parent testimony and must not be transcribed as speech."
      ] : [])
    ].join("\n"),
    ...(audioBytes ? {
      attachments: [{
        filename: "synthetic-parent-recording.wav",
        mimeType: "audio/wav",
        contentBase64: audioBytes.toString("base64")
      }]
    } : {})
    });
    messageId = requiredText(sent.recordId, "sent Gmail message id");
  }

  await request(`/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/configuration?projectId=${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: { configuration: { ...originalConfiguration, query: `subject:\"${subject}\"` } }
  });
  const sync = await request(`/api/v1/data-connection/syncs/run?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: { projectId, syncIds: [syncId], dryRun: false, requestedBy: "hk-school-parent-communication-e2e" }
  });
  syncRun = array(sync.runs)[0];
  if (text(syncRun?.status) !== "completed" || Number(syncRun?.rows) < 1) {
    throw new Error(`Gmail evidence sync did not complete: ${JSON.stringify(sync.summary ?? syncRun)}`);
  }
  const mirrorRuns = await request(`/api/v1/data-connection/source-mirror-runs?projectId=${encodeURIComponent(projectId)}&limit=100`);
  let persistedRun = array(mirrorRuns.runs).find((candidate) => text(candidate.runId) === text(syncRun.runId));
  if (!persistedRun || text(persistedRun.status) !== "completed") {
    throw new Error(`Persisted Gmail mirror run ${text(syncRun.runId)} was not found.`);
  }
  if (!messageId) {
    const reusedRows = await request(`/api/v1/data-connection/mirrored-dataset/rows?${new URLSearchParams({
      projectId,
      sourceId,
      targetDatasetId: requiredText(persistedRun.targetDatasetId, "Gmail target dataset id"),
      active: "true",
      limit: "50"
    })}`);
    const reusedRow = array(reusedRows.rows).find((candidate) => text(record(candidate.payload).subject) === subject);
    messageId = requiredText(reusedRow?.sourcePrimaryKey, `reused Gmail message for ${testId}`);
  }
  let archivedAudio;
  if (audioBytes) {
    let latestAttachments = [];
    for (let attempt = 1; attempt <= 6 && !archivedAudio; attempt += 1) {
      const rowsResponse = await request(`/api/v1/data-connection/mirrored-dataset/rows?${new URLSearchParams({
        projectId,
        sourceId,
        sourcePrimaryKey: messageId,
        targetDatasetId: requiredText(persistedRun.targetDatasetId, "Gmail target dataset id"),
        active: "true",
        limit: "10"
      })}`);
      const row = array(rowsResponse.rows).find((candidate) => text(candidate.sourcePrimaryKey) === messageId);
      latestAttachments = jsonArray(record(row?.payload).attachments);
      const attachment = latestAttachments.find((candidate) => text(record(candidate).filename) === "synthetic-parent-recording.wav");
      const attachmentData = text(record(attachment).dataBase64Url);
      if (row && attachment && text(record(attachment).mimeType) === "audio/wav" && record(attachment).downloaded === true && attachmentData) {
        const archivedBytes = Buffer.from(attachmentData, "base64url");
        const archivedSha256 = createHash("sha256").update(archivedBytes).digest("hex");
        if (archivedSha256 !== audioSha256) {
          throw new Error(`Governed audio attachment digest mismatch: expected ${audioSha256}, received ${archivedSha256}.`);
        }
        archivedAudio = {
          filename: "synthetic-parent-recording.wav",
          mimeType: "audio/wav",
          bytes: archivedBytes.length,
          sha256: archivedSha256,
          downloaded: true,
          evidenceRowId: text(row.rowId),
          consistencyAttempts: attempt
        };
        break;
      }
      if (attempt < 6) {
        await delay(attempt * 1_000);
        const retrySync = await request(`/api/v1/data-connection/syncs/run?projectId=${encodeURIComponent(projectId)}`, {
          method: "POST",
          body: { projectId, syncIds: [syncId], dryRun: false, requestedBy: "hk-school-parent-audio-consistency-retry" }
        });
        syncRun = array(retrySync.runs)[0];
        if (text(syncRun?.status) !== "completed") {
          throw new Error(`Gmail evidence consistency retry failed: ${JSON.stringify(retrySync.summary ?? syncRun)}`);
        }
        const retryRuns = await request(`/api/v1/data-connection/source-mirror-runs?projectId=${encodeURIComponent(projectId)}&limit=100`);
        persistedRun = array(retryRuns.runs).find((candidate) => text(candidate.runId) === text(syncRun.runId));
        if (!persistedRun || text(persistedRun.status) !== "completed") {
          throw new Error(`Persisted Gmail retry run ${text(syncRun.runId)} was not found.`);
        }
      }
    }
    if (!archivedAudio) {
      throw new Error(`Governed audio attachment did not stabilize within 6 bounded sync attempts: ${JSON.stringify(latestAttachments)}`);
    }
  }

  console.log(JSON.stringify({
    ok: true,
    kind: "hk_school_parent_communication_e2e",
    projectId,
    sourceId,
    testId,
    subject,
    messageId,
    emailRecipient: "self",
    synthetic: true,
    fixtureVersion: "hk-school-synthetic-application-v3",
    audioAttachment: archivedAudio ?? null,
    gmailMessageRetained: keepMessage,
    reusedExistingMessage: Boolean(reuseTestId),
    persistence: {
      runId: text(syncRun.runId),
      status: text(syncRun.status),
      rows: Number(syncRun.rows),
      resourceId: text(persistedRun.resourceId),
      resourceType: text(persistedRun.resourceType),
      targetDatasetId: text(persistedRun.targetDatasetId),
      targetObjectTypeId: text(persistedRun.targetObjectTypeId)
    }
  }, null, 2));
} finally {
  if (originalConfiguration) {
    await request(`/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/configuration?projectId=${encodeURIComponent(projectId)}`, {
      method: "PATCH",
      body: { configuration: originalConfiguration }
    }).catch((error) => console.error(`Configuration restore failed: ${error.message}`));
  }
  if (messageId && !keepMessage && !reuseTestId) {
    const registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`).catch(() => ({}));
    const source = array(registry.sources).find((candidate) => text(candidate.id) === sourceId);
    const binding = record(array(source?.projectBindings).find((candidate) => record(candidate).origin === "configured_source"));
    await governedOperation({
      resourceId: text(binding.resourceId) || sourceId,
      resourceType: text(binding.resourceType) || "data-connection-source"
    }, "permanentlyDelete", "delete", {
      operation: "permanentlyDelete",
      messageId,
      confirmPermanentDelete: `PERMANENTLY_DELETE:${messageId}`
    }).catch((error) => console.error(`Synthetic Gmail cleanup failed: ${error.message}`));
  }
}

async function governedOperation(binding, operation, action, fields) {
  const planned = await request(`/api/v1/data-connection/writeback?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: {
      sourceTypeId: "gmail-personal",
      objectRef: "gmail:me:messages",
      ...binding,
      action,
      records: [{ recordId: `${testId}:${operation}`, fields }],
      dryRun: true,
      justification: `Synthetic parent-communication acceptance test ${testId}: ${operation}`,
      idempotencyKey: `gmail-parent-e2e:${testId}:${operation}`
    }
  });
  const proposalId = requiredText(planned.proposal?.proposalId, `${operation} proposal id`);
  await request(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/approve?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: { reason: `Approve synthetic self-mail test ${testId}`, changeTicket: `GMAIL-PARENT-E2E-${testId}` }
  });
  const executed = await request(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/execute?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: { reason: `Execute synthetic self-mail test ${testId}` }
  });
  const write = record(array(executed.connector?.writes)[0]);
  if (text(write.status) !== "completed") throw new Error(`${operation} failed: ${JSON.stringify(write.blockers ?? write.detail)}`);
  return write;
}

async function request(path, init = {}) {
  const response = await platformSessionRequestJson(session, path, init);
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path} failed (${response.status}): ${JSON.stringify(response.body)}`);
  return response.body;
}
function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
function requiredText(value, label) { const selected = text(value); if (!selected) throw new Error(`${label} is required.`); return selected; }
function delay(milliseconds) { return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds)); }
function argumentValue(name) { const index = process.argv.indexOf(name); return index >= 0 ? text(process.argv[index + 1]) : ""; }
function jsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; }
  catch { return []; }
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
