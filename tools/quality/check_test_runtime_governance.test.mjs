import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { testRuntimeGovernanceErrors } from "./check_test_runtime_governance.mjs";

const validContract = {
  files: { "safe.test.ts": "test('safe', () => { process.env.KEY = 'value'; delete process.env.KEY; });" },
  rootPackage: { scripts: { "foundry:unit": "node tools/quality/run_test_shard.mjs --suite frontend --shard 1/1" } },
  apiPackage: { scripts: { test: "node tools/quality/run_test_shard.mjs --suite api --shard 1/1" } },
  workflow: "unit-tests:\nmax-parallel: 4\nshard: [1, 2, 3, 4]\n--max-workers 4",
  runner: "--test-shard= --test-concurrency= --shard= --maxWorkers="
};

describe("test runtime governance", () => {
  it("accepts sequential env mutation with process-isolated bounded shards", () => {
    assert.deepEqual(testRuntimeGovernanceErrors(validContract), []);
  });

  it("rejects env mutation in concurrent tests and disabled process isolation", () => {
    const errors = testRuntimeGovernanceErrors({
      ...validContract,
      files: {
        "unsafe.test.ts": "test.concurrent('unsafe', () => { process.env.KEY = 'value'; }); --test-isolation=none"
      }
    });
    assert.equal(errors.length, 2);
  });
});
