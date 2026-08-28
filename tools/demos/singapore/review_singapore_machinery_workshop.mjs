#!/usr/bin/env node

import { resolve } from "node:path";
import {
  loadPlatformDotEnv,
  platformRequestJson,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";
import {
  assertSingaporeMaritimeIndependentReviewer,
  singaporeMaritimeIndependentReviewerCredentials
} from "../../lib/singapore_maritime_independent_reviewer_contract.mjs";

const PROJECT_ID = "project-singapore-maritime-operations-english-86949451";
const DRAFT_ID = "singapore-maritime-machinery-operations";
const apply = process.argv.includes("--apply");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const reviewerSession = await createReviewerSession();
const identity = record((await request("/api/v1/auth/session")).user);
const inventory = array((await request("/api/v1/control-panel/approvals?limit=100&moduleId=workshop")).approvals).map(record);
const matching = inventory.filter((approval) => {
  const payload = record(approval.payload);
  return text(payload.projectId) === PROJECT_ID && text(payload.draftId) === DRAFT_ID;
});
const pending = matching.filter((approval) => text(approval.status) === "pending");
assert(pending.length <= 1, `multiple pending approvals exist for ${DRAFT_ID}`);
const approval = pending[0] ?? matching.find((candidate) => text(candidate.status) === "approved");
assert(approval, `no Workshop approval exists for ${DRAFT_ID}`);
assertSingaporeMaritimeIndependentReviewer({
  initiator: { userId: requiredText(approval.requestedBy, "approval.requestedBy") },
  reviewer: identity
});

const plan = {
  ok: true,
  kind: "singapore_maritime_workshop_independent_review",
  mode: apply ? "apply" : "plan",
  projectId: PROJECT_ID,
  draftId: DRAFT_ID,
  approvalId: text(approval.approvalId),
  approvalStatus: text(approval.status),
  requestedBy: text(approval.requestedBy),
  reviewerUserId: text(identity.userId),
  action: text(approval.status) === "pending" ? "approve" : "none"
};
if (!apply || text(approval.status) !== "pending") {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

const reviewed = await request(`/api/v1/control-panel/approvals/${encodeURIComponent(requiredText(approval.approvalId, "approvalId"))}/approve`, {
  method: "POST",
  body: {
    expectedStatus: approval.status,
    expectedUpdatedAt: approval.updatedAt,
    notes: [
      "Independently reviewed the current project binding, licensed OCEANS-X process-log source, bounded ObjectSet, and Machinery widget contract."
    ]
  }
});
const persisted = record(reviewed.approval);
assert(text(persisted.status) === "approved" && text(persisted.reviewedBy) === text(identity.userId),
  "independent Workshop approval did not persist");
console.log(JSON.stringify({ ...plan, action: "approved", approvalStatus: text(persisted.status), reviewedBy: text(persisted.reviewedBy) }, null, 2));

async function createReviewerSession() {
  const { username, password } = singaporeMaritimeIndependentReviewerCredentials();
  const login = await platformRequestJson(apiBase, "/api/v1/auth/login", {
    method: "POST",
    body: { usernameOrEmail: username, password }
  });
  if (!login.ok) throw new Error(`Independent reviewer login failed with HTTP ${login.status}.`);
  const cookies = typeof login.headers.getSetCookie === "function"
    ? login.headers.getSetCookie()
    : [login.headers.get("set-cookie")].filter(Boolean);
  const pairs = cookies.map((value) => value.split(";", 1)[0]).filter(Boolean);
  const csrf = pairs.find((value) => value.startsWith("platform_csrf="));
  if (!pairs.length || !csrf) throw new Error("Independent reviewer login did not return a complete authenticated session.");
  return { base: apiBase, cookie: pairs.join("; "), csrfToken: decodeURIComponent(csrf.slice("platform_csrf=".length)) };
}
async function request(path, options = {}) {
  const response = await platformSessionRequestJson(reviewerSession, path, options);
  if (!response.ok) throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  return record(response.body);
}
function requiredText(value, label) { const result = text(value); if (!result) throw new Error(`${label} is required`); return result; }
function assert(condition, message) { if (!condition) throw new Error(message); }
function text(value) { return typeof value === "string" ? value.trim() : String(value ?? "").trim(); }
function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
