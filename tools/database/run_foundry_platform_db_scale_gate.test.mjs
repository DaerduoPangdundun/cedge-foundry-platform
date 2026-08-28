import assert from "node:assert/strict";
import test from "node:test";

import {
  assertScaleGateIsolation,
  buildScaleGateCommandPlan,
  defaultScaleGateOptions,
  parseJsonOutput,
  parseScaleGateArgs,
  summarizeScaleGateRun
} from "./run_foundry_platform_db_scale_gate.mjs";
import { retentionArchiveProbeFamilyIds } from "./run_foundry_platform_db_retention_archive_probe.mjs";

test("parseScaleGateArgs defaults to dry-run production-sized storage gate", () => {
  const options = parseScaleGateArgs([]);

  assert.equal(options.execute, false);
  assert.equal(options.strict, false);
  assert.equal(options.skipReadiness, false);
  assert.equal(options.skipCapacity, false);
  assert.equal(options.skipProjections, false);
  assert.equal(options.skipScaleEvidenceStatus, false);
  assert.equal(options.skipQueryPlanProbe, false);
  assert.equal(options.skipArchiveProbe, false);
  assert.equal(options.skipBenchmarkSoak, false);
  assert.equal(options.queryPlanRows, defaultScaleGateOptions.queryPlanRows);
  assert.equal(options.queryPlanMinActualRows, defaultScaleGateOptions.queryPlanMinActualRows);
  assert.equal(options.archiveRows, defaultScaleGateOptions.archiveRows);
  assert.equal(options.archiveLimitRows, defaultScaleGateOptions.archiveLimitRows);
  assert.equal(options.benchmarkBatches, defaultScaleGateOptions.benchmarkBatches);
  assert.equal(options.benchmarkBatchSize, defaultScaleGateOptions.benchmarkBatchSize);
  assert.equal(options.benchmarkConcurrency, defaultScaleGateOptions.benchmarkConcurrency);
  assert.equal(options.minOperationsPerSecond, defaultScaleGateOptions.minOperationsPerSecond);
  assert.equal(options.minTotalOperations, defaultScaleGateOptions.minTotalOperations);
  assert.equal(options.minWorkerCount, defaultScaleGateOptions.minWorkerCount);
  assert.equal(options.scaleEvidenceProfile, defaultScaleGateOptions.scaleEvidenceProfile);
  assert.equal(options.scaleEvidenceWithinMs, defaultScaleGateOptions.scaleEvidenceWithinMs);
  assert.equal(options.requiredProductionSizedQueries, defaultScaleGateOptions.requiredProductionSizedQueries);
});

test("parseScaleGateArgs accepts explicit execution and scale thresholds", () => {
  const options = parseScaleGateArgs([
    "--yes",
    "--strict",
    "--skip-maintenance",
    "--query-plan-rows",
    "20000",
    "--query-plan-min-actual-rows",
    "25",
    "--archive-rows",
    "8000",
    "--archive-limit",
    "7000",
    "--benchmark-batches",
    "120",
    "--benchmark-batch-size",
    "250",
    "--benchmark-concurrency",
    "12",
    "--min-ops-per-second",
    "500",
    "--min-total-operations",
    "120000",
    "--min-worker-count",
    "12",
    "--scale-evidence-profile",
    "review",
    "--scale-evidence-within-ms",
    "86400000",
    "--require-production-sized-queries",
    "2"
  ]);

  assert.equal(options.execute, true);
  assert.equal(options.strict, true);
  assert.equal(options.skipMaintenance, true);
  assert.equal(options.queryPlanRows, 20000);
  assert.equal(options.queryPlanMinActualRows, 25);
  assert.equal(options.archiveRows, 8000);
  assert.equal(options.archiveLimitRows, 7000);
  assert.equal(options.benchmarkBatches, 120);
  assert.equal(options.benchmarkBatchSize, 250);
  assert.equal(options.benchmarkConcurrency, 12);
  assert.equal(options.minOperationsPerSecond, 500);
  assert.equal(options.minTotalOperations, 120000);
  assert.equal(options.minWorkerCount, 12);
  assert.equal(options.scaleEvidenceProfile, "review");
  assert.equal(options.scaleEvidenceWithinMs, 86400000);
  assert.equal(options.requiredProductionSizedQueries, 2);
});

test("buildScaleGateCommandPlan wires strict status checks and high-cardinality probes", () => {
  const options = parseScaleGateArgs([]);
  const plan = buildScaleGateCommandPlan(options);
  const ids = plan.map((command) => command.id);

  assert.deepEqual(ids, [
    "readiness",
    "storage",
    "capacity",
    "conflict-keys",
    "materializations",
    "projections",
    "locks",
    "query-plans",
    "query-plan-production-review",
    "maintenance",
    "scale-evidence-status",
    "query-plan-probe",
    "query-plan-production-seed",
    "archive-probe",
    "benchmark-soak"
  ]);
  assert.deepEqual(plan.find((command) => command.id === "storage")?.args, ["run", "db:storage:status:strict"]);
  assert.deepEqual(plan.find((command) => command.id === "capacity")?.args, ["run", "db:capacity:status:strict"]);
  assert.deepEqual(plan.find((command) => command.id === "projections")?.args, ["run", "db:projections:status:strict"]);
  assert.deepEqual(
    plan.find((command) => command.id === "query-plan-production-review")?.args,
    ["run", "db:query-plans:production-review:strict"]
  );
  assert.deepEqual(plan.find((command) => command.id === "maintenance")?.args, ["run", "db:maintenance:run", "--", "--strict"]);
  const scaleEvidenceStatusArgs = plan.find((command) => command.id === "scale-evidence-status")?.args.join(" ") ?? "";
  assert.match(scaleEvidenceStatusArgs, /db:scale:evidence:status -- --strict --require-completed-profile multi-hour --require-completed-within-ms 604800000/);
  assert.match(scaleEvidenceStatusArgs, /--require-completed-min-query-plan-iterations 36/);
  assert.match(scaleEvidenceStatusArgs, /--require-completed-min-query-plan-interval-ms 300000/);
  assert.match(scaleEvidenceStatusArgs, /--require-completed-min-query-plan-rows 10000/);
  assert.match(scaleEvidenceStatusArgs, /--require-completed-min-query-plan-probe-production-review-sized-queries 1/);
  assert.match(scaleEvidenceStatusArgs, /--require-completed-min-query-plan-production-seed-rows 100000/);
  assert.match(scaleEvidenceStatusArgs, /--require-completed-max-query-plan-production-seed-cleanup-residual-rows 0/);
  assert.match(scaleEvidenceStatusArgs, /--require-completed-min-benchmark-iterations 36/);
  assert.match(scaleEvidenceStatusArgs, /--require-completed-min-series-total-operations 200000/);
  assert.match(scaleEvidenceStatusArgs, /--require-completed-max-benchmark-cleanup-residual-rows 0/);
  assert.match(
    scaleEvidenceStatusArgs,
    new RegExp(`--require-completed-min-archive-probe-families ${retentionArchiveProbeFamilyIds.length}`)
  );
  assert.match(
    scaleEvidenceStatusArgs,
    new RegExp(`--require-completed-min-archive-probe-rows ${retentionArchiveProbeFamilyIds.length * 5000}`)
  );
  assert.match(scaleEvidenceStatusArgs, /--require-completed-max-archive-probe-residual-rows 0/);
  const queryPlanProbeArgs = plan.find((command) => command.id === "query-plan-probe")?.args.join(" ") ?? "";
  assert.match(queryPlanProbeArgs, /--rows 10000 --min-actual-rows 10/);
  assert.match(queryPlanProbeArgs, /--include-production-review --production-min-rows 10000 --require-production-sized-queries 1/);
  const productionSeedArgs = plan.find((command) => command.id === "query-plan-production-seed")?.args.join(" ") ?? "";
  assert.match(productionSeedArgs, /--cleanup-after --rows 100000 --production-min-rows 100000 --require-production-sized-queries 1/);
  assert.match(plan.find((command) => command.id === "archive-probe")?.args.join(" "), /--rows 5000 --limit 5000/);
  assert.match(plan.find((command) => command.id === "benchmark-soak")?.args.join(" "), /--min-total-operations 100000 --min-worker-count 10/);
});

test("buildScaleGateCommandPlan can require production-sized review coverage", () => {
  const options = parseScaleGateArgs(["--require-production-sized-queries", "3"]);
  const plan = buildScaleGateCommandPlan(options);
  const productionReviewArgs = plan.find((command) => command.id === "query-plan-production-review")?.args.join(" ") ?? "";
  const scaleEvidenceStatusArgs = plan.find((command) => command.id === "scale-evidence-status")?.args.join(" ") ?? "";
  const queryPlanProbeArgs = plan.find((command) => command.id === "query-plan-probe")?.args.join(" ") ?? "";
  const productionSeedArgs = plan.find((command) => command.id === "query-plan-production-seed")?.args.join(" ") ?? "";

  assert.match(productionReviewArgs, /db:query-plans:production-review:strict -- --require-production-sized-queries 3/);
  assert.match(scaleEvidenceStatusArgs, /--require-completed-min-production-review-sized-queries 3/);
  assert.match(queryPlanProbeArgs, /--include-production-review --production-min-rows 10000 --require-production-sized-queries 3/);
  assert.match(productionSeedArgs, /--cleanup-after --rows 100000 --production-min-rows 100000 --require-production-sized-queries 3/);
});

test("scale gate forwards production seeding only with explicit isolated-database acknowledgement", () => {
  const unacknowledged = buildScaleGateCommandPlan(parseScaleGateArgs(["--yes"]));
  const acknowledged = buildScaleGateCommandPlan(parseScaleGateArgs(["--yes", "--isolated-database"]));
  const seedArgs = (plan) => plan.find((command) => command.id === "query-plan-production-seed")?.args.join(" ") ?? "";
  assert.doesNotMatch(seedArgs(unacknowledged), /--isolated-database/u);
  assert.match(seedArgs(acknowledged), /--yes --isolated-database --cleanup-after/u);
  assert.throws(
    () => assertScaleGateIsolation(parseScaleGateArgs(["--yes"])),
    /requires --isolated-database/u
  );
  assert.doesNotThrow(() => assertScaleGateIsolation(parseScaleGateArgs([
    "--yes",
    "--skip-query-plan-production-seed"
  ])));
});

test("buildScaleGateCommandPlan honors emergency skip flags", () => {
  const options = parseScaleGateArgs([
    "--skip-readiness",
    "--skip-scale-evidence-status",
    "--skip-query-plan-probe",
    "--skip-query-plan-production-seed",
    "--skip-archive-probe",
    "--skip-benchmark-soak"
  ]);
  const ids = buildScaleGateCommandPlan(options).map((command) => command.id);

  assert.equal(ids.includes("readiness"), false);
  assert.equal(ids.includes("scale-evidence-status"), false);
  assert.equal(ids.includes("query-plan-probe"), false);
  assert.equal(ids.includes("query-plan-production-seed"), false);
  assert.equal(ids.includes("archive-probe"), false);
  assert.equal(ids.includes("benchmark-soak"), false);
  assert.equal(ids.includes("query-plan-production-review"), true);
  assert.equal(ids.includes("storage"), true);
});

test("parseJsonOutput ignores npm preface lines", () => {
  const parsed = parseJsonOutput([
    "> foundry-platform-app@0.1.0 db:storage:status",
    "> node tools/database/check_foundry_platform_db_storage.mjs",
    "",
    "{\"status\":\"ok\",\"summary\":{\"status\":\"ok\"}}"
  ].join("\n"));

  assert.equal(parsed.status, "ok");
  assert.equal(parsed.summary.status, "ok");
});

test("summarizeScaleGateRun reports planned dry-run gates", () => {
  const commands = buildScaleGateCommandPlan(parseScaleGateArgs([]));
  const summary = summarizeScaleGateRun({ execute: false, commands, results: [] });

  assert.equal(summary.status, "planned");
  assert.equal(summary.plannedChecks, 15);
  assert.equal(summary.executedChecks, 0);
  assert.deepEqual(summary.findings, []);
});

test("summarizeScaleGateRun reports child command failures", () => {
  const summary = summarizeScaleGateRun({
    execute: true,
    commands: [{ id: "readiness" }, { id: "benchmark-soak" }],
    results: [
      { id: "readiness", exitCode: 0, status: "ready" },
      { id: "benchmark-soak", exitCode: 1, status: "critical" }
    ]
  });

  assert.equal(summary.status, "critical");
  assert.equal(summary.executedChecks, 2);
  assert.equal(summary.failedChecks, 1);
  assert.deepEqual(summary.findings.map((finding) => finding.code), ["gate_failed", "gate_status_not_ok"]);
  assert.deepEqual(summary.findings.map((finding) => finding.gateId), ["benchmark-soak", "benchmark-soak"]);
});

test("summarizeScaleGateRun rejects missing JSON evidence even when exit code is zero", () => {
  const summary = summarizeScaleGateRun({
    execute: true,
    commands: [{ id: "storage" }],
    results: [
      { id: "storage", exitCode: 0, status: "unknown" }
    ]
  });

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.findings.map((finding) => finding.code), ["gate_json_missing", "gate_status_not_ok"]);
});

test("summarizeScaleGateRun accepts maintenance with covered partition ranges", () => {
  const summary = summarizeScaleGateRun({
    execute: true,
    commands: [{ id: "maintenance" }],
    results: [
      {
        id: "maintenance",
        exitCode: 0,
        status: "ok",
        maintenance: {
          status: "ok",
          partitionStatus: "ready",
          partitionParentRebuildFamilies: 0,
          partitionChildPartitions: 0,
          partitionStatements: 0,
          partitionExecutedStatements: 0
        }
      }
    ]
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.maintenancePartitionStatus, "ready");
  assert.equal(summary.maintenancePartitionParentRebuildFamilies, 0);
  assert.equal(summary.maintenancePartitionChildPartitions, 0);
  assert.equal(summary.maintenancePartitionStatements, 0);
  assert.equal(summary.maintenancePartitionExecutedStatements, 0);
  assert.deepEqual(summary.findings, []);
});

test("summarizeScaleGateRun rejects maintenance with missing child partition ranges", () => {
  const summary = summarizeScaleGateRun({
    execute: true,
    commands: [{ id: "maintenance" }],
    results: [
      {
        id: "maintenance",
        exitCode: 0,
        status: "attention",
        maintenance: {
          status: "attention",
          partitionStatus: "needs_child_partitions",
          partitionParentRebuildFamilies: 0,
          partitionChildPartitions: 2,
          partitionStatements: 10,
          partitionExecutedStatements: 0
        }
      }
    ]
  });

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "gate_status_not_ok",
    "maintenance_partition_child_ranges_missing",
    "maintenance_partition_child_apply_incomplete"
  ]);
});

test("summarizeScaleGateRun rejects maintenance parent rebuild evidence", () => {
  const summary = summarizeScaleGateRun({
    execute: true,
    commands: [{ id: "maintenance" }],
    results: [
      {
        id: "maintenance",
        exitCode: 0,
        status: "ok",
        maintenance: {
          status: "ok",
          partitionStatus: "needs_parent_rebuild",
          partitionParentRebuildFamilies: 1,
          partitionChildPartitions: 0,
          partitionStatements: 0,
          partitionExecutedStatements: 0
        }
      }
    ]
  });

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "maintenance_partition_parent_rebuild"
  ]);
});

test("summarizeScaleGateRun accepts complete archive probe coverage evidence", () => {
  const expectedRows = 5;
  const summary = summarizeScaleGateRun({
    execute: true,
    commands: [{ id: "archive-probe" }],
    results: [
      {
        id: "archive-probe",
        exitCode: 0,
        status: "ok",
        archiveProbe: {
          status: "ok",
          familyIds: retentionArchiveProbeFamilyIds,
          fixtureFamilies: retentionArchiveProbeFamilyIds.length,
          expectedProbeRowsPerFamily: expectedRows,
          exportedProbeRows: retentionArchiveProbeFamilyIds.length * expectedRows,
          residualRows: 0,
          reasons: []
        }
      }
    ]
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.archiveProbeFamilies, retentionArchiveProbeFamilyIds.length);
  assert.equal(summary.archiveProbeExpectedRowsPerFamily, expectedRows);
  assert.equal(summary.archiveProbeExportedRows, retentionArchiveProbeFamilyIds.length * expectedRows);
  assert.equal(summary.archiveProbeResidualRows, 0);
  assert.equal(summary.archiveProbeReasonCount, 0);
  assert.deepEqual(summary.findings, []);
});

test("summarizeScaleGateRun summarizes completed scale evidence window quality", () => {
  const summary = summarizeScaleGateRun({
    execute: true,
    commands: [{ id: "scale-evidence-status" }],
    results: [
      {
        id: "scale-evidence-status",
        exitCode: 0,
        status: "ok",
        scaleEvidenceStatus: {
          status: "ok",
          requiredCompletedStatus: "ok",
          requiredCompletedProfile: "multi-hour",
          requiredCompletedActualEvidenceStatus: "ok",
          queryPlanOkSnapshots: 36,
          queryPlanAttentionSnapshots: 0,
          queryPlanCriticalSnapshots: 0,
          benchmarkOkSnapshots: 36,
          benchmarkAttentionSnapshots: 0,
          benchmarkCriticalSnapshots: 0,
          actualEvidenceFindingFields: []
        }
      }
    ]
  });

  assert.equal(summary.status, "ok");
  assert.equal(summary.scaleEvidenceRequiredCompletedProfile, "multi-hour");
  assert.equal(summary.scaleEvidenceActualContractStatus, "ok");
  assert.equal(summary.scaleEvidenceQueryPlanOkSnapshots, 36);
  assert.equal(summary.scaleEvidenceBenchmarkOkSnapshots, 36);
  assert.deepEqual(summary.findings, []);
});

test("summarizeScaleGateRun rejects unhealthy completed scale evidence windows", () => {
  const summary = summarizeScaleGateRun({
    execute: true,
    commands: [{ id: "scale-evidence-status" }],
    results: [
      {
        id: "scale-evidence-status",
        exitCode: 0,
        status: "attention",
        scaleEvidenceStatus: {
          status: "attention",
          requiredCompletedStatus: "ok",
          requiredCompletedProfile: "multi-hour",
          requiredCompletedActualEvidenceStatus: "attention",
          queryPlanOkSnapshots: 35,
          queryPlanAttentionSnapshots: 1,
          queryPlanCriticalSnapshots: 0,
          benchmarkOkSnapshots: 35,
          benchmarkAttentionSnapshots: 0,
          benchmarkCriticalSnapshots: 1,
          actualEvidenceFindingFields: [
            "summary.queryPlanAttentionSnapshots",
            "summary.benchmarkCriticalSnapshots"
          ]
        }
      }
    ]
  });

  assert.equal(summary.status, "critical");
  assert.equal(summary.scaleEvidenceActualContractStatus, "attention");
  assert.equal(summary.scaleEvidenceQueryPlanAttentionSnapshots, 1);
  assert.equal(summary.scaleEvidenceBenchmarkCriticalSnapshots, 1);
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "gate_status_not_ok",
    "scale_evidence_actual_contract_not_ok",
    "scale_evidence_child_window_quality"
  ]);
});

test("summarizeScaleGateRun rejects scale evidence status without actual contract", () => {
  const summary = summarizeScaleGateRun({
    execute: true,
    commands: [{ id: "scale-evidence-status" }],
    results: [
      {
        id: "scale-evidence-status",
        exitCode: 0,
        status: "ok",
        scaleEvidenceStatus: {
          status: "ok",
          requiredCompletedStatus: "ok",
          requiredCompletedProfile: "multi-hour",
          queryPlanOkSnapshots: 0,
          queryPlanAttentionSnapshots: 0,
          queryPlanCriticalSnapshots: 0,
          benchmarkOkSnapshots: 0,
          benchmarkAttentionSnapshots: 0,
          benchmarkCriticalSnapshots: 0,
          actualEvidenceFindingFields: []
        }
      }
    ]
  });

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "scale_evidence_actual_contract_missing"
  ]);
});

test("summarizeScaleGateRun rejects degraded archive probe coverage evidence", () => {
  const summary = summarizeScaleGateRun({
    execute: true,
    commands: [{ id: "archive-probe" }],
    results: [
      {
        id: "archive-probe",
        exitCode: 0,
        status: "ok",
        archiveProbe: {
          status: "ok",
          familyIds: retentionArchiveProbeFamilyIds.slice(0, -1),
          fixtureFamilies: retentionArchiveProbeFamilyIds.length - 1,
          expectedProbeRowsPerFamily: 5,
          exportedProbeRows: 1,
          residualRows: 2,
          reasons: ["exported_probe_rows_below_expected:execution-attempts"]
        }
      }
    ]
  });

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.findings.map((finding) => finding.code), [
    "archive_probe_family_coverage_mismatch",
    "archive_probe_fixture_family_count_mismatch",
    "archive_probe_rows_below_expected",
    "archive_probe_residual_rows",
    "archive_probe_reported_reasons"
  ]);
});
