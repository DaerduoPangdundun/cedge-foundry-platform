import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";

import {
  approveBackupContinuityBaseline,
  approveBackupContinuityResetBaseline,
  assessBackupContinuity,
  compareContinuityAnchors,
  parseContinuityAnchors
} from "./platform_postgres_backup_continuity.mjs";

const ids = [
  "ontology_published_at",
  "object_index_indexed_at",
  "schema_applied_at"
];

function anchorSet(values = {}) {
  return {
    version: 1,
    capturedFrom: "restored-backup-snapshot",
    anchors: ids.map((id) => ({
      id,
      value: Object.hasOwn(values, id) ? values[id] : "2026-08-10T01:00:00Z"
    }))
  };
}

function evidence(directory, backup, hash, continuityAnchors) {
  return {
    backup: join(directory, backup),
    sha256: hash,
    reconciliation: [{ matched: true }],
    continuityAnchors
  };
}

test("continuity anchors reject missing, duplicate, and malformed values", () => {
  assert.equal(parseContinuityAnchors(anchorSet())?.ontology_published_at, "2026-08-10T01:00:00.000Z");
  assert.equal(parseContinuityAnchors({ ...anchorSet(), anchors: anchorSet().anchors.slice(1) }), undefined);
  assert.equal(parseContinuityAnchors({ ...anchorSet(), anchors: [...anchorSet().anchors, anchorSet().anchors[0]] }), undefined);
  assert.equal(parseContinuityAnchors(anchorSet({ schema_applied_at: "not-a-date" })), undefined);
});

test("continuity comparison fails on a missing or older immutable high-water mark", () => {
  const previous = parseContinuityAnchors(anchorSet());
  const missing = parseContinuityAnchors(anchorSet({ ontology_published_at: null }));
  const older = parseContinuityAnchors(anchorSet({ object_index_indexed_at: "2026-08-09T23:00:00Z" }));
  assert.equal(compareContinuityAnchors(previous, missing).matched, false);
  assert.equal(compareContinuityAnchors(previous, older).matched, false);
});

test("first trusted anchored backup requires explicit baseline approval before the next one is compared", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-continuity-"));
  try {
    const directory = join(root, "backups", "postgres");
    await mkdir(directory, { recursive: true });
    const first = "foundry_platform-20260810-010000.dump.enc";
    const second = "foundry_platform-20260810-020000.dump.enc";
    const firstHash = "A".repeat(64);
    const secondHash = "B".repeat(64);
    await writeFile(join(directory, "backup-manifest-first.json"), JSON.stringify({ filename: first, sha256: firstHash }));
    await writeFile(join(directory, "backup-manifest-second.json"), JSON.stringify({ filename: second, sha256: secondHash }));
    const firstCandidate = join(directory, "candidate-first.json");
    await writeFile(firstCandidate, JSON.stringify(evidence(directory, first, firstHash, anchorSet())));
    const firstResult = await assessBackupContinuity(firstCandidate);
    assert.equal(firstResult.status, "baseline_required");
    assert.equal(firstResult.matched, false);
    const firstEvidence = { ...evidence(directory, first, firstHash, anchorSet()), continuity: firstResult };
    const firstEvidencePath = join(directory, "restore-verification-first.json");
    await writeFile(firstEvidencePath, JSON.stringify(firstEvidence));
    await approveBackupContinuityBaseline(firstEvidencePath, "known good isolated restore");
    const secondCandidate = join(directory, "candidate-second.json");
    await writeFile(secondCandidate, JSON.stringify(evidence(directory, second, secondHash, anchorSet({ schema_applied_at: "2026-08-10T02:00:00Z" }))));
    const result = await assessBackupContinuity(secondCandidate);
    assert.equal(result.status, "verified");
    assert.equal(result.previousBackup, first);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a newer backup that contains older business state is rejected", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-continuity-"));
  try {
    const directory = join(root, "backups", "postgres");
    await mkdir(directory, { recursive: true });
    const first = "foundry_platform-20260810-010000.dump.enc";
    const second = "foundry_platform-20260810-020000.dump.enc";
    const firstHash = "A".repeat(64);
    const secondHash = "B".repeat(64);
    await writeFile(join(directory, "backup-manifest-first.json"), JSON.stringify({ filename: first, sha256: firstHash }));
    await writeFile(join(directory, "backup-manifest-second.json"), JSON.stringify({ filename: second, sha256: secondHash }));
    await writeFile(join(directory, "restore-verification-first.json"), JSON.stringify({
      ...evidence(directory, first, firstHash, anchorSet()),
      continuity: { version: 1, status: "verified", matched: true, checks: [{ matched: true }] }
    }));
    const candidate = join(directory, "candidate.json");
    await writeFile(candidate, JSON.stringify(evidence(directory, second, secondHash, anchorSet({ ontology_published_at: "2026-08-09T23:00:00Z" }))));
    const result = await assessBackupContinuity(candidate);
    assert.equal(result.status, "regressed");
    assert.equal(result.matched, false);
    assert.equal(result.checks.find((check) => check.id === "ontology_published_at")?.matched, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("an explicitly authorized reset establishes an append-only continuity baseline", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-continuity-reset-"));
  try {
    const directory = join(root, "backups", "postgres");
    await mkdir(directory, { recursive: true });
    const previous = "foundry_platform-20260810-010000.dump.enc";
    const reset = "foundry_platform-20260810-020000.dump.enc";
    const next = "foundry_platform-20260810-030000.dump.enc";
    const hashes = ["A".repeat(64), "B".repeat(64), "C".repeat(64)];
    for (const [index, backup] of [previous, reset, next].entries()) {
      await writeFile(join(directory, `backup-manifest-${index}.json`), JSON.stringify({ filename: backup, sha256: hashes[index] }));
    }
    await writeFile(join(directory, "restore-verification-previous.json"), JSON.stringify({
      ...evidence(directory, previous, hashes[0], anchorSet()),
      continuity: { version: 1, status: "verified", matched: true, checks: [{ matched: true }] }
    }));
    const resetCandidate = join(directory, "candidate-reset.json");
    const resetAnchors = anchorSet({ ontology_published_at: null, object_index_indexed_at: null, schema_applied_at: "2026-08-10T02:00:00Z" });
    await writeFile(resetCandidate, JSON.stringify(evidence(directory, reset, hashes[1], resetAnchors)));
    const regression = await assessBackupContinuity(resetCandidate);
    assert.equal(regression.status, "regressed");
    const resetEvidencePath = join(directory, "restore-verification-reset.json");
    await writeFile(resetEvidencePath, JSON.stringify({
      ...evidence(directory, reset, hashes[1], resetAnchors),
      kind: "foundry_postgres_restore_verification",
      target: "platform",
      encrypted: true,
      applicationTables: 1,
      reconciliationScope: "all-base-tables",
      reconciliationReference: "backup-source-snapshot",
      fingerprintAlgorithm: "row-jsonb-md5-sum-xor-v1",
      continuity: regression
    }));
    await assert.rejects(
      approveBackupContinuityResetBaseline(resetEvidencePath, "authorized reset", {}),
      /acknowledgeContinuityRegression/u
    );
    const approval = await approveBackupContinuityResetBaseline(resetEvidencePath, "authorized reset after protected rebuild", {
      acknowledgeContinuityRegression: true,
      now: new Date("2026-08-10T02:30:00Z")
    });
    assert.match(basename(approval.output), /^platform-postgres-continuity-reset-baseline-/u);
    const nextCandidate = join(directory, "candidate-next.json");
    await writeFile(nextCandidate, JSON.stringify(evidence(directory, next, hashes[2], anchorSet({
      ontology_published_at: null,
      object_index_indexed_at: null,
      schema_applied_at: "2026-08-10T03:00:00Z"
    }))));
    const result = await assessBackupContinuity(nextCandidate);
    assert.equal(result.status, "verified");
    assert.equal(result.previousBackup, reset);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
