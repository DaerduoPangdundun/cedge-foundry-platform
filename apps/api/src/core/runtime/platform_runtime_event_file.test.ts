import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  PLATFORM_RUNTIME_EVENT_FILE_MAX_READ_BYTES,
  PLATFORM_RUNTIME_EVENT_MAX_LINE_BYTES,
  readPlatformRuntimeEventLines,
  serializePlatformRuntimeEvent,
  serializePlatformRuntimeEventHistory
} from "./platform_runtime_event_file.js";

test("runtime event files recover only complete lines from a bounded tail", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-runtime-event-file-"));
  const path = join(root, "events.jsonl");
  try {
    const oversizedPrefix = "x".repeat(PLATFORM_RUNTIME_EVENT_FILE_MAX_READ_BYTES + 32);
    await writeFile(path, `${oversizedPrefix}\n{"eventId":"recent"}\n`);
    assert.deepEqual(await readPlatformRuntimeEventLines(path), ['{"eventId":"recent"}']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("runtime event serialization rejects oversized records", () => {
  assert.throws(
    () => serializePlatformRuntimeEvent({ value: "x".repeat(PLATFORM_RUNTIME_EVENT_MAX_LINE_BYTES) }),
    /event exceeds/
  );
});

test("runtime event compaction keeps the newest records within the read budget", () => {
  const events = Array.from({ length: 80 }, (_, index) => ({
    eventId: `event-${index}`,
    value: "x".repeat(64 * 1024)
  }));
  const compacted = serializePlatformRuntimeEventHistory(events, 1000);
  assert(Buffer.byteLength(compacted, "utf8") <= PLATFORM_RUNTIME_EVENT_FILE_MAX_READ_BYTES);
  assert.match(compacted, /"eventId":"event-79"/);
  assert.doesNotMatch(compacted, /"eventId":"event-0"/);
});
