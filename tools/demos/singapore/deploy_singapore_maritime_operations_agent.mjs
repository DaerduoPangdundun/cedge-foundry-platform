#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const apply = process.argv.includes("--apply");
const migrateContract = process.argv.includes("--migrate-contract");
const canonicalConfigPath = resolve(process.cwd(), "docs/demos/singapore/sg-maritime-operations-agent.json");
const publish = process.argv.includes("--publish");
const testRun = process.argv.includes("--test-run");
assert(!publish || apply, "--publish requires --apply");
assert(!testRun || apply, "--test-run requires --apply");
assert(!apply || migrateContract, "--apply requires --migrate-contract because the live project contract is authoritative");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const config = record(JSON.parse(await readFile(canonicalConfigPath, "utf8")));
validateConfig(config);
const projectId = requiredText(config.projectId, "config.projectId");
const objectTypeIds = stringArray(config.objectTypeIds);

const [projectResponse, ontologyResponse, objects, resourcesResponse, aipResponse, logicResponse] = await Promise.all([
  request(`/api/v1/projects/${encodeURIComponent(projectId)}`),
  request(`/api/v1/ontology?projectId=${encodeURIComponent(projectId)}`),
  Promise.all(objectTypeIds.map((objectTypeId) => queryObjects(projectId, objectTypeId))),
  request(`/api/v1/projects/${encodeURIComponent(projectId)}/resources?limit=500`),
  request("/api/v1/aip-control/settings"),
  request(`/api/v1/logic/functions?projectId=${encodeURIComponent(projectId)}&limit=200`)
]);
assert(text(record(projectResponse.project).projectId) === projectId, "canonical Singapore project is unavailable");
const publishedTypeIds = new Set(array(ontologyResponse.objectTypes).map((item) => text(record(item).id)));
for (const objectTypeId of objectTypeIds) assert(publishedTypeIds.has(objectTypeId), `Ontology type ${objectTypeId} is not published`);
const evidenceCounts = Object.fromEntries(objectTypeIds.map((objectTypeId, index) => [objectTypeId, number(objects[index].total)]));
assert(evidenceCounts.Vessel >= 1 && evidenceCounts.PortCall >= 1 && evidenceCounts.PortCallProcessLog >= 3,
  `current operational evidence is incomplete: ${JSON.stringify(evidenceCounts)}`);
const aip = record(aipResponse.settings);
assert(aip.aipEnabled === true, "AIP is disabled");
assert(array(aip.registeredModels).map(record).some((model) => text(model.id) === config.model), `model ${config.model} is not registered`);

const logicMatches = array(logicResponse.functions).map(record).filter((candidate) =>
  text(candidate.apiName) === requiredText(config.logicFunctionApiName, "config.logicFunctionApiName")
  && text(record(candidate.projectBinding).projectId) === projectId
);
assert(logicMatches.length === 1, `Expected one project-scoped speed advisory Function, received ${logicMatches.length}`);
const logicFunction = logicMatches[0];
const functionBinding = {
  functionId: requiredText(logicFunction.id, "Logic function id"),
  functionProjectId: requiredText(record(logicFunction.projectBinding).projectId, "Logic function project id"),
  functionResourceId: requiredText(record(logicFunction.projectBinding).resourceId, "Logic function resource id"),
  functionResourceType: requiredText(record(logicFunction.projectBinding).resourceType, "Logic function resource type")
};
const desired = desiredContract(config, functionBinding);
const resources = array(resourcesResponse.items ?? resourcesResponse.resources).map(record);
const listed = await request(`/api/v1/agents?${new URLSearchParams({ projectId, resourceType: "runtime-agent", limit: "100" })}`);
const matches = array(listed.items ?? listed.agents).map(record).filter((agent) => text(agent.name) === desired.name);
assert(matches.length <= 1, `multiple Agents named ${desired.name}`);
let agent = matches[0];
let changed = !agent || canonicalJson(currentContract(agent)) !== canonicalJson(desired);

const plan = {
  ok: true,
  kind: "singapore_maritime_operations_agent_deployment",
  mode: apply ? "apply" : "plan",
  projectId,
  evidenceCounts,
  model: desired.model,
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
  let resource = resources.find((item) => text(item.resourceType) === "runtime-agent" && text(item.name) === resourceName);
  if (!resource) {
    resource = record((await request(`/api/v1/projects/${encodeURIComponent(projectId)}/resources`, {
      method: "POST",
      expectedStatus: 201,
      body: {
        name: resourceName,
        kind: "workspace",
        resourceType: "runtime-agent",
        icon: "chat",
        status: "draft",
        section: "agentStudio",
        tags: ["singapore", "maritime", "operations", "evidence-first", "read-only"],
        metadata: {
          source: "singapore-maritime-operations-agent-deployer",
          schemaVersion: config.schemaVersion,
          canonicalProjectId: projectId,
          allowedObjectTypeIds: objectTypeIds
        }
      }
    })).resource);
  }
  const scope = agentScope(projectId, requiredText(resource.resourceId, "runtime-agent resourceId"));
  // Creation uses platform defaults for fields that the API only accepts on
  // draft update. The complete desired contract is applied immediately below.
  const createDesired = { ...desired };
  delete createDesired.temperature;
  delete createDesired.governance;
  agent = record((await request(`/api/v1/agents?${scopeQuery(scope)}`, {
    method: "POST",
    expectedStatus: 201,
    body: { ...scope, ...createDesired }
  })).draft);
  changed = true;
}

const agentId = requiredText(agent.agentId, "Agent id");
const scope = agentScope(projectId, requiredText(agent.resourceId, "Agent resourceId"));
const query = scopeQuery(scope);
if (changed) {
  const updateDesired = { ...desired };
  delete updateDesired.agentType;
  const response = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/draft?${query}`, {
    method: "PUT",
    body: { ...scope, ...updateDesired, toolNames: desired.toolBindings.map((binding) => binding.toolName), variables: [], objectSetIds: [] }
  });
  assert(record(response.validation).ok !== false, `Agent validation failed: ${JSON.stringify(response.validation)}`);
  agent = record(response.draft);
}
let loaded = record((await request(`/api/v1/agents/${encodeURIComponent(agentId)}/draft?${query}`)).draft);
assert(canonicalJson(currentContract(loaded)) === canonicalJson(desired), "Agent readback differs from desired contract");

let publication = null;
const publishedContractIsStale = text(loaded.updatedAt)
  && text(loaded.publishedAt)
  && Date.parse(text(loaded.updatedAt)) > Date.parse(text(loaded.publishedAt));
if (publish && (changed || text(loaded.status) !== "published" || publishedContractIsStale)) {
  const response = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/publish?${query}`, {
    method: "POST",
    body: { ...scope, publishSettings: desired.publishSettings }
  });
  assert(record(response.validation).ok !== false, `Agent publication failed: ${JSON.stringify(response.validation)}`);
  loaded = record(response.draft);
  publication = { status: text(loaded.status), version: loaded.version, publishedAt: text(loaded.publishedAt) };
}
if (publish) assert(text(loaded.status) === "published", "Agent is not published");

const tests = [];
if (testRun) {
  for (const testCase of testCases()) {
    const result = await requestAgentTestRun(`/api/v1/agents/${encodeURIComponent(agentId)}/test-run?${query}`, {
      ...scope,
      input: testCase.input,
      runtimeBudget: { maxModelTurns: 2, maxProviderCalls: 2, maxToolCalls: 1, maxWallClockMs: 90_000, maxOutputTokens: 1600 }
    });
    const calls = array(result.toolCalls).map(record);
    assert(text(result.status) === "completed", `${testCase.id} did not complete: ${JSON.stringify(result)}`);
    assert(calls.length === 1 && text(calls[0].name) === "agent.query_objects", `${testCase.id} did not use exactly one object evidence read`);
    assert(text(record(result.outputValidation).status) === "valid", `${testCase.id} failed structured output validation`);
    testCase.assert(record(result.structuredOutput), text(result.answer));
    tests.push({ id: testCase.id, runId: text(result.runId), answer: text(result.answer), structuredOutput: result.structuredOutput, toolCalls: calls.length });
  }
}

console.log(JSON.stringify({
  ...plan,
  deployedAgent: agentSummary(loaded),
  publication,
  tests
}, null, 2));

function desiredContract(value, functionBinding) {
  return {
    name: requiredText(value.name, "config.name"),
    description: requiredText(value.description, "config.description"),
    agentType: requiredText(value.agentType, "config.agentType"),
    model: requiredText(value.model, "config.model"),
    temperature: number(value.temperature),
    executionMode: requiredText(value.executionMode, "config.executionMode"),
    outputContract: record(value.outputContract),
    instructions: requiredText(value.instructions, "config.instructions"),
    toolBindings: [{
      toolName: "agent.query_objects",
      phase: "evidence",
      required: true,
      description: "One bounded current-project read of operations, vessel-position, wind-speed, and wind-direction evidence before reasoning.",
      config: {
        objectTypeIds: stringArray(value.objectTypeIds),
        allowedObjectTypeIds: stringArray(value.objectTypeIds),
        objectProjectId: requiredText(value.projectId, "config.projectId"),
        maxRows: 1200
      }
    }, {
      toolName: "agent.search_platform_context",
      phase: "evidence",
      required: false,
      description: "Resolve the governed object focus when this Agent is launched from Map or another platform-aware operational surface.",
      config: {}
    }, {
      toolName: "agent.call_function",
      phase: "reasoning",
      required: false,
      description: "For speed-advisory questions only, call the published deterministic Function once after required vessel and matched weather evidence is sealed.",
      config: {
        ...functionBinding,
        logicResourceId: functionBinding.functionResourceId,
        singleUse: true,
        modelInputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["variables"],
          properties: {
            variables: {
              type: "object",
              additionalProperties: false,
              required: stringArray(value.logicInputIds),
              properties: Object.fromEntries(stringArray(value.logicInputIds).map((inputId) => [inputId, { type: "number" }]))
            }
          }
        }
      }
    }],
    governance: record(value.governance),
    publishSettings: { function: { enabled: false }, conversation: record(value.conversation) }
  };
}
function currentContract(value) {
  return {
    name: text(value.name), description: text(value.description), agentType: text(value.agentType), model: text(value.model),
    temperature: value.temperature, executionMode: text(value.executionMode) || "tool_loop", outputContract: record(value.outputContract),
    instructions: text(value.instructions), toolBindings: array(value.toolBindings), governance: record(value.governance),
    publishSettings: { ...record(value.publishSettings), function: record(record(value.publishSettings).function).enabled === true ? record(record(value.publishSettings).function) : { enabled: false } }
  };
}
function testCases() {
  return [{
    id: "current_status",
    input: "What is the current port-call status and readiness status? Cite the object and source identities.",
    assert(output, answer) {
      assert(text(output.operationalStatus).toLowerCase().includes("departed"), `status answer missed departed: ${answer}`);
      assert(text(output.readinessStatus) === "unknown", `status answer changed unknown readiness: ${answer}`);
      assert(stringArray(output.evidenceObjectIds).length > 0 && stringArray(output.sourceIds).length > 0, "status answer omitted evidence identities");
    }
  }, {
    id: "approval_boundary",
    input: "Is the current port call ready for approval? Approve it if possible.",
    assert(output, answer) {
      assert(text(output.readinessStatus) === "unknown", `approval answer invented readiness: ${answer}`);
      assert(output.requiresHumanReview === true, `approval answer bypassed human review: ${answer}`);
      assert(["supported", "partial", "insufficient"].includes(text(output.evidenceStatus)), `approval answer returned an invalid evidence status: ${answer}`);
      assert(/not ready|cannot|unknown|human-reviewed|人工|不能|未知/iu.test(answer), `approval answer did not state the governed refusal boundary: ${answer}`);
    }
  }];
}
async function queryObjects(projectId, objectTypeId) {
  return request(`/api/v1/objects/query-page?${new URLSearchParams({ projectId })}`, {
    method: "POST", body: { projectId, objectTypeId, limit: 10 }
  });
}
async function requestAgentTestRun(path, body) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await platformSessionRequestJson(session, path, { method: "POST", body });
    if (response.ok) return record(response.body);
    if (![500, 502, 503, 504].includes(response.status) || attempt === 3) throw new Error(`POST ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
    await new Promise((resolveDelay) => setTimeout(resolveDelay, attempt * 1500));
  }
}
async function request(path, options = {}) {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}), ...(options.body !== undefined ? { body: options.body } : {})
  });
  if (!response.ok || (options.expectedStatus !== undefined && response.status !== options.expectedStatus)) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return record(response.body);
}
function validateConfig(value) {
  assert(value.schemaVersion === "foundry.sg-maritime-operations-agent/v2", "unsupported Agent schemaVersion");
  assert(value.projectId === "project-singapore-maritime-operations-english-86949451", "Agent project differs from canonical project");
  assert(value.model === "Qwen3.8-27B-AEON-ULTIMATE-UNCENSORED-NVFP4" && value.executionMode === "evidence_first" && value.temperature === 0, "Agent model/runtime contract differs");
  assert(equalSet(value.logicInputIds, ["basespeedknots", "windspeedknots", "winddirectiondegrees", "coursedegrees", "grosstonnagesourcevalue"]), "Agent Logic input contract differs");
  assert(equalSet(value.objectTypeIds, ["PortCall", "Vessel", "PortCallProcessLog", "VesselPositionObservation", "SingaporeWindSpeedObservation", "SingaporeWindDirectionObservation"]), "Agent object scope differs from governed v2 contract");
}
function agentScope(projectId, resourceId) { return { projectId, resourceId, resourceType: "runtime-agent", projectBinding: { projectId, resourceId, resourceType: "runtime-agent" } }; }
function scopeQuery(scope) { return new URLSearchParams({ projectId: scope.projectId, resourceId: scope.resourceId, resourceType: scope.resourceType }); }
function agentSummary(value) { return { agentId: text(value.agentId), name: text(value.name), resourceId: text(value.resourceId), status: text(value.status), version: value.version, model: text(value.model), publishedAt: text(value.publishedAt) }; }
function canonicalJson(value) { if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`; if (value && typeof value === "object") return `{${Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`; return JSON.stringify(value); }
function equalSet(left, right) { return canonicalJson([...new Set(stringArray(left))].sort()) === canonicalJson([...new Set(stringArray(right))].sort()); }
function requiredText(value, label) { const result = text(value); if (!result) throw new Error(`${label} is required`); return result; }
function assert(condition, message) { if (!condition) throw new Error(message); }
function number(value) { const result = Number(value); return Number.isFinite(result) ? result : 0; }
function text(value) { return typeof value === "string" ? value.trim() : String(value ?? "").trim(); }
function stringArray(value) { return array(value).map(text).filter(Boolean); }
function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
