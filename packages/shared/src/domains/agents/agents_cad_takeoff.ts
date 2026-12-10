export const CAD_TAKEOFF_MEDIA_TYPE="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const CAD_TAKEOFF_MAX_BYTES=8*1024*1024;
export const CAD_TAKEOFF_KIND="cad.takeoff.final.v1";
export const CAD_TAKEOFF_DOWNLOAD_PATH="/api/mcp/cad/result";
export const CAD_SOURCE_COPY_EVIDENCE_KIND="cad.source-copy-evidence.v1";
export const CAD_SOURCE_COPY_EVIDENCE_MEDIA_TYPE="application/x-ndjson";
export const CAD_SOURCE_COPY_EVIDENCE_MAX_BYTES=128*1024*1024;
export type CadSourceCopyEvidenceSelection={handles:readonly string[];members:ReadonlyArray<readonly [rootEntityId:string,definitionHandle:string]>};

export function readCadEquipmentScheduleMark(value:string):string|undefined{
  const legacy=/^[A-Z]{1,8}-?\d{1,6}[A-Z]?$/iu.test(value);
  const segmented=/^[A-Z][A-Z0-9]{0,7}(?:[-_][A-Z0-9]{1,8}){1,3}$/i.test(value)&&/\d/u.test(value);
  if(legacy||segmented)return value.toUpperCase();
}

export function isCadPipeNominalBlockVariant(value:string):boolean{
  if(/^DN[ -]?[1-9]\d{0,4}$/u.test(value))return true;
  const nps=/^NPS[ -]?((?:[1-9]\d{0,3}|0)(?:\.\d{1,4})?)$/u.exec(value);
  return nps!==null&&Number(nps[1])>0;
}
