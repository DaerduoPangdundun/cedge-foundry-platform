import { createServer } from "node:net";

export async function waitForJson(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
      lastError = new Error(`${url} returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(500);
  }
  throw lastError ?? new Error(`${url} did not become ready`);
}

export async function waitForText(url, timeoutMs, text) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      const body = await response.text();
      if (response.ok && body.includes(text)) return body;
      lastError = new Error(`${url} was not ready: HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(500);
  }
  throw lastError ?? new Error(`${url} did not become ready`);
}

export async function freePort(preferred) {
  if (await canListen(preferred)) return preferred;
  return new Promise((resolveFree, rejectFree) => {
    const server = createServer();
    server.once("error", rejectFree);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolveFree(address.port);
        else rejectFree(new Error("Could not allocate a free port"));
      });
    });
  });
}

function canListen(port) {
  return new Promise((resolveCanListen) => {
    const server = createServer();
    server.once("error", () => resolveCanListen(false));
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolveCanListen(true));
    });
  });
}

export function normalizeBaseUrl(value) {
  return value.trim().replace(/\/+$/, "");
}

export function normalizeApiRoot(value) {
  const trimmed = value.trim();
  return `/${trimmed.replace(/^\/+|\/+$/g, "")}`;
}

export function odataStringLiteral(value) {
  return String(value).replace(/'/g, "''");
}

export function displayValue(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    return value.Display ?? value.Value ?? "";
  }
  return "";
}

export function compactTimestamp(value) {
  return value.replace(/\D/g, "").slice(0, 14);
}

export function envList(name) {
  return (process.env[name] ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function unique(values) {
  return [...new Set(values.filter((value) => typeof value === "string"))];
}

export function pushOutput(output, chunk) {
  for (const line of String(chunk).split(/\r?\n/)) {
    if (line.trim()) output.push(line);
  }
  if (output.length > 300) output.splice(0, output.length - 300);
}

export function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

export function assert(condition, message) {
  if (!condition) throw new Error(message);
}
