import { join, resolve } from "node:path";

export interface PlatformStorageOptions {
  blobBackend?: PlatformBlobBackend;
  blobObjectStore?: PlatformObjectBlobStoreConfig;
  namespace?: string;
}

export type PlatformBlobBackend = "local-fs" | "s3" | "oss";

export interface PlatformObjectBlobStoreConfig {
  accessKeyId?: string;
  bucket: string;
  connectionTimeoutMs?: number;
  endpoint?: string;
  forcePathStyle?: boolean;
  maxAttempts?: number;
  maxSockets?: number;
  prefix?: string;
  region?: string;
  requestTimeoutMs?: number;
  secretAccessKey?: string;
  socketTimeoutMs?: number;
}

const SAFE_NAMESPACE_RE = /^[A-Za-z0-9_.-]+$/;
export const PLATFORM_STORAGE_ROOT_ENV = "PLATFORM_STORAGE_ROOT";

function scopedArea(area: string, options: PlatformStorageOptions = {}): string {
  if (!options.namespace) {
    return area;
  }
  if (!SAFE_NAMESPACE_RE.test(options.namespace) || options.namespace === "." || options.namespace === "..") {
    throw new Error("invalid platform storage namespace");
  }
  return join("runtimes", options.namespace, area);
}

export function platformStorageRoot(appRoot: string): string {
  const configuredRoot = process.env[PLATFORM_STORAGE_ROOT_ENV]?.trim();
  return configuredRoot ? resolve(appRoot, configuredRoot) : join(appRoot, ".platform");
}

export function platformStorageDir(appRoot: string, area: string, options: PlatformStorageOptions = {}): string {
  return join(platformStorageRoot(appRoot), scopedArea(area, options));
}

export function storageDirs(appRoot: string, area: string, options: PlatformStorageOptions = {}): string[] {
  return [platformStorageDir(appRoot, area, options)];
}

export function activeStorageDir(appRoot: string, area: string, options: PlatformStorageOptions = {}): string {
  return platformStorageDir(appRoot, area, options);
}

export function platformStoragePath(appRoot: string, area: string, ...parts: string[]): string {
  return join(platformStorageDir(appRoot, area), ...parts);
}

export function scopedPlatformStoragePath(
  appRoot: string,
  area: string,
  options: PlatformStorageOptions,
  ...parts: string[]
): string {
  return join(platformStorageDir(appRoot, area, options), ...parts);
}
