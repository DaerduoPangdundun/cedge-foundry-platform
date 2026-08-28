import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import {
  PLATFORM_STORAGE_ROOT_ENV,
  platformStorageDir,
  platformStoragePath,
  platformStorageRoot
} from "./platform_storage.js";

describe("platform storage root", () => {
  it("uses the source-neutral appRoot .platform directory by default", () => {
    const original = process.env[PLATFORM_STORAGE_ROOT_ENV];
    try {
      delete process.env[PLATFORM_STORAGE_ROOT_ENV];

      assert.equal(platformStorageRoot("D:/foundry_platform"), join("D:/foundry_platform", ".platform"));
      assert.equal(
        platformStoragePath("D:/foundry_platform", "plugins", "registry.json"),
        join("D:/foundry_platform", ".platform", "plugins", "registry.json")
      );
    } finally {
      restoreEnv(original);
    }
  });

  it("can redirect runtime storage to an isolated local directory", () => {
    const original = process.env[PLATFORM_STORAGE_ROOT_ENV];
    try {
      process.env[PLATFORM_STORAGE_ROOT_ENV] = ".platform-smoke";

      assert.equal(platformStorageRoot("D:/foundry_platform"), resolve("D:/foundry_platform", ".platform-smoke"));
      assert.equal(
        platformStoragePath("D:/foundry_platform", "auth", "users.json"),
        resolve("D:/foundry_platform", ".platform-smoke", "auth", "users.json")
      );
    } finally {
      restoreEnv(original);
    }
  });

  it("rejects traversal-only runtime namespaces", () => {
    assert.throws(
      () => platformStorageDir("D:/foundry_platform", "blobs", { namespace: ".." }),
      /invalid platform storage namespace/
    );
    assert.throws(
      () => platformStorageDir("D:/foundry_platform", "blobs", { namespace: "." }),
      /invalid platform storage namespace/
    );
  });
});

function restoreEnv(value: string | undefined): void {
  if (value === undefined) {
    delete process.env[PLATFORM_STORAGE_ROOT_ENV];
  } else {
    process.env[PLATFORM_STORAGE_ROOT_ENV] = value;
  }
}
