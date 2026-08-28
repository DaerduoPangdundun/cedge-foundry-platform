#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const PROJECT_NAME = "Mainland China Shrimp Project";
const DEMO_ID = "mainland-china-shrimp";
const PRODUCT_ID = "mainland-china-shrimp-operations";
const apply = process.argv.includes("--apply");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const projectManifest = JSON.parse(await readFile(resolve(
  process.cwd(),
  "docs/demos/mainland-china-shrimp/project-manifest.json"
), "utf8"));

let session;
let matches = [];
if (apply) {
  await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
  session = await createPlatformAuthenticatedSession(apiBase);
  const projectsResponse = await request("/api/v1/projects?limit=500&status=active");
  matches = records(projectsResponse.projects ?? projectsResponse.items)
    .filter((project) => text(project.name) === PROJECT_NAME);
}

if (matches.length > 1) {
  throw new Error(`Multiple active projects named '${PROJECT_NAME}' exist: ${matches.map((project) => text(project.projectId)).join(", ")}`);
}

let project = matches[0] ?? (!apply ? {
  projectId: projectManifest.projectId,
  name: projectManifest.projectName
} : undefined);
const plan = {
  ok: true,
  kind: "mainland_china_shrimp_demo_bootstrap_plan",
  mode: apply ? "apply" : "plan",
  projectName: PROJECT_NAME,
  projectId: project ? text(project.projectId) : null,
  willCreateProject: apply && !project,
  templateProductId: PRODUCT_ID,
  dataClassification: "synthetic_demo",
  stages: [
    "create or reuse the governed project",
    "stage synthetic Mainland China aquaculture datasets",
    "create and validate the aquaculture Ontology draft",
    "stage the Marketplace product package",
    "verify mobile workspace readiness"
  ]
};

if (!apply) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

let created = false;
if (!project) {
  const createdResponse = await request("/api/v1/projects", {
    method: "POST",
    expectedStatus: 201,
    body: {
      name: PROJECT_NAME,
      description: "中国大陆南美白对虾养殖运营 Demo，用于验证移动作业、水质监测、投喂、生长、健康、设备和捕捞闭环；初始业务记录均为 synthetic_demo。",
      portfolio: "Aquaculture",
      tags: ["aquaculture", "shrimp", "mainland-china", "mobile-ready", "synthetic-demo"],
      metadata: {
        demoId: DEMO_ID,
        templateProductId: PRODUCT_ID,
        dataClassification: "synthetic_demo",
        intendedClient: "mobile",
        region: "CN"
      }
    }
  });
  project = record(createdResponse.project);
  created = true;
}

const projectId = requiredText(project.projectId, "project.projectId");
const [verifiedProjectResponse, membersResponse] = await Promise.all([
  request(`/api/v1/projects/${encodeURIComponent(projectId)}`),
  request(`/api/v1/projects/${encodeURIComponent(projectId)}/members`)
]);
const verifiedProject = record(verifiedProjectResponse.project);
const members = records(membersResponse.members);
if (text(verifiedProject.name) !== PROJECT_NAME) throw new Error("Created project name did not round-trip.");
if (!members.some((member) => text(member.role) === "owner")) throw new Error("Created project has no owner membership.");

console.log(JSON.stringify({
  ...plan,
  created,
  projectId,
  project: verifiedProject,
  ownerCount: members.filter((member) => text(member.role) === "owner").length,
  nextStage: "stage synthetic Mainland China aquaculture datasets"
}, null, 2));

async function request(path, options = {}) {
  if (!session) throw new Error("Authenticated session is required for apply mode.");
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

function requiredText(value, label) {
  const result = text(value);
  if (!result) throw new Error(`${label} is required.`);
  return result;
}

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function records(value) {
  return Array.isArray(value) ? value.map(record).filter((item) => Object.keys(item).length > 0) : [];
}
