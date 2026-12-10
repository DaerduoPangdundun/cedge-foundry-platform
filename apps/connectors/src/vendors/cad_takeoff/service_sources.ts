import { readdir, stat } from "node:fs/promises";
import { extname, relative, resolve, sep } from "node:path";
import { CAD_TABLES, type CadTableName } from "./service_manifest.js";

const CAD_EXTENSIONS = new Set([
  ".dwg", ".dxf", ".ifc", ".step", ".stp", ".stl", ".obj", ".ply", ".gltf", ".glb"
]);
const MAX_DISCOVERY_DEPTH = 32;

interface CadSourceConfig {
  sourceRoot?: string;
  maxFiles: number;
  maxSourceBytes: number;
}

export interface ParsedObjectRef {
  relativePath: string;
  table: CadTableName;
}

export interface DiscoveredCadFile {
  relativePath: string;
  extension: string;
  bytes: number;
  modifiedAt: string;
}

export interface CadDiscoveryWalkResult {
  files: DiscoveredCadFile[];
  warnings: string[];
}

export function cadSourceType(extension: string): string {
  if (extension === ".dwg") return "cad_dwg";
  if (extension === ".dxf") return "cad_dxf";
  if (extension === ".ifc") return "cad_ifc";
  if (extension === ".stl") return "cad_stl";
  if (extension === ".obj") return "cad_obj";
  if (extension === ".ply") return "cad_ply";
  if (extension === ".gltf") return "cad_gltf";
  if (extension === ".glb") return "cad_glb";
  return "cad_step";
}

export function cadParser(extension: string): string {
  if (extension === ".dwg") return "libredwg+native-dxf";
  if (extension === ".dxf") return "native-dxf";
  if (extension === ".stl") return "native-stl";
  if (extension === ".obj") return "native-obj";
  if (extension === ".ply") return "native-ply";
  if (extension === ".gltf" || extension === ".glb") return "native-gltf2";
  return "native-step-spf";
}

function utf8Order(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));
}

export function isInsideGovernedRoot(root: string, candidate: string): boolean {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(candidate);
  if (process.platform !== "win32") {
    return resolvedPath === resolvedRoot || resolvedPath.startsWith(`${resolvedRoot}${sep}`);
  }
  const rootKey = resolvedRoot.toLowerCase();
  const pathKey = resolvedPath.toLowerCase();
  return pathKey === rootKey || pathKey.startsWith(`${rootKey}${sep}`);
}

export async function walkCadFiles(config: CadSourceConfig): Promise<CadDiscoveryWalkResult> {
  const root = resolve(config.sourceRoot ?? ".");
  const files: DiscoveredCadFile[] = [];
  const warnings: string[] = [];
  const directories: Array<{ path: string; depth: number }> = [{ path: root, depth: 0 }];
  while (directories.length && files.length < config.maxFiles) {
    const directory = directories.shift();
    if (!directory) break;
    let entries;
    try {
      entries = await readdir(directory.path, { withFileTypes: true });
    } catch (error) {
      warnings.push(`Directory unreadable, skipped: ${directory.path} (${errorMessage(error)})`);
      continue;
    }
    for (const entry of [...entries].sort((left, right) => utf8Order(left.name, right.name))) {
      const absolute = resolve(directory.path, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (directory.depth + 1 <= MAX_DISCOVERY_DEPTH) {
          directories.push({ path: absolute, depth: directory.depth + 1 });
        } else {
          warnings.push(`Discovery depth limit (${MAX_DISCOVERY_DEPTH}) reached, skipped: ${absolute}`);
        }
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = extname(entry.name).toLowerCase();
      if (!CAD_EXTENSIONS.has(extension)) continue;
      try {
        const info = await stat(absolute);
        if (info.size <= 0 || info.size > config.maxSourceBytes) continue;
        files.push({
          relativePath: relative(root, absolute).split(sep).join("/"),
          extension,
          bytes: info.size,
          modifiedAt: info.mtime.toISOString()
        });
      } catch (error) {
        warnings.push(`Drawing stat failed, skipped: ${absolute} (${errorMessage(error)})`);
      }
      if (files.length >= config.maxFiles) break;
    }
  }
  files.sort((left, right) => utf8Order(left.relativePath, right.relativePath));
  return { files, warnings };
}

export async function discoverCadFiles(config: CadSourceConfig): Promise<DiscoveredCadFile[]> {
  if (!config.sourceRoot) throw new Error("CAD_CONNECTOR_SOURCE_ROOT is required.");
  return (await walkCadFiles(config)).files;
}

export async function assertSourceAllowed(config: CadSourceConfig, relativePath: string): Promise<void> {
  if (!config.sourceRoot) throw new Error("CAD_CONNECTOR_SOURCE_ROOT is required.");
  const root = resolve(config.sourceRoot);
  const absolute = resolve(root, relativePath);
  if (!isInsideGovernedRoot(root, absolute)) throw new Error("CAD object ref escapes the configured source root.");
  const extension = extname(absolute).toLowerCase();
  if (!CAD_EXTENSIONS.has(extension)) throw new Error(`Unsupported CAD extension: ${extension || "none"}.`);
  const info = await stat(absolute);
  if (!info.isFile() || info.size <= 0) throw new Error("CAD object ref does not resolve to a readable file.");
  if (info.size > config.maxSourceBytes) throw new Error(`CAD source exceeds ${config.maxSourceBytes} bytes.`);
}

export function objectRefFor(relativePath: string, table: CadTableName = "drawings"): string {
  const normalized = relativePath.replaceAll("\\", "/").replace(/^\/+/, "");
  const token = Buffer.from(normalized, "utf8").toString("base64url");
  return `drawing:${token}:table:${table}`;
}

export function parseObjectRef(objectRef: string): ParsedObjectRef {
  if (typeof objectRef !== "string" || !objectRef.trim()) {
    throw new Error("Invalid CAD drawing object ref: expected a non-empty string.");
  }
  const match = /^drawing:([A-Za-z0-9_-]+)(?::table:([a-z_]+))?$/.exec(objectRef.trim());
  if (!match?.[1]) throw new Error(`Invalid CAD drawing object ref: ${objectRef}`);
  const relativePath = Buffer.from(match[1], "base64url").toString("utf8");
  const tableValue = match[2] ?? "drawings";
  if (!CAD_TABLES.includes(tableValue as CadTableName)) {
    throw new Error(`Unsupported CAD table in object ref: ${tableValue}`);
  }
  if (!relativePath || relativePath.includes("\0")) throw new Error("CAD object ref contains an invalid path.");
  return { relativePath, table: tableValue as CadTableName };
}

export function drawingObjectRef(value: string): string {
  const parsed = parseObjectRef(value);
  return objectRefFor(parsed.relativePath, "drawings");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "CAD connector operation failed.";
}
