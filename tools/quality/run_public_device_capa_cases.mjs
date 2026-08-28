import { existsSync } from "node:fs";
import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

function loadDotEnv(path) {
  if (!existsSync(path)) {
    return;
  }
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

async function latestNormalizedFile(dir) {
  const files = (await readdir(dir))
    .filter((name) => name.endsWith("-normalized-capa-cases.json"))
    .sort()
    .reverse();
  if (!files.length) {
    throw new Error(`No normalized CAPA cases found in ${dir}. Run tools/data/download_public_device_cases.mjs first.`);
  }
  return join(dir, files[0]);
}

function selectDiverseCases(cases, limit) {
  const groups = new Map();
  for (const item of cases) {
    const key = item.sourceId || item.source || "unknown";
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(item);
  }
  const selected = [];
  const groupRows = [...groups.values()];
  let index = 0;
  while (selected.length < limit) {
    let added = false;
    for (const group of groupRows) {
      const item = group[index];
      if (item) {
        selected.push(item);
        added = true;
        if (selected.length >= limit) {
          break;
        }
      }
    }
    if (!added) {
      break;
    }
    index += 1;
  }
  return selected;
}

loadDotEnv(resolve(process.cwd(), ".env"));

const port = process.env.PLATFORM_API_PORT || "8790";
const baseUrl = `http://127.0.0.1:${port}`;
const casesDir = resolve(process.cwd(), ".platform", "public-device-cases");
const limit = Math.max(1, Math.min(Number(process.argv[2] || 5), 20));
const inputPath = await latestNormalizedFile(casesDir);
const input = JSON.parse(await readFile(inputPath, "utf8"));
const selected = selectDiverseCases(input.cases ?? [], limit);
const queryById = new Map((input.queries ?? []).map((query) => [query.id, query]));

const runs = [];
for (const item of selected) {
  const sourceRecord = {
    source: item.source,
    sourceId: item.sourceId,
    eventId: item.eventId,
    recallNumber: item.recallNumber,
    classification: item.classification,
    status: item.status,
    company: item.capaPayload?.company,
    queryUrl: queryById.get(item.sourceId)?.url,
    disclaimer: input.disclaimer
  };
  const response = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      scenarioId: "quality-capa-intake",
      target: item.capaPayload?.name || item.recallNumber || "public medical device case",
      payload: {
        ...item.capaPayload,
        sourceRecord
      },
      persist: true
    })
  });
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
  const precreateStep = response.run?.steps?.find((step) => step.id === "capa-precreate");
  const precreateRecord = precreateStep?.resultRef?.resultId
    ? await requestJson(`${baseUrl}/api/v1/tool-results/${precreateStep.resultRef.resultId}`)
    : null;
  runs.push({
    sourceId: item.sourceId,
    recallNumber: item.recallNumber,
    classification: item.classification,
    company: item.capaPayload?.company,
    runId: response.run?.runId,
    status: response.run?.status,
    packageId: capaPackage?.package?.packageId ?? null,
    packageStatus: capaPackage?.package?.status ?? null,
    packageCategories: capaPackage?.package?.summary?.categories ?? [],
    packageBlockedCount: capaPackage?.package?.summary?.blockedCount ?? null,
    packageWarningCount: capaPackage?.package?.summary?.warningCount ?? null,
    completedSteps: response.run?.steps?.filter((step) => step.status === "completed").length ?? 0,
    steps: response.run?.steps?.length ?? 0,
    resultRefs: response.run?.report?.resultRefs?.length ?? 0,
    draftFinding: response.run?.report?.findings?.[0] ?? null,
    precreateOk: precreateRecord?.record?.result?.ok ?? null,
    precreateBlockedCount: precreateRecord?.record?.result?.blockedReasons?.length ?? 0,
    precreateWarningCount: precreateRecord?.record?.result?.warnings?.length ?? 0,
    auditWritten: response.audit?.written ?? false
  });
}

await mkdir(casesDir, { recursive: true });
const summaryPath = join(casesDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-capa-run-summary.json`);
const summary = {
  ok: true,
  inputPath,
  baseUrl,
  count: runs.length,
  runs
};
await writeFile(summaryPath, JSON.stringify(summary, null, 2), "utf8");

console.log(JSON.stringify({
  ...summary,
  summaryPath
}, null, 2));
