import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mutatePipelineBuildSchedules,
  pipelineBuildScheduleTargetsFromDeployment,
  pipelineBuildSchedulesFromUnknown
} from "./schedules.js";

const output = {
  id: "output-one",
  targetName: "Clean arrivals"
};

describe("pipeline build schedules", () => {
  it("creates, updates, and deletes a canonical time schedule", () => {
    const created = mutatePipelineBuildSchedules([], {
      operation: "create",
      targetOutputId: output.id,
      trigger: {
        kind: "time",
        cadence: "daily",
        interval: 1,
        hour: 6,
        minute: 30,
        timezone: "Asia/Shanghai"
      }
    }, {
      actor: "builder-one",
      outputs: [output],
      parentResourceIds: ["dataset-parent"],
      now: "2026-07-29T01:00:00.000Z",
      scheduleId: "schedule-one"
    });

    assert.equal(created[0]?.targetOutputName, "Clean arrivals");
    assert.equal(created[0]?.enabled, true);
    const updated = mutatePipelineBuildSchedules(created, {
      operation: "update",
      scheduleId: "schedule-one",
      expectedUpdatedAt: "2026-07-29T01:00:00.000Z",
      enabled: false,
      trigger: {
        kind: "parent_update",
        parentResourceId: "dataset-parent"
      }
    }, {
      actor: "builder-two",
      outputs: [output],
      parentResourceIds: ["dataset-parent"],
      now: "2026-07-29T02:00:00.000Z"
    });

    assert.deepEqual(updated[0]?.trigger, {
      kind: "parent_update",
      parentResourceId: "dataset-parent"
    });
    assert.equal(updated[0]?.enabled, false);
    assert.equal(updated[0]?.updatedBy, "builder-two");
    assert.deepEqual(mutatePipelineBuildSchedules(updated, {
      operation: "delete",
      scheduleId: "schedule-one",
      expectedUpdatedAt: "2026-07-29T02:00:00.000Z"
    }, {
      actor: "builder-two",
      outputs: [output],
      parentResourceIds: ["dataset-parent"]
    }), []);
  });

  it("rejects stale mutations and parents outside the live pipeline inputs", () => {
    assert.throws(() => mutatePipelineBuildSchedules([], {
      operation: "create",
      targetOutputId: output.id,
      trigger: {
        kind: "parent_update",
        parentResourceId: "not-an-input"
      }
    }, {
      actor: "builder-one",
      outputs: [output],
      parentResourceIds: ["dataset-parent"]
    }), /is not an input/);
  });

  it("rejects schedules for outputs without a successful deployment artifact", () => {
    assert.throws(() => mutatePipelineBuildSchedules([], {
      operation: "create",
      targetOutputId: output.id,
      trigger: {
        kind: "time",
        cadence: "daily",
        interval: 1,
        hour: 6,
        minute: 30,
        timezone: "Asia/Shanghai"
      }
    }, {
      actor: "builder-one",
      outputs: [],
      parentResourceIds: []
    }), /was not found/);
  });

  it("derives schedule targets only from successfully deployed output artifacts", () => {
    assert.deepEqual(pipelineBuildScheduleTargetsFromDeployment({
      status: "succeeded",
      artifacts: [{
        targetId: "graph-output",
        nodeKind: "output",
        datasetName: "Windchill Parts",
        materializedAt: "2026-07-30T00:00:00.000Z",
        rowCount: 85,
        columns: [],
        rows: [],
        provenance: {
          provider: "data_connection_preview",
          sourceIds: ["source-one"],
          syncIds: ["sync-one"],
          security: { markings: [] },
          diagnostics: []
        }
      }, {
        targetId: "checkpoint-one",
        nodeKind: "checkpoint",
        datasetName: "Intermediate checkpoint",
        materializedAt: "2026-07-30T00:00:00.000Z",
        rowCount: 1,
        columns: [],
        rows: [],
        provenance: {
          provider: "pipeline_checkpoint",
          sourceIds: [],
          syncIds: [],
          security: { markings: [] },
          diagnostics: []
        }
      }]
    }), [{
      id: "graph-output",
      targetName: "Windchill Parts"
    }]);
    assert.deepEqual(pipelineBuildScheduleTargetsFromDeployment({ status: "dirty" }), []);
  });

  it("drops malformed persisted records instead of fabricating schedule state", () => {
    assert.deepEqual(pipelineBuildSchedulesFromUnknown([
      { scheduleId: "incomplete" },
      null,
      "not-a-record"
    ]), []);
  });

  it("round-trips a valid pending run and rejects an incomplete reservation", () => {
    const base = {
      scheduleId: "schedule-pending",
      targetOutputId: output.id,
      targetOutputName: output.targetName,
      enabled: true,
      trigger: {
        kind: "time",
        cadence: "hourly",
        interval: 1,
        minute: 0,
        timezone: "UTC"
      },
      createdAt: "2026-07-31T01:00:00.000Z",
      createdBy: "builder",
      updatedAt: "2026-07-31T01:00:00.000Z",
      updatedBy: "builder"
    };
    const parsed = pipelineBuildSchedulesFromUnknown([{
      ...base,
      pendingRun: {
        runId: "run-1",
        executionId: "execution-1",
        triggerKind: "time",
        startedAt: "2026-07-31T02:00:00.000Z",
        scheduledFor: "2026-07-31T02:00:00.000Z"
      }
    }, {
      ...base,
      scheduleId: "schedule-malformed-pending",
      pendingRun: { runId: "missing-execution-id" }
    }]);

    assert.equal(parsed[0]?.pendingRun?.executionId, "execution-1");
    assert.equal(parsed[1]?.pendingRun, undefined);
  });
});
