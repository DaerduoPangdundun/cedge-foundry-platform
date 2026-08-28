import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { validateConnectorRuntimeContract } from "../../connector_runtime.js";
import {
  createSchoolKnowledgeConnectorServiceRuntime,
  schoolKnowledgeConfigFromEnv,
  type SchoolKnowledgeConfig
} from "./service.js";

const html = `<!doctype html><html><head><style>.hidden{display:none}</style><script>ignore()</script></head><body>
<h1>Admissions Policy</h1><p>Applications must be reviewed by authorised admissions staff.</p>
<h2>Parent communication</h2><p>Sensitive replies require human approval and an audit record.</p>
</body></html>`;

const config: SchoolKnowledgeConfig = {
  documents: [{
    id: "admissions-policy",
    title: "Admissions Policy",
    url: "https://school.example.test/policies/admissions.html",
    authority: "School Board",
    version: "2026.1",
    effectiveDate: "2026-08-01",
    reviewDate: "2027-08-01",
    audience: "Admissions staff",
    sensitivity: "internal",
    status: "approved",
    citationLabel: "Admissions Policy v2026.1",
    extractionKind: "html",
    expectedSha256: createHash("sha256").update(html).digest("hex"),
    sendCredential: false
  }],
  authHeader: "Authorization",
  authPrefix: "Bearer",
  timeoutMs: 1_000,
  maxSourceBytes: 1_000_000,
  maxTextBytes: 100_000,
  chunkChars: 500
};

function requestBase() {
  return { connectorId: "platform.school-knowledge", sourceTypeId: "school-knowledge-documents" };
}

function mockFetch(calls: Array<{ url: string; init?: RequestInit }>): typeof fetch {
  return (async (input: URL | RequestInfo, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  }) as typeof fetch;
}

test("school knowledge runtime implements a read-only governed connector contract", () => {
  const runtime = createSchoolKnowledgeConnectorServiceRuntime({ config, fetch: mockFetch([]) });
  assert.deepEqual(validateConnectorRuntimeContract(runtime), {
    ok: true,
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
    gaps: []
  });
  assert.equal(runtime.manifest.operations.includes("writeBackRecords"), false);
  assert.match(runtime.manifest.governance.networkPolicy, /Exact administrator-approved HTTPS/);
});

test("school knowledge connector creates citation-ready versioned chunks", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const runtime = createSchoolKnowledgeConnectorServiceRuntime({ config, fetch: mockFetch(calls) });
  const discovery = await runtime.discoverSources!({ ...requestBase(), operation: "discoverSources" });
  assert.deepEqual(discovery.sources.map((source) => source.objectRef), ["document:admissions-policy"]);

  const preview = await runtime.previewRecords!({
    ...requestBase(),
    operation: "previewRecords",
    objectRef: "document:admissions-policy",
    fieldNames: ["citationLabel", "content", "sourceContentType"],
    limit: 10
  });
  assert.equal(preview.ok, true);
  assert.equal(preview.masked, false);
  assert.match(preview.rows.flat().join(" "), /Admissions Policy v2026\.1 §1/);
  assert.match(preview.rows.flat().join(" "), /human approval/);
  assert.doesNotMatch(preview.rows.flat().join(" "), /ignore\(\)/);

  const streamed = await runtime.runSyncStream!({
    ...requestBase(),
    operation: "runSync",
    syncIds: [],
    objectRefs: ["document:admissions-policy"],
    projectId: "project-hk-school",
    dryRun: false
  });
  const sync = streamed.response;
  assert.equal(sync.ok, true);
  const artifact = sync.runs[0]?.artifacts?.[0];
  assert.equal(artifact?.kind, "snapshot_table");
  assert.equal(artifact?.metadata?.version, "2026.1");
  assert.equal(artifact?.metadata?.sourceUri, "https://school.example.test/policies/admissions.html");
  assert.deepEqual(sync.runs[0]?.security?.markings, ["school-knowledge", "internal", "citation-ready"]);
  assert.equal(calls.every((call) => call.init?.redirect === "error"), true);
  assert.equal(calls.every((call) => !new Headers(call.init?.headers).has("authorization")), true);
  const evidenceClassIndex = artifact?.fields?.findIndex((field) => field.name === "evidenceClass") ?? -1;
  assert.equal(artifact?.rows, undefined);
  const rows = [];
  for await (const row of streamed.artifacts[0]!.rows) rows.push(row);
  assert.equal(rows[0]?.row?.[evidenceClassIndex], "approved_document");
  assert.equal(streamed.artifacts[0]!.completionMetadata?.().sourceChecksumSha256, createHash("sha256").update(html).digest("hex"));
});

test("school knowledge connector keeps review-pending public sources out of the approved evidence class", async () => {
  const runtime = createSchoolKnowledgeConnectorServiceRuntime({
    config: { ...config, documents: [{ ...config.documents[0]!, status: "candidate_for_school_review" }] },
    fetch: mockFetch([])
  });
  const streamed = await runtime.runSyncStream!({
    ...requestBase(), operation: "runSync", syncIds: [], objectRefs: ["document:admissions-policy"], dryRun: false
  });
  const sync = streamed.response;
  const artifact = sync.runs[0]?.artifacts?.[0];
  const evidenceClassIndex = artifact?.fields?.findIndex((field) => field.name === "evidenceClass") ?? -1;
  const rows = [];
  for await (const row of streamed.artifacts[0]!.rows) rows.push(row);
  assert.equal(rows[0]?.row?.[evidenceClassIndex], "candidate_document");
});

test("school knowledge connector extracts EDB main content without navigation and footer noise", async () => {
  const edbHtml = `<html><body><nav>Navigation-only text</nav><span id="skiptarget" title="maincontent">Main content start</span><div><h1>Child Protection</h1><p>School staff must follow the governed reporting procedure.</p></div><!-- End of Content --><footer>Footer-only text</footer></body></html>`;
  const { expectedSha256: _expectedSha256, ...documentWithoutChecksum } = config.documents[0]!;
  const runtime = createSchoolKnowledgeConnectorServiceRuntime({
    config: { ...config, documents: [documentWithoutChecksum] },
    fetch: (async () => new Response(edbHtml, { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch
  });
  const streamed = await runtime.runSyncStream!({
    ...requestBase(), operation: "runSync", syncIds: [], objectRefs: ["document:admissions-policy"], dryRun: false
  });
  const sync = streamed.response;
  const artifact = sync.runs[0]?.artifacts?.[0];
  const contentIndex = artifact?.fields?.findIndex((field) => field.name === "content") ?? -1;
  const rows = [];
  for await (const row of streamed.artifacts[0]!.rows) rows.push(row);
  const content = String(rows[0]?.row?.[contentIndex] ?? "");
  assert.match(content, /Child Protection/);
  assert.doesNotMatch(content, /Navigation-only|Footer-only/);
});

test("school knowledge connector blocks checksum drift and credential origin leakage", async () => {
  const checksumRuntime = createSchoolKnowledgeConnectorServiceRuntime({
    config: { ...config, documents: [{ ...config.documents[0]!, expectedSha256: "0".repeat(64) }] },
    fetch: mockFetch([])
  });
  const checksum = await checksumRuntime.runSyncStream!({ ...requestBase(), operation: "runSync", syncIds: [], objectRefs: ["document:admissions-policy"] });
  await assert.rejects(async () => {
    for await (const _row of checksum.artifacts[0]!.rows) {
      // A checksum mismatch must abort the producer before atomic publication.
    }
  }, /checksum mismatch/);
  assert.throws(() => checksum.artifacts[0]!.completionMetadata?.(), /evidence is incomplete/);

  const credentialRuntime = createSchoolKnowledgeConnectorServiceRuntime({
    config: {
      ...config,
      authToken: "secret",
      credentialOrigin: "https://private.school.example.test",
      documents: [{ ...config.documents[0]!, sendCredential: true }]
    },
    fetch: mockFetch([])
  });
  const credential = (await credentialRuntime.runSyncStream!({ ...requestBase(), operation: "runSync", syncIds: [], objectRefs: ["document:admissions-policy"] })).response;
  assert.equal(credential.ok, false);
  assert.match(credential.runs[0]?.blockers[0] ?? "", /cannot be sent outside/);
});

test("school knowledge connector does not fetch or collect a large document before row consumption", async () => {
  let fetches = 0;
  let pulls = 0;
  const encoder = new TextEncoder();
  const paragraph = `<p>${"bounded knowledge ".repeat(300)}</p>`;
  const pieces = ["<html><body>", ...Array.from({ length: 1_000 }, () => paragraph), "</body></html>"];
  const runtime = createSchoolKnowledgeConnectorServiceRuntime({
    config: {
      ...config,
      maxSourceBytes: 16 * 1024 * 1024,
      maxTextBytes: 16 * 1024 * 1024,
      documents: [{ ...config.documents[0]!, expectedSha256: undefined }]
    },
    fetch: (async () => {
      fetches += 1;
      let index = 0;
      return new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls += 1;
          const piece = pieces[index++];
          if (piece === undefined) controller.close();
          else controller.enqueue(encoder.encode(piece));
        }
      }), { status: 200, headers: { "content-type": "text/html" } });
    }) as typeof fetch
  });
  const streamed = await runtime.runSyncStream!({
    ...requestBase(), operation: "runSync", syncIds: [], objectRefs: ["document:admissions-policy"], dryRun: false
  });
  assert.equal(fetches, 0);
  assert.equal(pulls, 0);
  let rows = 0;
  let maxContentChars = 0;
  const contentIndex = streamed.response.runs[0]!.artifacts![0]!.fields!.findIndex((field) => field.name === "content");
  for await (const row of streamed.artifacts[0]!.rows) {
    rows += 1;
    maxContentChars = Math.max(maxContentChars, row.row?.[contentIndex]?.length ?? 0);
  }
  assert.equal(fetches, 1);
  assert.ok(pulls > 1_000);
  assert.ok(rows > 1_000);
  assert.ok(maxContentChars <= config.chunkChars);
  assert.match(streamed.artifacts[0]!.completionMetadata?.().sourceChecksumSha256 ?? "", /^[a-f0-9]{64}$/u);
});

test("school knowledge document configuration requires HTTPS and explicit PDF extraction", () => {
  const base = {
    id: "fees",
    title: "Fee schedule",
    authority: "School Finance",
    version: "2026",
    effectiveDate: "2026-08-01",
    sensitivity: "public",
    status: "approved",
    citationLabel: "Fees 2026"
  };
  assert.throws(() => schoolKnowledgeConfigFromEnv({
    SCHOOL_KNOWLEDGE_DOCUMENTS_JSON: JSON.stringify([{ ...base, url: "http://school.example.test/fees", extractionKind: "html" }])
  }), /must use HTTPS/);
  assert.throws(() => schoolKnowledgeConfigFromEnv({
    SCHOOL_KNOWLEDGE_DOCUMENTS_JSON: JSON.stringify([{ ...base, url: "https://school.example.test/fees.pdf", extractionKind: "pdf_with_text" }])
  }), /requires textUrl/);
});

test("school knowledge request runtimes isolate document manifests and origin-bound credentials", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const runtime = createSchoolKnowledgeConnectorServiceRuntime({
    config: { ...config, documents: [] },
    fetch: mockFetch(calls)
  });
  const scopedConfig = (school: string, token: string) => ({
    schoolKnowledgeRuntime: {
      documentsJson: JSON.stringify([{
        id: `policy-${school}`,
        title: `Policy ${school}`,
        url: `https://${school}.example.test/policy.html`,
        authority: "School Board",
        version: "2026.1",
        effectiveDate: "2026-08-01",
        sensitivity: "internal",
        status: "approved",
        citationLabel: `Policy ${school} v2026.1`,
        extractionKind: "html",
        sendCredential: true
      }]),
      authToken: token,
      credentialOrigin: `https://${school}.example.test`,
      authHeader: "Authorization",
      authPrefix: "Bearer"
    }
  });
  const first = await runtime.previewRecords!({
    ...requestBase(), operation: "previewRecords", sourceId: "source-school-a",
    objectRef: "document:policy-school-a", config: scopedConfig("school-a", "token-a")
  });
  const second = await runtime.previewRecords!({
    ...requestBase(), operation: "previewRecords", sourceId: "source-school-b",
    objectRef: "document:policy-school-b", config: scopedConfig("school-b", "token-b")
  });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.deepEqual(calls.map((call) => call.url), [
    "https://school-a.example.test/policy.html",
    "https://school-b.example.test/policy.html"
  ]);
  assert.deepEqual(calls.map((call) => new Headers(call.init?.headers).get("authorization")), [
    "Bearer token-a",
    "Bearer token-b"
  ]);
  const plans = await runtime.planSync!({
    ...requestBase(), operation: "planSync", sourceId: "source-school-b",
    objectRefs: ["document:policy-school-b"], config: scopedConfig("school-b", "token-b")
  });
  assert.equal(plans.plans[0]?.sourceId, "source-school-b");
});
