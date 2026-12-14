import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';

export type CadSourcePins = {expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string};
export type CadSourcePageInfo={snapshotId:string;offset:number;returnedRows:number;totalRows:number;nextOffset:number|null};
export const samePins=(a:CadSourcePins,b:CadSourcePins)=>Object.entries(a).every(([key,value])=>b[key as keyof CadSourcePins]===value);
export function sourceRecord(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid MCP CAD evidence');return value as Record<string,unknown>;}
function digest(value:unknown):string{if(typeof value!=='string'||!/^\w{64}$/u.test(value)||!/^[a-f0-9]+$/u.test(value))throw Error('Invalid MCP CAD digest');return value;}
export function readCadSourcePins(value:unknown):CadSourcePins{
  const result=sourceRecord(value);return {expectedCatalogSha256:digest(result.catalogSha256),expectedUnitPolicySha256:digest(result.unitPolicySha256),expectedEngineRevision:digest(sourceRecord(result.engine).revision)};
}
export function readSourcePage(value:unknown,projectId:string,file:CadProjectDrawing,table:string,offset:number,snapshotId?:string){
  const result=sourceRecord(value),body=sourceRecord(result.value),source=sourceRecord(body.source),page=sourceRecord(body.page);
  if(source.projectId!==projectId||source.resourceId!==file.resourceId||source.resourceType!=='upload-files'||source.fileId!==file.fileId||source.sourceSha256!==file.sha256
    ||body.table!==table||page.sourceSha256!==file.sha256||typeof page.snapshotId!=='string'||!page.snapshotId
    ||snapshotId!==undefined&&page.snapshotId!==snapshotId||page.offset!==offset||!Number.isSafeInteger(page.totalRows)||Number(page.totalRows)<offset
    ||!Array.isArray(body.fields)||!Array.isArray(body.records)||body.records.length>50||page.returnedRows!==body.records.length
    ||Number(page.totalRows)<offset+body.records.length||page.nextOffset!==(offset+body.records.length<Number(page.totalRows)?offset+body.records.length:null)
    ||!body.records.length&&page.nextOffset!==null)throw Error('MCP CAD evidence does not match the selected file or snapshot');
  const fields=body.fields.map(item=>{const field=sourceRecord(item);if(typeof field.name!=='string'||!field.name)throw Error('Invalid MCP CAD column');return {name:field.name};});
  if(new Set(fields.map(field=>field.name)).size!==fields.length)throw Error('Duplicate MCP CAD columns');
  const records=body.records.map(item=>{const row=sourceRecord(item);if(fields.some(field=>typeof row[field.name]!=='string'))throw Error('Invalid MCP CAD row');return row as Record<string,string>;});
  return {table,fields,records,page:page as CadSourcePageInfo,source,coverage:sourceRecord(body.coverage),
    ...(typeof body.ruleCatalogSha256==='string'?{ruleCatalogSha256:digest(body.ruleCatalogSha256)}:{})};
}

type SourceScan={
  client:Pick<ReturnType<typeof createPlatformMcpClient>,'call'>;
  projectId:string;file:CadProjectDrawing;pins:CadSourcePins;signal?:AbortSignal;assertOpen?:()=>void;
  table:'inserts'|'layers'|'layouts';fields:string[];limit:number;
};

/** Stream one immutable source table. Clients only publish accumulated results after a complete scan. */
export async function visitCadSourceRows(scan:SourceScan,visit:(row:Record<string,string>)=>void){
  const {client,projectId,file,pins,signal,assertOpen,table}=scan;
  let snapshot:string|undefined,total:number|undefined,offset=0;
  for(;;){
    assertOpen?.();signal?.throwIfAborted();
    const result=await client.call('platform.cad.query.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256,
      table,offset,limit:50,...(table==='inserts'?{fields:scan.fields}:{}),...(snapshot?{expectedSnapshotId:snapshot}:{})},{signal});
    assertOpen?.();signal?.throwIfAborted();
    const page=readSourcePage(result,projectId,file,table,offset,snapshot);
    if(!samePins(pins,readCadSourcePins(result))||!samePins(pins,readCadSourcePins(page.source))||
       total!==undefined&&page.page.totalRows!==total||page.page.totalRows>scan.limit||
       !scan.fields.every(name=>page.fields.some(f=>f.name===name)))throw Error('Source directory identity, fields or budget changed');
    for(const row of page.records)visit(row);
    if(page.page.nextOffset===null)return page.page.snapshotId;
    offset=page.page.nextOffset;snapshot=page.page.snapshotId;total=page.page.totalRows;
  }
}

export async function visitCadModelInserts(projectId:string,file:CadProjectDrawing,visit:(row:Record<string,string>)=>void,signal:AbortSignal){
  if(!file.sha256||!/\.(dwg|dxf)$/iu.test(file.name))throw Error('A versioned drawing is required');
  signal.throwIfAborted();
  const client=createPlatformMcpClient(projectId,{resourceId:file.resourceId,resourceType:'upload-files'});
  try{
    const pins=readCadSourcePins(await client.call('platform.cad.files.list.v1',{}, {signal}));
    const seen=new Set<string>(),drawingId='cad-drawing:'+file.sha256.slice(0,32);
    const fields=['drawingId','entityId','handle','blockName','containerName','columnCount','rowCount'];
    return await visitCadSourceRows({client,projectId,file,pins,signal,table:'inserts',fields,limit:20000},row=>{
      if(row.drawingId!==drawingId||!row.entityId||seen.has(row.entityId))throw Error('Inconsistent insert identity');
      seen.add(row.entityId);visit(row);
    });
  }finally{await client.dispose();}
}
