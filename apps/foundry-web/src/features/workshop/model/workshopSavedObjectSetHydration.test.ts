import type {
  PlatformObjectRecord,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import { describe, expect, it, vi } from "vitest";
import { hydrateWorkshopSavedObjectSets } from "./workshopSavedObjectSetHydration";

describe("Workshop Saved ObjectSet hydration", () => {
  it("keeps successful variables when another Saved ObjectSet fails", async () => {
    const results = await hydrateWorkshopSavedObjectSets({
      variables: [
        { id: "vessels", objectTypeId: "Vessel", savedObjectSetId: "set-vessels" },
        { id: "ports", objectTypeId: "Port", savedObjectSetId: "set-ports" }
      ],
      loadObjectSet: async (objectSetId) => {
        if (objectSetId === "set-ports") throw new Error("service unavailable");
        return response("set-vessels", "Vessel", [record("Vessel", "vessel-one")]);
      }
    });

    expect(results).toEqual([
      expect.objectContaining({
        state: "ready",
        variableId: "vessels",
        records: [expect.objectContaining({ objectId: "vessel-one" })]
      }),
      expect.objectContaining({
        state: "error",
        variableId: "ports",
        error: "service unavailable"
      })
    ]);
  });

  it("deduplicates identical sets and bounds request concurrency", async () => {
    let active = 0;
    let peak = 0;
    const releases: Array<() => void> = [];
    const loadObjectSet = vi.fn(async (objectSetId: string) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => releases.push(resolve));
      active -= 1;
      const type = objectSetId === "set-shared" ? "Vessel" : "Port";
      return response(objectSetId, type, []);
    });
    const pending = hydrateWorkshopSavedObjectSets({
      variables: [
        { id: "vessels-a", objectTypeId: "Vessel", savedObjectSetId: "set-shared" },
        { id: "vessels-b", objectTypeId: "Vessel", savedObjectSetId: "set-shared" },
        { id: "ports-a", objectTypeId: "Port", savedObjectSetId: "set-ports-a" },
        { id: "ports-b", objectTypeId: "Port", savedObjectSetId: "set-ports-b" }
      ],
      concurrency: 2,
      loadObjectSet
    });

    await vi.waitFor(() => expect(loadObjectSet).toHaveBeenCalledTimes(2));
    releases.splice(0).forEach((release) => release());
    await vi.waitFor(() => expect(loadObjectSet).toHaveBeenCalledTimes(3));
    releases.splice(0).forEach((release) => release());
    const results = await pending;

    expect(peak).toBe(2);
    expect(loadObjectSet.mock.calls.filter(([id]) => id === "set-shared")).toHaveLength(1);
    expect(results.map((result) => result.variableId)).toEqual([
      "vessels-a",
      "vessels-b",
      "ports-a",
      "ports-b"
    ]);
  });

  it("fails closed when the Saved ObjectSet or a record has the wrong type", async () => {
    const results = await hydrateWorkshopSavedObjectSets({
      variables: [
        { id: "set-type", objectTypeId: "Vessel", savedObjectSetId: "wrong-set" },
        { id: "record-type", objectTypeId: "Vessel", savedObjectSetId: "wrong-record" }
      ],
      loadObjectSet: async (objectSetId) => objectSetId === "wrong-set"
        ? response(objectSetId, "Port", [])
        : response(objectSetId, "Vessel", [record("Port", "port-one")])
    });

    expect(results).toEqual([
      expect.objectContaining({ state: "error", variableId: "set-type" }),
      expect.objectContaining({ state: "error", variableId: "record-type" })
    ]);
  });
});

function record(objectTypeId: string, objectId: string): PlatformObjectRecord {
  return { objectTypeId, objectId, properties: {} };
}

function response(
  objectSetId: string,
  objectTypeId: string,
  records: PlatformObjectRecord[]
): PlatformSavedObjectSetResponse {
  const savedAt = "2026-07-30T00:00:00.000Z";
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: savedAt,
    objectSet: {
      objectSetId,
      sourceObjectSetId: objectSetId,
      name: objectSetId,
      query: { objectTypeId },
      objectTypeId,
      total: records.length,
      objectIds: records.map((item) => item.objectId),
      membershipVersion: `membership-${objectSetId}`,
      savedAt,
      updatedAt: savedAt
    },
    records
  };
}
