import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildTestShardCommand,
  buildApiTestShardCommands,
  parseTestMaxWorkers,
  parseTestShard
} from "./run_test_shard.mjs";

describe("bounded test shard runner", () => {
  it("accepts only valid one-indexed shards", () => {
    assert.equal(parseTestShard("2/4"), "2/4");
    for (const value of ["0/4", "5/4", "1/0", "1", "a/b"]) {
      assert.throws(() => parseTestShard(value));
    }
  });

  it("bounds worker concurrency", () => {
    assert.equal(parseTestMaxWorkers("4"), 4);
    for (const value of ["0", "17", "1.5", "many"]) {
      assert.throws(() => parseTestMaxWorkers(value));
    }
  });

  it("uses native Node and Vitest shard contracts", () => {
    const apiCommands = buildApiTestShardCommands("3/4", 6);
    const api = apiCommands[0];
    assert(api.args.includes("--test-shard=1/1"));
    assert(api.args.includes("--test-concurrency=6"));
    assert(api.args.some((argument) => argument.includes("platform_test_tenant_preload.ts")));
    assert.equal(api.env.FOUNDRY_TEST_TENANT_PRELOAD, "enabled");
    assert(apiCommands.some((command) => command.args.some((argument) => argument.includes("vitest.mjs"))));
    const frontend = buildTestShardCommand({ suite: "frontend", shard: "1/4", maxWorkers: 2 });
    assert(frontend.args.includes("--shard=1/4"));
    assert(frontend.args.includes("--maxWorkers=2"));
  });

  it("batches a full API shard below the Windows command-line ceiling", () => {
    const commands = buildApiTestShardCommands("1/1", 4);
    const nodeCommands = commands.filter((command) => command.args.some((argument) => argument === "--test"));
    assert(nodeCommands.length > 1);
    for (const command of commands) {
      assert(command.args.reduce((total, argument) => total + argument.length + 3, 0) <= 20_000);
    }
    const selectedFiles = nodeCommands.flatMap((command) => command.args.filter((argument) => argument.endsWith(".test.ts")));
    assert.equal(new Set(selectedFiles).size, selectedFiles.length);
  });
});
