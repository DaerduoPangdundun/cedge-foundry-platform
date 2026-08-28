import { spawn } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";

const readinessChecks = [
  {
    id: "schemaBaseline",
    label: "Schema baseline checksum status",
    script: "database/check_foundry_platform_db_schema.mjs"
  },
  {
    id: "criticalIndexes",
    label: "Critical index status",
    script: "database/check_foundry_platform_db_indexes.mjs"
  }
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL readiness status check",
    "",
    "Usage:",
    "  npm run db:readiness:status",
    "  npm run db:readiness:repair-plan",
    "  npm run db:readiness:status:help",
    "  npm run db:readiness:status:test",
    "  npm run db:readiness:status -- --help",
    "",
    "Behavior:",
    "  Runs read-only schema baseline and critical-index diagnostics.",
    "  Parses their JSON output into one readiness summary.",
    "  With --repair-plan, also aggregates the child read-only repair plans.",
    "  Does not modify schema, repair indexes, or repair schema baseline checksum drift.",
    "",
    "Exit codes:",
    "  0  Schema baseline and critical indexes are both ready.",
    "  1  One or more readiness checks are not ready.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL."
  ].join("\n"));
}

export function summarizeReadiness(results) {
  const checks = results.map((result) => {
    const status = result.parsed?.status ?? "error";
    return {
      id: result.id,
      label: result.label,
      status,
      ready: result.exitCode === 0 && status === "ok",
      exitCode: result.exitCode,
      summary: result.parsed?.summary,
      error: result.error,
      stderr: result.stderr || undefined
    };
  });
  return {
    status: checks.every((check) => check.ready) ? "ready" : "not_ready",
    checks
  };
}

export function countRepairPlanSqlStatements(plan) {
  const items = Array.isArray(plan) ? plan : plan?.steps;
  if (!Array.isArray(items)) return 0;
  return items.reduce((total, item) => {
    if (Array.isArray(item.steps)) {
      return total + item.steps.filter((step) => typeof step.sql === "string" && step.sql.trim()).length;
    }
    return total + [
      item.statusCorrectionSql,
      item.createSql,
      item.dropSql,
      item.renameSql,
      item.sql
    ].filter((sql) => typeof sql === "string" && sql.trim()).length;
  }, 0);
}

export function summarizeReadinessRepairPlan(results) {
  const readiness = summarizeReadiness(results);
  const repairChecks = results.map((result) => {
    const plan = result.parsed?.repairPlan;
    const steps = Array.isArray(plan) ? plan : plan?.steps;
    const sqlStatementCount = countRepairPlanSqlStatements(plan);
    return {
      id: result.id,
      label: result.label,
      status: result.parsed?.status ?? "error",
      ready: result.exitCode === 0 && result.parsed?.status === "ok",
      summary: result.parsed?.summary,
      repairPlan: plan,
      repairStepCount: Array.isArray(steps) ? steps.length : 0,
      sqlStatementCount,
      error: result.error,
      stderr: result.stderr || undefined
    };
  });
  const repairStepCount = repairChecks.reduce((total, check) => total + check.repairStepCount, 0);
  const sqlStatementCount = repairChecks.reduce((total, check) => total + check.sqlStatementCount, 0);
  return {
    ...readiness,
    repairPlan: {
      status: readiness.status === "ready" ? "not_needed" : "review_required",
      readOnly: true,
      repairStepCount,
      sqlStatementCount,
      checks: repairChecks
    }
  };
}

function parseJsonOutput(output) {
  const trimmed = output.trim();
  if (!trimmed) return undefined;
  return JSON.parse(trimmed);
}

function runNodeScript(scriptPath, args = []) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd: process.cwd(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (exitCode) => {
      let parsed;
      let error;
      try {
        parsed = parseJsonOutput(stdout);
      } catch (parseError) {
        error = `Unable to parse JSON output: ${parseError.message}`;
      }
      resolve({
        exitCode,
        stdout,
        stderr,
        parsed,
        error
      });
    });
    child.on("error", (error) => {
      resolve({
        exitCode: 1,
        stdout,
        stderr,
        error: error.message
      });
    });
  });
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const includeRepairPlan = args.includes("--repair-plan");

  const root = resolveRepoRoot(process.cwd());
  const results = [];
  for (const check of readinessChecks) {
    const result = await runNodeScript(
      join(root, "tools", check.script),
      includeRepairPlan ? ["--repair-plan"] : []
    );
    results.push({
      id: check.id,
      label: check.label,
      ...result
    });
  }

  const summary = includeRepairPlan
    ? summarizeReadinessRepairPlan(results)
    : summarizeReadiness(results);
  console.log(JSON.stringify({
    checkedAt: new Date().toISOString(),
    ...summary
  }, null, 2));
  if (summary.status !== "ready") {
    process.exitCode = 1;
  }
}

if (isMainModule()) {
  await main();
}
