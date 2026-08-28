import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const tsxCli = path.resolve(repositoryRoot, "node_modules", "tsx", "dist", "cli.mjs");
const tenantPreload = path.resolve(
  repositoryRoot,
  "apps",
  "api",
  "src",
  "test",
  "platform_test_tenant_preload.ts"
);

const apiBehaviorTests = [
  "apps/api/src/platform/identity/platform_auth_native_sso.test.ts",
  "apps/api/src/platform/identity/platform_auth_public_routes.test.ts",
  "apps/api/src/platform/identity/platform_auth_service.test.ts",
  "apps/api/src/platform/identity/platform_auth_session_model.test.ts",
  "apps/api/src/routes/auth.test.ts",
  "apps/api/src/platform/mobile/platform_mobile_push_service.test.ts",
  "apps/api/src/platform/mobile/platform_mobile_upload_service.test.ts",
  "apps/api/src/platform/mobile/platform_mobile_mutation_service.test.ts",
  "apps/api/src/platform/mobile/platform_mobile_workspace_provisioning_service.test.ts",
  "apps/api/src/routes/mobile_push.test.ts",
  "apps/api/src/routes/mobile_workspace_provisioning.test.ts",
  "apps/api/src/routes/mobile_experience_matrix.test.ts",
  "apps/api/src/routes/mobile_upload_mutations.test.ts"
];

const sdkBehaviorTests = ["packages/sdk/test/native_auth.test.ts"];

function npmInvocation(args) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && existsSync(npmExecPath)) {
    return { command: process.execPath, args: [npmExecPath, ...args] };
  }
  return { command: process.platform === "win32" ? "npm.cmd" : "npm", args };
}

const stages = [
  {
    name: "shared contract build",
    ...npmInvocation(["--prefix", "packages/shared", "run", "build"])
  },
  {
    name: "API mobile/auth typecheck",
    ...npmInvocation(["--prefix", "apps/api", "run", "typecheck"])
  },
  {
    name: "mobile SDK typecheck",
    ...npmInvocation(["--prefix", "packages/sdk", "run", "typecheck"])
  },
  {
    name: "native auth and mobile API behavior",
    command: process.execPath,
    args: [
      tsxCli,
      `--import=${pathToFileURL(tenantPreload).href}`,
      "--test",
      "--test-concurrency=4",
      ...apiBehaviorTests
    ],
    env: { FOUNDRY_TEST_TENANT_PRELOAD: "enabled" }
  },
  {
    name: "mobile SDK behavior",
    command: process.execPath,
    args: [tsxCli, "--test", ...sdkBehaviorTests]
  },
  {
    name: "generated OpenAPI inventory",
    command: process.execPath,
    args: [path.resolve(repositoryRoot, "tools", "quality", "generate_platform_openapi.mjs"), "--check"]
  },
  {
    name: "API contract governance",
    command: process.execPath,
    args: [path.resolve(repositoryRoot, "tools", "quality", "check_api_contract_governance.mjs")]
  },
  {
    name: "mobile persistence architecture boundary",
    command: process.execPath,
    args: [path.resolve(repositoryRoot, "tools", "quality", "check_architecture_boundaries.mjs")]
  }
];

function runStage(stage, position) {
  return new Promise((resolveExit) => {
    const startedAt = Date.now();
    console.log(`\n[mobile-compat ${position}/${stages.length}] ${stage.name}`);
    const child = spawn(stage.command, stage.args, {
      cwd: repositoryRoot,
      env: { ...process.env, ...stage.env },
      stdio: "inherit",
      windowsHide: true
    });
    child.on("error", (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      resolveExit({ name: stage.name, code: 1, durationMs: Date.now() - startedAt });
    });
    child.on("exit", (code, signal) => {
      if (signal) console.error(`${stage.name} terminated by ${signal}`);
      resolveExit({
        name: stage.name,
        code: typeof code === "number" ? code : 1,
        durationMs: Date.now() - startedAt
      });
    });
  });
}

async function main() {
  const missingFiles = [...apiBehaviorTests, ...sdkBehaviorTests]
    .filter((file) => !existsSync(path.resolve(repositoryRoot, file)));
  if (!existsSync(tsxCli)) missingFiles.push(path.relative(repositoryRoot, tsxCli));
  if (!existsSync(tenantPreload)) missingFiles.push(path.relative(repositoryRoot, tenantPreload));
  if (missingFiles.length > 0) {
    console.error("Native mobile compatibility check cannot start; required files are missing:");
    for (const file of missingFiles) console.error(`- ${file}`);
    process.exitCode = 1;
    return;
  }

  console.log("Foundry native mobile compatibility acceptance");
  console.log("Covers PKCE/session rotation, push registration, resumable upload, offline conflicts, SDK, OpenAPI and persistence boundaries.");

  const results = [];
  for (const [index, stage] of stages.entries()) {
    const result = await runStage(stage, index + 1);
    results.push(result);
    if (result.code !== 0) break;
  }

  console.log("\nNative mobile compatibility summary");
  for (const result of results) {
    const status = result.code === 0 ? "PASS" : "FAIL";
    console.log(`- ${status} ${result.name} (${(result.durationMs / 1000).toFixed(1)}s)`);
  }

  const failed = results.find((result) => result.code !== 0);
  if (failed) {
    console.error(`Native mobile compatibility check failed at: ${failed.name}`);
    process.exitCode = failed.code || 1;
    return;
  }
  if (results.length !== stages.length) {
    console.error("Native mobile compatibility check did not execute every stage.");
    process.exitCode = 1;
    return;
  }
  console.log("Native mobile compatibility check passed.");
}

await main();
