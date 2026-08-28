import assert from "node:assert/strict";
import test from "node:test";
import {
  createGmailPersonalConnectorServiceRuntime,
  gmailPersonalConnectorManifest,
  type GmailPersonalConfig
} from "./service.js";

const baseConfig: GmailPersonalConfig = {
  clientId: "client-id",
  clientSecret: "client-secret",
  refreshToken: "refresh-token",
  userId: "me",
  labelIds: ["INBOX"],
  mailScope: "approved_labels",
  includeSpamTrash: false,
  timeoutMs: 1_000,
  previewLimit: 10,
  syncMaxRecords: 100,
  maxBodyChars: 10_000,
  downloadAttachments: false,
  maxAttachmentBytes: 5_000_000,
  maxTotalAttachmentBytes: 10_000_000,
  draftWritebackEnabled: false,
  sendWritebackEnabled: false,
  mailboxMutationEnabled: false,
  permanentDeleteEnabled: false,
  evidencePolicy: {
    policyId: "policy-school-email",
    retentionPolicyId: "retention-90-days",
    collectionAuthority: "account-owner-consent",
    residency: "local-demo"
  }
};

function requestBase() {
  return { connectorId: "platform.gmail-personal", sourceTypeId: "gmail-personal" };
}

function message(id: string, historyId: string, subject: string) {
  return {
    id,
    threadId: `thread-${id}`,
    historyId,
    internalDate: "1786200000000",
    labelIds: ["INBOX"],
    snippet: `Snippet ${id}`,
    payload: {
      mimeType: "multipart/mixed",
      headers: [
        { name: "From", value: "Parent <parent@example.test>" },
        { name: "To", value: "School <school@example.test>" },
        { name: "Subject", value: subject },
        { name: "Message-ID", value: `<${id}@example.test>` },
        { name: "Date", value: "Sat, 8 Aug 2026 10:00:00 +0800" }
      ],
      parts: [
        { mimeType: "text/plain", body: { data: Buffer.from(`Plain ${id}`, "utf8").toString("base64url"), size: 9 } },
        { mimeType: "text/html", body: { data: Buffer.from(`<p>HTML ${id}</p>`, "utf8").toString("base64url"), size: 18 } },
        { mimeType: "application/pdf", filename: "assessment.pdf", body: { attachmentId: `attachment-${id}`, size: 321 } }
      ]
    }
  };
}

function fakeGoogle(writes: Array<{ url: string; body?: unknown }> = []): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    if (url === "https://oauth2.googleapis.com/token") {
      assert.equal(init?.redirect, "error");
      assert.match(String(init?.body), /refresh_token=refresh-token/);
      return json({ access_token: "access-token", expires_in: 3600 });
    }
    assert.equal(init?.headers && new Headers(init.headers).get("authorization"), "Bearer access-token");
    assert.equal(init?.redirect, "error");
    if (url.endsWith("/gmail/v1/users/me/profile")) return json({ emailAddress: "owner@gmail.com", historyId: "100" });
    if (url.includes("/gmail/v1/users/me/messages?") && !url.includes("/history?")) return json({ messages: [{ id: "msg-1", threadId: "thread-msg-1" }] });
    if (url.includes("/gmail/v1/users/me/messages/msg-1?")) return json(message("msg-1", "100", "Admissions question"));
    if (url.includes("/gmail/v1/users/me/messages/msg-2?")) return json(message("msg-2", "105", "Language support"));
    if (url.includes("/gmail/v1/users/me/history?")) {
      assert.match(url, /startHistoryId=100/);
      return json({
        history: [{ id: "105", messagesAdded: [{ message: { id: "msg-2", threadId: "thread-msg-2" } }] }],
        historyId: "105"
      });
    }
    if (url.endsWith("/gmail/v1/users/me/drafts") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as unknown;
      writes.push({ url, body });
      return json({ id: "draft-1", message: { id: "draft-message-1" } });
    }
    if (url.endsWith("/gmail/v1/users/me/messages/send") && init?.method === "POST") {
      writes.push({ url, body: JSON.parse(String(init.body)) });
      return json({ id: "sent-1", threadId: "thread-sent-1" });
    }
    if (url.endsWith("/gmail/v1/users/me/messages/msg-test/modify") && init?.method === "POST") {
      writes.push({ url, body: JSON.parse(String(init.body)) });
      return json({ id: "msg-test", labelIds: ["STARRED"] });
    }
    if (url.endsWith("/gmail/v1/users/me/messages/msg-test/trash") && init?.method === "POST") {
      writes.push({ url });
      return json({ id: "msg-test", labelIds: ["TRASH"] });
    }
    if (url.endsWith("/gmail/v1/users/me/messages/msg-test") && init?.method === "DELETE") {
      writes.push({ url });
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected Google request ${init?.method ?? "GET"} ${url}`);
  };
}

test("Gmail personal manifest exposes incremental ingestion and separately gated governed writeback", () => {
  const manifest = gmailPersonalConnectorManifest();
  assert.equal(manifest.runtime.placement, "connector_service");
  assert.deepEqual(manifest.operations, ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"]);
  assert.match(manifest.governance.writebackPolicy, /permanent deletion/i);
  assert.match(manifest.governance.writebackPolicy, /separate process-owned gates/i);
});

test("Gmail personal runtime creates immutable message evidence and a replayable history checkpoint", async () => {
  const runtime = createGmailPersonalConnectorServiceRuntime({ config: baseConfig, fetch: fakeGoogle(), clock: () => Date.parse("2026-08-09T08:00:00Z") });
  const connection = await runtime.testConnection!({ ...requestBase(), operation: "testConnection" });
  assert.equal(connection.status, "ready");
  assert.equal(connection.healthEvidence?.source.configured, true);
  assert.equal(connection.healthEvidence?.source.status, "ready");
  assert.equal(connection.healthEvidence?.syncs[0]?.syncId, "sync-gmail-messages-me");
  assert.deepEqual(connection.healthEvidence?.syncs[0]?.objectRefs, ["gmail:me:messages"]);

  const preview = await runtime.previewRecords!({ ...requestBase(), operation: "previewRecords", objectRef: "gmail:me:messages", limit: 5 });
  assert.equal(preview.ok, true);
  assert.equal(preview.rowCount, 1);
  const names = preview.fields.map((field) => field.name);
  const row = Object.fromEntries(names.map((name, index) => [name, preview.rows[0]![index]]));
  assert.equal(row.subject, "Admissions question");
  assert.equal(row.textBody, "Plain msg-1");
  assert.match(row.attachments, /assessment\.pdf/);
  assert.match(row.evidenceId, /^communication-evidence-/);
  assert.equal(row.evidenceImmutable, "true");

  const snapshotStream = await runtime.runSyncStream!({ ...requestBase(), operation: "runSync", syncIds: ["sync-gmail-messages-me"], dryRun: false });
  const snapshot = snapshotStream.response;
  assert.equal(snapshot.ok, true);
  const firstRun = snapshot.runs[0]!;
  assert.match(firstRun.checkpointAfter ?? "", /^gmail-history-v1:/);
  assert.equal(firstRun.artifacts?.[0]?.kind, "snapshot_table");
  assert.equal(firstRun.artifacts?.[0]?.rows, undefined);
  const snapshotRows = [];
  for await (const row of snapshotStream.artifacts[0]!.rows) snapshotRows.push(row);
  assert.equal(snapshotRows.length, 1);

  const incrementalStream = await runtime.runSyncStream!({
    ...requestBase(), operation: "runSync", syncIds: ["sync-gmail-messages-me"], dryRun: false,
    checkpointBefore: firstRun.checkpointAfter
  });
  const incremental = incrementalStream.response;
  assert.equal(incremental.ok, true);
  assert.equal(incremental.runs[0]?.artifacts?.[0]?.kind, "change_events");
  assert.equal(incremental.runs[0]?.artifacts?.[0]?.changeOperations, undefined);
  const incrementalRows = [];
  for await (const row of incrementalStream.artifacts[0]!.rows) incrementalRows.push(row);
  assert.deepEqual(incrementalRows.map((row) => row.changeOperation), ["update"]);
  assert.notEqual(incremental.runs[0]?.checkpointAfter, firstRun.checkpointAfter);
});

test("Gmail personal runtime keeps draft creation dry-run and process-gated", async () => {
  const writes: Array<{ url: string; body?: unknown }> = [];
  const runtime = createGmailPersonalConnectorServiceRuntime({ config: baseConfig, fetch: fakeGoogle(writes) });
  const record = { fields: { to: ["parent@example.test"], subject: "Re: Admissions", bodyText: "Draft response only." } };
  const dryRun = await runtime.writeBackRecords!({
    ...requestBase(), operation: "writeBackRecords", objectRef: "gmail:me:messages", action: "create", records: [record], dryRun: true
  });
  assert.equal(dryRun.ok, true);
  assert.equal(writes.length, 0);

  const blocked = await runtime.writeBackRecords!({
    ...requestBase(), operation: "writeBackRecords", objectRef: "gmail:me:messages", action: "create", records: [record], dryRun: false,
    justification: "Approved by admissions officer"
  });
  assert.equal(blocked.ok, false);
  assert.match(blocked.writes[0]?.blockers.join(" ") ?? "", /GMAIL_ENABLE_DRAFT_WRITEBACK/);

  const liveRuntime = createGmailPersonalConnectorServiceRuntime({ config: { ...baseConfig, draftWritebackEnabled: true }, fetch: fakeGoogle(writes) });
  const live = await liveRuntime.writeBackRecords!({
    ...requestBase(), operation: "writeBackRecords", objectRef: "gmail:me:messages", action: "create", records: [record], dryRun: false,
    justification: "Approved by admissions officer"
  });
  assert.equal(live.ok, true);
  assert.equal(writes.length, 1);
  assert.match(JSON.stringify(writes[0]?.body), /raw/);
  assert.doesNotMatch(JSON.stringify(writes[0]?.body), /send/);
});

test("Gmail personal runtime fails closed when a snapshot-only query reaches incremental history sync", async () => {
  const runtime = createGmailPersonalConnectorServiceRuntime({
    config: { ...baseConfig, query: "newer_than:30d" },
    fetch: fakeGoogle()
  });
  const snapshotStream = await runtime.runSyncStream!({
    ...requestBase(), operation: "runSync", syncIds: ["sync-gmail-messages-me"], dryRun: false
  });
  const snapshot = snapshotStream.response;
  const incrementalStream = await runtime.runSyncStream!({
    ...requestBase(), operation: "runSync", syncIds: ["sync-gmail-messages-me"], dryRun: false,
    checkpointBefore: snapshot.runs[0]?.checkpointAfter
  });
  const incremental = incrementalStream.response;
  assert.equal(incremental.ok, false);
  assert.equal(incremental.runs[0]?.artifacts, undefined);
  assert.match(incremental.runs[0]?.blockers.join(" ") ?? "", /cannot preserve an arbitrary Gmail query scope/i);
});

test("Gmail request configuration cannot enable live draft writeback or omit evidence governance", async () => {
  const runtime = createGmailPersonalConnectorServiceRuntime({ config: baseConfig, fetch: fakeGoogle() });
  const response = await runtime.testConnection!({
    ...requestBase(),
    operation: "testConnection",
    config: {
      gmailPersonalRuntime: {
        clientId: "client-id",
        clientSecret: "client-secret",
        refreshToken: "refresh-token",
        userId: "me",
        labelIds: "INBOX",
        draftWritebackEnabled: true
      }
    }
  });
  assert.equal(response.status, "blocked");
  assert.match(response.diagnostics.map((item) => item.message).join(" "), /policyId.*retentionPolicyId.*collectionAuthority.*residency/i);
});

test("Gmail all-mail scope lists spam and trash without a label filter and downloads bounded attachments", async () => {
  const seen: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    seen.push(url);
    if (url === "https://oauth2.googleapis.com/token") return json({ access_token: "access-token", expires_in: 3600 });
    if (url.endsWith("/profile")) return json({ emailAddress: "owner@gmail.com", historyId: "200" });
    if (url.includes("/messages?")) return json({ messages: [{ id: "msg-1" }] });
    if (url.includes("/messages/msg-1?")) return json(message("msg-1", "200", "Attachment"));
    if (url.endsWith("/messages/msg-1/attachments/attachment-msg-1")) return json({ size: 321, data: Buffer.from("pdf fixture").toString("base64url") });
    throw new Error(`Unexpected ${init?.method ?? "GET"} ${url}`);
  };
  const runtime = createGmailPersonalConnectorServiceRuntime({
    config: { ...baseConfig, mailScope: "all_mail", labelIds: [], includeSpamTrash: true, downloadAttachments: true }, fetch: fetchImpl
  });
  const preview = await runtime.previewRecords!({ ...requestBase(), operation: "previewRecords", objectRef: "gmail:me:messages", limit: 1 });
  assert.equal(preview.ok, true);
  const listUrl = seen.find((url) => url.includes("/messages?")) ?? "";
  assert.match(listUrl, /includeSpamTrash=true/);
  assert.doesNotMatch(listUrl, /labelIds=/);
  const attachmentColumn = preview.fields.findIndex((field) => field.name === "attachments");
  assert.match(preview.rows[0]?.[attachmentColumn] ?? "", /dataBase64Url/);
});

test("Gmail live send, mutation and permanent delete require independent gates and exact delete confirmation", async () => {
  const writes: Array<{ url: string; body?: unknown }> = [];
  const fullyGated = { ...baseConfig, sendWritebackEnabled: true, mailboxMutationEnabled: true, permanentDeleteEnabled: true };
  const runtime = createGmailPersonalConnectorServiceRuntime({ config: fullyGated, fetch: fakeGoogle(writes) });
  const audioFixture = Buffer.from("RIFF synthetic governed wav fixture", "utf8");
  const send = await runtime.writeBackRecords!({
    ...requestBase(), operation: "writeBackRecords", objectRef: "gmail:me:messages", action: "create", dryRun: false,
    justification: "Synthetic self-mail test", records: [{ fields: {
      operation: "sendMessage",
      to: ["owner@gmail.com"],
      subject: "Foundry test",
      bodyText: "Synthetic.",
      attachments: [{ filename: "synthetic-parent.wav", mimeType: "audio/wav", contentBase64: audioFixture.toString("base64") }]
    } }]
  });
  assert.equal(send.ok, true);
  const star = await runtime.writeBackRecords!({
    ...requestBase(), operation: "writeBackRecords", objectRef: "gmail:me:messages", action: "update", dryRun: false,
    justification: "Synthetic message test", records: [{ fields: { operation: "star", messageId: "msg-test" } }]
  });
  assert.equal(star.ok, true);
  const blockedDelete = await runtime.writeBackRecords!({
    ...requestBase(), operation: "writeBackRecords", objectRef: "gmail:me:messages", action: "delete", dryRun: false,
    justification: "Synthetic message cleanup", records: [{ fields: { operation: "permanentlyDelete", messageId: "msg-test" } }]
  });
  assert.equal(blockedDelete.ok, false);
  assert.match(blockedDelete.writes[0]?.blockers.join(" ") ?? "", /PERMANENTLY_DELETE:msg-test/);
  const deleted = await runtime.writeBackRecords!({
    ...requestBase(), operation: "writeBackRecords", objectRef: "gmail:me:messages", action: "delete", dryRun: false,
    justification: "Synthetic message cleanup", records: [{ fields: { operation: "permanentlyDelete", messageId: "msg-test", confirmPermanentDelete: "PERMANENTLY_DELETE:msg-test" } }]
  });
  assert.equal(deleted.ok, true);
  assert.equal(writes.some((write) => write.url.endsWith("/messages/send")), true);
  const sendRequest = writes.find((write) => write.url.endsWith("/messages/send"));
  const raw = String((sendRequest?.body as { raw?: string } | undefined)?.raw ?? "");
  const decodedMime = Buffer.from(raw, "base64url").toString("utf8");
  assert.match(decodedMime, /Content-Type: multipart\/mixed/u);
  assert.match(decodedMime, /Content-Type: audio\/wav; name="synthetic-parent\.wav"/u);
  assert.match(decodedMime, new RegExp(audioFixture.toString("base64"), "u"));
  assert.equal(writes.some((write) => write.url.endsWith("/modify")), true);
  assert.equal(writes.some((write) => write.url.endsWith("/msg-test")), true);
});

test("Gmail compose rejects unsafe or unbounded attachment input before any write", async () => {
  const writes: Array<{ url: string; body?: unknown }> = [];
  const runtime = createGmailPersonalConnectorServiceRuntime({
    config: { ...baseConfig, sendWritebackEnabled: true },
    fetch: fakeGoogle(writes)
  });
  const result = await runtime.writeBackRecords!({
    ...requestBase(), operation: "writeBackRecords", objectRef: "gmail:me:messages", action: "create", dryRun: true,
    records: [{ fields: {
      operation: "sendMessage",
      to: ["owner@gmail.com"],
      subject: "Unsafe attachment",
      bodyText: "Synthetic.",
      attachments: [{ filename: "../recording.wav", mimeType: "audio/wav", contentBase64: "not-base64" }]
    } }]
  });
  assert.equal(result.ok, false);
  assert.match(result.writes[0]?.blockers.join(" ") ?? "", /safe bounded filename.*contentBase64 is invalid/u);
  assert.equal(writes.length, 0);
});

test("Gmail ingestion archives bounded inline attachment bytes without a second attachment request", async () => {
  const wav = Buffer.from("RIFF-inline-audio-fixture", "utf8");
  const seen: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    seen.push(url);
    if (url === "https://oauth2.googleapis.com/token") return json({ access_token: "access-token", expires_in: 3600 });
    if (url.endsWith("/profile")) return json({ emailAddress: "owner@gmail.com", historyId: "901" });
    if (url.includes("/messages?")) return json({ messages: [{ id: "inline-audio-message" }] });
    if (url.includes("/messages/inline-audio-message?")) return json({
      id: "inline-audio-message",
      threadId: "inline-audio-thread",
      historyId: "901",
      internalDate: "1786204800000",
      labelIds: ["INBOX"],
      payload: {
        mimeType: "multipart/mixed",
        headers: [{ name: "Subject", value: "Inline parent recording" }],
        parts: [{
          mimeType: "text/plain",
          body: { data: Buffer.from("Synthetic fixture", "utf8").toString("base64url"), size: 17 }
        }, {
          filename: "parent-recording.wav",
          mimeType: "audio/wav",
          body: { data: wav.toString("base64url"), size: wav.length }
        }]
      }
    });
    throw new Error(`Unexpected Google request ${url}`);
  };
  const runtime = createGmailPersonalConnectorServiceRuntime({
    config: { ...baseConfig, downloadAttachments: true },
    fetch: fetchImpl
  });
  const preview = await runtime.previewRecords!({
    ...requestBase(), operation: "previewRecords", objectRef: "gmail:me:messages", limit: 1
  });
  const attachmentColumn = preview.fields.findIndex((field) => field.name === "attachments");
  const attachments = JSON.parse(preview.rows[0]?.[attachmentColumn] ?? "[]") as Array<Record<string, unknown>>;
  assert.equal(attachments.length, 1);
  assert.equal(attachments[0]?.downloaded, true);
  assert.equal(attachments[0]?.dataBase64Url, wav.toString("base64url"));
  assert.equal("inlineDataBase64Url" in (attachments[0] ?? {}), false);
  assert.equal(seen.some((url) => url.includes("/attachments/")), false);
});

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}
