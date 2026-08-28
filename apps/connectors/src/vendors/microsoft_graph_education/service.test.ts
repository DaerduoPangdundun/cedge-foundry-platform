import assert from "node:assert/strict";
import test from "node:test";
import { validateConnectorRuntimeContract } from "../../connector_runtime.js";
import {
  createMicrosoftGraphEducationConnectorServiceRuntime,
  microsoftGraphEducationConfigFromEnv,
  type MicrosoftGraphEducationConfig
} from "./service.js";

const config: MicrosoftGraphEducationConfig = {
  tenantId: "tenant-1",
  clientId: "client-1",
  clientSecret: "secret-1",
  graphApiRoot: "/v1.0",
  mailboxUserIds: ["admissions@school.example"],
  mailFolderId: "inbox",
  meetings: [{ organizerUserId: "admissions@school.example", meetingId: "meeting-1", label: "Family interview" }],
  timeoutMs: 1_000,
  previewLimit: 10,
  syncMaxRecords: 100,
  transcriptContentMaxChars: 1_000,
  evidencePolicy: {
    policyId: "school-communications-v1",
    retentionPolicyId: "school-records-24m",
    collectionAuthority: "configured-school-purpose",
    residency: "configured-region"
  }
};

function requestBase() {
  return { connectorId: "platform.microsoft-graph-education", sourceTypeId: "microsoft-graph-education" };
}

function mockFetch(calls: Array<{ url: string; init?: RequestInit }>): typeof fetch {
  return (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.startsWith("https://login.microsoftonline.com/")) {
      return json({ access_token: "graph-token", expires_in: 3600 });
    }
    if (url.includes("/messages?")) {
      return json({ value: [{
        id: "message-1",
        internetMessageId: "<message-1@school.example>",
        conversationId: "conversation-1",
        subject: "Language support",
        from: { emailAddress: { address: "parent@example.test" } },
        receivedDateTime: "2026-08-08T09:00:00Z",
        bodyPreview: "Please discuss support",
        body: { contentType: "text", content: "Please discuss support before transition." }
      }] });
    }
    if (url.endsWith("/content")) {
      return new Response("WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nParent: Please discuss support.", { status: 200, headers: { "content-type": "text/vtt" } });
    }
    if (url.includes("/transcripts?")) {
      return json({ value: [{ id: "transcript-1", createdDateTime: "2026-08-08T10:00:00Z", transcriptContentUrl: "https://graph.microsoft.com/content" }] });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
}

test("Microsoft Graph education runtime implements a read-only connector service contract", () => {
  const runtime = createMicrosoftGraphEducationConnectorServiceRuntime({ config, fetch: mockFetch([]), clock: () => 1_000 });
  assert.deepEqual(validateConnectorRuntimeContract(runtime), {
    ok: true,
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
    gaps: []
  });
  assert.equal(runtime.manifest.runtime.placement, "connector_service");
  assert.equal(runtime.manifest.operations.includes("writeBackRecords"), false);
});

test("Microsoft Graph runtime ingests governed mail and transcript evidence", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const runtime = createMicrosoftGraphEducationConnectorServiceRuntime({ config, fetch: mockFetch(calls), clock: () => 1_000 });

  const discovered = await runtime.discoverSources!({ ...requestBase(), operation: "discoverSources" });
  assert.deepEqual(discovered.sources.map((source) => source.objectRef), [
    "mailbox:admissions@school.example",
    "meeting-transcripts:0"
  ]);

  const mail = await runtime.previewRecords!({
    ...requestBase(), operation: "previewRecords", objectRef: "mailbox:admissions@school.example", limit: 5
  });
  assert.equal(mail.ok, true);
  assert.equal(mail.rowCount, 1);
  assert.equal(mail.masked, true);
  const mailFields = mail.fields.map((field) => field.name);
  const mailEvidenceId = mail.rows[0]?.[mailFields.indexOf("evidenceId")];
  const mailDigest = mail.rows[0]?.[mailFields.indexOf("evidenceContentSha256")];
  assert.match(mailEvidenceId ?? "", /^communication-evidence-[a-f0-9]{32}$/);
  assert.match(mailDigest ?? "", /^[a-f0-9]{64}$/);
  assert.equal(mail.rows[0]?.[mailFields.indexOf("evidenceImmutable")], "true");

  const transcript = await runtime.previewRecords!({
    ...requestBase(), operation: "previewRecords", objectRef: "meeting-transcripts:0", limit: 5
  });
  assert.equal(transcript.ok, true);
  assert.equal(transcript.rows[0]?.some((value) => value.includes("Parent: Please discuss support.")), true);

  const streamed = await runtime.runSyncStream!({
    ...requestBase(),
    operation: "runSync",
    syncIds: ["sync-microsoft-graph-mail-admissions-school.example"],
    objectRefs: ["mailbox:admissions@school.example"],
    dryRun: true,
    projectId: "project-hk-school"
  });
  const sync = streamed.response;
  assert.equal(sync.ok, true);
  assert.deepEqual(sync.runs[0]?.security?.markings, ["personal-data", "student-data", "parent-data", "communications"]);
  assert.equal(sync.runs[0]?.artifacts?.[0]?.kind, "snapshot_table");
  assert.equal(sync.runs[0]?.artifacts?.[0]?.metadata?.evidencePolicyId, "school-communications-v1");
  assert.equal(sync.runs[0]?.artifacts?.[0]?.metadata?.evidenceIntegrity, "sha256");
  assert.equal(sync.runs[0]?.artifacts?.[0]?.rows, undefined);
  const rows = [];
  for await (const row of streamed.artifacts[0]!.rows) rows.push(row);
  assert.equal(rows.length, 1);
  // Each dispatched operation gets an isolated client and short-lived token cache;
  // credentials and access tokens are not retained across project requests.
  assert.equal(calls.filter((call) => call.url.startsWith("https://login.microsoftonline.com/")).length, 3);
  assert.equal(calls.filter((call) => call.url.startsWith("https://graph.microsoft.com/")).every((call) => call.init?.redirect === "error"), true);
});

test("Microsoft Graph configuration rejects arbitrary API origins", () => {
  assert.throws(() => microsoftGraphEducationConfigFromEnv({
    MICROSOFT_GRAPH_TENANT_ID: "tenant",
    MICROSOFT_GRAPH_CLIENT_ID: "client",
    MICROSOFT_GRAPH_CLIENT_SECRET: "secret",
    MICROSOFT_GRAPH_API_ROOT: "https://attacker.example/v1.0",
    MICROSOFT_GRAPH_MAILBOX_USER_IDS: "admissions@example.test"
  }), /must be relative/);
});

test("Microsoft Graph evidence ingestion fails closed without configured governance", async () => {
  const runtime = createMicrosoftGraphEducationConnectorServiceRuntime({
    config: { ...config, evidencePolicy: { policyId: "", retentionPolicyId: "", collectionAuthority: "", residency: "" } },
    fetch: mockFetch([]),
    clock: () => 1_000
  });
  const plan = await runtime.planSync!({
    ...requestBase(), operation: "planSync", objectRefs: ["mailbox:admissions@school.example"]
  });
  assert.equal(plan.ok, false);
  assert.equal(plan.plans[0]?.blockers.some((blocker) => blocker.includes("policyId")), true);
  const streamed = await runtime.runSyncStream!({
    ...requestBase(), operation: "runSync", syncIds: [], objectRefs: ["mailbox:admissions@school.example"], dryRun: true
  });
  const sync = streamed.response;
  assert.equal(sync.ok, false);
  assert.equal(sync.runs[0]?.status, "blocked");
});

test("Microsoft Graph keeps its deadline active while consuming a stalled response body", async () => {
  let aborted = false;
  const fetchImpl: typeof fetch = async (input, init) => {
    if (String(input).startsWith("https://login.microsoftonline.com/")) {
      return json({ access_token: "graph-token", expires_in: 3600 });
    }
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          controller.error(new DOMException("aborted", "AbortError"));
        }, { once: true });
      }
    }));
  };
  const runtime = createMicrosoftGraphEducationConnectorServiceRuntime({
    config: { ...config, timeoutMs: 5 },
    fetch: fetchImpl,
    clock: () => 1_000
  });

  const preview = await runtime.previewRecords!({
    ...requestBase(),
    operation: "previewRecords",
    objectRef: "mailbox:admissions@school.example",
    limit: 1
  });

  assert.equal(aborted, true);
  assert.equal(preview.ok, false);
  assert.equal(preview.diagnostics[0]?.code, "microsoft_graph.preview_failed");
  assert.match(preview.diagnostics[0]?.message ?? "", /abort/i);
});

test("Microsoft Graph request runtimes isolate tenant, mailbox, credential, evidence policy, and source identity", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const runtime = createMicrosoftGraphEducationConnectorServiceRuntime({
    config: { ...config, tenantId: undefined, clientId: undefined, clientSecret: undefined, mailboxUserIds: [], meetings: [] },
    fetch: mockFetch(calls),
    clock: () => 1_000
  });
  const scopedConfig = (tenantId: string, mailbox: string, secret: string, policyId: string) => ({
    microsoftGraphEducationRuntime: {
      tenantId,
      clientId: `client-${tenantId}`,
      clientSecret: secret,
      graphApiRoot: "/v1.0",
      mailboxUserIds: mailbox,
      mailFolderId: "inbox",
      evidencePolicyId: policyId,
      evidenceRetentionPolicyId: "school-records-24m",
      evidenceCollectionAuthority: "school-approved-purpose",
      evidenceResidency: "hong-kong"
    }
  });
  const first = await runtime.previewRecords!({
    ...requestBase(), operation: "previewRecords", sourceId: "source-school-a",
    objectRef: "mailbox:admissions-a@school.test",
    config: scopedConfig("tenant-a", "admissions-a@school.test", "secret-a", "policy-a")
  });
  const second = await runtime.previewRecords!({
    ...requestBase(), operation: "previewRecords", sourceId: "source-school-b",
    objectRef: "mailbox:admissions-b@school.test",
    config: scopedConfig("tenant-b", "admissions-b@school.test", "secret-b", "policy-b")
  });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  const tokenCalls = calls.filter((call) => call.url.startsWith("https://login.microsoftonline.com/"));
  assert.deepEqual(tokenCalls.map((call) => call.url), [
    "https://login.microsoftonline.com/tenant-a/oauth2/v2.0/token",
    "https://login.microsoftonline.com/tenant-b/oauth2/v2.0/token"
  ]);
  assert.match(String(tokenCalls[0]?.init?.body), /client_secret=secret-a/u);
  assert.match(String(tokenCalls[1]?.init?.body), /client_secret=secret-b/u);
  const plans = await runtime.planSync!({
    ...requestBase(), operation: "planSync", sourceId: "source-school-b",
    objectRefs: ["mailbox:admissions-b@school.test"],
    config: scopedConfig("tenant-b", "admissions-b@school.test", "secret-b", "policy-b")
  });
  assert.equal(plans.plans[0]?.sourceId, "source-school-b");
});
