// @vitest-environment happy-dom

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../../shared/api";
import type { MapSelection } from "../../model/shared/mapTypes";
import { loadMapObjectRecord } from "../services/mapObjectRecordService";
import { useMapSelectionHydration } from "./useMapSelectionHydration";

vi.mock("../services/mapObjectRecordService", () => ({
  loadMapObjectRecord: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(loadMapObjectRecord).mockReset();
});

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("useMapSelectionHydration", () => {
  it("hydrates a selected tile object through the scoped object service", async () => {
    vi.mocked(loadMapObjectRecord).mockResolvedValue({
      ok: true,
      kind: "object_record",
      generatedAt: "2026-07-28T00:00:00.000Z",
      record: {
        objectTypeId: "Vessel",
        objectId: "vessel-one",
        displayName: "Vessel One",
        properties: {}
      }
    });
    const { state } = await renderHarness();

    await act(async () => Promise.resolve());
    expect(state.current.selections[0]?.record?.objectId).toBe("vessel-one");
    expect(state.current.error).toBeNull();
    expect(loadMapObjectRecord).toHaveBeenCalledWith(
      "Vessel",
      "vessel-one",
      { projectId: "project-one" },
      expect.any(AbortSignal)
    );
  });

  it("retries transient failures twice and then exposes the error", async () => {
    vi.mocked(loadMapObjectRecord).mockRejectedValue(new Error("object service unavailable"));
    const { state } = await renderHarness();

    await act(async () => Promise.resolve());
    await act(async () => vi.advanceTimersByTimeAsync(400));
    await act(async () => vi.advanceTimersByTimeAsync(800));
    await act(async () => Promise.resolve());

    expect(loadMapObjectRecord).toHaveBeenCalledTimes(3);
    expect(state.current.loading).toBe(false);
    expect(state.current.error).toBe("object service unavailable");
  });

  it("removes a stale tile selection without promoting a 404 to the map", async () => {
    vi.mocked(loadMapObjectRecord).mockRejectedValue(
      new ApiError("object not found", 404, { error: "object not found" })
    );
    const { state } = await renderHarness();

    await act(async () => Promise.resolve());

    expect(loadMapObjectRecord).toHaveBeenCalledTimes(1);
    expect(state.current.selections).toEqual([]);
    expect(state.current.loading).toBe(false);
    expect(state.current.error).toBeNull();
  });
});

async function renderHarness() {
  const state: {
    current: {
      selections: MapSelection[];
      error: string | null;
      loading: boolean;
    };
  } = {
    current: {
      selections: [selection()],
      error: null,
      loading: false
    }
  };
  const container = document.createElement("div");
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  await act(async () => root.render(<Harness state={state} />));
  return { state };
}

function Harness({
  state
}: {
  state: {
    current: {
      selections: MapSelection[];
      error: string | null;
      loading: boolean;
    };
  };
}) {
  const [selections, setSelections] = useState<MapSelection[]>([selection()]);
  const hydration = useMapSelectionHydration({
    scope: { projectId: "project-one" },
    selections,
    setSelections
  });
  state.current = { selections, ...hydration };
  return null;
}

function selection(): MapSelection {
  return {
    objectTypeId: "Vessel",
    objectId: "vessel-one",
    displayName: "vessel-one",
    bindingId: "position",
    renderSource: "tile",
    point: {
      id: "tile:vessel-one",
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      displayName: "vessel-one",
      bindingId: "position",
      longitude: 103.8,
      latitude: 1.3
    }
  };
}
