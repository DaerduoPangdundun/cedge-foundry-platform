#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const projectId = "project-item-5d38fcb6";
const agentName = "香港学校知识与家长答疑助手";
const officialSourceId = "data-connection-project-item-5d38fcb6-source-hk-school-official-public-knowledge";
const datasetId = "hk-school-governed-knowledge";
const collectionName = "hk_school_governed_knowledge";
const vectorNamespace = "hk_school_governed_knowledge";
const indexId = "platform_long_turn_memory";
const officialConfig = JSON.parse(await readFile(
  resolve(process.cwd(), "docs/data-connections/hk-school-official-public-knowledge.json"),
  "utf8"
));
const researchCatalog = JSON.parse(await readFile(
  resolve(process.cwd(), "docs/data-connections/hk-school-research-source-catalog.json"),
  "utf8"
));
const configuredOfficialDocumentIds = new Set(array(officialConfig.documents)
  .map((document) => requiredText(record(document).id, "official config document id")));

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);

const agents = await request(`/api/v1/agents?${new URLSearchParams({ projectId, resourceType: "runtime-agent", limit: "100" })}`);
const agentMatches = array(agents.agents).filter((agent) => text(agent.name) === agentName);
if (agentMatches.length !== 1) throw new Error(`Expected one ${agentName} Agent, received ${agentMatches.length}.`);
const agent = agentMatches[0];
const resourceId = requiredText(agent.resourceId, "Agent resourceId");
const resourceType = requiredText(agent.resourceType, "Agent resourceType");
const scope = new URLSearchParams({ projectId, resourceId, resourceType, indexId });

const mirrorResponse = await request(
  `/api/v1/data-connection/source-mirror-runs?${new URLSearchParams({ projectId, sourceId: officialSourceId, limit: "100" })}`
);
const currentMirrors = latestCompletedMirrors(array(mirrorResponse.runs ?? mirrorResponse.items))
  .filter((mirror) => configuredOfficialDocumentIds.has(
    requiredText(mirror.targetObjectTypeId, "official mirror targetObjectTypeId").replace(/^document:/u, "")
  ));
if (currentMirrors.length !== configuredOfficialDocumentIds.size) {
  throw new Error(`Expected ${configuredOfficialDocumentIds.size} current official knowledge mirrors, received ${currentMirrors.length}.`);
}

const officialDocuments = [];
let officialRows = 0;
for (const mirror of currentMirrors) {
  const targetDatasetId = requiredText(mirror.targetDatasetId, "official mirror targetDatasetId");
  const rowsResponse = await request(`/api/v1/data-connection/mirrored-dataset/rows?${new URLSearchParams({
    projectId,
    targetDatasetId,
    active: "true",
    limit: "1000"
  })}`);
  const rows = array(rowsResponse.rows).sort((left, right) =>
    text(record(left.payload).chunkId).localeCompare(text(record(right.payload).chunkId))
  );
  if (!rows.length || rows.length !== Number(mirror.rowsMirrored)) {
    throw new Error(`Official mirror ${targetDatasetId} row count is incomplete.`);
  }
  officialRows += rows.length;
  const first = record(rows[0].payload);
  const documentId = requiredText(first.documentId, "official documentId");
  if (rows.some((row) => requiredText(record(row.payload).documentId, "official row documentId") !== documentId)) {
    throw new Error(`Official mirror ${targetDatasetId} contains mixed document identities.`);
  }
  if (rows.some((row) => text(record(row.payload).status) === "approved")) {
    throw new Error(`Official mirror ${targetDatasetId} must remain candidate evidence until school approval.`);
  }
  if (rows.some((row) => text(record(row.payload).evidenceClass) !== "candidate_document")) {
    throw new Error(`Official mirror ${targetDatasetId} contains a non-candidate evidence class.`);
  }
  officialDocuments.push({
    documentId: `official-${documentId}`,
    title: requiredText(first.title, "official title"),
    sourceUri: requiredHttps(first.sourceUri, "official sourceUri"),
    tags: ["hk-school", "official-public", "candidate-evidence", text(first.authority)].filter(Boolean),
    metadata: {
      authority: text(first.authority),
      version: text(first.version),
      effectiveDate: text(first.effectiveDate),
      reviewDate: text(first.reviewDate),
      status: text(first.status),
      evidenceClass: text(first.evidenceClass),
      sourceChecksumSha256: text(first.sourceChecksumSha256),
      targetDatasetId,
      sourceId: officialSourceId,
      synthetic: false
    },
    text: rows.map((row) => renderOfficialChunk(record(row.payload))).join("\n\n")
  });
}

const researchCatalogDocuments = array(researchCatalog.sources).map((value) => {
  const source = record(value);
  const ingestionStatus = requiredText(source.ingestionStatus, "research catalog ingestionStatus");
  if (!ingestionStatus.startsWith("blocked_")) throw new Error(`Research catalog source ${source.id} must remain explicitly blocked.`);
  return {
    documentId: `catalog-${requiredText(source.id, "research catalog id")}`,
    title: requiredText(source.title, "research catalog title"),
    sourceUri: requiredHttps(source.sourceUri, "research catalog sourceUri"),
    tags: ["hk-school", "source-catalog", "metadata-only", ingestionStatus],
    metadata: {
      authority: requiredText(source.authority, "research catalog authority"),
      status: ingestionStatus,
      evidenceClass: "source_catalog_only",
      catalogMetadataOnly: true,
      substantiveAnswersAllowed: false,
      synthetic: false
    },
    text: [
      `title: ${requiredText(source.title, "research catalog title")}`,
      `authority: ${requiredText(source.authority, "research catalog authority")}`,
      `sourceUri: ${requiredHttps(source.sourceUri, "research catalog sourceUri")}`,
      `coverage: ${requiredText(source.coverage, "research catalog coverage")}`,
      `ingestionStatus: ${ingestionStatus}`,
      "evidenceClass: source_catalog_only",
      "substantiveAnswersAllowed: false",
      "instruction: Provide this official link for human verification, but do not infer or summarize substantive requirements from catalog metadata alone."
    ].join("\n")
  };
});

const clausesResponse = await request(
  `/api/v1/objects/query-page?includeDrafts=true&projectId=${encodeURIComponent(projectId)}`,
  { method: "POST", body: { projectId, objectTypeId: "SchoolPolicyClause", limit: 2_000 } }
);
const clauseRows = array(clausesResponse.records);
if (Number(clausesResponse.total) !== 9 || clauseRows.length !== 9) {
  throw new Error(`Expected nine synthetic policy clauses, received ${clauseRows.length}.`);
}
const syntheticGroups = new Map();
for (const row of clauseRows) {
  const properties = record(row.properties);
  const policyId = requiredText(properties.policyId, "synthetic policyId");
  const group = syntheticGroups.get(policyId) ?? [];
  group.push(properties);
  syntheticGroups.set(policyId, group);
}
const syntheticDocuments = [...syntheticGroups.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([policyId, clauses]) => ({
  documentId: `synthetic-${policyId}`,
  title: `Synthetic school policy ${policyId}`,
  tags: ["hk-school", "synthetic-demo", "school-policy", policyId],
  metadata: { policyId, synthetic: true, evidenceClass: "synthetic_demo_policy", requiresHumanReview: true },
  text: clauses.sort((left, right) => text(left.clauseId).localeCompare(text(right.clauseId)))
    .map(renderSyntheticClause).join("\n\n")
}));

const documents = [...officialDocuments, ...researchCatalogDocuments, ...syntheticDocuments];
const digest = createHash("sha256").update(canonicalJson(documents)).digest("hex");
const indexResponse = await request(`/api/v1/memory/long-turn?${scope}`);
const existing = array(indexResponse.datasets).some((dataset) => text(dataset.datasetId) === datasetId);
if (existing) {
  await request(`/api/v1/memory/long-turn/datasets/${encodeURIComponent(datasetId)}?${new URLSearchParams({
    projectId, resourceId, resourceType, indexId, vectorNamespace
  })}`, { method: "DELETE" });
}

const ingest = await request(`/api/v1/memory/long-turn/ingest?${scope}`, {
  method: "POST",
  body: {
    idempotencyKey: `hk-school-governed-knowledge:${digest}`,
    datasetId,
    collectionName,
    vectorNamespace,
    title: "Hong Kong school governed knowledge",
    projectId,
    resourceId,
    resourceType,
    indexId,
    scope: "project",
    chunkChars: 2400,
    overlapChars: 180,
    embed: true,
    documents
  }
});
if (text(ingest.datasetId) !== datasetId || Number(ingest.documents) !== documents.length || Number(ingest.chunks) < documents.length) {
  throw new Error(`Knowledge ingest response is incomplete: ${JSON.stringify(ingest)}`);
}

const probes = [
  "How should a school protect an Internet-accessible administration interface?",
  "What support is available to parents of non-Chinese speaking students?",
  "Can an email-derived language preference be written directly to CRM?"
];
const searches = [];
for (const query of probes) {
  const response = await request(`/api/v1/memory/long-turn/search?${new URLSearchParams({
    projectId, resourceId, resourceType, indexId, datasetId, collectionName, vectorNamespace, q: query, limit: "5"
  })}`);
  if (!array(response.results).length) throw new Error(`Knowledge search returned no result for: ${query}`);
  searches.push({
    query,
    retrieval: text(response.retrieval),
    embeddingStatus: text(record(response.embedding).status),
    top: array(response.results).slice(0, 3).map((result) => ({
      documentId: text(result.documentId),
      score: Number(result.score),
      sourceUri: text(result.sourceUri)
    }))
  });
}

console.log(JSON.stringify({
  ok: true,
  kind: "hk_school_agent_knowledge_sync",
  projectId,
  agent: { agentId: text(agent.agentId), resourceId, resourceType },
  replacedExistingDataset: existing,
  dataset: {
    datasetId,
    collectionName,
    vectorNamespace,
    indexId,
    digest,
    documents: documents.length,
    officialDocuments: officialDocuments.length,
    officialRows,
    researchCatalogDocuments: researchCatalogDocuments.length,
    syntheticDocuments: syntheticDocuments.length,
    syntheticClauses: clauseRows.length,
    chunks: Number(ingest.chunks),
    embedded: Number(ingest.embedded)
  },
  searches
}, null, 2));

function latestCompletedMirrors(runs) {
  const selected = new Map();
  for (const run of runs.filter((candidate) => text(candidate.status) === "completed")
    .sort((left, right) => Date.parse(text(right.finishedAt)) - Date.parse(text(left.finishedAt)))) {
    const objectTypeId = requiredText(run.targetObjectTypeId, "official mirror targetObjectTypeId");
    if (!selected.has(objectTypeId)) selected.set(objectTypeId, run);
  }
  return [...selected.values()];
}

function renderOfficialChunk(payload) {
  return [
    `documentId: ${requiredText(payload.documentId, "official documentId")}`,
    `chunkId: ${requiredText(payload.chunkId, "official chunkId")}`,
    `title: ${requiredText(payload.title, "official title")}`,
    `heading: ${text(payload.heading) || requiredText(payload.title, "official title")}`,
    `citationLabel: ${requiredText(payload.citationLabel, "official citationLabel")}`,
    `authority: ${requiredText(payload.authority, "official authority")}`,
    `audience: ${text(payload.audience) || "public"}`,
    `status: ${requiredText(payload.status, "official status")}`,
    `evidenceClass: ${requiredText(payload.evidenceClass, "official evidenceClass")}`,
    `sourceUri: ${requiredHttps(payload.sourceUri, "official sourceUri")}`,
    `content: ${requiredText(payload.content, "official content")}`
  ].join("\n");
}

function renderSyntheticClause(properties) {
  return [
    `policyId: ${requiredText(properties.policyId, "synthetic policyId")}`,
    `clauseId: ${requiredText(properties.clauseId, "synthetic clauseId")}`,
    `citationLabel: ${requiredText(properties.citationLabel, "synthetic citationLabel")}`,
    `synthetic: ${String(properties.synthetic === true)}`,
    `requiresHumanReview: ${String(properties.requiresHumanReview === true)}`,
    `heading: ${requiredText(properties.heading, "synthetic heading")}`,
    `content: ${requiredText(properties.content, "synthetic content")}`
  ].join("\n");
}

async function request(path, init = {}) {
  const response = await platformSessionRequestJson(session, path, init);
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path} failed (${response.status}): ${JSON.stringify(response.body)}`);
  return record(response.body);
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  return JSON.stringify(value);
}

function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
function requiredText(value, label) { const selected = text(value); if (!selected) throw new Error(`${label} is required.`); return selected; }
function requiredHttps(value, label) { const selected = requiredText(value, label); if (!selected.startsWith("https://")) throw new Error(`${label} must use HTTPS.`); return selected; }
