import { spawn } from "node:child_process";
import net from "node:net";

const DEFAULT_NAMESPACE = "foundry-platform-smoke";

function run(command, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      shell: process.platform === "win32" && command.endsWith(".cmd"),
      ...options
    });
    child.on("exit", (code, signal) => {
      if (signal) {
        resolve(1);
        return;
      }
      resolve(code ?? 1);
    });
    child.on("error", (error) => {
      console.error(error.message);
      resolve(1);
    });
  });
}

function portAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, "127.0.0.1");
  });
}

async function findAvailablePort(startPort, reserved = new Set()) {
  for (let port = startPort; port < startPort + 100; port += 1) {
    if (reserved.has(port)) continue;
    if (await portAvailable(port)) return String(port);
  }
  throw new Error(`No available port found from ${startPort} to ${startPort + 99}.`);
}

const namespace =
  process.env.PLATFORM_FOUNDRY_TEST_NAMESPACE ||
  process.env.PLATFORM_FOUNDRY_RUNTIME_ID ||
  DEFAULT_NAMESPACE;
const apiPort = process.env.PLAYWRIGHT_API_PORT || await findAvailablePort(8791);
const foundryPort = process.env.PLAYWRIGHT_FOUNDRY_PORT || await findAvailablePort(5175, new Set([Number(apiPort)]));
const apiURL = process.env.PLAYWRIGHT_API_URL || `http://127.0.0.1:${apiPort}`;
const foundryBaseURL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${foundryPort}`;
const keepNamespace = process.env.KEEP_FOUNDRY_TEST_NAMESPACE === "true";
const testArgs = process.argv.slice(2);

const env = {
  ...process.env,
  PLATFORM_FOUNDRY_RUNTIME_ID: namespace,
  PLATFORM_FOUNDRY_TEST_NAMESPACE: namespace,
  PLATFORM_API_PORT: apiPort,
  PLAYWRIGHT_API_PORT: apiPort,
  PLAYWRIGHT_API_URL: apiURL,
  PLAYWRIGHT_FOUNDRY_PORT: foundryPort,
  PLAYWRIGHT_BASE_URL: foundryBaseURL,
  PLAYWRIGHT_REUSE_SERVER: "false",
  FOUNDRY_API_PROXY_TARGET: apiURL,
  PLATFORM_FOUNDRY_API_PROXY_TARGET: apiURL
};

const cleanupArgs = ["tools/maintenance/cleanup_foundry_test_namespace.mjs", "--namespace", namespace, "--yes"];
console.log(`Cleaning Foundry test namespace before run: ${namespace}`);
const cleanupBefore = await run(process.execPath, cleanupArgs, { env });
if (cleanupBefore !== 0) process.exit(cleanupBefore);

console.log(`Running isolated Foundry tests against ${foundryBaseURL} -> ${apiURL} (${namespace})`);
const testStatus = await run(process.execPath, ["node_modules/@playwright/test/cli.js", "test", "--config", "playwright.config.ts", ...testArgs], { env });

let cleanupAfter = 0;
if (keepNamespace) {
  console.log(`Keeping Foundry test namespace for inspection: ${namespace}`);
} else {
  console.log(`Cleaning Foundry test namespace after run: ${namespace}`);
  cleanupAfter = await run(process.execPath, cleanupArgs, { env });
}

process.exit(testStatus || cleanupAfter);
