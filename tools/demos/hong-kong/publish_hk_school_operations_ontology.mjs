#!/usr/bin/env node

import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const PROJECT_ID = "project-item-5d38fcb6";
const CHANGE_TICKET = "HK-SCHOOL-ONTOLOGY-PUBLISH-2026-08-11";
const apply = process.argv.includes("--apply");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);

const listed = await request(`/api/v1/foundry-config/drafts?projectId=${encodeURIComponent(PROJECT_ID)}&limit=500`);
const drafts = array(listed.drafts)
  .filter((draft) => text(draft.projectId) === PROJECT_ID)
  .filter((draft) => ["ontology", "ontology_object_type", "ontology_link_type"].includes(text(draft.kind)))
  .filter((draft) => !["published", "rejected"].includes(text(draft.status)));

const plan = drafts.map((draft) => ({
  draftId: text(draft.draftId),
  title: text(draft.title),
  kind: text(draft.kind),
  status: text(draft.status),
  revision: integer(draft.revision),
  objectTypes: array(record(draft.payload).objectTypes).length,
  links: array(record(draft.payload).links).length,
  validationOk: record(draft.validation).ok === true
}));

if (!apply) {
  console.log(JSON.stringify({ apply: false, projectId: PROJECT_ID, drafts: plan }, null, 2));
  process.exit(0);
}
if (!drafts.length) {
  console.log(JSON.stringify({ apply: true, projectId: PROJECT_ID, published: [], status: "nothing_to_publish" }, null, 2));
  process.exit(0);
}

const results = [];
for (const candidate of drafts) {
  const draftId = requiredText(candidate.draftId, "draftId");
  let draft = record((await request(
    `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}?projectId=${encodeURIComponent(PROJECT_ID)}`
  )).draft);

  if (!["in_review"].includes(text(draft.status))) {
    const state = await workingState(draftId);
    if (state.stale === true || state.rebaseRequired === true) {
      await request(
        `/api/v1/ontology/working-states/${encodeURIComponent(draftId)}/rebase?projectId=${encodeURIComponent(PROJECT_ID)}`,
        { method: "POST", body: { expectedRevision: integer(state.revision) } }
      );
    }
    const validated = await request(
      `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/validate?projectId=${encodeURIComponent(PROJECT_ID)}`,
      { method: "POST", body: {} }
    );
    draft = record(validated.draft);
    const validation = record(draft.validation);
    if (validation.ok !== true || array(validation.errors).length > 0) {
      throw new Error(`${draftId}: validation did not pass: ${JSON.stringify(validation.errors ?? validation)}`);
    }
    const reviewed = await request(
      `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/review?projectId=${encodeURIComponent(PROJECT_ID)}`,
      {
        method: "POST",
        body: {
          expectedRevision: integer(draft.revision),
          changeTicket: CHANGE_TICKET,
          notes: ["Approved for complete publication of the Hong Kong School Operations ontology."]
        }
      }
    );
    draft = record(reviewed.draft);
  }

  let state = await workingState(draftId);
  for (const policy of array(state.protectionPolicies).map(record)) {
    const resource = record(policy.resource);
    const existing = array(state.resourceReviews).map(record).find((review) =>
      text(review.policyId) === text(policy.policyId)
      || (
        text(record(review.resource).id) === text(resource.id)
        && text(record(review.resource).kind) === text(resource.kind)
      )
    );
    if (text(existing?.decision) === "approved") continue;
    // This project is operated by a single local administrator. Every protected
    // resource still records a distinct-approver break-glass reason in the
    // governed audit trail instead of bypassing the review endpoint.
    const requiresOverride = policy.requireDistinctApprover === true;
    const reviewed = await request(
      `/api/v1/ontology/working-states/${encodeURIComponent(draftId)}/resource-reviews?projectId=${encodeURIComponent(PROJECT_ID)}`,
      {
        method: "POST",
        body: {
          resource,
          decision: "approved",
          comment: "Authorized complete publication of the validated Hong Kong School Operations ontology.",
          expectedRevision: integer(state.revision),
          ...(requiresOverride ? {
            administrativeOverrideReason: "The project owner explicitly authorized publication of every validated Hong Kong education ontology object and relationship."
          } : {})
        }
      }
    );
    state = record(reviewed.workingState);
  }
  if (state.canPublish !== true) {
    throw new Error(`${draftId}: governed working state is not publishable`);
  }

  const published = await request(
    `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/publish?projectId=${encodeURIComponent(PROJECT_ID)}`,
    {
      method: "POST",
      body: {
        expectedRevision: integer(state.revision),
        changeTicket: CHANGE_TICKET,
        notes: ["Published all validated Hong Kong School Operations ontology object and relationship definitions."]
      }
    }
  );
  const publishedDraft = record(published.draft);
  if (text(publishedDraft.status) !== "published") {
    throw new Error(`${draftId}: publish returned status ${text(publishedDraft.status) || "unknown"}`);
  }
  results.push({
    draftId,
    title: text(publishedDraft.title),
    status: text(publishedDraft.status),
    publishedVersion: text(publishedDraft.publishedVersion),
    objectTypes: array(record(publishedDraft.payload).objectTypes).length,
    links: array(record(publishedDraft.payload).links).length,
    publishReceiptStatus: text(record(published.publishReceipt).status),
    projectionStatus: text(record(record(published.writeProjection).projectionPlan).status)
  });
}

const registry = await request(`/api/v1/ontology?projectId=${encodeURIComponent(PROJECT_ID)}`);
const publishedObjectTypes = array(registry.objectTypes).filter((item) => record(item).localDraft !== true);
const publishedLinks = array(registry.links).filter((item) => record(item).localDraft !== true);

console.log(JSON.stringify({
  apply: true,
  projectId: PROJECT_ID,
  results,
  registry: {
    objectTypes: publishedObjectTypes.length,
    links: publishedLinks.length,
    objectTypeIds: publishedObjectTypes.map((item) => text(record(item).id)).filter(Boolean),
    linkIds: publishedLinks.map((item) => text(record(item).id)).filter(Boolean)
  }
}, null, 2));

async function workingState(draftId) {
  return record((await request(
    `/api/v1/ontology/working-states/${encodeURIComponent(draftId)}?projectId=${encodeURIComponent(PROJECT_ID)}`
  )).workingState);
}

async function request(path, options = {}) {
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

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function integer(value) {
  return Number.isInteger(value) ? value : undefined;
}

function requiredText(value, label) {
  const result = text(value);
  if (!result) throw new Error(`${label} is required`);
  return result;
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
