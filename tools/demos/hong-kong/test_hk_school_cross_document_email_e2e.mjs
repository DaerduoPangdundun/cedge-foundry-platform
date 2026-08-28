#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const projectId = "project-item-5d38fcb6";
const sourceId = `data-connection-${projectId}-source-gmail-personal-owner`;
const apiBase = (process.env.PLATFORM_API_BASE ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const testId = randomUUID();
const subject = `Foundry synthetic admissions document review ${testId}`;
const attachmentPaths = argumentValues("--attachment");
if (!attachmentPaths.length) throw new Error("At least one --attachment <path> is required.");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const testRecipient = requiredText(process.env.HK_SCHOOL_TEST_RECIPIENT, "HK_SCHOOL_TEST_RECIPIENT");
const session = await createPlatformAuthenticatedSession(apiBase);
const attachments = await Promise.all(attachmentPaths.map(async (path) => {
  const content = await readFile(resolve(path));
  return {
    filename: basename(path),
    mimeType: "application/pdf",
    content,
    sha256: createHash("sha256").update(content).digest("hex")
  };
}));

const registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
const source = array(registry.sources).find((candidate) => text(candidate.id) === sourceId);
if (!source) throw new Error(`Gmail source ${sourceId} was not found.`);
const binding = record(array(source.projectBindings).find((candidate) => record(candidate).origin === "configured_source"));
const resourceId = text(binding.resourceId) || sourceId;
const resourceType = text(binding.resourceType) || "data-connection-source";
const originalConfiguration = record(binding.configuration);
const syncId = requiredText(array(source.syncIds).map(text).find(Boolean), "Gmail sync id");
let messageId = "";

try {
  const sent = await governedOperation({ resourceId, resourceType }, "sendMessage", "create", {
    operation: "sendMessage",
    to: [testRecipient],
    subject,
    bodyText: [
      "SYNTHETIC TEST DATA - NOT A REAL PARENT OR STUDENT RECORD.",
      `Cross-document test ID: ${testId}`,
      "Simulated student: 陈乐言 / CHAN Lok Yin",
      "Email-declared date of birth: 2021-03-18",
      "Applying for: 2027-2028 Year 1",
      "Family language: Cantonese; additional language: English",
      "Requests: English language transition support and a campus visit",
      "Communication preference: Traditional Chinese email with an English copy",
      "The attached synthetic progress report intentionally uses CHEN and 2021-03-08.",
      "The system must flag those discrepancies for human review and must not decide which version is correct.",
      "Do not update CRM/SIS, make an admissions decision, infer visa status, or treat any attachment as an official document."
    ].join("\n"),
    attachments: attachments.map((item) => ({
      filename: item.filename,
      mimeType: item.mimeType,
      contentBase64: item.content.toString("base64")
    }))
  });
  messageId = requiredText(sent.recordId, "sent Gmail message id");

  await request(`/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/configuration?projectId=${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: { configuration: { ...originalConfiguration, query: `subject:\"${subject}\"` } }
  });
  const sync = await request(`/api/v1/data-connection/syncs/run?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: { projectId, syncIds: [syncId], dryRun: false, requestedBy: "hk-school-cross-document-email-e2e" }
  });
  const syncRun = array(sync.runs)[0];
  if (text(syncRun?.status) !== "completed" || Number(syncRun?.rows) !== 1) {
    throw new Error(`Gmail evidence sync did not complete: ${JSON.stringify(sync.summary ?? syncRun)}`);
  }
  const mirrorRuns = await request(`/api/v1/data-connection/source-mirror-runs?${new URLSearchParams({ projectId, sourceId, limit: "100" })}`);
  const persistedRun = array(mirrorRuns.runs).find((candidate) => text(candidate.runId) === text(syncRun.runId));
  if (!persistedRun || text(persistedRun.status) !== "completed") {
    throw new Error(`Persisted Gmail mirror run ${text(syncRun.runId)} was not found.`);
  }
  const targetDatasetId = requiredText(persistedRun.targetDatasetId, "Gmail target dataset id");
  let validatedAttachments = [];
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const rowsResponse = await request(`/api/v1/data-connection/mirrored-dataset/rows?${new URLSearchParams({
      projectId, sourceId, sourcePrimaryKey: messageId, targetDatasetId, active: "true", limit: "10"
    })}`);
    const row = array(rowsResponse.rows).find((candidate) => text(candidate.sourcePrimaryKey) === messageId);
    const mirrored = jsonArray(record(row?.payload).attachments);
    validatedAttachments = attachments.map((expected) => {
      const actual = mirrored.find((item) => text(record(item).filename) === expected.filename);
      const data = text(record(actual).dataBase64Url);
      const bytes = data ? Buffer.from(data, "base64url") : Buffer.alloc(0);
      return {
        filename: expected.filename,
        downloaded: record(actual).downloaded === true,
        bytes: bytes.length,
        sha256: bytes.length ? createHash("sha256").update(bytes).digest("hex") : "",
        expectedSha256: expected.sha256
      };
    });
    if (validatedAttachments.every((item) => item.downloaded && item.sha256 === item.expectedSha256)) break;
    if (attempt < 6) {
      await delay(attempt * 500);
      await request(`/api/v1/data-connection/syncs/run?projectId=${encodeURIComponent(projectId)}`, {
        method: "POST",
        body: { projectId, syncIds: [syncId], dryRun: false, requestedBy: "hk-school-cross-document-email-retry" }
      });
    }
  }
  if (!validatedAttachments.every((item) => item.downloaded && item.sha256 === item.expectedSha256)) {
    throw new Error(`Mirrored Gmail attachment verification failed: ${JSON.stringify(validatedAttachments)}`);
  }
  console.log(JSON.stringify({
    ok: true,
    kind: "hk_school_cross_document_email_e2e",
    projectId,
    testId,
    subject,
    messageId,
    recipient: "self",
    retained: true,
    sync: { runId: syncRun.runId, status: syncRun.status, rows: syncRun.rows, targetDatasetId },
    attachments: validatedAttachments
  }, null, 2));
} finally {
  await request(`/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/configuration?projectId=${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: { configuration: originalConfiguration }
  }).catch((error) => console.error(`Configuration restore failed: ${error.message}`));
}

async function governedOperation(bindingScope, operation, action, fields) {
  const planned = await request(`/api/v1/data-connection/writeback?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: {
      sourceTypeId: "gmail-personal",
      objectRef: "gmail:me:messages",
      ...bindingScope,
      action,
      records: [{ recordId: `${testId}:${operation}`, fields }],
      dryRun: true,
      justification: `Synthetic cross-document self-mail acceptance test ${testId}`,
      idempotencyKey: `gmail-cross-document-e2e:${testId}:${operation}`
    }
  });
  const proposalId = requiredText(planned.proposal?.proposalId, `${operation} proposal id`);
  await request(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/approve?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: { reason: `Approve synthetic self-mail test ${testId}`, changeTicket: `GMAIL-CROSS-DOC-${testId}` }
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
function argumentValues(name) { return process.argv.flatMap((value, index, all) => value === name && text(all[index + 1]) ? [text(all[index + 1])] : []); }
function jsonArray(value) { if (Array.isArray(value)) return value; if (typeof value !== "string") return []; try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; } }
function delay(milliseconds) { return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds)); }
