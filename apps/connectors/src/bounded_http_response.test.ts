import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  readBoundedConnectorResponseJson,
  readBoundedConnectorResponseText
} from "./bounded_http_response.js";

describe("bounded connector HTTP responses", () => {
  it("reads valid streamed JSON within the byte limit", async () => {
    const encoded = new TextEncoder().encode(JSON.stringify({ message: "规模化" }));
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoded.subarray(0, 5));
        controller.enqueue(encoded.subarray(5));
        controller.close();
      }
    }));

    assert.deepEqual(await readBoundedConnectorResponseJson(response, 128, "Test connector"), {
      message: "规模化"
    });
  });

  it("cancels a declared oversized response before reading it", async () => {
    let cancelled = false;
    const response = new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array([1]));
      },
      cancel() {
        cancelled = true;
      }
    }), { headers: { "content-length": "65" } });

    await assert.rejects(
      readBoundedConnectorResponseText(response, 64, "Test connector"),
      /exceeded 64 bytes/
    );
    assert.equal(cancelled, true);
  });

  it("cancels a streamed response as soon as actual bytes exceed the limit", async () => {
    let cancelled = false;
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(64));
        controller.enqueue(new Uint8Array([1]));
      },
      cancel() {
        cancelled = true;
      }
    }));

    await assert.rejects(
      readBoundedConnectorResponseText(response, 64, "Test connector"),
      /exceeded 64 bytes/
    );
    assert.equal(cancelled, true);
  });
});
