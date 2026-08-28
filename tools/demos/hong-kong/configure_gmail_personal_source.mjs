#!/usr/bin/env node
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const args = new Map(process.argv.slice(2).flatMap((value, index, all) => value.startsWith("--")
  ? [[value, all[index + 1]?.startsWith("--") ? "" : all[index + 1] ?? ""]]
  : []));
const apply = process.argv.includes("--apply");
const createIfMissing = process.argv.includes("--create-if-missing");
const skipTest = process.argv.includes("--skip-test");
const projectId = args.get("--project-id")?.trim() || "project-item-5d38fcb6";
const sourceId = args.get("--source-id")?.trim() || `data-connection-${projectId}-source-gmail-personal-owner`;
const apiBase = (process.env.PLATFORM_API_BASE ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
let registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
let source = array(registry.sources).find((candidate) => text(candidate.id) === sourceId);
if (!source && !createIfMissing) {
  throw new Error(`Configured Gmail source ${sourceId} was not found. Re-run with --create-if-missing and the required deployment parameters.`);
}
const current = source
  ? record(array(source.projectBindings).find((binding) => record(binding).origin === "configured_source")?.configuration)
  : {};
const configuration = {
  ...current,
  clientId: current.clientId || value("--client-id", "GMAIL_OAUTH_CLIENT_ID"),
  userId: current.userId || "me",
  mailScope: "all_mail",
  // Kept for compatibility with older API runtimes; ignored by the connector in all_mail mode.
  labelIds: current.labelIds || "INBOX",
  includeSpamTrash: "true",
  downloadAttachments: "true",
  timeoutMs: "30000",
  maxAttachmentBytes: current.maxAttachmentBytes || "5000000",
  maxTotalAttachmentBytes: current.maxTotalAttachmentBytes || "10000000",
  evidencePolicyId: current.evidencePolicyId || value("--evidence-policy-id", "HK_SCHOOL_GMAIL_EVIDENCE_POLICY_ID"),
  evidenceRetentionPolicyId: current.evidenceRetentionPolicyId || value("--evidence-retention-policy-id", "HK_SCHOOL_GMAIL_RETENTION_POLICY_ID"),
  evidenceCollectionAuthority: current.evidenceCollectionAuthority || value("--evidence-collection-authority", "HK_SCHOOL_GMAIL_COLLECTION_AUTHORITY"),
  evidenceResidency: current.evidenceResidency || value("--evidence-residency", "HK_SCHOOL_GMAIL_EVIDENCE_RESIDENCY")
};

if (!apply) {
  console.log(JSON.stringify({ ok: true, kind: "gmail_personal_source_configuration_plan", apply, createIfMissing, projectId, sourceId, configuration }, null, 2));
  process.exit(0);
}

for (const [key, label] of [
  ["clientId", "Google OAuth client ID"],
  ["evidencePolicyId", "evidence policy ID"],
  ["evidenceRetentionPolicyId", "evidence retention policy ID"],
  ["evidenceCollectionAuthority", "evidence collection authority"],
  ["evidenceResidency", "evidence residency"]
]) {
  if (!text(configuration[key])) throw new Error(`${label} is required to configure the Gmail source.`);
}

if (!source) {
  await request(`/api/v1/data-connection/sources?projectId=${encodeURIComponent(projectId)}`, {
    method: "POST",
    body: {
      sourceId: "source-gmail-personal-owner",
      sourceTypeId: "gmail-personal",
      name: "Personal Gmail communications",
      description: "Account-owner-authorized Gmail communication evidence for the Hong Kong school operations demo.",
      locationPath: "gmail://me/all-mail",
      connectionMode: "direct",
      egressPolicyId: "policy-google-gmail-oauth-https",
      credentialMode: "oauth2RefreshToken",
      configuration
    }
  });
  registry = await request(`/api/v1/data-connection?projectId=${encodeURIComponent(projectId)}`);
  source = array(registry.sources).find((candidate) => text(candidate.id) === sourceId);
  if (!source) throw new Error(`Configured Gmail source ${sourceId} was not projected after creation.`);
} else {
  await request(`/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/configuration?projectId=${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: { configuration }
  });
}
const test = skipTest ? null : await request(`/api/v1/data-connection/operations?projectId=${encodeURIComponent(projectId)}`, {
  method: "POST",
  body: { operationType: "test_source", targetId: sourceId }
});
if (test && text(test.operation?.status) !== "completed") throw new Error(`Gmail connection test failed: ${JSON.stringify(test.operation)}`);
console.log(JSON.stringify({
  ok: true,
  kind: "gmail_personal_source_configured",
  projectId,
  sourceId,
  mailScope: configuration.mailScope,
  includeSpamTrash: configuration.includeSpamTrash,
  downloadAttachments: configuration.downloadAttachments,
  connectionTest: test
    ? { operationId: text(test.operation?.operationId), status: text(test.operation?.status), detail: text(test.operation?.detail) }
    : { status: "skipped", detail: "OAuth credential authorization is still required." }
}, null, 2));

async function request(path, init = {}) {
  const response = await platformSessionRequestJson(session, path, init);
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path} failed (${response.status}): ${JSON.stringify(response.body)}`);
  return response.body;
}
function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
function value(argument, environmentVariable) { return text(args.get(argument)) || text(process.env[environmentVariable]); }
