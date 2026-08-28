#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import { normalizeWorkshopDraftPayload } from "../../../packages/shared/src/workshop.js";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson,
} from "../../lib/platform_authenticated_api.mjs";

type JsonRecord = Record<string, unknown>;

const PROJECT_ID = "project-singapore-maritime-operations-english-86949451";
const DRAFT_ID = "singapore-maritime-machinery-operations";
const RESOURCE_TYPE = "runtime-workshop";
const BLUEPRINT_PATH = resolve(
  process.cwd(),
  "tools/demos/singapore/blueprints/sg-maritime-machinery-workshop.json",
);
const apply = process.argv.includes("--apply");
const apiBase = (
  process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790"
).replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const authenticated = record(await request("/api/v1/auth/session"));
const authenticatedUser = record(authenticated.user ?? authenticated.session);
const blueprint = record(JSON.parse(await readFile(BLUEPRINT_PATH, "utf8")));
const title = requiredText(blueprint.name, "blueprint.name");
const purpose = requiredText(blueprint.description, "blueprint.description");
if (requiredText(blueprint.id, "blueprint.id") !== DRAFT_ID) {
  throw new Error(`Workshop blueprint id must be ${DRAFT_ID}.`);
}
const project = record(
  (await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}`)).project,
);
if (text(project.projectId) !== PROJECT_ID) {
  throw new Error(`Singapore Maritime project ${PROJECT_ID} is unavailable.`);
}
const drafts = recordArray(
  (
    await request(
      `/api/v1/workshop/drafts?projectId=${encodeURIComponent(PROJECT_ID)}`,
    )
  ).drafts,
);
const matches = drafts.filter((draft) => text(draft.draftId) === DRAFT_ID);
if (matches.length > 1)
  throw new Error(`Multiple ${DRAFT_ID} drafts exist; refusing ambiguity.`);
const existing = matches[0];
const projectResources = recordArray(
  (
    await request(
      `/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources?limit=500&resourceType=${RESOURCE_TYPE}`,
    )
  ).resources,
);
const matchingResources = projectResources.filter(
  (resource) => text(record(resource.metadata).appId) === DRAFT_ID,
);
if (matchingResources.length > 1) {
  throw new Error(
    `Multiple ${DRAFT_ID} Workshop resources exist; refusing ambiguity.`,
  );
}
const existingResource = matchingResources[0];

if (!apply) {
  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: "plan",
        projectId: PROJECT_ID,
        projectName: project.name,
        authenticatedUserId: authenticatedUser.userId,
        draftId: DRAFT_ID,
        existing: existing
          ? {
              resourceId: existing.resourceId,
              version: existing.version,
              updatedAt: existing.updatedAt,
            }
          : null,
        existingResourceId: existingResource?.resourceId ?? null,
        machineryResourceId: recordArray(blueprint.widgets).find(
          (widget) => text(widget.kind) === "machineryOverview",
        )?.configuration && record(recordArray(blueprint.widgets).find(
          (widget) => text(widget.kind) === "machineryOverview",
        )?.configuration).machineryResourceId,
        destructiveChanges: [],
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

let resourceId =
  text(existing?.resourceId) || text(existingResource?.resourceId);
if (!resourceId) {
  const created = await request(
    `/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources`,
    {
      method: "POST",
      expectedStatus: 201,
      body: {
        name: title,
        kind: "workspace",
        resourceType: RESOURCE_TYPE,
        icon: "dashboard",
        status: "active",
        section: "workshop",
        metadata: { source: "workshop", appId: DRAFT_ID },
      },
    },
  );
  resourceId = requiredText(record(created.resource).resourceId, "resourceId");
}

const existingPortCallVariable = recordArray(
  record(existing?.payload).variables,
).find((variable) => text(variable.id) === "port-calls");
let objectSetId = text(record(existingPortCallVariable?.definition).savedObjectSetId);
let objectSet: JsonRecord | undefined;
if (objectSetId) {
  const loaded = await request(
    `/api/v1/object-sets/saved/${encodeURIComponent(objectSetId)}?objectIdsLimit=100&projectId=${encodeURIComponent(PROJECT_ID)}`,
    { expectedStatuses: [200, 404] },
  );
  objectSet = loaded.objectSet ? record(loaded.objectSet) : undefined;
  if (!objectSet) objectSetId = "";
}
if (!objectSetId) {
  const savedSets = recordArray(
    (
      await request(
        `/api/v1/object-sets/saved?limit=500&projectId=${encodeURIComponent(PROJECT_ID)}&resourceId=${encodeURIComponent(resourceId)}&resourceType=${RESOURCE_TYPE}`,
      )
    ).objectSets,
  );
  const matchingSets = savedSets.filter(
    (candidate) =>
      text(candidate.name) === "Singapore governed port calls" &&
      text(candidate.objectTypeId) === "PortCall",
  );
  if (matchingSets.length > 1) {
    throw new Error(
      "Multiple canonical Singapore PortCall ObjectSets exist; refusing ambiguity.",
    );
  }
  if (matchingSets[0]) {
    objectSet = matchingSets[0];
    objectSetId = requiredText(objectSet.objectSetId, "saved ObjectSet id");
  }
}
if (!objectSetId) {
  const saved = await request(
    `/api/v1/object-sets/save?projectId=${encodeURIComponent(PROJECT_ID)}`,
    {
      method: "POST",
      body: {
        name: "Singapore governed port calls",
        description:
          "Root-process ObjectSet for the Singapore Maritime Machinery Overview.",
        owner: "workshop",
        projectId: PROJECT_ID,
        resourceId,
        resourceType: RESOURCE_TYPE,
        query: { projectId: PROJECT_ID, objectTypeId: "PortCall", limit: 100 },
        securityPolicyId: "workshop-default",
      },
    },
  );
  objectSet = record(saved.objectSet);
  objectSetId = requiredText(objectSet.objectSetId, "saved ObjectSet id");
}
if (text(objectSet?.objectTypeId) !== "PortCall") {
  throw new Error("Workshop root ObjectSet did not resolve as PortCall.");
}
if (number(objectSet?.total) < 1) {
  throw new Error("Workshop root PortCall ObjectSet is empty.");
}

const payloadText = JSON.stringify(blueprint).replaceAll(
  "__PORT_CALL_OBJECT_SET_ID__",
  objectSetId,
);
const payload = normalizeWorkshopDraftPayload(JSON.parse(payloadText), {
  strict: true,
});
const machineryWidget = payload.widgets.find(
  (widget) => widget.kind === "machineryOverview",
);
const machineryOutputVariableIds = Object.values(machineryWidget?.outputs ?? {})
  .map((binding) => text(binding.variableId));
const requiredMachineryOutputVariableIds = [
  "machinery-selection",
  "machinery-readiness-selection",
];
if (!machineryWidget || requiredMachineryOutputVariableIds.some(
  (variableId) => !machineryOutputVariableIds.includes(variableId),
)) {
  throw new Error(
    "Singapore Machinery Workshop must expose one dynamic output for PortCall and one for DecisionCase.",
  );
}
const scope = new URLSearchParams({
  projectId: PROJECT_ID,
  resourceId,
  resourceType: RESOURCE_TYPE,
});
const existingIsCurrent = existing
  && text(existing.resourceId) === resourceId
  && canonicalJson(record(existing.payload)) === canonicalJson(payload);
const saved = existingIsCurrent
  ? existing
  : record(
      (
        await request(
          `/api/v1/workshop/drafts/${encodeURIComponent(DRAFT_ID)}?${scope.toString()}`,
          {
            method: "PUT",
            body: {
              appId: DRAFT_ID,
              resourceName: title,
              title,
              purpose,
              draft: payload,
            },
          },
        )
      ).draft,
    );
const loaded = record(
  (
    await request(
      `/api/v1/workshop/drafts/${encodeURIComponent(DRAFT_ID)}?${scope.toString()}`,
    )
  ).draft,
);
if (
  text(loaded.resourceId) !== resourceId ||
  canonicalJson(record(loaded.payload)) !== canonicalJson(payload)
) {
  throw new Error(
    "Workshop draft readback differs from the canonical blueprint.",
  );
}

const approvalInventory = recordArray(
  (
    await request(
      `/api/v1/workshop/drafts/${encodeURIComponent(DRAFT_ID)}/publish-approval?${scope.toString()}`,
    )
  ).approvals,
);
let approval = approvalInventory.find(
  (candidate) => text(candidate.status) === "approved",
) ?? approvalInventory.find((candidate) => text(candidate.status) === "pending");
if (!approval) {
  const approvalResponse = await request(
    `/api/v1/workshop/drafts/${encodeURIComponent(DRAFT_ID)}/publish-approval?${scope.toString()}`,
    {
      method: "POST",
      expectedStatuses: [200, 422],
      body: {
        notes:
          "Independent review of the governed Singapore Maritime Machinery application.",
      },
    },
  );
  if (approvalResponse.__status === 422) {
    throw new Error(
      `Workshop approval validation failed: ${JSON.stringify(approvalResponse.validation ?? approvalResponse)}`,
    );
  }
  approval = record(approvalResponse.approval);
}
const approvalId = requiredText(approval.approvalId, "Workshop approval id");
let published: JsonRecord = {};
if (text(approval.status) === "approved") {
  published = await request(
    `/api/v1/workshop/drafts/${encodeURIComponent(DRAFT_ID)}/publish?${scope.toString()}`,
    {
      method: "POST",
      body: {
        approvalId,
        notes: "Publish after independent governance approval.",
      },
    },
  );
}

console.log(
  JSON.stringify(
    {
      ok: true,
      mode: "apply",
      projectId: PROJECT_ID,
      projectName: project.name,
      authenticatedUserId: authenticatedUser.userId,
      draftId: DRAFT_ID,
      resourceId,
      draftVersion: saved.version,
      objectSet: {
        objectSetId,
        objectTypeId: objectSet.objectTypeId,
        total: objectSet.total,
      },
      widget: {
        kind: "machineryOverview",
        machineryResourceId: payload.widgets.find(
          (widget) => widget.kind === "machineryOverview",
        )?.configuration.machineryResourceId,
        inputVariableId: "port-calls",
        outputVariableIds: [
          "machinery-selection",
          "machinery-readiness-selection",
        ],
      },
      publish: {
        status: published.__status === 200 ? "published" : "approval_pending",
        approvalId,
        approvalStatus: approval.status,
        ...(published.__status === 200 ? { published: published.published } : {}),
      },
    },
    null,
    2,
  ),
);

async function request(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    expectedStatus?: number;
    expectedStatuses?: number[];
  } = {},
): Promise<JsonRecord> {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {}),
  });
  const expected = options.expectedStatuses ?? [options.expectedStatus ?? 200];
  if (!expected.includes(response.status)) {
    throw new Error(
      `${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`,
    );
  }
  return { ...record(response.body), __status: response.status };
}

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

function recordArray(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(record) : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function requiredText(value: unknown, label: string): string {
  const normalized = text(value);
  if (!normalized) throw new Error(`${label} is required.`);
  return normalized;
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as JsonRecord)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
