import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { OpenAICompatibleChat } from "#agent";
import type { ChatMessage } from "#agent";
import type { NotepadAiRequest } from "#shared/notepad-ai";
import {
  createAipEmbeddingProviderConfig,
  createAipLlmProviderConfig,
  requestAipEmbedding
} from "../../apps/api/src/aip_control/aip_control.js";
import { PostgresPlatformPersistenceService } from "../../apps/api/src/core/persistence/postgres/platform_persistence_postgres.js";
import {
  notepadProposalMessages,
  type PlatformAiInfrastructureRequest
} from "../../apps/api/src/notepad_ai/platform_notepad_ai_orchestration.js";

interface ProbeResult {
  run: number;
  ok: boolean;
  resolveMs: number;
  requestMs: number;
  totalMs: number;
  inputTokens?: number;
  outputTokens?: number;
  contentCharacters?: number;
  reasoningCharacters?: number;
  validInlineJson?: boolean;
  error?: string;
}

const appRoot = resolve(import.meta.dirname, "..", "..");
await loadDotEnv(resolve(appRoot, ".env"));

const databaseUrl = process.env.FOUNDRY_DATABASE_URL ?? process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required");

const runs = integerArgument("--runs", 5, 1, 50);
const requestedRetries = optionalIntegerArgument("--retries", 1, 5);
const requestedMaxTokens = optionalIntegerArgument("--max-tokens", 16, 8_192);
const includeEmbedding = process.argv.includes("--embedding");
const notepadInline = process.argv.includes("--notepad-inline");
const storage = { namespace: process.env.PLATFORM_PRESET_ID ?? "foundry-platform" };
const persistence = new PostgresPlatformPersistenceService(appRoot, databaseUrl);

try {
  const readyStarted = performance.now();
  await persistence.ready();
  const persistenceReadyMs = elapsed(readyStarted);
  const resolved = await createAipLlmProviderConfig({ appRoot, persistence, storage });
  const effectiveConfig = {
    ...resolved.config,
    ...(requestedRetries !== undefined ? { maxRetries: requestedRetries } : {}),
    ...(requestedMaxTokens !== undefined ? { maxTokens: requestedMaxTokens } : {})
  };
  const safeConfiguration = {
    modelId: resolved.selectedModel?.id,
    provider: resolved.selectedModel?.provider,
    apiBase: effectiveConfig.apiBase,
    maxTokens: effectiveConfig.maxTokens,
    maxRetries: effectiveConfig.maxRetries,
    timeoutMs: effectiveConfig.timeoutMs,
    thinkingMode: effectiveConfig.thinkingMode,
    persistenceReadyMs,
    envProxyEnabled: process.execArgv.includes("--use-env-proxy"),
    proxyConfigured: Boolean(process.env.HTTPS_PROXY || process.env.HTTP_PROXY),
    namespace: storage.namespace,
    promptMode: notepadInline ? "notepad-inline" : "minimal-json"
  };
  console.log(JSON.stringify({ kind: "aip_chat_latency_probe", configuration: safeConfiguration }, null, 2));

  const results: ProbeResult[] = [];
  for (let run = 1; run <= runs; run += 1) {
    const totalStarted = performance.now();
    const resolveStarted = performance.now();
    const current = await createAipLlmProviderConfig({ appRoot, persistence, storage });
    const resolveMs = elapsed(resolveStarted);
    const requestStarted = performance.now();
    try {
      const completion = await new OpenAICompatibleChat({
        ...current.config,
        maxRetries: effectiveConfig.maxRetries,
        maxTokens: effectiveConfig.maxTokens
      }).completeWithTools(probeMessages(notepadInline), { toolChoice: "none" });
      const result: ProbeResult = {
        run,
        ok: true,
        resolveMs,
        requestMs: elapsed(requestStarted),
        totalMs: elapsed(totalStarted),
        inputTokens: completion.usage?.inputTokens,
        outputTokens: completion.usage?.outputTokens,
        contentCharacters: completion.content.length,
        reasoningCharacters: completion.reasoningContent?.length ?? 0,
        ...(notepadInline ? { validInlineJson: isInlineJson(completion.content) } : {})
      };
      results.push(result);
      console.log(JSON.stringify(result));
    } catch (error) {
      const result: ProbeResult = {
        run,
        ok: false,
        resolveMs,
        requestMs: elapsed(requestStarted),
        totalMs: elapsed(totalStarted),
        error: errorChain(error)
      };
      results.push(result);
      console.log(JSON.stringify(result));
    }
  }
  console.log(JSON.stringify({ kind: "aip_chat_latency_summary", ...summary(results) }, null, 2));

  if (includeEmbedding) {
    const resolveStarted = performance.now();
    const embedding = await createAipEmbeddingProviderConfig({ appRoot, persistence, storage });
    const resolveMs = elapsed(resolveStarted);
    const requestStarted = performance.now();
    const vector = await requestAipEmbedding(embedding.config, "Foundry Notepad latency probe");
    console.log(JSON.stringify({
      kind: "aip_embedding_latency_probe",
      ok: true,
      modelId: embedding.selectedModel?.id,
      provider: embedding.selectedModel?.provider,
      dimension: vector.length,
      resolveMs,
      requestMs: elapsed(requestStarted)
    }, null, 2));
  }
} finally {
  await persistence.close();
}

function elapsed(started: number): number {
  return Math.round((performance.now() - started) * 10) / 10;
}

function integerArgument(name: string, fallback: number, min: number, max: number): number {
  return optionalIntegerArgument(name, min, max) ?? fallback;
}

function optionalIntegerArgument(name: string, min: number, max: number): number | undefined {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = Number(process.argv[index + 1]);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${String(min)} and ${String(max)}`);
  }
  return value;
}

function summary(results: ProbeResult[]) {
  const successful = results.filter((result) => result.ok);
  const durations = successful.map((result) => result.requestMs).sort((left, right) => left - right);
  return {
    runs: results.length,
    succeeded: successful.length,
    failed: results.length - successful.length,
    minMs: durations[0],
    p50Ms: percentile(durations, 0.5),
    p95Ms: percentile(durations, 0.95),
    maxMs: durations.at(-1)
  };
}

function percentile(sorted: number[], fraction: number): number | undefined {
  if (!sorted.length) return undefined;
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

function errorChain(error: unknown): string {
  const messages: string[] = [];
  let current: unknown = error;
  const seen = new Set<unknown>();
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    const code = "code" in current && typeof current.code === "string" ? ` [${current.code}]` : "";
    messages.push(`${current.name}${code}: ${current.message}`);
    current = current.cause;
  }
  return messages.join(" <- ") || String(error);
}

function isInlineJson(content: string): boolean {
  try {
    const parsed = JSON.parse(content) as { text?: unknown };
    return typeof parsed.text === "string" && Boolean(parsed.text.trim());
  } catch {
    return false;
  }
}

async function loadDotEnv(path: string): Promise<void> {
  const raw = await readFile(path, "utf8");
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [name, ...rest] = trimmed.split("=");
    const key = name.trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = rest.join("=").trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function probeMessages(useNotepadInlinePrompt: boolean): ChatMessage[] {
  if (!useNotepadInlinePrompt) return [{
    role: "system",
    content: "Return only the requested short JSON object."
  }, {
    role: "user",
    content: "Return exactly: {\"text\":\"ready\"}"
  }];
  const text = "若发现船期、货物申报或资源安排存在冲突，值班人员应立即协调相关部门调整计划并上报主管。所以";
  const context: NotepadAiRequest = {
    kind: "foundry.notepad.ai.request",
    protocolVersion: 1,
    requestId: "latency-probe",
    projectId: "latency-probe-project",
    documentId: "latency-probe-document",
    runMode: "quick",
    intent: "draft",
    instruction: "续写一句",
    locale: "zh-CN",
    revision: {
      editorSchemaVersion: 1,
      collaborationProtocolVersion: 1,
      yjsStateVector: "latency-probe",
      capturedAt: new Date(0).toISOString()
    },
    selection: {
      yjsField: "default",
      sectionId: "root",
      from: text.length,
      to: text.length,
      nodeIds: ["paragraph-1"],
      selectedText: "",
      truncated: false
    },
    nearbyText: [
      "航运系统规划设计",
      "新加坡港口靠泊准备度评估需要统一核对 ETA、泊位窗口、拖轮资源和危险品申报状态。",
      "The operations team will review berth availability, tug allocation, customs clearance, and weather constraints ahead of the 18:00 coordination checkpoint.",
      text
    ].join("\n"),
    targetNodes: [{ nodeId: "paragraph-1", text, truncated: false }],
    cursorInsertion: { nodeId: "paragraph-1", textOffset: text.length },
    allowedOperations: ["replaceText"],
    allowPlatformTools: false,
    maxProposalOperations: 1
  };
  const request: PlatformAiInfrastructureRequest = {
    profileId: "notepad-document-authoring",
    subject: {
      kind: "runtime-notepad",
      projectId: context.projectId,
      resourceId: context.documentId
    },
    mode: "quick",
    instruction: context.instruction,
    context,
    writingContext: {
      title: "航运系统规划设计",
      documentSummary: "新加坡港口靠泊准备度评估与跨部门航运协调。",
      sectionSummary: "核对资源、申报与异常升级责任。",
      nearbyText: context.nearbyText ?? ""
    },
    outputContract: "foundry.notepad.ai.proposal@1",
    toolPolicy: {
      allowPlatformTools: false,
      allowedDocumentTools: [
        "notepad.read_context",
        "notepad.read_nodes",
        "notepad.read_outline",
        "notepad.review_document",
        "notepad.propose_patch"
      ]
    }
  };
  return notepadProposalMessages(request);
}
