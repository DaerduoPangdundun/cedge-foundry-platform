import type { PlatformObjectRecord } from "#shared/objects";

const OBJECT_INDEX_SEARCH_TEXT_MAX_BYTES = 512 * 1024;

export function platformObjectIndexSearchText(record: PlatformObjectRecord): string {
  const values: unknown[] = [record.objectTypeId, record.objectId, record.displayName, ...Object.values(record.properties)];
  const parts: string[] = [];
  let remainingBytes = OBJECT_INDEX_SEARCH_TEXT_MAX_BYTES;
  for (const value of values) {
    if (remainingBytes <= 0) break;
    const separatorBytes = parts.length ? 1 : 0;
    if (separatorBytes >= remainingBytes) break;
    const text = objectIndexTextValue(value, remainingBytes - separatorBytes);
    if (!text) continue;
    parts.push(text.toLowerCase());
    remainingBytes -= separatorBytes + Buffer.byteLength(text, "utf8");
  }
  return parts.join("\n");
}

function objectIndexTextValue(value: unknown, maxBytes: number): string {
  if (value === undefined || value === null || maxBytes <= 0) return "";
  if (Array.isArray(value)) {
    const parts: string[] = [];
    let remainingBytes = maxBytes;
    for (const entry of value) {
      const separatorBytes = parts.length ? 1 : 0;
      if (separatorBytes >= remainingBytes) break;
      const text = objectIndexTextValue(entry, remainingBytes - separatorBytes);
      if (!text) continue;
      parts.push(text);
      remainingBytes -= separatorBytes + Buffer.byteLength(text, "utf8");
    }
    return parts.join(",");
  }
  const text = typeof value === "object" ? String(value) : String(value);
  return boundedUtf8Text(text, maxBytes);
}

function boundedUtf8Text(text: string, maxBytes: number): string {
  if (maxBytes <= 0 || !text) return "";
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return text;
  let low = 0;
  let high = Math.min(text.length, maxBytes);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (Buffer.byteLength(text.slice(0, middle), "utf8") <= maxBytes) low = middle;
    else high = middle - 1;
  }
  // Do not leave a dangling high surrogate at the byte boundary.
  if (low > 0 && /[\uD800-\uDBFF]/u.test(text[low - 1]!)) low -= 1;
  return text.slice(0, low);
}
