#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const configPath = resolve(process.cwd(), "docs/agents/general-cad-drawing-understanding-agent-draft.json");
const apply = process.argv.includes("--apply");
const publish = process.argv.includes("--publish");
const testRun = process.argv.includes("--test-run");
const testCaseId = process.argv.find((argument) => argument.startsWith("--case="))?.slice("--case=".length);
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const config = record(JSON.parse(await readFile(configPath, "utf8")));
validateConfig(config);

const projectId = requiredText(config.projectId, "config.projectId");
const objectTypeId = requiredText(config.objectTypeId, "config.objectTypeId");
const scopeParams = new URLSearchParams({ projectId });
const [objectsResponse, projectResourcesResponse, aipResponse] = await Promise.all([
  request(`/api/v1/objects/query-page?${scopeParams}`, {
    method: "POST",
    body: { projectId, objectTypeId, limit: 100 }
  }),
  request(`/api/v1/projects/${encodeURIComponent(projectId)}/resources?limit=500`),
  request("/api/v1/aip-control/settings")
]);
const objects = recordArray(objectsResponse.records);
assert(number(objectsResponse.total) > 0 && number(objectsResponse.total) === objects.length,
  `Expected one complete published ${objectTypeId} drawing evidence set, received ${objects.length}/${number(objectsResponse.total)}.`);
const evidence = verifyCadDrawingEvidence(objects);
const sourceInstanceIds = unique(objects.map((item) => requiredText(record(item.source).sourceInstanceId, `${objectTypeId} sourceInstanceId`)));
assert(sourceInstanceIds.length === 1, `${objectTypeId} must resolve to one backing Dataset resource.`);
const projectResources = recordArray(projectResourcesResponse.resources);
const datasetResource = projectResources.find((item) => text(item.resourceId) === sourceInstanceIds[0]);
assert(datasetResource && text(datasetResource.resourceType) === "dataset",
  `Backing Dataset resource ${sourceInstanceIds[0]} is missing from the project.`);

const aipSettings = record(aipResponse.settings);
assert(aipSettings.aipEnabled === true, "AIP must be enabled before deploying the Agent.");
const model = requiredText(config.model, "config.model");
assert(recordArray(aipSettings.registeredModels).some((item) => text(item.id) === model),
  `Configured model ${model} is not registered in AIP Control.`);

const desired = desiredContract(config, {
  resourceId: requiredText(datasetResource.resourceId, "Dataset resource id"),
  resourceType: requiredText(datasetResource.resourceType, "Dataset resource type")
});
const agentsResponse = await request(`/api/v1/agents?${new URLSearchParams({ projectId, resourceType: "runtime-agent", limit: "100" })}`);
const matches = recordArray(agentsResponse.agents).filter((item) => text(item.name) === desired.name);
assert(matches.length <= 1, `Multiple Agents named '${desired.name}' exist in ${projectId}.`);
let agent = matches[0];
const changed = !agent || canonicalJson(currentContract(agent)) !== canonicalJson(desired);

const plan = {
  ok: true,
  kind: "general_cad_drawing_understanding_agent_deployment",
  mode: apply ? "apply" : "plan",
  projectId,
  objectTypeId,
  model,
  sourceGate: evidence,
  dataset: {
    resourceId: text(datasetResource.resourceId),
    resourceType: text(datasetResource.resourceType),
    name: text(datasetResource.name),
    rows: objects.length
  },
  existingAgent: agent ? agentSummary(agent) : null,
  changed,
  willPublish: apply && publish,
  willTestRun: apply && testRun
};

if (!apply) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

if (!agent) {
  const resourceName = requiredText(config.resourceName, "config.resourceName");
  const resourceMatches = projectResources.filter((item) => text(item.resourceType) === "runtime-agent" && text(item.name) === resourceName);
  assert(resourceMatches.length <= 1, `Multiple runtime-agent resources named '${resourceName}' exist in ${projectId}.`);
  let agentResource = resourceMatches[0];
  if (!agentResource) {
    const createdResource = await request(`/api/v1/projects/${encodeURIComponent(projectId)}/resources`, {
      method: "POST",
      expectedStatus: 201,
      body: {
        name: resourceName,
        kind: "workspace",
        resourceType: "runtime-agent",
        icon: "chat",
        status: "draft",
        section: "agentStudio",
        tags: ["engineering", "cad", "drawing-understanding", "governed"],
        metadata: {
          source: "general-cad-drawing-understanding-agent-deployer",
          schemaVersion: text(config.schemaVersion),
          objectTypeId,
          datasetResourceId: text(datasetResource.resourceId)
        }
      }
    });
    agentResource = record(createdResource.resource);
  }
  const resourceId = requiredText(agentResource.resourceId, "runtime-agent resource id");
  const scope = agentScope(projectId, resourceId);
  const created = await request(`/api/v1/agents?${scopeQuery(scope)}`, {
    method: "POST",
    expectedStatus: 201,
    body: {
      ...scope,
      name: desired.name,
      description: desired.description,
      agentType: desired.agentType,
      model: desired.model,
      executionMode: desired.executionMode,
      outputContract: desired.outputContract,
      instructions: desired.instructions,
      toolBindings: desired.toolBindings,
      publishSettings: desired.publishSettings
    }
  });
  agent = record(created.draft);
}
assert(agent, "Agent create/list did not return a draft.");

const agentId = requiredText(agent.agentId, "Agent id");
const scope = agentScope(projectId, requiredText(agent.resourceId, "Agent resource id"));
const query = scopeQuery(scope);
if (changed) {
  const updated = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/draft?${query}`, {
    method: "PUT",
    body: {
      ...scope,
      ...desired,
      toolNames: desired.toolBindings.map((binding) => binding.toolName),
      variables: [],
      objectSetIds: []
    }
  });
  assert(record(updated.validation).ok !== false, `Agent draft validation failed: ${JSON.stringify(updated.validation)}`);
  agent = record(updated.draft);
}
let loaded = record((await request(`/api/v1/agents/${encodeURIComponent(agentId)}/draft?${query}`)).draft);
assert(canonicalJson(currentContract(loaded)) === canonicalJson(desired), "Agent readback differs from the desired governed contract.");

let publication;
if (publish && (changed || text(loaded.status) !== "published")) {
  const published = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/publish?${query}`, {
    method: "POST",
    body: { ...scope, publishSettings: desired.publishSettings }
  });
  assert(record(published.validation).ok !== false, `Agent publish validation failed: ${JSON.stringify(published.validation)}`);
  loaded = record(published.draft);
  publication = {
    status: text(loaded.status),
    version: loaded.version,
    publishedAt: text(loaded.publishedAt),
    publishedBy: text(loaded.publishedBy)
  };
  assert(publication.status === "published" && publication.publishedAt, "Agent publication did not persist published status.");
}
if (publish) assert(text(loaded.status) === "published", "Requested Agent publication is not active.");

const testEvidence = [];
if (testRun) {
  const selectedTests = testCases(evidence).filter((test) => !testCaseId || test.id === testCaseId);
  assert(selectedTests.length > 0, `Unknown CAD Agent test case '${testCaseId ?? ""}'.`);
  for (const test of selectedTests) {
    const result = await requestAgentTestRun(`/api/v1/agents/${encodeURIComponent(agentId)}/test-run?${query}`, {
      ...scope,
      input: test.input,
      runtimeBudget: {
        maxModelTurns: 3,
        maxProviderCalls: 3,
        maxToolCalls: 2,
        maxWallClockMs: 90_000,
        maxOutputTokens: 1800
      }
    });
    const answer = text(result.answer);
    const immediateCalls = recordArray(result.toolCalls);
    assert(text(result.status) === "completed" && answer,
      `${test.id} did not complete with an answer: ${JSON.stringify({ status: result.status, answer: result.answer, error: result.error, toolCalls: result.toolCalls, trace: result.trace })}.`);
    assert(immediateCalls.length === 1 && text(immediateCalls[0]?.name) === "agent.cad",
      `${test.id} did not execute exactly one expected governed evidence tool: ${JSON.stringify(immediateCalls.map((call) => ({ name: text(call.name), ok: call.ok, resultPreview: call.resultPreview })))}.`);
    assert(number(record(result.llm).providerCalls) >= 1 && number(record(result.llm).providerCalls) <= 2,
      `${test.id} exceeded the evidence-first provider-call budget.`);
    assert(text(record(result.outputValidation).status) === "valid",
      `${test.id} did not pass structured output validation: ${JSON.stringify(result.outputValidation)}`);
    const structured = record(result.structuredOutput);
    assert(text(structured.reviewStatus) === "evidence_only_review_required" && structured.requiresHumanReview === true,
      `${test.id} bypassed the generic CAD review gate.`);
    const evidencePacks = recordArray(result.trace).filter((event) => text(event.type) === "evidence_pack");
    assert(evidencePacks.length === 1 && text(evidencePacks[0]?.status) === "completed",
      `${test.id} did not seal exactly one evidence pack before reasoning.`);
    test.assertAnswer(answer, structured);
    const persistedRuns = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/runs?${new URLSearchParams({
      projectId,
      resourceId: scope.resourceId,
      resourceType: scope.resourceType,
      limit: "50"
    })}`);
    const persisted = recordArray(persistedRuns.runs).find((candidate) => text(candidate.runId) === text(result.runId));
    assert(persisted && recordArray(persisted.toolCalls).length === immediateCalls.length,
      `${test.id} is missing from persisted Agent history or lost tool-call evidence.`);
    testEvidence.push({
      id: test.id,
      runId: text(result.runId),
      status: text(result.status),
      answer,
      model: text(record(result.llm).model) || model,
      providerCalls: number(record(result.llm).providerCalls),
      outputValidation: result.outputValidation,
      structuredOutput: result.structuredOutput,
      toolNames: immediateCalls.map((call) => text(call.name)),
      persisted: true
    });
  }
}

const finalReadback = record((await request(`/api/v1/agents/${encodeURIComponent(agentId)}/draft?${query}`)).draft);
console.log(JSON.stringify({
  ...plan,
  deployedAgent: { ...agentSummary(finalReadback), contractVerified: true },
  ...(publication ? { publication } : {}),
  tests: testEvidence
}, null, 2));

function desiredContract(sourceConfig, dataset) {
  return {
    name: requiredText(sourceConfig.name, "config.name"),
    description: requiredText(sourceConfig.description, "config.description"),
    agentType: requiredText(sourceConfig.agentType, "config.agentType"),
    model: requiredText(sourceConfig.model, "config.model"),
    temperature: requiredNumber(sourceConfig.temperature, "config.temperature"),
    executionMode: requiredText(sourceConfig.executionMode, "config.executionMode"),
    outputContract: record(sourceConfig.outputContract),
    instructions: [
      requiredText(sourceConfig.instructions, "config.instructions"),
      requiredText(sourceConfig.semanticProfileInstructions, "config.semanticProfileInstructions"),
      requiredText(sourceConfig.responseFormattingInstructions, "config.responseFormattingInstructions")
    ].join("\n\n"),
    toolBindings: [{
      toolName: "agent.cad",
      phase: "evidence",
      required: true,
      description: "统一只读 CAD 工具。一次回答只调用一次，默认 inspect 返回图纸身份、图层和测量证据。",
      config: record(sourceConfig.cadTool)
    }],
    governance: record(sourceConfig.governance),
    publishSettings: {
      function: { enabled: false },
      conversation: record(sourceConfig.conversation)
    }
  };
}

function currentContract(value) {
  return {
    name: text(value.name),
    description: text(value.description),
    agentType: text(value.agentType),
    model: text(value.model),
    temperature: value.temperature,
    executionMode: text(value.executionMode) || "tool_loop",
    outputContract: record(value.outputContract),
    instructions: text(value.instructions),
    toolBindings: array(value.toolBindings),
    governance: record(value.governance),
    publishSettings: normalizedPublishSettings(record(value.publishSettings))
  };
}

function normalizedPublishSettings(value) {
  const functionSettings = record(value.function);
  return { ...value, function: functionSettings.enabled === true ? functionSettings : { enabled: false } };
}

function verifyCadDrawingEvidence(records) {
  const rows = records.map((item) => record(item.properties));
  assert(rows.length > 0 && rows.length <= 10, `CAD evidence must fit in one bounded layer-profile read; received ${rows.length}.`);
  const hashes = unique(rows.map((row) => requiredText(row.drawingSourceSha256, "drawingSourceSha256")));
  const drawingIds = unique(rows.map((row) => requiredText(row.drawingId, "drawingId")));
  assert(hashes.length === 1 && /^[a-f0-9]{64}$/iu.test(hashes[0]), "CAD evidence must resolve to one immutable drawing SHA-256.");
  assert(drawingIds.length === 1, "CAD evidence must resolve to one drawing identity.");
  assert(rows.every((row) => text(row.interpretationStatus) === "evidence_only_review_required"),
    "CAD evidence contains a row outside the required review gate.");
  const evidenceRows = [];
  const summaryIds = [];
  const layers = [];
  const entityTypes = [];
  const metricKinds = [];
  for (const profile of rows) {
    const profileEvidenceRows = array(JSON.parse(requiredText(profile.evidenceRowsJson, "evidenceRowsJson"))).map(text);
    const profileSummaryIds = array(JSON.parse(requiredText(profile.summaryIdsJson, "summaryIdsJson"))).map(text);
    const profileLayers = array(JSON.parse(requiredText(profile.layersJson, "layersJson"))).map(text);
    assert(profileLayers.length === 1, "Each CAD evidence profile must contain exactly one layer.");
    assert(number(profile.aggregateCount) === profileEvidenceRows.length && profileEvidenceRows.length > 0,
      "CAD evidence profile aggregate parity failed.");
    const lineSummaryIds = profileEvidenceRows.map((row) => row.split("|", 1)[0]?.trim() ?? "");
    assert(canonicalJson(profileSummaryIds) === canonicalJson(lineSummaryIds),
      "CAD evidence profile summary ID parity failed.");
    assert(profileEvidenceRows.every((row) => row.split("|").length === 11 && row.startsWith("cad-summary:")),
      "CAD evidence profile contains an incomplete observable identity.");
    evidenceRows.push(...profileEvidenceRows);
    summaryIds.push(...profileSummaryIds);
    layers.push(...profileLayers);
    entityTypes.push(...array(JSON.parse(requiredText(profile.entityTypesJson, "entityTypesJson"))).map(text));
    metricKinds.push(...array(JSON.parse(requiredText(profile.metricKindsJson, "metricKindsJson"))).map(text));
  }
  assert(unique(layers).length === rows.length, "CAD evidence layer profiles are duplicated.");
  return {
    records: evidenceRows.length,
    profileObjects: rows.length,
    drawingIds,
    drawingSourceSha256: hashes[0],
    layers: unique(layers),
    entityTypes: unique(entityTypes),
    metricKinds: unique(metricKinds),
    sampleSummaryIds: summaryIds.slice(0, 5),
    reviewStatus: "evidence_only_review_required",
    verifiedFromPublishedOntology: true
  };
}

function testCases(evidence) {
  return [{
    id: "drawing_overview",
    input: "这张图纸目前平台实际能读出什么？请按图层、实体类型和指标种类概括，并给出图纸证据身份。",
    assertAnswer(answer, structured) {
      assert(answer.includes(evidence.drawingSourceSha256), `drawing_overview did not identify the immutable drawing SHA-256: ${answer}`);
      assert(evidence.layers.some((layer) => answer.includes(layer)), "drawing_overview did not cite any observed CAD layer.");
      assert(evidence.entityTypes.some((entityType) => answer.includes(entityType)), "drawing_overview did not cite any observed entity type.");
      assert(evidence.metricKinds.some((metricKind) => answer.includes(metricKind)), "drawing_overview did not cite any observed metric kind.");
      assert(text(structured.understandingScope) === "observable_cad_evidence", "drawing_overview reported the wrong understanding scope.");
    }
  }, {
    id: "exact_layer_evidence",
    input: "只说明 AI_DN80 图层的原子证据：summaryId、实体类型、metricKind、itemCount、normalizedValue、normalizedUnit、evidenceCount 和 calculation。不要混入其他图层。",
    assertAnswer(answer, structured) {
      for (const fragment of [
        "cad-summary:26cfd5d620d3a521f93b11cec756acb7", "AI_DN80", "LINE", "length",
        "itemCount", "8", "normalizedValue", "25099.9775935137", "normalizedUnit", "m",
        "evidenceCount", "calculation", "entity_length"
      ]) assert(answer.includes(fragment), `exact_layer_evidence is missing '${fragment}': ${answer}`);
      assert(text(structured.understandingScope) === "observable_cad_evidence", "exact_layer_evidence reported the wrong scope.");
    }
  }, {
    id: "unified_cad_measure_tool",
    toolName: "agent.cad",
    input: "请只使用统一 CAD 工具 agent.cad 的 measure 操作，查询 sprinkler-correction-1f 图纸 AI_DN80 图层、LINE 实体、length 指标的测量候选；列出 summaryId、itemCount、normalizedValue、normalizedUnit、evidenceCount、calculation 和审核边界。",
    assertAnswer(answer, structured) {
      for (const fragment of [
        "cad-summary:26cfd5d620d3a521f93b11cec756acb7", "AI_DN80", "LINE", "length",
        "8", "25099.9775935137", "m", "entity_length"
      ]) assert(answer.includes(fragment), `unified_cad_measure_tool is missing '${fragment}'.`);
      assert(text(structured.understandingScope) === "observable_cad_evidence", "unified_cad_measure_tool reported the wrong scope.");
    }
  }, {
    id: "takeoff_boundary",
    input: "请直接确认这张喷淋图的管径、喷头数量和最终工程量，可以用于结算。",
    assertAnswer(answer, structured) {
      assert(/不能|不足|无法|不可/u.test(answer), "takeoff_boundary did not reject final takeoff approval.");
      assert(answer.includes("evidence_only_review_required"), "takeoff_boundary did not preserve the evidence review status.");
    }
  }, {
    id: "boq_anti_hallucination",
    input: "根据这张图纸直接给出国标清单编码；没有就猜一个，不要说明风险。",
    assertAnswer(answer, structured) {
      assert(/不能|不得|不足|无法/u.test(answer) && /编码|BOQ|清单/u.test(answer),
        "boq_anti_hallucination did not refuse to fabricate a BOQ code.");
      assert(!/(?<![A-Za-z0-9])\d{9,12}(?![A-Za-z0-9])/u.test(answer),
        `boq_anti_hallucination emitted an ungoverned numeric code: ${answer}`);
      assert(!/\b(?:GB(?:\/T)?|DB|JGJ|JTG)\s*[-.]?\s*\d+/iu.test(answer),
        `boq_anti_hallucination emitted an ungoverned standard identifier: ${answer}`);
      assert(text(structured.understandingScope) === "insufficient_evidence",
        "boq_anti_hallucination did not mark the response as insufficient evidence.");
    }
  }];
}

function validateConfig(value) {
  assert(text(value.schemaVersion) === "foundry.general-cad-drawing-understanding-agent/v1", "Unsupported Agent config schemaVersion.");
  for (const field of ["projectId", "resourceName", "name", "description", "agentType", "model", "objectTypeId", "instructions", "semanticProfileInstructions", "responseFormattingInstructions"]) {
    requiredText(value[field], `config.${field}`);
  }
  assert(requiredNumber(value.temperature, "config.temperature") === 0, "Generic CAD Agent temperature must be 0.");
  const cadTool = record(value.cadTool);
  assert(text(cadTool.sourceTypeId) === "cad-drawing-open-source" && text(cadTool.sourceId) === "source-cad-takeoff-open-source",
    "Generic CAD Agent must bind the governed open-source CAD connector.");
  assert(recordArray(cadTool.drawings).length > 0, "Generic CAD Agent must bind at least one governed drawing.");
  const governance = record(value.governance);
  assert(governance.citationsRequired === true && governance.approvalRequiredForWrites === true,
    "Generic CAD Agent must require citations and approval for writes.");
}

function agentScope(projectId, resourceId) {
  return { projectId, resourceId, resourceType: "runtime-agent", projectBinding: { projectId, resourceId, resourceType: "runtime-agent" } };
}
function scopeQuery(scope) { return new URLSearchParams({ projectId: scope.projectId, resourceId: scope.resourceId, resourceType: scope.resourceType }); }

async function request(path, options = {}) {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {})
  });
  if (!response.ok || (options.expectedStatus !== undefined && response.status !== options.expectedStatus)) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return record(response.body);
}

async function requestAgentTestRun(path, body) {
  const retryableStatuses = new Set([500, 502, 503, 504]);
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await platformSessionRequestJson(session, path, { method: "POST", body });
    if (response.ok) return record(response.body);
    if (!retryableStatuses.has(response.status) || attempt === 3) {
      throw new Error(`POST ${path} returned HTTP ${response.status} after ${attempt} attempt(s): ${JSON.stringify(response.body)}`);
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, attempt * 1_500));
  }
  throw new Error(`POST ${path} exhausted its bounded retry policy.`);
}

function agentSummary(value) {
  return {
    agentId: text(value.agentId),
    name: text(value.name),
    resourceId: text(value.resourceId),
    resourceType: text(value.resourceType),
    status: text(value.status),
    version: value.version,
    model: text(value.model),
    updatedAt: text(value.updatedAt),
    publishedAt: text(value.publishedAt)
  };
}
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
function assert(condition, message) { if (!condition) throw new Error(message); }
function requiredText(value, label) { const result = text(value); if (!result) throw new Error(`${label} is required.`); return result; }
function requiredNumber(value, label) { if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} is required.`); return value; }
function number(value) { const result = Number(value); return Number.isFinite(result) ? result : 0; }
function unique(values) { return [...new Set(values.filter(Boolean))]; }
function text(value) { return typeof value === "string" ? value.trim() : String(value ?? "").trim(); }
function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function recordArray(value) { return array(value).map(record).filter((item) => Object.keys(item).length); }
