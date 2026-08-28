import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PITR_IMAGE } from "./check_foundry_platform_postgres_pitr_config.mjs";
import { runPitrDrillCommand } from "./platform_postgres_pitr_recovery_drill_runtime.mjs";
import { parsePgBackRestJson, selectPitrBackupType } from "./run_foundry_platform_postgres_pitr_base_backup.mjs";

export const PITR_INTEGRATION_MINIO_IMAGE = "minio/minio@sha256:1dce27c494a16bae114774f1cec295493f3613142713130c2d22dd5696be6ad3";
export const PITR_INTEGRATION_MC_IMAGE = "minio/mc@sha256:a7fe349ef4bd8521fb8497f55c6042871b2ae640607cf99d9bede5e9bdf11727";

const PGDATA = "/var/lib/postgresql/18/docker";
const STANZA = "pitr-integration";
const DATABASE_USER = "pitr_test";
const DATABASE = "pitr_test";
const BUCKET = "foundry-pitr-integration";

function outputLines(output) {
  return String(output).split(/\r?\n/u).map((value) => value.trim()).filter(Boolean);
}

function requireOk(result, id) {
  if (result.exitCode === 0 && !result.timedOut) return result;
  const tail = String(result.stderr || result.stdout || "").slice(-2048).replace(/[\r\n]+/gu, " ").trim();
  throw new Error(`local S3 PITR integration step failed: ${id}${tail ? ` (${tail})` : ""}`);
}

function parseIso(value, name) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new Error(`${name} is not a valid timestamp`);
  return new Date(timestamp).toISOString();
}

function postgresRecoveryTarget(value) {
  return parseIso(value, "recovery target").replace("T", " ").replace("Z", "+00");
}

function parseBackupInfo(output) {
  const info = parsePgBackRestJson(output);
  const stanza = Array.isArray(info) ? info.find((item) => item.name === STANZA) : undefined;
  const backups = Array.isArray(stanza?.backup) ? stanza.backup.filter((item) => new Set(["full", "diff", "incr"]).has(item.type) && item.error !== true) : [];
  const backup = backups.find((item) => item.type === "incr");
  const database = Array.isArray(stanza?.db) ? stanza.db.find((item) => Number(item.id) === Number(backup?.database?.id)) : undefined;
  if (stanza?.status?.code !== 0 || stanza.cipher !== "aes-256-cbc" || !backup?.label || !database?.["system-id"]
    || !backup.archive?.start || !backup.archive?.stop) throw new Error("local pgBackRest repository metadata is incomplete");
  if (backup.type !== "incr") throw new Error("local pgBackRest repository did not finish the full/diff/incr chain");
  const chainBackups = ["full", "diff", "incr"].map((type) => backups.find((item) => item.type === type));
  if (chainBackups.some((item) => !item)) throw new Error("local pgBackRest backup chain size evidence is incomplete");
  const backupChain = chainBackups.map((item) => ({
    type: item.type,
    label: item.label,
    databaseBytes: Number(item.info?.size ?? 0),
    databaseDeltaBytes: Number(item.info?.delta ?? 0),
    pgBackRestRepositoryDeltaBytes: Number(item.info?.repository?.delta ?? 0),
    pgBackRestRepositoryDeltaMapBytes: Number(item.info?.repository?.["delta-map"] ?? 0),
    pgBackRestRepositorySizeMapBytes: Number(item.info?.repository?.["size-map"] ?? 0)
  }));
  if (backupChain.some((item) => item.databaseBytes <= 0 || item.databaseDeltaBytes < 0 || item.pgBackRestRepositoryDeltaBytes < 0)) {
    throw new Error("local pgBackRest backup chain size evidence is incomplete");
  }
  return {
    backupLabel: backup.label,
    backupType: backup.type,
    chainFullBackupLabel: String(backup.label).split("_")[0],
    backupChain,
    databaseSystemId: String(database["system-id"]),
    archiveStart: backup.archive.start,
    archiveStop: backup.archive.stop
  };
}

function configContents(credentials) {
  return [
    `[${STANZA}]`,
    `pg1-path=${PGDATA}`,
    `pg1-user=${DATABASE_USER}`,
    "",
    "[global]",
    "repo1-type=s3",
    "repo1-path=/foundry/postgres-pitr/local-integration",
    `repo1-s3-bucket=${BUCKET}`,
    "repo1-s3-endpoint=minio",
    "repo1-s3-region=us-east-1",
    "repo1-s3-uri-style=path",
    "repo1-s3-key-type=shared",
    `repo1-s3-key=${credentials.accessKey}`,
    `repo1-s3-key-secret=${credentials.secretKey}`,
    "repo1-storage-port=9000",
    "repo1-storage-ca-file=/etc/pgbackrest/minio-ca.crt",
    "repo1-storage-verify-tls=y",
    "repo1-cipher-type=aes-256-cbc",
    `repo1-cipher-pass=${credentials.cipherPass}`,
    "repo1-bundle=y",
    "repo1-block=y",
    "repo1-retention-full=2",
    "repo1-retention-diff=4",
    "archive-async=y",
    "spool-path=/var/spool/pgbackrest",
    "log-path=/var/log/pgbackrest",
    "process-max=2",
    "start-fast=y",
    "",
    "[global:archive-push]",
    "compress-level=3",
    ""
  ].join("\n");
}

export function createPitrLocalS3IntegrationRuntime({ root, options, suffix }, dependencies = {}) {
  const execute = dependencies.runCommand ?? runPitrDrillCommand;
  const names = {
    network: `foundry-pitr-int-${suffix}`,
    minio: `foundry-pitr-int-minio-${suffix}`,
    source: `foundry-pitr-int-source-${suffix}`,
    recovery: `foundry-pitr-int-recovery-${suffix}`,
    prep: `foundry-pitr-int-prep-${suffix}`,
    restore: `foundry-pitr-int-restore-${suffix}`,
    sourceVolume: `foundry-pitr-int-source-${suffix}`,
    recoveryVolume: `foundry-pitr-int-recovery-${suffix}`,
    repositoryVolume: `foundry-pitr-int-repository-${suffix}`
  };
  const credentials = {
    accessKey: `pitrint${suffix}`,
    secretKey: randomBytes(24).toString("hex"),
    cipherPass: randomBytes(32).toString("hex"),
    databasePassword: randomBytes(24).toString("hex")
  };
  let directory;
  let certificateDirectory;
  let configPath;
  let certificatePath;

  async function command(id, commandValue, args, timeoutMs = 60_000) {
    return requireOk(await execute({ id, command: commandValue, args }, { cwd: root, timeoutMs }), id);
  }

  async function dockerList(kind) {
    const noun = kind === "container" ? ["container", "ls", "--all", "--format", "{{.Names}}"] : [kind, "ls", "--format", "{{.Name}}"];
    return new Set(outputLines((await command(`${kind}-list`, "docker", noun)).stdout));
  }

  async function verifyTargetsAvailable() {
    const [containers, volumes, networks] = await Promise.all([dockerList("container"), dockerList("volume"), dockerList("network")]);
    if ([names.minio, names.source, names.recovery, names.prep, names.restore].some((name) => containers.has(name))
      || [names.sourceVolume, names.recoveryVolume, names.repositoryVolume].some((name) => volumes.has(name)) || networks.has(names.network)) {
      throw new Error("local S3 PITR integration target resource already exists");
    }
  }

  async function prepareFiles() {
    directory = await mkdtemp(join(tmpdir(), "foundry-pitr-local-s3-"));
    certificateDirectory = join(directory, "minio-certs");
    await mkdir(certificateDirectory, { recursive: true });
    certificatePath = join(certificateDirectory, "public.crt");
    const privateKeyPath = join(certificateDirectory, "private.key");
    const opensslConfigPath = join(directory, "openssl.cnf");
    configPath = join(directory, "pgbackrest.conf");
    await writeFile(opensslConfigPath, [
      "[req]",
      "distinguished_name=dn",
      "prompt=no",
      "x509_extensions=v3_req",
      "[dn]",
      "CN=minio",
      "[v3_req]",
      "subjectAltName=DNS:minio",
      "basicConstraints=critical,CA:TRUE",
      "keyUsage=critical,digitalSignature,keyEncipherment,keyCertSign",
      "extendedKeyUsage=serverAuth",
      ""
    ].join("\n"), { encoding: "utf8", mode: 0o600 });
    await command("integration-certificate-create", "openssl", ["req", "-x509", "-nodes", "-newkey", "rsa:2048",
      "-keyout", privateKeyPath, "-out", certificatePath, "-days", "1", "-subj", "/CN=minio",
      "-config", opensslConfigPath, "-extensions", "v3_req"]);
    await writeFile(configPath, configContents(credentials), { encoding: "utf8", mode: 0o600 });
    return { directory, configPath, certificatePath, privateKeyPath };
  }

  async function createResources() {
    const labels = ["--label", "foundry.platform.purpose=pitr-local-s3-integration", "--label", `foundry.platform.integration=${suffix}`];
    await command("integration-network-create", "docker", ["network", "create", ...labels, names.network]);
    await command("integration-source-volume-create", "docker", ["volume", "create", ...labels, names.sourceVolume]);
    await command("integration-recovery-volume-create", "docker", ["volume", "create", ...labels, names.recoveryVolume]);
    await command("integration-repository-volume-create", "docker", ["volume", "create", ...labels, names.repositoryVolume]);
  }

  function minioHostEnvironment() {
    return `MC_HOST_local=https://${credentials.accessKey}:${credentials.secretKey}@minio:9000`;
  }

  async function startMinio() {
    const args = ["run", "--detach", "--name", names.minio,
      "--label", "foundry.platform.purpose=pitr-local-s3-integration", "--network", names.network, "--network-alias", "minio",
      "--env", `MINIO_ROOT_USER=${credentials.accessKey}`, "--env", `MINIO_ROOT_PASSWORD=${credentials.secretKey}`,
      "--mount", `type=bind,source=${certificateDirectory},target=/root/.minio/certs,readonly`,
      "--mount", `type=volume,source=${names.repositoryVolume},target=/data`,
      PITR_INTEGRATION_MINIO_IMAGE, "server", "/data", "--address", ":9000"];
    await command("integration-minio-start", "docker", args);
    const deadline = Date.now() + options.readyTimeoutMs;
    while (Date.now() < deadline) {
      const result = await execute({ id: "integration-minio-ready", command: "docker", args: ["run", "--rm", "--network", names.network,
        "--env", minioHostEnvironment(), PITR_INTEGRATION_MC_IMAGE, "--insecure", "ls", "local"] }, { cwd: root, timeoutMs: 10_000 });
      if (result.exitCode === 0) break;
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
    }
    const ready = await execute({ id: "integration-minio-ready-final", command: "docker", args: ["run", "--rm", "--network", names.network,
      "--env", minioHostEnvironment(), PITR_INTEGRATION_MC_IMAGE, "--insecure", "ls", "local"] }, { cwd: root, timeoutMs: 15_000 });
    requireOk(ready, "integration-minio-ready-final");
    await command("integration-bucket-create", "docker", ["run", "--rm", "--network", names.network, "--env", minioHostEnvironment(),
      PITR_INTEGRATION_MC_IMAGE, "--insecure", "mb", "--ignore-existing", `local/${BUCKET}`]);
  }

  function repositoryMounts() {
    return [
      "--mount", `type=bind,source=${configPath},target=/etc/pgbackrest/pgbackrest.conf,readonly`,
      "--mount", `type=bind,source=${certificatePath},target=/etc/pgbackrest/minio-ca.crt,readonly`
    ];
  }

  async function waitForPostgres(container, requireInitialization = false) {
    const deadline = Date.now() + options.readyTimeoutMs;
    let initializationComplete = !requireInitialization;
    while (Date.now() < deadline) {
      if (!initializationComplete) {
        const logs = await execute({ id: `${container}-initialization-logs`, command: "docker", args: ["logs", "--tail", "200", container] }, { cwd: root, timeoutMs: 10_000 });
        initializationComplete = `${logs.stdout ?? ""}\n${logs.stderr ?? ""}`.includes("PostgreSQL init process complete; ready for start up.");
      }
      const result = await execute({ id: `${container}-ready`, command: "docker", args: ["exec", "--user", "postgres", container,
        "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", DATABASE_USER, "-d", DATABASE, "-c", "select 1"] }, { cwd: root, timeoutMs: 10_000 });
      if (initializationComplete && result.exitCode === 0 && outputLines(result.stdout).at(-1) === "1") return;
      const state = await execute({ id: `${container}-state`, command: "docker", args: ["inspect", container] }, { cwd: root, timeoutMs: 10_000 });
      if (state.exitCode === 0 && JSON.parse(state.stdout)?.[0]?.State?.Running === false) {
        throw new Error(`${container} stopped before becoming ready`);
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
    }
    throw new Error(`${container} did not become ready before the bounded deadline`);
  }

  async function psql(container, id, database, sql) {
    return await command(id, "docker", ["exec", "--user", "postgres", container, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
      "-U", DATABASE_USER, "-d", database, "-c", sql]);
  }

  async function pgBackRest(container, id, operation, ...args) {
    const repositoryCommands = new Set(["backup", "info", "restore"]);
    return await command(id, "docker", ["exec", "--user", "postgres", container, "pgbackrest", `--stanza=${STANZA}`,
      ...(repositoryCommands.has(operation) ? ["--repo=1"] : []), "--log-level-console=info", operation, ...args], options.timeoutMs);
  }

  async function startSource() {
    const common = ["run", "--detach", "--name", names.source,
      "--label", "foundry.platform.purpose=pitr-local-s3-integration", "--network", names.network,
      "--mount", `type=volume,source=${names.sourceVolume},target=/var/lib/postgresql`, ...repositoryMounts(),
      "--env", `POSTGRES_USER=${DATABASE_USER}`, "--env", `POSTGRES_PASSWORD=${credentials.databasePassword}`,
      "--env", `POSTGRES_DB=${DATABASE}`, PITR_IMAGE];
    await command("integration-source-bootstrap-start", "docker", [...common, "postgres", "-c", "archive_mode=off"]);
    await waitForPostgres(names.source, true);
    await command("integration-source-bootstrap-stop", "docker", ["rm", "--force", names.source]);
    await command("integration-offline-stanza-create", "docker", ["run", "--rm", "--name", names.prep, "--user", "postgres",
      "--network", names.network, "--mount", `type=volume,source=${names.sourceVolume},target=/var/lib/postgresql`,
      ...repositoryMounts(), "--entrypoint", "pgbackrest", PITR_IMAGE, `--stanza=${STANZA}`, "--no-online", "--log-level-console=info", "stanza-create"]);
    const postgresCommand = ["postgres", "-c", "wal_level=replica", "-c", "archive_mode=on", "-c",
      `archive_command=pgbackrest --stanza=${STANZA} archive-push %p`, "-c", `restore_command=pgbackrest --stanza=${STANZA} archive-get %f %p`,
      "-c", "archive_timeout=5"];
    await command("integration-source-start", "docker", [...common, ...postgresCommand]);
    await waitForPostgres(names.source);
    await psql(names.source, "integration-schema-create", DATABASE, [
      "create table pitr_seed (id integer primary key, value text not null)",
      "insert into pitr_seed values (1, 'base-backup-seed')",
      "create table pitr_chain_probe (stage text primary key)",
      "create table pitr_markers (marker text primary key, created_at timestamptz not null)"
    ].join("; "));
  }

  async function takeBaseBackup() {
    await pgBackRest(names.source, "integration-stanza-create", "stanza-create");
    await pgBackRest(names.source, "integration-pre-backup-check", "check");
    const emptyInfo = await pgBackRest(names.source, "integration-empty-repository-info", "info", "--output=json");
    const emptyRepositorySelection = selectPitrBackupType(emptyInfo.stdout, { stanza: STANZA });
    if (emptyRepositorySelection !== "full") throw new Error("local pgBackRest policy did not select a first full backup");
    await pgBackRest(names.source, "integration-full-backup", "backup", "--type=full");
    const fullInventory = await repositoryInventory();
    await psql(names.source, "integration-diff-data", DATABASE, "insert into pitr_chain_probe values ('diff')");
    await pgBackRest(names.source, "integration-diff-backup", "backup", "--type=diff");
    const diffInventory = await repositoryInventory();
    await psql(names.source, "integration-incr-data", DATABASE, "insert into pitr_chain_probe values ('incr')");
    await pgBackRest(names.source, "integration-incr-backup", "backup", "--type=incr");
    const incrInventory = await repositoryInventory();
    await pgBackRest(names.source, "integration-post-backup-check", "check");
    const info = await pgBackRest(names.source, "integration-repository-info", "info", "--output=json");
    const parsed = parseBackupInfo(info.stdout);
    const completedChainSelection = selectPitrBackupType(info.stdout, { stanza: STANZA });
    if (completedChainSelection !== "incr") throw new Error("local pgBackRest policy did not select an incremental backup for a fresh chain");
    parsed.policySelections = { emptyRepository: emptyRepositorySelection, completedChain: completedChainSelection };
    const inventories = [fullInventory, diffInventory, incrInventory];
    parsed.backupChain = parsed.backupChain.map((item, index) => ({
      ...item,
      repositoryObjects: inventories[index].objectCount,
      repositoryTotalBytes: inventories[index].totalBytes,
      repositoryDeltaBytes: inventories[index].totalBytes - (inventories[index - 1]?.totalBytes ?? 0)
    }));
    if (parsed.backupChain.some((item) => item.repositoryDeltaBytes < 0)) throw new Error("local pgBackRest repository inventory decreased inside one backup chain");
    const actualDelta = Object.fromEntries(parsed.backupChain.map((item) => [item.type, item.repositoryDeltaBytes]));
    const estimatedRepositoryBytesPerFullCycle = actualDelta.full + 6 * actualDelta.diff + 21 * actualDelta.incr;
    parsed.capacity = {
      scope: "actual-object-store-including-wal-archive",
      measuredRepositoryBytes: parsed.backupChain.at(-1).repositoryTotalBytes,
      policy: { backupsPerFullCycle: 28, fullPerCycle: 1, diffPerFullCycle: 6, incrPerFullCycle: 21 },
      estimatedRepositoryBytesPerFullCycle,
      estimatedRepositoryBytesForSevenRetainedFullCycles: estimatedRepositoryBytesPerFullCycle * 7,
      recommendedRepositoryCapacityBytes: Math.ceil(estimatedRepositoryBytesPerFullCycle * 7 * 1.25)
    };
    return parsed;
  }

  async function createRecoveryBoundary() {
    const before = await psql(names.source, "integration-marker-before", DATABASE,
      "insert into pitr_markers values ('before', clock_timestamp()) returning to_char(created_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')");
    const beforeMarkerAt = parseIso(outputLines(before.stdout).at(-1), "before marker");
    const target = await psql(names.source, "integration-target-time", DATABASE,
      "select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')");
    const targetTime = parseIso(outputLines(target.stdout).at(-1), "target time");
    const after = await psql(names.source, "integration-marker-after", DATABASE,
      "select pg_sleep(1); insert into pitr_markers values ('after', clock_timestamp()) returning to_char(created_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')");
    const afterMarkerAt = parseIso(outputLines(after.stdout).at(-1), "after marker");
    if (!(Date.parse(beforeMarkerAt) <= Date.parse(targetTime) && Date.parse(targetTime) < Date.parse(afterMarkerAt))) {
      throw new Error("local PITR marker timestamps are not ordered around the recovery target");
    }
    await psql(names.source, "integration-wal-switch", "postgres", "select pg_switch_wal()::text");
    await pgBackRest(names.source, "integration-boundary-archive-check", "check");
    return { beforeMarkerAt, targetTime, afterMarkerAt };
  }

  async function restoreAtTarget(baseBackup, boundary) {
    await command("integration-recovery-volume-prepare", "docker", ["run", "--rm", "--name", names.prep,
      "--mount", `type=volume,source=${names.recoveryVolume},target=/var/lib/postgresql`, "--entrypoint", "sh", PITR_IMAGE,
      "-ec", `install -d -o postgres -g postgres -m 0700 ${PGDATA}`]);
    await command("integration-target-time-restore", "docker", ["run", "--rm", "--name", names.restore, "--user", "postgres",
      "--network", names.network, "--mount", `type=volume,source=${names.recoveryVolume},target=/var/lib/postgresql`,
      ...repositoryMounts(), "--entrypoint", "pgbackrest", PITR_IMAGE, `--stanza=${STANZA}`, "--repo=1",
      `--set=${baseBackup.backupLabel}`, "--type=time", `--target=${postgresRecoveryTarget(boundary.targetTime)}`, "--target-action=promote", "restore"], options.timeoutMs);
    await command("integration-recovery-start", "docker", ["run", "--detach", "--name", names.recovery,
      "--label", "foundry.platform.purpose=pitr-local-s3-integration", "--network", names.network,
      "--mount", `type=volume,source=${names.recoveryVolume},target=/var/lib/postgresql`, ...repositoryMounts(),
      "--env", `POSTGRES_USER=${DATABASE_USER}`, "--env", `POSTGRES_DB=${DATABASE}`, PITR_IMAGE,
      "postgres", "-c", "listen_addresses=", "-c", "archive_mode=off"]);
    await waitForPostgres(names.recovery);
  }

  async function reconcile(baseBackup, boundary) {
    const data = await psql(names.recovery, "integration-recovery-data", DATABASE,
      "select (select count(*) from pitr_seed where id=1 and value='base-backup-seed'), (select count(*) from pitr_chain_probe where stage in ('diff','incr')), count(*) filter (where marker='before'), count(*) filter (where marker='after') from pitr_markers");
    const [seedCount, chainProbeCount, beforeCount, afterCount] = outputLines(data.stdout).at(-1)?.split("|").map(Number) ?? [];
    const control = await psql(names.recovery, "integration-recovery-control", "postgres",
      "select pg_is_in_recovery(), s.system_identifier, c.timeline_id, coalesce(to_char(pg_last_xact_replay_timestamp() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"'), '') from pg_control_system() s cross join pg_control_checkpoint() c");
    const [inRecovery, systemId, timeline, lastReplay] = outputLines(control.stdout).at(-1)?.split("|") ?? [];
    const inspected = JSON.parse((await command("integration-recovery-inspect", "docker", ["inspect", names.recovery])).stdout)?.[0];
    const published = Object.values(inspected?.HostConfig?.PortBindings ?? {}).some((value) => Array.isArray(value) && value.length > 0);
    const networks = Object.keys(inspected?.NetworkSettings?.Networks ?? {});
    const checks = [
      { name: "base_seed", matched: seedCount === 1 },
      { name: "full_diff_incr_chain", matched: chainProbeCount === 2 },
      { name: "before_target_marker", matched: beforeCount === 1 },
      { name: "after_target_marker_excluded", matched: afterCount === 0 },
      { name: "database_system_identifier", matched: systemId === baseBackup.databaseSystemId },
      { name: "recovery_promoted", matched: inRecovery === "f" },
      { name: "zero_published_ports", matched: !published },
      { name: "dedicated_network", matched: networks.length === 1 && networks[0] === names.network },
      { name: "last_replay_before_target", matched: Date.parse(lastReplay) <= Date.parse(boundary.targetTime) }
    ];
    const failed = checks.filter((item) => !item.matched).map((item) => item.name);
    if (failed.length > 0) throw new Error(`local S3 PITR recovered state failed reconciliation: ${failed.join(", ")}`);
    return { seedCount, chainProbeCount, beforeCount, afterCount, systemId, timeline: Number(timeline), lastReplayedTransactionAt: parseIso(lastReplay, "last replay"), checks };
  }

  async function repositoryInventory() {
    const listing = await command("integration-repository-object-list", "docker", ["run", "--rm", "--network", names.network,
      "--env", minioHostEnvironment(), PITR_INTEGRATION_MC_IMAGE, "--insecure", "ls", "--recursive", "--json", `local/${BUCKET}`]);
    const objects = outputLines(listing.stdout).map((line) => JSON.parse(line)).filter((item) => item.type === "file");
    if (objects.length < 1 || objects.some((item) => Number(item.size ?? 0) <= 0)) throw new Error("local encrypted S3 repository object inventory is empty or invalid");
    return { objectCount: objects.length, totalBytes: objects.reduce((sum, item) => sum + Number(item.size ?? 0), 0) };
  }

  async function diagnostics() {
    const sections = [];
    for (const name of [names.source, names.recovery, names.minio]) {
      const result = await execute({ id: `diagnostics-${name}`, command: "docker", args: ["logs", "--tail", "160", name] }, { cwd: root, timeoutMs: 30_000 });
      const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim();
      if (output) sections.push(`${name}: ${output.slice(-6000)}`);
    }
    let combined = sections.join("\n").slice(-12_000);
    for (const value of Object.values(credentials)) combined = combined.split(value).join("<redacted>");
    return combined.replace(/[\r\n]+/gu, " ");
  }

  async function cleanup() {
    for (const name of [names.recovery, names.source, names.restore, names.prep, names.minio]) {
      await execute({ id: `cleanup-${name}`, command: "docker", args: ["rm", "--force", name] }, { cwd: root, timeoutMs: 60_000 });
    }
    for (const name of [names.recoveryVolume, names.sourceVolume, names.repositoryVolume]) {
      await execute({ id: `cleanup-${name}`, command: "docker", args: ["volume", "rm", "--force", name] }, { cwd: root, timeoutMs: 60_000 });
    }
    await execute({ id: `cleanup-${names.network}`, command: "docker", args: ["network", "rm", names.network] }, { cwd: root, timeoutMs: 60_000 });
    if (directory) await rm(directory, { recursive: true, force: true });
  }

  async function verifyCleanup() {
    const [containers, volumes, networks] = await Promise.all([dockerList("container"), dockerList("volume"), dockerList("network")]);
    const present = [names.minio, names.source, names.recovery, names.prep, names.restore].filter((name) => containers.has(name));
    present.push(...[names.sourceVolume, names.recoveryVolume, names.repositoryVolume].filter((name) => volumes.has(name)));
    if (networks.has(names.network)) present.push(names.network);
    if (present.length > 0) throw new Error(`local S3 PITR integration cleanup was not verified: ${present.join(", ")}`);
    return true;
  }

  return {
    names,
    verifyTargetsAvailable,
    prepareFiles,
    createResources,
    startMinio,
    startSource,
    takeBaseBackup,
    createRecoveryBoundary,
    restoreAtTarget,
    reconcile,
    repositoryInventory,
    diagnostics,
    cleanup,
    verifyCleanup
  };
}
