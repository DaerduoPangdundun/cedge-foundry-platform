import type { CadSceneCompletenessScope, CadSpatialEntity } from "#shared/agents";

export type CadPreviewArtifact = {
  version: "cad-scene.v1" | "cad-scene.v2";
  encoding: "gzip+base64" | "gzip";
  data?: string;
  payloadUrl?: string;
  payloadSha256?: string;
  drawingId: string;
  drawingSourceSha256: string;
  fileName: string;
  relativePath: string;
  modelEntityCount: number;
  reachableEntityCount: number;
  layerCount: number;
  blockCount: number;
  compressedBytes: number;
  uncompressedBytes: number;
  completenessScope: CadSceneCompletenessScope;
} & ({ kind: "cad_scene"; complete: true } | {
  kind: "cad_partial_scene"; complete: false; displayOnly: true; quantityEligible: false;
  partialReasonCode: "incomplete_source_geometry"; partialReasonSha256: string;
});

export type CadPreviewScene = {
  version: CadPreviewArtifact["version"];
  layers: string[];
  model: CadSpatialEntity[];
  blocks: [string, string, [number, number] | [number, number, number], CadSpatialEntity[]][];
  oleFrames?: unknown;
};

export type CadAreaBoundaryPresentation = {
  spaceId: string;
  sourceSha256: string;
  bounds: [number, number, number, number];
  rings: string[];
  closures: string[];
};

export type CadPreviewFocusResult = "found" | "partial" | "unavailable";
