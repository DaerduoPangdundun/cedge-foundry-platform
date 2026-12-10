import type {CadModelMesh,CadObjectTransform} from "../modeling/cadModelingContracts";

/** Independent endpoint pairs, already placed and expressed in metres. No implicit bridging or faces. */
export interface CadViewportLineSegments {
  readonly id: string;
  readonly vertices: readonly (readonly [number,number,number])[];
  /** Resolved RGB for presentation; never pass a source ACI/BYLAYER index here. */
  readonly color?: number;
}

/** Independent point positions in metres. Markers do not imply edges, surfaces or solids. */
export interface CadViewportPointSet {
  readonly id: string;
  readonly vertices: readonly (readonly [number,number,number])[];
  readonly color?: number;
}

/** Owned immutable display buffers. Positions/indices count toward the display budget;
 * normals and renderer edge/highlight allocations are additional memory. Never authoring data. */
export interface CadViewportBufferMesh {
 readonly id:string;
 /** Resolved display-only scalar; no source evidence or edit authority. */
 readonly surfaceOpacity?:number;
 readonly positions:Float32Array;
 readonly indices:Uint16Array|Uint32Array;
 readonly normals?:Float32Array;
 /** Optional worker-produced outline using the same vertex IDs. Explicit empty means no edges. */
 readonly edgeIndices?:Uint16Array|Uint32Array;
}

/** Display inputs already expressed in metres; no conversion, authority or solid/quantity claim. */
export interface CadViewportModel {
  readonly parts: readonly CadModelMesh[];
  readonly componentMeshes: readonly CadModelMesh[];
  readonly bufferMeshes?: readonly CadViewportBufferMesh[];
  readonly lineSegments?: readonly CadViewportLineSegments[];
  readonly pointSets?: readonly CadViewportPointSet[];
  readonly geometry: { readonly boundsMetres: readonly number[] };
  readonly parameters?: { readonly composition?: 'assembly'; readonly components: readonly { readonly id: string; readonly transform?:CadObjectTransform }[] };
}
