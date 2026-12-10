import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { CodeBuildRecord, CodeCheck, CodeDiagnostic } from "#shared/code";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { readVerifiedCodeBuildBundle, type CodeBuildBundleV1 } from "../build/code_build_artifact.js";
import {
  containerClientEnvironment,
  forceRemoveContainer,
  requirePinnedTestContainerRuntime
} from "./code_build_container_runtime.js";

const TEST_TIMEOUT_MS = 15_000;
const MAX_TEST_OUTPUT_BYTES = 1024 * 1024;
const PYTHON_COMMAND = process.env.FOUNDRY_PYTHON_COMMAND?.trim() || "python";

interface TestResult {
  passed: number;
  failed: number;
  diagnostics: CodeDiagnostic[];
  logs?: Array<{ level: "log" | "warn" | "error"; message: string; timestamp: string }>;
}

export interface CodeBuildTestSelection {
  testPath?: string;
  testName?: string;
}

export async function runCodeBuildTests(
  appRoot: string,
  storage: PlatformStorageOptions,
  build: CodeBuildRecord,
  selection: CodeBuildTestSelection = {}
): Promise<CodeCheck | undefined> {
  if (build.status !== "succeeded" || !build.artifact) return undefined;
  const bundle = await readVerifiedCodeBuildBundle(
    build.artifact,
    createPlatformBlobStore(appRoot, storage)
  );
  const selectedPath = selection.testPath ? emittedTestPath(selection.testPath) : undefined;
  const javascriptTests = bundle.files.filter((file) =>
    file.language === "javascript" && isTestPath(file.path) && (!selectedPath || file.path === selectedPath)
  );
  const pythonTests = bundle.files.filter((file) =>
    file.language === "python" && isTestPath(file.path) && (!selectedPath || file.path === selectedPath)
  );
  if (selectedPath && !javascriptTests.length && !pythonTests.length) {
    return {
      checkId: "function-unit-tests",
      name: "Function unit tests",
      status: "failed",
      category: "test",
      description: "The selected Function unit test was not found in the verified build artifact.",
      target: selectedPath,
      updatedAt: new Date().toISOString(),
      diagnostics: [{ severity: "error", path: selection.testPath, message: "Selected test file is not part of the verified build artifact." }]
    };
  }
  if (!javascriptTests.length && !pythonTests.length) return undefined;
  const results = await Promise.all([
    javascriptTests.length ? runNodeTests(bundle, javascriptTests.map((file) => file.path), selection.testName) : emptyResult(),
    pythonTests.length ? runPythonTests(bundle, pythonTests.map((file) => file.path), selection.testName) : emptyResult()
  ]);
  const passed = results.reduce((total, result) => total + result.passed, 0);
  const failed = results.reduce((total, result) => total + result.failed, 0);
  const diagnostics = results.flatMap((result) => result.diagnostics);
  return {
    checkId: "function-unit-tests",
    name: "Function unit tests",
    status: failed ? "failed" : "passing",
    category: "test",
    description: `Executed ${passed + failed} Function unit tests: ${passed} passed, ${failed} failed.`,
    target: "functions",
    updatedAt: new Date().toISOString(),
    diagnostics
  };
}

function runNodeTests(bundle: CodeBuildBundleV1, testPaths: string[], testName?: string): Promise<TestResult> {
  const moduleSources = Object.fromEntries(bundle.files
    .filter((file) => file.language === "javascript")
    .map((file) => [file.path, file.content]));
  return runIsolatedTests("node", NODE_TEST_PROGRAM, JSON.stringify({ moduleSources, testPaths, testName }));
}

function runPythonTests(bundle: CodeBuildBundleV1, testPaths: string[], testName?: string): Promise<TestResult> {
  const moduleSources = Object.fromEntries(bundle.files
    .filter((file) => file.language === "python")
    .map((file) => [file.path, file.content]));
  return runIsolatedTests("python", PYTHON_TEST_PROGRAM, JSON.stringify({
    moduleSources,
    testPaths,
    testName
  }));
}

function runIsolatedTests(runtime: "node" | "python", program: string, payload: string): Promise<TestResult> {
  // Node's own test worker is the only host-execution path. Production always
  // fails closed into the same digest-pinned container boundary as Run/Debug.
  if (process.env.NODE_TEST_CONTEXT === "child-v8") {
    return runtime === "node"
      ? runTestChild(process.execPath, ["--max-old-space-size=128", "--disable-proto=delete", "-e", program], payload)
      : runTestChild(PYTHON_COMMAND, ["-I", "-S", "-c", program], payload);
  }
  let configuration: ReturnType<typeof requirePinnedTestContainerRuntime>;
  try {
    configuration = requirePinnedTestContainerRuntime(runtime);
  } catch (error) {
    return Promise.resolve(failedResult(error instanceof Error ? error.message : String(error)));
  }
  const containerName = `foundry-function-test-${randomUUID()}`;
  const memory = "256m";
  const args = [
    "run", "--rm", "--interactive", "--name", containerName,
    "--network", "none",
    "--read-only",
    "--memory", memory,
    "--memory-swap", memory,
    "--pids-limit", "64",
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges:true",
    "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=32m",
    "--entrypoint", runtime === "node" ? "node" : "python",
    configuration.image,
    ...(runtime === "node"
      ? ["--max-old-space-size=128", "--disable-proto=delete", "-e", program]
      : ["-I", "-S", "-c", program])
  ];
  return runTestChild(configuration.command, args, payload, {
    environment: containerClientEnvironment(),
    cleanup: () => forceRemoveContainer(configuration.command, containerName)
  });
}

function runTestChild(
  command: string,
  args: string[],
  payload: string,
  options: { environment?: NodeJS.ProcessEnv; cleanup?: () => Promise<void> } = {}
): Promise<TestResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: options.environment ?? restrictedEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let outputBytes = 0;
    let settled = false;
    const finish = (result: TestResult, terminate = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (terminate) child.kill();
      if (options.cleanup) void options.cleanup().finally(() => resolve(result));
      else resolve(result);
    };
    const timer = setTimeout(() => {
      finish(failedResult("Function unit tests exceeded the 15 second limit."), true);
    }, TEST_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => {
      const text = String(chunk);
      outputBytes += Buffer.byteLength(text);
      if (outputBytes > MAX_TEST_OUTPUT_BYTES) {
        finish(failedResult("Function unit test output exceeded the permitted size."), true);
      } else {
        stdout += text;
      }
    });
    child.stderr.on("data", (chunk) => {
      const text = String(chunk);
      outputBytes += Buffer.byteLength(text);
      if (outputBytes > MAX_TEST_OUTPUT_BYTES) {
        finish(failedResult("Function unit test output exceeded the permitted size."), true);
      } else {
        stderr += text;
      }
    });
    child.on("error", (error) => finish(failedResult(`Function unit test runner is unavailable: ${error.message}`)));
    child.on("close", (code) => {
      if (settled) return;
      clearTimeout(timer);
      if (code !== 0) {
        finish(failedResult(`Function unit test runner failed: ${stderr.trim() || `exit ${code}`}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as TestResult;
        finish({
          passed: Number(parsed.passed) || 0,
          failed: Number(parsed.failed) || 0,
          diagnostics: Array.isArray(parsed.diagnostics) ? parsed.diagnostics : []
        });
      } catch {
        finish(failedResult("Function unit test runner returned an invalid response."));
      }
    });
    child.stdin.end(payload);
  });
}

function isTestPath(path: string): boolean {
  return /(^|\/)(__tests__|tests?)(\/|$)|\.(test|spec)\.(js|py)$/i.test(path);
}

function emittedTestPath(path: string): string {
  return path.replaceAll("\\", "/").replace(/\.(?:tsx?|mts|cts)$/i, ".js");
}

function restrictedEnvironment(): NodeJS.ProcessEnv {
  const keys = ["PATH", "Path", "SystemRoot", "WINDIR", "TEMP", "TMP"];
  return Object.fromEntries(keys.flatMap((key) => process.env[key] ? [[key, process.env[key]]] : []));
}

function emptyResult(): TestResult {
  return { passed: 0, failed: 0, diagnostics: [] };
}

function failedResult(message: string): TestResult {
  return {
    passed: 0,
    failed: 1,
    diagnostics: [{ severity: "error", message }]
  };
}

export const NODE_TEST_PROGRAM = String.raw`
const vm = require("node:vm");
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => { raw += chunk; });
process.stdin.on("end", async () => {
  const diagnostics = [];
  const logs = [];
  let passed = 0;
  let failed = 0;
  try {
    const payload = JSON.parse(raw);
    const moduleSources = payload.moduleSources || {};
    const moduleCache = new Map();
    const tests = [];
    const suite = [];
    const hooks = { beforeEach: [], afterEach: [] };
    const deepEqual = (left, right) => JSON.stringify(left) === JSON.stringify(right);
    const expect = received => ({
      toBe: expected => { if (!Object.is(received, expected)) throw new Error("Expected values to be identical."); },
      toEqual: expected => { if (!deepEqual(received, expected)) throw new Error("Expected values to be deeply equal."); },
      toBeDefined: () => { if (received === undefined) throw new Error("Expected value to be defined."); },
      toBeUndefined: () => { if (received !== undefined) throw new Error("Expected value to be undefined."); },
      toBeTruthy: () => { if (!received) throw new Error("Expected value to be truthy."); },
      toBeFalsy: () => { if (received) throw new Error("Expected value to be falsy."); },
      toContain: expected => { if (!received || !received.includes(expected)) throw new Error("Expected collection to contain value."); },
      toThrow: expected => {
        if (typeof received !== "function") throw new Error("toThrow expects a function.");
        let thrown;
        try { received(); } catch (error) { thrown = error; }
        if (!thrown) throw new Error("Expected function to throw.");
        if (expected && !String(thrown.message || thrown).includes(String(expected))) throw new Error("Thrown error did not match.");
      }
    });
    const describe = (name, operation) => { suite.push(String(name)); try { operation(); } finally { suite.pop(); } };
    const test = (name, operation) => tests.push({ name: [...suite, String(name)].join(" > "), operation });
    const normalize = value => {
      const output = [];
      for (const part of String(value).replaceAll("\\", "/").split("/")) {
        if (!part || part === ".") continue;
        if (part === "..") output.pop(); else output.push(part);
      }
      return output.join("/");
    };
    const resolve = (parent, specifier) => {
      if (!specifier.startsWith(".")) {
        return [
          "node_modules/" + specifier + ".js",
          "node_modules/" + specifier + "/index.js"
        ].find(path => typeof moduleSources[path] === "string");
      }
      const base = parent.includes("/") ? parent.slice(0, parent.lastIndexOf("/") + 1) : "";
      const candidate = normalize(base + specifier);
      return [candidate, candidate + ".js", candidate + "/index.js"].find(path => typeof moduleSources[path] === "string");
    };
    let context;
    const load = filename => {
      const path = normalize(filename);
      if (moduleCache.has(path)) return moduleCache.get(path).exports;
      const source = moduleSources[path];
      if (typeof source !== "string") throw new Error("Test module is not in the verified artifact: " + path);
      const module = { exports: {} };
      moduleCache.set(path, module);
      const localRequire = specifier => {
        const target = resolve(path, String(specifier));
        if (!target) throw new Error("Test dependency is not in the verified artifact: " + specifier);
        return load(target);
      };
      const wrapper = new vm.Script("(function(module,exports,require){" + source + "\n})", { filename: path })
        .runInContext(context, { timeout: 5000 });
      wrapper(module, module.exports, localRequire);
      return module.exports;
    };
    context = vm.createContext({
      describe, test, it: test,
      beforeEach: operation => hooks.beforeEach.push(operation),
      afterEach: operation => hooks.afterEach.push(operation),
      expect,
      console: Object.freeze({
        log: (...values) => logs.push({ level: "log", message: values.map(value => typeof value === "string" ? value : JSON.stringify(value)).join(" "), timestamp: new Date().toISOString() }),
        error: (...values) => logs.push({ level: "error", message: values.map(value => typeof value === "string" ? value : JSON.stringify(value)).join(" "), timestamp: new Date().toISOString() }),
        warn: (...values) => logs.push({ level: "warn", message: values.map(value => typeof value === "string" ? value : JSON.stringify(value)).join(" "), timestamp: new Date().toISOString() })
      }),
      JSON, Object, Array, String, Number, Boolean, Math, Date, Promise, structuredClone
    }, { codeGeneration: { strings: false, wasm: false } });
    for (const path of payload.testPaths) load(path);
    const selectedTests = payload.testName
      ? tests.filter(item => item.name === payload.testName || item.name.endsWith(" > " + payload.testName))
      : tests;
    if (payload.testName && !selectedTests.length) {
      failed += 1;
      diagnostics.push({ severity: "error", message: "Selected test was not found: " + payload.testName });
    }
    for (const item of selectedTests) {
      try {
        for (const hook of hooks.beforeEach) await hook();
        await item.operation();
        passed += 1;
      } catch (error) {
        failed += 1;
        diagnostics.push({ severity: "error", message: item.name + ": " + (error && error.message ? error.message : String(error)) });
      } finally {
        for (const hook of hooks.afterEach) {
          try { await hook(); } catch (error) {
            failed += 1;
            diagnostics.push({ severity: "error", message: item.name + " afterEach: " + (error && error.message ? error.message : String(error)) });
          }
        }
      }
    }
    if (!tests.length) diagnostics.push({ severity: "warning", message: "No Jest-compatible tests were registered." });
  } catch (error) {
    failed += 1;
    diagnostics.push({ severity: "error", message: error && error.message ? error.message : String(error) });
  }
  process.stdout.write(JSON.stringify({ passed, failed, diagnostics, logs }));
});`;

const PYTHON_TEST_PROGRAM = [
  "import __future__,json,sys,types,typing",
  "payload=json.load(sys.stdin)",
  "sources=payload.get('moduleSources',{})",
  "diagnostics=[]",
  "passed=failed=0",
  "modules={'__future__':__future__,'typing':typing}",
  "def module_name(path):",
  "  value=path[:-3].replace('/','.') if path.endswith('.py') else path.replace('/','.')",
  "  return value[:-9] if value.endswith('.__init__') else value",
  "def safe_import(name,globals=None,locals=None,fromlist=(),level=0):",
  "  if level: raise ImportError('Relative imports are not supported in Function unit tests')",
  "  if name not in modules: raise ImportError('Test dependency is not in the verified artifact: '+name)",
  "  return modules[name]",
  "safe_builtins={'len':len,'range':range,'str':str,'int':int,'float':float,'bool':bool,'dict':dict,'list':list,'tuple':tuple,'set':set,'sum':sum,'min':min,'max':max,'enumerate':enumerate,'zip':zip,'isinstance':isinstance,'callable':callable,'Exception':Exception,'AssertionError':AssertionError,'__import__':safe_import}",
  "try:",
  "  test_paths=set(payload.get('testPaths',[]))",
  "  for path,source in sources.items():",
  "    if path in test_paths: continue",
  "    name=module_name(path)",
  "    module=types.ModuleType(name)",
  "    module.__dict__['__builtins__']=safe_builtins",
  "    modules[name]=module",
  "    sys.modules[name]=module",
  "  for path,source in sources.items():",
  "    if path in test_paths: continue",
  "    exec(compile(source,path,'exec'),modules[module_name(path)].__dict__)",
  "  for path in payload.get('testPaths',[]):",
  "    scope={'__builtins__':safe_builtins,'__name__':module_name(path)}",
  "    exec(compile(sources[path],path,'exec'),scope,scope)",
  "    tests=[(name,value) for name,value in scope.items() if name.startswith('test_') and callable(value)]",
  "    selected=[item for item in tests if not payload.get('testName') or item[0] == payload.get('testName')]",
  "    if payload.get('testName') and not selected: failed+=1; diagnostics.append({'severity':'error','path':path,'message':'Selected test was not found: '+payload.get('testName')})",
  "    for name,operation in selected:",
  "      try: operation(); passed+=1",
  "      except Exception as exc: failed+=1; diagnostics.append({'severity':'error','path':path,'message':name+': '+str(exc)})",
  "    if not tests: diagnostics.append({'severity':'warning','path':path,'message':'No test_ functions were discovered.'})",
  "except Exception as exc:",
  "  failed+=1; diagnostics.append({'severity':'error','message':str(exc)})",
  "json.dump({'passed':passed,'failed':failed,'diagnostics':diagnostics},sys.stdout,separators=(',',':'))"
].join("\n");
