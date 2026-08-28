import { describe, expect, it } from "vitest";
import {
  mapVertexRuntimeQueries,
  VERTEX_RUNTIME_QUERY_CONCURRENCY
} from "./vertexRuntimeQueryScheduler";

describe("vertex runtime query scheduler", () => {
  it("bounds overlapping batches globally and preserves result order", async () => {
    let active = 0;
    let peak = 0;
    const run = (offset: number) => mapVertexRuntimeQueries(
      Array.from({ length: VERTEX_RUNTIME_QUERY_CONCURRENCY * 2 + 1 }, (_, index) => offset + index),
      async (value) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        return value * 2;
      }
    );

    const [first, second] = await Promise.all([run(0), run(100)]);

    expect(peak).toBe(VERTEX_RUNTIME_QUERY_CONCURRENCY);
    expect(first).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16]);
    expect(second).toEqual([200, 202, 204, 206, 208, 210, 212, 214, 216]);
  });
});
