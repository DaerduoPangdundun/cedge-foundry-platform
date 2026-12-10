import {MemoryError} from "../memory_errors.js";
import type {GovernedMemoryChunk, MemoryRetrievalOptions} from "./memory_runtime_authority.js";
/** Read twice against fresh source authority; a changed result is withheld, not silently relabelled. */
export async function filterReadableMemoryChunks<T extends GovernedMemoryChunk>(chunks: T[], options: MemoryRetrievalOptions): Promise<T[]> {
  await options.authorize?.();
  const visible: T[] = [];
  for (const chunk of chunks) if (!options.authorizeChunk || await options.authorizeChunk(chunk)) visible.push(chunk);
  await options.authorize?.();
  for (const chunk of visible) if (options.authorizeChunk && !await options.authorizeChunk(chunk)) throw new MemoryError("Memory source changed during reading.", 409);
  return visible;
}
