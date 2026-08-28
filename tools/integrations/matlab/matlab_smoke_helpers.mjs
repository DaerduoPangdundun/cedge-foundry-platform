import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
export const TSX = resolve(REPO_ROOT, "node_modules/tsx/dist/cli.mjs");

export function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith("--")) continue;
    const key = value.slice(2);
    const next = values[index + 1];
    if (!next || next.startsWith("--")) {
      parsed[key] = true;
    } else {
      parsed[key] = next;
      index += 1;
    }
  }
  return parsed;
}

export function positiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function resolvePython(explicit) {
  if (explicit) return explicit;
  if (process.env.MATLAB_BRIDGE_PYTHON) return process.env.MATLAB_BRIDGE_PYTHON;
  const venvPython = resolve(REPO_ROOT, ".venv-matlab-bridge", "Scripts", "python.exe");
  if (existsSync(venvPython)) return venvPython;
  return process.platform === "win32" ? "python.exe" : "python";
}

export function resolveArtifactRoot(args, prefix) {
  const explicit = args["artifact-root"] ?? process.env.MATLAB_BRIDGE_ARTIFACT_ROOT;
  if (explicit) return explicit;
  const generated = resolve(tmpdir(), `${prefix}-${randomUUID()}`);
  mkdirSync(generated, { recursive: true });
  return generated;
}

export function bridgeServerEnv(args, artifactPrefix) {
  return {
    ...process.env,
    ...(args["engine-mode"] ? { MATLAB_BRIDGE_ENGINE_MODE: args["engine-mode"] } : {}),
    ...(args.session ? { MATLAB_BRIDGE_SESSION: args.session } : {}),
    ...(args["matlab-root"] ? { MATLAB_BRIDGE_MATLAB_ROOT: args["matlab-root"] } : {}),
    ...(args["startup-script"] ? { MATLAB_BRIDGE_STARTUP_SCRIPT: args["startup-script"] } : {}),
    ...(args["live-writeback"] || args["complex-compute"] ? { MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION: "true" } : {}),
    MATLAB_BRIDGE_ARTIFACT_ROOT: resolveArtifactRoot(args, artifactPrefix)
  };
}

export function matlabSmokeDefaults(args) {
  return {
    variableName: args.variable ?? process.env.MATLAB_SMOKE_VARIABLE ?? "controllerGain",
    limit: args.limit ?? process.env.MATLAB_SMOKE_LIMIT ?? "5"
  };
}

export function waitForUrl(server, pattern, label, timeoutMs) {
  return new Promise((resolveUrl) => {
    let output = "";
    let settled = false;
    const finish = (url) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolveUrl(url);
    };
    const timeout = setTimeout(() => {
      console.error(`Timed out waiting for ${label} to start.`);
      if (output.trim()) console.error(output.trim());
      finish(undefined);
    }, positiveInt(timeoutMs ?? process.env.MATLAB_BRIDGE_SMOKE_TIMEOUT_MS, 180000));

    server.stdout.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      output += text;
      process.stderr.write(text);
      const match = output.match(pattern);
      if (match) finish(match[1]);
    });
    server.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      output += text;
      process.stderr.write(text);
    });
    server.on("exit", (code) => {
      if (settled) return;
      if (code !== null && code !== 0) {
        console.error(`${label} exited before smoke started: ${code}`);
        if (output.trim()) console.error(output.trim());
      }
      finish(undefined);
    });
    server.on("error", (error) => {
      console.error(error.message);
      finish(undefined);
    });
  });
}

export function stopServer(server) {
  if (server.exitCode !== null || server.signalCode !== null) return;
  server.kill("SIGINT");
}
