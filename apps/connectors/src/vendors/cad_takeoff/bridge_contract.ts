import type { CadProjectUnitPolicy } from "#shared/projects";

export type CadPreviewCacheEncoding = "gzip-members-v2";

export interface CadBridgeRequest {
  projectUnitPolicy?: CadProjectUnitPolicy;
  /** Internal execution context; never serialized to the native JSON protocol. */
  signal?: AbortSignal;
  deadlineAt?: number;
  operation: "probe" | "inspect" | "preview" | "preview_bundle" | "extract" | "context_evidence";
  /** Internal, in-memory candidate evidence. Does not approve or verify source identity. */
  contextCommand?: string;
  contextInput?: unknown;
  contextArguments?: string[];
  sourceRoot: string;
  artifactRoot: string;
  /** Packed scene contract; applies to DXF and canonical DWG. */
  sceneVersion?: "cad-scene.v1" | "cad-scene.v2";
  /** Internal consumer negotiation. Nonempty capabilities require explicit scene v2. */
  sourceDisplayCapabilities?: readonly "cad-source-explicit-opacity.v1"[];
  dwgreadPath?: string;
  file?: string;
  table?: string;
  fieldNames?: string[];
  filters?: Record<string, string | string[]>;
  limit?: number;
  /** Zero-based row position after applying filters. */
  offset?: number;
  /** Internal: retain a complete filtered projection only within native row/byte limits. */
  cacheCompleteRows?: boolean;
  /** Internal: an exclusively allocated process-owned projection cache entry. */
  previewCacheToken?: string;
  /** Internal trusted producer negotiation only; never a public operation option. */
  previewCacheEncoding?: CadPreviewCacheEncoding;
  /** Trusted complete quantity export only. Ordinary preview caches retain their own budget. */
  completeQuantityExport?: true;
  /** Internal DWG dispatch only. Reuse the source's canonical cache while writing private export rows. */
  dwgCanonicalCacheRoot?: string;
  /** Internal: half-open native row interval from a complete quantity projection. */
  completeQuantityRowRange?: {start:number;end:number};
  /** Internal service policy: prepare a disk projection only for explicit pagination. */
  cacheProjectionArtifact?: boolean;
  tables?: string[];
  tableLimits?: Record<string, number>;
  tableFieldNames?: Record<string, string[]>;
  timeoutSeconds?: number;
  canonicalSourceRoot?: string;
  canonicalFile?: string;
  canonicalClassCatalogFile?: string;
  /** Internal: stable post-promotion location represented by a staged extract response. */
  publishedCanonicalSourceRoot?: string;
  publishedCanonicalFile?: string;
  /** Internal: validate a freshly generated DWG canonical pair in this native pass. */
  validateCanonicalDwg?: boolean;
}

export interface CadBridgeSchemaField {
  name: string;
  type: string;
  origin?: string;
  sourceField?: string;
}

export interface CadBridgeArtifact {
  artifactId: string;
  kind: string;
  name: string;
  entityRef?: string;
  table?: string;
  path: string;
  uri: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
  rowCount?: number;
  schema?: CadBridgeSchemaField[];
}

/** JSON protocol shared by the connector and the native C++ runtime. */
export interface CadBridgeResponse {
  documentParseCount?: number;
  quantityExportFormat?: 'cad.quantity-string-cells.jsonl.v1';
  quantityExportByteLimitExceeded?: true;
  quantityExportPartitions?: Array<{start:number;end:number;sizeBytes:number}>;
  quantityExportRowRange?: {start:number;end:number;fullRowCount:number};
  contextCommand?: string;
  contextOutput?: string;
  evidenceAuthority?: string;
  ok: boolean;
  operation?: CadBridgeRequest["operation"];
  error?: {
    code?: string;
    message?: string;
    type?: string;
  };
  diagnostics?: string[];
  /** Native LINE scope evidence, also persisted in extraction manifests. */
  spaceAssemblyCoverage?: Record<string, unknown>;
  wallCandidateCoverage?: Record<string, unknown>;
  bridgeVersion?: string;
  runtimeLanguage?: string;
  schemaVersion?: string;
  dwgreadPath?: string | null;
  dwgreadReady?: boolean;
  dwgreadVersion?: string | null;
  nativeGeometryPath?: string | null;
  nativeGeometryReady?: boolean;
  nativeGeometryRequired?: boolean;
  nativeGeometryVersion?: string | null;
  documentBackendPolicy?: "canonical_dxf_step_mesh_and_gltf2" | "native_dxf_step_mesh_and_gltf2";
  degradedDocumentBackendAllowed?: boolean;
  supportedExtensions?: string[];
  tables?: string[];
  licenses?: Record<string, string>;
  table?: string;
  schema?: CadBridgeSchemaField[];
  rows?: string[][];
  /** Internal, optional complete projection for bounded cross-page reuse. */
  completeRows?: string[][];
  /** Internal: complete string-cell JSONL, never returned to public callers. */
  projectionArtifact?: CadPreviewProjectionArtifact;
  previews?: Record<string, CadBridgeResponse>;
  /** A completed DXF/DWG bundle may contain explicit unavailable table responses. */
  bundleComplete?: boolean;
  unavailableTables?: string[];
  /** Fields whose bundled projection failed; narrower requests may read independently. */
  failedFieldNames?: string[];
  rowCount?: number;
  drawingId?: string;
  sourceSha256?: string;
  manifestPath?: string;
  manifestUri?: string;
  manifestSha256?: string;
  artifacts?: CadBridgeArtifact[];
  normalizedArtifact?: CadBridgeArtifact | null;
  artifactRootFreeBytes?: number;
}

export type CadBridgeDispatch = (request: CadBridgeRequest) => Promise<CadBridgeResponse>;

export interface CadPreviewProjectionArtifactV1 {
  kind: "complete_native_preview_rows.v1";
  path: string;
  sha256: string;
  byteSize: number;
  rowCount: number;
}

export interface CadPreviewProjectionGzipMember {
  offset: number;
  byteSize: number;
  sha256: string;
  rowOffset: number;
  rowCount: number;
  uncompressedSha256: string;
  uncompressedBytes: number;
}
export interface CadPreviewProjectionGzipArtifact {
  kind: "complete_native_preview_rows.gzip.v2";
  path: string;
  sha256: string;
  byteSize: number;
  rowCount: number;
  uncompressedSha256: string;
  uncompressedBytes: number;
  members: CadPreviewProjectionGzipMember[];
}
export type CadPreviewProjectionArtifact = CadPreviewProjectionArtifactV1 | CadPreviewProjectionGzipArtifact;
