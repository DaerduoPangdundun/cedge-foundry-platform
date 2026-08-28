#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const PROJECT_ID = "project-singapore-maritime-operations-english-86949451";
const DEFINITION_PATH = resolve(process.cwd(), "docs/logic/singapore-maritime-weather-adjusted-speed-advisory.json");
const apply = process.argv.includes("--apply");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const definition = record(JSON.parse(await readFile(DEFINITION_PATH, "utf8")));
const apiName = requiredText(definition.apiName, "definition.apiName");

const [draftsResponse, functionsResponse] = await Promise.all([
  request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/logic?limit=100`),
  request(`/api/v1/logic/functions?projectId=${encodeURIComponent(PROJECT_ID)}&limit=200`)
]);
const existingDrafts = array(draftsResponse.drafts).map(record).filter(
  (draft) => text(record(draft.definition).apiName) === apiName
);
assert(existingDrafts.length <= 1, `multiple Logic drafts use apiName ${apiName}`);
const existingDraft = existingDrafts[0];
const published = array(functionsResponse.functions).map(record).find(
  (candidate) => text(candidate.apiName) === apiName
);
const plan = {
  ok: true,
  kind: "singapore_maritime_speed_advisory_logic_deployment",
  mode: apply ? "apply" : "plan",
  projectId: PROJECT_ID,
  apiName,
  existingDraftId: text(existingDraft?.draftId) || null,
  existingFunctionId: text(published?.id) || null
};

if (!apply) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

const preview = await request(`/api/v1/logic/previews?projectId=${encodeURIComponent(PROJECT_ID)}`, {
  method: "POST",
  body: {
    function: definition,
    input: {
      basespeedknots: 12,
      windspeedknots: 20,
      winddirectiondegrees: 90,
      coursedegrees: 90,
      grosstonnagesourcevalue: 10000
    }
  }
});
assert(text(record(preview.run).status) === "completed", `Logic preview failed: ${JSON.stringify(preview)}`);
assert(Number(record(record(preview.run).outputs).variableResult) === 10.4,
  `Logic preview returned an unexpected advisory: ${JSON.stringify(preview)}`);

const saved = await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/logic`, {
  method: "POST",
  expectedStatus: existingDraft ? 200 : 201,
  body: {
    ...(existingDraft ? {
      draftId: requiredText(existingDraft.draftId, "existing draftId"),
      resourceId: requiredText(existingDraft.resourceId, "existing resourceId")
    } : {
      resourceName: "SG Maritime Operational Speed Advisory"
    }),
    status: "publish_ready",
    title: definition.title,
    definition,
    config: { executionScope: "project", retention: "last_10000" },
    inputDrafts: {},
    validationProblems: [],
    actor: "singapore-maritime-speed-advisory-deployer"
  }
});
const savedDraft = record(saved.draft);
assert(text(savedDraft.status) === "publish_ready", `Logic publication failed: ${JSON.stringify(savedDraft)}`);
assert(text(savedDraft.publishedFunctionId), `Logic has no published Function id: ${JSON.stringify(savedDraft)}`);

const verified = await request(`/api/v1/logic/functions?projectId=${encodeURIComponent(PROJECT_ID)}&limit=200`);
const matched = array(verified.functions).map(record).find((candidate) => text(candidate.apiName) === apiName);
assert(matched, `published Logic ${apiName} is not visible in the project registry`);

console.log(JSON.stringify({
  ...plan,
  preview: {
    runId: text(record(preview.run).runId),
    outputs: record(record(preview.run).outputs),
    llmBlocks: record(record(preview.run).audit).llmBlocks,
    toolCalls: record(record(preview.run).audit).toolCalls
  },
  publishedFunction: {
    id: text(matched.id),
    apiName: text(matched.apiName),
    version: text(matched.version),
    resourceId: text(record(matched.projectBinding).resourceId)
  }
}, null, 2));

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
function requiredText(value, label) { const result = text(value); if (!result) throw new Error(`${label} is required`); return result; }
function assert(condition, message) { if (!condition) throw new Error(message); }
function text(value) { return typeof value === "string" ? value.trim() : String(value ?? "").trim(); }
function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
