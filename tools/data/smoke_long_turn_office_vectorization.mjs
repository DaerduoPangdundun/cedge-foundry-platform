#!/usr/bin/env node
import { resolve } from "node:path";
import process from "node:process";
import ExcelJS from "exceljs";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../lib/platform_authenticated_api.mjs";

const root = resolve(import.meta.dirname, "..", "..");
await loadPlatformDotEnv(resolve(root, ".env"));

const apiBase = argument("--api-base") ?? process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790";
const projectId = argument("--project-id") ?? process.env.PLATFORM_LONG_TURN_SMOKE_PROJECT_ID;
if (!projectId) throw new Error("--project-id or PLATFORM_LONG_TURN_SMOKE_PROJECT_ID is required");

const session = await createPlatformAuthenticatedSession(apiBase);
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const datasetId = `office-vector-smoke-${suffix}`;
const fileName = `office-vector-smoke-${suffix}.xlsx`;
const marker = `OFFICE_VECTOR_SMOKE_${suffix.replaceAll("-", "_")}`;
let resourceId;
let resourceType;
let datasetCreated = false;

try {
  step("create-xlsx");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Vector smoke");
  sheet.addRow(["Marker", "Invoice", "Total"]);
  sheet.addRow([marker, "INV-SMOKE-2026", 4286.75]);
  const workbookBuffer = Buffer.from(await workbook.xlsx.writeBuffer());

  step("upload-project-file");
  const uploaded = await request(`/api/v1/projects/${encodeURIComponent(projectId)}/resources`, {
    method: "POST",
    body: {
      name: `Office vector smoke ${suffix}`,
      resourceType: "upload-files",
      kind: "file",
      tags: ["smoke-test", "long-turn-memory", "office-vectorization"],
      files: [{
        fileName,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        contentBase64: workbookBuffer.toString("base64")
      }]
    }
  });
  resourceId = uploaded.resource?.resourceId;
  resourceType = uploaded.resource?.resourceType;
  const fileId = uploaded.resource?.files?.[0]?.fileId;
  if (!resourceId || !resourceType || !fileId) {
    throw new Error(`upload response did not include resource/file identity: ${JSON.stringify(uploaded)}`);
  }

  const scope = new URLSearchParams({
    projectId,
    resourceId,
    resourceType,
    indexId: "platform_long_turn_memory"
  });

  step("queue-vectorization");
  const queued = await request(`/api/v1/memory/long-turn/ingest-jobs/from-project-files?${scope}`, {
    method: "POST",
    body: {
      datasetId,
      title: `Office vector smoke ${suffix}`,
      limit: 1,
      files: [{ resourceId, fileId }],
      chunkChars: 900,
      overlapChars: 90,
      embed: true
    }
  });
  datasetCreated = true;
  if (queued.documents !== 1 || queued.skipped !== 0) {
    throw new Error(`Office upload was not accepted for vectorization: ${JSON.stringify(queued)}`);
  }

  const jobId = queued.job?.jobId;
  if (!jobId) throw new Error(`ingest response did not include jobId: ${JSON.stringify(queued)}`);

  step("drain-vectorization-job");
  let job = queued.job;
  for (let attempt = 0; attempt < 8 && ["queued", "running"].includes(job.status); attempt += 1) {
    await request(`/api/v1/memory/long-turn/ingest-jobs/drain?${scope}`, {
      method: "POST",
      body: {}
    });
    job = (await request(`/api/v1/memory/long-turn/ingest-jobs/${encodeURIComponent(jobId)}?${scope}`)).job;
  }
  if (job.status !== "completed") {
    throw new Error(`vectorization job did not complete: ${JSON.stringify(job)}`);
  }
  if (job.embedded < 1 || job.failedEmbeddings !== 0 || job.vectorStore?.status !== "indexed") {
    throw new Error(`vectorization did not reach Milvus: ${JSON.stringify(job)}`);
  }

  step("vector-search");
  const search = await request(`/api/v1/memory/long-turn/search?${scope}&${new URLSearchParams({
    datasetId,
    q: `${marker} invoice total`,
    limit: "5"
  })}`);
  if (search.retrieval !== "vector" || search.embedding?.status !== "embedded" || !search.results?.length) {
    throw new Error(`vector search did not return indexed evidence: ${JSON.stringify(search)}`);
  }
  if (!search.results.some((result) => result.text?.includes(marker))) {
    throw new Error(`vector search results did not contain the uploaded workbook marker: ${JSON.stringify(search.results)}`);
  }

  console.log(JSON.stringify({
    ok: true,
    projectId,
    resourceId,
    fileName,
    datasetId,
    jobId,
    chunks: job.chunks,
    embedded: job.embedded,
    vectorStore: job.vectorStore,
    retrieval: search.retrieval,
    resultCount: search.results.length
  }, null, 2));
} finally {
  if (resourceId && resourceType && datasetCreated) {
    const scope = new URLSearchParams({
      projectId,
      resourceId,
      resourceType,
      indexId: "platform_long_turn_memory"
    });
    await request(`/api/v1/memory/long-turn/datasets/${encodeURIComponent(datasetId)}?${scope}`, {
      method: "DELETE",
      body: {}
    }).catch((error) => console.error(`[cleanup] dataset: ${error.message}`));
  }
  if (resourceId) {
    await request(`/api/v1/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`, {
      method: "DELETE",
      body: {}
    }).catch((error) => console.error(`[cleanup] resource: ${error.message}`));
  }
}

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function step(name) {
  console.log(`[office-vector-smoke] ${name}`);
}

async function request(route, options = {}) {
  const response = await platformSessionRequestJson(session, route, options);
  if (!response.ok) {
    throw new Error(`${options.method ?? "GET"} ${route} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return response.body;
}
