import { CodeServiceError } from "../core/domain.js";
import type { PostgresCodeFileMetadata } from "../repositories/code_persistence.js";
import { normalizeRepoPath } from "./postgres_code_model.js";

/** Validate the complete plan before any file or repository record is written. */
export function planCodeDirectoryMutation(files: PostgresCodeFileMetadata[], path: string, newPath?: string) {
  const source = normalizeRepoPath(path);
  if (!source) throw new CodeServiceError("directory path is required", { status: 400 });
  const moving = files.filter(file => !file.deleted && file.path.startsWith(source + "/"));
  if (!moving.length) throw new CodeServiceError("directory does not exist", { status: 404 });
  const target = newPath === undefined ? undefined : normalizeRepoPath(newPath);
  if (target !== undefined) {
    if (!target || target === source || target.startsWith(source + "/")) throw new CodeServiceError("invalid directory destination", { status: 400 });
    const retained = files.filter(file => !file.deleted && !moving.includes(file));
    if (retained.some(file => file.path === target || file.path.startsWith(target + "/") || target.startsWith(file.path + "/"))) {
      throw new CodeServiceError("target path already exists", { status: 409 });
    }
  }
  return { source, target, moving, destination: (filePath: string) => target! + filePath.slice(source.length) };
}
