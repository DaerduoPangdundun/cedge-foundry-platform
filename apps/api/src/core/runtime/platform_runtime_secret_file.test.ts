import assert from "node:assert/strict";
import {
  closeSync,
  ftruncateSync,
  mkdtempSync,
  openSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  PLATFORM_RUNTIME_SECRET_FILE_MAX_BYTES,
  platformRuntimeSecretPath,
  readPlatformRuntimeSecretFile
} from "./platform_runtime_secret_file.js";

describe("platform runtime secret files", () => {
  it("reads a bounded secret from the confined runtime directory", () => {
    const appRoot = mkdtempSync(join(tmpdir(), "foundry-runtime-secret-"));
    try {
      const path = platformRuntimeSecretPath(appRoot, "test-secret");
      assert.equal(readPlatformRuntimeSecretFile(path), undefined);
      writeFileSync(path, "secret-value\n", { encoding: "utf8", mode: 0o600 });
      assert.equal(readPlatformRuntimeSecretFile(path), "secret-value");
    } finally {
      rmSync(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects an oversized secret before allocating its contents", () => {
    const appRoot = mkdtempSync(join(tmpdir(), "foundry-runtime-secret-large-"));
    try {
      const path = platformRuntimeSecretPath(appRoot, "test-secret");
      const descriptor = openSync(path, "w", 0o600);
      try {
        ftruncateSync(descriptor, PLATFORM_RUNTIME_SECRET_FILE_MAX_BYTES + 1);
      } finally {
        closeSync(descriptor);
      }
      assert.throws(
        () => readPlatformRuntimeSecretFile(path),
        new RegExp(`no larger than ${PLATFORM_RUNTIME_SECRET_FILE_MAX_BYTES} bytes`)
      );
    } finally {
      rmSync(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects a runtime secret reached through a symbolic link", (context) => {
    const appRoot = mkdtempSync(join(tmpdir(), "foundry-runtime-secret-link-"));
    const externalRoot = mkdtempSync(join(tmpdir(), "foundry-runtime-secret-link-target-"));
    try {
      const path = platformRuntimeSecretPath(appRoot, "test-secret");
      const external = join(externalRoot, "outside");
      writeFileSync(external, "secret-value\n");
      try {
        symlinkSync(external, path, "file");
      } catch (error) {
        if ((error as { code?: string }).code === "EPERM") {
          context.skip("creating file symlinks requires an unavailable Windows privilege");
          return;
        }
        throw error;
      }
      assert.throws(
        () => readPlatformRuntimeSecretFile(path),
        /must not be a symbolic link/
      );
    } finally {
      rmSync(appRoot, { recursive: true, force: true });
      rmSync(externalRoot, { recursive: true, force: true });
    }
  });

  it("rejects a .foundry directory redirected through a junction", () => {
    const appRoot = mkdtempSync(join(tmpdir(), "foundry-runtime-secret-junction-"));
    const externalRoot = mkdtempSync(join(tmpdir(), "foundry-runtime-secret-junction-target-"));
    try {
      symlinkSync(externalRoot, join(appRoot, ".foundry"), "junction");
      assert.throws(
        () => platformRuntimeSecretPath(appRoot, "test-secret"),
        /secret directory must be a real directory/
      );
      assert.deepEqual(readdirSync(externalRoot), []);
    } finally {
      rmSync(appRoot, { recursive: true, force: true });
      rmSync(externalRoot, { recursive: true, force: true });
    }
  });
});
