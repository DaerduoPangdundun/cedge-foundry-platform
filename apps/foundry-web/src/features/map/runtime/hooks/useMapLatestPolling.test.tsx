// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMapLatestPolling } from "./useMapLatestPolling";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("useMapLatestPolling", () => {
  it("refreshes immediately, waits for the configured interval, and stops when disabled", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    await act(async () => root.render(
      <PollingHarness enabled intervalSeconds={20} refresh={refresh} />
    ));
    expect(refresh).toHaveBeenCalledOnce();

    await act(async () => vi.advanceTimersByTimeAsync(19_999));
    expect(refresh).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(refresh).toHaveBeenCalledTimes(2);

    await act(async () => root.render(
      <PollingHarness enabled={false} intervalSeconds={20} refresh={refresh} />
    ));
    await act(async () => vi.advanceTimersByTimeAsync(20_000));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("aborts an in-flight refresh when latest mode ends", async () => {
    let activeSignal: AbortSignal | undefined;
    const refresh = vi.fn((signal: AbortSignal) => {
      activeSignal = signal;
      return new Promise<void>(() => undefined);
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    await act(async () => root.render(
      <PollingHarness enabled intervalSeconds={20} refresh={refresh} />
    ));
    expect(activeSignal?.aborted).toBe(false);

    await act(async () => root.render(
      <PollingHarness enabled={false} intervalSeconds={20} refresh={refresh} />
    ));
    expect(activeSignal?.aborted).toBe(true);
  });
});

function PollingHarness({
  enabled,
  intervalSeconds,
  refresh
}: {
  enabled: boolean;
  intervalSeconds: number;
  refresh: (signal: AbortSignal) => Promise<void>;
}) {
  useMapLatestPolling({ enabled, intervalSeconds, refresh });
  return null;
}
