import {cadGeoreferenceOrigin,geoSourceKey,type GeoOrigin} from '../../domain/georeference';
import type {CadAnalysisRun} from '../../domain/types';
import {record,records,unwrapToolResponse} from '../../domain/value';
import type {PdfSheetEvidence} from './pdfSheetClues';
import type {PdfPageCoverage} from './pdfHybridRegions';
import type {PdfTextMatchCapability} from './pdfTextMatches';
import {readPdfNativeIndex} from './pdfIndex';
import {readDrawingDocumentTextDirectoryDescriptor} from './pdfTextDirectory';

export type PdfCompareFile={fileId:string;name:string;sha256:string;resourceId:string;sizeBytes?:number};
export type PdfComparisonLaunch={savedResult?:import("./pdfComparisonHistory").PdfComparisonReceipt;primary:{fileId:string;resourceId:string;sha256:string;pageNumber:number};secondary:{fileId:string;resourceId:string;sha256:string;pageNumber:number}};
export type PdfCompareFrame={coordinateSystem:'page-points-y-up';pageNumber:number;width:number;height:number;rotation:number;cropBox:number[];pageFingerprint:string};
export type PdfCompareReference={sourceResourceId:string;fileId:string;expectedSourceSha256:string;pageNumber:number;indexResultId:string;indexResultSha256:string};
export type PdfCompareSide={file:PdfCompareFile;number:number;pageCount:number;frame:PdfCompareFrame;resultId:string;sha256:string;artifact:Record<string,unknown>;url:string;index?:PdfCompareReference;indexManifestSha256?:string;sheetEvidence?:PdfSheetEvidence;pageCoverage?:PdfPageCoverage};
export type PdfCompareRegion={id:string;bounds:number[];addedPixels:number;removedPixels:number;changedPixels:number};
export type PdfCompareResult={resultId:string;sha256:string;result:Record<string,unknown>;comparison:Record<string,unknown>;urls:string[];regions:PdfCompareRegion[];width:number;height:number;bounds:number[]};
export const COMPARE_TOOL='agent.inspect_drawing_document';
export const sealedSha=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
export const sameValue=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function compareFail():never{throw new Error('PDF source, page or result seal changed. Refresh the selected pages.');}
function fixedDensityScale(value:unknown):number{
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>4)return compareFail();
 const floats=new Float32Array([value]),bits=new Uint32Array(floats.buffer);if(floats[0]>value)bits[0]-=1;
 if(!Number.isFinite(floats[0])||floats[0]<=0)return compareFail();return floats[0];
}
export function readPdfComparisonRequestedDensity(value:unknown):number|undefined{
 const comparison=record(value);if(!Object.hasOwn(comparison,'requestedPixelsPerPagePoint'))return undefined;
 const requested=comparison.requestedPixelsPerPagePoint,scale=fixedDensityScale(requested);
 if(comparison.pixelsPerPagePoint!==scale)return compareFail();return requested as number;
}
export function compareFrame(value:unknown):PdfCompareFrame{
 const frame=record(value);
 if(frame.coordinateSystem!=='page-points-y-up'||!Number.isSafeInteger(frame.pageNumber)||Number(frame.pageNumber)<1||Number(frame.pageNumber)>500
  ||![frame.width,frame.height].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1_000_000)
  ||![0,90,180,270].includes(Number(frame.rotation))||!sealedSha(frame.pageFingerprint)
  ||!Array.isArray(frame.cropBox)||frame.cropBox.length!==4||!frame.cropBox.every(n=>typeof n==='number'&&Number.isFinite(n)))return compareFail();
 return frame as PdfCompareFrame;
}
export function compareResponse(value:unknown,operation:string,file?:PdfCompareFile){
 const response=unwrapToolResponse(value),result=response.result,source=record(result.source);
 if(!sealedSha(response.sha256)||result.kind!=='drawing_document'||result.operation!==operation||result.quantityEligible!==false)return compareFail();
 if(file&&(source.sourceScope!=='project_file'||source.resourceId!==file.resourceId||source.fileId!==file.fileId||source.sourceSha256!==file.sha256))return compareFail();
 return {...response,sha256:response.sha256!};
}
export async function checkedComparePng(value:unknown,artifact:Record<string,unknown>):Promise<string>{
 const payload=record(artifact.payload);
 if(!(value instanceof Uint8Array)||payload.kind!=='tool_result_artifact'||payload.mediaType!=='image/png'||!sealedSha(payload.sha256)
  ||value.byteLength!==payload.sizeBytes||value.byteLength<33||value.byteLength>6*1024*1024
  ||![137,80,78,71,13,10,26,10].every((n,i)=>value[i]===n))return compareFail();
 const bytes=new Uint8Array(value),digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
 if(digest!==payload.sha256)return compareFail();
 return URL.createObjectURL(new Blob([bytes],{type:'image/png'}));
}
export function compareIndex(value:unknown,side:PdfCompareSide):PdfCompareReference{
 const response=compareResponse(value,'index',side.file),frame=compareFrame(record(response.result.page).coordinateFrame);
 if(!sameValue(frame,side.frame))return compareFail();
 const index=record(response.result.index),artifact=records(response.result.artifacts)[0],payload=record(artifact?.payload);
 // Native comparison bindings retain their independently qualified legacy reader.
 if(index.schemaVersion!=='drawing-document-index.v1'||index.artifactIndex!==0||!sealedSha(index.manifestSha256)||payload.sha256!==index.manifestSha256||artifact?.kind!=='drawing_document_index')return compareFail();
 return {sourceResourceId:side.file.resourceId,fileId:side.file.fileId,expectedSourceSha256:side.file.sha256,pageNumber:side.number,indexResultId:response.resultId,indexResultSha256:response.sha256};
}
/** Visual-only index candidates. Native pairing, revision, path and OCR keep compareIndex's legacy contract. */
export function visualCompareIndexReference(value:unknown,side:PdfCompareSide):PdfCompareReference{
 const response=compareResponse(value,'index',side.file),frame=compareFrame(record(response.result.page).coordinateFrame),wanted=compareFrame(side.frame);
 const frameKey=(f:PdfCompareFrame)=>JSON.stringify([f.coordinateSystem,f.pageNumber,f.width,f.height,f.rotation,f.cropBox,f.pageFingerprint]);
 const index=record(response.result.index),artifacts=records(response.result.artifacts),artifact=artifacts[0],payload=record(artifact?.payload);
 if(response.result.ok!==true||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(response.resultId)
  ||frameKey(frame)!==frameKey(wanted)||side.number!==frame.pageNumber||!['drawing-document-index.v1','drawing-document-index.v2'].includes(String(index.schemaVersion))
  ||index.artifactIndex!==0||artifacts.length!==1||!sealedSha(index.manifestSha256)||payload.sha256!==index.manifestSha256||artifact?.kind!=='drawing_document_index')return compareFail();
 return {sourceResourceId:side.file.resourceId,fileId:side.file.fileId,expectedSourceSha256:side.file.sha256,pageNumber:side.number,indexResultId:response.resultId,indexResultSha256:response.sha256};
}
/** Validate existing sealed metadata, never decode native chunks or create an index. */
export async function readVisualCompareIndex(value:unknown,bytes:unknown,inputSide:PdfCompareSide,capability:PdfTextMatchCapability):Promise<PdfCompareSide>{
 const side=structuredClone(inputSide),opened=structuredClone(value),reference=visualCompareIndexReference(opened,side),response=compareResponse(opened,'index',side.file),index=record(response.result.index),source=record(response.result.source);
 const prepared={...side,index:reference,indexManifestSha256:String(index.manifestSha256)};
 if(!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>2*1024*1024||response.result.projectId!==capability.projectId||source.projectId!==capability.projectId||!capability.resourceIds.includes(side.file.resourceId)
  ||typeof source.fileName!=='string'||!source.fileName||source.fileName.length>1024||!Number.isSafeInteger(source.sizeBytes)||Number(source.sizeBytes)<1||Number(source.sizeBytes)>32*1024*1024||side.file.sizeBytes!==undefined&&source.sizeBytes!==side.file.sizeBytes)return compareFail();
 const immutableBytes=new Uint8Array(bytes),manifest=record(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(immutableBytes))),header=record(manifest.header),summary=record(manifest.summary);
 const origin={resultId:side.resultId,sha256:side.sha256,fileId:side.file.fileId,resourceId:side.file.resourceId,source:{sourceSha256:side.file.sha256,coordinateFrame:side.frame as Parameters<typeof readPdfNativeIndex>[2]['source']['coordinateFrame']}};
 const checked=await readPdfNativeIndex(opened,immutableBytes,origin),frame=checked.frame;
 const normalize=(v:unknown):unknown=>Array.isArray(v)?v.map(normalize):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,normalize(x)])):v;
 const equal=(a:unknown,b:unknown)=>JSON.stringify(normalize(a))===JSON.stringify(normalize(b));
 const exact=(o:Record<string,unknown>,keys:string[])=>{if(Object.keys(o).length!==keys.length||Object.keys(o).some(k=>!keys.includes(k)))return compareFail();};
 const count=(v:unknown,max=1_000_000,min=0):number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max?v:compareFail();
 const address=(v:unknown)=>{const m=typeof v==='string'?/^(local|s3|oss):\/\/platform-blobs\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_-]+)\/([a-f0-9]{64})$/u.exec(v):null;if(!m||['.','..'].includes(m[2]))return compareFail();return{owner:m[1]+'://platform-blobs/'+m[2],collection:m[3],sha256:m[4]};};
 const artifact=record(records(response.result.artifacts)[0]),payload=record(artifact.payload),outer=address(payload.blobRef);
 if(payload.kind!=='tool_result_artifact'||payload.mediaType!=='application/json'||payload.sizeBytes!==immutableBytes.byteLength||outer.collection!=='tool-result-artifacts'||outer.sha256!==index.manifestSha256
  ||artifact.sourceSha256!==side.file.sha256||artifact.pageNumber!==side.number||artifact.pageFingerprint!==side.frame.pageFingerprint||!equal(artifact.coordinateFrame,side.frame))return compareFail();
 exact(header,['type','schemaVersion','parserProfile','parserVersion','sourceSha256','pageNumber','pageCount','coordinateFrame','metadata']);
 if(header.type!=='header'||header.schemaVersion!=='drawing-document-index.v1'||header.parserVersion!=='1.27.2.3'||header.parserProfile!==index.parserProfile||record(response.result.document).parserVersion!==header.parserVersion
  ||header.sourceSha256!==side.file.sha256||header.pageNumber!==side.number||header.pageCount!==side.pageCount||!checked.complete||!checked.geometryComplete||!checked.textComplete
  ||manifest.schemaVersion!==index.schemaVersion||!equal(summary,index.summary))return compareFail();
 for(const key of ['recordCount','pathCount','segmentCount','textCount','imageCount','clipCount','contextCount','unsupportedItemCount'])count(summary[key]);count(summary.textCharacters,2_000_000);
 if(summary.type!=='summary'||summary.recordCount!==Number(summary.segmentCount)+Number(summary.textCount)+Number(summary.imageCount)+Number(summary.clipCount)+Number(summary.contextCount))return compareFail();
 if(manifest.schemaVersion==='drawing-document-index.v1'){
  exact(manifest,['schemaVersion','header','coordinateFrame','summary','chunks','quantityEligible',...(Object.hasOwn(manifest,'nativeTextDirectory')?['nativeTextDirectory']:[])]);
  if(!Array.isArray(manifest.chunks)||manifest.chunks.length>8192)return compareFail();
  const profileHash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(header.parserProfile))),profile=[...new Uint8Array(profileHash)].map(v=>v.toString(16).padStart(2,'0')).join(''),collection='pdf-index-'+side.file.sha256.slice(0,16)+'-'+side.number+'-'+profile.slice(0,12);let next=0;
  for(const [ordinal,value]of manifest.chunks.entries()){
   const chunk=record(value),p=record(chunk.payload),place=address(p.blobRef);exact(chunk,['ordinal','firstRecord','recordCount','bounds','kinds','encoding','decodedBytes','decodedSha256','payload']);exact(p,['kind','blobRef','sha256','sizeBytes','mediaType']);
   if(chunk.ordinal!==ordinal||chunk.firstRecord!==next||chunk.encoding!=='gzip'||!sealedSha(chunk.decodedSha256)||p.kind!=='tool_result_artifact'||p.mediaType!=='application/gzip'||!sealedSha(p.sha256)||place.sha256!==p.sha256||place.owner!==outer.owner||place.collection!==collection
    ||!Array.isArray(chunk.bounds)||chunk.bounds.length!==4||!chunk.bounds.every(v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1_000_000)||chunk.bounds[0]>chunk.bounds[2]||chunk.bounds[1]>chunk.bounds[3]
    ||!Array.isArray(chunk.kinds)||!chunk.kinds.length||chunk.kinds.some(kind=>!['vector','text','image','clip','context'].includes(String(kind))))return compareFail();
   count(chunk.decodedBytes,8*1024*1024,1);count(p.sizeBytes,8*1024*1024+1024,1);next+=count(chunk.recordCount,1_000_000,1);
  }
  if(next!==summary.recordCount)return compareFail();
  if(manifest.nativeTextDirectory!==undefined){const directory=readDrawingDocumentTextDirectoryDescriptor(manifest.nativeTextDirectory,summary as Parameters<typeof readDrawingDocumentTextDirectoryDescriptor>[1]),place=address(directory.payload.blobRef);
   if(place.owner!==outer.owner||!equal(directory,index.nativeTextDirectory))return compareFail();
  }else if(index.nativeTextDirectory!==undefined)return compareFail();
 }else if(index.nativeTextDirectory!==undefined)return compareFail();
 const physical={coordinateSystem:frame.coordinateSystem,pageNumber:frame.pageNumber,width:frame.width,height:frame.height,rotation:frame.rotation,cropBox:[...frame.cropBox]};
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({schemaVersion:'drawing-document-page-frame.v1',sourceSha256:side.file.sha256,...physical})));
 const fingerprint=[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');
 if(fingerprint!==frame.pageFingerprint||!equal(header.coordinateFrame,physical))return compareFail();
 return prepared;
}
export function visualCompareRequest(sides:PdfCompareSide[],matrix:number[],tolerance:number,bounds?:number[],pairingNote?:string,alignmentNote?:string,pixelsPerPagePoint?:number){
 const [primary,secondary]=sides;if(!primary?.index||!secondary?.index||matrix.length!==6||!matrix.every(Number.isFinite)
  ||Math.abs(matrix[0]*matrix[3]-matrix[1]*matrix[2])<1e-8||pairingNote!==undefined&&(!pairingNote.trim()||pairingNote.length>1000)
  ||alignmentNote!==undefined&&(!alignmentNote.trim()||alignmentNote.length>1000))return compareFail();
 if(pixelsPerPagePoint!==undefined)fixedDensityScale(pixelsPerPagePoint);
 const {sourceResourceId:_,...reference}=primary.index;
 return {operation:'compare_visual',...reference,comparison:{mode:'visual',secondary:secondary.index,
  sheetPairing:{mode:'manual',confirmed:true,note:pairingNote??'Page identity and floor/content correspondence checked in the application.'},
  alignment:{mode:'manual_affine',matrix,confirmed:true,note:alignmentNote??'Explicit operator-reviewed affine alignment in canonical PDF page points; not engineering approval.'},
  pixelTolerance:tolerance,registrationTolerancePixels:1,minRegionPixels:4,...(bounds?{bounds}:{}),...(pixelsPerPagePoint===undefined?{}:{pixelsPerPagePoint})}};
}
export function readVisualCompare(value:unknown,sides:PdfCompareSide[],matrix:number[],sampling?:{pixelsPerPagePoint?:number}){
 const response=compareResponse(value,'compare_visual',sides[0].file),r=response.result,c=record(r.comparison),secondary=record(r.secondarySource);
 if(secondary.fileId!==sides[1].file.fileId||secondary.resourceId!==sides[1].file.resourceId||secondary.sourceSha256!==sides[1].file.sha256
  ||r.requiresHumanReview!==true||r.engineeringChangeProven!==false||c.schemaVersion!=='drawing-document-visual-comparison.v1'
  ||!sameValue(c.matrix,matrix)||c.completeAtRenderResolution!==true||!sealedSha(c.comparisonSha256)
  ||![c.pixelWidth,c.pixelHeight].every(n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0&&n<=1280))return compareFail();
 const requestedDensity=readPdfComparisonRequestedDensity(c);
 if(sampling!==undefined&&requestedDensity!==sampling.pixelsPerPagePoint)return compareFail();
 for(const [i,key] of ['source','secondarySource'].entries()){
  const source=record(r[key]),side=sides[i];if(!sameValue(source.coordinateFrame,side.frame)||source.indexResultId!==side.index?.indexResultId||source.indexResultSha256!==side.index?.indexResultSha256)return compareFail();
 }
 const artifacts=records(r.artifacts);if(artifacts.length!==3||artifacts.some((a,i)=>a.kind!=='drawing_document_visual_comparison'||a.role!==['primary','secondary_aligned','difference'][i]||a.comparisonSha256!==c.comparisonSha256))return compareFail();
 const regions=records(c.regions).map(region=>{
  if(typeof region.id!=='string'||!Array.isArray(region.bounds)||region.bounds.length!==4||!region.bounds.every(n=>typeof n==='number'&&Number.isFinite(n)))return compareFail();
  return {...region,id:region.id,bounds:region.bounds} as PdfCompareRegion;
 });
 const bounds=c.bounds;if(!Array.isArray(bounds)||bounds.length!==4||!bounds.every(n=>typeof n==='number'&&Number.isFinite(n)))return compareFail();
 return {response,artifacts,regions,bounds,requestedDensity};
}

/** A bounded display request counter; no source or comparison authority is added. */
export function nextPdfComparisonFocusRevision(value:number):number{
 if(!Number.isSafeInteger(value)||value<0)throw new Error('Invalid PDF comparison focus revision.');
 return value===Number.MAX_SAFE_INTEGER?0:value+1;
}
/** Presentation intent only. The Host independently opens both sources and seals. */
export type PdfWorkspaceComparisonSource={sourceResourceId:string;fileId:string;expectedSourceSha256:string;pageNumber:number};
export type PdfWorkspaceComparisonPreview={runId:string;sourceKey:string;comparisonSources?:[PdfWorkspaceComparisonSource,PdfWorkspaceComparisonSource]}&({kind:'comparison';visualComparison:{resultId:string;sha256:string;mode:'primary'|'secondary'|'overlay'|'difference';opacity:number;focusRegionId?:string;focusRevision?:number}}|{kind:'original';page:{resultId:string;sha256:string}});
/** Display identity only. It neither requests pixels nor grants a preview. */
export type PdfWorkspaceComparisonDisplay=Pick<PdfWorkspaceComparisonPreview,'runId'|'sourceKey'|'comparisonSources'>;
export type PdfWorkspaceComparisonPrimary={runId:string;sourceKey:string;origin:GeoOrigin;file:PdfCompareFile;frame:PdfCompareFrame;number:number};
export function pdfWorkspaceComparisonPrimary(run:CadAnalysisRun|undefined,files:PdfCompareFile[]):PdfWorkspaceComparisonPrimary|null{
 const origin=cadGeoreferenceOrigin(run);if(!origin||!run)return null;
 const matches=files.filter(file=>file.fileId===origin.fileId&&file.resourceId===origin.resourceId&&file.sha256===origin.source.sourceSha256&&/\.pdf$/iu.test(file.name));
 if(matches.length!==1)return null;
 return {runId:run.id,sourceKey:JSON.stringify([run.id,geoSourceKey(origin)]),origin,file:matches[0],frame:origin.source.coordinateFrame,number:origin.source.coordinateFrame.pageNumber};
}
export function pdfWorkspaceComparisonMatches(primary:PdfWorkspaceComparisonPrimary|null,source:unknown):boolean{
 if(!primary)return false;const value=record(source);
 // Candidate filtering only: a saved canonical frame can differ from the current
 // rotated view. The Host opens both manifests and proves the frame mapping.
 return value.sourceResourceId===primary.file.resourceId&&value.fileId===primary.file.fileId&&value.expectedSourceSha256===primary.file.sha256&&value.pageNumber===primary.number;
}

/** Display labels only; no fields are forwarded as Host authority. Names come from the current file list. */
export function pdfComparisonDisplaySources(sides:PdfCompareSide[]):[PdfWorkspaceComparisonSource,PdfWorkspaceComparisonSource]|undefined{
 if(sides.length!==2)return undefined;return sides.map(side=>({sourceResourceId:side.file.resourceId,fileId:side.file.fileId,expectedSourceSha256:side.file.sha256,pageNumber:side.number})) as [PdfWorkspaceComparisonSource,PdfWorkspaceComparisonSource];
}
export function pdfWorkspaceComparisonHeading(primary:PdfWorkspaceComparisonPrimary|null,preview:PdfWorkspaceComparisonDisplay|null,files:PdfCompareFile[],locale:string):[ {label:'A'|'B';name:string;page:string;title:string},{label:'A'|'B';name:string;page:string;title:string}]|null{
 if(!primary||!preview||preview.runId!==primary.runId||preview.sourceKey!==primary.sourceKey||!preview.comparisonSources||preview.comparisonSources.length!==2)return null;
 const sources=preview.comparisonSources;if(!pdfWorkspaceComparisonMatches(primary,sources[0]))return null;
 const chosen=sources.map(source=>{const matches=files.filter(file=>file.resourceId===source.sourceResourceId&&file.fileId===source.fileId&&file.sha256===source.expectedSourceSha256);return matches.length===1&&Number.isSafeInteger(source.pageNumber)&&source.pageNumber>=1&&source.pageNumber<=500?{file:matches[0],page:source.pageNumber}:null;});
 if(chosen.some(item=>!item))return null;const page=locale.startsWith('zh')?'页':'p.';return chosen.map((item,i)=>{const label=i===0?'A':'B',name=item!.file.name,pageText=page+' '+item!.page;return {label,name,page:pageText,title:label+' · '+name+' · '+pageText};}) as [{label:'A'|'B';name:string;page:string;title:string},{label:'A'|'B';name:string;page:string;title:string}];
}
