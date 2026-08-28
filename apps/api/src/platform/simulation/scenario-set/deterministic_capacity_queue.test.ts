import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { solveDeterministicCapacityQueue } from "./deterministic_capacity_queue.js";

describe("deterministic capacity queue", () => {
  it("propagates a berth outage through dependent port calls", () => {
    const result = solveDeterministicCapacityQueue({
      horizonMinutes: 360,
      resources: [{
        resourceId: "berth-a",
        capacity: 1,
        closures: [{ closureId: "outage", resourceId: "berth-a", startMinute: 30, endMinute: 100 }]
      }],
      nodes: [
        node("call-a", 0, 40, []),
        node("call-b", 45, 30, ["call-a"]),
        node("call-c", 80, 25, ["call-b"])
      ]
    });

    assert.deepEqual(result.nodes.map((row) => [row.nodeId, row.actualStartMinute, row.actualEndMinute]), [
      ["call-a", 100, 140],
      ["call-b", 140, 170],
      ["call-c", 170, 195]
    ]);
    assert.equal(result.affectedNodeCount, 3);
    assert.equal(result.maximumDelayMinutes, 100);
    assert.equal(result.p90DelayMinutes, 100);
    assert.equal(result.recoveryTimeMinutes, 90);
  });

  it("uses deterministic parallel lanes when capacity is greater than one", () => {
    const result = solveDeterministicCapacityQueue({
      horizonMinutes: 180,
      resources: [{ resourceId: "anchorage", capacity: 2, closures: [] }],
      nodes: [
        { ...node("call-b", 0, 30, []), resourceId: "anchorage" },
        { ...node("call-a", 0, 30, []), resourceId: "anchorage" },
        { ...node("call-c", 0, 30, []), resourceId: "anchorage" }
      ]
    });
    assert.deepEqual(result.nodes.map((row) => [row.nodeId, row.lane, row.actualStartMinute]), [
      ["call-a", 0, 0],
      ["call-b", 1, 0],
      ["call-c", 0, 30]
    ]);
  });

  it("fails closed on dependency cycles", () => {
    assert.throws(() => solveDeterministicCapacityQueue({
      horizonMinutes: 180,
      resources: [{ resourceId: "berth-a", capacity: 1, closures: [] }],
      nodes: [node("call-a", 0, 30, ["call-b"]), node("call-b", 0, 30, ["call-a"])]
    }), /dependency cycle: call-a, call-b/);
  });
});

function node(nodeId: string, plannedStartMinute: number, durationMinutes: number, predecessorNodeIds: readonly string[]) {
  return { nodeId, resourceId: "berth-a", plannedStartMinute, durationMinutes, priority: 0, predecessorNodeIds };
}
