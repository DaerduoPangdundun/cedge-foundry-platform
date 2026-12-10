import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync
} from "node:fs";
import { join, relative, resolve } from "node:path";

export const PLATFORM_RUNTIME_SECRET_FILE_MAX_BYTES = 4 * 1024;

export function platformRuntimeSecretPath(appRoot: string, filename: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/u.test(filename)) {
    throw new Error("runtime secret filename is invalid");
  }
  const nominalRoot = resolve(appRoot);
  const nominalDirectory = join(nominalRoot, ".foundry");
  mkdirSync(nominalDirectory, { recursive: true });
  const directoryInfo = lstatSync(nominalDirectory);
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) {
    throw new Error("runtime secret directory must be a real directory");
  }
  const resolvedRoot = realpathSync(nominalRoot);
  const resolvedDirectory = realpathSync(nominalDirectory);
  if (relative(resolvedRoot, resolvedDirectory) !== ".foundry") {
    throw new Error("runtime secret directory escapes the configured application root");
  }
  return join(resolvedDirectory, filename);
}

export function readPlatformRuntimeSecretFile(path: string): string | undefined {
  try {
    const linkInfo = lstatSync(path);
    if (linkInfo.isSymbolicLink()) {
      throw new Error("runtime secret file must not be a symbolic link");
    }
    const descriptor = openSync(path, "r");
    try {
      const metadata = fstatSync(descriptor);
      if (!metadata.isFile() || metadata.size > PLATFORM_RUNTIME_SECRET_FILE_MAX_BYTES) {
        throw new Error(
          `runtime secret file must be a regular file no larger than ${PLATFORM_RUNTIME_SECRET_FILE_MAX_BYTES} bytes`
        );
      }
      const bytes = Number(metadata.size);
      const buffer = Buffer.allocUnsafe(bytes);
      let offset = 0;
      while (offset < bytes) {
        const bytesRead = readSync(descriptor, buffer, offset, bytes - offset, offset);
        if (!bytesRead) throw new Error("runtime secret file ended before its declared size");
        offset += bytesRead;
      }
      if (fstatSync(descriptor).size !== metadata.size) {
        throw new Error("runtime secret file changed while it was being read");
      }
      return buffer.toString("utf8").trim() || undefined;
    } finally {
      closeSync(descriptor);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
