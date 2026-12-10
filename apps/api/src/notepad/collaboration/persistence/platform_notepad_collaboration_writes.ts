import * as Y from "yjs";
import { notepadCollaborationRoomName, type NotepadCollaborationRoomId } from "#shared/notepad";
import type { PlatformNotepadCollaborationStore } from "./platform_notepad_collaboration_store.js";

const MAX_BATCH_BYTES = 256 * 1024;
const BATCH_DELAY_MS = 12;

interface PendingWrites {
  room: NotepadCollaborationRoomId;
  totalBytes: number;
  updates: Uint8Array[];
  waiters: Array<{ resolve(): void; reject(error: unknown): void }>;
  timer?: NodeJS.Timeout;
}

export function createNotepadCollaborationWriteQueue(store: PlatformNotepadCollaborationStore) {
  const pending = new Map<string, PendingWrites>();

  function flush(key: string, batch: PendingWrites): void {
    clearTimeout(batch.timer);
    pending.delete(key);
    void Promise.resolve().then(() => store.store(
      batch.room,
      batch.updates.length === 1 ? batch.updates[0] : Y.mergeUpdates(batch.updates)
    )).then(
      () => batch.waiters.forEach((waiter) => waiter.resolve()),
      (error: unknown) => batch.waiters.forEach((waiter) => waiter.reject(error))
    );
  }

  return (room: NotepadCollaborationRoomId, update: Uint8Array): Promise<void> => {
    const key = notepadCollaborationRoomName(room);
    const queued = pending.get(key);
    const fits = queued && queued.totalBytes + update.byteLength <= MAX_BATCH_BYTES;
    if (queued && !fits) flush(key, queued);
    const batch: PendingWrites = fits ? queued : { room, totalBytes: 0, updates: [], waiters: [] };
    batch.updates.push(update);
    batch.totalBytes += update.byteLength;
    const committed = new Promise<void>((resolve, reject) => { batch.waiters.push({ resolve, reject }); });

    if (batch.totalBytes >= MAX_BATCH_BYTES) flush(key, batch);
    else if (!batch.timer) {
      pending.set(key, batch);
      batch.timer = setTimeout(() => flush(key, batch), BATCH_DELAY_MS);
    }
    return committed;
  };
}
