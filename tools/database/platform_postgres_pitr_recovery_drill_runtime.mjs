import { spawn } from "node:child_process";
import { join } from "node:path";

import {
  PITR_IMAGE,
  PITR_SECRET_FILES
} from "./check_foundry_platform_postgres_pitr_config.mjs";

const MAX_STDOUT_BYTES = 8 * 1024 * 1024;
const MAX_STDERR_BYTES = 64 * 1024;
const PGDATA = "/var/lib/postgresql/18/docker";

function appendBounded(current, chunk, maximumBytes) {
  if (Buffer.byteLength(current) >= maximumBytes) return current;
  return (current + chunk).slice(0, maximumBytes);
}

export async function runPitrDrillCommand(step, options = {}) {
  return await new Promise((resolvePromise) => {
    const started = Date.now();
    const child = spawn(step.command, step.args, {
      cwd: options.cwd,
      env: options.environment ?? process.env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout = appendBounded(stdout, chunk, MAX_STDOUT_BYTES); });
    child.stderr.on("data", (chunk) => { stderr = appendBounded(stderr, chunk, MAX_STDERR_BYTES); });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, options.timeoutMs ?? 60_000);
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

function requireSafeIdentifier(value, name) {
  if (typeof value !== "string" || !/^[A-Za-z_][A-Za-z0-9_$]{0,62}$/u.test(value)) {
    throw new Error(`${name} is not a safe PostgreSQL identifier`);
  }
  return value;
}

function lines(output) {
  return String(output).split(/\r?\n/u).map((value) => value.trim()).filter(Boolean);
}

function requireOk(result, step) {
  if (result.exitCode !== 0 || result.timedOut) throw new Error(`PITR recovery drill step failed: ${step}`);
  return result;
}

function environmentMap(values) {
  const result = {};
  for (const value of values ?? []) {
    const separator = value.indexOf("=");
    if (separator > 0) result[value.slice(0, separator)] = value.slice(separator + 1);
  }
  return result;
}

function psqlStep(container, user, database, sql) {
  return {
    command: "docker",
    args: ["exec", "--user", "postgres", container, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", database, "-c", sql]
  };
}

function secretMounts(root) {
  return Object.values(PITR_SECRET_FILES).flatMap((name) => [
    "--mount",
    `type=bind,source=${join(root, ".platform", "docker-secrets", name)},target=/run/secrets/${name},readonly`
  ]);
}

function repositoryEnvironment(config) {
  return [
    "--env", "PLATFORM_POSTGRES_PITR_ENABLED=true",
    "--env", `PLATFORM_POSTGRES_PITR_STANZA=${config.stanza}`,
    "--env", `PLATFORM_POSTGRES_PITR_SOURCE_ID=${config.sourceId}`,
    "--env", `PLATFORM_POSTGRES_PITR_S3_BUCKET=${config.bucket}`,
    "--env", `PLATFORM_POSTGRES_PITR_S3_REGION=${config.region}`,
    "--env", `PLATFORM_POSTGRES_PITR_S3_ENDPOINT=${config.endpoint}`,
    "--env", `PLATFORM_POSTGRES_PITR_S3_URI_STYLE=${config.uriStyle}`,
    "--env", `PLATFORM_POSTGRES_PITR_RETENTION_FULL=${config.retentionFull}`,
    "--env", `PLATFORM_POSTGRES_PITR_RETENTION_DIFF=${config.retentionDiff}`,
    "--env", `PLATFORM_POSTGRES_PITR_RETENTION_HISTORY_DAYS=${config.retentionHistoryDays}`,
    "--env", `PLATFORM_POSTGRES_PITR_PROCESS_MAX=${config.processMax}`,
    "--env", `PGDATA=${PGDATA}`
  ];
}

function parseIso(value, name) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new Error(`${name} is not a valid timestamp`);
  return { iso: new Date(timestamp).toISOString(), timestamp };
}

export function postgresRecoveryTarget(value) {
  const parsed = parseIso(value, "recovery target timestamp").iso;
  return parsed.replace("T", " ").replace("Z", "+00");
}

function hasPublishedPorts(inspect) {
  const bindings = inspect?.HostConfig?.PortBindings ?? {};
  return Object.values(bindings).some((value) => Array.isArray(value) && value.length > 0);
}

export function createPitrRecoveryDrillRuntime({ root, config, options, suffix, verifiedImageId }, dependencies = {}) {
  const execute = dependencies.runCommand ?? runPitrDrillCommand;
  const sourceContainer = options.sourceContainer;
  const probeTable = `foundry_pitr_probe_${suffix}`;
  const restoreJob = `foundry-pitr-restore-${suffix}`;
  const recoveryContainer = `foundry-pitr-recovery-${suffix}`;
  const recoveryVolume = `foundry-pitr-recovery-${suffix}`;
  const recoveryNetwork = `foundry-pitr-recovery-${suffix}`;
  const resourceLabel = `foundry.platform.drill=${suffix}`;
  let source;
  let targetTime;
  let beforeMarkerAt;
  let afterMarkerAt;
  let volumeCreated = false;
  let networkCreated = false;
  let recoveryStarted = false;

  async function listedResourceNames(kind) {
    const noun = kind === "container" ? ["container", "ls", "--all"] : [kind, "ls"];
    const format = kind === "container" ? "{{.Names}}" : "{{.Name}}";
    const result = await command(`${kind}-resource-list`, "docker", [...noun, "--format", format]);
    return new Set(lines(result.stdout));
  }

  async function command(id, commandValue, args, timeoutMs = 60_000) {
    const result = await execute({ id, command: commandValue, args }, { timeoutMs });
    return requireOk(result, id);
  }

  async function sourcePsql(id, database, sql) {
    if (!source) throw new Error("source PostgreSQL identity has not been inspected");
    const step = psqlStep(sourceContainer, source.user, database, sql);
    return await command(id, step.command, step.args);
  }

  async function recoveryPsql(id, database, sql) {
    const step = psqlStep(recoveryContainer, source.user, database, sql);
    return await command(id, step.command, step.args);
  }

  async function inspectSource() {
    const inspected = await command("source-container-inspect", "docker", ["inspect", sourceContainer]);
    const parsed = JSON.parse(inspected.stdout);
    const container = Array.isArray(parsed) ? parsed[0] : undefined;
    if (!container || container.State?.Running !== true || container.State?.Health?.Status !== "healthy") {
      throw new Error("source PostgreSQL container is not running and healthy");
    }
    if (container.Config?.Image !== PITR_IMAGE || container.Image !== verifiedImageId
      || !/^sha256:[a-f0-9]{64}$/u.test(String(verifiedImageId ?? ""))) {
      throw new Error("source PostgreSQL is not running the verified pgBackRest image content");
    }
    const environment = environmentMap(container.Config?.Env);
    const user = requireSafeIdentifier(environment.POSTGRES_USER ?? "foundry_platform", "POSTGRES_USER");
    const database = requireSafeIdentifier(environment.POSTGRES_DB ?? "foundry_platform", "POSTGRES_DB");
    source = { user, database, image: container.Config.Image, imageId: container.Image };
    const sql = "select current_setting('server_version_num'), current_setting('archive_mode'), current_setting('archive_command'), current_setting('wal_level'), s.system_identifier from pg_control_system() s";
    const identity = await sourcePsql("source-pitr-identity", "postgres", sql);
    const [serverVersion, archiveMode, archiveCommand, walLevel, systemId] = lines(identity.stdout).at(-1)?.split("|") ?? [];
    if (!serverVersion?.startsWith("18") || !new Set(["on", "always"]).has(archiveMode)
      || !archiveCommand?.includes("pgbackrest") || !archiveCommand.includes(`--stanza=${config.stanza}`)
      || !new Set(["replica", "logical"]).has(walLevel) || !/^\d{10,30}$/u.test(systemId ?? "")) {
      throw new Error("source PostgreSQL PITR identity or archive settings are invalid");
    }
    return { ...source, systemId, archiveMode, walLevel };
  }

  async function verifyDrillTargetsAvailable() {
    const probe = await sourcePsql("source-probe-name-check", "postgres", `select to_regclass('public.${probeTable}') is null`);
    if (lines(probe.stdout).at(-1) !== "t") throw new Error("PITR source probe name already exists");
    const [containers, volumes, networks] = await Promise.all([
      listedResourceNames("container"),
      listedResourceNames("volume"),
      listedResourceNames("network")
    ]);
    if (containers.has(restoreJob) || containers.has(recoveryContainer)
      || volumes.has(recoveryVolume) || networks.has(recoveryNetwork)) {
      throw new Error("PITR drill target resource name already exists");
    }
    return true;
  }

  async function createBoundaryProbe() {
    const table = `public.\"${probeTable}\"`;
    const before = await sourcePsql("source-probe-before", "postgres", `create table ${table} (marker text primary key, created_at timestamptz not null); insert into ${table} values ('before', clock_timestamp()) returning to_char(created_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')`);
    beforeMarkerAt = parseIso(lines(before.stdout).at(-1), "before marker timestamp").iso;
    const target = await sourcePsql("source-probe-target-time", "postgres", "select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')");
    targetTime = parseIso(lines(target.stdout).at(-1), "recovery target timestamp").iso;
    const after = await sourcePsql("source-probe-after", "postgres", `select pg_sleep(1); insert into ${table} values ('after', clock_timestamp()) returning to_char(created_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')`);
    afterMarkerAt = parseIso(lines(after.stdout).at(-1), "after marker timestamp").iso;
    if (!(Date.parse(beforeMarkerAt) <= Date.parse(targetTime) && Date.parse(targetTime) < Date.parse(afterMarkerAt))) {
      throw new Error("PITR boundary probe timestamps are not strictly ordered");
    }
    return { probeTable, beforeMarkerAt, targetTime, afterMarkerAt };
  }

  async function archiveBoundaryProbe() {
    await sourcePsql("source-probe-wal-switch", "postgres", "select pg_switch_wal()::text");
    await command("source-probe-archive-check", "docker", ["exec", "--user", "postgres", sourceContainer, "pgbackrest", `--stanza=${config.stanza}`, "--repo=1", "--log-level-console=info", "check"], options.timeoutMs);
  }

  async function cleanupSourceProbe() {
    if (!source) return;
    const table = `public.\"${probeTable}\"`;
    await sourcePsql("source-probe-cleanup", "postgres", `drop table if exists ${table}`);
    const verified = await sourcePsql("source-probe-cleanup-verify", "postgres", `select to_regclass('public.${probeTable}') is null`);
    if (lines(verified.stdout).at(-1) !== "t") throw new Error("source PITR probe cleanup was not verified");
  }

  async function createIsolatedResources() {
    await command("recovery-network-create", "docker", ["network", "create", "--label", "foundry.platform.purpose=pitr-recovery-drill", "--label", resourceLabel, recoveryNetwork]);
    networkCreated = true;
    await command("recovery-volume-create", "docker", ["volume", "create", "--label", "foundry.platform.purpose=pitr-recovery-drill", "--label", resourceLabel, recoveryVolume]);
    volumeCreated = true;
  }

  function commonRunArgs(name) {
    return [
      "--name", name,
      "--label", "foundry.platform.purpose=pitr-recovery-drill",
      "--label", resourceLabel,
      "--network", recoveryNetwork,
      "--mount", `type=volume,source=${recoveryVolume},target=/var/lib/postgresql`,
      "--security-opt", "no-new-privileges:true",
      "--pids-limit", "256",
      "--memory", "4g",
      "--cpus", "4",
      ...secretMounts(root),
      ...repositoryEnvironment(config)
    ];
  }

  async function restoreBaseBackup(baseBackup) {
    if (!targetTime) throw new Error("recovery target time has not been captured");
    const args = ["run", "--rm", ...commonRunArgs(restoreJob), PITR_IMAGE,
      "pgbackrest", `--stanza=${config.stanza}`, "--repo=1", `--set=${baseBackup.backupLabel}`,
      "--type=time", `--target=${postgresRecoveryTarget(targetTime)}`, "--target-action=promote", "--log-level-console=info", "restore"];
    await command("pgbackrest-target-time-restore", "docker", args, options.timeoutMs);
  }

  async function startRecoveryContainer() {
    const args = ["run", "--detach", ...commonRunArgs(recoveryContainer),
      "--env", `POSTGRES_USER=${source.user}`, "--env", `POSTGRES_DB=${source.database}`,
      PITR_IMAGE, "postgres", "-c", "listen_addresses=", "-c", "archive_mode=off"];
    await command("recovery-container-start", "docker", args);
    recoveryStarted = true;
    const deadline = Date.now() + options.readyTimeoutMs;
    while (Date.now() < deadline) {
      const probe = await execute(psqlStep(recoveryContainer, source.user, "postgres", "select 1"), { timeoutMs: 10_000 });
      if (probe.exitCode === 0 && lines(probe.stdout).at(-1) === "1") return;
      const state = await execute({ id: "recovery-container-state", command: "docker", args: ["inspect", recoveryContainer] }, { timeoutMs: 10_000 });
      if (state.exitCode === 0 && JSON.parse(state.stdout)?.[0]?.State?.Running === false) {
        throw new Error("isolated PITR recovery container stopped before becoming ready");
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 1000));
    }
    throw new Error("isolated PITR recovery container did not become ready before the bounded deadline");
  }

  async function inspectIsolation() {
    const result = await command("recovery-isolation-inspect", "docker", ["inspect", recoveryContainer]);
    const container = JSON.parse(result.stdout)?.[0];
    const networks = Object.keys(container?.NetworkSettings?.Networks ?? {});
    const mounts = container?.Mounts ?? [];
    const volumeMounts = mounts.filter((item) => item.Type === "volume" && item.Name === recoveryVolume && item.Destination === "/var/lib/postgresql");
    const isolated = !hasPublishedPorts(container) && networks.length === 1 && networks[0] === recoveryNetwork
      && volumeMounts.length === 1 && container?.HostConfig?.RestartPolicy?.Name === "no";
    if (!isolated) throw new Error("PITR recovery target isolation verification failed");
    return { isolated: true, publishedPorts: 0, network: recoveryNetwork, volume: recoveryVolume };
  }

  async function reconcile(baseBackup, isolation) {
    const table = `public.\"${probeTable}\"`;
    const marker = await recoveryPsql("recovery-boundary-reconciliation", "postgres", `select count(*) filter (where marker='before'), count(*) filter (where marker='after'), min(to_char(created_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')) filter (where marker='before') from ${table}`);
    const [beforeCount, afterCount, restoredBeforeAt] = lines(marker.stdout).at(-1)?.split("|") ?? [];
    const controlSql = "select pg_is_in_recovery(), s.system_identifier, c.timeline_id, coalesce(to_char(pg_last_xact_replay_timestamp() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"'), '') from pg_control_system() s cross join pg_control_checkpoint() c";
    const control = await recoveryPsql("recovery-control-reconciliation", "postgres", controlSql);
    const [inRecovery, systemId, timeline, lastReplay] = lines(control.stdout).at(-1)?.split("|") ?? [];
    const tables = await recoveryPsql("recovery-application-tables", source.database, "select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema')");
    const applicationTables = Number(lines(tables.stdout).at(-1));
    const lastReplayed = parseIso(lastReplay, "last replayed transaction timestamp").iso;
    const reconciliation = [
      { name: "database_system_identifier", expected: baseBackup.databaseSystemId, actual: systemId, matched: systemId === baseBackup.databaseSystemId },
      { name: "recovery_promoted", expected: "f", actual: inRecovery, matched: inRecovery === "f" },
      { name: "before_target_marker", expected: 1, actual: Number(beforeCount), matched: Number(beforeCount) === 1 && Date.parse(restoredBeforeAt) <= Date.parse(targetTime) },
      { name: "after_target_marker_excluded", expected: 0, actual: Number(afterCount), matched: Number(afterCount) === 0 },
      { name: "application_tables", expected: ">0", actual: applicationTables, matched: Number.isInteger(applicationTables) && applicationTables > 0 },
      { name: "isolated_network", expected: true, actual: isolation.isolated, matched: isolation.isolated === true },
      { name: "published_ports", expected: 0, actual: isolation.publishedPorts, matched: isolation.publishedPorts === 0 }
    ];
    if (reconciliation.some((item) => !item.matched) || Date.parse(lastReplayed) > Date.parse(targetTime)) {
      throw new Error("PITR recovered state failed target-boundary reconciliation");
    }
    return { applicationTables, lastReplayedTransactionAt: lastReplayed, recoveredTimeline: Number(timeline), reconciliation };
  }

  async function cleanupIsolatedResources() {
    for (const [id, args, active] of [
      ["recovery-container-remove", ["rm", "--force", recoveryContainer], true],
      ["restore-job-remove", ["rm", "--force", restoreJob], true],
      ["recovery-volume-remove", ["volume", "rm", "--force", recoveryVolume], volumeCreated],
      ["recovery-network-remove", ["network", "rm", recoveryNetwork], networkCreated]
    ]) {
      if (!active) continue;
      await execute({ id, command: "docker", args }, { timeoutMs: 60_000 });
    }
    recoveryStarted = false;
    volumeCreated = false;
    networkCreated = false;
  }

  async function verifyCleanup() {
    const [containers, volumes, networks] = await Promise.all([
      listedResourceNames("container"),
      listedResourceNames("volume"),
      listedResourceNames("network")
    ]);
    for (const [name, present] of [
      [recoveryContainer, containers.has(recoveryContainer)],
      [restoreJob, containers.has(restoreJob)],
      [recoveryVolume, volumes.has(recoveryVolume)],
      [recoveryNetwork, networks.has(recoveryNetwork)]
    ]) {
      if (present) throw new Error(`PITR drill resource cleanup was not verified: ${name}`);
    }
    return true;
  }

  return {
    resources: { probeTable, restoreJob, recoveryContainer, recoveryVolume, recoveryNetwork },
    inspectSource,
    verifyDrillTargetsAvailable,
    createBoundaryProbe,
    archiveBoundaryProbe,
    cleanupSourceProbe,
    createIsolatedResources,
    restoreBaseBackup,
    startRecoveryContainer,
    inspectIsolation,
    reconcile,
    cleanupIsolatedResources,
    verifyCleanup
  };
}
