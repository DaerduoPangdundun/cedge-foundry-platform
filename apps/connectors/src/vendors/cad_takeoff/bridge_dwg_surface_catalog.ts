import type { CadSurfaceSabEvidence, CadInlineModelerSabRecord } from "./bridge_dwg_surface_sab.js";
import type { CadSurfaceSourceAppearance } from "./bridge_dwg_surface_appearance.js";

export interface CadInlineModelerCatalog {
  readonly schemaVersion:"cad-dwg-inline-modeler-payloads-v1";readonly scope:"indexed_objects";
  readonly storageDomain:"inline_object";readonly eligibleSourceVersion:"AC1024";
  readonly producerDwgVersion:number;readonly sceneComplete:false;readonly quantityEligible:false;
  readonly pins:CadSurfaceSabEvidence["pins"];readonly surfaceProofSha256:string;
  readonly records:readonly Readonly<CadInlineModelerSabRecord>[];
}

export interface CadOriginalSurfacePayload {
  readonly sourceAppearance?: Readonly<CadSurfaceSourceAppearance>;
  readonly entityType:string; readonly classId:number; readonly handle:string;
  readonly ownerHandle:string; readonly layerHandle:string; readonly sourceObjectIndex:number;
  readonly sourceObjectSize:number; readonly sourceEntityMode:0|1|2|null;
  readonly acdsDataIndex:number; readonly acdsOffset:number;
  readonly acisDataBytes:number; readonly acisDataFormat:"sab";
  readonly acisDataSha256:string; readonly acisDataHex:string;
  readonly quantityEligible:false;
}

export interface CadOriginalSurfaceCatalog {
  readonly schemaVersion:"cad-dwg-original-surface-payloads-v1"|"cad-dwg-original-surface-payloads-v2";
  readonly scope:"indexed_objects"; readonly sceneComplete:false; readonly quantityEligible:false;
  readonly pins:CadSurfaceSabEvidence["pins"];
  readonly surfaceProofSha256:string; readonly acdsBytes:number;
  readonly records:readonly Readonly<CadOriginalSurfacePayload>[];
}
