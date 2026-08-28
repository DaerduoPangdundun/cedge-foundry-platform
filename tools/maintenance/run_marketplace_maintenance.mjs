import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "../database/check_foundry_platform_db_schema.mjs";

const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";
const DEFAULT_NAMESPACE = "foundry";
const DEFAULT_BLOB_NAMESPACE = "foundry-platform";

export const MARKETPLACE_MAINTENANCE_COMPONENTS = Object.freeze([
  "installationHistory",
  "publicationSourceHistory",
  "productBlobs"
]);

export const defaultMarketplaceMaintenanceOptions = Object.freeze({
  organizationId: DEFAULT_ORGANIZATION_ID,
  spaceId: DEFAULT_SPACE_ID,
  namespace: DEFAULT_NAMESPACE,
  blobNamespace: DEFAULT_BLOB_NAMESPACE,
  installationRetentionDays: 730,
  publicationRetentionDays: 730,
  blobGraceDays: 7,
  scanLimit: 1_000,
  archiveLimit: 100,
  batchSize: 100,
  maxBatches: 10,
  blobPageLimit: 500,
  blobMaxPages: 100,
  blobMaxBlobs: 500,
  outputDir: "artifacts/marketplace-maintenance"
});

const BAD_STATUSES = new Set(["partial", "attention", "critical", "error", "failed", "blocked"]);

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function positiveIntegerArg(args, name, fallback, max = 100_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isSafeInteger(value) || value <= 0 || value > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}.`);
  }
  return value;
}

function explicitStringArg(args, name) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function parseMarketplaceMaintenanceArgs(
  args,
  env = process.env
) {
  const organizationId = stringArg(args, "--organization-id", DEFAULT_ORGANIZATION_ID);
  const spaceId = stringArg(args, "--space-id", DEFAULT_SPACE_ID);
  const namespace = stringArg(args, "--namespace", DEFAULT_NAMESPACE);
  const blobNamespace = stringArg(
    args,
    "--blob-namespace",
    env.PLATFORM_FOUNDRY_RUNTIME_ID?.trim()
      || env.PLATFORM_PRESET_ID?.trim()
      || DEFAULT_BLOB_NAMESPACE
  );
  const execute = args.includes("--yes");
  const exportMode = args.includes("--export");
  if (execute && exportMode) {
    throw new Error("Choose either --export or --yes; export never modifies PostgreSQL.");
  }
  if (execute && (!explicitStringArg(args, "--organization-id")
    || !explicitStringArg(args, "--space-id")
    || !explicitStringArg(args, "--namespace")
    || !explicitStringArg(args, "--blob-namespace"))) {
    throw new Error(
      "Marketplace maintenance --yes requires explicit --organization-id, --space-id, --namespace, and --blob-namespace."
    );
  }
  if (execute && (!explicitStringArg(args, "--installation-archive-manifest")
    || !explicitStringArg(args, "--publication-archive-manifest"))) {
    throw new Error(
      "Marketplace maintenance --yes requires --installation-archive-manifest and --publication-archive-manifest."
    );
  }
  if (args.includes("--skip-installations")
    && args.includes("--skip-publications")
    && args.includes("--skip-blobs")) {
    throw new Error("Marketplace maintenance cannot skip every component.");
  }
  return {
    execute,
    exportMode,
    strict: args.includes("--strict"),
    skipInstallations: args.includes("--skip-installations"),
    skipPublications: args.includes("--skip-publications"),
    skipBlobs: args.includes("--skip-blobs"),
    organizationId,
    spaceId,
    namespace,
    blobNamespace,
    installationRetentionDays: positiveIntegerArg(
      args,
      "--installation-retention-days",
      defaultMarketplaceMaintenanceOptions.installationRetentionDays,
      36_500
    ),
    publicationRetentionDays: positiveIntegerArg(
      args,
      "--publication-retention-days",
      defaultMarketplaceMaintenanceOptions.publicationRetentionDays,
      36_500
    ),
    blobGraceDays: positiveIntegerArg(
      args,
      "--blob-grace-days",
      defaultMarketplaceMaintenanceOptions.blobGraceDays,
      3_650
    ),
    scanLimit: positiveIntegerArg(args, "--scan-limit", defaultMarketplaceMaintenanceOptions.scanLimit, 50_000),
    archiveLimit: positiveIntegerArg(args, "--archive-limit", defaultMarketplaceMaintenanceOptions.archiveLimit, 5_000),
    batchSize: positiveIntegerArg(args, "--batch-size", defaultMarketplaceMaintenanceOptions.batchSize, 1_000),
    maxBatches: positiveIntegerArg(args, "--max-batches", defaultMarketplaceMaintenanceOptions.maxBatches, 100),
    blobPageLimit: positiveIntegerArg(args, "--blob-page-limit", defaultMarketplaceMaintenanceOptions.blobPageLimit, 1_000),
    blobMaxPages: positiveIntegerArg(args, "--blob-max-pages", defaultMarketplaceMaintenanceOptions.blobMaxPages, 100_000),
    blobMaxBlobs: positiveIntegerArg(args, "--blob-max-blobs", defaultMarketplaceMaintenanceOptions.blobMaxBlobs, 100_000),
    outputDir: stringArg(args, "--output-dir", defaultMarketplaceMaintenanceOptions.outputDir),
    installationArchiveManifest: explicitStringArg(args, "--installation-archive-manifest"),
    publicationArchiveManifest: explicitStringArg(args, "--publication-archive-manifest")
  };
}

export function marketplaceMaintenanceComponentArgs(options, component, root) {
  const tenantArgs = [
    "--organization-id", options.organizationId,
    "--space-id", options.spaceId,
    "--namespace", options.namespace
  ];
  if (component === "installationHistory") {
    if (options.execute) {
      return [
        join(root, "tools", "database", "archive_marketplace_installation_history.mjs"),
        "--yes",
        "--archive-manifest", resolve(root, options.installationArchiveManifest),
        "--batch-size", String(options.batchSize),
        "--max-batches", String(options.maxBatches),
        ...tenantArgs
      ];
    }
    return [
      join(root, "tools", "database", "archive_marketplace_installation_history.mjs"),
      ...(options.exportMode ? ["--export"] : []),
      "--strict",
      "--limit", String(options.archiveLimit),
      "--scan-limit", String(options.scanLimit),
      "--retention-days", String(options.installationRetentionDays),
      "--output-dir", resolve(root, options.outputDir, "installation-history"),
      ...tenantArgs
    ];
  }
  if (component === "publicationSourceHistory") {
    if (options.execute) {
      return [
        join(root, "tools", "database", "archive_marketplace_published_source_history.mjs"),
        "--yes",
        "--archive-manifest", resolve(root, options.publicationArchiveManifest),
        "--batch-size", String(options.batchSize),
        "--max-batches", String(options.maxBatches),
        ...tenantArgs
      ];
    }
    return [
      join(root, "tools", "database", "archive_marketplace_published_source_history.mjs"),
      ...(options.exportMode ? ["--export"] : []),
      "--strict",
      "--limit", String(options.archiveLimit),
      "--scan-limit", String(options.scanLimit),
      "--retention-days", String(options.publicationRetentionDays),
      "--output-dir", resolve(root, options.outputDir, "publication-source-history"),
      ...tenantArgs
    ];
  }
  if (component === "productBlobs") {
    return [
      join(root, "tools", "maintenance", "run_marketplace_product_blob_retention.ts"),
      ...(options.execute ? ["--yes"] : []),
      "--organization-id", options.organizationId,
      "--space-id", options.spaceId,
      "--blob-namespace", options.blobNamespace,
      "--grace-days", String(options.blobGraceDays),
      "--page-limit", String(options.blobPageLimit),
      "--max-pages", String(options.blobMaxPages),
      "--max-blobs", String(options.blobMaxBlobs)
    ];
  }
  throw new Error(`Unknown Marketplace maintenance component: ${component}`);
}

function childCommand(root, component, args) {
  if (component === "productBlobs") {
    const tsxCli = join(root, "node_modules", "tsx", "dist", "cli.mjs");
    if (!existsSync(tsxCli)) {
      throw new Error("Marketplace maintenance requires the bundled tsx runtime at " + tsxCli + ".");
    }
    return {
      command: process.execPath,
      args: [tsxCli, ...args]
    };
  }
  return { command: process.execPath, args };
}

async function runChildProcess(root, component, args) {
  const child = childCommand(root, component, args);
  return new Promise((resolveResult) => {
    const processHandle = spawn(child.command, child.args, {
      cwd: root,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    processHandle.stdout.setEncoding("utf8");
    processHandle.stderr.setEncoding("utf8");
    processHandle.stdout.on("data", (chunk) => { stdout += chunk; });
    processHandle.stderr.on("data", (chunk) => { stderr += chunk; });
    processHandle.on("error", (error) => resolveResult({
      component,
      command: child.command,
      args: child.args,
      exitCode: 1,
      error: error.message,
      stderr
    }));
    processHandle.on("close", (exitCode) => {
      let parsed;
      let parseError;
      try {
        parsed = stdout.trim() ? JSON.parse(stdout) : undefined;
      } catch (error) {
        parseError = error instanceof Error ? error.message : String(error);
      }
      resolveResult({
        component,
        command: child.command,
        args: child.args,
        exitCode: exitCode ?? 1,
        ...(parsed ? { parsed } : {}),
        ...(parseError ? { error: `Unable to parse child JSON output: ${parseError}` } : {}),
        ...(stderr.trim() ? { stderr: stderr.trim() } : {})
      });
    });
  });
}

function statusValues(value) {
  if (!value || typeof value !== "object") return [];
  const record = value;
  return [
    record.status,
    record.plan?.status,
    record.applied?.status,
    record.summary?.status
  ].filter((status) => typeof status === "string");
}

export function summarizeMarketplaceMaintenanceRun(run) {
  const components = Array.isArray(run?.components) ? run.components : [];
  const summarized = components.map((component) => {
    const statuses = statusValues(component.parsed);
    const plan = component.parsed?.plan;
    const incompletePlan = Boolean(
      plan
      && (
        plan.complete === false
        || plan.scanTruncated === true
        || plan.archiveTruncated === true
        || plan.candidateLimitReached === true
      )
    );
    const unhealthy = component.exitCode !== 0
      || Boolean(component.error)
      || statuses.some((status) => BAD_STATUSES.has(status))
      || incompletePlan;
    return {
      component: component.component,
      status: unhealthy ? "attention" : "ok",
      exitCode: component.exitCode,
      ...(component.parsed ? { resultStatus: component.parsed.status ?? component.parsed.plan?.status ?? "ok" } : {}),
      ...(incompletePlan ? { incompletePlan: true } : {}),
      ...(component.error ? { error: component.error } : {}),
      ...(component.stderr ? { stderr: component.stderr } : {})
    };
  });
  return {
    status: summarized.length && summarized.every((component) => component.status === "ok")
      ? "ok"
      : "attention",
    componentCount: summarized.length,
    attentionCount: summarized.filter((component) => component.status !== "ok").length,
    components: summarized
  };
}

export async function runMarketplaceMaintenance(
  options,
  root = resolveRepoRoot(process.cwd()),
  runner = runChildProcess
) {
  const components = MARKETPLACE_MAINTENANCE_COMPONENTS.filter((component) => {
    if (component === "installationHistory") return !options.skipInstallations;
    if (component === "publicationSourceHistory") return !options.skipPublications;
    return !options.skipBlobs;
  });
  const results = [];
  for (const component of components) {
    const args = marketplaceMaintenanceComponentArgs(options, component, root);
    results.push(await runner(root, component, args));
  }
  return {
    checkedAt: new Date().toISOString(),
    mode: options.execute ? "apply" : options.exportMode ? "export" : "dry-run",
    tenant: {
      organizationId: options.organizationId,
      spaceId: options.spaceId,
      namespace: options.namespace
    },
    blobNamespace: options.blobNamespace,
    components: results,
    summary: summarizeMarketplaceMaintenanceRun({ components: results })
  };
}

function printHelp() {
  console.log([
    "Marketplace infrastructure maintenance runner",
    "",
    "Usage:",
    "  npm run marketplace:maintenance",
    "  npm run marketplace:maintenance -- --strict",
    "  npm run marketplace:maintenance -- --export --output-dir artifacts/marketplace-maintenance/export",
    "  npm run marketplace:maintenance -- --yes --organization-id platform --space-id platform-default --namespace foundry --blob-namespace foundry-platform \\",
    "    --installation-archive-manifest path/to/installation-manifest.json \\",
    "    --publication-archive-manifest path/to/publication-manifest.json",
    "",
    "Behavior:",
    "  Default mode is a bounded, read-only dry-run and is safe to schedule.",
    "  --export creates the two database archive authorities; it still does not delete rows or Blobs.",
    "  --yes is a second, explicit apply phase. It requires explicit tenant scope and both SHA-256-verified archive manifests.",
    "  Product Blob cleanup rechecks all protected references immediately before deletion.",
    "  Installation history, publication source history, and Product Blob cleanup stay separate from Object Index queues.",
    "  Use --skip-installations, --skip-publications, or --skip-blobs for an explicitly bounded component run.",
    "",
    "Exit codes:",
    "  0  All selected maintenance components completed without attention.",
    "  1  A child failed, returned malformed output, or reported an incomplete/attention status."
  ].join("\n"));
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isMainModule()) {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
  } else {
    try {
      const options = parseMarketplaceMaintenanceArgs(args);
      const run = await runMarketplaceMaintenance(options, resolveRepoRoot(process.cwd()));
      console.log(JSON.stringify(run, null, 2));
      if (run.summary.status !== "ok") process.exitCode = 1;
    } catch (error) {
      console.error(error instanceof Error ? error.stack ?? error.message : error);
      process.exitCode = 1;
    }
  }
}
