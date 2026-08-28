import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertDataConnectionStreamArchiveRetentionApplyScope,
  parseDataConnectionStreamArchiveRetentionArgs
} from "./run_data_connection_stream_archive_retention.js";

describe("Data Connection Stream archive retention CLI", () => {
  it("defaults to bounded dry-run", () => {
    const options = parseDataConnectionStreamArchiveRetentionArgs([], {});
    assert.equal(options.execute, false);
    assert.equal(options.retentionDays, 395);
    assert.equal(options.limit, 100);
  });

  it("requires every destructive scope component explicitly", () => {
    const incomplete = parseDataConnectionStreamArchiveRetentionArgs(["--yes"], {
      PLATFORM_FOUNDRY_RUNTIME_ID: "runtime-one"
    });
    assert.throws(
      () => assertDataConnectionStreamArchiveRetentionApplyScope(incomplete),
      /requires explicit --organization-id, --space-id, --namespace, and --blob-namespace/
    );

    const complete = parseDataConnectionStreamArchiveRetentionArgs([
      "--yes",
      "--organization-id", "org-one",
      "--space-id", "space-one",
      "--namespace", "runtime-one",
      "--blob-namespace", "blob-one",
      "--retention-days", "500",
      "--limit", "20"
    ], {});
    assert.doesNotThrow(() => assertDataConnectionStreamArchiveRetentionApplyScope(complete));
    assert.equal(complete.retentionDays, 500);
    assert.equal(complete.limit, 20);
  });
});
