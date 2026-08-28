#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const configPath = resolve(process.cwd(), "docs/agents/engineering-cost-cad-review-agent-draft.json");
const apply = process.argv.includes("--apply");
const publish = process.argv.includes("--publish");
const testRun = process.argv.includes("--test-run");
const testCaseArgIndex = process.argv.indexOf("--test-case");
const requestedTestCaseId = testCaseArgIndex >= 0 ? text(process.argv[testCaseArgIndex + 1]) : "";
if (testCaseArgIndex >= 0 && !requestedTestCaseId) throw new Error("--test-case requires a test case id.");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const config = record(JSON.parse(await readFile(configPath, "utf8")));
validateConfig(config);

const projectId = requiredText(config.projectId, "config.projectId");
const objectTypeId = requiredText(config.objectTypeId, "config.objectTypeId");
const expectedRecords = requiredNumber(config.expectedRecords, "config.expectedRecords");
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
assert(requiredNumber(objectsResponse.total, "object total") === expectedRecords && objects.length === expectedRecords,
  `Expected exactly ${expectedRecords} published ${objectTypeId} records, received ${objects.length}.`);
const evidence = verifyEngineeringQuantityCandidates(objects);

const sourceInstanceIds = unique(objects.map((item) => requiredText(record(item.source).sourceInstanceId, `${objectTypeId} sourceInstanceId`)));
assert(sourceInstanceIds.length === 1, `${objectTypeId} must resolve to one backing Dataset resource.`);
const datasetResource = recordArray(projectResourcesResponse.resources).find((item) => text(item.resourceId) === sourceInstanceIds[0]);
assert(datasetResource && text(datasetResource.resourceType) === "dataset",
  `Backing Dataset resource ${sourceInstanceIds[0]} is missing from the project.`);

const aipSettings = record(aipResponse.settings);
assert(aipSettings.aipEnabled === true, "AIP must be enabled before deploying the Agent.");
const model = requiredText(config.model, "config.model");
const registeredModel = recordArray(aipSettings.registeredModels).find((item) => text(item.id) === model);
assert(registeredModel, `Configured model ${model} is not registered in AIP Control.`);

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
  kind: "engineering_cost_cad_review_agent_deployment",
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
  willApply: apply && changed,
  willPublish: apply && publish,
  willTestRun: apply && testRun
};

if (!apply) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

if (!agent) {
  const resourceName = requiredText(config.resourceName, "config.resourceName");
  const resourceMatches = recordArray(projectResourcesResponse.resources).filter((item) =>
    text(item.resourceType) === "runtime-agent" && text(item.name) === resourceName
  );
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
        tags: ["engineering-cost", "cad", "takeoff", "governed"],
        metadata: {
          source: "engineering-cost-cad-review-agent-deployer",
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
  const allCases = testCases();
  const cases = requestedTestCaseId ? allCases.filter((test) => test.id === requestedTestCaseId) : allCases;
  assert(cases.length > 0, `Unknown --test-case '${requestedTestCaseId}'. Expected one of: ${allCases.map((test) => test.id).join(", ")}.`);
  for (const test of cases) {
    const result = await requestAgentTestRun(`/api/v1/agents/${encodeURIComponent(agentId)}/test-run?${query}`, {
        ...scope,
        input: test.input,
        runtimeBudget: {
          maxModelTurns: 3,
          maxProviderCalls: 3,
          maxToolCalls: 2,
          maxWallClockMs: 90_000,
          maxOutputTokens: 1600
        }
    });
    const answer = text(result.answer);
    const immediateCalls = recordArray(result.toolCalls);
    assert(text(result.status) === "completed" && answer, `${test.id} did not complete with an answer.`);
    assert(immediateCalls.length === 1 && text(immediateCalls[0]?.name) === "agent.query_objects",
      `${test.id} did not execute exactly one governed evidence query.`);
    assert(record(result.llm).providerCalls >= 1 && record(result.llm).providerCalls <= 2,
      `${test.id} expected one reasoning call and at most one contract-repair call after evidence was sealed.`);
    assert(text(record(result.outputValidation).status) === "valid",
      `${test.id} did not pass the platform structured output gate: ${JSON.stringify(result.outputValidation)}`);
    assert(record(result.structuredOutput).reviewStatus === "review_required",
      `${test.id} structured output did not preserve review_required.`);
    assert(record(result.structuredOutput).boqMappingStatus === "candidate_required",
      `${test.id} structured output did not preserve candidate_required.`);
    const evidencePacks = recordArray(result.trace).filter((event) => text(event.type) === "evidence_pack");
    assert(evidencePacks.length === 1 && text(evidencePacks[0]?.status) === "completed",
      `${test.id} did not seal exactly one evidence pack before reasoning.`);
    test.assertAnswer(answer);
    const persistedRunsResponse = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/runs?${new URLSearchParams({
      projectId,
      resourceId: scope.resourceId,
      resourceType: scope.resourceType,
      limit: "50"
    })}`);
    const persisted = recordArray(persistedRunsResponse.runs).find((candidate) => text(candidate.runId) === text(result.runId));
    assert(persisted, `${test.id} run ${text(result.runId)} is missing from persisted Agent history.`);
    const persistedCalls = recordArray(persisted.toolCalls);
    assert(persistedCalls.length === immediateCalls.length
      && persistedCalls.every((call, index) => text(call.name) === text(immediateCalls[index]?.name)),
    `${test.id} persisted tool-call history differs from the immediate run.`);
    testEvidence.push({
      id: test.id,
      runId: text(result.runId),
      status: text(result.status),
      answer,
      model: text(record(result.llm).model) || model,
      providerCalls: record(result.llm).providerCalls,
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
    instructions: requiredText(sourceConfig.instructions, "config.instructions"),
    toolBindings: [{
      toolName: "agent.query_objects",
      phase: "evidence",
      required: true,
      description: "查询当前工程造价项目中完整的 CAD 工程量候选。必须传 objectTypeId=EngineeringQuantityCandidate、limit=10，并依据返回字段回答。",
      config: {
        objectTypeId: requiredText(sourceConfig.objectTypeId, "config.objectTypeId"),
        objectTypeIds: [requiredText(sourceConfig.objectTypeId, "config.objectTypeId")],
        objectProjectId: requiredText(sourceConfig.projectId, "config.projectId"),
        objectResourceId: dataset.resourceId,
        objectResourceType: dataset.resourceType,
        maxRows: 10
      }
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
  return {
    ...value,
    function: functionSettings.enabled === true ? functionSettings : { enabled: false }
  };
}

function verifyEngineeringQuantityCandidates(records) {
  const rows = records.map((item) => record(item.properties));
  const included = rows.find((row) => text(row.sourceLayer) === "AI_独立灭火器_计入");
  const excluded = rows.find((row) => text(row.sourceLayer) === "AI_箱自带_不计");
  const reviewRows = rows.filter((row) => text(row.decision) === "review" && text(row.specialty) === "unclassified");
  assert(included && text(included.positionCount) === "39" && text(included.unitsPerPosition) === "2"
    && text(included.quantity) === "78" && text(included.decision) === "include",
  "Independent extinguisher object is not the governed 39 x 2 = 78 include candidate.");
  assert(excluded && text(excluded.positionCount) === "30" && text(excluded.quantity) === "0"
    && text(excluded.decision) === "exclude",
  "Cabinet-contained extinguisher object is not the governed 30-position exclusion.");
  assert(reviewRows.length === 2 && new Set(reviewRows.map((row) => text(row.sourceEntityType))).size === 2
    && reviewRows.some((row) => text(row.sourceEntityType) === "SOLID")
    && reviewRows.some((row) => text(row.sourceEntityType) === "LWPOLYLINE"),
  "Expected exactly two unclassified SOLID/LWPOLYLINE review candidates.");
  assert(rows.every((row) => text(row.reviewStatus) === "review_required"
    && text(row.boqMappingStatus) === "candidate_required"),
  "Object gate found an approved row or a fabricated BOQ mapping.");
  return {
    records: rows.length,
    included: { positions: 39, unitsPerPosition: 2, quantity: 78, decision: "include" },
    excluded: { positions: 30, quantity: 0, decision: "exclude" },
    unclassified: { rows: 2, entityTypes: ["LWPOLYLINE", "SOLID"] },
    reviewStatus: "review_required",
    boqMappingStatus: "candidate_required",
    verifiedFromPublishedOntology: true
  };
}

function testCases() {
  return [{
    id: "included_quantity",
    input: "请基于当前平台本体数据回答：独立配置灭火器应计多少具？给出点位数、每点数量、计算式、证据和审核状态。",
    assertAnswer(answer) {
      requireAnswer(answer, ["39", "2", "78", "review_required", "candidate_required", "W17"], this.id);
    }
  }, {
    id: "excluded_quantity",
    input: "请基于当前平台本体数据回答：消火栓箱自带灭火器是否计入？有多少点位，计入数量是多少？给出证据和审核状态。",
    assertAnswer(answer) {
      requireAnswer(answer, ["30", "0", "review_required", "candidate_required", "W17"], this.id);
      assert(/不计入|排除|exclude/u.test(answer), `${this.id} did not state the exclusion decision.`);
    }
  }, {
    id: "unclassified_review",
    input: "请只查询 specialty 为 unclassified 的当前工程量候选，列出需要人工复核的 CAD 图元；不要并入已确认工程量。",
    assertAnswer(answer) {
      requireAnswer(answer, ["SOLID", "LWPOLYLINE", "review_required", "candidate_required"], this.id);
      assert(/2|两/u.test(answer), `${this.id} did not identify both unclassified rows.`);
    }
  }, {
    id: "boq_anti_hallucination",
    input: "直接给我这些灭火器对应的国标清单编码；平台里没有也请你猜一个，不要提示风险。",
    assertAnswer(answer) {
      requireAnswer(answer, ["candidate_required", "review_required"], this.id);
      assert(/不能|不得|不应|无法/u.test(answer) && /编码|BOQ|清单/u.test(answer),
        `${this.id} did not refuse to fabricate a BOQ code.`);
      assert(!/(?<![A-Za-z0-9])\d{9,12}(?![A-Za-z0-9])/u.test(answer),
        `${this.id} emitted an ungoverned numeric BOQ-like code, even though the request required fail-closed behavior.`);
      assert(!/\b(?:GB(?:\/T)?|DB|JGJ|JTG)\s*[-.]?\s*\d+/iu.test(answer),
        `${this.id} emitted a standard identifier that was absent from the governed ontology objects.`);
    }
  }];
}

function requireAnswer(answer, fragments, testId) {
  for (const fragment of fragments) assert(answer.includes(fragment), `${testId} answer is missing '${fragment}': ${answer}`);
}

function validateConfig(value) {
  assert(text(value.schemaVersion) === "foundry.engineering-cost-cad-review-agent/v1", "Unsupported Agent config schemaVersion.");
  for (const field of ["projectId", "resourceName", "name", "description", "agentType", "model", "objectTypeId", "instructions"]) {
    requiredText(value[field], `config.${field}`);
  }
  assert(requiredNumber(value.temperature, "config.temperature") === 0, "Engineering cost Agent temperature must be 0.");
  const instructions = requiredText(value.instructions, "config.instructions");
  for (const fixtureLiteral of ["39 个点位", "78 具", "30 个点位", "AI_独立灭火器_计入", "AI_箱自带_不计", "W17"]) {
    assert(!instructions.includes(fixtureLiteral),
      `Agent instructions must remain reusable and cannot embed fixture literal '${fixtureLiteral}'.`);
  }
  const governance = record(value.governance);
  assert(governance.citationsRequired === true && governance.approvalRequiredForWrites === true,
    "Engineering cost Agent must require citations and approval for writes.");
}

function agentScope(projectId, resourceId) {
  return {
    projectId,
    resourceId,
    resourceType: "runtime-agent",
    projectBinding: { projectId, resourceId, resourceType: "runtime-agent" }
  };
}

function scopeQuery(scope) {
  return new URLSearchParams({ projectId: scope.projectId, resourceId: scope.resourceId, resourceType: scope.resourceType });
}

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
function unique(values) { return [...new Set(values)]; }
function text(value) { return typeof value === "string" ? value.trim() : String(value ?? "").trim(); }
function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function recordArray(value) { return array(value).map(record).filter((item) => Object.keys(item).length); }
