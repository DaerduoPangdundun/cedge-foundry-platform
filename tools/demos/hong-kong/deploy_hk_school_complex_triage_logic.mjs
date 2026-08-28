#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const projectId = "project-item-5d38fcb6";
const apply = process.argv.includes("--apply");
const definition = JSON.parse(await readFile(resolve(process.cwd(), "docs/logic/hk-school-triage-complex-admissions-case.json"), "utf8"));
const apiName = required(definition.apiName, "definition.apiName");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const registry = await request(`/api/v1/logic/functions?projectId=${encodeURIComponent(projectId)}&limit=200`);
const matches = array(registry.functions).filter((candidate) => text(candidate.apiName) === apiName);
if (matches.length > 1) throw new Error(`Expected at most one ${apiName} function, received ${matches.length}.`);
const existing = matches[0];

if (!apply || existing) {
  console.log(JSON.stringify({ ok: true, kind: "hk_school_complex_triage_logic_deployment", mode: apply ? "apply" : "plan", projectId, apiName, existing: existing ?? null, changed: false }, null, 2));
  process.exit(0);
}

const created = await request(`/api/v1/projects/${encodeURIComponent(projectId)}/logic`, {
  method: "POST",
  body: {
    resourceName: "Triage Complex Admissions Case",
    status: "publish_ready",
    title: definition.title,
    definition,
    config: { executionScope: "project", retention: "last_10000" },
    inputDrafts: {},
    validationProblems: []
  }
});
if (!text(created.draft?.publishedFunctionId) || text(created.draft?.status) !== "publish_ready") {
  throw new Error(`Complex triage Logic draft was not published: ${JSON.stringify(created.draft)}`);
}
const verified = await request(`/api/v1/logic/functions?projectId=${encodeURIComponent(projectId)}&limit=200`);
const matched = array(verified.functions).find((candidate) => text(candidate.apiName) === apiName);
if (!matched) throw new Error(`Published Logic ${apiName} was not visible in the project registry.`);
console.log(JSON.stringify({ ok: true, kind: "hk_school_complex_triage_logic_deployment", mode: "apply", projectId, apiName, changed: true, functionId: text(matched.id), version: text(matched.version), resourceId: text(matched.projectBinding?.resourceId) }, null, 2));

async function request(path, init = {}) {
  const response = await platformSessionRequestJson(session, path, init);
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path} failed (${response.status}): ${JSON.stringify(response.body)}`);
  return response.body;
}
function array(value) { return Array.isArray(value) ? value : []; }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
function required(value, label) { const selected = text(value); if (!selected) throw new Error(`${label} is required.`); return selected; }
