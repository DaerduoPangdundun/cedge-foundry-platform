import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadDotEnv(path) {
  if (!existsSync(path)) return;
  const raw = readFileSync(path, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] ??= value;
  }
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      accept: "application/json",
      ...(options.headers ?? {})
    }
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}: ${text.slice(0, 300)}`);
  }
  return body;
}

const zh = {
  title: "\u5f39\u7c27\u5708\u6813\u585e\u7cfb\u7edf\u751f\u4ea7\u6279\u6b21\u6df7\u6279\u5f02\u5e38",
  quality: "\u8d28\u91cf\u7ba1\u7406_\u795e\u901a",
  type: "CAPA\u8bf7\u6c42",
  requester: "Liu,Shu(\u5218\u6811)",
  subjectType: "\u4ea7\u54c1",
  source: "\u8d28\u91cf\u7ba1\u7406\u4f53\u7cfb\u5ba1\u6838",
  authority: "NMPA/\u56fd\u5bb6\u836f\u54c1\u76d1\u7763\u7ba1\u7406\u5c40",
  company: "\u795e\u901a",
  attachmentAudit: "QMS\u5ba1\u6838\u53d1\u73b0\u8bb0\u5f55",
  attachmentBatch: "\u751f\u4ea7\u6279\u6b21\u6df7\u6279\u8bb0\u5f55",
  attachmentInspection: "\u68c0\u9a8c\u8bb0\u5f55",
  batch: "\u751f\u4ea7\u6279\u6b21"
};

loadDotEnv(resolve(process.cwd(), ".env"));

const port = process.env.PLATFORM_API_PORT || "8790";
const baseUrl = `http://127.0.0.1:${port}`;
const common = {
  formUrl: "https://plm.ptc.com/Windchill/netmarkets/jsp/ext/ai/createCapa.jsp",
  qualityContext: zh.quality,
  type: zh.type,
  requester: zh.requester,
  name: zh.title,
  subjectType: zh.subjectType,
  openedAt: "2026/05/02 21:11 CST",
  number: "(generated)",
  problemSource: zh.source
};

const cases = [
  {
    id: "internal-missing-authority",
    payload: common
  },
  {
    id: "internal-complete-authority",
    payload: {
      ...common,
      controllingAuthority: zh.authority,
      company: zh.company,
      attachments: [zh.attachmentAudit, zh.attachmentBatch, zh.attachmentInspection],
      associations: [zh.title, zh.batch, zh.quality]
    }
  }
];

const results = [];
for (const item of cases) {
  const response = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      scenarioId: "quality-capa-intake",
      target: zh.title,
      payload: item.payload,
      persist: true
    })
  });
  const triageStep = response.run?.steps?.find((step) => step.id === "capa-triage");
  const draftStep = response.run?.steps?.find((step) => step.id === "capa-draft");
  const precreateStep = response.run?.steps?.find((step) => step.id === "capa-precreate");
  const triageRecord = triageStep?.resultRef?.resultId
    ? await requestJson(`${baseUrl}/api/v1/tool-results/${triageStep.resultRef.resultId}`)
    : null;
  const record = draftStep?.resultRef?.resultId
    ? await requestJson(`${baseUrl}/api/v1/tool-results/${draftStep.resultRef.resultId}`)
    : null;
  const precreateRecord = precreateStep?.resultRef?.resultId
    ? await requestJson(`${baseUrl}/api/v1/tool-results/${precreateStep.resultRef.resultId}`)
    : null;
  const capaPackage = response.run?.runId
    ? await requestJson(`${baseUrl}/api/v1/quality/capa-packages`, {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify({
          runId: response.run.runId
        })
      })
    : null;
  results.push({
    id: item.id,
    runId: response.run?.runId,
    status: response.run?.status,
    packageId: capaPackage?.package?.packageId ?? null,
    packageStatus: capaPackage?.package?.status ?? null,
    steps: response.run?.steps?.length ?? 0,
    completedSteps: response.run?.steps?.filter((step) => step.status === "completed").length ?? 0,
    resultRefs: response.run?.report?.resultRefs?.length ?? 0,
    triageRiskLevel: triageRecord?.record?.result?.riskLevel ?? null,
    triageCategories: triageRecord?.record?.result?.categories ?? [],
    triageSignals: triageRecord?.record?.result?.signals?.length ?? 0,
    draftOk: record?.record?.result?.ok ?? null,
    riskLevel: record?.record?.result?.riskLevel ?? null,
    missingRequiredFields: record?.record?.result?.missingRequiredFields ?? [],
    precreateOk: precreateRecord?.record?.result?.ok ?? null,
    precreateBlockedReasons: precreateRecord?.record?.result?.blockedReasons ?? [],
    precreateWarnings: precreateRecord?.record?.result?.warnings ?? [],
    contextCandidates: precreateRecord?.record?.result?.contextCandidates?.length ?? 0,
    title: record?.record?.result?.title ?? null,
    auditWritten: response.audit?.written ?? false
  });
}

console.log(JSON.stringify({
  ok: true,
  baseUrl,
  count: results.length,
  results
}, null, 2));
