import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { objectExplorerEmptyFilterGroup } from "../domain/objectExplorerFilterModel";
import {
  readObjectExplorerExplorationSession,
  writeObjectExplorerExplorationSession
} from "./objectExplorerExplorationSession";

describe("Object Explorer exploration session", () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal("window", { sessionStorage: storage });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("restores a scoped nested exploration after a component remount", () => {
    const filterRoot = {
      ...objectExplorerEmptyFilterGroup(),
      children: [{
        id: "nested",
        kind: "group" as const,
        operator: "or" as const,
        children: [{
          id: "term",
          kind: "property" as const,
          label: "Vessel name",
          propertyId: "vesselName",
          propertyType: "string",
          operator: "equals" as const,
          value: "BATAMINDO V"
        }]
      }]
    };
    writeObjectExplorerExplorationSession({
      projectId: "maritime",
      selectedObjectTypeId: "PortCall",
      recordQuery: "batamindo",
      filterRoot,
      perspective: "explore",
      chartPropertyIds: ["vesselName"]
    });

    expect(readObjectExplorerExplorationSession("maritime")).toEqual({
      projectId: "maritime",
      selectedObjectTypeId: "PortCall",
      recordQuery: "batamindo",
      filterRoot,
      perspective: "explore",
      chartPropertyIds: ["vesselName"]
    });
    expect(readObjectExplorerExplorationSession("another-project").selectedObjectTypeId).toBeNull();
  });

  it("fails closed on malformed saved trees", () => {
    storage.setItem("foundry.object-explorer.exploration.v1:global", JSON.stringify({
      selectedObjectTypeId: "PortCall",
      recordQuery: "",
      perspective: "explore",
      chartPropertyIds: [],
      filterRoot: { kind: "group", id: "root", operator: "and", children: [{ kind: "unknown" }] }
    }));
    expect(readObjectExplorerExplorationSession()).toMatchObject({
      selectedObjectTypeId: null,
      recordQuery: "",
      filterRoot: { kind: "group", children: [] }
    });
  });
});

class MemoryStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}
