import type {CadMaterialChannelsOf, CadMaterialImage, CadMaterialSurface} from './cadMaterialLibrary';
import type {CadShaderProgram} from './cadShaderProgram';

export type CadMaterialPreviewRequest = {
  surface: CadMaterialSurface;
  images?: CadMaterialChannelsOf<CadMaterialImage>;
  graph?: CadShaderProgram;
  graphImages?: readonly (CadMaterialImage | undefined)[];
  size: number;
  yaw: number;
  pitch: number;
};
export type CadMaterialPreviewReply = {rgba: Uint8ClampedArray<ArrayBuffer>; size: number} | {error: true};
