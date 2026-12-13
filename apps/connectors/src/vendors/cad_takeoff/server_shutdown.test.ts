import assert from "node:assert/strict";
import {once} from "node:events";
import {createServer, type ServerResponse} from "node:http";
import test from "node:test";
import {createCadRequestDrain} from "./server_shutdown.js";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => {resolve = done;});
  return {promise, resolve};
}

test("shutdown finishes an admitted response and its remaining native work before releasing resources", {timeout: 10000}, async t => {
  const drain = createCadRequestDrain();
  const admitted = deferred(), send = deferred(), finish = deferred(), events: string[] = [];
  const server = createServer((_request, response) => {
    void drain.run(response, async () => {
      admitted.resolve();
      await send.promise;
      response.end("complete");
      await finish.promise;
      events.push("finished");
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {send.resolve(); finish.resolve(); server.closeAllConnections(); if (server.listening) server.close();});
  const address = server.address();
  assert(address && typeof address === "object");
  const reply = fetch("http://127.0.0.1:" + address.port);
  await admitted.promise;
  const closing = drain.close(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    events.push("stopped");
  }), [async () => {events.push("released");}]);
  assert.equal(drain.close(async () => assert.fail("duplicate stop"), []), closing);
  await Promise.resolve();
  assert.equal(server.listening, false);
  send.resolve();
  const response = await reply;
  assert.equal(response.headers.get("connection"), "close");
  assert.equal(await response.text(), "complete");
  assert.deepEqual(events, ["stopped"]);
  finish.resolve();
  await closing;
  assert.deepEqual(events, ["stopped", "finished", "released"]);
});

test("late pipelined requests cannot start work and a failed cleanup does not skip the other owners", async () => {
  const drain = createCadRequestDrain(), events: string[] = [];
  const closing = drain.close(async () => {}, [
    async () => {throw new Error("failure");},
    async () => {events.push("released");}
  ]);
  const response = {writeHead(code: number) {events.push(String(code));}, end() {events.push("ended");}} as unknown as ServerResponse;
  await drain.run(response, async () => assert.fail("late handler started"));
  await assert.rejects(closing, /failure/);
  assert.deepEqual(events, ["503", "ended", "released"]);
});
