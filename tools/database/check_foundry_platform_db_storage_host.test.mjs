import assert from "node:assert/strict";
import test from "node:test";

import {
  isLoopbackDatabaseUrl,
  normalizeHostDiskFootprint,
  normalizeServerClockDrift,
  readPostgresHostStorage,
  resolveDockerBackingDiskFootprint,
  resolveHostDiskFootprint,
  summarizePgStatIoRows
} from "./check_foundry_platform_db_storage_host.mjs";

test("server clock drift is bounded by warning and critical operational thresholds", () => {
  const host = "2026-08-10T05:00:00.000Z";
  assert.equal(normalizeServerClockDrift("2026-08-10T05:00:30.000Z", host).status, "ok");
  assert.equal(normalizeServerClockDrift("2026-08-10T05:02:00.000Z", host).status, "attention");
  const critical = normalizeServerClockDrift("2026-08-10T09:00:00.000Z", host);
  assert.equal(critical.status, "critical");
  assert.equal(critical.driftMs, 4 * 60 * 60 * 1000);
  assert.equal(critical.absoluteDriftMs, 4 * 60 * 60 * 1000);
});

test("loopback database URL detection does not mistake remote hosts for local filesystems", () => {
  assert.equal(isLoopbackDatabaseUrl("postgres://u:p@127.0.0.1:5432/db"), true);
  assert.equal(isLoopbackDatabaseUrl("postgres://u:p@db.internal:5432/db"), false);
});

test("host disk capacity gates bytes, ratios, and inodes together", () => {
  const ok = normalizeHostDiskFootprint({ source: "docker", totalBytes: 1000, availableBytes: 500, totalInodes: 100, availableInodes: 80 });
  const critical = normalizeHostDiskFootprint({ source: "docker", totalBytes: 1000, availableBytes: 40, totalInodes: 100, availableInodes: 4 }, {
    warningAvailableRatio: 0.15,
    criticalAvailableRatio: 0.05,
    warningAvailableBytes: 200,
    criticalAvailableBytes: 50,
    warningInodeAvailableRatio: 0.1,
    criticalInodeAvailableRatio: 0.05
  });
  assert.equal(ok.status, "ok");
  assert.equal(critical.status, "critical");
  assert.deepEqual(critical.reasons, ["critical_host_disk_available_capacity", "critical_host_disk_available_inodes"]);
});

test("pg_stat_io summary uses operation-weighted cumulative latency", () => {
  const io = summarizePgStatIoRows([
    { reads: 1000, read_time: 10_000, writes: 2000, write_time: 2000, fsyncs: 1000, fsync_time: 5000, stats_reset: "2026-08-01" },
    { reads: 1000, read_time: 20_000, writes: 0, write_time: 0, fsyncs: 0, fsync_time: 0 }
  ], { trackIoTiming: "on", trackWalIoTiming: "on" });
  assert.equal(io.averageReadMs, 15);
  assert.equal(io.averageWriteMs, 1);
  assert.equal(io.averageFsyncMs, 5);
  assert.equal(io.status, "ok");
});

test("Docker disk discovery is bounded and parses byte and inode evidence", async () => {
  const commands = [];
  const runCommand = async (_command, args) => {
    commands.push(args);
    if (args[0] === "ps") return { exitCode: 0, stdout: "container-a\n", stderr: "" };
    if (args.includes("-B")) return { exitCode: 0, stdout: "Filesystem 1-blocks Used Available Capacity Mounted on\n/dev/sdd 1000 600 400 60% /data\n", stderr: "" };
    return { exitCode: 0, stdout: "Filesystem Inodes Used Available Capacity Mounted on\n/dev/sdd 100 20 80 20% /data\n", stderr: "" };
  };
  const disk = await resolveHostDiskFootprint({
    localConnection: true,
    dataDirectory: "/var/lib/postgresql/data",
    port: 5432,
    statfsFn: async () => { throw new Error("not a host path"); },
    runCommand
  });
  assert.equal(disk.source, "docker");
  assert.equal(disk.totalBytes, 1000);
  assert.equal(disk.availableBytes, 400);
  assert.equal(disk.totalInodes, 100);
  assert.ok(commands.some((args) => args.includes("publish=5432")));
});

test("Docker Desktop backing volume is checked separately from container free space", async () => {
  const backing = await resolveDockerBackingDiskFootprint({
    containerDisk: { source: "docker", totalBytes: 1000, availableBytes: 400 },
    dockerBackingPath: "C:\\docker_data.vhdx",
    statfsFn: async () => ({
      type: 1n,
      bsize: 1n,
      blocks: 2000n,
      bavail: 500n,
      files: 100n,
      ffree: 90n
    })
  });
  assert.equal(backing.source, "docker-backing-volume");
  assert.equal(backing.totalBytes, 2000);
  assert.equal(backing.availableBytes, 500);
});

test("host storage loading combines SQL I/O and local Docker filesystem evidence", async () => {
  let activeQueries = 0;
  let maxActiveQueries = 0;
  const client = {
    async query(sql) {
      assert.equal(activeQueries, 0, "host diagnostics must not overlap queries on one PostgreSQL client");
      activeQueries += 1;
      maxActiveQueries = Math.max(maxActiveQueries, activeQueries);
      try {
        await new Promise((resolve) => setImmediate(resolve));
        if (sql.includes("inet_server_addr")) return { rows: [{ server_addr: "172.22.0.8/32", server_port: 5432, data_directory: "/data", track_io_timing: "on", track_wal_io_timing: "on", server_clock: "2026-08-10T05:00:00.000Z" }] };
        if (sql.includes("pg_stat_io")) return { rows: [{ value: { reads: 2000, read_time: 20, writes: 2000, write_time: 10, fsyncs: 1000, fsync_time: 100 } }] };
        throw new Error(`unexpected SQL: ${sql}`);
      } finally {
        activeQueries -= 1;
      }
    }
  };
  const runCommand = async (_command, args) => {
    if (args[0] === "system" && args.includes("-v")) return { exitCode: 0, stdout: JSON.stringify({ Volumes: [] }), stderr: "" };
    if (args[0] === "system") return { exitCode: 0, stdout: `${JSON.stringify({ Type: "Local Volumes", TotalCount: 0, Active: 0, Size: "0B", Reclaimable: "0B" })}\n`, stderr: "" };
    if (args[0] === "volume") return { exitCode: 0, stdout: "", stderr: "" };
    if (args[0] === "ps") return { exitCode: 0, stdout: "container-a\n", stderr: "" };
    if (args.includes("-B")) return { exitCode: 0, stdout: "h\n/dev/sdd 1000 500 500 50% /data\n", stderr: "" };
    return { exitCode: 0, stdout: "h\n/dev/sdd 100 10 90 10% /data\n", stderr: "" };
  };
  const report = await readPostgresHostStorage(client, {
    connectionString: "postgres://u:p@127.0.0.1:5432/db",
    statfsFn: async () => { throw new Error("container path"); },
    dockerBackingPath: "C:\\docker_data.vhdx",
    now: "2026-08-10T05:00:00.000Z",
    backingStatfsFn: async () => ({
      type: 1n, bsize: 1n, blocks: 2000n, bavail: 1000n, files: 100n, ffree: 90n
    }),
    runCommand
  });
  assert.equal(report.status, "ok");
  assert.equal(report.summary.clockStatus, "ok");
  assert.equal(report.summary.serverClockDriftMs, 0);
  assert.equal(report.summary.diskSource, "docker");
  assert.equal(report.summary.diskAvailableRatio, 0.5);
  assert.equal(report.summary.backingDiskAvailableRatio, 0.5);
  assert.equal(report.summary.dockerStorageStatus, "ok");
  assert.equal(report.summary.ioAverageFsyncMs, 0.1);
  assert.equal(report.summary.ioReadTimeMs, 20);
  assert.equal(report.summary.ioWriteTimeMs, 10);
  assert.equal(report.summary.ioFsyncTimeMs, 100);
  assert.equal(maxActiveQueries, 1);
});

test("host disk opt-out preserves PostgreSQL clock and pg_stat_io evidence", async () => {
  const client = {
    async query(sql) {
      if (sql.includes("inet_server_addr")) return { rows: [{
        server_addr: "172.22.0.8/32",
        server_port: 5432,
        data_directory: "/data",
        track_io_timing: "on",
        track_wal_io_timing: "on",
        server_clock: "2026-08-10T05:00:00.000Z"
      }] };
      if (sql.includes("pg_stat_io")) return { rows: [{ value: {
        reads: 2000,
        read_time: 20,
        writes: 2000,
        write_time: 10,
        fsyncs: 1000,
        fsync_time: 100
      } }] };
      throw new Error(`unexpected SQL: ${sql}`);
    }
  };
  const report = await readPostgresHostStorage(client, {
    connectionString: "postgres://u:p@127.0.0.1:5432/db",
    skipDiskEvidence: true,
    now: "2026-08-10T05:00:00.000Z",
    runCommand: async () => { throw new Error("Docker must not be called"); }
  });
  assert.equal(report.status, "ok");
  assert.equal(report.summary.diskEvidenceSkipped, true);
  assert.equal(report.summary.diskStatus, "skipped");
  assert.equal(report.summary.backingDiskStatus, "skipped");
  assert.equal(report.summary.dockerStorageStatus, "skipped");
  assert.equal(report.summary.pgStatIoAvailable, true);
  assert.equal(report.summary.ioStatus, "ok");
  assert.equal(report.summary.clockAvailable, true);
});
