#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";
import { parseOntologyBlueprintImport } from "../../../apps/foundry-web/src/features/ontology/import-blueprint/OntologyBlueprintImportModel.ts";

type JsonRecord = Record<string, unknown>;

const blueprintPath = resolve(
  process.cwd(),
  "docs/demos/hong-kong-school/ontology-blueprints/hk-education-school-operations-ontology-blueprint-2026-08-08.json"
);
const apply = process.argv.includes("--apply");
const rejectStaleDrafts = process.argv.includes("--reject-stale-drafts");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const blueprint = JSON.parse(await readFile(blueprintPath, "utf8")) as JsonRecord;
const projectId = requiredText(blueprint.projectId, "blueprint.projectId");
const objects = recordArray(blueprint.objects);
const links = recordArray(blueprint.links);
const targetObjectIds = new Set(objects.map((object) => requiredText(object.apiName, "objects[].apiName")));
const targetLinkIds = new Set(links.map((link) => requiredText(link.apiName, "links[].apiName")));

const [mirrorResponse, ontologyResponse, draftsResponse] = await Promise.all([
  request(`/api/v1/data-connection/source-mirror-runs?projectId=${encodeURIComponent(projectId)}&limit=500`),
  request(`/api/v1/ontology?projectId=${encodeURIComponent(projectId)}`),
  request(`/api/v1/foundry-config/drafts?projectId=${encodeURIComponent(projectId)}&limit=500`)
]);

const mirrorRuns = recordArray(mirrorResponse.runs ?? mirrorResponse.items);
const resolvedBindings = objects.map((object) => bindCurrentMirror(object, mirrorRuns));
const ontologyObjectTypes = recordArray(ontologyResponse.objectTypes);
const ontologyLinks = recordArray(ontologyResponse.links);
const ontologySourceMappings = recordArray(ontologyResponse.sourceMappings);
const pendingDrafts = recordArray(draftsResponse.drafts).filter((draft) =>
  !new Set(["published", "rejected"]).has(text(draft.status))
);

const preview = parseOntologyBlueprintImport(JSON.stringify(blueprint), {
  projectId,
  existingObjectTypes: ontologyObjectTypes as never[],
  existingLinkTypes: ontologyLinks as never[],
  existingSourceMappings: ontologySourceMappings as never[],
  pendingObjectTypeIds: [],
  pendingLinkTypeIds: []
});
const overlappingDrafts = pendingDrafts.filter((draft) => draftConflicts(draft, targetObjectIds, targetLinkIds));
const desiredDrafts = overlappingDrafts.filter((draft) =>
  text(draft.kind) === "ontology"
  && canonicalJson(record(draft.payload)) === canonicalJson(preview.draft.payload)
);
if (desiredDrafts.length > 1) {
  throw new Error(`Multiple identical pending Ontology drafts exist: ${desiredDrafts.map((draft) => text(draft.draftId)).join(", ")}`);
}
const existingDesiredDraft = desiredDrafts[0];
const conflictingDrafts = overlappingDrafts.filter((draft) => draft !== existingDesiredDraft);
const nonStaleConflicts = conflictingDrafts.filter((draft) =>
  !isObsoleteMirrorBoundDraft(draft) && !isPriorHongKongSchoolDemoDraft(draft)
);

if (nonStaleConflicts.length) {
  throw new Error(
    `Ontology deployment conflicts with non-stale pending drafts: ${nonStaleConflicts.map((draft) => text(draft.draftId)).join(", ")}`
  );
}

const plan = {
  ok: true,
  mode: apply ? "apply" : "plan",
  projectId,
  blueprintVersion: text(blueprint.version),
  sources: resolvedBindings,
  summary: preview.summary,
  existingDesiredDraft: existingDesiredDraft ? {
    draftId: text(existingDesiredDraft.draftId),
    status: text(existingDesiredDraft.status),
    revision: number(existingDesiredDraft.revision),
    title: text(existingDesiredDraft.title)
  } : null,
  staleDrafts: conflictingDrafts.map((draft) => ({
    draftId: text(draft.draftId),
    status: text(draft.status),
    revision: number(draft.revision),
    title: text(draft.title)
  })),
  willRejectStaleDrafts: apply && rejectStaleDrafts && conflictingDrafts.length > 0,
  willCreateDraft: apply && !existingDesiredDraft,
  willRequestReview: false,
  willPublish: false
};

if (!apply) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}
if (existingDesiredDraft) {
  console.log(JSON.stringify({
    ...plan,
    reusedDraft: {
      draftId: requiredText(existingDesiredDraft.draftId, "existing desired draft id"),
      status: text(existingDesiredDraft.status),
      revision: number(existingDesiredDraft.revision),
      validationOk: record(existingDesiredDraft.validation).ok === true || existingDesiredDraft.validationOk === true,
      warnings: array(record(existingDesiredDraft.validation).warnings).map(issueMessage)
    }
  }, null, 2));
  process.exit(0);
}
if (conflictingDrafts.length && !rejectStaleDrafts) {
  throw new Error(
    "Obsolete mirror-bound drafts must be rejected before replacement. Re-run with --apply --reject-stale-drafts after reviewing the plan."
  );
}

const rejectedDraftIds: string[] = [];
for (const draft of conflictingDrafts) {
  const draftId = requiredText(draft.draftId, "stale draft id");
  const rejected = await request(
    `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/reject?projectId=${encodeURIComponent(projectId)}`,
    {
      method: "POST",
      body: {
        expectedStatus: requiredText(draft.status, "stale draft status"),
        expectedRevision: number(draft.revision),
        notes: [
          "Superseded because Data Connection source mirror run IDs were used where materialized project Dataset resource IDs are required.",
          `Replacement blueprint ${text(blueprint.version)} resolves bindings from current completed mirror runs.`
        ]
      }
    }
  );
  rejectedDraftIds.push(requiredText(record(rejected.draft).draftId, "rejected draft id"));
}

const createdResponse = await request("/api/v1/foundry-config/drafts", {
  method: "POST",
  expectedStatus: 201,
  body: {
    kind: "ontology",
    title: preview.draft.title,
    projectId,
    payload: preview.draft.payload,
    notes: [
      `Ontology blueprint ${preview.draft.id} deployed by the Hong Kong school operations system tool.`,
      "Data Connection bindings were resolved from current completed mirror runs.",
      "The draft was created and validated only; review and publication remain human-controlled."
    ]
  }
});
const createdDraft = record(createdResponse.draft);
const draftId = requiredText(createdDraft.draftId, "created draft id");
const validationResponse = await request(
  `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/validate?projectId=${encodeURIComponent(projectId)}`,
  { method: "POST", body: {} }
);
const validatedDraft = record(validationResponse.draft);
const validation = record(validationResponse.validation);

console.log(JSON.stringify({
  ...plan,
  rejectedDraftIds,
  createdDraft: {
    draftId,
    status: text(validatedDraft.status),
    revision: number(validatedDraft.revision),
    validationOk: validation.ok === true,
    errors: array(validation.errors).map(issueMessage),
    warningCount: array(validation.warnings).length,
    warnings: array(validation.warnings).map(issueMessage)
  }
}, null, 2));

if (validation.ok !== true) process.exitCode = 2;

function bindCurrentMirror(object: JsonRecord, runs: JsonRecord[]) {
  const objectId = requiredText(object.apiName, "objects[].apiName");
  const source = record(object.source);
  if (source.kind !== "data_connection_output") return { objectId, kind: text(source.kind) };
  const sourceId = requiredText(source.sourceId, `${objectId}.source.sourceId`);
  const matching = runs
    .filter((run) => text(run.sourceId) === sourceId && text(run.status) === "completed")
    .sort((left, right) => timestamp(right.completedAt ?? right.updatedAt) - timestamp(left.completedAt ?? left.updatedAt));
  const run = matching[0];
  if (!run) throw new Error(`${objectId} has no completed mirror run for configured source ${sourceId}.`);
  const resourceId = requiredText(run.resourceId, `${objectId} mirror resourceId`);
  if (text(run.resourceType) !== "dataset") throw new Error(`${objectId} mirror output is not a project Dataset resource.`);
  const targetDatasetId = requiredText(run.targetDatasetId, `${objectId} mirror targetDatasetId`);
  const expectedDatasetId = `dataset:${projectId}:${resourceId}`;
  if (targetDatasetId !== expectedDatasetId) {
    throw new Error(`${objectId} mirror target ${targetDatasetId} does not match ${expectedDatasetId}.`);
  }
  source.resourceId = resourceId;
  source.deploymentStatus = "deployed";
  object.source = source;
  return { objectId, sourceId, resourceId, targetDatasetId, status: "completed" };
}

function draftConflicts(draft: JsonRecord, objectIds: Set<string>, linkIds: Set<string>): boolean {
  const payload = record(draft.payload);
  return recordArray(payload.objectTypes).some((item) => objectIds.has(text(item.id)))
    || recordArray(payload.links).some((item) => linkIds.has(text(item.id)));
}

function isObsoleteMirrorBoundDraft(draft: JsonRecord): boolean {
  const objectTypes = recordArray(record(draft.payload).objectTypes);
  return objectTypes.length > 0 && objectTypes.every((objectType) => {
    const sourceBlueprint = record(objectType.sourceBlueprint);
    if (text(sourceBlueprint.resourceId).startsWith("source-mirror:")) return true;
    return array(objectType.dataSources).some((value) => {
      const decoded = decodeURIComponent(String(value));
      return decoded.includes(":source-mirror:");
    });
  });
}

function isPriorHongKongSchoolDemoDraft(draft: JsonRecord): boolean {
  if (text(draft.kind) !== "ontology" || !text(draft.title).startsWith("Hong Kong Education Market blueprint ")) return false;
  const payload = record(draft.payload);
  const draftObjectIds = new Set(recordArray(payload.objectTypes).map((item) => text(item.id)).filter(Boolean));
  const draftLinkIds = new Set(recordArray(payload.links).map((item) => text(item.id)).filter(Boolean));
  const knownLegacyObjectIds = new Set([
    "OfficialSchoolDirectoryRecord"
  ]);
  return draftObjectIds.size > 0
    && [...draftObjectIds].every((id) => targetObjectIds.has(id) || knownLegacyObjectIds.has(id))
    && [...draftLinkIds].every((id) => targetLinkIds.has(id));
}

async function request(path: string, options: { method?: string; body?: unknown; expectedStatus?: number } = {}) {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {})
  });
  const expectedStatus = options.expectedStatus ?? 200;
  if (!response.ok || response.status !== expectedStatus) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return record(response.body);
}

function issueMessage(value: unknown): string {
  return text(record(value).message) || String(value);
}

function timestamp(value: unknown): number {
  const parsed = Date.parse(text(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function requiredText(value: unknown, label: string): string {
  const result = text(value);
  if (!result) throw new Error(`${label} is required.`);
  return result;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function number(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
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
