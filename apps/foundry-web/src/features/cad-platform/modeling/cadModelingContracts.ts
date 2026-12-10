import type {CadFaceLayout} from '#shared/cad-model-preview';

export type CadModelOpening = { kind: "door" | "window"; offset: number; width: number; sill: number; height: number };
export type CadObjectTransform = { location: [number, number, number]; rotation: [number, number, number]; scale: [number, number, number] };
export type CadWall = { id: string; kind: "wall"; start: [number, number]; end: [number, number]; base: number; height: number; thickness: number; openings?: CadModelOpening[]; transform?: CadObjectTransform };
export type CadSubtractiveCut =
  | { kind: "bore"; origin: [number, number, number]; axis: "x" | "y" | "z"; diameter: number; depth: number }
  | { kind: "slot"; origin: [number, number, number]; width: number; length: number; depth: number };
export type CadSlab = { id: string; kind: "slab"; x: number; y: number; base: number; width: number; depth: number; height: number; cuts?: CadSubtractiveCut[]; transform?: CadObjectTransform };
export type CadProfile = { id: string; kind: "profile_extrusion"; points: [number, number][]; base: number; height: number; cuts?: CadSubtractiveCut[]; transform?: CadObjectTransform };
export type CadPrimitiveKind = "cube" | "sphere" | "cylinder" | "cone" | "torus";
export type CadPrimitive = { id: string; kind: "primitive"; primitive: CadPrimitiveKind; size?: number; radius?: number; radius2?: number; depth?: number; minorRadius?: number; transform?: CadObjectTransform };
export type CadModelComponent = CadWall | CadSlab | CadProfile | CadPrimitive;
export type CadModelParameters = { units: "m"; composition?: "assembly"; components: CadModelComponent[] };
export type CadModelMesh = { id: string; vertices: [number, number, number][]; triangles: [number, number, number][]; faceLayout?:CadFaceLayout };
export type CadModelResult = {
  ok: true; backend: string | { name: string; version: string }; version: string;
  parameters: CadModelParameters; parts: CadModelMesh[]; componentMeshes: CadModelMesh[];
  geometry: { valid: boolean; solidCount: number; volumeM3: number; boundsMetres: number[] };
  components: { id: string; kind: string; geometry: { volumeM3: number } }[];
  step: string; brep: string; obj: string; modelDigest: string;
  engineeringValidated: false; source?: Record<string, unknown>;
};
export type CadModelCapabilities = { ok: boolean; ready: boolean; assemblyModels?: boolean; assemblyComponentLimit?: number; sourceKinds?: Array<'wall'|'profile_extrusion'|'circle_extrusion'>; sourceReadScopes?:Array<'layer'|'handle'>; backend?: { name: string; version: string }; error?: { message?: string } };
export type CadProjectDrawing = { fileId: string; resourceId: string; name: string; sha256: string; sizeBytes?: number };
export type CadSourceLine = { entityId: string; handle: string; fingerprint: string; entityType: string; layer: string; containerType: string; containerName: string;
  sourceProfile?:{closed:boolean;vertexCount:number;curved:boolean;hasWidth:boolean;horizontal:boolean};
  sourceCircle?:{horizontal:boolean};
  sourceGeometry?:{type:'LINE';coordinateSpace:'source_xyz';start:[number,number,number];end:[number,number,number]}
    |{type:'LWPOLYLINE';coordinateSpace:'source_ocs';points:Array<[number,number]>;closed:boolean;elevation:number;extrusion:[number,number,number]}
    |{type:'CIRCLE';coordinateSpace:'source_ocs';center:[number,number,number];radius:number;extrusion:[number,number,number]} };
export type CadSourceReadScope={layer?:string;handle?:string};
export type CadSourceLines = {
  readScope?:CadSourceReadScope;
  ok: true; source: { fileId: string; fileName: string; sourceSha256: string }; entities: CadSourceLine[];
  page: { offset?: number; nextOffset?: number | null; totalRows?: number; hasMore?: boolean; snapshotId?: string };
};
export type CadSourceModelInput = {
  file: CadProjectDrawing; selections: Pick<CadSourceLine, "entityId" | "handle" | "fingerprint">[];
  confirmedScaleToMeters: number; kind: "wall"|'profile_extrusion'|'circle_extrusion'; base: number; height: number; thickness?: number;
};
