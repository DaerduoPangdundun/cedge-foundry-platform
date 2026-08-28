import { describe, expect, it, vi } from "vitest";
import { cachedMachineryRuntimeRequest } from "./machinery_runtime_request_cache.js";

describe("Machinery runtime request cache", () => {
  it("coalesces in-flight work and reuses the short completed result", async () => {
    const owner = {};
    let release!: (value: number) => void;
    const task = vi.fn(() => new Promise<number>((resolve) => {
      release = resolve;
    }));

    const first = cachedMachineryRuntimeRequest(owner, "analysis", 10_000, task);
    const duplicate = cachedMachineryRuntimeRequest(owner, "analysis", 10_000, task);
    expect(duplicate).toBe(first);
    expect(task).toHaveBeenCalledTimes(1);

    release(42);
    await expect(first).resolves.toBe(42);
    await expect(cachedMachineryRuntimeRequest(owner, "analysis", 10_000, task)).resolves.toBe(42);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("removes failed work so the next request can retry", async () => {
    const owner = {};
    const task = vi.fn()
      .mockRejectedValueOnce(new Error("temporary failure"))
      .mockResolvedValueOnce(7);

    await expect(cachedMachineryRuntimeRequest(owner, "analysis", 10_000, task))
      .rejects.toThrow("temporary failure");
    await expect(cachedMachineryRuntimeRequest(owner, "analysis", 10_000, task))
      .resolves.toBe(7);
    expect(task).toHaveBeenCalledTimes(2);
  });
});
