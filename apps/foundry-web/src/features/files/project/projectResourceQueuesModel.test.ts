import { describe, expect, it } from "vitest";
import type { ResourceManagementSummaryResponse } from "../../../shared/types";
import { projectResourceQueueAssignments } from "./projectResourceQueuesModel";

function summary(queues: ResourceManagementSummaryResponse["resourceQueues"]["queues"]): ResourceManagementSummaryResponse {
  return {
    ok: true,
    kind: "resource_management_summary",
    generatedAt: "2026-07-30T00:00:00.000Z",
    inventory: {} as ResourceManagementSummaryResponse["inventory"],
    projectRecords: [],
    projects: [],
    resourceRows: [],
    usageAccounts: [],
    projectLabels: [],
    resourceTypes: [],
    aip: null,
    aipUsage: {} as ResourceManagementSummaryResponse["aipUsage"],
    usageCost: {} as ResourceManagementSummaryResponse["usageCost"],
    budgets: {} as ResourceManagementSummaryResponse["budgets"],
    anomalyDetection: {} as ResourceManagementSummaryResponse["anomalyDetection"],
    resourceQueues: { status: "connected", queues },
    signals: []
  };
}

const queue = {
  queueId: "cpu-default",
  name: "Default CPU",
  type: "vcpu" as const,
  limit: 20,
  used: 4,
  queued: 0,
  utilization: 0.2,
  projectIds: ["project-a"],
  defaultQueue: true,
  updatedAt: "2026-07-30T00:00:00.000Z"
};

describe("projectResourceQueueAssignments", () => {
  it("prefers explicit project assignments", () => {
    const result = projectResourceQueueAssignments(summary([
      queue,
      { ...queue, queueId: "gpu-a", type: "vgpu", defaultQueue: false, projectIds: ["project-a"] }
    ]), "project-a");

    expect(result.map((item) => [item.queue.queueId, item.assignment])).toEqual([
      ["cpu-default", "explicit"],
      ["gpu-a", "explicit"]
    ]);
  });

  it("falls back to the connected default queue when no explicit assignment exists", () => {
    expect(projectResourceQueueAssignments(summary([queue]), "project-b")).toEqual([
      { assignment: "default", queue }
    ]);
  });

  it("does not invent assignments without connected queue data", () => {
    const disconnected = summary([queue]);
    disconnected.resourceQueues.status = "missing";
    expect(projectResourceQueueAssignments(disconnected, "project-a")).toEqual([]);
    expect(projectResourceQueueAssignments(null, "project-a")).toEqual([]);
  });
});
