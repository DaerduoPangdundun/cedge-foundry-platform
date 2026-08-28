import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { runDockerVolumeAudit } from "./audit_foundry_platform_docker_volumes.mjs";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  buildDockerVolumeRetirementPlan,
  parseDockerVolumeRetirementPlanArgs
} from "./platform_docker_volume_retirement_contract.mjs";

const REPORT_RETENTION = 64;

function printHelp() {
  console.log([
    "External Docker volume retirement planner",
    "",
    "Usage:",
    "  npm run db:storage:volumes:retirement-plan -- --volume EXACT_NAME [--volume EXACT_NAME]",
    "  npm run db:storage:volumes:retirement-plan -- --volume EXACT_NAME --expect-inventory-sha256 SHA256",
    "",
    "Safety:",
    "  Generates a review plan only; this tool cannot delete Docker volumes.",
    "  Exact names are mandatory. Globs and project-wide selection are unsupported.",
    "  A fresh live audit rejects active, Compose-declared, Foundry-owned, and protected volumes.",
    "  The plan pins both the full inventory hash and the exact selected-volume fingerprint.",
    "",
    "Options:",
    "  --volume NAME                     Exact external Docker volume name; repeatable.",
    "  --expect-inventory-sha256 SHA256  Fail if the live inventory differs.",
    "  --output-dir PATH                 Artifact directory below the repository root.",
    "  --no-write                        Print the plan without writing an artifact."
  ].join("\n"));
}

function insideRoot(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

async function writePlanArtifacts(plan, root, outputDir) {
  const resolvedOutputDir = resolve(root, outputDir);
  if (!insideRoot(root, resolvedOutputDir)) throw new Error("outputDir must resolve below the repository root");
  await mkdir(resolvedOutputDir, { recursive: true });
  const timestamp = plan.generatedAt.replace(/[:.]/gu, "-");
  const reportPath = join(resolvedOutputDir, `${timestamp}-docker-volume-retirement-plan.json`);
  const latestPath = join(resolvedOutputDir, "latest.json");
  const payload = `${JSON.stringify(plan, null, 2)}\n`;
  await writeFile(reportPath, payload, { flag: "wx", mode: 0o600 });
  await writeFile(latestPath, payload, { mode: 0o600 });
  const reports = (await readdir(resolvedOutputDir))
    .filter((name) => name.endsWith("-docker-volume-retirement-plan.json"))
    .sort()
    .reverse();
  for (const name of reports.slice(REPORT_RETENTION)) await rm(join(resolvedOutputDir, basename(name)), { force: true });
  return { outputDir: resolvedOutputDir, reportPath, latestPath };
}

export async function runDockerVolumeRetirementPlan(options, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const audit = await (dependencies.runAudit ?? runDockerVolumeAudit)({ writeArtifacts: false }, { root });
  const plan = buildDockerVolumeRetirementPlan(audit, options.volumes, {
    expectedInventorySha256: options.expectedInventorySha256,
    generatedAt: dependencies.now?.() ?? new Date()
  });
  const artifacts = options.writeArtifacts === false
    ? undefined
    : await writePlanArtifacts(plan, root, options.outputDir ?? "artifacts/db-volume-retirement-plans");
  return { ...plan, artifacts };
}

async function main() {
  const options = parseDockerVolumeRetirementPlanArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  const plan = await runDockerVolumeRetirementPlan(options);
  console.log(JSON.stringify(plan, null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
