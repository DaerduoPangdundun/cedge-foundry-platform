import { promises as fs } from "node:fs";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ENV_MUTATION = /(?:delete\s+process\.env(?:\.|\[)|process\.env(?:\.[A-Za-z_][A-Za-z0-9_]*|\[[^\]]+\])\s*=)/u;
const CONCURRENT_TEST = /(?:\b(?:describe|it|test)\.concurrent\b|\bconcurrency\s*:\s*true\b)/u;

export function testRuntimeGovernanceErrors({ files, rootPackage, apiPackage, workflow, runner }) {
  const errors = [];
  for (const [file, source] of Object.entries(files)) {
    if (ENV_MUTATION.test(source) && CONCURRENT_TEST.test(source)) {
      errors.push(`${file}: tests that mutate process.env must remain sequential inside their isolated file process`);
    }
    if (source.includes("--test-isolation=none") || source.includes("--experimental-test-isolation=none")) {
      errors.push(`${file}: Node test process isolation must not be disabled`);
    }
  }
  for (const token of ["--test-shard=", "--test-concurrency=", "--shard=", "--maxWorkers="]) {
    if (!runner.includes(token)) errors.push(`tools/quality/run_test_shard.mjs: missing bounded shard token ${token}`);
  }
  if (!String(rootPackage?.scripts?.["foundry:unit"] ?? "").includes("run_test_shard.mjs --suite frontend")) {
    errors.push("package.json: foundry:unit must use the bounded frontend shard runner");
  }
  if (!String(apiPackage?.scripts?.test ?? "").includes("run_test_shard.mjs --suite api")) {
    errors.push("apps/api/package.json: test must use the bounded API shard runner");
  }
  for (const token of ["unit-tests:", "max-parallel: 4", "shard: [1, 2, 3, 4]", "--max-workers 4"]) {
    if (!workflow.includes(token)) errors.push(`.github/workflows/quality.yml: missing unit shard governance token ${token}`);
  }
  return errors;
}

async function testFilesUnder(relativeRoot) {
  const files = {};
  async function visit(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(path);
      } else if (/\.test\.(?:[cm]?[jt]sx?)$/u.test(entry.name)) {
        files[path.slice(workspaceRoot.length + 1).replaceAll("\\", "/")] = await fs.readFile(path, "utf8");
      }
    }
  }
  await visit(resolve(workspaceRoot, relativeRoot));
  return files;
}

async function main() {
  const files = {
    ...await testFilesUnder("apps/api/src"),
    ...await testFilesUnder("apps/foundry-web/src")
  };
  const [rootPackage, apiPackage, workflow, runner] = await Promise.all([
    fs.readFile(resolve(workspaceRoot, "package.json"), "utf8").then(JSON.parse),
    fs.readFile(resolve(workspaceRoot, "apps/api/package.json"), "utf8").then(JSON.parse),
    fs.readFile(resolve(workspaceRoot, ".github/workflows/quality.yml"), "utf8"),
    fs.readFile(resolve(workspaceRoot, "tools/quality/run_test_shard.mjs"), "utf8")
  ]);
  const errors = testRuntimeGovernanceErrors({ files, rootPackage, apiPackage, workflow, runner });
  if (errors.length) {
    console.error(`Test runtime governance errors:\n- ${errors.join("\n- ")}`);
    process.exitCode = 1;
    return;
  }
  const envMutationFiles = Object.values(files).filter((source) => ENV_MUTATION.test(source)).length;
  console.log(`Test runtime governance is valid (${Object.keys(files).length} files, ${envMutationFiles} env-mutating files, bounded 4-way CI shards).`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main();
}
