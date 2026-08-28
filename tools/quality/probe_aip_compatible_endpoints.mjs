#!/usr/bin/env node

import { mkdir, writeFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";

const options = parseArguments(process.argv.slice(2));

if (options.help) {
  printHelp();
  process.exit(0);
}

const configuration = {
  runs: options.runs,
  timeoutMs: options.timeoutMs,
  mimo: {
    enabled: !options.skipMimo,
    apiBase: options.mimoBase,
    model: options.mimoModel,
    maxTokens: options.maxTokens,
    thinking: options.thinkingMode,
    auth: process.env.MIMO_API_KEY ? "bearer" : "none"
  },
  cosyvoice: {
    enabled: !options.skipCosyVoice,
    apiBase: options.cosyVoiceBase,
    model: options.cosyVoiceModel,
    voice: options.voice,
    responseFormat: options.responseFormat,
    auth: process.env.COSYVOICE_API_KEY ? "bearer" : "none",
    saveAudio: options.saveAudio
  }
};

console.log(JSON.stringify({ kind: "aip_compatible_endpoint_probe", configuration }, null, 2));

const results = [];

if (!options.skipMimo) {
  results.push(await runHealthProbe("mimo", healthUrl(options.mimoBase)));
  for (let run = 1; run <= options.runs; run += 1) {
    results.push(await runMimoProbe(run));
  }
}

if (!options.skipCosyVoice) {
  results.push(await runHealthProbe("cosyvoice", healthUrl(options.cosyVoiceBase)));
  for (let run = 1; run <= options.runs; run += 1) {
    results.push(await runCosyVoiceProbe(run));
  }
}

const inferenceResults = results.filter((result) => result.kind.endsWith("_inference"));
const summary = {
  kind: "aip_compatible_endpoint_probe_summary",
  ok: inferenceResults.length > 0 && inferenceResults.every((result) => result.ok),
  mimo: summarize(inferenceResults.filter((result) => result.service === "mimo")),
  cosyvoice: summarize(inferenceResults.filter((result) => result.service === "cosyvoice"))
};
console.log(JSON.stringify(summary, null, 2));

if (!summary.ok) process.exitCode = 1;

async function runHealthProbe(service, url) {
  const result = await timedRequest({ url, method: "GET", timeoutMs: options.timeoutMs });
  const output = {
    kind: "aip_health",
    service,
    ok: result.statusCode >= 200 && result.statusCode < 300,
    statusCode: result.statusCode,
    headersMs: result.headersMs,
    firstByteMs: result.firstByteMs,
    totalMs: result.totalMs,
    bytes: result.body.byteLength,
    preview: previewText(result.body)
  };
  console.log(JSON.stringify(output));
  return output;
}

async function runMimoProbe(run) {
  const body = JSON.stringify({
    model: options.mimoModel,
    messages: [
      { role: "system", content: "Reply with only the requested JSON object." },
      { role: "user", content: "Return exactly: {\"text\":\"ready\"}" }
    ],
    temperature: 0,
    max_tokens: options.maxTokens,
    thinking: { type: options.thinkingMode },
    stream: true
  });
  const result = await timedRequest({
    url: endpoint(options.mimoBase, "/chat/completions"),
    method: "POST",
    headers: requestHeaders(process.env.MIMO_API_KEY),
    body,
    timeoutMs: options.timeoutMs,
    detectFirstPayload: detectSsePayload
  });
  const stream = parseSseResponse(result.body);
  const transportOk = result.statusCode >= 200 && result.statusCode < 300
    && stream.frames > 0
    && stream.done
    && (stream.content.length > 0 || stream.reasoning.length > 0);
  const ok = transportOk && stream.content.length > 0;
  const output = {
    kind: "aip_chat_inference",
    service: "mimo",
    run,
    ok,
    statusCode: result.statusCode,
    connectMs: result.connectMs,
    headersMs: result.headersMs,
    firstByteMs: result.firstByteMs,
    firstPayloadMs: result.firstPayloadMs,
    totalMs: result.totalMs,
    bytes: result.body.byteLength,
    frames: stream.frames,
    done: stream.done,
    contentCharacters: stream.content.length,
    reasoningCharacters: stream.reasoning.length,
    transportOk,
    reasoningOnly: transportOk && stream.content.length === 0,
    ...(stream.content ? { preview: stream.content.slice(0, 200) } : {}),
    ...(!ok ? { error: previewText(result.body) } : {})
  };
  console.log(JSON.stringify(output));
  return output;
}

async function runCosyVoiceProbe(run) {
  const body = JSON.stringify({
    model: options.cosyVoiceModel,
    input: options.speechText,
    voice: options.voice,
    speed: 1,
    response_format: options.responseFormat
  });
  const result = await timedRequest({
    url: endpoint(options.cosyVoiceBase, "/audio/speech"),
    method: "POST",
    headers: requestHeaders(process.env.COSYVOICE_API_KEY, audioAccept(options.responseFormat)),
    body,
    timeoutMs: options.timeoutMs,
    detectFirstPayload: (chunk) => chunk.byteLength > 0
  });
  const contentType = String(result.headers["content-type"] ?? "");
  const ok = result.statusCode >= 200 && result.statusCode < 300
    && result.body.byteLength > 0
    && !contentType.includes("application/json");
  let audioPath;
  if (ok && options.saveAudio) {
    const directory = resolve(options.outputDir);
    await mkdir(directory, { recursive: true });
    audioPath = resolve(directory, `cosyvoice-run-${String(run)}.${options.responseFormat}`);
    await writeFile(audioPath, result.body);
  }
  const output = {
    kind: "aip_speech_inference",
    service: "cosyvoice",
    run,
    ok,
    statusCode: result.statusCode,
    contentType,
    connectMs: result.connectMs,
    headersMs: result.headersMs,
    firstByteMs: result.firstByteMs,
    ...(ok ? { firstAudioByteMs: result.firstPayloadMs } : {}),
    totalMs: result.totalMs,
    bytes: result.body.byteLength,
    ...(audioPath ? { audioPath } : {}),
    ...(!ok ? { error: previewText(result.body) } : {})
  };
  console.log(JSON.stringify(output));
  return output;
}

function timedRequest({ url, method, headers = {}, body, timeoutMs, detectFirstPayload }) {
  return new Promise((resolvePromise, reject) => {
    const started = performance.now();
    const parsed = new URL(url);
    const transport = parsed.protocol === "https:" ? https : http;
    let connectMs;
    let headersMs;
    let firstByteMs;
    let firstPayloadMs;
    const chunks = [];
    const requestHeaders = body === undefined
      ? headers
      : { ...headers, "Content-Length": Buffer.byteLength(body) };
    const request = transport.request(parsed, { method, headers: requestHeaders }, (response) => {
      headersMs = elapsed(started);
      response.on("data", (chunk) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (firstByteMs === undefined) firstByteMs = elapsed(started);
        chunks.push(buffer);
        if (firstPayloadMs === undefined && detectFirstPayload?.(Buffer.concat(chunks))) {
          firstPayloadMs = elapsed(started);
        }
      });
      response.on("end", () => {
        resolvePromise({
          statusCode: response.statusCode ?? 0,
          headers: response.headers,
          connectMs,
          headersMs,
          firstByteMs,
          firstPayloadMs,
          totalMs: elapsed(started),
          body: Buffer.concat(chunks)
        });
      });
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error(`request timed out after ${String(timeoutMs)} ms`)));
    request.on("socket", (socket) => {
      const event = parsed.protocol === "https:" ? "secureConnect" : "connect";
      socket.once(event, () => { connectMs = elapsed(started); });
    });
    request.on("error", (error) => {
      reject(new Error(`${method} ${url} failed: ${error.message}`, { cause: error }));
    });
    if (body !== undefined) request.write(body);
    request.end();
  });
}

function detectSsePayload(chunk) {
  const text = chunk.toString("utf8");
  if (!text.includes("data:")) return false;
  return text.split(/\r?\n/u).some((line) => {
    if (!line.startsWith("data:") || line.includes("[DONE]")) return false;
    try {
      const parsed = JSON.parse(line.slice(5).trim());
      return Boolean(parsed?.choices?.some((choice) =>
        choice?.delta?.content
        || choice?.delta?.reasoning_content
        || choice?.message?.content
        || choice?.message?.reasoning_content
      ));
    } catch {
      return false;
    }
  });
}

function parseSseResponse(body) {
  const content = [];
  const reasoning = [];
  let frames = 0;
  let done = false;
  for (const line of body.toString("utf8").split(/\r?\n/u)) {
    if (!line.startsWith("data:")) continue;
    if (line.includes("[DONE]")) {
      done = true;
      continue;
    }
    try {
      const parsed = JSON.parse(line.slice(5).trim());
      frames += 1;
      for (const choice of parsed?.choices ?? []) {
        const contentPiece = choice?.delta?.content ?? choice?.message?.content;
        const reasoningPiece = choice?.delta?.reasoning_content ?? choice?.message?.reasoning_content;
        if (typeof contentPiece === "string") content.push(contentPiece);
        if (typeof reasoningPiece === "string") reasoning.push(reasoningPiece);
      }
    } catch {
      // Ignore keepalive and incomplete SSE frames in the preview only.
    }
  }
  return { content: content.join(""), reasoning: reasoning.join(""), frames, done };
}

function requestHeaders(apiKey, accept = "application/json") {
  return {
    "Content-Type": "application/json",
    Accept: accept,
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
  };
}

function endpoint(base, path) {
  return `${base.replace(/\/$/u, "")}${path}`;
}

function healthUrl(base) {
  return `${base.replace(/\/v1\/?$/u, "").replace(/\/$/u, "")}/health`;
}

function audioAccept(format) {
  return ({ wav: "audio/wav", mp3: "audio/mpeg", opus: "audio/opus", aac: "audio/aac", flac: "audio/flac", pcm: "application/octet-stream" })[format]
    ?? "application/octet-stream";
}

function summarize(items) {
  const successful = items.filter((item) => item.ok);
  const totals = successful.map((item) => item.totalMs).sort((a, b) => a - b);
  const firstPayloads = successful
    .map((item) => item.firstPayloadMs ?? item.firstAudioByteMs)
    .filter((value) => typeof value === "number")
    .sort((a, b) => a - b);
  return {
    runs: items.length,
    succeeded: successful.length,
    failed: items.length - successful.length,
    totalMs: statistics(totals),
    firstPayloadMs: statistics(firstPayloads)
  };
}

function statistics(sorted) {
  if (!sorted.length) return null;
  return {
    min: sorted[0],
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted.at(-1)
  };
}

function percentile(sorted, fraction) {
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

function previewText(buffer) {
  return buffer.toString("utf8").replace(/\s+/gu, " ").trim().slice(0, 300);
}

function elapsed(started) {
  return Math.round((performance.now() - started) * 10) / 10;
}

function parseArguments(args) {
  const value = (name, fallback) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const integer = (name, fallback, min, max) => {
    const parsed = Number(value(name, fallback));
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
      throw new Error(`${name} must be an integer between ${String(min)} and ${String(max)}`);
    }
    return parsed;
  };
  const responseFormat = value("--response-format", "wav");
  if (!new Set(["wav", "mp3", "opus", "aac", "flac", "pcm"]).has(responseFormat)) {
    throw new Error("--response-format must be wav, mp3, opus, aac, flac, or pcm");
  }
  return {
    help: args.includes("--help") || args.includes("-h"),
    runs: integer("--runs", 3, 1, 20),
    timeoutMs: integer("--timeout-ms", 120_000, 1_000, 600_000),
    maxTokens: integer("--max-tokens", 512, 32, 8_192),
    thinkingMode: enumArgument(args, "--thinking", "disabled", ["enabled", "disabled"]),
    mimoBase: value("--mimo-base", process.env.MIMO_API_BASE ?? "https://api.xiaomimimo.com/v1"),
    mimoModel: value("--mimo-model", process.env.MIMO_MODEL ?? "mimo-v2.5"),
    cosyVoiceBase: value("--cosyvoice-base", process.env.COSYVOICE_API_BASE ?? "http://127.0.0.1:9101/v1"),
    cosyVoiceModel: value("--cosyvoice-model", process.env.COSYVOICE_MODEL ?? "CosyVoice-300M-SFT"),
    voice: value("--voice", process.env.COSYVOICE_VOICE ?? "中文女"),
    speechText: value("--speech-text", "你好，这是 Foundry 平台的语音合成闭环测试。"),
    responseFormat,
    outputDir: value("--output-dir", "tmp/aip-compatible-endpoint-probe"),
    saveAudio: !args.includes("--no-save-audio"),
    skipMimo: args.includes("--skip-mimo"),
    skipCosyVoice: args.includes("--skip-cosyvoice")
  };
}

function enumArgument(args, name, fallback, allowed) {
  const index = args.indexOf(name);
  const result = index >= 0 ? args[index + 1] : fallback;
  if (!allowed.includes(result)) {
    throw new Error(`${name} must be one of: ${allowed.join(", ")}`);
  }
  return result;
}

function printHelp() {
  console.log(`Usage: node tools/quality/probe_aip_compatible_endpoints.mjs [options]

Directly probes MiMo chat and CosyVoice speech without Foundry UI or database.
API keys are read only from MIMO_API_KEY and COSYVOICE_API_KEY and are never printed.

Options:
  --runs <n>                 Inference runs per service (default: 3)
  --timeout-ms <ms>          Per-request timeout (default: 120000)
  --max-tokens <n>           MiMo output-token budget (default: 512)
  --thinking <mode>          enabled|disabled (default: disabled)
  --mimo-base <url>          MiMo OpenAI-compatible API base
  --mimo-model <id>          MiMo model (default: mimo-v2.5)
  --cosyvoice-base <url>     CosyVoice OpenAI-compatible API base
  --cosyvoice-model <id>     Speech model (default: CosyVoice-300M-SFT)
  --voice <name>             Speech voice (default: 中文女)
  --speech-text <text>       Text to synthesize
  --response-format <format> wav|mp3|opus|aac|flac|pcm
  --output-dir <path>        Successful audio output directory
  --no-save-audio            Do not write returned audio to disk
  --skip-mimo                Probe only CosyVoice
  --skip-cosyvoice           Probe only MiMo
  -h, --help                 Show this help

PowerShell example:
  $env:MIMO_API_KEY = "<key>"
  $env:COSYVOICE_API_KEY = "<key>" # omit only when the service truly has auth disabled
  npm run aip:endpoints:probe -- --runs 3
`);
}
