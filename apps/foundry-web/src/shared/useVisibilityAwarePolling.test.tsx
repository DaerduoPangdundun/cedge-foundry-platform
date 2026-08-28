// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVisibilityAwarePolling } from "./useVisibilityAwarePolling";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

beforeEach(() => {
  vi.useFakeTimers();
  setVisibility("visible");
});

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useVisibilityAwarePolling", () => {
  it("never overlaps slow polls and waits a full interval after completion", async () => {
    let resolvePoll: (() => void) | undefined;
    const poll = vi.fn(() => new Promise<void>((resolve) => { resolvePoll = resolve; }));
    renderPolling({ poll });

    expect(poll).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(poll).toHaveBeenCalledOnce();

    await act(async () => resolvePoll?.());
    await act(async () => vi.advanceTimersByTimeAsync(999));
    expect(poll).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(poll).toHaveBeenCalledTimes(2);

  });

  it("aborts hidden work and resumes immediately when visible", async () => {
    let activeSignal: AbortSignal | undefined;
    const poll = vi.fn((signal: AbortSignal) => {
      activeSignal = signal;
      return new Promise<void>(() => undefined);
    });
    renderPolling({ poll });

    expect(activeSignal?.aborted).toBe(false);
    setVisibility("hidden");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(activeSignal?.aborted).toBe(true);

    setVisibility("visible");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(poll).toHaveBeenCalledTimes(2);
    expect(activeSignal?.aborted).toBe(false);
  });

  it("uses the latest callback without restarting the schedule", async () => {
    const firstPoll = vi.fn().mockResolvedValue(undefined);
    const secondPoll = vi.fn().mockResolvedValue(undefined);
    const { root } = renderPolling({ poll: firstPoll });

    await act(async () => root.render(<PollingHarness poll={secondPoll} />));
    await act(async () => vi.advanceTimersByTimeAsync(1_000));

    expect(firstPoll).toHaveBeenCalledOnce();
    expect(secondPoll).toHaveBeenCalledOnce();
  });

  it("can keep an intentional lease heartbeat active while hidden", () => {
    setVisibility("hidden");
    const poll = vi.fn().mockResolvedValue(undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    act(() => root.render(<PollingHarness pauseWhenHidden={false} poll={poll} />));

    expect(poll).toHaveBeenCalledOnce();
  });

  it("aborts the old request domain when its semantic key changes", async () => {
    const signals: AbortSignal[] = [];
    const poll = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<void>(() => undefined);
    });
    const { root } = renderPolling({ poll, requestKey: "scope-a" });

    await act(async () => root.render(<PollingHarness poll={poll} requestKey="scope-b" />));

    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });
});

function renderPolling({
  poll,
  requestKey
}: {
  poll: (signal: AbortSignal) => Promise<void>;
  requestKey?: unknown;
}) {
  const container = document.createElement("div");
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => root.render(<PollingHarness poll={poll} requestKey={requestKey} />));
  return { container, root };
}

function PollingHarness({
  pauseWhenHidden,
  poll,
  requestKey
}: {
  pauseWhenHidden?: boolean;
  poll: (signal: AbortSignal) => Promise<void>;
  requestKey?: unknown;
}) {
  useVisibilityAwarePolling({ enabled: true, intervalMs: 1_000, pauseWhenHidden, poll, requestKey });
  return null;
}

function setVisibility(value: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", { configurable: true, value });
}
