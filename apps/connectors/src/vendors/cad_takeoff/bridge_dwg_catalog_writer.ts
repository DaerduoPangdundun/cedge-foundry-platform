import {open} from "node:fs/promises";

const CHUNK_CHARACTERS = 64 * 1024;

function omitted(value: unknown): boolean {
  return value === undefined || typeof value === "function" || typeof value === "symbol";
}

// Catalog DTOs contain plain JSON data. Encode strings in bounded pieces,
// keeping surrogate pairs together so the bytes match JSON.stringify.
function* fragments(value: unknown, active: Set<object>): Generator<string> {
  if (typeof value === "string") {
    if (value.length <= CHUNK_CHARACTERS) {
      yield JSON.stringify(value);
      return;
    }
    yield '"';
    for (let start = 0; start < value.length;) {
      let end = Math.min(start + CHUNK_CHARACTERS, value.length);
      const last = value.charCodeAt(end - 1);
      if (end < value.length && last >= 0xd800 && last <= 0xdbff) end--;
      yield JSON.stringify(value.slice(start, end)).slice(1, -1);
      start = end;
    }
    yield '"';
    return;
  }
  if (value === null || typeof value !== "object") {
    yield JSON.stringify(value) ?? "null";
    return;
  }
  if (active.has(value)) throw new TypeError("Converting circular CAD catalog to JSON");
  active.add(value);
  try {
    if (Array.isArray(value)) {
      yield "[";
      for (let index = 0; index < value.length; index++) {
        if (index) yield ",";
        yield* fragments(value[index], active);
      }
      yield "]";
      return;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      yield JSON.stringify(value);
      return;
    }
    yield "{";
    let first = true;
    for (const key of Object.keys(value)) {
      const member = (value as Record<string, unknown>)[key];
      if (omitted(member)) continue;
      if (!first) yield ",";
      first = false;
      yield JSON.stringify(key) + ":";
      yield* fragments(member, active);
    }
    yield "}";
  } finally {
    active.delete(value);
  }
}

/** Compares canonical JSON without allocating a second complete serialization. */
export function cadCatalogJsonEquals(value: unknown, encoded: string): boolean {
  let offset = 0;
  for (const fragment of fragments(value, new Set())) {
    if (!encoded.startsWith(fragment, offset)) return false;
    offset += fragment.length;
  }
  return offset === encoded.length;
}

/** Writes owned staging bytes. The caller validates and publishes the file. */
export async function writeCadClassCatalog(path: string, catalog: object,
  trailingNewline: boolean, checkExecution: () => void): Promise<void> {
  checkExecution();
  const file = await open(path, "wx");
  try {
    let buffer: string[] = [], length = 0;
    for (const fragment of fragments(catalog, new Set())) {
      buffer.push(fragment);
      length += fragment.length;
      if (length >= CHUNK_CHARACTERS) {
        checkExecution();
        await file.writeFile(buffer.join(""), "utf8");
        buffer = [];
        length = 0;
      }
    }
    if (trailingNewline) buffer.push("\n");
    checkExecution();
    if (buffer.length) await file.writeFile(buffer.join(""), "utf8");
  } finally {
    await file.close();
  }
}
