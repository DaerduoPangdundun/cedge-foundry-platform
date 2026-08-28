import { createHash } from "node:crypto";
import type {
  DataConnectionSchemaField,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import {
  listObjects,
  objectPreviewSample,
  withS3Client,
  type S3ObjectPreviewSample
} from "./s3_connector_client.js";
import {
  S3_SOURCE_ID,
  S3_SYNC_ID,
  type S3SourceConfig
} from "./s3_connector_config.js";
import {
  publicBucketScope,
  publicPrefixScope
} from "../../catalog/public_connection_metadata.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";

const S3_PREVIEW_READ_CONCURRENCY = 8;

const S3_FIELDS: DataConnectionSchemaField[] = [
  { name: "Object Key", type: "PATH", origin: "S3", linked: 3, sourceField: "key" },
  { name: "Size Bytes", type: "NUMBER", origin: "S3", linked: 2, sourceField: "size" },
  { name: "Last Modified", type: "DATETIME", origin: "S3", linked: 2, nullable: true, sourceField: "lastModified" },
  { name: "Content Type", type: "MIME", origin: "S3", linked: 1, nullable: true, sourceField: "contentType" },
  { name: "Storage Class", type: "CHAR", origin: "S3", linked: 1, nullable: true, sourceField: "storageClass" },
  { name: "ETag", type: "CHAR", origin: "S3", linked: 1, nullable: true, sourceField: "etag" },
  { name: "Preview", type: "TEXT", origin: "S3", linked: 1, nullable: true, sourceField: "preview" },
  { name: "Bucket", type: "CHAR", origin: "S3", linked: 1, sourceField: "bucket" }
];

function snapshotId(kind: "schema" | "preview", sampledAt: string): string {
  return `${S3_SOURCE_ID}:${kind}:${sampledAt}`;
}

function digestValue(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

function boundedPreviewLimit(config: S3SourceConfig, request: DataConnectionSourcePreviewRequest): number {
  const requested = typeof request.limit === "number" && Number.isFinite(request.limit)
    ? request.limit
    : config.previewLimit;
  return Math.max(1, Math.min(50, requested));
}

function selectedFields(request: DataConnectionSourcePreviewRequest): DataConnectionSchemaField[] {
  const requested = new Set((request.fieldNames ?? []).map((field) => field.trim()).filter(Boolean));
  return S3_FIELDS
    .filter((field) => !requested.size || requested.has(field.name))
    .slice(0, 25);
}

function sampleValue(sample: S3ObjectPreviewSample, sourceField: string | undefined): string {
  switch (sourceField) {
    case "key":
      return sample.key;
    case "size":
      return sample.size;
    case "lastModified":
      return sample.lastModified;
    case "contentType":
      return sample.contentType;
    case "storageClass":
      return sample.storageClass;
    case "etag":
      return sample.etag;
    case "preview":
      return sample.preview;
    case "bucket":
      return sample.bucket;
    default:
      return "";
  }
}

export async function s3SourceSchemaSnapshot(
  generatedAt: string,
  config: S3SourceConfig
): Promise<DataConnectionSourceSchemaResponse> {
  return withS3Client(config, async (client) => {
    const listing = await listObjects(client, config, 1000);
    return {
      ok: true,
      kind: "data_connection_source_schema",
      generatedAt,
      sourceId: S3_SOURCE_ID,
      sourceName: "S3-compatible Object Storage",
      sampledAt: generatedAt,
      fields: S3_FIELDS,
      ...(listing.truncated ? {} : { rowCount: listing.objects.length }),
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId: snapshotId("schema", generatedAt),
        syncIds: [S3_SYNC_ID],
        ontologyDataSources: ["local-platform"],
        diagnostics: [
          publicBucketScope(config.bucket),
          publicPrefixScope(config.prefix),
          listing.truncated
            ? `Object schema snapshot sampled first ${listing.objects.length} objects; full object count is not computed during connector preview.`
            : `Object schema snapshot inspected ${listing.objects.length} objects.`
        ]
      }
    };
  });
}

export async function s3SourcePreviewSnapshot(
  generatedAt: string,
  config: S3SourceConfig,
  request: DataConnectionSourcePreviewRequest = {}
): Promise<DataConnectionSourcePreviewResponse> {
  const limit = boundedPreviewLimit(config, request);
  const selected = selectedFields(request);
  return withS3Client(config, async (client) => {
    const listing = await listObjects(client, config, limit);
    const objects = listing.objects;
    const samples = await mapWithConcurrency(
      objects,
      S3_PREVIEW_READ_CONCURRENCY,
      (object) => objectPreviewSample(client, config, object)
    );
    return {
      ok: true,
      kind: "data_connection_source_preview",
      generatedAt,
      sourceId: S3_SOURCE_ID,
      sourceName: "S3-compatible Object Storage",
      sampledAt: generatedAt,
      fields: selected,
      rows: samples.map((sample) => selected.map((field) => sampleValue(sample, field.sourceField))),
      rowCount: samples.length,
      masked: true,
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId: `${snapshotId("preview", generatedAt)}:${digestValue(JSON.stringify(request))}`,
        syncIds: [S3_SYNC_ID],
        ontologyDataSources: ["local-platform"],
        diagnostics: [
          publicBucketScope(config.bucket),
          publicPrefixScope(config.prefix),
          ...(listing.truncated ? [`Preview rows are truncated after ${objects.length} sampled objects.`] : []),
          "Text previews are range-limited and normalized for UI display."
        ]
      }
    };
  });
}
