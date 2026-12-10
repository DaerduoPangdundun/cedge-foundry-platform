import Busboy from "busboy";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import type { IncomingMessage } from "node:http";
import { basename, extname } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const MULTIPART_OVERHEAD_BYTES = 512 * 1024;
const STREAM_BUFFER_BYTES = 64 * 1024;

export interface StagedCadUpload {
  fileName: string;
  sourceBytes: number;
  sourceSha256: string;
}

export function cadMultipartReservation(request: IncomingMessage, maxFileBytes: number): number {
  const contentType = request.headers["content-type"];
  if (typeof contentType !== "string" || !contentType.toLowerCase().startsWith("multipart/form-data;")) {
    throw new Error("multipart_required");
  }
  const declared = Number(request.headers["content-length"]);
  if (Number.isSafeInteger(declared) && declared > maxFileBytes + MULTIPART_OVERHEAD_BYTES) {
    throw new Error("request_too_large");
  }
  return Number.isSafeInteger(declared) && declared >= 0 ? Math.min(declared, maxFileBytes) : maxFileBytes;
}

export async function stageCadMultipart(
  request: IncomingMessage, target: string, maxFileBytes: number, signal: AbortSignal
): Promise<StagedCadUpload> {
  signal.throwIfAborted();
  const parser = Busboy({
    headers: request.headers,
    defParamCharset: "utf8",
    preservePath: true,
    highWaterMark: STREAM_BUFFER_BYTES,
    fileHwm: STREAM_BUFFER_BYTES,
    // Auxiliary fields are ignored. Allow one byte beyond the file cap so an
    // exact-size file is accepted and the byte counter can reject overflow.
    limits: { fieldSize: 1, fileSize: maxFileBytes + 1 }
  });
  const stopFile = new AbortController();
  const fileSignal = AbortSignal.any([signal, stopFile.signal]);
  let bodyBytes = 0;
  const bodyLimit = new Transform({
    highWaterMark: STREAM_BUFFER_BYTES,
    transform(chunk: Buffer, _encoding, next) {
      bodyBytes += chunk.length;
      if (bodyBytes > maxFileBytes + MULTIPART_OVERHEAD_BYTES) next(new Error("request_too_large"));
      else next(null, chunk);
    }
  });
  let sawFileField = false;
  let staged: Promise<StagedCadUpload> | undefined;
  parser.on("field", (field) => {
    if (field === "file") sawFileField = true;
  });
  parser.on("file", (field, source, info) => {
    if (field !== "file" || sawFileField) {
      source.resume();
      return;
    }
    sawFileField = true;
    if (typeof info.filename !== "string" || !info.filename) {
      source.resume();
      return;
    }
    const fileName = basename(info.filename.replaceAll("\\", "/"));
    if (![".dwg", ".dxf"].includes(extname(fileName).toLowerCase())) {
      source.resume();
      bodyLimit.destroy(new Error("cad_required"));
      return;
    }
    const sha256 = createHash("sha256");
    let sourceBytes = 0;
    const verify = new Transform({
      highWaterMark: STREAM_BUFFER_BYTES,
      transform(chunk: Buffer, _encoding, next) {
        sourceBytes += chunk.length;
        if (sourceBytes > maxFileBytes) {
          next(new Error("file_too_large"));
          return;
        }
        sha256.update(chunk);
        next(null, chunk);
      }
    });
    staged = pipeline(source, verify, createWriteStream(target, {
      flags: "wx", mode: 0o600, highWaterMark: STREAM_BUFFER_BYTES
    }), { signal: fileSignal }).then(() => {
      if (source.truncated) throw new Error("file_too_large");
      if (sourceBytes === 0) throw new Error("file_empty");
      return { fileName, sourceBytes, sourceSha256: sha256.digest("hex") };
    });
    void staged.catch((error: Error) => { bodyLimit.destroy(error); });
  });

  const onAborted = () => { bodyLimit.destroy(new Error("CAD upload was interrupted.")); };
  const onError = (error: Error) => { bodyLimit.destroy(error); };
  request.once("aborted", onAborted);
  request.once("error", onError);
  try {
    const received = pipeline(bodyLimit, parser, { signal });
    request.pipe(bodyLimit);
    await received;
    if (!staged) throw new Error("file_required");
    return await staged;
  } catch (error) {
    stopFile.abort();
    request.unpipe(bodyLimit);
    request.resume();
    await staged?.catch(() => undefined);
    throw error;
  } finally {
    request.off("aborted", onAborted);
    request.off("error", onError);
  }
}
