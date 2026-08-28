import { Buffer } from "node:buffer";
import {
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  type S3Client
} from "@aws-sdk/client-s3";
import type { DataConnectionStatus } from "#shared/data-connection";
import {
  CONFIGURED_AT_RUNTIME_LABEL,
  publicBucketScope,
  publicPrefixScope,
  publicRuntimeEndpoint
} from "../../catalog/public_connection_metadata.js";
import { isLoopbackS3Endpoint, type S3SourceConfig } from "./s3_connector_config.js";
import { createBoundedPlatformS3Client } from "../../../core/persistence/platform_s3_client.js";

export interface S3HealthProbe {
  status: DataConnectionStatus;
  configured: boolean;
  summary: string;
  diagnostics: string[];
  rowCount?: number;
  sampledObjectCount?: number;
  truncated?: boolean;
}

export interface ListedObject {
  Key?: string;
  Size?: number;
  LastModified?: Date;
  ETag?: string;
  StorageClass?: string;
}

export interface S3ObjectListPage {
  objects: ListedObject[];
  truncated: boolean;
  nextContinuationToken?: string;
}

export interface S3ObjectPreviewSample {
  key: string;
  size: string;
  lastModified: string;
  contentType: string;
  storageClass: string;
  etag: string;
  preview: string;
  bucket: string;
}

export const S3_OBJECT_PREVIEW_MAX_BYTES = 2_048;

export function createS3Client(config: S3SourceConfig): S3Client {
  if (config.authMode !== "basic" || !config.accessKeyId || !config.secretAccessKey) {
    throw new Error("S3 source requires explicitly configured access key credentials");
  }
  return createBoundedPlatformS3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey
    }
  });
}

export async function withS3Client<T>(config: S3SourceConfig, fn: (client: S3Client) => Promise<T>): Promise<T> {
  const client = createS3Client(config);
  try {
    return await fn(client);
  } finally {
    client.destroy();
  }
}

export async function listObjects(client: S3Client, config: S3SourceConfig, limit: number): Promise<S3ObjectListPage> {
  const objects: ListedObject[] = [];
  let continuationToken: string | undefined;
  do {
    const response = await client.send(new ListObjectsV2Command({
      Bucket: config.bucket,
      Prefix: config.prefix || undefined,
      MaxKeys: Math.min(1000, Math.max(1, limit - objects.length)),
      ContinuationToken: continuationToken
    }));
    for (const object of response.Contents ?? []) {
      if (object.Key) objects.push(object);
      if (objects.length >= limit) {
        return {
          objects,
          truncated: Boolean(response.IsTruncated || response.NextContinuationToken),
          ...(response.NextContinuationToken ? { nextContinuationToken: response.NextContinuationToken } : {})
        };
      }
    }
    continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
  } while (continuationToken && objects.length < limit);
  return { objects, truncated: false };
}

function clip(value: string, limit = 180): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > limit ? `${normalized.slice(0, limit - 3)}...` : normalized;
}

function contentTypeForKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith(".csv")) return "text/csv";
  if (lower.endsWith(".json")) return "application/json";
  if (lower.endsWith(".jsonl") || lower.endsWith(".ndjson")) return "application/x-ndjson";
  if (lower.endsWith(".txt") || lower.endsWith(".log")) return "text/plain";
  if (lower.endsWith(".md")) return "text/markdown";
  if (lower.endsWith(".xml")) return "application/xml";
  if (lower.endsWith(".parquet")) return "application/vnd.apache.parquet";
  return "application/octet-stream";
}

function isTextPreviewKey(key: string): boolean {
  return /\.(csv|json|jsonl|ndjson|txt|log|md|xml|yaml|yml)$/i.test(key);
}

async function boundedBodyToString(body: unknown, maxBytes: number): Promise<string> {
  if (!body) return "";
  if (typeof body === "string") {
    if (Buffer.byteLength(body, "utf8") > maxBytes) throw new Error(`S3 object preview exceeded ${maxBytes} bytes.`);
    return body;
  }
  if (body instanceof Uint8Array) {
    if (body.byteLength > maxBytes) throw new Error(`S3 object preview exceeded ${maxBytes} bytes.`);
    return Buffer.from(body).toString("utf8");
  }
  const asyncBody = body as AsyncIterable<Uint8Array | string>;
  if (typeof asyncBody[Symbol.asyncIterator] === "function") {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of asyncBody) {
      const bytes = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
      totalBytes += bytes.byteLength;
      if (totalBytes > maxBytes) throw new Error(`S3 object preview exceeded ${maxBytes} bytes.`);
      chunks.push(bytes);
    }
    return Buffer.concat(chunks, totalBytes).toString("utf8");
  }
  throw new Error("S3 object preview body is not a bounded byte stream.");
}

async function objectSample(client: S3Client, config: S3SourceConfig, key: string): Promise<string> {
  if (!isTextPreviewKey(key)) return "Non-text object preview skipped";
  const response = await client.send(new GetObjectCommand({
    Bucket: config.bucket,
    Key: key,
    Range: `bytes=0-${S3_OBJECT_PREVIEW_MAX_BYTES - 1}`
  }));
  return clip(await boundedBodyToString(response.Body, S3_OBJECT_PREVIEW_MAX_BYTES));
}

export async function objectPreviewSample(
  client: S3Client,
  config: S3SourceConfig,
  object: ListedObject
): Promise<S3ObjectPreviewSample> {
  const key = object.Key ?? "";
  const preview = key ? await objectSample(client, config, key).catch((error) => {
    const detail = error instanceof Error ? error.message : String(error);
    return `Preview unavailable: ${clip(detail, 90)}`;
  }) : "";
  return {
    key,
    size: typeof object.Size === "number" ? String(object.Size) : "",
    lastModified: object.LastModified instanceof Date ? object.LastModified.toISOString() : "",
    contentType: contentTypeForKey(key),
    storageClass: object.StorageClass ?? "",
    etag: object.ETag?.replace(/^"|"$/g, "") ?? "",
    preview,
    bucket: config.bucket
  };
}

export async function s3Health(config: S3SourceConfig): Promise<S3HealthProbe> {
  const publicEndpoint = publicRuntimeEndpoint(config.publicEndpoint);
  try {
    return await withS3Client(config, async (client) => {
      await client.send(new HeadBucketCommand({ Bucket: config.bucket }));
      const listing = await listObjects(client, config, 1000);
      const objectCountText = listing.truncated
        ? `sampled first ${listing.objects.length}+ objects`
        : `${listing.objects.length} objects`;
      return {
        status: "ready",
        configured: true,
        ...(listing.truncated ? {} : { rowCount: listing.objects.length }),
        sampledObjectCount: listing.objects.length,
        truncated: listing.truncated,
        summary: publicEndpoint === CONFIGURED_AT_RUNTIME_LABEL
          ? `S3-compatible object storage endpoint is reachable; ${objectCountText} under configured prefix.`
          : `Connected to ${publicEndpoint}; ${objectCountText} under configured prefix.`,
        diagnostics: [
          publicBucketScope(config.bucket),
          publicPrefixScope(config.prefix),
          ...(listing.truncated ? [`Object listing is truncated after ${listing.objects.length} sampled objects.`] : []),
          isLoopbackS3Endpoint(config.endpoint)
            ? "S3-compatible object storage endpoint is configured through the connector runtime."
            : "Using S3-compatible object storage endpoint."
        ]
      };
    });
  } catch (error) {
    return {
      status: "blocked",
      configured: false,
      summary: publicEndpoint === CONFIGURED_AT_RUNTIME_LABEL
        ? "Connector endpoint is configured but not reachable through the selected path."
        : `S3-compatible endpoint is not reachable: ${publicEndpoint}.`,
      diagnostics: [error instanceof Error ? error.message : String(error)]
    };
  }
}
