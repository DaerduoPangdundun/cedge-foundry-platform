import assert from "node:assert/strict";
import { test } from "node:test";

import { parseStorageStatusCliArgs } from "./check_foundry_platform_db_storage_cli.mjs";

test("storage status CLI remains read-only by default and bounds invalid limits", () => {
  assert.deepEqual(parseStorageStatusCliArgs([]), {
    help: false,
    strict: false,
    requireHostDisk: false,
    skipHostStorage: false,
    candidateLimit: 25
  });
  assert.deepEqual(parseStorageStatusCliArgs(["--strict", "--require-host-disk", "--skip-host-storage", "--limit", "50"]), {
    help: false,
    strict: true,
    requireHostDisk: true,
    skipHostStorage: true,
    candidateLimit: 50
  });
  assert.equal(parseStorageStatusCliArgs(["--limit", "0"]).candidateLimit, 25);
});
