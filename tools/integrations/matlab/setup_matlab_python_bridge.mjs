#!/usr/bin/env node
import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseArgs } from "./matlab_smoke_helpers.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const args = parseArgs(process.argv.slice(2));
const venvDir = resolve(REPO_ROOT, args.venv ?? ".venv-matlab-bridge");
const matlabRoot = resolveMatlabRoot(args["matlab-root"]);
const engineSetup = matlabRoot ? resolve(matlabRoot, "extern", "engines", "python") : undefined;
const venvPython = resolve(venvDir, "Scripts", "python.exe");
const python = existsSync(venvPython)
  ? venvPython
  : args.python ?? selectSupportedPython();

const summary = {
  ok: false,
  repoRoot: REPO_ROOT,
  venvDir,
  python,
  matlabRoot,
  engineSetup,
  actions: [],
  checks: {}
};

if (!matlabRoot || !engineSetup || !existsSync(engineSetup)) {
  fail(`MATLAB Engine setup directory was not found. Pass --matlab-root or set MATLAB_BRIDGE_MATLAB_ROOT.`);
}

if (!python) {
  fail("No supported Python launcher was found. Install Python 3.9-3.12, then rerun this setup.");
}

if (args["create-venv"] && !existsSync(venvPython)) {
  runOrFail(pythonCommand(python, ["-m", "venv", venvDir]), "create local MATLAB bridge venv");
  summary.actions.push(`created venv ${venvDir}`);
}

const activePython = existsSync(venvPython) ? venvPython : python;
summary.python = activePython;
summary.checks.python = checkPython(activePython);

if (!summary.checks.python.supportedByMatlabEngine) {
  fail(`Python ${summary.checks.python.version} is outside MATLAB Engine supported range 3.9-3.12.`);
}

if (args["install-engine"]) {
  runOrFail(pythonCommand(activePython, ["-m", "pip", "install", engineSetup]), "install MATLAB Engine for Python");
  summary.actions.push(`installed MATLAB Engine from ${engineSetup}`);
}

summary.checks.engine = checkMatlabEngine(activePython);
summary.ok = Boolean(summary.checks.python.supportedByMatlabEngine && summary.checks.engine.importable);
summary.next = {
  bridge: [
    `$env:MATLAB_BRIDGE_ENGINE_MODE = "attach"`,
    `$env:MATLAB_BRIDGE_SESSION = "FoundryDesktop"`,
    `$env:MATLAB_BRIDGE_MATLAB_ROOT = "${matlabRoot}"`,
    `& "${activePython}" -m apps.connectors.python.matlab_bridge.server --host 127.0.0.1 --port 8765`
  ],
  matlab: "matlab.engine.shareEngine('FoundryDesktop')",
  smoke: `& "${activePython}" -m apps.connectors.python.matlab_bridge.smoke --url http://127.0.0.1:8765 --variable controllerGain --limit 5`,
  apiE2eSmoke: "npm run smoke:matlab:api-e2e -- --engine-mode attach --session FoundryDesktop --variable controllerGain --limit 5 --complex-compute"
};

console.log(JSON.stringify(summary, null, 2));
process.exit(summary.ok ? 0 : 1);

function resolveMatlabRoot(explicit) {
  const candidates = [
    explicit,
    process.env.MATLAB_BRIDGE_MATLAB_ROOT,
    process.env.MATLAB_CONNECTOR_MATLAB_ROOT,
    process.env.MATLABROOT,
    process.env.MATLAB_ROOT
  ].filter(Boolean);
  if (candidates.length) return resolve(String(candidates[0]));
  return discoverLatestMatlabRoot();
}

function discoverLatestMatlabRoot() {
  const roots = ["C:/Program Files/MATLAB", "D:/Program Files/MATLAB"];
  const found = [];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    const listing = spawnSync("powershell", [
      "-NoProfile",
      "-Command",
      `Get-ChildItem -LiteralPath '${root.replaceAll("'", "''")}' -Directory | Select-Object -ExpandProperty FullName`
    ], { encoding: "utf8", windowsHide: true });
    if (listing.status === 0) {
      found.push(...listing.stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => basename(line).startsWith("R")));
    }
  }
  return found.sort().reverse()[0];
}

function selectSupportedPython() {
  for (const version of ["3.12", "3.11", "3.10", "3.9"]) {
    const result = spawnSync("py", [`-${version}`, "-c", "import sys; print(sys.executable)"], {
      encoding: "utf8",
      windowsHide: true
    });
    if (result.status === 0) return `py -${version}`;
  }
  return undefined;
}

function pythonCommand(pythonSpec, commandArgs) {
  const parts = pythonSpec.split(" ").filter(Boolean);
  return { command: parts[0], args: [...parts.slice(1), ...commandArgs] };
}

function runOrFail(invocation, label) {
  const result = spawnSync(invocation.command, invocation.args, {
    cwd: REPO_ROOT,
    stdio: "inherit",
    windowsHide: true
  });
  if (result.error || result.status !== 0) {
    fail(`Failed to ${label}: ${result.error?.message ?? `exit ${result.status}`}`);
  }
}

function checkPython(pythonSpec) {
  const code = [
    "import json, sys",
    "version=f'{sys.version_info.major}.{sys.version_info.minor}'",
    "supported=(sys.version_info.major, sys.version_info.minor) in {(3,9),(3,10),(3,11),(3,12)}",
    "print(json.dumps({'executable': sys.executable, 'version': version, 'supportedByMatlabEngine': supported}))"
  ].join("; ");
  const result = runPythonJson(pythonSpec, ["-c", code]);
  return result ?? { executable: pythonSpec, version: "unknown", supportedByMatlabEngine: false };
}

function checkMatlabEngine(pythonSpec) {
  const code = [
    "import json",
    "payload={'importable': False, 'sessions': [], 'message': ''}",
    "try:",
    " import matlab.engine as me",
    " payload['importable']=True",
    " payload['sessions']=[str(item) for item in me.find_matlab()]",
    " payload['message']='matlab.engine import ok'",
    "except Exception as exc:",
    " payload['message']=str(exc)",
    "print(json.dumps(payload))"
  ].join("\n");
  return runPythonJson(pythonSpec, ["-c", code]) ?? { importable: false, sessions: [], message: "engine check failed" };
}

function runPythonJson(pythonSpec, commandArgs) {
  const invocation = pythonCommand(pythonSpec, commandArgs);
  const result = spawnSync(invocation.command, invocation.args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    windowsHide: true
  });
  const output = result.stdout.trim().split(/\r?\n/).at(-1);
  if (result.status !== 0 || !output) return undefined;
  try {
    return JSON.parse(output);
  } catch {
    return undefined;
  }
}

function fail(message) {
  summary.error = message;
  console.error(JSON.stringify(summary, null, 2));
  process.exit(1);
}
