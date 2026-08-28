import { join, resolve } from "node:path";
import { platformStorageDir, type PlatformStorageOptions } from "../../core/persistence/platform_storage.js";

export const DATA_CONNECTION_VERSION = "platform-data-connection-v1";
export const DATA_CONNECTION_CONFIG_AREA = "data-connection";
export const DATA_CONNECTION_REGISTRY_CONFIG_FILE = "registry.json";

export function dataConnectionConfigRoot(appRoot: string, storage: PlatformStorageOptions = {}): string {
  return platformStorageDir(appRoot, DATA_CONNECTION_CONFIG_AREA, storage);
}

export function dataConnectionConfigPath(appRoot: string, storage: PlatformStorageOptions = {}): string {
  return resolve(dataConnectionConfigRoot(appRoot, storage), DATA_CONNECTION_REGISTRY_CONFIG_FILE);
}

export function dataConnectionRunsRoot(appRoot: string, storage: PlatformStorageOptions = {}): string {
  return resolve(dataConnectionConfigRoot(appRoot, storage), "runs");
}

export function dataConnectionRunDayRoot(appRoot: string, createdAt: string, storage: PlatformStorageOptions = {}): string {
  return join(dataConnectionRunsRoot(appRoot, storage), createdAt.slice(0, 10));
}

export function dataConnectionRunPath(appRoot: string, createdAt: string, runId: string, storage: PlatformStorageOptions = {}): string {
  return join(dataConnectionRunDayRoot(appRoot, createdAt, storage), `${runId}.json`);
}

export function dataConnectionOperationsRoot(appRoot: string, storage: PlatformStorageOptions = {}): string {
  return resolve(dataConnectionConfigRoot(appRoot, storage), "operations");
}

export function dataConnectionOperationDayRoot(appRoot: string, createdAt: string, storage: PlatformStorageOptions = {}): string {
  return join(dataConnectionOperationsRoot(appRoot, storage), createdAt.slice(0, 10));
}

export function dataConnectionOperationPath(appRoot: string, createdAt: string, operationId: string, storage: PlatformStorageOptions = {}): string {
  return join(dataConnectionOperationDayRoot(appRoot, createdAt, storage), `${operationId}.json`);
}
