import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { verifiedProjectResourceFileBlobStream } from "./platform_projects_helpers.js";

describe("project resource file streaming", () => {
  it("forwards verified-size chunks under consumer backpressure instead of collecting the file", async () => {
    const first = Buffer.from("first-");
    const second = Buffer.from("second");
    const content = Buffer.concat([first, second]);
    let sourceReads = 0;
    let releaseSecond!: () => void;
    const secondAllowed = new Promise<void>((resolve) => { releaseSecond = resolve; });
    async function* source(): AsyncIterable<Buffer> {
      sourceReads += 1;
      yield first;
      await secondAllowed;
      sourceReads += 1;
      yield second;
    }
    const output = verifiedProjectResourceFileBlobStream(
      source(),
      content.byteLength,
      content.byteLength,
      createHash("sha256").update(content).digest("hex")
    )[Symbol.asyncIterator]();

    const firstResult = await output.next();
    assert.deepEqual(firstResult.value, first);
    assert.equal(sourceReads, 1);
    releaseSecond();
    const secondResult = await output.next();
    assert.deepEqual(secondResult.value, second);
    assert.equal(sourceReads, 2);
    assert.equal((await output.next()).done, true);
  });

  it("stops before forwarding bytes beyond the persisted manifest", async () => {
    async function* source(): AsyncIterable<Buffer> {
      yield Buffer.from("expected");
      yield Buffer.from("-trailing");
    }
    const output = verifiedProjectResourceFileBlobStream(
      source(),
      Buffer.byteLength("expected"),
      1024,
      createHash("sha256").update("expected").digest("hex")
    )[Symbol.asyncIterator]();

    assert.equal((await output.next()).value?.toString("utf8"), "expected");
    await assert.rejects(() => output.next(), /resource file integrity check failed/);
  });
});
