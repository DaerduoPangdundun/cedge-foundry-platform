import { createReadStream, createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { createInterface } from "node:readline";
import { scanCanonicalDxfLines } from "./bridge_dwg_lines.js";

export interface CanonicalDxfShape {
  hasEntitiesSection: boolean;
  hasEof: boolean;
}

interface DxfPair {
  code: number;
  codeLine: string;
  value: string;
  valueLine: string;
}

type DxfWriter = ReturnType<typeof createWriteStream>;
const DXF_WRITE_CHUNK_BYTES = 64 * 1024;

export async function inspectCanonicalDxfShape(path: string): Promise<CanonicalDxfShape> {
  let code: number | null = null;
  let awaitingSectionName = false;
  let hasEntitiesSection = false;
  let hasEof = false;
  await scanCanonicalDxfLines(path, { encoding: "latin1" }, (line, lineNumber) => {
    if (code === null) {
      const parsed = Number(line.trim());
      if (!Number.isSafeInteger(parsed)) {
        throw new Error(
          `canonical DXF contains an invalid group code at line ${lineNumber}: ${JSON.stringify(line.slice(0, 120))}`
        );
      }
      code = parsed;
      return;
    }
    const value = code === 0 || (awaitingSectionName && code === 2) ? line.trim() : "";
    if (awaitingSectionName) {
      if (code === 2 && value === "ENTITIES") hasEntitiesSection = true;
      awaitingSectionName = false;
    }
    if (code === 0 && value === "SECTION") awaitingSectionName = true;
    if (code === 0 && value === "EOF") hasEof = true;
    code = null;
  });
  if (code !== null) throw new Error("canonical DXF ends with a dangling group code");
  return { hasEntitiesSection, hasEof };
}

function dxfPair(codeLine: string, valueLine: string): DxfPair {
  const code = Number(codeLine.trim());
  if (!Number.isSafeInteger(code)) {
    throw new Error("canonical DXF contains an invalid group code");
  }
  return { code, codeLine, value: valueLine.trim(), valueLine };
}

async function writeDxfChunk(output: DxfWriter, chunk: string | Buffer): Promise<void> {
  try {
    if (typeof chunk === "string" ? output.write(chunk, "utf8") : output.write(chunk)) return;
  } catch (error) {
    throw error;
  }
  await new Promise<void>((resolve, reject) => {
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const cleanup = () => {
      output.off("drain", onDrain);
      output.off("error", onError);
    };
    output.once("drain", onDrain);
    output.once("error", onError);
  });
}

async function writeDxfLine(output: DxfWriter, line: string): Promise<void> {
  await writeDxfChunk(output, `${line}\n`);
}

async function finishDxfWriter(output: DxfWriter): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const onFinish = () => {
      cleanup();
      resolve();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const cleanup = () => {
      output.off("finish", onFinish);
      output.off("error", onError);
    };
    output.once("finish", onFinish);
    output.once("error", onError);
    output.end();
  });
}

async function writeDxfFile(
  path: string,
  producer: (output: DxfWriter) => Promise<void>
): Promise<void> {
  const output = createWriteStream(path, { flags: "wx" });
  let created = false;
  let streamError: Error | undefined;
  const onStreamError = (error: Error) => {
    streamError = error;
  };
  output.on("error", onStreamError);
  try {
    await new Promise<void>((resolve, reject) => {
      const onOpen = () => {
        created = true;
        output.off("error", onError);
        resolve();
      };
      const onError = (error: Error) => {
        output.off("open", onOpen);
        reject(error);
      };
      output.once("open", onOpen);
      output.once("error", onError);
    });
    await producer(output);
    if (streamError) throw streamError;
    await finishDxfWriter(output);
    if (streamError) throw streamError;
  } catch (error) {
    const failure = error;
    output.destroy();
    await new Promise<void>((resolve) => {
      if (output.closed) {
        resolve();
      } else {
        output.once("close", resolve);
      }
    });
    if (created) await rm(path, { force: true }).catch(() => undefined);
    throw failure;
  } finally {
    output.off("error", onStreamError);
  }
}

async function streamDxfLines(
  path: string,
  consume: (line: string) => Promise<void>
): Promise<void> {
  // Parse ASCII framing through a reversible byte mapping. Values may use the
  // header's legacy codepage (e.g. ANSI_936), not UTF-8; decoding them as UTF-8
  // destroys INSERT names before they can match the primary BLOCK definitions.
  const input = createReadStream(path, { encoding: "latin1" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  await new Promise<void>((resolvePromise, rejectPromise) => {
    let settled = false;
    let inputClosed = false;
    let processing: Promise<void> = Promise.resolve();
    const cleanup = () => {
      lines.off("line", onLine);
      lines.off("close", onClose);
      input.off("error", onError);
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolvePromise();
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      input.destroy();
      rejectPromise(error);
    };
    const onError = (error: Error) => fail(error);
    const onClose = () => {
      inputClosed = true;
      processing.then(finish, fail);
    };
    const onLine = (line: string) => {
      if (settled) return;
      lines.pause();
      processing = processing
        .then(() => consume(line))
        .then(() => {
          if (!settled && !inputClosed) lines.resume();
        })
        .catch((error) => fail(error));
    };
    lines.on("line", onLine);
    lines.once("close", onClose);
    input.once("error", onError);
  });
}

async function copyDxfLines(path: string, output: DxfWriter): Promise<void> {
  const input = createReadStream(path);
  for await (const chunk of input) await writeDxfChunk(output, chunk);
}

async function copyDxfSection(
  path: string,
  sectionName: string,
  output: DxfWriter
): Promise<void> {
  let pendingCodeLine: string | undefined;
  let candidateSection: DxfPair[] | undefined;
  let inTargetSection = false;
  let foundTargetSection = false;
  let buffered = "";
  let bufferedBytes = 0;
  const flush = async () => {
    if (!buffered) return;
    const chunk = buffered;
    buffered = "";
    bufferedBytes = 0;
    await writeDxfChunk(output, Buffer.from(chunk, "latin1"));
  };
  const appendPair = async (pair: DxfPair) => {
    const next = `${pair.codeLine}\n${pair.valueLine}\n`;
    const nextBytes = Buffer.byteLength(next, "latin1");
    if (buffered && bufferedBytes + nextBytes > DXF_WRITE_CHUNK_BYTES) await flush();
    buffered += next;
    bufferedBytes += nextBytes;
  };
  await streamDxfLines(path, async (line) => {
    if (foundTargetSection) return;
    if (pendingCodeLine === undefined) {
      pendingCodeLine = line;
      return;
    }
    const pair = dxfPair(pendingCodeLine, line);
    pendingCodeLine = undefined;
    if (inTargetSection) {
      await appendPair(pair);
      if (pair.code === 0 && pair.value === "ENDSEC") {
        inTargetSection = false;
        foundTargetSection = true;
      }
      return;
    }
    if (candidateSection) {
      if (pair.code === 2 && pair.value === sectionName) {
        await appendPair(candidateSection[0]);
        await appendPair(pair);
        candidateSection = undefined;
        inTargetSection = true;
        return;
      }
      candidateSection = pair.code === 0 && pair.value === "SECTION" ? [pair] : undefined;
      return;
    }
    if (pair.code === 0 && pair.value === "SECTION") candidateSection = [pair];
  });
  await flush();
  if (pendingCodeLine !== undefined) {
    throw new Error("minimal canonical DXF ends with a dangling group code");
  }
  if (!foundTargetSection) {
    throw new Error(`minimal canonical DXF has no ${sectionName} section`);
  }
}

export async function copyDxfWithEof(source: string, target: string): Promise<void> {
  await writeDxfFile(target, async (output) => {
    await copyDxfLines(source, output);
    await writeDxfLine(output, "0");
    await writeDxfLine(output, "EOF");
  });
}

export async function writeHybridCanonicalDxf(
  primary: string,
  minimal: string,
  target: string
): Promise<void> {
  await writeDxfFile(target, async (output) => {
    await copyDxfLines(primary, output);
    await copyDxfSection(minimal, "ENTITIES", output);
    await writeDxfLine(output, "0");
    await writeDxfLine(output, "EOF");
  });
}
