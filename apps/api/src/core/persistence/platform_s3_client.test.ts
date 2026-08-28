import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { describe, it } from "node:test";
import { HeadBucketCommand } from "@aws-sdk/client-s3";
import {
  createBoundedPlatformS3Client,
  PLATFORM_S3_CONNECTION_TIMEOUT_MS,
  PLATFORM_S3_MAX_ATTEMPTS,
  PLATFORM_S3_MAX_SOCKETS,
  PLATFORM_S3_REQUEST_TIMEOUT_MS,
  PLATFORM_S3_SOCKET_TIMEOUT_MS,
  resolvePlatformS3TransportPolicy
} from "./platform_s3_client.js";

describe("bounded platform S3 client", () => {
  it("uses finite transport, retry, and socket defaults", () => {
    assert.deepEqual(resolvePlatformS3TransportPolicy(), {
      connectionTimeoutMs: PLATFORM_S3_CONNECTION_TIMEOUT_MS,
      requestTimeoutMs: PLATFORM_S3_REQUEST_TIMEOUT_MS,
      socketTimeoutMs: PLATFORM_S3_SOCKET_TIMEOUT_MS,
      maxAttempts: PLATFORM_S3_MAX_ATTEMPTS,
      maxSockets: PLATFORM_S3_MAX_SOCKETS
    });
  });

  it("rejects unbounded or internally inconsistent policies", () => {
    assert.throws(() => resolvePlatformS3TransportPolicy({ connectionTimeoutMs: 0 }), /connection timeout/u);
    assert.throws(() => resolvePlatformS3TransportPolicy({ maxAttempts: 6 }), /max attempts/u);
    assert.throws(() => resolvePlatformS3TransportPolicy({ maxSockets: 257 }), /max sockets/u);
    assert.throws(
      () => resolvePlatformS3TransportPolicy({ requestTimeoutMs: 1_000, socketTimeoutMs: 2_000 }),
      /request timeout must be greater/u
    );
  });

  it("terminates a half-open request within the configured request and retry budget", async () => {
    const sockets = new Set<import("node:net").Socket>();
    const server = createServer(() => {
      // Intentionally never produce response headers or a body.
    });
    server.on("connection", (socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const client = createBoundedPlatformS3Client({
      endpoint: `http://127.0.0.1:${address.port}`,
      forcePathStyle: true,
      region: "us-east-1",
      credentials: { accessKeyId: "test", secretAccessKey: "test" },
      connectionTimeoutMs: 100,
      requestTimeoutMs: 300,
      socketTimeoutMs: 250,
      maxAttempts: 2,
      maxSockets: 1
    });
    const startedAt = performance.now();
    let elapsedMs = 0;
    try {
      await assert.rejects(
        client.send(new HeadBucketCommand({ Bucket: "bounded-timeout-test" })),
        /timeout|timed out/u
      );
      elapsedMs = performance.now() - startedAt;
    } finally {
      client.destroy();
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
    assert.ok(elapsedMs >= 250, `request ended before the configured timeout: ${elapsedMs}ms`);
    assert.ok(elapsedMs < 2_500, `half-open request exceeded its bounded retry budget: ${elapsedMs}ms`);
  });
});
