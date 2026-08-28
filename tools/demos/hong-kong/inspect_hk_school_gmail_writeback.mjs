#!/usr/bin/env node
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const projectId = "project-item-5d38fcb6";
const apiBase = (process.env.PLATFORM_API_BASE ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const testId = process.argv.find((value, index, all) => all[index - 1] === "--test-id")?.trim() ?? "";
await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
let connectorPreview = null;
if (testId) {
  const sourceId = `data-connection-${projectId}-source-gmail-personal-owner`;
  const registryResponse = await platformSessionRequestJson(session, `/api/v1/data-connection?${new URLSearchParams({ projectId })}`);
  if (!registryResponse.ok) throw new Error(`Data Connection registry query failed (${registryResponse.status}).`);
  const source = (Array.isArray(registryResponse.body.sources) ? registryResponse.body.sources : [])
    .find((candidate) => candidate?.id === sourceId);
  const binding = (Array.isArray(source?.projectBindings) ? source.projectBindings : [])
    .find((candidate) => candidate?.origin === "configured_source");
  const originalConfiguration = binding?.configuration ?? {};
  try {
    const configured = await platformSessionRequestJson(
      session,
      `/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/configuration?${new URLSearchParams({ projectId })}`,
      { method: "PATCH", body: { configuration: { ...originalConfiguration, query: `subject:\"Foundry synthetic parent communication ${testId}\"` } } }
    );
    if (!configured.ok) throw new Error(`Temporary Gmail inspection query failed (${configured.status}).`);
    const previewResponse = await platformSessionRequestJson(
      session,
      `/api/v1/data-connection/connector-objects/${encodeURIComponent("gmail:me:messages")}/preview?${new URLSearchParams({
        projectId,
        sourceTypeId: "gmail-personal",
        fields: "id,subject,attachments",
        limit: "10"
      })}`
    );
    connectorPreview = previewResponse.ok ? {
      fields: previewResponse.body.fields,
      rows: (Array.isArray(previewResponse.body.rows) ? previewResponse.body.rows : []).map((row) =>
        (Array.isArray(row) ? row : []).map((value) => typeof value === "string"
          ? value.replace(/"dataBase64Url":"[^"]+"/gu, '"dataBase64Url":"[binary omitted]"')
          : value)
      )
    } : { error: previewResponse.body?.error ?? `HTTP ${previewResponse.status}` };
  } finally {
    await platformSessionRequestJson(
      session,
      `/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/configuration?${new URLSearchParams({ projectId })}`,
      { method: "PATCH", body: { configuration: originalConfiguration } }
    );
  }
}
let mirroredMessages = [];
if (testId) {
  const sourceId = `data-connection-${projectId}-source-gmail-personal-owner`;
  const runsResponse = await platformSessionRequestJson(
    session,
    `/api/v1/data-connection/source-mirror-runs?${new URLSearchParams({ projectId, sourceId, limit: "100" })}`
  );
  const targetDatasetId = (Array.isArray(runsResponse.body?.runs) ? runsResponse.body.runs : [])
    .find((run) => run?.status === "completed")?.targetDatasetId;
  if (targetDatasetId) {
    const rowsResponse = await platformSessionRequestJson(
      session,
      `/api/v1/data-connection/mirrored-dataset/rows?${new URLSearchParams({ projectId, sourceId, targetDatasetId, active: "true", limit: "100" })}`
    );
    mirroredMessages = (Array.isArray(rowsResponse.body?.rows) ? rowsResponse.body.rows : [])
      .filter((row) => row?.payload?.subject === `Foundry synthetic parent communication ${testId}`)
      .map((row) => ({
        sourcePrimaryKey: row.sourcePrimaryKey,
        rowId: row.rowId,
        labelIds: row.payload?.labelIds,
        attachments: jsonArray(row.payload?.attachments).map((attachment) => ({
          filename: attachment?.filename,
          mimeType: attachment?.mimeType,
          attachmentId: attachment?.attachmentId,
          size: attachment?.size,
          downloaded: attachment?.downloaded,
          downloadBlocker: attachment?.downloadBlocker,
          dataBase64UrlCharacters: typeof attachment?.dataBase64Url === "string" ? attachment.dataBase64Url.length : 0
        }))
      }));
  }
}
const response = await platformSessionRequestJson(
  session,
  `/api/v1/data-connection/writeback/proposals?${new URLSearchParams({ projectId, limit: "100" })}`
);
if (!response.ok) throw new Error(`Proposal query failed (${response.status}).`);
const proposals = (Array.isArray(response.body.proposals) ? response.body.proposals : [])
  .filter((proposal) => proposal?.sourceTypeId === "gmail-personal")
  .filter((proposal) => !testId || JSON.stringify(proposal.records ?? []).includes(testId))
  .map((proposal) => ({
    proposalId: proposal.proposalId,
    status: proposal.status,
    createdAt: proposal.createdAt,
    executedAt: proposal.executedAt,
    records: (Array.isArray(proposal.records) ? proposal.records : []).map((record) => ({
      recordId: record.recordId,
      fieldNames: Object.keys(record.fields ?? {}),
      attachmentCount: Array.isArray(record.fields?.attachments) ? record.fields.attachments.length : 0,
      attachments: (Array.isArray(record.fields?.attachments) ? record.fields.attachments : []).map((attachment) => ({
        filename: attachment?.filename,
        mimeType: attachment?.mimeType,
        contentBase64Characters: typeof attachment?.contentBase64 === "string" ? attachment.contentBase64.length : 0
      }))
    })),
    execution: proposal.execution
      ? {
          ok: proposal.execution.connector?.ok,
          writes: (Array.isArray(proposal.execution.connector?.writes) ? proposal.execution.connector.writes : []).map((write) => ({
            status: write.status,
            recordId: write.recordId,
            externalRecordId: write.externalRecordId
          }))
        }
      : null
  }));
console.log(JSON.stringify({ ok: true, kind: "hk_school_gmail_writeback_inspection", testId, connectorPreview, mirroredMessages, proposals }, null, 2));

function jsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; }
  catch { return []; }
}
