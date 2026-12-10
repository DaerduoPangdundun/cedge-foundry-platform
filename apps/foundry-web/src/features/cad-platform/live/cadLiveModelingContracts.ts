import type { CadModelResult } from "../modeling/cadModelingContracts";
import type {CadCameraPath} from "#shared/cad-camera-path";

export type CadLivePhase="waiting"|"validating"|"building"|"ready"|"failed";
export type CadLiveModel=Pick<CadModelResult,"parameters"|"geometry"|"parts"|"componentMeshes"|"backend"|"version"|"modelDigest"|"engineeringValidated">;
export type CadLiveEvent={sequence:number;status:CadLivePhase;at:string;message?:string};
export type CadLiveSnapshot={
  session:{liveSessionId:string;projectId:string;title:string;status:CadLivePhase;sequence:number;expiresAt:string;viewerPath:string;viewerUrl?:string;
    modelId?:string;modelDigest?:string;modelSequence?:number;cameraPath?:CadCameraPath};
  events:CadLiveEvent[];modelSha256?:string;model?:CadLiveModel;
};
