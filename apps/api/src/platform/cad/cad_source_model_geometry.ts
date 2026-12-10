import type {CadEnginePort} from "./cad_contract.js";
import {nativePrimitiveVisibility} from "./quantities/native_quantity_visibility.js";
import {readBuildingWallUnits} from "./quantities/building_quantity_walls.js";

export type CadModelGeometryRow=Record<string,string>;
export type CadModelGeometryQuery=Parameters<CadEnginePort["query"]>[0]["query"];
export type CadModelGeometryRead=(query:CadModelGeometryQuery)=>ReturnType<CadEnginePort["query"]>;
export type CadModelPoint=[number,number,number];
export type CadModelStraightStroke={row:CadModelGeometryRow;points:[CadModelPoint,CadModelPoint];length:number};
export type CadModelCircle={row:CadModelGeometryRow;centerRaw:CadModelPoint;radiusRaw:number};
export const finiteModelPoint=(point:unknown):point is CadModelPoint=>Array.isArray(point)&&point.length===3&&point.every(Number.isFinite);
const entityFields=["drawingId","entityId","handle","ownerHandle","containerName","containerType","layer","entityType"];
const identityFields=entityFields.filter(field=>field!=="ownerHandle");

export function cadModelLayersOnPage(records:CadModelGeometryRow[],filters:Record<string,string|string[]>|undefined,
    entityTypes:readonly string[],eligible:(layer:string)=>boolean){
  const selected=Object.entries(filters??{});
  if(selected.some(([key])=>!["layer","entityType","containerName","containerType"].includes(key)))return [];
  return [...new Set(records.flatMap(row=>entityTypes.includes(row.entityType??"")&&row.containerType==="layout"&&
    row.containerName==="Model"&&row.layer&&!row.layer.includes("|")&&eligible(row.layer)&&
    selected.every(([field,match])=>(Array.isArray(match)?match:[match]).includes(row[field]!))?[row.layer]:[]))];
}

export function readCadModelStraightStroke(row:CadModelGeometryRow,measured:number):CadModelStraightStroke|undefined{
  const geometry=JSON.parse(row.geometryJson||"null");
  const points:unknown=geometry?.type==="LINE"&&row.entityType==="LINE"?[geometry.start,geometry.end]:
    geometry?.type==="LWPOLYLINE"&&row.entityType==="LWPOLYLINE"&&geometry.closed===false&&geometry.extrusion===undefined&&
      Number.isFinite(geometry.elevation)&&Array.isArray(geometry.points)&&geometry.points.length>=2&&
      geometry.points.every((p:Record<string,unknown>)=>p?.bulge===0&&!p.startWidth&&!p.endWidth)?
      geometry.points.map(({x,y}:{x:number;y:number})=>[x,y,geometry.elevation]):undefined;
  if(!Array.isArray(points)||!points.every(finiteModelPoint))return;
  const a=points[0]!,b=points.at(-1)!,dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if(!Number.isFinite(length)||length<=0||!Number.isFinite(measured)||Math.abs(length-measured)>length*1e-6)return;
  // A multi-vertex straight stroke keeps its authored extent. Bent, reversed
  // and non-planar intermediate segments cannot be replaced with their chord.
  const ux=dx/length,uy=dy/length,tolerance=length*1e-8;
  let last=-Infinity;
  for(const p of points){
    const x=p[0]-a[0],y=p[1]-a[1],station=x*ux+y*uy;
    if(p[2]!==a[2]||!Number.isFinite(station)||station<=last||Math.abs(y*ux-x*uy)>tolerance)return;
    last=station;
  }
  return {row,points:[a,b],length};
}

export function readCadModelCircle(row:CadModelGeometryRow,measured:number):CadModelCircle|undefined{
  const circle=JSON.parse(row.geometryJson||"null");
  if(circle?.type==="CIRCLE"&&circle.extrusion===undefined&&finiteModelPoint(circle.center)&&
    typeof circle.radius==="number"&&Number.isFinite(circle.radius)&&circle.radius>0&&
    Number.isFinite(measured)&&measured>0&&Math.abs(2*Math.PI*circle.radius-measured)<=measured*1e-6)
    return {row,centerRaw:circle.center,radiusRaw:circle.radius};
}

export async function readCompleteCadModelPage(read:CadModelGeometryRead,sha:string,query:CadModelGeometryQuery,rowBudget=200){
  const rows:CadModelGeometryRow[]=[];
  const filters=Object.entries(query.filters??{}).map(([field,match])=>[field,new Set(Array.isArray(match)?match:[match])] as const);
  let offset=0,snapshotId:string|undefined,totalRows:number|undefined;
  for(;;){
    const result=await read({...query,offset,limit:200,...(snapshotId?{expectedSnapshotId:snapshotId}:{})});
    const page=result.page,end=offset+result.rows.length;
    if(!result.ok||result.sourceSha256!==sha||!page||page.sourceSha256!==undefined&&page.sourceSha256!==sha||
      page.offset!==offset||!/^[A-Za-z0-9_.:-]{1,512}$/u.test(page.snapshotId)||snapshotId&&page.snapshotId!==snapshotId||
      page.returnedRows!==result.rows.length||result.rows.length>200||!Number.isSafeInteger(page.totalRows)||
      page.totalRows<end||page.totalRows>rowBudget||totalRows!==undefined&&page.totalRows!==totalRows||
      (page.nextOffset===null?end!==page.totalRows:end<=offset||end>=page.totalRows||page.nextOffset!==end))return;
    const fields=result.fields.map(field=>field.name);
    if(new Set(fields).size!==fields.length||query.fieldNames?.some(name=>!fields.includes(name))||
      result.rows.some(cells=>cells.length!==fields.length||cells.some(cell=>typeof cell!=="string"||Buffer.byteLength(cell)>32768)))return;
    for(const cells of result.rows){
      const row=Object.fromEntries(fields.map((field,index)=>[field,cells[index]!]));
      if(row.drawingId!=="cad-drawing:"+sha.slice(0,32)||filters.some(([field,match])=>row[field]!==undefined&&!match.has(row[field]!)))return;
      rows.push(row);
    }
    if(page.nextOffset===null)return {snapshotId:page.snapshotId,rows};
    snapshotId=page.snapshotId;
    totalRows=page.totalRows;
    offset=page.nextOffset;
  }
}

function uniqueRows(rows:CadModelGeometryRow[],key:string){
  const index=new Map<string,CadModelGeometryRow|null>();
  for(const row of rows)if(row[key])index.set(row[key]!,index.has(row[key]!)?null:row);
  return index;
}

export async function readCadModelDimensionOwners(sha:string,read:CadModelGeometryRead,handles:string[]){
  if(!handles.length||handles.length>200)return;
  const page=await readCompleteCadModelPage(read,sha,{table:"entities",filters:{containerName:"Model",containerType:"layout",
    entityType:"DIMENSION",handle:handles},fieldNames:entityFields});
  if(page)return {snapshotId:page.snapshotId,byEntityId:uniqueRows(page.rows,"entityId")};
}

export function createCadModelGeometrySource(sha:string,read:CadModelGeometryRead){
  let layers:ReturnType<typeof readCompleteCadModelPage>|undefined;
  const readLayers=()=>layers??=readCompleteCadModelPage(read,sha,{table:"layers",fieldNames:["drawingId","name","isOff","isFrozen"]},2000);
  return {
    readLayers,
    async readDrawingUnits(){
      const page=await readCompleteCadModelPage(read,sha,{table:"drawings",fieldNames:["drawingId","sha256","unitSource","unitConflictDetected","inferredScaleToMeters"]});
      if(page?.rows.length!==1)return;
      return readBuildingWallUnits(page.rows[0]!,sha,page.snapshotId);
    },
    async readVisibleLengths(eligible:(name:string)=>boolean,entityType:string[],options?:
      {selectGeometryRow:(row:CadModelGeometryRow)=>boolean}|{selectGeometryRows:(rows:CadModelGeometryRow[])=>CadModelGeometryRow[]}){
      const list=await readLayers();
      const names=list?.rows.filter(row=>row.isOff==="false"&&row.isFrozen==="false"&&row.name&&!row.name.includes("|")&&eligible(row.name)).map(row=>row.name!);
      if(!names?.length||!options&&names.length>20||new Set(names).size!==names.length)return;
      const scope={containerName:"Model",containerType:"layout",entityType};
      const filters=options?scope:{...scope,layer:names};
      const geometry=await readCompleteCadModelPage(read,sha,{table:"entities",filters,fieldNames:[...entityFields,"geometryJson"]},options?4000:200);
      if(!geometry||!options&&!geometry.rows.length)return;
      const visibleLayers=new Set(names);
      const visibleRows=options?geometry.rows.filter(row=>visibleLayers.has(row.layer!)):geometry.rows;
      const selected=!options?visibleRows:'selectGeometryRows' in options
        ?options.selectGeometryRows(visibleRows):visibleRows.filter(options.selectGeometryRow);
      const byEntity=uniqueRows(geometry.rows,"entityId"),byHandle=uniqueRows(geometry.rows,"handle");
      const ledgerFilters=options?{...scope,handle:selected.map(row=>row.handle!)}:filters;
      if(options){
        const layerIndex=uniqueRows(list!.rows,"name");
        if(geometry.rows.some(row=>{
          const layer=layerIndex.get(row.layer!);
          return !layer||!["true","false"].includes(layer.isOff!)||!["true","false"].includes(layer.isFrozen!);
        })||selected.length>200||
          selected.some(row=>byHandle.get(row.handle!)!==row||byEntity.get(row.entityId!)!==row))return;
        if(!selected.length)return {geometrySnapshotId:geometry.snapshotId,visibilitySnapshotId:undefined,entries:[]};
      }
      const ledger=await readCompleteCadModelPage(read,sha,{table:"quantity_primitives",filters:{...ledgerFilters,quantityScope:"placed_entity",quantityKind:"length"},
        fieldNames:[...identityFields,"quantityScope","quantityKind","sourceValue","normalizedValue","evidenceJson"]});
      const visibility=uniqueRows(ledger?.rows??[],"entityId");
      let witnessedRows=0;
      const entries=selected.flatMap(row=>{
        const proof=visibility.get(row.entityId!);
        if(!proof||!row.ownerHandle||!/^[0-9a-f]{1,32}$/iu.test(row.handle??"")||!/^cad-entity:[a-f0-9]{32}$/u.test(row.entityId??"")||
          byEntity.get(row.entityId!)!==row||byHandle.get(row.handle!)!==row||identityFields.some(field=>row[field]!==proof[field]))return [];
        const source=nativePrimitiveVisibility(proof,sha);
        if(source?.status==="source_visible"||source?.status==="source_hidden")witnessedRows++;
        const length=Number(source?.sourceVisible?.sourceValue);
        return source?.status==="source_visible"&&Number.isFinite(length)&&length>0?[{row,length,primitiveCount:source.visibleSourcePrimitiveContributions}]:[];
      });
      if(options&&witnessedRows!==selected.length)return;
      return {geometrySnapshotId:geometry.snapshotId,visibilitySnapshotId:ledger?.snapshotId,entries};
    },
  };
}
export type CadModelGeometrySource=ReturnType<typeof createCadModelGeometrySource>;
