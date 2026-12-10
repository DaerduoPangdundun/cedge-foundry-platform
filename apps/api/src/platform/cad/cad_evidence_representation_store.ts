interface Representation {
  readonly bytes: Buffer;
  readonly sha256: string;
  readonly uncompressedSha256: string;
  readonly uncompressedBytes: number;
}

const MAXIMUM_BYTES = 64 * 1024 * 1024;
const MAXIMUM_ENTRIES = 8;
const LIFETIME_MS = 5 * 60 * 1000;

/** Private computation bytes. Callers retain all source and delivery authorization. */
export function createCadEvidenceRepresentationStore(now: () => number = Date.now) {
  const entries = new Map<string, {value: Representation; expires: number}>();
  let retainedBytes = 0;

  function remove(key: string) {
    const entry = entries.get(key);
    if (entry) {
      retainedBytes -= entry.value.bytes.length;
      entries.delete(key);
    }
  }

  return {
    read(key: string, build: () => Representation): Representation {
      const currentTime = now();
      for (const [storedKey, entry] of entries) {
        if (entry.expires <= currentTime) remove(storedKey);
      }
      const existing = entries.get(key);
      if (existing) {
        entries.delete(key);
        entries.set(key, existing);
        return existing.value;
      }
      const value = build();
      if (value.bytes.length > MAXIMUM_BYTES) return value;
      while (entries.size >= MAXIMUM_ENTRIES || retainedBytes + value.bytes.length > MAXIMUM_BYTES) {
        remove(entries.keys().next().value!);
      }
      entries.set(key, {value, expires: currentTime + LIFETIME_MS});
      retainedBytes += value.bytes.length;
      return value;
    },
  };
}
