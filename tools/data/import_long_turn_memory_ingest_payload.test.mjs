import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  importLongTurnMemoryPayload,
  buildMarkdownSummary,
  parseArgs,
  parseContactSheetPath,
  parseDocumentSecondRange,
  payloadDocumentSummaries,
  payloadSummary,
  sanitizeIngestPayload,
  selectIngestPayloadDocuments,
  scopeQuery
} from "./import_long_turn_memory_ingest_payload.mjs";

test("parseArgs defaults to a dry-run queued job import", () => {
  const options = parseArgs([]);
  assert.equal(options.execute, false);
  assert.equal(options.checkApi, false);
  assert.equal(options.mode, "job");
  assert.equal(options.projectId, "demo-manufacturing-ops");
  assert.equal(options.indexId, "platform_long_turn_memory");
});
test("parseArgs supports explicit API preflight and evidence output", () => {
  const options = parseArgs([
    "--check-api",
    "--evidence-out", ".platform/evidence/import.json",
    "--summary-out", ".platform/evidence/import.md",
    "--group-index", "2",
    "--group-count", "3",
    "--idempotency-suffix", "rerun-20260615"
  ]);
  assert.equal(options.checkApi, true);
  assert.equal(options.evidenceOut, ".platform/evidence/import.json");
  assert.equal(options.summaryOut, ".platform/evidence/import.md");
  assert.equal(options.groupIndex, 2);
  assert.equal(options.groupCount, 3);
  assert.equal(options.idempotencySuffix, "rerun-20260615");
});

test("parseArgs supports bounded drain retries", () => {
  const options = parseArgs(["--drain", "--drain-limit", "2", "--drain-max-runs", "7"]);
  assert.equal(options.drain, true);
  assert.equal(options.drainLimit, 2);
  assert.equal(options.drainMaxRuns, 7);
});

test("scopeQuery builds project, resource, and index scope", () => {
  assert.equal(
    scopeQuery({
      projectId: "demo",
      resourceId: "agent-one",
      resourceType: "aip-agent",
      indexId: "memory-index"
    }),
    "projectId=demo&resourceId=agent-one&resourceType=aip-agent&indexId=memory-index"
  );
});

test("sanitizeIngestPayload keeps ingest fields and document metadata while stripping top-level generator metadata", () => {
  const payload = sanitizeIngestPayload({
    datasetId: "video-frame-groups",
    resourceType: "long-turn-memory",
    tags: ["top-level-generator-tag"],
    chunkChars: 1200,
    documents: [{
      documentId: "segment-0000",
      title: "Segment 00:00",
      text: "Frame coverage and contact sheet details.",
      sourceUri: "sheet.jpg",
      metadata: { contactSheet: "sheet.jpg" },
      tags: ["video", ""]
    }]
  });

  assert.deepEqual(Object.keys(payload).sort(), ["chunkChars", "datasetId", "documents"].sort());
  assert.deepEqual(payload.documents[0], {
    documentId: "segment-0000",
    title: "Segment 00:00",
    text: "Frame coverage and contact sheet details.",
    sourceUri: "sheet.jpg",
    metadata: { contactSheet: "sheet.jpg" },
    tags: ["video"]
  });
});

test("payloadSummary reports dataset and document coverage", () => {
  assert.deepEqual(payloadSummary({
    datasetId: "video-frame-groups",
    documents: [
      { documentId: "a", text: "first" },
      { documentId: "b", text: "second" }
    ]
  }), {
    datasetId: "video-frame-groups",
    documents: 2,
    chars: 11,
    firstDocumentId: "a",
    lastDocumentId: "b"
  });
});

test("payloadDocumentSummaries extracts ranges for Markdown navigation", () => {
  const summaries = payloadDocumentSummaries({
    documents: [{
      documentId: "video-frame-groups:0010-0019",
      title: "Video frame group 00:10-00:19",
      text: "Generated frame-group document.\nContact sheet: movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_001_0010-0019s.jpg."
    }]
  });

  assert.deepEqual(summaries, [{
    index: 0,
    documentId: "video-frame-groups:0010-0019",
    title: "Video frame group 00:10-00:19",
    chars: 137,
    range: {
      startSecond: 10,
      endSecond: 19
    },
    contactSheet: "movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_001_0010-0019s.jpg"
  }]);
});

test("parseContactSheetPath extracts local contact sheet paths", () => {
  assert.equal(parseContactSheetPath({
    text: "Contact sheet: movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_001_0010-0019s.jpg.\nAverage frame size: 10 bytes."
  }), "movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_001_0010-0019s.jpg");
  assert.equal(parseContactSheetPath({ text: "Contact sheet: not available for this group." }), undefined);
});

test("buildMarkdownSummary renders selected 10-second groups", () => {
  const markdown = buildMarkdownSummary({
    dryRun: true,
    endpoint: "/api/memory/long-turn/ingest-jobs?projectId=demo",
    payloadPath: "payload.json",
    summary: {
      datasetId: "video-frame-groups",
      documents: 1,
      chars: 30,
      firstDocumentId: "video-frame-groups:0010-0019",
      lastDocumentId: "video-frame-groups:0010-0019"
    },
    api: {
      indexStatus: 200,
      datasetCount: 2,
      metricsStatus: 200,
      totalJobs: 2,
      completed: 2,
      queued: 0,
      failed: 0
    }
  }, [{
    index: 0,
    documentId: "video-frame-groups:0010-0019",
    title: "Video frame group 00:10-00:19",
    chars: 30,
    range: { startSecond: 10, endSecond: 19 },
    contactSheet: "movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_001_0010-0019s.jpg"
  }]);

  assert.match(markdown, /Long-Turn Memory Payload Import/);
  assert.match(markdown, /\| 0 \| 00:10-00:19 \| `video-frame-groups:0010-0019`/);
  assert.match(markdown, /howtoaddlongturnmemory_group_001_0010-0019s\.jpg/);
  assert.match(markdown, /Jobs: 2 total, 2 completed, 0 queued, 0 failed/);
});

test("parseDocumentSecondRange reads generated frame-group identifiers", () => {
  assert.deepEqual(parseDocumentSecondRange({
    documentId: "video-frame-groups:0010-0019",
    title: "Video frame group 00:10-00:19"
  }), {
    startSecond: 10,
    endSecond: 19
  });
  assert.deepEqual(parseDocumentSecondRange({
    documentId: "fallback",
    title: "Video frame group 01:20-01:29"
  }), {
    startSecond: 80,
    endSecond: 89
  });
});

test("selectIngestPayloadDocuments slices by seconds and rewrites idempotency key", () => {
  const payload = selectIngestPayloadDocuments({
    idempotencyKey: "video-frame-groups:1-1238:124",
    datasetId: "video-frame-groups",
    documents: [
      { documentId: "video-frame-groups:0000-0009", title: "Video frame group 00:00-00:09", text: "zero" },
      { documentId: "video-frame-groups:0010-0019", title: "Video frame group 00:10-00:19", text: "one" },
      { documentId: "video-frame-groups:0020-0029", title: "Video frame group 00:20-00:29", text: "two" }
    ]
  }, {
    fromSecond: 10,
    toSecond: 20
  });

  assert.deepEqual(payload.documents.map((document) => document.documentId), [
    "video-frame-groups:0010-0019",
    "video-frame-groups:0020-0029"
  ]);
  assert.equal(payload.idempotencyKey, "video-frame-groups:1-1238:124:slice:10-19:20-29:2");
});

test("selectIngestPayloadDocuments slices by generated group index", () => {
  const payload = selectIngestPayloadDocuments({
    datasetId: "video-frame-groups",
    documents: [
      { documentId: "video-frame-groups:0000-0009", title: "Video frame group 00:00-00:09", text: "zero" },
      { documentId: "video-frame-groups:0010-0019", title: "Video frame group 00:10-00:19", text: "one" },
      { documentId: "video-frame-groups:0020-0029", title: "Video frame group 00:20-00:29", text: "two" }
    ]
  }, {
    groupIndex: 1,
    groupCount: 1
  });

  assert.equal(payload.documents.length, 1);
  assert.equal(payload.documents[0].documentId, "video-frame-groups:0010-0019");
  assert.equal(payload.idempotencyKey, "video-frame-groups:slice:10-19:10-19:1");
});

test("selectIngestPayloadDocuments can append a rerun idempotency suffix", () => {
  const payload = selectIngestPayloadDocuments({
    idempotencyKey: "video-frame-groups:1-1238:124",
    datasetId: "video-frame-groups",
    documents: [
      { documentId: "video-frame-groups:0500-0509", title: "Video frame group 08:20-08:29", text: "zero" },
      { documentId: "video-frame-groups:0510-0519", title: "Video frame group 08:30-08:39", text: "one" }
    ]
  }, {
    groupIndex: 0,
    groupCount: 2,
    idempotencySuffix: "rerun-20260615"
  });

  assert.equal(payload.idempotencyKey, "video-frame-groups:1-1238:124:slice:500-509:510-519:2:rerun-20260615");
});

test("importLongTurnMemoryPayload dry-run does not contact the API", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ltm-import-"));
  try {
    await writeFile(path.join(root, "payload.json"), JSON.stringify({
      datasetId: "video-frame-groups",
      documents: [{
        documentId: "video-frame-groups:0000-0009",
        title: "Video frame group 00:00-00:09",
        text: "Generated frame-group document."
      }]
    }), "utf8");

    const result = await importLongTurnMemoryPayload({
      root,
      payload: "payload.json",
      projectId: "demo",
      indexId: "memory-index",
      groupIndex: 0,
      groupCount: 1,
      execute: false
    });

    assert.equal(result.dryRun, true);
    assert.equal(result.summary.documents, 1);
    assert.equal(result.endpoint, "/api/memory/long-turn/ingest-jobs?projectId=demo&indexId=memory-index");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("importLongTurnMemoryPayload can write dry-run evidence", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ltm-import-evidence-"));
  try {
    await writeFile(path.join(root, "payload.json"), JSON.stringify({
      datasetId: "video-frame-groups",
      documents: [{
        documentId: "video-frame-groups:0010-0019",
        title: "Video frame group 00:10-00:19",
        text: "Generated frame-group document."
      }]
    }), "utf8");

    const result = await importLongTurnMemoryPayload({
      root,
      payload: "payload.json",
      projectId: "demo",
      indexId: "memory-index",
      execute: false,
      evidenceOut: ".platform/long-turn-memory/import-evidence.json",
      summaryOut: ".platform/long-turn-memory/import-summary.md"
    });
    const evidence = JSON.parse(await readFile(result.evidencePath, "utf8"));
    const summary = await readFile(result.summaryPath, "utf8");

    assert.equal(result.dryRun, true);
    assert.equal(evidence.summary.firstDocumentId, "video-frame-groups:0010-0019");
    assert.equal(evidence.endpoint, "/api/memory/long-turn/ingest-jobs?projectId=demo&indexId=memory-index");
    assert.match(summary, /video-frame-groups:0010-0019/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("importLongTurnMemoryPayload drains queued jobs until the target job completes", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ltm-import-drain-"));
  const originalFetch = globalThis.fetch;
  const requests = [];
  let jobReadCount = 0;
  try {
    await writeFile(path.join(root, ".env"), "PLATFORM_AUTH_DEV_ADMIN_PASSWORD=123456\n", "utf8");
    await writeFile(path.join(root, "payload.json"), JSON.stringify({
      datasetId: "video-frame-groups",
      maxChunksPerRun: 1,
      documents: [
        {
          documentId: "video-frame-groups:0010-0019",
          title: "Video frame group 00:10-00:19",
          text: "Generated frame-group document."
        },
        {
          documentId: "video-frame-groups:0020-0029",
          title: "Video frame group 00:20-00:29",
          text: "Generated second frame-group document."
        }
      ]
    }), "utf8");

    globalThis.fetch = async (url, options = {}) => {
      const pathname = new URL(String(url)).pathname;
      requests.push({ pathname, method: options.method ?? "GET" });
      if (pathname === "/api/auth/status") {
        return jsonResponse({ requireLogin: false });
      }
      if (pathname === "/api/memory/long-turn/ingest-jobs" && options.method === "POST") {
        return jsonResponse({
          ok: true,
          job: {
            jobId: "job-drain",
            status: "queued",
            requestedDocuments: 2
          }
        }, 202);
      }
      if (pathname === "/api/memory/long-turn/ingest-jobs/drain" && options.method === "POST") {
        return jsonResponse({
          ok: true,
          processed: 1,
          completed: jobReadCount > 0 ? 1 : 0,
          failed: 0,
          jobs: []
        });
      }
      if (pathname === "/api/memory/long-turn/ingest-jobs/job-drain") {
        jobReadCount += 1;
        return jsonResponse({
          ok: true,
          job: {
            jobId: "job-drain",
            status: jobReadCount >= 2 ? "completed" : "queued",
            requestedDocuments: 2,
            completedDocuments: jobReadCount >= 2 ? 2 : 1
          }
        });
      }
      if (pathname === "/api/memory/long-turn/search") {
        return jsonResponse({ ok: true, query: "done", retrieval: "vector", results: [] });
      }
      throw new Error(`unexpected request ${options.method ?? "GET"} ${pathname}`);
    };

    const result = await importLongTurnMemoryPayload({
      root,
      payload: "payload.json",
      projectId: "demo",
      indexId: "memory-index",
      execute: true,
      drain: true,
      drainLimit: 1,
      search: "done"
    });

    assert.equal(result.drain.job.status, "completed");
    assert.equal(result.drain.runs.length, 2);
    assert.equal(result.search.retrieval, "vector");
    assert.equal(requests.filter((request) => request.pathname === "/api/memory/long-turn/ingest-jobs/drain").length, 2);
    assert.equal(requests.at(-1).pathname, "/api/memory/long-turn/search");
  } finally {
    globalThis.fetch = originalFetch;
    await rm(root, { recursive: true, force: true });
  }
});

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}
