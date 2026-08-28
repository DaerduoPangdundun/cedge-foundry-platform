import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPitrBackupCapacitySnapshot,
  parsePgBackRestBaseBackupInfo,
  parsePgBackRestJson,
  parsePitrBaseBackupArgs,
  pitrBaseBackupCommandPlan,
  selectPitrBackupType,
  runPitrBaseBackup
} from "./run_foundry_platform_postgres_pitr_base_backup.mjs";

const config = { enabled: true, stanza: "foundry-platform", sourceId: "foundry-dev-01", bucket: "off-host" };

function infoFixture() {
  return JSON.stringify([{
    name: "foundry-platform",
    cipher: "aes-256-cbc",
    status: { code: 0, message: "ok" },
    repo: [{ key: 1, cipher: "aes-256-cbc", status: { code: 0, message: "ok" } }],
    db: [{ id: 1, "repo-key": 1, "system-id": 1234567890123456789n.toString(), version: "18" }],
    backup: [{
      label: "20260810-010000F",
      type: "full",
      error: false,
      database: { id: 1, "repo-key": 1 },
      lsn: { start: "0/1000000", stop: "0/2000000" },
      archive: { start: "000000010000000000000001", stop: "000000010000000000000002" },
      timestamp: { start: 1786323600, stop: 1786323660 },
      info: { size: 250000000, delta: 250000000, repository: { delta: 100000000, "delta-map": 1024, "size-map": 1024 } }
    }]
  }]);
}

function infoWithBackups(backups) {
  const fixture = JSON.parse(infoFixture());
  fixture[0].backup = backups;
  return JSON.stringify(fixture);
}

function backupFixture(type, label, stoppedAt) {
  return {
    label,
    type,
    error: false,
    database: { id: 1, "repo-key": 1 },
    lsn: { start: "0/1000000", stop: "0/2000000" },
    archive: { start: "000000010000000000000001", stop: "000000010000000000000002" },
    timestamp: { start: stoppedAt - 60, stop: stoppedAt },
    info: { size: 250000000, delta: type === "full" ? 250000000 : 5000000,
      repository: { delta: type === "full" ? 100000000 : 1000000, "delta-map": 1024, "size-map": 2048 } }
  };
}

test("PITR base backup arguments and command plan remain explicit, bounded, and ordered", () => {
  const defaults = parsePitrBaseBackupArgs([]);
  assert.equal(defaults.apply, false);
  assert.equal(defaults.backupType, "full");
  assert.equal(defaults.timeoutMs, 2 * 60 * 60 * 1000);
  const bounded = parsePitrBaseBackupArgs(["--apply", "--timeout-minutes", "99999"]);
  assert.equal(bounded.apply, true);
  assert.equal(bounded.timeoutMs, 24 * 60 * 60 * 1000);
  assert.deepEqual(pitrBaseBackupCommandPlan(config).map((step) => step.id), [
    "live-archive-settings",
    "stanza-create",
    "pre-backup-archive-check",
    "repository-info-before",
    "full-base-backup",
    "post-backup-archive-check",
    "repository-info"
  ]);
  const plan = pitrBaseBackupCommandPlan(config);
  assert.equal(plan.find((step) => step.id === "stanza-create").args.includes("--repo=1"), false);
  assert.equal(plan.find((step) => step.id === "pre-backup-archive-check").args.includes("--repo=1"), false);
  assert.equal(plan.find((step) => step.id === "repository-info-before").args.includes("--repo=1"), true);
  assert.equal(plan.find((step) => step.id === "full-base-backup").args.includes("--repo=1"), true);
  assert.equal(plan.find((step) => step.id === "repository-info").args.includes("--repo=1"), true);
});

test("pgBackRest metadata produces deterministic encrypted off-host base-backup evidence", () => {
  const first = parsePgBackRestBaseBackupInfo(infoFixture(), config);
  const second = parsePgBackRestBaseBackupInfo(infoFixture(), config);
  assert.equal(first.method, "pgbackrest");
  assert.equal(first.repositoryType, "s3");
  assert.equal(first.repositoryCipher, "aes-256-cbc");
  assert.equal(first.backupType, "full");
  assert.equal(first.chainFullBackupLabel, "20260810-010000F");
  assert.equal(first.databaseDeltaBytes, 250000000);
  assert.equal(first.repositoryDeltaBytes, 100000000);
  assert.equal(first.offHostVerified, true);
  assert.equal(first.backupIdentitySha256, second.backupIdentitySha256);
  assert.match(first.backupIdentitySha256, /^[A-F0-9]{64}$/u);
});

test("PITR backup policy selects bounded full, differential, and incremental chains", () => {
  const now = new Date("2026-08-10T12:00:00.000Z");
  const nowSeconds = now.getTime() / 1000;
  assert.equal(selectPitrBackupType(infoWithBackups([]), config, {}, now), "full");
  const emptyStatus = JSON.parse(infoWithBackups([]));
  emptyStatus[0].status.code = 2;
  emptyStatus[0].repo[0].status.code = 2;
  assert.equal(selectPitrBackupType(JSON.stringify(emptyStatus), config, {}, now), "full");
  const recentFull = backupFixture("full", "20260810-100000F", nowSeconds - 2 * 3600);
  assert.equal(selectPitrBackupType(infoWithBackups([recentFull]), config, {}, now), "diff");
  const recentDiff = backupFixture("diff", "20260810-100000F_20260810-110000D", nowSeconds - 3600);
  assert.equal(selectPitrBackupType(infoWithBackups([recentDiff, recentFull]), config, {}, now), "incr");
  const oldDiff = backupFixture("diff", "20260810-100000F_20260809-090000D", nowSeconds - 25 * 3600);
  assert.equal(selectPitrBackupType(infoWithBackups([oldDiff, recentFull]), config, {}, now), "diff");
  const oldFull = backupFixture("full", "20260801-100000F", nowSeconds - 8 * 24 * 3600);
  assert.equal(selectPitrBackupType(infoWithBackups([oldFull]), config, {}, now), "full");
});

test("PITR capacity snapshot measures retained backup amplification and forecasts the full/diff/incr policy", () => {
  const stoppedAt = Date.parse("2026-08-10T12:00:00.000Z") / 1000;
  const full = backupFixture("full", "20260810-080000F", stoppedAt - 4 * 3600);
  const diff = backupFixture("diff", "20260810-080000F_20260810-100000D", stoppedAt - 2 * 3600);
  const incr = backupFixture("incr", "20260810-080000F_20260810-120000I", stoppedAt);
  const capacity = buildPitrBackupCapacitySnapshot(infoWithBackups([incr, diff, full]), { ...config, retentionFull: 7 });
  assert.equal(capacity.observedBackups, 3);
  assert.deepEqual(capacity.typeCounts, { full: 1, diff: 1, incr: 1 });
  assert.deepEqual(capacity.policy, {
    backupsPerFullCycle: 28,
    fullPerCycle: 1,
    diffPerFullCycle: 6,
    incrPerFullCycle: 21,
    retainedFullCycles: 7
  });
  assert.equal(capacity.estimatedRepositoryBytesPerFullCycle, 127000000);
  assert.equal(capacity.estimatedRetainedBackupRepositoryBytes, 889000000);
  assert.equal(capacity.recommendedBackupCapacityBytes, 1111250000);
  assert.equal(capacity.walArchiveCapacityMeasured, false);
});

test("PITR capacity forecast remains unavailable until every policy backup type is observed", () => {
  const capacity = buildPitrBackupCapacitySnapshot(infoFixture(), { ...config, retentionFull: 7 });
  assert.equal(capacity.forecastAvailable, false);
  assert.equal(capacity.estimatedRetainedBackupRepositoryBytes, null);
  assert.equal(capacity.recommendedBackupCapacityBytes, null);
});

test("pgBackRest JSON parsing preserves unquoted 64-bit PostgreSQL system identifiers", () => {
  const exact = "1234567890123456789";
  const raw = infoFixture().replace(`\"system-id\":\"${exact}\"`, `\"system-id\":${exact}`);
  assert.equal(parsePgBackRestJson(raw)[0].db[0]["system-id"], exact);
  assert.equal(parsePgBackRestBaseBackupInfo(raw, config).databaseSystemId, exact);
});

test("pgBackRest metadata fails closed on repository, encryption, identity, or backup gaps", () => {
  const fixture = JSON.parse(infoFixture());
  fixture[0].cipher = "none";
  assert.throws(() => parsePgBackRestBaseBackupInfo(JSON.stringify(fixture), config), /encrypted repository status/);
  const noBackup = JSON.parse(infoFixture());
  noBackup[0].backup = [];
  assert.throws(() => parsePgBackRestBaseBackupInfo(JSON.stringify(noBackup), config), /no complete full backup/);
});

test("PITR base backup defaults to a non-mutating plan", async () => {
  let invoked = 0;
  const report = await runPitrBaseBackup({ apply: false }, {
    root: process.cwd(),
    environment: {},
    loadEnvironment: async () => undefined,
    readConfig: () => config,
    checkConfiguration: async () => ({ status: "ok" }),
    runCommand: async () => { invoked += 1; return { exitCode: 0 }; }
  });
  assert.equal(report.status, "planned");
  assert.equal(report.summary.applied, false);
  assert.equal(invoked, 0);
});

test("PITR base backup applies every gate before writing evidence", async () => {
  const invoked = [];
  let written;
  const outputs = {
    "live-archive-settings": "on|pgbackrest --stanza=foundry-platform archive-push %p|replica\n",
    "repository-info-before": infoWithBackups([]),
    "repository-info": infoFixture()
  };
  const report = await runPitrBaseBackup({ apply: true, evidenceDir: "artifacts/postgres-pitr" }, {
    root: process.cwd(),
    environment: {},
    loadEnvironment: async () => undefined,
    readConfig: () => config,
    checkConfiguration: async () => ({ status: "ok" }),
    runCommand: async (step) => {
      invoked.push(step.id);
      return { exitCode: 0, timedOut: false, stdout: outputs[step.id] ?? "", stderr: "" };
    },
    writeEvidence: async (_root, _directory, evidence) => { written = evidence; return "evidence.json"; }
  });
  assert.equal(report.status, "ok");
  assert.equal(invoked.at(-1), "repository-info");
  assert.equal(written.backupLabel, "20260810-010000F");
  assert.equal(written.backupType, "full");
  assert.equal(report.summary.evidencePath, "evidence.json");
});

test("PITR policy execution records the selected differential backup and rejects stale labels", async () => {
  const stoppedAt = Date.parse("2026-08-10T11:00:00.000Z") / 1000;
  const full = backupFixture("full", "20260810-080000F", stoppedAt - 2 * 3600);
  const diff = backupFixture("diff", "20260810-080000F_20260810-110000D", stoppedAt);
  const outputs = {
    "live-archive-settings": "on|pgbackrest --stanza=foundry-platform archive-push %p|replica\n",
    "repository-info-before": infoWithBackups([full]),
    "repository-info": infoWithBackups([diff, full])
  };
  let written;
  const report = await runPitrBaseBackup({ apply: true, backupType: "policy" }, {
    root: process.cwd(),
    environment: {},
    now: () => new Date("2026-08-10T10:00:00.000Z"),
    loadEnvironment: async () => undefined,
    readConfig: () => config,
    checkConfiguration: async () => ({ status: "ok" }),
    runCommand: async (step) => ({ exitCode: 0, timedOut: false, stdout: outputs[step.id] ?? "", stderr: "" }),
    writeEvidence: async (_root, _directory, evidence) => { written = evidence; return "diff.json"; }
  });
  assert.equal(report.status, "ok");
  assert.equal(report.summary.selectedType, "diff");
  assert.equal(written.backupType, "diff");
  assert.equal(written.chainFullBackupLabel, full.label);
});

test("PITR base backup stops on the first failed archive or backup step", async () => {
  const invoked = [];
  const report = await runPitrBaseBackup({ apply: true }, {
    root: process.cwd(),
    environment: {},
    loadEnvironment: async () => undefined,
    readConfig: () => config,
    checkConfiguration: async () => ({ status: "ok" }),
    runCommand: async (step) => {
      invoked.push(step.id);
      return { exitCode: step.id === "pre-backup-archive-check" ? 1 : 0, timedOut: false, stdout: "", stderr: "synthetic failure" };
    }
  });
  assert.equal(report.status, "critical");
  assert.deepEqual(invoked, ["live-archive-settings", "stanza-create", "pre-backup-archive-check"]);
});
