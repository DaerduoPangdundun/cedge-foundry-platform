import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { checkPitrConfiguration, loadPitrEnvironment, readPitrConfig } from "./check_foundry_platform_postgres_pitr_config.mjs";

const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const BACKUP_TYPES = new Set(["full", "diff", "incr"]);
const MAX_CAPACITY_BACKUPS = 128;

function printHelp() {
  console.log([
    "Foundry PostgreSQL pgBackRest off-host base backup",
    "",
    "Usage:",
    "  npm run docker:backup:pitr:base",
    "  npm run docker:backup:pitr:base:apply",
    "",
    "Behavior:",
    "  Defaults to a read-only plan and requires --apply to execute pgBackRest.",
    "  Requires the opt-in PITR PostgreSQL container to be running with archive_mode and pgBackRest already enabled.",
    "  Runs stanza-create, archive checks, repository inventory, and one encrypted full/diff/incr backup in order.",
    "  Use --type=policy to select weekly full, daily differential, and otherwise incremental backup chains.",
    "  Writes bounded atomic base-backup evidence only after repository metadata proves a complete backup.",
    "  Never starts, restarts, recreates, or restores PostgreSQL.",
    "",
    "Exit codes:",
    "  0  Plan is valid or the full backup completed with evidence.",
    "  1  Configuration, live archive state, backup, or repository verification failed."
  ].join("\n"));
}

function numberArg(args, name, fallback, minimum, maximum) {
  const index = args.indexOf(name);
  const value = index >= 0 ? Number(args[index + 1]) : NaN;
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, Math.floor(value))) : fallback;
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function parsePitrBaseBackupArgs(args) {
  const backupType = stringArg(args, "--type", "full");
  if (backupType !== "policy" && !BACKUP_TYPES.has(backupType)) throw new Error("PITR backup type must be policy, full, diff, or incr");
  const fullEveryHours = numberArg(args, "--full-every-hours", 7 * 24, 24, 31 * 24);
  const diffEveryHours = numberArg(args, "--diff-every-hours", 24, 6, 7 * 24);
  if (diffEveryHours >= fullEveryHours) throw new Error("PITR differential interval must be shorter than the full interval");
  return {
    apply: args.includes("--apply"),
    container: stringArg(args, "--container", "foundry-platform-postgres"),
    evidenceDir: stringArg(args, "--evidence-dir", "artifacts/postgres-pitr"),
    timeoutMs: numberArg(args, "--timeout-minutes", DEFAULT_TIMEOUT_MS / 60_000, 5, 24 * 60) * 60_000,
    backupType,
    fullEveryMs: fullEveryHours * HOUR_MS,
    diffEveryMs: diffEveryHours * HOUR_MS
  };
}

function inside(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

function appendBounded(current, chunk, maximumBytes) {
  if (Buffer.byteLength(current) >= maximumBytes) return current;
  return (current + chunk).slice(0, maximumBytes);
}

export async function runPitrCommand(step, options = {}) {
  return await new Promise((resolvePromise) => {
    const started = Date.now();
    const child = spawn(step.command, step.args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout = appendBounded(stdout, chunk, MAX_OUTPUT_BYTES); });
    child.stderr.on("data", (chunk) => { stderr = appendBounded(stderr, chunk, 64 * 1024); });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: -1, timedOut, durationMs: Date.now() - started, stdout, stderr, error: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: code ?? -1, timedOut, durationMs: Date.now() - started, stdout, stderr });
    });
  });
}

export function pitrBaseBackupCommandPlan(config, options = {}) {
  const backupType = options.backupType ?? "full";
  if (!BACKUP_TYPES.has(backupType)) throw new Error("Concrete PITR backup type must be full, diff, or incr");
  const prefix = ["exec", "--user", "postgres", options.container ?? "foundry-platform-postgres"];
  const repositoryCommands = new Set(["backup", "info", "restore"]);
  const pgBackRest = (operation, ...args) => ({ command: "docker", args: [...prefix, "pgbackrest", `--stanza=${config.stanza}`,
    ...(repositoryCommands.has(operation) ? ["--repo=1"] : []), "--log-level-console=info", operation, ...args] });
  return [
    { id: "live-archive-settings", command: "docker", args: [...prefix, "psql", "-XAt", "-d", "postgres", "-c", "select current_setting('archive_mode'), current_setting('archive_command'), current_setting('wal_level')"] },
    { id: "stanza-create", ...pgBackRest("stanza-create") },
    { id: "pre-backup-archive-check", ...pgBackRest("check") },
    { id: "repository-info-before", ...pgBackRest("info", "--output=json") },
    { id: `${backupType}-base-backup`, ...pgBackRest("backup", `--type=${backupType}`) },
    { id: "post-backup-archive-check", ...pgBackRest("check") },
    { id: "repository-info", ...pgBackRest("info", "--output=json") }
  ];
}

export function parsePgBackRestJson(output) {
  const exactSystemIdentifiers = String(output).replace(/("system-id"\s*:\s*)(\d{10,30})(?=\s*[,}])/gu, '$1"$2"');
  return JSON.parse(exactSystemIdentifiers);
}

function completeBackups(stanza) {
  return (Array.isArray(stanza?.backup) ? stanza.backup : [])
    .filter((item) => item?.error !== true && BACKUP_TYPES.has(item?.type) && item?.label && Number(item?.timestamp?.stop) > 0)
    .sort((left, right) => Number(right.timestamp.stop) - Number(left.timestamp.stop));
}

function parseRepositoryStanza(output, config, options = {}) {
  const info = parsePgBackRestJson(output);
  if (!Array.isArray(info) || info.length !== 1) throw new Error("pgBackRest info must contain exactly one stanza");
  const stanza = info[0];
  const allowedStatusCodes = options.allowEmpty ? new Set([0, 2]) : new Set([0]);
  if (stanza.name !== config.stanza || !allowedStatusCodes.has(Number(stanza.status?.code)) || stanza.cipher !== "aes-256-cbc") {
    throw new Error("pgBackRest stanza or encrypted repository status is invalid");
  }
  const repository = Array.isArray(stanza.repo) ? stanza.repo.find((item) => Number(item.key) === 1) : undefined;
  const allowedRepositoryStatusCodes = options.allowEmpty ? new Set([0, 2]) : new Set([0]);
  if (!repository || !allowedRepositoryStatusCodes.has(Number(repository.status?.code))) throw new Error("pgBackRest S3 repository is not healthy");
  return { stanza, backups: completeBackups(stanza) };
}

export function selectPitrBackupType(output, config, options = {}, nowValue = new Date()) {
  const { backups } = parseRepositoryStanza(output, config, { allowEmpty: true });
  const nowMs = nowValue instanceof Date ? nowValue.getTime() : Date.parse(nowValue);
  if (!Number.isFinite(nowMs)) throw new Error("PITR backup policy clock is invalid");
  const fullEveryMs = Number(options.fullEveryMs ?? 7 * 24 * HOUR_MS);
  const diffEveryMs = Number(options.diffEveryMs ?? 24 * HOUR_MS);
  if (!Number.isFinite(fullEveryMs) || !Number.isFinite(diffEveryMs) || diffEveryMs <= 0 || fullEveryMs <= diffEveryMs) {
    throw new Error("PITR backup policy intervals are invalid");
  }
  const latestFull = backups.find((item) => item.type === "full");
  const latestFullAt = Number(latestFull?.timestamp?.stop) * 1000;
  if (!latestFull || nowMs - latestFullAt >= fullEveryMs) return "full";
  if (latestFullAt > nowMs + 5 * 60 * 1000) throw new Error("pgBackRest full backup timestamp is in the future");
  const latestDiff = backups.find((item) => item.type === "diff" && Number(item.timestamp.stop) * 1000 >= latestFullAt);
  const latestDiffAt = Number(latestDiff?.timestamp?.stop) * 1000;
  if (!latestDiff || nowMs - latestDiffAt >= diffEveryMs) return "diff";
  if (latestDiffAt > nowMs + 5 * 60 * 1000) throw new Error("pgBackRest differential backup timestamp is in the future");
  return "incr";
}

function backupSize(item) {
  const databaseBytes = Number(item?.info?.size);
  const databaseDeltaBytes = Number(item?.info?.delta);
  const repositoryDeltaBytes = Number(item?.info?.repository?.delta);
  if (!Number.isFinite(databaseBytes) || databaseBytes <= 0 || !Number.isFinite(databaseDeltaBytes) || databaseDeltaBytes < 0
    || !Number.isFinite(repositoryDeltaBytes) || repositoryDeltaBytes < 0) {
    throw new Error("pgBackRest capacity metadata is invalid");
  }
  return { databaseBytes, databaseDeltaBytes, repositoryDeltaBytes };
}

function mean(values) {
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : undefined;
}

export function buildPitrBackupCapacitySnapshot(output, config, options = {}) {
  const { backups } = parseRepositoryStanza(output, config);
  if (backups.length > MAX_CAPACITY_BACKUPS) throw new Error(`pgBackRest capacity history exceeds ${MAX_CAPACITY_BACKUPS} backups`);
  const measured = backups.map((backup) => ({ type: backup.type, ...backupSize(backup) }));
  const latestDatabaseBytes = measured[0]?.databaseBytes;
  const retainedBackupRepositoryBytes = measured.reduce((sum, item) => sum + item.repositoryDeltaBytes, 0);
  const typeCounts = Object.fromEntries([...BACKUP_TYPES].map((type) => [type, measured.filter((item) => item.type === type).length]));
  const meanRepositoryDeltaBytes = Object.fromEntries([...BACKUP_TYPES].map((type) => [
    type,
    mean(measured.filter((item) => item.type === type).map((item) => item.repositoryDeltaBytes)) ?? null
  ]));
  const schedulerEveryMs = Number(options.schedulerEveryMs ?? 6 * HOUR_MS);
  const fullEveryMs = Number(options.fullEveryMs ?? 7 * 24 * HOUR_MS);
  const diffEveryMs = Number(options.diffEveryMs ?? 24 * HOUR_MS);
  const retentionFull = Number(options.retentionFull ?? config.retentionFull ?? 7);
  if (!Number.isFinite(schedulerEveryMs) || !Number.isFinite(fullEveryMs) || !Number.isFinite(diffEveryMs)
    || schedulerEveryMs <= 0 || diffEveryMs <= schedulerEveryMs || fullEveryMs <= diffEveryMs
    || !Number.isInteger(retentionFull) || retentionFull < 2 || retentionFull > 64) {
    throw new Error("PITR capacity policy intervals or retention are invalid");
  }
  const backupsPerFullCycle = Math.ceil(fullEveryMs / schedulerEveryMs);
  const diffPerFullCycle = Math.floor((fullEveryMs - 1) / diffEveryMs);
  const incrPerFullCycle = backupsPerFullCycle - 1 - diffPerFullCycle;
  const forecastAvailable = [...BACKUP_TYPES].every((type) => Number.isFinite(meanRepositoryDeltaBytes[type]));
  const estimatedRepositoryBytesPerFullCycle = forecastAvailable
    ? meanRepositoryDeltaBytes.full + diffPerFullCycle * meanRepositoryDeltaBytes.diff + incrPerFullCycle * meanRepositoryDeltaBytes.incr
    : null;
  const estimatedRetainedBackupRepositoryBytes = forecastAvailable
    ? estimatedRepositoryBytesPerFullCycle * retentionFull
    : null;
  return {
    scope: "pgbackrest-backup-payloads-excluding-wal-archive",
    observedBackups: measured.length,
    typeCounts,
    latestDatabaseBytes,
    retainedBackupRepositoryBytes,
    retainedBackupToCurrentDatabaseRatio: latestDatabaseBytes > 0
      ? Number((retainedBackupRepositoryBytes / latestDatabaseBytes).toFixed(6))
      : null,
    meanRepositoryDeltaBytes,
    policy: { backupsPerFullCycle, fullPerCycle: 1, diffPerFullCycle, incrPerFullCycle, retainedFullCycles: retentionFull },
    forecastAvailable,
    estimatedRepositoryBytesPerFullCycle,
    estimatedRetainedBackupRepositoryBytes,
    recommendedBackupCapacityBytes: forecastAvailable ? Math.ceil(estimatedRetainedBackupRepositoryBytes * 1.25) : null,
    walArchiveCapacityMeasured: false
  };
}

function parseLiveSettings(output, stanza) {
  const [archiveMode, archiveCommand, walLevel] = String(output).trim().split("|");
  if (archiveMode !== "on" && archiveMode !== "always") throw new Error("live PostgreSQL archive_mode is not enabled");
  if (!archiveCommand?.includes("pgbackrest") || !archiveCommand.includes(`--stanza=${stanza}`)) throw new Error("live PostgreSQL archive_command is not bound to the configured pgBackRest stanza");
  if (!new Set(["replica", "logical"]).has(walLevel)) throw new Error("live PostgreSQL wal_level cannot support PITR");
  return { archiveMode, walLevel };
}

function isoFromEpoch(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error("pgBackRest backup timestamp is invalid");
  return new Date(number * 1000).toISOString();
}

export function parsePgBackRestBaseBackupInfo(output, config, expectedType = "full", options = {}) {
  if (!BACKUP_TYPES.has(expectedType)) throw new Error("Expected PITR backup type must be full, diff, or incr");
  const { stanza, backups } = parseRepositoryStanza(output, config);
  const backup = backups.find((item) => item.type === expectedType);
  if (!backup?.lsn?.start || !backup.lsn?.stop || !backup.archive?.start || !backup.archive?.stop) throw new Error(`pgBackRest has no complete ${expectedType} backup with WAL boundaries`);
  if (options.previousLabels?.has(backup.label)) throw new Error("pgBackRest did not create a new backup label");
  const database = Array.isArray(stanza.db)
    ? stanza.db.find((item) => Number(item.id) === Number(backup.database?.id) && Number(item["repo-key"]) === 1)
    : undefined;
  if (!database?.["system-id"] || String(database.version) !== "18") throw new Error("pgBackRest backup database identity is missing or not PostgreSQL 18");
  const timeline = Number.parseInt(String(backup.archive.start).slice(0, 8), 16);
  if (!Number.isInteger(timeline) || timeline < 1) throw new Error("pgBackRest WAL timeline is invalid");
  const databaseBytes = Number(backup.info?.size);
  const databaseDeltaBytes = Number(backup.info?.delta);
  const repositoryDeltaBytes = Number(backup.info?.repository?.delta);
  const repositoryDeltaMapBytes = Number(backup.info?.repository?.["delta-map"] ?? 0);
  const repositorySizeMapBytes = Number(backup.info?.repository?.["size-map"] ?? 0);
  if (!Number.isFinite(databaseBytes) || databaseBytes <= 0 || !Number.isFinite(databaseDeltaBytes) || databaseDeltaBytes < 0
    || !Number.isFinite(repositoryDeltaBytes) || repositoryDeltaBytes < 0 || !Number.isFinite(repositoryDeltaMapBytes)
    || repositoryDeltaMapBytes < 0 || !Number.isFinite(repositorySizeMapBytes) || repositorySizeMapBytes < 0) {
    throw new Error("pgBackRest backup size metadata is invalid");
  }
  const identity = {
    stanza: config.stanza,
    sourceId: config.sourceId,
    label: backup.label,
    backupType: expectedType,
    systemId: String(database["system-id"]),
    databaseId: Number(database.id),
    timeline,
    startLsn: backup.lsn.start,
    endLsn: backup.lsn.stop,
    archiveStart: backup.archive.start,
    archiveStop: backup.archive.stop,
    completedAt: isoFromEpoch(backup.timestamp.stop)
  };
  return {
    kind: "platform_postgres_pitr_base_backup_evidence",
    version: 1,
    status: "ok",
    method: "pgbackrest",
    completedAt: identity.completedAt,
    stanza: config.stanza,
    sourceId: config.sourceId,
    backupLabel: backup.label,
    backupType: expectedType,
    chainFullBackupLabel: String(backup.label).split("_")[0],
    backupIdentitySha256: createHash("sha256").update(JSON.stringify(identity)).digest("hex").toUpperCase(),
    startLsn: backup.lsn.start,
    endLsn: backup.lsn.stop,
    archiveStart: backup.archive.start,
    archiveStop: backup.archive.stop,
    timeline,
    databaseSystemId: String(database["system-id"]),
    repositoryType: "s3",
    repositoryBucket: config.bucket,
    repositoryPath: `/foundry/postgres-pitr/${config.sourceId}`,
    repositoryCipher: "aes-256-cbc",
    repositoryVerified: true,
    manifestVerified: true,
    offHostVerified: true,
    databaseBytes,
    databaseDeltaBytes,
    repositoryDeltaBytes,
    repositoryDeltaMapBytes,
    repositorySizeMapBytes
  };
}

export async function writePitrBaseBackupEvidence(root, evidenceDir, evidence) {
  const directory = resolve(root, evidenceDir);
  if (!inside(root, directory)) throw new Error("PITR evidence directory must resolve below the repository root");
  await mkdir(directory, { recursive: true });
  const timestamp = evidence.completedAt.replace(/[-:.TZ]/gu, "");
  const path = join(directory, `base-backup-${timestamp}.json`);
  const temporary = `${path}.partial-${process.pid}-${Date.now()}`;
  await writeFile(temporary, JSON.stringify(evidence, null, 2), { encoding: "utf8", flag: "wx", mode: 0o600 });
  try {
    const handle = await open(temporary, "r+");
    try { await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, path);
  } catch (error) { await rm(temporary, { force: true }); throw error; }
  return path;
}

export async function runPitrBaseBackup(options = {}, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const environment = dependencies.environment ?? process.env;
  await (dependencies.loadEnvironment ?? loadPitrEnvironment)(root, environment);
  const config = (dependencies.readConfig ?? readPitrConfig)(environment);
  if (!config.enabled) return { status: "not_configured", summary: { applied: false, pitrEnabled: false } };
  const preflight = await (dependencies.checkConfiguration ?? checkPitrConfiguration)({}, { root, environment, loadEnvironment: async () => undefined });
  if (preflight.status !== "ok") return { status: "critical", summary: { applied: false, pitrEnabled: true, preflight } };
  const requestedType = options.backupType ?? "full";
  if (requestedType !== "policy" && !BACKUP_TYPES.has(requestedType)) throw new Error("PITR backup type must be policy, full, diff, or incr");
  const previewType = requestedType === "policy" ? "full" : requestedType;
  let plan = pitrBaseBackupCommandPlan(config, { ...options, backupType: previewType });
  if (!options.apply) {
    const steps = plan.map((step) => step.id === `${previewType}-base-backup` && requestedType === "policy" ? "policy-selected-base-backup" : step.id);
    return { status: "planned", summary: { applied: false, pitrEnabled: true, stanza: config.stanza, bucket: config.bucket, requestedType, steps } };
  }
  const results = [];
  for (const step of plan.slice(0, 4)) {
    const result = await (dependencies.runCommand ?? runPitrCommand)(step, options);
    results.push({ id: step.id, ...result });
    if (result.exitCode !== 0 || result.timedOut) return { status: "critical", summary: { applied: true, failedStep: step.id }, steps: results };
  }
  const beforeInventory = parseRepositoryStanza(results.at(-1).stdout, config, { allowEmpty: true });
  const selectedType = requestedType === "policy"
    ? selectPitrBackupType(results.at(-1).stdout, config, options, dependencies.now?.() ?? new Date())
    : requestedType;
  plan = pitrBaseBackupCommandPlan(config, { ...options, backupType: selectedType });
  for (const step of plan.slice(4)) {
    const result = await (dependencies.runCommand ?? runPitrCommand)(step, options);
    results.push({ id: step.id, ...result });
    if (result.exitCode !== 0 || result.timedOut) return { status: "critical", summary: { applied: true, selectedType, failedStep: step.id }, steps: results };
  }
  const live = parseLiveSettings(results[0].stdout, config.stanza);
  const evidence = parsePgBackRestBaseBackupInfo(results.at(-1).stdout, config, selectedType, {
    previousLabels: new Set(beforeInventory.backups.map((item) => item.label))
  });
  evidence.capacity = buildPitrBackupCapacitySnapshot(results.at(-1).stdout, config, options);
  const evidencePath = await (dependencies.writeEvidence ?? writePitrBaseBackupEvidence)(root, options.evidenceDir ?? "artifacts/postgres-pitr", evidence);
  return { status: "ok", summary: { applied: true, pitrEnabled: true, live, requestedType, selectedType, backupLabel: evidence.backupLabel,
    backupIdentitySha256: evidence.backupIdentitySha256, completedAt: evidence.completedAt, databaseBytes: evidence.databaseBytes,
    databaseDeltaBytes: evidence.databaseDeltaBytes, repositoryDeltaBytes: evidence.repositoryDeltaBytes,
    capacity: evidence.capacity, evidencePath }, steps: results };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const report = await runPitrBaseBackup(parsePitrBaseBackupArgs(args));
  console.log(JSON.stringify(report, null, 2));
  if (report.status === "critical") process.exitCode = 1;
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
