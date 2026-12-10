import type {CadReviewCoordinateFrame} from '#shared/applications';
import {readFreeApplicationDocumentRegion,readFreeApplicationPageDisplay,type FreeApplicationPageDisplayRequest,type FreeApplicationPageDisplayMetadata,type FreeApplicationDocumentRegionMetadata} from '../../free-application/documents/freeApplicationDocumentRegion';
import {drawingDocumentCoordinateFrame} from '../../free-application/documents/freeApplicationDrawingDocument';
import {cadReviewRasterImage} from './CadReviewRaster';
import type {CadComparisonLodTile} from './CadPreviewComparisonLod';
import type {CadPreparedPreviewEvidence} from './CadPreviewEvidence';
import type {CadNativePdfSelection} from './CadAnnotationGeometry';

type Bounds=[number,number,number,number];
export type CadPreviewDocumentRegionBinding={pageResultId:string;pageResultSha256:string;sourceSha256:string;frame:CadReviewCoordinateFrame;
 comparisonResultId:string;comparisonResultSha256:string;rowId:string;side:'primary'|'secondary';focusBounds:Bounds};
/** Display-only identity from one freshly reopened native query, not a new picking qualification. */
export type CadPreviewDocumentNativeQueryBinding={kind:'native-index-text';pageResultId:string;pageResultSha256:string;sourceSha256:string;frame:CadReviewCoordinateFrame;
 sourceResourceId:string;fileId:string;indexResultId:string;indexResultSha256:string;indexManifestSha256:string;parserProfile:string;canonicalPageFingerprint:string;
 queryResultId:string;queryResultSha256:string;recordId:string;ordinal:number;focusBounds:Bounds};
export type CadPreviewDocumentNativeQueryBoundsBinding=Omit<CadPreviewDocumentNativeQueryBinding,"kind"|"recordId"|"ordinal">&{kind:"native-index-query-bounds";recordId?:never;ordinal?:never};
type RegionBinding=CadPreviewDocumentRegionBinding|CadPreviewDocumentNativeQueryBinding|CadPreviewDocumentNativeQueryBoundsBinding;
export type CadLegacyPreviewDocumentRegion<B extends RegionBinding=RegionBinding>=Readonly<{key:string;binding:B;bounds:Bounds;
 read:(signal:AbortSignal)=>Promise<{bytes:Uint8Array<ArrayBuffer>;metadata:FreeApplicationDocumentRegionMetadata}>}>;
const issued=new WeakSet<object>();
export type CadPreviewDocumentPageDisplayBinding={pageResultId:string;pageResultSha256:string;sourceSha256:string;frame:CadReviewCoordinateFrame};
type PageDisplayPorts={read:(request:FreeApplicationPageDisplayRequest,signal:AbortSignal)=>Promise<{bytes:Uint8Array<ArrayBuffer>;metadata:FreeApplicationPageDisplayMetadata}>;revalidate:(signal:AbortSignal)=>Promise<void>};
export type CadPreviewDocumentPageDisplay=Readonly<{kind:'page-display';key:string;binding:Readonly<CadPreviewDocumentPageDisplayBinding>;context?:CadLegacyPreviewDocumentRegion;read:PageDisplayPorts['read'];revalidate:PageDisplayPorts['revalidate']}>;
export type CadPreviewDocumentRegion=CadLegacyPreviewDocumentRegion|CadPreviewDocumentPageDisplay;
export type CadPreviewDocumentPageDisplayTile={image:HTMLImageElement;metadata:FreeApplicationPageDisplayMetadata};
const pageDisplays=new WeakSet<object>();
const sha=(v:string)=>/^[a-f0-9]{64}$/u.test(v),uuid=(v:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(v);
const sameFrame=(a:CadReviewCoordinateFrame,b:CadReviewCoordinateFrame)=>a.coordinateSystem===b.coordinateSystem&&a.pageNumber===b.pageNumber&&a.pageFingerprint===b.pageFingerprint&&a.width===b.width&&a.height===b.height&&a.rotation===b.rotation&&a.cropBox.every((n,i)=>n===b.cropBox[i]);
const equalBounds=(a:readonly number[],b:readonly number[])=>a.length===4&&b.length===4&&a.every((n,i)=>n===b[i]);
function fail():never{throw new Error('The local original-page preview no longer matches its sealed source and focus.');}
/** A display context only: preserve the actual evidence bbox and fit a 128 pt neighbourhood around it. */
export function cadPreviewDocumentRegionBounds(focus:Bounds,frame:CadReviewCoordinateFrame,contextPoints=128):Bounds{
 if(!Array.isArray(focus)||focus.length!==4||!focus.every(Number.isFinite)||focus[0]>focus[2]||focus[1]>focus[3]
  ||![frame.width,frame.height].every(n=>Number.isFinite(n)&&n>0&&n<=1_000_000)||!Number.isFinite(contextPoints)||contextPoints<64||contextPoints>128)fail();
 const intersection:Bounds=[Math.max(0,focus[0]),Math.max(0,focus[1]),Math.min(frame.width,focus[2]),Math.min(frame.height,focus[3])];if(intersection[0]>intersection[2]||intersection[1]>intersection[3])fail();
 const width=Math.min(frame.width,Math.max(contextPoints,intersection[2]-intersection[0]+16)),height=Math.min(frame.height,Math.max(contextPoints,intersection[3]-intersection[1]+16));
 const x=Math.max(0,Math.min(frame.width-width,(intersection[0]+intersection[2]-width)/2)),y=Math.max(0,Math.min(frame.height-height,(intersection[1]+intersection[3]-height)/2));
 return [x,y,x+width,y+height];
}
/** Host-only capability. No iframe-supplied bounds, URLs or callbacks are accepted by the bridge. */
export function createCadPreviewDocumentRegion(binding:CadPreviewDocumentRegionBinding,read:CadLegacyPreviewDocumentRegion['read']):CadLegacyPreviewDocumentRegion<CadPreviewDocumentRegionBinding>{
 if(!uuid(binding.pageResultId)||!sha(binding.pageResultSha256)||!sha(binding.sourceSha256)||!uuid(binding.comparisonResultId)||!sha(binding.comparisonResultSha256)
  ||!/^pdf-revision:[a-f0-9]{64}$/u.test(binding.rowId)||!['primary','secondary'].includes(binding.side)||typeof read!=='function')fail();
 const copy=structuredClone(binding);copy.frame=drawingDocumentCoordinateFrame(copy.frame);const bounds=cadPreviewDocumentRegionBounds(copy.focusBounds,copy.frame);
 Object.freeze(copy.frame.cropBox);Object.freeze(copy.frame);Object.freeze(copy.focusBounds);Object.freeze(copy);Object.freeze(bounds);
 const value=Object.freeze({key:JSON.stringify([copy.pageResultId,copy.pageResultSha256,copy.sourceSha256,copy.frame,copy.comparisonResultId,copy.comparisonResultSha256,copy.rowId,copy.side,copy.focusBounds,bounds]),binding:copy,bounds,read});issued.add(value);return value;
}
/** The iframe supplies sealed references only; this issuer is called after Host query/source/frame validation. */
export function createCadPreviewDocumentNativeQueryRegion(binding:CadPreviewDocumentNativeQueryBinding,read:CadLegacyPreviewDocumentRegion['read']):CadLegacyPreviewDocumentRegion<CadPreviewDocumentNativeQueryBinding>{
 const identity=(v:string)=>typeof v==='string'&&v.length>0&&v.length<=200&&!/[\x00-\x1f\x7f]/u.test(v);
 if(binding.kind!=='native-index-text'||!uuid(binding.pageResultId)||!sha(binding.pageResultSha256)||!sha(binding.sourceSha256)
  ||!identity(binding.sourceResourceId)||!identity(binding.fileId)||!uuid(binding.indexResultId)||!sha(binding.indexResultSha256)||!sha(binding.indexManifestSha256)
  ||typeof binding.parserProfile!=='string'||!binding.parserProfile||binding.parserProfile.length>256||!sha(binding.canonicalPageFingerprint)
  ||!uuid(binding.queryResultId)||!sha(binding.queryResultSha256)||!/^pdf-text:[a-f0-9]{64}$/u.test(binding.recordId)
  ||!Number.isSafeInteger(binding.ordinal)||binding.ordinal<0||typeof read!=='function')fail();
 const copy=structuredClone(binding);copy.frame=drawingDocumentCoordinateFrame(copy.frame);const bounds=cadPreviewDocumentRegionBounds(copy.focusBounds,copy.frame);
 Object.freeze(copy.frame.cropBox);Object.freeze(copy.frame);Object.freeze(copy.focusBounds);Object.freeze(copy);Object.freeze(bounds);
 const value=Object.freeze({key:JSON.stringify([copy.kind,copy.pageResultId,copy.pageResultSha256,copy.sourceResourceId,copy.fileId,copy.sourceSha256,copy.frame,
  copy.indexResultId,copy.indexResultSha256,copy.indexManifestSha256,copy.parserProfile,copy.canonicalPageFingerprint,copy.queryResultId,copy.queryResultSha256,copy.recordId,copy.ordinal,copy.focusBounds,bounds]),binding:copy,bounds,read});issued.add(value);return value;
}
/** Display-only bounds from a freshly validated sealed query; no record or picking authority is issued. */
export function createCadPreviewDocumentNativeQueryBoundsRegion(binding:CadPreviewDocumentNativeQueryBoundsBinding,read:CadLegacyPreviewDocumentRegion['read']):CadLegacyPreviewDocumentRegion<CadPreviewDocumentNativeQueryBoundsBinding>{
 const identity=(v:string)=>typeof v==='string'&&v.length>0&&v.length<=200&&!/[\x00-\x1f\x7f]/u.test(v);
 if(binding.kind!=='native-index-query-bounds'||!uuid(binding.pageResultId)||!sha(binding.pageResultSha256)||!sha(binding.sourceSha256)
  ||!identity(binding.sourceResourceId)||!identity(binding.fileId)||!uuid(binding.indexResultId)||!sha(binding.indexResultSha256)||!sha(binding.indexManifestSha256)
  ||typeof binding.parserProfile!=='string'||!binding.parserProfile||binding.parserProfile.length>256||!sha(binding.canonicalPageFingerprint)
  ||!uuid(binding.queryResultId)||!sha(binding.queryResultSha256)||binding.recordId!==undefined||binding.ordinal!==undefined||typeof read!=='function')fail();
 const copy=structuredClone(binding);copy.frame=drawingDocumentCoordinateFrame(copy.frame);
 if(!Array.isArray(copy.focusBounds)||copy.focusBounds.length!==4||!copy.focusBounds.every(Number.isFinite)||copy.focusBounds[0]<0||copy.focusBounds[1]<0
  ||copy.focusBounds[0]>=copy.focusBounds[2]||copy.focusBounds[1]>=copy.focusBounds[3]||copy.focusBounds[2]>copy.frame.width||copy.focusBounds[3]>copy.frame.height)fail();
 const bounds=cadPreviewDocumentRegionBounds(copy.focusBounds,copy.frame);
 Object.freeze(copy.frame.cropBox);Object.freeze(copy.frame);Object.freeze(copy.focusBounds);Object.freeze(copy);Object.freeze(bounds);
 const value=Object.freeze({key:JSON.stringify([copy.kind,copy.pageResultId,copy.pageResultSha256,copy.sourceResourceId,copy.fileId,copy.sourceSha256,copy.frame,
  copy.indexResultId,copy.indexResultSha256,copy.indexManifestSha256,copy.parserProfile,copy.canonicalPageFingerprint,copy.queryResultId,copy.queryResultSha256,copy.focusBounds,bounds]),binding:copy,bounds,read});issued.add(value);return value;
}
export function prepareCadPreviewDocumentRegion(value:CadPreviewDocumentRegion|undefined,sourceSha256:string|undefined,frame:CadReviewCoordinateFrame|undefined,evidence:CadPreparedPreviewEvidence|null,
 nativeSelection?:CadNativePdfSelection,focusHandles?:readonly string[],competingFocus=false):CadLegacyPreviewDocumentRegion|null{
 if(value&&pageDisplays.has(value))value=prepareCadPreviewDocumentPageDisplay(value,sourceSha256,frame)?.context;
 if(!value||'kind' in value)return null;
 if(!issued.has(value)||!frame||value.binding.sourceSha256!==sourceSha256||!sameFrame(value.binding.frame,frame))return null;
 const b=value.binding;
 if('kind' in b){
  if(evidence||competingFocus||!nativeSelection||!sameFrame(nativeSelection.viewFrame,frame)
   ||nativeSelection.queryResultId!==b.queryResultId||nativeSelection.queryResultSha256!==b.queryResultSha256)return null;
  const expected={sourceSha256:b.sourceSha256,pageNumber:frame.pageNumber,pageFingerprint:b.canonicalPageFingerprint,indexResultId:b.indexResultId,
   indexResultSha256:b.indexResultSha256,indexManifestSha256:b.indexManifestSha256,parserProfile:b.parserProfile};
  for(const [key,v] of Object.entries(expected))if(nativeSelection.binding[key as keyof typeof expected]!==v||nativeSelection.model.binding[key as keyof typeof expected]!==v)return null;
  if(b.kind==='native-index-query-bounds')return focusHandles===undefined?value:null;
  if(focusHandles?.length!==1||focusHandles[0]!==b.recordId)return null;
  const ref=nativeSelection.sourceRefs.find(ref=>ref.recordId===b.recordId),row=ref?.nativeRecord;
  return ref&&ref.displayed&&row?.kind==='text'&&row.id===b.recordId&&row.ordinal===b.ordinal&&equalBounds(row.bounds,b.focusBounds)
   &&ref.sourceSha256===b.sourceSha256&&ref.pageNumber===frame.pageNumber&&ref.pageFingerprint===frame.pageFingerprint&&ref.indexResultId===b.indexResultId
   &&ref.indexResultSha256===b.indexResultSha256&&ref.indexManifestSha256===b.indexManifestSha256?value:null;
 }
 if(!evidence)return null;
 const id=b.rowId+':'+b.side,box=evidence.boxes.find(x=>x.id===id);return evidence.focusId===id&&box&&equalBounds(box.bounds,b.focusBounds)?value:null;
}
/** Validate with the existing sealed region reader again at the shared-renderer boundary, then decode a disposable PNG. */
export async function cadPreviewDocumentRegionImage(region:CadLegacyPreviewDocumentRegion,signal:AbortSignal):Promise<{image:HTMLImageElement;metadata:FreeApplicationDocumentRegionMetadata}>{
 if(!issued.has(region))fail();signal.throwIfAborted();const rendered=await region.read(signal);signal.throwIfAborted();
 if(!(rendered.bytes instanceof Uint8Array)||rendered.bytes.byteLength>6*1024*1024)fail();const raw=JSON.stringify(rendered.metadata);if(raw.length>4096)fail();
 const response=new Response(new Uint8Array(rendered.bytes),{status:200,headers:{'Content-Type':'image/png','Content-Length':String(rendered.bytes.byteLength),'X-Content-Sha256':rendered.metadata.pngSha256,'X-Document-Region-Metadata':raw}});
 const checked=await readFreeApplicationDocumentRegion(response,{request:{resultId:region.binding.pageResultId,sha256:region.binding.pageResultSha256,artifactIndex:0,bounds:region.bounds,pixelsPerPagePoint:4},sourceSha256:region.binding.sourceSha256,frame:region.binding.frame},signal);
 signal.throwIfAborted();const url=URL.createObjectURL(new Blob([checked.bytes],{type:'image/png'})),image=new Image();
 try{await new Promise<void>((resolve,reject)=>{let settled=false;
  const finish=(error?:Error)=>{if(settled)return;settled=true;image.onload=null;image.onerror=null;signal.removeEventListener('abort',cancel);error?reject(error):resolve();};
  const cancel=()=>{image.src='';finish(new DOMException('Local page preview was closed.','AbortError'));};
  image.onload=()=>finish();image.onerror=()=>finish(new Error('Local original-page image could not be decoded.'));signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();else image.src=url;
 });signal.throwIfAborted();return {image,metadata:checked.metadata};}catch(error){image.src='';throw error;}finally{URL.revokeObjectURL(url);}
}
/** Same y-up page camera as the base PNG; actual worker imageToPage maps decoded y-down pixels. */
export function cadPreviewDocumentRegionPlacement(metadata:Pick<FreeApplicationDocumentRegionMetadata,'imageToPage'|'pixelWidth'|'pixelHeight'>,view:{x:number;y:number;scale:number}):[number,number,number,number]{
 const [a,, ,d,e,f]=metadata.imageToPage;return [view.x+e*view.scale,view.y-f*view.scale,metadata.pixelWidth*a*view.scale,-metadata.pixelHeight*d*view.scale];
}
const copy={
 'en-US':{loading:'Loading local high-resolution original…',ready:'Local high-resolution original',fallback:'Local high-resolution preview unavailable; showing the full-page original.',details:'Source image details'},
 'zh-CN':{loading:'正在载入局部高清原图…',ready:'局部高清原图',fallback:'局部高清载入失败，继续显示整页原图。',details:'来源与清晰度'},
 'zh-HK':{loading:'正在載入局部高清原圖…',ready:'局部高清原圖',fallback:'局部高清載入失敗，繼續顯示整頁原圖。',details:'來源及清晰度'},
 'ja-JP':{loading:'部分高解像度の原図を読み込み中…',ready:'部分高解像度の原図',fallback:'部分高解像度を表示できません。ページ全体の原図を表示しています。',details:'元画像の詳細'},
 'de-DE':{loading:'Lokales Original in hoher Auflösung wird geladen…',ready:'Lokales Original in hoher Auflösung',fallback:'Lokale hohe Auflösung nicht verfügbar; die Originalseite bleibt sichtbar.',details:'Details zum Quellbild'},
 'fr-FR':{loading:'Chargement du détail original en haute résolution…',ready:'Détail original en haute résolution',fallback:'Détail haute résolution indisponible ; la page originale reste affichée.',details:'Détails de l’image source'},
 'es-ES':{loading:'Cargando el detalle original de alta resolución…',ready:'Detalle original de alta resolución',fallback:'Detalle de alta resolución no disponible; se mantiene la página original.',details:'Detalles de la imagen original'}
} as const;
export const cadPreviewDocumentRegionCopy=(locale:string)=>copy[locale as keyof typeof copy]??copy['en-US'];

/** A page-only display capability. It grants pixels, never index, glyph, picking, revision or proof authority. */
export function createCadPreviewDocumentPageDisplay(binding:CadPreviewDocumentPageDisplayBinding,ports:PageDisplayPorts,context?:CadPreviewDocumentRegion):CadPreviewDocumentPageDisplay{
 if(!uuid(binding.pageResultId)||!sha(binding.pageResultSha256)||!sha(binding.sourceSha256)||typeof ports.read!=='function'||typeof ports.revalidate!=='function')fail();
 const snapshot=structuredClone(binding);snapshot.frame=drawingDocumentCoordinateFrame(snapshot.frame);Object.freeze(snapshot.frame.cropBox);Object.freeze(snapshot.frame);Object.freeze(snapshot);
 let legacy:CadLegacyPreviewDocumentRegion|undefined;
 if(context){if(!issued.has(context)||'kind' in context||context.binding.pageResultId!==snapshot.pageResultId||context.binding.pageResultSha256!==snapshot.pageResultSha256||context.binding.sourceSha256!==snapshot.sourceSha256||!sameFrame(context.binding.frame,snapshot.frame))fail();legacy=context;}
 const cap=Object.freeze({kind:'page-display' as const,key:JSON.stringify(['page-display',snapshot]),binding:snapshot,...(legacy?{context:legacy}:{}),read:ports.read.bind(ports),revalidate:ports.revalidate.bind(ports)});pageDisplays.add(cap);return cap;
}
export function prepareCadPreviewDocumentPageDisplay(value:CadPreviewDocumentRegion|undefined,sourceSha256:string|undefined,frame:CadReviewCoordinateFrame|undefined):CadPreviewDocumentPageDisplay|null{
 return value&&pageDisplays.has(value)&&'kind' in value&&value.kind==='page-display'&&frame&&value.binding.sourceSha256===sourceSha256&&sameFrame(value.binding.frame,frame)?value:null;
}
/** Reuse the same bounded PNG validator/decoder as the original page and the already verified singleflight LOD cache. */
export async function cadPreviewDocumentPageDisplayTile(cap:CadPreviewDocumentPageDisplay,tile:CadComparisonLodTile,signal:AbortSignal):Promise<CadPreviewDocumentPageDisplayTile>{
 if(!pageDisplays.has(cap))fail();signal.throwIfAborted();const b=cap.binding,request:FreeApplicationPageDisplayRequest={resultId:b.pageResultId,sha256:b.pageResultSha256,artifactIndex:0,pageFingerprint:b.frame.pageFingerprint,bounds:[...tile.bounds],pixelsPerPagePoint:tile.pixelsPerPagePoint};
 const rendered=await cap.read(request,signal);signal.throwIfAborted();if(!(rendered.bytes instanceof Uint8Array)||rendered.bytes.byteLength>6*1024*1024)fail();
 const metadata=JSON.stringify(rendered.metadata);if(metadata.length>4096)fail();const response=new Response(new Uint8Array(rendered.bytes),{headers:{'Content-Type':'image/png','Content-Length':String(rendered.bytes.byteLength),'X-Content-Sha256':rendered.metadata.pngSha256,'X-Document-Display-Metadata':metadata}});
 const checked=await readFreeApplicationPageDisplay(response,{request,sourceSha256:b.sourceSha256,frame:b.frame},signal),marker='/api/free-apps/page-display-preview';
 const image=await cadReviewRasterImage({width:checked.metadata.pixelWidth,height:checked.metadata.pixelHeight,payloadUrl:marker,payloadSha256:checked.metadata.pngSha256},async()=>new Response(new Uint8Array(checked.bytes)),{payloadUrl:marker,signal,pixelWidth:checked.metadata.pixelWidth,pixelHeight:checked.metadata.pixelHeight,maxBytes:6*1024*1024});
 try{await cap.revalidate(signal);signal.throwIfAborted();return {image,metadata:checked.metadata};}catch(error){image.src='';throw error;}
}
