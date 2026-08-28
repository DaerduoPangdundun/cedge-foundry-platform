import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const DEFAULT_PAYLOAD = ".platform/long-turn-memory/video-frame-index/ingest-payload.json";
const DEFAULT_PROJECT_ID = "demo-manufacturing-ops";
const DEFAULT_INDEX_ID = "platform_long_turn_memory";

export function loadDotEnv(path) {
  if (!existsSync(path)) return;
  const raw = readFileSync(path, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] ??= value;
  }
}

function envValue(...names) {
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function boolArg(value) {
  return value === true || value === "true" || value === "1" || value === "yes";
}

export function parseArgs(argv) {
  const options = {
    payload: DEFAULT_PAYLOAD,
    projectId: DEFAULT_PROJECT_ID,
    indexId: DEFAULT_INDEX_ID,
    baseUrl: undefined,
    mode: "job",
    execute: false,
    checkApi: false,
    drain: false,
    drainLimit: 1,
    drainMaxRuns: 25,
    evidenceOut: undefined,
    summaryOut: undefined,
    search: undefined,
    fromSecond: undefined,
    toSecond: undefined,
    groupIndex: undefined,
    groupCount: undefined,
    idempotencySuffix: undefined,
    resourceId: undefined,
    resourceType: undefined,
    help: false
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--payload" && next) {
      options.payload = next;
      index += 1;
    } else if (arg === "--base-url" && next) {
      options.baseUrl = next;
      index += 1;
    } else if (arg === "--project-id" && next) {
      options.projectId = next;
      index += 1;
    } else if (arg === "--index-id" && next) {
      options.indexId = next;
      index += 1;
    } else if (arg === "--resource-id" && next) {
      options.resourceId = next;
      index += 1;
    } else if (arg === "--resource-type" && next) {
      options.resourceType = next;
      index += 1;
    } else if (arg === "--mode" && next) {
      options.mode = next;
      index += 1;
    } else if (arg === "--drain") {
      options.drain = true;
    } else if (arg === "--drain-limit" && next) {
      options.drainLimit = Number(next);
      index += 1;
    } else if (arg === "--drain-max-runs" && next) {
      options.drainMaxRuns = Number(next);
      index += 1;
    } else if (arg === "--search" && next) {
      options.search = next;
      index += 1;
    } else if (arg === "--from-second" && next) {
      options.fromSecond = Number(next);
      index += 1;
    } else if (arg === "--to-second" && next) {
      options.toSecond = Number(next);
      index += 1;
    } else if (arg === "--group-index" && next) {
      options.groupIndex = Number(next);
      index += 1;
    } else if (arg === "--group-count" && next) {
      options.groupCount = Number(next);
      index += 1;
    } else if (arg === "--idempotency-suffix" && next) {
      options.idempotencySuffix = next;
      index += 1;
    } else if (arg === "--execute") {
      options.execute = true;
    } else if (arg === "--dry-run") {
      options.execute = false;
    } else if (arg === "--check-api") {
      options.checkApi = true;
    } else if (arg === "--evidence-out" && next) {
      options.evidenceOut = next;
      index += 1;
    } else if (arg === "--summary-out" && next) {
      options.summaryOut = next;
      index += 1;
    } else if (arg === "--help") {
      options.help = true;
    }
  }
  if (options.mode !== "job" && options.mode !== "direct") {
    throw new Error("--mode must be job or direct");
  }
  if (!Number.isFinite(options.drainLimit) || options.drainLimit < 1) {
    throw new Error("--drain-limit must be a positive number");
  }
  if (!Number.isFinite(options.drainMaxRuns) || options.drainMaxRuns < 1) {
    throw new Error("--drain-max-runs must be a positive number");
  }
  for (const [name, value] of [
    ["--from-second", options.fromSecond],
    ["--to-second", options.toSecond],
    ["--group-index", options.groupIndex],
    ["--group-count", options.groupCount]
  ]) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      throw new Error(`${name} must be a non-negative number`);
    }
  }
  if (options.groupCount !== undefined && options.groupCount < 1) {
    throw new Error("--group-count must be at least 1");
  }
  return options;
}

export function parseDocumentSecondRange(document) {
  const candidates = [
    document?.documentId,
    document?.title
  ].filter((value) => typeof value === "string");
  for (const value of candidates) {
    const match = /(?:^|[:\s])(\d{4,})-(\d{4,})(?:$|\D)/.exec(value);
    if (match) {
      return {
        startSecond: Number(match[1]),
        endSecond: Number(match[2])
      };
    }
    const timestampMatch = /(\d{2}):(\d{2})-(\d{2}):(\d{2})/.exec(value);
    if (timestampMatch) {
      return {
        startSecond: Number(timestampMatch[1]) * 60 + Number(timestampMatch[2]),
        endSecond: Number(timestampMatch[3]) * 60 + Number(timestampMatch[4])
      };
    }
  }
  return null;
}

export function selectIngestPayloadDocuments(payload, options = {}) {
  const hasSecondRange = options.fromSecond !== undefined || options.toSecond !== undefined;
  const hasGroupRange = options.groupIndex !== undefined || options.groupCount !== undefined;
  if (!hasSecondRange && !hasGroupRange) return payload;

  const documentsWithRange = payload.documents.map((document, index) => ({
    document,
    index,
    range: parseDocumentSecondRange(document)
  }));
  const selected = hasGroupRange
    ? documentsWithRange.slice(
        Math.floor(options.groupIndex ?? 0),
        Math.floor(options.groupIndex ?? 0) + Math.floor(options.groupCount ?? 1)
      )
    : documentsWithRange.filter(({ range }) => {
        if (!range) return false;
        const fromSecond = options.fromSecond ?? Number.NEGATIVE_INFINITY;
        const toSecond = options.toSecond ?? Number.POSITIVE_INFINITY;
        return range.startSecond <= toSecond && fromSecond <= range.endSecond;
      });
  if (!selected.length) {
    throw new Error("selected long-turn memory payload range contains no documents");
  }
  const firstRange = selected[0].range ?? parseDocumentSecondRange(selected[0].document);
  const lastRange = selected[selected.length - 1].range ?? parseDocumentSecondRange(selected[selected.length - 1].document);
  const firstLabel = firstRange ? `${firstRange.startSecond}-${firstRange.endSecond}` : String(selected[0].index);
  const lastLabel = lastRange ? `${lastRange.startSecond}-${lastRange.endSecond}` : String(selected[selected.length - 1].index);
  const idempotencyKey = `${payload.idempotencyKey ?? payload.datasetId ?? "long-turn-memory"}:slice:${firstLabel}:${lastLabel}:${selected.length}`;
  const idempotencySuffix = typeof options.idempotencySuffix === "string" ? options.idempotencySuffix.trim() : "";
  return {
    ...payload,
    idempotencyKey: idempotencySuffix ? `${idempotencyKey}:${idempotencySuffix}` : idempotencyKey,
    documents: selected.map(({ document }) => document)
  };
}

export function sanitizeIngestPayload(payload, options = {}) {
  if (!payload || typeof payload !== "object") {
    throw new Error("ingest payload must be a JSON object");
  }
  if (!Array.isArray(payload.documents) || payload.documents.length === 0) {
    throw new Error("ingest payload requires a non-empty documents array");
  }
  const documents = payload.documents.map((document, index) => {
    if (!document || typeof document !== "object") {
      throw new Error(`document ${index + 1} must be an object`);
    }
    const text = typeof document.text === "string" ? document.text : "";
    if (!text.trim()) throw new Error(`document ${index + 1} requires text`);
    const metadata = sanitizeDocumentMetadata(document.metadata);
    return {
      documentId: typeof document.documentId === "string" && document.documentId.trim()
        ? document.documentId.trim()
        : `document-${index + 1}`,
      title: typeof document.title === "string" && document.title.trim()
        ? document.title.trim()
        : `Document ${index + 1}`,
      text,
      ...(typeof document.sourceUri === "string" && document.sourceUri.trim() ? { sourceUri: document.sourceUri.trim() } : {}),
      ...(metadata ? { metadata } : {}),
      ...(Array.isArray(document.tags) ? { tags: document.tags.filter((tag) => typeof tag === "string" && tag.trim()).map((tag) => tag.trim()) } : {})
    };
  });
  return {
    ...(typeof payload.idempotencyKey === "string" && payload.idempotencyKey.trim() ? { idempotencyKey: payload.idempotencyKey.trim() } : {}),
    datasetId: typeof options.datasetId === "string" && options.datasetId.trim()
      ? options.datasetId.trim()
      : typeof payload.datasetId === "string" && payload.datasetId.trim()
        ? payload.datasetId.trim()
        : "video-frame-groups",
    ...(typeof payload.title === "string" && payload.title.trim() ? { title: payload.title.trim() } : {}),
    ...(typeof payload.scope === "string" && payload.scope.trim() ? { scope: payload.scope.trim() } : {}),
    ...(Number.isFinite(payload.chunkChars) ? { chunkChars: payload.chunkChars } : {}),
    ...(Number.isFinite(payload.overlapChars) ? { overlapChars: payload.overlapChars } : {}),
    ...(Number.isFinite(payload.maxChunksPerRun) ? { maxChunksPerRun: payload.maxChunksPerRun } : {}),
    ...(typeof payload.embed === "boolean" ? { embed: payload.embed } : {}),
    ...(typeof payload.embeddingEndpoint === "string" && payload.embeddingEndpoint.trim() ? { embeddingEndpoint: payload.embeddingEndpoint.trim() } : {}),
    ...(typeof payload.embeddingModel === "string" && payload.embeddingModel.trim() ? { embeddingModel: payload.embeddingModel.trim() } : {}),
    ...(typeof payload.embeddingModelId === "string" && payload.embeddingModelId.trim() ? { embeddingModelId: payload.embeddingModelId.trim() } : {}),
    ...(typeof payload.embeddingProvider === "string" && payload.embeddingProvider.trim() ? { embeddingProvider: payload.embeddingProvider.trim() } : {}),
    documents
  };
}

function sanitizeDocumentMetadata(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const serialized = JSON.stringify(value);
  if (!serialized || serialized.length > 20_000) return undefined;
  return JSON.parse(serialized);
}

export function scopeQuery(options) {
  const params = new URLSearchParams();
  const projectId = options.projectId?.trim();
  if (!projectId) throw new Error("--project-id is required");
  params.set("projectId", projectId);
  if (options.resourceId?.trim()) params.set("resourceId", options.resourceId.trim());
  if (options.resourceType?.trim()) params.set("resourceType", options.resourceType.trim());
  if (options.indexId?.trim()) params.set("indexId", options.indexId.trim());
  return params.toString();
}

export function payloadSummary(payload) {
  return {
    datasetId: payload.datasetId,
    documents: payload.documents.length,
    chars: payload.documents.reduce((sum, document) => sum + document.text.length, 0),
    firstDocumentId: payload.documents[0]?.documentId,
    lastDocumentId: payload.documents[payload.documents.length - 1]?.documentId
  };
}

export function payloadDocumentSummaries(payload) {
  return payload.documents.map((document, index) => ({
    index,
    documentId: document.documentId,
    title: document.title,
    chars: document.text.length,
    range: parseDocumentSecondRange(document),
    contactSheet: parseContactSheetPath(document)
  }));
}

export function parseContactSheetPath(document) {
  const text = typeof document?.text === "string" ? document.text : "";
  const match = /Contact sheet:\s*([^\n.]+\.(?:png|jpe?g|webp))/i.exec(text);
  return match?.[1]?.trim() || undefined;
}

export function buildMarkdownSummary(result, documents = []) {
  const lines = [
    "# Long-Turn Memory Payload Import",
    "",
    `- Mode: ${result.dryRun ? "dry-run" : "execute"}`,
    `- Endpoint: \`${result.endpoint}\``,
    `- Payload: \`${result.payloadPath}\``,
    `- Dataset: \`${result.summary.datasetId}\``,
    `- Documents: ${result.summary.documents}`,
    `- Characters: ${result.summary.chars}`,
    `- First document: \`${result.summary.firstDocumentId ?? ""}\``,
    `- Last document: \`${result.summary.lastDocumentId ?? ""}\``
  ];
  if (result.api) {
    lines.push(
      "",
      "## API Preflight",
      "",
      `- Index status: ${result.api.indexStatus}`,
      `- Dataset count: ${result.api.datasetCount ?? "unknown"}`,
      `- Metrics status: ${result.api.metricsStatus}`,
      `- Jobs: ${result.api.totalJobs ?? "unknown"} total, ${result.api.completed ?? "unknown"} completed, ${result.api.queued ?? "unknown"} queued, ${result.api.failed ?? "unknown"} failed`
    );
  }
  const job = result.response?.job;
  if (job) {
    lines.push(
      "",
      "## Created Job",
      "",
      `- Job ID: \`${job.jobId}\``,
      `- Idempotency key: \`${job.idempotencyKey ?? ""}\``,
      `- Status: ${job.status}`,
      `- Requested documents: ${job.requestedDocuments}`
    );
  }
  if (result.drain) {
    lines.push(
      "",
      "## Drain",
      "",
      `- Processed: ${result.drain.processed}`,
      `- Completed: ${result.drain.completed}`,
      `- Failed: ${result.drain.failed}`
    );
  }
  if (result.search) {
    lines.push(
      "",
      "## Search",
      "",
      `- Query: ${result.search.query}`,
      `- Retrieval: ${result.search.retrieval}`,
      `- Results: ${Array.isArray(result.search.results) ? result.search.results.length : 0}`
    );
  }
  if (documents.length) {
    lines.push(
      "",
      "## Documents",
      "",
      "| Index | Range | Document ID | Title | Contact sheet | Chars |",
      "| ---: | --- | --- | --- | --- | ---: |"
    );
    for (const document of documents) {
      const range = document.range ? `${formatSecond(document.range.startSecond)}-${formatSecond(document.range.endSecond)}` : "";
      const contactSheet = document.contactSheet ? `\`${escapeMarkdownCell(document.contactSheet)}\`` : "";
      lines.push(`| ${document.index} | ${range} | \`${escapeMarkdownCell(document.documentId)}\` | ${escapeMarkdownCell(document.title)} | ${contactSheet} | ${document.chars} |`);
    }
  }
  return `${lines.join("\n")}\n`;
}

function formatSecond(second) {
  const minutes = Math.floor(second / 60);
  const seconds = second % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function escapeMarkdownCell(value) {
  return String(value ?? "").replaceAll("|", "\\|").replace(/\s+/g, " ").trim();
}

function resultWithEvidence(root, options, result) {
  let nextResult = result;
  if (options.evidenceOut) {
    const evidencePath = resolve(root, options.evidenceOut);
    mkdirSync(dirname(evidencePath), { recursive: true });
    const evidence = {
      generatedAt: new Date().toISOString(),
      ...nextResult
    };
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2), "utf8");
    nextResult = {
      ...nextResult,
      evidencePath
    };
  }
  if (options.summaryOut) {
    const summaryPath = resolve(root, options.summaryOut);
    mkdirSync(dirname(summaryPath), { recursive: true });
    writeFileSync(summaryPath, buildMarkdownSummary(nextResult, options.documentSummaries ?? []), "utf8");
    nextResult = {
      ...nextResult,
      summaryPath
    };
  }
  return nextResult;
}

function parseJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}

function cookieHeaderFromSetCookie(headers) {
  const rawCookies = typeof headers.getSetCookie === "function"
    ? headers.getSetCookie()
    : [headers.get("set-cookie")].filter(Boolean);
  return rawCookies
    .map((cookie) => cookie.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
}

async function requestJson(baseUrl, path, options = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    ...options,
    headers: {
      accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
      ...(options.headers ?? {})
    }
  });
  const text = await response.text();
  const body = parseJson(text);
  if (!response.ok) {
    throw new Error(`${path} returned HTTP ${response.status}: ${JSON.stringify(body)}`);
  }
  return { status: response.status, body, headers: response.headers };
}

async function authenticate(baseUrl) {
  const status = await requestJson(baseUrl, "/api/v1/auth/status");
  if (!status.body?.requireLogin) return "";

  const username = envValue("PLATFORM_AUTH_DEV_ADMIN_USERNAME") ?? "admin";
  const password = envValue("PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
  if (!password) throw new Error("authentication required but PLATFORM_AUTH_DEV_ADMIN_PASSWORD is not set");
  const endpoint = status.body.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const body = status.body.bootstrapRequired
    ? {
        username,
        displayName: envValue("PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME") ?? "Platform Admin",
        email: envValue("PLATFORM_AUTH_DEV_ADMIN_EMAIL"),
        password
      }
    : {
        usernameOrEmail: username,
        password
      };
  const login = await requestJson(baseUrl, endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  return cookieHeaderFromSetCookie(login.headers);
}

function isSettledJobStatus(status) {
  return status === "completed" || status === "failed";
}

async function drainIngestJobUntilSettled(baseUrl, query, headers, jobId, options) {
  const runs = [];
  const maxRuns = Math.max(1, Math.floor(options.drainMaxRuns ?? 25));
  let latestJob;
  for (let index = 0; index < maxRuns; index += 1) {
    const drain = await requestJson(baseUrl, `/api/v1/memory/long-turn/ingest-jobs/drain?${query}&limit=${Math.floor(options.drainLimit ?? 1)}`, {
      method: "POST",
      headers
    });
    const jobStatus = await requestJson(baseUrl, `/api/v1/memory/long-turn/ingest-jobs/${encodeURIComponent(jobId)}?${query}`, {
      headers
    });
    latestJob = jobStatus.body?.job;
    runs.push({
      run: index + 1,
      processed: drain.body?.processed ?? 0,
      completed: drain.body?.completed ?? 0,
      failed: drain.body?.failed ?? 0,
      jobStatus: latestJob?.status,
      job: latestJob
    });
    if (isSettledJobStatus(latestJob?.status)) {
      return {
        ...drain.body,
        runs,
        job: latestJob
      };
    }
  }
  throw new Error(`long-turn ingest job ${jobId} did not settle after ${maxRuns} drain run(s); latest status: ${latestJob?.status ?? "unknown"}`);
}

export async function importLongTurnMemoryPayload(options) {
  const root = options.root ?? process.cwd();
  loadDotEnv(resolve(root, ".env"));
  const payloadPath = resolve(root, options.payload ?? DEFAULT_PAYLOAD);
  const rawPayload = JSON.parse(readFileSync(payloadPath, "utf8"));
  const payload = selectIngestPayloadDocuments(sanitizeIngestPayload(rawPayload, options), options);
  const documentSummaries = payloadDocumentSummaries(payload);
  const summary = payloadSummary(payload);
  const query = scopeQuery(options);
  const port = process.env.PLATFORM_API_PORT || "8790";
  const baseUrl = options.baseUrl ?? `http://127.0.0.1:${port}`;
  const mode = options.mode ?? "job";

  if (!boolArg(options.execute)) {
    const result = {
      ok: true,
      dryRun: true,
      payloadPath,
      endpoint: `/api/v1/memory/long-turn/${mode === "direct" ? "ingest" : "ingest-jobs"}?${query}`,
      summary
    };
    if (options.checkApi) {
      const cookie = await authenticate(baseUrl);
      const headers = cookie ? { cookie } : {};
      const [index, metrics] = await Promise.all([
        requestJson(baseUrl, `/api/v1/memory/long-turn?${query}`, { headers }),
        requestJson(baseUrl, `/api/v1/memory/long-turn/ingest-jobs/metrics?${query}`, { headers })
      ]);
      result.api = {
        indexStatus: index.status,
        datasetCount: Array.isArray(index.body?.datasets) ? index.body.datasets.length : undefined,
        metricsStatus: metrics.status,
        totalJobs: metrics.body?.total,
        queued: metrics.body?.queued,
        completed: metrics.body?.completed,
        failed: metrics.body?.failed
      };
    }
    return resultWithEvidence(root, { ...options, documentSummaries }, result);
  }

  const cookie = await authenticate(baseUrl);
  const headers = {
    "content-type": "application/json",
    ...(cookie ? { cookie } : {})
  };
  const ingestPath = `/api/v1/memory/long-turn/${mode === "direct" ? "ingest" : "ingest-jobs"}?${query}`;
  const ingest = await requestJson(baseUrl, ingestPath, {
    method: "POST",
    headers,
    body: JSON.stringify(payload)
  });
  const result = {
    ok: true,
    dryRun: false,
    payloadPath,
    endpoint: ingestPath,
    status: ingest.status,
    summary,
    response: ingest.body
  };
  if (mode === "job" && options.drain) {
    const jobId = ingest.body?.job?.jobId;
    if (!jobId) throw new Error("queued ingest response did not include a jobId");
    result.drain = await drainIngestJobUntilSettled(baseUrl, query, headers, jobId, options);
  }
  if (options.search?.trim()) {
    const searchParams = new URLSearchParams(query);
    searchParams.set("datasetId", payload.datasetId);
    searchParams.set("q", options.search.trim());
    searchParams.set("limit", "8");
    const search = await requestJson(baseUrl, `/api/v1/memory/long-turn/search?${searchParams.toString()}`, {
      headers
    });
    result.search = search.body;
  }
  return resultWithEvidence(root, { ...options, documentSummaries }, result);
}

function printHelp() {
  console.log(`Usage: node tools/data/import_long_turn_memory_ingest_payload.mjs [options]

Imports a generated long-turn memory ingest payload into the project-scoped memory API.
The default is a dry run. Pass --execute to create the job or direct ingest.

Options:
  --payload <file>        ingest payload path. Default: ${DEFAULT_PAYLOAD}
  --base-url <url>        API base URL. Default: http://127.0.0.1:$PLATFORM_API_PORT or 8790
  --project-id <id>      project scope. Default: ${DEFAULT_PROJECT_ID}
  --index-id <id>        index scope. Default: ${DEFAULT_INDEX_ID}
  --resource-id <id>     optional resource scope
  --resource-type <type> optional resource type scope
  --mode <job|direct>    create queued job or direct ingest. Default: job
  --from-second <n>      include documents whose time range overlaps this second
  --to-second <n>        include documents whose time range overlaps up to this second
  --group-index <n>      import the nth generated 10-second document group, zero-based
  --group-count <n>      number of groups to import with --group-index. Default: 1
  --idempotency-suffix <s> append a suffix when intentionally rerunning a slice
  --execute              perform the import
  --check-api            in dry-run mode, authenticate and read index/job metrics
  --evidence-out <file>  write the result JSON to a local evidence file
  --summary-out <file>   write a Markdown import summary with selected documents
  --drain                after job creation, drain queued jobs
  --drain-limit <n>      drain limit. Default: 1
  --search <query>       after import, run a dataset-scoped search
`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      printHelp();
    } else {
      console.log(JSON.stringify(await importLongTurnMemoryPayload(options), null, 2));
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
