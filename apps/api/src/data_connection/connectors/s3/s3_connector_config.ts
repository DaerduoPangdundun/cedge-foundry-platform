import { envValue } from "../../../core/runtime/runtime_env.js";

export const S3_SOURCE_ID = "source-s3-minio-local";
export const S3_SYNC_ID = "sync-s3-object-preview";
export const S3_AGENT_ID = "agent-s3-client";
export const S3_ICON_URL = "/assets/data-connection/s3.svg";

const DEFAULT_PREVIEW_LIMIT = 25;

export interface S3SourceConfig {
  endpoint: string;
  publicEndpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle: boolean;
  previewLimit: number;
  authMode: "none" | "basic";
}

export interface S3SourceConfigState {
  configured: boolean;
  config: S3SourceConfig;
  diagnostic?: string;
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function boolSetting(value: string | undefined, fallback: boolean): boolean {
  if (!value) return fallback;
  return ["1", "true", "yes", "y"].includes(value.trim().toLowerCase());
}

export function publicS3Endpoint(endpoint: string, bucket: string, prefix: string): string {
  return `${endpoint.replace(/\/$/, "")}/${bucket}/${prefix}`;
}

export function s3SourceConfig(): S3SourceConfig {
  const state = s3SourceConfigState();
  if (!state.configured) {
    throw new Error(state.diagnostic ?? "S3 source is not configured");
  }
  return state.config;
}

export function s3SourceConfigState(): S3SourceConfigState {
  try {
    return {
      configured: true,
      config: configuredS3SourceConfig()
    };
  } catch (error) {
    return {
      configured: false,
      config: unconfiguredS3SourceConfig(),
      diagnostic: error instanceof Error ? error.message : String(error)
    };
  }
}

function configuredS3SourceConfig(): S3SourceConfig {
  const endpointValue = envValue("PLATFORM_S3_SOURCE_ENDPOINT", "S3_SOURCE_ENDPOINT");
  const region = envValue("PLATFORM_S3_SOURCE_REGION", "S3_SOURCE_REGION");
  const bucket = envValue("PLATFORM_S3_SOURCE_BUCKET", "S3_SOURCE_BUCKET");
  if (!endpointValue || !region || !bucket) {
    throw new Error("S3 source endpoint, region, and bucket require explicit connector configuration");
  }
  const endpoint = governedS3Endpoint(endpointValue);
  const prefix = envValue("PLATFORM_S3_SOURCE_PREFIX", "S3_SOURCE_PREFIX") ?? "";
  const accessKeyId = envValue(
    "PLATFORM_S3_SOURCE_ACCESS_KEY_ID",
    "S3_SOURCE_ACCESS_KEY_ID"
  );
  const secretAccessKey = envValue(
    "PLATFORM_S3_SOURCE_SECRET_ACCESS_KEY",
    "S3_SOURCE_SECRET_ACCESS_KEY"
  );
  if (!accessKeyId || !secretAccessKey) {
    throw new Error("S3 source requires explicit connector access key credentials");
  }
  const forcePathStyle = boolSetting(
    envValue("PLATFORM_S3_SOURCE_FORCE_PATH_STYLE", "S3_SOURCE_FORCE_PATH_STYLE"),
    isLoopbackS3Endpoint(endpoint)
  );
  return {
    endpoint,
    publicEndpoint: publicS3Endpoint(endpoint, bucket, prefix),
    region,
    bucket,
    prefix,
    accessKeyId,
    secretAccessKey,
    forcePathStyle,
    previewLimit: positiveNumber(
      envValue("PLATFORM_S3_SOURCE_PREVIEW_LIMIT", "S3_SOURCE_PREVIEW_LIMIT"),
      DEFAULT_PREVIEW_LIMIT
    ),
    authMode: "basic"
  };
}

function unconfiguredS3SourceConfig(): S3SourceConfig {
  return {
    endpoint: "",
    publicEndpoint: "",
    region: "",
    bucket: "",
    prefix: "",
    forcePathStyle: false,
    previewLimit: DEFAULT_PREVIEW_LIMIT,
    authMode: "none"
  };
}

function governedS3Endpoint(value: string): string {
  const endpoint = new URL(value);
  if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && isLoopbackS3Endpoint(endpoint.toString()))) {
    throw new Error("S3 source endpoint requires HTTPS outside loopback development");
  }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("S3 source endpoint must not embed credentials, query, or fragment");
  }
  return endpoint.toString().replace(/\/+$/, "");
}

export function isLoopbackS3Endpoint(value: string): boolean {
  const hostname = new URL(value).hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  return hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "127.0.0.1" || hostname === "::1";
}
