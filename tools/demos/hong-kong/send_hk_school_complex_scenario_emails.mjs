#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const projectId = "project-item-5d38fcb6";
const sourceId = `data-connection-${projectId}-source-gmail-personal-owner`;
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const assetRoot = resolve(process.cwd(), "apps/foundry-web/public/assets/demo-datasets/hk-school-operations");
const artifactRoot = resolve(process.cwd(), "docs/demos/hong-kong-school/artifacts");
const pdfRoot = resolve(artifactRoot, "pdf");
const manifestPath = resolve(artifactRoot, "hk-school-complex-email-manifest.json");
const apply = process.argv.includes("--apply");
const force = process.argv.includes("--force");
const cases = JSON.parse(await readFile(resolve(assetRoot, "complex-admissions-cases.json"), "utf8"));

if (!apply) {
  console.log(JSON.stringify({
    ok: true,
    kind: "hk_school_complex_email_suite_plan",
    mode: "plan",
    recipient: "self",
    retained: true,
    cases: cases.map((item) => ({ caseId: item.caseId, subject: item.emailSubject, attachments: item.attachments }))
  }, null, 2));
  process.exit(0);
}

if (!force) {
  const existing = await readOptionalJson(manifestPath, null);
  if (existing && array(existing.messages).length) {
    throw new Error(`Complex email manifest already exists at ${manifestPath}. Use --force only when another retained Gmail test batch is intended.`);
  }
}

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const testRecipient = requiredText(process.env.HK_SCHOOL_TEST_RECIPIENT, "HK_SCHOOL_TEST_RECIPIENT");
const session = await createPlatformAuthenticatedSession(apiBase);
const registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
const source = array(registry.sources).find((candidate) => text(candidate.id) === sourceId);
if (!source) throw new Error(`Gmail source ${sourceId} was not found.`);
const binding = record(array(source.projectBindings).find((candidate) => record(candidate).origin === "configured_source"));
const resourceId = text(binding.resourceId) || sourceId;
const resourceType = text(binding.resourceType) || "data-connection-source";
const originalConfiguration = record(binding.configuration);
const syncId = requiredText(array(source.syncIds).map(text).find(Boolean), "Gmail sync id");
const batchId = randomUUID();
const messages = [];

try {
  for (const scenario of cases) {
    const attachments = await Promise.all(array(scenario.attachments).map(async (fileName) => {
      const content = await readFile(resolve(pdfRoot, text(fileName)));
      return {
        filename: basename(text(fileName)),
        mimeType: "application/pdf",
        content,
        sha256: createHash("sha256").update(content).digest("hex")
      };
    }));
    const sent = await governedSend({ resourceId, resourceType }, scenario, attachments, batchId);
    messages.push({
      caseId: requiredText(scenario.caseId, "caseId"),
      subject: requiredText(scenario.emailSubject, "emailSubject"),
      messageId: requiredText(sent.recordId, `${scenario.caseId} message id`),
      threadId: "",
      sentAt: new Date().toISOString(),
      attachments: attachments.map((item) => ({ fileName: item.filename, expectedSha256: item.sha256 }))
    });
  }

  await request(`/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/configuration?projectId=${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: { configuration: { ...originalConfiguration, query: "subject:\"SYNTHETIC HK-CX\"" } }
  });
  const sync = await request(`/api/v1/data-connection/syncs/run?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: { projectId, syncIds: [syncId], dryRun: false, requestedBy: `hk-school-complex-email-suite:${batchId}` }
  });
  const syncRun = array(sync.runs)[0];
  if (text(syncRun?.status) !== "completed" || Number(syncRun?.rows) < cases.length) {
    throw new Error(`Complex Gmail evidence sync did not return every scenario: ${JSON.stringify(sync.summary ?? syncRun)}`);
  }
  const mirrorRuns = await request(`/api/v1/data-connection/source-mirror-runs?${new URLSearchParams({ projectId, sourceId, limit: "100" })}`);
  const persistedRun = array(mirrorRuns.runs).find((candidate) => text(candidate.runId) === text(syncRun.runId));
  const targetDatasetId = requiredText(persistedRun?.targetDatasetId, "Gmail target dataset id");

  for (const message of messages) {
    const rowsResponse = await request(`/api/v1/data-connection/mirrored-dataset/rows?${new URLSearchParams({
      projectId, sourceId, sourcePrimaryKey: message.messageId, targetDatasetId, active: "true", limit: "10"
    })}`);
    const row = array(rowsResponse.rows).find((candidate) => text(candidate.sourcePrimaryKey) === message.messageId);
    const payload = record(row?.payload);
    if (!row) throw new Error(`Mirrored Gmail row ${message.messageId} was not found.`);
    const mirroredAttachments = jsonArray(payload.attachments);
    message.threadId = text(payload.threadId);
    message.attachments = message.attachments.map((expected) => {
      const actual = mirroredAttachments.find((candidate) => text(record(candidate).filename) === expected.fileName);
      const data = text(record(actual).dataBase64Url);
      const bytes = data ? Buffer.from(data, "base64url") : Buffer.alloc(0);
      const sha256 = bytes.length ? createHash("sha256").update(bytes).digest("hex") : "";
      if (record(actual).downloaded !== true || sha256 !== expected.expectedSha256) {
        throw new Error(`Attachment verification failed for ${message.caseId}/${expected.fileName}.`);
      }
      return { ...expected, downloaded: true, bytes: bytes.length, sha256 };
    });
  }

  const manifest = {
    ok: true,
    kind: "hk_school_complex_email_manifest",
    batchId,
    projectId,
    recipient: "self",
    retained: true,
    sync: { runId: syncRun.runId, rows: syncRun.rows, targetDatasetId },
    messages
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(manifest, null, 2));
} finally {
  await request(`/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/configuration?projectId=${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: { configuration: originalConfiguration }
  }).catch((error) => console.error(`Configuration restore failed: ${error.message}`));
}

async function governedSend(bindingScope, scenario, attachments, batchId) {
  const planned = await request(`/api/v1/data-connection/writeback?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: {
      sourceTypeId: "gmail-personal",
      objectRef: "gmail:me:messages",
      ...bindingScope,
      action: "create",
      records: [{
        recordId: `${batchId}:${scenario.caseId}`,
        fields: {
          operation: "sendMessage",
          to: [testRecipient],
          subject: scenario.emailSubject,
          bodyText: scenario.emailBody,
          attachments: attachments.map((item) => ({ filename: item.filename, mimeType: item.mimeType, contentBase64: item.content.toString("base64") }))
        }
      }],
      dryRun: true,
      justification: `Synthetic complex school-case self-mail test ${scenario.caseId}`,
      idempotencyKey: `gmail-hk-complex:${batchId}:${scenario.caseId}`
    }
  });
  const proposalId = requiredText(planned.proposal?.proposalId, `${scenario.caseId} proposal id`);
  await request(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/approve?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: { reason: `Approve retained synthetic self-mail ${scenario.caseId}`, changeTicket: `HK-DEMO-${scenario.caseId}-${batchId}` }
  });
  const executed = await request(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/execute?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: { reason: `Execute retained synthetic self-mail ${scenario.caseId}` }
  });
  const write = record(array(executed.connector?.writes)[0]);
  if (text(write.status) !== "completed") throw new Error(`${scenario.caseId} send failed: ${JSON.stringify(write.blockers ?? write.detail)}`);
  return write;
}
async function request(path, init = {}) {
  const response = await platformSessionRequestJson(session, path, init);
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path} failed (${response.status}): ${JSON.stringify(response.body)}`);
  return response.body;
}
async function readOptionalJson(path, fallback) { try { return JSON.parse(await readFile(path, "utf8")); } catch (error) { if (error?.code === "ENOENT") return fallback; throw error; } }
function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
function requiredText(value, label) { const selected = text(value); if (!selected) throw new Error(`${label} is required.`); return selected; }
function jsonArray(value) { if (Array.isArray(value)) return value; if (typeof value !== "string") return []; try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; } }
