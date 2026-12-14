import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  readBoundedConnectorResponseJson,
  readBoundedConnectorResponseText,
  readBoundedConnectorResponseBytes,
  createBoundedConnectorResponseReader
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
  it("does not trust a small or absent Content-Length when the stream exceeds its budget", async () => {
    const cases: Record<string, string>[] = [{}, {"content-length": "1"}];
    for (const headers of cases) {
      let canceled = false;
      const response = new Response(new ReadableStream<Uint8Array>({start(controller) {controller.enqueue(new Uint8Array(65));}, cancel() {canceled = true;}}), {headers});
      await assert.rejects(readBoundedConnectorResponseBytes(response, 64, "Untrusted peer"), /exceeded 64 bytes/u);
      assert.equal(canceled, true); assert.equal(response.body!.locked, false);
    }
  });
  it("aborts a pending stream read, cancels its underlying source and releases the reader", async () => {
    let canceled = false, reading!: () => void;
    const entered = new Promise<void>(done => {reading = done;});
    const response = new Response(new ReadableStream<Uint8Array>({pull() {reading();}, cancel() {canceled = true;}}));
    const controller = new AbortController(), result = readBoundedConnectorResponseJson(response, 64, "Pending peer", {signal: controller.signal});
    const rejected = assert.rejects(result); await entered; controller.abort(); await rejected;
    assert.equal(canceled, true); assert.equal(response.body!.locked, false);
  });
  it("the same closure-free factory embedded in the browser reads valid PNG bytes and checks current authority after each chunk", async () => {
    const browserReader = new Function(`return (${createBoundedConnectorResponseReader.toString()})();`)() as ReturnType<typeof createBoundedConnectorResponseReader>;
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]); let validations = 0;
    const response = new Response(new ReadableStream<Uint8Array>({start(controller) {controller.enqueue(png.slice(0, 3)); controller.enqueue(png.slice(3)); controller.close();}}));
    assert.deepEqual(await browserReader.bytes(response, png.length, "PNG", {validate() {validations++;}}), png);
    assert.ok(validations >= 5);
    let canceled = false;
    const denied = new Response(new ReadableStream<Uint8Array>({start(controller) {controller.enqueue(png);}, cancel() {canceled = true;}}));
    let checks = 0;
    await assert.rejects(browserReader.bytes(denied, 64, "PNG", {validate() {if (++checks === 3) throw new Error("authority revoked");}}), /authority revoked/u);
    assert.equal(canceled, true);
  });
});
