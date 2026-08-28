import assert from "node:assert/strict";
import test from "node:test";

import { buildPostgresPitrImage } from "./build_foundry_platform_postgres_pitr_image.mjs";

test("PITR image builder injects and verifies the current source contract", async () => {
  const calls = [];
  let injectedContract;
  const result = await buildPostgresPitrImage({}, {
    root: process.cwd(),
    runCommand: async (command, args) => {
      calls.push([command, ...args]);
      injectedContract = args.find((value) => String(value).startsWith("FOUNDRY_PITR_CONTRACT_SHA256="))?.split("=")[1];
      return { exitCode: 0, timedOut: false, overflow: false, stdout: "built", stderr: "" };
    },
    readImage: async () => ({
      ready: true,
      imageId: `sha256:${"a".repeat(64)}`,
      contractSha256: injectedContract
    })
  });
  assert.match(injectedContract, /^[a-f0-9]{64}$/u);
  assert.equal(result.contractSha256, injectedContract);
  assert.deepEqual(calls[0].slice(0, 3), ["docker", "build", "--file"]);
});

test("PITR image builder refuses a tag whose inspected content contract differs", async () => {
  await assert.rejects(() => buildPostgresPitrImage({}, {
    root: process.cwd(),
    runCommand: async () => ({ exitCode: 0, timedOut: false, overflow: false, stdout: "built", stderr: "" }),
    readImage: async () => ({ ready: false, contractSha256: "b".repeat(64) })
  }), /does not contain the current source contract identity/);
});
