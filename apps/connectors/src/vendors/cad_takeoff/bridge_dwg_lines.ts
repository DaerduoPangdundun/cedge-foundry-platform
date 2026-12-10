import { createReadStream } from "node:fs";

export interface CanonicalDxfLineScanOptions {
  encoding: "latin1" | "utf8";
  highWaterMark?: number;
  signal?: AbortSignal;
}

/** Consume DXF CR/LF lines; Unicode separators inside text values are data. */
export async function scanCanonicalDxfLines(
  path: string,
  options: CanonicalDxfLineScanOptions,
  consume: (line: string, lineNumber: number) => void
): Promise<void> {
  const input = createReadStream(path, options);
  let pending = "";
  let skipLf = false;
  let lineNumber = 0;
  try {
    for await (const chunk of input) {
      const text = chunk as string;
      if (text.length === 0) continue;
      let start = 0;
      if (skipLf) {
        if (text.charCodeAt(0) === 10) start = 1;
        skipLf = false;
      }
      for (let index = start; index < text.length; ++index) {
        const code = text.charCodeAt(index);
        if (code !== 10 && code !== 13) continue;
        consume(pending + text.slice(start, index), ++lineNumber);
        pending = "";
        if (code === 13) {
          if (index + 1 === text.length) skipLf = true;
          else if (text.charCodeAt(index + 1) === 10) ++index;
        }
        start = index + 1;
      }
      pending += text.slice(start);
    }
    if (pending.length > 0) consume(pending, ++lineNumber);
  } finally {
    input.destroy();
  }
}
