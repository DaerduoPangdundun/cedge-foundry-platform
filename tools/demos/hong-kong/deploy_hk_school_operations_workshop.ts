#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";
import { normalizeWorkshopDraftPayload } from "../../../packages/shared/src/workshop.js";

type JsonRecord = Record<string, unknown>;

const draftId = "hk-school-operations-workshop";
const projectId = "project-item-5d38fcb6";
const blueprintPath = resolve(process.cwd(), "docs/workshop/hk-school-operations-workshop-draft.json");
const apply = process.argv.includes("--apply");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const EXPECTED_OBJECT_TOTALS: Record<string, number> = {
  families: 24,
  "support-profiles": 24,
  communications: 48,
  applications: 24,
  "application-evidence": 120,
  "crm-proposals": 72,
  "policy-documents": 5,
  "policy-clauses": 9,
  "official-school-records": 71,
  "audio-review-proposals": 2,
  "complex-cases": 4,
  "complex-case-evidence": 5
};

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const blueprintText = await readFile(blueprintPath, "utf8");
const blueprint = record(JSON.parse(blueprintText));
const payload = normalizeWorkshopDraftPayload(blueprint, { strict: true });
if (payload.id !== draftId) throw new Error(`Workshop blueprint id must be ${draftId}.`);
const title = payload.name;
const purpose = requiredText(payload.description, "blueprint.description");

const rootVariables = payload.variables.filter((variable) => variable.definition.kind === "ontology_object_set");
const previewObjectTypes = uniqueStrings(rootVariables.flatMap((variable) =>
  variable.type.kind === "object_set" ? variable.type.objectTypeIds : []
));

const objectAvailability = await Promise.all(previewObjectTypes.map(async (objectTypeId) => {
  const variable = rootVariables.find((item) =>
    item.type.kind === "object_set" && item.type.objectTypeIds.includes(objectTypeId)
  );
  const response = await request(
    `/api/v1/objects/query-page?includeDrafts=true&projectId=${encodeURIComponent(projectId)}`,
    {
      method: "POST",
      body: { projectId, objectTypeId, limit: 2_000 }
    }
  );
  const actualObjectTypeId = requiredText(response.objectTypeId, `${objectTypeId} query objectTypeId`);
  const total = requiredNumber(response.total, `${objectTypeId} query total`);
  if (actualObjectTypeId !== objectTypeId) {
    throw new Error(`${objectTypeId} preview resolved as ${actualObjectTypeId}.`);
  }
  const expectedTotal = variable ? EXPECTED_OBJECT_TOTALS[variable.id] : undefined;
  if (expectedTotal !== undefined && total !== expectedTotal) {
    throw new Error(`${objectTypeId} expected exactly ${expectedTotal} records but resolved ${total}.`);
  }
  const records = recordArray(response.records);
  if (records.some((item) => text(item.objectTypeId) !== objectTypeId)) {
    throw new Error(`${objectTypeId} preview returned records projected as a different semantic object type.`);
  }
  return { objectTypeId, total, recordCount: records.length };
}));

const listResponse = await request(`/api/v1/workshop/drafts?projectId=${encodeURIComponent(projectId)}`);
const matchingDrafts = recordArray(listResponse.drafts).filter((draft) => text(draft.draftId) === draftId);
if (matchingDrafts.length > 1) {
  throw new Error(`Multiple ${draftId} records exist in project ${projectId}; refusing ambiguous deployment.`);
}
const existing = matchingDrafts[0];
const existingResourceId = text(existing?.resourceId);
if (existing && (!existingResourceId || text(existing.resourceType) !== "runtime-workshop")) {
  throw new Error(`Existing ${draftId} is not bound to a runtime-workshop project resource.`);
}

const saveBody = {
  appId: draftId,
  resourceName: title,
  title,
  purpose,
  draft: payload
};
const changed = !existing
  || text(existing.title) !== title
  || text(existing.purpose) !== purpose
  || canonicalJson(record(existing.payload)) !== canonicalJson(payload);
const plan = {
  ok: true,
  mode: apply ? "apply" : "plan",
  projectId,
  draftId,
  existing: existing ? {
    resourceId: existingResourceId,
    version: requiredNumber(existing.version, "existing draft version"),
    updatedAt: text(existing.updatedAt)
  } : null,
  changed,
  summary: {
    variables: payload.variables.length,
    widgets: payload.widgets.length,
    pages: payload.layout.pages.length,
    events: payload.events.length
  },
  validatedDraftObjects: objectAvailability,
  totalRecords: objectAvailability.reduce((sum, item) => sum + item.total, 0),
  willSaveDraft: apply && changed,
  willRequestPublishApproval: false,
  willPublish: false
};

if (!apply) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

let saved = existing;
if (changed) {
  const scope = new URLSearchParams({ projectId, resourceType: "runtime-workshop" });
  if (existingResourceId) scope.set("resourceId", existingResourceId);
  const saveResponse = await request(
    `/api/v1/workshop/drafts/${encodeURIComponent(draftId)}?${scope.toString()}`,
    { method: "PUT", body: saveBody }
  );
  saved = record(saveResponse.draft);
}
if (!saved) throw new Error("Workshop draft was not saved.");

const resourceId = requiredText(saved.resourceId, "saved draft resourceId");
const readScope = new URLSearchParams({ projectId, resourceId, resourceType: "runtime-workshop" });
const loadedResponse = await request(
  `/api/v1/workshop/drafts/${encodeURIComponent(draftId)}?${readScope.toString()}`
);
const loaded = record(loadedResponse.draft);
if (text(loaded.draftId) !== draftId || text(loaded.projectId) !== projectId
  || text(loaded.resourceId) !== resourceId || text(loaded.resourceType) !== "runtime-workshop") {
  throw new Error("Workshop draft readback does not match the requested project resource binding.");
}
if (canonicalJson(record(loaded.payload)) !== canonicalJson(payload)) {
  throw new Error(`Workshop draft readback payload differs from the validated blueprint at ${firstDifference(record(loaded.payload), payload)}.`);
}

console.log(JSON.stringify({
  ...plan,
  savedDraft: {
    draftId,
    resourceId,
    resourceType: text(loaded.resourceType),
    version: requiredNumber(loaded.version, "saved draft version"),
    updatedAt: text(loaded.updatedAt),
    payloadVerified: true
  }
}, null, 2));

async function request(path: string, options: { method?: string; body?: unknown } = {}) {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {})
  });
  if (!response.ok) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return record(response.body);
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as JsonRecord)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function firstDifference(left: unknown, right: unknown, path = "payload"): string {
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
    const keys = uniqueStrings([...Object.keys(left as JsonRecord), ...Object.keys(right as JsonRecord)]).sort();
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

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function recordArray(value: unknown): JsonRecord[] {
  return array(value).map(record).filter((item) => Object.keys(item).length > 0);
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}
