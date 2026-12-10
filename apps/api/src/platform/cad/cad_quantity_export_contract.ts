import type {CadProjectUnitPolicy} from '#shared/projects';
export const CAD_QUANTITY_PARQUET_MEDIA_TYPE = 'application/vnd.apache.parquet';
export const CAD_QUANTITY_RESULT_MEDIA_TYPES = ['application/x-ndjson',CAD_QUANTITY_PARQUET_MEDIA_TYPE] as const;
export type CadQuantityResultMediaType = typeof CAD_QUANTITY_RESULT_MEDIA_TYPES[number];
export const isCadQuantityResultMediaType = (value:unknown):value is CadQuantityResultMediaType =>
  CAD_QUANTITY_RESULT_MEDIA_TYPES.some(type=>type===value);
export interface CadQuantityExportReceipt {
  kind:'cad.complete-quantity-export.v1';format:'cad.quantity-string-cells.jsonl.v1';
  schema:Array<{name:string;type:string}>;unitPolicySha256:string;sceneVersion:string;
  sourceSha256:string;
  /** Native toolchain digest, not the provider release buildId. */
  runtimeSha256:string;sha256:string;sizeBytes:number;rowCount:number;
}
export interface CadQuantityExportIdentity {
  sourceSha256:string;runtimeSha256:string;unitPolicySha256:string;sceneVersion:string;kernelSha256:string;
}
export interface CadQuantityExportEngineInput {
  fileName:string;content:Buffer;projectUnitPolicy:CadProjectUnitPolicy|null;authorize:()=>Promise<void>;
}
export interface CadCompleteProjectionEnginePort<Receipt> {
  preflight(input:CadQuantityExportEngineInput,signal:AbortSignal):Promise<CadQuantityExportIdentity>;
  consume<T>(input:CadQuantityExportEngineInput & {identity:CadQuantityExportIdentity},
    consumer:(output:{metadata:Receipt;chunks:AsyncIterable<Uint8Array>;validateBeforePublish:()=>Promise<void>})=>Promise<T>,signal:AbortSignal):Promise<T>;
}
export interface CadQuantityExportEnginePort extends CadCompleteProjectionEnginePort<CadQuantityExportReceipt> {
  /** Native wire remains a verified row stream. This selects the durable client artifact. */
  deliveryFormat?: 'parquet';
}
