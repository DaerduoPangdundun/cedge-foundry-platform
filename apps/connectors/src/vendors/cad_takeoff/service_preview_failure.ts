import type { DataConnectionConnectorPreviewRecordsResponse } from "#shared/data-connection";
import type { CadBridgeResponse } from "./bridge_contract.js";

/** Keep an unavailable projection distinct from a successful zero-row query. */
export function cadPreviewFailure(
  base: Pick<DataConnectionConnectorPreviewRecordsResponse,"kind"|"generatedAt"|"connectorId"|"sourceTypeId">,
  result: CadBridgeResponse, target: string
): DataConnectionConnectorPreviewRecordsResponse & {sourceSha256?:string} {
  const message=result.error?.message??"CAD preview failed.";
  return {...base,ok:false,operation:"previewRecords",fields:[],rows:[],rowCount:0,masked:false,
    sourceSha256:result.sourceSha256,diagnostics:[
      {severity:"error",code:"cad.preview.failed",message,target},
      ...(result.error?.code==="cad.table_projection_failed"?
        [{severity:"error" as const,code:result.error.code,message,target}]:[])
    ]};
}
