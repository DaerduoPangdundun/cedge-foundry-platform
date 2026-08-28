import type { PlatformVectorIndex } from "./model_resources.js";
import type {
  PlatformStorageKernelReadSurfaceContract
} from "./platform_storage_kernel.js";

export type PlatformVectorStoreKind = "milvus";

export type PlatformVectorStoreMode = "standalone" | "cluster" | "managed";

export interface PlatformVectorStoreDescriptor {
  kind: PlatformVectorStoreKind;
  mode: PlatformVectorStoreMode;
  address: string;
  healthUrl?: string;
  defaultDatabase?: string;
}

export interface PlatformVectorStoreStatusResponse {
  ok: true;
  kind: "vector_store_status";
  generatedAt: string;
  store: PlatformVectorStoreDescriptor & {
    configured: boolean;
    ready: boolean;
    error?: string;
  };
  defaultIndexes: PlatformVectorIndex[];
  defaultIndexesError?: string;
}

export interface PlatformVectorStoreRecord {
  id: string;
  vector: number[];
  organizationId: string;
  spaceId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  indexId?: string;
  datasetId?: string;
  documentId?: string;
  chunkId?: string;
  text?: string;
  metadata?: Record<string, unknown>;
}

export interface PlatformVectorStoreUpsertRequest {
  collectionName?: string;
  dimension?: number;
  metricType?: "COSINE" | "IP" | "L2";
  records: PlatformVectorStoreRecord[];
}

export interface PlatformVectorStoreUpsertResponse {
  ok: true;
  kind: "vector_store_upsert";
  collectionName: string;
  dimension: number;
  upserted: number;
}

export interface PlatformVectorStoreSearchRequest {
  collectionName?: string;
  vector: number[];
  organizationId: string;
  spaceId: string;
  projectId: string;
  resourceId?: string;
  resourceIds?: string[];
  resourceType?: string;
  indexId?: string;
  datasetId?: string;
  limit?: number;
  metricType?: "COSINE" | "IP" | "L2";
}

export interface PlatformVectorStoreSearchResult {
  id: string;
  score: number;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  indexId?: string;
  datasetId?: string;
  documentId?: string;
  chunkId?: string;
  text?: string;
  metadata?: Record<string, unknown>;
}

export interface PlatformVectorStoreSearchResponse {
  ok: true;
  kind: "vector_store_search";
  collectionName: string;
  results: PlatformVectorStoreSearchResult[];
  storage?: PlatformVectorStoreStorageKernelMetadata;
}

export interface PlatformVectorStoreDeleteRequest {
  collectionName?: string;
  organizationId: string;
  spaceId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  indexId?: string;
  datasetId?: string;
  documentId?: string;
  chunkIds?: string[];
}

export interface PlatformVectorStoreDeleteResponse {
  ok: true;
  kind: "vector_store_delete";
  collectionName: string;
  deleted: number;
}

export type PlatformVectorStoreStorageReadSurfaceSource =
  | "vector_store_search";

export interface PlatformVectorStoreStorageReadSurfaceContract extends PlatformStorageKernelReadSurfaceContract {
  source: PlatformVectorStoreStorageReadSurfaceSource;
}

export interface PlatformVectorStoreStorageKernelMetadata {
  readSurface: PlatformVectorStoreStorageReadSurfaceContract;
}
