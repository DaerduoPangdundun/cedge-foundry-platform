import assert from "node:assert/strict";
import test from "node:test";
import { requestFunctionEmbeddingBatch } from "./function_language_model_broker.js";

test("rejects an oversized embedding batch before dispatching provider requests", async () => {
  let requests = 0;
  await assert.rejects(
    () => requestFunctionEmbeddingBatch(
      Array.from({ length: 129 }, (_, index) => `input-${index}`),
      async () => {
        requests += 1;
        return [1];
      }
    ),
    /at most 128 strings/
  );
  assert.equal(requests, 0);
  await assert.rejects(
    () => requestFunctionEmbeddingBatch("x".repeat((32 * 1024) + 1), async () => {
      requests += 1;
      return [1];
    }),
    /exceeds 32768 UTF-8 bytes/
  );
  assert.equal(requests, 0);
  await assert.rejects(
    () => requestFunctionEmbeddingBatch(
      Array.from({ length: 17 }, () => "x".repeat(32 * 1024)),
      async () => {
        requests += 1;
        return [1];
      }
    ),
    /batch exceeds 524288 UTF-8 bytes/
  );
  assert.equal(requests, 0);
});

test("bounds embedding provider fanout and preserves input order", async () => {
  let active = 0;
  let maximumActive = 0;
  const vectors = await requestFunctionEmbeddingBatch(
    Array.from({ length: 24 }, (_, index) => `input-${index}`),
    async (_value, index) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, index % 3));
      active -= 1;
      return [index];
    }
  );

  assert.ok(maximumActive > 1);
  assert.ok(maximumActive <= 8);
  assert.deepEqual(vectors, Array.from({ length: 24 }, (_, index) => [index]));
});
