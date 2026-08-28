import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import {
  LONG_TURN_EMBEDDING_MAX_RESPONSE_BYTES,
  postLongTurnEmbedding
} from "./memory_core.js";

describe("long-turn embedding HTTP client", () => {
  it("aborts embedding responses that exceed the configured memory bound", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(Buffer.alloc(LONG_TURN_EMBEDDING_MAX_RESPONSE_BYTES + 1, 97));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;

    try {
      await assert.rejects(
        () => postLongTurnEmbedding(
          `http://127.0.0.1:${address.port}/v1/embeddings`,
          { input: "bounded" },
          new AbortController().signal
        ),
        new RegExp(`embedding response exceeded ${LONG_TURN_EMBEDDING_MAX_RESPONSE_BYTES} bytes`)
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("rejects embedding responses that close before the declared body completes", { timeout: 2_000 }, async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "application/json", "Content-Length": "100" });
      response.write('{"data":[');
      setTimeout(() => response.socket?.destroy(), 10);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;

    try {
      await assert.rejects(
        () => postLongTurnEmbedding(
          `http://127.0.0.1:${address.port}/v1/embeddings`,
          { input: "truncated" },
          new AbortController().signal
        ),
        /embedding response (was aborted|closed before completion)/
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
