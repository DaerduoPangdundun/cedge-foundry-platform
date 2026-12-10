import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import pg from "pg";
import * as Y from "yjs";
import {
  NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  notepadCollaborationRoomName,
  type NotepadCollaborationRoomId
} from "#shared/notepad";
import { advisoryLockKey } from "../../../core/persistence/postgres/platform_persistence_postgres_schema_model.js";
import { withPostgresTenantClient } from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";

export const PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES = 32 * 1024 * 1024;

export interface PlatformNotepadCollaborationStore {
  readonly backend?: "file" | "postgres";
  load(room: NotepadCollaborationRoomId): Promise<Uint8Array | null>;
  initialize?(room: NotepadCollaborationRoomId, seed: Uint8Array): Promise<Uint8Array>;
  store(room: NotepadCollaborationRoomId, update: Uint8Array): Promise<void>;
}

/**
 * Durable single-node storage for local development and intentionally
 * file-backed deployments. Room identity is hashed before it becomes a path.
 */
export class PlatformNotepadFileCollaborationStore implements PlatformNotepadCollaborationStore {
  readonly backend = "file" as const;
  private readonly root: string;
  private readonly roomStoreTails = new Map<string, Promise<void>>();

  constructor(root: string) {
    this.root = resolve(root);
  }

  async load(room: NotepadCollaborationRoomId): Promise<Uint8Array | null> {
    try {
      const target = await this.confinedPathFor(room, false);
      const linkInfo = await lstat(target);
      if (linkInfo.isSymbolicLink()) {
        throw new Error("Notepad collaboration snapshot must not be a symbolic link");
      }
      const handle = await open(target, "r");
      try {
        const metadata = await handle.stat();
        if (!metadata.isFile()) {
          throw new Error("Notepad collaboration snapshot must be a regular file");
        }
        assertNotepadCollaborationSnapshotSize(metadata.size);
        const update = new Uint8Array(metadata.size);
        let offset = 0;
        while (offset < update.byteLength) {
          const { bytesRead } = await handle.read(update, offset, update.byteLength - offset, offset);
          if (!bytesRead) {
            throw new Error("Notepad collaboration snapshot ended before its declared size");
          }
          offset += bytesRead;
        }
        validateNotepadCollaborationUpdate(update);
        return update;
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (isMissingFileError(error)) return null;
      throw error;
    }
  }

  async store(room: NotepadCollaborationRoomId, update: Uint8Array): Promise<void> {
    await this.write(room, update, false);
  }

  initialize(room: NotepadCollaborationRoomId, seed: Uint8Array): Promise<Uint8Array> {
    return this.write(room, seed, true);
  }

  private write(room: NotepadCollaborationRoomId, update: Uint8Array, onlyIfAbsent: boolean): Promise<Uint8Array> {
    validateNotepadCollaborationUpdate(update);
    return this.withRoomStoreLock(room, async () => {
      const target = await this.confinedPathFor(room, true);
      // Merge instead of overwrite so concurrent writers cannot silently drop
      // each other's CRDT updates; mirrors the PostgreSQL store semantics.
      const current = await this.load(room);
      if (current && onlyIfAbsent) return current;
      const merged = current ? Y.mergeUpdates([current, update]) : new Uint8Array(update);
      validateNotepadCollaborationUpdate(merged);
      if (current && Buffer.compare(current, merged) === 0) return current;
      const temporary = `${target}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, merged);
        await rename(temporary, target);
      } finally {
        await rm(temporary, { force: true }).catch(() => undefined);
      }
      return merged;
    });
  }

  private withRoomStoreLock<T>(room: NotepadCollaborationRoomId, operation: () => Promise<T>): Promise<T> {
    const key = notepadCollaborationRoomName(room);
    const result = (this.roomStoreTails.get(key) ?? Promise.resolve()).then(operation);
    const tail = result.then(() => undefined, () => undefined);
    this.roomStoreTails.set(key, tail);
    return result.finally(() => {
      if (this.roomStoreTails.get(key) === tail) this.roomStoreTails.delete(key);
    });
  }

  private pathFor(room: NotepadCollaborationRoomId): string {
    const digest = createHash("sha256")
      .update(notepadCollaborationRoomName(room))
      .digest("hex");
    return join(this.root, digest.slice(0, 2), `${digest}.bin`);
  }

  private async confinedPathFor(room: NotepadCollaborationRoomId, create: boolean): Promise<string> {
    const nominalPath = this.pathFor(room);
    const shard = dirname(nominalPath);
    if (create) {
      await mkdir(shard, { recursive: true });
    }
    const shardInfo = await lstat(shard);
    if (!shardInfo.isDirectory() || shardInfo.isSymbolicLink()) {
      throw new Error("Notepad collaboration snapshot shard must be a real directory");
    }
    const [resolvedRoot, resolvedShard] = await Promise.all([
      realpath(this.root),
      realpath(shard)
    ]);
    if (relative(resolvedRoot, resolvedShard) !== basename(shard)) {
      throw new Error("Notepad collaboration snapshot shard escapes its configured root");
    }
    return join(resolvedShard, basename(nominalPath));
  }
}

interface PlatformNotepadPostgresSnapshotRow extends pg.QueryResultRow {
  yjs_state: Buffer | null;
  byte_length: number | string;
}

export interface PlatformNotepadPostgresCollaborationStoreOptions {
  pool: pg.Pool;
  ready?: () => Promise<void>;
}

/**
 * Tenant-isolated PostgreSQL storage for authoritative Yjs state.
 *
 * Writes merge the incoming state with the currently stored state while a
 * transaction-scoped room lock is held. This preserves concurrent CRDT
 * updates across processes even before Redis fan-out is enabled.
 */
export class PlatformNotepadPostgresCollaborationStore implements PlatformNotepadCollaborationStore {
  readonly backend = "postgres" as const;

  constructor(private readonly options: PlatformNotepadPostgresCollaborationStoreOptions) {}

  async load(room: NotepadCollaborationRoomId): Promise<Uint8Array | null> {
    await this.options.ready?.();
    const result = await withPostgresTenantClient(this.options.pool, room, (client) =>
      client.query<PlatformNotepadPostgresSnapshotRow>(
        `select case
                  when octet_length(yjs_state) <= $5 then yjs_state
                  else null
                end as yjs_state,
                octet_length(yjs_state) as byte_length
         from platform_notepad_collaboration_snapshots
         where organization_id = $1
           and space_id = $2
           and project_id = $3
           and document_id = $4`,
        [...roomParams(room), PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES]
      )
    );
    const row = result.rows[0];
    if (!row) return null;
    assertNotepadCollaborationSnapshotSize(Number(row.byte_length));
    if (!row.yjs_state) throw new Error("Notepad collaboration snapshot is missing binary state");
    const state = new Uint8Array(row.yjs_state);
    validateNotepadCollaborationUpdate(state);
    return state;
  }

  async store(room: NotepadCollaborationRoomId, update: Uint8Array): Promise<void> {
    await this.write(room, update, false);
  }

  initialize(room: NotepadCollaborationRoomId, seed: Uint8Array): Promise<Uint8Array> {
    return this.write(room, seed, true);
  }

  private async write(room: NotepadCollaborationRoomId, update: Uint8Array, onlyIfAbsent: boolean): Promise<Uint8Array> {
    validateNotepadCollaborationUpdate(update);
    await this.options.ready?.();
    return withPostgresTenantClient(this.options.pool, room, async (client) => {
      await client.query("begin");
      try {
        const roomName = notepadCollaborationRoomName(room);
        await client.query("select pg_advisory_xact_lock($1, $2)", advisoryLockKey(roomName));
        const existing = await client.query<PlatformNotepadPostgresSnapshotRow>(
          `select case
                    when octet_length(yjs_state) <= $5 then yjs_state
                    else null
                  end as yjs_state,
                  octet_length(yjs_state) as byte_length
           from platform_notepad_collaboration_snapshots
           where organization_id = $1
             and space_id = $2
             and project_id = $3
             and document_id = $4
           for update`,
          [...roomParams(room), PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES]
        );
        const existingRow = existing.rows[0];
        if (existingRow) {
          assertNotepadCollaborationSnapshotSize(Number(existingRow.byte_length));
          if (!existingRow.yjs_state) {
            throw new Error("Notepad collaboration snapshot is missing bounded binary state");
          }
        }
        const current = existingRow?.yjs_state;
        if (current && onlyIfAbsent) {
          await client.query("commit");
          return new Uint8Array(current);
        }
        const merged = current
          ? Y.mergeUpdates([new Uint8Array(current), update])
          : new Uint8Array(update);
        validateNotepadCollaborationUpdate(merged);
        if (current && Buffer.compare(current, merged) === 0) {
          await client.query("commit");
          return merged;
        }
        const stateVector = Y.encodeStateVectorFromUpdate(merged);
        await client.query(
          `insert into platform_notepad_collaboration_snapshots (
             organization_id,
             space_id,
             project_id,
             document_id,
             room_name,
             protocol_version,
             yjs_state,
             yjs_state_vector,
             revision,
             created_at,
             updated_at
           ) values ($1, $2, $3, $4, $5, $6, $7, $8, 1, now(), now())
           on conflict (organization_id, space_id, project_id, document_id)
           do update set room_name = excluded.room_name,
                         protocol_version = excluded.protocol_version,
                         yjs_state = excluded.yjs_state,
                         yjs_state_vector = excluded.yjs_state_vector,
                         revision = platform_notepad_collaboration_snapshots.revision + 1,
                         updated_at = now()`,
          [
            ...roomParams(room),
            roomName,
            NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
            Buffer.from(merged),
            Buffer.from(stateVector)
          ]
        );
        await client.query("commit");
        return merged;
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      }
    });
  }
}

function roomParams(room: NotepadCollaborationRoomId): [string, string, string, string] {
  notepadCollaborationRoomName(room);
  return [room.organizationId, room.spaceId, room.projectId, room.documentId];
}

function validateNotepadCollaborationUpdate(update: Uint8Array): void {
  if (!(update instanceof Uint8Array) || update.byteLength === 0) {
    throw new Error("Notepad collaboration update must contain Yjs binary state");
  }
  if (update.byteLength > PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES) {
    throw new Error(
      `Notepad collaboration update exceeds ${PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES} bytes`
    );
  }
}

function assertNotepadCollaborationSnapshotSize(byteLength: number): void {
  if (!Number.isSafeInteger(byteLength) || byteLength <= 0) {
    throw new Error("Notepad collaboration snapshot must contain bounded binary state");
  }
  if (byteLength > PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES) {
    throw new Error(
      `Notepad collaboration snapshot exceeds ${PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES} bytes`
    );
  }
}

function isMissingFileError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
}
