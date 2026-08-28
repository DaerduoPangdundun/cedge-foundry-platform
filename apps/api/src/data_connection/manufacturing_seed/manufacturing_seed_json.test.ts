import assert from "node:assert/strict";
import { mkdtemp, open, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  MANUFACTURING_SEED_JSON_MAX_BYTES,
  readManufacturingSeedJson
} from "./manufacturing_seed_json.js";

describe("manufacturing seed JSON boundary", () => {
  it("keeps missing seeds optional and loads JSON object snapshots", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-manufacturing-seed-"));
    try {
      assert.equal(readManufacturingSeedJson(root, "missing.json"), undefined);
      await writeFile(join(root, "erp.json"), "\uFEFF{\"orders\":[]}", "utf8");
      assert.deepEqual(readManufacturingSeedJson(root, "erp.json")?.payload, { orders: [] });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("rejects invalid roots and unsafe filenames instead of returning empty data", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-manufacturing-seed-invalid-"));
    try {
      await writeFile(join(root, "erp.json"), "[]", "utf8");
      assert.throws(
        () => readManufacturingSeedJson(root, "erp.json"),
        /root must be a JSON object/
      );
      assert.throws(
        () => readManufacturingSeedJson(root, "../erp.json"),
        /filename is invalid/
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("rejects oversized seeds before allocating or parsing them", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-manufacturing-seed-large-"));
    try {
      const path = join(root, "erp.json");
      await writeFile(path, "{}");
      const handle = await open(path, "r+");
      try {
        await handle.truncate(MANUFACTURING_SEED_JSON_MAX_BYTES + 1);
      } finally {
        await handle.close();
      }
      assert.throws(
        () => readManufacturingSeedJson(root, "erp.json"),
        new RegExp(`between 1 and ${MANUFACTURING_SEED_JSON_MAX_BYTES} bytes`)
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("rejects seed files reached through symbolic links", async (context) => {
    const root = await mkdtemp(join(tmpdir(), "foundry-manufacturing-seed-link-"));
    const externalRoot = await mkdtemp(join(tmpdir(), "foundry-manufacturing-seed-link-target-"));
    try {
      const external = join(externalRoot, "erp.json");
      await writeFile(external, "{}");
      try {
        await symlink(external, join(root, "erp.json"), "file");
      } catch (error) {
        if ((error as { code?: string }).code === "EPERM") {
          context.skip("creating file symlinks requires an unavailable Windows privilege");
          return;
        }
        throw error;
      }
      assert.throws(
        () => readManufacturingSeedJson(root, "erp.json"),
        /must not be a symbolic link/
      );
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(externalRoot, { recursive: true, force: true });
    }
  });
});
