import { closeSync, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  DATA_CONNECTION_CONFIG_AREA,
  DATA_CONNECTION_REGISTRY_CONFIG_FILE,
  dataConnectionConfigPath,
  dataConnectionConfigRoot
} from "../storage/paths.js";
import type {
  DataConnectionRegistryConfig,
  LoadedDataConnectionConfig
} from "./config_types.js";

export const DATA_CONNECTION_CONFIG_MAX_BYTES = 2 * 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function loadDataConnectionConfig(appRoot: string, storage: PlatformStorageOptions = {}): LoadedDataConnectionConfig {
  const root = dataConnectionConfigRoot(appRoot, storage);
  const path = dataConnectionConfigPath(appRoot, storage);
  const configDescriptor = `${DATA_CONNECTION_CONFIG_AREA}/${DATA_CONNECTION_REGISTRY_CONFIG_FILE}`;
  try {
    const loaded = readBoundedDataConnectionConfig(path);
    const raw = loaded.body;
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) {
      return {
        root,
        path,
        configured: false,
        bytes: loaded.bytes,
        errors: ["Data Connection config root must be a JSON object."],
        warnings: []
      };
    }
    return {
      root,
      path,
      configured: true,
      config: parsed as DataConnectionRegistryConfig,
      bytes: loaded.bytes,
      errors: [],
      warnings: []
    };
  } catch (error) {
    return {
      root,
      path,
      configured: false,
        errors: [`Failed to read Data Connection config ${configDescriptor}: ${error instanceof Error ? error.message : String(error)}`],
      warnings: []
    };
  }
}

function readBoundedDataConnectionConfig(path: string): { body: string; bytes: number } {
  const linkInfo = lstatSync(path);
  if (linkInfo.isSymbolicLink()) {
    throw new Error("registry.json must not be a symbolic link");
  }
  const descriptor = openSync(path, "r");
  try {
    const metadata = fstatSync(descriptor);
    if (!metadata.isFile() || metadata.size <= 0 || metadata.size > DATA_CONNECTION_CONFIG_MAX_BYTES) {
      throw new Error(
        `registry.json must be a regular file between 1 and ${DATA_CONNECTION_CONFIG_MAX_BYTES} bytes`
      );
    }
    const bytes = Number(metadata.size);
    const buffer = Buffer.allocUnsafe(bytes);
    let offset = 0;
    while (offset < bytes) {
      const bytesRead = readSync(descriptor, buffer, offset, bytes - offset, offset);
      if (!bytesRead) throw new Error("registry.json ended before its declared size");
      offset += bytesRead;
    }
    if (fstatSync(descriptor).size !== metadata.size) {
      throw new Error("registry.json changed while it was being read");
    }
    return { body: buffer.toString("utf8"), bytes };
  } finally {
    closeSync(descriptor);
  }
}
