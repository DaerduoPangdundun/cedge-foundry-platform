import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, open, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type pg from "pg";
import {
  notepadCollaborationRoomName,
  type NotepadCollaborationRoomId
} from "#shared/notepad";
import {
  PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES,
  PlatformNotepadFileCollaborationStore,
  PlatformNotepadPostgresCollaborationStore
} from "./platform_notepad_collaboration_store.js";

const ROOM: NotepadCollaborationRoomId = {
  organizationId: "org",
  spaceId: "space",
  projectId: "project",
  documentId: "document"
};

describe("PlatformNotepadFileCollaborationStore", () => {
  it("round trips authoritative Yjs bytes without exposing room names as paths", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-notepad-store-"));
    try {
      const store = new PlatformNotepadFileCollaborationStore(root);
      assert.equal(await store.load(ROOM), null);

      const update = new Uint8Array([1, 7, 11, 42]);
      await store.store(ROOM, update);

      assert.deepEqual(await store.load(ROOM), update);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("rejects an incomplete room identity", async () => {
    const store = new PlatformNotepadFileCollaborationStore(join(tmpdir(), "foundry-notepad-empty"));
    await assert.rejects(
      () => store.load({ ...ROOM, documentId: "  " }),
      /room segment is required/
    );
  });

  it("rejects an oversized persisted snapshot before reading it into memory", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-notepad-oversized-"));
    try {
      const store = new PlatformNotepadFileCollaborationStore(root);
      await store.store(ROOM, new Uint8Array([1]));
      const digest = createHash("sha256")
        .update(notepadCollaborationRoomName(ROOM))
        .digest("hex");
      const handle = await open(join(root, digest.slice(0, 2), `${digest}.bin`), "r+");
      try {
        await handle.truncate(PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES + 1);
      } finally {
        await handle.close();
      }
      await assert.rejects(() => store.load(ROOM), /snapshot exceeds/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("rejects collaboration snapshots reached through symbolic links", async (context) => {
    const root = await mkdtemp(join(tmpdir(), "foundry-notepad-link-"));
    const externalRoot = await mkdtemp(join(tmpdir(), "foundry-notepad-link-external-"));
    try {
      const store = new PlatformNotepadFileCollaborationStore(root);
      await store.store(ROOM, new Uint8Array([1]));
      const digest = createHash("sha256")
        .update(notepadCollaborationRoomName(ROOM))
        .digest("hex");
      const target = join(root, digest.slice(0, 2), `${digest}.bin`);
      const external = join(externalRoot, "outside.bin");
      await writeFile(external, new Uint8Array([7]));
      await rm(target);
      try {
        await symlink(external, target, "file");
      } catch (error) {
        if ((error as { code?: string }).code === "EPERM") {
          context.skip("creating file symlinks requires an unavailable Windows privilege");
          return;
        }
        throw error;
      }

      await assert.rejects(() => store.load(ROOM), /must not be a symbolic link/);
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(externalRoot, { recursive: true, force: true });
    }
  });

  it("rejects a snapshot shard redirected through a directory junction", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-notepad-junction-"));
    const externalRoot = await mkdtemp(join(tmpdir(), "foundry-notepad-junction-external-"));
    try {
      const digest = createHash("sha256")
        .update(notepadCollaborationRoomName(ROOM))
        .digest("hex");
      await symlink(externalRoot, join(root, digest.slice(0, 2)), "junction");
      const store = new PlatformNotepadFileCollaborationStore(root);

      await assert.rejects(
        () => store.store(ROOM, new Uint8Array([1])),
        /snapshot shard must be a real directory/
      );
      assert.deepEqual(await readdir(externalRoot), []);
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(externalRoot, { recursive: true, force: true });
    }
  });
});

describe("PlatformNotepadPostgresCollaborationStore", () => {
  it("rejects an oversized stored state without returning its bytea to the process", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    let released = false;
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql: sql.trim(), params });
        if (/select case[\s\S]*octet_length\(yjs_state\)[\s\S]*for update/i.test(sql)) {
          return {
            rows: [{
              yjs_state: null,
              byte_length: PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES + 1
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => {
        released = true;
      }
    };
    const pool = {
      connect: async () => client
    } as unknown as pg.Pool;
    const store = new PlatformNotepadPostgresCollaborationStore({ pool });

    await assert.rejects(
      () => store.store(ROOM, new Uint8Array([1])),
      /snapshot exceeds/
    );

    const boundedRead = queries.find((query) => /for update/i.test(query.sql));
    assert.ok(boundedRead);
    assert.match(boundedRead.sql, /when octet_length\(yjs_state\) <= \$5 then yjs_state/i);
    assert.equal(boundedRead.params?.[4], PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES);
    assert.equal(queries.some((query) => query.sql === "rollback"), true);
    assert.equal(released, true);
  });
});
