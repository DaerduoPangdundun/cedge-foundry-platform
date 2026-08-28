import { createVertexGraphDocument } from "#shared/vertex";
import { describe, expect, it } from "vitest";
import type { RegistryObjectType } from "../../../shared/types";
import { vertexRecordMatchesTimeFilter, vertexTimelineEntries, vertexTimelinePosition, vertexTimelineTracks } from "./vertexTimelineModel";

describe("Vertex event timeline model", () => {
  it("projects only Ontology-configured event objects into ordered timeline entries", () => {
    const graph = createVertexGraphDocument("graph").graph;
    graph.layers = [{ id: "events", name: "Events", objectTypeId: "DelayEvent", savedObjectSetId: "set", display: "node", colorMode: "object-type", color: "#2d72d2", badgePropertyIds: [] }];
    const types = [{
      id: "DelayEvent",
      event: { startTimePropertyId: "start", endTimePropertyId: "end", intentPropertyId: "severity" }
    }] as unknown as RegistryObjectType[];
    const entries = vertexTimelineEntries(graph, new Map([["events", [
      { objectTypeId: "DelayEvent", objectId: "later", displayName: "Later", properties: { start: "2026-08-13T02:00:00Z", severity: "warning" } },
      { objectTypeId: "DelayEvent", objectId: "earlier", displayName: "Earlier", properties: { start: "2026-08-13T01:00:00Z", end: "2026-08-13T01:30:00Z" } },
      { objectTypeId: "DelayEvent", objectId: "invalid", properties: { start: "not-a-date" } }
    ]]]), types);
    expect(entries.map((entry) => entry.objectId)).toEqual(["earlier", "later"]);
    expect(entries[1]?.intent).toBe("warning");
  });

  it("clamps event and cursor positions to the visible window", () => {
    const from = "2026-08-13T00:00:00Z";
    const to = "2026-08-13T02:00:00Z";
    expect(vertexTimelinePosition("2026-08-12T23:00:00Z", from, to)).toBe(0);
    expect(vertexTimelinePosition("2026-08-13T01:00:00Z", from, to)).toBe(50);
    expect(vertexTimelinePosition("2026-08-13T03:00:00Z", from, to)).toBe(100);
  });

  it("builds per-object-type tracks and matches overlapping event windows", () => {
    const types = [{ id: "DelayEvent", label: "Delays", event: { startTimePropertyId: "start", endTimePropertyId: "end" } }] as unknown as RegistryObjectType[];
    const record = { objectTypeId: "DelayEvent", objectId: "delay", properties: { start: "2026-08-13T01:00:00Z", end: "2026-08-13T03:00:00Z" } };
    const track = vertexTimelineTracks([{ id: "e", layerId: "l", objectTypeId: "DelayEvent", objectId: "delay", label: "Delay", start: "2026-08-13T01:00:00Z", end: "2026-08-13T03:00:00Z" }], types);
    expect(track[0]?.entries).toHaveLength(1);
    expect(vertexRecordMatchesTimeFilter(record, types, "2026-08-13T02:00:00Z", "2026-08-13T04:00:00Z")).toBe(true);
    expect(vertexRecordMatchesTimeFilter(record, types, "2026-08-13T04:00:00Z", "2026-08-13T05:00:00Z")).toBe(false);
  });
});
