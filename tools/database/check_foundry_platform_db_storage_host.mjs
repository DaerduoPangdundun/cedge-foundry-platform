import { spawn } from "node:child_process";
import { statfs } from "node:fs/promises";
import { join } from "node:path";
import { readDockerStorageInventory } from "./check_foundry_platform_db_storage_docker.mjs";

const GIB = 1024 * 1024 * 1024;

export const defaultHostStorageThresholds = {
  warningAvailableRatio: 0.15,
  criticalAvailableRatio: 0.05,
  warningAvailableBytes: 20 * GIB,
  criticalAvailableBytes: 5 * GIB,
  warningInodeAvailableRatio: 0.1,
  criticalInodeAvailableRatio: 0.05,
  minimumIoOperations: 1000,
  warningAverageIoMs: 20,
  criticalAverageIoMs: 50,
  warningClockDriftMs: 60_000,
  criticalClockDriftMs: 5 * 60_000
};

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function statusFromReasons(reasons) {
  return reasons.some((reason) => reason.startsWith("critical_"))
    ? "critical"
    : reasons.length
      ? "attention"
      : "ok";
}

export function normalizeServerClockDrift(
  serverClock,
  hostObservedAt,
  thresholds = defaultHostStorageThresholds
) {
  const serverClockMs = new Date(serverClock).getTime();
  const hostObservedAtMs = new Date(hostObservedAt).getTime();
  if (!Number.isFinite(serverClockMs) || !Number.isFinite(hostObservedAtMs)) {
    return {
      status: "unavailable",
      available: false,
      reasons: ["server_clock_evidence_unavailable"]
    };
  }
  const driftMs = serverClockMs - hostObservedAtMs;
  const absoluteDriftMs = Math.abs(driftMs);
  const reasons = [];
  if (absoluteDriftMs > thresholds.criticalClockDriftMs) {
    reasons.push("critical_server_clock_drift");
  } else if (absoluteDriftMs > thresholds.warningClockDriftMs) {
    reasons.push("server_clock_drift");
  }
  return {
    status: statusFromReasons(reasons),
    available: true,
    reasons,
    serverClock: new Date(serverClockMs).toISOString(),
    hostObservedAt: new Date(hostObservedAtMs).toISOString(),
    driftMs,
    absoluteDriftMs
  };
}

export function isLoopbackDatabaseUrl(connectionString) {
  try {
    const host = new URL(connectionString).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

export function normalizeHostDiskFootprint(raw, thresholds = defaultHostStorageThresholds) {
  if (raw?.skipped) {
    return {
      status: "skipped",
      available: false,
      source: raw.source ?? "skipped",
      reason: raw.reason ?? "host_disk_check_skipped"
    };
  }
  if (!raw || raw.unavailable) {
    return {
      status: "unavailable",
      available: false,
      source: raw?.source ?? "unavailable",
      reason: raw?.reason,
      error: raw?.error
    };
  }
  const totalBytes = numberValue(raw.totalBytes);
  const availableBytes = numberValue(raw.availableBytes);
  const totalInodes = numberValue(raw.totalInodes);
  const availableInodes = numberValue(raw.availableInodes);
  const availableRatio = totalBytes > 0 ? availableBytes / totalBytes : null;
  const inodeAvailableRatio = totalInodes > 0 ? availableInodes / totalInodes : null;
  const reasons = [];
  if (
    availableRatio !== null && (
      availableRatio <= thresholds.criticalAvailableRatio ||
      (availableBytes <= thresholds.criticalAvailableBytes && availableRatio <= thresholds.warningAvailableRatio)
    )
  ) reasons.push("critical_host_disk_available_capacity");
  else if (
    availableRatio !== null && (
      availableRatio <= thresholds.warningAvailableRatio ||
      (availableBytes <= thresholds.warningAvailableBytes && availableRatio <= 0.25)
    )
  ) reasons.push("low_host_disk_available_capacity");
  if (inodeAvailableRatio !== null && inodeAvailableRatio <= thresholds.criticalInodeAvailableRatio) {
    reasons.push("critical_host_disk_available_inodes");
  } else if (inodeAvailableRatio !== null && inodeAvailableRatio <= thresholds.warningInodeAvailableRatio) {
    reasons.push("low_host_disk_available_inodes");
  }
  return {
    status: statusFromReasons(reasons),
    available: true,
    source: raw.source,
    filesystem: raw.filesystem,
    mount: raw.mount,
    reasons,
    totalBytes,
    usedBytes: Math.max(0, totalBytes - availableBytes),
    availableBytes,
    availableRatio,
    totalInodes,
    availableInodes,
    inodeAvailableRatio
  };
}

export function summarizePgStatIoRows(rows, settings = {}, thresholds = defaultHostStorageThresholds) {
  if (!Array.isArray(rows)) {
    return { status: "unavailable", available: false, timingAvailable: false };
  }
  const totals = rows.reduce((sum, row) => {
    for (const field of [
      "reads", "read_bytes", "read_time", "writes", "write_bytes", "write_time",
      "writebacks", "writeback_time", "extends", "extend_bytes", "extend_time",
      "fsyncs", "fsync_time"
    ]) sum[field] += numberValue(row?.[field]);
    if (!sum.statsReset && row?.stats_reset) sum.statsReset = nullableIso(row.stats_reset);
    return sum;
  }, {
    reads: 0, read_bytes: 0, read_time: 0,
    writes: 0, write_bytes: 0, write_time: 0,
    writebacks: 0, writeback_time: 0,
    extends: 0, extend_bytes: 0, extend_time: 0,
    fsyncs: 0, fsync_time: 0,
    statsReset: undefined
  });
  const timingAvailable = settings.trackIoTiming === "on";
  const averageReadMs = timingAvailable && totals.reads > 0 ? totals.read_time / totals.reads : 0;
  const averageWriteMs = timingAvailable && totals.writes > 0 ? totals.write_time / totals.writes : 0;
  const averageFsyncMs = timingAvailable && totals.fsyncs > 0 ? totals.fsync_time / totals.fsyncs : 0;
  const reasons = [];
  for (const [operations, average, name] of [
    [totals.reads, averageReadMs, "read"],
    [totals.writes, averageWriteMs, "write"],
    [totals.fsyncs, averageFsyncMs, "fsync"]
  ]) {
    if (!timingAvailable || operations < thresholds.minimumIoOperations) continue;
    if (average >= thresholds.criticalAverageIoMs) reasons.push(`critical_average_${name}_latency`);
    else if (average >= thresholds.warningAverageIoMs) reasons.push(`high_average_${name}_latency`);
  }
  return {
    status: statusFromReasons(reasons),
    available: true,
    timingAvailable,
    trackIoTiming: settings.trackIoTiming,
    trackWalIoTiming: settings.trackWalIoTiming,
    reasons,
    statsReset: totals.statsReset,
    reads: totals.reads,
    readBytes: totals.read_bytes,
    readTimeMs: totals.read_time,
    averageReadMs,
    writes: totals.writes,
    writeBytes: totals.write_bytes,
    writeTimeMs: totals.write_time,
    averageWriteMs,
    writebacks: totals.writebacks,
    writebackTimeMs: totals.writeback_time,
    extends: totals.extends,
    extendBytes: totals.extend_bytes,
    extendTimeMs: totals.extend_time,
    fsyncs: totals.fsyncs,
    fsyncTimeMs: totals.fsync_time,
    averageFsyncMs
  };
}

function parseDf(output, inode = false) {
  const line = String(output ?? "").trim().split(/\r?\n/).filter(Boolean).at(-1);
  const fields = line?.trim().split(/\s+/) ?? [];
  if (fields.length < 6) return undefined;
  if (inode) {
    return {
      filesystem: fields[0],
      totalInodes: numberValue(fields[1]),
      availableInodes: numberValue(fields[3]),
      mount: fields.slice(5).join(" ")
    };
  }
  return {
    filesystem: fields[0],
    totalBytes: numberValue(fields[1]),
    availableBytes: numberValue(fields[3]),
    mount: fields.slice(5).join(" ")
  };
}

export async function runBoundedCommand(command, args, options = {}) {
  const timeoutMs = Math.max(100, Math.min(Number(options.timeoutMs ?? 5000), 30_000));
  const maxOutputBytes = Math.max(1024, Math.min(Number(options.maxOutputBytes ?? 1024 * 1024), 4 * 1024 * 1024));
  return await new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let overflow = false;
    const append = (target, chunk) => {
      const next = target + chunk;
      if (Buffer.byteLength(next) > maxOutputBytes) {
        overflow = true;
        return next.slice(0, maxOutputBytes);
      }
      return next;
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout = append(stdout, chunk); });
    child.stderr.on("data", (chunk) => { stderr = append(stderr, chunk); });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ exitCode: 1, stdout, stderr, error: error.message, overflow });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ exitCode: code ?? 1, stdout, stderr, signal, overflow });
    });
  });
}

async function dockerDiskFootprint(dataDirectory, port, runCommand) {
  const discovery = await runCommand("docker", ["ps", "--filter", `publish=${port}`, "--format", "{{.ID}}"], {});
  if (discovery.exitCode !== 0 || discovery.overflow) return undefined;
  const containers = discovery.stdout.trim().split(/\r?\n/).filter(Boolean).slice(0, 5);
  for (const container of containers) {
    const [bytesResult, inodeResult] = await Promise.all([
      runCommand("docker", ["exec", container, "df", "-B", "1", "-P", dataDirectory], {}),
      runCommand("docker", ["exec", container, "df", "-i", "-P", dataDirectory], {})
    ]);
    if (bytesResult.exitCode !== 0 || inodeResult.exitCode !== 0) continue;
    const bytes = parseDf(bytesResult.stdout);
    const inodes = parseDf(inodeResult.stdout, true);
    if (!bytes || !inodes) continue;
    return { source: "docker", ...bytes, ...inodes };
  }
  return undefined;
}

export async function resolveHostDiskFootprint(options = {}) {
  if (!options.localConnection) {
    return { unavailable: true, source: "remote", reason: "remote_database_filesystem_not_observable" };
  }
  const dataDirectory = options.dataDirectory;
  if (typeof dataDirectory !== "string" || !dataDirectory) {
    return { unavailable: true, source: "local", reason: "postgres_data_directory_unavailable" };
  }
  const statfsFn = options.statfsFn ?? statfs;
  try {
    const value = await statfsFn(dataDirectory, { bigint: true });
    return {
      source: "filesystem",
      filesystem: String(value.type),
      totalBytes: Number(value.bsize * value.blocks),
      availableBytes: Number(value.bsize * value.bavail),
      totalInodes: Number(value.files),
      availableInodes: Number(value.ffree),
      mount: dataDirectory
    };
  } catch (directError) {
    const docker = await dockerDiskFootprint(
      dataDirectory,
      options.port ?? 5432,
      options.runCommand ?? runBoundedCommand
    );
    if (docker) return docker;
    return {
      unavailable: true,
      source: "local",
      reason: "postgres_data_filesystem_unavailable",
      error: directError instanceof Error ? directError.message : String(directError)
    };
  }
}

export async function resolveDockerBackingDiskFootprint(options = {}) {
  if (options.containerDisk?.source !== "docker") return options.containerDisk;
  if (process.platform !== "win32" && !options.dockerBackingPath) {
    return { ...options.containerDisk, source: "docker-host-filesystem" };
  }
  const candidates = options.dockerBackingPath
    ? [options.dockerBackingPath]
    : process.env.LOCALAPPDATA
      ? [
          join(process.env.LOCALAPPDATA, "Docker", "wsl", "disk", "docker_data.vhdx"),
          join(process.env.LOCALAPPDATA, "Docker", "wsl", "data", "ext4.vhdx")
        ]
      : [];
  const statfsFn = options.statfsFn ?? statfs;
  for (const candidate of candidates) {
    try {
      const value = await statfsFn(candidate, { bigint: true });
      return {
        source: "docker-backing-volume",
        filesystem: String(value.type),
        totalBytes: Number(value.bsize * value.blocks),
        availableBytes: Number(value.bsize * value.bavail),
        totalInodes: Number(value.files),
        availableInodes: Number(value.ffree),
        mount: candidate
      };
    } catch {
      continue;
    }
  }
  return { unavailable: true, source: "docker-backing-volume", reason: "docker_backing_filesystem_unavailable" };
}

async function safeQuery(client, sql) {
  try {
    return { rows: (await client.query(sql)).rows };
  } catch (error) {
    return { rows: [], unavailable: true, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function readPostgresHostStorage(client, options = {}) {
  const thresholds = { ...defaultHostStorageThresholds, ...options.thresholds };
  const fixedNowMs = options.now === undefined ? undefined : new Date(options.now).getTime();
  const hostQueryStartedAtMs = Number.isFinite(fixedNowMs) ? fixedNowMs : Date.now();
  const serverResult = await safeQuery(client, `select inet_server_addr()::text as server_addr,
                              inet_server_port() as server_port,
                              current_setting('data_directory', true) as data_directory,
                              current_setting('track_io_timing', true) as track_io_timing,
                              current_setting('track_wal_io_timing', true) as track_wal_io_timing,
                              clock_timestamp() as server_clock`);
  const hostQueryCompletedAtMs = Number.isFinite(fixedNowMs) ? fixedNowMs : Date.now();
  const ioResult = await safeQuery(client, `select to_jsonb(io) as value from pg_stat_io io limit 1000`);
  const server = serverResult.rows[0] ?? {};
  const clock = normalizeServerClockDrift(
    server.server_clock,
    new Date((hostQueryStartedAtMs + hostQueryCompletedAtMs) / 2),
    thresholds
  );
  const localConnection = isLoopbackDatabaseUrl(options.connectionString ?? "");
  const skipDiskEvidence = options.skipDiskEvidence === true;
  const rawDisk = skipDiskEvidence
    ? { skipped: true, source: "skipped", reason: "host_disk_check_skipped" }
    : await resolveHostDiskFootprint({
        localConnection,
        dataDirectory: server.data_directory,
        port: Number(new URL(options.connectionString ?? "postgres://localhost:5432").port || 5432),
        statfsFn: options.statfsFn,
        runCommand: options.runCommand
      });
  const disk = normalizeHostDiskFootprint(rawDisk, thresholds);
  const backingDisk = normalizeHostDiskFootprint(skipDiskEvidence
    ? { skipped: true, source: "skipped", reason: "host_backing_disk_check_skipped" }
    : await resolveDockerBackingDiskFootprint({
        containerDisk: rawDisk,
        dockerBackingPath: options.dockerBackingPath,
        statfsFn: options.backingStatfsFn
      }), thresholds);
  const dockerStorage = !skipDiskEvidence && localConnection && disk.source === "docker"
    ? await readDockerStorageInventory({
        runCommand: options.runCommand ?? runBoundedCommand,
        backingAvailableBytes: backingDisk.availableBytes,
        thresholds: options.dockerThresholds
      })
    : { status: "skipped", available: false, reason: "docker_storage_inventory_not_applicable" };
  const io = summarizePgStatIoRows(
    ioResult.unavailable ? undefined : ioResult.rows.map((row) => row.value),
    { trackIoTiming: server.track_io_timing, trackWalIoTiming: server.track_wal_io_timing },
    thresholds
  );
  const diskRequired = !skipDiskEvidence && (Boolean(options.requireDiskEvidence) || localConnection);
  const backingDiskRequired = !skipDiskEvidence && localConnection && disk.source === "docker";
  const dockerStorageRequired = !skipDiskEvidence && localConnection && disk.source === "docker";
  const status = disk.status === "critical" || backingDisk.status === "critical" || io.status === "critical" || dockerStorage.status === "critical" || clock.status === "critical"
    ? "critical"
    : disk.status === "attention" || backingDisk.status === "attention" || io.status === "attention" || dockerStorage.status === "attention"
      || (diskRequired && !disk.available) || (backingDiskRequired && !backingDisk.available) || ioResult.unavailable
      || (dockerStorageRequired && !dockerStorage.available) || !clock.available || clock.status === "attention"
      ? "attention"
      : "ok";
  return {
    status,
    summary: {
      status,
      localConnection,
      diskEvidenceSkipped: skipDiskEvidence,
      clockStatus: clock.status,
      clockAvailable: clock.available,
      clockReasons: clock.reasons,
      serverClock: clock.serverClock,
      hostObservedAt: clock.hostObservedAt,
      serverClockDriftMs: clock.driftMs ?? null,
      serverClockAbsoluteDriftMs: clock.absoluteDriftMs ?? null,
      diskStatus: disk.status,
      diskAvailable: disk.available,
      diskSource: disk.source,
      diskTotalBytes: disk.totalBytes ?? 0,
      diskAvailableBytes: disk.availableBytes ?? 0,
      diskAvailableRatio: disk.availableRatio ?? 0,
      inodeAvailableRatio: disk.inodeAvailableRatio ?? 0,
      backingDiskStatus: backingDisk.status,
      backingDiskAvailable: backingDisk.available,
      backingDiskSource: backingDisk.source,
      backingDiskTotalBytes: backingDisk.totalBytes ?? 0,
      backingDiskAvailableBytes: backingDisk.availableBytes ?? 0,
      backingDiskAvailableRatio: backingDisk.availableRatio ?? 0,
      dockerStorageStatus: dockerStorage.status,
      dockerStorageAvailable: dockerStorage.available,
      dockerStorageReasons: dockerStorage.reasons ?? [],
      dockerImageBytes: dockerStorage.imageBytes ?? 0,
      dockerReclaimableImageBytes: dockerStorage.reclaimableImageBytes ?? 0,
      dockerVolumeBytes: dockerStorage.volumeBytes ?? 0,
      dockerReclaimableVolumeBytes: dockerStorage.reclaimableVolumeBytes ?? 0,
      dockerBuildCacheBytes: dockerStorage.buildCacheBytes ?? 0,
      dockerReclaimableBuildCacheBytes: dockerStorage.reclaimableBuildCacheBytes ?? 0,
      dockerReclaimableBuildCacheToBackingAvailableRatio: dockerStorage.reclaimableBuildCacheToBackingAvailableRatio ?? null,
      dockerDanglingVolumeCount: dockerStorage.danglingCount ?? 0,
      dockerDanglingVolumeBytes: dockerStorage.danglingBytes ?? 0,
      dockerExternalDanglingVolumeCount: dockerStorage.externalDanglingCount ?? 0,
      dockerExternalDanglingVolumeBytes: dockerStorage.externalDanglingBytes ?? 0,
      dockerFoundryVolumeCount: dockerStorage.foundryCount ?? 0,
      dockerFoundryActiveVolumeCount: dockerStorage.foundryActiveCount ?? 0,
      dockerFoundryDanglingVolumeCount: dockerStorage.foundryDanglingCount ?? 0,
      dockerFoundryDanglingVolumeBytes: dockerStorage.foundryDanglingBytes ?? 0,
      dockerKnownTestDanglingVolumeCount: dockerStorage.knownTestDanglingCount ?? 0,
      ioStatus: io.status,
      pgStatIoAvailable: io.available,
      ioTimingAvailable: io.timingAvailable,
      ioStatsReset: io.statsReset,
      ioReads: io.reads ?? 0,
      ioReadBytes: io.readBytes ?? 0,
      ioReadTimeMs: io.readTimeMs ?? 0,
      ioAverageReadMs: io.averageReadMs ?? 0,
      ioWrites: io.writes ?? 0,
      ioWriteBytes: io.writeBytes ?? 0,
      ioWriteTimeMs: io.writeTimeMs ?? 0,
      ioAverageWriteMs: io.averageWriteMs ?? 0,
      ioFsyncs: io.fsyncs ?? 0,
      ioFsyncTimeMs: io.fsyncTimeMs ?? 0,
      ioAverageFsyncMs: io.averageFsyncMs ?? 0
    },
    server: {
      available: !serverResult.unavailable,
      serverAddress: server.server_addr,
      serverPort: numberValue(server.server_port),
      dataDirectoryAvailable: typeof server.data_directory === "string",
      error: serverResult.error
    },
    disk,
    backingDisk,
    dockerStorage,
    clock,
    io: { ...io, error: ioResult.error }
  };
}
