import {readCadElectricalSchematicCandidates} from "./platform_core_runtime_cad_electrical_schematic.js";
import {readCadBoqSourceRows,type CadBoqPage} from "./platform_core_runtime_cad_boq.js";
type Row=Record<string,unknown>;

/** Select structured adapters from native properties. Unattributed diagrams
 * still expose literal, position-bearing text without inventing device rows. */
export async function cadInspectionElectricalReview(profiles:Row[],fetch:(table:"inserts"|"texts",offset:number,snapshot?:string)=>Promise<CadBoqPage>,expectedSha:string):Promise<Row>{
 const blocks=profiles.flatMap(profile=>Array.isArray(profile.blockUsage)?profile.blockUsage as Row[]:[]);
 const eplan=blocks.some(row=>typeof row.blockName==="string"&&row.blockName.startsWith("EPLSYM_"));
 const types=profiles.flatMap(profile=>Array.isArray(profile.entityTypeCounts)?profile.entityTypeCounts as Row[]:[]);
 const attributed=types.some(row=>row.entityType==='ATTRIB'&&Number(row.count)>0);
 const hasText=profiles.some(profile=>Number(profile.textEntityCount)>0)||types.some(row=>['TEXT','MTEXT','ATTRIB'].includes(String(row.entityType))&&Number(row.count)>0);
 if(!eplan&&!attributed&&!hasText)
  return {status:"not_read_no_qualified_electrical_profile",equipmentAbsenceEstablished:false};
 try{
  if(!/^[a-f0-9]{64}$/u.test(expectedSha))throw Error('Inspection/electrical source identity mismatch');
  const pages=new Map<string,Promise<CadBoqPage>>();
  const read=(table:'inserts'|'texts',offset:number,snapshot?:string)=>{
   const key=JSON.stringify([table,offset,snapshot]);let value=pages.get(key);
   if(!value){value=fetch(table,offset,snapshot).then(page=>{
    if(!eplan&&Number(page.page?.totalRows)>2000)throw Error('Native source table exceeds the bounded first-inspection window; query the selected source directly.');
    return page;
   });pages.set(key,value);}return value;
  };
  let sourceNativeText:Row|undefined;
  if(!eplan){
   const source=await readCadBoqSourceRows((offset,snapshot)=>read('texts',offset,snapshot),{rowSourceBinding:'drawingId'});
   if(source.sourceSha256!==expectedSha)throw Error('Inspection/electrical source identity mismatch');
   const seen=new Set<string>(),rows:unknown[][]=[];
   for(const [index,row]of source.rows.entries()){
    if(!['TEXT','MTEXT','ATTRIB'].includes(String(row.entityType)))continue;
    const text=typeof row.plainText==='string'?row.plainText:row.text;
    if(typeof text!=='string'||!text.trim())continue;
    if(typeof row.handle!=='string'||!row.handle||seen.has(row.handle))throw Error('Missing or duplicate native text handle');
    seen.add(row.handle);rows.push([index+1,row.handle,row.entityType,text,row.insertX??null,row.insertY??null,row.layer??null,row.containerName??null]);
   }
   sourceNativeText={schema:'cad-native-text-evidence-v1',sourceTable:'texts',sourceSha256:source.sourceSha256,snapshotId:source.snapshotId,
    sourceTableReadComplete:true,sourceTableRowCount:source.rows.length,nonemptyTextRowCount:rows.length,
    columns:['sourceRowNumber','handle','entityType','text','insertX','insertY','layer','containerName'],rows,
    coordinateUnits:'source_drawing_units',deviceOwnershipEstablished:false,physicalQuantityEstablished:false};
  }
  if(!eplan&&!attributed)return {status:'native_annotations_only',equipmentAbsenceEstablished:false,sourceNativeText};
  const result=await readCadElectricalSchematicCandidates((offset,snapshot)=>read("inserts",offset,snapshot),(offset,snapshot)=>read("texts",offset,snapshot));
  if(!/^[a-f0-9]{64}$/u.test(expectedSha)||result.sourceSha256!==expectedSha)throw Error("Inspection/electrical source identity mismatch");
  return {...result,status:Number(result.selectedSourceRowCount)>0?'read':'native_annotations_only',operation:"boq_candidates",returnedChecklistComplete:true,
   ...(sourceNativeText?{sourceNativeText}:{}),
   page:{offset:0,totalRows:result.lines.length,returnedRows:result.lines.length,nextOffset:null,snapshotId:result.snapshotId},
   blockedPage:{offset:0,totalRows:result.blocked.length,returnedRows:result.blocked.length,nextOffset:null,snapshotId:result.snapshotId}};
 }catch(error){return {status:"unavailable",equipmentAbsenceEstablished:false,error:error instanceof Error?error.message:"Electrical evidence read failed"};}
}
