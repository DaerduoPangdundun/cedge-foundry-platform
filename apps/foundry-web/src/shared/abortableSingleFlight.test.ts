import { describe, expect, it, vi } from "vitest";
import { AbortableSingleFlight } from "./abortableSingleFlight";

describe("AbortableSingleFlight", () => {
  it("coalesces concurrent consumers and shares the result", async () => {
    const registry = new AbortableSingleFlight<number>();
    let release: ((value: number) => void) | undefined;
    const execute = vi.fn(() => new Promise<number>((resolve) => {
      release = resolve;
    }));

    const first = registry.run("same", execute);
    const second = registry.run("same", execute);
    await vi.waitFor(() => expect(execute).toHaveBeenCalledOnce());
    release?.(42);

    await expect(Promise.all([first, second])).resolves.toEqual([42, 42]);
  });

  it("keeps shared work alive while another consumer remains", async () => {
    const registry = new AbortableSingleFlight<number>();
    const firstController = new AbortController();
    const secondController = new AbortController();
    let sharedSignal: AbortSignal | undefined;
    let release: ((value: number) => void) | undefined;
    const execute = (signal: AbortSignal) => {
      sharedSignal = signal;
      return new Promise<number>((resolve) => {
        release = resolve;
      });
    };

    const first = registry.run("same", execute, firstController.signal);
    const second = registry.run("same", execute, secondController.signal);
    await vi.waitFor(() => expect(sharedSignal).toBeDefined());
    const rejected = expect(first).rejects.toMatchObject({ name: "AbortError" });
    firstController.abort();
    await rejected;

    expect(sharedSignal?.aborted).toBe(false);
    release?.(7);
    await expect(second).resolves.toBe(7);
  });

  it("aborts shared work after the last consumer leaves", async () => {
    vi.useFakeTimers();
    try {
      const registry = new AbortableSingleFlight<number>();
      const controller = new AbortController();
      let sharedSignal: AbortSignal | undefined;
      const execute = (signal: AbortSignal) => {
        sharedSignal = signal;
        return new Promise<number>(() => undefined);
      };

      const result = registry.run("same", execute, controller.signal);
      await Promise.resolve();
      const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
      controller.abort();
      await rejected;
      await vi.runAllTimersAsync();

      expect(sharedSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
