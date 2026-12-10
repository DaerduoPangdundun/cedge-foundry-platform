import {createHash} from "node:crypto";
export type CadVisualRow=Record<string,unknown>;
export type CadVisualSourcePage={records:CadVisualRow[];truncated:boolean;nextOffset?:number|null;snapshotId?:string;sourceSha256?:string};
export type CadVisualSourceQuery=(table:string,limit:number,offset?:number,snapshotId?:string)=>Promise<CadVisualSourcePage>;

/** Complete pinned pages are required. A first page cannot become a whole-drawing claim. */
export async function readCadVisualSourceIndex(query:CadVisualSourceQuery,sourceSha256:string,signal?:AbortSignal){
 const read=async(table:string,maxRows:number)=>{
  const rows:CadVisualRow[]=[],seen=new Set<string>();let offset=0,snapshot:string|undefined,bytes=0;
  for(let pageNumber=0;pageNumber<64;pageNumber++){
   signal?.throwIfAborted();const page=await query(table,200,offset,snapshot);signal?.throwIfAborted();
   if(page.sourceSha256&&page.sourceSha256!==sourceSha256)throw Error("Visual source page identity changed");
   if(snapshot&&page.snapshotId!==snapshot)throw Error("Visual source snapshot changed");
   snapshot??=page.snapshotId;
   if(!Array.isArray(page.records)||page.records.length>200)throw Error("Visual source page budget");
   for(const row of page.records){
    if(row.containerName!=="Model"||table==="entities"&&row.containerType!=="layout")throw Error("Visual source escaped model space");
    const handle=typeof row.handle==="string"?row.handle:"";
    if(!handle||seen.has(handle))throw Error("Visual source page repeated an entity");
    seen.add(handle);bytes+=Buffer.byteLength(JSON.stringify(row));rows.push(row);
   }
   if(rows.length>maxRows||bytes>6*1024*1024)throw Error("Visual complete-source evidence budget");
   if(!page.truncated)return {rows,snapshotId:snapshot,complete:true,bytes};
   if(!Number.isSafeInteger(page.nextOffset)||Number(page.nextOffset)!==offset+page.records.length||!page.records.length
       ||Number(page.nextOffset)<=offset||!snapshot)throw Error("Visual source continuation is not pinned");
   offset=Number(page.nextOffset);
  }
  throw Error("Visual source page count budget");
 };
 const geometry=await read("entities",12000),text=await read("texts",2000);
 return {geometry,text,sourceSha256};
}

/** Native detail selection is balanced by layer/type; every source row still reaches the raster. */
export function cadVisualContext(entities:CadVisualRow[],texts:CadVisualRow[],sourceSha256:string){
 const grouped=new Map<string,CadVisualRow[]>();
 const hash=(row:CadVisualRow)=>createHash("sha256").update(sourceSha256+":"+String(row.handle)).digest("hex");
 for(const row of entities){
  if(typeof row.geometryJson!=="string"||Buffer.byteLength(row.geometryJson)>4096)continue;
  const key=String(row.layer)+"\0"+String(row.entityType),group=grouped.get(key)??[];group.push(row);grouped.set(key,group);
 }
 const groups=[...grouped.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,rows])=>rows.sort((a,b)=>hash(a).localeCompare(hash(b))));
 const selected:CadVisualRow[]=[];let bytes=0;
 for(let round=0;selected.length<160;round++){
  let found=false;
  for(const group of groups){
   const row=group[round];if(!row)continue;found=true;
   const record={handle:row.handle,entityType:row.entityType,layer:row.layer,geometryJson:row.geometryJson},size=Buffer.byteLength(JSON.stringify(record));
   if(bytes+size<=40*1024&&selected.length<160){selected.push(record);bytes+=size;}
  }
  if(!found||round>=entities.length)break;
 }
 const sourceTexts:CadVisualRow[]=[];let textBytes=0,textShortened=false;
 for(const row of texts.slice(0,40)){
  const original=String(row.plainText||row.text||""),record={handle:row.handle,entityType:row.entityType,layer:row.layer,
   text:original.slice(0,400),insertX:row.insertX,insertY:row.insertY};
  textShortened||=original.length>400;const size=Buffer.byteLength(JSON.stringify(record));
  if(textBytes+size>8*1024)continue;sourceTexts.push(record);textBytes+=size;
 }
 const layerCounts=new Map<string,number>();
 for(const row of entities)layerCounts.set(String(row.layer),(layerCounts.get(String(row.layer))??0)+1);
 const layers=[...layerCounts].sort(([a],[b])=>a.localeCompare(b)).map(([layer,count])=>({layer,count}));
 if(layers.length>128)throw Error("Visual source layer-index budget");
 return {records:[...selected,...sourceTexts],geometryWitnesses:selected.length,textWitnesses:sourceTexts.length,
  geometryContextComplete:selected.length===entities.length,textContextComplete:sourceTexts.length===texts.length&&!textShortened,
  sourceIndex:{geometryRows:entities.length,textRows:texts.length,layers}};
}
