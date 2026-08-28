// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { MapLayerState } from "../model/shared/mapTypes";
import { useSynchronizedMapLayers } from "./useSynchronizedMapLayers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
});

describe("useSynchronizedMapLayers", () => {
  it("updates the persistence ref in the same turn as a layer mutation", () => {
    const { result } = renderHook(() => useSynchronizedMapLayers());
    const layer = { id: "layer-one" } as MapLayerState;

    act(() => result.current.setLayers([layer]));

    expect(result.current.layersRef.current).toEqual([layer]);
    expect(result.current.layers).toEqual([layer]);
  });

  it("applies functional updates against the synchronized ref", () => {
    const { result } = renderHook(() => useSynchronizedMapLayers());
    const first = { id: "layer-one" } as MapLayerState;
    const second = { id: "layer-two" } as MapLayerState;

    act(() => {
      result.current.setLayers([first]);
      result.current.setLayers((current) => [...current, second]);
    });

    expect(result.current.layersRef.current).toEqual([first, second]);
    expect(result.current.layers).toEqual([first, second]);
  });
});

function renderHook<T>(render: () => T) {
  const host = document.createElement("div");
  document.body.append(host);
  const root: Root = createRoot(host);
  const result: { current?: T } = {};
  act(() => {
    root.render(<HookHarness render={render} result={result} />);
  });
  const hook = {
    get current() {
      if (result.current === undefined) throw new Error("Hook did not render.");
      return result.current;
    },
    unmount() {
      act(() => root.unmount());
      host.remove();
    }
  };
  mountedHooks.push(hook);
  return { result: hook };
}

function HookHarness<T>({
  render,
  result
}: {
  render: () => T;
  result: { current?: T };
}) {
  result.current = render();
  return null;
}
