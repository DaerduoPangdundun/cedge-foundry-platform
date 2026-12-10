import {readCadElectricalBomCandidates} from "./platform_core_runtime_cad_electrical_bom.js";
import {readCadElectricalTextBomCandidates} from "./platform_core_runtime_cad_electrical_text_bom.js";
import type {CadBoqPage} from "./platform_core_runtime_cad_boq.js";

type Row=Record<string,unknown>;
/** Native table signatures select a parser; user wording never selects this attachment. */
export async function cadInspectionPartsList(profiles:Row[],fetch:(table:"inserts"|"texts",offset:number,snapshot?:string)=>Promise<CadBoqPage>,expectedSha:string):Promise<Row>{
  const blocks=profiles.flatMap(profile=>Array.isArray(profile.blockUsage)?profile.blockUsage as Row[]:[]);
  const words=profiles.flatMap(profile=>Array.isArray(profile.annotationVocabulary)?profile.annotationVocabulary as Row[]:[])
    .map(row=>String(row.text??"").trim());
  const eplan=blocks.some(row=>row.blockName==="EPLFORMDATA");
  const textTable=["BOM REF","QTY","ITEM","MANUFACTURER","PART NUMBER"].every(word=>words.includes(word));
  if(!eplan&&!textTable)return {status:"not_read_no_supported_table_signature",tableAbsenceEstablished:false};
  try{
    const result=eplan?await readCadElectricalBomCandidates((offset,snapshot)=>fetch("inserts",offset,snapshot))
      :await readCadElectricalTextBomCandidates((offset,snapshot)=>fetch("texts",offset,snapshot));
    if(!/^[a-f0-9]{64}$/.test(expectedSha)||result.sourceSha256!==expectedSha)throw Error("Inspection/BOM source identity mismatch");
    return {...result,status:"read",operation:"boq_candidates",page:{offset:0,totalRows:result.lines.length,returnedRows:result.lines.length,nextOffset:null,snapshotId:result.snapshotId},
      blockedPage:{offset:0,totalRows:result.blocked.length,returnedRows:result.blocked.length,nextOffset:null,snapshotId:result.snapshotId},returnedChecklistComplete:true};
  }catch(error){return {status:"unavailable",tableAbsenceEstablished:false,error:error instanceof Error?error.message:"Source parts-list read failed"};}
}
