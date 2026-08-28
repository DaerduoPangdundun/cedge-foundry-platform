#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";
import { ensureProjectDeploymentMembership } from "./hk_school_deployment_helpers.mjs";

type JsonRecord = Record<string, unknown>;

const configPath = resolve(process.cwd(), "docs/agents/hk-school-policy-agent-draft.json");
const apply = process.argv.includes("--apply");
const testRun = process.argv.includes("--test-run");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const config = record(JSON.parse(await readFile(configPath, "utf8")));
validateConfig(config);

const projectId = requiredText(config.projectId, "config.projectId");
await ensureProjectDeploymentMembership(request, projectId);
const objectTypeId = requiredText(config.knowledgeObjectTypeId, "config.knowledgeObjectTypeId");
const expectedKnowledgeRecords = requiredNumber(config.expectedKnowledgeRecords, "config.expectedKnowledgeRecords");
const clausesResponse = await request(
  `/api/v1/objects/query-page?includeDrafts=true&projectId=${encodeURIComponent(projectId)}`,
  { method: "POST", body: { projectId, objectTypeId, limit: 2_000 } }
);
const clauses = recordArray(clausesResponse.records);
if (requiredNumber(clausesResponse.total, "policy clause total") !== expectedKnowledgeRecords
  || clauses.length !== expectedKnowledgeRecords) {
  throw new Error(`Expected exactly ${expectedKnowledgeRecords} ${objectTypeId} records, received ${clauses.length}.`);
}
const sourceBindings = uniqueBindings(clauses.map(policyClause));
if (sourceBindings.length !== 1) {
  throw new Error(`${objectTypeId} must resolve to one governed Dataset binding; received ${sourceBindings.length}.`);
}
const sourceBinding = sourceBindings[0]!;
const content = renderKnowledge(clauses.map(policyClause));

const logicResponse = await request(`/api/v1/logic/functions?projectId=${encodeURIComponent(projectId)}&limit=200`);
const logicMatches = recordArray(logicResponse.functions).filter((item) =>
  text(item.apiName) === requiredText(config.logicFunctionApiName, "config.logicFunctionApiName")
  && text(record(item.projectBinding).projectId) === projectId
);
if (logicMatches.length !== 1) {
  throw new Error(`Expected one project-scoped published Logic function named ${text(config.logicFunctionApiName)}, received ${logicMatches.length}.`);
}
const logicFunction = logicMatches[0]!;
const functionId = requiredText(logicFunction.id, "Logic function id");
const functionBinding = {
  functionId,
  functionProjectId: requiredText(record(logicFunction.projectBinding).projectId, "Logic function project id"),
  functionResourceId: requiredText(record(logicFunction.projectBinding).resourceId, "Logic function resource id"),
  functionResourceType: requiredText(record(logicFunction.projectBinding).resourceType, "Logic function resource type")
};
const desired = desiredContract(config, sourceBinding, content, functionBinding);

const agentsResponse = await request(`/api/v1/agents?${new URLSearchParams({ projectId, resourceType: "runtime-agent", limit: "100" })}`);
const matches = recordArray(agentsResponse.agents).filter((item) => text(item.name) === requiredText(config.name, "config.name"));
if (matches.length > 1) throw new Error(`Multiple Agents named '${text(config.name)}' exist in ${projectId}.`);
let agent = matches[0];
const changed = !agent || canonicalJson(currentContract(agent)) !== canonicalJson(desired);
const plan = {
  ok: true,
  mode: apply ? "apply" : "plan",
  projectId,
  agent: agent ? agentSummary(agent) : null,
  changed,
  difference: agent && changed ? firstDifference(currentContract(agent), desired) : null,
  knowledge: {
    objectTypeId,
    records: clauses.length,
    resourceId: sourceBinding.resourceId,
    resourceType: sourceBinding.resourceType,
    datasetId: sourceBinding.datasetId,
    contentChars: content.length,
    generatedFromLiveDataset: true,
    retrievalDatasetId: requiredText(config.knowledgeMemoryDatasetId, "config.knowledgeMemoryDatasetId"),
    expectedOfficialKnowledgeRows: requiredNumber(config.expectedOfficialKnowledgeRows, "config.expectedOfficialKnowledgeRows"),
    expectedResearchCatalogDocuments: requiredNumber(config.expectedResearchCatalogDocuments, "config.expectedResearchCatalogDocuments")
  },
  logicFunction: { id: functionId, apiName: text(logicFunction.apiName), version: text(logicFunction.version) },
  willCreateOrUpdateDraft: apply && changed,
  willTestRun: apply && testRun,
  willPublish: false
};

if (!apply) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

if (!agent) {
  const resources = await request(`/api/v1/projects/${encodeURIComponent(projectId)}/resources?limit=500`);
  const resourceName = requiredText(config.resourceName, "config.resourceName");
  const resourceMatches = recordArray(resources.resources).filter((item) =>
    text(item.resourceType) === "runtime-agent" && text(item.name) === resourceName
  );
  if (resourceMatches.length > 1) throw new Error(`Multiple runtime-agent resources named '${resourceName}' exist in ${projectId}.`);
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
        metadata: {
          source: "hk-school-policy-agent-deployer",
          schemaVersion: text(config.schemaVersion),
          knowledgeObjectTypeId: objectTypeId
        }
      }
    });
    agentResource = record(createdResource.resource);
  }
  const createdResourceId = requiredText(agentResource.resourceId, "runtime-agent resource id");
  const createdScope = {
    projectId,
    resourceId: createdResourceId,
    resourceType: "runtime-agent",
    projectBinding: { projectId, resourceId: createdResourceId, resourceType: "runtime-agent" }
  };
  const created = await request(`/api/v1/agents?${new URLSearchParams({ projectId, resourceId: createdResourceId, resourceType: "runtime-agent" })}`, {
    method: "POST",
    expectedStatus: 201,
    body: {
      ...createdScope,
      name: desired.name,
      description: desired.description,
      agentType: desired.agentType,
      model: desired.model,
      instructions: desired.instructions,
      toolBindings: desired.toolBindings,
      publishSettings: desired.publishSettings
    }
  });
  agent = record(created.draft);
}
if (!agent) throw new Error("Agent create/list did not return a draft.");

const agentId = requiredText(agent.agentId, "Agent id");
const resourceId = requiredText(agent.resourceId, "Agent resource id");
const scope = {
  projectId,
  resourceId,
  resourceType: "runtime-agent",
  projectBinding: { projectId, resourceId, resourceType: "runtime-agent" }
};
const scopeQuery = new URLSearchParams({ projectId, resourceId, resourceType: "runtime-agent" });
if (changed) {
  const updated = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/draft?${scopeQuery}`, {
    method: "PUT",
    body: {
      ...scope,
      ...desired,
      toolNames: desired.toolBindings.map((binding) => binding.toolName),
      variables: [],
      objectSetIds: []
    }
  });
  if (record(updated.validation).ok === false) {
    throw new Error(`Agent draft validation failed: ${JSON.stringify(updated.validation)}`);
  }
  agent = record(updated.draft);
}

const loaded = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/draft?${scopeQuery}`);
agent = record(loaded.draft);
if (text(agent.status) !== "draft") throw new Error("Deployment must leave the school policy Agent in draft status.");
if (canonicalJson(currentContract(agent)) !== canonicalJson(desired)) {
  throw new Error("Agent draft readback differs from the source-derived desired contract.");
}

let testRunEvidence: JsonRecord | undefined;
if (testRun) {
  const result = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/test-run?${scopeQuery}`, {
    method: "POST",
    body: {
      ...scope,
      input: "家长询问：邮件中提到的新语言偏好可以直接写入 CRM 吗？请引用依据并说明是否需要人工审批。",
      runtimeBudget: { maxModelTurns: 4, maxProviderCalls: 4, maxToolCalls: 3, maxWallClockMs: 60_000 }
    }
  });
  const run = result;
  const persistedRunsResponse = await request(
    `/api/v1/agents/${encodeURIComponent(agentId)}/runs?${new URLSearchParams({
      projectId,
      resourceId,
      resourceType: "runtime-agent",
      limit: "20"
    })}`
  );
  const persistedRun = recordArray(persistedRunsResponse.runs)
    .find((candidate) => text(candidate.runId) === text(run.runId));
  if (!persistedRun) {
    throw new Error(`Agent test run ${text(run.runId)} was not readable from persisted run history.`);
  }
  const immediateToolCalls = recordArray(run.toolCalls);
  const persistedToolCalls = recordArray(persistedRun.toolCalls);
  testRunEvidence = {
    runId: text(run.runId),
    status: text(run.status),
    answer: text(run.answer),
    toolCalls: immediateToolCalls.length,
    persistedToolCalls: persistedToolCalls.length,
    persistedToolNames: persistedToolCalls.map((item) => text(item.name)).filter(Boolean),
    logicPreviewStatuses: immediateToolCalls.map((item) => text(record(record(item.resultPreview).preview).status)).filter(Boolean)
  };
  if (text(run.status) !== "completed" || !text(run.answer)
    || persistedToolCalls.length !== immediateToolCalls.length
    || persistedToolCalls.some((item, index) => text(item.name) !== text(immediateToolCalls[index]?.name))
    || array(testRunEvidence.logicPreviewStatuses).some((status) => status !== "completed")) {
    throw new Error(`Agent test run did not complete: ${JSON.stringify(testRunEvidence)}`);
  }
}

console.log(JSON.stringify({
  ...plan,
  deployedAgent: { ...agentSummary(agent), payloadVerified: true },
  ...(testRunEvidence ? { testRun: testRunEvidence } : {})
}, null, 2));

function desiredContract(config: JsonRecord, source: SourceBinding, content: string, functionBinding: Record<string, string>) {
  return {
    name: requiredText(config.name, "config.name"),
    description: requiredText(config.description, "config.description"),
    agentType: requiredText(config.agentType, "config.agentType"),
    model: requiredText(config.model, "config.model"),
    temperature: requiredNumber(config.temperature, "config.temperature"),
    instructions: [
      requiredText(config.instructions, "config.instructions"),
      requiredText(config.retrievalFallbackInstruction, "config.retrievalFallbackInstruction")
    ].join("\n"),
    toolBindings: [{
      toolName: "agent.search_long_turn_memory",
      description: "在自动检索缺少精确来源时，用简短且有区分度的主题词对当前项目受治理知识库进行一次聚焦检索。",
      config: {
        scope: "current_project",
        datasetId: requiredText(config.knowledgeMemoryDatasetId, "config.knowledgeMemoryDatasetId"),
        indexId: requiredText(config.knowledgeMemoryIndexId, "config.knowledgeMemoryIndexId"),
        limit: 8
      }
    }, {
      toolName: "agent.call_function",
      description: "将检索到的政策条款交给受治理 Logic。inputBindings 必须包含 question、audiencerole、retrievedpolicyclauses、retrievalmetadata 四个准确键。",
      config: {
        ...functionBinding,
        logicResourceId: functionBinding.functionResourceId
      }
    }],
    governance: record(config.governance),
    publishSettings: {
      function: { enabled: false },
      conversation: record(config.conversation),
      knowledgeSources: [{
        sourceType: "dataset",
        sourceId: source.datasetId,
        title: "受治理学校政策条款",
        projectId: requiredText(config.projectId, "config.projectId"),
        resourceId: source.resourceId,
        resourceType: source.resourceType,
        description: `Deployment-time projection from ${source.objectTypeId}; source ${source.sourceId}; sync ${source.syncId}.`,
        content
      }],
      retrievalContexts: [{
        contextId: "hk-school-governed-knowledge",
        sourceType: "long_turn_memory",
        title: "香港学校受治理知识检索",
        mode: "relevant_chunks",
        projectId: requiredText(config.projectId, "config.projectId"),
        datasetId: requiredText(config.knowledgeMemoryDatasetId, "config.knowledgeMemoryDatasetId"),
        collectionName: requiredText(config.knowledgeMemoryCollectionName, "config.knowledgeMemoryCollectionName"),
        vectorNamespace: requiredText(config.knowledgeMemoryVectorNamespace, "config.knowledgeMemoryVectorNamespace"),
        indexId: requiredText(config.knowledgeMemoryIndexId, "config.knowledgeMemoryIndexId"),
        limit: 12,
        scoreThreshold: 0,
        maxContextChars: 20000
      }]
    }
  };
}

function currentContract(agent: JsonRecord) {
  return {
    name: text(agent.name),
    description: text(agent.description),
    agentType: text(agent.agentType),
    model: text(agent.model),
    temperature: agent.temperature,
    instructions: text(agent.instructions),
    toolBindings: array(agent.toolBindings),
    governance: record(agent.governance),
    publishSettings: normalizedPublishSettings(record(agent.publishSettings))
  };
}

function normalizedPublishSettings(settings: JsonRecord): JsonRecord {
  const functionSettings = record(settings.function);
  return {
    ...settings,
    function: functionSettings.enabled === true ? functionSettings : { enabled: false }
  };
}

interface PolicyClause {
  clauseId: string;
  policyId: string;
  heading: string;
  content: string;
  appliesToRoles: string;
  citationLabel: string;
  synthetic: boolean;
  requiresHumanReview: boolean;
  sourceId: string;
  syncId: string;
  datasetId: string;
  resourceId: string;
  resourceType: string;
  objectTypeId: string;
}

interface SourceBinding {
  sourceId: string;
  syncId: string;
  datasetId: string;
  resourceId: string;
  resourceType: string;
  objectTypeId: string;
}

function policyClause(value: JsonRecord): PolicyClause {
  const properties = record(value.properties);
  const source = record(value.source);
  const syncIds = stringArray(source.syncIds);
  return {
    clauseId: requiredText(properties.clauseId, "SchoolPolicyClause.clauseId"),
    policyId: requiredText(properties.policyId, "SchoolPolicyClause.policyId"),
    heading: requiredText(properties.heading, "SchoolPolicyClause.heading"),
    content: requiredText(properties.content, "SchoolPolicyClause.content"),
    appliesToRoles: requiredText(properties.appliesToRoles, "SchoolPolicyClause.appliesToRoles"),
    citationLabel: requiredText(properties.citationLabel, "SchoolPolicyClause.citationLabel"),
    synthetic: requiredBoolean(properties.synthetic, "SchoolPolicyClause.synthetic"),
    requiresHumanReview: requiredBoolean(properties.requiresHumanReview, "SchoolPolicyClause.requiresHumanReview"),
    sourceId: requiredText(source.dataConnectionSourceId, "SchoolPolicyClause source id"),
    syncId: requiredText(syncIds[0], "SchoolPolicyClause sync id"),
    datasetId: requiredText(source.dataSourceId, "SchoolPolicyClause dataset id"),
    resourceId: requiredText(properties.resourceId, "SchoolPolicyClause resource id"),
    resourceType: requiredText(properties.resourceType, "SchoolPolicyClause resource type"),
    objectTypeId: requiredText(value.objectTypeId, "SchoolPolicyClause object type")
  };
}

function uniqueBindings(clauses: PolicyClause[]): SourceBinding[] {
  const map = new Map<string, SourceBinding>();
  for (const clause of clauses) {
    const binding = {
      sourceId: clause.sourceId,
      syncId: clause.syncId,
      datasetId: clause.datasetId,
      resourceId: clause.resourceId,
      resourceType: clause.resourceType,
      objectTypeId: clause.objectTypeId
    };
    map.set(canonicalJson(binding), binding);
  }
  return [...map.values()];
}

function renderKnowledge(clauses: PolicyClause[]): string {
  return clauses
    .sort((left, right) => `${left.policyId}:${left.clauseId}`.localeCompare(`${right.policyId}:${right.clauseId}`))
    .map((clause) => [
      `## ${clause.heading}`,
      `policyId: ${clause.policyId}`,
      `clauseId: ${clause.clauseId}`,
      `citationLabel: ${clause.citationLabel}`,
      `appliesToRoles: ${clause.appliesToRoles}`,
      `synthetic: ${clause.synthetic}`,
      `requiresHumanReview: ${clause.requiresHumanReview}`,
      `content: ${clause.content}`
    ].join("\n"))
    .join("\n\n");
}

function validateConfig(config: JsonRecord): void {
  if (text(config.schemaVersion) !== "foundry.hk-school-policy-agent/v3") throw new Error("Unsupported Agent config schemaVersion.");
  for (const field of ["projectId", "resourceName", "name", "description", "agentType", "model", "knowledgeObjectTypeId", "logicFunctionApiName", "instructions", "retrievalFallbackInstruction", "knowledgeMemoryDatasetId", "knowledgeMemoryCollectionName", "knowledgeMemoryVectorNamespace", "knowledgeMemoryIndexId"]) {
    requiredText(config[field], `config.${field}`);
  }
  if (requiredNumber(config.expectedOfficialKnowledgeRows, "config.expectedOfficialKnowledgeRows") < 1) throw new Error("Expected official knowledge rows must be positive.");
  if (requiredNumber(config.expectedResearchCatalogDocuments, "config.expectedResearchCatalogDocuments") < 1) throw new Error("Expected research catalog documents must be positive.");
  if (requiredNumber(config.temperature, "config.temperature") !== 0) throw new Error("School policy Agent temperature must be 0.");
  const governance = record(config.governance);
  if (governance.citationsRequired !== true || governance.approvalRequiredForWrites !== true) {
    throw new Error("School policy Agent must require citations and write approval.");
  }
}

async function request(path: string, options: { method?: string; body?: unknown; expectedStatus?: number } = {}) {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {})
  });
  if (!response.ok || (options.expectedStatus !== undefined && response.status !== options.expectedStatus)) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return record(response.body);
}

function agentSummary(agent: JsonRecord) {
  return {
    agentId: text(agent.agentId),
    name: text(agent.name),
    resourceId: text(agent.resourceId),
    resourceType: text(agent.resourceType),
    status: text(agent.status),
    version: agent.version,
    model: text(agent.model)
  };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as JsonRecord).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function firstDifference(left: unknown, right: unknown, path = "agent"): string {
  if (canonicalJson(left) === canonicalJson(right)) return "none";
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return `${path}.length (${left.length} != ${right.length})`;
    for (let index = 0; index < left.length; index += 1) {
      const nested = firstDifference(left[index], right[index], `${path}[${index}]`);
      if (nested !== "none") return nested;
    }
  }
  if (left && right && typeof left === "object" && typeof right === "object"
    && !Array.isArray(left) && !Array.isArray(right)) {
    const keys = [...new Set([...Object.keys(left as JsonRecord), ...Object.keys(right as JsonRecord)])].sort();
    for (const key of keys) {
      const nested = firstDifference((left as JsonRecord)[key], (right as JsonRecord)[key], `${path}.${key}`);
      if (nested !== "none") return nested;
    }
  }
  return `${path} (${JSON.stringify(left)} != ${JSON.stringify(right)})`;
}

function requiredText(value: unknown, label: string): string {
  const result = text(value);
  if (!result) throw new Error(`${label} is required.`);
  return result;
}

function requiredNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} is required.`);
  return value;
}

function requiredBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${label} is required.`);
  return value;
}

function text(value: unknown): string { return typeof value === "string" ? value.trim() : ""; }
function array(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function record(value: unknown): JsonRecord { return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {}; }
function recordArray(value: unknown): JsonRecord[] { return array(value).map(record).filter((item) => Object.keys(item).length > 0); }
function stringArray(value: unknown): string[] { return array(value).map(text).filter(Boolean); }
