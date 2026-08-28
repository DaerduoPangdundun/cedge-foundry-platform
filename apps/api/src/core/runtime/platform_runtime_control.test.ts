import assert from "node:assert/strict";
import { createServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import {
  handlePlatformRuntimeControlRequest,
  isLoopbackAddress,
  PLATFORM_RUNTIME_CONTROL_HEADER,
  PLATFORM_RUNTIME_SHUTDOWN_PATH
} from "./platform_runtime_control.js";

describe("platform runtime control", () => {
  it("accepts only an authenticated loopback shutdown request", async () => {
    let shutdowns = 0;
    await withControlServer("a".repeat(48), () => { shutdowns += 1; }, async (port) => {
      assert.equal((await post(port)).status, 403);
      assert.equal((await post(port, "wrong-token-that-is-long-enough-1234567890")).status, 403);
      const accepted = await post(port, "a".repeat(48));
      assert.equal(accepted.status, 202);
      assert.equal(accepted.body.kind, "platform_runtime_shutdown_accepted");
    });
    assert.equal(shutdowns, 1);
  });

  it("does not expose the control endpoint when no valid token is configured", async () => {
    await withControlServer(undefined, () => undefined, async (port) => {
      assert.equal((await post(port, "a".repeat(48))).status, 404);
    });
  });

  it("recognizes only loopback address forms", () => {
    assert.equal(isLoopbackAddress("127.0.0.1"), true);
    assert.equal(isLoopbackAddress("::1"), true);
    assert.equal(isLoopbackAddress("::ffff:127.0.0.1"), true);
    assert.equal(isLoopbackAddress("192.168.1.5"), false);
    assert.equal(isLoopbackAddress(undefined), false);
  });
});

async function withControlServer(
  token: string | undefined,
  requestShutdown: () => void,
  run: (port: number) => Promise<void>
) {
  const server = createServer((request, response) => {
    void handlePlatformRuntimeControlRequest(
      request,
      response,
      new URL(request.url ?? "/", "http://127.0.0.1"),
      { token, requestShutdown, schedule: (task) => task() }
    );
  });
  try {
    await listen(server);
    await run((server.address() as AddressInfo).port);
  } finally {
    await close(server);
  }
}

function post(port: number, token?: string): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      hostname: "127.0.0.1",
      port,
      path: PLATFORM_RUNTIME_SHUTDOWN_PATH,
      method: "POST",
      headers: token ? { [PLATFORM_RUNTIME_CONTROL_HEADER]: token } : undefined
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve({ status: response.statusCode ?? 0, body: raw ? JSON.parse(raw) : {} });
      });
    });
    request.on("error", reject);
    request.end();
  });
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
