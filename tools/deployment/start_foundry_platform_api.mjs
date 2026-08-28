import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = dirname(dirname(dirname(scriptPath)));
const windchillBaseUrlEnvKeys = [
  "PLATFORM_WINDCHILL_SOURCE_BASE_URL",
  "PLATFORM_WINDCHILL_BASE_URL",
  "WINDCHILL_BASE_URL",
  "WINDCHILL_URL"
];

function hasProxyEnv() {
  return Boolean(
    process.env.HTTPS_PROXY ||
    process.env.HTTP_PROXY ||
    process.env.https_proxy ||
    process.env.http_proxy
  );
}

function shouldRestartWithEnvProxy() {
  return hasProxyEnv()
    && process.allowedNodeEnvironmentFlags.has("--use-env-proxy")
    && !process.execArgv.includes("--use-env-proxy")
    && process.env.FOUNDRY_DISABLE_NODE_ENV_PROXY !== "true";
}

async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const [name, ...rest] = trimmed.split("=");
      const key = name.trim();
      if (!key || process.env[key] !== undefined) continue;
      let value = rest.join("=").trim();
      if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  } catch {
    // A missing .env is allowed for externally configured deployments.
  }
}

function configuredWindchillBaseUrl() {
  for (const key of windchillBaseUrlEnvKeys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

function configuredUrlHostname(value) {
  try {
    return new URL(value).hostname;
  } catch {
    return undefined;
  }
}

function ensureNoProxyHost(hostname) {
  if (!hostname) return;
  const current = process.env.NO_PROXY ?? process.env.no_proxy ?? "";
  const entries = current
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (entries.some((entry) => entry.toLowerCase() === hostname.toLowerCase())) return;
  const next = [...entries, hostname].join(",");
  process.env.NO_PROXY = next;
  process.env.no_proxy = next;
}

await loadDotEnv(join(root, ".env"));
ensureNoProxyHost(configuredUrlHostname(configuredWindchillBaseUrl()));

if (shouldRestartWithEnvProxy()) {
  const child = spawn(process.execPath, ["--use-env-proxy", ...process.execArgv, scriptPath], {
    env: process.env,
    stdio: "inherit"
  });
  const code = await new Promise((resolve) => {
    child.on("exit", (exitCode) => resolve(exitCode ?? 1));
    child.on("error", () => resolve(1));
  });
  process.exit(Number(code));
}

await import("../../apps/api/dist/server.js");
