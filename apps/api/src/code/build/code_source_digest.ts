import { createHash } from "node:crypto";
import { extname } from "node:path";

export const CODE_BUILD_SOURCE_EXTENSIONS = [".py", ".json", ".js", ".ts", ".tsx"] as const;
const CODE_BUILD_SOURCE_EXTENSION_SET = new Set<string>(CODE_BUILD_SOURCE_EXTENSIONS);

export function codeBuildSourceFiles<T extends { path: string }>(files: readonly T[]): T[] {
  return files.filter((file) => CODE_BUILD_SOURCE_EXTENSION_SET.has(extname(file.path).toLowerCase()));
}

export function codeSourceDigest(files: readonly { path: string; content: string }[]): string {
  const normalized = [...files]
    .sort((left, right) => left.path.localeCompare(right.path))
    .map((file) => `${file.path}\0${sha256(file.content)}`)
    .join("\n");
  return sha256(normalized);
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
