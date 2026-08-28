import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync
} from "node:fs";
import { join } from "node:path";

export const MANUFACTURING_SEED_JSON_MAX_BYTES = 16 * 1024 * 1024;

export interface LoadedManufacturingSeedJson {
  payload: Record<string, unknown>;
  modifiedAt: Date;
}

export function readManufacturingSeedJson(
  root: string,
  fileName: string
): LoadedManufacturingSeedJson | undefined {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*\.json$/u.test(fileName)) {
    throw new Error("manufacturing seed filename is invalid");
  }
  const path = join(root, fileName);
  try {
    const linkInfo = lstatSync(path);
    if (linkInfo.isSymbolicLink()) {
      throw new Error(`manufacturing seed ${fileName} must not be a symbolic link`);
    }
    const descriptor = openSync(path, "r");
    try {
      const metadata = fstatSync(descriptor);
      if (
        !metadata.isFile()
        || metadata.size <= 0
        || metadata.size > MANUFACTURING_SEED_JSON_MAX_BYTES
      ) {
        throw new Error(
          `manufacturing seed ${fileName} must be a regular file between 1 and ${MANUFACTURING_SEED_JSON_MAX_BYTES} bytes`
        );
      }
      const bytes = Number(metadata.size);
      const buffer = Buffer.allocUnsafe(bytes);
      let offset = 0;
      while (offset < bytes) {
        const bytesRead = readSync(descriptor, buffer, offset, bytes - offset, offset);
        if (!bytesRead) throw new Error(`manufacturing seed ${fileName} ended before its declared size`);
        offset += bytesRead;
      }
      if (fstatSync(descriptor).size !== metadata.size) {
        throw new Error(`manufacturing seed ${fileName} changed while it was being read`);
      }
      const parsed = JSON.parse(buffer.toString("utf8").replace(/^\uFEFF/u, "")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`manufacturing seed ${fileName} root must be a JSON object`);
      }
      return { payload: parsed as Record<string, unknown>, modifiedAt: metadata.mtime };
    } finally {
      closeSync(descriptor);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
