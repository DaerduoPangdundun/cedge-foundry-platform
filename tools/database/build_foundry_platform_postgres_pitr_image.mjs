import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { PITR_IMAGE, readPitrImageStatus } from "./check_foundry_platform_postgres_pitr_config.mjs";
import { postgresPitrImageContractSha256 } from "./platform_postgres_pitr_image_contract.mjs";

export async function runPitrImageBuildCommand(command, args, options = {}) {
  return await new Promise((resolvePromise) => {
    const child = spawn(command, args, { cwd: options.cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let overflow = false;
    let timedOut = false;
    const maximum = options.maxOutputBytes ?? 4 * 1024 * 1024;
    const append = (current, chunk) => {
      if (Buffer.byteLength(current) >= maximum) { overflow = true; return current; }
      const next = current + chunk;
      if (Buffer.byteLength(next) > maximum) overflow = true;
      return next.slice(0, maximum);
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout = append(stdout, chunk); });
    child.stderr.on("data", (chunk) => { stderr = append(stderr, chunk); });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, options.timeoutMs ?? 30 * 60 * 1000);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: 1, timedOut, overflow, stdout, stderr, error: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: code ?? 1, timedOut, overflow, stdout, stderr });
    });
  });
}

export async function buildPostgresPitrImage(options = {}, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const contractSha256 = await postgresPitrImageContractSha256(root);
  const result = await (dependencies.runCommand ?? runPitrImageBuildCommand)("docker", [
    "build",
    "--file", "tools/database/postgres-pgbackrest/Dockerfile",
    "--build-arg", `FOUNDRY_PITR_CONTRACT_SHA256=${contractSha256}`,
    "--tag", PITR_IMAGE,
    "."
  ], { timeoutMs: options.timeoutMs ?? 30 * 60 * 1000, maxOutputBytes: 4 * 1024 * 1024, cwd: root });
  if (result.exitCode !== 0 || result.timedOut || result.overflow) {
    throw new Error(`PITR image build failed: ${String(result.stderr || result.stdout || result.error || "unknown error").trim()}`);
  }
  const image = await (dependencies.readImage ?? readPitrImageStatus)(root);
  if (!image.ready || image.contractSha256 !== contractSha256) {
    throw new Error("built PITR image does not contain the current source contract identity");
  }
  return { status: "ok", image: PITR_IMAGE, imageId: image.imageId, contractSha256 };
}

async function main() {
  if (process.argv.slice(2).some((arg) => arg === "--help" || arg === "-h")) {
    console.log("Build the Foundry PostgreSQL pgBackRest image and bind it to the current Dockerfile and entrypoint SHA-256 contract.");
    return;
  }
  console.log(JSON.stringify(await buildPostgresPitrImage(), null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
