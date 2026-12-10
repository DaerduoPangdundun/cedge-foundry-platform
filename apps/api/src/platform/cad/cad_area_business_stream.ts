import type {CadSourcePin} from './cad_contract.js';
import type {CadQuantityExportIdentity} from './cad_quantity_export_contract.js';
import {CAD_COMPLETE_AREA_FIELDS,validateCadAreaExportReceipt} from './cad_area_export_contract.js';
import {readCadAreaNativePages,type CadAreaNativeWindow} from './cad_area_native_stream.js';
import {fitsCadWorkerQuantityPageBudget} from './cad_result_budget.js';
import {BUILDING_AREA_TABLE,queryBuildingQuantityTable,buildingQuantityBusinessProjection,type NativeQuantityPage} from './quantities/building_quantity_native.js';
export const CAD_AREA_UNIT_FIELDS=Object.freeze(['drawingId','sha256','unitsCode','nativeInsUnits','unitSource','inferredScaleToMeters','declaredScaleToMeters','unitConflictDetected','unitConflictReason'] as const);

/** Job-local adapter only. Bootstrap pages must come from the same freshly
 * authorized source/policy; they are evidence, never cached authority. */
export function createCadAreaBusinessStream(input:{source:CadSourcePin;expected:CadQuantityExportIdentity;receipt:unknown;
 units:NativeQuantityPage;head:NativeQuantityPage;content:AsyncIterable<Uint8Array>;signal:AbortSignal;authorize:()=>Promise<void>}){
 const source=structuredClone(input.source),expected={...input.expected},receipt=validateCadAreaExportReceipt(input.receipt,expected);
 const units=structuredClone(input.units),head=structuredClone(input.head),signal=input.signal;
 if(source.sourceSha256!==expected.sourceSha256)throw Error('CAD area business source changed');
 for(const [page,table]of [[units,'drawings'],[head,'spaces']] as const){
  const m=page.cadNativeMetadata as Record<string,unknown>|undefined;
  if(!page.ok||page.sourceSha256!==expected.sourceSha256||!page.page||page.page.sourceSha256!==expected.sourceSha256||page.page.offset!==0
   ||page.page.returnedRows!==page.rows.length||typeof page.page.snapshotId!=='string'||!page.page.snapshotId.length
   ||!m||m.schemaVersion!=='cad-native-preview-metadata.v1'||m.sourceSha256!==expected.sourceSha256
   ||m.kernelSha256!==expected.kernelSha256||m.snapshotId!==page.page.snapshotId||m.table!==table)
   throw Error('CAD area business bootstrap source/runtime changed');
 }
 if(units.page!.totalRows!==1||units.rows.length!==1||units.page!.nextOffset!==null||units.fields.length!==CAD_AREA_UNIT_FIELDS.length
  ||units.fields.some((f,i)=>f.name!==CAD_AREA_UNIT_FIELDS[i])||head.page!.totalRows!==receipt.rowCount
  ||head.page!.nextOffset!==(receipt.rowCount>1?1:null)
  ||head.rows.length!==Math.min(1,receipt.rowCount)||head.fields.length!==23
  ||head.fields.some((f,i)=>f.name!==CAD_COMPLETE_AREA_FIELDS[i]))throw Error('CAD area business bootstrap schema/count changed');
 const iterator=readCadAreaNativePages({receipt,expected,content:input.content,signal});
 let pending:CadAreaNativeWindow|undefined,cursor=0,reading=false,closed=false,snapshot:string|undefined;
 const close=async()=>{closed=true;if(signal.aborted){void iterator.return(undefined).catch(()=>undefined);}else await iterator.return(undefined);};
 const read=async(offset:number,pin?:string)=>{
  if(closed||reading||offset!==cursor||(cursor>0&&pin!==snapshot)||(cursor===0&&pin!==undefined))throw Error('CAD area business continuation changed');
  reading=true;
  try {
   signal.throwIfAborted();await input.authorize();signal.throwIfAborted();
   if(!pending){const next=await iterator.next();if(next.done)throw Error('CAD area native stream ended before a business window');pending=next.value;}
   if(pending.offset!==cursor)throw Error('CAD area native window offset changed');
   if(cursor===0&&head.rows.length&&JSON.stringify(head.rows[0])!==JSON.stringify(pending.rows[0]))throw Error('CAD area native stream differs from its bootstrap head');
   let limit=Math.max(1,pending.rows.length);
   for(;;){
    const rows=pending.rows.slice(0,limit);
    const native:NativeQuantityPage={ok:true,sourceSha256:expected.sourceSha256,fields:receipt.schema.map(f=>({name:f.name})),rows,
     cadNativeMetadata:head.cadNativeMetadata,page:{sourceSha256:expected.sourceSha256,snapshotId:head.page!.snapshotId,offset:cursor,returnedRows:rows.length,
      totalRows:receipt.rowCount,nextOffset:cursor+rows.length<receipt.rowCount?cursor+rows.length:null}};
    const projected=await queryBuildingQuantityTable({sourceSha256:expected.sourceSha256,table:BUILDING_AREA_TABLE,offset:cursor,limit,
     ...(cursor?{expectedSnapshotId:pin,nativeSnapshotHint:head.page!.snapshotId}:{}),independentQueryResponses:true,
     query:async q=>{
      signal.throwIfAborted();
      if(q.table==='drawings'&&q.offset===0&&q.limit===1)return structuredClone(units);
      if(q.table!=='spaces'||q.offset!==cursor||q.limit!==limit||Object.keys(q.filters??{}).length
       ||q.expectedSnapshotId!==undefined&&q.expectedSnapshotId!==head.page!.snapshotId)throw Error('CAD area business requested an unbound native selection');
      return structuredClone(native);
     }});
    const value={source:structuredClone(source),...buildingQuantityBusinessProjection(projected)};
    if(!fitsCadWorkerQuantityPageBudget(value)){
     if(limit===1)throw Error('CAD area business row exceeds the existing worker evidence budget');limit=Math.max(1,Math.floor(limit/2));continue;
    }
    const nextCursor=cursor+rows.length,last=nextCursor===receipt.rowCount;
    if(last){const end=await iterator.next();if(!end.done)throw Error('CAD area native stream has data beyond its complete inventory');}
    await input.authorize();signal.throwIfAborted();
    cursor=nextCursor;snapshot=value.page.snapshotId;
    if(last){closed=true;pending=undefined;}
    else if(rows.length===pending.rows.length)pending=undefined;
    else pending={offset:cursor,totalRows:pending.totalRows,rows:pending.rows.slice(rows.length)};
    return value;
   }
  }catch(error){await close().catch(()=>undefined);throw error;}finally{reading=false;}
 };
 return {read,close};
}
