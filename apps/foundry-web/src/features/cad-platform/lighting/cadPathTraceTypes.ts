import type {CadMaterialLibrary} from '../materials/cadMaterialLibrary';
import type {CadModelMaterials} from '../modeling/cadModelMaterials';
import type {CadFaceLayout} from '#shared/cad-model-preview';
import type {CadModelFaceMaterials} from '../modeling/cadModelFaceMaterials';
import type {CadSceneCamera} from '../viewport/cadViewportSceneSettings';
import type {CadDisplacementRequest} from '../viewport/cadDisplacementMesh';
import type {CadLightVector, CadSceneLighting} from './cadSceneLighting';

export const cadPathTraceLimits = {
  faces: 1_000_000, vertices: 3_000_000, width: 4096, pixels: 4096 * 2160, samples: 512, bounces: 12,
} as const;

export type CadPathTraceMesh = Readonly<{
  id: string;
  nativeMeshId?: string;
  lightObjectId?: string;
  positions: Float32Array;
  normals?: Float32Array;
  indices?: Uint8Array | Uint16Array | Uint32Array;
  first: number;
  count: number;
  world: readonly number[];
  normalMatrix: readonly number[];
  opacity: number;
  faceLayout?:CadFaceLayout;
}>;

export type CadPathTraceScene = Readonly<{
  meshes: readonly CadPathTraceMesh[];
  vertices: number;
  faces: number;
  origin: CadLightVector;
  viewportCamera: CadSceneCamera;
  sceneCamera?: CadSceneCamera;
  aspect: number;
  lighting: CadSceneLighting;
  assignments?: CadModelMaterials;
  faceMaterials?: CadModelFaceMaterials;
  library?: CadMaterialLibrary;
  adaptiveDisplacement?: CadDisplacementRequest;
}>;

export type CadPathTraceOptions = Readonly<{
  camera: 'viewport' | 'scene'; width: number; height: number; samples: number; bounces: number; denoise: boolean;
  adaptive?: boolean;
  lightGroupPasses?: boolean;
}>;

export type CadPathTraceRequest = {scene: CadPathTraceScene; options: CadPathTraceOptions};
export const cadPathTraceCamera=(scene:CadPathTraceScene, options:CadPathTraceOptions)=>
  options.camera==='scene'&&scene.sceneCamera?scene.sceneCamera:scene.viewportCamera;

export type CadPathTraceReply =
  | {kind: 'frame'; width: number; height: number; samples: number; pixels: Uint8ClampedArray<ArrayBuffer>;
      subdivision?:{faces:number;reduced:boolean}; done?:boolean; averageSamples?:number;
      lightGroups?:{ungrouped:Float32Array<ArrayBuffer>;groups:readonly {name:string;film:Float32Array<ArrayBuffer>}[]; scale:number}}
  | {kind: 'failed'; reason: 'limit' | 'asset' | 'scene' | 'engine' | 'displacementPreparing' | 'displacementFailed'};

export class CadPathTraceError extends Error {
  constructor(readonly reason: Extract<CadPathTraceReply, {kind: 'failed'}>['reason']) {
    super(`Unable to render the CAD scene (${reason}).`);
  }
}
