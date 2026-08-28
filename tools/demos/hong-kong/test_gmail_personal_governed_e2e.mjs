#!/usr/bin/env node
import { randomUUID } from "node:crypto";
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
const session = await createPlatformAuthenticatedSession(apiBase);
const registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
const source = array(registry.sources).find((candidate) => text(candidate.id) === sourceId);
if (!source) throw new Error(`Gmail source ${sourceId} was not found.`);
const binding = record(array(source.projectBindings).find((candidate) => record(candidate).origin === "configured_source"));
const resourceId = text(binding.resourceId) || sourceId;
const resourceType = text(binding.resourceType) || "data-connection-source";
const testId = randomUUID();
const subject = `Foundry governed Gmail E2E ${testId}`;
const common = {
  sourceTypeId: "gmail-personal",
  objectRef: "gmail:me:messages",
  resourceId,
  resourceType
};
const results = [];

const sent = await governedOperation("sendMessage", "create", {
  operation: "sendMessage",
  to: [testRecipient],
  subject,
  bodyText: `Synthetic Foundry Gmail acceptance message. Test ID: ${testId}. Safe to delete.`
});
const messageId = requiredText(sent.recordId, "sent Gmail message id");
results.push(sent);
results.push(await governedOperation("star", "update", { operation: "star", messageId }));
results.push(await governedOperation("markUnread", "update", { operation: "markUnread", messageId }));
results.push(await governedOperation("markRead", "update", { operation: "markRead", messageId }));
results.push(await governedOperation("trash", "delete", { operation: "trash", messageId }));
results.push(await governedOperation("untrash", "update", { operation: "untrash", messageId }));
results.push(await governedOperation("permanentlyDelete", "delete", {
  operation: "permanentlyDelete",
  messageId,
  confirmPermanentDelete: `PERMANENTLY_DELETE:${messageId}`
}));

console.log(JSON.stringify({
  ok: results.every((result) => result.status === "completed"),
  kind: "gmail_personal_governed_e2e",
  projectId,
  sourceId,
  testId,
  syntheticRecipient: "self",
  messageId,
  operations: results.map(({ operation, proposalId, status, dryRunStatus, executionOperationId }) => ({
    operation, proposalId, dryRunStatus, status, executionOperationId
  })),
  syntheticMessagePermanentlyDeleted: true
}, null, 2));

async function governedOperation(operation, action, fields) {
  const planned = await request(`/api/v1/data-connection/writeback?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: {
      ...common,
      action,
      records: [{ recordId: `${testId}:${operation}`, fields }],
      dryRun: true,
      justification: `Synthetic self-mail acceptance test ${testId}: ${operation}`,
      idempotencyKey: `gmail-e2e:${testId}:${operation}`
    }
  });
  const proposalId = requiredText(planned.proposal?.proposalId, `${operation} proposal id`);
  if (text(planned.connector?.writes?.[0]?.status) !== "completed") throw new Error(`${operation} dry-run failed: ${JSON.stringify(planned.connector?.writes?.[0]?.blockers)}`);
  const approved = await request(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/approve?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: { reason: `Approved synthetic self-mail acceptance test ${testId}`, changeTicket: `GMAIL-E2E-${testId}` }
  });
  if (text(approved.proposal?.status) !== "approved") throw new Error(`${operation} proposal was not approved.`);
  const executed = await request(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/execute?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: { reason: `Execute synthetic self-mail acceptance test ${testId}` }
  });
  const write = record(array(executed.connector?.writes)[0]);
  if (text(write.status) !== "completed") throw new Error(`${operation} execution failed: ${JSON.stringify({
    proposalStatus: text(executed.proposal?.status),
    summary: executed.summary,
    connectorOk: executed.connector?.ok,
    connectorDiagnostics: executed.connector?.diagnostics,
    writeStatus: text(write.status),
    blockers: write.blockers,
    detail: text(write.detail)
  })}`);
  return {
    operation,
    proposalId,
    dryRunStatus: text(planned.proposal?.status),
    status: text(write.status),
    recordId: text(write.recordId),
    executionOperationId: text(executed.operation?.operationId)
  };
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
