import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import Busboy from "busboy";
import { HttpBodyError } from "./http.js";

export const MAX_MULTIPART_FILE_BYTES = 200 * 1024 * 1024;
export const MAX_MULTIPART_REQUEST_BODY_BYTES = MAX_MULTIPART_FILE_BYTES + 1024 * 1024;

export interface PlatformMultipartFile {
  fieldName: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  fields: Readonly<Record<string, string>>;
  stream(): AsyncIterable<Buffer>;
  readBuffer(maximumBytes: number): Promise<Buffer>;
  cleanup(): Promise<void>;
}

export type ParsedMultipartRequest = IncomingMessage & {
  platformMultipartFile?: PlatformMultipartFile;
};

export async function parseSingleFileMultipart(
  headers: IncomingHttpHeaders,
  payload: Readable
): Promise<PlatformMultipartFile> {
  const directory = await mkdtemp(join(tmpdir(), "foundry-multipart-"));
  const target = join(directory, "upload.bin");
  const fields: Record<string, string> = {};
  let fileName = "";
  let fieldName = "";
  let mimeType = "application/octet-stream";
  let sizeBytes = 0;
  let fileCount = 0;
  let fileLimitExceeded = false;
  let fileWrite: Promise<void> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const parser = Busboy({
        headers,
        limits: {
          fieldNameSize: 128,
          fieldSize: 64 * 1024,
          fields: 16,
          fileSize: MAX_MULTIPART_FILE_BYTES,
          files: 1,
          parts: 17
        }
      });
      parser.on("file", (name, file, info) => {
        fileCount += 1;
        if (fileCount > 1) {
          file.resume();
          reject(new HttpBodyError("multipart upload accepts exactly one file", 400));
          return;
        }
        fieldName = name;
        fileName = decodeMultipartFileName(info.filename);
        mimeType = info.mimeType || mimeType;
        file.on("data", (chunk: Buffer) => {
          sizeBytes += chunk.length;
        });
        file.on("limit", () => {
          fileLimitExceeded = true;
        });
        fileWrite = pipeline(file, createWriteStream(target, { flags: "wx" }));
        fileWrite.catch(reject);
      });
      parser.on("field", (name, value) => {
        fields[name] = value;
      });
      parser.once("error", reject);
      parser.once("filesLimit", () => reject(new HttpBodyError("multipart upload accepts exactly one file", 400)));
      parser.once("fieldsLimit", () => reject(new HttpBodyError("multipart upload has too many fields", 400)));
      parser.once("partsLimit", () => reject(new HttpBodyError("multipart upload has too many parts", 400)));
      parser.once("finish", () => resolve());
      payload.once("aborted", () => reject(new HttpBodyError("multipart upload was aborted", 400)));
      payload.pipe(parser);
    });
    await fileWrite;
    if (fileLimitExceeded) throw new HttpBodyError(`uploaded file exceeds the ${MAX_MULTIPART_FILE_BYTES} byte limit`, 413);
    if (fileCount !== 1 || !fileName || sizeBytes === 0) {
      throw new HttpBodyError("multipart upload requires one non-empty file", 400);
    }
    return {
      fieldName,
      fileName,
      mimeType,
      sizeBytes,
      fields,
      stream: () => createReadStream(target),
      readBuffer: async (maximumBytes) => {
        if (sizeBytes > maximumBytes) throw new HttpBodyError(`uploaded file exceeds the ${maximumBytes} byte limit`, 413);
        return readFile(target);
      },
      cleanup: () => rm(directory, { recursive: true, force: true })
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

function decodeMultipartFileName(value: string): string {
  // Some clients send UTF-8 filename bytes while the multipart parser exposes
  // them as a Latin-1 string. Repair only when the Latin-1 round-trip is valid;
  // an already-correct Unicode filename would otherwise become replacement text.
  const repaired = Buffer.from(value, "latin1").toString("utf8");
  return repaired.includes("\uFFFD") ? value : repaired;
}

export function requireMultipartFile(
  request: IncomingMessage,
  maximumBytes: number,
  label: string
): PlatformMultipartFile {
  if (!String(request.headers["content-type"] ?? "").toLowerCase().startsWith("multipart/form-data")) {
    throw new HttpBodyError(`${label} upload requires multipart/form-data`, 415);
  }
  const file = (request as ParsedMultipartRequest).platformMultipartFile;
  if (!file) throw new HttpBodyError(`${label} upload requires one file field`, 400);
  if (file.fieldName !== "file") throw new HttpBodyError(`${label} upload file field must be named 'file'`, 400);
  if (file.sizeBytes > maximumBytes) throw new HttpBodyError(`${label} exceeds the ${maximumBytes} byte limit`, 413);
  return file;
}

export function optionalMultipartBooleanField(
  fields: Readonly<Record<string, string>>,
  name: string,
  label: string
): boolean | undefined {
  const value = fields[name]?.trim().toLowerCase();
  if (!value) return undefined;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new HttpBodyError(`${label} field '${name}' must be true or false`, 400);
}
