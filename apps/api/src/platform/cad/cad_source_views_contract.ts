import {createHash} from 'node:crypto';
import type {CadQuantityExportEngineInput,CadQuantityExportIdentity} from './cad_quantity_export_contract.js';
export interface CadSourceViewSelection {frameLayer:string;titleLayer:string;layoutName:string;includeLineFrames?:boolean}
export interface CadSourceViewTitle {entityId:string;handle:string;text:string;plainText:string;layer:string;layoutName:string;nativeAnchor:number[];viewKindCandidate:string;viewKindConfirmed:false}
export interface CadSourceViewRectangle {entityId:string;handle:string;geometryJson:string;nativeCorners:number[][];titleEntityIds:string[];viewBoundaryConfirmed:false}
export interface CadSourceViewLineFrame {
 frameId:string;nativeCorners:number[][];titleEntityIds:string[];
 sourceLines:{entityId:string;handle:string;start:number[];end:number[]}[];viewBoundaryConfirmed:false;
}
export interface CadSourceViewResult {
 kind:'cad.source-view-candidates.v1';identity:CadQuantityExportIdentity;selection:CadSourceViewSelection;
 sourceSnapshots:{outlines:string;texts:string};sourceRows:{outlines:number;texts:number};contextInputSha256:string;
 titles:CadSourceViewTitle[];rectangles:CadSourceViewRectangle[];titleContainingRectangleCount:number;
 lineFrames?:CadSourceViewLineFrame[];
 coverage:{scope:'selected_source_layout_and_layers';sourceSelectionComplete:true;wholeDrawingViewInventoryComplete:false;blockDefinitionsExpanded:false};
 viewBoundaryConfirmed:false;scopeAdditive:false;quantityEligible:false;professionalBoqComplete:false;
}
export interface CadSourceViewsEnginePort {
 read(input:CadQuantityExportEngineInput & CadSourceViewSelection,signal:AbortSignal):Promise<CadSourceViewResult>;
}
const invalid=():never=>{throw Error('CAD source view receipt is inconsistent with the selected original source.');};
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:invalid();
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const text=(v:unknown,max=256):string=>typeof v==='string'&&Buffer.byteLength(v)<=max?v:invalid();
const count=(v:unknown,max=5000):number=>Number.isSafeInteger(v)&&Number(v)>=0&&Number(v)<=max?Number(v):invalid();
const anchor=(v:unknown):number[]=>Array.isArray(v)&&v.length===3&&v.every(x=>typeof x==='number'&&Number.isFinite(x))?[...v]:invalid();
const entityId=(v:unknown):string=>typeof v==='string'&&/^cad-entity:[a-f0-9]{32}$/u.test(v)?v:invalid();
const samePoint=(a:number[],b:number[])=>a.every((value,i)=>value===b[i]);
const frameId=(lines:CadSourceViewLineFrame['sourceLines'])=>'cad-view-line-frame:'+createHash('sha256').update(JSON.stringify(lines.map(line=>line.entityId))).digest('hex').slice(0,32);

/** Validate the projected LINE edges again at the operation boundary. */
export function projectCadSourceLineFrames(value:unknown,selection:CadSourceViewSelection,titleIds:ReadonlySet<string>,sourceCount:number):CadSourceViewLineFrame[]|undefined {
 if(!selection.includeLineFrames){if(value!==undefined)return invalid();return undefined;}
 if(!Array.isArray(value)||value.length>5000)return invalid();
 const seen=new Set<string>();
 return value.map(raw=>{
  const row=record(raw);
  if(row.viewBoundaryConfirmed!==false||!Array.isArray(row.nativeCorners)||row.nativeCorners.length!==4
   ||!Array.isArray(row.titleEntityIds)||!Array.isArray(row.sourceLines)||row.sourceLines.length<4||row.sourceLines.length>sourceCount)return invalid();
  const nativeCorners=row.nativeCorners.map(anchor),titleEntityIds=row.titleEntityIds.map(entityId);
  if(new Set(titleEntityIds).size!==titleEntityIds.length||titleEntityIds.some(id=>!titleIds.has(id))
   ||nativeCorners.some((p,i)=>p[2]!==nativeCorners[0]![2]||nativeCorners.slice(0,i).some(q=>samePoint(p,q))))return invalid();
  const directions=nativeCorners.map(([x,y],i)=>{
   const [nextX,nextY]=nativeCorners[(i+1)%4]!,dx=nextX!-x!,dy=nextY!-y!,length=Math.hypot(dx,dy);
   if(!Number.isFinite(length)||length<=1e-9)return invalid();
   return [dx/length,dy/length] as const;
  });
  if(directions.some(([x,y],i)=>{const [nextX,nextY]=directions[(i+1)%4]!;return Math.abs(x*nextX+y*nextY)>1e-8;}))return invalid();
  const covered=new Set<number>();
  const sourceLines=row.sourceLines.map(raw=>{
   const r=record(raw),start=anchor(r.start),end=anchor(r.end);
   const edge=nativeCorners.findIndex((p,i)=>{const q=nativeCorners[(i+1)%4]!;return samePoint(start,p)&&samePoint(end,q)||samePoint(start,q)&&samePoint(end,p);});
   if(edge<0)return invalid();covered.add(edge);
   return {entityId:entityId(r.entityId),handle:text(r.handle),start,end};
  }).sort((a,b)=>a.entityId.localeCompare(b.entityId));
  const id=frameId(sourceLines);
  if(covered.size!==4||new Set(sourceLines.map(line=>line.entityId)).size!==sourceLines.length||row.frameId!==id||seen.has(id))return invalid();
  seen.add(id);
  return {frameId:id,nativeCorners,titleEntityIds,sourceLines,viewBoundaryConfirmed:false};
 });
}
export function validateCadSourceViewIdentity(value:unknown):CadQuantityExportIdentity {
 const v=record(value);if(![v.sourceSha256,v.runtimeSha256,v.unitPolicySha256,v.kernelSha256].every(hash)||!['cad-scene.v1','cad-scene.v2'].includes(String(v.sceneVersion)))return invalid();
 return {sourceSha256:String(v.sourceSha256),runtimeSha256:String(v.runtimeSha256),unitPolicySha256:String(v.unitPolicySha256),kernelSha256:String(v.kernelSha256),sceneVersion:String(v.sceneVersion)};
}
export function sameCadSourceViewIdentity(a:CadQuantityExportIdentity,b:CadQuantityExportIdentity):boolean {
 return (Object.keys(a) as Array<keyof CadQuantityExportIdentity>).every(k=>a[k]===b[k]);
}
/** Project only source evidence; provider paths, tokens and arbitrary extras are not delivered. */
export function projectCadSourceViewResult(value:unknown,identity:CadQuantityExportIdentity,selection:CadSourceViewSelection):CadSourceViewResult {
 const v=record(value),actual=validateCadSourceViewIdentity(v.identity),selected=record(v.selection),rows=record(v.sourceRows),snapshots=record(v.sourceSnapshots),coverage=record(v.coverage),native=record(v.nativeCandidates);
 if(v.kind!=='cad.source-layout-view-candidates.v1'||!sameCadSourceViewIdentity(identity,actual)||Object.entries(selection).some(([k,x])=>selected[k]!==x)
  ||!hash(snapshots.outlines)||!hash(snapshots.texts)||!hash(v.contextInputSha256)||coverage.scope!=='selected_source_layout_and_layers'||coverage.sourceSelectionComplete!==true
  ||coverage.wholeDrawingViewInventoryComplete!==false||coverage.blockDefinitionsExpanded!==false
  ||['viewBoundaryConfirmed','scopeAdditive','quantityEligible','professionalBoqComplete'].some(k=>v[k]!==false))return invalid();
 const sourceRows={outlines:count(rows.outlines),texts:count(rows.texts)},drawingId='cad-drawing:'+identity.sourceSha256.slice(0,32);
 const entity=(row:Record<string,unknown>,layer:string)=>{
  if(typeof row.entityId!=='string'||!/^cad-entity:[a-f0-9]{32}$/u.test(row.entityId)||row.drawingId!==drawingId||row.layer!==layer||row.containerType!=='layout'||row.containerName!==selection.layoutName)return invalid();
  return {entityId:row.entityId,handle:text(row.handle)};
 };
 if(!Array.isArray(v.titles)||v.titles.length>sourceRows.texts)return invalid();
 const titles:CadSourceViewTitle[]=v.titles.map(raw=>{const t=record(raw),id=entity(t,selection.titleLayer);
  if(t.viewKindConfirmed!==false||t.viewAssociationConfirmed!==false||t.duplicateViewResolved!==false||t.installationMultiplier!==null
   ||!['plan','elevation','section','detail','system','schematic'].includes(String(t.viewKindCandidate)))return invalid();
  return {...id,text:text(t.text,1024*1024),plainText:text(t.plainText,1024*1024),layer:selection.titleLayer,layoutName:selection.layoutName,nativeAnchor:anchor(t.nativeAnchor),viewKindCandidate:String(t.viewKindCandidate),viewKindConfirmed:false};
 });
 const titleIds=new Set(titles.map(t=>t.entityId));if(titleIds.size!==titles.length)return invalid();
 if(native.schemaVersion!=='native-view-frame-candidates-v1'||native.drawingId!==drawingId||native.viewBoundaryConfirmed!==false||!Array.isArray(native.rectangleInventory)||!Array.isArray(native.candidates)
  ||count(native.rectangleCount)!==native.rectangleInventory.length||native.titleContainingRectangleCount!==native.candidates.length)return invalid();
 const project=(raw:unknown):CadSourceViewRectangle|CadSourceViewLineFrame=>{const r=record(raw),source=record(r.sourceRectangle);
  if(r.viewBoundaryConfirmed!==false||r.installationMultiplier!==null||!Array.isArray(r.nativeCorners)||r.nativeCorners.length!==4||!Array.isArray(r.containedTitles))return invalid();
  const ids=r.containedTitles.map(raw=>{const t=record(raw),found=titles.find(title=>title.entityId===t.entityId);if(!found||t.text!==found.text||t.plainText!==found.plainText||JSON.stringify(anchor(t.nativeAnchor))!==JSON.stringify(found.nativeAnchor))return invalid();return found.entityId;});
  if(new Set(ids).size!==ids.length)return invalid();
  const nativeCorners=r.nativeCorners.map(anchor);
  if(source.entityType==='LINE_FRAME_CANDIDATE'){
   if(!selection.includeLineFrames||source.drawingId!==drawingId||source.layer!==selection.frameLayer||source.containerType!=='layout'||source.containerName!==selection.layoutName
    ||!Array.isArray(source.sourceLines)||source.sourceLines.length<4||source.sourceLines.length>sourceRows.outlines)return invalid();
   const sourceLines=source.sourceLines.map(raw=>{
    const row=record(raw),id=entity(row,selection.frameLayer);
    if(row.entityType!=='LINE')return invalid();
    const geometry=record(JSON.parse(text(row.geometryJson,1024*1024)));
    return {...id,start:anchor(geometry.start),end:anchor(geometry.end)};
   }).sort((a,b)=>a.entityId.localeCompare(b.entityId));
   return {frameId:frameId(sourceLines),nativeCorners,titleEntityIds:ids,sourceLines,viewBoundaryConfirmed:false};
  }
  return {...entity(source,selection.frameLayer),geometryJson:text(source.geometryJson,1024*1024),nativeCorners,titleEntityIds:ids,viewBoundaryConfirmed:false};
 };
 const inventory=native.rectangleInventory.map(project),candidates=native.candidates.map(project);
 const key=(r:CadSourceViewRectangle|CadSourceViewLineFrame)=>'frameId' in r?r.frameId:r.entityId;
 const inventoryById=new Map(inventory.map(r=>[key(r),r]));
 const rectangles=inventory.filter((r):r is CadSourceViewRectangle=>!('frameId' in r));
 const lineFrameRows=inventory.filter((r):r is CadSourceViewLineFrame=>'frameId' in r);
 if(inventoryById.size!==inventory.length||new Set(candidates.map(key)).size!==candidates.length
  ||candidates.some(c=>!c.titleEntityIds.length||JSON.stringify(inventoryById.get(key(c)))!==JSON.stringify(c))
  ||inventory.filter(r=>r.titleEntityIds.length).length!==candidates.length||rectangles.length>sourceRows.outlines
  ||selection.includeLineFrames&&(selected.includeLineFrames!==true||native.lineJoinContract!=='exact_xyz_endpoints_same_domain_container_layer'||native.lineRectangleCount!==lineFrameRows.length||native.polylineRectangleCount!==rectangles.length))return invalid();
 const lineFrames=projectCadSourceLineFrames(selection.includeLineFrames?lineFrameRows:undefined,selection,titleIds,sourceRows.outlines);
 return {kind:'cad.source-view-candidates.v1',identity:actual,selection:{...selection},sourceSnapshots:{outlines:snapshots.outlines,texts:snapshots.texts},sourceRows,contextInputSha256:v.contextInputSha256,titles,rectangles,titleContainingRectangleCount:rectangles.filter(r=>r.titleEntityIds.length).length,...(lineFrames?{lineFrames}:{}),
  coverage:{scope:'selected_source_layout_and_layers',sourceSelectionComplete:true,wholeDrawingViewInventoryComplete:false,blockDefinitionsExpanded:false},viewBoundaryConfirmed:false,scopeAdditive:false,quantityEligible:false,professionalBoqComplete:false};
}
