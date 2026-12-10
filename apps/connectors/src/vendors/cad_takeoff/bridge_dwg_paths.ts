import { isAbsolute, toNamespacedPath } from "node:path";

/** LibreDWG's Windows output fopen accepts extended paths, while its input
 * reader does not. Adapt output arguments only; public artifact paths and
 * governed source identities retain their original representation.
 */
export function libreDwgOutputPath(file: string): string {
  return process.platform === "win32" && isAbsolute(file) && file.length >= 260
    ? toNamespacedPath(file)
    : file;
}
