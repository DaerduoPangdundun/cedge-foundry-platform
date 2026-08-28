import { describe, expect, it } from "vitest";
import type { MachineryRuntimeProcessOutputResponse } from "#shared/machinery";
import type { WorkshopRuntimeObjectSet } from "../workshopTypes";
import { mergeMachineryRuntimeObjectSetPage } from "./workshopRuntimeObjectSetPagination";

describe("Workshop dynamic ObjectSet pagination", () => {
  it("merges a cursor page without duplicates and advances the canonical cursor", () => {
    const existing: WorkshopRuntimeObjectSet = {
      objectTypeId: "PortCall",
      records: [{
        id: "PC-1",
        objectTypeId: "PortCall",
        title: "PC-1",
        properties: {},
        createdAt: "2026-08-13T00:00:00.000Z",
      }],
      total: 3,
      totalMode: "exact",
      hasMore: true,
      nextCursor: "cursor-2",
      source: {
        kind: "machinery_process_output",
        projectId: "project-singapore",
        machineryResourceId: "machinery-singapore",
        query: {
          rootInputs: [{ processObjectId: "port-call", objectSetId: "port-calls" }],
          processObjectId: "port-call",
        },
      },
    };
    const output = {
      ok: true,
      kind: "machinery_runtime_process_output",
      generatedAt: "2026-08-13T00:01:00.000Z",
      projectId: "project-singapore",
      machineryResourceId: "machinery-singapore",
      definitionRevision: 1,
      processObjectId: "port-call",
      outputPortId: "process:port-call",
      objectTypeId: "PortCall",
      query: existing.source.kind === "machinery_process_output" ? existing.source.query : neverValue(),
      total: 3,
      totalMode: "exact",
      items: [
        { objectTypeId: "PortCall", objectId: "PC-1", properties: {} },
        { objectTypeId: "PortCall", objectId: "PC-2", properties: {} },
      ],
      page: { limit: 2, nextCursor: null },
    } satisfies MachineryRuntimeProcessOutputResponse;

    const merged = mergeMachineryRuntimeObjectSetPage(existing, output, "cursor-2");
    expect(merged.records.map((record) => record.id)).toEqual(["PC-1", "PC-2"]);
    expect(merged.hasMore).toBe(false);
    expect(merged.nextCursor).toBeUndefined();
    expect(merged.total).toBe(3);
  });

  it("ignores a stale cursor response", () => {
    const existing = {
      objectTypeId: "PortCall",
      records: [],
      total: 1,
      totalMode: "exact",
      hasMore: true,
      nextCursor: "current",
      source: { kind: "widget_materialized" },
    } satisfies WorkshopRuntimeObjectSet;
    expect(mergeMachineryRuntimeObjectSetPage(
      existing,
      {} as MachineryRuntimeProcessOutputResponse,
      "stale",
    )).toBe(existing);
  });
});

function neverValue(): never {
  throw new Error("unreachable");
}
