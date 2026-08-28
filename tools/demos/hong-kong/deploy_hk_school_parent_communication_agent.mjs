#!/usr/bin/env node

import process from "node:process";
import { resolve } from "node:path";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";
import { ensureProjectDeploymentMembership } from "./hk_school_deployment_helpers.mjs";

const PROJECT_ID = "project-item-5d38fcb6";
const RESOURCE_NAME = "Hong Kong School Parent Communication Agent";
const AGENT_NAME = "香港学校家长沟通档案助手";
const SOURCE_ID = "data-connection-project-item-5d38fcb6-source-gmail-personal-owner";
const DATASET_RESOURCE_ID = "data-connection-mirror-project-item-5d38fcb6-data-connection-project-item-5d38fcb-data-connection-project-item-5d38fcb6-source-gma-203648ef";
const TARGET_DATASET_ID = `dataset:${PROJECT_ID}:${DATASET_RESOURCE_ID}`;
const APPLICATION_SOURCE_ID = "data-connection-project-item-5d38fcb6-source-hk-school-ops-international-school-applications";
const APPLICATION_DATASET_RESOURCE_ID = "data-connection-mirror-project-item-5d38fcb6-data-connection-project-item-5d38fcb-data-connection-project-item-5d38fcb6-source-hk--f71d3e49";
const APPLICATION_TARGET_DATASET_ID = `dataset:${PROJECT_ID}:${APPLICATION_DATASET_RESOURCE_ID}`;
const FAMILY_SOURCE_ID = "data-connection-project-item-5d38fcb6-source-hk-school-ops-families";
const FAMILY_DATASET_RESOURCE_ID = "data-connection-mirror-project-item-5d38fcb6-data-connection-project-item-5d38fcb-data-connection-project-item-5d38fcb6-source-hk--355443e9";
const FAMILY_TARGET_DATASET_ID = `dataset:${PROJECT_ID}:${FAMILY_DATASET_RESOURCE_ID}`;
const DOCUMENT_EXTRACTION_SOURCE_ID = "data-connection-project-item-5d38fcb6-source-hk-school-ops-admissions-document-extractions";
const DOCUMENT_EXTRACTION_DATASET_RESOURCE_ID = "data-connection-mirror-project-item-5d38fcb6-data-connection-project-item-5d38fcb-data-connection-project-item-5d38fcb6-source-hk--8f85e15b";
const DOCUMENT_EXTRACTION_TARGET_DATASET_ID = `dataset:${PROJECT_ID}:${DOCUMENT_EXTRACTION_DATASET_RESOURCE_ID}`;
const SCHOOL_DIRECTORY_SOURCE_ID = "data-connection-project-item-5d38fcb6-source-hk-school-edb-international-schools";
const SCHOOL_DIRECTORY_DATASET_RESOURCE_ID = "data-connection-mirror-project-item-5d38fcb6-data-connection-project-item-5d38fcb-data-connection-project-item-5d38fcb6-source-hk--fe93a179";
const SCHOOL_DIRECTORY_TARGET_DATASET_ID = `dataset:${PROJECT_ID}:${SCHOOL_DIRECTORY_DATASET_RESOURCE_ID}`;
const LOGIC_API_NAME = "normalizeAdmissionsCommunication";
const MODEL = "deepseek-v4-flash";
const apply = process.argv.includes("--apply");
const testRun = process.argv.includes("--test-run");
const analyzeTest = process.argv.includes("--analyze-test");
const linkTest = process.argv.includes("--link-test");
const schoolTest = process.argv.includes("--school-test");
const testId = option("--test-id") || "58f78164-8dcd-4cf0-a468-49cf1b898c65";
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
await ensureProjectDeploymentMembership(request, PROJECT_ID);

const logicResponse = await request(`/api/v1/logic/functions?projectId=${encodeURIComponent(PROJECT_ID)}&limit=200`);
const logicMatches = records(logicResponse.functions).filter((item) => text(item.apiName) === LOGIC_API_NAME);
if (logicMatches.length !== 1) throw new Error(`Expected one ${LOGIC_API_NAME} function, received ${logicMatches.length}.`);
const logic = logicMatches[0];
const logicProjectBinding = record(logic.projectBinding);
const desired = {
  name: AGENT_NAME,
  description: "读取已同步并持久化的家长邮件证据，提取招生沟通事实，并生成需要人工审核的 CRM 更新建议。",
  agentType: "standard",
  model: MODEL,
  temperature: 0,
  instructions: [
    "你是香港学校内部的家长邮件与沟通助手。始终使用中文回答；不要向普通用户展示内部工具名、数据集 ID、哈希或运行参数，除非用户明确要求审计详情。",
    "用户问‘刚才收到哪些邮件’、‘最近有什么邮件’时，调用邮件记录工具的 recent 模式，query 留空，默认列出最近 5 封的时间、发件人、主题和一行摘要。不要要求 test id。",
    "用户明确指定发件人、主题、报名号或关键词时，使用 search 模式并填写简短 query。",
    "邮件与档案工具有五个受治理连接别名：mailbox 是家长邮箱镜像，applications 是国际学校申请镜像，families 是家庭档案镜像，documents 是邮件附件文本提取镜像，schools 是香港教育局每月更新的学校名录镜像。询问最近邮件时只用 mailbox；分析报名邮件时先查 mailbox，再按明确编号查询所需档案。禁止猜测或使用未配置的连接别名。",
    "用户查询香港国际学校名称、地址、地区、电话或官网时使用 schools，并以明确学校名、英文地区名或 International Schools 作为 search query。只把 ENGLISH CATEGORY 为 International Schools (Primary) 或 International Schools (Secondary) 的记录称为国际学校。该公开名录不证明课程、学费、学额或招生期限；这些内容必须引用相应官方知识并建议向学校确认。",
    "邮箱发件人与家庭档案邮箱不一致时不得宣称身份匹配。合成自测邮件只能按正文中明确的合成报名号和家庭编号建立 synthetic_reference_match，并保留人工核验要求。",
    "邮件记录显示有附件且用户要求整理身份证明、成绩单、申请表等文件时，使用 documents 连接查询已提取并保存的附件文本。必须交叉比较姓名、出生日期、申请年级、语言、成绩和文件状态；冲突字段同时保留各来源值并标为 conflict_pending_human_review，不得自行选择正确版本。",
    "只要任一已检索来源对某字段给出不同值，该字段就不得出现在‘已确认事实’、‘确认字段’或可直接写入的提案中，即使多数来源值一致。只能在‘冲突字段’中列出全部来源值与来源，并标记 conflict_pending_human_review；经人工裁决前不得推荐任何候选值。",
    `只有用户要求分析某封邮件、提取报名资料或生成 CRM 建议时，才调用 ${LOGIC_API_NAME}；一旦用户明确要求生成 CRM 建议，就必须调用该函数，不得只依赖对话上下文自行生成。调用时必须使用精确的 inputBindings 键：communicationtext、senderidentity、sourceuri、evidenceid、evidencecontentsha256、channel。`,
    "communicationtext 使用邮件主题与正文；senderidentity 使用 From；sourceuri、evidenceid、evidencecontentsha256 必须逐字来自镜像记录；channel 固定为 email。",
    "最终只输出结构化摘要、提取事实、证据标识、来源 URI 和 CRM 更新建议。所有建议都是 proposal_only，humanReviewRequired=true；不得直接修改 OpenApply、SIS、CRM、学生档案或发送邮件。",
    "测试邮件由系统所有者发给自己，只能标为 synthetic self-test，不能推断成真实家长身份、真实学生事实或法律合规结论。证据缺失、工具失败或结果冲突时必须停止并升级人工复核。"
  ].join("\n"),
  toolBindings: [{
    toolName: "agent.query_connection_records",
    description: "只读查询已同步并持久化的 Gmail 家长沟通镜像。",
    config: {
      sourceId: SOURCE_ID,
      targetDatasetId: TARGET_DATASET_ID,
      datasetResourceId: DATASET_RESOURCE_ID,
      datasetResourceType: "dataset",
      timestampFields: ["internalDate", "sentDate"],
      previewFields: [
        "subject",
        "textBody",
        "from",
        "to",
        "internalDate",
        "evidenceSourceUri",
        "evidenceId",
        "evidenceContentSha256",
        "evidenceImmutable",
        "evidencePolicyId",
        "evidenceCollectionAuthority"
      ],
      maxRows: 12,
      defaultConnectionId: "mailbox",
      connections: [{
        id: "mailbox",
        label: "Personal Gmail parent communications",
        sourceId: SOURCE_ID,
        targetDatasetId: TARGET_DATASET_ID,
        datasetResourceId: DATASET_RESOURCE_ID,
        datasetResourceType: "dataset",
        timestampFields: ["internalDate", "sentDate"],
        previewFields: [
          "subject", "textBody", "from", "to", "internalDate", "attachments",
          "evidenceSourceUri", "evidenceId", "evidenceContentSha256", "evidenceImmutable"
        ],
        maxRows: 12,
        freshnessSeconds: 3600
      }, {
        id: "applications",
        label: "Synthetic international-school applications",
        sourceId: APPLICATION_SOURCE_ID,
        targetDatasetId: APPLICATION_TARGET_DATASET_ID,
        datasetResourceId: APPLICATION_DATASET_RESOURCE_ID,
        datasetResourceType: "dataset",
        timestampFields: ["submittedAt"],
        previewFields: [
          "applicationId", "familyId", "studentId", "academicYear", "intakeTerm",
          "requestedYearGroup", "curriculumInterest", "applicationStatus",
          "documentCompletenessPct", "visaReviewStatus", "feeDisclosureStatus",
          "humanReviewRequired", "synthetic"
        ],
        maxRows: 12,
        freshnessSeconds: 86400
      }, {
        id: "families",
        label: "Synthetic governed family profiles",
        sourceId: FAMILY_SOURCE_ID,
        targetDatasetId: FAMILY_TARGET_DATASET_ID,
        datasetResourceId: FAMILY_DATASET_RESOURCE_ID,
        datasetResourceType: "dataset",
        timestampFields: ["lastContactAt"],
        previewFields: [
          "familyId", "openApplyFamilyId", "familyName", "primaryParentName",
          "primaryEmail", "preferredLanguage", "studentId", "applicationId",
          "studentName", "yearGroup", "admissionsStage", "synthetic"
        ],
        maxRows: 12,
        freshnessSeconds: 86400
      }, {
        id: "documents",
        label: "Synthetic admissions email attachment text extractions",
        sourceId: DOCUMENT_EXTRACTION_SOURCE_ID,
        targetDatasetId: DOCUMENT_EXTRACTION_TARGET_DATASET_ID,
        datasetResourceId: DOCUMENT_EXTRACTION_DATASET_RESOURCE_ID,
        datasetResourceType: "dataset",
        timestampFields: [],
        previewFields: [
          "extractionId", "testId", "gmailMessageId", "emailSubject", "evidenceResourceId",
          "fileName", "documentType", "studentNameZh", "studentNameEn", "dateOfBirth",
          "guardianName", "requestedYearGroup", "familyLanguage", "academicResults",
          "documentStatus", "extractedText", "sourceUri", "humanReviewRequired", "synthetic"
        ],
        maxRows: 10,
        freshnessSeconds: 86400
      }, {
        id: "schools",
        label: "Hong Kong EDB governed international-school directory",
        sourceId: SCHOOL_DIRECTORY_SOURCE_ID,
        targetDatasetId: SCHOOL_DIRECTORY_TARGET_DATASET_ID,
        datasetResourceId: SCHOOL_DIRECTORY_DATASET_RESOURCE_ID,
        datasetResourceType: "dataset",
        timestampFields: [],
        previewFields: [
          "SCHOOL NO.", "ENGLISH CATEGORY", "中文類別", "ENGLISH NAME", "中文名稱",
          "ENGLISH ADDRESS", "中文地址", "DISTRICT", "分區", "SCHOOL LEVEL", "學校類型",
          "TELEPHONE", "WEBSITE", "sourceRecordIdentity"
        ],
        maxRows: 20,
        freshnessSeconds: 2678400
      }]
    }
  }, {
    toolName: "agent.call_function",
    description: "把邮件证据规范化为待人工审核的 CRM 更新建议。",
    config: {
      functionId: required(logic.id, "Logic function id"),
      functionProjectId: required(logicProjectBinding.projectId, "Logic project id"),
      functionResourceId: required(logicProjectBinding.resourceId, "Logic resource id"),
      functionResourceType: required(logicProjectBinding.resourceType, "Logic resource type"),
      logicResourceId: required(logicProjectBinding.resourceId, "Logic resource id")
    }
  }],
  governance: { citationsRequired: true, approvalRequiredForWrites: true, feedbackEnabled: true },
  publishSettings: { function: { enabled: false } }
};

const listed = await request(`/api/v1/agents?${new URLSearchParams({ projectId: PROJECT_ID, resourceType: "runtime-agent", limit: "100" })}`);
let agent = records(listed.agents).find((item) => text(item.name) === AGENT_NAME);
if (!apply) {
  console.log(JSON.stringify({ ok: true, mode: "plan", projectId: PROJECT_ID, existingAgent: agent ?? null, desired }, null, 2));
  process.exit(0);
}

if (!agent) {
  const resources = await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources?limit=500`);
  let resource = records(resources.resources).find((item) => text(item.resourceType) === "runtime-agent" && text(item.name) === RESOURCE_NAME);
  if (!resource) {
    const createdResource = await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources`, {
      method: "POST",
      expectedStatus: 201,
      body: {
        name: RESOURCE_NAME,
        kind: "workspace",
        resourceType: "runtime-agent",
        icon: "chat",
        status: "draft",
        section: "agentStudio",
        metadata: { source: "hk-school-parent-communication-agent-deployer", schemaVersion: "v1" }
      }
    });
    resource = record(createdResource.resource);
  }
  const resourceId = required(resource.resourceId, "runtime-agent resource id");
  const scope = scopeFor(resourceId);
  const created = await request(`/api/v1/agents?${new URLSearchParams({ projectId: PROJECT_ID, resourceId, resourceType: "runtime-agent" })}`, {
    method: "POST",
    expectedStatus: 201,
    body: { ...scope, ...desired }
  });
  agent = record(created.draft);
}

const agentId = required(agent.agentId, "Agent id");
const resourceId = required(agent.resourceId, "Agent resource id");
const scope = scopeFor(resourceId);
const scopeQuery = new URLSearchParams({ projectId: PROJECT_ID, resourceId, resourceType: "runtime-agent" });
const updated = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/draft?${scopeQuery}`, {
  method: "PUT",
  body: { ...scope, ...desired, toolNames: desired.toolBindings.map((binding) => binding.toolName), variables: [], objectSetIds: [] }
});
if (record(updated.validation).ok === false) throw new Error(`Agent validation failed: ${JSON.stringify(updated.validation)}`);

let testEvidence;
if (testRun) {
  const run = await request(`/api/v1/agents/${encodeURIComponent(agentId)}/test-run?${scopeQuery}`, {
    method: "POST",
    body: {
      ...scope,
      input: analyzeTest
        ? `请分析报名邮件 ${testId}，提取报名资料并生成 CRM 更新建议。`
        : linkTest
          ? `请端到端核验合成报名邮件 ${testId}：先查邮箱证据，再按邮件内明确的 SYN-OA-APP-1048 和 SYN-FAM-1048 分别核对申请与家庭档案，最后生成仅供人工审核的 CRM 更新建议。`
        : schoolTest
          ? "请从教育局官方名录查找香港国际学校，列出几所学校的中英文名称、地区、学段、电话和官网，并说明数据边界。"
        : "我刚才收到了哪些邮件？",
      runtimeBudget: { maxModelTurns: 5, maxProviderCalls: 5, maxToolCalls: 4, maxWallClockMs: 90_000 }
    }
  });
  const toolNames = records(run.toolCalls).map((item) => text(item.name));
  const queriedConnectionIds = records(run.toolCalls)
    .filter((item) => text(item.name) === "agent.query_connection_records")
    .map((item) => text(record(item.resultPreview).connectionId)
      || (/受治理连接 \[([^\]]+)\]/u.exec(text(item.resultSummary))?.[1] ?? ""))
    .filter(Boolean);
  testEvidence = {
    runId: text(run.runId),
    status: text(run.status),
    answer: text(run.answer),
    toolNames,
    queriedConnectionIds,
    persisted: record(run.audit).persisted === true
  };
  const requiredToolsPresent = toolNames.includes("agent.query_connection_records")
    && (!(analyzeTest || linkTest) || toolNames.includes("agent.call_function"));
  const expectedQueryCount = linkTest ? 3 : 1;
  if (text(run.status) !== "completed" || !requiredToolsPresent) {
    throw new Error(`Agent did not complete the expected governed flow: ${JSON.stringify(testEvidence)}`);
  }
  if (toolNames.filter((name) => name === "agent.query_connection_records").length < expectedQueryCount) {
    throw new Error(`Agent did not query every required governed connection: ${JSON.stringify(testEvidence)}`);
  }
  if (linkTest && !["mailbox", "applications", "families"].every((connectionId) => queriedConnectionIds.includes(connectionId))) {
    throw new Error(`Agent did not select every required governed connection alias: ${JSON.stringify(testEvidence)}`);
  }
  if (schoolTest && !queriedConnectionIds.includes("schools")) {
    throw new Error(`Agent did not select the EDB school directory connection alias: ${JSON.stringify(testEvidence)}`);
  }
}

console.log(JSON.stringify({
  ok: true,
  projectId: PROJECT_ID,
  agent: { agentId, resourceId, name: AGENT_NAME, model: MODEL },
  dataBinding: {
    defaultConnectionId: "mailbox",
    connectionIds: ["mailbox", "applications", "families", "documents", "schools"],
    sourceId: SOURCE_ID,
    targetDatasetId: TARGET_DATASET_ID,
    datasetResourceId: DATASET_RESOURCE_ID
  },
  logic: { id: logic.id, apiName: LOGIC_API_NAME },
  ...(testEvidence ? { testRun: testEvidence } : {})
}, null, 2));

function scopeFor(resourceId) {
  return { projectId: PROJECT_ID, resourceId, resourceType: "runtime-agent", projectBinding: { projectId: PROJECT_ID, resourceId, resourceType: "runtime-agent" } };
}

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

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? text(process.argv[index + 1]) : "";
}
function required(value, label) { const result = text(value); if (!result) throw new Error(`${label} is required.`); return result; }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function records(value) { return Array.isArray(value) ? value.map(record).filter((item) => Object.keys(item).length) : []; }
