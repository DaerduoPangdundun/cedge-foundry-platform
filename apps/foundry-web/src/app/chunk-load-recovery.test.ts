import { describe, expect, it, vi } from "vitest";
import { installChunkLoadRecovery } from "./chunk-load-recovery";

function recoveryWindow(initialBuild?: string) {
  const values = new Map<string, string>();
  if (initialBuild) values.set("foundry.chunk-recovery.build.v1", initialBuild);
  let listener: EventListener | undefined;
  const reload = vi.fn();
  const target = {
    addEventListener: vi.fn((_type: string, nextListener: EventListenerOrEventListenerObject) => {
      listener = typeof nextListener === "function" ? nextListener : (event) => nextListener.handleEvent(event);
    }),
    location: { reload },
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => values.delete(key),
      setItem: (key: string, value: string) => values.set(key, value)
    }
  };
  return { listener: () => listener, reload, target, values };
}

describe("chunk load recovery", () => {
  it("reloads once when a stale entry requests a removed chunk", () => {
    const harness = recoveryWindow();
    installChunkLoadRecovery("entry-old", harness.target as never);
    const event = new Event("vite:preloadError", { cancelable: true });

    harness.listener()?.(event);

    expect(event.defaultPrevented).toBe(true);
    expect(harness.reload).toHaveBeenCalledOnce();
    expect(harness.values.get("foundry.chunk-recovery.build.v1")).toBe("entry-old");
  });

  it("does not loop when the same build fails again", () => {
    const harness = recoveryWindow("entry-current");
    installChunkLoadRecovery("entry-current", harness.target as never);
    const event = new Event("vite:preloadError", { cancelable: true });

    harness.listener()?.(event);

    expect(event.defaultPrevented).toBe(false);
    expect(harness.reload).not.toHaveBeenCalled();
  });

  it("clears an older build marker after a successful version change", () => {
    const harness = recoveryWindow("entry-old");
    installChunkLoadRecovery("entry-new", harness.target as never);

    expect(harness.values.has("foundry.chunk-recovery.build.v1")).toBe(false);
  });
});
